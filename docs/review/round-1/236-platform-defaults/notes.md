# #236 — Configuration templates, chosen direction: Bold 2 · The Ledger

**Ticket:** the configuration-templates portal. **Direction chosen:** Bold 2 · The Ledger.
**No implementation.**
**Files:** `surface.html` · `adr-draft.md` (revision 2) · `vocabulary.md` · this note.
**PNGs:** `236-templates-radio.png` · `236-templates-radio-moved.png` ·
`236-templates-action.png` · `236-templates-search-full.png` · `236-templates-editor.png` ·
`236-templates-radio-390.png`

## What changed in this revision

| Review comment | Change |
| --- | --- |
| Use Bold 2 | The Ledger is the direction. The desktop library is the dense table plus the right-hand inspector; the editor is the full-width accordion. The safe and Studio directions are retired. |
| Left bar header vs content; remove "Change assessment" | The Ledger has no left bar, so this is handled where the left panel is actually used: the **#242 assignment builder** has two navigator treatments (light + ink), both with a clear header block and section navigation, and neither has a "Change assessment" control. See [../242-assignment-spike/notes.md](../242-assignment-spike/notes.md). |
| Remove the Contents column | The library columns are now **Default** (in the radio choice), **Template** and **Description**; the inspector still shows the section statuses for the default template. |
| Redesign the "checking default template" interaction — propose 2 choices | Below: **Choice A · single-select radio column** and **Choice B · Default tag + Make default action**. |
| Remove the helper sentence; search should not be right-aligned — propose 2 placements | The sentence is gone. Below: **Choice 1 · search beside the filters** and **Choice 2 · full-width search bar**. |
| Reach the default config templates from the Question log, not Assessments | The page now sits under **Question log**: the primary navigation highlights Question log, the breadcrumb reads `Question log / Configuration templates`, and the Question log screen in the flow has a **Configuration templates** tab. |

## Choice A — how the default is set (2 options)

### A1 · Single-select radio

A **Default** column with a radio per row. Exactly one is selected; selecting another makes it the
default and moves the row to the top. It is a native single-choice control, so the semantics match
the rule (one default) and the position is an immediate consequence.

- **Good for:** discoverability and a stable column that shows the state at a glance.
- **Cost:** one more column of controls; the table is slightly more administrative.
- **PNG:** `236-templates-radio.png`; the promoted state is `236-templates-radio-moved.png`.

### A2 · Default tag + Make default action

No persistent control column. The default row carries a **Default** tag; every other row has a quiet
**Make default** action at its end. Choosing it moves that row to the top and puts the tag there.

- **Good for:** less visual control clutter; the table reads as content first.
- **Cost:** the action is only discoverable row by row, and the current default is only a tag.
- **PNG:** `236-templates-action.png`.

**Recommendation:** **A1 radio** for the default choice — the rule is exactly one default, and the
single-select control says that without explanation. A2 is the lighter alternative if the control
column feels too heavy.

## Choice B — where search sits (2 options)

### B1 · Search beside the filters

The Question-type switch, the search field and the count sit on one left-aligned toolbar above the
table. The search is part of the list controls, at the same visual level as the type choice.

- **Good for:** keeping the table as the first content block; search feels like a filter, not a page
  action.
- **Cost:** less prominent search when the library is large.
- **PNG:** all `radio`/`action` screenshots above.

### B2 · Full-width search bar

A dedicated full-width search row sits between the page header and the type switch; the field starts
at the left edge of the content and the count sits at the far right. No helper sentence.

- **Good for:** search-first scanning in a large library; a clear filter boundary.
- **Cost:** more vertical space for a small library (four templates in the demo).
- **PNG:** `236-templates-search-full.png`.

**Recommendation:** **B1 inline search** for the current library size; B2 if the library routinely
holds many templates.

## The chosen combination

The proposed default is **A1 radio + B1 inline search** (the first PNG). The other variants are live
in the same surface via the design-choice links at the top (visible in the review page, hidden in the
PNGs): `?style=radio|action` and `?search=inline|full`. The default can be seen promoted with
`?default=2`.

## The page

- **Entry:** Question log → **Configuration templates**. Primary navigation highlights Question log;
  the breadcrumb is `Question log / Configuration templates`; the Assessment is context in the page
  subtitle.
- **Header:** page title, Assessment context and counts, Import config / Export templates / New
  template.
- **Library:** the table (Default, Template, Description) plus the inspector for the default
  template. No Contents column, no helper sentence.
- **Default:** one selected template at the top; selecting a different one moves it to the top.
  Dragging the grip reorders; a drag to the top is the same promotion (the keyboard alternative is
  required).
- **Inspector:** the default template's name, description, section statuses and actions.
- **Editor:** title (editable), Description (Optional), the partial-template contract, a **Default**
  tag in place of the earlier checkbox, Export template / Save, and the section accordion with Scoring open.
  No Attempt policy, no versions/history/authors.
- **Import/export:** Import config / Export templates on the library; Export template in the editor.

## Left bar and "Change assessment"

The Ledger has no left bar, so the left-bar critique is applied to the vertical panel that is used
elsewhere: the **#242 assignment builder**. Two treatments are proposed there:

1. **Light** — white header block + grey section navigator, `‹ Assignments` back link, and the
   Assessment as context with **change in Details** (no change control).
2. **Ink** — ink rail with an orange rule under the header and a breadcrumb
   `‹ Assignments / AI Prompting Assessment`; the Assessment is a parent link, not a Change action.

Both keep the header (back link, title, status, context) visually separate from the section list.
The recommendation there is the light treatment.

## Open questions for the client

- **A1 or A2** for the default control.
- **B1 or B2** for the search placement.
- Confirm the Question log entry point (the old Assessment entry is removed).
- The remaining model points in the ADR: Admin ownership, import/export scope, no
  versions/history/authors, and Attempt policy on the Assignment rather than in templates.
