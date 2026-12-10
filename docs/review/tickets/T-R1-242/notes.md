# T-R1-242 — Assessments builder: section pages and three left-panel directions

**Ticket:** T-R1-242 · consideration · target `both` · issued by Review round 1.
**Surface:** [`proposal/assessment-builder.html`](proposal/assessment-builder.html) — one product surface with a
left-panel switcher (`?panel=index|spine|dossier`) and section deep links (`?section=publish|details|questions|examinees|policy|granularity`).
**Open it:** `npm run review:serve`, then Ticket board → T-R1-242, or
`http://127.0.0.1:4175/docs/review/tickets/T-R1-242/proposal/assessment-builder.html`.
Add `?chrome=0&controls=0` to see the product surface alone.

## What changed from the round-1 builder

The round-1 builder was **one long page** with a sticky navigator and scrollspy: Publish, Details,
Questions, Examinees, Attempt policy and Report granularity were all stacked. This proposal changes
the interaction, not just the skin:

1. **One section page at a time.** Selecting a section renders only that section's content. The
   Questions page has no Examinee table under it; the Examinees page has no Attempt-policy form under
   it. The navigator is a contents list and state summary, not a scroll-spy.
2. **The builder bar is persistent.** Back to Assessments, the draft status, the blocking reason
   (`1 Question not ready`), **Save draft** and **Publish** stay put on every section. The round-1
   problem — long lists pushing publish controls away — cannot happen because no list and no publish
   control share one scroll.
3. **Publish is now the overview page.** It carries the readiness summary, the blocker, links into
   the section that needs work, and the publish explanation. It is no longer a section at the bottom
   of a page.
4. **Sections are navigable.** Every entry is `aria-current="page"`, deep-linkable (`#examinees`),
   reachable with Previous/Next at the page foot, and focus moves to the new page heading on change.
5. **Import/Export assessment moved off the top bar** onto the Details page, under "Assessment file".
   The persistent bar keeps only the actions an author needs while working: save and publish.
6. **Narrow layout.** At ≤720px the left panel becomes a two-column section grid under the bar, so
   all six sections stay visible; the content follows below. At 1080–721px the panel is a horizontal
   strip.

## Reading of the brief

The brief says: selecting `Examinees` renders only the `Delivery` page. I have built **one page per
navigator item**: `Examinees` renders only the Examinees page, and `Overview / Setup / Delivery` are
group headings in the panel, not pages. If the intent was instead **one page per group** (a Delivery
page holding Examinees + Attempt policy + Report granularity, with the selected item scrolled into
view), the shell supports that too — say so and it is a small revision. The section-page model is the
literal reading of "only content for the currently selected section".

## The three left-panel directions

All three use the same data and the same section-page interaction; only the panel's visual direction
changes. Switch between them in the review bar at the top of the proposal.

### Safe · The Index (recommended)

The shipped light rail, refined: white identity block, grey navigator, group labels, active row on
white with a hairline, state to the right. It is the lowest-risk option because it stays closest to
the round-1 builder and the rest of the admin product. It also gives the section list a clear
contents-and-state reading without a second display voice.

![The Index, Publish page](T-R1-242-panel-index-publish-1440.png)
![The Index, Examinees page](T-R1-242-panel-index-examinees-1440.png)

### Bold · The Spine

A calibrated ink rail: one vertical line, a serif number per section, a state square on the line and
an orange marker for the current section. The panel reads as the instrument's scale, not a menu; the
progress foot (`2 of 3 Questions ready`) makes readiness part of the navigation. It is the boldest
option that still stays inside the product's operating language; the risk is that a black rail draws
the eye away from the form.

![The Spine, Publish page](T-R1-242-panel-spine-publish-1440.png)
![The Spine, Examinees page](T-R1-242-panel-spine-examinees-1440.png)

### Bold · The Dossier

The panel as the front matter of the assessment document: a black masthead, the draft name at
display scale, facts on one line, then printed contents entries with dot leaders, one-line
descriptors and state. The current section gets an orange-wash row and a filled bullet. It is the
most expressive option; the risk is that the contents-page voice makes the rail feel like a document
preview rather than a working control, and it spends more width on identity than on navigation.

![The Dossier, Publish page](T-R1-242-panel-dossier-publish-1440.png)
![The Dossier, Examinees page](T-R1-242-panel-dossier-examinees-1440.png)

### Recommendation

**Safe · The Index** for the default authoring flow. It preserves the shipped panel's restraint and
the product's single-UI voice, and the section-page change already carries the interaction
improvement. Keep **The Spine** as the bold alternative if the panel should read as an instrument
scale; **The Dossier** is the useful provocation in review but the least likely to survive daily use.

## Narrow layout (390px)

The two-column section grid and the stacked Examinee rows:

![The Index at 390](T-R1-242-panel-index-390.png)
![The Spine at 390](T-R1-242-panel-spine-390.png)
![The Dossier at 390](T-R1-242-panel-dossier-390.png)

## What is wired in the mock

- Choosing a section; Previous/Next; hash deep links; focus moves to the page heading.
- Search filters the Examinee rows and updates the count; no-match shows an empty state with Clear search.
- Add question and Add examinee append a row, and the Publish summary reflects the new counts.
- Report granularity radios update the draft; Preview report opens the full report preview; Back to builder returns to Report granularity.
- Name and Description edits persist while moving between sections and update the panel title.
- Save draft shows a "Saved just now" status in the bar.

Static by design: the drag-reorder grips, Import/Export assessment, Import Examinees and the
disabled Publish. They are outside the interaction change; Publish is disabled because one Question
is not ready.

## Open questions

1. **Panel direction:** Safe · The Index, Bold · The Spine or Bold · The Dossier?
2. **Section model:** one page per navigator item (built), or one page per group with in-page steps?
3. **Publish placement:** keep it in the persistent bar plus a readiness overview page, or make the
   overview page the only place it lives?
4. **Import/Export:** is Details the right home for the assessment file actions?
5. Anything the section pages should carry that the long page allowed (for example a section-level
   "last saved" line or a warning count next to a section name)?

## Files

- `proposal/assessment-builder.html` — the proposal surface.
- `T-R1-242-panel-index-publish-1440.png`, `T-R1-242-panel-index-examinees-1440.png`,
  `T-R1-242-panel-index-granularity-1440.png`
- `T-R1-242-panel-spine-publish-1440.png`, `T-R1-242-panel-spine-examinees-1440.png`
- `T-R1-242-panel-dossier-publish-1440.png`, `T-R1-242-panel-dossier-examinees-1440.png`
- `T-R1-242-panel-index-390.png`, `T-R1-242-panel-spine-390.png`, `T-R1-242-panel-dossier-390.png`

The Assessments list screen is unchanged and still points at the round-1 artefact; this proposal is
the builder only.
