# #236 — Configuration templates, final Ledger library

**Ticket:** the configuration-templates portal. **Direction:** Bold 2 · The Ledger, final.
**No implementation.**
**Files:** `surface.html` · `adr-draft.md` (revision 2) · `vocabulary.md` · this note.
**PNGs:** `236-templates-list-1440.png` · `236-templates-default-promoted-1440.png` ·
`236-templates-editor-1440.png` · `236-templates-list-390.png`

## The final interaction

- **Reached from the Question log**, never from an Assessment page: primary navigation highlights
  Question log; the breadcrumb is `Question log / Configuration templates`; the flow's Question log
  screen carries a Configuration templates tab.
- **Alphabetical ordering by template name.** Drag reordering is disabled in this library. (The
  app-wide drag convention still applies to other ordered lists.)
- **Default is changed with the Make default action** on any non-default row. The default row shows
  the action's absence; one quiet line above the list names it: `■ Default template — <name>`.
  There is no `Default` tag, no Default column and no right-hand inspector.
- **Rows span the full width.** Each row has the name, description and sections-set line, plus
  **Make default** (non-default only), **Edit**, **Export** and a remove icon. There is no
  right-hand column.
- **Search sits directly under the Question-type tabs**, before the default line. It is not
  right-aligned and there is no helper sentence.
- **No Attempt policy**, no versions/history/authors, no Browse defaults. Every template is a
  partial question-level configuration; only the name is required.
- **Editor:** editable title, Description (Optional), the contract line, a quiet `■ Default template`
  line (no tag/checkbox), Export template / Save, and the section accordion with Scoring open.
- **Import/export:** Import config / Export templates at the library level; Export template in the
  editor.

## The left panel and "Change assessment"

The Ledger has no left bar. That critique is carried to the vertical panel where it is used — the
**#242 assessment builder** — with two light treatments:

- **Ruled sections** (recommended): white header block with a 2px rule, then grouped sections
  separated by 2px section rules.
- **Serif chapter heads**: the same light rail but group headings in the display serif, with 1px
  breaks.

Neither has a "Change assessment" control; the builder is the assessment, and the back link goes to
**Assessments**.

## Open questions for the client

- Confirm the **Make default** action + single default line (no tag/column/inspector).
- Confirm alphabetical ordering and that drag is disabled only in this library.
- Confirm the **Question log** entry point.
- The remaining model points in the ADR: Admin ownership, import/export scope, no
  versions/history/authors, and Attempt policy on the Assessment rather than in templates.
