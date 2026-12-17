# ADR-0067: Question content controls and editable Conversation Prompting rubrics

**Status:** accepted (16 December 2026; tickets #389 and #390). Supersedes
[ADR-0049](0049-always-downloadable-materials.md); amends
[ADR-0057](0057-per-field-assessor-context-protocol-v5.md) (the five Prompting rubrics become
editable, with the code-owned defaults as the lock-off baseline); amended by
[ADR-0073](0073-forwardable-material-permission.md) (17 December 2026): Forwardable is an
independent per-Material permission beside Allow download. Spec:
[Question content controls and editable Prompting rubrics](../specs/question-content-controls-and-editable-prompting-rubrics.md).

## Context

Two authoring defaults from earlier waves were too rigid. Every Material download was always on
(ADR-0049), so an author could not withhold a download for a governed Material, and copying a
Question always copied all three channels. Separately, ADR-0057 fixed the five Conversation
Prompting rubrics: authors could add question-specific guidance and Deliverable rows, but could not
add, remove, reorder or retune the Prompting rows, even though the instrument is per Question and
the Assessment owns the weights.

At the same time an optional Expected output was already allowed for some Question types but the
authoring label did not say so, and copy permissions were conflated with download permissions.

## Decision

1. **Copy controls are explicit per channel, default on.** A Question stores the three
   `allowCopy` settings (`problemStatement`, `expectedOutput`, `materials`), defaulting all on. The examinee
   surfaces block selection/copy/cut/context-menu and the copy buttons where the channel is off, at
   both the statement/Expected-output side and the Material viewer; historical Questions with no
   stored settings resolve all three on.
2. **Allow download is a real per-Material setting, default off.** `MaterialDisclosure.downloadable`
   defaults off, the authoring editor exposes the per-item toggle, and the save/material/route paths
   no longer normalise it on. The admin authoring surfaces and the Session report may still show
   the text for inspection; examinee download follows the disclosure. This supersedes ADR-0049.
3. **Expected output is optional.** The authoring label reads **Expected output (optional)** and
   the field remains optional everywhere it is not structurally required (Multiple choice keeps its
   answer key).
4. **Conversation Prompting rubrics are editable by default, lockable by deployment flag.**
   `PROMPTING_CUSTOMISATION_ENABLED` (default on) lets authors add, edit, remove, reorder and
   Behaviour-tag Prompting rows like Deliverable rows, with an **Add default rubrics** action that
   adds only missing defaults and never overwrites authored rows. With the flag off the save path
   reduces Prompting rows to the five defaults (`withFixedConversationRubrics`) and the UI locks
   them; the five defaults live once in `src/lib/conversation-fixed-rubrics.ts` and the duplicate
   `data/instruments/conversation-default.json` file is deleted. Seeded Question guidance is applied
   only by the seed at creation.
5. **Zero-Prompting attempts renormalise.** Dropping all Prompting rows removes the Prompting
   dimension from the Attempt result and renormalises the surviving dimensions; stored dimension
   columns and historical Attempts are unchanged. The aggregate score is still an equal mean of the
   contributing Question results.

## Consequences

- A Material can be shown and sent to the agent but not downloaded; a Question can be taken without
  copying its statement, Expected output or Materials.
- Removing Prompting rows is a per-Question data decision; the default five are one code-owned
  baseline and lock-off remains a deployment safety switch.
- The catalogue parser carries guidance and Behaviour tags, so seeded Meeting notes guidance and
  Deliverable tags round-trip through the generated catalogue.
