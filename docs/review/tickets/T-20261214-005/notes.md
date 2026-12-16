# T-20261214-005 — Dashboards — scale Employee home and Admin Organisation overview up to the agreed design size

Raise the two shipped demo dashboards — Employee home (`employee-home`) and Admin Organisation overview (`admin-dashboard`) — to the element sizes of their agreed proposals (T-20261211-001 `proposal/employee-home-reference.html`, T-20261211-002 `proposal/admin-dashboard.html`). The issuer reports the shipped dashboards read smaller than the ticket version and leave a lot of unwanted whitespace.

Where the size gap comes from (measured at the same browser window):
- The ticket view renders a proposal in a capped iframe (~1430 wide x 720-870 tall); the shipped pages are full-bleed to the whole window. At 1920x1080 the admin card is 895x379 in the ticket view but 1218x525 in the app (+36%/+39% area) while its heading only goes 25.67 -> 27px (+5%), because the dashboard type is capped (`clamp(23px, 2.95vh, 27px)` title, `clamp(14.5px, 1.72vh, 15.5px)` card title, 12.5px heat cells) while the 2x2 grid keeps stretching. The result: elements look about a quarter smaller relative to their cards and the page, and the empty space grows.
- Employee home scales from `--ts`/`--vs` with `max-height: 820/780/730px` compression and also has no width cap, so at desktop sizes the grid and cards stretch while the type scale stops, leaving extra whitespace (1440x900 already shows wide cards over a type scale composed for 1440 design density).
- Neither page has a max content width; both stretch to the whole monitor although the references were composed at 1440 (and validated at 1280/1366).

Wanted:
1. At the same window size, the shipped dashboards must read the same size as the approved proposals opened full-tab (1440x900, 1280x800, 1366x768, 1440x1080, 1920x1080): headings, body/helper text, labels, tile numbers, tables, controls and spacing should match the reference's design sizes, and the extra whitespace from capped type over a stretched grid must be removed.
2. Define and implement the wide-screen rule so elements never shrink relative to their cards as the window grows. Proposal variants for that one decision: A - cap the dashboard content at the design width (~1440-1480px, centred; recommended), B - scale the whole composition with width (type and spacing grow together), C - hybrid (cap the content, allow the charts to bleed inside it). Recommend one and show the same 1920 screen in each.
3. Keep the single-screen no-page-scroll contract at the verified sizes (1440x900, 1440x1080, 1280x800, 1366x768) with nothing clipped; the employee home may still compress at short heights but must not leave the large empty regions it has today.
4. Keep all copy, the ticket's static demo data, the shipped chrome, and the working interactions (admin Employees tabs and assigned-work dialog; employee Start/Continue link). This is a sizing/layout change only: no backend, copy or data-model changes. The source tree and review kit are read-only.
5. Review rule to state in the proposal notes: the ticket viewer's iframe is a capped, shorter viewport that compresses vh-based designs, so sizing must be judged by opening the proposal full-tab at the real window size beside the running app. Include a 1440x900 and a 1920x1080 before/after comparison (app vs proposal) and register a screen for both nodes.
6. Deliverable: one sizing spec (which values change and whether they are page-scoped or shared tokens) plus a per-node proposal showing the scaled dashboards with the wide-screen variants; propose the implementation values so this can go to src without a second design round.

## Proposal (candidate, 2026-12-14)

### Files

- `proposal/admin-dashboard-sizing.html` — Admin Organisation overview, copied from the agreed
  T-20261211-002 mock, with a thin wide-screen sizing layer added.
- `proposal/employee-home-sizing.html` — Employee home, copied from the agreed T-20261211-001
  reference, with the same thin sizing layer added.
- `proposal/hero-issuer-supplied.png` — local copy of the employee hero art the reference uses.

Both files keep their working relative links to the captured stylesheet
(`docs/review/src/assets/captured.css`) and the kit's `kit.css` and `kit.js`, and open directly in a
tab (no iframe rules, no body zoom, no breakpoint neutralisers). `ticket.json` is untouched — the Lead registers
`proposal.screens` (`admin-dashboard` → `proposal/admin-dashboard-sizing.html`, `employee-home` →
`proposal/employee-home-sizing.html`).

### The one decision: the wide-screen rule

Switch with the review-bar buttons (group `size`, `body[data-size]`) or `?size=A|B|C`:

- **A · Max-width cap** — dashboard content caps at a 1450 px frame, centred; type stays design
  size; outer gutters appear on wide monitors (235 px each at 1920). Header content is capped with
  the frame; the employee hero art stays a full-bleed background.
- **B · Proportional scale** — the whole composition scales with viewport width above 1440: type,
  spacing, card sizes and header grow together (width factor `--ui = clamp(1, innerWidth / 1440,
  1.5)`); the grid stays full-bleed; vertical rhythm uses a damped height fit (`--ui-v`) so the
  single screen never clips. **Recommended.**
