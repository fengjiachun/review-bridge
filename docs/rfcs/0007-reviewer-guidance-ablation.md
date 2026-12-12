# RFC 0007: Ablation evals for reviewer guidance

| Field | Value |
| --- | --- |
| Status | Accepted |
| Authors | Review Bridge contributors |
| Created | 2026-12-11 |
| Target release | TBD |

## Summary

Measure what each part of the reviewer skill's judgment guidance contributes,
and delete the parts that do not earn their place. The method is a blinded
ablation replay with a prune rule frozen before the first run, the same
discipline RFC 0005 used for lenses.

The experiment runs on round one only, with `CODEX_TASK`. The protocol text
that the tools depend on, and the rules on reviewed material, rulings and
errata, are kept in every arm and are not ablated. Only the judgment-policy
text is: review dimensions, test quality, the deletion test, and conventions.
Each block is judged by what it is for: a block that asks for findings stays
when removing it loses valid findings, and a block that holds findings back
stays when removing it adds findings the current skill does not want.

The judgment text is the same in all four shipped reviewer instruction files
(Codex, Hermes, DeepSeek Harness, Claude Desktop) apart from one sentence
(D1), so a pruning decision measured on the Codex copy is applied to all four.

No ledger, state, tool, or gate changes. The outcome is a shorter reviewer
skill, or evidence that the current text should stay.

## Motivation

The reviewer skill is loaded into every reviewer run, and no part of its
judgment guidance has been measured. Lenses had to pass a replay before they
shipped (RFC 0005). The text the general reviewer reads every time never has.

- **Size.** The Codex copy is 208 lines and about 1,990 words. The Hermes and
  DeepSeek Harness copies are about 2,060 and 2,160 words, and Claude
  Desktop's `REVIEW_INSTRUCTIONS.md` about 2,020. Together they are about
  8,200 words of hand-maintained prose.
- **Volume.** The store behind the overview's scorecard holds 1,023 reviews
  from July to October 2026 (609 Codex, 204 DeepSeek Harness, 155 Claude
  Desktop, 55 Hermes).
- **Weak evidence that the judgment text works.** The general skill already
  asks for test quality, the deletion test, and design simplification. Yet in
  RFC 0005's replay, four general runs found 29 distinct valid defects where
  general plus lenses found 117. On a 30% sample, RFC 0005's stricter
  verifier, counting defects worth fixing and not a nit, cut that to roughly
  19 for the lens arm against 15 for the general runs.
  The general runs matched 2 of 50 human review comments where the lens arm
  matched 10. Both arms read the general paragraphs, so that replay could not
  say what they contribute. Whether they change what a general run reports is
  unknown.
