# Specification: Question content controls and editable Prompting rubrics (#389, #390)

**Status:** implemented 16 December 2026. Decision:
[ADR-0067](../adr/0067-question-content-controls-and-editable-prompting-rubrics.md).

## Copy controls

A Question stores `allowCopy: { problemStatement, expectedOutput, materials }`, each boolean,
default all true. Historical Questions without the object resolve all true. The normaliser, parser, export file,
import, repository write and configuration fingerprint carry it. An answer-key Question
(Multiple choice or Ordering) authors only the Problem statement and Expected output
controls and has no Materials (#421, [ADR-0082](../adr/0082-answer-key-family-no-materials.md)).

Examinee behaviour: when a channel is off, selection/copy/cut and the context menu are blocked for
that content; the Material viewer's copy button and keyboard copy are disabled and an explicit
notice explains the restriction. Admin authoring and Session reports remain copyable.

## Materials download

`MaterialDisclosure.downloadable` defaults **off**. The authoring editor has a per-item **Allow
download** toggle; the material contract, text-material route, save normaliser and draft no longer
force it on. Examinee download/action buttons follow the flag; text content still renders for
reading. **Forwardable** is a separate per-Material permission beside it (#399); see
[Forwardable Material permission](forwardable-materials.md).

## Expected output

The authoring label is **Expected output (optional)**; it stays optional wherever structurally
allowed.

## Editable Prompting rubrics

- `PROMPTING_CUSTOMISATION_ENABLED` defaults on; an explicit falsey value (`off`, `false`, `0`,
  `no`) locks Prompting.
- Lock-off: Prompting rows are the five defaults from `src/lib/conversation-fixed-rubrics.ts` in
  fixed order; save/rollback normalise submitted Prompting rows (`withFixedConversationRubrics`).
- Lock-on: Prompting rows are editable like Deliverable rows — add, remove, reorder, retune target,
  edit criteria and set Behaviour. **Add default rubrics** appends only missing defaults and never
  overwrites existing rows.
- The five default Prompting rows keep their default key mapping and seeded guidance is applied only
  by the seed. The duplicate conversation-default JSON catalogue is deleted; the catalogue derives
  from code and carries guidance/Behaviour.
- Dropping every Prompting row removes the Prompting dimension from the Attempt result and
  renormalises the surviving dimensions; historical stored scores are never rewritten.
