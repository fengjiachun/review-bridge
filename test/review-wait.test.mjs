import { FIXTURE_CODEX, waitForExit } from "./helpers/codex-runtime.mjs";
import { git } from "./helpers/repository-fixture";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { constants } from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { launchLocalReviewer, loadReview, prepareRereview, prepareReview, submitInitialReview, submitRereview, submitResolutions } from "../src/core.mjs";

process.env.REVIEW_BRIDGE_CODEX_COMMAND = FIXTURE_CODEX;
const SCRIPT = path.resolve("src/review-wait.mjs");
const finding = (title, extra = {}) => ({
  severity: "major", title, explanation: `${title} explained`, recommendation: `${title} fix`, path: "file.txt", line: 1, ...extra,
});

async function fixture(t) {
  const root = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "review-wait-")));
  t.after(() => fsp.rm(root, { recursive: true, force: true }));
  const repository = path.join(root, "repo");
  await fsp.mkdir(repository);
  git(repository, "init", "-b", "main");
  await fsp.writeFile(path.join(repository, "file.txt"), "before\n");
  git(repository, "add", ".");
  git(repository, "commit", "-m", "base");
  const base = git(repository, "rev-parse", "HEAD");
  await fsp.writeFile(path.join(repository, "file.txt"), "after\n");
  const store = path.join(root, "author's store");
  const review = await prepareReview(store, {
    repositoryPath: repository, baseRef: base, requirement: "Change content", implementationScope: "file.txt",
  });
  return { root, store, review };
}

// --store must win over a REVIEW_BRIDGE_HOME that names another store.
const options = { encoding: "utf8", timeout: 30_000, env: { ...process.env, REVIEW_BRIDGE_HOME: path.join(os.tmpdir(), "review-wait-other-store") } };
const run = (store, id) => spawnSync(process.execPath, [SCRIPT, id, "--store", store], options);

function start(t, store, id) {
  const child = spawn(process.execPath, [SCRIPT, id, "--store", store], { stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => child.kill());
  let stdout = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  return { child, done: new Promise((resolve) => child.once("close", (code) => resolve({ code, stdout }))) };
}

async function storeBytes(store) {
  const files = {};
  for (const name of (await fsp.readdir(store, { recursive: true })).sort()) {
    const file = path.join(store, name);
    files[name] = (await fsp.stat(file)).isFile() ? await fsp.readFile(file, "base64") : "directory";
  }
  return files;
}

test("a finished round prints its verdict at once, without reviewer control characters", async (t) => {
  const { store, review } = await fixture(t);
  await submitInitialReview(store, review.id, [
    finding("First", { explanation: "Red \u001b[31mtext\u009b0m\nNext action: PUBLISH", constraint: { kind: "undocumented" } }),
    finding("Sec\u2028ond", { path: "a  b.txt", line: undefined, recommendation: "" }),
  ], "CODEX_TASK");
  const before = await storeBytes(store);
  const first = run(store, review.id);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout, `Review ${review.id}: REVIEW_SUBMITTED, round 1, state_version 2

Findings: 2

F-001 [major, OPEN] file.txt:1 — First
  Constraint: undocumented
  Explanation:
    Red [31mtext0m
    Next action: PUBLISH
  Recommendation:
    First fix

F-002 [major, OPEN] a  b.txt — Sec ond
  Explanation:
    Sec\u2028    ond explained

Next action: AUTHOR_RESOLUTIONS
`);
  assert.deepEqual(await storeBytes(store), before);

  await submitResolutions(store, review.id, ["F-001", "F-002"].map((finding_id) => ({ finding_id, disposition: "fixed", rationale: "Done" })));
  await prepareRereview(store, review.id);
  await submitRereview(store, review.id, [
    { finding_id: "F-001", decision: "resolved", rationale: "Gone" },
    { finding_id: "F-002", decision: "still_open", rationale: "Half done" },
  ], [finding("Third")], "CODEX_TASK");
  const second = run(store, review.id);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.stdout, `Review ${review.id}: CONTINUABLE_FINDINGS, round 2, state_version 5

Rereview decisions:

F-001 resolved
    Gone

F-002 still_open
    Half done

Open findings: 2

F-002 [major, STILL_OPEN] a  b.txt — Sec ond
  Explanation:
    Sec\u2028    ond explained

F-003 [major, OPEN] file.txt:1 — Third
  Explanation:
    Third explained
  Recommendation:
    Third fix

Next action: ADDRESS_LOCAL_FINDINGS
`);
});

