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
9. **"Outstanding work" → "Upcoming Assessments"** card title. Rows stay as shipped (one Not
   started, three Completed with View report); only the title and metas change.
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

- **Recommended courses are category-based, not gap-based.** The seeded Vendor spend audit Attempt
  recorded no improvements, so "What to improve" still reads "No improvements were recorded on
  this Attempt." The Next Steps courses are the Foundational AI Skills ones because that category
  is below the 80 target (50). If Next steps should follow recorded coaching gaps instead, that
  needs a recommendation rule (a separate data/spec decision); the mock can be re-pointed once
  agreed.
- **Page-head status strip** still reads "1 Assessment outstanding" (lowercase) — it was not in
  comments 7/9, which target the stat label and the card title. The "All Assessments →" link in
  the card head is unchanged.
- **Upcoming Assessments rows** still include the three completed Assessments with View report
  (the shipped home read model combines outstanding and recently completed work). If the renamed
  card should list only upcoming rows, that is a read-model/filter change to confirm separately;
  the mock currently keeps the shipped rows and only removes their meta lines.
- **Fit rule.** At 1440×900 and 1920×1080 the revised dashboard is still one screen with no page
  scroll and no clipped card (the 720px grid is split 296 / 203 / 196, and the cards' content fits
  at 1440×900). The added label descriptions and course column no longer fit the shipped
  compression at shorter canvases, so below 860px height the page switches to a scrolling
  layout (cards content-height, nothing clipped) instead of the shipped `overflow: hidden`. This
  applies to 1280×800, 1366×768 and the ticket-viewer iframe; flag if single-screen at those
  sizes is still required (it would need smaller type/less copy).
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

**Coordination.** T-20261214-005 and T-20261214-006 are untouched; ticket status was not changed.
