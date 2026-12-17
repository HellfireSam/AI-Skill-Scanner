# Assessment-owned scoring weights and attempt policy

**Status:** **accepted** · 13 December 2026 (drafted 11 December) · related UIUX tickets
**T-R1-242** (Assessments — list, builder, assessment-wide scoring and attempt policy) and
**T-R1-273** (Question configuration — three config views with assessment-owned scoring and
attempts). Accepted with the T-R1-242 confirmation; implementation is tracked on the GitHub
issues raised from that confirmation. The durable decision is recorded in
[ADR-0059](../adr/0059-assessment-container-owned-scoring.md).

> **Revision 14 December 2026 (accepted; implementation in flight):** the issuer has settled that **Attempts and the
> Attempt Policy are Assessment-level** — an Attempt is a journey through the Assessment, not a
> finished Session of one Question; the per-Question attempt counting described below is
> superseded. The time limit also moves from the Question to the Assessment. See the accepted
> [Employee Assessment attempt, completion and report](employee-assessment-attempt-and-result.md)
> (T-20261214-006/T-007); implementation follows on issues #337–#349 and the superseding
> ADR follows once the model ships.

## Decision

Scoring weights and the Attempt policy move from the **Question** to the **Assessment**. An
Assessment carries one authored value of each; every Question in it is scored and attempted
under those values.

- **Scoring weights.** The Assessment stores one split of the two judged dimensions and the
  computed measurement: **Deliverable** (stored `output`), **Prompting** (stored `prompt`)
  and **Token Efficiency** (stored `token_efficiency`). A Question no longer authors its own
  `dimensionWeights`; it is scored with the Assessment's split. Weights are whole percentages
  that must total **100** across the three dimensions.
- **Attempt policy.** The Assessment stores `maxAttempts` (including the explicit unlimited
  value) and the final-score aggregation (`first` / `latest` / `highest` / `average`). A
  Question no longer authors `attemptPolicy`; its Final Score is derived from the Attempts
  under the Assessment policy.
- **Multiple choice is excluded from weighting.** A Multiple choice Question is scored by
  its deterministic answer key. It takes no share of the Assessment's weights and it does not
  participate in the dimension split. An Assessment with no Single prompt or Conversation
  Questions therefore has no Scoring surface.
- **Naming.** The dimension labels become **Deliverable** and **Prompting** for both Single
  prompt and Conversation Questions (the existing Conversation labels are Deliverable /
  Conversation; the existing Single prompt labels are Output Scoring / Prompt Scoring). Token
  Efficiency is unchanged. The Conversation instrument's five locked rubrics become the
  **Prompting** rubrics; their titles, descriptions, rule and weight stay platform-owned.

## Why

1. **Comparability.** An Assessment score currently depends on each Question's authored
   weights: two Questions in the same Assessment can score the same performance differently.
   One assessment-wide split makes the Assessment score a single measuring instrument.
2. **One place to change.** Rebalancing the instrument is an Assessment edit, not a sweep over
   every Question configuration.
3. **Vocabulary.** One name per dimension across the question types lets the report, the
   builder and the configuration use the same words. The Conversation lock already makes the
   five Prompting rubrics platform-owned; their scoring no longer varies per Question either.
4. **Attempts are already assessment-shaped.** The shipped UI asks one attempt policy for the
   whole Assessment anyway (T-R1-242), and Attempts already snapshot the policy they ran
   under.

## What it replaces

| Setting | Shipped home | New home |
| --- | --- | --- |
| `dimensionWeights` | each Question | the Assessment |
| `attemptPolicy` (max attempts + aggregation) | each Question (ADR-0017) | the Assessment |
| Dimension labels | per question type (Output/Prompt vs Deliverable/Conversation) | Deliverable / Prompting / Token Efficiency |

The Conversation rubric model (five locked Yes/No Prompting rubrics + authored Deliverable
fields) is unchanged; see [ADR-0057](../adr/0057-per-field-assessor-context-protocol-v5.md)
and T-20261210-002. The per-Question **field** weight inside a rubric row is unchanged — this
spec moves the **dimension** weights only.

## Validation semantics

- Dimension weights are integers 0–100 and must total exactly 100 before the Assessment can
  be published; the split is authored and saved as a draft otherwise (matching the shipped
  Scoring-dimensions seam).
- An Assessment must contain at least one weighted Question (Single prompt or Conversation)
  before it can be published with a Scoring surface; otherwise the Scoring surface is absent
  and no weights are stored. Multiple choice coverage alone does not create one.
- `maxAttempts` is the shipped typed non-negative whole number or the explicit unlimited
  value; aggregation is one of the four shipped values. Both are required.