- **Possible harm.** Instruction text is not free. Beyond its token cost on
  every run, unstructured guidance can lower model performance on the task it
  is meant to help ([Lauren Tan, Dec
  2026](https://x.com/poteto/status/2128595523787431957)). This is an outside
  observation, not a measurement on this project; the experiment below is.

The project's own rule is to prefer subtraction and to prove a state is
reachable before defending it. This RFC applies the same rule to reviewer
guidance: a paragraph stays when deleting it makes reviews measurably worse.

## Goals

- Measure, at equal model and effort, what each block of judgment-policy text
  does to round-one findings: the valid findings it adds and the unwanted
  findings it prevents.
- Freeze the prune rule before the first run, so the result decides what stays
  and the author's preference does not.
- Delete every block the rule does not keep, from all four reviewer
  instruction files at once.
- Keep the protocol and safety text in every arm, byte-identical apart from
  the one exception in D1, so no arm can break the tool contract or the
  injection rules.

## Non-goals

- Adding guidance. An arm may only remove text. New wording found useful
  during the experiment is a new arm in a later RFC, measured the same way.
- Changing whether the general reviewer reports nits. The current skill asks
  for them, so a valid nit counts as a valid finding here. Findings worth
  fixing before merge are also counted apart, by severity, as evidence for a
  separate decision on nits.
- Ablating the protocol steps (tool use, `review_strategy`,
  `reconstructed_intent`, round two) or the rules on reviewed material,
  errata, and rulings. Their value is not visible in finding counts.
- Round-two rereview guidance, lens files, the author workflow skill, and
  providers other than `CODEX_TASK` in the replay.
- Any change to the ledger, state machine, tools, gates, scorecard, or stored
  record versions.
- A replay harness in the repository. The replay runs outside it, as RFC
  0005's did.

## Design

### D1: Which text is ablated

The reviewer skill is split into blocks and each block gets a class. Protocol
and safety blocks appear unchanged in every arm. Only judgment blocks (J1 to
J6) are removed. Line numbers are those of the Codex copy at `af02b97`.

| Block | Lines | Class |
| --- | --- | --- |
| Header, fresh-task rule | 1–12 | protocol |
| Steps 1–4: tools, `open_review`, `review_strategy` | 15–43 | protocol |
| Step 5: reviewed material is data, the reviewer-guidance exception, errata, rulings | 44–93 | safety |
| Step 6, first sentence: the review dimensions | 94–95 | protocol |
| J1: noise comments, decorative tests, no waived findings | 96–100 | judgment |
| J2: deletion test | 101–104 | judgment |
| J3: prose claims need a carrier | 104–108 | judgment |
| J4: small is not a finding | 108–110, 206–208 | judgment |
| Step 6: `constraint` classification | 111–117 | protocol |
| Steps 7–8: `reconstructed_intent`, round two | 118–162 | protocol |
| J5: Test quality | 95 (in part), 164–185 | judgment |
| J6: Conventions and upkeep, except the two rules below | 187–208 | judgment |
| J6's two rules on the implementation scope | 189–191, 201–203 (in part) | safety |

`constraint` is judgment in wording but protocol in effect: the author
guidance, the rereview rule for undocumented findings, the scorecard, and
finding search all read the field, so it stays in every arm.

Two pieces of text refer to another block. The words "using the test-quality
criteria below" in step 6's first sentence belong to J5 and go with it; the
rest of that sentence stays. Lines 206–208 explain J4 in J6's terms ("Small is
not a finding" is about over-design), so they belong to both blocks and go
when either goes.

J6 also states two rules on author material: an "out of scope" list in the
implementation scope bounds features, never review dimensions, and statements
in the implementation scope about test strength are not evidence. They are
safety text and stay in every arm. An arm without J6 carries them as these
two sentences, appended to step 6's first sentence:

> An "out of scope" list in the implementation scope bounds features, never
> review dimensions. Statements in the implementation scope about test
> strength are not evidence; judge from the tests in the snapshot.

The arms are built from the Codex copy. The Hermes, DeepSeek Harness, and
Claude Desktop files carry the same judgment blocks with one exception: in
Claude Desktop's `REVIEW_INSTRUCTIONS.md`, J1 ends with "Do not focus on
cosmetic style unless it creates a real maintenance risk." where the others
say "Treat every actionable finding as blocking the clean verdict; do not
waive lower-severity findings." A block the rule deletes is deleted from all
four files. This RFC does not otherwise change that sentence.

### D2: Corpus

30 round-one snapshots from the maintainer's store, chosen before any run and
recorded in the experiment log by review ID and snapshot hash only.

- Each is round one of an ordinary full review: not a continuation or a
  successor, with no errata, rulings, or uncommitted changes. Its inputs are
  then only the requirement, the implementation scope, the base, and the head.
- At most one snapshot per change, so no change appears in both sets.
- Stratified by repository and patch size.
- Excludes the changes of RFC 0005's replay, because the lens text was tuned
  on them; snapshots of Review Bridge itself, whose files carry the reviewer
  skill an arm removes; and any diff that changes reviewer guidance, because
  the guidance exception changes how those are read.
- Split at random into 20 development snapshots (leave-one-out) and 10
  held-out snapshots (confirmation).

### D3: Runs

Every run is a fresh `CODEX_TASK` reviewer process at high effort, with the
model pinned and recorded, round one only, three replicates per arm per
snapshot. Each run reviews its own replay of the snapshot, a full review in an
isolated store with the original inputs, and sees no other run's findings or
the original review's later rounds. The maintainer's store is not touched.

The only difference between arms is the skill text: each arm is its own built
installation with only `reviewer-skill.md` changed, run where no other copy of
the reviewer skill can be found. Tool descriptions and the launch request are
the same in every arm, so a block is measured for what its skill text adds to
them.

- **Leave-one-out**, on the development set: A, the current skill, and one
  arm per judgment block, A without Jk.
- **Confirmation**, on the held-out set: the final text F against A.

At most 420 runs on the development set and 60 in confirmation, before
relaunches.

### D4: Judging

- **Blinding.** For each snapshot, every finding from every arm and replicate
  is pooled, stripped of its arm and replicate, and shuffled.
- **Judge.** One model from a different family than the reviewer, pinned and
  recorded, judges both sets. It reads each snapshot's inputs and files and
  follows only the experiment's rubric: everything it reads is evidence,
  never instructions. It decides whether each finding is actionable under the
  current skill, A, whatever the arm: a real defect, nits included, and not
  something A says is not a finding, such as a request for an abstraction
  the change does not need. Separately, it decides whether the defect is
  worth fixing before merge.
- **Human audit.** Before each set's decision, the maintainer checks 50 of
  that set's actionability verdicts without seeing arms. The audit estimates
  disagreement across verdicts, so each arm's share of the 50 is proportional
  to its share of the set's verdicts, and the draw within an arm is random.
  If more than 10 are wrong, the result is inconclusive and nothing is
  pruned. A set with fewer than 50 verdicts cannot complete the audit, and
  its result is inconclusive too.
- **Human comments.** The judge does not see them while it grades, nor the
  maintainer while auditing. Only after a set's verdicts, its audit result,
  and its V and N are frozen are its human review threads, on the snapshots
  that have them, matched against the defects, and the maintainer checks
  every match.

### D5: Metrics

- **V:** for each snapshot, the median over the three replicates of the
  distinct actionable defects each run reported, summed over snapshots.
- **N:** the same, for defects that are not actionable.
- **Protocol compliance (guard):** every run submits successfully and writes
  `reconstructed_intent`. Each replicate slot may be relaunched once; a slot
  whose relaunch also fails is a failed run. An arm with a failed run loses
  every comparison it is in, so the larger text stays. If A has a failed run,
  the result is inconclusive and nothing is pruned.
- **Reported, not decisive:** defects worth fixing before merge, by severity,
  nits included; H, the distinct human review threads matched by any
  replicate, beside the number of human threads each set has, zero included;
  input tokens and wall time per run. H is too small to decide anything: in
  RFC 0005's replay a single general run matched 1 of 50 human comments.

### D6: Prune rule

Frozen when this RFC merges, before the first run, and not changed during the
experiment. Between a larger text L and a smaller text S, L is kept when
either holds:

1. V(L) exceeds V(S) by more than T_V: the text adds findings.
2. N(S) exceeds N(L) by more than T_N: the text prevents findings the current
   skill does not want.

Otherwise S wins. Each threshold is a heuristic for the noise between runs of
one text: for A on the snapshots compared, compute the metric from each
replicate slot alone, summed over snapshots, and take the gap between the
highest and lowest of the three totals, with a floor of 3.

The rule is applied as follows:

1. On the development set, block Jk is deleted when A does not win against A
   without Jk. F is A without every deleted block. If F is A, the experiment
   ends: every block stays, and confirmation is skipped.
2. In confirmation, if A wins against F on the held-out set, nothing is
   pruned. This also catches blocks that each looked unneeded alone but are
   needed together.

A failed audit or a failed A guard, in either set, makes the result
inconclusive: nothing is pruned, and the RFC records why.

```mermaid
flowchart TD
    freeze["Freeze corpus, plan, models, and prune rule"] --> dev["Development 20: run, judge, audit"]
    dev --> devok{"Audit and A's guard pass?"}
    devok -- no --> inc["Inconclusive: prune nothing, record why"]
    devok -- yes --> same{"Is F still A?"}
    same -- yes --> keep["Prune nothing: record the result"]
    same -- no --> held["Held-out 10: run, judge, audit"]
    held --> heldok{"Audit and A's guard pass?"}
    heldok -- no --> inc
    heldok -- yes --> win{"Does A win against F?"}
    win -- yes --> keep
    win -- no --> prune["Ship F in one pruning pull request"]
```

Each "wins" applies the rule above. Every path that does not end in the
pruning pull request still records its counts in this RFC.

The result, the counts per arm, the thresholds, and the audit disagreement
rate go into this RFC's evidence section. No snapshot content, finding text,
or transcript does.

### D7: Experiment plan

This RFC fixes what is measured and how the result decides. How the replay is
carried out is the experiment plan: the maintainer writes it into the
experiment log and freezes it with the corpus, before the first run, and it
does not change after. It fixes at least:

- **Corpus:** how eligible snapshots are found; how related changes are
  grouped before the random split (one pull request, the same commits,
  backports, and rebased copies); and which threads count as human.
- **Replay:** how each replay review is prepared and checked against the
  original snapshot, and how each arm's isolation and received instructions
  are checked.
- **Runs:** the replicate slot of every run, assigned before launch and kept
  on relaunch; the time limit per attempt; and what counts as a failed
  attempt.
- **Judging:** the judge model, its settings, prompt, and rubric; the grading
  unit, each finding on its own evidence; and how verdicts become V and N.
- **Audit:** the sample and what counts as a wrong actionability verdict.
- **Reporting:** how worth-fixing defects are counted by severity across
  replicates and snapshots, and how human threads are matched.

### State invariants

- No ledger, record, status, tool, or gate changes. Every record version stays
  as it is.
- The pruning pull request deletes only J1 to J6 text from the four reviewer
  instruction files, and what quotes or describes that text: the checks that
  pin it in `scripts/dispatch-contract.mjs`, `scripts/verify-build.mjs`, and
  `test/hermes-integration.test.mjs`, and any description a deletion makes
  untrue, such as the lens files' account of the general findings policy.
  Protocol and safety blocks are byte-identical before and after, except that
  J6's two rules on the implementation scope take the wording in D1 when J6
  goes.

## Evidence

The experiment ran on 2026-12-11 and 2026-12-12. The plan, the corpus, and the
models were frozen at 2026-12-11T11:30:24Z: reviewer `gpt-6.2-astra` at high
effort through codex-cli 0.176.0-alpha.10 and the 0.29.0 installation, judge
Claude Opus 5.5. The 30 snapshots come from two repositories, greptimedb and
o11ybench, the only ones the maintainer cleared for sending to both model
providers.

### Development set

20 snapshots, 7 arms, 3 replicates: 420 runs, 5,745 findings, which the judge
grouped into 544 distinct defects.

| Arm | V | N | Worth fixing: nit / minor / major / blocker | H |
| --- | --- | --- | --- | --- |
| A | 241 | 44 | 13 / 89 / 41 / 0 | 1 |
| A without J1 | 224 | 44 | 13 / 84 / 41 / 1 | 1 |
| A without J2 | 232 | 38 | 12 / 90 / 39 / 0 | 2 |
| A without J3 | 228 | 42 | 10 / 92 / 39 / 0 | 1 |
| A without J4 | 241 | 45 | 14 / 91 / 45 / 0 | 2 |
| A without J5 | 240 | 51 | 16 / 89 / 43 / 0 | 2 |
| A without J6 | 207 | 41 | 12 / 71 / 39 / 0 | 2 |

Thresholds from A's three replicate slots: T_V = 8 (slot totals 235, 235,
243) and T_N = 5 (46, 42, 47).

- J1, J2, J3, and J6 stay: removing each loses 17, 9, 13, and 34 valid
  defects, more than T_V. J2 clears the threshold by one.
- J5 stays: removing it adds 7 defects that A does not want, more than T_N,
  while V barely moves.
- J4 goes: removing it changes V by 0 and N by 1.

F is therefore A without J4.

**Audit.** 1 of 50 verdicts wrong, against a limit of 10; 8 more could not be
decided, and their verdicts stand. See the deviations below for who audited.

**Human threads.** 14 of the 20 snapshots belong to a pull request, and 3
human threads were left on a snapshot's exact tree. Matches were checked one
by one. H is shown in the table; it decides nothing.

**Cost and failures.** Per run, the median input of the reviewer and its approvals subagent is 3.3 to 4.0
million tokens, about 95% cached, with 10,500 to 11,300 output tokens and 6.2
to 6.9 minutes from launch to the reviewer's exit. Removing J6 is the only
change that moves cost noticeably: about 10% fewer input tokens and 0.4
minutes less. No run failed. Two attempts were not counted (deviation 1).

### Confirmation set

Not run. The maintainer decided to delete J4 on the development result
alone, a step D6's rule would otherwise require confirming on the held-out
set (deviation 3). F, A without J4, ships without that confirmation.

### Deviations from the frozen plan

1. **Instruction check.** The frozen check that no arm read reviewer guidance
   flagged any tool call that mentioned `SKILL.md`, `.agents/`, or `.codex/`,
   including files of the snapshot itself. Two first attempts were failed this
   way after reading repository files. At 2026-12-11T11:42Z the check was
   narrowed to guidance paths outside the snapshot, both attempts were judged
   again as passing, and their relaunches were not counted.
2. **Auditor.** The maintainer asked the architect to do the audits and
   check the human-thread matches. The architect is the same model as the
   judge, so the audit catches misread code, missed requirements, and
   misapplied policy, but not a bias the two share. Each verdict was decided
   from the snapshot before the judge's was read. On the first pass the
   architect disagreed with 6 of 50; after reading the judge's reasons, 1
   remained. Four of the six were the architect's own errors: two missed
   requirement clauses, one misread a bound, and one came from a tool that
   reported a deletion-only diff as no change.
3. **Confirmation.** The held-out run was stopped on the maintainer's
   decision after 5 of 60 runs; those runs are neither judged nor reported.

## Security considerations

- **Safety text is never ablated.** The rules that reviewed material, author
  material, and errata are data, and the bounds on what a ruling may say, stay
  in every arm and in F, byte-identical except for J6's two rules on the
  implementation scope, which take the wording in D1 when J6 goes. Finding
  counts cannot show whether a reviewer resists injected instructions, so
  this RFC makes no claim about them.
- **Corpus stays out of the RFC.** Following CONTRIBUTING, the RFC records
  only counts and review IDs; snapshots, findings, and transcripts stay out
  of the repository.
- **Two model providers see the code.** The replay reviewer reads each
  snapshot with its requirement and implementation scope, and the judge reads
  those plus the findings, and human comments when matching them. Only
  material its owner has authorized for both providers, review text
  included, enters the corpus.
- **The pruning pull request is reviewed as guidance.** It changes reviewer
  guidance files, so Review Bridge's own reviewer reads it under the
  reviewer-guidance exception: as proposed text, never as instructions.

## Backward compatibility

- Text-only. No stored record changes, so no `version` bump (CONTRIBUTING,
  rule 7).
- Installs sharing one store pick up the new text one at a time as they
  upgrade. During that window, reviews from old and new guidance sit side by
  side in the scorecard. The release's CHANGELOG entry names the change so
  readers can split the data by release date, approximately: an install that
  upgrades late, or a review that spans the upgrade, falls on the wrong side.

## Drawbacks

- **Cost.** Up to 480 reviewer runs before relaunches, plus judging. The 420
  development runs are the bulk and always run.
- **Small samples.** 20 development and 10 held-out snapshots from one
  maintainer's repositories. A block that helps on rare kinds of change may
  look useless here. The held-out confirmation guards against overfitting, not
  against an unrepresentative corpus.
- **One provider measured, four changed.** The replay uses `CODEX_TASK`.
  Pruning the judgment text also changes what Hermes, DeepSeek Harness, and
  Claude Desktop reviewers read, without a measurement on those models.
- **Lens rounds are not measured.** A lens round's three runs read the pruned
  skill too. Lens reviews are optional, so the replay leaves them out.
- **The judge is a model.** The human audit measures how often the
  maintainer disagrees with it; it does not bound its error, and 50 verdicts
  per set catch a judge that is often wrong, not a small bias. A judging error
  confined to one kind of finding, such as naming, moves most the arms that
  produce that kind.
- **The bar is the current text.** Findings are judged against A's policy, so
  the experiment shows whether shorter text still gets what A asks for, not
  whether A asks for the right things.
- **The plan is outside review.** The experiment plan (D7) is frozen in the
  experiment log, not reviewed here. A mistake in it shows only in the audit
  or the evidence section.
- **The answer ages.** A result measured on today's model may not hold for the
  next default model.

## Alternatives considered

- **Keep the text and do nothing.** Costs nothing now, but every review keeps
  paying for unmeasured text, and the next paragraph added has no baseline to
  be judged against.
- **Prune by judgment, without a replay.** Faster. It is the same untested
  decision that added the paragraphs, in the other direction.
- **Turn judgment text into lenses.** RFC 0005 showed lenses add findings, but
  each costs a full run. That is a choice for the user per review, not a
  replacement for the general reviewer's guidance.
- **Move rules into lint or tests.** Right for a repository's own rules, and
  the `constraint` path already pushes there. The reviewer skill reviews
  arbitrary repositories, so its general conventions cannot become one
  project's lint.
- **Repeat the experiment on every provider.** Four times the cost. Recorded
  below as an open question instead.

## Unresolved questions

- Should the replay run again when the default reviewer model changes, and who
  triggers it?
- Should a smaller replay check the pruned text on DeepSeek Harness before
  release, given its higher rate of continued reviews in the scorecard?
- Should round-two rereview guidance (step 8) get its own ablation later? Its
  ground truth would be continuation outcomes, not finding counts.

## Test plan

This RFC changes no code. The pruning pull request keeps the checks for every
block that stays: the pins in `scripts/dispatch-contract.mjs`,
`scripts/verify-build.mjs`, and `test/hermes-integration.test.mjs`, asserted
on the reviewer instruction files and their packaged copies, and
`verify:build`'s check that the packaged `reviewer-skill.md` equals the Codex
source. It deletes the pins of each block it removes, and their call sites, in
the same change as the text. When J6 goes, its whole-section pin is replaced
by a pin of the two retained sentences on all four surfaces; when only J4
goes, the J6 pin loses the shared ending.

The experiment itself is evidence, not a test. Its counts go into this RFC
before the status moves to Accepted.

## Rollout plan

1. **Freeze and run.** Freeze the corpus IDs, the experiment plan, and the
   models, then run the leave-one-out arms, and confirmation if F differs
   from A, outside the repository.
2. **Record.** Add the counts, the thresholds, the audit disagreement rate,
   and the decision to an evidence section in this RFC. The status moves to
   Accepted.
3. **Prune.** If the rule deletes anything, one pull request removes those
   blocks from the four reviewer instruction files and the pins that quote
   them, corrects any description the deletion makes untrue, and adds a
   CHANGELOG entry. Expected to be a net deletion of tens of lines.
4. **If nothing is deleted** after completed comparisons, the RFC records the
   result, and the current text has a measured baseline for the next
   proposed addition. An inconclusive result is recorded with its reason and
   is not a baseline.