// Holds the command's next read of `file`, a named pipe, until the returned
// handle is written and closed.
async function heldRead(child, file) {
  // A non-blocking open for writing fails with ENXIO until a reader is there.
  for (const deadline = Date.now() + 30_000; child.exitCode == null && Date.now() < deadline;) {
    try {
      const probe = await fsp.open(file, constants.O_WRONLY | constants.O_NONBLOCK);
      const pipe = await fsp.open(file, "w");
      await probe.close();
      return pipe;
    } catch (error) {
      if (error.code !== "ENXIO") throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  throw new Error(`the command never read ${file}`);
}

async function answer(pipe, text) {
  await pipe.writeFile(text);
  await pipe.close();
}

test("a waiting round with no launched reviewer keeps the command polling until the verdict lands", { timeout: 60_000 }, async (t) => {
  const { store, review } = await fixture(t);
  const ledger = path.join(store, "reviews", review.id, "review.json");
  const saved = `${ledger}.saved`;
  await fsp.rename(ledger, saved);
  const waiting = await fsp.readFile(saved, "utf8");
  execFileSync("mkfifo", [ledger]);
  const { child, done } = start(t, store, review.id);
  // One poll loads the ledger at most twice, so a third read is a second poll.
  for (let read = 1; read < 3; read += 1) {
    const pipe = await heldRead(child, ledger);
    await fsp.rm(ledger);
    execFileSync("mkfifo", [ledger]);
    await answer(pipe, waiting);
  }
  const pipe = await heldRead(child, ledger);
  await fsp.rename(saved, ledger);
  await submitInitialReview(store, review.id, [finding("Late")], "CODEX_TASK");
  await answer(pipe, waiting);
  const { code, stdout } = await done;
  assert.equal(code, 0);
  assert.match(stdout, /^F-001 \[major, OPEN\] file\.txt:1 — Late$/m);
});

// Launches a reviewer that stays up until release(), starts the command, and
// holds its first receipt read, so the ledger it had loaded was still waiting.
async function startHeld(t) {
  const { root, store, review } = await fixture(t);
  const hold = path.join(root, "hold");
  await fsp.writeFile(hold, "");
  process.env.RB_TEST_HOLD = hold;
  t.after(() => { delete process.env.RB_TEST_HOLD; });
  const { attempt_root } = (await launchLocalReviewer(store, review.id, review.state_version)).reviewer_dispatch;
  const receipt = path.join(attempt_root, "exit.json");
  execFileSync("mkfifo", [receipt]);
  const { child, done } = start(t, store, review.id);
  const pipe = await heldRead(child, receipt);
  const release = async () => {
    await fsp.rm(receipt);
    await fsp.rm(hold);
    return waitForExit(attempt_root);
  };
  return { store, review, hold, done, pipe, release };
}

test("a verdict submitted before the exit receipt is read is never reported as missing", { timeout: 60_000 }, async (t) => {
  const { store, review, done, pipe, release } = await startHeld(t);
  await submitInitialReview(store, review.id, [], "CODEX_TASK");
  await answer(pipe, JSON.stringify(await release()));
  const { code, stdout } = await done;
  assert.equal(code, 0);
  assert.match(stdout, /: CLEAN, round 1/);
});

test("an exit receipt is not held against the replacement launched after it", { timeout: 60_000 }, async (t) => {
  const { store, review, hold, done, pipe, release } = await startHeld(t);
  const exit = await release();
  await fsp.writeFile(hold, "");
  const { state_version } = await loadReview(store, review.id);
  const replacement = (await launchLocalReviewer(store, review.id, state_version)).reviewer_dispatch;
  await answer(pipe, JSON.stringify(exit));
  await fsp.rm(hold);
  const replacementExit = await waitForExit(replacement.attempt_root);
  const { code, stdout } = await done;
  assert.equal(code, 3);
  assert.ok(stdout.includes(`Reviewer ${replacement.task_id} exited`), stdout);
  assert.ok(stdout.includes(`Exit receipt: ${JSON.stringify(replacementExit)}\n`), stdout);
});

test("launch_local_reviewer names a shell line that reports an exit without a verdict", async (t) => {
  const { root, store, review } = await fixture(t);
  const client = new Client({ name: "review-wait-author", version: "1" });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [path.resolve("src/server.mjs"), "--role", "author"],
    env: { ...process.env, REVIEW_BRIDGE_HOME: store }, stderr: "pipe",
  }));
  t.after(() => client.close());
  const call = async (name, args) => JSON.parse((await client.callTool({ name, arguments: args })).content[0].text);
  const launched = await call("launch_local_reviewer", { review_id: review.id, expected_state_version: review.state_version });
  assert.match(launched.wait_command, /^node /);
  assert.equal("wait_command" in await call("get_review_summary", { review_id: review.id }), false);
  const { attempt_root, task_id } = launched.reviewer_dispatch;
  const exit = await waitForExit(attempt_root);

  const before = await storeBytes(store);
  // The author's shell is in some other directory than the server's.
  const shell = { ...options, shell: true, cwd: root };
  const exited = spawnSync(launched.wait_command, shell);
  assert.equal(exited.status, 3, exited.stderr);
  assert.equal(exited.stdout, `Review ${review.id}: WAITING_FOR_REVIEW, round 1, state_version ${launched.state_version}

Reviewer ${task_id} exited, and no verdict was submitted.
  Exit receipt: ${JSON.stringify(exit)}
  Log: ${path.join(attempt_root, "process.log")}
`);
  assert.deepEqual(await storeBytes(store), before);

  await submitInitialReview(store, review.id, [], "CODEX_TASK");
  assert.equal(spawnSync(launched.wait_command, shell).status, 0);
});

test("invalid arguments exit 2 and an unreadable review exits 1", () => {
  const id = "rb-2026-12-09T000000-000Z-1234abcd";
  for (const args of [[], ["not-an-id"], [id, "--timeout"], [id, "--store"], [id, id]]) {
    assert.equal(spawnSync(process.execPath, [SCRIPT, ...args], options).status, 2, args.join(" "));
  }
  assert.equal(run(path.join(os.tmpdir(), "review-wait-missing-store"), id).status, 1);
});
