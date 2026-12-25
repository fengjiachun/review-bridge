# Run a local review

Describes Review Bridge v0.31.0.

Local review, step by step: selecting and starting Codex, manual reviewer requests,
the states a review ends in, successor reviews, and the state machine. For
why each step exists, see [How Review Bridge reviews a change](review-flow.md);
for every tool and error code, see the [reference](reference.md).

## Prepare and dispatch

Use an author connection in Codex, Claude, Hermes, or DeepSeek Harness. For an
independent Codex reviewer, ask:

> Review the current change using `CODEX_TASK`. The requirement is "...", the
> implementation scope is "...", and the base ref is `origin/main`.

`CODEX_TASK` is the default reviewer provider; name another only to use it.
The author captures the snapshot with `prepare_review`, then calls
`launch_local_reviewer` with the review's `state_version`. The reviewer uses the
model from the MCP host's Codex configuration at `high` reasoning effort unless
you ask the author for another model or effort; that choice holds for the
review's later rounds. See
[reviewer configuration](reviewer-configuration.md) for choosing, client setup
and runtime limits. The launcher starts an independent process;
you follow it from the author conversation rather than creating a UI task.
`prepare_review` also takes an optional `rationale`: the author's design
decisions, dropped alternatives, and doubts, written before any finding exists.
Before listing round-one findings, the reviewer writes `reconstructed_intent`:
what the code appears to do, separating clear behavior from inference. The
optional free text is submitted with `submit_review`, stored unchanged, and
cannot be replaced by another submission. Round-one `open_review` serves
neither the rationale nor a reconstructed intent.

`submit_review` also requires a `necessity_report`. Its `necessity` field says
which problem the change solves, what shows that the problem occurs, and
whether the change is in proportion to it; `design`, `code`, `comments`, and
`tests` each say what is redundant, ineffective, or over-abstracted, or why
nothing is. The server refuses a submission with a missing or blank field; it
does not judge the text. Only the `tests` and `design` runs of a lens review
submit none. Problems in the report are also submitted as findings. The author
presents the report to you after round one, and the wait command and the full
review report print it.

The pending review has a `review_id` and starts in `WAITING_FOR_REVIEW`.
Use `get_review_summary` for the compact state, next action, current snapshot,
and active versus all-time finding counts.

After a launch, wait with the command the launcher names. The result of
`launch_local_reviewer`, and of no other tool, carries `wait_command`: a shell
line that runs the packaged `server/review-wait.mjs` for this review and this
store. The author runs it in the background. It reads the ledger until one of
two things happens:

- The review no longer waits for a reviewer. It prints the necessity report and
  every finding in full after round one, or the decisions and the findings
  still open after a rereview, then the next action, and exits 0.
- A launched reviewer, or any one run of a lens round, has exited without
  submitting a verdict. It prints the exit receipt and the `process.log` path
  and exits 3, and `launch_local_reviewer` can start a replacement.

The command writes nothing and has no timeout. If the host stops it, run it
again; that proves nothing about the reviewer. It exits 2 for invalid
arguments and 1 when the ledger cannot be read.

On a host without a shell, or for a human-paced reviewer, pass the summary's
`state_version` to `wait_for_review_state`; the tool waits 25 seconds by default, configurable up
to 30 seconds, and returns the same compact summary without repeated full-ledger
polling. A timed-out wait is expected while a human-paced review is still in
progress; call it again with the same `state_version`, or resume when the user
confirms the review is complete. The wait returns no exit receipt, so when it
times out on a launched reviewer, check `get_review_summary` for one.

The tools that change the review -- `prepare_review`,
`launch_local_reviewer`, `submit_resolutions`, `prepare_rereview`,
`append_review_erratum`, `record_maintainer_ruling`, and `finalize_local_gate` (under
its `review` key, beside `gate`) -- also answer with that compact summary, not
the full ledger. Their summary is built from the ledger they just wrote, so it
never carries `reviewer_dispatch.exit`; only `get_review_summary` adds that
exit receipt once a launched reviewer has exited. Call `get_review` when you
need the requirement, finding text, resolutions, rereview decisions, carried
findings, errata, or maintainer rulings.

State-changing tools can also return structured concurrency and durability
errors. See [Troubleshooting](troubleshooting.md) for what each one means and
whether retrying is safe.

## Lens review

On request, a `CODEX_TASK` review can run a lens round first. Ask the author
for a lens review of this change; the author passes `lens_review: true` with
`force_full_review: true` only when you ask, and never offers one. Round one
then runs three reviewers on the same snapshot at once: the general reviewer,
a `tests` lens that looks for changed behavior no test would catch breaking,
and a `design` lens that looks for a simpler shape. Both lenses report only
defects worth fixing before merge, never nits. The round costs about three
times a plain round one, can return more findings to answer, and waits for the
last run's submission, including any relaunch.

