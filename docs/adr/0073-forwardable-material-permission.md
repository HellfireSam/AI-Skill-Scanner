# ADR-0073: Forwardable is an independent Material permission

**Status:** accepted (17 December 2026; ticket #399). Amends
[ADR-0028](0028-material-items-assets-and-pinning.md),
[ADR-0031](0031-file-capability-enforcement-and-turn-inputs.md),
[ADR-0067](0067-question-content-controls-and-editable-prompting-rubrics.md) and
[ADR-0068](0068-reference-conversation-attachments.md). Spec:
[Forwardable Material permission](../specs/forwardable-materials.md).

## Context

ADR-0067 made **Allow download** a real per-Material setting defaulting off, but the Turn-input
contract still used that same flag as the permission for **Attach to prompt**: a Material could only
be forwarded when it could also be downloaded. That conflated two different decisions. A governed
case file might be attachable to the prompt for the Agent to read while its original download stays
withheld (the seeded Meeting notes Material, #396), and a downloadable file need not be attachable.
Admin Reference Conversation attachments had the same ambiguity: ADR-0068 deliberately ignored the
download permission, but there was no authored permission for whether a Material was eligible to be
attached.

## Decision

1. **Forwardable is its own per-Material permission.** `MaterialDisclosure.forwardable` sits beside
   `downloadable`, defaults **off** for a new Material Item, and is authored with the **Attachable to
   prompt** toggle (with an explanatory info tooltip; **Allow download** carries its own tooltip) on
   Conversation Questions. The field rides in the shared Disclosure shape on every Material Item so
   historical fallback and round-trip behave uniformly, while only a Conversation exposes the
   authoring toggle and can attach to the prompt. The examinee and Admin Preview action reads
   **Attach to prompt**; the two permissions work in either combination, including both off and both
   on.
2. **Historical records resolve it without being rewritten.** A configuration snapshot, export/import
   or pinned Session that predates `forwardable` resolves Forwardable from Allow download (the old
   rule). No migration rewrites stored versions; new saves and exports carry the explicit Boolean.
   Forwardable is an instrument input: changing it appends a configuration version, enters the
   configured fingerprint and drops Ready. The canonical fingerprint omits Forwardable when it equals
   Allow download, so a historical snapshot and an explicit no-op save keep the same fingerprint and
   a Ready certificate is not disturbed by the representation change.
3. **Forwarding requires Forwardable, not download.** The Turn-input contract accepts a clean,
   shown-to-examinee, forwardable file Material — including a PDF with no viewer preview — even when
   Allow download is off, and refuses a non-forwardable, hidden, non-file or unclean Material even
   when Allow download is on. It still requires Files In, Images In for images, and the deployment
   file-capability gate. Forwarding remains by reference: no download or re-upload step and no
   duplicate Artifact.
4. **Reference Turns use the same eligibility.** An admin Reference Conversation attachment requires
   a clean, shown-to-examinee, forwardable file Material plus the matching file capability; Allow
   download is irrelevant. Reference attachments stay admin-only and are never shown to examinees.
   Historical saved Reference attachments remain readable, while re-saving or replaying them through
   the gate requires Forwardable.
5. **Seed declarations are explicit.** Every seed manifest Material declares `forwardable`
   explicitly. Download-on workflow Materials stay forwardable; Meeting notes M1 is forwardable with
   Allow download off so its Reference Turn 1 attachment stays valid and examinees can attach it to
   the prompt without downloading. Seeded Validation certificates are refreshed; seed counts do not
   change.

## Alternatives rejected

- **Keep download-implies-forward and add only a warning.** It still forces a download capability on
  every attachable Material and gives no way to author the Meeting notes combination.
- **Make Allow download imply Forwardable, or the reverse.** The two permissions answer different
  governance questions, and the product needs each independent combination.
- **Rewrite historical snapshots to add the field.** That would strand pinned Sessions, churn
  certificates and rewrite records that are meant to explain what a Session started with.
- **Require an unconditional `forwardable` in the stored shape.** Historical exports, imports and
  pinned configurations would be refused instead of resolving the old rule.

## Consequences

- A Material can be attached to the prompt without being downloadable; a downloadable Material need
  not be attachable; Download and Attach to prompt render independently in the Examinee View and
  Admin Preview.
- The Materials editor shows **Attachable to prompt** for Conversation Questions with a hover/focus
  info tooltip, and **Allow download** has a matching tooltip; both default off.
- The configuration create, save, workbench read, PATCH, export/import and fingerprint paths
  round-trip Forwardable; Authoring text Materials carry it through their route.
- Tests and e2e cover the defaults, historical fallback, round-trip, independent Download/Attach
  behaviour, the Turn-input contract (including PDF/no-preview), Reference eligibility and the
  seeded Meeting notes combination.
