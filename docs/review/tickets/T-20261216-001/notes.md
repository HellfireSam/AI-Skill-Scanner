# T-20261216-001 — MCQ-only Assessment report — simple, filled design alternatives

## Revision — 17 December 2026 (issuer)

The screen should show:

1. the score
2. the learner label with its four band descriptions
3. Next steps, showing the courses from the Foundational AI Skills category ("AI foundation")

No elements that say "no info for MCQ-only assessments"; no About this score, no-learner-label / no-breakdown / no-feedback notes and no Next steps fallback. This supersedes the earlier brief's no-label / no-breakdown / no-feedback states and fallback.

### Follow-up 1 — 17 December 2026 (issuer)

Option C's layout was approved in principle, but its fonts were slightly too large. **D** and **E** were added as alternatives: the same one-card C layout with a smaller report type scale. **A, B and C are left exactly as they were**; D was the default at that point.

### Follow-up 2 — 17 December 2026 (issuer)

**Option E looks good.** The peer comparison is now to be added to the score wheel panel on the left, similar to the Assessment reports for conversation or single-prompt questions. **F** was added: E's one-card layout and 14px type with the peer average and percentile beside the score wheel.

### Follow-up 3 — 17 December 2026 (issuer)

The peer comparison should sit **below the score wheel** instead of beside it. **G** is that alternative: E's one-card layout and 14px type, with the peer average and percentile stacked under the wheel in the same narrow score panel. **F remains** as the beside alternative. **A, B, C, D, E and F are left exactly as they were**; G is the recommended default and the ticket opens on it.

## Proposal — seven options (A/B/C, D/E, F/G)

**Screen:** `proposal/mcq-only.html` — registered on `employee-assessment-result`. Opens on **G · Peer below** (recommended). Switch in the review bar or with `?option=A|B|C|D|E|F|G`; `?chrome=0` hides the review bar for a 1:1 capture.

**The A/B/C decision (unchanged):** how the same three sections are grouped.

- **A · Dossier** — the locked 440px Dossier C rail (score, learner label, four descriptions) and a full-height Next steps card. Closest to the weighted report.
- **B · Summary** — one wide card with the score and the four descriptions in a 2×2 grid, then the three courses as columns.
- **C · One card** — score, learner label with descriptions and Next steps in one card, three columns. Type is 18px at 1440×900.

**The D/E decision (unchanged):** how far the C type comes down. Both keep the C three-column card, the ring, the card height and the spacing; only the type sizes change.

- **D · One card, 16px** — C with the report type one step smaller: label card name/copy and Next steps/course titles 16px (from 18px); label name 28px (from 32px); meta 12.5px; overline 13px; score 44px; card height unchanged at C's 495px.
- **E · One card, 14px** — C with the type at roughly the weighted report's 1440×900 scale: label copy 14px; titles 15px; label name 26px; meta 11.5px; overline 12px; score 42px. Card height 464px at 1440×900.

**The F/G decision (new):** where the Assessment comparison sits. Both are E's 14px one-card layout with the **Peer average**, **47.4 / 100**, **from 19 employees**, and the percentile sentence with the info icon: "You scored higher than 100% of employees who completed this Assessment." (this MCQ example has 19 peers and a score of 100.0, so the percentile shows 100% under the ≥1 peer rule). Card height stays 464px at 1440×900.

- **F · Peer beside** — the wheel and the peer block sit side by side in the left panel, mirroring the weighted Dossier C rail. The left panel widens from the wheel-only width (~184px) to ~398px (wheel 180px + 14px gap + 200px peer block); the learner-label and Next steps columns narrow to suit.
- **G · Peer below (recommended)** — the peer block sits under the wheel in the same narrow score panel as E. The left column keeps E's ~184px width and the learner-label and Next steps columns keep E's widths; the score + peer stack is vertically centred in the panel.

| Text | C (unchanged) | D | E / F / G |
| --- | --- | --- | --- |
| Label card name / description | 18px | 16px | 14px |
| Course and Next steps titles | 18px | 16px | 15px |
| Learner label name | 32px | 28px | 26px |
| Meta (category · length, ranges) | 14px | 12.5px | 11.5px |
| Overline / eyebrow | 14.5px | 13px | 12px |
| Score number | 48px | 44px | 42px |
| Peer average number | — | — | 28px |
| Peer from / percentile | — | — | 12px |

All sizes are the 1440×900 rendered values and still scale down with `--rep-dh` at shorter viewports (with the Dossier C floors).

**Content.**

- **Score:** the existing example ring, 100.0 / 100, under an "Overall score" overline. The shared hero keeps the Attempt / Final Score context and the Attempts strip.
- **Learner label:** **Fluent** for score 100.0 (bands Foundational 0–39.9, Emerging 40–64.9, Practicing 65–84.9, Fluent 85–100) with the four current descriptions; the current band is highlighted. No "No learner label" note.
- **Next steps:** the three Foundational AI Skills courses in catalogue order, each with its category and length: Prompting Foundations: Role, Task and Context (25 min), Structuring AI Output: Formats and Sections (20 min), Defining Your Audience in AI Prompts (20 min). Each links to its Course Library anchor; the section keeps the "Open Course Library" footer. No fallback copy and no "recommended to close gaps" claim.
- **Assessment comparison (F and G only):** Peer average 47.4 / 100, from 19 employees, and "You scored higher than 100% of employees who completed this Assessment." G places it below the wheel; F beside it. A, B, C, D and E do not show it.
- **Removed from every option:** the "No learner label" fallback, the answer-key-only / no-breakdown / no-feedback notes, the About this score card, the Next steps fallback, and the empty Result breakdown and feedback cards.

