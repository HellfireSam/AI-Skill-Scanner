# ADR-0080: The revised Employee home dashboard

**Status:** accepted (17 December 2026; ticket T-20261217-001). Amends
[ADR-0071](0071-employee-dashboard-analytics.md) for the employee home's card
composition, render-only fields and Next Steps; extends
[ADR-0075](0075-general-prompting-advice.md) for the home's short-list treatment.
Design of record: T-20261217-001 (`docs/review/tickets/T-20261217-001/`). Spec:
[Employee dashboard analytics](../specs/employee-dashboard-analytics.md).

## Context

The Employee home shipped the five-card AI-fluency dashboard from #397 with four
analytics cards (Your AI fluency, Learning progress, Score breakdown, Outstanding
work), a full-width Key takeaways row and approved static course counters. The
issuer revised the Dashboard screen through T-20261217-001: the score and the
learner label should lead, the standing ladder should explain the four labels,
completed work should move off the home, the performance chart should focus on
the employee against peers, and Key takeaways should point to courses.

## Decision

1. **The home shows upcoming work only.** The row card is **Upcoming Assessments**
   and renders only the outstanding Assessments (not started or in progress),
   with the state marker, name and the Start or Resume action. Completed and
   scoring rows and their metadata (`Assessment · Completed … · Final Score …`,
   due-date lines, Question/Attempt counts and View report) are removed from the
   home; completed reports and New attempt stay on the Assessments list. The
   card's All Assessments link (and the empty state's View Assessments link)
   keeps the shipped state-following target: the Outstanding tab while there is
   work to do or nothing has been delivered, the Completed tab once a completed
   result is all the employee has. The empty state covers nothing outstanding.
   The page-head status strip still summarises the delivered Assessments,
   including the latest completed one.
2. **Your AI Fluency Score.** The card is titled **Your AI Fluency Score** and
   keeps the score dial, learner label and four-band standing ladder, now with
   the four issuer definitions in a 1×4 row below the ladder. The home strips the
   repeated "A/An … AI user" prefix so each definition starts with the verb; the
   Assessment report keeps the full sentences. The peer line under the label
   reads **Above {n}% of peers** from the Department percentile (or
   **No peer comparison yet** with no peers). The "Score" caption, the movement
   line and the Department / Function / Organization percentile columns are
   removed from the page; the read model keeps movement and its three
   percentiles for other consumers and tests. The top bar sits above the hero
   art instead of letting it show through.
3. **Learning progress counts Assessments only.** The card shows two stats,
   **Upcoming Assessments** (the outstanding rows) and **Assessments completed**,
   and keeps the real **Your assessment journey** counts. The static Courses
   completed counter, its meta line and the course journey are removed;
   `static-figures.ts` no longer holds course figures.
4. **Your Performance.** The Score breakdown card is titled **Your Performance**.
   The left block shows only **Your score** (the overall average); the "Your
   performance vs peers" heading and overall peer average are removed. The chart
   is titled **Score** and keeps the You / Peer average legend, side-by-side bars
   and the 80 target line; the per-category count/target meta lines are removed.
   The chart columns follow the completed types shown.
5. **Key takeaways becomes three columns.** What you do well and What to improve
   keep up to two de-duplicated general-prompting-advice items each, now without
   their terminal full stop and without the "From <Assessment> · Attempt N"
   meta. A third **Next Steps** column lists the three **Foundational AI Skills**
   courses (the catalogue's default category) once the employee has at least one
   completed Assessment, with each course's length and Course Library anchor; the
   first course reads **Prompting Foundations** on the home while its catalogue
   and report names stay full. Before any result the list is empty and, with no
   coaching feedback, the card keeps its honest **No feedback yet** empty state.
   An empty coaching column in a populated card shows its honest hint.
6. **Grid and fit.** The five cards place AI Fluency Score and Learning progress
   in row 1, Key takeaways (left) and Upcoming Assessments (right) in row 2, and
   Your Performance bottom-left; the bottom-right slot is intentionally empty.
   The dashboard fits one screen at 1440×900, 1920×1080, 1280×800, 1366×768,
   1440×790 and 1390×720 and scrolls only below that canvas.
7. **Real data only.** The design ticket's extra Building AI Skills score,
   in-progress demo Assessment and sample coaching copy are mock illustration;
   no mock values are hardcoded. The home continues to render the employee's
   stored Attempts, so the number of chart groups, upcoming rows and coaching
   items follows the real data (the pilot seed supplies two completed types and
   one upcoming row for the review employee).

## Consequences

- The Employee home's static course counters and the Outstanding/completed row
  metadata helpers are retired; existing data/analytics calculations for AI
  fluency, percentiles, movement and type averages stay in
  `employee-dashboard.ts` (movement and the Function/Organization percentiles are
  no longer displayed on this page).
- T-20261214-005 (dashboard sizing) and T-20261214-006 (employee walkthrough
  home) are not changed as tickets; this revision supersedes their home-layout
  details where they conflict.
- Tests pin the rendered home, helper copy transforms, Next Steps model and the
  browser flows; the home still carries no demo wording and no Retake.
