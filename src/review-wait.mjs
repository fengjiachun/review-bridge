#!/usr/bin/env node

import path from "node:path";
import {
  WAITING_FOR_REVIEWER_STATUSES, assertReviewId, defaultStoreRoot, loadReview, openFindings,
  pendingReviewerSlots, reviewSummary,
} from "./core.mjs";
import { readDispatchReceipt } from "./local-reviewer.mjs";

const POLL_MS = 1000;
const USAGE = `Usage: review-wait.mjs <review_id> [--store <path>]

  Wait until a review no longer waits for its reviewer, then print the
  verdict: the necessity report and every finding after a first round; after a
  rereview, its decisions and the findings still open. Returns at once when
  the review is not waiting.

  The wait also ends when a reviewer process that launch_local_reviewer
  started for the current round has exited without submitting a verdict; in a
  lens round, when any one run has.

  There is no timeout. A round with no launched reviewer, or a launch that
  never writes an exit receipt, keeps the command waiting until a verdict
  lands or the host stops it. A stopped command proves nothing about the
  reviewer; run it again.

  --store <path>  Override REVIEW_BRIDGE_HOME / the server's default store.
  --help          Show this help.

  Control, text-direction and line-separator characters in ledger text are
  shown as \\uXXXX escapes, except that explanations, recommendations,
  decision rationales and the necessity report keep newlines and tabs;
  get_review returns the exact text.

  Read-only: nothing is written, and no lock is taken.
  Exit 0: the review is not waiting for a reviewer; 3: a reviewer exited
  without a verdict; 2: invalid arguments; 1: read failure.
`;

// Ledger text is data: a character that can control the terminal or break the
// line structure is shown as an escape, and everything else is printed as is.
const escape = (text, kept = "") => text.replace(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, (character) =>
  kept.includes(character) ? character : `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
// Indented, a block's lines cannot pass for this command's own.
const block = (text) => escape(text, "\n\t").replace(/^/gm, "    ");

function renderFinding(finding) {
  const location = `${finding.path ?? "no path"}${finding.line == null ? "" : `:${finding.line}`}`;
  return [
    "",
    escape(`${finding.id} [${finding.severity}, ${finding.status}] ${location} — ${finding.title}`),
    // Fixing a finding that breaks an undocumented rule includes writing the rule down.
    ...(finding.constraint == null ? [] : [`  Constraint: ${escape([finding.constraint.kind, finding.constraint.source].filter(Boolean).join(" "))}`]),
    "  Explanation:", block(finding.explanation),
    ...(finding.recommendation ? ["  Recommendation:", block(finding.recommendation)] : []),
  ];
}

function renderVerdict(review) {
  // Only round two records decisions, so every one in the ledger is its own.
  const rereview = review.current_round > 1;
  const findings = rereview ? openFindings(review) : review.findings;
  return [
    ...(rereview ? ["", "Rereview decisions:", ...review.rereview_decisions.flatMap((entry) =>
      ["", escape(`${entry.finding_id} ${entry.decision}`), block(entry.rationale)])] : []),
    ...(rereview || review.necessity_report == null ? [] : ["", "Necessity report:",
      ...Object.entries(review.necessity_report).flatMap(([field, text]) => [`  ${field}:`, block(text)])]),
    "", `${rereview ? "Open findings" : "Findings"}: ${findings.length}`,
    ...findings.flatMap(renderFinding),
    "", `Next action: ${reviewSummary(review).action_required}`,
  ];
}

function renderExit({ slot, exit }) {
  const { task_id, attempt_root } = slot.reviewer_dispatch;
  return [
    "", `Reviewer ${task_id}${slot.run == null ? "" : ` (${slot.run} run)`} exited, and no verdict was submitted.`,
    `  Exit receipt: ${escape(JSON.stringify(exit))}`,
    `  Log: ${escape(path.join(attempt_root, "process.log"))}`,
  ];
}

const waiting = (review) => WAITING_FOR_REVIEWER_STATUSES.includes(review.status);

async function waitForReviewer(storeRoot, reviewId) {
  let review = await loadReview(storeRoot, reviewId);
  while (waiting(review)) {
    const exits = new Map();
    for (const { reviewer_dispatch: dispatch } of pendingReviewerSlots(review)) {
      const exit = dispatch && await readDispatchReceipt(dispatch.attempt_root, "exit.json");
      if (exit) exits.set(dispatch.task_id, exit);
    }
    // A reviewer submits before it exits, so only a ledger loaded after the
    // receipt can say that no verdict came.
    review = await loadReview(storeRoot, reviewId);
    if (!waiting(review)) break;
    const exited = pendingReviewerSlots(review)
      .map((slot) => ({ slot, exit: exits.get(slot.reviewer_dispatch?.task_id) }))
      .filter(({ exit }) => exit != null);
    if (exited.length > 0) return { review, exited };
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return { review, exited: [] };
}

let reviewId = null;
let store = null;
try {
  const argv = process.argv.slice(2);
  while (argv.length > 0) {
    const arg = argv.shift();
    if (arg === "--help") {
      process.stdout.write(USAGE);
      process.exit(0);
    } else if (arg === "--store" && store == null) {
      store = argv.shift();
      if (!store || store.startsWith("--")) throw new Error("--store needs a path");
    } else if (arg.startsWith("--") || reviewId != null) {
      throw new Error(`unexpected argument ${arg}`);
    } else {
      reviewId = arg;
    }
  }
  assertReviewId(reviewId);
} catch (error) {
  process.stderr.write(`${error.message}\n${USAGE}`);
  process.exit(2);
}

try {
  const { review, exited } = await waitForReviewer(store == null ? defaultStoreRoot() : path.resolve(store), reviewId);
  process.stdout.write(`${[
    `Review ${review.id}: ${review.status}, round ${review.current_round}, state_version ${review.state_version ?? 0}`,
    ...(exited.length > 0 ? exited.flatMap(renderExit) : renderVerdict(review)),
  ].join("\n")}\n`);
  if (exited.length > 0) process.exitCode = 3;
} catch (error) {
  process.stderr.write(`${error.code ?? "ERROR"}: ${error.message}\n`);
  process.exitCode = 1;
}
