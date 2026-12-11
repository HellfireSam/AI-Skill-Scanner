# ADR-0047: Conversation judge protocol v4 — per-field commentary

> **Historical protocol decision; amended by [ADR-0057](0057-per-field-assessor-context-protocol-v5.md).**
> The live Conversation contract is now **protocol v5**: the response shape and the per-field
> commentary defined here are unchanged, but the request carries per-field resolved
> instructions and no global statement/Materials. The worker accepts versions 2, 4 and 5,
> and stored v4 evidence stays readable. This record remains the v4 decision history.

**Status:** accepted (8 December 2026; ticket #176, the Conversation assessment wave). Bumps only the **Conversation** assessor protocol from v3 to v4. The Open-Ended protocol stays v2, the payload/request shape is unchanged, the score arithmetic is unchanged, and every stored v3 result stays readable. The instrument remains implementation-complete and calibration-pending (ADR-0036).

## Context

Protocol v3 returned one judged value per Rubric Field with an elicited state, a Turn anchor and a verbatim quote, plus a counted/evidence note for each Deliverable verdict. That was enough to print a number and an anchor, but not enough to explain the verdict the way the refreshed Session report requires (ADR-0036's amendment, #180): the report shows a collapsed one-line overview, a Scoring Criteria explanation, the counted/found items as a small table, and a performance tip (or an explicit no-action statement) for every field.

Rebuilding those sentences on the client from the value and the quote would be fabrication — the report would be inventing commentary the assessor never wrote. Adding a separate reporting call would be a second, unversioned judge pass whose output could disagree with the score.

## Decision

1. **Version, don't redesign.** The Conversation wire protocol becomes **v4**. The request payload is unchanged; the worker resolves v4 only for a Conversation's pinned instrument and rejects v3. The version participates in the certificate's `pipelineHash`, so a protocol change re-baselines an existing Reference Score honestly (ADR-0036 decision 5).
2. **Per-field commentary is part of the verdict.** Each field result may carry a one-line `overview` (≤240 characters), a `criteria` explanation (≤1200), up to 12 structured `evidenceItems` (`item`, `description`, optional `quote`, optional `note`) and a performance signal that is either a `tip` (≤600) **or** an explicit `noAction` — never both, never neither on a live reply. A Yes/No field carries one description rather than counted items.
3. **Strict live replies, tolerant stored results.** The live path validates the commentary and rejects a reply with a missing or contradictory signal, so new judgements are always explainable. On a stored result those fields are **optional**: a historical v3 Attempt renders the evidence it stored and the report fabricates nothing.
4. **Scores do not move.** The engine stores and serves the commentary without changing the score curve, the every-configured-field-elicited rule, or the dimension arithmetic.
5. **One contract document.** The payload and response are documented in `docs/pipeline-contract.md`; the Python worker's prompt and the TypeScript contract module are the implementation seams.
6. **Not one global version.** “Protocol version” is per instrument: Open-Ended is v2, Conversation is v4. A single shared constant would misdescribe one of them.

## Alternatives rejected

- **Build the overview/criteria/tips in the report from the value and quote.** That is invented evidence, and it makes the report's explanation different from what the assessor actually judged.
- **A second reporting-only LLM call.** Unversioned, unpriced in the certificate, and able to disagree with the scored verdict; it also doubles judge cost on long transcripts.
- **Add optional fields to v3 without a version bump.** The cache/fingerprint and the worker's response schema would then accept two incompatible shapes under one name; a protocol change must re-baseline the Reference Score.
- **Require commentary on stored results.** It would invalidate historical Attempts or force a re-score, against ADR-0017/ADR-0023 (stored Attempts are never re-scored).
- **Move Open-Ended to the same version.** v2 is parity-frozen and its payload/response feeds the G2 oracle; there is no reporting need for it.

## Consequences

- The Session report can render a field's overview, criteria, counted items, tip and peer line from stored truth (ADR-0048), while a historical Attempt degrades to the fields it has.
- Judge fixtures for Conversations are protocol v4 and recorded-shape; they must be re-recorded against a live provider before a live pilot.
- `test:conversation-assessment` (G11) pins the payload/response contract, the strict live-reply validation, the tolerant stored-shape read and the unchanged scoring path; `test:judge` pins the worker's protocol dispatch.
- No schema migration: the extra content travels in the existing stored evaluation JSON.

## Amendment (#193, December 2026)

Decision 2's `tip` is redefined as **general prompting guidance**, not a field-specific correction. When an elicited field is short of its target, the assessor writes one short, transferable tip the employee can apply in any session — for example, state the goal and target audience up front, give explicit constraints and the required format, or ask the agent to verify a load-bearing fact before submitting. It must not restate this field's deficiency as a correction, and it stays within the existing `MAX_TIP_CHARS` (600) bound and the prompt's tighter one-piece-of-advice instruction.

The contract is otherwise untouched: exactly one of `tip` or `noAction` per elicited field, `tip` only when the deterministic score curve says the field is short of its target, `noAction` only when it is met in full, the same length bound as before. The elicited rule, the score curve and the stored result shape do not change, no protocol version changes, historical stored tips keep rendering as stored, and committed recorded-shape fixtures are not re-recorded. The Session report keeps the per-field **Feedback** block and now labels the stored tip **Prompting tips:**. The amended definition is also recorded in [docs/pipeline-contract.md](../pipeline-contract.md).

## Amendment (#200, #201, #204 — December 2026)

Decision 3's **strict live reply** stands, but the worker now tries to make the live reply compliant before the job is failed. [ADR-0053](0053-conversation-assessor-resilience.md) adds bounded recovery at the assessor boundary: a larger internal completion allowance with one retry for an empty/truncated/transient reply, a feedback **repair** round that names a contract violation and asks for a patch (merged without moving any judged `value`/`elicited`), cache invalidation so a queue retry can re-roll, a longer assessor HTTP timeout and a 300 s default job timeout, and a hardened prompt for the counted-field anchor and Deliverable evidence. The client-side contract, the wire version and the score arithmetic are unchanged; the response gains optional `judgeCalls`/`contractRepairs` diagnostics. An unrepaired reply is still a terminal, honest failure.
