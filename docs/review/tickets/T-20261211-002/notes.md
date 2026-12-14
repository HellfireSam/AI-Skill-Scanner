# T-20261211-002 — Admin dashboard: company AI-literacy overview for L&D

## What this ticket asks

Replace the placeholder admin Dashboard. The shipped page is one table: Function · Average ·
Attempts · Assessed · Questions ready, with a few exception lines. It answers one question; an L&D
lead needs the whole programme. This ticket designs the dashboard **from scratch** as the
Organization's AI-literacy overview, using dummy data for the parts the product does not model yet.

**Round 2 update (2026-12-11).** The issuer supplied a reference template for the admin view and
settled the direction: a **full-width, single-screen “Organisation overview”**, with the template's
centre panel changed from a scatter plot to a **score distribution bar chart**. The prototype must
show the whole overview without the page scrolling. The earlier A/B/C directions are retired for this
ticket; the template is now the agreed reading.

**Round 7 update (2026-12-14).** The issuer supplied the reference image again and asked for the
layouts and elements to be followed **strictly** — the graph was different (a histogram instead of the
reference's individual-score plot) and the details were off. This pass rebuilds the screen on the
reference's own terms: individual-score plot, 270° target gauges, ring-stat tiles, five-step heat
legend and the reference's page/card proportions. See “Round 7 — reference-parity pass” below.

## Why the current page is replaced (evidence)

- Captured source: `docs/review/src/pages/admin-dashboard.html` — one Function table (avg, attempts,
  assessed, questions ready) plus an all-functions row. No distribution, no levels, no heat map, no
  participation view.
- Related GitHub issues #256–#259 (design the HR dashboard; v1 coverage/performance/gaps; v2
  recommendations/course attendance/drill-downs) were closed in the bucket-4 backlog cleanup as
  "not planned" — not rejected. This ticket revives the intent against the current product state.
- `DESIGN.md` §7 describes the shipped Ledger and forbids cards/KPI grids. The issuer's template
  deliberately uses card panels, ring gauges and a heat map, so **this prototype is a design-record
  exception**: if confirmed, it needs a DESIGN.md / ADR amendment (flat, zero-radius card language
  and chart vocabulary are the main tensions).

## Thinking as the HR / L&D lead who owns the programme

The dashboard has to answer these without a second report. The template chooses the first four for
the single screen; the rest move to other tabs/views or a later round.

1. **How literate are we?** A company score, the capability levels and the average against target.
2. **Who is being measured?** Assessed vs headcount and the participants list.
3. **How are scores distributed?** The distribution matters more than the average: a 67 average with
   a 40-point spread is a different problem from a tight 67. This is the centre chart.
4. **Where are the gaps?** By Function, team and capability area — the heat map and area progress.
5. **Is the programme moving?** Each assessment's cohort progress (assigned → started → finished).
6. **Is learning working?** Course completion and whether completers score higher.
7. **Who needs attention now?** A watchlist of cohorts and individuals.
8. **What should I do next?** Recommended interventions with an owner and a date.
9. **What else can we assess?** Coverage of assessment types and the planned catalogue.

## Brainstorm — what belongs on the page (kept as the content record)

The template settles the single-screen selection; this inventory is the backlog for the tabs/views
that come after it.