- **C · Hybrid** — capped 1450 px frame, but the data-visualisation cards bleed into the outer
  gutter so the plot / heat map / dial / bar chart canvases get the extra width while type and the
  text column stay at design size (admin: Capability overview + Heat map bleed left; employee:
  Your AI fluency + Score breakdown bleed left).

Every rule is inert at ≤1440 (the sizing script sets the factors to exactly 1 at 1440×900 and the
B/C rules are scoped `min-width: 1441px`), so **all three variants are pixel-identical to the agreed
mock at 1440** — verified below.

**Recommendation: B.** The issuer's complaint is that the current dashboard reads down-scaled with
large cards and unwanted whitespace; A keeps the type at design size but leaves 235 px gutters on a
1920 monitor and taller, emptier cards; C only widens the chart cards and leaves the text frame
capped. B removes the gutters and keeps the heading-to-card ratio at the 1440 design value (admin
2.95% → 2.99% at 1920; employee 4.71% → 4.71% exactly), so elements never shrink relative to their
cards as the window grows.

### Implementation values for `src` (page-scoped, no shared token)

Both pages get one page-scoped sizing block plus a small script that sets two custom properties on
the page root:

```
--ui      = clamp(1, innerWidth / 1440, 1.5)                                   width scale
--ui-v    = min(--ui, 1 + (((innerHeight - 44px review bar) / 856) - 1) * 0.48)  height fit
```

At 1440×900 both are exactly 1. The 0.48 damping is the single-screen height compensation: on a
1920×1080 window the width scale is 1.333 but vertical rhythm grows only 1.10, which is what keeps
the cards from clipping (a full 1.333 vertical scale clipped the employee cards by 14 px and the
admin heat table by 4 px).

- **Admin** (`dashboard` page module): multiply the existing clamps by the scale — type and
  horizontal sizes by `--ui`, vertical rhythm by `--ui-v`. The values to change are `--page-pad`
  `clamp(22px, 2.15vw, 31px)`; header `--hdr-h`/logo/nav; `.adl-main` padding + gap; `.adl-head`
  height; `.adl-title` `clamp(23px, 2.95vh, 27px)`; filter row `.adl-seg`/`.adl-select`/`.adl-export`;
  `.adl-grid` gap; `.adl-card` padding and `.adl-card-title` `clamp(14.5px, 1.72vh, 15.5px)`;
  `.adl-tile` height/value/label/meta + ring; `.adl-chart-title` 13.5px, `.adl-key` 11.5px,
  `.adl-level-chip` 11px, `.adl-plot-area --dot`; `.adl-area --gauge` + gauge value; heat map
  `table.adl-heat` 12.5px, header 11.5px, cell padding/margins, scale swatches; tab strip and
  employee rows/badges. No changes to copy, data, chrome structure or the modal.
- **Employee** (`employee-home` page module): reuse the existing `--ts` / `--vs` module scale. Above
  1440 set `--ts: calc(1.14 × --ui)` (and carry the existing `max-height: 820 / 780 / 730px`
  compression values × the scale as combined `min-width: 1441px` queries: `1.05 / 0.99 / 0.92` ×
  `--ui`, `--vs` `0.90 / 0.84 / 0.76` × `--ui-v`), set `--vs: --ui-v`, and multiply the page's
  horizontal padding (`rf-head-inner`, `rf-main`) by `--ui`. The `@media (max-width: 1100px)`
  single-column guard is unchanged.
- Everything is page-scoped: no shared token in `captured.css` / `globals.css` changes, no other
  page is affected, and ≤1440 renders exactly as before. The `--ui/v` script can be a tiny shared
  hook if both pages adopt it, but the proposal keeps it page-scoped.

### Measured before / after (headless Chromium, direct tab, review bar on)

"Before" is the shipped capture `src/pages/*.html` at the same viewport (it has no review bar, so
its usable height is 44 px more — this is why the shipped employee title at 1440 is 43.3 px against
the 41.2 px design value). "After" is variant B at 1920 and the agreed-mock rendering at 1440.

| Admin | 1440×900 | 1920×1080 |
| --- | --- | --- |
| Shipped heading | 26.55 px | **27 px (+1.7%)** |
| Shipped card title | 15.48 px | 15.5 px (+0.1%) |
| Shipped first card | 900.8 × 423.9 | **1217.6 × 525.3 (+35.2% w)** |
| Shipped heading / card-width | 2.95% | **2.22% (−25%)** |
| Proposal (all variants) | 26.55 px · 900.75 × 394.28 · 2.95% | — |
| Proposal B | — | **36.0 px (+35.6%) · 1203.0 × 489.2 · 2.99%** |
| Proposal A / C at 1920 | — | A: 27 px · 907.3 × 500.4 · 2.98% · frame 1450 centred; C: 27 px · bled card 1149.3 × 500.4 · 2.35% on the bled card |

