# ADR-0065: The Assessment-level Attempt model

**Status:** accepted (14 December 2026; employee walkthrough implementation #337–#347; amended
16 December 2026 by the employee-walkthrough refinement batch #365–#369: deferred scoring at
Submit, four learner labels, three learning categories and the Dossier C report; amended again
16 December 2026 by the MCQ quiz navigation #372/#373 and extended the same day by the
all-assessment quiz journey #376/#377/#378: Previous/Next arrows and one Submit assessment for
every Attempt; amended 17 December 2026 by [ADR-0079](0079-answer-key-only-assessment-report.md):
a completed answer-key-only Attempt uses the one-card answer-key report and shows its learner
label; amended 17 December 2026 by
[ADR-0083](0083-skip-questions-and-submit-at-any-stage.md): skip Questions and submit at any
stage). Spec:
[Employee Assessment attempt, completion and report](../specs/employee-assessment-attempt-and-result.md)
(accepted 14 December 2026; revised 16 December 2026); published contract:
[Assessment-level Attempt — route, read-model and API contract](../specs/assessment-attempt-api-contract.md).
Supersedes the per-Question attempt parts of [ADR-0017](0017-attempt-policy.md) and
[ADR-0023](0023-attempt-policy-snapshots-and-final-score.md); amends
[ADR-0059](0059-assessment-container-owned-scoring.md) (the required time limit moves from the
Question to the Assessment) and [ADR-0062](0062-published-assessment-delivery.md) (delivered work
runs inside an Assessment-level Attempt). Amended by [ADR-0070](0070-strict-question-ownership-assessment-authoring-and-question-log-retirement.md) (clean reseed: no direct Sessions).

## Context

The Assessment container (ADR-0059, ADR-0062) froze weights and an Attempt Policy per published
version, but the Attempt itself was still the per-Question Session record in `attempts`: one
finished Session was an Attempt, the policy counted per Question, and the time limit was authored
on the Question. That contradicts the employee journey the issuer settled in four grilling rounds
on 14 December 2026: an employee takes a whole **Assessment** as one pass, with one Attempt Policy,
one clock and one report.

The settled decisions (see the accepted spec) define the employee-facing product: start an
Assessment, work through its Questions in order,
submit once, and read one **Assessment report** for each finished Attempt. They also remove the
last per-Question authoring surface (the time limit) and rebuild the seed history as
Assessment-level Attempts.

## Decision

1. **Attempt = one pass through the Assessment.** An **Attempt** is one employee's journey
   through an **Assessment**, from starting it to submitting it or its single time limit ending
   it. Its Questions are the **Sessions** taken inside it, in snapshot order, each Question once:
   one live Session at a time, and no per-Question retries inside an Attempt — a retry is a new
   Attempt. A finished Session of one Question is a Session record, never an Attempt of its own.
   An Attempt stores `assessment_attempts` (`organization_id`, `assessment_id`,
   `assessment_version_id`, `employee_id`, `attempt_number`, `status: in_progress | submitted`,
   `started_at`, `deadline_at`, `submitted_at`, `submission_reason: employee | time_limit`, and
   the pinned policy), and its Sessions link it through `sessions.assessment_attempt_id`.
2. **One in-progress Attempt; the policy counts finished Attempts across versions.** Exactly one
   in-progress Attempt may exist per employee per Assessment. The Attempt Policy lives on the
   Assessment and its published version, not on a Question: `maxAttempts` (default 1),
   `unlimitedAttempts` and `attemptAggregation` (`first | latest | highest | average`). It counts
   **finished (submitted) Attempts per employee per Assessment across published versions**; a
   republish does not reset used Attempts, and an in-progress Attempt never consumes one. The
   in-progress Attempt stays pinned to the version and policy it started under; the next Attempt
   uses the latest published version. Submit is explicit, idempotent and server-authoritative,
   offered on the last Question once every Question has a finished Session; the deadline
   auto-submits, unanswered Questions count 0, and there is no abandon action.
3. **One required Assessment time limit and one clock.** `assessments.time_limit_seconds` is
   required on authoring and frozen in the published snapshot (`timeLimitSeconds`): default
   **1800 s**, range **300–10800 s**, no "No limit". Question time-limit authoring is retired —
   the Questions column and historical snapshots stay readable and no data is rewritten. Each
   Attempt has one clock: `deadline_at = started_at + snapshot.timeLimitSeconds`, starting at
   Start (or opening Question 1 when the journey goes straight in) and never paused; leaving and
   resuming keep the deadline, and expiry auto-submits the Attempt. Each Question Session's
   `time_limit_seconds` is the **remaining Attempt seconds** at its start; starting or finishing
   a Session past the deadline is refused server-side, and the client countdown is display only.