| Priority | Module | What it shows | Why it earns its place |
| --- | --- | --- | --- |
| On the template screen | **Company pulse** | Company average, most common level, assessed count, target | The executive answer in one band |
| On the template screen | **Distribution bar chart** | 64 individual scores in 10-point buckets with level bands and benchmark lines | Replaces the template's scatter; answers "how are we spread" |
| On the template screen | **Area progress** | Share at Practitioner or above per capability area, with targets | Turns the score into three actionable areas |
| On the template screen | **Heat map** | Function × team × capability area with an orange scale | Shows where the gap is and how big |
| On the template screen | **Employees** | Complete / in progress / not started lists with level and next action | The lead's daily work queue |
| Next round | **Trend** | Quarterly company score against a target | "Is it improving" — the template screen has the point-in-time score only |
| Next round | **Assessment programme progress** | Assigned → started → finished per assessment, due date, status | The programme is the delivery vehicle |
| Next round | **Learning uptake and impact** | Enrolments, completions, course score and dimension impact | Justifies the learning spend |
| Next round | **Watchlist** | Cohorts/individuals needing intervention with a reason | Needs its own surface once the template screen is locked |
| Next round | **Recommended interventions** | Ranked actions with owner and date | The page ends in a decision |
| Should | **Assessment-type coverage** | Ready Questions by type and the planned catalogue | Signals the platform's wider scope |
| Could | **Export / board pack** | One-click report for the leadership meeting | Present as the Export action on the template screen |
| Won't | Leaderboards, prediction/forecast modelling, individual rankings | — | Privacy and false-precision risk |

### Candidate content additions worth debating with the issuer

