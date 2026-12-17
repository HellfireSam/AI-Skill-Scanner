# Specification: Employee dashboard analytics (#397)

**Status:** implemented 16 December 2026. Decision:
[ADR-0071](../adr/0071-employee-dashboard-analytics.md).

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
unlabelled): course counter 2 of 10 and course journey 1/3, 1/5, 0/2. Static figures live in
`src/components/employee-home/static-figures.ts`.

## Score breakdown

Only types the employee has completed. `yourAverage` = mean of their completed Assessment Final
Scores of that type; `peerAverage` = mean of other Employees' own per-type averages, `null` when no
peer completed that type; `assessments` count; target 80. Overall figures are means of the shown type
averages and available peer averages.

## Key takeaways

From the most recent completed Attempt (by submission time, then attempt number) that yields at
least one item from stored field outcomes: strengths = up to two fields with score ≥100, text =
stored overview else tip; improvements = up to two fields with score <100, text = stored tip else
overview; fields without stored wording are skipped. No coaching copy is invented; none → honest
empty state. The latest Attempt with feedback supplies the source label; it is rendered copy only.

## Payload

`EmployeeHomeModel.dashboard` carries only rendered data (fluency, learning counts/type journey,
breakdown, takeaways); no coverage diagnostics or scoring internals. Admin Organisation overview
remains static.
