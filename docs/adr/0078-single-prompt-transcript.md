# ADR-0078: Single prompt Transcript in the Session report

**Status:** accepted (17 December 2026; ticket #411). Extends
[ADR-0008](0008-session-engine-and-event-log.md) and
[ADR-0065](0065-assessment-level-attempt-model.md); spec: the Single prompt
Transcript ticket (#411).

## Context

The admin Session report has long printed a Conversation's active path as a
**Transcript**, with guardrail warnings, refused prompts and per-Turn evidence read
in the Session Event order. A **Single prompt** Session report only rendered its
**Scoring** section, and the stored Agent Under Test reply appeared there inside an
**Agent output** panel: the same reply would be shown twice once a Transcript
exists, and the examinee's submitted prompt, every Repeat Count run, file inputs,
generated Artifacts and the guardrail/refused/interrupted facts had no record view
of their own. A Single prompt Session already stores a Turn row (`runsJson`,
`inputsJson`, `agentOutput`, Artifacts) and a Terminal Event log, so no new
evidence variant or schema is required.

## Decision

1. **The read model exposes a Single prompt transcript without a Conversation
   record.** `SessionReport` carries `singlePromptTranscript` for an `open_ended`
   Session only; it is derived from the raw projected Turn rows, the stored
   Session Artifacts and the stored `EvaluationResult`. It never fabricates a
   `ConversationEvidence` record and never reuses the Conversation variant. Its
   types (`SinglePromptTranscript`, `SinglePromptTranscriptTurn`,
   `SinglePromptAgentRunEvidence`) live in `src/lib/engine/session-report.ts`.
2. **A Single prompt report renders Scoring and Transcript, never Deliverable.**
   The section set is **Scoring · Transcript · Interrupted attempts (when any) ·
   Session details**, using the same `ReportSections` deep-linkable tab set,
   keyboard behaviour and section-only-when-applicable rule as a Conversation.
   **Scoring is the default** on a scored record; an unscored record opens on its
   first available section (Transcript). The stored Agent Under Test reply moves
   out of Single prompt Scoring into the Transcript, so it is not printed twice;
   Multiple choice and Ordering reports are untouched.
3. **The Transcript prints every recorded fact in Event order.** The examinee's
   submitted prompt anchors at its `user_prompt` Event; every recorded Repeat
   Count Agent run is shown separately with its reply, tokens, latency and model
   (via the shared markdown replies, `formatDuration` and file-input rows), and
   the stored aggregate reply is shown only when per-run evidence is unavailable.
   Attached/forwarded file inputs and Agent-generated Artifacts render with their
   signed download links. Guardrail **warn/block** notices, refused attempts and
   interrupted attempts read inline with the Turn in Event order. The placement
   helper is generic over the Turn evidence shape and takes interrupted attempts
   optionally; Conversation callers omit them, so Conversation output is
   unchanged.
4. **Historical Sessions and Preview Runs render only what they stored.** A
   historical Single prompt with only result-level prompt/Agent output shows that
   stored prompt and reply in the Transcript and invents no run count, token,
   latency or model. A record with no frozen Turn or result evidence shows the
   honest **No transcript evidence** note rather than empty claims. Preview Runs
   use the same read path and show their stored Turns/runs.

## Consequences

- No schema migration or new evidence variant; the frozen Turn rows, Artifacts and
  Event log remain the single evidence source.
- The Session report read model passes the raw projected Turns to
  `buildSessionReport`; the pure `buildSinglePromptTranscript` assembler is pinned
  by `test:session-report` together with render assertions and the Single prompt
  Session report e2e coverage.
- Conversation and answer-key Question report sections and content stay
  unchanged. Shared documentation (`CONTEXT.md` Session report and Session report
  read model, `DESIGN.md` §8, `docs/testing.md` and the generated ADR index) is
  updated by the coordinating change.
