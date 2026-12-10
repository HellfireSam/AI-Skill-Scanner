# #242 — Assignment builder, Examinees and report preview (revision 2)

**Ticket:** the assessment/assignment design spike, revised after review. **No implementation.**
**Files:** `surface.html` · `adr-draft.md` · `taxonomy.md` · `vocabulary.md` · this note.
**PNGs:** `242-assignments-list-1440.png` · `242-builder-light-1440.png` ·
`242-builder-ink-1440.png` · `242-report-preview-1440.png`

## What changed from the first spike

| Review comment | Change |
| --- | --- |
| Rename `Audience` to `Examinee` | Every interface label, column, sentence and domain term now says **Examinee** / **Examinees** / **Examinee snapshot**. There is no Audience control, tab, picker or copy left. |
| Add a left navigator rail so long sections can be reached | The builder has a sticky left navigator: two groups of sections, the current section tracked by scroll position, and anchor links that scroll smoothly. The full page is still one builder. |
| Make the Examinee list compact rows with Function and other metadata | The section is a compact table — **Examinee** (name plus title), **Function**, **Email**, **State** — with search, a Function filter and the 43-person count. Titles are already in the row as the future metadata slot. |
| Preview what Examinees see instead of the small Employee view box | The matrix is no longer accompanied by a miniature card. **Preview report** opens a full report page at the selected granularity, with a **Back to builder** action. |
| Remove the standalone Report granularity page | The standalone view is deleted. Granularity is a builder section and the preview is a state of the builder's report. |
| Allow import and export for the Assessment | **Import assessment** and **Export assessment** sit in the builder's action bar (and on the assignment list). The file carries the Assessment and its report-granularity settings; the Assignment's delivery data (Examinees, policy, publish state) stays with the Assignment. |
| Use a similar vertical left panel in the builder | Two navigator treatments are proposed below; both remove the previous "Change assessment" affordance. |

## The two left-navigator choices

Both have a clear **header** (back link, assignment name, Draft status, context) separated from the
**section navigation** content; neither uses the old "Change assessment" control.

### Choice 1 · Light navigator

A white header block sits above a grey-50 navigation area, with a full-width divider between them.
The header contains `‹ Assignments`, **New assignment**, **Draft · not visible to Examinees** and the
Assessment as plain context (`AI Prompting Assessment · set in Details`). Changing the Assessment is
an edit in the **Details** section — it is not a navigation control, because the Assessment is a field
of the Assignment.

- **Good for:** the ordinary authoring flow; the rail reads as a table of contents, not a second
  form.
- **PNG:** `242-builder-light-1440.png`.

### Choice 2 · Ink navigator

The rail is ink; the header is separated by a 2px orange rule and carries a breadcrumb
`‹ Assignments / AI Prompting Assessment`, so the Assessment context is a navigable parent rather than a
"Change" action. Section labels sit below on ink with the active section marked by a full-width
highlight and white text.

- **Good for:** a stronger sense of place across the platform and a clearer parent/child navigation.
- **Trade-off:** the dark rail is a bigger visual move in an otherwise white builder; it works best if
  the rest of the admin surface adopts the same navigator.
- **PNG:** `242-builder-ink-1440.png`.

**Recommendation:** **Light navigator** as the default, with the Assessment edited in **Details**.
It is the most literal answer to the review — no change-assessment control, a clear header/content
split, and a navigator that stays subordinate to the form. The ink variant is the direction if the
platform wants a stronger left-panel identity.

## The builder

One page, read top to bottom; the left navigator tracks the section:

1. **Details** — Assignment name, Assessment (the field that changes the context), optional
   description.
2. **Questions** — the ordered Questions with drag grips, type/Function, Ready / Not ready and the
   not-ready reason.
3. **Examinees** — the compact rows described above, with search, Function filter, count, Add
   examinee and Import Examinees. The list is snapshotted at publish; Functions expand to their
   Examinees at that moment.
4. **Attempt policy** — one policy for the whole Assignment: maximum attempts and final-score
   resolution.
5. **Report granularity** — the five-area matrix, plus **Preview report**. The old miniature
   Employee view is gone.
6. **Publish** — the readiness summary, Save draft and Publish (disabled while one Question is not
   ready).

The top bar keeps **Import assessment**, **Export assessment** and **Save draft**; the left
navigator means long Question and Examinee lists do not push the publish controls out of reach.

## Report preview

`242-report-preview-1440.png` is the full Examinee report: score and peer comparison, Assessor's
rationale, prompting tip and score by dimension — exactly the levels selected in the matrix. A
**Back to builder** action returns to the builder without losing the draft. The preview is a state of
the builder, not another settings page.

## Renaming notes

- **Examinee** is the person; **Examinee snapshot** is the resolved set at publish; **targets** are
  the Functions and named Examinees chosen.
- The old word **Audience** is retired everywhere — interface, ADR, vocabulary and notes.
- **Attempt policy** stays singular and lives on the Assignment; it is not a template or Question
  section (#236).

## Open questions for the client

- **Light or ink navigator** (or light now, ink when the platform-wide navigator lands).
- Whether the **title** belongs in the Examinee row as the future metadata, or in its own column.
- **Import/export scope**: the Assessment content and granularity settings; delivery data stays with
  the Assignment. Confirm.
- Whether the **report preview** should offer a device frame/toggle or remain a clean full-width
  report page.
- The remaining ADR review points (container names, shared policy, Assessment score, granularity
  taxonomy) are unchanged; see [adr-draft.md](adr-draft.md).
