# ADR-0077: Single prompt Materials, Attach to prompt and Reference prompt attachments

**Status:** accepted (17 December 2026; issues #408, #409, #410). Amends
[ADR-0064](0064-one-reference-prompt.md) (one Reference prompt per Single prompt
Question), [ADR-0068](0068-reference-conversation-attachments.md) (Reference
conversation attachments) and [ADR-0073](0073-forwardable-material-permission.md)
(Forwardable Material permission). Specs:
[Forwardable Material permission](../specs/forwardable-materials.md),
[Reference conversation attachments](../specs/reference-conversation-attachments.md)
and [One Reference prompt](../specs/reference-prompt-model.md) (all amended).

## Context

ADR-0073 introduced the independent **Forwardable** Material permission, but made
it authorable and effective only on Conversation Questions. A Single prompt
Question already authors Materials and has its own replay input (the Question's
Materials) and its own Reference prompt (ADR-0064), yet an examinee could not
attach a Material to the prompt and a Reference prompt could not carry
reference-only files. That left the Single prompt unable to exercise the
file-bearing path an examinee can use.

## Decision

1. **Single prompt Materials author Forwardable (#408).** The Materials editor
   shows the same **Attachable to prompt** checkbox, tooltip and default-off
   behaviour for Single prompt and Conversation Materials, independent of **Allow
   download**. The existing contract, fingerprint and historical fallback already
   apply to every Material Item; the authoring surface now exposes the permission
   on both weighted Question Types. Answer-key Questions still author no
   Forwardable permission. Historical Single prompt configurations, exports and
   pinned Sessions without `forwardable` keep resolving it from Allow download
   without being rewritten.
2. **Single prompt Attach to prompt is governed by Forwardable plus the gates,
   not by Files In / Images In (#409).** In the Examinee View and Admin Preview a
   shown, Forwardable, clean file Material allowed by the deployment
   `FILE_CAPABILITIES_ENABLED` gate offers **Attach to prompt**; images also need a
   vision-capable pinned Model. A Single prompt does not author Files In / Images
   In, so those capabilities are not required — this is the deliberate difference
   from Conversation, where they remain required. Attaching travels by reference
   (`forwardedMaterialIds`); uploaded `attachmentIds` stay Conversation-only and
   answer-key types accept no file inputs.
3. **The Agent receives forwarded content on every Repeat Count run.** The
   extracted document text or native image parts are combined with the Question's
   existing agent input (never the examinee's prompt text, which remains the
   system role), and every Repeat Count run receives the same forwarded content.
   The Turn evidence records the forwarded inputs so the admin Session transcript
   can display them. The saved quiz answer compares both prompt text and forwarded
   Material ids, so an attachment-only change is a new saved answer and reopening
   hydrates the saved ids.
4. **The Reference prompt carries reference-only attachments (#410).**
   `QuestionConfigurationDocument.referencePromptAttachments` uses the same
   `ReferenceTurnAttachment` shape as a Reference conversation Turn: a reference
   upload stored as a reference-only Question Asset, or a forwarded Material Item
   id. Attachments enter the configuration version, fingerprint/material hash,
   save/PATCH/workbench read/export-import and clone remapping; they are
   reference-only and never become Material Items or appear to examinees.
   Eligibility is the Single prompt forwarding rule (clean, shown, Forwardable
   file Material, deployment gate) without Files In / Images In; an uploaded
   reference file is scanned/extracted like any Question Asset. The Harness
   Profile's per-Turn file limit bounds the list, and an image attachment needs a
   vision-capable Model at save, Ready and Validation replay.
5. **Validation replays the Reference prompt attachments.** The replay resolves
   the attachments into the same text blocks/native image parts as a live Turn,
   passes them to the Agent Under Test on every Repeat Count run alongside the
   existing agent input, records `ValidationReplayInputEvidence[]` on the stored
   case result, and fails with a readable case error (running no Agent) when an
   attachment is missing, unclean, ineligible, over-limit or an image without
   vision. A blank Reference prompt still leaves the Question Not Ready even when
   attachments exist, and a Single prompt never claims the Conversation Files In
   certificate gap.

## Alternatives rejected

- **Require Files In / Images In on Single prompt.** A Single prompt has no
  authoring surface for those capabilities and its examinee can only forward
  authored Materials; adding them would create a capability the live Question
  never uses. Forwardable plus the shown/clean/deployment/vision gates expresses
  the real eligibility.
- **Copy or re-upload a forwarded Material.** Forwarding stays by reference to
  the Question Asset and Material Item id, preserving provenance and avoiding
  duplicate bytes.
- **Put Reference prompt attachments in a separate store or on Test Cases.** They
  are instrument inputs with an immutable version and a fingerprint, exactly like
  Reference conversation attachments; `testCases` is the retired wrapper.
- **Show Reference prompt attachments to examinees.** They are reference-only
  replay data; examinees attach Materials themselves.

## Consequences

- Single prompt Materials round-trip Forwardable through create, save,
  workbench read, PATCH and export/import; changing it appends a configuration
  version, enters the fingerprint and drops Ready. Conversation authoring and
  runtime are unchanged.
- Single prompt examinees and Admin Preview can attach multiple eligible
  Materials within the per-Turn limit; saved answers survive attachment-only
  changes and reopening.
- A Single prompt can be validated against a file-bearing Reference prompt,
  with the replayed inputs and their provenance frozen on the certificate.
- The configuration document and exported file gain an optional
  `referencePromptAttachments` field; historical documents without it hash and
  round-trip unchanged.
- Tests cover the contract, round-trip, versioning/fingerprint/Ready,
  historical fallback, Turn-input acceptance/refusals, Repeat Count delivery,
  evidence, vision, privacy, export/import and Validation replay; e2e covers
  Single prompt authoring, Reference prompt attachments and Attach to prompt.