- **Validation resolves the owning Assessment's current dimension weights at replay time**
  for both Single prompt and Conversation Validation (ADR-0085). The Reference Score and
  the dimension roll-up / weighted total use that split, with per-field weights unchanged
  and Token Efficiency outside the Reference Score (ADR-0044). The effective weights and
  their source (`assessment` or the explicit `question` fallback, with a reason) are stored
  on the Validation record. A Question with no owning Assessment, or an unresolvable or
  invalid Assessment split, falls back to its stored Question weights with a clear reason.
  Legacy records without effective weights read with the recorded Question weights or a
  clear unknown and are never re-scored or rewritten. When the Assessment's current weights
  differ from the stored/used weights, the Validation rail and Replay log show a visible
  **Needs revalidation** stale marker; Ready and the stored result are unchanged. Answer-key
  Questions have no Validation.

## Publishing and the snapshot

- **Publishing is the freeze point.** The published Assessment version carries the scoring
  weights and attempt policy it was published with. Later edits create a new Draft / version;
  a published version never changes under already-delivered work.
- An Attempt snapshots the effective policy (max attempts/aggregation) and the effective
  weights it ran under, exactly as it snapshots the Question configuration today: stored
  Attempt results and their weighted totals are never recomputed. The existing per-Attempt
  policy snapshot (ADR-0017) is reused; the source of the values becomes the Assessment.
- Final Score for an employee on a Question is derived from that employee's Attempts under
  the **snapshot** of the published version the Attempts belong to — not from the current
  draft.

## Migration and implementation consequences

- The **Assessment** entity does not ship yet; this spec lands with the first Assessment
  version (the Assessments feature). There is no production Assessment row to migrate.
- Shipped **Questions** already carry `dimensionWeights` and `attemptPolicy`. Both stay on the
  stored Question (historical configurations and Attempts read them) but become
  **non-authorable** once the Assessment is the source of truth. The save path normalises a
  Question submitted inside an Assessment to the Assessment's values; a Question created
  before Assessments exist keeps its stored values until it is attached to an Assessment.
- **No data rewrite** of stored Attempts, Session results or weighted totals; the score
  explanation keeps reading the stored snapshot.
- The configuration file (import/export), the configuration register, the validation
  certificate and the replay log must present the resolved Assessment values instead of a
  Question-authored set. The validation certificate and replay log resolve and record the
  effective dimension weights and their source as decided in
  [ADR-0085](../adr/0085-validation-resolves-assessment-dimension-weights.md); the
  configuration file's payload shape and protocol version remain its own record.
- The `dimensionWeights` and `attemptPolicy` fields remain in the persisted shape until a
  later cleanup; the removing change is a separate migration once no Question is authored
  outside an Assessment.

## Alternatives rejected

- **Keep per-Question weights and add an assessment "unify" action that copies one set into
  every Question.** Leaves N sources of truth and drifts on the next Question edit.
- **Weight per question type inside the Assessment** (one split for Single prompt, one for
  Conversation). Fairer for mixed Assessments but adds a second authoring surface and two
  sets of rules; rejected for this wave, revisitable if mixed Assessments become common.
- **Normalise relative dimension scores when the split totals less than 100.** Hides an
  authoring error; the shipped seam refuses an unfunded split and so does this one.
- **Keep Conversation / Output / Prompt labels and add aliases.** Two vocabularies for one
  concept; use Deliverable / Prompting everywhere.

## Open questions

1. Does the first Assessment version need to **import** an existing Question's weights as its
   starting values (convenience default) or start from 45 / 45 / 10 for every new Assessment?
2. Should the weights be frozen per **published version** only, or also snapshotted on a
   draft-level "lock" before publish? (Proposed: publish only.)
3. Is "Average score" over scored Attempts still the right aggregation at Assessment level,
   and does the Final Score remain **per Question** or become a single Assessment score?
4. When the Assessment score rolls up across its Questions, how are deterministic Multiple
   choice scores combined with the weighted dimension scores? (Out of scope here: an
   Assessment-result model is needed; this spec only moves the authored settings.)
5. Should the per-Question `dimensionWeights` / `attemptPolicy` columns be removed in the
   same wave or after a deprecation window?

## Resolutions (13 December 2026, with #334 implementation)

1. **Starting values.** A new Assessment starts from 45 / 45 / 10 and one attempt; it does not
   import an existing Question's weights. The builder can still be edited to any valid split.
2. **Freeze point.** Publish only: the published `assessment_versions` snapshot is the frozen
   source, and there is no separate draft lock.
3. **Aggregation and Final Score scope.** The published Attempt policy's aggregation is
   snapshotted on every Attempt and is the source for a Question-level Final Score; an
   Assessment-level single score is still a later result model.
4. **Multiple-choice combination.** Unchanged and still out of scope: the answer key scores a
   Multiple choice Question; combining it into an Assessment-level result needs its own model.
5. **Per-Question columns.** The Question's `dimension_weights` / `attempt_policy` (and Function)
   stay readable for historical Attempts and direct delivery; #325 removes only the authoring
   surface and normalises a Question inside an Assessment to the Assessment's values.

See [ADR-0062](../adr/0062-published-assessment-delivery.md) for the delivery contract.
