# Reasoning budgets: retry a reasoning-only empty reply, and size the harness caps

**Status:** **superseded by [ADR-0043](0043-single-session-token-limit.md)** (7 December 2026). This ADR's bounded reasoning-only retry behaviour is preserved, but the two authored budgets it documents (`Max output tokens` and `Tokens per Turn`) are retired in favour of one Session token limit and an internal provider completion allowance. Read this record for the failure mode and the retry rule, not for the authored shape. Fixes a Conversation Validation failure where a reasoning model returned no visible reply even after the operator raised the token cap.
**Naming note (Session report rename, #147–#152):** the surface this record calls the **Evidence Plate** is now the **Session report**; the decision is unchanged.
**Complements:** ADR-0019 (provider adapter owns transport retries), ADR-0034 (usage/cost snapshots), ADR-0036 (Conversation Validation replay).

## Context

The Agent Under Test validates, previews and runs live Turns through `runHarnessAgent`. It sent `maxTokens: min(harness.model.maxTokens, harness.limits.maxTokensPerTurn)` and treated a `length` finish with no visible content as a hard failure, telling the operator to "raise the Turn token budget".

Two things were wrong with that behaviour:

1. **Raising either cap alone changed nothing.** The request used the lower of the two, so an operator who raised the Turn budget while `Max output tokens` stayed at 1,200 still got a 1,200-token request — and vice versa. The advice in the error message only worked if both were raised.
2. **Hidden reasoning can legitimately consume the whole completion budget.** Reasoning models bill hidden thinking against `max_tokens`. With the shipped conversation harnesses at 1,200–1,400 tokens and a full Materials prompt, DeepSeek spent the whole budget on reasoning and wrote no content (reproduced deterministically against the live provider: `contentChars=0, reasoningChars=4179, finish=length`). That made a first live Validation fail, and made it look like a provider outage rather than a budget decision.

The per-Turn guardrail (`limits.maxTokensPerTurn`) already counts only output tokens, so the Turn budget is the meaningful output limit for a Turn; the model's `maxTokens` is the provider sampling cap.

## Decision

1. **Retry a reasoning-only empty reply once, at the Turn budget.** When the effective request cap is model-bound (`min` picked `model.maxTokens`) and the first call returns no visible content with `finishReason: "length"` and no completed Tool call, the harness retries once with `maxTokens = limits.maxTokensPerTurn`. If the Turn budget is itself the binding cap there is no headroom to retry into, so the run fails.
2. **Make the failure name the real cause and the two fields**, with their values, instead of pointing at one cap that may not bind.
3. **Raise the default harness completion budget to 4,000** and the shipped conversation harnesses (plus the two question-bank Open-Ended harnesses that were below it) to that starting value, so a new Conversation Question validates without manual tuning. The pre-existing 5,000-token Open-Ended harnesses stay as they are. Conversation session budgets are raised to 64,000 alongside the per-Turn caps, so a live Golden Script (which sums input and output per Turn) has comfortable room above `maxTurns × maxTokensPerTurn`. `Max output tokens` and `Tokens per Turn` both feed the lower-of-two request cap; the Config View hints say so and explain that hidden reasoning counts.
4. **Pin the behaviour with `npm run test:harness`** (stub provider, no key/network): escalation on a model-bound cap, no escalation when both caps are equal, no retry for a non-`length` empty reply, one call for a normal reply, and the Open-Ended system-prompt rule.

The returned token usage is the answered attempt's usage: the reasoning-only attempt produced no answer, and the Turn guardrail and Evidence Plate must not count a retried call twice. The first attempt's hidden reasoning spend is therefore not reflected in the Attempt's tokens or Cost Snapshot; that is accepted as the cost of a bounded retry (one extra model call in a failure mode), not as an accounting model for retries.

## Consequences

- Validation of the shipped Conversation Questions now succeeds against a reasoning provider without operators discovering the two-field coupling.
- Operators who want a smaller output budget can still lower either field; the request follows the lower value, and the retry only escalates up to the Turn budget when the model cap bound.
- A model-only increase (raising `Max output tokens` while `Tokens per Turn` stays smaller) cannot help — the error now says to raise both — so the UI hints and the message are the guard against the old confusion.
- The retry is bounded to one extra call and only in the empty-`length`-no-tools case, so tool loops and real provider errors are never retried here (transport retries remain the provider adapter's job, ADR-0019). The escalated request is bounded by the Turn budget; a Turn budget above the provider's maximum output would surface as a provider HTTP error rather than an empty reply (the catalog declares no output limit, so the harness cannot clamp).
