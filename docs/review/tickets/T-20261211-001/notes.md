# T-20261211-001 — Employee home: agreed dashboard design (round 9)

## What this ticket asks

Replace the placeholder Employee home — a Ready-Questions list plus an empty Attempt table — with the
employee's own AI-fluency home. At the issuer's direction the home is now a **single-screen dashboard
that fits the desktop viewport with no page scroll**, in the same family as the admin dashboard
(`T-20261211-002`) but with employee-specific content:

1. **Your AI fluency** — a wheel showing the employee's score, role level and percentile, with five
   role bands (Novice, Explorer, Practitioner, Advanced, Expert) and the percentile shown against
   Department (primary), then Function, then Company.
2. **Learning progress** — number of outstanding courses and assessments with due dates, number of
   completed assessments and number of completed courses, plus the learning-path modules in progress.
3. **Score breakdown** — the three assessment types: AI essentials, Role-based simulation and
   Prompting, each with its mean score, target and recent movement.
4. **Keep / improve / do next** — concise bullets of what the employee does well, what to improve,
   and the dated next steps, supported by a dimension line.

**Round 9 (2026-12-14):** the issuer supplied the reference dashboard and asked for it to be followed
literally — that settles the direction. The agreed screen is `proposal/employee-home-reference.html`
(registered in `ticket.json`); the six A–F directions remain in `proposal/employee-home.html` as the
exploration record. Details in “Round 9 — the agreed design” below.

**The decision that was open before round 9:** which direction the home should take. Six switchable directions
carry the same data and the same six pieces of content; the question is which visual world and
composition the employee home should own. **A · The Console** (recommended, closest to the approved
admin dashboard), **B · The Instrument** and **C · The Split** are the first set; **D · The Record**
(editorial print page), **E · The Compass** (radial) and **F · The Deck** (full dark console) were added
in round 8 at the issuer's request for three more fundamentally different concepts, not layout tweaks.

## Why the previous direction was replaced (round 7, 2026-12-14)

The round-6 proposal was a report-length portal: a summary band then a long sequence of tables and
lists (distribution, dimensions, outstanding assessments, attempt history, strengths, gaps, next
steps, learning). It was accurate but scrolled for several screens and did not meet the professional,
dashboard-like bar the issuer set. The issuer asked for a single-screen employee home modelled on the
admin dashboard's fit and finish, richer than the shipped vanilla-brands-only page, with a different
content set from the admin's. The brief's old direction names — *A The Brief, B The Profile, C The
Plan* — are superseded by *A The Console, B The Instrument, C The Split*.

- Captured source: `docs/review/src/pages/employee-home.html` — "Ready Questions" table + "Your
  Attempts" table + "How a Session works" rail. No fluency, learning, assignment or next-step content.
- Related GitHub issues #260–#262 (employee training portal; assigned assessments and attempt history;
  personal proficiency summary and next steps) were closed as "not planned" — not rejected.
- `DESIGN.md` §10 defines the employee surface as Ready Questions only. This ticket stays inside the
  product vocabulary (Assessment, Question, Attempt, Session report, Function) and calls "Course",
  "Department" and the role-level mapping out as new model/spec dependencies. Card language (white
  cards, 10px radius, flat fills, hairline separators) follows the admin-dashboard proposal, which
  recorded the same DESIGN.md exception.

## Direction names decided by the issuer in this round

- Five role levels, as listed: **Novice, Explorer, Practitioner, Advanced, Expert** (matching the level
  bands already used on the admin dashboard: 0–39 / 40–59 / 60–79 / 80–89 / 90–100).
- Percentile is shown **against Department first, then Function, then Company** (a nested comparison
  hierarchy, not one anonymous percentile).

## Demo data used in the mock

One Organization (PwC Hong Kong), Function Business, Department Finance; employee **Amara Okafor**.
Numbers stay consistent with the admin dashboard's Amara row (Practitioner, Business, last active
28 Nov 2026).

- AI fluency **78 / 100**, **Practitioner**, **2 points to Advanced**. Percentiles: Finance **76th**,
  Business **78th**, PwC Hong Kong **84th**. +6 points since August.
