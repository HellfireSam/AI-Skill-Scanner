# ADR-0020: Conversation Turn tree, SSE event stream and unscored evidence

**Status:** accepted (Phase 3, ticket #16). The declared-Submission clauses of the Finish, expiry and Submission decision below are **superseded by [ADR-0045](0045-conversation-confirm-and-submit.md)**: the Submission is composed from the Active Path at finish, no `submission_updated` Event is written for a new Session, and expiry with Turns never abandons for want of a declared answer. The Turn tree, SSE and frozen-evidence decisions stand.
**Supersedes:** nothing. Complements ADR-0008 (event log), ADR-0011 (Conversation type) and ADR-0014 (preview Sessions).

## Context

The Conversation Question Type needs N Turns per Session, branching, a resumable live view and a stored deliverable, while Conversation scoring is deferred. The pilot therefore has to make five concrete decisions before any Conversation code is written:

1. How the tree and the single active path are represented, and how a branch "moves" the path.
2. How a retried Turn submission avoids creating a duplicate Turn.
3. What the server-to-browser streaming contract is, including reconnect.
4. What "finished" means for a Conversation, including auto-expiry, given that no score is produced.
5. How the frozen evidence contract is stored so the deferred assessment framework needs no schema migration.

## Decision

**Turn tree and active path.** `turns.parent_turn_id` links a Turn to its parent (null for a root). The active path is **derived**, not stored: beginning at the newest root (highest `seq`) and choosing the newest child at each level, walking to a leaf. Editing a Turn appends a sibling under that Turn's parent with a new input; regenerating appends a sibling with the same input. Either way the new Turn has the highest `seq` at its level, so the active chain moves to it automatically; the displaced subtree stays in the `turns` projection and the `branch_created` Event. `SessionState.activePathTurnIds`/`activeTurnId` expose the derived chain, and `GET /api/sessions/<id>` returns the whole tree so the UI can prove the displaced work is retained.

**Idempotent Turn submission.** A Turn may carry a `client_request_id`, stored on the Turn with a partial unique index on `(session_id, client_request_id)`. Before any model call the engine returns the current Session if the id already recorded a Turn; a concurrent duplicate loses the unique race and also returns the Session instead of surfacing an error. Re-running the same id never double-charges the provider or duplicates the transcript.

**SSE contract.** `GET /api/sessions/<id>/events` streams `text/event-stream`. Each frame's `id` is the Event `seq` and its `event` name is the Event `kind`; the `data` payload carries the Event fields. Clients resume with `?after=<seq>` or the standard `Last-Event-ID` header. The stream tails the append-only log (no separate in-memory fan-out, so it works across web instances), sends `retry:`/heartbeat comments, and closes when the Session reaches a terminal status. Token-level deltas are intentionally not Events: the log records `model_response` per Turn, and the pilot's "streaming" is Event-granular. Per-token streaming would need transient frames and is left to the chat-surface work if it is judged necessary.

**Finish, expiry and Submission.** A Conversation Submission is one row on the Session (text plus Artifact ids), editable until finish; every revision appends `submission_updated` with the full snapshot so projections rebuild. An explicit finish requires text or at least one Artifact (`SUBMISSION_REQUIRED`); the engine never creates a Conversation Attempt without a declared answer. An explicit finish with no Turns is rejected. On auto-expiry: with Turns **and** a Submission the Session becomes an unscored Attempt; with Turns but no Submission it is abandoned (no Attempt); with zero Turns it is abandoned as before.

**Unscored evidence.** `attempts.evidence_json` stores a JSON snapshot of the contract at finish (active path ids, displaced ids, per-Turn input/output/tokens/latency/model, Submission, guardrail verdicts, total tokens, harness version, config hash, material hash, model id, start/end). Every field is also in the Event log, which remains authoritative; the snapshot exists so evidence views and the future assessment framework have one cheap read. The Attempt status is `unscored` (no score columns, no band).

**Capabilities are snapshotted on the Session.** `questions.capabilities` is admin-editable configuration and is folded into the config hash; the Session's rubric snapshot stores the capabilities and effective Turn cap in force at start. A config change returns the Question to Not Ready, but a Session already in flight keeps the interaction rules it started under, exactly as it keeps its rubric snapshot.

## Consequences

- No new pointer column, no tree-walk migration: rebuilding the Turn projection reproduces the active path deterministically.
- Only Turns on the active path can be edited or regenerated. Branching from a displaced Turn would append into an inactive subtree (no branch-navigation UI exists in the pilot), so it is rejected with a clear `INVALID_INPUT` instead of returning a Turn that never becomes active.
- `client_request_id` is the only idempotency mechanism; callers that omit it accept at-least-once semantics on retry (the agent may run twice, and a duplicate Turn is possible). Two *different* overlapping appends are detected inside the transaction (the active leaf moved while the model was generating) and the loser gets `409 TURN_CONFLICT`, so a race cannot silently create a branch.
- The SSE endpoint polls the Event log (one query per interval per connected client). That is deliberately simple for the pilot; a `LISTEN/NOTIFY` fan-out can replace the poll without changing the frame contract.
- Conversation Attempts are excluded from scoring analytics by status (`unscored`) and have no Final Score until assessment exists (ADR-0011).
- The chat surface (#17) and Submission panel (#19) consume this contract; the queued Golden Script replay reuses the same Turn path and Submission primitives, and capability controls in the Config View land with the authoring ticket (#20).

## Addendum — quiet rotation and header precedence (spec #63, W2.2)

The chatbot Examinee View exposed two flaws in the pilot contract and fixes them without changing the Event log or the frame kind contract:

- **`Last-Event-ID` wins.** The route now prefers the standard `Last-Event-ID` header over the `?after=` query parameter (`header ?? query ?? "0"`). A browser's own reconnect always sends the header, and a frozen `after` parameter must not drag it back to an old sequence; the query parameter remains for first connects and non-browser clients.
- **`stream_end` sentinel.** Before either the planned 55-second proxy-timeout close or a terminal close, the route writes `event: stream_end` with `{ reason: "rotation" | "terminal", lastSeq }`. The planned rotation is a normal event, not a failure. The client resumes immediately from the newest sequence and stays silent; it only surfaces an inline system message after three consecutive real connection failures, reconnecting with capped exponential backoff (400 ms doubling to 10 s). A ten-minute demo therefore shows no "dropped connection" banner and never replays its log on rotation.
- `src/lib/engine/sse.ts` owns the sentinel frame, so the pure shape is asserted by `test:conversation`; the header-precedence and terminal-sentinel behaviour are asserted against the real route in the same suite. Token-level streaming remains out of scope.
