## Finish

Only if publication is authorized, continue to [Publish through GitHub](publication.md).

- If the reviewer returns `CLEAN`, call `finalize_local_gate`. When round one
  returned it, first present the reviewer's `necessity_report` to the user,
  every field, from the `wait_command` output or `get_review`.
- If a round-two `CONTINUABLE_FINDINGS` or `HUMAN_REQUIRED` review's summary
  reports `FINALIZE_LOCAL_GATE`, every open finding is `minor` or `nit`.
  Present each one from `active_findings`, then call `finalize_local_gate`;
  the gate lists them under `open_findings`. Until the gate is minted, a
  `CONTINUABLE_FINDINGS` review can instead be continued and a
  `HUMAN_REQUIRED` one exported for arbitration.
- Finalization must fail if the working tree changed after the gated
  verdict.
- Treat `LOCAL_GATE_PASSED` as permission to continue the user's publication
  workflow, not as permission by itself to push or create a pull request.
- Once `LOCAL_GATE_PASSED` is recorded, call `render_review_report` with the
  `review_id` and print the returned path. If `command -v plannotator` finds
  Plannotator on PATH, run `plannotator annotate <path>` so the operator can
  read the report there; otherwise the printed path is the whole step.
  Annotations never flow back into the ledger: whatever the reader decides
  goes through the ordinary tools. The report is a projection of the ledger,
  not evidence, and a failure in this step changes no gate and no workflow
  state.
- If the state is `HUMAN_REQUIRED`, call `get_review_summary`. Unless it
  reports `FINALIZE_LOCAL_GATE`, call `export_human_arbitration` with its
  exact `state_version`. Give the returned
  Markdown to the human or externally coordinated reviewer. The export is
  read-only and does not authorize publication. Do not start a third model
  round.
- A decision made between rounds is a maintainer ruling, recorded in the
  ruling window ([Handle findings](findings.md) step 4). Any other human
  ruling that changes what the code should do, such as one from a
  `HUMAN_REQUIRED` arbitration, is a requirement change; so is a decision
  made at `CONTINUABLE_FINDINGS`, unless it waits for the continuation's
  ruling window. In the next review you prepare after such a ruling, pass
  the ruled behavior as the `requirement`, stated as a property of the change
  itself.
  Prepare it as a new review, not a continuation: a continuation must repeat
  its source review's requirement exactly.
  Do not address the reviewer in it, and do not cite the ruling as a reason
  to drop a finding. Neither `rationale` nor the implementation scope carries
  a ruling: the reviewer does not see the rationale in round one, and the
  scope describes what changed.

The review ledger, not free-form chat text, is the source of truth.