- Learning progress: **3 outstanding** (2 courses, 1 assessment); **5 assessments completed** (of 6
  assigned); **2 courses completed** (of 4 enrolled). Path modules: Prompting Foundations 7/10,
  Structuring context for AI 1/6, Judgement and verification 0/4; next module "Specifying output
  format" (18 min).
- Outstanding work: Verifying AI output (course, 30 min, due 22 Dec 2026); Writing precise
  instructions (course, 45 min, due 5 Jan 2027); Responsible AI & Data Handling (assessment, 2
  questions, due 9 Jan 2027); Agentic Workflows opens 12 Jan 2027.
- Score breakdown: AI essentials **84** (+3), Role-based simulation **71** (−2, focus), Prompting
  **79** (+6); weighted overall 78, target 80.
- Coach: verification and task framing as strengths (Diligence 88, Delegation 82); output format and
  second answers as improvements (Description 61, Discernment 74); three dated next steps.
- Dimensions: Diligence 88, Delegation 82, Discernment 74, Description 61.

## The six directions

A, B and C are three card-based readings of the same dashboard data. D, E and F deliberately abandon
the card grid, the white-ground-only palette or both, so the issuer is choosing a visual world rather
than a re-arrangement:

- **A · The Console (recommended).** The closest to the approved admin dashboard: a tall AI-fluency
  card down the left (wheel, role progress, percentile hierarchy), with Learning progress and Score
  breakdown in the top row and Outstanding work and Keep/improve/do next in the bottom row. Dense,
  familiar, every card scannable from a metre away. Risk: the right column carries a lot of small copy.
- **B · The Instrument.** A full-width dark instrument band opens the page — the wheel, role progress
  and percentile hierarchy beside the learning-progress counters — with a three-card work row beneath
  (Outstanding work, Score breakdown, Keep/improve/do next). Makes the personal score the memorable
  moment and gives the employee home its own identity inside the admin world. Risk: the dark band is
  the boldest departure from the shipped white surface and needs an ADR if confirmed.
- **C · The Split.** A full-height profile rail on the left (wheel, role progress, percentile
  hierarchy), with the workboard to its right: a compact learning-progress strip and a dated timeline
  of outstanding work over the top, and Score breakdown beside Keep/improve/do next. Work-first
  reading order. Risk: the wheel column is tall and the right-hand cards are tighter at 1366×768.

### Round 8 — three bold alternatives

- **D · The Record.** The home as a printed assessment record, not a dashboard: no cards, no buttons,
  no rounded panels. A masthead with a 2px ink rule, a 170–196px serif score, the wheel rendered as a
  figure with a caption, the percentile hierarchy set as a ruled triptych, then a three-column
  broadsheet of Due next / Learning progress / Score breakdown. Actions are underlined typographic
  links ("Start"); the coaching block is a full-bleed grey band led by a serif summary sentence. Risk:
  the giant serif and the absence of button primitives are a larger DESIGN.md exception than the card
  language in A/B/C.
- **E · The Compass.** A radial page, not a grid: the wheel is the axis at the centre of the page, the
  five role names are labelled around the ring, a 24-tick scale and a thin percentile ring make it a
  measuring instrument, and a hairline crosshair passes through the dial centre. The four content
  modules sit at the corners of the orbit — Learning progress top-left, Outstanding work top-right,
  Score breakdown bottom-left, Keep/improve/do next bottom-right — with the identity and CTA centred in
  the masthead. Risk: the quadrants leave deliberate white space; the reading order is radial rather
  than linear.
- **F · The Deck.** A full-bleed dark command console under the shipped white header (the boldest
  surface in the set): a digital 78/100 readout beside the illuminated dial, learning counters on the
  right, a vertical-gauge Score breakdown with targets and a weak-type orange bar, a three-column coach
  strip, and a four-station "Due next" schedule board across the bottom with day counts. Orange is the
  only signal colour. Risk: a full dark employee surface is the largest visual-world departure; it
  needs an ADR and a check that white-header-to-dark-body reads as intentional in the shipped chrome.

