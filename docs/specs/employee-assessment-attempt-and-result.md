# Employee Assessment attempt, completion and report

**Status: accepted / implemented · 14 December 2026** (drafted and revised through the issuer's
four grilling rounds; accepted when the issuer confirmed the settled decisions; implemented in
#337–#347). **Revised 16 December 2026 by the employee-walkthrough refinement batch (#365–#369):**
scoring deferred to Submit assessment (#366), four learner labels and three learning categories
(#365), the Dossier C report with Next steps and zero-weight removal (#367), the home v2 pass
(#368) and the multi-Question acceptance journey (#369). **Revised 17 December 2026 by #406/#412:**
employee coaching cards and Key takeaways render code-owned general prompting advice instead of
stored per-Question commentary ([ADR-0075](../adr/0075-general-prompting-advice.md)). The durable decision is
[ADR-0065](../adr/0065-assessment-level-attempt-model.md). The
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
  Attempts, same 0-rule; peer average and percentile from **≥1 peer Attempt**, honest zero-peer fallback only;
  **Learner label** in the four T-005 bands — Foundational [0, 40), Emerging [40, 65), Practicing
  [65, 85), Fluent [85, 100] with the issuer definitions (every completed Attempt, including an
  answer-key-only one; no rolling profile, can move down); strengths/gaps derived per Rubric Field from the
  stored field outcomes (a field short of full marks is a gap, never averaged away; each point renders
  one sentence of code-owned general prompting advice from `src/lib/prompting-advice.ts`, with no
  field name or key, Question detail, stored overview/tip or met / not-met status; no scoring rationale,
  evidence items or per-field scores reach the employee); **Next steps** recommending up to three of
  the ten-course catalogue with the course's learning category and length, linking to the Course
  Library rows (an answer-key-only Attempt always lists the Foundational AI Skills courses; a
  weighted or mixed Attempt recommends from its recorded gaps).
- **Legacy:** direct delivery is retired for new Attempts — only Assessments deliver and are taken;
  legacy Function-bound Questions and their Sessions stay readable in the admin Session report;
  old per-Question `attempts` rows stay as Session records; seeded history is rebuilt as
  Assessment-level Attempts.
- **Admin labels:** Assessments list columns **Assessment · Assessment type · Examinees · Questions ·
  Submission · Status** (#415); Session register **Employee Sessions** and **Preview Runs** with the
  shared toolbar and sorts (#416); Policy monitoring shows **Attempts**; the Session report stays
  per-Question.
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
- **Report actions (answer B):** the report keeps **Back to home** and **Return to Assessments**;
  the earlier **View Attempts** action was retired in favour of the **Attempts** selector, and
  **Retake lives only on the Assessments list** (while Attempts remain). The home's completed row
  shows the Final Score and **View report**.
- **Single-turn Expected output (answer A):** show Expected output in the rail throughout
  single-turn sessions (Single prompt and Multiple choice), as Conversation does; #226 / DESIGN §9
  are superseded and DESIGN is updated with the implementation. No backend change. (Amended by
  #422: an answer-key Question uses the simple single-column card with no rail and no Expected
  output; the weighted Single prompt keeps Expected output in the rail.)
- **Question drops out of Ready mid-Attempt (answer A):** a new Session inside an Attempt still
  requires the Question to be Ready; if it drops Ready the employee cannot open it, the Attempt
  stays resumable and the deadline still runs (auto-submit counts unstarted Questions 0); the admin
  restores Ready to unblock.
- **Truncated item "7"/"11":** dropped by the issuer.

**Round 5 (2026-12-16) — deferred scoring (ticket #366)**

- **The employee Assessment Attempt is the only scoring unit the employee can see.** Finishing a
  Question inside an employee Attempt records the Session's answer/transcript/deliverable and
  evidence but calculates **no score**, stores **no answer-key result** and enqueues **no judge
  job**; the Session record is created as `pending` and the Session shows only the Question-finished
  handoff (**Next question**, or **Submit assessment** on the last Question). **Stay on this
  question** shows no score, answer key, feedback, judge-progress view or result panel.
- **Scoring happens once at Submit assessment or the deadline auto-submit.** Every Question in the
  Attempt is scored together: Multiple choice synchronously against its answer key; Single prompt
  and instrumented Conversation enqueue their existing per-Question judge jobs. A repeat Submit is
  idempotent (no re-score, no duplicate job), and a read reconciles any still-pending Session
  records for a submitted Attempt. The **Assessment report** opens in its scoring state with no
  figures while judged Questions are pending, and moves to completed when the results land; an
  unanswered, unscored, failed or still-pending Question counts **0** under the 0-rule.
- **Legacy direct delivery and Admin Preview Runs are unchanged.** A direct employee
  Question-take Session still scores at finish for the admin Session report, but the employee
  never sees an immediate per-Question result or Session-report link; Admin Preview Runs keep their
  preview scoring and report behaviour. Retake, the Attempt Policy, the one clock, Exit/Resume and
  the final Assessment report surface are unchanged.
- **Supervision of scoring.** The Attempt clock/runtime owns a scoring port
  (`scorePendingSessions` / `engineAttemptScorer`): explicit Submit, the Engine's auto-submit and
  read reconciliation all call the same idempotent pending-Session scorer. The Session record
  status adds `pending`; at scoring it moves to `scored` (answer key), `scoring` (judge job
  enqueued) or `unscored` (no-rubric Conversation); the Event log records `scoring_requested` and
  `session_scored` so projections rebuild identically. Per-Question judge application and the
  Attempt result computation are otherwise unchanged; the Attempt result and Final Score remain
  derived on read.

**Round 6 (2026-12-16) — MCQ quiz navigation (tickets #372/#373)**

- **An answer-key-only Attempt runs as a quiz.** When every Question in the pinned version is Multiple
  choice, the Attempt band offers **Previous** and **Next** arrows either side of the Question
  position, and the header's primary action is **Submit assessment** (the whole Attempt). There is
  no per-Question **Submit & evaluate** and no Question-finished handoff overlay on this journey.
- **Answers are saved as the employee moves.** Selecting an option and moving with an arrow (or
  submitting) records the answer as a finished `pending` Session — still no score, answer key,
  judge job or report. Moving to a later unanswered Question still follows snapshot order; Next is
  inert until the current Question has an answer. **Submit assessment** is the only scoring
  submission and is enabled once every Question has an answer; an early Submit is still refused
  with `ATTEMPT_INCOMPLETE` and names the unanswered Questions.
- **Answered Questions reopen.** Previous/Next reopen any answered Question with its saved answer
  selected; changing it records a new Session for the Question, and the latest Session is the
  Question's answer (the earlier Session record stays readable). The deadline auto-submit scores
  the latest saved answers and counts unanswered Questions 0.
- **Non-MCQ Attempts are unchanged.** Single prompt, Conversation and mixed Attempts keep the
  ordered journey, the per-Question finish and the Question-finished handoff. The one Submit
  assessment, the Attempt clock and deferred scoring rules are unchanged for every Attempt.

**Round 7 (2026-12-16) — the quiz journey across every Attempt (tickets #376/#377/#378)**

This supersedes round 6's Multiple choice-only scope: **every Attempt** now runs the quiz journey.

- **Every Attempt shows the arrows and one Submit assessment.** The Attempt band carries
  **Previous** and **Next** arrows either side of the Question position and the header's primary
  action is **Submit assessment** (the whole Attempt). There is no per-Question **Submit &
  evaluate**, no **Submit conversation** and no Question-finished handoff overlay in any Attempt.
- **Answers are saved as the employee moves.** Moving with an arrow (or submitting the whole
  Assessment) records the answer as a finished `pending` Session: Multiple choice selection, the
  Single prompt run and its Agent evidence, or the finished Conversation (its Submission composed
  from the Active Path). No judge job, score, answer key, feedback or report runs before **Submit
  assessment**. A Conversation with no Turn is not a saved answer.
- **Answered Questions reopen.** Previous/Next reopen any answered Question with its saved answer:
  a Multiple choice selection or Single prompt prefilled and editable/re-answerable (the latest
  Session is the answer, the earlier Session record stays readable); a finished Conversation
  reopens read-only with its transcript. The snapshot order still gates a later unanswered
  Question, and Next is inert until the current Question has an answer.
- **Submit assessment is the only scoring submission.** It is enabled once every Question has an
  answer, persists the current answer first, and submits the Attempt once; an early Submit is
  refused with `ATTEMPT_INCOMPLETE` naming the unanswered Questions. The deadline auto-submit
  scores the latest saved answers and counts unanswered Questions 0. Judging starts only at
  Submit (or the deadline): Multiple choice synchronously, Single prompt and Conversation through
  their per-Question judge jobs; the Assessment report opens in its scoring or completed state.
- **Unchanged:** the Attempt clock, Exit/resume, multi-select, the Attempt Policy, the report,
  the legacy direct take route and Admin Preview Runs (which keep their per-Question finish,
  Submit & evaluate / Submit conversation and, for a direct Session, no immediate result).

**Round 8 (2026-12-17) — skip Questions and submit at any stage (ticket #420; ADR-0083)**

This supersedes round 6/7's completion and order clauses and the earlier "Submit only once every
Question has a finished Session" rule.

- **Next always advances when navigation is ready.** In the quiz journey **Next** advances while
  not starting, streaming or busy. Advancing with no answer is a *skip*: no Session record is
  created, the Question stays unanswered, and it counts **0** at Submit under the existing 0-rule.
  There is no skipped state, schema or Session status.
- **What skips and what saves.** An empty Multiple choice, an untouched Ordering scramble, an empty
  Single prompt and a zero-Turn Conversation skip. A non-empty Single prompt below its 10-character
  minimum keeps the existing block. A Conversation with at least one Turn is finished/saved as
  today; a touched Ordering arrangement is saved as an answer.
- **Submit is always available in an in-progress Attempt** while not submitting. The server no
  longer refuses `ATTEMPT_INCOMPLETE` for missing Sessions; `submitEligible` is "in progress,
  before the deadline, with Questions" and unanswered Questions count 0.
- **Submit saves the current answer first.** On the server, before marking the Attempt submitted,
  every live examinee Session in that Attempt is settled: with Turns it finishes (creating its
  pending Session record); with zero Turns it is abandoned. The existing deferred scoring then
  runs once. An early Submit finishes the Attempt as `employee` and consumes one under the Attempt
  Policy; the deadline auto-submit is unchanged.
- **One confirmation only when unanswered Questions remain.** Submit opens one confirmation dialog
  (`N Questions are unanswered and will count as 0`; **Keep working** primary, **Submit
  assessment** secondary). With every Question answered Submit proceeds directly.
- **Ordering and reopening.** Because a skipped Question stays openable later, the snapshot-order
  gate on a later unanswered Question is removed (no `QUESTION_OUT_OF_ORDER` refusal on the quiz
  journey); an unanswered Question can be skipped and reopened, and the Attempt entry/journey
  routing that opens the last Question when all are done is unchanged. Historical Attempts keep
  reading, and **Answer every question to submit** is removed from the copy (#420; the copy ticket
  records it as already handled).

**Round 9 (2026-12-17) — cleaned session chrome and Question-type markers (ticket #423)**

This supersedes the earlier session-chrome descriptions above where they name the Assessment or the
Attempt position.

- **Removed from every session surface** (employee Attempt, admin Preview, direct Session): the
  `Multiple choice · single-select` / `Multiple choice · multi-select` type-marker variants,
  `Single-select`, `Your selection`, the save-on-navigate and judging helper sentences, the
  `Assessment` label and Assessment name in the Attempt/preview band, `Attempt N` from the band,
  Exit confirmation and handoff dialogs, and Ordering's `Your order` heading and save helper.
  `Answer every question to submit` stays absent from #420.
- **Kept:** the Question position (`Question X of Y`), **Previous**/**Next** arrows, **Exit
  assessment**, the one **Time remaining** clock, **Submit assessment**, transient saving/error
  feedback, the Exit dialog's Question-position fact, and Conversation's `Conversation · <model>`
  sub-line.
- **Question-type markers** are the Question Type label only everywhere (admin and session):
  `Multiple choice`, `Ordering`, `Single prompt`, `Conversation`; `single-select` / `multi-select`
  stop being type metadata, and every single-turn Question drops its header sub-line.
- **Attempt context stays** on the Assessment report, the Assessments list and the Session report;
  reports and lists keep `Attempt N`.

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
- **One Attempt = one pass.** The Questions run in snapshot order; there are no per-Question
  retries inside an Attempt (a retry is a new Attempt). On the quiz journey an answered Question
  reopens: a Multiple choice or Single prompt answer can be changed (the latest Session is its
  answer and earlier Session records stay readable); a finished Conversation reopens read-only
  (rounds 6–7).
- **Completion.** Explicit **Submit assessment** (idempotent, server-authoritative) is the
  completion event, offered in the header of every in-progress Attempt at any stage and enabled
  while not submitting. Submit saves the current answer first, settles every live examinee Session
  (Turns finish into their pending Session record; zero Turns are abandoned), then marks the
  Attempt submitted; unanswered Questions count 0 under the 0-rule. With every Question answered
  Submit proceeds directly; when unanswered Questions remain one confirmation dialog appears
  (`N Questions are unanswered and will count as 0`; **Keep working** primary, **Submit
  assessment** secondary). An early Submit finishes the Attempt as `employee` and consumes one
  under the Attempt Policy. On the deadline the Attempt auto-submits as `time_limit`. No abandon
  action.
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
  rule is superseded. (Amended by #422: the answer-key Multiple choice and Ordering surfaces are
  the simple single-column card with no rail and no Expected output.)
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
  finished Session; a finished Session never becomes next-work; after all Questions, the entry
  opens the last Question. The Previous/Next arrows traverse every Question on every Attempt; a
  Question may be skipped (Next with no answer leaves no Session record and the Question
  unanswered, counting 0 at Submit) and a later unanswered Question can be opened later. There is
  no skipped state or schema; the entry/journey routing that opens the last Question when all are
  done is unchanged.
- **`nextWork`** in `employee-home.ts`: (1) a live Session to resume; (2) the first unfinished
  Question of the in-progress Attempt; (3) the first Question of a not-started delivered Assessment;
  (4) the report entry for a completed Assessment (or Retake if Attempts remain) — resolved with the
  round-3 Final Score/attempts decision; (5) legacy fallback.
- **Deferred scoring.** For an employee Attempt, a finished Question records a `pending` Session
  record (answer/transcript/deliverable + evidence) with no score and no judge job; the Attempt's
  Questions are scored exactly once at **Submit assessment** or the deadline auto-submit through the
  shared scoring port: Multiple choice synchronously, weighted Questions through their per-Question
  judge jobs. Direct employee Sessions and Admin Preview Runs keep scoring at finish. Judging stays
  per Question Session (no Assessment-level judge runs); the Attempt moves to `scoring` while any
  judged Question is pending, and a still-pending/unscored/failed Question counts 0 under the
  0-rule. A repeat Submit and a read reconciliation are idempotent.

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
  evidence (shipped scoring unchanged; in an employee Attempt the scoring outcome is calculated at
  Submit assessment / deadline auto-submit, see §2). A Question with no scored Session (unanswered,
  failed judge, unscored Conversation or a still-pending score) counts as **0** in the Attempt result;
  its Session still reads **Pending scoring** (before Submit) / **No score** / **Assessment failed** /
  **Scoring in progress**; the report counts it 0 without a per-Question explanation (round 3, answer C).
- **Attempt result.** Every Question in the version counts equally (1/N). Answer-key Questions
  (Multiple choice and Ordering) use their answer-key score and take their share with no weighted
  dimensions; Ordering is counted separately from Multiple choice in the composition and shows its
  own row in a mixed Attempt. Weighted Questions use the published weights for their Question score,
  and each displayed dimension is the equal-weight mean across the weighted Questions. An
  answer-key-only Attempt (Multiple choice and/or Ordering) has no dimension rows. Rule frozen in the
  snapshot as `equal-question@1`. One computation (`assessment-attempt-result.ts`, #357) owns the score,
  per-question contribution, 0-rule flags, dimension scores/weights, cohort dimension scores and
  Final Score context; the employee report, the preview report and the comparison cohort consume
  that one result, and the report only renders it.
- **Derived, not stored.** The Attempt result and Final Score are computed on read from the
  Attempts/Sessions + pinned snapshot; no aggregated Attempt result is stored. At Submit (or the
  deadline auto-submit) the per-Question Session scoring outcome is written once: Multiple choice
  and Ordering become `scored`; weighted Questions become `scoring` and their judge jobs are enqueued, then
  their results land on the Session record; a no-rubric Conversation becomes `unscored`. Per-Session
  records stay the immutable scoring truth, and the Attempt result is derived from them.
- **States in the Assessment report.** `scoring` (any judged Session has `scoring` + a pending
  judge; no figures; refresh), `completed`, the `zero` flag, and `incomplete` for an in-progress
  Attempt (offers Continue). An unanswered, unscored, failed or still-pending Question counts 0
  under the 0-rule once the Attempt is submitted, and a pending Question does not hold the report
  in `scoring`. The report route refuses an undelivered Assessment; it never fabricates a completed
  figure for an unfinished Attempt.
- **Assessment comparison (new term).** Cohort = same Organization + same Assessment + same published
  version; peers = other employees with a submitted Attempt evaluated under the same 0-rule; self
  excluded. Peer average and percentile from **≥1 peer Attempt**, honest "No peer attempts yet."
  fallback only at zero peers. Version-scoped; aggregate only, no individual peer data, no small-cell output. The
  glossary's per-Question **Peer comparison** stays in the Session report; this is the
  Assessment-level term and the glossary's "avoid percentile" applies only to the Session report.
- **Learner label.** Four T-005 bands — **Foundational** [0, 40), **Emerging** [40, 65),
  **Practicing** [65, 85), **Fluent** [85, 100] — with the issuer definitions (Foundational: knows
  basic AI concepts, experiments with AI tools and understands AI outputs need checking; Emerging:
  crafts clear, context-based prompts, knows AI's limits, and reviews AI outputs critically;
  Practicing: plans and evaluates AI outputs carefully, designs safe and reusable AI prompts, and
  builds simple workflows incorporating human oversight; Fluent: leads responsible AI projects with
  strong governance, data and access controls, and continually monitors AI performance), from this
  Attempt's result; shown for every completed Attempt, including an answer-key-only Attempt
  (Multiple choice-only, Ordering-only or mixed), while pending and incomplete states show none; no
  rolling profile in v1; a label can move down. The
  same four bands are the employee home's ladder and the Admin Organisation overview's static level
  bands. Distinct from the retired per-Question Proficiency Bands.
- **Strengths/gaps and coaching.** Derived per **Rubric Field** from the stored field outcomes
  (`fieldResults` / `promptFieldResults`): every elicited field **short of full marks** (the same
  deterministic full-marks rule the assessor uses) is a gap eligible for **What to work on**;
  **What you did well** contains only fields met in full. Each coaching card renders at most the
  three highest-priority advice items (best strengths, worst gaps); the model keeps every advice
  item and every recorded gap's contributing behaviours for **Next steps** and feedback coverage.
  A behaviour mean or the old 75 threshold no longer selects feedback, so one missed field cannot be
  averaged away by other fields or Questions. Each item renders one sentence of code-owned general
  prompting advice from `src/lib/prompting-advice.ts`: every seeded-bank field key has an explicit
  strength/improvement pair, a custom or unclassified field resolves through
  `resolveFieldBehaviour` to a behaviour-level pair, and a safe general fallback remains when no
  behaviour resolves. Repeated occurrences of one field across Questions and different fields that
  resolve to the same advice group into one item; strengths order best-first and gaps worst-first.
  The cards show no Rubric Field label or key, no Question number, title or content, no stored
  overview or prompting-tip line and no met / not-met status; missing stored commentary is not a
  caveat because the advice comes from the scored field outcomes. **Token Efficiency** remains a
  dimension-level point under its existing threshold and behaviour with its own one-sentence advice
  pair. Next steps still uses every recorded gap's behaviour, including when fields sharing one
  advice map to different behaviours.
- **Employee feedback is feedback-only.** The assessor’s `criteria` (scoring rationale), evidence
  items, quotes, per-field scores, stored overview/tip and instructions stay in the admin **Session
  report**; they are never shown in the employee Assessment report. The employee report shows the
  general prompting advice sentences only.
- **Feedback coverage.** The report model exposes the coverage facts (scored, unscored, failed and
  unanswered Questions; fields with/without outcomes, not elicited, with/without commentary and
  unclassified) and turns them into employee-safe notes and empty states in plain feedback language
  (no Rubric Field, Question detail or met / not-met wording): “no strength/gap” is distinguished
  from “coverage incomplete / no feedback computed”, and counted-as-zero Questions keep the honest
  feedback-basis note. Missing stored commentary is no longer a coverage caveat: an Attempt with
  scored field outcomes produces advice even when it stores no commentary, while a weighted or mixed
  field-outcome-free Attempt keeps its honest empty state. A completed answer-key-only Attempt uses
  its own one-card layout and shows no coverage, empty-feedback, Next steps fallback or
  no-info notes. Detailed coverage facts stay available
  to tests and the admin preview, not as scoring detail on the employee surface: the employee
  page's client payload carries only the rendered advice wording (each point is `{ text }`, with no
  coverage counts, field keys or behaviour tags).
- **Deliverable Behaviour tag.** Each Deliverable Rubric Field may carry an authored **Behaviour**
  tag in the Scoring view: one of the six T-002 behaviours or the explicit **Unclassified** value.
  The tag is validated, versioned in the configuration and therefore frozen with the immutable
  Question configuration version that a published Assessment's Question runs under; it round-trips
  through configuration export/import and is shown in the admin read view. Untagged
  historical fields fall back to the explicit field-key mapping; the mapping guard covers every
  authored field key in the bank. The tag classifies a shortfall for Next steps and supplies the
  behaviour-level general-advice fallback for a custom or unclassified field key; it does not change
  scoring or employee visibility.
- **Report granularity (retired).** The Assessment has one fixed report granularity. The stored
  `reportGranularity` column and the value on historical published snapshots are inert: no admin
  surface authors it, no API or import/export path requires it and no report reads it
  (T-20261214-003). Historical rows and snapshots are left unchanged; no data migration is
  required. An older payload or file that still carries the field is tolerated.
- **Courses.** The approved ten-course catalogue (`src/lib/classification-taxonomy.ts`) is the one source
  for the Course Library, the home's assessment journey and the report's **Next steps**; it is grouped
  under the three learning categories — **Foundational AI Skills** (3), **Using AI Skills** (5) and
  **Building AI Skills** (2). The report's Next steps lists up to three recommended courses with the
  course's category and length, linking each to its Course Library row (T-20261214-008). A weighted
  or mixed Attempt recommends from its recorded gaps; a below-full answer-key Question in a mixed
  Attempt offers the answer-key concept course only while the answer-key dimension is active. An
  answer-key-only Attempt always lists the three **Foundational AI Skills** courses (the catalogue's
  first category), regardless of score, and never the answer-key concept course. Any dimension with
  weight 0 is removed entirely from the report — no Result breakdown row, no related gap and no
  related course; weights total 100 with at least one non-zero dimension.
- **Report surface.** One **Assessment report** per finished Attempt. A weighted or mixed Attempt
  uses the **Dossier C** layout: a left rail with the score ring, Assessment comparison and the
  four-band learner label with definitions; a right column with **Next steps**, **Result breakdown**
  and two-up **What you did well** / **What to work on**. A completed answer-key-only Attempt
  (Multiple choice and/or Ordering, no weighted Question) uses the one-card answer-key layout
  (T-20261216-001, option G): the score wheel with **Overall score**, the Assessment comparison below
  it, the learner label with all four definitions, and **Next steps** with the three Foundational AI
  Skills courses; no dimension rows, feedback cards, zero note, Next steps fallback
  or no-info notes. Both layouts carry
  the **Attempts** selector and Final Score context and the actions **Back to home** and **Return to
  Assessments** (no Retake here — it lives on the Assessments list); no per-Question report for
  examinees and no employee-facing evidence disclosure — the feedback text only. The report adds no
  per-Question explanation for counted-as-0 Questions. The employee report and the preview report
  render the same shared Report body.
- **Real in v1:** Attempt lifecycle/states, time limit, per-Session and per-Attempt result, Final
  Score, MCQ key, 0-rule, weights, completion date, learner label, general prompting advice for
  strengths and gaps from the scored field outcomes, feedback-coverage notes, catalogue course
  names, Assessment comparison when the sample threshold is met. **Later:** rolling AI-fluency
  figures across Assessments, calibrated Conversation scoring, personalised coaching.

## 5. Read models / API (additive, minimal)

- **Employee Assessments list** — per delivered Assessment: name/description, state (not started /
  in progress / scoring / completed), Attempts used of max, Final Score with Attempt context,
  Questions done of N, due date (display, muted, overdue "Due 3 days ago"), next action (Start /
  Resume / Retake / View report) and one report href per finished Attempt; a completed Assessment
  expands into its Attempts and its Completed row carries the Final Score, View report and Retake
  (while Attempts remain). Consumed by T-20261214-006.
- **Attempt state** — pinned version, ordered Questions with per-Question state, current Question,
  live Session, deadline/remaining, unanswered count, Submit eligibility (`submitEligible` is in
  progress, before the deadline, with Questions). Consumed by the journey.
- **Assessment report** — the T-20261214-002 read model extended to the real derived per-Attempt
  model: score, dimensions, state, composition, assessment comparison, label, general prompting
  advice items (strengths/gaps with one sentence each, no field or Question wording), feedback
  coverage facts and notes, courses, counted-as-0, completion date.
- **Employee home** — real outstanding list, Attempts remaining, next-work rule §2, report entry and
  the Course Library link; real analytics (AI fluency, Assessment journey, score breakdown) with only
  the course counters static, and Key takeaways rendering general prompting advice from scored field
  outcomes.
- **Admin monitoring** — real `startedCount` (distinct employees with an Attempt or a Session under
  the Assessment); in-progress/submitted Attempt counts; Preview Runs never count.
- **API** — Attempt start/submit/state; existing Session endpoints keep their shape with the
  effective limit derived from the Attempt deadline. Explicit Submit (and the deadline auto-submit
  through reconciliation) triggers the idempotent scoring of the Attempt's pending Session records;
  the Session finish response for an employee Attempt carries no result and no judge pending. No
  per-Question report route for employees (the admin Session report route stays for admin readers).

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
Manage Accounts design ticket T-20261214-004 covers the directory-led page, the **New account**
right-hand add-account drawer and the Directory filters, not the provisioning backend, so these are
their own implementation slice (slice 6) and issue.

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
6. **Provisioning and delivery (its own slice; T-20261214-004 is the Manage Accounts UI only:
   directory-led page, New account drawer and Directory filters).**
   Invite an existing Employee, reissue a link,
   publish a new version to add a newly-created Employee, real `startedCount` and Attempt
   monitoring. Acceptance: an admin can invite an existing Employee; a post-publish Employee is
   delivered only after a new version; `startedCount` excludes Preview Runs and legacy Sessions.
7. **Admin preview (T-20261214-007).** Assessment preview journey, material-valid gate, in-memory
   preview report, zero Attempt/report/monitoring rows.
8. **Course Library and copy pass (T-20261214-008 + T-006).** Static course catalogue list, report
   course links, remove client-facing "demo" wording and update "Assessment result" → "Assessment
   report" copy.
9. **Employee walkthrough refinement batch (#365–#369, 16 December 2026).** Four learner labels and
   three learning categories across the home, report, admin static bands and Course Library (#365);
   deferred scoring at Submit with the Session record's `pending` status and the shared scoring port
   (#366); the Dossier C report with Next steps and zero-weight removal (#367); the home v2
   four-band ladder, journey categories and live navigation (#368); and the multi-Question
   acceptance browser journey with the repaired pilot spec (#369).
10. **Answer-key-only report format (T-20261216-001, 17 December 2026).** Multiple choice and
   Ordering share one answer-key report layout (approved option G): one card, the score wheel with
   **Overall score** and the **Assessment comparison** below it, the learner label with all four
   issuer definitions, and **Next steps** with the three **Foundational AI Skills** courses; no
   dimension rows, feedback cards, zero note, Next steps fallback or no-info notes. Every
   completed Attempt shows its
   learner label, including answer-key-only and Ordering Attempts; answer-key-only Next steps never
   offer the answer-key concept course, while weighted/mixed Attempts keep Dossier C. Implemented in
   the shared Report body and report model.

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