The review waits in `WAITING_FOR_LENS_REVIEW` until all three runs have
submitted. Its runs are started only by `launch_local_reviewer`, which binds
each run's reviewer server to the review; a reviewer started by hand, as
below, cannot list or submit to a lens round. `get_review_summary` lists each
run with its `submitted` flag and exit receipt, and `launch_local_reviewer`
relaunches only a run that exited without submitting. Errata are refused until the round closes. The close puts every
finding into the one ledger, general first, each lens finding tagged with its
`lens`, and ends `CLEAN` or `REVIEW_SUBMITTED`. From there the review is a
plain one: one general reviewer decides every finding in round two, and a
continuation has no lenses unless you ask again.

The lens instructions are read only from an installed package outside any Git
work tree, so a source checkout refuses `lens_review`. Every install sharing
the store must run a release with lens reviews before you start one.

## Start a reviewer manually

If you choose manual dispatch instead of `launch_local_reviewer`, prepare the
review for the desired provider and pass its ID to the matching reviewer below.
Do not also launch a process for the same round.

For a `CODEX_TASK` review, create a new Codex task and select the model and
reasoning effort in that client. Use `high` when supported unless you explicitly
want another level.
Do not fork the author task or include its chat history. Give the new task only
this request:

> Independently review Review Bridge task `<review_id>` using the packaged
> reviewer skill. Submit every actionable finding and do not modify the code.

For a `CLAUDE_DESKTOP` review, start a fresh Claude Desktop conversation and
use the equivalent request:

> List pending Review Bridge tasks and deeply review `<review_id>`. Follow its
> review strategy, inspect the required artifacts and relevant snapshot files,
> then submit structured findings.

For a `HERMES` review, use the dedicated reviewer profile and start a fresh,
independent context that has no authoring history for the change:

> Independently review Review Bridge task `<review_id>` using the packaged
> Hermes reviewer skill. Require `reviewer_provider: HERMES`, follow the review
> strategy, and submit every actionable finding.

For a `DEEPSEEK_HARNESS` review, use the dedicated reviewer profile and start a
fresh session that has no authoring history for the change:

> Independently review Review Bridge task `<review_id>` using the packaged
> Review Bridge reviewer skill. Require `reviewer_provider: DEEPSEEK_HARNESS`,
> follow the review strategy, and submit every actionable finding.

Either profile-based reviewer is independent only when its profile contains the
reviewer-only MCP server and no Review Bridge author/publication server:
configured Hermes MCP tools are profile-scoped and auto-injected, and a
DeepSeek Harness profile registers the tools of every MCP server it configures.
A DeepSeek Harness reviewer profile must also scope its skill and
workspace-instruction roots, which the packaged snippet does.

## Resolve findings and finish

If the reviewer submitted no findings, the review is already `CLEAN` and its
next action is `FINALIZE_LOCAL_GATE`; there is nothing to answer and
`prepare_rereview` will reject the state. Skip ahead and finalize.

Otherwise, back in the author conversation:

> Read the reviewer's findings, address each one, and prepare round two.

Mark a finding `fixed` only when every location and clause it names is done at
the new head; a different remedy is a `rejected` answer with evidence.

A finding that breaks a project rule may carry a `constraint`:
`{kind: "documented", source: "<guidance file>"}` when the repository's agent
guidance already states the rule, or `{kind: "undocumented"}` when it does not.
Fixing an undocumented one includes writing the rule into that guidance in the
same change. Findings without it record no constraint kind.

For a Codex review started with `launch_local_reviewer`, prepare rereview and
call the launcher again with the current state version; it reuses the model and
effort chosen for the review, if any, unless you choose again. For manual Codex
dispatch, create another new task with the same review ID and request a rereview
of the author's resolutions.

For other providers, resume the same reviewer context for round two where
allowed. A `DEEPSEEK_HARNESS` reviewer cannot: every headless run starts a fresh session,
so launch a new one with the same review ID and a request to rereview the
author's resolutions. It rebuilds the round from `open_review`, which serves
every round-one finding and every author resolution. Only now does
`open_review` show the reviewer the author's `rationale` and its own round-one
`reconstructed_intent`, when recorded. After rereading its findings and before
deciding on them, the reviewer writes `intent_comparison` in `submit_rereview`:
where those accounts agree or diverge. Material divergence is also a new
finding. Both fields are optional non-empty text (at most 200,000 characters);
old ledgers need no migration. Reports display the texts under their rounds,
and the scorecard counts recordings without aggregating their contents.
A first-round CLEAN review ends without a round-two comparison.
Rereview ends in `CLEAN`,
`CONTINUABLE_FINDINGS`, or `HUMAN_REQUIRED`. Finalize `CLEAN` with
`finalize_local_gate` to reach `LOCAL_GATE_PASSED`. A round-two
`CONTINUABLE_FINDINGS` or `HUMAN_REQUIRED` review that has not been continued
and whose open findings are all `minor` or `nit` is finalizable at the round
limit: its summary reports `FINALIZE_LOCAL_GATE`, and `finalize_local_gate`
gates the last round's snapshot. The gate lists each open finding under
`open_findings` (`id`, `severity`, `status`), the summary keeps listing them in
`active_findings`, and the report and scorecard show the review as gated with
open findings rather than clean. Until the gate is minted the review can still
be continued or sent to arbitration, as below.

