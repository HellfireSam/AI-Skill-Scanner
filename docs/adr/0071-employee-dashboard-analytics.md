# ADR-0071: Employee dashboard analytics and the static-course exception

**Status:** accepted (16 December 2026; ticket #397); amended 17 December 2026 by
[ADR-0079](0079-answer-key-only-assessment-report.md): a completed answer-key-only
Assessment report now shows its learner label; amended again 17 December 2026 by
[ADR-0080](0080-revised-employee-home.md): the revised Employee home removes the
static course counters, renders only upcoming Assessments, drops the movement and
percentile columns, and adds the Next Steps column. Spec:
[Employee dashboard analytics](../specs/employee-dashboard-analytics.md).

## Context

The Employee home's four analytics cards shipped with approved static figures (score 78,
Practicing, percentiles 76/78/84, peer averages, learning completion counts, coaching copy) while
the live data existed only for the Outstanding work strip. The issuer settled that the dashboard
must derive real analytics from stored Assessment Attempts and keep only course tracking static
until a course completion model exists.

## Decision

1. **AI fluency is the unweighted mean of per-Assessment Final Scores**, across every completed
   Assessment, including Multiple-choice-only Assessments; all Assessments contribute equally. The
   aggregate uses the shared four-band Learner label thresholds (Foundational <40, Emerging 40–64.9,
   Practicing 65–84.9, Fluent ≥85), including when the aggregate contains MCQ-only Assessments. The
   per-Attempt report shows the same four bands on every completed Attempt, including
   answer-key-only ones (ADR-0079).
2. **Peer percentiles use at least one peer with a completed Assessment.** Department, Function and
   Organization percentiles are strict-lower shares over other Employees with at least one
   completed Assessment; each shows its peer count and the percentile is unavailable only with zero
   peers. The Organization cohort is every other Employee, not only those with the same Assessment.
3. **Movement compares the two latest completed Assessments.** The difference is the latest
   completed Assessment's Final Score minus the previous one, ordered by the latest completed
   Attempt's submission instant; fewer than two means no movement (not zero).
4. **Learning progress derives Assessment counts and the journey by Assessment type.** Assessments
   completed/delivered and per-type completed/delivered are real; the course counter (2 of 10) and
   the course journey (1/3, 1/5, 0/2) keep the approved static figures, unlabelled, until a course
   completion model exists.
5. **Score breakdown is by completed Assessment type.** Each type shows the employee's mean Final
   Score, the peer mean of peers' own type averages (null with no peer completing that type) and the
   80 target; only types the employee has completed appear.
6. **Key takeaways come from the latest completed Attempt with stored feedback.** Up to two
   strengths (fields at full marks) and two improvements (fields below target) use the stored
   `overview` and `tip` wording — strength text uses overview (else tip), improvement text uses tip
   (else overview); fields without stored wording are skipped, and no feedback yields an honest
   empty state. No coaching copy is invented.
7. **Only submitted Assessment Attempts count.** Preview Runs never create one; in-progress
   Attempts are excluded; the Assessment-level 0-rule and aggregation are the canonical read model's.
   The employee payload carries only rendered data — no coverage diagnostics or scoring detail — and
   the Admin Organisation overview stays static.

## Consequences

- No static 78 or static coaching copy remains; the cards show honest empty states when there is no
  qualifying Attempt, peer or feedback.
- The dashboard's cohort computation reads all Employees' submitted Attempts; the pure derivation in
  `src/lib/employee-dashboard.ts` is unit-tested and `test:persistence` proves the seeded pilot/full
  read models.
