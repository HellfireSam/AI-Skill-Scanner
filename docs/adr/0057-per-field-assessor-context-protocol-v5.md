# ADR-0057: Per-field assessor context and the fixed five-rubric instrument (protocol v5)

**Status:** accepted (10 December 2026; UIUX ticket T-20261210-002, implementation Amended by [ADR-0067](0067-question-content-controls-and-editable-prompting-rubrics.md) (editable Prompting rubrics when customisation is on) and [ADR-0068](0068-reference-conversation-attachments.md) (Reference Turn attachments).
#281/#282/#283/#284/#287/#289/#292). Spec:
[docs/specs/assessor-context-gating.md](../specs/assessor-context-gating.md) (accepted).
Amends [ADR-0036](0036-conversation-assessment-instrument.md) and the judge-protocol
record [ADR-0047](0047-judge-protocol-v4.md). Supersedes ADR-0036's pilot-cut instrument
model (one constant documented template of thirteen fields, per-Question revisions,
every configured field required) and ADR-0052's 15-field Browse-defaults library.

## Context

The pilot-cut instrument let every configured rubric see the same global context: the
question statement and every Material entered the assessor payload
(`configuration.statement`, `configuration.materials`), and every rubric was implicitly
allowed to use all of it. That created three problems:

1. **It hid the disclosure decision.** The author could not say which case context a
   particular rubric may use. A rubric that mentions "the Materials" without pointing at
   the relevant one asked the assessor to infer which Material mattered.
2. **It biased the rubric.** The five process rubrics were meant to be stable,
   context-free behaviours; feeding them the whole case made a rubric's meaning depend on
   the Question it was attached to.
3. **It made the instrument hard to manage.** The default template carried thirteen
   enabled fields (eight prompt, five output) and eight more opt-in; a Question could
   tailor or add rows, so two Conversation Questions did not score the same behaviours.

The review ticket (T-20261210-002) confirmed a simpler model: five locked Conversation
rubrics with opt-in per-Question guidance, a Deliverable dimension authored per Question,
and an assessor that receives only what a field's instructions insert.

## Decision

1. **Five fixed Conversation rubrics.** Every Conversation Question carries exactly five
   locked boolean rubrics, weight 1 each, in fixed order: **Prompt Clarity**, **Context
   Sufficiency**, **Instruction Structure**, **AI Output Validation** and **Audience
   Defined** (the issuer's A1–A5 instrument). Titles, descriptions, rules, targets,
   weight, dimension and provenance are locked; the only per-Question authoring is an
   optional **question-specific guidance** note. The set lives in code
   (`src/lib/conversation-fixed-rubrics.ts`) and as data
   (`data/instruments/conversation-default.json`), so the seed path and the save path
   agree, and one shared normalisation (`withFixedConversationRubrics`) reduces any
   submitted/stored prompt rows to the fixed five.
2. **The Deliverable dimension has no platform default.** A Question authors its own
   case-specific Deliverable fields; a Conversation with configured rubrics and zero
   Deliverable fields is **Not Ready** ("Add at least one Deliverable rubric field before
   validating."). The demo seed authors one row for the frozen legacy Question so the
   offline bank stays Ready; that is demo authoring, not a default. A stored
   **pre-instrument** Question with no rubric fields at all is the one documented
   exception: it keeps ADR-0036's historical unscored path until its next save forces the
   fixed model (the save path always writes the fixed five).
3. **Assessor context is per field and opt-in (protocol v5).** The payload no longer
   carries the global statement or Material list. Each field's `description` in the
   payload is its **locked description plus that Question's guidance** (Conversation
   rubrics) or its **authored Assessment criteria** (Deliverable fields), with template
   identifiers (`{{questionContext}}`, `{{materials}}`, an exact Material title) resolved
   **into that field's instructions only**. Empty guidance means the assessor receives
   the locked description and the conversation; nothing is inferred from elsewhere. The
   submission is always available (the Deliverable dimension needs it).
4. **The judge protocol increments to version 5.** The response contract is unchanged
   from v4 (value, elicited state/reason, Turn anchor and verbatim quote for a positive
   Conversation verdict, Submission evidence for a Deliverable verdict, the per-field
   commentary). The version bump names the request-shape change: per-field instructions
   instead of global context. The Python worker accepts versions 2, 4 and 5; the validated
   reader accepts v4 responses so stored historical evidence and committed v4 recordings
   keep rendering (one versioned historical reader, never a per-seed alias).
5. **Committed fixtures are regenerated, not aliased.** The one-off transform
   `scripts/remap-conversation-fixtures-default-rubric.ts` re-derives every fixture from the
   pre-#287 recording with a **semantic** source per rubric (Prompt Clarity ← goal,
   Context Sufficiency ← missing-context, Instruction Structure ← format, AI Output
   Validation ← verification, Audience Defined ← audience), preserving each verdict's Turn
   anchor, verbatim quote and evidence, and moves responses to protocol v5. A rubric that a
   recording never judged is stored as not elicited with a reason, never fabricated; the
   synthetic protocol fixture's three never-recorded rubrics are authored from its own
   recorded Active Path and say so. The seed and fixture-replay seams return exactly the
   recorded data and a stale recording fails loudly. The frozen pre-fix payload/response is
   kept only as the historical reader's test input. These fixtures remain recorded-shape
   placeholders: re-record them against a live judge before a live pilot.
6. **Existing Questions are grandfathered, then reseeded.** Stored configuration versions
   are immutable and keep their rows; the next save forces the fixed model, and a one-off
   reseed path converts a whole bank (see
   [conversation-instrument-reseed.md](../conversation-instrument-reseed.md), #289).

## Alternatives rejected

- **Keep global context and instruct the assessor to ignore it for some rubrics.** The
  model still sees the whole case; "empty = no context" would be a prompt convention, not
  a payload guarantee.
- **Filter global context at render time by rubric.** Same payload problem, and the
  filtering rule would be invisible to the author.
- **Make the five rubrics editable per Question.** Then two Questions score different
  behaviours under the same names and a future central rubric library has nothing stable
  to manage. The per-Question need is context, not different rubric wording, and guidance
  covers it.
- **Ship a Deliverable default in the template.** A case-specific Deliverable row names
  one case's facts; copying it onto another Question would score facts the case does not
  contain. The gate makes authoring explicit.
- **Let the seed alias legacy keys at replay time.** An alias makes a stale fixture look
  green while the real payload has a field the recording never judged; the resulting
  evidence is fabricated. Regenerating the fixtures kept the offline suites meaningful.

## Consequences

- The assessor payload is smaller and auditable: what the author inserted is exactly what
  the assessor sees per field. The configuration fingerprint includes the guidance, so
  editing it appends a version and drops Ready until revalidation.
- Every Conversation Question scores the same five behaviours; differing case content is
  expressed in guidance and Deliverable criteria, not in process-rubric wording.
- A Question with no Deliverable field is Not Ready until an author adds one. The demo
  seed and the reseed path author one for the legacy bank.
- The worker must be v5 before web sends v5 payloads; the worker still reads v2/v4
  requests, and stored v4 evidence stays readable. Deployment order and rollback are in
  [deployment-notes.md](../deployment-notes.md).
- Offline suites changed meaningfully: `test:conversation-assessment` and
  `test:validation` assert the fixed five on regenerated fixtures; `test:assessor-context`
  pins the per-field payload contract, the Ready gate and the unchanged weighted arithmetic
  without any recorded fixture.
