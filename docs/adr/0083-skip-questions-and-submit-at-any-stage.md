# ADR-0083: Skip Questions and submit an Assessment Attempt at any stage

**Status:** accepted (17 December 2026; ticket #420). Spec:
[Employee Assessment attempt, completion and report](../specs/employee-assessment-attempt-and-result.md)
(round 8); published contract:
[Assessment-level Attempt — route, read-model and API contract](../specs/assessment-attempt-api-contract.md).
Amends [ADR-0065](0065-assessment-level-attempt-model.md).

## Context

ADR-0065's quiz amendment (#372/#373, #376/#377/#378) made every Attempt the single-Submit quiz
journey, but kept two completion gates: **Next** was inert until the current Question had an answer
and the snapshot order blocked a later unanswered Question, and **Submit assessment** was enabled
only once every Question had a finished Session (an early Submit was refused with
`ATTEMPT_INCOMPLETE`). The issuer settled that an examinee must be able to skip Questions and submit
the Attempt at any stage; an unanswered Question simply counts 0 under the existing 0-rule.

## Decision

1. **Next always advances when navigation is ready.** In the quiz journey **Next** advances while
   not starting, streaming or busy. Advancing with no answer is a **skip**: no Session record is
   created, the Question stays unanswered and counts **0** at Submit under the existing 0-rule.
   There is no skipped state, schema column or Session status.
2. **What skips and what saves.** An empty Multiple choice, an untouched Ordering scramble, an
   empty Single prompt and a zero-Turn Conversation skip. A non-empty Single prompt below its
   10-character minimum keeps the existing block. A Conversation with at least one Turn is
   finished/saved as today; a touched Ordering arrangement is saved as its answer. A skipped
   unanswered Question can be reopened later; the snapshot-order gate on a later unanswered
   Question is removed (no `QUESTION_OUT_OF_ORDER` refusal on the quiz journey).
3. **Submit is always available in an in-progress Attempt** while not submitting. The server stops
   refusing `ATTEMPT_INCOMPLETE` for missing Sessions and the error code is removed from the Submit
   route contract. `submitEligible` in the Attempt state read becomes "in progress, before the
   deadline, with Questions". Unanswered Questions count 0.
4. **Submit saves the current answer first.** On the server, before marking the Attempt submitted,
   every live examinee Session in that Attempt is settled: a Session with Turns finishes (creating
   its pending Session record) and a zero-Turn Session is abandoned. The existing deferred scoring
   then runs once. An early Submit finishes the Attempt as `employee` and consumes one under the
   Attempt Policy; the deadline auto-submit is unchanged.
5. **One confirmation only when unanswered Questions remain.** Submit opens one confirmation dialog
   (`N Questions are unanswered and will count as 0`; **Keep working** primary, **Submit
   assessment** secondary). With every Question answered Submit proceeds directly. The
   `Answer every question to submit` reason is removed.
6. **Entry and historical reads are unchanged.** The Attempt entry/journey routing that opens the
   last Question when all are done, the deadline auto-submit, the report and historical Attempts
   keep working as before.

## Consequences

- The quiz surfaces (`SingleTurnSurface`, `ConversationSurface`) move skip/save and unanswered
  counting into one pure policy in `src/lib/session-runner/delivery.ts`; the new confirmation is
  `AttemptSubmitDialog`. Submit is never gated on every Question having an answer.
- `submitAssessmentAttempt` settles live Sessions through the Attempt clock's
  `settleLiveAttemptSessions` helper before the submitted transition; the production
  `engineSessionFinaliser` gains a `settle` mode (finish with Turns, abandon zero Turns, reason
  `attempt_submitted`). Deferred scoring remains the one idempotent scorer at Submit/auto-submit.
- The Attempt state read exposes the broader `submitEligible`; a submitted or deadline-passed
  Attempt still reports false. The API contract removes `ATTEMPT_INCOMPLETE` and
  `QUESTION_OUT_OF_ORDER`; the Spec, ADR-0065, CONTEXT.md and the browser journeys record the
  amended completion and skipping rules.
