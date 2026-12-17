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