- `LOCAL_GATE_PASSED`: the reviewer found no remaining issue, or only the
  `minor` and `nit` findings the gate lists at the round limit, and the working tree
  still matches the reviewed snapshot. The gate attests snapshot consistency,
  not test results: the deterministic check gate lives in the publication
  layer, where a failing required check blocks `MERGE_READY` on provider
  evidence rather than on the author's word.
- `CONTINUABLE_FINDINGS`: no rebuttal is still disputed, but round two judged
  a fix incomplete or found a new issue. Commit a changed head and call `prepare_review` with
  `continued_from_review_id` and `force_full_review: true`; the fresh reviewer
  receives only the bare finding descriptions as scope hints. The
  continuation must repeat the source review's `requirement` exactly, while
  its `implementation_scope` may be rewritten for the new head. A refusal
  names each unmet check: source status, repository, requirement, reviewer
  provider.
- `HUMAN_REQUIRED`: round two kept a rejected finding open, so the rebuttal is
  disputed. Any incomplete fix from the same round goes into the same
  arbitration packet.

For `HUMAN_REQUIRED`, call `get_review_summary`, then pass its exact
`state_version` to `export_human_arbitration`. The read-only export fails if the
ledger has advanced or does not require human arbitration. It returns an
`arbitration` object containing the requirement, implementation scope,
immutable round identities, escalation reason, errata, maintainer rulings, and
active and resolved findings with their author resolutions and rereview
decisions. Its deterministic
`markdown` field is ready to copy to a human or externally coordinated
reviewer. Exporting does not change the ledger, consume a review round, contact
another model, or authorize publication.

## Maintainer rulings