| Employee | 1440×900 | 1920×1080 |
| --- | --- | --- |
| Shipped heading | 43.32 px | **43.32 px (+0%)** |
| Shipped card title | 23.94 px | 23.94 px (+0%) |
| Shipped first card | 872.0 × 259.6 | **1172.3 × 351.4 (+34.4% w)** |
| Shipped heading / card-width | 4.97% | **3.70% (−26%)** |
| Proposal (all variants) | 41.15 px · 872.98 × 252.19 · 4.71% | — |
| Proposal B | — | **54.87 px (+33.3%) · 1164.9 × 304.2 · 4.71%** |
| Proposal A / C at 1920 | — | A: 41.15 px · 878.3 × 344.0 · 4.69% · frame 1450 centred; C: 41.15 px · bled card 1107.3 × 344.0 · 3.72% on the bled card |

The agreed mocks opened at 1920 show the same capped-type defect (admin 27 px / 1217.6 px = 2.22%;
employee 41.15 px / 1173.3 px = 3.51%); variant B is the wide-screen rule on top of the agreed
composition, not a change to it.

### What to look at / review rule

**Review rule: open the proposal full-tab at the real window size** (`Open screen`, or the file
directly) beside the running app. The ticket viewer renders proposals in a capped, shorter iframe
(~1430 × 720–870) that compresses vh-based designs; it is not a valid sizing comparison. Compare at
1440×900 first (all variants must match the agreed mock), then at 1920×1080 for A vs B vs C.

Click **Implementation values** in the review bar (or open `?notes=1`) for the compact annotation
strip: the tokens/clamps to change, the new scale variables, what stays page-scoped, the
single-screen fit, and these measured numbers. The strip is hidden by default and overlays the page
(via the review bar only) so the composition at 1440 stays exactly the agreed mock; `?chrome=0`
hides the review bar for clean captures.

### Checks run (direct Chromium tab, default review bar on)

- 1440×900, 1680×1050, 1920×1080 × variants A/B/C, both files: no console errors, no horizontal
  overflow (`scrollWidth == innerWidth`), single screen (`scrollHeight == innerHeight`), no card
  content overflow, review bar stays 44 px.
- 1440×900 product area is pixel-identical to the agreed mock in A, B and C (screenshot diff below
  the review bar: 0 differing pixels; employee byte-identical, admin identical below the bar).
- Variant switching: buttons and `?size=` select the variant; title/card sizes change live.
- At 1920 variant B the heading/card-width ratio matches 1440: admin 2.99% vs 2.95% (+1.5%);
  employee 4.71% vs 4.71% (exact).
- Interactions: admin Employees tabs (Complete / In progress / Not started) and the assigned-work
  dialog (open, content, Escape/Close) work; employee Start / Continue affordances unchanged.
- Reference sizes 1280×800 and 1366×768 render as the agreed mock (variants inert ≤1440).

### Gaps / notes

- **1366×768**: the agreed admin mock itself already has ~1.3 px of the heat-table bottom hidden by
  its card at 768 px height; the proposal inherits it unchanged (not introduced here). 1440×900,
  1440×1080, 1680×1050, 1920×1080 are clean.
- The assigned-work dialog keeps its shipped fixed 720 px overlay size in variant B (it is an
  overlay, not part of the composition); it works, but is not scaled with the page.
- In A/C the employee hero art stays a full-bleed background layer (only the content frame caps);
  in B the hero art scales with the vertical factor (1.10×) rather than the 1.33× width factor.
- Vertical rhythm grows more slowly than type on wide-but-short windows (damped `--ui-v`); at
  1920×1080 it is 1.10 vs 1.333 width. Cards therefore read slightly tighter vertically than a
  pure proportional scale would, which is what preserves single-screen fit. A pure 1.333 vertical
  scale clipped the employee cards by ~14 px and the admin heat table by ~4 px at 1080 height.
- `ticket.json` (`proposal.screens`, `summary`, `updatedAt`) and the generated indexes are left to
  the Lead / promotion step, as are evidence captures.

## Current-src baseline refresh (2026-12-15)

`proposal/employee-home-sizing.html` was refreshed to the **current shipped Employee home**
(`src` `900543f`) for UI iteration on the newest home. The previous A/B/C wide-screen sizing layer
is no longer applied to the employee-home screen: the shipped rule is now full-bleed at the 1440
design sizes (`src/components/employee-home/Dashboard.module.css`), so the baseline already shows
the current wide-screen behaviour. The admin-dashboard screen
(`proposal/admin-dashboard-sizing.html`) is untouched, as are the sizing notes above (kept as the
record of the earlier decision).

