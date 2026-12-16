

## Round-4 revision — 14 December 2026 (all decisions settled)

- Report: main figures = this Attempt's result; context line = Attempt N of M · aggregation · Final Score (source Attempt); actions Back
  to home / Return to Assessments / **View Attempts**; no Retake on the report.
- **Retake** is offered only on the Assessments list Completed row (while Attempts remain); the home completed row shows Final Score +
  View report.
- Single-turn sessions show **Expected output** in the rail throughout (Single prompt and Multiple choice), as Conversation does.
- A Question that drops Ready mid-Attempt shows the "not available yet" plate; the Attempt stays resumable and the deadline runs; the
  admin restores Ready.
- No per-Question explanation for counted-as-0 Questions in the report.
- No open issuer decisions; the proposal screens are regenerated against the settled model (Attempt-level Attempts, per-Attempt report,
  clock/due date, no demo wording, Course Library/Insights nav, View Attempts/Retake placement) with the design variants listed in the
  ticket brief for the issuer to pick on the board.

## Current-src baseline refresh (2026-12-15)

The two focus screens of this ticket were refreshed to **1:1 baselines of the current shipped UI**
(`src` `900543f`) so the issuer can iterate on the newest UI:

- `proposal/employee-home.html` — current Employee home. States: **Outstanding + completed**
  (default, Amara's live data), **Completed only** (Keiko's live data), **Empty** (shipped
  empty-state markup).
