# #236 — Configuration templates, final Ledger library + revamped editor

**Ticket:** the configuration-templates portal. **Direction:** Bold 2 · The Ledger.
**No implementation.**
**Files:** `surface.html` · `adr-draft.md` (revision 2) · `vocabulary.md` · this note.

## Library

- **Reached from the Question log**, not an Assessment page.
- **The selected default sits at the top of the list.** The rest of the templates are alphabetical.
  **Make default** moves a row to the top; there is no promoted indicator, no Default tag, no Default
  column, no default line and no right-hand inspector. The first row is the default by position.
- **Drag reordering is disabled** in this library.
- **Rows span the full width** with **Make default** (non-default only), **Edit**, **Export** and
  **Remove**. No right column.
- **Search sits directly under the Question-type tabs**, left-aligned; no helper sentence.
- No Attempt policy, no versions/history/authors, no Browse defaults. Templates are partial; only
  the name is required.

PNGs: `236-templates-list-1440.png` · `236-templates-default-promoted-1440.png` ·
`236-templates-list-390.png`

## Editor

The editor is revamped to the same pattern as the question config pages:

- **Left navigator**, light ruled sections, grouped as **Content · Agent · Quality**, with
  scrollspy and smooth scroll; the page is **one long page** of plates.
- **Elements are the question-config elements**: plate heads/bodies, field stacks, material cards,
  guard cards, scoring rubric fields, form controls. This is the same visual language as #263/#269.
- **No default tag/line** in the editor; the default is a list-position state.
- Sections: Question design · Materials · Capabilities · Guardrails · Scoring · Agent · Reference
  conversation. The template has no Validation section.

### No validation

A Template is reusable configuration, not a Question, so the template editor has **no Validation
section or status** and no Save & validate action. Validation belongs to the specific Question
configuration pages (#263, #269 and #273). Otherwise the template editor uses the same left
navigator, one long page of plates and fields as those pages.

## Left panel / other pages

The #236 editor uses the same light left navigator pattern as #242. The specific Question
configuration pages (#263, #269, #273) share the same one-page section layout and add Validation;
the template configurations omit it. The #242 builder keeps the light · ruled sections treatment.

## Open questions

- Confirm **selected default at the top** with no promoted indicator (shown), and Make default
  moving the row to the top.
- Confirm that Templates have **no validation**, while specific Question configuration pages do.
- Confirm alphabetical order for the non-default templates.
- The remaining model points in the ADR: admin ownership, import/export scope, no
  versions/history/authors, Attempt policy on the Assessment.
