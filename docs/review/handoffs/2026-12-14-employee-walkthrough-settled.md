# Employee Assessment walkthrough — settled decisions (14 December 2026)

The issuer and the Lead worked the design tree in four grilling rounds; **every backend decision is
settled** and recorded here and in
[`docs/specs/employee-assessment-attempt-and-result.md`](../../specs/employee-assessment-attempt-and-result.md)
(draft, revised through round 4). The vocabulary is in
[`CONTEXT.md`](../../../CONTEXT.md); the product promises in [`PRODUCT.md`](../../../PRODUCT.md).

**Status:** **confirmed by the issuer, 14 December 2026.** The spec is accepted; the design tickets
T-20261214-006 / T-007 / T-008 remain in consideration for UI iteration. No `src/` change has been
made. The T-20261214-006 / T-007 / T-008 proposal screens are to be regenerated
against this model; the design variants on those tickets stay for the issuer to pick on the board.

## The walkthrough the model serves

Log in → Employee home → see the outstanding Assessment → enter it from the outstanding card or the
**Assessments** tab → work through all its Questions → submit the Assessment → see the **Assessment
report** for that Attempt → return home and see the updated dashboard.

## Decisions (final)

### Attempt, completion and the time limit

1. **One Attempt = one pass** through the Assessment's Questions in snapshot order, each Question
   once. No per-Question retries inside an Attempt; a retake is a new Attempt.
2. **Completion:** each Question must have a finished Session before the next opens; the last
   Question offers **Submit assessment**; the deadline auto-submits; unanswered Questions count 0;
   no abandon action — an in-progress Attempt resumes; no skipping.
3. **Attempt Policy** (Assessment-owned): `maxAttempts` (default 1), `unlimitedAttempts`,
   `attemptAggregation` (first / latest / highest / average) govern Attempts. It counts **finished
   Attempts per employee per Assessment across versions** — a republish does not reset them. One
   in-progress Attempt at a time; an in-progress Attempt never consumes an attempt.
4. **Time limit** is required on the Assessment (builder field + snapshot; default **30 minutes**,
   range **5 min–3 h**); the Question no longer authors one. One clock for the Attempt, starting at
   Start / first Question, never paused; leaving/resuming keeps the deadline; expiry auto-submits
   and opens the report.
5. **Due date** is display-only (Assessment + snapshot; no enforcement, no window); shown muted on
   the outstanding row, the list row and the Attempt context; overdue reads "Due 3 days ago"; the
   employee can still start and submit.
6. **A Question drops out of Ready mid-Attempt:** a new Session still requires Ready; the employee
   sees the "not available yet" plate; the Attempt stays resumable and the deadline still runs
   (auto-submit counts unstarted Questions 0); the admin restores Ready to unblock.

### Result, report and Final Score

7. **The employee report is the Assessment report** (T-20261214-002, renamed). **One report per
   finished Attempt.** There is no per-Question report designed for examinees; a one-Question
   Assessment's report is the closest analogue; the per-Question **Session report** is an admin
   surface.