A remains the safe recommendation for a first build. D and F are the strong directional bets; E is the
most conceptual.

## Round 9 — the agreed design (issuer reference, 2026-12-14)

The issuer supplied a reference dashboard for the employee home view and asked for it to be followed
literally. That settles the direction question: the reference is implemented in
`proposal/employee-home-reference.html`, and that file is now the screen registered in `ticket.json`.
The six exploration directions stay switchable in `proposal/employee-home.html` (the review bar's
“Compare A–F” link) as the round-7/8 record; they are not the agreed direction.

What the agreed screen contains, top to bottom:

- **App header** — the shipped brand block (PwC lockup · divider · AI Skill Scanner wordmark), a
  divider, the reference's primary nav (Dashboard active, Assessments, Learning library, Insights)
  and the account avatar, over the hero. The PwC lockup is kept so this page syncs with the other
  product pages; the reference itself showed only the wordmark.
- **Faceted orange hero** — a right-anchored geometric graphic behind the header and page head.
- **Page head** — “Welcome back, Amara”, the PwC Hong Kong · Finance, Business · Q4 2026 · demo-data
  subtitle, the next-deadline strip (“Next deadline: 22 Dec 2026 (11 days)”) and the stacked
  Learning library (dark) / Continue learning (orange) actions.
- **Your AI fluency** — inner score ring 78 and outer percentile ring 76; Practitioner, 76th
  percentile, +6 since August, the outer-ring caption; the “Your standing” five-level ladder with
  the marker on Practitioner; Department Finance 76th / Function Business 78th / Company PwC Hong
  Kong 84th.
- **Learning progress** — 3 outstanding (2 courses · 1 assessment), 5 assessments completed (of 6
  assigned), 2 courses completed (of 4 enrolled); the three learning-journey modules and their bars;
  the next-module hint strip.
- **Score breakdown** — your score 78 vs peer average 74 (+4), plus a grouped bar chart of the three
  assessment types against peer averages and the 80 target, with the existing per-type movement and
  target-gap labels.
- **Outstanding work** — the four dated rows with Start / Not open, as before.
- **Key takeaways and next steps** — strengths / improvements / dated next steps in one card.
- **Your key dimensions** — Diligence 88, Delegation 82, Discernment 74, Description 61 as four rings
  on an orange-tint ground.

### Fidelity pass (issuer feedback, same round)

The first build was judged not close enough to the reference. It was rebuilt on the reference's own
visual terms rather than "reference-like":

- **Typography is the reference's editorial type.** Charis SIL serif for the page title, card titles,
  the level/percentile display, all large numerals and the section subheads; Arimo for nav, labels,
  metadata, buttons and body copy. The first build used sans everywhere, which is what made it read
  as a generic dashboard.
- **Brand chrome is the product's.** The PwC lockup is back next to the AI Skill Scanner wordmark
  (the reference showed a wordmark only), so the page sits in the shipped header family.
- **The hero is a bold saturated faceted graphic**, not the earlier pale stripe wash: large flat
  orange/deep-red planes anchored top-right with white shards and a jagged lower edge, extending
  behind the header and page head.
- **Scale is proportional.** Every size is a multiple of a type scale (height × width) and a vertical
  rhythm scale, with an extra factor when the review bar consumes 44px. The same composition
  compresses at 1280×800, 1366×768 and 1390×720 instead of hiding rows or shrinking one card.
- **Card craft matches the reference**: 16px radius, hairline border, faint shadow, generous padding,
  larger supporting type; the Learning progress and Key takeaways cards were retuned so all content
  fits at every target size (no clipping; card interiors verified, not just the page height).

### Follow-up changes after the fidelity pass (same round)

1. **Type raised.** The whole type scale went up ~14% (`--ts` 1 → 1.14, with the short-viewport
   steps scaled with it): card and section headings, statistics, metadata, chart labels, date tiles,
   hint strip and control labels are all larger. To keep the no-scroll contract the grid was
   rebalanced — rows are now `1.04fr / 1fr / auto`, Key takeaways is auto-height and full width, and
   the dial, tile and spacing values were re-tuned. All four target sizes still fit with the review
   bar on and off, and every card interior was re-measured for clipping.