**Copy and theme.** Locked Dossier C tokens and components (one five-step type scale, three text colours, ring, cards, card heads, label cards, Next steps rows, peer comparison block) and the same hero, topbar, actions and Attempts strip. No em dash in fixed report copy; no demo wording; no "no info" copy. The hero composition strip is unchanged shared chrome (it still lists the four question types, including zeros).

**Rule changes implied — flag for implementation (not just visual).**

- The learner label is now shown on an answer-key-only Assessment report (score to band). The current report model suppresses the learner label when the published version has no weighted Question; implementation needs to lift that suppression for this state and update `CONTEXT.md` / `DESIGN.md`.
- Next steps for this state lists the three Foundational AI Skills courses. The current report logic recommends the answer-key concept course only when an answer-key Question is below full, and otherwise falls back; the MCQ-only state needs its own category-based Next steps rule (or an explicit "foundation courses for answer-key-only" rule).
- The Assessment comparison in F/G uses data the report model already computes for the Assessment (peer average / percentile); the separate ≥1 peer rule applies. The locked MCQ state already had the peer average (47.4 from 19 employees); its percentile was withheld under the old 20-peer threshold. F/G show the populated comparison.
- These are product-rule changes, not data-model changes; no new employee data is invented (the score, label bands, course catalogue, cohort comparison and links already exist).

**Files.** `proposal/mcq-only.html`; `proposal/assets/current-src.css` (the shipped CSS chunk used by the locked report proposals).

**QA.** Loads at 1440×900 and 1440×720 (ticket viewer) with no console errors; all seven options switch and refit; no page scroll or clipped card at 1440×900 (bar visible and hidden), 1440×720, 1390×790, 1390×720, 1366×768, 1280×800 and 1920×1080. At 1440×900 with the bar visible the fit settles at 0.84 (A) and 1.02 for B, C, D, E, F and G; at 1440×720 it settles at 0.68 (A), 0.88 (C/D) and 0.92 (E/F/G). The default URL opens G. The bar stays one row (44px) at 1440/1390/1366; the review note hides at ≤1320px so the 1280 layout also stays clean. At ≤1100px the options stack and the page scrolls without clipping; mobile polish is not part of this decision. Screenshots were only kept in `/tmp`, not committed as evidence.

**Open notes for the reviewer.**

- A, B, C, D, E and F are untouched from the previous revisions; G only moves E's peer block from beside the wheel (F) to below it. If only one of F/G should survive, the other can be dropped at confirmation.
- Score 100.0 maps to **Fluent**; the percentile shows 100% because the example has 19 peers and a top score. If a different example or percentile is preferred, the block is data-driven and the layout is unchanged.
- The brief's "MCQ-only" label maps to the product's current answer-key-only state; the shared hero and Attempts strip are unchanged chrome.
- The ticket brief still contains the earlier direction (comparison, no-label fallback, Next steps fallback); this note records the revisions. The ticket description can be updated on the board with Edit.
- Out of scope: scoring/pending/incomplete states, below-full course recommendations, backend or spec changes, and the other report states.

## Implemented (17 December 2026)

Option G shipped on `main`: implementation commit `b419eff`, review follow-up `2cc21aa`, on top of the ticket commit `7c6b028`. The shared Report body and report model now render the one-card answer-key layout for every completed answer-key-only Attempt (Multiple choice-only, Ordering-only and mixed Multiple choice + Ordering): score wheel with the Assessment comparison below it, learner label with all four definitions, and the three Foundational AI Skills Next steps; no dimension rows, feedback cards, zero note, no-label/no-breakdown/no-feedback notes or Next steps fallback. Every completed Attempt gets its learner label; answer-key-only Next steps never offer the answer-key concept course. Weighted and mixed Attempts keep Dossier C; the preview report uses the same body and Preview Run caveat. Recorded in ADR-0079 with the report spec, CONTEXT, DESIGN and testing docs updated.

Verification: `npm test` (35/35 fast suites), `npm run test:integration` (35/35), `npm run typecheck`, `npm run typecheck:test`, `npm run lint`, `npm run check:docs`, plus browser specs for report, preview, ordering, deadline, attempt journey, multi-question, walkthrough and delivery (9 tests) and a 1440×900 visual check of the employee answer-key reports with peers.

Source tree: the `employee-assessment-result` node is refreshed from the shipped app at `7f3536c` (the review IT employee's seeded Incident response essentials report, showing the new answer-key layout with the populated peer comparison; `scripts/review/src-pages.mjs` and `scripts/review/capture-src.mjs` updated for the current pilot-seed report routes). Only that node was refreshed; the other source pages remain their earlier snapshots. Ticket marked implemented 17 December 2026.
