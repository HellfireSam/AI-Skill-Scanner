# Assessment-level Attempt — route, read-model and API contract

**Status: published by #338 (14 December 2026)** as the contract every employee,
preview, report and verification ticket codes against. It implements the accepted
[Employee Assessment attempt, completion and report](employee-assessment-attempt-and-result.md)
spec; later changes are negotiated with the implementation stream, never assumed.

The shared foundation (`src/lib/assessment-attempt-clock.ts`,
`src/lib/assessment-attempt-result.ts`,
`src/lib/assessment-attempts.ts`, `src/lib/assessment-attempt-reads.ts`,
`src/lib/assessment-attempt-runtime.ts`, `src/lib/assessment-monitoring.ts`,
`src/lib/assessment-delivery.ts`, `src/lib/assessment-repository.ts`,
`src/lib/learner-labels.ts`, `src/lib/classification-taxonomy.ts`,
`src/lib/types.ts`,
`src/lib/attempt-policy.ts`, `src/lib/repository.ts`,
`src/lib/engine/**`, `src/lib/db/schema.ts`) is the seam; surface tickets consume
these exports and do not fork the computation.

## Attempt identity

- An Attempt is identified per employee + Assessment by its **one-based
  `attemptNumber`** (`1`, `2`, …), which counts every stored Attempt (submitted or
  in progress) and therefore never reuses a number.
- The **Attempt Policy** counts **finished (submitted)** Attempts across published
  versions. An in-progress Attempt never consumes an Attempt; a republish does not
  reset used Attempts.
- URLs and APIs carry the Attempt as `?attempt=<attemptNumber>` or
  `/attempts/<attemptNumber>`. A missing Attempt parameter means "the latest
  Attempt" (in-progress first when the journey resolves state; the bare report
  route opens the latest Attempt, including an in-progress/incomplete one).
- A finished Attempt always has its own **Assessment report**; the bare report
  route is `…/result` and the per-Attempt route is `…/result?attempt=N`.

## Route map

