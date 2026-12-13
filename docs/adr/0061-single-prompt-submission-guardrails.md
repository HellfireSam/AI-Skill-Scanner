# ADR-0061: Single-prompt submission guardrails

**Status:** accepted (13 December 2026; UIUX ticket T-R1-273, implementation #270). Spec:
[docs/specs/question-config-v2-variables-and-guardrails.md](../specs/question-config-v2-variables-and-guardrails.md)
(accepted). Amends [ADR-0042](0042-two-independent-guardrails.md) (the two guardrails were
Conversation-only) and extends [ADR-0033](0033-blocking-fail-closed-screening.md) /
[ADR-0039](0039-opt-in-off-task-screening.md) to the Single prompt's one submission seam.

## Context

The two content guardrails — **Prompt injection** and **Relevance check** — were enforced on
a Conversation's typed Turns only. The Single prompt gained a system prompt and Materials, and
the T-R1-273 review asked for the same protection on its one shot: an examinee must not be
able to smuggle an instruction from the prompt into the Agent Under Test, and an off-task
submission should be refused as cheaply as it is on a Conversation. The accepted spec
(question config v2, §4) makes the check part of the submission seam.

## Decision

1. **Both guardrails apply to both weighted types.** The Config View shows the same two
   always-enforced cards (no enable toggle, no action choice, no classifier choice) on a
   Conversation and a Single prompt. Multiple choice has no agent and no guardrails. A
   historical Conversation policy still resolves through the one ADR-0042 migration path, and
   a legacy single-policy row on a Single prompt resolves the same way.
2. **The Single prompt screens the examinee's submission before the agent runs.** The same
   `screenTurnContent` seam the Conversation uses inspects the typed prompt (prompt injection
   first, then the pinned relevance policy at the shipped thresholds). A block records the
   `guardrail_verdict` and the `turn_refused` Event, consumes no Attempt, creates no Turn and
   leaves the Session active; the examinee's editor keeps the text with the refusal reason so
   it can be revised and resubmitted. A pass runs the agent exactly once.
3. **The authored relevance statement resolves identifiers.** The scope may use the same
   Material and question-variable identifiers the system prompt does; the engine resolves
   them against the pinned Question version before the classifier reads the scope, and a save
   refuses an identifier that cannot resolve.
4. **The policy stays mutable and outside the fingerprints.** A guardrail-only save appends no
   configuration version and does not invalidate a Validation certificate; a Session pins the
   policy at start and honours it for its whole life. Validation replays the admin-authored
   reference prompt, which is trusted content, so it is not screened; the guardrail applies to
   examinee submissions at run time (same boundary as the Conversation's reference replay).
5. **The examinee sees the refusal.** The session surface shows the check's reason with the
   retained prompt and a resubmit path, not a generic failure screen.

## Consequences

- The guardrail configuration seam, the engine screening path and the refusal Event log are
  shared by both weighted types; only the submission shape differs (one prompt vs per-Turn).
- A blocked Single prompt submission is not a fabricated result: there is no Turn, no Attempt
  and no score, and the Session can be finished only after a passing submission.
- The pre-existing rendered "Evaluation failed" screen is no longer used for a guardrail
  refusal; unrelated failures keep it.
