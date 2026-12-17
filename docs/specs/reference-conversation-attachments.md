# Specification: reference conversation attachments (#391)

**Status:** implemented 16 December 2026. Decision:
[ADR-0068](../adr/0068-reference-conversation-attachments.md).

## Contract

`ConfigurationReferenceTurn.attachments` holds `ReferenceTurnAttachment` entries:

- `{ id: "material:<materialItemId>", source: "material", materialItemId }` — a file Material Item
  on the same Question;
- `{ id: "upload:<assetId>", source: "upload", assetId }` — a reference-only upload Asset on the
  same Question.

`normaliseReferenceAttachments` validates ids, duplicates, source/kind and capability eligibility;
the canonical fingerprint includes them. `configurationReferenceAssetIds` includes upload Assets so
the repository loads them, clone remaps them, and `question.materialAssets` carries them without
ever adding them to Material Items or examinee lists.

Eligibility: Files In required for file Material/upload attachments; Images In required for image
Materials; a forwarded Material must be a clean, examinee-visible, **Forwardable** file Material
(the same forwarding eligibility as an examinee Turn, #399); **Allow download** is irrelevant to a
reference attachment. Historical saved reference attachments remain readable; re-saving or
replaying through the gate requires Forwardable. The golden-script seed parser accepts forwarded
materials with explicit disclosure flags.

## Replay and evidence

`planReferenceTurnAttachments` builds the same text blocks and native image parts as a live Turn and
returns `ValidationReplayInputEvidence[]`. `evaluateConversationGoldenScript` adds the inputs to the
turn case and replay log; missing/unclean assets or capability gaps fail the replay with a concrete
message. `executionCertificateNotes` omits the ADR-0031 gap only when Files In is on and the
reference carries a file-bearing Turn.

## Import/export

The configuration file includes attachments and re-parses/normalises them. Import validates the
source Question and cloned Assets, refuses capability gaps and reports a clear error when the source
Question is absent. Export/import replay evidence round-trips.
