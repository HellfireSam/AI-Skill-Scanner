# ADR-0033: Blocking, fail-closed screening of examinee-originated content

**Status:** accepted (Phase 5, ticket #37); **amended by [ADR-0039](0039-opt-in-off-task-screening.md)** (opt-in `off_task` category), which adds the policy field and the task-context seam without changing the two-layer, fail-closed contract below.
**Complements:** ADR-0008 (Event log is authoritative), ADR-0019 (fetch-based provider adapter), ADR-0029 (document extraction port), ADR-0030 (Provider/Model catalog), ADR-0035 (Skill packages and recorded Tool invocations).

## Context

Once an examinee can attach documents and forward Materials, hostile content has a delivery path into the Agent Under Test: a crafted document, a Turn or a forwarded file can try to override the Agent's instructions, extract hidden context or steer the assessment. Before this decision the platform had no prompt-injection or jailbreak screening at all, guardrails could only count tokens, turns and files, and nothing recorded a verdict or failed closed. The pilot needs a per-Question guardrail that blocks such content, records why, and keeps a false positive or a classifier outage from destroying an assessment.

## Decision

**Policy is mutable per-Question data, excluded from the fingerprint.** `ScreeningPolicy` is `{ enabled, action: "block" | "warn", threshold: 0–1, modelId: string | null }`. It is authored in the configuration document shape, but deliberately **excluded from the configuration and material hashes** (`canonicalConfigurationDocument`) and resolved from `questions.screening_policy`, following the Attempt Policy precedent (ADR-0017). A screening-only save therefore updates the row, appends **no** configuration version and never invalidates the stored Validation or Ready; the Session pins the policy in its `rubric_snapshot` at start exactly like the Attempt Policy, so tuning or disabling screening cannot change an in-flight Session. Screening is opt-in per Question (`enabled: false` by default): it spends a classifier call on every screened source, and the seeded Conversation pins it off so the committed replay stays byte-identical. It applies to Conversation only; enabling it on an Open-Ended or Multiple Choice document is rejected.

**Two layers, one verdict contract.** Before the model call the engine screens every examinee-originated source of the Turn: the typed Turn text and each extracted document text (uploads and forwarded Materials). The first layer is a fixed set of **deterministic high-confidence rules** for classic injection, jailbreak, exfiltration and process-execution phrasings (`src/lib/screening/rules.ts`). A rule match is treated as certain and always blocks, whatever the policy action says. The second layer is an **LLM classifier** resolved through the Provider/Model catalog (`policy.modelId`, else the Harness model); it returns per-category confidences, and a category at or above `threshold` is actioned by `action` — `block` refuses the Turn, `warn` records a warning and lets it through. Everything is recorded as a `guardrail_verdict` Event carrying the categories, confidence, layer, source label, Model id and classifier token usage; the Event log is the evidence, and the Evidence Plate prints the detail.

**Blocks fail closed and are recoverable.** A block returns the existing `GUARDRAIL_BLOCKED` contract (HTTP 423) with `rule: "screening"` and `reason: "screening_detected"` or `"screening_unavailable"`, so the employee-facing copy distinguishes a detection from an outage. No Turn is recorded and no Attempt is consumed; the Session stays active and resumable. A classifier timeout, provider error, missing catalog Model or unreadable verdict produces a recorded `classifier_error` block marked `unavailable: true` — an outage never silently allows content. The fixture-mode classifier is a deterministic rules stand-in (like the recorded Conversation certificate) so the offline demo and acceptance stack need no provider; the live path calls the real adapter.

**The same pass screens authoring and Tool arguments.** Material Items (text bodies and the extracted text of file Assets) are screened when an operator saves the configuration; a block or an outage refuses the save with a clear message and appends no version. Tool calls are screened in the shipped bounded Tool loop before a handler runs: Tool arguments are model-authored, so this seam runs the deterministic rules only (no classifier latency inside the loop), a block is fed back to the model as a failed Tool result and the handler never executes.

**Generated output is advisory.** The Agent Under Test's own reply is screened by the deterministic rules for echo/leak phrasing and can only ever record a `warn` verdict (`agent_output_screening`, layer `advisory`); output is never blocked or discarded by screening, because the Turn has already run and its reply is evidence.

**Duplicate and padding detection is advisory.** At finish, the Submission's normalised text hash is compared with earlier examinee Submissions on the same Question (Jaccard similarity over word shingles) and checked for repetition heuristics. A hit is recorded as a `warn` verdict with `layer: "advisory"` in the Attempt's frozen evidence and never blocks the Attempt; a similarity score is a review signal, not proof.

**Usage is attributed.** The classifier's tokens and duration are recorded as a `usage` Event with `activity: "screening"` (and on the verdict payload), so the cost report can separate screening from the Agent Under Test.

## Consequences

- A classifier outage can block legitimate examinees mid-assessment. This is the accepted cost of fail-closed; the employee copy says the screener is unavailable, the operator sees the `classifier_error` verdict, and the Session remains resumable at no attempt cost.
- The deterministic layer has no false-positive budget: rules name only well-known attack phrasings, and the regression suite pins normal business text as non-hits.
- Screening a Turn with attachments makes one classifier call per document, so cost scales with file count; the policy is opt-in and the threshold/action are tunable per Question.
- The Event log grows by verdict and usage Events per Turn; G3 rebuild and the frozen Conversation evidence tests prove they project and rebuild identically.
- `SKILL_EXECUTION_ENABLED` and the Provider catalog are unchanged: screening is per-Question policy, not a second deployment flag or a second provider stack.
- `test:screening` is the G9 gate and runs offline (real Postgres, injected classifier, no key or network).
