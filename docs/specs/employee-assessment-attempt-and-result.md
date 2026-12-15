# Employee Assessment attempt, completion and report

**Status: accepted / implemented · 14 December 2026** (drafted and revised through the issuer's
four grilling rounds; accepted when the issuer confirmed the settled decisions; implemented in
#337–#347). The durable decision is [ADR-0065](../adr/0065-assessment-level-attempt-model.md). The
design of the employee surfaces stays in T-20261214-006 / T-007 / T-008. Related UIUX
tickets **T-20261214-006** (employee walkthrough), **T-20261214-007** (admin preview) and
**T-20261214-008** (Course Library). Look and copy stay in the tickets; this page covers storage,
lifecycle, validation and aggregation. It supersedes the per-Question attempt parts of
[Assessment-owned scoring weights and attempt policy](assessment-owned-scoring-and-attempt-policy.md).

## Decisions the issuer has settled

**Round 1 (2026-12-14)**

- **Attempts are Assessment-level.** An **Attempt** is one employee's journey through an Assessment
  — from starting it to submitting it (or its time limit ending it). The Attempt Policy belongs to
  the Assessment and counts Attempts, not Questions. A Question's run inside an Attempt is a
  **Session**, never an Attempt of its own.
- **The employee report is the Assessment report** (T-20261214-002, renamed from "Assessment
  result"). There is **no per-Question report designed for examinees**; a one-Question Assessment's
  report is the closest analogue. The per-Question **Session report** is an admin surface.
- **Delivery stays snapshot-frozen.** Adding a newly-created Employee to a published Assessment is
  done by publishing a new version.
- **Due date is display-only** (an Assessment/snapshot field; no enforcement, no window).
- **No client-facing surface labels anything as demo data and no client-facing copy mentions "demo".**
- **First cut:** the employee walkthrough plus the Course Library UI; admin preview is the immediate
  fast follow; the rest follows.

**Round 2 (2026-12-14)**

- **One Attempt = one pass** through the Questions in snapshot order, each Question once; there are
  **no per-Question retries inside an Attempt** — a retry is a new Attempt.
- **Completion:** each Question must have a finished Session before the next opens; the last
  Question offers **Submit assessment**; the deadline auto-submits; unanswered Questions count 0;
  no abandon action — an in-progress Attempt resumes; no skipping.
- **Attempt accounting:** the Attempt Policy counts **finished Attempts per employee per Assessment
  across versions**; a republish does **not** reset used Attempts; each Attempt pins its version and
  policy snapshot; one in-progress Attempt at a time, and an in-progress Attempt never consumes an
  attempt.
- **One report per Attempt** (issuer answer B): each finished Attempt has its own **Assessment
  report**; the Assessments list links the final/selected Attempt. The **Final Score** aggregates
  finished Attempts under the policy.
- **Time limit (required):** the Assessment owns a required limit — default **30 minutes**, range
  **5 min–3 h**; one clock for the whole Attempt from Start (first Question), never paused; expiry
  auto-submits.
- **0-rule:** a Session keeps its truth (**No score** / **Assessment failed** / Scoring in
  progress); the Attempt result counts an unscored, failed or unanswered Question **0**, and the
  the report does not add a per-Question explanation. The glossary's "never a zero" is narrowed to the Session level.
- **Result package:** an Assessment-level **Assessment comparison** (peer average and percentile) —
  same Organization + same Assessment + same published version, other employees with submitted
  Attempts, same 0-rule; peer average at **≥3**, percentile at **≥20**, honest fallback below;
  **Learner label** in the five T-002 bands (only when the version has ≥1 weighted Question, no
  rolling profile, can move down); strengths/gaps as the mechanical six-behaviour rollup of stored
  field outcomes; the report recommends up to three of the ten-course catalogue, linking to the
  Course Library.
- **Legacy:** direct delivery is retired for new Attempts — only Assessments deliver and are taken;
  legacy Function-bound Questions and their Sessions stay readable in the admin Session report;
  old per-Question `attempts` rows stay as Session records; seeded history is rebuilt as
  Assessment-level Attempts.
- **Admin labels:** Question log count column **Sessions** (plus Avg score); Session register
  **Employee Sessions** and **Preview Runs**; Policy monitoring shows **Attempts**; the Session
  report stays per-Question.
- **Course Library:** row = course name + level + length + behaviour tag; rows are inert (or a
  library anchor) until a catalogue URL exists; report recommendations link to the Course Library
  row; no per-course detail page; nav and home link to the page.

**Round 3 (2026-12-14)**

- **Final Score label (answer B):** the aggregate is always called **Final Score**, with the Attempt
  context beside it (e.g. "Attempt 2 of 2 · highest counts · Final Score 78"); it may change on a
  retake. It appears on the Assessments list (completed Assessment row), the home completed row and
  each Attempt's report context line.
- **Reaching other Attempts (A):** the Assessments list expands a completed Assessment into its
  Attempts (Attempt 1, Attempt 2 — score, date, View report); the Assessment row carries the Final
  Score; the report offers **View Attempts** back to the expanded list; no separate Attempts page in
  v1.
- **Clock (A):** starts when the Attempt starts (the Start action on the overview, or opening
  Question 1 when the journey goes straight in); never pauses; leaving/resuming keeps the deadline;
  expiry auto-submits and opens the report.
- **Preview package (all as recommended):** entry = Preview on the Assessments list row + the
  builder bar; end = the Assessment report in preview mode, computed in memory; gate =
  material-valid (Ready gates employees only); disclosure = one persistent word-only shell line;
  term **Preview Run**.
- **Due-date presentation (A):** muted on the outstanding row, the Assessments list row and the
  Attempt context; overdue reads **"Due 3 days ago"**; the employee can still start and submit after
  the due date; no countdown.
- **Report 0 wording (C):** no per-Question explanation in the report — the score simply includes
  the 0; the Session keeps its own state (No score / Assessment failed / Scoring in progress).
- **Insights (A):** removed from the employee nav in v1; both Course Library and Continue learning
  open the Course Library page; report recommendations link to their library rows.

**Round 4 (2026-12-14)**

- **Report figures (answer A):** the report's main result is **this Attempt's own result**; the
  context line states the **Final Score** and where it comes from ("Attempt 2 of 2 · highest
  counts · Final Score 78"; viewing another Attempt: "Attempt 1 of 2 · highest counts · Final Score
  78 (from Attempt 2)").
- **Report actions (answer B):** the report keeps **Back to home** and **Return to Assessments**,
  plus **View Attempts**; **Retake lives only on the Assessments list** (while Attempts remain).
  The home's completed row shows the Final Score and **View report**.
- **Single-turn Expected output (answer A):** show Expected output in the rail throughout
  single-turn sessions (Single prompt and Multiple choice), as Conversation does; #226 / DESIGN §9
  are superseded and DESIGN is updated with the implementation. No backend change.
- **Question drops out of Ready mid-Attempt (answer A):** a new Session inside an Attempt still
  requires the Question to be Ready; if it drops Ready the employee cannot open it, the Attempt
  stays resumable and the deadline still runs (auto-submit counts unstarted Questions 0); the admin
  restores Ready to unblock.
- **Truncated item "7"/"11":** dropped by the issuer.

No open issuer decisions remain. The remaining choices are design variants on the tickets (see
[After the decisions](#after-the-decisions--design-variants-and-later-work)).

## Decision

An **Attempt** is a stored Assessment-level journey record — one row per employee per attempt of an
Assessment — that anchors the Attempt Policy, a single time limit, Submit and the state. Its
Questions are Sessions: one per Question, one live Session at a time, in snapshot order. A finished
Attempt produces its own **Assessment report** (per Attempt); the **Final Score** aggregates the
employee's finished Attempts under the Attempt Policy. The per-Question Session records keep their
stored Dimension Scores, Weighted Total, Submission and evidence for the admin **Session report** —
they are not Attempts and not an examinee report.

## 1. Attempt lifecycle and completion

- **Model.** New table `assessment_attempts` (organization, assessment, `assessment_version_id`,
  employee, attempt number, `status: in_progress | submitted`, `started_at`, `deadline_at`,
  `submitted_at`, `submission_reason: employee | time_limit`). One in-progress Attempt per employee
  per Assessment; finished Attempts are kept as history and counted by the Attempt Policy.
- **One Attempt = one pass.** The Questions run in snapshot order, each Question once (one Session
  per Question, one active Session at a time); no per-Question retries inside an Attempt.
- **Completion.** Explicit **Submit assessment** (idempotent, server-authoritative) is the
  completion event, offered on the last Question once every Question has a finished Session. A
  zero-Turn abandoned Session leaves the Attempt resumable at that Question. On the deadline the
  Attempt auto-submits; unanswered Questions count 0. No abandon action.
- **States (derived, never stored as a report state):** not started → in progress → scoring (any
  Question judge still `scoring`) → completed; a `zero` flag when a Question counted as 0; a failed
  Question folds into 0; a time-limit end is `submission_reason = time_limit`, not a separate state.
- **Retakes.** After Submit, while the Attempt Policy allows more Attempts, the **Assessments
  list** offers **Retake** (the report does not — it offers View Attempts). A new Attempt starts at
  Question 1 under the latest published version; earlier Attempts stay as history with their own
  reports and feed the Final Score.
- **Ready gate inside an Attempt.** A new Session inside an Attempt still requires the Question to
  be Ready; if a Question drops out of Ready mid-Attempt the employee cannot open it, the Attempt
  stays resumable, the deadline still runs (auto-submit counts unstarted Questions 0), and the
  admin restores Ready to unblock. The design's "not available yet" plate applies.
- **Single-turn Expected output.** The rail shows **Expected output** throughout single-turn
  sessions (Single prompt and Multiple choice), as Conversation does; #226's hidden-while-working
  rule is superseded.
- **Attempt counting.** The policy counts finished Attempts per employee per Assessment across
  versions; a republish does not reset them. Each Attempt pins its version and policy snapshot.
- **Republish mid-Attempt.** The in-progress Attempt stays pinned to its version; the next Attempt
  uses the latest published version.
- **Legacy.** Direct delivery is retired for new Attempts; old per-Question `attempts` rows and
  Sessions stay readable as Session records (admin Session report unchanged). No synthetic historical
  Attempts; seeded history is rebuilt as Assessment-level Attempts when the model lands.

## 2. Attempt Policy, progression and `nextWork`

- **Policy at Assessment level.** `maxAttempts` (default 1), `unlimitedAttempts` and
  `attemptAggregation` (first / latest / highest / average) govern **Attempts**:
  `canStartAttempt(policy, finishedAttempts)` decides whether another Attempt may start; the
  aggregation chooses which finished Attempt determines the **Final Score**. Options and copy live
  in the Assessment builder; a Question authors none.
- **Per-Attempt result and Final Score.** Each finished Attempt has its own result (its Questions
  scored and aggregated, §4) and its own Assessment report. The Final Score is the aggregation
  across the employee's finished Attempts. The aggregate is always labelled **Final Score** with the
  Attempt context beside it (round 3, answer B); it surfaces on the Assessments list row, the home
  completed row and each report's context line.
- **Progression inside an Attempt.** The next action is the first Question in snapshot order with no
  finished Session; a finished Session never becomes next-work; after all Questions, Submit.
- **`nextWork`** in `employee-home.ts`: (1) a live Session to resume; (2) the first unfinished
  Question of the in-progress Attempt; (3) the first Question of a not-started delivered Assessment;
  (4) the report entry for a completed Assessment (or Retake if Attempts remain) — resolved with the
  round-3 Final Score/attempts decision; (5) legacy fallback.
- **Scoring.** Judging stays per Question Session (asynchronous where it applies); the Attempt moves
  to `scoring` while any judged Question is pending. No Assessment-level judge runs.

## 3. Assessment-level time limit (issuer item 10)

- **Retire** `Question.timeLimitSeconds` from Question config and New question. The column and
  historical config/snapshots stay readable; no data rewrite. A Question no longer authors a limit.
- **Add** `assessments.time_limit_seconds` — **required** on new authoring/validation (builder
  field + published `AssessmentVersionSnapshot` field); default **1800 s**, range **300–10800 s**.
  No "No limit" option.
- **One clock per Attempt.** `deadline_at = started_at + snapshot.timeLimitSeconds`; the clock starts
  when the Attempt starts (the Start action on the overview, or opening Question 1 when there is no
  overview) and never pauses. Each Question Session's `sessions.time_limit_seconds` is the **remaining** Attempt seconds
  at start (`max(0, deadline − now)`); starting/finishing after the deadline is refused
  server-side. The Attempt clock (`assessment-attempt-clock.ts`, #356) owns the due predicate and
  reconciliation: its lazy reconciliation hands live Sessions to the Session Engine's Session-only
  `engineSessionFinaliser` using the same absolute deadline, then auto-submits the due Attempt (§1).
  The client countdown is display only.
- **Historical Sessions/reports** keep their stored limit; legacy direct delivery is retired (§1).
- The UI shows one Attempt-level countdown; the design proposals still show the pre-revision
  per-Question limit and are revised once round 3 settles the clock's start moment.

## 4. Result computation and the Assessment report

Reference: T-20261214-002 issuer decisions (no question-level breakdown in the report, general
feedback, course names only, course catalogue in its notes).

- **Question result.** Each Session stores its own Dimension Scores, Weighted Total, Submission and
  evidence (shipped scoring unchanged). A Question with no scored Session (unanswered, failed judge,
  unscored Conversation) counts as **0** in the Attempt result; its Session still reads **No score**
  / **Assessment failed** / **Scoring in progress**; the report counts it 0 without a per-Question
  explanation (round 3, answer C).
- **Attempt result.** Every Question in the version counts equally (1/N). Multiple choice uses its
  answer-key score and takes its share with no weighted dimensions; weighted Questions use the
  published weights for their Question score, and each displayed dimension is the equal-weight mean
  across the weighted Questions. MCQ-only has no dimension rows. Rule frozen in the snapshot as
  `equal-question@1`. One computation (`assessment-attempt-result.ts`, #357) owns the score,
  per-question contribution, 0-rule flags, dimension scores/weights, cohort dimension scores and
  Final Score context; the employee report, the preview report and the comparison cohort consume
  that one result, and the report only renders it.
- **Derived, not stored.** The Attempt result and Final Score are computed on read from the
  Attempts/Sessions + pinned snapshot; nothing is written at Submit. Per-Session records stay the
  immutable truth.
- **States in the Assessment report.** `scoring` (any judged Session still scoring; no figures;
  refresh), `completed`, the `zero` flag, and `incomplete` for an in-progress Attempt (offers
  Continue). The report route refuses an undelivered Assessment; it never fabricates a completed
  figure for an unfinished Attempt.
- **Assessment comparison (new term).** Cohort = same Organization + same Assessment + same published
  version; peers = other employees with a submitted Attempt evaluated under the same 0-rule; self
  excluded. Peer average at **≥3**, percentile at **≥20**, honest "not enough completions yet"
  fallback below. Version-scoped; aggregate only, no individual peer data, no small-cell output. The
  glossary's per-Question **Peer comparison** stays in the Session report; this is the
  Assessment-level term and the glossary's "avoid percentile" applies only to the Session report.
- **Learner label.** Five T-002 bands (Novice <40 · Explorer 40–59.9 · Practitioner 60–74.9 ·
  Advanced 75–89.9 · Expert 90–100) from this Attempt's result; shown only when the version has ≥1
  weighted Question (MCQ-only gets a score, no label); no rolling profile in v1; a label can move
  down. Distinct from the retired per-Question Proficiency Bands.
- **Strengths/gaps and coaching.** Mechanical rollup of stored field outcomes through a fixed
  platform mapping onto the six T-002 behaviours; no authored copy; question-specific feedback is
  not in the report.
- **Courses.** The approved ten-course mock catalogue is the Course Library content; the report
  recommends up to three by behaviour and links each to its Course Library row (T-20261214-008).
- **Report surface.** One **Assessment report** per finished Attempt: the main result is that
  Attempt's own result; the context line states the Attempt (N of M, the aggregation) and the Final
  Score with its source; actions are **Back to home**, **Return to Assessments** and **View
  Attempts** (no Retake here — it lives on the Assessments list); no per-Question report for
  examinees. The report adds no per-Question explanation for counted-as-0 Questions.
- **Real in v1:** Attempt lifecycle/states, time limit, per-Session and per-Attempt result, Final
  Score, MCQ key, 0-rule, weights, completion date, learner label, mechanical strengths/gaps,
  catalogue course names, Assessment comparison when the sample threshold is met. **Later:** rolling
  AI-fluency figures across Assessments, calibrated Conversation scoring, personalised coaching.

## 5. Read models / API (additive, minimal)

- **Employee Assessments list** — per delivered Assessment: name/description, state (not started /
  in progress / scoring / completed), Attempts used of max, Final Score with Attempt context,
  Questions done of N, due date (display, muted, overdue "Due 3 days ago"), next action (Start /
  Resume / Retake / View report) and one report href per finished Attempt; a completed Assessment
  expands into its Attempts and its Completed row carries the Final Score, View report and Retake
  (while Attempts remain). Consumed by T-20261214-006.
- **Attempt state** — pinned version, ordered Questions with per-Question state, current Question,
  live Session, deadline/remaining, unanswered count, Submit eligibility. Consumed by the journey.
- **Assessment report** — the T-20261214-002 read model extended to the real derived per-Attempt
  model: score, dimensions, state, composition, assessment comparison, label, gaps, courses,
  counted-as-0, completion date.
- **Employee home** — real outstanding list, Attempts remaining, next-work rule §2, report entry and
  the Course Library link; the four approved static cards stay (no demo label).
- **Admin monitoring** — real `startedCount` (distinct employees with an Attempt or a Session under
  the Assessment); in-progress/submitted Attempt counts; Preview Runs never count.
- **API** — Attempt start/submit/state; existing Session endpoints keep their shape with the
  effective limit derived from the Attempt deadline. No per-Question report route for employees
  (the admin Session report route stays for admin readers).

## 6. Data model and migration

- New: `assessment_attempts` (one row per Attempt; unique employee + assessment + attempt number),
  `sessions.assessment_attempt_id` (nullable), `assessments.time_limit_seconds`,
  `assessments.due_date` (display-only), snapshot fields `timeLimitSeconds`, `dueDate`, `resultRule`.
- Retire Question time-limit authoring; keep the stored value readable for historical Sessions.
- Additive migration; no rewrite of Sessions or snapshots. Old per-Question `attempts` rows stay
  readable as Session records for the admin Session report; no synthetic historical Attempts.
- Seed data is rebuilt/reshaped to Assessment-level Attempts when the model lands.
- Republish never mutates a published version; in-progress Attempts pin theirs.

## 7. Provisioning and delivery

The published Examinee snapshot is resolved at publish from the Employees table by Function and
named Examinees (#336, #334). **Delivery stays snapshot-frozen.** To add a newly-created Employee to
a published Assessment the admin publishes a **new version**; the previous version stays readable
for Attempts already pinned to it. The walkthrough order is: create/enable the account → include in
the Function or named Examinees → publish → invite/set password → log in. Inviting an existing
Employee and recovering/reissuing an invite link are **provisioning work in their own right**: the
Manage Accounts design ticket T-20261214-004 covers only hiding the add-account workflow, so these
are their own implementation slice (slice 6) and issue.

## 8. Admin preview semantics (T-20261214-007)

Preview Runs stay preview-only: they **never** create `assessment_attempts`, Attempts, reports,
monitoring counts, peers or percentiles. An Assessment preview walks the version's Questions in
order, reuses the employee journey shell, shows the Assessment time limit without enforcing the
Attempt clock, and gates on material validity (Ready gates employees only — confirmed round 3).
The preview ends on the Assessment report surface in preview mode, computed in memory (same
aggregation, no writes); the admin Session report remains the per-Question drill-down. Entry is the
Preview action on the Assessments list row and the builder bar; the preview is disclosed by one
persistent word-only shell line and called a **Preview Run**.

## 9. Due date and Course Library

- **Due date (display-only).** `assessments.due_date` (nullable date, builder field + snapshot).
  Shown on the home's outstanding work, the Assessments list and the Attempt context; **not
  enforced** — an employee can still start and submit after it. Shown muted on the outstanding row,
  the list row and the Attempt context; overdue reads **"Due 3 days ago"**; no countdown.
- **Course Library (T-20261214-008).** A simple list of the ten-course catalogue, no per-course
  detail page; rows show **name + level + length + behaviour tag** and are inert (or a library
  anchor) until a catalogue URL exists; the report's recommended courses link to their library rows;
  the employee nav and the home's course actions lead to the page.

## 10. Alternatives rejected

- **Per-Question Attempts / per-Question attempt counting** — rejected by the issuer: Attempts and
  the Attempt Policy are Assessment-level; a finished Session is not an Attempt.
- **Per-Question retries inside an Attempt** — makes the Attempt-level policy ambiguous; retries are
  whole-Assessment Attempts.
- **One aggregated Assessment report across Attempts** — rejected by the issuer (round 2): each
  Attempt has its own report; the Final Score is the Assessment-level aggregate.
- **Fully derived Attempt (no stored row)** — cannot anchor Submit, the Attempt Policy count, the
  one clock or the pinned version.
- **Store an aggregated result row** — duplicates scoring truth; deriving from Sessions + snapshot
  is sufficient.
- **Live Function membership delivery** — breaks the publish freeze; a new version is the event.
- **Preview writes Attempts** — contaminates results, cohorts and monitoring.
- **Due-date enforcement in v1** — display-only keeps the walkthrough clear of overdue rules.
- **Keeping direct delivery first-class** — no Attempt Policy / time limit; retired for new Attempts.
- **A "Best so far" label while Attempts remain** — rejected (round 3, answer B): always **Final Score**
  with the Attempt context beside it.
- **Explaining each counted-as-0 Question in the report** — rejected (round 3, answer C); the Session
  keeps its own state.

## 11. Implementation slices

Ordered; each is a backend issue a backend agent can take once round 3 is confirmed. Consumers:
T-20261214-006 (employee), T-20261214-007 (preview), T-20261214-008 (Course Library).

1. **Read models — Assessments list, Attempt state, Assessment report state, home data.** No schema.
   Acceptance: for seeded Amara, 176 (two Questions) and 177 (one) list with real name, progress and
   state; home outstanding is real; `nextWork` follows §2; the report route returns real state and
   never a completed figure for an unfinished Attempt; undelivered Assessments `notFound`.
2. **Attempt anchor, policy, time limit, due date and snapshot.** Additive schema/migration; builder
   fields + validation; retire Question time-limit authoring; create the Attempt on Start with the
   pinned version, policy snapshot, deadline and due date; enforce `maxAttempts`/Unlimited at
   Attempt start. Acceptance: publish freezes `timeLimitSeconds`, `dueDate`, `resultRule`; old
   snapshots resolve the default; a Session start sets the remaining limit; republish mid-Attempt
   keeps the pinned version; a republish does not reset used Attempts.
3. **Journey progression, Submit and deadline.** First-unfinished-Question rule, one live Session per
   Attempt, idempotent Submit on the last Question, deadline auto-submit, start/finish refusal past
   the deadline, Retake as a new Attempt. Acceptance: Submit transitions only from in_progress;
   repeat Submit is a no-op; one active Session per Attempt; retake starts a new Attempt only while
   the policy allows; an expired live Session becomes a Session record iff it has a Turn, then the
   Attempt auto-submits.
4. **Attempt result, Final Score and the Assessment report.** Per-Session scores → per-Attempt
   result → Final Score across Attempts under the policy; MCQ, 0-rule, weights, derived state,
   completion date, Assessment comparison/label/gaps/courses. Acceptance: the T-002 worked examples
   reproduce (mixed 74.4, zero 49.4, MCQ-only 66.7, weighted-only 78.2); a pending judge yields
   `scoring` then the result; comparison/percentile fall back below threshold; MCQ-only has no
   dimension rows; the Final Score equals the policy aggregation across finished Attempts.
5. **Home data.** Real outstanding, Attempts remaining, next-work, report entry, course link; the
   four static cards stay (no demo label anywhere). Acceptance: completing an Attempt removes it
   from outstanding, shows the report entry, updates the real sections; no client-facing copy says
   demo.
6. **Provisioning and delivery (its own slice; T-20261214-004 is the Manage Accounts UI only).**
   Invite an existing Employee, reissue a link,
   publish a new version to add a newly-created Employee, real `startedCount` and Attempt
   monitoring. Acceptance: an admin can invite an existing Employee; a post-publish Employee is
   delivered only after a new version; `startedCount` excludes Preview Runs and legacy Sessions.
7. **Admin preview (T-20261214-007).** Assessment preview journey, material-valid gate, in-memory
   preview report, zero Attempt/report/monitoring rows.
8. **Course Library and copy pass (T-20261214-008 + T-006).** Static course catalogue list, report
   course links, remove client-facing "demo" wording and update "Assessment result" → "Assessment
   report" copy.

## After the decisions — design variants and later work

All issuer decisions are settled. What remains is design iteration on the ticket board and the
explicitly later work.

**Design variants for the issuer to pick on the tickets (not backend blockers):**

- **T-20261214-006:** Assessments list layout (A flat table / B cards / C grouped — C recommended);
  Attempt start (overview-first vs straight into Question 1); the Assessment bar (A full / B
  compact); after a Question (Next action vs auto-advance); the home state copy and due-date
  placement; the report context line layout.
- **T-20261214-007:** preview entry (A list row + builder recommended; B overview; C publish area);
  preview disclosure (A word-only shell line recommended; B sub-line; C none).
- **T-20261214-008:** Course Library list layout; row density.

**Later / out of scope for the first cut (already agreed as follow-ups):** the Attempts-history page
(T-006 expands Attempts in the Assessments list; no separate page); the admin Session report
refinement (issuer item 4 — separate ticket; T-002 excluded it); the read-only Question/Assessment
viewer (issuer item 5); Insights (removed from the nav in v1); Course Library per-course pages
(none by design); due-date windows/enforcement; rolling AI-fluency figures across Assessments;
calibrated Conversation scoring; personalised coaching; an admin Assessment report (only the
preview report is in scope, T-007).

**Documentation swept with the implementation (#349):** the Assessment-level Attempt model is
recorded in [ADR-0065](../adr/0065-assessment-level-attempt-model.md); `DESIGN.md` (the
Expected-output rule, per-Attempt report copy, Session-report scope), `docs/architecture-session-engine.md`,
`docs/testing.md`, `docs/pipeline-contract.md`, the generated ADR index/`STATUS.md` and the seed
evidence now describe the shipped model.

## Route, read-model and API contract (#338)

The implementation contract every surface ticket codes against — route map, Attempt
identifier, employee API endpoints, error codes, read-model module exports and the
derived-state/score/cohort/Preview-Run semantics — is published in
[assessment-attempt-api-contract.md](assessment-attempt-api-contract.md).
