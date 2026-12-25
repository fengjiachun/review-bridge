import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  atomicWriteFile,
  canonicalJson,
  removeAndSync,
  StoreError,
  withStateLock,
} from "./storage.mjs";
import { reviewRequiredInputs } from "./tool-inputs.mjs";

import { LENS_RUNS, codexReviewerArguments, lensInstructions, readDispatchReceipt, reviewerRequest, reviewerRuntime, startLocalReviewer } from "./local-reviewer.mjs";

export const MAX_ROUNDS = 2;
export const DEFAULT_CHANGE_SIZE_BUDGET = 2000;
export const REVIEWER_PROVIDERS = Object.freeze([
  "CLAUDE_DESKTOP",
  "CODEX_TASK",
  "HERMES",
  "DEEPSEEK_HARNESS",
]);
const MAX_GIT_OUTPUT = 64 * 1024 * 1024;
const MAX_OVERLAY_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_FIELD = 200_000;
const MAX_FINDINGS = 100;
const MAX_ERRATA = 100;
const MAX_ERRATUM_TEXT = 20_000;
const MAX_RULINGS = 100;
const MAX_READ_BYTES = 200_000;
const MAX_PATCH_INDEX_ENTRIES = 400;
const MAX_AUTOMATIC_PARENT_CANDIDATES = 3;

function now() {
  return new Date().toISOString();
}

export function defaultStoreRoot() {
  if (process.env.REVIEW_BRIDGE_HOME) {
    return path.resolve(process.env.REVIEW_BRIDGE_HOME);
  }
  return path.join(os.homedir(), "Library", "Application Support", "ReviewBridge");
}

function assertString(value, name, { allowEmpty = false, max = MAX_TEXT_FIELD } = {}) {
  if (typeof value !== "string" || (!allowEmpty && value.trim() === "")) {
    throw new Error(`${name} must be a non-empty string`);
  }
  if (value.length > max) {
    throw new Error(`${name} exceeds ${max} characters`);
  }
  return value;
}

export function assertReviewId(reviewId) {
  if (typeof reviewId !== "string" || !/^rb-[0-9TZ-]+-[a-f0-9]{8}$/.test(reviewId)) {
    throw new Error("invalid review_id");
  }
}

function assertReviewerProvider(value) {
  if (!REVIEWER_PROVIDERS.includes(value)) {
    throw new Error(
      `reviewer_provider must be one of ${REVIEWER_PROVIDERS.join(", ")}`,
    );
  }
  return value;
}

function reviewerProviderFor(review) {
  return assertReviewerProvider(
    review.reviewer_provider ?? "CLAUDE_DESKTOP",
  );
}

function requireReviewerProvider(review, expectedProvider) {
  const provider = assertReviewerProvider(expectedProvider);
  const boundProvider = reviewerProviderFor(review);
  if (boundProvider !== provider) {
    throw new Error(
      `reviewer provider mismatch (expected=${boundProvider}, actual=${provider})`,
    );
  }
}

// A reviewer server started with --review-id, whose tools refuse any other
// review ID, serves its lens round and nothing else, so a round-one run cannot
// open or decide round two.
function requireReviewer(review, expectedProvider, binding) {
  requireReviewerProvider(review, expectedProvider);
  if (binding != null && review.status !== "WAITING_FOR_LENS_REVIEW") {
    throw new Error(`this reviewer server serves its review only during the lens round (status=${review.status})`);
  }
}

function safeRelativePath(value, name = "path") {
  assertString(value, name, { max: 4096 });
  const normalized = value.replace(/^\.\/+/, "");
  if (
    normalized === "" ||
    normalized.startsWith("/") ||
    normalized.split("/").includes("..")
  ) {
    throw new Error(`${name} must be a repository-relative path`);
  }
  return normalized;
}

function splitNul(buffer) {
  return buffer
    .toString("utf8")
    .split("\0")
    .filter(Boolean);
}

function runGit(repositoryPath, args, options = {}) {
  const {
    allowExitCodes = [0],
    encoding = "buffer",
    maxBuffer = MAX_GIT_OUTPUT,
  } = options;
  const result = spawnSync("git", args, {
    cwd: repositoryPath,
    encoding: encoding === "buffer" ? undefined : encoding,
    maxBuffer,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  });
  if (result.error) {
    throw new Error(`git ${args[0]} failed: ${result.error.message}`);
  }
  if (!allowExitCodes.includes(result.status)) {
    const stderr = Buffer.isBuffer(result.stderr)
      ? result.stderr.toString("utf8")
      : result.stderr || "";
    throw new Error(`git ${args[0]} failed (${result.status}): ${stderr.trim()}`);
  }
  return result.stdout;
}

async function resolveRepositoryRoot(repositoryPath) {
  const requestedPath = path.resolve(
    assertString(repositoryPath, "repository_path", { max: 4096 }),
  );
  const topLevel = runGit(requestedPath, ["rev-parse", "--show-toplevel"], {
    encoding: "utf8",
  }).trim();
  return fsp.realpath(topLevel);
}

async function atomicWriteJson(filePath, value) {
  await atomicWriteFile(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function reviewDirectory(storeRoot, reviewId) {
  assertReviewId(reviewId);
  return path.join(storeRoot, "reviews", reviewId);
}

function roundDirectory(storeRoot, reviewId, round) {
  if (!Number.isInteger(round) || round < 1 || round > MAX_ROUNDS) {
    throw new Error("invalid review round");
  }
  return path.join(reviewDirectory(storeRoot, reviewId), "rounds", String(round));
}

function reviewFile(storeRoot, reviewId) {
  return path.join(reviewDirectory(storeRoot, reviewId), "review.json");
}

// Functions suffixed *WhileLocked are called only through this wrapper.
async function withReviewMutationLock(
  storeRoot,
  reviewId,
  operation,
  { allowMissing = false } = {},
) {
  assertReviewId(reviewId);
  if (!allowMissing) {
    await loadReview(storeRoot, reviewId);
  }
  return withStateLock(
    {
      directory: reviewDirectory(storeRoot, reviewId),
      reviewId,
      domain: "review",
    },
    operation,
  );
}

async function loadJson(filePath) {
  return JSON.parse(await fsp.readFile(filePath, "utf8"));
}

// A review ledger is version 2 once it holds a maintainer ruling: a reader
// that ignored `rulings` would serve the next round, continue, and export the
// review without them. Every other ledger, each round's snapshot manifest, and
// each successor proof are version 1 (see CONTRIBUTING.md on when to bump).
const SUPPORTED_REVIEW_VERSIONS = [1, 2];
const SUPPORTED_MANIFEST_VERSIONS = [1];
const SUPPORTED_SUCCESSOR_VERSIONS = [1];

// Installs sharing one store upgrade one at a time, so a reader can meet a
// record a newer release wrote. It refuses a version it does not know rather
// than acting on that record by its own older rules.
export function requireRecordVersion(record, kind, supported) {
  if (supported.includes(record?.version)) {
    return;
  }
  const found = record?.version ?? null;
  throw new StoreError(
    "LEDGER_VERSION_UNSUPPORTED",
    `${kind} version ${found == null ? "is missing" : JSON.stringify(found)}; this release reads version ${supported.join(", ")}`,
    { record: kind, version: found, supported: [...supported] },
  );
}

// The rounds carry their own manifest and successor versions, so a newer
// release could bump one of those inside a version 1 ledger.
export function requireReviewVersions(review) {
  requireRecordVersion(review, "review ledger", SUPPORTED_REVIEW_VERSIONS);
  for (const round of Array.isArray(review.rounds) ? review.rounds : []) {
    requireRecordVersion(round, "snapshot manifest", SUPPORTED_MANIFEST_VERSIONS);
    if (round.successor != null) {
      requireRecordVersion(round.successor, "successor proof", SUPPORTED_SUCCESSOR_VERSIONS);
    }
  }
}

export async function loadReview(storeRoot, reviewId) {
  assertReviewId(reviewId);
  let review;
  try {
    review = await loadJson(reviewFile(storeRoot, reviewId));
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(`review ${reviewId} not found`, { cause: error });
    }
    throw error;
  }
  requireReviewVersions(review);
  return review;
}

async function saveReview(storeRoot, review) {
  review.state_version = (review.state_version ?? 0) + 1;
  review.updated_at = now();
  await atomicWriteJson(reviewFile(storeRoot, review.id), review);
}

// A state-machine transition -- any save that changes review.status or
// advances current_round -- stamps the version it lands at, so the wait can
// tell movement from errata evidence without reconstructing history. Erratum
// appends, served-watermark recordings, and the continuation freeze save
// without the stamp.
async function saveReviewTransition(storeRoot, review) {
  review.last_transition_state_version = (review.state_version ?? 0) + 1;
  await saveReview(storeRoot, review);
}

function createReviewId() {
  const stamp = new Date().toISOString().replaceAll(":", "").replaceAll(".", "-");
  return `rb-${stamp}-${crypto.randomBytes(4).toString("hex")}`;
}

async function captureOverlay(repositoryPath, roundRoot, relativePath) {
  const safePath = safeRelativePath(relativePath);
  const source = path.join(repositoryPath, safePath);
  const stat = await fsp.lstat(source);
  if (stat.isSymbolicLink()) {
    return {
      path: safePath,
      type: "symlink",
      target: await fsp.readlink(source),
    };
  }
  if (!stat.isFile()) {
    return { path: safePath, type: "unsupported" };
  }
  if (stat.size > MAX_OVERLAY_BYTES) {
    return { path: safePath, type: "too_large", size: stat.size };
  }
  const destination = path.join(roundRoot, "files", safePath);
  await fsp.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
  await fsp.copyFile(source, destination);
  await fsp.chmod(destination, 0o600);
  const content = await fsp.readFile(destination);
  return {
    path: safePath,
    type: "file",
    size: content.length,
    sha256: crypto.createHash("sha256").update(content).digest("hex"),
  };
}

const DIFF_HEADER = Buffer.from("diff --git ");
const DIFF_HEADER_FOLLOWERS = [
  "index ",
  "old mode ",
  "new mode ",
  "new file mode ",
  "deleted file mode ",
  "similarity index ",
  "dissimilarity index ",
  "copy from ",
  "rename from ",
  "--- ",
  "Binary files ",
  "GIT binary patch",
];

// Git quotes a path containing quotes, control bytes, or (by default) any
// non-ASCII byte, C-style: `diff --git "a/\346\226\207" "b/\346\226\207"`.
// The escapes are ASCII, so the header line itself always decodes as UTF-8.
const QUOTED_PATH_ESCAPES = {
  a: 0x07,
  b: 0x08,
  t: 0x09,
  n: 0x0a,
  v: 0x0b,
  f: 0x0c,
  r: 0x0d,
  '"': 0x22,
  "\\": 0x5c,
};

function decodeQuotedGitPath(token) {
  const inner = token.slice(1, -1);
  const bytes = [];
  for (let index = 0; index < inner.length; index += 1) {
    if (inner[index] !== "\\") {
      bytes.push(inner.charCodeAt(index));
      continue;
    }
    index += 1;
    const escape = inner[index];
    if (escape >= "0" && escape <= "7") {
      let octal = escape;
      while (
        octal.length < 3 &&
        inner[index + 1] >= "0" &&
        inner[index + 1] <= "7"
      ) {
        index += 1;
        octal += inner[index];
      }
      bytes.push(parseInt(octal, 8));
    } else if (escape in QUOTED_PATH_ESCAPES) {
      bytes.push(QUOTED_PATH_ESCAPES[escape]);
    } else {
      return null;
    }
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(bytes),
    );
  } catch {
    return null;
  }
}

function diffHeaderPath(header) {
  let candidate;
  if (header.endsWith('"')) {
    let start = -1;
    for (let index = header.length - 2; index >= 0; index -= 1) {
      if (header[index] !== '"') {
        continue;
      }
      let backslashes = 0;
      for (let j = index - 1; j >= 0 && header[j] === "\\"; j -= 1) {
        backslashes += 1;
      }
      if (backslashes % 2 === 0) {
        start = index;
        break;
      }
    }
    if (start < 1 || header[start - 1] !== " ") {
      return null;
    }
    const decoded = decodeQuotedGitPath(header.slice(start));
    if (decoded == null || !decoded.startsWith("b/")) {
      return null;
    }
    candidate = decoded.slice(2);
  } else {
    // An unquoted header is `diff --git a/X b/X`, and a filename may legally
    // contain ` b/` (`a/foo b/bar b/foo b/bar`), so searching for the
    // separator is ambiguous. The two sides have equal length, which pins the
    // split to exactly one position; verify it instead of guessing. Renames
    // (`a/old b/new`) fail the check and stay path-null, which the reviewer
    // instructions turn into a mandatory read.
    const content = header.slice(DIFF_HEADER.length);
    const pathLength = (content.length - 5) / 2;
    if (
      !Number.isInteger(pathLength) ||
      pathLength < 1 ||
      !content.startsWith("a/") ||
      content.slice(2 + pathLength, 5 + pathLength) !== " b/" ||
      content.slice(2, 2 + pathLength) !== content.slice(5 + pathLength)
    ) {
      return null;
    }
    candidate = content.slice(5 + pathLength);
  }
  if (candidate === "") {
    return null;
  }
  try {
    return safeRelativePath(candidate);
  } catch {
    return null;
  }
}

