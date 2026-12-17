# Specification: reference conversation attachments (#391)

**Status:** implemented 16 December 2026; extended 17 December 2026 by Single
prompt Reference prompt attachments (#410). Decision:
[ADR-0068](../adr/0068-reference-conversation-attachments.md), amended by
[ADR-0077](../adr/0077-single-prompt-materials-attachments.md).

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

A Single prompt's **Reference prompt** uses the same attachment shape in
`QuestionConfigurationDocument.referencePromptAttachments` (#410). It deliberately differs from the
Reference conversation: it does not require Files In / Images In, enforces the Harness Profile's
per-Turn file limit, and an image attachment needs a vision-capable Model at save, Ready and
Validation replay. Its reference-only uploads and forwarded Materials enter the configuration
fingerprint/material hash, export/import and clone like the Conversation's, and never appear to
examinees. A blank Reference prompt stays Not Ready for Validation even with attachments.

## Replay and evidence

`planReferenceTurnAttachments` builds the same text blocks and native image parts as a live Turn and
returns `ValidationReplayInputEvidence[]`. `evaluateConversationGoldenScript` adds the inputs to the
turn case and replay log; missing/unclean assets or capability gaps fail the replay with a concrete
message. `executionCertificateNotes` omits the ADR-0031 gap only when Files In is on and the
reference carries a file-bearing Turn.

`planReferencePromptAttachments` does the same for a Single prompt's Reference prompt: Validation
adds the text/image input to the Agent Under Test input on every Repeat Count run, freezes the
evidence on the stored case result, and fails the case with a readable error (without running the
Agent) when an attachment is missing, unclean, ineligible, over the per-Turn limit or an image on
a non-vision Model. A Single prompt never claims the Conversation Files In certificate gap.

## Import/export

The configuration file includes attachments and re-parses/normalises them. A
`pfe-question-config/2` file embeds every referenced upload Asset's bytes and import recreates
them on the new Question without the source Question; a legacy `pfe-question-config/1` file
validates the source Question and cloned Assets and reports a clear error when the source or an
Asset id is absent. Import refuses capability gaps. Export/import replay evidence round-trips.
For a Single prompt the same file carries `referencePromptAttachments`; an imported or cloned
Question remaps reference-only upload Assets to its own rows (#426, ADR-0084).
