# Question config v2 — identifiers, optional system prompts and single-prompt guardrails

**Status:** **accepted** · 12 December 2026 · related UIUX ticket **T-R1-273** (Question
configuration — three config views with materials, guardrails, system prompts and rubric
display). Accepted with the round-9 confirmation of T-R1-273; implementation issues carry this
spec link, and the durable decision moves to an ADR when the behaviour ships.

## Decision

Four contract changes sit behind the round-6 Question-configuration surfaces.

### 1. The problem-statement template variable is `{{problemStatement}}`

- New authoring emits **`{{problemStatement}}`**. The UI no longer offers
  `{{questionContext}}`.
- **`{{questionContext}}` stays a read-only legacy alias** for saved configurations and
  historical pinned templates: a stored prompt that uses it keeps resolving to the problem
  statement. It is never written by the editor again.
- **`{{materials}}` is unchanged.**
- **Reserved Material titles** are the reserved template variables: `materials`,
  `problemStatement`, and the legacy `questionContext`. A Material title may not use one of
  these, may not contain `{` or `}`, and must be unique within the Question. The reflection
  the UI shows is the save-path rule, not a UI-only rule (it already is for
  `materials`/`questionContext`; the rename extends it).

### 2. `{{materials}}` resolves every in-agent Material to its agent form

Resolved at the point the template runs, in authored order, joined by a blank line:

- Text, Markdown, JSON, HTML, CSV/TSV, XLSX, PDF and DOCX Material → the extracted text
  under a `--- File: <filename> (<mime>) ---` header. Extraction formats are the existing
  pipeline's; the mock shows the resulting block, it does not define extraction.
- Image Material → `--- Image: <filename> (<mime>) ---` followed by the native-attachment
  note; the bytes travel to a vision-capable model as an image part (the engine already
  refuses image context when the model declares no vision).
- Material flagged out of the agent context is never included; with no shared Material the
  variable resolves to empty. This is the shipped contract, named here because the review
  now shows the resolved text.

### 3. The system prompt is optional on Conversation and Single prompt

- Both weighted Question types store an optional system prompt. **Absent/empty means no
  system prompt is sent** — the agent runs with its default behaviour; there is no empty
  system message.
- When present it is the shipped system-prompt template: identifiers resolve before the
  agent sees it, and it is still subject to the Question's guardrails.
- Multiple choice has no agent and no system prompt.

### 4. Single prompt gains guardrails on submission

- The examinee's Single prompt submission is checked **before the agent runs**: prompt
  injection first, then the Question's relevance scope, with the shipped confidence
  thresholds. The relevance scope may use Material and question-variable identifiers,
  resolved before the check.
- A failed check **rejects the submission** with the check's reason, keeps the examinee's
  prompt text in the editor for revision, and sends nothing to the agent. The examinee can
  edit and resubmit without losing work.
- A passing check runs the agent exactly once and produces the output that is scored.
- Conversation keeps its per-message guardrail behaviour; this decision only defines the
  single-shot submission seam.

## Constraint that does not change

Token Efficiency scoring is unchanged: `score = clamp(target ÷ max(tokens, 1), 0, 1) × 100`,
so at or under the target scores 100 and twice the target scores 50. The round-6 UI change
is only that the formula is surfaced in an info hint; the validation that the target must be
less than or equal to the Session token limit also stands even though the visible helper
line was removed.

## Why

- One identifier vocabulary is needed now that the same fields are authored for two question
  types; `questionContext` is an internal name, `problemStatement` is the product's word.
- Material titles are template identifiers, so the reserved names must match the variables
  the runtime understands — including the legacy alias, or a saved configuration could
  shadow it.
- The Single prompt needs the same guardrail model as Conversation now that it has a system
  prompt and a submission seam; a silent failure or a lost prompt would be worse than the
  rejection.
- The mock already renders resolved Material text; the display is only honest if the contract
  says what every format contributes.

## Alternatives rejected

- **Drop `questionContext` entirely.** Would break saved configurations and pinned templates;
  a read-only alias is cheaper than a migration wave.
- **Emit `problemStatement` only in the UI and keep the runtime on `questionContext`.** Two
  names in one contract; the rename would leak on the first export.
- **Make the system prompt required again for Conversation.** Optional is the issuer's
  decision for both weighted types; the guardrails do not depend on it.
- **Warn on a failed Single prompt submission instead of rejecting it.** The agent run would
  be unguarded and the scoring would not match the shipped guardrail model.
- **Block image Materials in the agent context.** They already work as native image parts on
  a vision model; the display just names the form.

## Implementation consequences / open questions

- **Template contract version.** Adding `problemStatement` while keeping `questionContext`
  read-only is an additive change; decide whether it bumps the instrument/template version
  or rides the next one.
- **Export/import.** Exported configuration should write `problemStatement`; an import that
  still contains `questionContext` must normalise it on the next save (or keep resolving it).
- **Reserved-title migration.** Existing Materials cannot have a reserved title today except
  for the legacy variables; the new `problemStatement` reservation needs a save-path test,
  no data rewrite expected.
- **Guardrail reason surface.** Where the check's reason is displayed (inline above the
  editor, toast, both) and whether it is scored/audited is a session-surface decision.
- **Empty system prompt vs a whitespace-only one** — treat whitespace-only as empty.
- **Token formula copy** is UI-only; no server change.
