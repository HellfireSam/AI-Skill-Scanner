# T-20261217-001 — Employee dashboard — revise the employee home

Revise the Dashboard view for the employee role — the `employee-home` screen at `/employee`, labelled **Dashboard** in the employee nav.

This ticket starts from a **1:1 mimic of the current shipped Employee dashboard** so the issuer can write revision comments against the real screen; the revision proposal follows those comments. The first screen must keep the current layout, copy, figures, chrome and states unchanged, open full-tab at 1440 desktop, and work directly in a tab (no iframe-specific CSS/JS). The review bar is the only addition; `?chrome=0` hides it for a pixel-identical screen.

The current source tree capture predates the recent employee-home changes, so the baseline is taken from the current `src` build (main) rather than the older captured page. Existing open tickets that also touch `employee-home` — T-20261214-005 (dashboard sizing) and T-20261214-006 (employee walkthrough home) — are not changed by this ticket.

## Proposal — current-UI baseline mimic (2026-12-17)

**What this is.** The first screen for this ticket is a faithful **mimic of the current shipped
Employee dashboard** (the employee home at `/employee`, the **Dashboard** item in the employee
nav), so revision comments can be written against the real screen. It is a baseline, not a redesign:
nothing in the layout, copy, figures, chrome or data is changed.

**Captured from the current `src` build, not the older source-tree snapshot.** The last source-tree
capture is `sourceCommit 192a88a` (14 Dec) and predates the recent employee-home work
(`#387–#398` and `f84c639`); the shipped page already moved on. The mimic therefore mirrors the
running app built from **main `2cc21aa`** (build `j-FV5lfhRpElnLzZ7wIBM`), captured at 1440×900.
The source-tree snapshot itself was **not** refreshed (workflow invariant; that only follows a
merged src rework), and no rework/`src`/kit file was changed.

**State shown.** The live Amara state at capture time: one Assessment outstanding
(Meeting notes to action list), three completed Assessments (Prompt foundations, Vendor spend
audit, Walkthrough check), the derived AI-fluency figure 66.7 / Practicing / 47th percentile,
Department / Function / Organization percentiles, the three-category assessment journey,
peer comparison and chart, and coaching from the Vendor spend audit Attempt. This is seed data as
the app renders it; no demo wording was added or removed.

**Files.**

- `proposal/employee-dashboard.html` — the mimic: the shipped page DOM plus the review bar. Links
  are rewired to the matching review screens only (Dashboard → this file; Assessments →
  `T-20261214-006/proposal/employee-assessments.html?list=C`; Course Library →
  `T-20261214-008/proposal/employee-course-library.html`; Start → T-006 `assessment-attempt.html`;
  View report → T-006 `assessment-report-actions.html?state=weighted|mcq`); no visual effect.
- `proposal/assets/current-src.css` — the current compiled CSS chunks (global + Employee home)
  from the running build, with the font and hero URLs pointed at `docs/review/src/assets`.
- The required `docs/review/src/assets/captured.css`, `kit/kit.css` and `kit/kit.js` are linked
  with relative paths as the recipe requires. A small `#captured-css-reset` block neutralises
  properties that only survive in the older `captured.css` snapshot but were removed from the
  current build (the old `.Dashboard_app .site-header`, `.site-header-inner` and `.nav` overrides
  and the old `.Dashboard_hint__nyr_d` chip styling).

**Reviewing it.** Open the proposal full-tab at 1440 or click **Open screen** in the ticket viewer.
The dark review bar adds only the ticket label, the note, and **Hide chrome**; `?chrome=0` hides it
for a pixel-identical screen. The shipped page is a 100dvh single-screen layout, so with the bar
visible the page is 44px taller than the window (scroll) — hide the chrome when comparing sizes.

**Fidelity check.** With chrome hidden, a Playwright pixel diff against the running app at
1280×800, 1366×768, 1440×900 and 1920×1080 is **0 changed pixels** in every size; a computed-style
and geometry diff over all 305 nodes reports only the expected local hero/asset URL difference.
No console or network errors; the page loads directly from the review server. Screenshots were
kept in `/tmp`, not committed as evidence.