8. **Report content:** the main result is **this Attempt's** own result (score, learner label,
   dimension breakdown, strengths/gaps, recommended courses); the context line states the Attempt
   (N of M, aggregation) and the **Final Score** with its source Attempt ("Attempt 1 of 2 · highest
   counts · Final Score 78 (from Attempt 2)").
9. **Final Score** is always labelled **Final Score** with the Attempt context beside it; it may
   change on a retake. It surfaces on the Assessments list, the home's completed row and each
   report's context line.
10. **Actions:** the report offers **Back to home**, **Return to Assessments** and **View
    Attempts**; **Retake lives only on the Assessments list** (while Attempts remain). The list's
    Completed row shows the Final Score, View report and Retake, and expands into its Attempts
    (Attempt 1 / 2 — score, date, View report). The home's completed row shows the Final Score and
    View report. No separate Attempts page in v1.
11. **0-rule:** a Session keeps its state (**No score** / **Assessment failed** / Scoring in
    progress); the Attempt result counts an unscored, failed or unanswered Question **0**; the
    report adds **no per-Question explanation** — the score simply includes the 0. The glossary's
    "never a zero" is narrowed to the Session level.
12. **Result rules:** every Question counts equally (1/N); MCQ takes its answer-key share with no
    weighted dimensions; weighted Questions use the published weights and dimension rows are the
    equal-weight mean across weighted Questions; the result is derived on read and frozen by the
    snapshot as `equal-question@1`.
13. **Assessment comparison** (new term): peer average + percentile against other employees'
    submitted Attempts at the same Assessment and published version (same 0-rule, self excluded);
    peer average at **≥3**, percentile at **≥20**, honest "not enough completions yet" fallback.
    The glossary's per-Question **Peer comparison** stays in the Session report.
14. **Learner label:** five bands (Novice <40 · Explorer 40–59.9 · Practitioner 60–74.9 · Advanced
    75–89.9 · Expert 90–100) from this Attempt's result, only when the version has ≥1 weighted
    Question; no rolling profile; can move down.
15. **Strengths/gaps** are the mechanical six-behaviour rollup of stored field outcomes; **courses**
    recommend up to three of the ten-course mock catalogue and link to their Course Library rows.

### Home, Course Library and nav

16. **Home v1:** Outstanding work, the next-work action and the report entry become real; the four
    analytics cards stay the approved static figures with **no demo label and no "demo" wording
    anywhere client-facing**. Outstanding work is the live section.
17. **Course Library** (T-20261214-008): a simple list of the ten-course catalogue — row = name +
    level + length + behaviour tag; rows inert/anchor until a catalogue URL exists; no per-course
    detail page; the nav and the home's Course Library / Continue learning actions lead to the page.
18. **Insights** is removed from the employee nav in v1 (not designed).

### Delivery, provisioning and admin surfaces

19. **Delivery stays snapshot-frozen**; adding a newly-created Employee to a published Assessment is
    done by publishing a new version. **Invite-existing-Employee and link reissue are their own
    provisioning slice** (T-20261214-004 covers only hiding the add-account workflow); the walkthrough
    order is create account → include in Function/named Examinees → publish → invite → log in.
20. **Legacy:** direct delivery is retired for new Attempts; old per-Question `attempts` rows and
    Sessions stay readable as Session records in the admin Session report; no synthetic historical
    Attempts; seeded history is rebuilt as Assessment-level Attempts.
21. **Admin labels:** Question log count column **Sessions** (plus Avg score); Session register
    **Employee Sessions** and **Preview Runs**; Assessment monitoring shows **Attempts**; the Session
    report stays per-Question.
22. **Admin preview (T-20261214-007):** entry = Preview on the Assessments list row + builder bar;
    end = the **Assessment report in preview mode**, computed in memory; gate = material-valid
    (Ready gates employees only); disclosure = one persistent word-only shell line; term **Preview
    Run**; Preview Runs never create Attempts, reports, cohorts or monitoring counts.

### Session behaviour

23. **Single-turn Expected output:** shown in the rail throughout Single prompt and Multiple choice
    sessions, as Conversation does; #226 / DESIGN §9 superseded (DESIGN updates with implementation).
24. **Clock / resume:** the clock starts at Start / first Question and never pauses; leaving does not
    stop it; resuming continues with the remaining time; expiry auto-submits and opens the report.

## Not settled here — by design

- **Design variants to pick on the tickets:** T-006 — Assessments list layout (A/B/C, C
  recommended), Attempt start (overview-first vs straight-in), Assessment bar (A/B), Next vs
  auto-advance, home/report copy; T-007 — preview entry (A recommended) and disclosure (A
  recommended); T-008 — Course Library list layout.
- **Later / out of scope for the first cut:** a separate Attempts-history page; the admin Session
  report refinement (issuer item 4); the read-only Question/Assessment viewer (issuer item 5);
  Insights; Course Library per-course pages; due-date windows / enforcement; rolling AI-fluency
  figures across Assessments; calibrated Conversation scoring; personalised coaching; an admin
  Assessment report.
- **Truncated item "7"/"11":** dropped by the issuer.

## What happens next (after confirmation)

1. Regenerate the T-20261214-006 / T-007 / T-008 proposals against this model; the issuer iterates
   and picks the design variants on the board.
2. On the issuer's design approval: build the frontend into `src/` against the backend slices.
3. Backend implementation follows spec §11 (slices 1–8) once the design ticket is confirmed; a
   superseding ADR for the Assessment-level Attempt model is offered.
4. Docs still describing the built per-Question model (`DESIGN.md`, architecture, testing,
   pipeline-contract, ADRs, code comments, generated seed/STATUS evidence) move with that
   implementation.
