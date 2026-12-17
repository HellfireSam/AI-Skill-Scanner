# ADR-0082: The answer-key family carries no Materials

**Status:** accepted (17 December 2026; ticket #421). Amends
[ADR-0074](0074-ordering-question-type-and-the-answer-key-family.md) for the
answer-key family's Materials and [ADR-0028](0028-material-items-assets-and-pinning.md)
for Material scope: Materials belong to the weighted Question Types (Single prompt and
Conversation) only. Specs:
[Materials as files](../specs/materials-as-files.md) and
[Question content controls](../specs/question-content-controls-and-editable-prompting-rubrics.md)
(the ticket stack #413/#421).

## Context

[ADR-0074](0074-ordering-question-type-and-the-answer-key-family.md) defined the
answer-key family (Multiple choice and Ordering) and gave it **examinee-only
Materials**: the family had no Agent Under Test, so Materials had no agent channel
but were still authored, snapshotted, exported, imported, pinned on Sessions and
rendered on the examinee problem screen (#265, #400). That kept a second Materials
shape beside the weighted configuration document and made the Question tab,
read models, readiness, configuration files and engine carry a channel that an
answer-key Question can never use.

The product decided that Multiple choice and Ordering author **no Materials**. The
Problem statement and Expected output remain authored on every Question Type; an
answer-key Question simply has no supporting Material Items.

## Decision

1. **Answer-key Question Types author no Materials.** Multiple choice and Ordering
   offer no Materials editor in the Question tab and no Materials **Allow copying**
   control. The shared Material Item contract still belongs to Single prompt and
   Conversation, where the two channels, Allow download and Forwardable remain
   unchanged. The admin Material authoring routes (file upload, authored text
   material, text replace) refuse an answer-key Question.
2. **Answer-key config files, snapshots, read models, readiness, the engine and
   examinee payloads ignore Materials.** An answer-key Question's `materials` read as
   an empty list with no resolved Material Assets, and its Task Scope, agent
   context, readiness, Session payload, Session report and examinee view carry
   none. Export never writes Materials; a legacy file that still has answer-key
   top-level `materials` imports without retaining them, and a topology that puts
   Materials on a weighted file remains invalid. New answer-key configuration
   snapshots omit the legacy top-level `materials` field entirely.
3. **Existing stored answer-key Materials are retained inert, not migrated.** The
   already-stored configuration version rows keep their immutable snapshot bytes
   (including any legacy answer-key `materials`) and no destructive migration runs.
   Every read ignores them, and the next save of that Question appends a
   Materials-free configuration version, so the current version no longer carries
   them. Legacy Materials already embedded in an older pinned version stay readable
   as history and are never shown or delivered.
4. **Problem statement and Expected output stay authored.** An answer-key Question
   still authors and renders its Problem statement, Expected output (optional) and
   Rationale, and its answer-key editor (Answer options or Ordering items).

## Alternatives rejected

- **Keep examinee-only Materials for the answer-key family.** The second Material
  shape existed only for a channel no future answer-key capability needed; the
  product decided the family carries none.
- **Migrate or delete stored answer-key Materials.** Rewriting historical
  configuration versions is destructive and would break the immutable-version
  contract; ignoring them on read and clearing them on the next save preserves
  history honestly.
- **Reject legacy files that carry answer-key Materials.** The ticket requires
  legacy files with them to import without retaining them; stripping keeps the
  file format compatible.
- **Remove Materials from weighted Question Types too.** Single prompt and
  Conversation still use Materials for the examinee and the Agent Under Test.

## Consequences

- An answer-key Question's configuration surface, file, snapshot, read model,
  readiness, engine and examinee payload no longer have a Materials branch; the
  retired answer-key Materials gate and title rules are gone.
- A legacy stored answer-key Question reads as having no Materials, and its next
  save records a Materials-free version while the old version row keeps its bytes.
- Single prompt and Conversation keep their Materials authoring, channels,
  permissions, exports, snapshots, readiness gates and Agent-context rendering.
