# Assessor context gating

**Status:** **accepted and implemented** · 10 December 2026 · related UIUX ticket
**T-20261210-002** (Conversation rubric model: five locked binary rubrics and opt-in
question context). Implemented by #281–#284, #287, #289, #292; durable decision:
[ADR-0057](../adr/0057-per-field-assessor-context-protocol-v5.md). The live contract is
`src/lib/judge/conversation-payload.ts` and `src/lib/judge/protocol-v4.ts`
(`CONVERSATION_JUDGE_PROTOCOL_VERSION = 5`); the per-field contract is pinned by
`npm run test:assessor-context` and the regenerated fixtures. The open questions at the
end are resolved below.

## Decision

The assessor model no longer receives the problem statement and every Material globally.
Context is **per rubric field** and **opt-in**: a field's instructions carry only what the
author inserted into that field's guidance (Conversation rubrics) or its Assessment
criteria (Deliverable fields).

- Conversation rubric fields are the five locked Yes/No rubrics. Each has an optional
  per-Question guidance box. Empty means the assessor receives the locked description and
  the conversation only; identifiers (`{{questionContext}}`, `{{materials}}`, an exact
  Material title) expand to that content inside the field's instructions.
- Deliverable fields keep their authored Assessment criteria and the submission. Their
  criteria may embed the same identifiers; they no longer receive global Materials.
- The submission is always available to the assessor (the Deliverable dimension needs it).
- The box and criteria are never shown to the examinee. Editing any of them creates a new
  immutable configuration version, drops Ready and requires revalidation.

## Why

1. It makes the disclosure rule explicit and inspectable: the author decides exactly which
   case context the assessor may use for each rubric, rather than every rubric implicitly
   seeing every Material.
2. It removes an inconsistent bias: a rubric that mentions "the Materials" without the
   author pointing at the relevant one asks the assessor to infer which Material matters.
3. It keeps the five rubric descriptions stable and context-free, so they can be managed
   centrally later without per-Question rewriting.

## Contract changes (implementation consequence)

- `prepareConversationJudgePayload` currently puts `question.statement` and every Material
  into `configuration`. The payload must instead carry, per field, the **resolved**
  instructions (locked description + rendered guidance/criteria) and must not carry the
  global statement/materials.
- The judge protocol version increments and `judge_engine.py`'s field-spec/prompt assembly
  changes accordingly. Prompt rules: context may be used only where the field's
  instructions include it; the transcript is evidence, inserted context is not.
- Committed conversation/replay fixtures embed the old global shape. They need
  regeneration (or a tolerant replay path) before the offline suites can replay.
  Fixture regeneration is an explicit implementation task, not a side effect.
- Validation continues to require every configured field to be elicited, except that a
  fixed Conversation rubric — which always has an occasion — is scored 0 when the assessor
  marks it `not elicited` instead of failing the certificate (ADR-0053 amendment). An empty
  guidance box on a context-dependent rubric will normally surface as a `not elicited`
  failure; there is no second hard gate (no "must insert an identifier" check at Ready).

## Alternatives rejected

- **Keep global context and instruct the assessor to ignore it for some rubrics.** The
  model still sees the whole case; "empty = no context" would be a prompt convention, not a
  payload guarantee.
- **Make context global but filter by rubric at render time.** Same payload problem; the
  filtering rule would still be invisible to the author.

## Resolved at implementation

- **Protocol version:** 5. The payload carries `configuration.fields[]`; each field's
  `description` is the resolved instructions (locked description + rendered guidance /
  criteria), and no `statement` or `materials` key exists. `workers/judge/main.py` accepts
  versions 2, 4 and 5; the response contract is unchanged from v4.
- **Stored evidence:** the frozen result stores the verdicts, Turn anchors, quotes and
  per-field commentary; the *resolved instruction string* is referenced through the
  pinned configuration version rather than duplicated in the evidence.
- **Regeneration scope:** every committed Conversation judge and validation fixture
  (`data/conversation-assessment-fixtures/`, one-off transform
  `scripts/remap-conversation-fixtures-default-rubric.ts`), with one frozen pre-fix recording kept
  only as the versioned historical reader's input. The seed and replay seams never alias or
  synthesise a verdict.
- **Grandfather/reseed:** stored versions keep their rows; the next save forces the fixed
  model and a one-off reseed converts a bank — see
  [conversation-instrument-reseed.md](../conversation-instrument-reseed.md).
