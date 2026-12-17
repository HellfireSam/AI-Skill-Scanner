# Specification: Forwardable Material permission (#399)

**Status:** implemented 17 December 2026. Decision:
[ADR-0073](../adr/0073-forwardable-material-permission.md).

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
  prompt**, and an admin Reference Turn may attach the Material. Defaults **off** (#399), independent
  of `downloadable`. The field lives in the shared Disclosure shape on every Material Item (so
  historical fallback and round-trip behave uniformly), but authoring shows it only for Conversation
  Questions and only a Conversation can attach a Material to the prompt.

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
  shown to the examinee, Files In, Images In for an image and the deployment
  `FILE_CAPABILITIES_ENABLED` gate. It never requires Allow download.
- **Download** requires Allow download and a clean Asset; it never requires Forwardable.
- The viewer renders the two actions independently, so a forwardable non-downloadable PDF (no
  preview, no download link) can still be attached. Forwarding remains by reference: the evidence
  records the Question Asset and Material Item ids and no duplicate Artifact is created.
- The server Turn-input contract refuses a non-forwardable, hidden, non-file, unclean or
  capability-disabled forward even when the Material is downloadable.

## Reference conversation

`referenceAttachmentCapabilityError` (shared by save, import and Validation replay) requires a
clean, shown-to-examinee, forwardable file Material plus Files In / Images In. Allow download is
irrelevant. Reference attachments remain admin-only and never enter the examinee Materials list.
Historical saved attachments remain readable; re-saving or replaying through the gate requires
Forwardable. The Reference conversation's **Attach to prompt** offer lists only forwardable
Materials.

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
- e2e — the **Attachable to prompt** label and tooltips, and independent Download / Attach to prompt
  actions in the Examinee View and Admin Preview.