**Next.** Issuer revision comments are pending; the revision proposal will be built on this screen
as switchable options on the same `employee-home` node. Other data states (e.g. empty home) can be
added if the comments need them.

**Coordination notes.** `employee-home` is also touched by open tickets T-20261214-005 (dashboard
sizing) and T-20261214-006 (employee walkthrough home). Neither is edited or superseded by this
baseline; this ticket only holds the new revision baseline.

**Open notes for the reviewer.**

- The baseline intentionally shows only the live data state; it is not a state catalogue.
- The source-tree capture in `docs/review/src/pages/employee-home.html` shows the older
  five-band / head-actions dashboard; that page is stale against main and is not the baseline used
  here. Refreshing the source tree remains a separate, post-merge step.
- No ticket status change, no confirmation, no implementation; the revision direction is the
  issuer's to choose after comments.

## Revision — issuer comments 1–15 applied (2026-12-17)

The issuer wrote fifteen comments on the baseline; the revised screen is `proposal/employee-dashboard.html`
(registered on `employee-home`). The baseline mimic is kept unregistered at
`proposal/employee-dashboard-baseline.html` for comparison. `proposal/assets/current-src.css` is
unchanged; all edits are in the revised HTML and the new `proposal/assets/revision.css`.

**Comments applied.**

1. **Top bar covers the hero.** The shared white header now sits above the hero (`position: relative;
   z-index: 5`), so the orange art starts under the bar instead of showing through it.
2. **No "Score" caption** under the dial number; the number stays centred in the wheel.
3. **"47th percentile" → "Above 47% of peers"** under the large learner label. (The meaning is the
   same percentile; the wording changes only.)
4. **Movement line removed** ("-100 points since …").
5. **Learner-label descriptions replace the block under the ladder.** The percentile sentence and
   the Department / Function / Organization percentile columns are gone; in their place are the
   four issuer-supplied descriptions (Foundational, Emerging, Practicing, Fluent) in a compact
   2×2 grid, with the current label (Practicing) washed in the product's active-band tint. The
   ladder, labels and current marker stay.