- State switches: **Outstanding + completed** (default, Amara's live data), **Completed only**
  (Keiko) and **Empty** (shipped empty-state markup).
- With the review bar hidden (`?chrome=0` or *Hide chrome*) the screen is pixel-identical to the
  running `src` at 1280×800, 1366×768, 1440×900, 1440×1080 and 1920×1080.
- `proposal/assets/current-src.css` is the current compiled CSS; the required older
  `docs/review/src/assets/captured.css` is still linked and neutralised by the page's
  `#captured-css-reset` block.
- If the issuer wants to revisit the wide-screen decision, the A/B/C layer can be re-applied on top
  of this baseline. Ticket status, title and brief were not changed; the summary above still
  describes the earlier sizing question until a person edits it on the board.

## Learner-label, learning-journey and label-design pass (2026-12-15)

This pass is built on the current-src baseline above (`proposal/employee-home-sizing.html`).

- **Universal learner labels:** Foundational `[0, 40)`, Emerging `[40, 65)`, Practicing `[65, 85)`,
  Fluent `[85, 100]`, with the four issuer descriptions (the "plans and evaluate" grammar slip fixed
  to "plans and evaluates"). The home now shows **Practicing** for the 78 score and a four-band
  standing ladder (Foundational / Emerging / Practicing / Fluent; Practicing is the active band).
  **Future implementation must apply this four-label scheme to all other occurrences of the learner
  labels across the codebase** — the Admin Organisation overview / admin dashboard and any other
  five-level usage remain for future implementation and are untouched on this ticket's
  admin-dashboard screen. The same four-label scheme is applied to the Assessment report in
  T-20261214-006 / T-20261214-002.
- **Learning journey:** the three modules are replaced by **Foundational AI Skills** (`1 of 3`),
  **Using AI Skills** (`1 of 5`) and **Building AI Skills** (`0 of 2`); the Courses-completed stat
  reads `2 Courses completed (of 10 in the library)`. The 10-course catalogue is mapped
  Foundation → Foundational AI Skills (3), Core → Using AI Skills (5), Advanced → Building AI Skills
  (2); the Course Library screen (T-20261214-008) is restructured under those categories.
- **Label presentation variants** (review-bar **Label design** switch, or `?label=A|B|C`):
  - **A · Names** — four-band ladder with names only (default).
  - **B · Ranges** — ladder with each band's range under its name.
  - **C · Definition** — ladder with the active label's definition replacing the percentile-summary
    sentence; the Department / Function / Company percentile columns remain.
- **States:** Outstanding + completed (default), Completed only, Empty (review-bar **Home state** or
  `?state=`).
- **Review:** open full-tab; *Hide chrome* (`?chrome=0`) hides the 44px review bar. Checked at
  1280×800, 1366×768, 1440×900 and 1920×1080 with no page scroll or card overflow.
- **Descriptions updated:** the ticket brief now records the label rules, the global future-
  implementation note, the journey/course mapping and the label-design variants. The ticket title
  and board summary are left for a person to edit (the summary still describes the earlier sizing
  question). The earlier sizing notes above are kept as the decision record.

## Implemented (#365 / #368, 16 December 2026)

- **Four learner labels shipped everywhere.** `src/lib/learner-labels.ts` is the one source
  (Foundational [0, 40), Emerging [40, 65), Practicing [65, 85), Fluent [85, 100], with the issuer
  definitions and printed ranges). The employee home's standing ladder uses four bands and
  colour segments with **Practicing** active for 78; the Assessment report uses the same four bands
  and definitions; the Admin Organisation overview's static bands, dot tone classes and ring stat
  use the same four bands (the 64-dot distribution puts 24 people in **Emerging**, the most common
  level, and the threshold copy reads **Practicing or above**). MCQ-only still shows **No learner
  label for this Assessment**.
- **Three learning categories shipped.** `src/lib/classification-taxonomy.ts` now groups the ten courses
  `3 / 5 / 2` under **Foundational AI Skills**, **Using AI Skills** and **Building AI Skills**
  (the old Foundation / Core / Advanced level is retired). The home's **Your learning journey**
  derives its names and totals from the catalogue with the approved completion counts (`1 of 3`,
  `1 of 5`, `0 of 2`), and the Courses-completed stat reads **2 Courses completed (of 10 in the
  library)**. The default **A · Names** ladder shipped (the B/C variants stay review-only).
- **Tests:** `scripts/test-employee-home.ts` (four labels, catalogue-derived journey, admin
  bands/distribution, whole-`src` old-five-label scan) and the browser specs updated by #369.
  `CONTEXT.md`, `PRODUCT.md`, `DESIGN.md` and the code comments record the shipped state.
- **Still static (unchanged):** the four home analytics cards and the Admin Organisation overview.
  The Department/Function/Company percentiles and the course enrolment counts remain approved
  static figures; only the category names/totals come from the catalogue.

