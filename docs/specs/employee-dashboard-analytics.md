# Specification: Employee dashboard analytics (#397)

**Status:** implemented 16 December 2026; Key takeaways wording and the Learning progress
course-journey removal updated 17 December 2026; the revised five-card Employee dashboard
(T-20261217-001) implemented 17 December 2026. Decisions:
[ADR-0071](../adr/0071-employee-dashboard-analytics.md),
[ADR-0075](../adr/0075-general-prompting-advice.md) and
[ADR-0080](../adr/0080-revised-employee-home.md).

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

The revised home (T-20261217-001) renders the score dial, the learner label, the Department percentile
as the peer line (`Above {n}% of peers`, or `No peer comparison yet`), the four-band standing ladder
and the four issuer definitions in a 1×4 row below the ladder. The home strips the repeated
`A/An … AI user` prefix from each definition so the description starts with the verb; the
**Assessment report** keeps the full definition sentences. The movement line and the
Department / Function / Organization percentile columns are removed from the page; the read model
keeps those derived fields for other consumers.

## Percentiles

Peers are other Employees each with at least one completed Assessment delivered to them.
Department = same Department; Function = same Function; Organization = all other Employees. Each
cohort returns `{ percentile, peerCount }`; `percentile = round(100 × count(peerScore < ownScore) /
peerCount)`, `null` when `peerCount = 0`. One peer is enough (percentile 0 or 100).

## Learning progress

Real: `assessmentsCompleted` (completed delivered Assessments), `assessmentsDelivered`, and
`byType` for the three Assessment types with delivered/completed counts. The two stats are
**Upcoming Assessments** — the outstanding Assessments (not started or in progress) in
`EmployeeHomeModel.outstanding` — and **Assessments completed**. The course counters and their meta
lines are removed from Learning progress (T-20261217-001); `static-figures.ts` now only aliases the
shared four-band definitions. `Your assessment journey` and its real counts remain; the static
course journey and `Your course journey` are removed.

## Score breakdown — rendered as "Your Performance"

Only types the employee has completed. `yourAverage` = mean of their completed Assessment Final
Scores of that type; `peerAverage` = mean of other Employees' own per-type averages, `null` when no
peer completed that type; `assessments` count; target 80. Overall figures are means of the shown type
averages and available peer averages. The revised card (T-20261217-001) shows only **Your score**
in the left block (the peer heading and overall peer average are removed), titles the chart
**Score**, keeps the legend and side-by-side You / Peer average bars and the 80 target line, and
removes the per-category count/target meta lines. The chart's columns follow the completed types it
shows, so a two-type employee fills the chart rather than leaving an empty third slot.

## Key takeaways and Next Steps

From the most recent completed Attempt (by submission time, then attempt number) that yields at
least one item from scored field outcomes: strengths = up to two items from fields with score ≥100,
using the shared code-owned general prompting advice strength sentence; improvements = up to two
items from fields with score <100, using the shared improvement sentence. The same catalogue,
explicit field-key mapping and behaviour fallback as the Assessment report apply
(`src/lib/prompting-advice.ts`), and items are de-duplicated by advice so repeated occurrences or
fields sharing one advice yield one takeaway. Stored commentary (overview/tip) is not required and
is not rendered; a field with a numeric outcome still produces general advice. No takeaway is
invented when an Attempt has no scored field outcomes. The revised home (T-20261217-001) drops each
coaching item's terminal full stop, removes the `From <Assessment> · Attempt N` source meta, and
adds a third **Next Steps** column: once the employee has at least one completed Assessment, the
three **Foundational AI Skills** courses (the catalogue's default category) with their length and
Course Library anchors; the first course reads **Prompting Foundations** on the home while its
Course Library and report names stay full. With no completed Assessment the list is empty and, when
there is also no coaching feedback, the card keeps its honest **No feedback yet** empty state.
When one coaching column is empty but the card is populated, that column shows its honest hint. The
latest feedback-bearing Attempt supplies the source for advice only; it is not rendered as meta.

## Upcoming Assessments and the home links

The revised home (T-20261217-001) renders only the upcoming rows: state marker, name and the
**Start** / **Resume** action, with no due-date or Assessment meta, no completed or scoring rows, no
Question/Attempt counts, no View report, no Retake and no per-Question report link. The page-head
status strip still summarises the delivered Assessments. The card's **All Assessments** link and the
empty state's **View Assessments** link follow the home state as shipped: the **Outstanding** tab
while any upcoming row exists or nothing has been delivered, the **Completed** tab when only
completed results remain.

Ticket #431 makes the desktop Upcoming list the one internal scroll region: the two-column
dashboard stays one viewport high at every desktop canvas (including the short 1390×720), the outer
list is keyboard-focusable with a visible scrollbar when rows overflow, and the inner content keeps
short/empty lists vertically centred while a long list starts at the top so every row from first to
last is reachable. Short and empty states show no scrollbar; the stacked narrow layout keeps normal
page scrolling. Each **Your assessment journey** row is one link (the whole row; the chevron is its
affordance, with no nested interactive elements) to
`/employee/assessments?tab=outstanding&type=<URL-encoded Assessment type>`, with an accessible name
naming the Assessment type and destination. The destination opens Outstanding with the Assessment
type facet selected, the live result count matching and only outstanding Assessments of that type
listed; a type with none shows the filtered empty state. The filter remains changeable/clearable,
the URL is shareable, and browser Back returns to the dashboard.

## Payload

`EmployeeHomeModel.dashboard` carries only rendered data (fluency, learning counts/Assessment
journey, breakdown, takeaways and the three `nextSteps` courses); each takeaway item is `{ text }`
only, with no coverage diagnostics, field keys, labels or scoring internals. Admin Organisation
overview remains static.