2. **“Your key dimensions” card removed** at the issuer's request. The dimension scores still appear
   where they support the coaching copy in Key takeaways (Diligence 88, Delegation 82, Discernment
   74, Description 61), but there is no standalone dimensions card.
3. **Hero graphic.** The issuer supplied the final hero image and asked for it to be used. It is saved
   at `proposal/hero-options/hero-issuer-supplied.png` and wired into the page as the hero: a wide
   right-anchored PNG scaled to the band height and clipped by the hero container, so the band of
   overlapping gradient panels reads at the designed height while its left side fades into the page.
   The earlier inline stacked-row artwork and the five shape alternatives remain in
   `proposal/hero-options/` for comparison; `?hero=2…6` previews an alternative in place, and with no
   parameter the page shows the supplied image. Earlier rejected attempts: crystal cluster, stacked
   shards, low-poly mesh, origami fold, mosaic facets, glass stack, a translucent-panel pass, a
   smooth/evenly stepped taper (too predictable), and the drawn stacked-row builds (superseded by the
   supplied image). Tools for this style:
   [Figma](https://www.figma.com/) or [Adobe Illustrator](https://www.adobe.com/products/illustrator.html)
   (layered transparent vector panels with blend modes) or [Canva](https://www.canva.com/) shape
   collages; PwC-branded report/slide templates use the same translucent-panel motif. The generative
   tools first explored (Haikei, fffuel, Trianglify) produce a different, more geometric look.

### Small follow-ups (same round)

- The **Continue learning** button was lightened from brand orange (`#FD5108`) to amber (`#FFB020`)
  at the issuer's request, matching the reference's golden CTA; the dark "Learning library" button and
  the rest of the orange system are unchanged.
- **“Learning library” was renamed to “Course library”** at the issuer's request — both the nav item and
  the dark head action now read **Course Library** (title case as the issuer confirmed).
  Existing mentions of a “learning library” in the brief/backlog are unchanged; routes/feature naming for
  the build should follow the new label.
- The two head CTAs were **raised ~6px and the gap between them tightened to 8px** so the amber button's
  lower border no longer sits flush on the hero band's bottom edge (clearance is now ~14px instead of
  ~4px at 1440). The dark button still clears the header. Applies at every target size via the shared
  scale factors.
- The hero now uses the issuer-supplied image (`proposal/hero-options/hero-issuer-supplied.png`) as
  described above; the drawn alternatives remain for comparison behind `?hero=2…6`.

### Decisions taken without asking

1. **The reference's own inconsistencies were corrected, not copied.** Its “Your standing” labels ran
   Novice, Practitioner, Explorer, Advanced, Expert; the screen uses the agreed order (Novice,
   Explorer, Practitioner, Advanced, Expert) with the marker on Practitioner. Its sentence read “You
   are in the 76th percentile in Business”, while its own columns said Department Finance 76th /
   Function Business 78th; the screen says “in Finance”, consistent with the agreed Department-first
   hierarchy. Its avatar read “AH”; the screen uses AO for Amara Okafor.
2. **Peer averages are new static dummy data.** The reference adds peer scores (74 overall; 80 / 80 /
   76 by assessment type; +4 vs peers). Whether peers are taken per assessment type, per Department,
   per Function or per company, and the minimum cohort size/privacy rule, is a model decision to be
   reported — not specified here.
3. **The reference's visual language is a `DESIGN.md` exception.** Rounded 14px cards, rounded
   buttons/strips, an orange gradient hero, coloured icon chips and a dense 9–12px secondary ramp go
   further than the admin dashboard's card language; an ADR is needed if confirmed.
4. **Static affordances.** Nav links, the Q4 cycle selector, the refresh control, Start and Not open
   are present as the reference shows them but do not act in this cut.
5. **Copy kept verbatim where the reference is explicit.** “4 above target” / “9 below target” / “1
   below target” is kept as the reference words it (it means points against the 80 target) — it reads
   as a count; see the question below.

### Fit and verification

- No page scroll and no horizontal clipping at **1440×900**, **1280×800**, **1366×768** and the
  ticket viewer's **1390×720** frame, with the review bar on and off; no console errors; the same DOM
  compresses through vh-based clamps rather than hiding content between sizes.
- Every card's interior was measured at all four sizes: no card scrolls its content, no text is
  horizontally clipped, and the grid keeps the reference's row proportions. Body content is ≥10px at
  1440; the smallest print (date day-counts, chart meta, hint strip) is ~9–10px at 1440 and ~8px at
  the 720 frame. The 1440 capture is the reference-parity view; the 720 capture is the viewer-frame
  check.
- The 66px avatar, the nav underline and all controls have visible focus styles; icons are inline
  proposal-local SVG in the product's 24px/1.75-stroke drawing style (icon set extension is a
  kit-promotion candidate).

