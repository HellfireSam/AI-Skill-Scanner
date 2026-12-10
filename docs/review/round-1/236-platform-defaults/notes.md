# #236 — Configuration templates portal (revised direction)

**Ticket:** design the portal, revised after the first review. **No implementation.**
**Files:** `surface.html` · `adr-draft.md` (revision 2) · `vocabulary.md` · PNGs:
`236-option-a-list-1440.png` · `236-option-a-assessment-picker-1440.png` ·
`236-option-a-editor-scoring-1440.png` · `236-option-a-editor-agent-1440.png` ·
`236-option-a-list-390.png` · `236-option-b-list-1440.png` · `236-option-b-editor-1440.png`

## What changed from the first direction

Every comment from the review is reflected:

| Comment | Change in this revision |
| --- | --- |
| Field editor: edit Source, rename to Description, optional | The rubric-field editor now has **Description (Optional)**, prefilled with the provenance (e.g. "Anthropic's 4D Framework · Delegation #9"); the template itself also has an optional Description |
| Attempt policy is removed from the Question config; configure it at assignment time | **Attempt policy** is no longer a template or Question section. It is authored on the Assignment (#242/#245), singular, as the shared policy. The template editor shows **Scoring** and **Agent** states instead. |
| Drag to reorder everywhere, not up/down arrows | Drag grips appear on the template list; the app-wide convention is recorded in the ADR and applied to the Question order (#242) and Materials (#263) in their artefacts |
| Assessment → Question type → list narrative | Both options open with the Assessment; then the Question Type; then the ordered, searchable template list |
| First config selected as default; the default can be modified | The first template is the default; it has **Edit template** and is edited like any other; dragging to the top changes the default |
| Create a new raw config and rename it | The editor's title is directly editable (with a rename affordance); a new template starts with no sections set. The list shows partial templates by their set sections |
| Configs exportable/importable | **Import config** and **Export templates** on the list; **Export template** in the editor; the ADR fixes the file scope |
| Templates are partial, filled later on the Question | The editor states **Only the name is required; anything unset can be completed on the Question**; the section rail shows Set / items / Not set |
| Remove Browse defaults from the Scoring tab | Removed in #228's Scoring tab and #273's Assessment criteria; the ADR retires Browse defaults and #240/#241 |
| Remove history, versioning and authorship | No history, version, saved-by/at, author or restore anywhere in the revision; the ADR records the removal and the superseded build tickets |
| Too boring; propose bold options | Two layout directions, described below; both keep the PwC-corresponding world (white, serif display, flat hairlines, one orange) and add scale, a warm default surface and a stronger reading rhythm |

## Two options for the same model

### Option A — The Template index

`?option=a&view=list` · `?option=a&view=picker` · `?option=a&view=editor` · `?option=a&view=attempt`

- **Hierarchy:** the page is the template library. The Assessment is a prominent grey context band
  with a large selector (the picker state shows the assessment menu); the Question Type is a large
  tab strip; the list follows.
- **List:** the default template is a large, serif-led block at the top with its description,
  contents, **Default template** label, note and actions; the other templates are compact rows with
  drag grips. Search sits in the list head. The page actions carry Import, Export templates and New
  template.
- **Editor:** the template name is the page title and is directly editable; Description (Optional)
  below; a sticky section rail on the left shows the eight configuration sections and what is set;
  the active section on the right. The shown states are **Scoring** (weights, ruler, Target token
  usage, rubric fields and the field editor with Description (Optional)) and **Agent** (model,
  temperature, display name, description and system prompt). The template intentionally has **no
  Attempt policy section**: attempt rules are set on the Assignment.
- **Character:** calm, precise, register-like. The bold moves are the large assessment band, the
  serif default template, the big editable title and the section rail. It is the safer, more
  operational option.
- **Risk:** two levels of context (page title + assessment band) and a list that can become text
  dense when many templates exist.

### Option B — The Assessment workspace

`?option=b&view=list` · `?option=b&view=editor`

- **Hierarchy:** the Assessment is the page. A full-width cover carries the assessment name at
  display scale (56px serif), the template/type counts and the page actions; the question types are
  three large plates below; the list follows. The Assessment is selected on the Assessments list or
  via **Change assessment**; the page then behaves as the Assessment's template workspace.
- **List:** the default template is a full-width warm **cover** with a 44px serif name and the
  **Default template** note; the other templates are generous editorial rows with drag grips.
  Search sits at the list head.
- **Editor:** the template editor is shared with Option A, with a slim **Assessment** context band
  and **Change assessment** at the top, so the assessment-first hierarchy survives into editing.
- **Character:** bolder and more editorial: the oversized serif assessment title, the orange rule,
  the three type plates and the warm default cover give the surface a memorable first viewport
  while keeping the same type roles and flat material. It matches the Assessment-first narrative
  more literally.
- **Risk:** it uses more vertical space above the list; a reviewer who manages many assessments may
  prefer Option A's compact assessment band. The large serif cover is an intentional display
  moment; the rest stays quiet.

### Recommendation

**Option B**, if the priority is the visual appeal the review asked for: the Assessment-first page
and the warm default cover make the portal feel like a designed product rather than a settings
form, without breaking the world or adding decoration. **Option A** is the safer operational
fallback if the team prefers the list to be the first thing and the assessment to be a compact
context control. Both share the same model and the same editor, so the decision can be made on the
list/entry experience alone.

## The model (summary; full text in the ADR)

- **Configuration template:** one Assessment + one Question Type, name required, optional
  Description, partial question-level configuration. All sections and fields optional.
- **Default template:** the first in the ordered list; drag to the top to promote; it is edited like
  any other.
- **Consumption:** a new Question can start from the default, another template, or fresh; applying
  copies the set values into the Question draft, no live link. The Attempt policy is not part of a
  template; it is set on the Assignment at assignment time.
- **No versions/history/authors:** save overwrites; none of those surfaces exist.
- **Import/export:** template file or the current scope's collection; validated on import.
- **Ownership:** Organization Admin, in the Assessment's content area (proposed; review point).
- **Browse defaults retired:** rubric fields are added from the template or the Question; the
  provenance lives in the optional Description.

## App-wide consequences

- Drag-to-reorder becomes the one reorder pattern across ordered lists (template order, Materials,
  reference turns, Question order, rubric fields); each needs a keyboard alternative on the grip.
- `Browse defaults` is removed from the Scoring tab / rubric fields in the Question config and from
  the Assessment criteria editor in #273's artefact.
- The old platform-defaults terms, history and versioning are not implemented; #237–#241 and #247
  are re-scoped or superseded (see the ADR consequences).

## Design-system note

The revision stays inside the PwC-corresponding world (white ground, Charis SIL display, Arimo UI,
flat hairlines, one orange) but deliberately adds **one display step** for the assessment-first
hierarchy — the 56px serif assessment title in Option B (and the 30px serif default-template name in
Option A) — plus the 44px serif default-template cover in B. These are beyond the documented page-title
role (40px). If a direction is approved, the step should be added to DESIGN.md's type roles rather
than left as a literal; everything else uses the documented roles. The warm default-template surface
is the Submit-card warm field's precedent, used once as the default marker; no new colours, radii or
shadows were introduced. The editor's section rail uses the existing section-title/row-label/helper
roles and the existing form primitives. A review-state outline on the material picker row was changed
from a one-sided inset stripe to a full inset ring after the design detector flagged it.

## Open questions for the client

- **A or B** (or a hybrid): the editor is shared; the choice is the library/entry experience.
- **Ownership:** Organization Admin (recommended) vs operator.
- **Navigation:** the mock adds **Assessments** to primary navigation; with Assignments (#242) this
  needs a final IA decision (Assessments containing Assignments and templates, or two items?).
- **Default by order** vs an explicit "Make default" action (the drag convention suggests order).
- **Import/export scope:** single template files plus a collection for the current scope; is a full
  Assessment export needed?
- **Attempt policy:** confirm it is authored only on the Assignment (#242/#245) and absent from
  Question configs and templates — this revision implements that.
- **Search:** one search across the current Question Type's templates (shown). Should it also search
  across types/assessments?
- **Partial templates:** the section rail shows Set / Not set; is an explicit completeness count
  needed, or is the list of set sections in each row enough?
