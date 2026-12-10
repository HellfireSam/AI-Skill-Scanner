# #236 — Configuration templates portal, revision 3

**Ticket:** design the portal. **No implementation.**
**Approach:** one safe direction and two bold directions, for choosing a direction before build.

**Files:** `surface.html` · `adr-draft.md` (revision 2) · `vocabulary.md` · this note.
**PNGs:** `236-safe-list-1440.png` · `236-safe-default-moved-1440.png` · `236-safe-editor-1440.png` ·
`236-safe-list-390.png` · `236-studio-list-1440.png` · `236-studio-editor-1440.png` ·
`236-ledger-list-1440.png` · `236-ledger-editor-1440.png`

## What this revision changes

| Review comment | Change |
| --- | --- |
| The selected default config is comically large | The oversized serif/warm "default" block is gone. Every template is a normal row of the same scale, and the default is indicated by a **Default checkbox** in the row. |
| Use a checkbox; checking a template moves it to the top | The library has a **Default** column. Exactly one template is checked; checking another unchecks the previous one and moves the checked template to the top. `?default=2` shows the state after selecting a different template. |
| Make a safe version and two bold designs | Three complete directions: **Safe · The Register**, **Bold 1 · The Studio**, **Bold 2 · The Ledger**. They share the same domain model, data, editor semantics and PwC-corresponding tokens. |
| Attempt policy must not be in the question config | No Attempt policy anywhere in the templates. The template sections are Question design, Materials, Capabilities, Guardrails, Scoring, Agent, Reference conversation; attempt rules are authored on the Assignment (#242/#245). |
| Browse defaults removed; Description optional; singular Attempt policy; drag reorder | Still applied: no Browse defaults; rubric-field Description (Optional); the Assignment's Attempt policy is singular; every ordered list uses a drag grip with a keyboard alternative. |

## The selection model

- The **checked** template is the default for new Questions of that Assessment + Question type.
- Checking a template unchecks the previous default and moves the checked template to the top.
- The default is always the top row. Dragging a template to the top is the same action, so the
  checkbox follows the position; the checked row cannot be dragged below the top while it is
  checked. The remaining templates can be reordered with the drag grip (keyboard alternative:
  arrow keys on the grip).
- Dragging reorders the fallback order; checking is the explicit way to change the default. The
  template in the checked row is edited with **Open editor** / the chevron; editing it does not
  change its default status.

## The three directions

### Safe · The Register

The closest to the current product: the shipped app shell, page title, assessment context band,
question-type tabs and a clean register table. Columns are **Default** (checkbox), **Template**
(name + description), **Contents** (what the template sets) and the row chevron; search, Import,
Export templates and New template keep their familiar places. The editor is the existing
section-rail pattern, with Scoring active and the rubric-field editor below.

- **Why it is safe:** it adds one column and one interaction to a surface the client already
  recognises; it does not introduce a new visual system.
- **Trade-off:** the least distinctive direction; the page is a good settings page, not a memorable
  one.
- **PNGs:** `236-safe-list-1440.png`, `236-safe-default-moved-1440.png`, `236-safe-editor-1440.png`,
  `236-safe-list-390.png`.

### Bold 1 · The Studio

An ink assessment rail on the left carries the Assessment and the three Question types; the main
surface is white with a display-scale serif title, generous template rows and an orange rule. The
library is the same checkbox-based register, but the dark rail gives the portal an ownership and
context that the shipped settings pages lack.

- **The bold move:** a full-height ink rail, not a new colour or card system. The rest stays within
  the PwC-corresponding world (white, serif display, hairlines, one orange).
- **Editor:** the rail persists; sections become a horizontal tab strip in the main surface rather
  than a second vertical rail. The template name, optional Description and Default checkbox stay
  above the tabs.
- **Trade-off:** the rail uses width and gives the page a stronger point of view; it is the most
  brand-forward of the three while remaining conventional enough to ship.
- **PNGs:** `236-studio-list-1440.png`, `236-studio-editor-1440.png`.

### Bold 2 · The Ledger

A compact masthead, a dense full-width table and a right-hand **inspector** for the checked default.
Columns are **Default**, **Template**, **Description** and **Contents**, so the library can be
scanned and compared without opening anything. The inspector shows the checked template's name,
description, section statuses and actions. The editor turns the section list into a full-width
accordion: the section headers stay visible and Scoring expands inline.

- **The bold move:** dense, comparative information plus an inspector, instead of a settings page
  with one oversized object. It treats the library as an operational register.
- **Trade-off:** the most information-dense and the least forgiving at narrow widths; it is the
  strongest fit for admins who maintain many templates, and the least suitable if the library will
  usually hold three or four templates.
- **PNGs:** `236-ledger-list-1440.png`, `236-ledger-editor-1440.png`.

## Recommendation

- **Ship Safe** if the priority is a low-risk extension of the current product.
- **Develop Bold 1 · The Studio** if the portal should feel owned and designed rather than another
  settings page. It is the best balance of distinctiveness and the existing world.
- **Keep Bold 2 · The Ledger** as the direction for a power-user/administrator surface; it is the
  boldest and the most information-dense.

The three share the same model, the same data and the same editor semantics, so the direction can be
chosen on the library experience alone.

## Model (full text in the ADR)

- **Configuration template:** one Assessment + one Question type, name required, optional
  Description, partial question-level configuration. All sections optional.
- **Default:** the checked template at the top of the list; one checked at a time; checking moves it
  to the top.
- **Consumption:** a new Question can start from the default, another template, or fresh; values are
  copied into the Question draft, never live-linked.
- **No versions/history/authors:** save overwrites; none of those surfaces exist.
- **Import/export:** template file or the current scope's collection; validated on import.
- **Ownership:** Organization Admin, in the Assessment's content area (proposed; review point).
- **Attempt policy:** excluded from templates and Question configs; authored on the Assignment
  (#242/#245).
- **Browse defaults:** retired; rubric fields are added from a template or the Question; the
  provenance is the optional Description.

## Design-system note

Safe uses the documented roles. Studio adds one structural material — the ink rail — using the
existing ink token and white type, with no new colours, radii or shadows; its 40px serif page title
is the documented page-title role. Ledger stays inside the same tokens and uses the 15/13/12 type
roles for its dense table. No gradients, cards, modals or decorative fills were introduced. The
thumbnail default block in the earlier revision is removed, so there is no oversized display type
in the library.

## Open questions for the client

- **Which direction** (Safe, Studio or Ledger) to develop.
- **Ownership:** Organization Admin (recommended) rather than operator.
- **Default interaction:** confirm that the checkbox and the top position are the same state (checking
  moves the row to the top; dragging to the top checks it), and that the default row stays pinned to
  the top while the rest reorder.
- **Navigation:** the mocks put the portal under **Assessments**; confirm the IA with Assignments
  (#242).
- **Import/export scope:** one template file plus the current scope's collection; no versions/authors
  in the file.
- **Density:** whether the library should show Contents in the row (Safe/Studio) or a comparative
  Description + Contents table (Ledger) as the standard.