4. **Due date is display-only.** `assessments.due_date` (nullable `YYYY-MM-DD`, frozen in the
   snapshot as `dueDate`) is shown muted on the home's Outstanding work, the Assessments list and
   the Attempt context; overdue reads **"Due 3 days ago"**, there is no countdown, and it never
   blocks Start, Resume, Retake or Submit.
5. **Derived per-Attempt result and Assessment report.** Each finished Attempt has its own
   **Assessment report**, derived on read from that Attempt's Sessions and pinned snapshot under
   the frozen rule **`equal-question@1`**: every Question in the published version counts equally
   (1/N), Multiple choice takes its answer-key share with no weighted dimensions, weighted
   Questions use their published weights, and each displayed dimension is the equal-weight mean
   across weighted Questions. A Question with no scored Session (unanswered, unscored, failed
   judge, or still pending) counts **0** in the Attempt result under the 0-rule while its Session
   keeps its own state (**No score** / **Assessment failed** / **Scoring in progress**); the report
   adds no per-Question explanation and exposes no per-Question detail to examinees. The report
   carries the Attempt's own score, the four-band **Learner label** — Foundational [0, 40),
   Emerging [40, 65), Practicing [65, 85), Fluent [85, 100] with the T-005 definitions — on every
   completed Attempt, mechanical strengths/gaps over the six behaviours, **Next steps** (up to
   three catalogue courses with category and length, linked to Course Library rows; an
   answer-key-only Attempt lists the three Foundational AI Skills courses; any zero-weight
   dimension is removed from the report along with its gap and course), and the **Assessment
   comparison** against other employees' submitted Attempts at the same Assessment and published
   version (peer average and percentile at ≥1 peer Attempt, honest
   fallback below; aggregate only, self excluded, Preview Runs never contribute). At Submit (or
   the deadline auto-submit) each Question's Session scoring outcome is written once (Multiple
   choice scored; weighted Questions become `scoring` with their judge job enqueued; a no-rubric
   Conversation is `unscored`); the Attempt result and Final Score themselves are derived on read
   and no aggregated result row is stored. Per-Session records stay the scoring truth.