### Open questions for the issuer

1. **Header/nav.** The PwC lockup is restored per your note. The reference adds routes the shipped
   product does not have (Assessments, Learning library, Insights) — are those in scope for the
   employee surface's first build, or should the nav stay as shipped?
2. **Peer comparison model.** What cohort is the peer average taken over (assessment type, Department,
   Function or company), and what minimum cohort size applies? Needs a model decision/spec.
3. **Visual-world exception.** Is the rounded/hero/pill world approved for the employee home, and does
   the admin dashboard (T-20261211-002) follow it or keep its current card language?
4. **Copy.** Keep “4 above target” as the reference words it, or write “4 points above target”?
5. **Percentile sentence.** Lead with Department (Finance 76th, as now) or Function (Business 78th)?
6. **First-build scope.** Are the learning-library/course routes real in this build or links to a
   later surface, and does the Q4 selector imply a period switcher?

## Fit and verification

- No page scroll and no clipped content at **1440×900**, **1280×800**, **1366×768** and the ticket
  viewer's **1390×720** frame, with the review bar on and off, for all six directions. Verified by DOM
  measurement (document scroll height equals viewport height; no card or main overflow).
- The six-button review bar stays on one row at 1280–1440 (a wrapped bar would misstate viewport
  height); below 1080 every direction stacks and scrolls like the rest of the product.
- No console errors or failed assets; the `impeccable` design detector returns no findings on the
  proposal.
- Narrow layout (≤1080) stacks all content in reading order and has no horizontal overflow at 390.

## What the mock does not decide (specs needed before build)

- The assignment model (container, targets, shared Attempt Policy, due dates) — GitHub #243/#244/#246.
- The course/enrolment/completion model and how rubric dimensions map to recommended courses —
  GitHub #253/#254.
