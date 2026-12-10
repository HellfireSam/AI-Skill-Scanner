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
  conversation · Validation.

### Validation design & position — 3 options

The old right-hand validation column is gone. Validation is now a page section; three options are
available:

1. **End section** — full-width Validation plate after Reference conversation; nav item last.
   `236-templates-editor-validation-end-1440.png`
2. **Top section** — full-width Validation plate directly after the editor header; nav item first.
   `236-templates-editor-validation-top-1440.png`
3. **Header strip** — compact Validation status + actions in the editor header; no separate section
   or nav item. `236-templates-editor-validation-header-1440.png`

**Recommendation:** **End section** — validation is a consequence of the configuration, not the
first thing to read; keeping it after the sections preserves the authoring flow. The header strip is
the option if validation must always be visible.

The same pattern is applied to the question config pages (#263, #269): vertical left panel, one long
page, validation moved into a section.

## Left panel / other pages

The #236 editor uses the same light left navigator pattern as #242. #263 and #269 now use the same
vertical-panel pattern. The #242 builder keeps the light · ruled sections treatment.

## Open questions

- Confirm **selected default at the top** with no promoted indicator (shown), and Make default
  moving the row to the top.
- Choose one **validation design & position**: end section (recommended), top section or header
  strip.
- Confirm alphabetical order for the non-default templates.
- The remaining model points in the ADR: admin ownership, import/export scope, no
  versions/history/authors, Attempt policy on the Assessment.