1. **Level names.** The template reintroduces named bands (Novice / Explorer / Practitioner /
   Advanced / Expert). The shipped product retired proficiency-band words (#154, ADR-0046). This is a
   deliberate model decision in the template and needs its own ADR if confirmed.
2. **Capability areas.** The template uses AI Essentials · Role-based Simulations · Prompting. The
   shipped product has Question types (Multiple choice, Single prompt, Conversation). The mock maps
   essentials → MCQ, prompting → Single prompt, role-based simulations → Conversation/agentic work.
3. **Company score definition.** Average of stored Final Scores, assessment-weighted, or
   coverage-adjusted? The mock uses the employee-average with coverage stated beside it.
4. **What leaves the dashboard.** Assessment programmes, learning impact and the intervention queue
   are not on the single screen; they need a home (Assessments view, tabs, or a second page).
5. **Target setting.** A single company target is simple; per-Function/per-area targets are fairer but
   need a governance decision.

## Dummy data used in the prototype (static)

Same Organization shape as the employee ticket: PwC Hong Kong, Business 46 and IT 20 (66 employees).
The template needs named levels, teams and capability areas, so the mock adds them as dummy data.

- **Company average 66.8 / 100**, +4.2 on Q3, target 75 by Q2 2027. **64 of 66 assessed (97%)**.
- **Levels (64 assessed):** Novice (0–39) 9, Explorer (40–59) 17, **Practitioner (60–79) 24 — most
  common, 37%**, Advanced (80–89) 11, Expert (90–100) 3.
- **Distribution bar chart (10-point buckets):** 0–9: 1, 10–19: 1, 20–29: 3, 30–39: 4, 40–49: 8,
  50–59: 9, 60–69: 13, 70–79: 11, 80–89: 11, 90–100: 3 (n = 64). Benchmark lines: company 66.8,
  Business 72.4, IT 55.8.
- **Capability areas — share at Practitioner or above:** AI Essentials 60% (on its 60% target),
  Role-based Simulations 39% (below), Prompting 51% (below).
- **Heat map, teams:** Business (45 assessed): Finance 18, Operations 8, Sales 19. IT (19 assessed):
  IT Service Desk 12, IT Infrastructure 7. Business overall 62 / 43 / 55 / 53; IT 54 / 30 / 41 / 42;
  all employees 60 / 39 / 51 / 50 for AI Essentials / Role-based Simulations / Prompting / Overall.
- **Employees:** 5 complete rows (Priya Nair · Finance · Practitioner; Daniel Wong · IT Service
  Desk · Explorer; Sofia Marques · Sales · Advanced; Kenji Ito · IT Infrastructure · Expert; Amara
  Okafor · Business · Practitioner), 1 in progress (Elena Rossi · Finance) and 1 not started
  (Hugo Muller · IT Infrastructure).
- **Also specified for later rounds:** assessment programmes (AI Prompting Fundamentals 66 assigned /
  58 finished / 66.8 avg / due 19 Dec; Responsible AI & Data Handling 32 / 4 / 71.2 / due 9 Jan;
  Agentic Workflows 20 assigned, opens Jan); learning 41 enrolments / 28 completions (68%) / +6.3 on
  the related dimension; watchlist (6 IT below 50 on Description-style work, 2 non-participants,
  4 overdue); coverage Multiple choice 1, Single prompt 1, Conversation 1, planned Prompt safety,
  Data analysis with AI, AI governance and risk, Agent design.

## Settled direction — “Organisation overview” (issuer template)

One full-width screen, no page scroll (verified at 1440×900, 1440×1080, 1280×800 and 1920×1080).

- **Page head:** Organisation overview · PwC Hong Kong · Q4 2026 · 66 employees. Filters: Function
  (All / Business / IT), All teams select, Export.
- **Left, top — Capability overview:** 64 people assessed with a 97% ring; Practitioner as the most
  common level with a 37% ring; company average 66.8. Beneath it the **centre chart** is a score
  distribution bar chart: 10-point buckets, shaded level bands (Novice → Expert), benchmark lines for
  company/Business/IT averages and the employee count above each bar. This is the one change from the
  supplied template, which used a scatter plot.
- **Left, bottom — Heat map by function and team:** Function and team rows × AI Essentials /
  Role-based Simulations / Prompting / Overall, orange scale with a legend.
- **Right, top — Area progress at a glance:** three ring gauges (60% / 39% / 51%) with on-track /
  below-target states and the 60% target.
- **Right, bottom — Employees:** Complete (64) / In progress (1) / Not started (1) tabs and an
  employee list with level and assignment progress ("2 of 3 finished"). Selecting a name opens a
  floating **assigned-work window**: per-assignment status (Completed / In progress / Not started),
  type, due date and Final Score, with the same counts in the window header. This is the admin's
  answer to "whose assigned work is not finished yet" without leaving the page.
- **Edge cases covered by the mock:** no-scroll full-width fit (1440×900, 1440×1080, 1280×800 and the
  720-high ticket-viewer frame), tabs switch, employee rows open the assigned-work window by mouse
  and keyboard, Escape / backdrop / close return focus to the row, ring and bar chart render
  without JS, `?chrome=0` hides the review bar for a clean capture. Filters are static in this cut.

Trade-off to flag: the template's card panels, rounded corners, ring gauges, the five-step heat scale
and the denser type ramp (11–15.5px secondary roles) are a departure from `DESIGN.md` (zero radius, no
cards, flat charts, its published type steps). Following the issuer's template is the right call for
this cut, but the design record needs an amendment before the build.

## Round 3 — dashboard readability, benchmark legibility, employee drill-down (2026-12-11)

Issuer feedback on the round-2 screen, applied as one iteration of the same direction:

1. **Type is now dashboard-scale.** The round-2 screen used 9.5–12px labels, which read as chrome
   rather than content. The role scale is now: page title 27, card titles 15.5, names 13.5, body /
   help 12.5–13, table rows 12.5, metadata 11.5–12, and no visible text below 11. The page still fits
   without scroll; the heat map, employee list and gauges now size to their content instead of
   clipping the last row inside the card.
2. **Benchmark averages are told apart by more than colour.** Company 66.8 is a **solid** dark line,
   Business 72.4 a **long-dashed** orange-deep line, IT 55.8 a **dotted** grey line — three patterns,
   three weights, a white halo so they read over the bars, pattern-matching swatches in the key, and
   a staggered inline label on each line (IT 55.8 / Company 66.8 / Business 72.4). Every label is
   also named in the chart's `aria-label`.
3. **Participants → Employees, with drill-down.** The card and its empty-state copy say *Employees*.
   Rows are buttons (chevron affordance) that open a floating assigned-work window: header with name,
   team, level; summary counts; assignment rows with type, due date, status swatch and score; footer
   note and Close. The window traps focus, closes on Escape / backdrop / X, and returns focus to the
   row. Demo data uses the programme shape already listed above (AI Prompting Fundamentals 66/58,
   Responsible AI & Data Handling 32/4, Agentic Workflows 20, opens January), so a person who is
   "complete" for the assessment can still have outstanding programme work — the point of the pop-up.

## Round 4 — reference-image layout for the two sections (2026-12-11)

The issuer supplied a new reference screen and asked the **Capability overview** and **Area progress
at a glance** sections to follow it. This supersedes the round-2 arrangement for those two sections;
the rest of the screen (page head and filters, heat map, Employees drill-down, static demo data) is
unchanged.

- **Capability overview — two ring-stat tiles over one individual-score plot.** The five-cell stat
  strip is replaced by two bordered tiles, each with value + label + meta and a ring on the right:
  **64 · people assessed** (97% of 66 invited, ring 97%) and **Practitioner · most common level**
  (24 people · 37% of assessed, ring 37%). The company average is no longer a tile: it lives in the
  chart legend ("Company average 66.8"), and the movement/target sit in the card note
  (`n = 64 assessed of 66 · company +4.2 on Q3 · target 75 by Q2 2027`).
- **The centre chart returns to individual scores (superseded by Round 5).** It is now "Individual
  scores and key benchmarks": one dot per assessed employee on a 0–100 scale, colour-stepped by capability level,
  inside the Novice / Explorer / Practitioner / Advanced / Expert bands, with the same
  solid / dashed / dotted company / Business / IT benchmark lines. The 64 dots are generated from the
  documented bucket counts (9 / 17 / 24 / 11 / 3), so the distribution is the same data the round-2
  histogram showed. Level names sit in pill labels above the plot; the x-axis is 0/20/40/60/80/100.
- **Area progress — three large rings in a row.** Each area is a column: a large ring with the
  percentage, a status chip ("On track" / "Below target") and the area name beneath it. The card
  closes with a single "Target: 60%" line, as in the reference.

The chart is static HTML (no JS) and keeps its `aria-label` description; the dots are colour-only
decoration on top of the labelled bands and benchmark legend. Checked at 1440×900 / 1440×1080 /
1280×800 and the 720-high ticket-viewer frame (the plot compresses at 720 but nothing clips); at 390
the stat tiles stack and the level pills are hidden.

## Round 5 — bar chart restored (2026-12-11)

Issuer asked to use the bar chart instead of the individual-score plot. The Capability overview
keeps the Round-4 two ring-stat tiles, the level pills and the pattern-coded benchmark legend; the
centre panel goes back to the score-distribution histogram (10-point buckets with the employee count
above each bar, x-axis `0–9` … `90–100`) over the Novice → Expert bands. Bars are static HTML/CSS, so
the chart still renders without JS and uses the same documented bucket counts (9/17/24/11/3) and
company/Business/IT averages. Area progress, the Employees drill-down, the heat map and the page head
are unchanged from Round 4.

## Round 6 — the four cards share one aligned 2×2 grid (2026-12-11)

Issuer asked the four boxes to align their borders: the horizontal seam between the top row
(Capability overview · Area progress) and the bottom row (Heat map · Employees) must be one straight
line, as in the reference. The two independent column stacks are replaced by a single 2×2 grid with
shared row heights, so all four cards are the same height per row and the middle separator runs
straight across both columns. To make the taller shared rows read intentionally:

- the heat table now grows to fill its card (taller rows, like the reference);
- the Area-progress rings scale with the available height and are vertically centred;
- the Employees hint is hidden on short frames (≤790px) and the list rows tighten at ≤750px so all
  five rows stay visible in the 720px ticket-viewer frame;
- below 1080px the grid stacks to one column in reading order (capability → area progress →
  heat map → employees).

Verified: the seam delta is 0 at 1440×900, 1440×1080, 1280×800, 1366×768 and the 720px viewer frame;
no card clips; the chart header stays on one line at 1280; interactions are unchanged.

## Round 7 — reference-parity pass (2026-12-14)

Issuer direction: *“you should strictly follow the reference image for the layouts and the elements.
Currently, the graph is different, and the details are slightly off compared to the reference.”*
The direction is settled; this round is a fidelity pass over the same content and demo data. The
screen is rebuilt on the reference's own composition rather than “reference-like”:

- **Page frame.** One white ground (no grey page fill); header 56px with the reference's primary nav
  (Dashboard · Assessments · Question log · Employees) and the round “HL” account avatar; the page
  title is the reference's **serif display type** with the page subtitle removed; the filter row
  (Function segmented All/Business/IT · All teams · Export) uses the reference's compact 33px controls
  and right alignment. Cards start at the same y as the reference with its 31px page gutter, 14px grid
  gap and 900:463 column ratio; the four cards share one 2×2 grid (420:290 rows) so the middle seam is
  one line.
- **Capability overview.** Two bordered ring-stat tiles (value · label/meta · ring on the right) over
  the **individual-score plot**, which replaces the histogram: one dot per assessed employee on a
  0–100 scale inside the Novice→Expert level bands, the three pattern-coded benchmark lines (solid
  company 66.8, dashed Business 72.4, dotted IT 55.8), level pills centred over their bands and the
  reference's 0/20/40/60/80/100 axis. The chart is still static HTML/CSS (no JS) and keeps its
  `aria-label`; the 64 dots are generated from the documented bucket counts (1/1/3/4/8/9/13/11/11/3),
  so the sample is honest — the reference template's far denser swarm is a function of its 10,906
  assessed people, not of this organisation's 64.
- **Area progress at a glance.** The rings are now the reference's **270° gauges** (open at the
  bottom, 7:30 → 4:30 sweep) with a dark **target tick at 60%**, rounded arc ends, the percentage
  inside, the status chip in a tinted rectangle (no outline, no dot) and the area name beneath; the
  card closes with a rule and “Target: 60%”.
