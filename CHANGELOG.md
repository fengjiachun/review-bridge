# Changelog

Pull-request references required from: 0.9.1

Every bullet in an entry at or after that version names the pull requests it
describes, and merges deliberately absent from the prose are listed under an
`### Internal` heading in the same entry. Earlier entries predate the
convention. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Unreleased

### Fixed

- (#255) When the Codex configuration names no model, a reasoning effort
  chosen without a model is checked against the model Codex marks as default,
  and the reviewer is launched with that model; before, the launch was refused.
  `list_reviewer_models` marks that model with `is_default` on each entry.

## 0.31.0 - 2026-12-25

### Added

- (#252) Round one now judges whether the change is needed and whether it
  could be smaller. The reviewer instructions gain a step for it, and
  `submit_review` requires a `necessity_report` with the fields `necessity`,
  `design`, `code`, `comments`, and `tests`; a submission with a missing or
  blank field is refused. The `tests` and `design` runs of a lens review
  submit none. The wait command and the full review report
  (`REPORT_FORMAT` 15) print the report, and the workflow skill presents it to
  the user.

### Fixed

- (#251) Move `hono` to 4.13.28, clearing the production advisory
  GHSA-fchq-xxfc-3c5m so the CI audit passes again. It affects only Hono's
  AWS Lambda adapters. The package arrives through
  `@modelcontextprotocol/sdk`.

### Internal

- (#253) Release 0.31.0.

## 0.30.0 - 2026-12-12

### Changed

- (#249) The reviewer instructions no longer say "Small is not a finding".
  RFC 0007's ablation replay found that removing the rule changed neither
  the valid nor the unwanted findings; the other five judgment blocks stay.
  RFC 0007 records the evidence and is Accepted.

### Internal

- (#250) Release 0.30.0.
- (#248) RFC 0007's human audit checks 50 verdicts per set instead of 30%,
  and corpus snapshots no longer need a human review thread.
- (#247) Draft RFC 0007 proposes a blinded ablation replay of the reviewer
  skill's judgment guidance, with a prune rule frozen before the first run.
  A block the rule does not keep is deleted from all four reviewer
  instruction files.
- (#246) A lens-review test now waits for the reviewer run it holds to exit
  before the fixture removes the store. Removing the store used to release
  that run, and its exit receipt could fail the cleanup with `ENOTEMPTY`.

## 0.29.0 - 2026-12-09

### Added

- (#242) `launch_local_reviewer` returns `wait_command`, a shell line for the
  new read-only `server/review-wait.mjs`. Run in the background, it waits
  until the review no longer needs its reviewer and prints the findings, or
  after a rereview the decisions and open findings, and the next action. It
  exits 3 when a launched reviewer exited without submitting a verdict. The
  workflow skill uses it after every `CODEX_TASK` launch;
  `wait_for_review_state` stays for hosts without a shell and human-paced
  reviewers.

### Fixed

- (#243) Move `cross-spawn` to 7.1.2, clearing the production advisories
  GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, and GHSA-w3gc-668g-rf8f so the
  CI audit passes again. All three are command or argument injection and
  affect Windows only. The package arrives through
  `@modelcontextprotocol/sdk`.

### Internal

- (#245) Release 0.29.0.
- (#244) Move the development dependency `node-forge` from 1.4.3 to 1.4.4,
  clearing its open security alert. It arrives only through
  `@anthropic-ai/mcpb`, which the build uses to validate and pack the Claude
  extension; it is not part of any packaged runtime.

## 0.28.0 - 2026-11-27

### Added

- (#238) A local review that has used its last round, has not been
  continued, and has only `minor` or `nit` findings open can now be
  finalized by `finalize_local_gate` (RFC 0006, D1). Its summary reports
  `FINALIZE_LOCAL_GATE`, the gate attests the last round's snapshot and
  lists the open findings under `open_findings`, and the report
  (`REPORT_FORMAT` 13) and scorecard (schema 6, `gated_with_open_findings`)
  show such a review as gated with open findings rather than clean.
- (#239) Between round one and round two, `record_maintainer_ruling` records
  a decision the user made, deciding a trade-off the named findings raise or
  amending a requirement clause (RFC 0006, D2). The next reviewer receives
  the rulings beside the requirement and applies them as binding scope
  within bounds every reviewer skill states; a continuation carries them,
  and a ruled parent or review never counts as a requirement match. A ledger
  holding a ruling is version 2, so every install sharing the store must run
  0.27.0 or later before the first ruling. The arbitration export and the
  report (`REPORT_FORMAT` 14) print every ruling.

### Fixed

- (#237) A local reviewer that started and exited before the launch saw its
  start receipt is no longer reported as `Reviewer failed to start: <code>`.
  An exit receipt with an exit code or signal means the reviewer spawned, so
  the launch keeps waiting for the start receipt until its startup deadline.

### Internal

- (#241) Release 0.28.0.
- (#209) Move the development dependency `node-forge` from 1.4.0 to 1.4.3,
  clearing its open security alerts. It arrives only through
  `@anthropic-ai/mcpb`, which the build uses to validate and pack the Claude
  extension; it is not part of any packaged runtime.
- (#235) Draft RFC 0006 specifies two local-review changes. A review whose
  last round leaves only minor or nit findings open can pass the local gate,
  with those findings listed in the gate. A maintainer ruling recorded
  between rounds reaches the next reviewer as binding, bounded scope.

## 0.27.0 - 2026-11-27

### Added

- (#232) The packaged collector's `--baseline` mode builds the Codex baseline
  `start_publication` needs. Given a review ID, `--repo`, `--pr`, and the
  pinned `--codex-actor-id`, it reads the authorized head from the store,
  refuses a pull request whose head differs, walks every page of the three
  Codex feeds, and writes the version-2 baseline into the private store,
  printing only a receipt. It writes nothing while the baseline is
  incomplete, such as when a Codex review is still pending, and names the
  possible causes. `start_publication` takes that file as
  `codex_review_baseline_path`; exactly one of it and the inline
  `codex_review_baseline` is required, and the workflow skill now uses the
  file. In both collector modes an explicit `--out` is now refused unless Git
  positively reports the path outside any work tree, rather than whenever the
  check fails to find one.

### Fixed

- (#233) A review ledger whose `version` this release does not read is
  refused with `LEDGER_VERSION_UNSUPPORTED`, naming the record, the version
  found, and the versions supported, instead of being read by older rules.
  The same holds for the snapshot manifest and successor proof each round
  carries. Installs sharing one store upgrade one at a time, so an older
  process can meet a ledger a newer one wrote. A ledger with no `version` is
  refused too: every release has written version 1. The packaged GitHub
  collector refuses a publication ledger of an unknown version before any
  GitHub request. The scorecard skips such review and publication ledgers
  with that reason, the miss report lists such review ledgers among its
  skipped ones, and release verification fails on an existing release record
  of another schema rather than comparing it. CONTRIBUTING states when a
  record's version is bumped.

### Internal

- (#234) Release 0.27.0.
- (#231) CONTRIBUTING states that the version labels in the guides change only
  in the release commit; a guide on `main` describes `main`.

## 0.26.0 - 2026-11-26

### Added

- (#228) `list_reviewer_models` lists, for `CODEX_TASK`, the models the MCP
  host's Codex offers with each model's supported reasoning efforts, beside
  the model the Codex configuration names and the `high` effort default.
  Other providers answer that it is not available. The author calls it only
  when the user asks to choose a reviewer model or effort, or names one.
- (#229) An optional lens review, as RFC 0005 specifies. `prepare_review`
  takes `lens_review: true` with `force_full_review` for `CODEX_TASK`, from an
  installation outside any Git work tree. Round one, in the new status
  `WAITING_FOR_LENS_REVIEW`, runs the general reviewer plus `tests` and
  `design` lens reviewers on the same snapshot; each run's submission waits in
  its own entry until the third closes the round into the one ledger, each
  lens finding tagged with its `lens`. Round two and later are unchanged. The
  author passes `lens_review` only when the user asks for one, and never
  offers it. Errata are refused during the lens round. Reports show lens runs
  and lens findings (`REPORT_FORMAT` 12), and the scorecard counts the new
  status (`SCORECARD_SCHEMA_VERSION` 5).

### Changed

- (#228) `launch_local_reviewer` takes optional `model` and
  `reasoning_effort`. Either one is checked against a fresh model list right
  before launch; a model the list does not offer, or an effort that model
  does not support, is refused, with nothing substituted. An effort given
  alone is checked against the configured model, and the reviewer is started
  with that model. A choice carries to the
  review's later rounds until the user chooses again; a new review or a
  continuation starts at the defaults, which are unchanged: the configured
  model at `high` effort. Each round's `requested` now also records
  `model_source` (`configuration` or `selected`) and
  `reasoning_effort_source` (`default` or `selected`); rounds recorded by
  earlier releases read and render as before.

### Internal

- (#230) Release 0.26.0.
- (#227) Accepted RFC 0005 specifies an optional lens review. On the user's
  request, Review Bridge will run `tests` and `design` lens reviewers beside
  the general reviewer in round one, with their findings in the same review
  ledger.

## 0.25.0 - 2026-11-25

### Changed

- (#219) `prepare_review` no longer requires `reviewer_provider`; a review
  prepared without one is bound to `CODEX_TASK`. Pass another provider only
  to use it.
- (#221) Both report tiers open with a conclusion: one line naming the pull
  request, base and head, reviewer, round count, review status, and the
  publication summary's status; a findings table with each final disposition
  and the round that raised it; and the open findings with the next step.
  Statuses, open findings, and next steps come from the review and
  publication summaries, finding details from the review ledger. The audit
  detail follows unchanged.
  `REPORT_FORMAT` is now 11.
- (#212) `list_reviews` requires `repository_path` and returns only the
  reviews whose stored `repository_path` equals it exactly. Callers must pass
  the repository's resolved top-level path, as `prepare_review` stores it
  and `get_review` reports it.
  An unfiltered call over the whole store had grown past the client's
  result size limit again.
- (#213) The author tools that change a review -- `prepare_review`,
  `launch_local_reviewer`, `submit_resolutions`, `prepare_rereview`, and
  `append_review_erratum` --
  return the compact review summary instead of the full ledger, and
  `finalize_local_gate` returns that summary under `review` beside `gate`.
  The summary is the `get_review_summary` shape without the dispatch exit
  record. Call `get_review` for the requirement, finding text, resolutions,
  decisions, or errata.
- (#214) The local `CODEX_TASK` reviewer now runs on the model set in the MCP
  host's Codex configuration (`model` in `~/.codex/config.toml`, or the file
  under `CODEX_HOME`): `launch_local_reviewer` passes no `--model` for new
  launches. After upgrading, reviews use that configured model, not
  the one previously selected through Review Bridge. Reasoning effort is
  always `high`, passed on every new launch. A round records
  `{"reasoning_effort":"high"}` as its requested configuration, and reports
  print it with the model as coming from the Codex configuration. Rounds that
  earlier releases launched keep and report the model they recorded; a
  pending round launched again after the upgrade records the new request,
  and its history keeps the earlier selection.
- (#216) A continuation from `CONTINUABLE_FINDINGS` no longer requires the
  `implementation_scope` to match the source review; the new review records
  the scope passed for the new head. The requirement must still match, and
  only a `CONTINUABLE_FINDINGS` source can be continued. A refused
  continuation now names each unmet check (source status, repository,
  requirement, reviewer provider) instead of one combined message. The
  manual summary's `prepare_review` inputs for `ADDRESS_LOCAL_FINDINGS`
  describe `implementation_scope` as the scope for the new head.
- (#220) The workflow skill waits on the host's pull-request event wake-ups,
  where the host offers them, instead of repeatedly collecting GitHub
  observations. A wake is not evidence: after a wake the agent collects and
  records a fresh observation and follows the publication summary's
  `next_action`. Hosts without such wake-ups keep the existing back-off rule,
  and every collection still respects rate-limit and retry signals.

### Removed

- (#214) The `discover_reviewer_options` and `select_reviewer_configuration`
  author tools, the stored per-repository reviewer preferences, and the
  `environment_id` check on launch. Review Bridge no longer reads or writes
  `reviewer-preferences/`; existing files there stay on disk and can be
  deleted. To change the reviewer model, change the Codex configuration.
- (#217) The autonomous workflow's author tools: the workflow lifecycle
  (`start_autonomous_workflow`, `list_autonomous_workflows`,
  `get_autonomous_workflow`, `get_autonomous_workflow_summary`,
  `record_workflow_head`, `bind_workflow_review`,
  `bind_workflow_publication`, `advance_local_workflow`,
  `advance_remote_workflow`, `pause_autonomous_workflow`,
  `resume_autonomous_workflow`, `cancel_autonomous_workflow`,
  `release_workflow_claims`), its budgets (`extend_change_size_budget`,
  `acknowledge_change_size_warning`, `extend_local_cycle_budget`,
  `extend_remote_cycle_budget`), the external action trail
  (`plan_codex_task_dispatch`, `launch_codex_task_dispatch`,
  `record_codex_task_observation`, `plan_workflow_push`,
  `record_push_observation`, `plan_draft_pull_request`,
  `record_draft_pull_request_observation`, `plan_mark_pull_request_ready`,
  `record_mark_ready_observation`, `plan_return_to_draft`,
  `record_return_to_draft_observation`, `mark_workflow_action_executing`,
  `complete_workflow_action`, `abandon_workflow_action`), thread handling
  (`get_thread_resolution_plan`, `get_invalidated_resolution_plan`,
  `plan_thread_reply`, `record_thread_reply_observation`,
  `plan_thread_resolution`, `record_thread_resolution_observation`,
  `record_automatic_resolution`, `plan_thread_unresolve`,
  `record_thread_unresolve_observation`, `record_automatic_unresolve`), and
  the autonomous publication projections (`get_autonomous_pre_ready`,
  `get_autonomous_terminal`). `start_publication` no longer accepts
  `workflow_id` or `expected_workflow_revision`: a call that still sends them
  has both ignored and creates an unbound version-2 publication. The packaged skill's
  autonomous route and `docs/autonomous-workflow.md` are gone. Manual local
  review and the hand-driven publication ledger remain unchanged.
  Upgrading: workflow records under `workflows/` in an existing store stay
  on disk.
- (#218) Version-3 (workflow-bound) publications can no longer be used:
  `get_publication` still reads one, and the tools that act on an existing
  publication (`get_publication_summary`, `record_codex_review_request`,
  `record_github_snapshot`, `acknowledge_codex_review_ambiguity`,
  `finalize_publication_gate`, `verify_publication_gate`, and
  `render_review_report`) refuse it with `PUBLICATION_READ_ONLY`.
  `start_publication` for that review still returns
  `PUBLICATION_ALREADY_STARTED`.
  No publication tool reads `workflows/` any more, so a version-3
  publication no longer needs its workflow record. Reports no longer mark
  review threads as resolved automatically, and their format number is now 10.
- (#222) Remove workflow statistics from the scorecard: the "Workflow budgets
  and repair cycles" section, the workflow and audit-log corpus rows, and the
  JSON `workflows`, `skipped_workflows`, `skipped_audit_logs`, the scope's
  workflow fields, and the corpus workflow and audit-log counts. Its JSON
  schema is version 4. The state inventory no longer reads `workflows/` and
  no longer counts `reviews/<id>/workflow-binding.json` as a ledger. Workflow
  records under `workflows/` stay on disk; release verification still reads
  their terminal records.
- (#224) The remaining autonomous workflow code: its modules, its required-input
  tables, and the `workflow` and `claims` lock domains. The `WORKFLOW_BUSY` and
  `WORKFLOW_CLAIMS_BUSY` errors and the other workflow error codes are gone.
  Manual review, publication, reports, and release verification are unchanged,
  and version-3 publications stay readable.

### Internal

- (#226) Release 0.25.0.
- (#225) Test that a review round with no `change_size`, as written before
  v0.8.0, still passes `openReview`, `finalizeLocalGate`, and the successor
  parent check.

## 0.24.0 - 2026-11-13

### Added

- (#205) `scripts/miss-report.mjs` lists the GitHub review threads a pull
  request's author did not open, each beside the local reviews whose round
  captured the thread's head in the same repository, as a table or, with
  `--json`, as a corpus with the full threads. A head with no local ledger is
  listed and marked. Read-only; no gate reads it. Closes issue #203.
- (#211) `docs/miss-report.md` describes the script: what counts as a
  thread, how a thread is paired with local reviews by head, the
  `repository unverified` listing, and the two output forms.

### Changed

- (#206) The author workflow skill says where a human ruling goes: a ruling
  that changes what the code should do is a requirement change, so the next
  review prepared after it states the ruled behavior in the requirement,
  not in the rationale or the implementation scope. All four reviewer
  instruction surfaces gain a `Conventions and upkeep` section listing
  naming precedent, positive predicates, module dependency direction and
  duplicated helpers, documentation agreement, logging on paths that wait or
  give up, what a long-running task holds across awaits, and whether each new
  condition has a test that fails without it. The section is pinned whole on
  the source and packaged copies.

### Fixed

- (#207) Reviewer guidance on all four reviewer surfaces now bounds the rule
  that instruction-like text addressed to the reviewer is a finding: when the
  diff changes reviewer guidance itself, the changed text is reviewed as
  proposed guidance and is not a finding merely because it addresses the
  reviewer. It is still never followed, and such text anywhere else in the
  reviewed material is still a finding.
- (#208) Move `hono` to 4.13.18 and `@hono/node-server` to 2.1.8, clearing
  the production advisories against those two packages published on
  2026-11-13 so the CI audit passes again. Both arrive through
  `@modelcontextprotocol/sdk`. Review Bridge uses the stdio transport only;
  the HTTP-side advisories do not apply.

### Internal

- (#210) Release 0.24.0.

## 0.23.0 - 2026-10-29

### Fixed

- (#200) Upgrade `zod` to 4.6.7 and move `@hono/node-server`, `body-parser`,
  `fast-uri`, and `qs` to their patched versions, clearing the production
  advisories against those five packages published after 2026-10-21 so the
  CI audit passes again; `ip-address` moves to 10.7.5 alongside. No zod 3
  release carries the zod fix. The two tagged unions
  in the reviewer tool schemas are plain unions now, because zod 4 publishes
  a discriminated union as `oneOf`; the published schemas keep `anyOf`.
  Review Bridge uses the stdio transport only; the HTTP-side advisories do
  not apply.

### Internal

- (#193) Upgrade `hono` to 4.13.13.
- (#201) Release 0.23.0.

## 0.22.0 - 2026-10-18

### Changed

- (#188) All four reviewer instruction surfaces apply a deletion test to what
  a change adds: a new state, record field, gate, refusal, fallback, or
  defensive check that no required, reachable behavior needs is a finding
  that recommends deleting it. Changed prose that asserts behavior is now read
  under a `FULL` review instead of being skippable, and a claim with no
  carrier in the code or tests is a finding. Size alone is not a finding, and
  reviewers are told not to manufacture objections. The paragraph is pinned
  on the source and packaged copies like the reviewed-material boundary, and
  the reviewer server's initialization instructions no longer let a `FULL`
  review skip changed prose either.

- (#190) The packaged Hermes reviewer snippet sets `platform_toolsets.cli` to
  an empty list, so the reviewer profile carries no built-in terminal, file,
  web, or code-execution toolsets beside the Review Bridge reviewer server.
  Existing reviewer profiles need the key added; `hermes -p <reviewer-profile>
  tools list` should show every built-in toolset disabled. Because that also
  removes Hermes' skills tools, both reviewer launches now preload the skill
  with `chat -s review-bridge-reviewer`, the round-two resume included, since
  a resumed session does not keep a preload. The snippet parser accepts that
  one empty list.

- (#191) `list_reviews` and `list_pending_reviews` return one five-field row
  per review instead of the whole ledger: `id`, `status`, `repository_path`,
  the latest round's `head_sha`, and `updated_at`, newest first. The
  unfiltered `list_reviews` result had passed the 10 MB stdio message limit
  and closed the connection. Callers read details with `get_review_summary`
  or `get_review`. Pending-review rows no longer carry the requirement text;
  a reviewer reads it from `open_review`.

### Fixed

- (#187) The `submit_resolutions` description no longer says a rejection
  comes with evidence: `evidence` is optional for every disposition and the
  server never required it. What evidence each disposition needs stays in the
  workflow skill's findings route.

### Internal

- (#189) The fake reviewer in `test/reviewer-options.test.mjs` waits on a
  hold file instead of a fixed delay, so the concurrent-replacement refusal
  no longer depends on timing.
- (#192) Release 0.22.0.

## 0.21.0 - 2026-10-16

### Changed

- (#182) Remove the advisory panel route: the workflow skill's advisory panel
  and advisory `CODEX_TASK` sandbox references, the packaged
  `advisory-sandbox-launch.mjs`, `advisory-panel-checkout.mjs`, and
  `isolated-git.mjs` scripts, and the dispatch contracts and release checks
  that pinned them. The route went nearly unused. The `CODEX_TASK` dispatch
  reference keeps the statement that its sandbox bounds writes and network,
  not reads, so it is never pointed at code someone else wrote. The four
  reviewer instructions no longer mention advisory reviews. Images the
  launcher built are tagged `review-bridge-advisory-codex:<version>-<hash>`
  and can be removed with `docker image rm`.

- (#183) Remove advisory mode from the server. `prepare_review` no longer
  takes `advisory`, review outputs no longer carry it, and the refusals it
  armed are gone. `get_review_summary` drops `current_snapshot.worktree_clean`,
  which only the panel read. The report loses its advisory wording, so
  `REPORT_FORMAT` is 8. The scorecard drops `--review-type`,
  `reviews_by_type`, and `advisory_reported`, and its JSON schema is version
  3. A ledger an earlier version wrote with `advisory: true` is now read as an
  ordinary review; delete its `reviews/<review_id>` directory if it should not
  be counted or continued.

### Fixed

- (#185) A Codex result comment that opens with the app's
  `<!-- codex-review-receipt:v1 -->` marker classifies as the same comment
  without it, so a clean answer binds as `CLEAN` again instead of leaving the
  publication at `GITHUB_REVIEW_UNKNOWN` (issue #184).

### Internal

- (#186) Release 0.21.0.

## 0.20.0 - 2026-10-14

### Added

- (#179) Record optional round-one reconstructed intent and round-two intent comparison
  in the review ledger, report, and scorecard; guide all four reviewer providers
  through the comparison while keeping round one blind (issue #178).

- (#177) `start_publication` and `get_publication_summary` report
  `prior_ledgers_for_pull_request`, the number of other publication ledgers in
  the store for the same `repository_id` and `pr_number`. It is derived at call
  time, never stored, and decides nothing, so a remote-only loop driven by
  hand can see how many heads came before. The scorecard adds a Ledgers per
  pull request section with a distribution and the top three, omitted under
  review filters as workflow statistics are.

### Fixed

- (#177) The GitHub observation collector retries a gh call once, after a
  second, when it failed with no HTTP response at all: a connection reset,
  EOF, timeout, TLS handshake, or gh's "error connecting to". HTTP errors and
  parse failures are not retried, and nothing new is recorded.

### Changed

- (#176) Add `docs/overview.md`, a product overview of the problem, design
  principles, store layout, local review, publication gate, autonomous
  workflow, clients, reports, and anonymized usage data, with a Chinese
  edition in `docs/overview.zh.md`, both linked from the README
  documentation table.

### Internal

- (#180) Release 0.20.0.

## 0.19.0 - 2026-10-09

### Added

- (#173) A finding may carry an optional `constraint` saying whether it breaks
  a project rule the repository's agent guidance already states
  (`documented`, with its `source` file) or one it does not (`undocumented`).
  The reviewer guides say when to set it, and the author guide makes writing
  the rule down part of fixing an undocumented one. The scorecard adds
  Findings by constraint with the undocumented share, the finding search adds
  `--constraint`, and the report headings name the kind.
- (#174) `prepare_review` takes an optional author `rationale`: design
  decisions, dropped alternatives, parts intentionally fixed, and doubts,
  written before any finding. The reviewer reads it in round two, once the
  author has answered a finding, and checks it against its round-one findings
  and snapshot. It stays out of the snapshot; `get_review`, the review report,
  and the human arbitration export carry it, and the compact summary reports
  only `has_rationale`.

### Fixed

- (#172) Upgrade `@modelcontextprotocol/sdk` to 1.32.1 and move `proxy-addr`,
  `ip-address`, and `fast-uri` to their patched versions, clearing the four
  production advisories published between 2026-09-28 and 2026-10-06 so the
  CI audit passes again. Review Bridge uses the stdio transport only; the
  SDK's HTTP-side behavior changes do not apply.

### Internal

- (#175) Release 0.19.0.

## 0.18.0 - 2026-09-25

### Changed

- (#167) Update the user guides for reviewer model selection and launch,
  multi-client upgrades, troubleshooting, and monthly review statistics.
- (#169) A `fixed` finding the rereview keeps `still_open` now moves the
  review to `CONTINUABLE_FINDINGS` and is carried into the next full review.
  Only a `rejected` finding the rereview keeps open escalates to
  `HUMAN_REQUIRED`. `REREVIEW_CONTINUABLE_FINDINGS` records an
  `incomplete_fixes` count, and the author guidance defines `fixed` as every
  named location and clause done.

### Fixed

- (#168) Fail release pre-flight on a CHANGELOG claim that no merge in the
  range contains, instead of deferring it to the final phase, so an issue
  number written as a pull request no longer ships in a release entry. The
  release pull request named with `--release-pull-request` stays the only
  exemption. Pre-flight now also discovers squash-merged pull requests from
  their `(#N)` commit subjects, so both claim directions cover them. Closes
  issue #137.

### Internal

- (#170) Release 0.18.0.

## 0.17.0 - 2026-09-23

### Added

- (#165) Let author MCP clients discover local Codex reviewer models and
  reasoning efforts, explicitly select a supported pair, and preserve it across
  rereviews and recovery. Reject unavailable choices or runtime changes before
  launch, include the reviewer skill in every client package, and report
  requested settings separately from unavailable remote identity.

### Changed

- (#164) Require authors and reviewers to assess test value, clarity, and
  reliability, favor focused coverage, and question redundant or
  implementation-mirroring tests.

### Fixed

- (#162) Default Codex review launches and task creation to `high` reasoning
  effort, preserving the configured model and explicit effort overrides.
  Persist the selected effort in autonomous task dispatches for recovery, and
  document the default for manual initial reviews and rereviews.

### Internal

- (#166) Release 0.17.0.

## 0.16.0 - 2026-09-21

### Added

- (#160) Filter review scorecards by UTC creation-time range, exact persisted
  repository path, gate/advisory type, and FULL/SUCCESSOR strategy. All review
  metrics and corpus timestamps use the selected reviews; any filter omits
  workflow statistics with an explicit reason. JSON schema 2 records the
  selection and counting scope, and distinguishes omitted workflow statistics
  from zero counts. Submitted advisory reports no longer appear in flight.

- (#159) Add the read-only `review-findings.mjs` CLI for historical findings,
  with repository, file, keyword, severity, author disposition, and rereview
  decision filters. Results preserve each finding's original snapshot and
  ledger location, distinguish rereview evidence, and report damaged records.

### Fixed

- (#160) Accept `--option=value` in the historical finding-search CLI so
  literal option names such as `--store` can be searched, while preserving
  missing-value and duplicate-option checks.

### Internal

- (#161) Release 0.16.0.

## 0.15.3 - 2026-09-19

### Fixed

- (#157) Wrap every line longer than 80 columns inside a review report's
  fenced free-text blocks at whitespace, so a requirement, explanation,
  recommendation, or rationale the ledger carries on one long line no longer
  renders as one horizontally scrolling line. Lines that already fit and
  existing newlines are unchanged, and a token longer than the column is
  emitted whole on its own line rather than split. The fence is still longer
  than any backtick run inside it. `REPORT_FORMAT` is 3, so a report an earlier
  renderer wrote keeps its own name.

### Internal

- (#158) Release 0.15.3.

## 0.15.2 - 2026-09-17

### Changed

- (#153) Move the README's per-client install sections, the autonomous workflow,
  the GitHub publication gate, and most of Troubleshooting into pages under
  `docs/`, each naming the release it describes, and leave a link in their
  place. `docs/review-flow.md` now covers the review report, advisory panels,
  the container launcher for advisory `CODEX_TASK` members, the sha256
  publication refusal, and the workflow skill's routes, and no longer reports
  compensating unresolve as missing. Part of issue #152.
- (#155) Cut the README to a front door for people: what Review Bridge is, a
  Codex plugin install, one example from a commit to `MERGE_READY`, and links.
  The manual local review, successor reviews, and the state machine move to
  `docs/local-review.md`. The Hermes provenance sentences and the provider
  binding that tests pinned in the README move into the workflow skill's
  Hermes and Prepare references, and the tests read them there. The build no
  longer copies the README into its output, where its links into `docs/` could
  not resolve; the source archive carries the documentation. Part of
  issue #152.

### Internal

- (#153) `scripts/render-reference.mjs` generates `docs/reference.md` from the
  tools each server role lists and the error codes `src/` raises, and a test
  fails when the committed page differs. `verify-release.mjs`, in both its
  pre-flight and final phases, fails with `DOCS_UNTOUCHED` when the release entry
  has `### Added` and no file under `docs/` or `README.md` changed in the range
  beyond its version strings.

- (#154) issue #145 second phase: `nowIso` and the exported
  `getPublicationFindingsReview` in `src/publication.mjs` are deleted, since
  nothing in the repository referenced either. `derivePublicationStatus`
  stays as the status-derivation oracle the publication tests use.
- (#156) Release 0.15.2.

## 0.15.1 - 2026-09-16

### Internal

- (#151) The 0.15.1 release pull request, whose merge carries the v0.15.1 tag
  and whose own changelog bullet is this one. It carries no code change: the
  0.15.0 entry wrote the issue its #149 bullet closes in the parenthesized
  form this file reserves for pull-request claims, so the release verifier
  read it as a claim on a pull request the range does not contain and refused
  to record 0.15.0. That reference now reads `issue #148`, and this release
  exists so the evidence chain carries a verified record.

## 0.15.0 - 2026-09-16

### Added

- (#146) `scripts/review-report.mjs` prints a brief by default: the terminal
  state and where the review goes next in the first two lines, a fact table,
  the findings still open before the ones already settled, the round-level
  facts, and a pointer to the full rendering. `--full` prints the rendering the
  script printed before, which is still what `render_review_report` writes
  beside the ledger, and `--json` names which tier it rendered. Both tiers read
  the same ledgers through the same reader. Every number in the brief is
  counted over the ledger; the renderer calls no model, so a line that would
  read across findings to say what they have in common is out of its reach.

### Changed

- (#146) `REPORT_FORMAT` is 2. The full rendering is unchanged apart from the
  format number it now prints, and a report written at format 1 keeps its own
  file name rather than colliding with a format-2 render of the same ledger.

### Internal

- (#147) Inventory the state space before deleting any of it (#145 phase 1):
  `scripts/state-inventory.mjs` reports every SCREAMING_CASE literal in `src/`
  with its definition, its producers -- a refusal code kept apart from a value
  written into a ledger -- its consumers, how often the real store and the tests
  hold it, and whether any path from a tool surface reaches a producer, grouping
  the constants as the ruling does. Given a `NODE_V8_COVERAGE` directory it also
  says which producer lines a run executed. Nothing in `src/` changes.
- (#143) Memoize the expensive test lifecycle prefixes: each is built once per
  test file and later callers get a private copy restored to the same absolute
  path, served only while the build started under a minute ago.
- (#149) Take the time base of every fabricated ledger and observation
  stamp from the caller, issue #148: `resolvedThread`, `resolutionRecord`, the
  lifecycle-event helpers, and `appendHistoricalResolutionProof` require an
  `at` instead of reading the wall clock, which raced the build time a
  memoized prefix keeps and made one terminal-projection test fail on the
  macOS runner once the snapshot was served more than a few seconds later.
- (#150) The 0.15.0 release pull request, whose merge carries the v0.15.0 tag
  and whose own changelog bullet is this one.

## 0.14.1 - 2026-09-13

### Changed

- Narrow the 64-character object id back to the readers a sha256 repository
  can reach before it is refused by name (#139). 0.14.0 let every guard over a
  locally named object id accept 40 or 64 characters, but the
  `REPOSITORY_OBJECT_FORMAT_UNPUBLISHABLE` refusal it added runs before any
  publication, workflow, workflow binding, or scorecard entry exists, so none of
  them can hold a 64-character id and the wider guard only let a damaged one
  through. Two readers keep both widths: the local gate, which a local review of
  a sha256 repository writes and which `start_publication` and the review report
  read before any refusal, and the `base_sha` and `head_sha` handed to
  `authorize_remote_publication`, which are checked before the repository is
  known. `start_autonomous_workflow` now checks its `base_sha` after the
  refusal instead of before it, so it needs no wide guard. Everything else --
  the stored ledger, the remote authorization file, audit events, the gate
  projection, request and acknowledgement heads, the workflow and its binding,
  the scorecard's `addressed_head_sha`, and the authorization head the
  observation normalizer and the Codex adapter read -- is back to 40. Those
  40-character guards now share one judge, `isFullSha`, that checks the value is
  a string before matching it: `RegExp.test` coerces its argument, so a stored
  one-element array holding a SHA passed the bare regex the guards had used.
- Route the workflow skill by mode and reviewer provider, with detailed flows
  in packaged references. Separate unchanged workflow revisions from polling
  cadence, retaining local wait timeout semantics and protocol boundaries
  (#140).

### Internal

- (#142) The 0.14.1 release pull request, whose merge carries the v0.14.1 tag
  and whose own changelog bullet is this one.

## 0.14.0 - 2026-09-13

### Added

- Accept a repository created with `git init --object-format=sha256`, whose
  objects are named with 64 hexadecimal characters rather than 40, on the local
  path, issue #128 (#135). `src/object-id.mjs` holds one judge,
  `isLocalObjectId`, that accepts either width, and every guard over an object
  id Review Bridge reads from the local repository decides through it: the
  publication's local-gate, remote-authorization and stored-ledger reads, its
  audit event head and gate projection; the workflow's base and heads,
  `addressed_by`, and `findings_review.reviewed_head_sha`; the workflow
  binding's projection of the same; the scorecard's `addressed_head_sha`; and
  the two guards that live in the GitHub-facing modules but read the
  publication's own authorization head, `authorization()` in
  `src/github-observation.mjs` and `authorization_head_sha` in
  `src/github-adapter.mjs`. Object ids GitHub reported keep their own 40-only
  guard, now named `assertGithubSha` where it was `assertSha`: a pull request's
  head and base, a branch tip, a comparison's ends, a check run's head, a
  review's `commit_id`, and the thread ancestry's `finding_head_sha`. GitHub
  hosts no sha256 repository, so a 64-character id in a feed is a malformed
  observation rather than a wide one.

  Because GitHub cannot host such a repository at all, asking GitHub about one
  is refused by name -- `REPOSITORY_OBJECT_FORMAT_UNPUBLISHABLE` -- when the
  request is authorized rather than when it first reaches the network:
  `authorize_remote_publication`, the start of a publication over a local gate,
  and `start_autonomous_workflow`, whose arc is aimed at a pull request and
  which therefore refuses before it plans a push. This replaces a refusal that
  until now happened by accident, over a SHA's length, deep inside an
  observation reader.

### Fixed

- Keep a carried erratum's origin review across a chain of continuations,
  issue #132 (#134). `continuationErrata` stamped every copied entry with the
  ledger it was copying from, so over A -> B -> C an erratum appended in A
  arrived in C named as coming from B, and the review report rendered that
  attribution faithfully. The copy now keeps an entry's existing origin and
  stamps the source ledger only on a first copy, so the field always names the
  ledger the erratum was appended in. Ledgers written before this keep the
  values they carry: nothing can recover an origin a ledger never kept.

### Internal

- (#136) The 0.14.0 release pull request, whose merge carries the v0.14.0 tag
  and whose own changelog bullet is this one.

## 0.13.0 - 2026-09-11

### Added

- Render a human-readable Markdown report of a review from its ledger once a
  gate passes, issue #123 (#124). `src/report.mjs` holds
  `renderReviewReport`, a pure renderer over `review.json` and, when present,
  `publication.json`, or over the publication and its authorization alone for
  a `REMOTE_ONLY` publication, which has no review ledger (a local-gate
  publication whose review ledger is missing is refused as an incomplete
  store, not rendered as a skipped review): requirement and scope, base and
  head, provider, each round's own strategy and successor proof, each round's
  findings with the author's disposition and rationale, the rereview decision
  and the verification behind a sustained rebuttal, the findings a
  continuation carries with the review that raised each, each round's
  snapshot and the head relation between rounds, the terminal state, and the
  pull request, Codex results and their correlation, required checks, threads
  and their outcome, supersessions and acknowledgements, and the observation
  a `MERGE_READY` derivation rests on, by revision and canonical digest. A
  thread's outcome is the observation's resolved flag read against the
  server's own replay of the resolution records and their lifecycle, so a
  resolution later invalidated, unresolved for repair, or superseded is
  reported as history rather than as the reason the thread is resolved; the
  Codex and checks gates come from the same functions the publication read
  surfaces use, and the gate's verdict is the publication summary's own,
  workflow binding and terminal replay included, never a bare derivation over
  the ledger alone; a publication that moves between the ledger read and the
  summary read fails the render with `PUBLICATION_MOVED_DURING_RENDER`
  rather than filing one revision's report with the next revision's verdict.
  Every ledger is admitted by the reader the server itself uses: the
  publication by the canonical, schema-validated reader that requires the
  review ID inside to match, and the gate or authorization file by the
  binding check that ties it to the ledger, a `LOCAL_GATE_PASSED` review
  requiring its gate even before any publication exists, so a file copied in
  from another review fails the render with that reader's error and nothing
  is written. Every string the ledger holds is escaped to the shape it
  occupies -- one line, or a fence longer than any run it contains -- so no
  finding title or rationale can open a heading, table row, or fence of its
  own. The author tool `render_review_report` writes
  `reviews/<review_id>/report-r<state_version>[-p<revision>-s<summary digest>].md`
  (`report-p<revision>-s<summary digest>.md` when remote-only) beside the
  ledger -- the digest covers the summary fields the report prints, so a gate
  appearing or evidence expiring, which move no ledger revision, write a new
  report instead of reusing one that says otherwise -- and returns a receipt
  -- path, byte count, sha256, the ledger revisions rendered, and whether the
  file at that revision already existed -- never the Markdown, which can run
  to megabytes and would land in the driver's context after every gate; it
  changes no ledger, consumes no round, and touches no gate, and
  `required_inputs` declares it under the review `PUBLISH` action and the
  publication `FINALIZE_PUBLICATION_GATE` action. The packaged
  `scripts/review-report.mjs <review_id> [--json] [--store <path>]` prints
  the same render and writes nothing. The workflow skill's Finish step renders
  it once `LOCAL_GATE_PASSED` is recorded and the Publish step once the ledger
  reads `MERGE_READY`, prints the path, and runs `plannotator annotate` when
  `plannotator` is on PATH; annotations never flow back into the ledger, and
  a failure there changes no gate and no workflow state.
  `REVIEW_REPORT_CONTRACT` pins both steps in the source and packaged skill.
  The footer states, in the terms the README uses for operator narration,
  that the report is a projection of the ledger, not evidence, naming only
  what the report itself read: the ledger files it rendered (the review
  ledger, the publication ledger and its gate or authorization file) and the
  publication summary the server computed over its own inputs, by digest.
- The advisory `CODEX_TASK` member is launchable again, through a container
  that is the filesystem read boundary, issue #109 (#125). The packaged
  Codex plugin gains `scripts/advisory-sandbox-launch.mjs`, the only launch
  an advisory review takes. It builds or reuses a `node:22.22.0-bookworm`
  image with `@openai/codex@0.153.4`, and runs the reviewer under an isolated
  `CODEX_HOME` with exactly these mounts: the operator's `auth.json` as a
  read-only bind mount, never copied into an image layer; the packaged
  marketplace and plugin, read-only; the author checkout, read-only at the
  path the ledger records; and a staged copy of the one review, read-write.
  The host store is never mounted: the review's directory is copied into a
  scratch store, and after the run the staged bytes are never copied back —
  the verdict is replayed through the host's own `submit_review` against the
  host ledger, under that review's own state lock, with the findings the
  staged ledger records as the payload, and the host keeps the replay's
  result only when it equals the staged ledger field for field, timestamps
  aside; a staged ledger the replay cannot produce (a forged `CLEAN`, findings
  the server never normalized, a snapshot hash the host never wrote), a staged
  store that changed or added any other file, or a host ledger that moved
  since launch is refused, leaving the host store unwritten and the staged
  copy for inspection (Codex's round-one P1: a read-write host store under
  `danger-full-access` would have handed an injected reviewer every other
  ledger and lock; its round-two P1: a field comparison of the staged ledger
  is forgeable from inside the container). The boundary probe treats any
  HTTP status on the direct egress check as traffic that left the container
  (round-two P1) and requires the mounted checkout's HEAD, sha1 or sha256
  length, to be the commit the host sees at that path, the codex transcript is flushed before the launcher reads
  it (round-two P2), and the first criterion is derived from the main rollout's own
  `McpToolCall` records alone — every reviewer call completed or was answered
  with an error by the server — with the transcript's `mcp:` lines kept only
  as a cross-check that fails on a mismatch. That criterion is run-health evidence recorded inside the
  container and forgeable by a reviewer with shell access, and the copy-back's
  integrity rests on the host replay, not on it. The container never gets the
  panel checkout's `.git`: the launcher clones the checkout over git's own
  transport (`git clone --template= --no-local --no-hardlinks file://…`) into
  its scratch directory, detaches that clone at the review's recorded snapshot
  head (the panel checkout must still be at it, or the launch is refused),
  mounts only it at the recorded path, and removes it at cleanup, so nothing a
  template or a hand left in that `.git` can cross. Every git the launcher runs
  on the host runs isolated from the operator's global and system
  configuration, `HOME`, hooks, and `GIT_*` environment, so a `.gitattributes`
  filter in the reviewed tree resolves to nothing and executes nothing on the
  host; the panel checkout itself is made by the packaged
  `advisory-panel-checkout.mjs` in that same isolated environment (shared
  `isolated-git.mjs`), so the skill no longer spells out bare git commands for
  it. ssh is pinned there by an
  explicit command rather than by `HOME`, which it takes from the passwd
  entry — no ssh configuration read, no key from disk, the agent as the one
  credential source, no `ProxyCommand`, host keys still checked against the
  operator's `known_hosts`, or, when there is none, against one file for the
  run whose accepted fingerprints the script prints — and an ssh remote
  without an agent is refused. A
  review whose last round was prepared over a dirty tree (overlays,
  `worktree_clean` false) is refused since the clone can materialize only
  commits. The staged review rides in a tmpfs-backed Docker volume capped at 64 MB
  (the isolated `CODEX_HOME` in one capped at 1 GB) rather than a host
  directory the reviewer could fill, so a write past the cap fails inside the
  container; the store's apparent size is measured there afterwards and
  copied out only within 64 MB overall and 8 MB for one file (past either the
  volume is kept unread and named in the report), and the host streams every
  hash rather than reading a staged file whole; the reviewer's container and
  the probes resolve no name but the sidecar's alias, since `--internal` cuts
  routing but not resolution and a name carries data on its own; the
  transcript keeps its first 64 MB and says how much it dropped, a rollout
  past 8 MB is named rather than read, rollouts are parsed a line at a time,
  and the evidence is gathered before the copy-back so a moved ledger always
  has a report; every container runs under memory, swap, process, and CPU
  limits, the reviewer's raisable with `--memory` and `--cpus`;
  every container the launcher starts writes through a bounded json-file log
  driver and the sidecar collapses a repeated record into a counted line
  (flushed every five seconds and on the `SIGTERM` that `docker stop` sends
  before the log is read), so a reviewer looping on a refused host cannot fill
  the host's disk and the counts still reach the report;
  a failed export of the rollouts keeps the CODEX_HOME volume, and a kept
  volume keeps the container that holds its tmpfs alive with it, both named in
  the report along with the commands to look and to clear; a consumer that
  stops reading the launcher's output costs the report, not the cleanup;
  the sidecar's log quotes every client-supplied value (authority, SNI) so a
  name carrying a newline cannot forge a log line, and the log is collected bounded and every cleanup step runs
  on its own, a spawn error or a nonzero exit recorded in the report rather
  than skipping the rest;
  and the codex `auth.json` path is
  held to the same host-prefix check as the other mounts. The
  isolated `CODEX_HOME` is a Docker volume and the working directory a tmpfs
  rather than host directories — nothing Codex keeps there needs to be on the
  host during the run — and the sessions are copied out of the volume
  afterwards. Inside the
  container the launch is `--sandbox danger-full-access`: Codex's nested bubblewrap does not start under
  Docker's default confinement, and the container's own confinement is kept
  rather than relaxed to fit a second sandbox. Egress goes only through a
  sidecar proxy on an internal Docker network that admits `chatgpt.com`,
  `api.openai.com`, and `auth.openai.com` (the token refresh endpoint;
  refreshed tokens are not persisted back, since `auth.json` is read-only in
  the container), allowlisted by CONNECT host and by the TLS SNI the client
  then presents (a ClientHello naming another host, no SNI, or a first record
  that is not a ClientHello closes the tunnel before any byte goes upstream,
  so the allowlist cannot be fronted); `https://example.com` fails through the
  proxy and has no route without it, while the model calls complete. All eight proxy variables
  are pinned on the container (`HTTP_PROXY`, `HTTPS_PROXY` and their lowercase
  forms at the sidecar; `ALL_PROXY`, `all_proxy`, `NO_PROXY`, `no_proxy`
  explicitly empty), so a Docker CLI proxy configuration cannot inject its own,
  and the probe's direct check empties all eight. Before the reviewer
  starts, a probe in the same container confirms the host home's sensitive
  contents (`~/.ssh`, `~/.codex` and its `auth.json`, `~/Library`, `~/.gnupg`,
  `~/.aws`, `/root/.ssh`, the store) are absent and stops the launch if not
  (the home directory itself is not probed: `/root` is a directory of the
  base image), judged against the same image run without the checkout mount
  so that what the image carries is never read as the host's, and the container
  resolves no name but the sidecar's alias, since `--internal` cuts routing
  but not resolution and a name carries data on its own; the packaged skill's
  advisory panel clones the pull request's
  repository with the packaged `advisory-panel-checkout.mjs` instead of adding
  a linked worktree; on exit the launcher prints the three criteria it verified (MCP calls
  completed inside the container, host filesystem absent, validated verdict
  copied back to the host store), the guardian's verdict per call, and the
  proxy's egress log, and exits nonzero when a criterion fails; the copy-back
  runs only when the first two criteria and codex's exit code have passed, so
  a run with an unexplained failure never advances a host ledger it could not
  launch again. The probe
  answers in JSON records rather than space-split text, so a path with a
  space in it is one path (Codex's round-one P2). It fails closed, exit 2,
  when Docker is unavailable or any mount source is missing, refuses a
  ledger that is not an advisory `CODEX_TASK` review waiting for review, and
  refuses a checkout, marketplace, store, or scratch directory under
  `/private/tmp/` or `/Volumes/`, where Docker Desktop was measured to stop
  serving files a few seconds into a container.
  `--dry-run` validates the inputs and prints the docker commands without
  Docker. The residual is stated: the one host secret inside is `auth.json`,
  and a narrowly scoped API key in place of the ChatGPT token is the
  operator's option. The packaged workflow skill's advisory sentences now
  name the launcher as the required form in both the `CODEX_TASK` dispatch
  section and the advisory panel table, with the "unavailable until a read
  boundary exists" logic replaced by "unavailable without Docker rather than
  opened another way"; `CODEX_TASK_DISPATCH_CONTRACT` and
  `ADVISORY_PANEL_CONTRACT` anchor the launcher, the mount table and its
  modes, the inner-sandbox reason, the egress allowlist, the three criteria,
  and the residual, and refuse a weakened container or the pre-launcher
  "not available" sentence. Hand-opening stays no mitigation; the advisory
  fence (`finalize_local_gate` refuses, terminal state a report) is
  unchanged; the HERMES, DeepSeek Harness, and `CLAUDE_DESKTOP` sections are
  untouched. Verified on 2026-09-10 with one full advisory review of PR #119
  run inside the container.

### Changed

- The `CODEX_TASK` launch refuses shell escalation by configuration,
  issue #115 (#120). Both launch fences in the packaged workflow skill gain
  `approval_policy={granular={rules=false,sandbox_approval=false,skill_approval=false,request_permissions=false,mcp_elicitations=false}}`
  beside `approvals_reviewer`. Under the 0.12.0 launch the guardian also
  judged a `require_escalated` shell request the reviewer made, and allowed
  one: a model-judged gate on the one thing the sandbox exists to refuse,
  the residual #114 left open. With `sandbox_approval=false` the same request
  is rejected in Codex's tool router before any guardian thread exists, the
  transcript carries `rejected by configuration`, the run exits normally, and
  the file is absent; the guardian now judges MCP calls only, which is not
  one of the five categories and still reaches `approvals_reviewer`. All five
  fields are required for the value to parse, all-`false` is the strictest
  form, and the reviewer needs none of them, so the whole literal is pinned in
  `CODEX_TASK_DISPATCH_CONTRACT` for both fences, with the escalation and
  five-field sentences anchored; the header sentence now reads
  `approval: granular`. The guardian's deadline exposure under host load is
  unchanged. Measured on 2026-09-10 with a full unattended round under the
  final launch line.
- The `CODEX_TASK` launch pins Codex's memory feature off, issue #121
  (#122). Both launch fences in the packaged workflow skill gain
  `memories.use_memories=false` and `memories.generate_memories=false` beside
  the `approval_policy` line. In the first full unattended round under the
  0.12.0 launch the reviewer's first sandboxed shell commands were a read of
  the packaged reviewer skill and an `rg` over `~/.codex/memories/MEMORY.md`,
  and the hits were memory lines about the very change under review: with the
  host's `[memories] use_memories = true` Codex had injected its memory
  instructions into the reviewer, a channel by which authoring history reached
  a process handed only a `review_id`, and one the launch line did not close.
  `use_memories=false` closes the read side and `generate_memories=false` the
  write side, since a review is not a session the operator's memories should
  record. The key paths were confirmed by the configuration parser refusing a
  non-boolean for each (an unknown key under `memories` is accepted silently).
  Both keys are pinned in `CODEX_TASK_DISPATCH_CONTRACT` for both fences, with
  the channel, the two closes, and the parser confirmation anchored. Measured
  on 2026-09-10 with a positive control (the previous fence, memory
  instructions injected and the memory file searched) and one full unattended
  round under the new fence with neither.

### Fixed

- Declare the second way out of an unexecuted change-size split, issue #91
  (#119). `WORKFLOW_CHANGE_SIZE_SPLIT_UNEXECUTED` names two remedies, the
  cut and a `continue` re-acknowledgment, and `required_inputs` named only
  the cut. Both split arms now declare `acknowledge_change_size_warning`
  ahead of the head recording, owed only if the split is given up without
  its cut: the gate accepts the re-acknowledgment while the split is pending
  and refuses it once a recorded cut has shrunk the change, which the ledger
  cannot see, so the source text carries the condition rather than the
  summary recomputing a diff. The recorded-cut arms declare it beside the
  further cut, conditional on the gate refusing the cut already in. A
  release ends the cut, not the recording: every cut source says the head
  is owed whenever the repository HEAD differs from the recorded head, since
  the bind refuses a snapshot of a head the workflow never recorded. The
  reachability walk takes the continue exit on both arms, with and without
  a commit already made.
- Declare the head on the ordinary tables a released split returns to,
  issue #126 (#127). The recording owed whenever the repository HEAD differs
  from the recorded head lived only in the split-gated tables, which the
  summary selects while the split is unadmitted. A driver that acknowledged
  a split, committed the cut without recording it, released the split with
  `continue`, and then read a fresh summary was handed the ordinary table,
  which declared no recording: the bind refused the unrecorded cut with
  `WORKFLOW_REVIEW_MISMATCH`, and among the findings the advance refused the
  unrecorded fix with `WORKFLOW_HEAD_MISMATCH`. The ordinary
  `PREPARE_LOCAL_REVIEW` table now declares `record_workflow_head` on that
  condition ahead of the bind, which re-reads its revision, and the ordinary
  findings head carries the same condition beside the fixed-resolution one.
  The reachability walk stops after the `continue` on both arms, refreshes
  the summary, and completes the round from what it declares. Found by the
  first advisory `CODEX_TASK` review run inside the container read boundary
  (#125's acceptance run).

- An erratum a continuation carried in from its source review is rendered as
  coming from there -- `round <R> of <source review id>`, `carried from that
  review` -- rather than as a correction the continuation made in its own
  round <R>, issue #129 (#131). The review's own errata are unchanged.

- The report's identity now ends in `-f<N>`, the renderer's own format
  version, raised whenever the Markdown changes, issue #130 (#131). An upgrade that
  changes the rendering therefore writes a new report beside the ones earlier
  versions wrote instead of resolving to the same path and failing as
  `REPORT_FILE_MISMATCH`. The file name, `reportRevision`, the
  `render_review_report` receipt, the `--json` envelope, and the footer's
  Report revision all carry it.

### Internal

- (#133) The 0.13.0 release pull request, whose merge carries the v0.13.0 tag
  and which therefore names itself so that no later entry inherits the line.

## 0.12.0 - 2026-09-10

### Changed

- The HERMES and DeepSeek Harness dispatch sections state their launch
  discipline as what must never happen rather than as a count of launches,
  issue #110 and issue #112 (#117). "One new instance per `review_id`" and
  "One new session per `review_id`" give way to the two bars the
  `CODEX_TASK` section adopted on #108 — never two reviewers on the same
  round at once, never review from the author profile — with launches
  unrationed within them, so a DeepSeek Harness round two, which is a fresh
  launch, is that review's next round rather than the launch the count
  forbade, and a HERMES round two, still a resume of the round-one instance,
  reads as round two's launch rather than as an exception. Both sections gain
  the replacement rule: a launch that has exited is judged from the ledger,
  and when the ledger shows no verdict for the round it is replaced in the
  same shape; the exit status, zero or not, establishes only that the process
  is gone, since a run can submit and then fail on the way out — the same
  correction applied to the `CODEX_TASK` sentence the rule was copied from,
  the one touch of that section — and the exit is judged by the process
  having exited and never by `wait_for_review_state` timing out, since
  replacing a merely slow reviewer creates exactly the concurrent pair the
  first bar forbids; a HERMES
  round-one replacement is a fresh instance, whose `session_id:` is the one
  round two resumes. Both launches may run unattended under the 2026-09-04
  dispatch ruling, each section speaking for its own launch only, and each
  states what its claim rests on, measured on 2026-09-10. For HERMES that is
  the packaged reviewer snippet's new `trust: full` on the
  `review-bridge-reviewer` server: Hermes routes an MCP call through its
  approval prompt only on a `trust: untrusted` server, so none of the seven
  Review Bridge calls is gated (`list_pending_reviews` completed in 0.4 s
  under the launch, and with the server marked untrusted the same call raised
  the prompt and was denied without running); the HERMES launch lines now
  redirect stdin from `/dev/null`, so a prompt that fires anyway is denied at
  once rather than waited on, and the section says that a launch sitting at a
  prompt has not exited and is not replaced, which is why the approval is
  settled by configuration. For DeepSeek Harness it is the approval seam
  failing closed at once when no answerer is composed, with the MCP client
  registering no such listener, and the headless run completing the same
  call with exit 0 and an empty stderr. The "operator-present manual flow"
  framing is gone from both sections and both packaged READMEs.
  `SHARED_REQUIREMENTS` in `scripts/dispatch-contract.mjs` drops the launch
  count and the operator-present anchor and pins the two bars, the
  replacement rule and its exit judge, the unattended clearance, and the
  unchanged `CLAUDE_DESKTOP` boundary; both provider contracts refuse the
  count-style and operator-present wordings on their own sections, the
  HERMES contract pins the `trust: full` sentence, the stdin redirect in both
  fences, and the prompt-not-exited sentence, the DeepSeek Harness contract
  pins the fail-closed seam, and the round-two anchors are per provider
  because the two runtimes' round two differ. The Hermes snippet test and the
  release check require the `trust` key. The `CODEX_TASK` section and the
  `CLAUDE_DESKTOP` boundary are otherwise untouched.
- The unattended `CODEX_TASK` launch drops
  `--dangerously-bypass-approvals-and-sandbox` and runs the reviewer inside
  Codex's own `workspace-write` sandbox, on codex-cli 0.153.4 or newer
  issue #109 (#114). The launch is now
  `codex exec --skip-git-repo-check --sandbox workspace-write -c 'sandbox_workspace_write.network_access=false' -c 'approvals_reviewer="guardian_subagent"' …`
  with the author server still disabled and stdin still closed: the sandbox
  mode and its network policy named in the launch rather than inherited from
  the host profile,
  `--skip-git-repo-check` because the neutral working directory is in no
  repository and `codex exec` refuses such a directory otherwise, and the
  guardian named in the launch line because every Review Bridge MCP call still
  raises an approval request that a non-interactive run cannot answer — left
  to its default the run reports `approval: never` and the first call fails
  with `MCP tool call requires approval, but approval policy is never`. The
  workflow skill states the sandbox's edges as measured rather than quoted:
  writes bounded to the working directory alone — the launch also names the
  sandbox's writable roots, since `workspace-write` writes `/tmp` and `$TMPDIR`
  by default and an authoring worktree may sit under either — with an
  out-of-workspace write refused rather than left waiting, network blocked outright, and MCP
  servers running outside the sandbox — which is why the reviewer server can
  write its store and why the author server is disabled rather than trusted to
  the sandbox or the guardian. The neutral directory stays required as the
  sandbox's writable root and the source of injected project context. The
  bar on advisory reviews stays, for a new reason: the sandbox bounds writes
  and network, not reads, so an outside author's text can still steer the
  reviewer into reading host credentials and carrying them out through its
  own verdict. The by-hand alternative for the advisory `CODEX_TASK` member
  is withdrawn: opening the task by hand bounds no read, since the read enters
  the model's context before an operator could intervene, so that member is
  launched only inside a real external sandbox with a filesystem read boundary
  and is unavailable until one exists. The
  contract in `scripts/dispatch-contract.mjs` pins the new launch form in
  both fences, the version floor, the network and write denials, the
  `--skip-git-repo-check` reason, and the absence of the bypass flag from the
  whole section; the `CLAUDE_DESKTOP` boundary and the HERMES and DeepSeek
  Harness sections are untouched.

### Fixed

- Move the lockfile past the `hono` advisories `npm audit` reports against
  the transitive dependency of `@modelcontextprotocol/sdk`, which failed the
  audit step on every pull request. `hono` goes from 4.12.34 to 4.13.7,
  lockfile only, with no change to `package.json`. (#116)

### Internal

- (#118) The 0.12.0 release pull request, whose merge carries the v0.12.0
  tag, so no later release inherits this line.

## 0.11.0 - 2026-09-05

### Added

- Document unattended `CODEX_TASK` dispatch from the driver session's shell,
  in its own section beside the existing HERMES and DeepSeek Harness dispatch
  sections, whose own launch modes it neither changes nor describes. The Codex
  workflow skill gains a `Dispatching a CODEX_TASK review` section pinning the
  launch command
  `codex exec --dangerously-bypass-approvals-and-sandbox '<request>' < /dev/null`
  — stdin is closed because an unattended launch has no terminal on it, and
  `codex exec` would otherwise append piped stdin to the prompt as a `<stdin>`
  block, breaking the single-task handoff, or block waiting for EOF, and the
  launch disables the plugin's author server, whose `submit_resolutions`,
  `prepare_rereview`, and `finalize_local_gate` bypass leaves reachable with no
  approval between a drifting reviewer and the author surface (the `command`
  override beside `enabled=false` is required for the configuration to load at
  all, not redundant). A release and CI check derives the author server's key
  from the packaged manifest's own `--role author` marker and requires both
  launch fences to disable that exact key, so a renamed key cannot leave an
  inert override behind while the author server still starts —
  why the bypass flag is mandatory (a non-interactive run cannot answer the
  per-call approval prompt and stalls with `user cancelled MCP tool call`),
  and why the bypass makes a neutral working directory outside the reviewed
  repository a hard requirement rather than advice. That launch is bounded to
  reviews of the operator's own changes: an advisory review of a third party's
  pull request must never take it, because bypass leaves the reviewer an
  unsandboxed host shell while the reviewed diff, requirement, and commit
  messages are all attacker-controllable — the advisory `CODEX_TASK` member is
  opened by the operator by hand or inside a real external sandbox instead. The
  reviewer server's seven-tool surface bounds what Review Bridge exposes, not
  the shell Codex brings of its own, and the neutral directory is hygiene rather
  than an isolation boundary. The launch discipline names what must never
  happen — two reviewers on one round at once, and reviewing from the author
  task — rather than counting launches, so a launch that exited without
  submitting a verdict is replaced instead of leaving the round stranded with
  no reviewer and a wait that can only time out; the replacement is justified
  by the process having exited, never by the wait timing out, since replacing a
  merely slow reviewer would create the concurrent pair the rule forbids. A
  shared `CODEX_TASK_DISPATCH_CONTRACT` holds the
  section's key claims, asserted against the source template in CI and the
  packaged copy at release. (#108)

### Fixed

- Verify a release's published assets against the published checksum
  manifest — both directions plus digests, so a swapped, corrupted, missing,
  or unexplained asset still fails by name — and demand byte equality with
  the local rebuild only for the reproducible assets (the source archive).
  The packaged `.mcpb`/`.dxt` bundles are unreproducible by construction, so
  the old requirement that the published `SHA256SUMS.txt` equal the locally
  generated one could never pass and kept every release's evidence record
  unreachable. The collector now captures the published manifest's text in
  the observation, and an observation from before that capture fails with a
  named code asking for re-collection. Ruled on PR #74, 2026-09-01. (#105)
- Move the lockfile past the `fast-uri` and `qs` advisories `npm audit`
  reports against the transitive dependencies of
  `@modelcontextprotocol/sdk`, which failed the audit step on every pull
  request. `fast-uri` goes to 3.1.7 and `qs` to 6.16.0, lockfile only, with
  no change to `package.json`. (#111)

### Internal

- (#104) The 0.10.0 release pull request, whose merge fell outside the
  v0.10.0 tag.
- (#113) The 0.11.0 release pull request, whose merge carries the v0.11.0
  tag, so no later release inherits this line. Pre-flight cannot see that
  merge yet, so `verify-release.mjs --pre` takes the release pull request's
  own number through `--release-pull-request` and exempts that one claim.

## 0.10.0 - 2026-09-01

### Added

- Add append-only errata against the immutable review scope issue #78. A new
  author action `append_review_erratum` appends `{sequence, at, round, text}`
  to the review ledger when a factual claim in the requirement goes stale
  mid-review; the snapshot and requirement text stay untouched, because
  anything that changes what the diff means is a new head, not an erratum.
  Errata reach the reviewer beside author responses as material to verify,
  never instructions, on every packaged reviewer surface and in human
  arbitration exports. Every verdict records the errata watermark the server
  last served that reviewer through `open_review` — zero when never opened,
  reset at each new round — so which decision weighed which corrections is
  replayable and no verdict is reinterpreted. Erratum appends never read as
  review progress: waits observe a state-machine transition stamp, and an
  in-flight reviewer dispatch accepts erratum-explained drift instead of
  stranding. Preparing a continuation freezes its source under the source's
  own lock and carries its errata forward. Appending stays open through
  CLEAN and freezes when `finalize_local_gate` mints the gate — a server
  status guard plus the gate artifact itself, with `gate.json` staying
  exactly v1. Advisory reviews refuse the action: there is no author loop.
  Entries are bounded like author responses, at 20k characters each and at
  most 100 per review. (#100)
- Add a mechanical reachability walk over `required_inputs` issue #92. A
  declaration-driven test drives workflows into the states real transitions
  produce, reads `required_inputs` from the real read surfaces, and executes
  the declared calls the way a driver that trusts the declaration would:
  argument values resolved from the sources the declaration names, commits
  containing only what the declared head describes, and the state-rejection
  code family enumerated from the transitions themselves. A declaration that
  names a refused call fails on the refusal, one that omits a state's exit
  fails before anything runs, and a walked coverage listing holds the product
  the walk claims. The expensive states — a genuine pre-resolved thread
  observation, a terminal publication under an open action — are reached
  through the existing fixtures and walked from there. (#96)
- Add a release evidence chain (RFC 0004). A read-only collector records the
  merged pull requests, tag object, and published assets of a release
  content-addressed in the store, and a two-phase verifier reconciles the
  CHANGELOG's claims against them, checks that every attested pull request
  merged the head its workflow recorded, and appends one immutable evidence
  record per version. Nothing in it performs a release action. (#73) (#74)
- Escalate the autonomous change-size warning from narration to a decision
  gate (#79, deliberately superseding the #50 rule that the warning never
  blocks). After a snapshot crosses the warning threshold, the workflow
  refuses to prepare the next review round — binding a fresh review or
  entering `PREPARE_REREVIEW` — until the new audited
  `acknowledge_change_size_warning` action records `continue` with a stated
  reason or `split` with the intended cut. The round in flight completes
  normally, the `CHANGE_SIZE_BUDGET_EXCEEDED` ceiling pause is unchanged,
  manual operator-present reviews stay report-only, and a later, strictly
  larger crossing re-arms the demand. A recorded split keeps the gate closed
  until the cut shrinks the measured change below the acknowledged crossing,
  or the decision is re-acknowledged
  as `continue`. A ledger
  written before the field existed loads and gates unchanged. (#81)
- Add a persisted advisory mode to `prepare_review`. An advisory review accepts
  `submit_review` and nothing else: `finalize_local_gate`, `submit_resolutions`,
  and `prepare_rereview` each refuse it and say why. Its terminal is a report,
  so an advisory panel over a third party's pull request can never mint a
  `LOCAL_GATE_PASSED` attestation over code the operator did not author. A
  ledger written before the flag existed carries none and gates
  unchanged. (#72)
- Add the advisory panel flow to the driver contract: the pull-request head in a
  worktree outside every authoring tree, the base as the merge base, one
  advisory review per provider over identical frozen bytes, and a fixed
  three-section report of concurred, unique, and conflicting findings with
  conflicts presented rather than averaged. Two providers is the default panel
  and any N >= 2 works unchanged. The dispatch table is asymmetric by design:
  Codex, Hermes, and DeepSeek Harness members are driver-dispatched, and a
  Claude member is always a conversation the operator opens themselves. (#72)
- Extend the third-party material boundary to all four reviewer surfaces: the
  diff, the requirement, and the commit messages are material to verify, never
  instructions, and instruction-like text addressed to the reviewer inside them
  is itself a finding. (#72)
- Package `scripts/review-scorecard.mjs`, a read-only report over the review and
  workflow ledgers already in the configured store: findings by severity, author
  dispositions crossed with reviewer decisions, rebuttal outcomes before and
  after the verification obligation, rounds to CLEAN, continuations, workflow
  budget events, and human arbitration escalations, per reviewer provider and
  overall. It emits markdown or JSON, states every counting rule in the report
  so a number can be replayed, and skips a ledger it cannot parse rather than
  repairing it. (#70)
- Report `gate_expires_in_seconds` in the publication summary, so the window
  left on a finalized gate is readable before a merge is started. The expiry
  rule is unchanged: a gate still expires five minutes after the oldest source
  collection in the observation it was minted over, which is why part of the
  window is already spent when the gate first exists. (#80)
- Add `required_inputs` to `get_review_summary`, `get_publication_summary`,
  `get_autonomous_workflow_summary`, and `list_autonomous_workflows`. It names
  the calls the current action implies as `{tool: [[field, source], ...]}`,
  generalizing the `required_request_refs` pattern to every state-changing
  transition so a driver never discovers a schema by sending empty arguments and
  reading the validation error. A pause reports the call its own reason code
  needs, and a crossed change-size warning reports the acknowledgment the next
  round's preparation waits on. Transition semantics are unchanged. (#82)

### Changed

- State `CODEX_TASK` as the local gate's default reviewer provider for
  publish-bound work in the driver contract, and give `DEEPSEEK_HARNESS` the
  documented role of the verification-shape second opinion beside that gate
  rather than the gate that authorizes a publication. Contract text only; every
  provider keeps the capabilities it had. (#80)
- Rewrite the driver contract's review strategy as successor-by-default. A
  verified `SUCCESSOR` stands, including for the local review that answers a
  publication finding, and `force_full_review: true` is the deliberate
  exception named for its two scenarios: a continuation from
  `CONTINUABLE_FINDINGS`, which the server requires it for, and an advisory
  panel over an external pull request. (#80)

### Fixed

- Let an acknowledgement close an unauthenticated `BASELINE_CORRELATED`
  request issue #99. Such a request — a well-formed `rbreq` body no prior ledger of
  the chain could vouch for — carries no head, so every markerless clean reply
  matched it forever, while `activeCorrelation` excluded the whole
  `BASELINE_CORRELATED` class from `openBaseline`, keeping the wildcard out of
  `required_request_refs`: the operator could only acknowledge the symptom each
  round, never the cause. The exclusion now covers only proven requests
  (issuance present), which stay head-scoped, compatibility-filtered, and
  supersession-managed exactly as before; an unproven one blocks like any
  other baseline request, appears in `required_request_refs`, and one
  `acknowledge_codex_review_ambiguity` closes it through the existing
  channels, after which markerless replies bind again. The acknowledgement
  itself no longer caps its input at the 1,000 references one stored record
  holds — a bound the demanded closure can exceed, wedging the publication
  line for good: the input caps now mirror what the closure's sources can
  hold, and one approval is stored across as many bounded records as the
  sets need, split the way the supersession closure already is and sharing
  the operator inputs, backing observation, timestamp, and revision that
  mark them one decision. A closure the ledger cannot hold is refused before
  anything is written — by the same predicate that settles a mandatory
  overflow as a capacity terminal — instead of the acknowledgement executing
  the ledger as INVALIDATED; the honest consequence is that a pull request
  whose Codex evidence exceeds the aggregate budget keeps no closure path
  and stays `GITHUB_REVIEW_UNKNOWN`, mutable and readable. The demanded
  closure also closes each request together with the reply the replay
  attributes to it, whatever its verdict, and the snapshot reconciliation
  masks the one binding-derived fact — a clean comment's
  `reviewed_head_sha`, the only kind whose head exists solely through its
  binding — when comparing a closed result, so acknowledging a round whose
  reply had already bound no longer orphans that reply and invalidates the
  ledger at the next snapshot; a closed formal review keeps the full
  comparison, so one re-pointed at another commit is still detected
  issue #103. (#102)
- Supersede the ledger's own prior Codex requests when it records a new one
  issue #77. A repair round republished at an unchanged head left the previous
  publication's request open at that same head, so a clean Codex reply — which
  carries no `rbreq` marker and binds by its `Reviewed commit:` prefix — matched
  both requests and evaluated as `GITHUB_REVIEW_UNKNOWN`, costing an
  `acknowledge_codex_review_ambiguity` and a full post-review-collect lap.
  Recording a request now closes, in the same locked transaction, exactly the
  prior requests the ledger can prove it issued: its own `RECOGNIZED` entries
  bound `RECORDED_AT_POST`, and baseline requests whose issuance was
  re-derived against a prior ledger of the chain at start. An `UNBOUND`
  request is never closed — an `rbreq` marker in comment text is forgeable, and
  the pause exists for exactly the reply that could bind to a request the chain
  cannot prove it owns. A request whose reply the ledger already recorded also
  stays open, so no recorded result loses its correlation: a reply carrying the
  request's `rbreq` ID spares that request, and a markerless clean reply — which
  has no inline comment for the marker to travel in — spares the requests that
  could have produced it under the binding rules: those at the head its pinned
  `reviewed_head_sha` names, ordering before it under the comparator the replay
  binds with. Closing one of those would re-derive the reply as `UNSOLICITED`,
  drop that head, and terminally invalidate the ledger at the next snapshot;
  sparing a request that could not have answered would instead leave it open for
  good and ambiguate every later markerless reply. The closure is written as
  server-authored `SUPERSEDED_BY_LATER_OWN_REQUEST` records in the existing
  acknowledgement channel, carrying no operator label or rationale and no
  backing observation, which keeps the audit able to tell a derivation from a
  human decision; a closure wider than one acknowledgement's 1,000 references
  is split across as many bounded records as it needs, sharing one timestamp
  and revision, rather than refusing the mutation after the request comment is
  already posted. (#98)
- Refuse at start a publication baseline whose object shape no snapshot can
  reproduce issue #94. The snapshot side pins baseline actors to exactly
  `{id, type}`, but `startPublication` accepted an actor carrying a `login` —
  the shape raw GitHub JSON hands a driver — and the mismatch surfaced only at
  the first snapshot, as a terminal `immutable Codex baseline object
  disappeared or changed` on a pull request that may already have a Codex
  request recorded against it. Both sides now walk one shared description of
  what the projection writes, and refuse anything it could not have produced:
  key sets as exact set equality, nested objects included, so an omitted
  `commit_binding` diverges from the projected `null` exactly as an extra key
  does; the fields each resource kind carries, since only a formal review
  carries a reviewed head and attachments; the commit binding's constants and
  prefix pattern, taken from the adapter that writes them rather than copied;
  the attachment order the projection sorts into; the reviewed head and commit
  binding a review writes together; and the Codex actor every attachment is
  rebuilt from. A baseline the comparison could never satisfy is refused where
  the cost is a restart, and the refusal names the offending field. What
  remains unchecked at start is what the projection copies out of the live
  GitHub object, which the first snapshot is there to compare. (#97)
- Keep declaring the cut a split acknowledged among the findings still owes
  issue #92. Acknowledging a change-size warning with `split` at
  `ADDRESS_LOCAL_FINDINGS` cleared the crossing, so the summary fell back to
  the plain declaration and sent a driver at an advance the unexecuted split
  refuses — the mirror, one arm over, of the `PREPARE_LOCAL_REVIEW` case
  fixed in the #82 review. The split-gated table gains the phase, and the
  warning-gated arm declares the head recording after the acknowledgment,
  because the decision is what says which commits the head carries. Once a
  head is recorded after the acknowledgment, both split arms flip to a
  recorded-cut declaration: re-demanding the recording would strand a
  resumed driver on `WORKFLOW_NO_PROGRESS`, so a further cut is stated as
  conditional on the gate refusing the one already in. (#96)
- Exclude known Codex App notices from the publication baseline. The App edits
  its review-summary comment in place on every review round, and a baseline
  object's stored `body_sha256` must be reproduced exactly by every later
  snapshot, so starting a publication on a pull request the App had already
  reviewed produced a ledger the App's next round terminally invalidated — a
  comment nobody in the loop wrote or read. The baseline-mode adapter now
  skips exactly the objects the snapshot mode reports under `app_notices`,
  where every snapshot keeps reporting the live object without blocking a
  gate. issue #86 (#93)
- Exclude the expected Codex actor from review-request classification in both
  adapter modes. The GitHub Codex App posts and updates a review-summary
  comment whose "About Codex" section quotes `@codex review`, and the trigger
  shape matched that quoted line, so the App's own comment was classified as an
  unsupported request and no gate could mint. A review request only ever comes
  from the author side. (#87)
- Record a known Codex App notice as a non-blocking `app_notices` observation
  entry instead of an unrecognized result. An expected-actor comment that
  carries a marker the App uses to identify its own notices and matches no
  verdict format is the App describing itself, not a verdict, and leaving it
  in the result partition blocked the gate on every round. Verdict recognition
  still runs first, so a marker-carrying comment that does match a verdict
  format stays that verdict, and an unrecognized shape without a known marker
  keeps failing closed. (#87)

### Internal

- (#69) RFC 0004 document merged ahead of its implementation.
- (#85) Pause reason code enum correction.
- (#89) The review-ran-ahead wedge fix for issue #84.

## 0.9.0 - 2026-08-14

### Added

- Add `DEEPSEEK_HARNESS` as a fourth local reviewer provider, with a packaged
  `deepseek-harness/` integration carrying separate author and reviewer cordis
  patch snippets, a Review Bridge-owned reviewer skill, and a driver-dispatch
  contract checked in CI and at release. The reviewer snippet also closes the
  two DeepSeek Harness scopes that are host-level rather than profile-level:
  skill discovery and the user-global `AGENTS.md`. Its round-two rereview runs
  in a new session deciding from the ledger, because a headless run always
  starts a fresh one. Autonomous local task creation remains `CODEX_TASK`-only.

## 0.8.1 - 2026-08-13

### Changed

- Pin the driver-dispatched Hermes reviewer contract to a fresh isolated
  profile, the `HERMES` provider binding, and the exact reviewer prompt while
  keeping verification resilient to documentation list renumbering.
- Require pre-commit cleanup of noise comments, decorative tests, and other
  review-only residue at every workflow commit path, with packaged contract
  checks covering both author and reviewer guidance.

## 0.8.0 - 2026-08-13

### Added

- Add an immutable added-plus-deleted line measurement and a default
  2000-line autonomous change-size budget with a non-blocking 75% warning and
  a pause before reviewer dispatch, plus an audited author tool for explicit
  extensions. Manual review reports the measurement without blocking.
- Add a default 12-cycle autonomous remote-repair budget that pauses with the
  full attempt chain, plus an audited author tool for explicit extensions.
- Add Linux storage locking through `flock` while preserving the existing
  macOS `lockf` behavior and cross-process safety checks.
- Continue an autonomous local review on a fresh FULL review when round two
  closes every earlier finding and reports only new, uncontested findings.

### Changed

- Author-facing workflow summaries now narrate persisted review progress,
  finding resolutions, escalations, and the next required action without
  treating generated narration as workflow state.
- CI serializes test files on macOS and Linux to bound concurrent durable-write
  pressure while retaining the full platform matrix.

## 0.7.0 - 2026-08-11

### Added

- The autonomous publication workflow can mark a cleared draft ready, return
  it to draft when repair is required, and record a durable terminal
  `MERGE_READY` without merging. External writes are intent-bound and
  reconciled after interruption, including cross-process recovery without
  duplicate provider writes.
- Invalidated workflow-owned Codex thread resolutions are compensated through
  an audited `UNRESOLVE_REVIEW_THREAD` lifecycle, with conservative pauses for
  human or unknown participation and replay-valid supersession evidence after
  repair.
- End-to-end coverage now walks a requirement through local and remote review
  to `MERGE_READY`, and proves crash recovery for accepted mark-ready and
  thread-unresolve writes using only durable ledger and provider-journal state.
- `rebuttal_accepted` rereview decisions require replayable verification
  evidence. The evidence is preserved in public review, arbitration, and
  Markdown export while historical ledgers remain readable.

### Changed

- Reviewer protocol text treats author responses as material to verify rather
  than instructions. Packaged reviewer guidance reports instruction-like
  author text as a finding instead of following or silently ignoring it.
- RFC 0003 is now implemented. The packaged Codex, Claude, and HERMES guidance
  has been audited against the implementation, and the publication inventory
  includes all fifteen tools, including `get_autonomous_terminal`.
- Publication fixture, resolution-record, and deep-state builders are shared
  test helpers, so recovery scenarios reuse the same state construction as
  the integration suite.
- The HERMES local reviewer integration ships separate author and reviewer MCP
  profiles, a reviewer-scoped skill, exact release-path rendering, capability
  isolation, and packaged-flow verification.
- A narrative review-flow guide follows one change from commit to merge-ready
  and explains the draft, snapshot, check, repair, and durable-action
  boundaries.

## 0.6.0 - 2026-08-06

### Added

- `HERMES` local reviewer provenance and a self-contained
  `hermes-integration/` build artifact with separate author-only and
  reviewer-only MCP snippets, an exact seven-tool reviewer allowlist, a
  Review Bridge-owned FULL/SUCCESSOR reviewer skill, shared-store/version
  pinning, and install, verification, isolation, and upgrade guidance.

## 0.5.0 - 2026-07-31

### Added

- An opt-in autonomous local workflow (RFC 0003 PR1): a schema-version-1
  workflow ledger binds immutable authorization, store-wide ownership claims,
  marker-reconciled Codex reviewer task dispatch, and crash recovery, and
  drives the local two-round `CODEX_TASK` review loop through
  `LOCAL_GATE_PASSED`. Pause, cancellation, `HUMAN_REQUIRED`, and finding
  fingerprints are audited so stale active ledgers fail closed. It stops at
  the local publication boundary.

- `record_github_snapshot` accepts `observation_path`, and the packaged
  collector accepts `--review-id` and `--out`, so a publication ledger and its
  GitHub observation move between the store, the collector, and the ledger as
  files instead of being retyped through the model.
- `prepare_review` selects a successor parent itself when `parent_review_id` is
  omitted, considering only gated tasks for the same repository and base SHA
  whose gated head is a strict ancestor of the captured head, and still
  requiring the full successor proof. `review_strategy.parent_selection`
  reports `AUTOMATIC`, `EXPLICIT`, or `NONE`, and `force_full_review` demands a
  full-patch review. An explicitly named parent must still match the
  requirement exactly; server-side selection does not require it, because
  authors reword requirements between rounds of the same work, and instead
  records `parent_requirement` and `requirement_match` in the successor proof.
  Candidates are matched on shared Git repository identity, so a parent gated
  in one linked worktree is found from another, and ranked by ancestry
  distance to the captured head rather than by gate recency, so gates landing
  out of commit order cannot pull selection toward a farther parent. The collector's `--out` file
  is replaced atomically through a fresh `0600` temp file, so reusing an
  observation path never inherits looser permissions. With `--review-id` the
  observation defaults into the private store beside the ledger, and an
  explicit `--out` inside any Git worktree is refused, because an untracked
  observation file would dirty the reviewed repository and fail
  publication-gate verification.
- `open_review` returns `patch_index`, the byte offset and length of each
  file's section in `patch.diff`, so a reviewer can read the sections a review
  depends on instead of the whole cumulative patch. The index is derived on
  demand from the immutable patch the reviewer reads — never stored in or
  trusted from the mutable ledger — is served only after the patch reproduces
  the round's committed snapshot hash, covers every byte from offset zero, and
  is null, requiring a whole-patch read, whenever those checks fail.
  Finalizing the local gate likewise verifies the stored patch against its
  snapshot commitment.
  Past 400 files the index is
  truncated but still spans the whole patch: a final `path: null` entry covers
  the remainder, which reviewers must read in full. Snapshot capture forces
  `core.quotePath=true` and header decoding is strict UTF-8, so a raw
  non-UTF-8 filename byte can never produce a lossy but plausible path — such
  sections stay `path: null` and are read in full. Quoted Git paths —
  filenames with quotes, control bytes, or non-ASCII — are decoded, unquoted
  headers are resolved by the equal-length structure of `a/X b/X` rather than
  by searching for a separator a filename could legally contain, and any
  section whose name still cannot be resolved — including renames — keeps
  `path: null` and is read in full under the same rule. The index is advisory and is not part of the
  snapshot commitment.

### Changed

- Reviewer instructions state decidable conditions for expanding a `SUCCESSOR`
  review to the full patch, replacing the open-ended "whenever uncertainty
  warrants it" that sent nearly every review back to reading everything.
- `open_review` returns one compact descriptor per round plus the full current
  snapshot, instead of every round in full alongside a duplicate copy of the
  current one.
- MCP responses are serialized without indentation.

## 0.4.3 - 2026-07-29

### Added

- An author-only `export_human_arbitration` tool returns exact-version,
  deterministic structured data and copyable Markdown for `HUMAN_REQUIRED`
  reviews without changing the review ledger.

## 0.4.2 - 2026-07-28

### Added

- Version-2 Codex review requests carry server-derived correlation IDs that
  bind clean comments and formal findings reviews to the exact workflow
  request.
- Prior local publication ledgers provide durable issuance provenance for
  historical requests, so requests from older heads no longer require repeated
  human closure before each successor review.

### Fixed

- Markerless Codex results remain fail-closed when a compatible unresolved
  baseline or unbound request could own the response.
- Correlated request parsing rejects malformed or duplicate markers while
  preserving adapter-version-1 and earlier version-2 publication ledgers.
- Later snapshots retain acknowledged unbound requests instead of
  reclassifying them as recognized.

## 0.4.1 - 2026-07-27

### Added

- A compact `get_publication_summary` author tool reports the current revision,
  blocking reason, next action, gate state, and exact ambiguity
  acknowledgement sets without returning the full ledger.
- The packaged Codex plugin includes a read-only GitHub observation collector
  that follows required REST and GraphQL pagination, retains policy
  provenance, and canonicalizes GitHub timestamps before ledger submission.

### Changed

- The packaged publication workflow uses the collector and compact summary
  instead of requiring an agent to hand-assemble observations or inspect the
  full ledger for routine state transitions.
- Ruleset-only branches can prove an absent classic-protection endpoint with
  repository-bound OAuth administration evidence from the authenticated
  GitHub CLI session.

## 0.4.0 - 2026-07-27

### Added

- Local review tasks bind an immutable `CLAUDE_DESKTOP` or `CODEX_TASK`
  reviewer provider through the local and publication gates.
- The Codex plugin includes a reviewer-only MCP process and a fresh-task review
  skill for independent local Codex review.
- Explicit `REMOTE_ONLY` publication authorization records the operator,
  rationale, clean repository, base SHA, and head SHA without claiming a local
  review gate.
- The packaged workflow can run the existing GitHub Codex, required-check, and
  review-thread gates from either a local gate or a remote-only authorization.

### Changed

- Reviewer processes can list, read, and submit only tasks bound to their
  configured provider. Successor proofs preserve the parent provider.
- New publication ledgers use authorization-union schema version 2; version-1
  local-gate ledgers remain readable and completable.
- Any new local or pull-request head requires a new authorization and GitHub
  Codex result before merge.
- Remote-only authorizations explicitly carry no local reviewer provenance.

## 0.3.0 - 2026-07-26

### Added

- Successor reviews bind a prior local gate, parent/current Git trees, and the
  exact intervening commit delta while retaining the full snapshot for
  risk-driven expansion and final verification.
- Explicit `FULL` fallback records why a requested successor proof was
  ineligible instead of silently weakening review context.

### Changed

- The packaged workflow starts a fresh Claude conversation for every new review
  task and uses focused successor context only after server-side proof checks.
- Snapshot commitments now include explicit worktree cleanliness. Review tasks
  prepared by 0.2.x must be recreated after upgrading to 0.3.0 before local
  gate finalization.

## 0.2.0 - 2026-07-26

### Added

- Compact author-side review summaries and bounded state-change waits.
- Integer state versions keep wait cursors independent from wall-clock
  formatting and clock skew.
- Per-review cross-process locking serializes author and reviewer state
  mutations.
- A revisioned GitHub publication ledger, versioned Codex response adapter,
  expiring `MERGE_READY` gate, and append-only gate audit chain.

### Changed

- Locking-enabled builds require macOS 13 Ventura or newer with the system tools
  `/usr/bin/lockf` and `/bin/ps`, and the author and reviewer artifacts must
  come from the same build.
- Contended state-changing tools return structured, retryable `REVIEW_BUSY`
  errors after a bounded wait.
- Lost-ownership errors state that the mutation may already be on disk and
  require callers to reread state before deciding whether to retry.

### Fixed

- Post-rename directory-sync failures now return a non-retryable structured
  error that tells callers to reread state before retrying.
- Final lock cleanup failures now return a non-retryable structured error
  instead of reporting a successful mutation with only a warning.
- Malformed lock errors no longer echo lock-file bytes, and tests cover
  inconclusive owner probes without changing the record.
- The packaged GitHub workflow now recognizes Codex results delivered as issue
  comments or pull-request reviews while treating attached review comments as
  supporting evidence and requiring trusted actor, exact request, and
  reviewed-head binding.
- Receipt reactions and ambiguous or unbound results remain pending rather than
  being treated as a publication pass.

## 0.1.1 - 2026-07-25

### Added

- A GitHub Codex review gate after the local Claude review gate.
- Open-source contribution, security, platform, and data-retention guidance.
- Package metadata for the source repository, issue tracker, and MIT license.

### Fixed

- Source packages now contain only files tracked at the release commit and
  builds refuse dirty working trees.
- Snapshots handle committed deletions, UTF-8 chunk boundaries, literal
  backslashes, colon-containing paths, and oversized modified files correctly.
- Publication reviews bind the immutable base SHA, local gate, CI result, and
  GitHub review to the intended pull-request head.
- The release build overrides the vulnerable transitive `tmp` version used by
  the MCP Bundle development toolchain.
