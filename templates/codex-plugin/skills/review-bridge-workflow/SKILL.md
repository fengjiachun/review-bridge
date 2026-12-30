---
name: review-bridge-workflow
description: Use when preparing local code for an isolated reviewer, handling findings, or publishing through local-gate or explicitly authorized remote-only GitHub review.
---

# Review Bridge workflow

Use the author tools to coordinate an independent review and follow the ledger.
Select one route for the user's current task. Read only that route and the
references it calls for at the current step; links are conditional navigation,
not a list to preload.

## Choose a mode

| Task | Load now | Load when needed |
| --- | --- | --- |
| Prepare a manual local review | [Prepare](references/prepare.md) | Only its selected provider, then findings or finish after a verdict |
| Handle local findings or rereview | [Handle findings](references/findings.md) | Selected provider for round two; Prepare for a continuation |
| Finish a CLEAN review, gate one at the round limit, or escalate HUMAN_REQUIRED | [Finish](references/finish.md) | Publication only if authorized |
| Publish through LOCAL_GATE or explicitly authorized REMOTE_ONLY | [Publish through GitHub](references/publication.md) | Prepare if a local gate is required |
| List the local Codex reviewer's models | Nothing: call `list_reviewer_models` and show the configured model (Codex's default model, marked `is_default`, when the configured model is null), the `high` default, and each model's supported efforts | [CODEX_TASK](references/codex-task.md) only to launch with a choice |

For a manual local review, select the provider in Prepare and load only
[CODEX_TASK](references/codex-task.md), [HERMES](references/hermes.md),
[DEEPSEEK_HARNESS](references/deepseek-harness.md), or
[CLAUDE_DESKTOP](references/claude-desktop.md). A local preparation task needs
no publication playbook. On a lock or indeterminate write error,
load [Lock contention](references/lock-contention.md) before deciding to retry.

## Common boundaries

- Before every commit, apply the pre-commit cleanup: remove comments that do
  not state a constraint the code cannot express and remove tests that no
  behavior change can turn red. Apply the test-quality criteria below to
  preparation and fix commits before rereview.
- Keep the user's requirement and scope faithful to what the user currently
  asks for. A decision the user makes between rounds is recorded with
  `record_maintainer_ruling` in the ruling window
  ([Handle findings](references/findings.md) step 4). After any other human
  ruling that changes what the code should do, that is the ruled behavior,
  and the next review's requirement states it. Bind
  review to the exact repository, immutable base SHA, captured head and
  snapshot, and chosen provider. A changed head needs the applicable fresh
  review or authorization.
- Never call reviewer tools from the author task. Each new review ID needs a
  fresh independent reviewer with only the review ID and the reviewer request,
  no authoring history or other reviewer's findings. Never run two reviewers
  on the same round at once; in a lens round its three runs are that round's
  reviewers, and the rule holds per run. Use the selected provider's round-two
  rules.
- Pass `lens_review: true` only when the user has asked, in this conversation,
  for a lens review of this review; never offer, suggest, or start one
  otherwise.
- Never programmatically launch a CLAUDE_DESKTOP reviewer. The operator opens
  the conversation themselves; this account-compliance boundary applies in
  every mode.
- A local gate attests snapshot consistency; it does not itself authorize a
  push, pull request, merge, or release. REMOTE_ONLY needs direct approval to
  skip local review.
- Follow server-derived `next_action` and `required_inputs` with the current
  revision or `state_version`. Use the ledger for findings and resolutions;
  session narration, reports, and launch exit codes are not review verdicts.
- Never add a third round to a review ID. When the summary reports
  `FINALIZE_LOCAL_GATE`, every open finding is `minor` or `nit` and the review
  is finalized by default. Otherwise HUMAN_REQUIRED stops for arbitration and
  CONTINUABLE_FINDINGS uses a fresh full review.
- Honor terminal states and operator stops.

## Test quality in pre-commit cleanup

- **Necessity:** Identify the concrete behavior or realistic regression protected
  and the gap in existing coverage. Extend an existing case when clear; do not
  require a new test for every low-impact change.
- **Clarity:** Make setup, action, and expected result easy to follow. Helpers,
  fixtures, and parameterization should reduce reading cost, not build a
  framework for a single case.
- **Reliability:** Ensure failures expose the intended defect, not an earlier
  unrelated error; retain a valid baseline where relevant. Prefer deterministic
  control over fixed sleeps, shared mutable state, and external dependencies.
- **Maintenance cost:** Prefer observable behavior over copying implementation
  logic or overspecifying internal calls. Use source-text assertions when the
  text itself is the contract, not as a substitute for behavioral checks.

Delete, merge, or simplify tests when that addresses concrete duplication,
brittleness, misleading failures, or avoidable maintenance cost. Preserve
justified boundary, regression, and integration coverage. Test length, count,
and style alone do not justify removal; keep cleanup within the change's scope.

## Waiting and retries

Prefer supported state-change waits or long polling over repeatedly collecting
the same state.

After `launch_local_reviewer`, run the `wait_command` it returned in the
background and continue when it exits; [CODEX_TASK](references/codex-task.md)
step 3 says what each exit code means and how to wait without a shell.

For a human-paced or other provider's reviewer, or on a host without a shell,
use `wait_for_review_state` with the recorded `state_version`.
It waits 25 seconds by default and accepts at most 30 seconds. A `timed_out`
result is expected while review remains in progress: call again with the same
`state_version` until `changed` is true, or report the summary and resume when
the user confirms completion. A timeout is neither a failed review nor proof
that its reviewer has exited; never use it to launch a concurrent replacement.

For remote GitHub observation collection, when the host can wake the agent on
pull-request events such as check results, new comments or reviews, and
conflicts, wait on that wake instead of collecting repeatedly. Without such a
host, back off when relevant state remains unchanged and reset the cadence when
relevant state changes. Every collection, including one after a wake, respects
rate-limit and retry signals. Do not invoke the collector in a tight loop. A
local review wait does not watch GitHub. Fresh complete evidence is still
required before each gated action; a wait, a host wake, elapsed time, or
unchanged revision proves none. After a wake, collect and record a fresh
observation and follow the publication summary's `next_action`.