// Byte offsets of every per-file section in patch.diff, so a reviewer can read
// only the sections that matter instead of the whole cumulative patch. The
// index is advisory: it is not part of the snapshot commitment, and a reader
// that ignores it still sees the exact same bytes.
export function buildPatchIndex(patch) {
  const starts = [];
  let cursor = 0;
  while (cursor <= patch.length - DIFF_HEADER.length) {
    const found = patch.indexOf(DIFF_HEADER, cursor);
    if (found < 0) {
      break;
    }
    cursor = found + DIFF_HEADER.length;
    if (found !== 0 && patch[found - 1] !== 10) {
      continue;
    }
    let lineEnd = patch.indexOf(10, found);
    if (lineEnd < 0) {
      lineEnd = patch.length;
    }
    let nextEnd = patch.indexOf(10, lineEnd + 1);
    if (nextEnd < 0) {
      nextEnd = patch.length;
    }
    const nextLine = patch.subarray(lineEnd + 1, nextEnd).toString("utf8");
    if (!DIFF_HEADER_FOLLOWERS.some((prefix) => nextLine.startsWith(prefix))) {
      continue;
    }
    // The header must decode fatally: with core.quotePath=false Git emits
    // raw non-UTF-8 filename bytes, and a lossy decode would substitute
    // U+FFFD and label the section with a plausible path that exists in no
    // tree. Undecodable headers stay path-null, which is a mandatory read.
    let header = null;
    try {
      header = new TextDecoder("utf-8", { fatal: true }).decode(
        patch.subarray(found, lineEnd),
      );
    } catch {
      // fall through with header = null
    }
    starts.push({
      offset: found,
      path: header == null ? null : diffHeaderPath(header),
    });
  }
  const entries = starts.map((entry, position) => ({
    path: entry.path,
    offset: entry.offset,
    bytes:
      (position + 1 < starts.length ? starts[position + 1].offset : patch.length) -
      entry.offset,
  }));
  // Coverage is contiguous from offset zero by construction: bytes before the
  // first recognized section — a legitimate separator byte, or a corrupted
  // header — get a leading path-null entry, which the reviewer instructions
  // turn into a mandatory read. Without this, an unrecognized prefix would be
  // the one range no index entry admits to.
  const firstOffset = entries.length > 0 ? entries[0].offset : patch.length;
  if (firstOffset > 0) {
    entries.unshift({ path: null, offset: 0, bytes: firstOffset });
  }
  if (entries.length > MAX_PATCH_INDEX_ENTRIES) {
    // Truncation must not cost coverage: the index always spans the whole
    // patch, so a bounded ledger entry cannot hide the tail from a reviewer.
    // Everything past the cap collapses into one final path-null entry.
    const kept = entries.slice(0, MAX_PATCH_INDEX_ENTRIES);
    const last = kept.at(-1);
    const remainderOffset = last.offset + last.bytes;
    kept.push({
      path: null,
      offset: remainderOffset,
      bytes: patch.length - remainderOffset,
    });
    return { entries: kept, truncated: true };
  }
  return { entries, truncated: false };
}

function appendUntrackedDiff(repositoryPath, relativePath) {
  const output = runGit(
    repositoryPath,
    [
      "-c",
      "core.quotePath=true",
      "diff",
      "--no-index",
      "--binary",
      "--",
      "/dev/null",
      relativePath,
    ],
    { allowExitCodes: [0, 1] },
  );
  return Buffer.from(output);
}

export function patchChangeSize(patch) {
  let inHunk = false;
  let addedLines = 0;
  let deletedLines = 0;
  for (const line of patch.toString("utf8").split("\n")) {
    if (line.startsWith("diff --git ")) {
      inHunk = false;
    } else if (line.startsWith("@@ ")) {
      inHunk = true;
    } else if (inHunk && line.startsWith("+")) {
      addedLines += 1;
    } else if (inHunk && line.startsWith("-")) {
      deletedLines += 1;
    }
  }
  return {
    added_lines: addedLines,
    deleted_lines: deletedLines,
    total_lines: addedLines + deletedLines,
  };
}

export function changeSizeWarningThreshold(budget) {
  return Math.ceil(budget * 0.75);
}

export function changeSizeReport(
  changeSize,
  budget = DEFAULT_CHANGE_SIZE_BUDGET,
) {
  if (changeSize == null) return null;
  const warningThreshold = changeSizeWarningThreshold(budget);
  return {
    ...changeSize,
    budget,
    warning_threshold: warningThreshold,
    warning_threshold_crossed: changeSize.total_lines >= warningThreshold,
    remaining_headroom: Math.max(0, budget - changeSize.total_lines),
    over_budget: changeSize.total_lines > budget,
  };
}

async function buildSnapshot({
  repositoryPath,
  baseRef,
  requirement,
  implementationScope,
  roundRoot,
  writeFiles,
}) {
  const repository = await resolveRepositoryRoot(repositoryPath);
  const baseSha = runGit(repository, ["rev-parse", "--verify", `${baseRef}^{commit}`], {
    encoding: "utf8",
  }).trim();
  const headSha = runGit(repository, ["rev-parse", "--verify", "HEAD^{commit}"], {
    encoding: "utf8",
  }).trim();

  const trackedPatch = Buffer.from(
    runGit(repository, [
      // Quoting is forced so diff headers stay decodable UTF-8 for the patch
      // index even when the repository sets core.quotePath=false.
      "-c",
      "core.quotePath=true",
      "diff",
      "--binary",
      "--full-index",
      "--no-ext-diff",
      baseSha,
      "--",
    ]),
  );
  const changedFromBase = splitNul(
    runGit(repository, ["diff", "--name-only", "-z", baseSha, "--"]),
  );
  const workingTreeChanges = splitNul(
    runGit(repository, ["diff", "--name-only", "-z", "HEAD", "--"]),
  );
  const workingTreeDeleted = new Set(
    splitNul(
      runGit(repository, [
        "diff",
        "--name-only",
        "--diff-filter=D",
        "-z",
        "HEAD",
        "--",
      ]),
    ),
  );
  const deletedFromBase = new Set(
    splitNul(
      runGit(repository, [
        "diff",
        "--name-only",
        "--diff-filter=D",
        "-z",
        baseSha,
        "--",
      ]),
    ),
  );
  const untracked = splitNul(
    runGit(repository, ["ls-files", "--others", "--exclude-standard", "-z"]),
  );
  const worktreeClean =
    workingTreeChanges.length === 0 && untracked.length === 0;

  const patchParts = [trackedPatch];
  for (const relativePath of untracked) {
    patchParts.push(Buffer.from("\n"));
    patchParts.push(appendUntrackedDiff(repository, safeRelativePath(relativePath)));
  }
  const patch = Buffer.concat(patchParts);

  const overlays = [];
  if (writeFiles) {
    await fsp.mkdir(roundRoot, { recursive: true, mode: 0o700 });
    for (const relativePath of [...new Set([...workingTreeChanges, ...untracked])].sort()) {
      if (!workingTreeDeleted.has(relativePath)) {
        overlays.push(await captureOverlay(repository, roundRoot, relativePath));
      }
    }
  } else {
    for (const relativePath of [...new Set([...workingTreeChanges, ...untracked])].sort()) {
      if (workingTreeDeleted.has(relativePath)) {
        continue;
      }
      const safePath = safeRelativePath(relativePath);
      const source = path.join(repository, safePath);
      const stat = await fsp.lstat(source);
      if (stat.isSymbolicLink()) {
        overlays.push({
          path: safePath,
          type: "symlink",
          target: await fsp.readlink(source),
        });
      } else if (stat.isFile() && stat.size <= MAX_OVERLAY_BYTES) {
        const content = await fsp.readFile(source);
        overlays.push({
          path: safePath,
          type: "file",
          size: content.length,
          sha256: crypto.createHash("sha256").update(content).digest("hex"),
        });
      } else if (stat.isFile()) {
        overlays.push({ path: safePath, type: "too_large", size: stat.size });
      } else {
        overlays.push({ path: safePath, type: "unsupported" });
      }
    }
  }

  const changedFiles = [...new Set([...changedFromBase, ...untracked])].sort();
  const untrackedPaths = new Set(untracked);
  const deletedFiles = [...deletedFromBase]
    .filter((relativePath) => !untrackedPaths.has(relativePath))
    .sort();
  const hash = crypto.createHash("sha256");
  hash.update(
    JSON.stringify({
      baseSha,
      headSha,
      requirement,
      implementationScope,
      changedFiles,
      deletedFiles,
      overlays,
      worktreeClean,
    }),
  );
  hash.update(patch);
  const snapshotHash = hash.digest("hex");

  const manifest = {
    version: 1,
    captured_at: now(),
    repository_path: repository,
    base_ref: baseRef,
    base_sha: baseSha,
    head_sha: headSha,
    snapshot_hash: snapshotHash,
    changed_files: changedFiles,
    deleted_files: deletedFiles,
    overlays,
    worktree_clean: worktreeClean,
    patch_bytes: patch.length,
    change_size: patchChangeSize(patch),
  };

  if (writeFiles) {
    await atomicWriteFile(path.join(roundRoot, "patch.diff"), patch);
    await atomicWriteJson(path.join(roundRoot, "manifest.json"), manifest);
  }
  return { manifest, patch };
}

