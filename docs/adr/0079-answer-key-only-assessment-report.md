# ADR-0079: The answer-key-only Assessment report

**Status:** accepted (17 December 2026; ticket T-20261216-001, approved option G).
Extends [ADR-0074](0074-ordering-question-type-and-the-answer-key-family.md); amends
[ADR-0065](0065-assessment-level-attempt-model.md),
[ADR-0069](0069-peer-comparison-and-assessment-type-named-audience.md),
[ADR-0071](0071-employee-dashboard-analytics.md) and
[ADR-0074](0074-ordering-question-type-and-the-answer-key-family.md) for the
completed answer-key-only report, its learner label and its Next steps. Spec:
[Employee Assessment attempt, completion and report](../specs/employee-assessment-attempt-and-result.md);
design of record: T-20261216-001.

## Context

The Assessment report shipped the **Dossier C** layout for every completed Attempt.
For a completed **answer-key-only** Attempt (Multiple choice and/or Ordering, no
weighted Question) the weighted-shaped cards had little to say: the rail showed
**No learner label for this Assessment**, the breakdown card read **Answer-key-only
Assessment**, feedback-empty and coverage notes explained the absent field outcomes,
and Next steps either offered the answer-key concept course below full marks or an
honest fallback at full marks. The product asked for a simple answer-key report that
carries only the score, the learner label with its descriptions, and the foundation
Next steps — no "no info" elements — and for the newer Ordering Question Type to use
the same format as Multiple choice.

## Decision

1. **Two completed report formats, one shared Report body.** A weighted or mixed
   Attempt keeps **Dossier C**. A completed answer-key-only Attempt (Multiple choice
   and/or Ordering, with no weighted Question) uses the one-card answer-key layout
   below. Both render through the same `ReportBody` in the employee Assessment report
   and the preview report; the page frames supply only chrome, presentation wording
   (including the preview learner-label caveat) and actions.
2. **The answer-key-only layout is one card in three columns (approved option G).**
   The left column holds the score wheel under the **Overall score** overline and the
   **Assessment comparison** below the wheel; the middle column holds **Your learner
   label** with the active band name and all four issuer definitions; the right column
   holds **Next steps** with the three **Foundational AI Skills** courses and the
   **Open Course Library** footer. The Attempts selector and Final Score context stay
   above the card. There are no dimension rows, feedback cards, About card, zero note,
   no-label/no-breakdown/no-feedback notes or Next steps fallback in this format.
3. **Every completed Attempt gets its learner label.** The report's `labelAvailable`
   is true for every completed Attempt, including answer-key-only and Ordering
   Attempts, and the label is derived from that Attempt's overall score by the same
   four bands (`learner-labels.ts`). Pending and incomplete reports still show no
   label; the **No learner label for this Assessment** fallback is retired.
4. **Answer-key-only Next steps are always the foundation courses.** An answer-key-only
   Attempt lists the first three courses in the catalogue's default category
   (**Foundational AI Skills**), regardless of score, and links each to its Course
   Library row. The answer-key concept course remains available only to a weighted or
   mixed Attempt whose below-full answer-key Question sits in an active answer-key
   dimension; it is never offered for an answer-key-only Attempt.
5. **The answer-key-only report carries no no-info notes.** For a completed
   answer-key-only Attempt the model suppresses the zero, feedback, feedback-coverage,
   empty-strengths, empty-gaps, empty-feedback, answer-key-only and Next steps fallback
   notes; if a deployment's default category has no courses, the Next steps heading
   remains with no explanatory fallback. The answer-key-only vocabulary still names the makeup in
   the model, builder, pending/incomplete states and the answer-key-only
   not-applicable panel, and the composition strip still names Multiple choice and
   Ordering separately.
6. **The comparison rules are unchanged; only its placement is.** The peer average and
   percentile use the same same-Organization, same-Assessment, same-pinned-version
   cohort, self exclusion, ≥1 peer threshold and honest zero-peer fallback as the
   weighted report. In the answer-key layout the comparison sits below the wheel
   instead of beside it. A Preview Run never enters the cohort and keeps its
   **Preview Run** wording, caveat and no Attempts selector.
7. **Type and fit.** The answer-key layout uses the approved answer-key report type
   scale at the 1.02 employee scale — 42px score, 26px learner-label name, 15px card
   titles, 14px label definitions, 11.5px meta (category · length and band ranges) and
   12px overlines/eyebrows — and scales with `--rep-dh`. The one card fits a 1440×900
   screen with no page scroll.
8. **Ordering shares the format by makeup, not by a concrete type check.** The report
   selects the answer-key layout from `makeup === "answer-key"`, which already covers
   Multiple choice only, Ordering only and a mix of the two; no report branch names a
   concrete answer-key Question Type.

## Consequences

- [ADR-0065](0065-assessment-level-attempt-model.md)'s Dossier C description now
  applies to weighted and mixed Attempts; a completed answer-key-only Attempt has the
  one-card layout described here.
- [ADR-0069](0069-peer-comparison-and-assessment-type-named-audience.md) and
  [ADR-0071](0071-employee-dashboard-analytics.md)'s statements that an MCQ-only
  Assessment report shows no learner label are amended here.
- [ADR-0074](0074-ordering-question-type-and-the-answer-key-family.md)'s statements
  that an answer-key-only Attempt has no learner label and may receive the answer-key
  concept course are amended here.
- No schema, storage or scoring change; the report is still derived on read. The
  report model no longer exposes `labelUnavailable` or `breakdownUnavailable`, and
  answer-key-only completed notes are suppressed at the model boundary, so the
  preview presentation and Report body need no note-rewrite shim.
- The design ticket T-20261216-001 remains the design of record for the answer-key-only
  format (seven options A–G; G is implemented); T-20261214-002 / T-20261214-006 remain
  the design of record for Dossier C. Model, report body, preview, builder, spec and
  browser tests pin both formats and the Ordering parity.