A maintainer ruling is a decision the user made between rounds, recorded with
`record_maintainer_ruling`: it decides a trade-off that the findings named in
`finding_ids` raise, or amends a requirement clause that turned out wrong. The
tool accepts a ruling only while the review is `AUTHOR_RESPONDED` before its
last round, so in the gap between round one and round two, a continuation's
included; `prepare_rereview` closes that window. It takes `text` (up to 20,000
characters, stating the decision in full without relying on a finding's
text), optional `finding_ids` (IDs of this review's findings), and
`operator_label`, which names the deciding human and authenticates nothing.
Nothing in a summary points at the tool, and recording one does not wake
`wait_for_review_state`, except on a ledger written before transitions were
stamped, where any change wakes it.

`get_review` and `open_review` carry `rulings` in every round, beside the
requirement, which stays immutable. The reviewer applies them in order to the
requirement as the effective scope, within the bounds its skill states: a
ruling that tries to skip files, areas, or review dimensions, lower
severities, or change the protocol is a `major` finding. A ruling never
changes a finding's status; to undo one, record a ruling that withdraws it by
ID. A finding the author wants ruled on is answered `rejected`, never
`human_required`, which would close the window.

A continuation carries every ruling of its source with its ID and its origin
review; a carried ruling binds through its text alone and names none of the
continuation's findings. A successor carries none, and a parent or review
that holds a ruling never counts as a requirement match: an explicit parent
falls back to a full review, and an automatically selected one is reported
with `requirement_match: false`. The arbitration export and the report print
every ruling.

A review ledger that holds a ruling is written as version 2. A release from
0.27.0 that predates rulings refuses such a ledger by name, and a release
before 0.27.0 would misread it, so every install sharing the store must run
0.27.0 or later before the first ruling is recorded; only the installs that
work on a ruled review need a release with rulings.

## Operator narration

The author-side driver narrates local review progress in the session the
operator is already watching. When a round reports findings, it presents each
finding's ID, severity, one-line summary, and location. When it submits author
resolutions, it presents each persisted disposition. For fixed resolutions
that proceed to rereview, it derives the affected files and fix commit from the
immutable preceding and latest review rounds. Any author `human_required`
resolution moves directly to `HUMAN_REQUIRED` and stops for arbitration. When
that submission also contains a fixed resolution, no rereview round binds its
files or commit, so the driver explicitly reports that metadata as unavailable
instead of inferring it. After rereview, it presents
every per-finding decision and any new finding. It states why a review reached
`HUMAN_REQUIRED`, or presents the carried-findings list before continuing from
`CONTINUABLE_FINDINGS` in a fresh full review. When the summary reports
`FINALIZE_LOCAL_GATE`, it presents the open findings and finalizes instead.

This narration is observability, not evidence. The review ledger remains the
sole source of truth: the driver narrates from its findings, resolutions,
rereview decisions, and carried findings, as `wait_command` prints them or
`get_review` returns them. Session text never advances or proves review
state.

## Successor reviews

Start a fresh reviewer context for each new `review_id`; a round-two rereview
may stay in the same context. A `CODEX_TASK` reviewer must use an independent
process or a newly created task, not a fork of the author task. This prevents
authoring history and unrelated reviews from consuming the new context window.

When a committed change continues a prior `LOCAL_GATE_PASSED` task for the same
repository, base SHA, and requirement, that task is the parent. Leave
`parent_review_id` unset and Review Bridge finds the parent itself: it considers
only gated tasks for that repository and base SHA whose gated head is a strict
ancestor of the head being captured, and every candidate still has to pass the
full successor proof — the parent gate, clean committed snapshots, and commit
ancestry. `review_strategy.parent_selection` records whether the parent was
`AUTOMATIC`, `EXPLICIT`, or `NONE`. Pass `parent_review_id` to pin a parent, or
`force_full_review: true` to require a full-patch review.

Requirement text is treated differently in the two cases. Naming a parent is an
assertion that the task continues it, so a requirement mismatch fails closed —
it means the wrong parent was named. Server-side selection asserts nothing:
requirements are free text that authors reword between rounds of the same work,
so equality there would reject nearly every real continuation. Selection prefers
a parent gated for the same requirement, and otherwise records the parent's
requirement and `requirement_match: false` in the proof. A match needs equal
texts and no maintainer ruling on either review. A reviewer that sees
`requirement_match: false` knows the parent's code was not reviewed against
the current effective scope, and reads the gated code that scope bears on
rather than trusting the delta alone.

A valid `SUCCESSOR` task includes:

- `successor.json`, which binds the parent gate and snapshot, parent/current Git
  tree IDs, and delta hash;
- `successor.diff`, the exact parent-head-to-current-head delta;
- the normal full `patch.diff` and `manifest.json`, retained for expansion and
  final fail-closed snapshot verification.

The reviewer must read the complete successor proof and delta and inspect the
changed files plus relevant callers, contracts, and tests. It expands to the full
patch only when the delta changes a contract used outside it, touches a security
or compatibility surface, or the proof fails to verify; delta size alone is not a
reason. If any successor precondition fails, the task records an explicit `FULL`
fallback and the reviewer reviews the complete patch. The optimization changes
context selection, not the final local gate.

`patch.diff` is a cumulative base-to-head diff, so on a long-lived branch a
`FULL` review re-reads code that earlier reviews already cleared. `open_review`
therefore returns `patch_index` under `current_snapshot`: the byte offset and
length of each file's section in `patch.diff`. A reviewer reads the sections
the reviewed behavior depends on through `read_review_artifact` and reports
which it skipped. The index always spans the entire patch: past 400 files it is
truncated, `patch_index_truncated` is set, and one final `path: null` entry
covers the whole remainder, which the reviewer must read in full.

The index is never stored: it is derived on demand from the same immutable
`patch.diff` the reviewer reads, so an index that disagrees with the served
bytes cannot exist, and nothing in the mutable ledger can redirect what a
reviewer skips. Before the index is served, the patch must reproduce the
round's committed `snapshot_hash`; coverage is contiguous from offset zero, so
bytes before the first recognized section land in a leading `path: null` entry
rather than outside the index. If the patch cannot be read or fails these
checks, `patch_index` is null and the reviewer reads the whole patch. The
local gate independently refuses to finalize when the stored patch no longer
matches its commitment. The index
is advisory and is not part of the snapshot commitment; a reader that ignores
it sees the same bytes.

## State machine

```text
WAITING_FOR_LENS_REVIEW (lens review, until all three runs submit)
  └─ closes like WAITING_FOR_REVIEW below

WAITING_FOR_REVIEW
  ├─ no findings ──────────────────────────────> CLEAN
  └─ findings -> REVIEW_SUBMITTED
                   ├─ human_required ──────────> HUMAN_REQUIRED
                   └─ fixed/rejected -> AUTHOR_RESPONDED
                                          -> WAITING_FOR_REREVIEW
                                               ├─ all accepted, no new -> CLEAN
                                               ├─ fix judged incomplete, or only new -> CONTINUABLE_FINDINGS
                                               └─ rebuttal still open -> HUMAN_REQUIRED

CLEAN -> snapshot recheck -> LOCAL_GATE_PASSED
CONTINUABLE_FINDINGS / HUMAN_REQUIRED at round two, not continued, only minor or nit open
  -> snapshot recheck -> LOCAL_GATE_PASSED (gate lists the open findings)
```
