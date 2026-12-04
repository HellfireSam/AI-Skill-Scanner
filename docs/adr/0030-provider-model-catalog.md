# ADR-0030: Declarative Provider/Model catalog with capability metadata

**Status:** accepted (Phase 4, ticket #31)
**Complements:** ADR-0019 (hand-written fetch provider adapter), ADR-0024/ADR-0026 (operator-owned configuration), ADR-0029 (document extraction). ADR-0031 (file capability enforcement) and ADR-0034 (cost snapshots) are reserved by the Phase 4–5 specs and land with their slices (#35/#38).

## Context

The deployment was hard-wired to one Provider base URL and one model string. Nothing recorded that the approved `deepseek-flash` model is natively multimodal, so Images In could not be validated against a Model; the judge and the fixture generator each built their own provider connection from environment reads; and adding an OpenRouter-compatible Provider would have meant code changes. Phase 4 needs one declaration of which Providers and Models exist, what each Model can do, and what it costs — and Phases 4–5 need to check a Question's Capabilities against the Model that will run them, and to compute a Cost Snapshot from a price that is snapshotted when a usage event happens.

## Decision

**One declarative catalog, validated at boot.** `src/lib/provider/catalog.ts` defines `ProviderCatalog = { providers, models }`:

- `Provider = { id, kind: "openai-compatible", baseUrl, apiKeyEnv, extraHeaders? }`;
- `Model = { id, providerId, providerModelId, capabilities: { vision, tools, reasoning }, contextWindow, pricing: { currency, inputPerToken, cachedInputPerToken?, outputPerToken } }`.

The catalog is data, not vendor SDK code. A built-in default declares the DeepSeek Provider (base URL from `LLM_BASE_URL`) and the two approved Models (`deepseek-flash` vision/tools/reasoning-capable; `deepseek-chat` text-only). `PROVIDER_CATALOG_JSON` is a partial overlay, so a deployment adds an OpenRouter-compatible Provider with its base URL, credential environment-variable name and optional attribution headers — configuration alone. An entry whose id already exists is merged over the declared entry (the fields it sets replace; `capabilities`, `pricing` and `extraHeaders` merge one level deeper, so a price or an attribution header can be overridden without restating the whole Model), while a new id is appended as a full entry; a providers-only or models-only overlay is valid, and the merged result is validated as a whole. Boot (`loadServerConfig`) validates the catalog with the rest of the typed configuration: a malformed document, an unknown Provider reference, a duplicate id, a negative price, or an `LLM_MODEL`/`APPROVED_AGENT_MODELS` entry missing from the catalog fails startup with a readable message instead of failing a Session later. Prices are the deployment's declared prices, not a billing integration; a later price change never rewrites a stored Cost Snapshot.

**One resolution function for every model call.** `resolveModelConnection(catalog, modelId)` returns the Model, its Provider, the wire `providerModelId`, the base URL, the credential resolved from the Provider's `apiKeyEnv`, and the extra headers. The Agent Under Test (`runHarnessAgent` → adapter factory), the judge path (`buildJudgeRequest`/`hydrateJudgeRequest`, including the queued payload's rehydration in the worker) and the fixture generator all use it. The queue payload therefore can carry the catalog Model id (`llm.modelId`) and non-secret headers while still never carrying the credential. `createProviderFromConfig` refuses a Model the catalog does not declare instead of sending an unknown string to a Provider.

**Capabilities become enforced, not decorative.** A saved Question whose Capabilities the selected Model cannot support is rejected with the existing `{ ok: false, code: "INVALID_INPUT" | "INVALID_CONFIGURATION", error }` contract (Images In needs vision; Files Out and Skills need tools; a non-empty reasoning effort needs reasoning). The same pure check runs in Ready, so a catalog change that removes a capability turns the Question Not Ready with the reason, and `startSession` refuses it by the normal Ready gate. Capability enforcement of the upload/turn paths themselves lands with the file slices (#33/#34/#35); this ADR defines the Model side.

**Approved models are derived, never hand-maintained.** `approvedAgentModels()` returns the deployment's configured allowlist intersected with — and validated against — the catalog, always including the deployment default. The workbench can therefore never offer a Model the adapter cannot resolve, and an unknown entry is a configuration error rather than a silently ignored line.

**The Platform record shows the catalog read-only.** The masked projection (`maskProviderCatalog`) lists each Provider's base URL, credential environment-variable name and whether it is configured, header **names** only, and each Model's wire id, declared capabilities, context window and prices. No secret value ever leaves the server, matching the existing masked-secret rule.

## Consequences

- Adding a Provider is configuration: one JSON entry, one credential environment variable. There is still exactly one adapter stack (`src/lib/provider/openai-compatible.ts`), no routing, no fallback and no load balancing.
- `deepseek-flash` is declared vision-capable, which is what makes Images In a truthful Capability to enable; `deepseek-chat` is declared text-only, which gives operators a real Model/Capability rejection to see.
- A deployment whose contract or proxy changes model ids edits the catalog (or `PROVIDER_CATALOG_JSON`), and a Model id change is a configuration change that re-baselines Validation, not a silent upgrade.
- The catalog's prices are the only price source for Phase 5 Cost Snapshots (#38), and the display is read-only; there is no UI for editing the catalog and no per-Provider credential UI.
- The built-in default prices are DeepSeek's published per-token rates at the time of writing; a deployment with different contract pricing overrides them in `PROVIDER_CATALOG_JSON`, and historical cost is never recomputed.
- A malformed `PROVIDER_CATALOG_JSON` fails boot, so a typo cannot reach an examinee's Session; `npm run doctor` prints the catalog resolution and reports a broken catalog as a blocking problem.