- **Heat map.** Five-step orange scale with a contiguous five-swatch legend (“Under 35%” … “65% and
  over”), compact ~25px rows that fill the card, white gutters between cells, a two-line
  “Role-based Simulations” header, and an unfilled, rule-topped “All employees” row as in the
  reference.
- **Employees.** Rows end in a bordered level badge (as in the reference) instead of the level +
  “n of 3 finished” + chevron stack; the row is still the button that opens the assigned-work window,
  the “View all” link and hint line are gone, and the tabs keep the reference's bold-underline
  treatment.

**Decisions taken in this pass**

1. **Demo data is unchanged.** The reference is a generic template at 10,906 people; this ticket's
   organisation is 66 employees and its demo data was settled in earlier rounds. The layout and
   elements follow the reference; the numbers, names and levels stay the ticket's.
2. **Level bands keep the agreed thresholds** (40/20/20/10/10 for Novice→Expert). The reference's
   hand-drawn bands are ~40/17/13/15/15 and its pills sit accordingly; copying that would misstate
   the level model, so the pills are centred on the honest bands instead.
3. **“Employees” stays** even though the reference card is titled “Participants” — the rename was an
   explicit Round-3 issuer decision, and the assigned-work drill-down lives in this card. The default
   tab stays “Complete” (the reference shows “In progress”, but this organisation has one in-progress
   employee).
