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
| On the template screen | **Participants** | Complete / in progress / not started lists with level and next action | The lead's daily work queue |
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
- **Participants:** 5 complete rows (Priya Nair · Finance · Practitioner; Daniel Wong · IT Service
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
- **Right, bottom — Participants:** Complete (64) / In progress (1) / Not started (1) tabs and a
  person list with level and next action.
- **Edge cases covered by the mock:** no-scroll full-width fit, tabs switch, ring and bar chart render
  without JS, `?chrome=0` hides the review bar for a clean capture. Filters are static in this cut.

Trade-off to flag: the template's card panels, rounded corners and ring gauges are a departure from
`DESIGN.md` (zero radius, no cards, flat charts). Following the issuer's template is the right call
for this cut, but the design record needs an amendment before the build.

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

## Proposal

`proposal/admin-dashboard.html` — one full-width, single-screen Organisation overview.
`?chrome=0` hides the review bar for a clean capture. Static demo data; the only interaction in this
cut is the Participants tab switch.

## Captures (clean chrome)

- 1440×900 — `proposal/captures/admin-dashboard-1440x900.png`
- 1280×800 — `proposal/captures/admin-dashboard-1280x800.png`
