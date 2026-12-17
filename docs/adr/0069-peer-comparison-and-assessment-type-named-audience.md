# ADR-0069: Peer comparison from one mirrored Attempt, Assessment type and named Examinees

**Status:** accepted (16 December 2026; tickets #392 and #393); amended 17 December 2026
by [ADR-0079](0079-answer-key-only-assessment-report.md): a completed answer-key-only
Attempt shows its learner label and the one-card answer-key report with the Assessment
comparison below the score wheel. Amends
[ADR-0048](0048-peer-comparison-seam.md) and
[ADR-0062](0062-published-assessment-delivery.md); amends/extends
[ADR-0059](0059-assessment-container-owned-scoring.md). Spec:
[Peer comparison and named audience](../specs/peer-comparison-and-named-audience.md).

## Context

The comparison read model inherited thin-sample thresholds from the pilot (three Attempts for an
average, twenty for a percentile) and a fallback that named those thresholds. The issuer settled
that a peer average and percentile should appear as soon as there is **at least one peer Attempt**:
with one peer the percentile is honestly 0 or 100, and only zero peers needs a fallback. The
fallback copy had to stop naming the retired thresholds.

The Assessment entity also still carried Function targeting (`assessment_functions`) and exposed
`functionNames`, even though delivery is to named Examinees and the three Assessment types
(Foundational AI Skills, Using AI Skills, Building AI Skills) are the product's learning
categories. Function membership and the Assessment type were conflated in the list, filters and
delivery read models.

## Decision

1. **One peer is enough to compare.** `COMPARISON_AVERAGE_MIN_ATTEMPTS = 1` and
   `COMPARISON_PERCENTILE_MIN_ATTEMPTS = 1`; the peer comparison track also requires one peer.
   Self is always excluded, Preview Runs and in-progress Attempts never count, the same-version
   cohort rule is unchanged, and the percentile is strict-lower over peers (one lower peer = 100,
   one higher peer = 0). The only fallback is zero peers:
   "No peer attempts yet. The peer average and percentile appear once another employee has
   submitted this Assessment."
2. **Assessment type is data, not a check constraint.** `assessments.assessment_type` stores one of
   the taxonomy's three Assessment types (default Foundational AI Skills), frozen in the published
   snapshot as `snapshot.type`; the employee list groups by type and the admin list filters by
   type.
3. **Named Examinees replace Function targeting.** `assessment_functions` is dropped and no
   `functionIds` are authored or snapshotted. The builder's Function/Department controls are
   authoring convenience filters that add explicit `examineeIds`; the snapshot, delivery and
   employee lists read only the named Examinee audience. Historical `functions` on old snapshots are
   tolerated on read and ignored.
4. **Delivery is by name.** `EmployeeAssessmentRow` and the delivered list carry `type`; the
   employee Assessments table groups rows under their Assessment type. The Learner label is shown
   on every completed Attempt, including an answer-key-only one (ADR-0079); the employee dashboard
   aggregate is a separate rule (ADR-0071).

## Consequences

- A cohort of two employees compares immediately, and the copy no longer promises thresholds that
  do not exist.
- Function still exists for the employee directory and authoring convenience; it no longer decides
  who receives an Assessment.