4. **Header/nav follows the reference image** for this screen (Assessments added, Manage Accounts
   shown as Employees, Settings omitted). That is outside the dashboard brief; flagged as an open
   question below.
5. **The capability-card note** (“n = 64 assessed of 66 · company +4.2 on Q3 · target 75…”) is
   removed to match the reference page head; coverage still reads on the first tile and the company
   average in the chart legend.

Verified: no page scroll and no clipped card content at 1440×900, 1280×800, 1366×768 and the ticket
viewer's 1390×720 frame with the review bar **on and off**; tabs switch, rows open the assigned-work
window by mouse, the window traps focus, Escape/backdrop/close return focus to the row; no console
errors; no iframe-specific CSS. Captures refreshed below.

## Round 8 — repo typography and dot legibility (2026-12-14)

Issuer: *“use the repo's font family and the graph currently looks weird, please enlarge the size of
each dot.”*

- **Fonts pinned to the repo's families.** The four card headings are `<h2>` elements, so they were
  inheriting `captured.css`'s base `h1, h2 { font-family: var(--serif) }` rule and rendering in
  Charis SIL. Card titles are UI copy (DESIGN.md: serif display is for page titles and the chat
  session title only), so they are now pinned to `var(--sans)` — Arimo — which is also the reference
  image's card-title face. The page title stays on `var(--serif)`, the repo's `.page-title` family and
  the reference's display face; its negative tracking was removed for the repo's “no letter-spacing”
  rule. A computed-font audit of every text node on the screen now reports only the two repo families:
  Arimo for nav, card titles, tile values, chart labels, gauges, tables and list copy; Charis SIL only
  for the page title, the AI Skill Scanner wordmark and the review-bar title.
