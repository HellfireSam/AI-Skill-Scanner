# ADR-0032: Files Out through the bounded Tool loop and deterministic document builders

**Status:** accepted (Phase 4, ticket #33)
**Naming note (Session report rename, #147–#152):** the surface this record calls the **Evidence Plate** is now the **Session report**; the decision is unchanged.
**Complements:** ADR-0016 (no code execution or sandbox), ADR-0019 (hand-written fetch provider adapter), ADR-0021 (Artifact storage, scanning and signed downloads), ADR-0030 (Provider/Model catalog), ADR-0031 (file capability enforcement, reserved for #35).

## Context

The provider adapter already had a bounded Tool loop with a step cap and a Tool executor seam, but the engine never offered a Tool. The Files Out Capability was stored on Questions and enforced nowhere, so a Question that asked for a deliverable could not produce one. Phase 4 needs the Agent Under Test to produce a downloadable DOCX, XLSX, CSV or Markdown document as evidence, with the Tool call that produced it recorded, while keeping the pilot's no-sandbox stance: no arbitrary code execution, no process spawn, deterministic output.

## Decision

**One built-in Tool, offered per Turn.** `src/lib/tools/create-document.ts` defines `create_document` with a JSON parameter schema: `filename`, `format` (`docx | xlsx | csv | markdown`), optional `title`, and the structured content that format needs (`blocks` of headings/paragraphs/tables; `sheets` of name/headers/rows; or `rows`). The engine builds the Tool set for a Turn only when the Question's **Files Out** Capability is enabled and the selected catalog Model declares **tools** (ADR-0030), and passes it — with the toolkit's executor and the Harness Profile's `maxSteps` — through the Conversation strategy to the existing provider-adapter Tool loop. When either condition is false the Tool is absent from the request. PDF output is deliberately out of scope.

**Deterministic builders in-process.** `src/lib/tools/builders.ts` turns the structured content into bytes: DOCX/XLSX are standard OOXML zips written with `fflate` and a fixed (in-range) mtime; CSV is RFC 4180 with a trailing newline; Markdown is rendered from the same block structure. The same arguments always produce the same bytes, so the same content hashes to the same content-addressed Artifact. Nothing spawns a process, evaluates macro code or opens a sandbox; the G6 build guard now fails if `child_process`, a worker thread/VM or `execSync`/`spawnSync` appears in the file/Tool path.

**Generated Artifacts and their provenance.** A successful Tool call stages a `PendingGeneratedArtifact`; the bytes are written to object storage content-addressed (`org/<org>/sessions/<session>/generated/<sha>`) and the engine writes the `artifacts` row (`kind: "generated"`, `turn_id`, `tool_call_id`) and an `artifact_created` Event **inside the Turn transaction**, alongside `tool_call`/`tool_result` Events and the Turn's recorded Tool calls. A generated file therefore always has bytes, a Turn and the Tool call that produced it; the download is the existing app-signed short-lived Artifact link. The Turn snapshot carries `toolsJson`/`steps`, the Conversation evidence carries per-Turn Tool calls and generated Artifact ids, the Evidence Plate prints them, and the G3 projection rebuild restores them from the Event log.

**Failures are results, not crashes.** Invalid arguments, an unknown format, an oversized request or a builder failure throw, so the adapter records a failed `tool_result` and feeds the reason back to the model as a tool-role message; the Turn can then produce a final answer. A terminal failure is visible in the recorded evidence. The step cap stays the adapter's existing deterministic limit: when the loop reaches it without a final answer the Turn is blocked and a `tool_step_limit` guardrail verdict is recorded, exactly like the token and Turn caps.

## Consequences

- The seeded demo and the existing G5 journey are unaffected: the seeded Conversation has Files Out off, so no Tool is offered and the committed provider requests replay byte-identically.
- `test:tools` drives the real adapter Tool loop against a local OpenAI-compatible stub (no public network, key or token spend) and proves builders, determinism, the offered/absent Tool, generated Artifact/Event/projection/evidence/download, failures and the step-limit verdict.
- A Turn can generate at most three documents and the loop is bounded by the Harness step cap, so a runaway model cannot fill storage in one Turn; abandoned objects from a failed Turn are tolerated (no retention work, ADR-0018).
- Tool calls are part of the frozen Conversation evidence, so the deferred Conversation assessment (Phase 6) sees what the Agent did without a schema change.
- Skills (Phase 5, #36) reuse this loop and Event shape; `create_document` is a built-in Tool, not a Skill.
