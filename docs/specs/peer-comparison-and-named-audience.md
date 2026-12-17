# Specification: peer comparison and named audience (#392, #393)

**Status:** implemented 16 December 2026. Decision:
[ADR-0069](../adr/0069-peer-comparison-and-assessment-type-named-audience.md).

## Peer comparison

- `COMPARISON_AVERAGE_MIN_ATTEMPTS = 1`; `COMPARISON_PERCENTILE_MIN_ATTEMPTS = 1`;
  `PEER_COMPARISON_MIN_ATTEMPTS = 1`.
- Self is excluded; only submitted, scored, non-preview Attempts in the same Organization and same
  pinned Assessment version count.
- Percentile is the share of peers scoring strictly lower, whole percent. One lower peer = 100; one
  higher peer = 0.
- Zero peers is the only fallback: "No peer attempts yet. The peer average and percentile appear
  once another employee has submitted this Assessment." No threshold numbers appear in copy.
- Attempt result input/report carry the peer comparison when the same-version cohort has at least
  one peer Attempt.

## Assessment type and named audience

- `assessments.assessment_type` is text, not a check constraint, default `Foundational AI Skills`;
  the taxonomy owns the three values. The published snapshot freezes `type`; historical snapshots
  without it resolve the default.
- `assessment_functions` is dropped. `assessmentDraftUpdate` ignores retired `functionIds`; no
  `functionIds` or `functionNames` are authored, stored or snapshotted.
- `examineeIds` is the audience: explicit named Employees filtered to the Organization directory.
  Builder Function/Department filters only add/remove matching employee ids.
- Delivery, employee list, `EmployeeAssessmentRow.type`, grouping and filters read the type and
  named Examinee tests. A draft with no named Examinees has none; an Assessment not naming the
  employee is not delivered.
- Answer-key-only reports (Multiple choice-only, Ordering-only or mixed) use the one-card answer-key format: the same Learner label from the Attempt score and the Assessment comparison below the score wheel (same cohort/fallback rule), with the three Foundational AI Skills courses as Next steps.