- **Dots enlarged.** The plot dots went from 5.5px to `clamp(8px, 1.12vh, 10.5px)` (~10px at 1440), so
  64 individual scores read as a distribution instead of dust. Dot centres keep their score/jitter
  positions, and the benchmark lines still draw above them.
- Verified: no page scroll or clipped card content at 1440×900, 1280×800, 1366×768 and the 1390×720
  viewer frame with the review bar on and off; no console errors; chart/rings/heat map still render
  without JS; captures refreshed below.

## Round 9 — centred dot accumulation and aligned gauges (2026-12-14)

Issuer: *“the dots in the graph should accumulate from the vertical center, and grows up and down
when a new dot is added on that horizontal interval … the 3 wheels on the right are not aligned
horizontally, make sure they meet at the same vertical top.”*

- **Dot plot, not a scatter.** The individual-score plot is now a centred dot plot. One dot per
  assessed employee (64), grouped into **five-point score intervals**; inside each interval the dots
  stack symmetrically around the plot's vertical centre line — the first dot sits on the centre, the
  next goes up, the next down, and so on (`bottom: calc(50% ± n × step)`), so a column grows in both
  directions as people are added. The step follows the dot size (`--step: calc(var(--dot) + 2.2px)`),
  so the columns keep their gaps at every viewport, and dot colours still step by level band. The
  documented 10-point bucket counts (1/1/3/4/8/9/13/11/11/3) are unchanged; the aria-label now
  describes the centred accumulation. No jittered dots remain.
- **Gauges share one top edge.** The area-progress ring grid used `align-items: center`, which
  centred each column on its own height — the two-line “Role-based Simulations” name was taller, so
  the middle gauge sat higher than its neighbours. The grid now top-aligns (`align-items: start`), so
  all three gauges start on the same vertical line (verified: all three gauge boxes at y = 252.1 at
  1440×900) and the status chips and names start on common lines too.
- Verified: no page scroll or clipped card content at 1440×900, 1280×800, 1366×768 and the 1390×720
  viewer frame with the review bar on and off; no console errors; the plot, gauges and heat map still
  render without JS; captures refreshed below.

## What the mock does not decide (specs needed before build)

- The level model and bands, the capability areas and how they map to Question types — ADR needed.
- The analytics queries and their derivation rules (score aggregation, coverage, at-risk threshold,
  level thresholds, area share, heat-map colour breaks) — one-page `docs/specs/` draft.
- The assignment model and programme definition — GitHub #243/#244.
- Courses, enrolments and recommendation rules — GitHub #253/#254.
- Anonymisation and cohort-size rules: no individual score in a cohort smaller than N; the
  participants list names individuals only for an admin.
