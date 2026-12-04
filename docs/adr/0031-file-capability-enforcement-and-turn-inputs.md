# ADR-0031: Files In and Images In — enforced capabilities, Turn-input Artifacts and the accepted certificate gap

**Status:** accepted (Phase 4, ticket #35)
**Complements:** ADR-0016 (no code execution or sandbox), ADR-0021 (Artifact storage, scanning and signed downloads), ADR-0028 (Material Items, Question Assets and pinned Sessions), ADR-0029 (document extraction), ADR-0030 (Provider/Model catalog), ADR-0032 (Files Out through the bounded Tool loop).

## Context

The **Capabilities** field (`filesIn`, `imagesIn`, `filesOut`, `skills`, `branching`) was stored on every Question but enforced nowhere. An examinee could not attach a document or image to a Turn, the Agent never received extracted file text or a native image part, and a downloadable Material could not be forwarded into the conversation. A Question that asked for a file could not be told apart from one that merely stored the flag, and an image on a model without vision would have failed with a provider error rather than a clear refusal. Phase 4 needs Files In and Images In to be real, evidenced behaviour from the pinned configuration the Session started under.

## Decision

**The Capabilities are enforced, not displayed.** `filesIn` gates document inputs and `imagesIn` gates image inputs at both the upload path and the request build. `imagesIn` additionally requires the catalog Model to declare `vision` (ADR-0030); a non-vision Model refuses the image with a `VISION_UNSUPPORTED` error instead of a provider failure. The deployment flag `FILE_CAPABILITIES_ENABLED` (ADR-0028) gates accepting Turn-input uploads as well as file Material saves; the per-Question Capabilities are still the real enablement.

**Turn inputs are Artifacts with a Turn link.** `artifacts.kind` gains `turn_input`, and `artifacts.turn_id` now also records the Turn an input was sent with. `POST /api/sessions/<id>/turn-inputs` reuses the existing authentication, ownership, CSRF, rate-limit, size/type validation, scan-before-record and content-addressed storage contract. A document is extracted once at upload through the extraction port (ADR-0029) and the text plus provenance are stored on the Artifact row; an image is never extracted. The Artifact is linked to the Turn and the Turn's user message when the Turn is submitted; `turns.inputs_json` freezes the evidence list (`source`, Artifact or Question Asset id, filename, MIME, size, content hash, extracted characters). A pending input that is never sent remains an unlinked Artifact (tolerated, like an abandoned draft Asset, ADR-0018).

**Request build.** A document input contributes a `--- Attachment: name (mime) ---` text block; a forwarded Material contributes `--- Forwarded material: name (mime) ---`. Images become `image_url` content parts carrying a base64 **data URL**, so the provider receives the bytes without the app exposing a public URL or storage credential; the request stays replayable offline. A Turn may send text, files, or both; a Turn with neither is still refused. The per-Turn file cap is a new `maxFilesPerTurn` Harness limit (default 3), enforced at upload and again at request build.

**Forwarding a Material by reference.** A Material Item flagged `downloadable` whose bytes are clean can be forwarded into a Turn by its Material Item id. The engine resolves it from the Session's **pinned** configuration version and sends the same extracted text or native image part, recording the Question Asset id and Material Item id in the evidence; no second Artifact row or duplicate bytes are created. A non-downloadable, non-file or unscanned Material is refused.

**Evidence and pinning.** The pinned configuration version decides which Capabilities and which Material Items a Turn may use, so a mid-Session edit cannot enable Files In. The `user_prompt` Event carries the linked Artifact snapshots, so the G3 projection rebuild restores the same Artifact→Turn association from the Event log. The Session read model and the Evidence Plate print each Turn's file inputs (documents with filename/size/download, images with an inline thumbnail); the same app-signed short-lived download route serves Turn inputs. Submission attachments are unchanged.

**The accepted certificate gap.** Validation replays the text-only Reference Conversation and is not hard-gated on a file-bearing Turn: a Question may enable Files In while its Reference Conversation contains no file Turn. The execution certificate therefore prints a standing scope note whenever Files In is enabled, stating that the certificate does not cover examinee file Turns. Refusing Ready unless a reference file Turn exists was considered and rejected as too restrictive for Questions that merely allow attachments.

## Consequences

- `test:files` is the G7 extension for this slice: it drives the real upload route, engine, storage, scanner and extraction against real Postgres, captures the provider request content the Conversation runner would send (documents as text, images as native parts), and proves linking, evidence, G3 rebuild, signed download, capability/vision/flag refusals, the per-Turn cap, the OCR refusal and the certificate note — offline, with no provider key or token spend.
- The seeded demo and committed provider fixtures are unaffected: file Capabilities stay off in seeded content, so no request changes and no Asset rows are backfilled.
- File-bearing Questions need newly recorded provider fixtures if they are later added to the acceptance journey; the request content (including image parts) is part of the fixture key.
- There is no deletion or retention surface for pending Turn inputs (ADR-0018 still governs), and no arbitrary code execution or sandbox is introduced anywhere in the file path (ADR-0016).
- Skills (Phase 5, #36) reuse the same Turn transaction, Tool loop and evidence shapes rather than adding a second execution path.
