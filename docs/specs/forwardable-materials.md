# Specification: Forwardable Material permission (#399)

**Status:** implemented 17 December 2026; extended by #408 (Single prompt
authoring), #409 (Single prompt Attach to prompt) and #410 (Single prompt
Reference prompt attachments). Decision:
[ADR-0073](../adr/0073-forwardable-material-permission.md), amended by
[ADR-0077](../adr/0077-single-prompt-materials-attachments.md).

## Contract

Every Material Item's Disclosure carries two independent permissions beside the two channels:

```json
{
  "shownToExaminee": true,
  "downloadable": false,
  "forwardable": true,
  "inAgentContext": true
}
```

- `downloadable` — **Allow download**: the Examinee View and Admin Preview offer Download and a
  signed `downloadUrl`; admin authoring and the admin Session report can always download for review.
  Defaults **off** (#389).
- `forwardable` — **Attachable to prompt**: the Examinee View and Admin Preview offer **Attach to
  prompt**, an admin Reference Turn may attach the Material, and a Single prompt's Reference prompt
  may attach the Material. Defaults **off** (#399), independent of `downloadable`. The field lives
  in the shared Disclosure shape on every Material Item (so historical fallback and round-trip
  behave uniformly), and both weighted Question Types — Conversation and Single prompt — author it
  (#408); answer-key Questions have no agent and author no Forwardable permission.

A historical configuration snapshot, export/import or pinned Session without `forwardable`
resolves it from `downloadable` (the old rule) and is not rewritten. New authoring paths (the
Materials editor and the text-material route) always write the flag explicitly and default it off;
the fallback exists for a configuration document or export that predates #399.
`normaliseMaterialItems` stores the resolved Boolean on a save; `resolveMaterialForwardable` does
the runtime fallback. The
canonical fingerprint omits `forwardable` when it equals `downloadable`, so a no-op save of a
historical record keeps its hash and Ready; when the two differ, Forwardable enters the fingerprint
and changing it appends a configuration version and drops Ready.

The configuration-file shape accepts an absent `forwardable` (historical export) and a Boolean when
present. The seed manifest parser requires an explicit `forwardable` Boolean on every Material
declaration.

## Examinee / Admin Preview behaviour

- **Attach to prompt** requires the item's resolved Forwardable, a clean file Asset, the item being
  shown to the examinee and the deployment `FILE_CAPABILITIES_ENABLED` gate. It never requires
  Allow download. A Conversation additionally requires its authored Files In (and Images In for an
  image) capability; a Single prompt authors no Files In / Images In, so Forwardable plus those
  gates is sufficient (#409). An image still requires a vision-capable pinned Model.
- **Download** requires Allow download and a clean Asset; it never requires Forwardable.
- The viewer renders the two actions independently, so a forwardable non-downloadable PDF (no
  preview, no download link) can still be attached. Forwarding remains by reference: the evidence
  records the Question Asset and Material Item ids and no duplicate Artifact is created.
- The server Turn-input contract refuses a non-forwardable, hidden, non-file, unclean or
  capability-disabled forward even when the Material is downloadable. On a Single prompt it accepts
  forwarding without Files In / Images In, enforces the per-Turn file limit and refuses images
  without a vision-capable pinned Model. Uploaded `attachmentIds` remain Conversation-only.

## Single prompt runtime

A Single prompt Turn forwards eligible Materials by reference (`forwardedMaterialIds`). The Agent
Under Test receives the extracted document text or native image parts alongside the Question's
existing agent input on every Repeat Count run, separate from the examinee's prompt text (which
stays the system role). The Turn evidence records the forwarded inputs, and the saved quiz answer
compares both the prompt text and the forwarded Material ids so an attachment-only change is a new
saved answer (#409). An answer-key Question type accepts no file inputs.

## Reference attachments

`referenceAttachmentCapabilityError` (shared by save, import and Validation replay) requires a
clean, shown-to-examinee, forwardable file Material. For a Conversation it also requires Files In
(and Images In for an image); a Single prompt's Reference prompt deliberately skips those authored
capabilities and instead enforces the deployment gate, its Harness Profile per-Turn file limit and
a vision-capable Model for images (#410). Allow download is irrelevant. Reference attachments
remain admin-only and never enter the examinee Materials list. Historical saved attachments remain
readable; re-saving or replaying through the gate requires Forwardable. The Reference conversation's
and Single prompt Reference prompt's **Attach to prompt** offers list only forwardable Materials.

## Seed

Manifest Material declarations are explicit. Download-on workflow Materials keep
`forwardable: true`; **Meeting notes** M1 is `forwardable: true` with `downloadable: false`, so its
Reference Turn 1 attachment remains valid and examinees can attach it to the prompt without
downloading. Seeded Validation certificates are refreshed; seed counts are unchanged.

## Coverage

- `test:materials` — defaults, historical fallback, normalisation, fingerprint/version/Ready
  participation, workbench read, answer-key round-trip.
- `test:materials-files` — text-material route round-trips independent Download/Forwardable.
- `test:configuration` — save, workbench read, PATCH, export/import and historical export fallback.
- `test:files` — independent Download/Attach for files and images, PDF/no-preview, server refusals,
  Reference attachment eligibility and historical saved attachment readability.
- `test:question-bank` / `test:persistence` — explicit seed declarations and the Meeting notes seed.
- `test:files` — Single prompt Forwardable authoring/versioning/fingerprint/historical fallback,
  Attach to prompt runtime (Repeat Count, evidence, all refusals, deployment gate, vision) and
  Reference prompt attachment save/privacy/replay/evidence/limits/vision (#408/#409/#410).
- `test:configuration` / `test:authoring-draft` — Reference prompt attachment contract, fingerprint,
  configuration-file shape and draft authoring round-trip.
- e2e — the **Attachable to prompt** label and tooltips, independent Download / Attach to prompt
  actions in the Examinee View and Admin Preview, and Single prompt Forwardable authoring,
  Reference prompt attachments and Attach to prompt.
