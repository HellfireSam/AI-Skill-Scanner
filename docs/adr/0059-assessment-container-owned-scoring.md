# ADR-0059: The Assessment container owns scoring and the Attempt policy

**Status:** accepted (13 December 2026; UIUX ticket T-R1-242, implementation Amended by [ADR-0069](0069-peer-comparison-and-assessment-type-named-audience.md) (Assessment type and named Examinees, no Function targeting).
#328–#333). Amended by [ADR-0085](0085-validation-resolves-assessment-dimension-weights.md)
(Validation resolves the owning Assessment's current dimension weights and records
them on the certificate). Spec:
[docs/specs/assessment-owned-scoring-and-attempt-policy.md](../specs/assessment-owned-scoring-and-attempt-policy.md)
(accepted; the Question-side authoring removal and save-path normalisation of decision 5 ship with
T-R1-273 #325, and the attempt-time consumption of the published version with #334). Amends
[ADR-0017](0017-attempt-policy.md) (the Attempt policy's home moves from the Question to the
Assessment), extends
[ADR-0036](0036-conversation-assessment-instrument.md) and
[ADR-0041](0041-three-dimension-scoring.md) (one dimension split applies to the whole
Assessment), and reuses the per-Attempt policy snapshot of
[ADR-0023](0023-attempt-policy-snapshots-and-final-score.md). Amended by
[ADR-0065](0065-assessment-level-attempt-model.md) (Attempts, the Attempt Policy and Final Score
are Assessment-level; the required time limit moves from the Question to the Assessment).

## Context

Two settings were authored on every Question while the product delivered Questions
in groups: the dimension weights (`dimensionWeights`) and the Attempt policy
(`maxAttempts` / `unlimitedAttempts` / `attemptAggregation`,
[ADR-0017](0017-attempt-policy.md)). The shipped admin UI already asked for one
Attempt policy for a whole group of Questions, and a Question's score consequently
depended on how its author happened to weight it: two Questions in the same
delivery could score the same performance differently.

The review ticket T-R1-242 confirmed an **Assessment** as the delivery container:
a named set of ordered Questions delivered to Functions and named Examinees, with
one scoring split, one Attempt policy and one report granularity. That introduced a
vocabulary collision — `CONTEXT.md` already used *Assessment* for the judged result
of a Conversation Attempt ([ADR-0036](0036-conversation-assessment-instrument.md)).
This record resolves it: the container is the **Assessment**; the judged result of a
Conversation Attempt is the **Conversation Assessment**.

## Decision

1. **The Assessment is a first-class entity.** An Organization-owned Assessment
   carries a name and description, an ordered Question membership, Function
   membership (every employee is included at publish), named Examinees added on top,
   a draft/published status, the report granularity and the two settings below. The
   tables are `assessments`, `assessment_questions`, `assessment_functions`,
   `assessment_examinees` and the immutable `assessment_versions`.
2. **The Assessment owns the scoring weights.** One split of **Deliverable**
   (`output`), **Prompting** (`prompt`) and **Token Efficiency** (`token_efficiency`)
   applies to every Single prompt and Conversation Question in the Assessment. The
   weights are whole percentages 0–100 that must total exactly 100; the default is
   45 / 45 / 10. **Multiple choice takes no weight**: it is scored by its
   deterministic answer key, does not participate in the dimension split, and an
   Assessment with no weighted Question has no Scoring surface.
3. **The Assessment owns the Attempt policy.** The maximum (a typed non-negative
   whole number or the explicit Unlimited value) and the final-score aggregation
   (first / latest / highest / average) move off every Question. A Question's Final
   Score is derived from its Attempts under the Assessment policy. The **Time limit
   stays on the Question**.
4. **Publishing is the freeze point.** Publishing appends one immutable
   `assessment_versions` row carrying the Questions and their order, the weights,
   the Attempt policy, the report granularity and the resolved Examinee snapshot,
   and moves the Assessment to Published. A later edit is a draft edit; publishing
   again appends the next version and never rewrites the previous one. An Attempt
   snapshots the effective policy **and** the effective weights it ran under,
   reusing the existing per-Attempt policy snapshot
   ([ADR-0023](0023-attempt-policy-snapshots-and-final-score.md)); stored results and
   weighted totals are never recomputed against a later draft.
5. **Stored Question values stay readable, never authoritative.** The
   `dimension_weights` and `attempt_policy` columns remain on `questions` so every
   stored configuration version and Attempt keeps reading what it ran under. They
   become non-authorable: a Question saved inside an Assessment is normalised to the
   Assessment's values on the save path. There is **no data rewrite** of Attempts,
   Session results or weighted totals, and the columns are removed only by a later
   migration once no Question is authored outside an Assessment.
6. **One dimension vocabulary.** The labels are **Deliverable**, **Prompting** and
   **Token Efficiency** for both weighted Question types (the Conversation
   instrument's five locked rubrics become the Prompting rubrics; their titles,
   descriptions, rule and weight stay platform-owned). The per-field weight inside a
   rubric row is unchanged — only the dimension weights moved.
7. **Report granularity is an Assessment setting.** The per-area report level
   (score / assessor / tips / courses / peer performance) is authored once and frozen
   with the published version.

## Consequences

- The Question configuration views stop authoring the Function selector, the
  dimension-weights plate and the Attempt policy once the Assessment ships
  (T-R1-273 #325); Function membership moves to the Assessment's Examinees.
- The Assessment-result roll-up across its Questions (how deterministic Multiple
  choice scores combine with weighted dimension scores) is **out of scope** of this
  decision; it needs its own result model.
- Open questions carried by the accepted spec stay open where they do not change
  this decision: whether a first Assessment imports an existing Question's weights
  or starts at 45 / 45 / 10 (it starts at the default), whether weights are
  snapshotted on a draft lock (publish only), and when the legacy per-Question
  columns are removed.
- Implementation: #328 (entity, repository, publish snapshot), #329 (list), #330
  (builder shell, Details, Questions), #331 (Scoring), #332 (Attempt policy, report
  granularity, Publish freeze and Attempt snapshots), #333 (Examinees). The
  Question-side removal is T-R1-273 #325. The demo seed authors four Assessments so
  the list and builder are exercised without hand-authoring.