6. **Courses completed stat removed.**
7. **"Outstanding" stat → "Upcoming Assessments"**, with the count now **1** (the old 3 counted
   two courses + one Assessment; with the course counter gone, the assessment-only count matches
   the page head's "1 Assessment outstanding" and the single not-started row). The stat's trophy
   icon was swapped to the shipped calendar icon to match the new label (a small semantic icon
   adjustment, not requested).
8. **Stat metas removed** — "(2 courses · 1 assessment)", "(of 4 delivered)" and the course
   counter's "(of 10 in the library)" are all gone.
9. **"Outstanding work" → "Upcoming Assessments"** card title. In round 1 the rows stayed as
   shipped (one Not started, three Completed with View report) and only the title and metas
   changed; round 2 (R2-5) removes the completed rows.
10. **Due meta lines removed** — every `Dashboard_dueMeta__WkWKF` ("Assessment · Completed … ·
    Final Score … · from Attempt 1") is gone; rows carry the status chip, title and action only.
11. **Key takeaways swapped with Score breakdown.** Key takeaways now takes the row-2 left slot;
    Your Performance moves to the full-width bottom row.
12. **Next Steps column added** on the right of Key takeaways: three recommended courses from the
    Foundational AI Skills category (the below-80-target category in Your Performance), numbered,
    with the length inline, linked to the Course Library row anchors in T-20261214-008. The two
    existing coaching columns (What you do well, What to improve) are unchanged.
13. **Peer average removed** from the card: the "Your performance vs peers" heading, the Peer
    average number, the chart legend and the grey peer bar/value in each group are gone. The
    chart shows only the employee's own score per type; the 80 target line and its below/above
    target labels stay.
14. **"Score breakdown" → "Your Performance"** (issuer's capitalisation).
15. **Chart title "Mean of completed assessments" → "Score".**

**Notes and open points.**

- **Recommended courses are category-based, not gap-based.** In round 1 the seeded Vendor spend
  audit Attempt recorded no improvements, so "What to improve" read "No improvements were recorded
  on this Attempt."; round 2 (R2-4) populates two general advice items. Next Steps remains the
  three Foundational AI Skills courses because that category is below the 80 target (50); with the
  added Building AI Skills score (60) that category is also below target, so a real recommendation
  rule may change the set (a separate data/spec decision). The mock can be re-pointed once agreed.
- **Page-head status strip** still reads "1 Assessment outstanding" (lowercase) — it was not in
  comments 7/9, which target the stat label and the card title. The "All Assessments →" link in
  the card head is unchanged.
- **Upcoming Assessments rows** — superseded by round 2 (R2-5): the completed rows are removed,
  and the card lists only Not started / In progress Assessments.
- **Fit rule.** At 1440×900 and 1920×1080 the revised dashboard is still one screen with no page
  scroll and no clipped card (round-2 rows at 1440×900: 253 / 211 / 232). The added label
  descriptions and course column no longer fit the shipped compression at shorter canvases, so
  below 860px height the page switches to a scrolling layout (cards content-height, nothing
  clipped) instead of the shipped `overflow: hidden`. This applies to 1280×800, 1366×768 and the
  ticket-viewer iframe; flag if single-screen at those sizes is still required (it would need
  smaller type/less copy).
- **Wide screens** keep the shipped full-bleed 1440 type/card sizes (no proportional scaling);
  the open T-20261214-005 sizing decision still applies to both dashboards.
- **Baseline retained:** `proposal/employee-dashboard-baseline.html` (the 1:1 mimic; still
  pixel-identical to the running app with chrome hidden). Links to it are not registered in
  `ticket.json`.

**Files.** `proposal/employee-dashboard.html` (revised), `proposal/assets/revision.css` (new),
`proposal/employee-dashboard-baseline.html` (baseline reference, new); `proposal/assets/current-src.css`
unchanged.

**Checks.** No console/network errors; the three recommended-course links resolve to the T-008
Course Library anchors; baseline and revised screens both open full-tab from the review server.
Screenshots were kept in `/tmp`, not committed as evidence.


## Revision round 2 — second batch of issuer comments (2026-12-17)

Applied on top of round 1 to the same `proposal/employee-dashboard.html` and
`proposal/assets/revision.css`. The issuer's second batch numbered 1–5; recorded here as R2-1…
R2-5 to avoid confusion with the first batch.

**R2-1 — Standing widened for a 1×4 label row.** `Dashboard_standing__6IZZ5` grows from ~430px to
~602px: the dial and the learner label stack in a 200px left column, and the standing block takes
the rest of the card. The four ladder labels, the band and the four learner-label descriptions are
now four equal columns in one row (the description cells align under the four ladder segments);
the current label is still washed. This also shortened the AI fluency card (row 1 is 253px at
1440×900, down from 296px).

**R2-2 — all three scores in Your Performance, card squished left.** The chart now shows
Foundational AI Skills 50 (2 assessments), Using AI Skills 100 (1), Building AI Skills 60 (1),
with the 80 target line and its below/above target labels; Your score is 70/100 (mean of the three
category averages). The card is confined to the left column: its right edge is at 891.8px and the
right column starts at 903.8px, so it stops at the dashboard's column split. The row-3 right slot
is now empty — flagged below. Next Steps still lists the three Foundational AI Skills courses
(unchanged from round 1).

- **Mock data added for the third score.** The seed has no completed Building AI Skills
  Assessment (the journey was 0 of 0), so a third score — Building AI Skills 60 — was added for
  the three-score state. Derived figures were adjusted so the screen stays consistent: AI fluency
  65 (mean of 0, 100, 100, 60; still Practicing), Assessments completed 4, journey Building 1 of
  1, Your score 70. The AI-fluency percentile is kept at 47th for the mock, and no `src` data or
  rule was changed. A real implementation would use actual category averages; flag if the mock
  should instead show the real two-score state.

**R2-3 — source meta removed.** "From Vendor spend audit · Attempt 1" is gone from the Key
takeaways card head.

**R2-4 — What to improve populated.** Two general prompting-advice items from the shared catalogue
(#412): "State the task clearly in your prompts." and "Specify the output format in your prompts."
The seeded Vendor spend audit Attempt scored 100 on its fields, so the live data has no
improvement items; these are mock coaching items consistent with the below-target Foundational AI
Skills category. Real implementation needs field-level gaps (or a coaching-rules change) to pick
these; flag if the coaching source should change.

**R2-5 — Upcoming Assessments shows only Upcoming rows.** The three Completed rows (Prompt
foundations, Vendor spend audit, Walkthrough check) are removed; the card now holds only
"Not started · Meeting notes to action list · Start", centred in the card body. An In progress
Assessment would also be listed; the mock data has none. The Upcoming Assessments stat stays 1.

**Fit after round 2.** At 1440×900 and 1920×1080 the page is still one screen with no clipped card;
grid rows at 1440×900 are 253 / 211 / 232. The scroll layout still applies below 860px height:
1280×800 content is ~829px, 1366×768 ~781px, and the ticket-viewer iframe scrolls. The shipped
single-screen-at-1280/1366 contract is not met (a further adjustment would need smaller type or
less copy); flag.

**Open question.** After the performance card moved left, the bottom-right quadrant is empty. If
it should hold another block, or if Your Performance should stay full width with only its content
squished left, confirm.

**Files.** Same as round 1: `proposal/employee-dashboard.html`, `proposal/assets/revision.css`
(updated); baseline reference unchanged.


## Revision round 3 — third batch of issuer comments (2026-12-17)

**R3-1 — learner label under the dial reduced.** `.Dashboard_levelName__Nh_hm`
("Practicing") steps down from the 30px display size to **24px**
(`calc(var(--fs-display) * 0.8)`). The dial, the "Above 47% of peers" line and the standing
block are unchanged.

**R3-2 — "Your score" nudged right.** The left score block in Your Performance now has 14px left
padding (`padding-left: calc(var(--ts) * 14px)`), moving the "Your score" label and 70/100 from
x=42.3 to x=56.3 at 1440. The chart and its three bars are unchanged.

**R3-3 — card titles slightly smaller.** The five card titles (Your AI fluency, Learning progress,
Key takeaways, Upcoming Assessments, Your Performance) step from 19px to ~**17.5px**
(`calc(var(--fs-heading) * 0.92)`). The three Key takeaways column headings (What you do well,
What to improve, Next Steps) step down with them so the hierarchy inside the card stays right;
the smaller "Your standing" and "Your assessment journey" sub-headings (15px) are unchanged.

**Fit after round 3.** Unchanged in structure: 1440×900 and 1920×1080 are one screen with no
clipped card (rows at 1440×900 are 253 / 211 / 232); shorter canvases scroll (1280×800 ≈827px,
1366×768 ≈779px, 1440×790 ≈805px). The bottom-right quadrant is still empty after R2-2.


## Revision round 4 — demo In progress Assessment (2026-12-17)

**R4-1 — one invented In progress Assessment for the demo.** Added **"Reusable Prompting:
Status Table Update"** to the Upcoming Assessments card as an **In progress** row (orange status
marker) with a **Resume** action, above the existing not-started "Meeting notes to action list"
row. Mock demo data only; no `src` change. For the mock it is a Foundational AI Skills Assessment,
so the page stays consistent:

- Upcoming Assessments stat **1 → 2**; page-head strip **"2 Assessments outstanding"**.
- Your assessment journey: Foundational AI Skills **2 of 3** (bar 66.7%); Using AI Skills 1 of 2;
  Building AI Skills 1 of 1. Completed stays 4; delivered is now 6.
- Your Performance and AI fluency remain on completed Assessments only (unchanged: 50 / 100 / 60;
  AI fluency 65; Your score 70).
- The shipped single-line ellipsis on the row title was relaxed so the full name wraps onto two
  lines instead of truncating (the shipped card had a meta line under it; the revised row has
  none).
- Order is in-progress first (Resume) then not-started; the Resume link points to the review
  Assessment attempt screen (`T-20261214-006/proposal/assessment-attempt.html`) like Start.
  Flag if the type should be Using or Building, or the order swapped.

**Fit after round 4.** 1440×900 and 1920×1080 still one screen, no clipped card; the two upcoming
rows fit in the card. Shorter canvases scroll (1280×800 ≈827px, 1366×768 ≈779px).


## Revision round 5 — standing widened slightly further (2026-12-17)

**R5-1 — standing widened a little more.** The left dial/learner-label column steps from 200px to
**172px** and the column gap from 22px to 18px, so `Dashboard_standing__6IZZ5` grows from 602.5px
to **634.5px** at 1440 (+32px, ~5%). The four learner-label description columns grow from 154.6px
to **162.6px** each. The 142px dial and the 150px "Above 47% of peers" line still fit the 172px
column. No other layout, data, type or row-height change; 1440×900 and 1920×1080 remain single
screen and shorter canvases still scroll.


## Revision round 6 — Start / Resume buttons (2026-12-17)

**R6-1 — Start and Resume slightly smaller and orange.** The Upcoming Assessments row actions
change from 32px tall / 15px type / 14px side padding (white with a grey border) to **28px tall,
13.5px type, 11px side padding, an 11px play icon and an 8px radius**. They are filled orange
(`var(--rf-orange)`, #fd5108) with ink text and icon, matching the product `.btn-primary`
treatment; hover flips to ink background with white text. At 1440 the Resume button is 95×28 and
Start is 75×28 (from ~102×32 and ~83×32). The completed-row View report style is unchanged and no
longer appears in this card. Row heights, title wrapping and the rest of the layout are unchanged;
1440×900 and 1920×1080 remain single screen and shorter canvases scroll. If you wanted an orange
outline/text rather than an orange fill, it is a one-rule change.


## Revision round 7 — peer-average bars restored (2026-12-17)

**R7-1 — peer average side-by-side bars in Your Performance.** All three categories again show a
two-bar pair: **You** (orange) beside **Peer average** (grey), with each bar's value above it and
the "You / Peer average" legend restored in the chart head. Values: Foundational you 50 / peers
62.1; Using AI Skills you 100 / peers 82.1; Building AI Skills you 60 / peers 68.4. The Building
peer value is mock (the seed has no Building peers or assessments); Foundational 62.1 and Using
82.1 are the shipped baseline peer averages. The chart aria-label names both series.

The round-1 removals that stay: the left block still shows only "Your score" (70/100), the
"Your performance vs peers" heading stays gone, and the overall Peer average number is not
re-added. The chart title stays "Score", the 80 target line and its below/above labels stay, and
the card width/rows are unchanged. If you want the overall Peer average number back in the left
block alongside "Your score", say so.


## Revision round 8 — button width/spacing, card title, first course name (2026-12-17)

**R8-1 — same-width Start / Resume and more room around the row divider.** Both actions are now a
fixed **96px** wide at 1440 with centred content (Resume was 95px, Start 75px), still 28px tall,
13.5px type and orange filled with ink text. Row vertical padding goes from 2px to **8px**, so the
first button's bottom sits 12px above the divider line and the second button's top 9px below it
(was roughly 6px / 6px). Card height and fit are unchanged.

**R8-2 — "Your AI fluency" → "Your AI Fluency Score"** card title (issuer's capitalisation). The
card id and aria wiring are unchanged.

**R8-3 — first Next Steps course renamed to "Prompting Foundations".** The full catalogue title
"Prompting Foundations: Role, Task and Context" is 341px plus the 45px "· 25 min" meta against a
300px row, so it wrapped. Shown as **"Prompting Foundations"** the row is one line. The link still
targets the same T-008 Course Library row (`#prompting-foundations`), whose own title stays the
full catalogue name; if the catalogue itself should be renamed that is a T-008/`src` change to
confirm. The second and third courses still wrap to two lines — only the first was renamed, as
asked; say if you want those shortened too.


## Revision round 9 — What you do well copy (2026-12-17)

**R9-1 — What you do well uses the issuer's two points.** The coaching bullets are now
**"You validated the AI's output"** and **"You defined the audience in your prompt"**, replacing
the seeded strengths. Terminal full stops are removed from the coaching points: the two strengths
and the two "What to improve" items now read "State the task clearly in your prompts" and
"Specify the output format in your prompts". (If the no-full-stop rule was meant for What you do
well only, say so; it is applied to both coaching columns for consistency.) This is mock coaching
copy; no `src` data or rule changed.


## Revision round 10 — Your Performance x-axis meta removed (2026-12-17)

**R10-1 — per-category count/target lines removed.** The small lines under the Your Performance
x-axis ("2 assessments · 30 below target", "1 assessment · 20 above target", "1 assessment · 20
below target") are gone; only the three category names stay. The 80 target line stays (now
unlabelled in the chart; the aria-label still names the target and both series' values). The freed
height goes to the plot: it grows from ~110px to ~127px at 1440×900. Bars, legend, values and card
height are unchanged; no data or layout change beyond the removed lines.


## Revision round 11 — label descriptions slightly larger (2026-12-17)

**R11-1 — description type up, more of the bottom padding used.** The four learner-label
description lines step from ~11.7px to **~12.5px** (`calc(var(--fs-small) * 0.96)`) with
line-height 1.28 → 1.3, and the AI fluency card's bottom padding goes from 10px to **5px** so the
larger text extends a little into it. At 1440 the description block's bottom moves from 407.2px to
414.1px against a card bottom of 423.2px (gap 9px, was 16px). The 13px label names (dt), the dial,
the learner label and the ladder are unchanged; the longest description (Practicing) still sets the
row at 7 lines with no clipping. Row heights stay 253 / 211 / 232 at 1440×900.

**Fit note.** With the one-line first course (round 8), the removed x-axis meta (round 10) and these
slightly larger descriptions, the dashboard now fits with no page scroll at **1280×800,
1366×768, 1440×790 and 1390×720** as well as 1440×900 and 1920×1080 (doc scroll equals the viewport
at every one). The below-860px content-height fallback stays in the CSS for still shorter
canvases, but it no longer produces a page scrollbar at the verified sizes.


## Revision round 12 — label descriptions no longer repeat the label (2026-12-17)

**R12-1 — descriptions start with the verb.** The four descriptions under the ladder now read:
"Knows basic AI concepts, experiments with AI tools and understands AI outputs need checking." /
"Crafts clear, context-based prompts, knows AI's limits, and reviews AI outputs critically." /
"Plans and evaluates AI outputs carefully, designs safe and reusable AI prompts, and builds simple
workflows incorporating human oversight." / "Leads responsible AI projects with strong governance,
data and access controls, and continually monitors AI performance." The label names (<dt>) stay as
the column headings, and the ladder hover titles were updated to the same shortened descriptions.
The rest of the copy and its punctuation are unchanged; layout and fit are unaffected (1440×900
still one screen).


## Revision round 13 — repeated label names removed from the description row (2026-12-17)

**R13-1 — no bold label inside each description cell.** The `<dt>` names (Foundational, Emerging,
Practicing, Fluent) that sat at the top of each description cell are now **visually hidden** — the
labels already sit above the ladder bar, so the descriptions start directly under it, aligned under
their four columns. The `<dt>` elements stay in the DOM as screen-reader-only labels (the ladder
label row is `aria-hidden`), so assistive tech still hears label + description. The active
Practicing cell keeps its wash. Description copy, type and the card's 5px bottom padding are
unchanged; the standing block is now ~180px high (descriptions 117.5px) and the card keeps its
252.7px height at 1440×900. Fit is unchanged (single screen at the verified sizes).


## Revision round 14 — description type increased (2026-12-17)

**R14-1 — label descriptions up to ~14px.** With the repeated label names hidden (round 13) the
descriptions step up from ~12.5px to **~14px** (`calc(var(--fs-small) * 1.08)`) with line-height
1.25. At 1440 the longest description (Practicing) is 8 lines; the description block now ends at
420.2px against a card bottom of 423.2px (body ends 417.2px), so it uses the bottom padding space.
The card height stays 252.7px with no clipped content; the ladder, the four label names above the
bar, the dial and the learner label are unchanged. Fit stays single-screen at 1440×900, 1280×800,
1366×768, 1440×790 and 1920×1080 (at 1280/1366 the short-canvas auto-height layout gives the card
the extra ~5px it needs and the page still fits the viewport).


## Revision round 15 — "Your standing" removed, bar raised, descriptions larger (2026-12-17)

**R15-1 — no "Your standing" heading; the ladder sits at the top.** The `<h3>Your standing</h3>` is
removed and the standing block is top-aligned (`align-self: start`, `justify-content: flex-start`).
At 1440 the four labels above the band now start at ~213.5px (was ~241px) and the horizontal band
at ~232px (was ~256px), about 24–27px higher; the four labels and the loaded/active wash stay.

**R15-2 — description type up again.** Descriptions step from ~14px to **~16px**
(`calc(var(--fs-small) * 1.23)`, line-height 1.25); at 1440 the longest (Practicing) is 8 lines
and the block ends at 414.8px against the card bottom of 423.2px. The card height stays 252.7px
with no clipping. Under 1320px wide the descriptions use ~14.5px (`* 1.16`) so the narrower
four-column text still fits; 1280×800 stays one screen. The dial, learner label and four labels
above the band are unchanged.

**Fit.** No page scroll at 1440×900, 1280×800, 1366×768, 1440×790, 1390×720 or 1920×1080.


## Revision round 16 — descriptions down, ladder labels up (2026-12-17)

**R16-1 — description type reduced.** Descriptions go from ~16px back to **~14.5px**
(`calc(var(--fs-small) * 1.12)`, line-height 1.25). At 1440 the longest (Practicing) is 8 lines
and the block ends at 403.1px against the card bottom of 423.2px; the card height stays 252.7px.
The under-1320px description override was removed because the smaller base size fits 1280×800
again.

**R16-2 — the four labels above the bar are larger.** Foundational / Emerging / Practicing /
Fluent step from 13px to **15px** (`var(--fs-body)`); the current label stays bold ink, the others
muted. The labels row grows from 15.6px to 18px, pushing the bar and descriptions down ~2.4px.
The large learner label under the dial (24px "Practicing") is unchanged.

**Fit.** No page scroll at 1440×900, 1280×800, 1366×768, 1440×790, 1390×720 or 1920×1080.


## Revision round 17 — spacing around the bar, arrow and descriptions (2026-12-17)

**R17-1 — breathing room between bar, pointer and descriptions.** The pointer arrow now sits
**5px below the band** (was 2px) and the description row's top margin grows from **5px to 16px**.
The arrow runs from bar-bottom +5px to +11px; the descriptions start at bar-bottom +16px, leaving
a 5px gap between the arrow and the first description line. Before, the descriptions started 5px
below the bar while the arrow reached +8px, so the arrow overlapped the description's start.
At 1440 the descriptions now end at 414.1px against the card bottom of 423.2px; the card height
stays 252.7px. Labels stay 15px and descriptions ~14.5px. Under 1320px wide the descriptions step
to ~13.7px (`* 1.1`) so 1280×800 still fits one screen with the new spacing.

**Fit.** No page scroll at 1440×900, 1280×800, 1366×768, 1440×790, 1390×720 or 1920×1080.

**Coordination.** T-20261214-005 and T-20261214-006 are untouched; ticket status was not changed.

## Implemented (17 December 2026)

The revised Employee home shipped on `main`: implementation commits `497df4e` and `9d18a77` on top of the previous ticket commit `6d7ad22`. It is recorded in [ADR-0080](../../../adr/0080-revised-employee-home.md); the analytics spec, CONTEXT, DESIGN, PRODUCT, architecture and testing docs were updated. T-20261214-005 and T-20261214-006 were not edited; this ticket's status was explicitly authorised to be updated by the requester.

**What shipped.** The five-card grid (AI Fluency Score + Learning progress / Key takeaways + Upcoming Assessments / Your Performance, bottom-right empty), white header over the hero, **Your AI Fluency Score** with the 24px aggregate label and **Above X% of peers** line, the movement and percentile columns removed, the four labels at 15px with the 1×4 verb-first issuer definitions under the ladder (16px gap, pointer 5px below the band), **Learning progress** with only the two Assessment stats and the Assessment journey, **Upcoming Assessments** with upcoming rows only (state marker, name, equal-width 96px Start/Resume; no due/meta, completed/scoring rows, View report or Retake), **Key takeaways** in three columns (terminal full stops and source meta dropped; Foundational Next Steps courses, first reading **Prompting Foundations**), and **Your Performance** with Your score, the Score chart, You / Peer average bars and legend and the 80 target, no per-category meta. The home fits one screen at 1440×900, 1920×1080, 1280×800, 1366×768, 1440×790 and 1390×720, with the content-height scroll fallback below 860px height and the stacked layout at ≤1100px.

**Real-data decisions.** The design mock's Building AI Skills 60, in-progress “Reusable Prompting: Status Table Update”, sample coaching copy and other additions are mock illustration; no mock values are hardcoded. The home renders the stored Attempts, so with the clean pilot seed Amara's home shows her real one completed Assessment (Vendor spend audit, Using AI Skills 100 / Fluent), the real two upcoming rows, real key takeaways and the Next Steps courses; the mock's extra chart group and in-progress row appear only when real Attempts exist. Next Steps is implemented as the three **Foundational AI Skills** courses once the employee has a completed Assessment (the approved mock's displayed rule); a “weakest / below-target category” recommendation rule remains a separate data/spec decision, as the notes flagged, because it would have recommended Using AI Skills courses for the pilot's only completed Assessment. The card's **All Assessments / View Assessments** link keeps the shipped state-following target noted in round 1: Outstanding while work remains or nothing is delivered, Completed when only a finished result remains (the proposal's static `?tab=outstanding` was not hardcoded). Review feedback also restored the shipped state-following link and fixed stale comments/docs.

**Verification.** `npm test` 35/35 fast suites; `npm run test:integration` 35/35 (including security and boot); `npm run typecheck`, `npm run typecheck:test`, `npm run lint`, `npm run check:docs`; `npm run build`; full `npm run test:e2e` **30/30** passed after the review follow-up. The browser spec pins the revised five cards, Upcoming-only rows, real AI Fluency Score/label/peer line, Learning progress stats, Your Performance chart/legend, three-column Key takeaways/Next Steps, the state-following All Assessments link, completed-Attempt removal, the 1440×900 / 1920×1080 / 1280×800 / 1366×768 / 1440×790 / 1390×720 fits, and the fresh-employee empty states; the other employee specs and walkthrough/pilot were updated for the new home.

**Review.** Code review (`6d7ad22...HEAD`) findings were addressed in `9d18a77`: the home's “weakest” comments and stale static-counter docs were corrected, the **All Assessments** link restored to state-following, and the state-following link is covered in the home, delivery and multi-Question specs. No unresolved review finding remains.

**Source tree.** The `employee-home` node is refreshed from the shipped app at `9d18a77` (clean pilot seed): `docs/review/src/pages/employee-home.html`, `manifest.json` and `captured.css`. `scripts/review/capture-src.mjs` now collects the report-route styles from the current Prompt foundations report (seed id 1137). Only the affected node was refreshed; the other source pages remain at their earlier snapshots. Ticket marked implemented 17 December 2026.