- The derivation rule for the employee AI-fluency score, the level-band thresholds (the admin
  dashboard's five bands are a DESIGN.md exception needing an ADR) and the percentile privacy rule.
- How Department and Function are modelled for percentile comparison, and how the company percentile
  is computed with small cohorts.
- Where the learning library, course player and Session reports live (routes are linked, not designed
  here).
- If a bold direction is chosen, its design-system exception needs an ADR: D removes the card and
  button primitives in favour of typographic actions and a full-bleed grey band; E removes the card
  grid in favour of a radial composition; F makes the whole employee content area dark.

## Open questions for the issuer

1. Which visual world should the employee home own: the admin-dashboard card family (A/B/C), the
   printed record (D), the radial compass (E) or the dark console (F)?
2. If a card direction wins, is the dark instrument band in B acceptable as the employee home's
   identity, or should the employee home stay white-ground like the admin surfaces (A and C)?
3. Should the percentile headline stay Department-first, or lead with Company for a broader benchmark?
4. Is the four-item dimension line enough context, or should the dimension profile have its own card
   in a later round?
5. Does the first build include course content, or only progress plus deep links to a learning library?

## Proposal

**Agreed screen:** `proposal/employee-home-reference.html` — implemented strictly from the issuer's
round-9 reference; one screen, no variants (it is the chosen direction). `?chrome=0` hides the review
bar for a clean capture.

**Exploration record:** `proposal/employee-home.html` — the six switchable directions A–F from rounds
7–8 (`?direction=A|B|C|D|E|F`), kept for comparison through the review bar's “Compare A–F” link.

## Captures (clean chrome)

**Agreed design** — `proposal/employee-home-reference-*.png`:
- 1440×900 — `proposal/captures/employee-home-reference-1440x900.png`
- 1280×800 — `proposal/captures/employee-home-reference-1280x800.png`
- 1366×768 — `proposal/captures/employee-home-reference-1366x768.png`
- 1390×720 (ticket-viewer frame) — `proposal/captures/employee-home-reference-1390x720.png`

**Exploration directions A–F** (round 7–8 record, 1440×900 unless noted):

- A · The Console — `proposal/captures/employee-home-A.png`
- B · The Instrument — `proposal/captures/employee-home-B.png`
- C · The Split — `proposal/captures/employee-home-C.png`
- D · The Record — `proposal/captures/employee-home-D.png`
- E · The Compass — `proposal/captures/employee-home-E.png`
- F · The Deck — `proposal/captures/employee-home-F.png`
- A · 1280×800 — `proposal/captures/employee-home-A-1280x800.png`
- C · 1280×800 — `proposal/captures/employee-home-C-1280x800.png`
- D/E/F · 1280×800 — `proposal/captures/employee-home-{D,E,F}-1280x800.png`

## Implementation (from the confirmed ticket, 2026-12-14)

Shipped as agreed into `src/`: `src/app/employee/page.tsx` renders the single-screen
AI-fluency dashboard (`src/components/employee-home/**`, `src/lib/employee-home.ts`). The
issuer approved shipping the agreed mock **as-is**, so every dashboard figure is static demo
data in `src/components/employee-home/demo-data.ts`; the real identity (name, Organization,
Department, Function) and one real action target (the next takeable work, resuming a live
Session first) come from the server read model. The Ready-Questions list, the
delivered-Assessment list and the Attempt history the previous home rendered are no longer on
the home; the take and report routes they linked to are unchanged and remain reachable.
Acceptance: the G5 pilot journey now drives the new home and passes in fixture mode.

Gaps unchanged from the design round: peer-cohort/privacy model, level-band derivation, the
course/enrolment model and the Course Library/Insights routes still need a spec before the demo
figures can become real.

Known risks recorded by the Lead's post-implementation review: the shipped home does not
carry the brief's Attempt history with Session-report links (the report routes exist but the
home does not link them); and when the dashboard's one action cannot resume or start a
delivered work item it falls back to the legacy direct-delivery route for the same Question,
which the delivery-model spec should decide about once a delivering Assessment exists.

## Current-src baseline refresh (2026-12-15)

The registered screen `proposal/employee-home-reference.html` was refreshed to the **current
shipped Employee home** (the 15 Dec density / full-width revision), so this ticket now starts from
the running UI for the issuer's next iteration rather than from the earlier round-9 reference.

- **Baseline:** captured from the running app at `src` `900543f`. Default state = Outstanding +
  completed (Amara's live data); the review-bar state switches cover **Completed only** (Keiko's
  live data) and **Empty** (the shipped empty-state markup). The four static cards keep their
  approved figures; the page head no longer has action buttons and Outstanding work is live.
- **Exactness:** with the review bar hidden (`?chrome=0` or *Hide chrome*) the screen is
  pixel-identical to the running `src` at 1280×800, 1366×768, 1440×900, 1440×1080 and 1920×1080.
- **Assets:** `proposal/assets/current-src.css` holds the current compiled CSS chunks (layout +
  employee page) with font/media URLs pointed at `docs/review/src/assets`. The required older
  `docs/review/src/assets/captured.css` is still linked; a small `#captured-css-reset` block in the
  proposal neutralises the handful of properties removed from the current modules that the older
  snapshot still sets, so the stale snapshot cannot leak.
- **What is untouched:** the original round-9 reference and the A–F exploration
  (`proposal/employee-home.html`) are preserved in git history / left in place for reference; the
  ticket status, title and brief were not changed. The source-tree capture itself was not refreshed
  in this pass — only the ticket proposals for the two focus views were.
- **Review:** open the screen full-tab, then *Hide chrome* to compare 1:1 with `src`.
