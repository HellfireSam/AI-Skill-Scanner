# #242 — Assessments, Examinees and the report preview (revision 3)

**Ticket:** the assessment/assignment design spike, revised after review. **No implementation.**
**Files:** `surface.html` · `adr-draft.md` · `taxonomy.md` · `vocabulary.md` · this note.
**PNGs:** `242-assessments-list-1440.png` · `242-builder-light-1440.png` ·
`242-builder-serif-1440.png` · `242-report-preview-1440.png`

## What changed from the last revision

| Review comment | Change |
| --- | --- |
| Rename `assignment` to `assessment` | The interface uses **Assessment** throughout: the list, the builder title, the breadcrumb, the report and the flow. The separate content Assessments list and delivery Assignments list are **merged into one Assessments list** in the interface. There is no user-facing "assignment" noun left. |
| Enable search for assessments | The Assessments list has a **Search assessments** field above the status filters. |
| Light style matches the theme; propose left-panel clarity designs | Two light navigator treatments: **Light · ruled sections** (recommended) and **Light · serif chapter heads**. Both separate the header from the section list with a 2px rule and group headings; neither has "Change assessment". |
| Preview is far from expected; note it for later | The preview is a **static representative report**, not generated from the granularity matrix. It is explicitly marked as incomplete and will be a later dynamic-preview piece of work. |
| Earlier: Examinees, compact rows, Attempt policy, import/export, no standalone granularity page | Unchanged from revision 2: compact Examinee rows with title/Function/email/state, assessment-level Attempt policy, full Preview report, Assessment import/export; the standalone granularity page is removed. |

## The interface naming decision

The delivered item is titled **Assessment** in the UI. The previous draft used **Assessment**
(content) + **Assignment** (delivery); this revision merges the two lists and the builder into one
Assessments experience. The ADR's `Assignment` term is retained internally pending the vocabulary
rewrite; the review answer should settle whether the model collapses to one Assessment entity or
keeps the delivery term internally.

## The left navigator — two light treatments

Both use the light theme, a white header block and a grey navigation area; both remove the old
"Change assessment" control and the Assessment select from Details.

1. **Light · ruled sections** — group headings in small bold sans; 2px section rules above Setup,
   Delivery and Finish; active item on a white row with a hairline. Clear, compact, closest to the
   shipped product.
2. **Light · serif chapter heads** — group headings in the display serif at 16px with 1px rules;
   the same section list (alternative, not chosen).

**Chosen: Light · ruled sections.** It improves the header/content distinction without introducing
a second display voice into a utility rail.

| Treatment | PNG |
| --- | --- |
| Light · ruled sections (chosen) | `242-builder-light-1440.png` |
| Light · serif chapter heads (alternative) | `242-builder-serif-1440.png` |

## The builder

One page with a sticky navigator and scrollspy. **Publish is the first section at the top**; then
**Details · Questions · Examinees · Attempt policy · Report granularity**. The list has one separator
under the filter row, and each row uses an **edit icon** instead of Open/Continue. Details is the assessment Name + Description; the
previous Assessment select is gone because the builder is the assessment. Questions reorder by drag;
Examinees are compact rows; Attempt policy is assessment-level (one policy for the assessment);
Report granularity carries the full Preview action; Publish is disabled while a Question is not
ready.

**Import assessment / Export assessment** sit in the builder's top bar and on the list. The file
carries the Assessment content and granularity settings.

## The report preview — explicitly incomplete

The preview opens the full Examinee-facing report page, not a miniature card. It currently renders a
**representative** report (score, peer comparison, rationale, tip, dimensions); it does **not**
dynamically respond to the granularity matrix yet. Building that dynamic preview is future work;
this revision only establishes the placement, the full-page treatment and the Back to builder flow.

## Open questions for the client

- Confirm **Light · ruled sections** as the navigator.
- Confirm **Publish at the top** and the edit icon in the Assessments list.
- The Assessments list has a single separator under the filter row.
- Whether the model is **one Assessment entity** (the UI direction) or keeps an internal delivery
  entity called Assignment.
- Examinee metadata set: name, title, Function, email, state (current) — anything else required?
- Import/export scope: Assessment content + granularity; delivery data stays with the Assessment.
- The remaining ADR review points (Examinee snapshot, shared Attempt policy, Assessment score,
  granularity taxonomy) are unchanged.