- Whether "AI literacy score" is persisted or computed on read.

## Open questions for the issuer

1. Is the **level model** (Novice → Expert) confirmed, given the shipped product retired proficiency
   bands (ADR-0046)? If yes it needs an ADR and threshold definitions.
2. Are the **capability areas** (AI Essentials / Role-based Simulations / Prompting) the right three,
   and how do they map to the Question types as more assessment types ship?
3. Where should **assessment-programme progress, learning impact and the intervention queue** live —
   an Assessments view, tabs on this dashboard, or a second page?
4. Should the filters be **functional in the next cut**, and does the dashboard need a period/quarter
   selector beyond Q4 2026?
5. What is the **headline company score** definition, and is the 60% “Practitioner or above” target
   the right one for every area?
6. Is the **template visual language** (cards, radius, gauges) approved as a design-record exception?
7. **Header/nav.** Round 7 followed the reference's nav (Dashboard · Assessments · Question log ·
   Employees) and dropped Settings to match the image. Is that the intended shipped nav, or should this
   screen keep the product's current nav (Dashboard · Question log · Assessments · Manage Accounts +
   Settings)?
8. **Level-band proportions and density.** The reference's shaded level bands are hand-drawn
   (~40/17/13/15/15) and its plot is packed with its 10,906 people. The screen keeps the agreed
   thresholds and one dot per assessed employee (64), so it reads lighter than the reference. Confirm
   the bands stay threshold-true rather than drawn to the template.

## Proposal

`proposal/admin-dashboard.html` — one full-width, single-screen Organisation overview, built to
the issuer's reference image (round 7). `?chrome=0` hides the review bar for a clean capture. Static
demo data. Layout: four cards in one shared 2×2 grid (Capability overview and Area progress on the top
row, Heat map and Employees on the bottom), with two ring-stat tiles over the individual-score plot in
Capability overview and three 270° target gauges in Area progress. Interactions in this cut: the
Employees status tabs and the assigned-work window (select any employee; the level badge is the
affordance); the plot, gauges and heat map are static HTML/SVG/CSS and need no JS. The pop-up is
ticket-local (review-only), not a kit component.

## Captures (clean chrome)

- 1440×900 — `proposal/captures/admin-dashboard-1440x900.png`
- 1280×800 — `proposal/captures/admin-dashboard-1280x800.png`
- 1440×900, assigned-work window on Daniel Wong — `proposal/captures/admin-dashboard-employee-work-1440x900.png`

Captures are clean chrome (`?chrome=0`), refreshed for round 9.

## Implementation (from the confirmed ticket, 2026-12-14)

Shipped as agreed into `src/`: `src/app/admin/dashboard/page.tsx` renders the full-width
single-screen Organisation overview (`src/components/admin-dashboard/**`). The issuer approved
shipping the agreed mock **as-is**, so the tiles, dot plot, gauges, heat map and Employees
programme are static demo data in `src/components/admin-dashboard/demo-data.ts`; the CSS is the
repo's first scoped CSS Module and the assigned-work window builds on the shipped shared
`Dialog` primitive. The old Ledger table and its real analytics queries are no longer on the
page (the Question log and Assessments remain reachable from the nav).
Acceptance: the G5 pilot journey asserts the new dashboard and its Employees window in fixture
mode.

Gaps unchanged from the design round: the level model, capability areas, analytics derivation
and assignment/course programme still need an ADR/spec; until then this page reads no stored
data.

Known gaps recorded by the Lead's post-implementation review: the brief's learning-uptake,
cohort-intervention and recommended-next-action sections are not shipped (they have no model);
the Function/team filters and Export are illustrative and disclosed in the document's sr-only
line. The static demo data's disclosure is weaker here than on the Employee home and should be
raised to a visible demo label if the screen is ever shown to a wider audience.
