# ADR-0052: Browse defaults is one global 4D rubric-field library

**Status:** accepted (9 December 2026; ticket #188, part of the rubric-authoring refresh #188–#191). Replaces the per-Question-Type **Browse defaults** library with one framework-derived list for every rubric-authoring Question Type. The seeded template, a new Question's default fields and the runtime scoring path are unchanged.

## Context

**Browse defaults** is the authoring library an Admin adds a Rubric Field from in the Scoring tab. Until now it resolved by Question Type: an Open-Ended Prompt offered the four built-in prompt elements, and a Conversation offered the constant documented catalogue's full 21 fields — the 13 template fields plus the eight opt-in ones, including the five case-specific Deliverable fields ("This case's brief") and the self-designed `conv_corrects_error` composite. The same dialog therefore promised a different inventory, a different grouping and a different total depending only on which Question Type the Admin happened to open.

Two things were wrong with that. **Provenance:** only the fields adapted for this application from Anthropic's 4D AI Fluency Framework behavioural indicators mean the same thing on another Question. A case-specific Deliverable field's description enumerates one case's facts, and the self-designed composite is not a framework indicator at all; offering either in a reusable library invites copying it onto a Question whose case facts are incompatible — the same failure ADR-0036's pilot cut rejected when it refused a per-Question library. **Consistency:** a library is a starting point, not an instrument, so its contents should not depend on the Question Type being authored.

The library is not the instrument. The seeded template and a new Question's default fields stay the constant documented template (ADR-0036 A2/A3), and the runtime keeps scoring from the pinned configuration.

## Decision

1. **One global library for every rubric-authoring Question Type.** Browse defaults offers the same list on an Open-Ended Prompt and on a Conversation; Multiple Choice has no rubric and so no library. The list is the constant documented catalogue filtered to pure framework provenance: `dimension === "prompt"` and a `sourceRef` that starts with `Anthropic's 4D Framework`. That is 15 fields — the 7 template and 8 opt-in process fields.
2. **The exclusions are the decision, not an accident.** No case-specific Deliverable field (`dimension === "output"`, "This case's brief") and no self-designed composite (`conv_corrects_error`, whose provenance starts `Self-designed`) enters the library. The library is framework-derived process fields only.
3. **Read as four competency tabs.** The dialog presents the four 4D competencies through the shared section switcher — **Delegation** 3, **Description** 6, **Discernment** 4, **Diligence** 2 — each tab carrying its field count. Within a competency the fields follow the behavioural-indicator number their provenance names (`Delegation #9` before `#10` before `#15`), not the catalogue's sort order.
4. **No per-type and no per-Question library.** The source is the constant documented catalogue; no Question key, no stored draft and no seed-authored revision (`questions/<key>/rubric.json`) enters it. The library is not a resolution seam and never becomes one.
5. **The template and the defaults do not change.** A new Question and every switch to Conversation still start from the constant template (13 fields: 8 `prompt` + 5 `output`), and the runtime still scores from the pinned database configuration, never from a catalogue file. Adding from the library still appends an independent custom field to the current Question's Prompt / Conversation dimension, with its plain-word provenance.
6. **This record supersedes ADR-0036 A2's Browse-defaults claim only.** A2 reads: "Every new Conversation Question, every switch of a Question to Conversation, and the Scoring tab's **Browse defaults** resolve the same `data/instruments/conversation-default.json`, independent of the Question key: 21 documented fields, of which 13 are the template (8 `prompt` + 5 `output`) and 8 are offered as explicit opt-in." The Browse-defaults clause — that it resolves the same 21-field catalogue — is superseded by this record. A2's constant template for a new Question and every switch, its 13/8 template/opt-in split, and A3's seed-authored revision rule all stand.

## Alternatives rejected

- **Keep the per-type libraries.** The type never determined what an Admin needed to add; it only determined which inventory the dialog happened to hold, and an Open-Ended Prompt lost the framework process fields that apply to it too.
- **Offer the whole 21-field catalogue on every Question Type.** The case-specific Deliverable fields name one case's facts and the composite is self-designed, so the library would offer fields that mean nothing on the Question being authored and encourage copying incompatible case content.
- **Ship a separate 4D library file.** Two copies of fields that already live in the constant catalogue drift silently; the filter keeps one source of truth and makes the exclusions legible in one place.
- **Group the dialog by scoring dimension.** Deliverable / Conversation is how the stored rubric is read, but the library is not stored fields: with the Deliverable fields excluded, grouping by dimension would leave one group. The framework's competencies are what an author is browsing.
- **Seed the 15-field library into the template.** The template is the instrument a new Question starts with; the library is an optional starting point for authoring. Changing the seed would change every new Question's scored fields, which this decision does not do.

## Consequences

- Browse defaults reads the same 15-field total, and the same four competency tabs, on every Question Type. The dialog no longer needs the 21-field catalogue, and no case-specific or self-designed field is offered there.
- A Question's template, stored fields, configuration version, validation and score are untouched: there is no migration, no re-seed and no revalidation.
- The library's contents and grouping are unit-tested offline (`test:scoring-editor`), including the competency order, the 3/6/4/2 counts, the pure-4D provenance and the indicator-number ordering within a tab.
- The authoring surfaces follow: the pipeline contract, the question-bank README, DESIGN.md, CONTEXT.md and ADR-0027 describe the one library instead of the per-type catalogue. ADR-0036 A2 points here for the superseded clause.

**Complements:** ADR-0036 (the Conversation instrument, whose A2/A3 template and seed decisions are unchanged), ADR-0041 (the three scoring dimensions), [conversation-scoring-rubric.md](../conversation-scoring-rubric.md) (the verbatim fields and their provenance) and [the research note](../research/conversation-assessment.md) (the 4D indicator inventory).
