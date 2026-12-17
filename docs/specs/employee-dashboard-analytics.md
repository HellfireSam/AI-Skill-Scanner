# Specification: Employee dashboard analytics (#397)

**Status:** implemented 16 December 2026; Key takeaways wording and the Learning progress
course-journey removal updated 17 December 2026. Decisions:
[ADR-0071](../adr/0071-employee-dashboard-analytics.md) and
[ADR-0075](../adr/0075-general-prompting-advice.md).

## Inputs

Only submitted Assessment Attempts in the Organization. Preview Runs never create one; in-progress
Attempts are excluded by the `submitted` filter. Each Attempt result is the canonical
`computeAttemptResult` (0-rule and weights); per-Assessment Final Score uses `aggregateFinalScore`
with the pinned policy; an Assessment with any `scoring` Attempt is not completed yet.

## AI fluency

`score` = unweighted mean of the Final Score of every completed Assessment delivered to the employee,
including answer-key-only Assessments (Multiple choice and/or Ordering); rounded to one decimal. `label` =
`learnerLabelForScore(score)` using the shared four bands. `movement` = latest completed Assessment
Final Score − previous completed Assessment Final Score, ordered by the latest completed Attempt
submission instant; fewer than two completed Assessments → `null`. No qualifying Attempt → score,
label, movement and percentiles are `null`.

## Percentiles

Peers are other Employees each with at least one completed Assessment delivered to them.
Department = same Department; Function = same Function; Organization = all other Employees. Each
cohort returns `{ percentile, peerCount }`; `percentile = round(100 × count(peerScore < ownScore) /
peerCount)`, `null` when `peerCount = 0`. One peer is enough (percentile 0 or 100).

## Learning progress

Real: `assessmentsCompleted` (completed delivered Assessments), `assessmentsDelivered`, and
`byType` for the three Assessment types with delivered/completed counts. Static (approved,
unlabelled): the Courses completed counter, 2 of 10. Static figures live in
`src/components/employee-home/static-figures.ts`. The static course journey (1/3, 1/5, 0/2) was
removed from Learning progress because it does not fit the layout; `Your assessment journey` and
the Courses completed stat remain.

## Score breakdown

Only types the employee has completed. `yourAverage` = mean of their completed Assessment Final
Scores of that type; `peerAverage` = mean of other Employees' own per-type averages, `null` when no
peer completed that type; `assessments` count; target 80. Overall figures are means of the shown type
averages and available peer averages.

## Key takeaways

From the most recent completed Attempt (by submission time, then attempt number) that yields at
least one item from scored field outcomes: strengths = up to two items from fields with score ≥100,
using the shared code-owned general prompting advice strength sentence; improvements = up to two
items from fields with score <100, using the shared improvement sentence. The same catalogue,
explicit field-key mapping and behaviour fallback as the Assessment report apply
(`src/lib/prompting-advice.ts`), and items are de-duplicated by advice so repeated occurrences or
fields sharing one advice yield one takeaway. Stored commentary (overview/tip) is not required and
is not rendered; a field with a numeric outcome still produces general advice. No takeaway is
invented when an Attempt has no scored field outcomes; none → honest empty state. The latest
feedback-bearing Attempt supplies the source label; it is rendered copy only.

## Payload

`EmployeeHomeModel.dashboard` carries only rendered data (fluency, learning counts/Assessment
journey, breakdown, takeaways); each takeaway item is `{ text }` only, with no coverage diagnostics,
field keys, labels or scoring internals. Admin Organisation overview remains static.
