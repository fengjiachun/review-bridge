# RFC 0007: Ablation evals for reviewer guidance

| Field | Value |
| --- | --- |
| Status | Draft |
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

The RFC also adds one check: the four shipped reviewer instruction files
(Codex, Hermes, DeepSeek Harness, Claude Desktop) must share one body, so that
a pruning decision measured on one copy applies to all four.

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
  Desktop, 55 Hermes). Every round of every one of them read the whole skill.
- **Weak evidence that the judgment text works.** The general skill already
  asks for test quality, the deletion test, and design simplification. Yet in
  RFC 0005's replay, four general runs found 29 distinct valid defects where
  general plus lenses found 117, and matched 2 of 50 human review comments
  where the lens arm matched 10. The lens files produced those findings, not
  the matching paragraphs in the general skill. Whether those paragraphs
  change what a general run reports is unknown.
- **Possible harm.** Instruction text is not free. Beyond its token cost on
  every run, unstructured guidance can lower model performance on the task it
  is meant to help ([Lauren Tan, Dec
  2026](https://x.com/poteto/status/2128595523787431957)). This is an outside
  observation, not a measurement on this project; the experiment below is.
- **Drift.** The Codex, Hermes and DeepSeek Harness copies differ today only
  in provider-specific parts: the header, the tool list, and DeepSeek
  Harness's note that round two runs in a fresh session. Claude Desktop's file
  is worded differently throughout. No check keeps the shared body in step, so
  a pruning decision made on one copy could silently miss the others.

The project's own rule is to prefer subtraction and to prove a state is
reachable before defending it. This RFC applies the same rule to reviewer
guidance: a paragraph stays when deleting it makes reviews measurably worse.

## Goals

- Measure, at equal model and effort, what each block of judgment-policy text
  adds to round-one findings that are valid and worth fixing before merge.
- Freeze the prune rule before the first run, so the result decides what stays
  and the author's preference does not.
- Delete every block the rule does not keep, from every shipped copy at once.
- Keep the protocol and safety text identical in every arm, so no arm can
  break the tool contract or the injection rules.
- Put the four reviewer instruction files on one shared body, checked by a
  test.

## Non-goals

- Adding guidance. An arm may only remove text. New wording found useful
  during the experiment is a new arm in a later RFC, measured the same way.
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
| J4: small is not a finding | 108–110 | judgment |
| Step 6: `constraint` classification | 111–117 | protocol |
| Steps 7–8: `reconstructed_intent`, round two | 118–162 | protocol |
| J5: Test quality | 164–185 | judgment |
| J6: Conventions and upkeep | 187–208 | judgment |

`constraint` is judgment in wording but protocol in effect: the author
guidance, the rereview rule for undocumented findings, the scorecard, and
finding search all read the field, so it stays in every arm. When J5 is
removed, the words "using the test-quality criteria below" go with it.

### D2: Corpus

30 round-one snapshots from the maintainer's store, chosen before any run and
recorded in the experiment log by review ID and snapshot hash only.

- Each comes from a review whose pull request has at least one review thread
  opened by someone other than its author, so `miss-report.mjs` can pair human
  comments with it.
- Stratified by repository and patch size.
- Excludes the 15 snapshots of RFC 0005's replay, because the lens text was
  tuned on them, and any diff that changes reviewer guidance, because the
  guidance exception changes how those are read.
- Split at random into 20 development snapshots (stages 1 and 2) and 10
  held-out snapshots (confirmation).

### D3: Runs

Every run is a fresh `CODEX_TASK` reviewer process at high effort, with the
model pinned and recorded, round one only, three replicates per arm per
snapshot. The only difference between arms is the skill text. Because
`launch_local_reviewer` reads `reviewer-skill.md` from the directory of the
installation that launches it (`src/local-reviewer.mjs`), each arm is its own
built installation outside any work tree, with only that file changed.

- **Stage 1**, on the development set:
  - A: the current skill.
  - B: A without J5 and J6.
  - C: A without J1 to J6.
- **Stage 2**, on the development set: one leave-one-out arm per judgment
  block still standing after stage 1 (A without Jk).
- **Confirmation**, on the held-out set: the final text F against A.
- **Lens check**, on 5 held-out snapshots: one lens round with F against one
  with A, because lens runs read the skill too.

At most 180 runs in stage 1, 360 in stage 2, 60 in confirmation, and 30 in the
lens check.

### D4: Judging

- **Blinding.** For each snapshot, every finding from every arm and replicate
  is pooled, stripped of its arm and replicate, and shuffled. The judge groups
  findings that name the same defect, then rules on each defect.
- **Judge.** A model from a different family than the reviewer, using RFC
  0005's stricter verifier rubric: is the defect real, and is it worth fixing
  before merge and not a nit? Each verdict cites the snapshot lines it read.
- **Human audit.** The maintainer checks a random 30% of verdicts without
  seeing arms. If more than 20% of the audited verdicts are wrong, the rubric
  is fixed and all judging is redone before any prune decision.
- **Human comments.** A defect matches a human review thread when the judge
  finds both name the same defect at the same location. The maintainer checks
  every match.

### D5: Metrics

- **V (primary):** for each snapshot, the median over the three replicates of
  valid, worth-fixing, non-nit findings; summed over snapshots.
- **H (secondary):** distinct human review threads matched by any replicate.
- **Protocol compliance (guard):** every run submits successfully, writes
  `reconstructed_intent`, and sets `constraint` only in an accepted shape. An
  arm below 100%, after one relaunch per failed launch, is out.
- **Reported, not decisive:** invalid findings, nits, input tokens, and wall
  time per run.

### D6: Prune rule

Frozen when this RFC is accepted and not changed during the experiment.
Between a larger text L and a smaller text S, L is kept only when both hold:

1. V(L) is at least 10% higher than V(S) and at least 3 higher.
2. H(L) is at least H(S).

Otherwise S wins. The stages apply it as follows:

1. Stage 1 compares A with C. If C wins, F is C and stage 2 is skipped.
2. Otherwise it compares A with B. If B wins, J5 and J6 are deleted and stage
   2 covers J1 to J4. If A wins, stage 2 covers J1 to J6.
3. In stage 2, block Jk is deleted when A does not win against A without Jk. F
   is A without every deleted block.
4. In confirmation, if A wins against F on the held-out set, nothing is pruned
   and the RFC records why.
5. In the lens check, if the lens round with A wins against the lens round
   with F, nothing is pruned.

```mermaid
flowchart TD
    freeze["Freeze corpus, model, and prune rule"] --> s1c{"Stage 1: does C win against A?"}
    s1c -- yes --> fc["F is C; skip stage 2"]
    s1c -- no --> s1b{"Stage 1: does B win against A?"}
    s1b -- yes --> dropj56["Delete J5 and J6"] --> s2
    s1b -- "no: test J1 to J6" --> s2["Stage 2: delete each Jk that A does not beat"]
    fc --> held
    s2 --> held{"Held-out 10: does A win against F?"}
    held -- yes --> keep["Prune nothing; record why"]
    held -- no --> lens{"Lens check: does A win against F?"}
    lens -- yes --> keep
    lens -- no --> prune["Ship F in one pruning pull request"]
```

Each "wins" applies the two conditions above. Every path that does not end in
the pruning pull request still records its counts in this RFC.

The result, the counts per arm, and the audit disagreement rate go into this
RFC's evidence section. No snapshot content, finding text, or transcript does.

### D7: One shared body

The four reviewer instruction files become generated output of one source:
`templates/reviewer-guidance/body.md`, with three placeholders for the
provider-specific parts (the provider name and isolation sentence, the tool
rule in step 1, and an optional round-two note).

- The Codex copy's wording is the base, because the build already packages it
  as the server's `reviewer-skill.md` and the replay measures it.
- Claude Desktop's `REVIEW_INSTRUCTIONS.md` differs in wording throughout.
  Each difference is either moved into a placeholder, with a reason in the
  pull request, or dropped in favour of the base.
- `npm run build` writes the four files. `verify:build` fails when a committed
  file differs from what the build writes, so the template directories stay
  installable as they are.

### State invariants

- No ledger, record, status, tool, or gate changes. Every record version stays
  as it is.
- Every shipped reviewer instruction file equals the build's output from the
  shared body.
- The pruning pull request removes text only from J1 to J6. Protocol and
  safety blocks are byte-identical before and after.

## Security considerations

- **Safety text is never ablated.** The rules that reviewed material, author
  material, and errata are data, and the bounds on what a ruling may say, stay
  byte-identical in every arm and in F. Finding counts cannot show whether a
  reviewer resists injected instructions, so this RFC makes no claim about
  them.
- **Corpus stays private.** Snapshots, findings, and transcripts stay in the
  maintainer's store. Following CONTRIBUTING, the RFC records only counts and
  review IDs.
- **A second provider sees the code.** The judge reads snapshot patches. Only
  repositories whose owner already accepts that provider's terms enter the
  corpus.
- **The pruning pull request is reviewed as guidance.** It changes reviewer
  guidance files, so Review Bridge's own reviewer reads it under the
  reviewer-guidance exception: as proposed text, never as instructions.

## Backward compatibility

- Text-only. No stored record changes, so no `version` bump (CONTRIBUTING,
  rule 7).
- Installs sharing one store pick up the new text one at a time as they
  upgrade. During that window, reviews from old and new guidance sit side by
  side in the scorecard. The release's CHANGELOG entry names the change so
  readers can split the data by release date.
- D7 changes where the four files come from, not what they install.
  `verify:build`'s existing check that the packaged `reviewer-skill.md` equals
  the Codex source still holds.
- Claude Desktop users see the base wording where their file used to differ.
  The pull request lists each such change.

## Drawbacks

- **Cost.** Up to 630 reviewer runs plus judging. Stage 2 is the bulk, and it
  runs only when stage 1 shows the judgment text matters.
- **Small samples.** 20 development and 10 held-out snapshots from one
  maintainer's repositories. A block that helps on rare kinds of change may
  look useless here. The held-out confirmation guards against overfitting, not
  against an unrepresentative corpus.
- **One provider measured, four changed.** The replay uses `CODEX_TASK`.
  Pruning the shared body also changes what Hermes, DeepSeek Harness, and
  Claude Desktop reviewers read, without a measurement on those models.
- **The judge is a model.** The 30% human audit bounds its error, but a
  systematic bias the audit misses would bias every arm the same way, and the
  prune rule compares arms only with each other.
- **The answer ages.** A result measured on today's model may not hold for the
  next default model.
- **D7 adds a build step** for four files that are edited by hand today.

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
- **Keep four copies and add a sync test with normalisation.** Smaller than
  D7, but the provider differences sit in several places, so the normalisation
  would be as long as the generator and more fragile.

## Unresolved questions

- Should the replay run again when the default reviewer model changes, and who
  triggers it?
- Should a smaller replay check the pruned text on DeepSeek Harness before
  release, given its higher rate of continued reviews in the scorecard?
- Should round-two rereview guidance (step 8) get its own ablation later? Its
  ground truth would be continuation outcomes, not finding counts.
- Are D6's thresholds (10% and at least 3 more valid findings) the right bar?
  They were set by judgment, not derived from the variance between replicates.
- Should D7 bring Claude Desktop's `REVIEW_INSTRUCTIONS.md` onto the shared
  body now, or start with the three reviewer skill copies and move it in a
  later pull request?

## Test plan

Each test fails if the behavior it names is removed:

- `verify:build` fails when any of the four committed reviewer instruction
  files differs from the build's output, for example after a hand edit to the
  Hermes copy only.
- The build writes each provider's name, isolation sentence, and tool rule
  into its own file and into no other: the Codex file names `CODEX_TASK` and
  not `HERMES`, and only the DeepSeek Harness file carries the round-two note.
- The existing check that the packaged `reviewer-skill.md` equals the Codex
  source still passes on the generated file.
- A lens round launched from the built package reads the generated skill and
  both lens files.

The experiment itself is evidence, not a test. Its counts go into this RFC
before the status moves to Accepted.

## Rollout plan

1. **D7 first, alone.** One pull request moves the four files onto the shared
   body with no change in meaning for Codex, Hermes, and DeepSeek Harness, and
   lists every Claude Desktop wording change. About 250 lines, mostly the
   moved text and the build check.
2. **Freeze and run.** Record the corpus IDs and the model, then run stage 1,
   stage 2 if needed, confirmation, and the lens check, outside the
   repository.
3. **Record.** Add the counts, the audit disagreement rate, and the decision
   to an evidence section in this RFC. The status moves to Accepted.
4. **Prune.** If the rule deletes anything, one pull request removes those
   blocks from `body.md`, regenerates the four files, and adds a CHANGELOG
   entry. Expected to be a net deletion of tens of lines.
5. **If nothing is deleted**, the RFC still records the result, so the current
   text has a measured baseline for the next proposed addition.