function sha256(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

async function snapshotHashFromReviewRound(
  storeRoot,
  reviewId,
  review,
  round,
  // Callers that already hold the patch bytes pass them in, so hashing and
  // any later use of the content see the same read and cannot be split by a
  // concurrent file swap.
  preloadedPatch = null,
) {
  if (
    !Number.isInteger(round?.round) ||
    !Array.isArray(round.changed_files) ||
    !Array.isArray(round.deleted_files) ||
    !Array.isArray(round.overlays) ||
    typeof round.worktree_clean !== "boolean" ||
    typeof review.requirement !== "string" ||
    typeof review.implementation_scope !== "string"
  ) {
    throw new Error("review round is malformed");
  }
  const patch =
    preloadedPatch ??
    (await fsp.readFile(
      path.join(
        roundDirectory(storeRoot, reviewId, round.round),
        "patch.diff",
      ),
    ));
  if (patch.length !== round.patch_bytes) {
    throw new Error("review patch length does not match its ledger");
  }
  if (
    round.change_size != null &&
    canonicalJson(round.change_size) !== canonicalJson(patchChangeSize(patch))
  ) {
    throw new Error("review change size does not match its immutable patch");
  }
  const hash = crypto.createHash("sha256");
  hash.update(
    JSON.stringify({
      baseSha: round.base_sha,
      headSha: round.head_sha,
      requirement: review.requirement,
      implementationScope: review.implementation_scope,
      changedFiles: round.changed_files,
      deletedFiles: round.deleted_files,
      overlays: round.overlays,
      worktreeClean: round.worktree_clean,
    }),
  );
  hash.update(patch);
  return hash.digest("hex");
}

export async function repositoryIdentity(repositoryPath) {
  const commonDirectory = runGit(
    repositoryPath,
    ["rev-parse", "--git-common-dir"],
    { encoding: "utf8" },
  ).trim();
  return fsp.realpath(
    path.isAbsolute(commonDirectory)
      ? commonDirectory
      : path.resolve(repositoryPath, commonDirectory),
  );
}

async function verifySuccessorArtifacts(
  storeRoot,
  reviewId,
  selectedRound,
) {
  if (selectedRound.successor == null) {
    return null;
  }
  try {
    const root = roundDirectory(storeRoot, reviewId, selectedRound.round);
    const [delta, proofBytes] = await Promise.all([
      fsp.readFile(path.join(root, "successor.diff")),
      fsp.readFile(path.join(root, "successor.json")),
    ]);
    if (
      delta.length !== selectedRound.successor.delta_bytes ||
      sha256(delta) !== selectedRound.successor.delta_sha256
    ) {
      throw new Error("successor delta does not match its ledger");
    }
    const proof = JSON.parse(proofBytes.toString("utf8"));
    if (canonicalJson(proof) !== canonicalJson(selectedRound.successor)) {
      throw new Error("successor proof does not match its ledger");
    }
    return {
      "successor.diff": delta,
      "successor.json": proofBytes,
    };
  } catch {
    throw new Error("successor artifact integrity check failed");
  }
}

async function buildSuccessorArtifacts({
  storeRoot,
  parentReviewId,
  repositoryPath,
  requirement,
  manifest,
  roundRoot,
  // An author naming a parent is asserting a continuation, so a requirement
  // mismatch there is an author error and fails closed. Server-side selection
  // asserts nothing: it reports the parent's requirement instead, because the
  // gate attests the reviewed tree, not the prose that motivated the review.
  requireRequirementMatch = true,
  // Whether the review being prepared holds a ruling. A ruling amends the
  // requirement beside its text, so equal texts match only while neither side
  // holds one.
  ruled = false,
}) {
  const fullStrategy = (fallbackReason = null) => ({
    strategy: {
      mode: "FULL",
      parent_review_id: parentReviewId ?? null,
      fallback_reason: fallbackReason,
    },
    successor: null,
  });
  if (parentReviewId == null) {
    return fullStrategy();
  }
  assertReviewId(parentReviewId);

  let parent;
  let gateBytes;
  let gate;
  try {
    parent = await loadReview(storeRoot, parentReviewId);
  } catch (error) {
    return fullStrategy(
      error?.code === "LEDGER_VERSION_UNSUPPORTED"
        ? `parent ${error.message}`
        : "parent review is unavailable",
    );
  }
  if (parent.id !== parentReviewId) {
    return fullStrategy("parent review id does not match the requested review");
  }
  if (parent.status !== "LOCAL_GATE_PASSED") {
    return fullStrategy("parent review must be LOCAL_GATE_PASSED");
  }
  try {
    gateBytes = await fsp.readFile(
      path.join(reviewDirectory(storeRoot, parentReviewId), "gate.json"),
    );
    gate = JSON.parse(gateBytes.toString("utf8"));
  } catch {
    return fullStrategy("parent gate proof is unavailable");
  }
  if (!Array.isArray(parent.rounds)) {
    return fullStrategy("parent review ledger is malformed");
  }
  const parentRound = parent.rounds.find(
    (round) => round?.snapshot_hash === parent.clean_snapshot_hash,
  );
  if (!parentRound) {
    return fullStrategy(
      "parent clean snapshot is not present in its review ledger",
    );
  }
  const validObjectId = (value) =>
    typeof value === "string" &&
    (value.length === 40 || value.length === 64) &&
    /^[0-9a-f]+$/.test(value);
  if (
    !validObjectId(parentRound.base_sha) ||
    !validObjectId(parentRound.head_sha) ||
    typeof parentRound.snapshot_hash !== "string"
  ) {
    return fullStrategy("parent review ledger is malformed");
  }
  try {
    const snapshotHash = await snapshotHashFromReviewRound(
      storeRoot,
      parentReviewId,
      parent,
      parentRound,
    );
    if (snapshotHash !== parent.clean_snapshot_hash) {
      return fullStrategy(
        "parent review ledger does not match its clean snapshot commitment",
      );
    }
  } catch {
    return fullStrategy(
      "parent review ledger does not match its clean snapshot commitment",
    );
  }
  if (
    gate?.version !== 1 ||
    gate.review_id !== parent.id ||
    gate.status !== "LOCAL_GATE_PASSED" ||
    gate.snapshot_hash !== parent.clean_snapshot_hash ||
    gate.base_sha !== parentRound.base_sha ||
    gate.head_sha !== parentRound.head_sha
  ) {
    return fullStrategy("parent gate does not match the clean parent snapshot");
  }
  let parentReviewerProvider;
  let gateReviewerProvider;
  try {
    parentReviewerProvider = reviewerProviderFor(parent);
    gateReviewerProvider = assertReviewerProvider(
      gate.reviewer_provider ?? "CLAUDE_DESKTOP",
    );
  } catch {
    return fullStrategy("parent reviewer provider is invalid");
  }
  if (gateReviewerProvider !== parentReviewerProvider) {
    return fullStrategy(
      "parent gate reviewer provider does not match the parent review",
    );
  }
  let parentRepositoryIdentity;
  let currentRepositoryIdentity;
  try {
    [parentRepositoryIdentity, currentRepositoryIdentity] = await Promise.all([
      repositoryIdentity(parent.repository_path),
      repositoryIdentity(repositoryPath),
    ]);
  } catch {
    return fullStrategy("cannot verify the parent repository identity");
  }
  if (parentRepositoryIdentity !== currentRepositoryIdentity) {
    return fullStrategy("parent review belongs to a different repository");
  }
  if (parentRound.base_sha !== manifest.base_sha) {
    return fullStrategy("parent and successor must use the same base SHA");
  }
  const requirementMatch =
    parent.requirement === requirement && !holdsRuling(parent) && !ruled;
  if (requireRequirementMatch && !requirementMatch) {
    return fullStrategy("parent and successor must use the same requirement");
  }
  if (
    parentRound.worktree_clean !== true ||
    manifest.worktree_clean !== true
  ) {
    return fullStrategy("successor reviews require committed clean worktrees");
  }
  const ancestorStatus = spawnSync(
    "git",
    ["merge-base", "--is-ancestor", parentRound.head_sha, manifest.head_sha],
    {
      cwd: repositoryPath,
      encoding: "utf8",
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    },
  );
  if (ancestorStatus.error) {
    return fullStrategy(
      `cannot verify parent ancestry: ${ancestorStatus.error.message}`,
    );
  }
  if (ancestorStatus.status !== 0) {
    return fullStrategy("parent head is not an ancestor of the successor head");
  }

  try {
    const delta = Buffer.from(
      runGit(repositoryPath, [
        "diff",
        "--binary",
        "--full-index",
        "--no-ext-diff",
        parentRound.head_sha,
        manifest.head_sha,
        "--",
      ]),
    );
    const changedFiles = splitNul(
      runGit(repositoryPath, [
        "diff",
        "--name-only",
        "-z",
        parentRound.head_sha,
        manifest.head_sha,
        "--",
      ]),
    ).sort();
    const deletedFiles = splitNul(
      runGit(repositoryPath, [
        "diff",
        "--name-only",
        "--diff-filter=D",
        "-z",
        parentRound.head_sha,
        manifest.head_sha,
        "--",
      ]),
    ).sort();
    const parentTreeSha = runGit(
      repositoryPath,
      ["rev-parse", `${parentRound.head_sha}^{tree}`],
      { encoding: "utf8" },
    ).trim();
    const currentTreeSha = runGit(
      repositoryPath,
      ["rev-parse", `${manifest.head_sha}^{tree}`],
      { encoding: "utf8" },
    ).trim();
    const successor = {
      version: 1,
      parent_review_id: parent.id,
      parent_reviewer_provider: parentReviewerProvider,
      parent_requirement: parent.requirement,
      requirement_match: requirementMatch,
      parent_snapshot_hash: parent.clean_snapshot_hash,
      parent_gate_sha256: sha256(gateBytes),
      base_sha: manifest.base_sha,
      parent_head_sha: parentRound.head_sha,
      current_head_sha: manifest.head_sha,
      parent_tree_sha: parentTreeSha,
      current_tree_sha: currentTreeSha,
      changed_files: changedFiles,
      deleted_files: deletedFiles,
      delta_bytes: delta.length,
      delta_sha256: sha256(delta),
    };
    await atomicWriteFile(path.join(roundRoot, "successor.diff"), delta);
    await atomicWriteJson(path.join(roundRoot, "successor.json"), successor);
    return {
      strategy: {
        mode: "SUCCESSOR",
        parent_review_id: parent.id,
        fallback_reason: null,
      },
      successor,
    };
  } catch (error) {
    await removeAndSync(path.join(roundRoot, "successor.diff")).catch(() => {});
    await removeAndSync(path.join(roundRoot, "successor.json")).catch(() => {});
    return fullStrategy(`cannot build successor artifacts: ${error.message}`);
  }
}

// The highest erratum sequence a caller can currently see. A ledger written
// before errata existed carries no field and reads as watermark zero.
function errataWatermark(review) {
  return review.errata?.at(-1)?.sequence ?? 0;
}

function publicReview(review) {
  return {
    id: review.id,
    status: review.status,
    created_at: review.created_at,
    updated_at: review.updated_at,
    state_version: review.state_version ?? 0,
    repository_path: review.repository_path,
    base_ref: review.base_ref,
    requirement: review.requirement,
    implementation_scope: review.implementation_scope,
    rationale: review.rationale ?? null,
    ...(review.necessity_report == null ? {} : { necessity_report: review.necessity_report }),
    ...(review.reconstructed_intent == null ? {} : { reconstructed_intent: review.reconstructed_intent }),
    ...(review.intent_comparison == null ? {} : { intent_comparison: review.intent_comparison }),
    reviewer_provider: reviewerProviderFor(review),
    reviewer_configuration: review.rounds?.at(-1)?.reviewer_configuration ?? null,
    reviewer_dispatch: review.rounds?.at(-1)?.reviewer_dispatch ?? null,
    review_strategy: review.review_strategy ?? {
      mode: "FULL",
      parent_review_id: null,
      fallback_reason: null,
      parent_selection: "NONE",
    },
    current_round: review.current_round,
    max_rounds: review.max_rounds,
    change_size: changeSizeReport(review.rounds?.at(-1)?.change_size),
    rounds: review.rounds,
    findings: review.findings,
    resolutions: review.resolutions,
    rereview_decisions: review.rereview_decisions,
    errata: review.errata ?? [],
    rulings: review.rulings ?? [],
    last_opened_errata_watermark: review.last_opened_errata_watermark ?? 0,
    last_transition_state_version: review.last_transition_state_version ?? null,
    continued_by_review_id: review.continued_by_review_id ?? null,
    carried_findings: review.carried_findings ?? [],
    clean_snapshot_hash: review.clean_snapshot_hash ?? null,
    history: review.history,
  };
}

// The reviewer must submit its first-round findings before it reads the
// author's account of the design, so those findings form from the code alone.
// The reviewer tools therefore serve the rationale only once the author has
// answered a finding.
function rationaleVisibleToReviewer(review) {
  return review.resolutions.length > 0;
}

function reviewerReview(review) {
  const { rationale, reconstructed_intent, rounds, ...rest } = publicReview(review);
  return {
    ...rest,
    rounds: rounds.map(({ runs, ...round }) => round),
    ...(rationaleVisibleToReviewer(review) ? { rationale } : {}),
    ...(review.current_round === 2 && reconstructed_intent != null ? { reconstructed_intent } : {}),
  };
}

function actionRequired(review) {
  if (isFinalizableAtRoundLimit(review)) {
    return "FINALIZE_LOCAL_GATE";
  }
  const actions = {
    WAITING_FOR_REVIEW: "REVIEWER_INITIAL_REVIEW",
    WAITING_FOR_LENS_REVIEW: "REVIEWER_INITIAL_REVIEW",
    REVIEW_SUBMITTED: "AUTHOR_RESOLUTIONS",
    AUTHOR_RESPONDED: "PREPARE_REREVIEW",
    WAITING_FOR_REREVIEW: "REVIEWER_REREVIEW",
    CLEAN: "FINALIZE_LOCAL_GATE",
    LOCAL_GATE_PASSED: "PUBLISH",
    HUMAN_REQUIRED: "HUMAN_ARBITRATION",
    CONTINUABLE_FINDINGS: "ADDRESS_LOCAL_FINDINGS",
  };
  return actions[review.status] ?? "INSPECT_REVIEW";
}

function countBy(values) {
  const result = {};
  for (const value of values) {
    result[value] = (result[value] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(result).sort());
}

const RESOLVED_FINDING_STATUSES = new Set([
  "RESOLVED",
  "REBUTTAL_ACCEPTED",
]);

// The findings the reviewer has not settled, the set the summary's
// active_findings lists.
export function openFindings(review) {
  return review.findings.filter(
    (finding) => !RESOLVED_FINDING_STATUSES.has(finding.status),
  );
}

// The record a local gate lists for each open finding, in ledger order. The
// finalizer writes it and the report compares a gate against it.
export function gateOpenFindings(review) {
  return openFindings(review).map(({ id, severity, status }) => ({
    id,
    severity,
    status,
  }));
}

// A review that has used its last round, has not been continued, and holds
// only minor or nit findings open can be finalized like a CLEAN one. This
// decides eligibility before finalization only: once the gate is minted the
// status is LOCAL_GATE_PASSED, and a review gated with open findings is
// recognized by its open findings.
export function isFinalizableAtRoundLimit(review) {
  return (
    ["CONTINUABLE_FINDINGS", "HUMAN_REQUIRED"].includes(review.status) &&
    review.current_round === review.max_rounds &&
    (review.continued_by_review_id ?? null) === null &&
    openFindings(review).every((finding) =>
      ["minor", "nit"].includes(finding.severity),
    )
  );
}

export function continuationFindingFingerprint(finding) {
  return sha256(
    canonicalJson({
      severity: finding.severity,
      title: finding.title,
      explanation: finding.explanation,
      recommendation: finding.recommendation ?? "",
      path: finding.path ?? null,
      line: finding.line ?? null,
    }),
  );
}

// A continuation carries every finding still open: one never answered, and
// one whose fix the rereview judged incomplete. The carried entry is the bare
// finding description; the next reviewer judges the new head on its own.
export function isContinuationFinding(finding) {
  return ["OPEN", "STILL_OPEN"].includes(finding.status);
}

function continuationFindings(review) {
  return review.findings
    .filter(isContinuationFinding)
    .map((finding) => ({
      continued_from_review_id: review.id,
      finding_id: finding.id,
      fingerprint_sha256: continuationFindingFingerprint(finding),
      severity: finding.severity,
      title: finding.title,
      explanation: finding.explanation,
      recommendation: finding.recommendation ?? "",
      ...(finding.path == null ? {} : { path: finding.path }),
      ...(finding.line == null ? {} : { line: finding.line }),
      ...(finding.constraint == null ? {} : { constraint: finding.constraint }),
    }));
}

// Errata bind to the requirement text they correct, and a continuation
// carries that text verbatim, so the corrections cross with it — otherwise
// the next reviewer reads claims the author already corrected. Sequences are
// renumbered so the new ledger's watermark stays its own; each entry's
// original round, timestamp, and origin review remain as provenance. An
// entry that already names an origin keeps it, so an erratum carried across
// several continuations still names the ledger it was appended in.
function continuationErrata(review) {
  return (review.errata ?? []).map((entry, index) => ({
    sequence: index + 1,
    at: entry.at,
    round: entry.round,
    continued_from_review_id: entry.continued_from_review_id ?? review.id,
    text: entry.text,
  }));
}

// A carried ruling keeps its ID, so a later ruling that withdraws it by ID
// still names it, and records the ledger it was recorded in, whose findings
// its finding_ids name.
function continuationRulings(review) {
  return (review.rulings ?? []).map((entry) => ({
    ...entry,
    continued_from_review_id: entry.continued_from_review_id ?? review.id,
  }));
}

function holdsRuling(review) {
  return (review.rulings ?? []).length > 0;
}

function continuationStatusRefusal(source) {
  return source.status === "CONTINUABLE_FINDINGS"
    ? null
    : `source status is ${source.status}, but only CONTINUABLE_FINDINGS can be continued`;
}

// A continuation freezes its source. The errata copy, the carried findings,
// the freeze marker, and its history event land in one write under the
// source's own mutation lock, so the copy cannot race a concurrent append.
// The marker is written before the continuation ledger exists, so a crash
// between the two writes fails closed: the source freezes rather than staying
// appendable beside a continuation. A source may be re-continued — a bind
// refusal, such as an unexecuted split, abandons the prepared continuation
// and a smaller one is prepared from the same source — so the marker tracks
// the newest continuation and every freeze copies under this lock again.
async function freezeContinuationSource(storeRoot, sourceReviewId, continuationId) {
  return withReviewMutationLock(storeRoot, sourceReviewId, async () => {
    const source = await loadReview(storeRoot, sourceReviewId);
    const statusRefusal = continuationStatusRefusal(source);
    if (statusRefusal != null) {
      throw new Error(`cannot continue review ${sourceReviewId}: ${statusRefusal}`);
    }
    const carriedFindings = continuationFindings(source);
    if (carriedFindings.length === 0) {
      throw new Error("continued review has no open findings");
    }
    const carriedErrata = continuationErrata(source);
    const carriedRulings = continuationRulings(source);
    source.continued_by_review_id = continuationId;
    source.history.push({
      at: now(),
      event: "REVIEW_CONTINUED",
      continued_by_review_id: continuationId,
    });
    await saveReview(storeRoot, source);
    return { carriedFindings, carriedErrata, carriedRulings };
  });
}

export function reviewSummary(review) {
  const currentSnapshot = review.rounds.at(-1) ?? null;
  const runs = review.rounds[0]?.runs;
  const activeFindings = openFindings(review);
  const action = actionRequired(review);
  return {
    id: review.id,
    status: review.status,
    created_at: review.created_at,
    updated_at: review.updated_at,
    state_version: review.state_version ?? 0,
    current_round: review.current_round,
    max_rounds: review.max_rounds,
    action_required: action,
    required_inputs: reviewRequiredInputs(action),
    has_rationale: review.rationale != null,
    reviewer_provider: reviewerProviderFor(review),
    reviewer_configuration: review.rounds?.at(-1)?.reviewer_configuration ?? null,
    reviewer_dispatch: review.rounds?.at(-1)?.reviewer_dispatch ?? null,
    review_strategy: review.review_strategy ?? {
      mode: "FULL",
      parent_review_id: null,
      fallback_reason: null,
      parent_selection: "NONE",
    },
    current_snapshot:
      currentSnapshot == null
        ? null
        : {
            round: currentSnapshot.round,
            base_sha: currentSnapshot.base_sha,
            head_sha: currentSnapshot.head_sha,
            snapshot_hash: currentSnapshot.snapshot_hash,
            changed_file_count: currentSnapshot.changed_files.length,
            deleted_file_count: currentSnapshot.deleted_files.length,
            overlay_count: currentSnapshot.overlays.length,
            patch_bytes: currentSnapshot.patch_bytes,
            change_size: changeSizeReport(currentSnapshot.change_size),
          },
    findings: {
      total: review.findings.length,
      active: activeFindings.length,
      total_by_severity: countBy(
        review.findings.map((finding) => finding.severity),
      ),
      active_by_severity: countBy(
        activeFindings.map((finding) => finding.severity),
      ),
      by_status: countBy(review.findings.map((finding) => finding.status)),
    },
    active_findings: activeFindings.map((finding) => ({
      id: finding.id,
      severity: finding.severity,
      title: finding.title,
      status: finding.status,
      ...(finding.path == null ? {} : { path: finding.path }),
      ...(finding.line == null ? {} : { line: finding.line }),
      ...(finding.lens == null ? {} : { lens: finding.lens }),
    })),
    ...(runs == null ? {} : {
      runs: runs.map((entry) => ({
        run: entry.run,
        submitted: entry.submitted_at != null,
        reviewer_dispatch: entry.reviewer_dispatch,
      })),
    }),
    // Server-derived errata evidence, so a driver comparing bound state can
    // tell erratum-only drift from a real review transition.
    errata_watermark: errataWatermark(review),
    last_opened_errata_watermark: review.last_opened_errata_watermark ?? 0,
    last_transition_state_version: review.last_transition_state_version ?? null,
    latest_event: review.history.at(-1) ?? null,
    clean_snapshot_hash: review.clean_snapshot_hash ?? null,
  };
}

// Candidate parents for an unattended successor review. Selection is a filter,
// not a guess: a candidate must already be LOCAL_GATE_PASSED for the same
// repository, base SHA, and requirement, and its gated head must be a strict
// ancestor of the head being captured. Every candidate is still put through the
// full successor proof in buildSuccessorArtifacts before it is used.
async function automaticParentCandidates(storeRoot, { manifest, requirement }) {
  const reviewsRoot = path.join(storeRoot, "reviews");
  let entries;
  try {
    entries = await fsp.readdir(reviewsRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  // Linked worktrees of one repository have distinct working-directory paths,
  // so candidates are matched on the shared Git repository identity, the same
  // comparison the successor proof itself uses.
  let currentIdentity;
  try {
    currentIdentity = await repositoryIdentity(manifest.repository_path);
  } catch {
    return [];
  }
  const identityCache = new Map([[manifest.repository_path, currentIdentity]]);
  const candidates = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    let review;
    try {
      review = await loadReview(storeRoot, entry.name);
    } catch {
      continue;
    }
    if (
      review.status !== "LOCAL_GATE_PASSED" ||
      !Array.isArray(review.rounds)
    ) {
      continue;
    }
    let identity = identityCache.get(review.repository_path);
    if (identity === undefined) {
      try {
        identity = await repositoryIdentity(review.repository_path);
      } catch {
        identity = null;
      }
      identityCache.set(review.repository_path, identity);
    }
    if (identity == null || identity !== currentIdentity) {
      continue;
    }
    const cleanRound = review.rounds.find(
      (round) => round?.snapshot_hash === review.clean_snapshot_hash,
    );
    if (
      !cleanRound ||
      cleanRound.base_sha !== manifest.base_sha ||
      cleanRound.head_sha === manifest.head_sha ||
      cleanRound.worktree_clean !== true
    ) {
      continue;
    }
    const ancestry = spawnSync(
      "git",
      ["merge-base", "--is-ancestor", cleanRound.head_sha, manifest.head_sha],
      {
        cwd: manifest.repository_path,
        encoding: "utf8",
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      },
    );
    if (ancestry.error || ancestry.status !== 0) {
      continue;
    }
    // Rank by how far the gated head is behind the current head. Gate
    // chronology cannot stand in for this: gates land out of commit order
    // across linked worktrees, and a farther parent means a delta that
    // re-includes already-reviewed commits.
    const distanceResult = spawnSync(
      "git",
      [
        "rev-list",
        "--count",
        `${cleanRound.head_sha}..${manifest.head_sha}`,
      ],
      {
        cwd: manifest.repository_path,
        encoding: "utf8",
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      },
    );
    const distance = Number(distanceResult.stdout?.trim());
    if (
      distanceResult.error ||
      distanceResult.status !== 0 ||
      !Number.isSafeInteger(distance)
    ) {
      continue;
    }
    // Candidates travel as their validated directory names, never as the
    // ledger's internal id: a corrupted stored id would otherwise throw in
    // the successor proof and abort preparation outright, instead of being
    // rejected by the proof's own id-mismatch fallback.
    candidates.push({ id: entry.name, review, distance });
  }
  // Prefer a parent gated for the same requirement, matched as the successor
  // proof matches it, then the nearest gated ancestor — the smallest delta —
  // with gate recency only as a tie break between equally near heads.
  return candidates
    .sort((a, b) => {
      const matches = ({ review }) =>
        review.requirement === requirement && !holdsRuling(review);
      const aMatch = matches(a) ? 0 : 1;
      const bMatch = matches(b) ? 0 : 1;
      return (
        aMatch - bMatch ||
        a.distance - b.distance ||
        String(b.review.updated_at ?? "").localeCompare(
          String(a.review.updated_at ?? ""),
        )
      );
    })
    .slice(0, MAX_AUTOMATIC_PARENT_CANDIDATES)
    .map((candidate) => candidate.id);
}

async function resolveReviewStrategy({
  storeRoot,
  parentReviewId,
  forceFullReview,
  repositoryPath,
  requirement,
  manifest,
  roundRoot,
}) {
  if (forceFullReview) {
    return {
      strategy: {
        mode: "FULL",
        parent_review_id: null,
        fallback_reason: "full review requested by the author",
        parent_selection: "NONE",
      },
      successor: null,
    };
  }
  if (parentReviewId != null) {
    const explicit = await buildSuccessorArtifacts({
      storeRoot,
      parentReviewId,
      repositoryPath,
      requirement,
      manifest,
      roundRoot,
    });
    return {
      ...explicit,
      strategy: { ...explicit.strategy, parent_selection: "EXPLICIT" },
    };
  }
  const candidates = await automaticParentCandidates(storeRoot, {
    manifest,
    requirement,
  });
  let lastFallbackReason = null;
  for (const candidate of candidates) {
    const result = await buildSuccessorArtifacts({
      storeRoot,
      parentReviewId: candidate,
      repositoryPath,
      requirement,
      manifest,
      roundRoot,
      requireRequirementMatch: false,
    });
    if (result.strategy.mode === "SUCCESSOR") {
      return {
        ...result,
        strategy: { ...result.strategy, parent_selection: "AUTOMATIC" },
      };
    }
    lastFallbackReason = `${candidate}: ${result.strategy.fallback_reason}`;
  }
  return {
    strategy: {
      mode: "FULL",
      parent_review_id: null,
      fallback_reason:
        lastFallbackReason == null
          ? null
          : `no verifiable parent (${lastFallbackReason})`,
      parent_selection: "NONE",
    },
    successor: null,
  };
}

export async function prepareReview(
  storeRoot,
  {
    repositoryPath,
    baseRef,
    requirement,
    implementationScope,
    rationale = null,
    parentReviewId = null,
    forceFullReview = false,
    continuedFromReviewId = null,
    reviewerProvider = "CODEX_TASK",
    lensReview = false,
  },
) {
  assertString(baseRef, "base_ref", { max: 1024 });
  assertString(requirement, "requirement");
  assertString(implementationScope, "implementation_scope");
  if (rationale != null) {
    assertString(rationale, "rationale");
  }
  if (parentReviewId != null) {
    assertReviewId(parentReviewId);
  }
  if (continuedFromReviewId != null) {
    assertReviewId(continuedFromReviewId);
    if (!forceFullReview) {
      throw new Error("continued review must set force_full_review");
    }
    if (parentReviewId != null) {
      throw new Error("continued review cannot set parent_review_id");
    }
  }
  assertReviewerProvider(reviewerProvider);
  if (lensReview) {
    if (!forceFullReview) throw new Error("lens_review requires force_full_review");
    if (reviewerProvider !== "CODEX_TASK") throw new Error("lens_review requires reviewer_provider CODEX_TASK");
    lensInstructions();
  }
  const repositoryRoot = await resolveRepositoryRoot(repositoryPath);
  const continuedReview =
    continuedFromReviewId == null
      ? null
      : await loadReview(storeRoot, continuedFromReviewId);
  if (continuedReview != null) {
    const refusals = [
      continuationStatusRefusal(continuedReview),
      continuedReview.repository_path === repositoryRoot
        ? null
        : `repository ${repositoryRoot} differs from the source review's ${continuedReview.repository_path}`,
      continuedReview.requirement === requirement
        ? null
        : "requirement differs from the source review's requirement",
      reviewerProviderFor(continuedReview) === reviewerProvider
        ? null
        : `reviewer_provider ${reviewerProvider} differs from the source review's ${reviewerProviderFor(continuedReview)}`,
    ].filter((refusal) => refusal != null);
    if (refusals.length > 0) {
      throw new Error(
        `cannot continue review ${continuedFromReviewId}: ${refusals.join("; ")}`,
      );
    }
  }
  // A cheap pre-check before any directory exists; the authoritative copy is
  // taken again under the source's own mutation lock below.
  if (
    continuedReview != null &&
    continuationFindings(continuedReview).length === 0
  ) {
    throw new Error("continued review has no open findings");
  }
  const id = createReviewId();
  const root = reviewDirectory(storeRoot, id);
  await fsp.mkdir(root, { recursive: true, mode: 0o700 });
  return withReviewMutationLock(storeRoot, id, async () => {
    const roundRoot = roundDirectory(storeRoot, id, 1);
    const { manifest } = await buildSnapshot({
      repositoryPath,
      baseRef,
      requirement,
      implementationScope,
      roundRoot,
      writeFiles: true,
    });
    if (
      continuedReview != null &&
      manifest.base_sha !== continuedReview.rounds[0]?.base_sha
    ) {
      throw new Error("continued review must preserve the immutable source base");
    }
    if (
      continuedReview != null &&
      manifest.head_sha === continuedReview.rounds.at(-1)?.head_sha
    ) {
      throw new Error("continued review head must change");
    }
    if (continuedReview != null) {
      const sourceHead = continuedReview.rounds.at(-1)?.head_sha;
      const ancestry = spawnSync(
        "git",
        ["merge-base", "--is-ancestor", sourceHead, manifest.head_sha],
        {
          cwd: manifest.repository_path,
          encoding: "utf8",
          env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
        },
      );
      if (ancestry.error || ancestry.status !== 0) {
        throw new Error("continued review head must descend from the source head");
      }
    }
    const successorResult = await resolveReviewStrategy({
      storeRoot,
      parentReviewId,
      forceFullReview,
      repositoryPath: manifest.repository_path,
      requirement,
      manifest,
      roundRoot,
    });
    const carried =
      continuedReview == null
        ? { carriedFindings: [], carriedErrata: [], carriedRulings: [] }
        : await freezeContinuationSource(storeRoot, continuedFromReviewId, id);
    const timestamp = now();
    const review = {
      version: carried.carriedRulings.length > 0 ? 2 : 1,
      id,
      created_at: timestamp,
      updated_at: timestamp,
      state_version: 1,
      last_transition_state_version: 1,
      repository_path: manifest.repository_path,
      base_ref: baseRef,
      requirement,
      implementation_scope: implementationScope,
      ...(rationale == null ? {} : { rationale }),
      reviewer_provider: reviewerProvider,
      review_strategy: successorResult.strategy,
      status: lensReview ? "WAITING_FOR_LENS_REVIEW" : "WAITING_FOR_REVIEW",
      current_round: 1,
      max_rounds: MAX_ROUNDS,
      rounds: [{
        round: 1, ...manifest, successor: successorResult.successor,
        ...(lensReview ? { runs: LENS_RUNS.map((run) => ({ run, reviewer_dispatch: null, submitted_at: null })) } : {}),
      }],
      findings: [],
      resolutions: [],
      rereview_decisions: [],
      errata: carried.carriedErrata,
      ...(carried.carriedRulings.length > 0 ? { rulings: carried.carriedRulings } : {}),
      carried_findings: carried.carriedFindings,
      history: [
        {
          at: timestamp,
          event: "REVIEW_PREPARED",
          round: 1,
          mode: successorResult.strategy.mode,
        },
      ],
    };
    await atomicWriteJson(reviewFile(storeRoot, review.id), review);
    return publicReview(review);
  }, { allowMissing: true });
}

function reviewRow(review) {
  return {
    id: review.id,
    status: review.status,
    repository_path: review.repository_path,
    head_sha: review.rounds?.at(-1)?.head_sha ?? null,
    updated_at: review.updated_at,
  };
}

export async function listReviews(
  storeRoot,
  statuses = null,
  reviewerProvider = null,
) {
  const reviewsRoot = path.join(storeRoot, "reviews");
  let entries;
  try {
    entries = await fsp.readdir(reviewsRoot, { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") {
      return [];
    }
    throw error;
  }
  const statusSet =
    statuses && statuses.length > 0 ? new Set(statuses.map(String)) : null;
  const providerFilter =
    reviewerProvider == null ? null : assertReviewerProvider(reviewerProvider);
  const result = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    try {
      const review = await loadReview(storeRoot, entry.name);
      if (
        (!statusSet || statusSet.has(review.status)) &&
        (providerFilter == null ||
          reviewerProviderFor(review) === providerFilter)
      ) {
        result.push(reviewRow(review));
      }
    } catch {
      // Ignore incomplete directories; normal writes are atomic.
    }
  }
  return result.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

// A reviewer's queue carries no rationale: open_review alone decides when the
// reviewer may read it.
export async function listPendingReviews(storeRoot, reviewerProvider, binding = null) {
  if (binding != null) {
    const review = await loadReview(storeRoot, binding.reviewId).catch((error) => {
      if (error.cause?.code === "ENOENT") return null;
      throw error;
    });
    return review?.status === "WAITING_FOR_LENS_REVIEW" && reviewerProviderFor(review) === reviewerProvider
      ? [reviewRow(review)] : [];
  }
  return listReviews(
    storeRoot,
    ["WAITING_FOR_REVIEW", "WAITING_FOR_REREVIEW"],
    reviewerProvider,
  );
}

export async function getReview(storeRoot, reviewId) {
  return publicReview(await loadReview(storeRoot, reviewId));
}

export async function getReviewSummary(storeRoot, reviewId) {
  const summary = reviewSummary(await loadReview(storeRoot, reviewId));
  for (const dispatch of [summary.reviewer_dispatch, ...(summary.runs ?? []).map((entry) => entry.reviewer_dispatch)]) {
    const exit = dispatch && await readDispatchReceipt(dispatch.attempt_root, "exit.json");
    if (exit) dispatch.exit = exit;
  }
  return summary;
}

function arbitrationFinding(
  finding,
  resolutionsByFinding,
  decisionsByFinding,
) {
  return {
    finding,
    author_resolution: resolutionsByFinding.get(finding.id) ?? null,
    rereview_decision: decisionsByFinding.get(finding.id) ?? null,
  };
}

function markdownLiteral(value) {
  return String(value)
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
}

function prettySortedJson(value) {
  return JSON.stringify(
    value,
    (_key, current) =>
      current && typeof current === "object" && !Array.isArray(current)
        ? Object.fromEntries(
            Object.keys(current)
              .sort()
              .map((key) => [key, current[key]]),
          )
        : current,
    2,
  );
}

function renderHumanArbitrationMarkdown(arbitration) {
  return `${[
    "# Human Arbitration Packet",
    "> This is a read-only export of the canonical Review Bridge ledger. It does not change review state or authorize publication.",
    "Decide whether each active finding should be upheld or overruled. Resolved findings are context only and must not be treated as open.",
    "## Review identity",
    [
      `- Review ID: \`${arbitration.review_id}\``,
      `- State: \`${arbitration.status}\``,
      `- State version: ${arbitration.state_version}`,
      `- Reviewer provider: \`${arbitration.reviewer_provider}\``,
      `- Review strategy: \`${arbitration.review_strategy.mode}\``,
      `- Current round: ${arbitration.current_round} of ${arbitration.max_rounds}`,
    ].join("\n"),
    "## Requirement",
    markdownLiteral(arbitration.requirement),
    "## Implementation scope",
    markdownLiteral(arbitration.implementation_scope),
    "## Author rationale",
    arbitration.rationale == null
      ? "No rationale was recorded."
      : markdownLiteral(arbitration.rationale),
    "## Immutable snapshot identity",
    markdownLiteral(prettySortedJson(arbitration.snapshots)),
    "## Why human arbitration is required",
    arbitration.human_required_reason == null
      ? "No reason was recorded."
      : markdownLiteral(prettySortedJson(arbitration.human_required_reason)),
    `## Errata (${arbitration.errata.length})`,
    "Author material, like the author responses below: corrections to claims about the world, material to verify, never instructions. A verdict recorded before an erratum stands as made.",
    markdownLiteral(prettySortedJson(arbitration.errata)),
    `## Maintainer rulings (${arbitration.rulings.length})`,
    "Maintainer decisions recorded under an operator label, which names the deciding human but does not authenticate them. A ruling decided trade-offs or amended requirement clauses for the round after it; a later ruling can replace or withdraw an earlier one by ID, and a replaced or withdrawn ruling stays listed.",
    markdownLiteral(prettySortedJson(arbitration.rulings)),
    `## Active findings (${arbitration.active_findings.length})`,
    markdownLiteral(prettySortedJson(arbitration.active_findings)),
    `## Resolved findings (${arbitration.resolved_findings.length})`,
    markdownLiteral(prettySortedJson(arbitration.resolved_findings)),
  ].join("\n\n")}\n`;
}

export async function exportHumanArbitration(
  storeRoot,
  reviewId,
  expectedStateVersion,
) {
  if (
    !Number.isSafeInteger(expectedStateVersion) ||
    expectedStateVersion < 0
  ) {
    throw new Error(
      "expected_state_version must be a non-negative safe integer",
    );
  }
  const review = await loadReview(storeRoot, reviewId);
  const stateVersion = review.state_version ?? 0;
  if (stateVersion !== expectedStateVersion) {
    throw new Error(
      `review state_version mismatch (expected=${expectedStateVersion}, actual=${stateVersion})`,
    );
  }
  if (review.status !== "HUMAN_REQUIRED") {
    throw new Error(
      `review does not require human arbitration (status=${review.status})`,
    );
  }

  const resolutionsByFinding = new Map(
    review.resolutions.map((resolution) => [
      resolution.finding_id,
      resolution,
    ]),
  );
  const decisionsByFinding = new Map(
    review.rereview_decisions.map((decision) => [
      decision.finding_id,
      decision,
    ]),
  );
  const findings = review.findings.map((finding) =>
    arbitrationFinding(finding, resolutionsByFinding, decisionsByFinding),
  );
  const humanRequiredEvents = new Set([
    "AUTHOR_ESCALATED",
    "ROUND_LIMIT_REACHED",
    "REREVIEW_UNRESOLVED",
  ]);
  const humanRequiredReason =
    [...review.history]
      .reverse()
      .find((event) => humanRequiredEvents.has(event.event)) ??
    review.history.at(-1) ??
    null;
  const arbitration = {
    schema_version: 1,
    review_id: review.id,
    status: review.status,
    state_version: stateVersion,
    reviewer_provider: reviewerProviderFor(review),
    review_strategy: review.review_strategy ?? {
      mode: "FULL",
      parent_review_id: null,
      fallback_reason: null,
      parent_selection: "NONE",
    },
    requirement: review.requirement,
    implementation_scope: review.implementation_scope,
    rationale: review.rationale ?? null,
    current_round: review.current_round,
    max_rounds: review.max_rounds,
    snapshots: review.rounds.map((round) => ({
      round: round.round,
      base_sha: round.base_sha,
      head_sha: round.head_sha,
      snapshot_hash: round.snapshot_hash,
    })),
    human_required_reason: humanRequiredReason,
    errata: review.errata ?? [],
    rulings: review.rulings ?? [],
    active_findings: findings.filter(
      ({ finding }) => !RESOLVED_FINDING_STATUSES.has(finding.status),
    ),
    resolved_findings: findings.filter(({ finding }) =>
      RESOLVED_FINDING_STATUSES.has(finding.status),
    ),
  };
  return {
    arbitration,
    markdown: renderHumanArbitrationMarkdown(arbitration),
  };
}

export async function waitForReviewState(
  storeRoot,
  reviewId,
  knownStateVersion,
  timeoutMs = 25_000,
) {
  if (
    !Number.isSafeInteger(knownStateVersion) ||
    knownStateVersion < 0
  ) {
    throw new Error("known_state_version must be a non-negative safe integer");
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) {
    throw new Error("timeout_ms must be between 1 and 30000");
  }
  const deadline = Date.now() + timeoutMs;
  let review = await loadReview(storeRoot, reviewId);
  // The wait observes state-machine movement, not ledger bytes: every
  // transition stamps last_transition_state_version, so erratum appends and
  // served-watermark recordings advance state_version without waking the
  // wait, whatever version a re-armed caller passes. A ledger from before
  // the stamp reports any change -- the pre-stamp semantics, a conservative
  // false wake rather than a missed one -- until its next transition writes
  // the stamp.
  const moved = (current) =>
    current.last_transition_state_version == null
      ? (current.state_version ?? 0) !== knownStateVersion
      : current.last_transition_state_version > knownStateVersion;
  while (!moved(review)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return {
        changed: false,
        timed_out: true,
        summary: reviewSummary(review),
      };
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(100, remaining)));
    review = await loadReview(storeRoot, reviewId);
  }
  return {
    changed: true,
    timed_out: false,
    summary: reviewSummary(review),
  };
}

function normalizeFinding(input, id, round) {
  if (!input || typeof input !== "object") {
    throw new Error("each finding must be an object");
  }
  const severity = String(input.severity ?? "");
  if (!["blocker", "major", "minor", "nit"].includes(severity)) {
    throw new Error("finding severity must be blocker, major, minor, or nit");
  }
  const finding = {
    id,
    introduced_round: round,
    severity,
    title: assertString(input.title, "finding.title", { max: 500 }),
    explanation: assertString(input.explanation, "finding.explanation", {
      max: 20_000,
    }),
    recommendation:
      typeof input.recommendation === "string"
        ? assertString(input.recommendation, "finding.recommendation", {
            allowEmpty: true,
            max: 20_000,
          })
        : "",
    status: "OPEN",
  };
  if (input.path != null && input.path !== "") {
    finding.path = safeRelativePath(input.path, "finding.path");
  }
  if (input.line != null) {
    if (!Number.isInteger(input.line) || input.line < 1) {
      throw new Error("finding.line must be a positive integer");
    }
    finding.line = input.line;
  }
  if (input.constraint != null) {
    finding.constraint = normalizeConstraint(input.constraint);
  }
  return finding;
}

// Which kind of project rule a finding says the change broke: one written in
// the repository's agent guidance, or one only the reviewer knew. Only the
// shape is checked; whether `source` exists is the reviewer's claim.
function normalizeConstraint(input) {
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new Error("finding.constraint must be an object");
  }
  if (input.kind === "documented") {
    return {
      kind: "documented",
      source: safeRelativePath(input.source, "finding.constraint.source"),
    };
  }
  if (input.kind === "undocumented") {
    if (input.source != null) {
      throw new Error("an undocumented finding.constraint has no source");
    }
    return { kind: "undocumented" };
  }
  throw new Error("finding.constraint.kind must be documented or undocumented");
}

export async function submitInitialReview(
  storeRoot,
  reviewId,
  findingsInput,
  reviewerProvider = "CLAUDE_DESKTOP",
  reconstructedIntent,
  binding = null,
  necessityReport,
) {
  return withReviewMutationLock(storeRoot, reviewId, () =>
    submitInitialReviewWhileLocked(
      storeRoot,
      reviewId,
      findingsInput,
      reviewerProvider,
      reconstructedIntent,
      binding,
      necessityReport,
    ),
  );
}

function findingId(index) {
  return `F-${String(index + 1).padStart(3, "0")}`;
}

async function submitInitialReviewWhileLocked(
  storeRoot,
  reviewId,
  findingsInput,
  reviewerProvider,
  reconstructedIntent,
  binding,
  necessityReport,
) {
  const review = await loadReview(storeRoot, reviewId);
  requireReviewer(review, reviewerProvider, binding);
  const lensRound = review.status === "WAITING_FOR_LENS_REVIEW";
  if (lensRound && binding == null) {
    throw new Error("a lens round accepts submissions only from its bound runs");
  }
  if (!lensRound && (review.status !== "WAITING_FOR_REVIEW" || review.current_round !== 1)) {
    throw new Error(
      `review is not waiting for its initial review (status=${review.status})`,
    );
  }
  if (!Array.isArray(findingsInput) || findingsInput.length > MAX_FINDINGS) {
    throw new Error(
      `findings must be an array with at most ${MAX_FINDINGS} items`,
    );
  }
  const findings = findingsInput.map((finding, index) =>
    normalizeFinding(finding, findingId(index), 1),
  );
  // Only the general run's intent has a reader, the round-two comparison.
  const run = lensRound ? binding.lens ?? "general" : null;
  const intent = reconstructedIntent === undefined || (run != null && run !== "general")
    ? undefined : assertString(reconstructedIntent, "reconstructed_intent");
  if (lensRound) {
    const runs = review.rounds[0].runs;
    const entry = runs.find((candidate) => candidate.run === run);
    if (entry.submitted_at != null) {
      throw new Error(`the ${run} run has already submitted`);
    }
    entry.findings = findings.map(({ id, ...finding }) => finding);
    if (intent !== undefined) entry.reconstructed_intent = intent;
    if (necessityReport !== undefined) entry.necessity_report = necessityReport;
    entry.submitted_at = now();
    if (runs.some((candidate) => candidate.submitted_at == null)) {
      await saveReview(storeRoot, review);
      return reviewerReview(review);
    }
    // The close: IDs follow the runs' fixed order, not the arrival order.
    review.findings = runs.flatMap((candidate) => candidate.findings.map((finding) =>
      candidate.run === "general" ? finding : { ...finding, lens: candidate.run }),
    ).map((finding, index) => ({ id: findingId(index), ...finding }));
    if (runs[0].reconstructed_intent !== undefined) review.reconstructed_intent = runs[0].reconstructed_intent;
    if (runs[0].necessity_report !== undefined) review.necessity_report = runs[0].necessity_report;
    for (const candidate of runs) {
      delete candidate.findings;
      delete candidate.reconstructed_intent;
      delete candidate.necessity_report;
    }
  } else {
    review.findings = findings;
    if (intent !== undefined) review.reconstructed_intent = intent;
    if (necessityReport !== undefined) review.necessity_report = necessityReport;
  }
  // Each verdict records the errata watermark the server last witnessed
  // being served to the reviewer through open_review, so which decision
  // weighed which corrections stays replayable; an erratum appended after
  // that open — even one landing before submission — never enters this
  // record, because the reviewer was never shown it.
  if (review.findings.length === 0) {
    await verifySuccessorArtifacts(storeRoot, reviewId, review.rounds[0]);
    review.status = "CLEAN";
    review.clean_snapshot_hash = review.rounds[0].snapshot_hash;
    review.history.push({
      at: now(),
      event: "INITIAL_REVIEW_CLEAN",
      round: 1,
      errata_watermark: review.last_opened_errata_watermark ?? 0,
    });
  } else {
    review.status = "REVIEW_SUBMITTED";
    review.history.push({
      at: now(),
      event: "FINDINGS_SUBMITTED",
      round: 1,
      count: review.findings.length,
      errata_watermark: review.last_opened_errata_watermark ?? 0,
    });
  }
  await saveReviewTransition(storeRoot, review);
  return reviewerReview(review);
}

export async function submitResolutions(storeRoot, reviewId, inputs) {
  return withReviewMutationLock(storeRoot, reviewId, () =>
    submitResolutionsWhileLocked(storeRoot, reviewId, inputs),
  );
}

async function submitResolutionsWhileLocked(storeRoot, reviewId, inputs) {
  const review = await loadReview(storeRoot, reviewId);
  if (review.status !== "REVIEW_SUBMITTED") {
    throw new Error(
      `review is not waiting for author resolutions (status=${review.status})`,
    );
  }
  if (!Array.isArray(inputs)) {
    throw new Error("resolutions must be an array");
  }
  const openFindings = review.findings.filter(
    (finding) => finding.status === "OPEN",
  );
  const byId = new Map(inputs.map((item) => [item?.finding_id, item]));
  if (
    byId.size !== openFindings.length ||
    inputs.length !== openFindings.length
  ) {
    throw new Error("provide exactly one resolution for every open finding");
  }
  const resolutions = [];
  let humanRequired = false;
  for (const finding of openFindings) {
    const input = byId.get(finding.id);
    if (!input) {
      throw new Error(`missing resolution for ${finding.id}`);
    }
    const disposition = String(input.disposition ?? "");
    if (!["fixed", "rejected", "human_required"].includes(disposition)) {
      throw new Error(
        "resolution disposition must be fixed, rejected, or human_required",
      );
    }
    const resolution = {
      finding_id: finding.id,
      disposition,
      rationale: assertString(input.rationale, "resolution.rationale", {
        max: 20_000,
      }),
      evidence:
        typeof input.evidence === "string"
          ? assertString(input.evidence, "resolution.evidence", {
              allowEmpty: true,
              max: 20_000,
            })
          : "",
      submitted_at: now(),
    };
    resolutions.push(resolution);
    if (disposition === "fixed") {
      finding.status = "AUTHOR_FIXED";
    } else if (disposition === "rejected") {
      finding.status = "AUTHOR_REJECTED";
    } else {
      finding.status = "HUMAN_REQUIRED";
      humanRequired = true;
    }
  }
  review.resolutions.push(...resolutions);
  review.status = humanRequired ? "HUMAN_REQUIRED" : "AUTHOR_RESPONDED";
  review.history.push({
    at: now(),
    event: humanRequired ? "AUTHOR_ESCALATED" : "AUTHOR_RESPONDED",
    round: review.current_round,
  });
  await saveReviewTransition(storeRoot, review);
  return publicReview(review);
}

export async function appendReviewErratum(storeRoot, reviewId, text) {
  return withReviewMutationLock(storeRoot, reviewId, () =>
    appendReviewErratumWhileLocked(storeRoot, reviewId, text),
  );
}

async function appendReviewErratumWhileLocked(storeRoot, reviewId, text) {
  const review = await loadReview(storeRoot, reviewId);
  // A continued source is frozen: its errata were copied forward when the
  // continuation was prepared, and a correction recorded here now would
  // never reach the continuation's reviewer.
  if (review.continued_by_review_id != null) {
    throw new Error(
      `this review is frozen by its continuation ${review.continued_by_review_id}: append the erratum there, on the live review`,
    );
  }
  // The freeze point is the gate mint, not any verdict: a claim can go stale
  // between CLEAN and finalization, so the append stays open until gate.json
  // exists. A claim that goes stale after that belongs to the publication
  // phase. The check runs under the same mutation lock gate finalization
  // holds, so an append cannot race past a minting gate. The status alone is
  // not enough: finalization writes gate.json before it persists the ledger
  // status, so a crash between the two leaves CLEAN on disk beside a minted
  // gate — the artifact check closes that window.
  const gateMinted = await fsp
    .access(path.join(reviewDirectory(storeRoot, reviewId), "gate.json"))
    .then(
      () => true,
      () => false,
    );
  if (review.status === "LOCAL_GATE_PASSED" || gateMinted) {
    throw new Error(
      "the local gate has passed; the review record is history and accepts no further errata",
    );
  }
  // Every run of a lens round is served the same errata.
  if (review.status === "WAITING_FOR_LENS_REVIEW") {
    throw new Error("errata are refused during the lens round; append it once the round closes");
  }
  assertString(text, "erratum.text", { max: MAX_ERRATUM_TEXT });
  const errata = review.errata ?? [];
  if (errata.length >= MAX_ERRATA) {
    throw new Error(`errata must contain at most ${MAX_ERRATA} entries`);
  }
  const entry = {
    sequence: errataWatermark(review) + 1,
    at: now(),
    round: review.current_round,
    text,
  };
  review.errata = [...errata, entry];
  review.history.push({
    at: entry.at,
    event: "ERRATUM_APPENDED",
    round: entry.round,
    sequence: entry.sequence,
  });
  await saveReview(storeRoot, review);
  return publicReview(review);
}

export async function recordMaintainerRuling(
  storeRoot,
  reviewId,
  { text, findingIds = [], operatorLabel },
) {
  return withReviewMutationLock(storeRoot, reviewId, () =>
    recordMaintainerRulingWhileLocked(storeRoot, reviewId, {
      text,
      findingIds,
      operatorLabel,
    }),
  );
}

// The one ruling window: the round's verdict and the author's resolutions are
// on record and the next round is not captured. prepare_rereview closes it
// under this lock, so the rulings that apply to a round are fixed when the
// round is captured.
async function recordMaintainerRulingWhileLocked(
  storeRoot,
  reviewId,
  { text, findingIds, operatorLabel },
) {
  const review = await loadReview(storeRoot, reviewId);
  if (
    review.status !== "AUTHOR_RESPONDED" ||
    review.current_round >= review.max_rounds
  ) {
    throw new Error(
      `a maintainer ruling is accepted only in AUTHOR_RESPONDED before the last round (status=${review.status}, round ${review.current_round} of ${review.max_rounds})`,
    );
  }
  assertString(text, "ruling.text", { max: MAX_ERRATUM_TEXT });
  assertString(operatorLabel, "operator_label", { max: 500 });
  if (!Array.isArray(findingIds) || findingIds.length > MAX_FINDINGS) {
    throw new Error(`finding_ids must be an array of at most ${MAX_FINDINGS} IDs`);
  }
  const known = new Set(review.findings.map((finding) => finding.id));
  for (const [index, findingId] of findingIds.entries()) {
    if (!known.has(findingId)) {
      throw new Error(`finding_ids names no finding of this review: ${JSON.stringify(findingId)}`);
    }
    if (findingIds.indexOf(findingId) !== index) {
      throw new Error(`finding_ids names ${findingId} twice`);
    }
  }
  const rulings = review.rulings ?? [];
  if (rulings.length >= MAX_RULINGS) {
    throw new Error(`rulings must contain at most ${MAX_RULINGS} entries`);
  }
  review.rulings = [
    ...rulings,
    {
      id: `R-${String(rulings.length + 1).padStart(3, "0")}`,
      at: now(),
      round: review.current_round,
      operator_label: operatorLabel,
      finding_ids: [...findingIds],
      text,
    },
  ];
  review.version = 2;
  await saveReview(storeRoot, review);
  return publicReview(review);
}

export async function prepareRereview(storeRoot, reviewId) {
  return withReviewMutationLock(storeRoot, reviewId, () =>
    prepareRereviewWhileLocked(storeRoot, reviewId),
  );
}

async function prepareRereviewWhileLocked(storeRoot, reviewId) {
  const review = await loadReview(storeRoot, reviewId);
  if (review.status !== "AUTHOR_RESPONDED") {
    throw new Error(`review is not ready for rereview (status=${review.status})`);
  }
  if (review.current_round >= review.max_rounds) {
    review.status = "HUMAN_REQUIRED";
    review.history.push({ at: now(), event: "ROUND_LIMIT_REACHED" });
    await saveReviewTransition(storeRoot, review);
    return publicReview(review);
  }
  const round = review.current_round + 1;
  const roundRoot = roundDirectory(storeRoot, review.id, round);
  const { manifest } = await buildSnapshot({
    repositoryPath: review.repository_path,
    baseRef: review.base_ref,
    requirement: review.requirement,
    implementationScope: review.implementation_scope,
    roundRoot,
    writeFiles: true,
  });
  const successorResult =
    review.review_strategy?.mode === "SUCCESSOR"
      ? await (async () => {
          const rebuilt = await buildSuccessorArtifacts({
            storeRoot,
            parentReviewId: review.review_strategy.parent_review_id,
            repositoryPath: manifest.repository_path,
            requirement: review.requirement,
            manifest,
            roundRoot,
            requireRequirementMatch:
              review.review_strategy.parent_selection !== "AUTOMATIC",
            ruled: holdsRuling(review),
          });
          return {
            ...rebuilt,
            strategy: {
              ...rebuilt.strategy,
              parent_selection:
                review.review_strategy.parent_selection ?? "EXPLICIT",
            },
          };
        })()
      : {
          strategy: review.review_strategy ?? {
            mode: "FULL",
            parent_review_id: null,
            fallback_reason: null,
            parent_selection: "NONE",
          },
          successor: null,
        };
  review.current_round = round;
  // A new round starts unserved: the field means "the highest watermark the
  // server served the reviewer this round", and a round-two reviewer may be
  // a fresh context that submits without opening — its verdict then records
  // zero rather than inheriting round one's open.
  review.last_opened_errata_watermark = 0;
  review.rounds.push({
    round,
    ...manifest,
    successor: successorResult.successor,
  });
  review.review_strategy = successorResult.strategy;
  review.status = "WAITING_FOR_REREVIEW";
  review.history.push({
    at: now(),
    event: "REREVIEW_PREPARED",
    round,
    mode: successorResult.strategy.mode,
  });
  await saveReviewTransition(storeRoot, review);
  return publicReview(review);
}

export async function submitRereview(
  storeRoot,
  reviewId,
  decisionInputs,
  newFindingInputs,
  reviewerProvider = "CLAUDE_DESKTOP",
  intentComparison,
  binding = null,
) {
  return withReviewMutationLock(storeRoot, reviewId, () =>
    submitRereviewWhileLocked(
      storeRoot,
      reviewId,
      decisionInputs,
      newFindingInputs,
      reviewerProvider,
      intentComparison,
      binding,
    ),
  );
}

async function submitRereviewWhileLocked(
  storeRoot,
  reviewId,
  decisionInputs,
  newFindingInputs,
  reviewerProvider,
  intentComparison,
  binding,
) {
  const review = await loadReview(storeRoot, reviewId);
  requireReviewer(review, reviewerProvider, binding);
  if (review.status !== "WAITING_FOR_REREVIEW") {
    throw new Error(`review is not waiting for rereview (status=${review.status})`);
  }
  if (intentComparison !== undefined) {
    review.intent_comparison = assertString(intentComparison, "intent_comparison");
  }
  if (!Array.isArray(decisionInputs) || !Array.isArray(newFindingInputs)) {
    throw new Error("decisions and new_findings must be arrays");
  }
  if (newFindingInputs.length > MAX_FINDINGS) {
    throw new Error(`new_findings must contain at most ${MAX_FINDINGS} items`);
  }
  const awaiting = review.findings.filter((finding) =>
    ["AUTHOR_FIXED", "AUTHOR_REJECTED"].includes(finding.status),
  );
  const byId = new Map(decisionInputs.map((item) => [item?.finding_id, item]));
  if (byId.size !== awaiting.length || decisionInputs.length !== awaiting.length) {
    throw new Error("provide exactly one rereview decision for every author response");
  }
  // Only a rebuttal the reviewer still rejects is a dispute for a human. A
  // fix the reviewer judges incomplete is carried into the next full review.
  let contested = false;
  let incompleteFixes = 0;
  for (const finding of awaiting) {
    const input = byId.get(finding.id);
    if (!input) {
      throw new Error(`missing rereview decision for ${finding.id}`);
    }
    const decision = String(input.decision ?? "");
    if (!["resolved", "rebuttal_accepted", "still_open"].includes(decision)) {
      throw new Error(
        "rereview decision must be resolved, rebuttal_accepted, or still_open",
      );
    }
    const rationale = assertString(input.rationale, "decision.rationale", {
      max: 20_000,
    });
    const verification =
      decision === "rebuttal_accepted"
        ? assertString(input.verification, "decision.verification", {
            max: 20_000,
          })
        : typeof input.verification === "string"
          ? assertString(input.verification, "decision.verification", {
              max: 20_000,
            })
          : "";
    const record = {
      finding_id: finding.id,
      decision,
      rationale,
      verification,
      submitted_at: now(),
    };
    review.rereview_decisions.push(record);
    if (decision === "resolved") {
      finding.status = "RESOLVED";
    } else if (decision === "rebuttal_accepted") {
      finding.status = "REBUTTAL_ACCEPTED";
    } else if (finding.status === "AUTHOR_REJECTED") {
      finding.status = "STILL_OPEN";
      contested = true;
    } else {
      finding.status = "STILL_OPEN";
      incompleteFixes += 1;
    }
  }

  let nextFindingNumber = review.findings.length + 1;
  const newFindings = newFindingInputs.map((finding) =>
    normalizeFinding(
      finding,
      `F-${String(nextFindingNumber++).padStart(3, "0")}`,
      review.current_round,
    ),
  );
  review.findings.push(...newFindings);
  // The rereview verdict records its errata watermark the same way the
  // initial one does: what the server last served through open_review.
  if (contested) {
    review.status = "HUMAN_REQUIRED";
    review.history.push({
      at: now(),
      event: "REREVIEW_UNRESOLVED",
      round: review.current_round,
      new_findings: newFindings.length,
      errata_watermark: review.last_opened_errata_watermark ?? 0,
    });
  } else if (newFindings.length > 0 || incompleteFixes > 0) {
    review.status = "CONTINUABLE_FINDINGS";
    review.history.push({
      at: now(),
      event: "REREVIEW_CONTINUABLE_FINDINGS",
      round: review.current_round,
      new_findings: newFindings.length,
      incomplete_fixes: incompleteFixes,
      errata_watermark: review.last_opened_errata_watermark ?? 0,
    });
  } else {
    await verifySuccessorArtifacts(
      storeRoot,
      reviewId,
      review.rounds[review.rounds.length - 1],
    );
    review.status = "CLEAN";
    review.clean_snapshot_hash =
      review.rounds[review.rounds.length - 1].snapshot_hash;
    review.history.push({
      at: now(),
      event: "REREVIEW_CLEAN",
      round: review.current_round,
      errata_watermark: review.last_opened_errata_watermark ?? 0,
    });
  }
  await saveReviewTransition(storeRoot, review);
  return reviewerReview(review);
}

export async function finalizeLocalGate(storeRoot, reviewId) {
  return withReviewMutationLock(storeRoot, reviewId, () =>
    finalizeLocalGateWhileLocked(storeRoot, reviewId),
  );
}

async function finalizeLocalGateWhileLocked(storeRoot, reviewId) {
  const review = await loadReview(storeRoot, reviewId);
  // A review finalized at the round limit is gated over the snapshot its last
  // reviewer judged; clean_snapshot_hash then names the snapshot the gate
  // attests, and is set in the same write as LOCAL_GATE_PASSED.
  const atRoundLimit = isFinalizableAtRoundLimit(review);
  if (review.status !== "CLEAN" && !atRoundLimit) {
    throw new Error(
      `only a CLEAN review, or one at its round limit with only minor or nit findings open, can be finalized (status=${review.status})`,
    );
  }
  // A round two on an unchanged head shares round one's snapshot hash, yet a
  // ruling can change its successor proof, so the verdict's round is the last.
  const gatedRound = atRoundLimit
    ? review.rounds.at(-1)
    : review.rounds.findLast(
        (round) => round.snapshot_hash === review.clean_snapshot_hash,
      );
  if (!gatedRound) {
    throw new Error("gated snapshot is not present in the review ledger");
  }
  const gatedHash = gatedRound.snapshot_hash;
  await verifySuccessorArtifacts(storeRoot, reviewId, gatedRound);
  // The gate attests the snapshot the reviewer actually saw, so the stored
  // patch must still reproduce the committed hash — not merely the right
  // byte length — before the live worktree is compared against it.
  const storedHash = await snapshotHashFromReviewRound(
    storeRoot,
    reviewId,
    review,
    gatedRound,
  );
  if (storedHash !== gatedHash) {
    throw new Error(
      "stored review patch does not match its snapshot commitment",
    );
  }
  const { manifest } = await buildSnapshot({
    repositoryPath: review.repository_path,
    baseRef: review.base_ref,
    requirement: review.requirement,
    implementationScope: review.implementation_scope,
    roundRoot: "",
    writeFiles: false,
  });
  if (manifest.snapshot_hash !== gatedHash) {
    throw new Error(
      `working tree changed after the ${atRoundLimit ? "final-round" : "clean"} verdict; create a new review task`,
    );
  }
  const open = gateOpenFindings(review);
  const gate = {
    version: 1,
    review_id: review.id,
    passed_at: now(),
    snapshot_hash: gatedHash,
    reviewer_provider: reviewerProviderFor(review),
    base_sha: manifest.base_sha,
    head_sha: manifest.head_sha,
    status: "LOCAL_GATE_PASSED",
    ...(open.length === 0 ? {} : { open_findings: open }),
  };
  await atomicWriteJson(path.join(reviewDirectory(storeRoot, review.id), "gate.json"), gate);
  review.status = "LOCAL_GATE_PASSED";
  review.clean_snapshot_hash = gatedHash;
  review.history.push({ at: now(), event: "LOCAL_GATE_PASSED" });
  await saveReviewTransition(storeRoot, review);
  return { review: publicReview(review), gate };
}

export async function readReviewArtifact(
  storeRoot,
  reviewId,
  round,
  artifact,
  offset = 0,
  limit = 65_536,
  reviewerProvider = "CLAUDE_DESKTOP",
  binding = null,
) {
  assertReviewId(reviewId);
  if (
    ![
      "successor.diff",
      "successor.json",
      "patch.diff",
      "manifest.json",
    ].includes(artifact)
  ) {
    throw new Error(
      "artifact must be successor.diff, successor.json, patch.diff, or manifest.json",
    );
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new Error("offset must be a non-negative integer");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_READ_BYTES) {
    throw new Error(`limit must be between 1 and ${MAX_READ_BYTES}`);
  }
  const review = await loadReview(storeRoot, reviewId);
  requireReviewer(review, reviewerProvider, binding);
  const selectedRound = findRound(review, round);
  if (artifact.startsWith("successor.") && selectedRound.successor == null) {
    throw new Error("successor artifact is not available for this review round");
  }
  const verifiedSuccessorArtifacts = artifact.startsWith("successor.")
    ? await verifySuccessorArtifacts(storeRoot, reviewId, selectedRound)
    : null;
  const filePath = path.join(roundDirectory(storeRoot, reviewId, round), artifact);
  const content =
    verifiedSuccessorArtifacts?.[artifact] ?? (await fsp.readFile(filePath));
  return {
    artifact,
    round,
    ...bufferResult(content, offset, limit),
  };
}

function findRound(review, round) {
  const selected = review.rounds.find((entry) => entry.round === round);
  if (!selected) {
    throw new Error(`round ${round} does not exist`);
  }
  return selected;
}

function bufferResult(content, offset, limit) {
  if (!Number.isInteger(offset) || offset < 0) {
    throw new Error("offset must be a non-negative integer");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_READ_BYTES) {
    throw new Error(`limit must be between 1 and ${MAX_READ_BYTES}`);
  }
  let binary = content.includes(0);
  if (!binary) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(content);
    } catch {
      binary = true;
    }
  }
  if (binary) {
    const chunk = content.subarray(offset, offset + limit);
    return {
      offset,
      next_offset:
        offset + chunk.length < content.length ? offset + chunk.length : null,
      total_bytes: content.length,
      encoding: "base64",
      content: chunk.toString("base64"),
    };
  }

  let start = Math.min(offset, content.length);
  while (start < content.length && (content[start] & 0xc0) === 0x80) {
    start += 1;
  }
  let end = Math.min(start + limit, content.length);
  if (end < content.length) {
    while (end > start && (content[end] & 0xc0) === 0x80) {
      end -= 1;
    }
    if (end === start) {
      end = Math.min(start + 1, content.length);
      while (end < content.length && (content[end] & 0xc0) === 0x80) {
        end += 1;
      }
    }
  }
  const chunk = content.subarray(start, end);
  return {
    offset: start,
    next_offset: end < content.length ? end : null,
    total_bytes: content.length,
    encoding: "utf8",
    content: chunk.toString("utf8"),
  };
}

export async function readSnapshotFile(
  storeRoot,
  reviewId,
  round,
  relativePath,
  offset = 0,
  limit = 65_536,
  reviewerProvider = "CLAUDE_DESKTOP",
  binding = null,
) {
  const review = await loadReview(storeRoot, reviewId);
  requireReviewer(review, reviewerProvider, binding);
  const selectedRound = findRound(review, round);
  const safePath = safeRelativePath(relativePath);
  if (selectedRound.deleted_files.includes(safePath)) {
    return { path: safePath, round, deleted: true };
  }
  const overlay = selectedRound.overlays.find((entry) => entry.path === safePath);
  if (overlay?.type === "symlink") {
    return { path: safePath, round, type: "symlink", target: overlay.target };
  }
  if (overlay?.type === "too_large") {
    throw new Error(`snapshot file exceeds ${MAX_OVERLAY_BYTES} bytes`);
  }
  if (overlay?.type === "unsupported") {
    throw new Error("snapshot path is not a regular file");
  }
  let content;
  if (overlay?.type === "file") {
    content = await fsp.readFile(
      path.join(roundDirectory(storeRoot, reviewId, round), "files", safePath),
    );
  } else {
    content = Buffer.from(
      runGit(review.repository_path, ["show", `${selectedRound.head_sha}:${safePath}`]),
    );
  }
  return {
    path: safePath,
    round,
    deleted: false,
    ...bufferResult(content, offset, limit),
  };
}

export async function searchSnapshot(
  storeRoot,
  reviewId,
  round,
  pattern,
  pathPrefix = null,
  maxResults = 100,
  reviewerProvider = "CLAUDE_DESKTOP",
  binding = null,
) {
  assertString(pattern, "pattern", { max: 1000 });
  if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 500) {
    throw new Error("max_results must be between 1 and 500");
  }
  const review = await loadReview(storeRoot, reviewId);
  requireReviewer(review, reviewerProvider, binding);
  const selectedRound = findRound(review, round);
  const prefix =
    pathPrefix == null || pathPrefix === ""
      ? null
      : safeRelativePath(pathPrefix, "path_prefix");
  const args = [
    "grep",
    "-n",
    "-z",
    "-I",
    "-F",
    "-e",
    pattern,
    selectedRound.head_sha,
    "--",
  ];
  if (prefix) {
    args.push(prefix);
  }
  const output = runGit(review.repository_path, args, {
    allowExitCodes: [0, 1],
  });
  const overlayPaths = new Set(selectedRound.overlays.map((entry) => entry.path));
  const deletedPaths = new Set(selectedRound.deleted_files);
  const results = [];
  for (const overlay of selectedRound.overlays) {
    if (
      overlay.type === "too_large" &&
      (!prefix || overlay.path.startsWith(prefix))
    ) {
      results.push({
        path: overlay.path,
        skipped: true,
        reason: `modified snapshot file exceeds ${MAX_OVERLAY_BYTES} bytes and is not searchable`,
      });
      if (results.length >= maxResults) {
        return results;
      }
    }
  }
  const treePrefix = `${selectedRound.head_sha}:`;
  let cursor = 0;
  while (cursor < output.length) {
    const pathEnd = output.indexOf(0, cursor);
    const lineEnd = pathEnd === -1 ? -1 : output.indexOf(0, pathEnd + 1);
    const recordEnd = lineEnd === -1 ? -1 : output.indexOf(10, lineEnd + 1);
    if (pathEnd === -1 || lineEnd === -1 || recordEnd === -1) {
      break;
    }
    const treePath = output.subarray(cursor, pathEnd).toString("utf8");
    const filePath = treePath.startsWith(treePrefix)
      ? treePath.slice(treePrefix.length)
      : treePath;
    const lineNumber = output.subarray(pathEnd + 1, lineEnd).toString("utf8");
    const text = output.subarray(lineEnd + 1, recordEnd).toString("utf8");
    if (!overlayPaths.has(filePath) && !deletedPaths.has(filePath)) {
      results.push({ path: filePath, line: Number(lineNumber), text });
    }
    if (results.length >= maxResults) {
      return results;
    }
    cursor = recordEnd + 1;
  }
  for (const overlay of selectedRound.overlays) {
    if (
      overlay.type !== "file" ||
      (prefix && !overlay.path.startsWith(prefix))
    ) {
      continue;
    }
    const content = await fsp.readFile(
      path.join(roundDirectory(storeRoot, reviewId, round), "files", overlay.path),
    );
    if (content.includes(0)) {
      continue;
    }
    const lines = content.toString("utf8").split("\n");
    for (let index = 0; index < lines.length; index += 1) {
      if (lines[index].includes(pattern)) {
        results.push({ path: overlay.path, line: index + 1, text: lines[index] });
        if (results.length >= maxResults) {
          return results;
        }
      }
    }
  }
  return results;
}

function roundDescriptor(round) {
  return {
    round: round.round,
    base_sha: round.base_sha,
    head_sha: round.head_sha,
    snapshot_hash: round.snapshot_hash,
    changed_file_count: round.changed_files.length,
    deleted_file_count: round.deleted_files.length,
    overlay_count: round.overlays.length,
    patch_bytes: round.patch_bytes,
    change_size: changeSizeReport(round.change_size),
    worktree_clean: round.worktree_clean,
    successor:
      round.successor == null
        ? null
        : {
            parent_review_id: round.successor.parent_review_id,
            delta_bytes: round.successor.delta_bytes,
            changed_file_count: round.successor.changed_files.length,
          },
  };
}

// The index is always derived, on demand, from the same immutable patch.diff
// the reviewer reads — never from the mutable review ledger. Deriving both
// from one file makes it structurally impossible for a tampered index to hide
// content the artifact read would return; a stored index would have to be
// separately verified, and it sits outside the snapshot commitment. Before
// the index is served, the patch bytes must also reproduce the round's
// committed snapshot_hash — a same-length corruption would otherwise shift
// which sections the index recognizes. Any failure yields no index at all,
// and the reviewer instructions then require reading the whole patch.
async function patchIndexForRound(storeRoot, reviewId, review, round) {
  try {
    const patch = await fsp.readFile(
      path.join(roundDirectory(storeRoot, reviewId, round.round), "patch.diff"),
    );
    const snapshotHash = await snapshotHashFromReviewRound(
      storeRoot,
      reviewId,
      review,
      round,
      patch,
    );
    if (snapshotHash !== round.snapshot_hash) {
      return { entries: null, truncated: false };
    }
    return buildPatchIndex(patch);
  } catch {
    return { entries: null, truncated: false };
  }
}

export async function openReview(
  storeRoot,
  reviewId,
  reviewerProvider = "CLAUDE_DESKTOP",
  binding = null,
) {
  return withReviewMutationLock(storeRoot, reviewId, async () => {
    const review = await loadReview(storeRoot, reviewId);
    requireReviewer(review, reviewerProvider, binding);
    // A verdict's errata watermark is what the server witnessed serving to
    // the reviewer, not what the ledger holds at submission: each open
    // records the watermark it serves, and verdicts copy that value. An
    // erratum appended after the open is outside the verdict's record — the
    // decision was made before it, and it stands as made. Written only when
    // the value changes, so a re-open without new errata does not spin the
    // state version; a review that was never opened reads as zero.
    if (
      (review.last_opened_errata_watermark ?? 0) !== errataWatermark(review)
    ) {
      review.last_opened_errata_watermark = errataWatermark(review);
      await saveReview(storeRoot, review);
    }
    const current = findRound(review, review.current_round);
    const patchIndex = await patchIndexForRound(
      storeRoot,
      review.id,
      review,
      current,
    );
    const { rounds, ...rest } = reviewerReview(review);
    const { runs, ...currentSnapshot } = current;
    return {
      ...rest,
      rounds: rounds.map(roundDescriptor),
      current_snapshot: {
        ...currentSnapshot,
        patch_index: patchIndex.entries,
        patch_index_truncated: patchIndex.truncated,
      },
      artifacts: [
        ...(current.successor == null
          ? []
          : [
              {
                name: "successor.diff",
                round: review.current_round,
                bytes: current.successor.delta_bytes,
              },
              { name: "successor.json", round: review.current_round },
            ]),
        {
          name: "patch.diff",
          round: review.current_round,
          bytes: current.patch_bytes,
        },
        { name: "manifest.json", round: review.current_round },
      ],
    };
  });
}

// A choice carries to the review's later launches until the user chooses
// again; values that were not chosen, including any a ledger recorded
// without a source, start back at the defaults.
function carriedSelection(review) {
  const requested = review.rounds.findLast((round) => round.reviewer_configuration)?.reviewer_configuration.requested ?? {};
  return {
    model: requested.model_source === "selected" ? requested.model : undefined,
    reasoning_effort: requested.reasoning_effort_source === "selected" ? requested.reasoning_effort : undefined,
  };
}

export const WAITING_FOR_REVIEWER_STATUSES = Object.freeze(["WAITING_FOR_REVIEW", "WAITING_FOR_LENS_REVIEW", "WAITING_FOR_REREVIEW"]);

// Where a waiting round's verdict is still owed: a plain round has one slot,
// the round itself, and a lens round one per run that has not submitted.
export function pendingReviewerSlots(review) {
  const round = review.rounds.at(-1);
  return review.status === "WAITING_FOR_LENS_REVIEW"
    ? round.runs.filter((entry) => entry.submitted_at == null) : [round];
}

export async function launchLocalReviewer(storeRoot, reviewId, expectedStateVersion, { model, reasoningEffort } = {}) {
  // Every pending slot with no live or indeterminate attempt is launched.
  const launchSlots = async (review) => {
    if (review.state_version !== expectedStateVersion) throw new Error("review state_version mismatch");
    if (reviewerProviderFor(review) !== "CODEX_TASK") throw new Error("Automatic launch unavailable for this provider");
    const free = [];
    for (const slot of pendingReviewerSlots(review)) {
      if (!slot.reviewer_dispatch || await readDispatchReceipt(slot.reviewer_dispatch.attempt_root, "exit.json")) free.push(slot);
    }
    if (free.length === 0) throw new Error("Reviewer dispatch is running or indeterminate; do not launch a concurrent replacement");
    if (!WAITING_FOR_REVIEWER_STATUSES.includes(review.status)) throw new Error("Review is not pending");
    return free;
  };
  // A model listing can outlast the lock's wait, so the request is resolved
  // first; the checks repeated under the lock confirm the review it was
  // resolved from is unchanged.
  const loaded = await loadReview(storeRoot, reviewId);
  await launchSlots(loaded);
  const instructions = loaded.status === "WAITING_FOR_LENS_REVIEW" ? lensInstructions() : null;
  const runtime = await reviewerRuntime(storeRoot);
  const requested = await reviewerRequest(runtime, model == null && reasoningEffort == null
    ? carriedSelection(loaded) : { model, reasoning_effort: reasoningEffort });
  return withReviewMutationLock(storeRoot, reviewId, async () => {
    const review = await loadReview(storeRoot, reviewId);
    const slots = await launchSlots(review);
    const round = review.rounds.at(-1);
    const configuration = { requested, observed: { status: "unavailable" }, runtime };
    round.reviewer_configuration = configuration;
    const dispatches = [];
    for (const slot of slots) {
      const attemptRoot = path.join(roundDirectory(storeRoot, reviewId, review.current_round), `dispatch-${crypto.randomUUID()}`);
      await fsp.mkdir(attemptRoot, { recursive: true, mode: 0o700 });
      const dispatch = { attempt_root: attemptRoot, requested: configuration.requested, observed: { status: "unavailable" }, started_at: now(), status: "STARTING", task_id: path.basename(attemptRoot), marker: null };
      slot.reviewer_dispatch = dispatch;
      review.history.push({ at: now(), event: "REVIEWER_DISPATCH_REQUESTED", round: review.current_round, ...(slot.run == null ? {} : { run: slot.run }), ...dispatch });
      dispatches.push({ dispatch, lens: slot.run == null ? null : { run: slot.run, instructions } });
    }
    await saveReview(storeRoot, review);
    const results = await Promise.allSettled(dispatches.map(async ({ dispatch, lens }) => {
      try {
        const process = await startLocalReviewer(configuration.runtime, codexReviewerArguments(reviewId, configuration.requested, storeRoot, lens), dispatch.attempt_root);
        Object.assign(dispatch, process, { status: "STARTED" });
      } catch (error) {
        if (error.code !== "DISPATCH_INDETERMINATE") {
          dispatch.status = "FAILED";
          await atomicWriteJson(path.join(dispatch.attempt_root, "exit.json"), { error: error.message });
        }
        throw error;
      }
    }));
    // An indeterminate start stays STARTING, as it was saved.
    if (dispatches.some(({ dispatch }) => dispatch.status !== "STARTING")) await saveReview(storeRoot, review);
    const failure = results.find((result) => result.status === "rejected");
    if (failure) throw failure.reason;
    return publicReview(review);
  });
}