| Surface | Route | Notes |
|---|---|---|
| Employee Assessments list | `/employee/assessments` | Rows from `buildEmployeeAssessmentsList`; completed rows expand into their Attempts. Supports `?expanded=<assessmentId>#assessment-<assessmentId>` (the **View Attempts** target). |
| Attempt entry / journey | `/employee/assessments/[assessmentId]` | Overview/Start/Resume/Retake entry; `buildAssessmentAttemptEntry`. Start/Resume/Retake call the Attempt start API, then the journey opens the current Question. |
| Question take route | `/employee/questions/[key]?assessmentId=<assessmentId>&attempt=<attemptNumber>` | Existing Examinee View runners; `attempt` is optional (engine resumes the in-progress Attempt). A bare `/employee/questions/[key]` direct link stays live for legacy direct Sessions and is gated by `getEmployeeQuestionAccess`. |
| Assessment report | `/employee/assessments/[assessmentId]/result` and `…/result?attempt=<attemptNumber>` | One report per Attempt; bare opens the latest Attempt. Data from `buildAssessmentAttemptResultInput` (#344 computes the figures). |
| Course Library | `/employee/course-library#<course-slug>` | #340; report course links target these anchors. |
| Admin Assessment preview | `/admin/assessments/[id]/preview` | #346; Preview Runs never create Attempts or monitoring counts. |
| Employee Question Session report | retired | There is no per-Question report designed for employees; `/sessions/[id]` is admin-only (employee access redirects/refuses per #344). |

**Href builders in `src/lib/assessment-attempts.ts`:** `buildAttemptReportHref`,
`buildViewAttemptsHref`, `buildAttemptEntryHref`, `buildAttemptQuestionHref`. Use
them instead of formatting URLs ad hoc.

## Employee API endpoints (#343 owns the route files)

All endpoints require an authenticated **employee** identity; the Organization and
Employee come from the session, never the request. Errors use the existing engine
error envelope (`{ ok: false, code, error, details? }`).

| Method + path | Purpose | Read/write |
|---|---|---|
| `GET /api/employee/assessments/[assessmentId]/attempts` | Entry state: `{ ok: true, entry }` (`AssessmentAttemptEntry`) for the delivered Assessment. | read |
| `POST /api/employee/assessments/[assessmentId]/attempts` | Start or resume the one in-progress Attempt (Retake is the same call after a completed Attempt while the policy allows). Returns `{ ok: true, attempt, state }`. Body optional `{}`. | write |
| `GET /api/employee/assessments/[assessmentId]/attempts/[attemptNumber]` | `AssessmentAttemptState` for one Attempt: `{ ok: true, state }`. | read |
| `POST /api/employee/assessments/[assessmentId]/attempts/[attemptNumber]/submit` | Explicit Submit (idempotent, server-authoritative, accepted at any stage of an in-progress Attempt) → `{ ok: true, attempt, reportHref }`. | write |
| `POST /api/sessions` (existing) | Existing Session start shape plus optional `attempt` (`attemptNumber`); returns `SessionState` with `assessmentAttemptId`. | write |

Mapping the write wrappers (all in the production adapter
`assessment-attempt-runtime.ts`, which re-exports the Session Engine's
Session-only finaliser `engineSessionFinaliser` and binds it through
`reconcileAttemptClock`):

- `POST …/attempts` → `startOrResumeAssessmentAttemptWithSessions`
- `POST …/attempts/[n]/submit` → `submitAssessmentAttemptWithSessions`
- `GET …/attempts` → `buildAssessmentAttemptEntry`
- `GET …/attempts/[n]` → `buildAssessmentAttemptState`
- `POST /api/sessions` with `assessmentId` → `startSession({ …, assessmentAttemptNumber: attempt })`

### Attempt error codes

| Code | HTTP | When |
|---|---|---|
| `ASSESSMENT_NOT_FOUND` | 404 | Assessment absent from this Organization. |
| `NOT_READY` | 409 | Assessment unpublished, or a new Session's Question is not Ready (the Attempt stays resumable). |
| `FORBIDDEN` | 403 | Assessment not assigned to the employee; Question not in the pinned version; employee not in the Organization. |
| `ATTEMPT_LIMIT_REACHED` | 409 | Start/Retake while the Attempt Policy allows no more finished Attempts (`details.maxAttempts`, `details.attemptsUsed`). |
| `ATTEMPT_NOT_FOUND` | 404 | Attempt absent, or not this employee's, for the Assessment. |
| `ATTEMPT_NOT_ACTIVE` | 409 | Opening a Session inside an already-submitted Attempt. |
| `ATTEMPT_DEADLINE_PASSED` | 409 | Starting a Session, or resolving Start/Resume, after the Attempt deadline: the Attempt auto-submits first (`details.reportHref`). |
| `SESSION_ACTIVE` | 409 | A live Session exists at the Question; resume it instead. |

## Read-model module exports

### `src/lib/assessment-attempt-clock.ts` (the one due predicate and reconciliation, #356)

`isAttemptDue` (in-progress and at/after its deadline),
`hasAttemptDeadlinePassed` (status-independent deadline comparison),
`attemptSecondsRemaining` (floored at zero), and
`reconcileDueAttempts({ organizationId, employeeId?, assessmentId?, attemptIds?, now?, finalizeSession, scorePendingSessions, engineOptions? })`
→ ids of the Attempts auto-submitted. Reconciliation hands every live examinee
Session in scope to the injected `SessionFinaliser` port, then settles each due
Attempt as `submitted` / `time_limit`, then calls the injected
`scorePendingSessions: AttemptScoring` port for every in-scope submitted Attempt
that still has `pending` Session records (deferred scoring, #366); it is
idempotent and catches a finaliser failure so the Attempt still auto-submits. The
finaliser only finalises a Session and never re-enters reconciliation. The
production scoring binding is `engineAttemptScorer` (defined in
`src/lib/engine/attempt-scoring.ts`, re-exported by
`assessment-attempt-runtime.ts`): it turns every `pending` Session record of a
submitted Attempt into `scored` (answer key), `scoring` (judge job enqueued) or
`unscored` (no-rubric Conversation) exactly once. `engineSessionFinaliser` is the
production finaliser binding; `reconcileAttemptClock` is the production-bound
reconcile helper. `settleLiveAttemptSessions({ organizationId, attemptId, now?, finalizeSession, engineOptions? })`
settles every live examinee Session of one Attempt before an explicit Submit marks
it submitted, calling the finaliser with `settle: true` (Turns finish into their
pending Session record; zero Turns abandon) regardless of the Session's own clock.
No other module checks the Attempt deadline or runs an expiry loop; the Session
Engine's public `expireIfDue`/`finishSession` settle the Attempt through the clock
after a Session is finalised.

### `src/lib/assessment-attempt-result.ts` (the one Attempt result computation, #357)

`computeAttemptResult(questions, facts, weights?)` →
`AssessmentAttemptResultModel`: the equal-question@1 `score`, per-question
`questions` contribution model, `zeroFlag` / `zeroQuestionCount` /
`unscoredZeroQuestionCount` and `countedAsZeroQuestionIds` (0-rule), `makeup`
(`answer-key` / `weighted` / `mixed`), `composition`
(`{ total, multipleChoice, ordering, singlePrompt, conversation }`), display
`dimensions` with their whole-percent `weights`, and the cohort `dimensionScores`
(`{ multipleChoice, ordering, output, prompt, token_efficiency }`). The viewed
Attempt's dimensions and every peer's comparison dimensions come from this one
function, so the 0-rule and weighting cannot diverge. An `answer-key` Attempt
(Multiple choice and/or Ordering, with no weighted Question) shows no display
dimension rows; a `mixed` Attempt shows the Multiple choice and/or Ordering rows
alongside the weighted rows; a `weighted` Attempt shows the weighted rows only. `aggregateFinalScore` computes the Final Score and its
`AttemptContext`; `selectAttemptSession` / `isAttemptSessionDone` are the shared
per-Question Session-fact rules. The Attempt core, the employee Assessment report,
the preview report builder and the Assessment comparison cohort all consume this
module; the report renders the canonical result and does not re-derive its score,
zero counts or dimension arithmetic.

### `src/lib/assessment-attempts.ts` (Engine-free domain core)

Lifecycle: `startOrResumeAssessmentAttempt`, `resolveAssessmentAttemptForSession`,
`submitAssessmentAttempt`, `getAssessmentAttemptById`,
`getAssessmentAttemptByNumber`, `listAssessmentAttemptsForEmployee`,
`countFinishedAssessmentAttempts`. The first three take the injected
`finalizeSession` port and the `scorePendingSessions` deferred-scoring port (plus
optional `engineOptions`) and settle a due Attempt through `reconcileDueAttempts`;
production and tests supply the ports through `assessment-attempt-runtime.ts` or
fake ports respectively. Explicit Submit is accepted at any stage (#420): before
marking the Attempt submitted it settles every live examinee Session through
`settleLiveAttemptSessions` (Turns finish into pending records; zero Turns are
abandoned) and counts unanswered Questions 0; it then calls the scoring port after
the Attempt is stored submitted. A repeat Submit calls the scoring port again so
any remaining pending Session records can be retried idempotently.

Derivation: `describeAssessmentDueDate` (`Due 3 days ago` overdue wording); the
Attempt result and Final Score derivation live in
`assessment-attempt-result.ts`.

Assembly: `loadEmployeeAssessments`, `loadAssessmentAttemptState`,
`loadAssessmentAttemptEntry`, `loadAssessmentAttemptResultInput`,
`loadEmployeeHomeData`, plus the four href builders.

### `src/lib/assessment-attempt-reads.ts` (canonical surfaces consume these)

- `buildEmployeeAssessmentsList({ organizationId, employeeId, now?, engineOptions? })`
  → `EmployeeAssessmentRow[]` (list state, Questions done of N, Attempts used of
  max, Final Score + context, Attempts with report hrefs, due date/status/label,
  `canStart` / `canRetake` / `resuming`, entry and View Attempts hrefs).
- `buildAssessmentAttemptEntry({ organizationId, assessmentId, employeeId, now?, engineOptions? })`
  → `AssessmentAttemptEntry | null` (`row`, `state`, `nextAction`, `nextActionHref`).
- `buildAssessmentAttemptState({ organizationId, assessmentId, employeeId, attemptNumber?, now?, engineOptions? })`
  → `AssessmentAttemptState | null` (ordered Questions, per-Question state/availability,
  current Question, live Session, remaining seconds, deadline passed, unanswered,
  Submit eligibility, result state/score, report href, and the `quiz` journey flag —
  true on every Attempt).
- `buildAssessmentAttemptResultInput({ organizationId, assessmentId, employeeId, attemptNumber?, now?, engineOptions? })`
  → `AssessmentAttemptResultInput | null` (everything #344's report computes from:
  pinned snapshot, the canonical `result` (`AssessmentAttemptResultModel`),
  per-Question Session facts, this Attempt's state/completion date, Final Score
  context, same-version peer cohort scores, all Attempt scores, action hrefs). The
  report computation is **derived on read**: nothing is written at Submit.
- `buildEmployeeHomeData({ organizationId, employeeId, now?, engineOptions? })`
  → `EmployeeHomeData` (`outstanding`, `completed`, the one `nextWork` action,
  `courseLibraryHref`). No Retake from the home.
- `getEmployeeQuestionAccess(identity, questionKey)` → `EmployeeQuestionAccess | null`
  (the legacy direct-Question access gate: Question, readiness, legacy per-Question
  Session-record count, remaining attempts, derived per-Question score and live
  Session to resume; null for an unknown or other-Function Question). The
  assessment-delivered take route resolves through `buildEmployeeAttemptTakeView`
  instead.

Every read surface reconciles the Attempt clock **once** with the production
Session-finaliser before reading, then assembles the pure loaders; no caller
remembers to expire anything. `engineOptions` exists only so tests can inject a
clock/stub judge; pages call without it. The parallel delivered-Assessment lookups
were retired in #360; the canonical module above is the one home for employee read
surfaces, including the still-live direct gate.

### `src/lib/assessment-monitoring.ts`

`loadAssessmentMonitoringCounts(organizationId, assessmentIds?)` →
`Map<number, AssessmentMonitoringCounts>` (`startedCount`, `inProgressAttempts`,
`submittedAttempts`, `previewRunCount`). `AssessmentSummary` in the admin
Assessments list carries the same counts. `startedCount` is distinct employees with
an Attempt or an examinee Session under the Assessment; Preview Runs are never
started work and are reported separately.

### Shared types (`src/lib/types.ts`)

`AssessmentAttemptRecord`, `EmployeeAssessmentRow`,
`EmployeeAssessmentAttemptSummary`, `AssessmentFinalScoreContext`,
`AssessmentAttemptState`, `AssessmentAttemptQuestionState`,
`AssessmentAttemptEntry`, `AssessmentAttemptResultInput`,
`AssessmentAttemptResultModel`, `AssessmentAttemptResultDimension`,
`AssessmentAttemptResultComposition`, `AssessmentAttemptMakeup`,
`AssessmentAttemptQuestionResult`, `AssessmentAttemptSessionFact`,
`AssessmentCohortScore`, `EmployeeHomeData`, `AssessmentMonitoringCounts`,
`EmployeeAssessmentState`, `AssessmentAttemptResultState`,
`AssessmentDueDateStatus`.

## Semantics the surfaces rely on

- **One Attempt = one pass (the quiz journey).** Questions open in snapshot order;
  an answered Question reopens with its saved answer — Multiple choice, Ordering
  and Single prompt can be re-answered (a new Session; the latest Session is the
  Question's answer and the earlier Session record stays readable). An Ordering
  Question's answer is the submitted arrangement, stored as an ordered list of item
  ids: an unanswered Ordering Question reopens in its stable scrambled order, an
  answered one reopens in the submitted order, and a pure reorder of the same items
  is a changed answer that is saved again. A finished Conversation reopens
  read-only. A later unanswered Question can be opened (skipping is allowed, #420):
  Next advances when navigation is ready, an empty Multiple choice / untouched
  Ordering / empty Single prompt / zero-Turn Conversation creates no Session
  record and counts 0 at Submit, while a touched Ordering arrangement and a
  Conversation with Turns save. A non-empty Single prompt below 10 characters
  keeps its minimum-length block.
- **One clock.** `deadline_at = started_at + snapshot.timeLimitSeconds`, never paused.
  A Session's `time_limit_seconds` is the remaining Attempt seconds at start, and
  `sessions.assessment_attempt_id` links it to its Attempt. Starting/finishing a
  Session past the deadline is refused/expired server-side.
- **Submit.** Explicit, idempotent, available at any stage of an in-progress
  Attempt while not submitting; a repeat Submit is a no-op. Before the Attempt is
  marked submitted, every live examinee Session in it is settled (with Turns it
  finishes into its pending Session record; with zero Turns it abandons);
  unanswered Questions count 0. An early Submit finishes as
  `submission_reason = employee` and consumes one Attempt under the Attempt
  Policy. At/after the deadline the Attempt completes as `submission_reason =
  time_limit` regardless (unanswered Questions count 0). The header opens one
  confirmation dialog only when unanswered Questions remain (`N Questions are
  unanswered and will count as 0`; Keep working primary, Submit assessment
  secondary); with all Questions answered Submit proceeds directly. Submit
  triggers the idempotent scoring of the Attempt's `pending` Session records: Multiple choice and Ordering are scored synchronously
  against their answer keys (Ordering by exact sequence match — 100 or 0 — with no
  judge); Single prompt and instrumented Conversation enqueue their existing
  per-Question judge jobs (Session record `scoring`, Session `judge_status =
  pending`); a no-rubric Conversation settles `unscored`. A repeat Submit never
  re-scores or re-enqueues a Session that has left `pending`.
- **Question finish in an employee Attempt.** A finished Question records its
  Session record as `pending` with its answer/transcript/deliverable and evidence,
  no `resultJson`, no score columns and no judge job; the finish response carries
  no result and no judge pending. Direct employee Sessions and Admin Preview Runs
  keep scoring at finish.
- **Deadline auto-submit.** Any lazy read or write reconciles the Attempt clock:
  live Sessions are handed to the Session Engine finaliser first (a Session with a
  Turn becomes a pending Session record in an Attempt; a zero-Turn Session is
  abandoned), then the Attempt stores `submitted` / `time_limit`, then the scoring
  port scores every pending Session record once. The Attempt result and Final
  Score are derived on read from the Session records; no aggregated Attempt result
  row is stored.
- **Ready gate inside an Attempt.** A new Session still requires the Question to be
  Ready. If it drops Ready, the journey shows the unavailable plate, the Attempt
  stays resumable and the deadline keeps running; restoring Ready allows
  continuation.
- **Attempt score (`equal-question@1`).** Every Question in the pinned snapshot
  counts equally (1/N). Answer-key Questions (Multiple choice and Ordering) use
  their answer-key score; weighted Questions use their published weights; a
  Question with no scored Session (unanswered, unscored, failed judge or a
  still-`pending` Session record) counts 0 and sets the zero flag; an outcome row
  in `scoring` with a pending judge keeps the Attempt in `scoring` with
  `score: null`. `assessment-attempt-result.ts` computes the score, per-question
  contributions, zero counts, display dimensions/weights and cohort dimension
  scores once; the report, preview and cohort consume that result. Nothing
  per-Question is explained in the report.
- **Composition, makeup and dimensions.** `composition` counts every Question Type
  separately (`multipleChoice`, `ordering`, `singlePrompt`, `conversation`).
  `makeup` is `answer-key` when there is no weighted Question (Multiple choice
  and/or Ordering), `weighted` when there is no answer-key Question, and `mixed`
  when both families are present. The display rows and cohort dimension keys are
  `multiple_choice`, `ordering` and the three weighted dimensions `output`,
  `prompt`, `token_efficiency`; an `answer-key` Attempt has no display rows, while
  every completed Attempt — including an answer-key-only one — gets its learner
  label from its overall score (`labelAvailable` is true); pending and incomplete
  reports show no label.
  An Ordering answer's stored Session record keeps the submitted item order;
  historical records stay readable and no stored score is rewritten. The report
  model's `weightingLine` lists each displayed dimension's whole-percent question
  share (Multiple choice and Ordering before the weighted dimensions), is rendered
  in the Result breakdown card for weighted and mixed Attempts, and is null for an
  answer-key-only Attempt.
- **Final Score.** Always labelled **Final Score** with its Attempt context:
  `finalScore`, `finalScoreContext` (`aggregation`, `attemptsUsed`,
  `scoredAttempts`, `sourceAttemptId`, `sourceAttemptNumber`). Aggregation comes
  from the latest finished Attempt's pinned policy (else the current published
  policy); an in-progress Attempt is ignored and a `scoring` Attempt is counted but
  not scored.
- **Assessment comparison cohort.** `AssessmentAttemptResultInput.cohort` holds
  other employees' **completed submitted** Attempts at the same Assessment and the
  **same pinned version**, self excluded, each scored under the same 0-rule. #344
  applies the thresholds (peer average and percentile at ≥1 peer Attempt, honest zero-peer fallback
  below) and never exposes individual peer data. Preview Runs cannot contribute.
- **Due date.** Display-only (`YYYY-MM-DD`); `describeAssessmentDueDate` yields
  `none` / `upcoming` / `due_today` / `overdue` with the label (`Due 3 days ago`).
  It never blocks Start, Resume, Retake or Submit.
- **States.** Row state: `in_progress` if an Attempt is live, else `scoring` if a
  submitted Attempt still has a pending judge, else `completed` if any Attempt is
  submitted, else `not_started`. `attemptsUsed` counts submitted Attempts only.
- **Preview Runs.** Preview Sessions (`origin = 'preview'`, no employee) never
  create `assessment_attempts`, never enter `startedCount`, `inProgressAttempts`,
  `submittedAttempts`, peers, percentiles or report cohorts, and are counted only
  as `previewRunCount` / the Session register's Preview Runs section.
- **History.** Sessions from before the model stay readable as Session records
  (admin Session report); old per-Question `attempts` rows are not Attempts and are
  never presented as such; old snapshots resolve the 30-minute default, no due date
  and `equal-question@1`.