6. **Final Score is always labelled with Attempt context.** The **Final Score** aggregates the
   employee's finished Attempts under the policy (`first | latest | highest | average`) and is
   always called **Final Score** with the Attempt context beside it (for example "Attempt 2 of 2 ·
   highest counts · Final Score 78 (from Attempt 2)"). It may change on a retake and appears on
   the Assessments list, the home's completed row and each report's context line. The report
   offers **Back to home** and **Return to Assessments**, and its **Attempts** selector opens the
   other finished Attempts' reports; **Retake** lives only on the Assessments list while Attempts
   remain, never on the report.
7. **The Session report is an admin-only per-Question surface.** A stored Session keeps its own
   Dimension Scores, Weighted Total, Submission and evidence and is read through the per-Question
   **Session report**. It is not an examinee report: there is no per-Question report designed for
   employees, and an employee visiting the Session report route is redirected to the Assessment
   report for its Attempt (or refused for a legacy direct Session). The per-Question `attempts`
   rows stay as Session records; they are never presented as Attempts.
8. **Preview Runs: material-valid gate, no writes.** An admin's Assessment preview walks the
   version's Questions in order through the same Examinee View runners, shows the Assessment time
   limit without enforcing the Attempt clock, and gates on **material validity** — Ready gates
   employees only. It discloses itself with one persistent word-only shell line and is called a
   **Preview Run**; it ends on the **Assessment report in preview mode**, computed in memory from
   the Preview Sessions. Preview Runs never create `assessment_attempts`, reports, monitoring
   counts, peers or percentiles, and they are reported separately as Preview Runs (never
   Employee Sessions) in the Session register.
9. **Seed history is rebuilt as Assessment-level Attempts.** The seeded demo history runs through
   the real engine as Assessment-level Attempts whose Questions are Sessions, pinned to their
   seeded Assessments (66 pilot / 71 full, canonical counts in `scripts/seed-counts.ts` / `STATUS.md`);
   the per-Question `attempts` rows remain the Session records, and the full profile keeps its
   fixture-backed direct Sessions outside any Attempt. No synthetic historical Attempts are
   invented for old direct Sessions.
10. **Route, read-model and API contract.** The routes are `/employee/assessments` (Assessments
    list with expandable Attempts), `/employee/assessments/[assessmentId]` (Attempt entry),
    `/employee/questions/[key]?assessmentId=<id>&attempt=<n>` (Question take inside the Attempt),
    `/employee/assessments/[assessmentId]/result[?attempt=<n>]` (the per-Attempt Assessment
    report; bare opens the latest), `/employee/course-library` and
    `/admin/assessments/[id]/preview`. The employee API is `GET`/`POST
    /api/employee/assessments/[assessmentId]/attempts`, `GET
    /api/employee/assessments/[assessmentId]/attempts/[attemptNumber]` and `POST
    …/attempts/[attemptNumber]/submit`; existing Session endpoints keep their shape with the
    effective limit derived from the Attempt deadline. The read models live in
    `src/lib/assessment-attempts.ts`, `src/lib/assessment-attempt-reads.ts`,
    `src/lib/assessment-attempt-runtime.ts` and `src/lib/assessment-monitoring.ts`; the published
    contract is [assessment-attempt-api-contract.md](../specs/assessment-attempt-api-contract.md).

## Amendment — deferred scoring and the four-label refinement (16 December 2026, #365–#369)

The issuer settled that the **employee Assessment Attempt is the only scoring unit an employee can
see**. This supersedes the original per-Question judging at Session finish for employee Attempts:

- **Question finish inside an employee Attempt** records the Session's answer/transcript/
  deliverable and evidence but calculates no score, stores no answer-key result and enqueues no
  judge job. The Session record is created `pending`; the surface shows only the Question-finished
  handoff (**Next question**, or **Submit assessment** on the last Question) and **Stay on this
  question** shows no score, answer key, feedback, judge-progress view or result panel.
- **Scoring happens exactly once at Submit assessment or the deadline auto-submit**: Multiple
  choice is scored synchronously against its answer key; Single prompt and instrumented
  Conversation enqueue their existing per-Question judge jobs; a no-rubric Conversation settles as
  `unscored`. A repeat Submit and a read reconciliation are idempotent, and a Question that stays
  pending, unscored, failed or unanswered counts 0 under the 0-rule.
- **One scoring port.** The Attempt clock/runtime binds a shared idempotent pending-Session scorer
  (`scorePendingSessions` / `engineAttemptScorer`) used by explicit Submit, the Engine's
  auto-submit and read reconciliation. The Event log gains `scoring_requested` and `session_scored`
  so projections rebuild to the scored state identically. Migration 0034 relaxes
  `attempts_status_check` to allow the `pending` Session-record status.
- **Direct delivery and Preview Runs are unchanged.** A legacy direct employee Session still
  scores at finish for the admin Session report, but the employee never sees an immediate
  per-Question result or Session-report link; Admin Preview Runs keep their preview scoring and
  report behaviour. Seeded Attempts still end up scored through the Submit-time scoring path.
- **Employee surfaces.** The Assessment report ships the **Dossier C** layout for a weighted or mixed
  Attempt (left rail with score ring, comparison and four-band learner label with definitions; right
  column with **Next steps**, **Result breakdown** and two-up feedback) and the one-card answer-key
  layout for a completed answer-key-only Attempt (ADR-0079); it removes zero-weight dimensions
  entirely. The same
  four learner labels appear on the employee home's standing ladder and the Admin Organisation
  overview's static level bands; the ten-course catalogue is grouped under the three learning
  categories (Foundational AI Skills 3, Using AI Skills 5, Building AI Skills 2) and is the one
  source for the Course Library, the home learning journey and report Next steps. The ticket
  designs remain T-20261214-002/T-005/T-006/T-008; this ADR records the durable product and
  backend decision.

## Amendment — quiz navigation across every Attempt (16 December 2026, #372/#373, #376/#377/#378)

Every Attempt runs as a quiz. This supersedes the Question-finished handoff and the per-Question
Submit for all Attempts (#372/#373 introduced it for Multiple-choice-only Attempts; #376/#377/#378
extended it to Single prompt, Conversation and mixed Attempts):

- The Attempt band carries **Previous** and **Next** arrows either side of the Question position
  and the header's primary action is **Submit assessment** (the whole Attempt). There is no
  per-Question **Submit & evaluate**, no **Submit conversation** and no Question-finished handoff
  overlay in any Attempt.
- Moving with an arrow (or submitting the whole Assessment) records the answer as a finished
  `pending` Session: the Multiple choice selection, the Single prompt run with its Agent evidence,
  or the finished Conversation (its Submission composed from the Active Path). No judge job, score,
  answer key, report or feedback runs before **Submit assessment**; a Conversation with no Turn is
  not a saved answer. **Submit assessment** is the only scoring submission, enabled once every
  Question has an answer; an early Submit remains `ATTEMPT_INCOMPLETE`, naming the unanswered
  Questions; the deadline auto-submit scores the latest saved answers and counts unanswered
  Questions 0.
- An answered Question reopens with its saved answer: a Multiple choice selection or Single
  prompt prefilled and re-answerable (the latest Session is the Question's answer and the earlier
  Session record stays readable); a finished Conversation reopens read-only with its transcript.
  The order rule still gates a later unanswered Question (only the current one can be opened), and
  Next is inert until the current Question has an answer.
- The Attempt clock, Exit/resume, multi-select, the Attempt Policy, the report, the legacy direct
  take route and Admin Preview Runs (which keep their per-Question finish and their Submit &
  evaluate / Submit conversation) are unchanged. Everything else in this ADR stands.

## Amendment — skip Questions and submit at any stage (17 December 2026, #420)

[ADR-0083](0083-skip-questions-and-submit-at-any-stage.md) amends the completion rules above. In
the quiz journey **Next** always advances when navigation is ready: advancing with no answer is a
skip with no Session record, the Question stays unanswered and counts 0 at Submit under the 0-rule
(no skipped state, schema or Session status). An empty Multiple choice, an untouched Ordering
scramble, an empty Single prompt and a zero-Turn Conversation skip; a non-empty Single prompt
below its 10-character minimum keeps the block; a touched Ordering arrangement saves, and a
Conversation with Turns finishes/saves. **Submit assessment** is always available in an
in-progress Attempt while not submitting; the server no longer refuses `ATTEMPT_INCOMPLETE` for
missing Sessions, `submitEligible` is in progress + before deadline + Questions, and unanswered
Questions count 0. Submit saves the current answer first; on the server every live examinee
Session in the Attempt is settled before it is marked submitted (Turns finish into their pending
Session record; zero Turns are abandoned), then deferred scoring runs once. An early Submit
finishes as `employee` and consumes one Attempt; the deadline auto-submit is unchanged. When
unanswered Questions remain Submit opens one confirmation dialog (Keep working primary, Submit
assessment secondary); with every Question answered it proceeds directly. The snapshot-order gate
on a later unanswered Question is removed (skipping and reopening is allowed), and the entry
routing that opens the last Question when all are done is unchanged.

## Consequences

- The schema is additive: `assessment_attempts`, `sessions.assessment_attempt_id`,
  `assessments.time_limit_seconds`, `assessments.due_date` and the snapshot fields
  `timeLimitSeconds`, `dueDate` and `resultRule`; migration 0034 relaxes the Session-record status
  constraint to add `pending` for deferred scoring. Old snapshots resolve the 30-minute default, no
  due date and `equal-question@1`; Sessions, snapshots and stored results are not rewritten.
- The Question no longer authors a time limit, dimension weights or an Attempt Policy (the latter
  two already moved in ADR-0059); its stored legacy columns and historical limits stay readable
  for old records and direct Sessions. Direct delivery is retired for new Attempts; legacy direct
  Sessions and their per-Question `attempts` rows remain readable Session records in the admin
  Session report.
- The employee surfaces are real: the home's Outstanding work, the Assessments list, the Attempt
  journey, the per-Attempt Assessment report and the Course Library derive from stored Attempts
  and Sessions, and client-facing copy says **Assessment report** (never "Assessment result") and
  contains no "demo" wording. The home's four analytics cards and the admin Organisation overview
  keep their approved static figures unlabelled; their provenance stays in the developer docs.
- Attempt and Session terminology is now split throughout the docs: an Attempt is Assessment-level,
  a Session is one Question's record inside it, and the per-Question `attempts` table row is only
  the Session record. `CONTEXT.md` and `PRODUCT.md` own the vocabulary; `DESIGN.md`,
  `docs/architecture-session-engine.md`, `docs/testing.md` and `docs/pipeline-contract.md`
  describe the shipped model.
- Single-turn Expected output is shown in the rail throughout Single prompt and Multiple choice
  Sessions as Conversation already did; #226's hidden-while-working rule is superseded and
  DESIGN §9 records the shipped rule.
- ADR-0017 and ADR-0023 stay in the set with their bodies intact for the per-Question model's
  history; their supersession links and ADR-0059/ADR-0062's amendment links point here, and the
  generated ADR index records the relations.
