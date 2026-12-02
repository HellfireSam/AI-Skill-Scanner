# Provider adapter implemented directly on `fetch`, not the AI SDK core

**Status:** accepted. Amends ADR-0013's implementation detail.

The design of record (ADR-0013) described the single provider abstraction as "the AI SDK core behind a thin wrapper of our own". Ticket #10 built that seam and exposed a conflict: the contract we need is narrower and more testable than the SDK's surface, and the SDK's abstractions would get in the way of the properties that matter.

What the adapter must guarantee, all proven by `npm run test:provider`:

- one normalised event stream (`token`, `tool_call_start/end`, `tool_result`, `done`, `error`) regardless of transport details;
- usage mapped to the internal `{ input, output, total }` shape across tool-loop steps;
- a deterministic tool loop with a step cap and no duplicate events on retry;
- retries with backoff for 429/5xx/network/timeout, honouring `Retry-After`, with every retry logged;
- injectable `fetch`/`sleep`/clock-adjacent seams and a fully offline fixture mode keyed by a stable request hash.

The alternatives considered were: add the `ai` package and let it own streaming (fastest first cut, but it hides the exact SSE framing and retry timing we must test, and adds a dependency for one OpenAI-compatible endpoint); wrap the existing Python LLM helper (moves the provider out of the TypeScript worker, contradicts the architecture); or hand-write the OpenAI-compatible chat-completions transport over global `fetch` (chosen). The pilot has exactly one provider and one protocol; the surface is small, and the repo already owns the streaming/tool-loop contract.

We chose the hand-written adapter in `src/lib/provider/`, keeping provider-neutral types (`ProviderRequest`, `ProviderEvent`) as the engine seam. Consequences: no new runtime dependency; we control SSE parsing, tool-call accumulation, usage mapping, retry semantics and timeouts exactly, which is what the offline contract tests freeze; in exchange we maintain that parser ourselves and must revisit this decision if we add multiple providers or providers with materially different protocols. Fixture mode is part of the same wrapper, so tests and demos never need a network or a provider key.

**Amends:** ADR-0013's implementation detail ("AI SDK core behind our own thin wrapper"). The Harness Profile, model-drift guard and single-provider abstraction decisions stand.