- `proposal/assessment-report-actions.html` — current Assessment report. States:
  **Completed · weighted** (default, Amara's live Vendor spend audit report), **Completed · MCQ
  only** (Keiko's live report, with the not-enough-completions fallback and no learner label),
  **Scoring** and **Not finished** (shipped pending-panel markup and copy). Counted-as-0 is not
  instantiated by the seeded demo data, so it is not shown.

Both screens are pixel-identical to the running `src` at 1280×800, 1366×768, 1440×900, 1440×1080
and 1920×1080 when the review bar is hidden (`?chrome=0` or *Hide chrome*); the bar adds only state
switches and the chrome toggle. `proposal/assets/current-src.css` holds the current compiled CSS
chunks (layout + employee page + Assessment report page); the required older
`docs/review/src/assets/captured.css` stays linked and is neutralised by each page's small
`#captured-css-reset` block. `proposal/employee-assessments.html` and
`proposal/assessment-attempt.html` are unchanged in this pass. Ticket status, title and brief were
not changed; the source-tree capture itself was not refreshed.

## Report layout, label, next-steps and zero-weight pass (2026-12-15)

`proposal/assessment-report-actions.html` is updated on the current-src baseline above. The
employee-home screen of this ticket was left at the earlier baseline in this pass; the home's
learner-label / learning-journey work is on T-20261214-005.

- **Learner labels:** the four-label scheme — Foundational `[0, 40)`, Emerging `[40, 65)`,
  Practicing `[65, 85)`, Fluent `[85, 100]` — replaces the five-band scale, with the descriptions in
  T-20261214-005. Three label-design variants: **A · Definitions** (four-band scale + all
  definitions), **B · Active definition** (compact scale + active label's description), **C · Cards**
  (four label cards). The MCQ-only "No learner label" state remains. Future implementation applies
  the four-label scheme to all other occurrences across the codebase.
- **Layout variants** (review-bar **Layout** switch, or `?layout=A|B|C`):
  - **A · Requested** — top row left: Score + learner label beneath; top row right: Next steps;
    middle: Result breakdown full width; bottom: What you did well + What to work on.
  - **B · Feedback-led** — same top row; middle: feedback two-up; bottom: compact Result breakdown
    as dimension cards.
  - **C · Breakdown-led** — same top row; middle: Result breakdown with the Assessment comparison /
    peer panel moved into it; bottom: compact feedback.
  The top row is fixed across the three; score, label, next steps, breakdown, What you did well,
  What to work on, peer comparison and the Attempts strip are preserved.
- **Next steps:** replaces Recommended courses with a **Next steps** card — at most 3
  recommended-course bullets linked to the Course Library rows (`#slug`), course-only, fallback
  `No recommended next steps for this Attempt.` when none. States: **Completed · next steps**
  (populated Prompt foundations example, Attempt 2 of 3, Final Score 78.2, 3 courses, default),
  **Token Efficiency 0**, **Completed · MCQ only** (Keiko), **Scoring**, **Not finished**.
- **Zero-weight dimensions:** in the **Token Efficiency 0** state the weights are Deliverable 50% /
  Prompting 50% / Token Efficiency 0%, and Token Efficiency is removed altogether: no breakdown row,
  no related gap and no Token Efficiency course in Next steps. Rule for implementation: any
  dimension whose weight is 0 is removed from the final report; weights always sum to 100 and at
  least one dimension is non-zero, so there is always at least one weighted row.
- **Review:** open full-tab; *Hide chrome* (`?chrome=0`). The fit loop scales `--rep-dh`
  (0.84–0.92 for the weighted states at 1440×900) so the new three-row layout fits one screen; the
  review bar is two lines at 1440 because of the state/layout/label switches.
- **Descriptions updated:** the ticket brief now records the label rule, layout variants, next
  steps and zero-weight rule. Title/summary left for a person to edit.

## Report redesign — Balanced / Coaching-first / Dossier (2026-12-15, v3)

The issuer rejected the earlier A/B/C report layouts (too small, awkward empty gaps and unbalanced
cards). `proposal/assessment-report-actions.html` was redesigned from the approved report's visual
language; the earlier layout set is replaced, not kept.

- **Shared top row — Result summary card:** full-width white card with a tinted right zone. Left:
  **Score** (gauge + peer average / percentile) with the **learner label** directly beneath in a
  2×2 definition-card grid (default). Right: **Next steps** — up to 3 numbered course rows (title
  link to the Course Library anchor, category · length) distributed in the card, plus an
  "Open Course Library →" footer.
- **Three layouts** (review-bar **Layout** / `?layout=A|B|C`):
  - **A · Balanced** (default) — middle: Result breakdown as three dimension tiles (label + score,
    bar with peer marker, peer and weight); bottom: What you did well + What to work on two-up.
  - **B · Coaching-first** — middle: What you did well + What to work on two-up with larger serif
    headings; bottom: compact dimension-tile Result breakdown.
  - **C · Dossier** — full-height left rail (score, comparison, learner label, attempt context);
    right column: Next steps, Result breakdown as full-width rows, two-up feedback.
- **Label designs** (review-bar **Label** / `?label=A|B|C`): **A · Definitions** (2×2 cards, all
  four descriptions; default), **B · Active def.** (compact four-band scale + active description),
  **C · Stacked list** (vertical four-band list with all four descriptions).
- **States:** Completed · next steps (populated Prompt foundations example), Token Efficiency 0
  (weights 50/50/0; no Token Efficiency row, gap or course — third course is Defining Your Audience
  in AI Prompts), Completed · MCQ only (live Keiko), Scoring, Not finished.
- **Fit:** 1440×900 single screen with no page scroll, both with the review bar visible and hidden
  (when the bar is visible the app height is `100dvh - bar height` and the fit loop recomputes). Fit
  settles at `--rep-dh` ≈0.86–0.92 at 1440 with the bar visible (≈0.90–0.98 with bar hidden) for the
  weighted states, and 1.02 for MCQ/pending; QA over every state × layout × label at 1280×800,
  1440×900 and 1920×1080 reports no overflow and no console errors. (At 1280 the review bar wraps to
  two lines; the product still fits below it.)
- **Wiring:** Next steps links resolve to T-20261214-008 row anchors; Back to home → T-20261214-005
  home; Return to Assessments → T-20261214-006 Assessments list; Attempts chips self-link to the
  state. Review bar is one line at 1440 (`?chrome=0` hides it). Ticket brief updated; title and
  summary left for a person to edit.

## Dossier-family iteration — C base + D/E/F (2026-12-15, v4)

The issuer liked the Dossier layout and asked for three more designs on top of it, with fewer
font sizes/colours and more deliberate element sizing. `proposal/assessment-report-actions.html`
now opens on **C · Dossier** and adds three Dossier-family variants; A/B remain for comparison.

- **D · Feedback-first** — rail unchanged; right main: Next steps top, What you did well + What to
  work on two-up in the middle, compact Result breakdown rows at the bottom.
- **E · Tiles** — rail unchanged; Next steps top, Result breakdown as three dimension tiles in the
  middle, feedback two-up bottom.
- **F · Split** — rail unchanged; Next steps and Result breakdown sit side-by-side in the top row;
  feedback two-up below. Spare height is assigned to the top row (`minmax(0,1fr) auto`), so the
  feedback cards do not stretch around empty space; breakdown tiles fill their card.
- **C · Dossier** stays the base: rail (score, peer comparison, four learner-label cards, attempt
  context) + Next steps / breakdown rows / feedback.
- **Typography:** one five-step scale — 30 (score), 22 (learner-label name, peer average, dimension
  scores), 16 (card/feedback/step titles), 14 (body copy, label descriptions, feedback items,
  explanatory notes), 13 (meta, ranges, legends, attempt context). The earlier mixed 9–28px ad-hoc
  sizes were removed. At ≥880px viewport height the type tokens also carry legibility floors (body 12px, meta 11px, titles 13px); the shared Attempts strip is floored at 11px everywhere. Shorter canvases scale without the floors so nothing clips.
- **Colour:** three text colours only — ink `#000`, muted `#4c5056`, orange-deep `#c52b09` — plus
  semantic success/orange icons. Removed the tinted Next-steps zone, the orange percentile pill,
  the tinted Coaching feedback cards and the ad-hoc greys. Orange-wash is now limited to the active
  learner label (and the shared Attempts flag).
- **Sizing / surfaces:** 104px score ring everywhere, 380px rail, 18px horizontal card padding,
  consistent 24px card-head rhythm, 9px bars. Label definitions are borderless cells (only the
  active band is washed) and breakdown tiles sit in a single soft score band, so the report no
  longer nests cards inside cards. F gives spare height to the top row, not the feedback cards.
- **States:** Completed (populated next steps), Token Eff. 0 (50/50/0; TE row/gap/course removed;
  third course = Defining Your Audience), MCQ only (Keiko), Scoring, Not finished. Zero-weight and
  MCQ-only behaviour is unchanged.
- **Fit/QA:** 1440×900 fits with the review bar visible (`--rep-dh` ≈0.76–0.88; default C 0.80) and
  hidden (≈0.84–0.92; default C 0.86); 1.02 for MCQ/pending. 1280×800 and 1366×768 fit without the
  tall-viewport floors and with no clipped cards. QA over every state × layout × label
  with the bar visible at 1440, and at 1280/1920 with the bar visible and hidden, reports no
  overflow and no console errors. T-002 mirrors the same screens pixel-for-pixel. Impeccable
  detector (`detect --json --viewport 1440x900`, default C, bar hidden) returns zero findings.
  Ticket brief updated; title/summary left for a person to edit.

## Dossier focus pass (2026-12-15, v5 — C only)

The issuer liked Dossier C and asked for larger type, a larger score ring, plain `1 2 3` step
numerals aligned with the step-title face, and removal of "This Attempt's result" and
"3 recommended". Only C was changed; A/B/D/E/F were left alone.

- **Type:** C overrides the report tokens to 36 (score) / 26 (learner-label name, peer average,
  dimension scores) / 18 (card/feedback/step titles) / 16 (body, label copy, feedback) / 14 (meta,
  ranges, legends). At ≥880px viewport height, C floors rendered text at 34 / 22 / 14 / 13 / 12.
  At 1440×900 this is body 13px, meta 12px, title 14px, score 34px, dimension score 22px
  (previously 12 / 11 / 13 / 24 / 18 with a 104px ring).
- **Score ring:** C ring is 126px at 1440×900 and up to 144px at 1920, with the 34px score number.
  Peer average + percentile moved beside the ring (stacked) so the rail stays compact and the ring
  leads the rail. `Attempt context` and the card heading were removed from the rail.
- **Next steps:** numerals changed from `01 02 03` to `1 2 3`; they use the same Arimo 700 face and
  step-title size, tabular figures, accent colour. "3 recommended" removed. The
  "Recommended to close the gaps…" lede was also removed to make vertical room.
- **Hero chrome:** at the compressed scale, C floors the hero subtitle (13px), meta/context
  (12.5px), action buttons (12px) and Attempts score (11px) so shared chrome stays legible.
- **Unchanged:** A/B/D/E/F; labels A/B/C; states; zero-weight removal; next-step links.
- **Fit/QA:** 1440×900 fits without clipping at `--rep-dh` 0.68 with the review bar and 0.78
  hidden; 1280×800 and 1366×768 fit (0.60–0.62 bar, 0.66–0.70 hidden) with no clipped cards; 1920
  reaches 1.0–1.02. QA over all C states × labels and all other layouts passes; T-002 matches
  T-006 pixel-for-pixel; Impeccable detector returns zero findings on C. Ticket brief updated.

## Dossier refinement (2026-12-15, v6 — visual changes C only)

- **Conversation note removed** from the shared report data; it no longer appears in any layout.
- **Left rail enlarged further (C):** rail 420px; learner-label name 26px, peer average 24px,
  percentile 15px, label names and descriptions 15px, ranges/overlines 13px; score wheel 144px
  with a 38px score (160px / 42px at 1920). At 1440×900 the rail now reads comfortably while the
  score wheel leads the panel.
- **Feedback copy rewritten:** each "What you did well" and "What to work on" bullet is a single
  sentence, no em-dash. "What to work on" is now imperative and specific (state output format and
  sections; separate source from inference; define the audience; stay within the token target).
  This is shared data, so all layouts get the improved copy. The report body contains no visible
  em-dash (the scoring copy's dash was also changed to a comma).
- **Feedback balance (C):** feedback columns are 0.9fr / 1.1fr so the longer work-on list gets more
  width; the well card no longer carries a large empty area.
- **Fit/QA:** 1440×900 `--rep-dh` 0.78 with bar / 0.84 hidden; 1280×800 0.64/0.72; 1366×768
  0.66/0.72; 1920×1080 1.0/1.02; no clipped cards. QA over C states × labels and all other layouts
  passes; T-002 matches T-006; Impeccable detector returns zero findings on C.

## Dossier rail enlargement (2026-12-15, v7 — C only)

- **Larger still:** rail 440px; score wheel **168px** with a **44px** score (180px / 48px at 1920);
  learner-label name 28px, definitions 16px, ranges 14px; peer average 26px, percentile 16px,
  overline/from 14px. The score wheel now occupies most of the rail width beside the comparison.
- **No bottom whitespace:** `.rp-label-block` flexes and `.rp-label-cards` / `.rp-scale-grid` use
  `align-content: space-between`, so the four definitions meet the rail's bottom padding (4–5px at
  1440×900) instead of leaving a gap beneath Fluent. Applies to label designs A/B/C.
- **Fit:** 1440×900 `--rep-dh` 0.68 with the bar / 0.84 hidden, no clipped cards; 1280×800 &
  1366×768 fit (0.64–0.72) and 1920×1080 reaches 0.98–1.0. QA over all C states × labels and other
  layouts: 0 issues; T-002 matches T-006; detector 0 findings.

## Dossier enlargement unconditional (2026-12-15, v8 — C only)

- **Root cause of "no edits visible":** the ticket viewer iframe is ~720px tall, and the enlarged
  rail/wheel rules from v7 sat inside `@media (min-height: 880px)`. In the viewer they never fired,
  so the old 140px wheel and unfilled rail remained. The rules are now unconditional.
- **Unconditional C design:** wheel 168px (180px at 1920) with 44px score; rail 440px; label name
  28px; definitions 16px; ranges 14px; peer average 26px; percentile 16px; definitions flex to the
  rail bottom (4–5px at 1440×900, 720px viewer and 1366/1280).
- **Viewport policy:** C has a minimum design height of 856px (`height: max(100dvh - bar, 856px)`).
  1440×900 full tab fits exactly (0.68 bar / 0.84 hidden). The 720px viewer iframe and 1366×768 /
  1280×800 keep the full-size wheel/rail and scroll vertically instead of shrinking; no cards are
  clipped. A/B/D/E/F still scale to fit.
- **QA:** C states × labels at 1440×900, 1440×720, 1366×768, 1280×800, 1920×1080 — no clipping;
  gauge stays 168 on all desktop sizes; T-002 matches T-006; detector 0 findings.

## Dossier adaptive sizing — fits every screen (2026-12-15, v9 — C only)

The v8 fixed 856px minimum made short screens scroll and felt oversized. C now always fits the
available height with no page scroll:

- 1440×900 full tab: `--rep-dh` 0.84 bar / 0.88 hidden; wheel 151/158px, score 34px, label name
  27/28px, definitions 15/16px, body 13.4/14.1px; "Open Course Library" footer present.
- 1440×720 ticket viewer: 0.62 bar / 0.72 hidden; wheel 120/130px, label name 22/23px, definitions
  12/13px, body 12px. Everything fits exactly in the 720px iframe — no scroll.
- 1366×768: 0.70/0.78 (wheel 126/140); 1280×800: 0.66/0.78 (120/140); 1920×1080: 0.98/1.0
  (176/180).
- Floors at short heights: wheel 120, score 32, label name 22, definitions 12, peer 20, body 12,
  title 13; these relax upward on taller screens (no fixed min-height).
- ≤800px viewport height: C hides the Next steps footer link and tightens step rows so the report
  fits; the course titles remain links. At 900px the footer returns.
- Rail fill retained: definitions meet the rail bottom (10–13px padding) at every size.
- QA: all C states × labels × bar/hidden at 1440×900, 1440×720, 1366×768, 1280×800 and 1920×1080
  have `scrollHeight === viewport height`, zero clipped cards and rail gap ≤16px. Other layouts
  unchanged; T-002 matches T-006; detector 0 findings.

## Comparison block sizing (2026-12-15, v10 — C only)

- Introduced `--t-aux` for Dossier: "Peer average", "/ 100", "from 26 employees" and the
  percentile sentence now share one size — 12.5px at 720/900, 12.76px at 900 hidden, 14.2–14.8px at
  1920. The percentile sentence drops from 15.1px to 12.5px at 900; the support lines rise from
  11–12.6px.
- The peer value is increased: 26px at 720 (was 20), 30.2px at 900 (was 25.2), 35–37px at 1920.
  The comparison column therefore reads as: medium support text around one large 72.5 / 100.
- Fit unchanged: 1440×900, 1440×720, 1366×768, 1280×800 and 1920×1080 all have no page scroll and no
  clipped cards; QA over all C states × labels: 0 issues; T-002 matches T-006; detector 0 findings.

## LOCKED — Dossier approved (2026-12-16)

The issuer approved and locked the Dossier report: **C · Dossier + learner-label definitions A**.
- The proposal now renders only that screen. Layout and Label switches are removed from the review
  bar; only the report State switch remains (Completed / Token Eff. 0 / MCQ only / Scoring / Not
  finished) for implementation reference.
- A/B/D/E/F and label B/C are closed; their CSS remains dormant in the proposal stylesheet.
- Locked screen at 1440×900: gauge 151px bar / 158px hidden, label name 27–28px, definitions
  15–16px; at 1440×720 viewer: gauge 120px, definitions 12px; both fit without scroll.
- Verification: QA over all states at 1440×900, 1440×720, 1366×768, 1280×800, 1920×1080 reports no
  scroll, no clipping and rail bottom gap ≤16px; T-002 matches T-006 pixel-for-pixel; detector 0.
- Ticket status was not changed (agent policy): T-006 remains `consideration` until the issuer
  confirms it on the board. T-002 is already `implemented` from the earlier report and mirrors the
  locked design; implementation of this version still needs the ticket confirmed and the `src/`
  change made separately.

## Implemented (#365–#369, 16 December 2026)

- **Report:** the employee Assessment report and the Assessment report in preview mode render the
  locked **Dossier C + learner-label definitions A** body from one shared `ReportBody` — the rail
  with score ring, peer comparison and four learner labels + definitions, the right column with
  **Next steps**, **Result breakdown** and two-up **What you did well** / **What to work on** —
  with the Attempts selector, Final Score context, Back to home / Return to Assessments and the
  scoring / incomplete / MCQ-only states retained. `This Attempt's result`, `3 recommended`, the
  recommendation lede, the rail Attempt-context footer and the conversation caveat are removed;
  the feedback copy is the single-sentence no-em-dash set from the proposal. Next steps shows up
  to three catalogue courses with category · length, anchors and the **Open Course Library**
  footer, or the fallback title + note. Zero-weight dimensions are removed from rows, gaps and
  courses. The report fits 1440×900 with no page scroll (`--rep-dh` 0.88 seeded completed report
  in the app; 1280×800/1366×768/1920×1080 verified).
- **Deferred scoring (#366):** finishing a Question inside an employee Attempt records a
  `pending` Session record (answer/transcript/deliverable + evidence, no score, no answer-key
  result, no judge job) and shows only the Question-finished handoff; **Submit assessment** or the
  deadline auto-submit scores every pending Question exactly once (MCQ synchronously; Single
  prompt / instrumented Conversation enqueue their per-Question judge jobs; no-rubric Conversation
  settles `unscored`). A repeat Submit/read reconciliation is idempotent; pending/unanswered/
  unscored/failed Questions count 0. Direct employee Sessions and Admin Preview Runs keep
  finish-time scoring, but the legacy direct employee take route shows no immediate per-Question
  result or Session-report link. Spec, ADR-0065, the API contract, CONTEXT, DESIGN, architecture
  and testing docs updated; migration `0034` adds `pending`.
- **Home (#368):** four-band standing ladder, three-category learning journey and the
  Courses-completed stat; live status strip, Outstanding work, Start/Resume/View report, All
  Assessments and the shared Dashboard · Assessments · Course Library navigation resolve to real
  routes.
- **Acceptance (#369):** new `e2e/employee-multi-question-journey.spec.ts` proves the
  multi-Question handoff-only flow, early-Submit refusal, one consolidated report and no score
  before Submit; the stale pilot spec is repaired; the employee walkthrough/report/home/preview
  specs assert the new labels, categories and Dossier C UI.
