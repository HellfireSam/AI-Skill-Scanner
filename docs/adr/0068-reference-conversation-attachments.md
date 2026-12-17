# ADR-0068: Reference conversation attachments

**Status:** accepted (16 December 2026; ticket #391). Amends
[ADR-0031](0031-file-capability-enforcement-and-turn-inputs.md) and
[ADR-0057](0057-per-field-assessor-context-protocol-v5.md); amended by
[ADR-0073](0073-forwardable-material-permission.md) (17 December 2026): Reference attachment
eligibility uses the Material's Forwardable permission and Allow download is irrelevant. Spec:
[Reference conversation attachments](../specs/reference-conversation-attachments.md).

## Context

A Conversation's Reference Conversation is the replay a Validation runs to certify Ready. With the
Files In capability (ADR-0031), a live examinee can forward a Material or upload a file as a Turn
input; a Reference Conversation could only send text, so a replay could not exercise a
file-bearing Turn or certify a Question whose core task depends on forwarding its case Material
(Meeting notes → action list, #396).

## Decision

1. **A Reference Turn may carry attachments.** `ConfigurationReferenceTurn.attachments` and the
   Golden Script turn `attachments` accept forwarded **Material Items** (`material:<materialItemId>`)
   and reference-only **upload Assets** (`upload:<assetId>`). The configuration normaliser resolves
   them against the Question's Materials and Assets and folds them into the configuration
   fingerprint; the export/import file carries them and clone remaps upload Assets to the clone's
   own Asset rows.
2. **Validation replay exercises them like live Turn inputs.** `planReferenceTurnAttachments` builds
   the same text blocks and native image parts a live Forwarded-Material / upload Turn would send
   and records `ValidationReplayInputEvidence[]` on the turn case and replay log. The replay fails
   loudly when a referenced Material or Asset is missing, unclean, or when the Question's Files In /
   Images In capability does not support the attachment.
3. **Reference attachments follow the Forwardable permission; download is irrelevant.** Forwarding
   requires a clean, shown-to-examinee, forwardable file Material plus the matching file capability
   (`inAgentContext` is not required). This amends the download-dependent wording of ADR-0031 for
   reference turns; [ADR-0073](0073-forwardable-material-permission.md) makes the permission
   explicit. Meeting notes (#396) is seeded with Forwardable on and Allow download off (#399).
   Historical saved attachments remain readable; re-saving requires Forwardable.
4. **Certificate gap accounting is accurate.** The ADR-0031 certificate-gap note is omitted only
   when Files In is on **and** the Reference Conversation actually carries a file-bearing Turn; a
   Question with Files In and a text-only reference still shows the gap.
5. **Live examinee Turn inputs are unchanged.** Reference attachments never imply a Material was
   actually attached by an examinee; they prove compatibility during the replay.

## Consequences

- A Conversation that requires a file input can be validated and Ready without a live examinee
  fixture, and the resulting evidence names the exact artifact inputs.
- Reference-only upload Assets remain on `question.materialAssets` but never become Material Items or
  appear in the examinee Materials list.
