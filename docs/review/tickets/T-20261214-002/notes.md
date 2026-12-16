

## Round-4 revision — 14 December 2026 (all decisions settled)

- **Main figures vs Final Score (A):** the report's main result is this Attempt's own result; the context line states the **Final Score**
  and its source Attempt ("Attempt 2 of 2 · highest counts · Final Score 78"; viewing another Attempt: "Attempt 1 of 2 · highest counts ·
  Final Score 78 (from Attempt 2)").
- **Actions (B):** the report keeps **Back to home** and **Return to Assessments**, plus **View Attempts**; **Retake lives only on the
  Assessments list** (while Attempts remain). The home's completed row shows the Final Score and **View report**.
- **0 wording (C):** no per-Question explanation — the score simply includes the 0.
- **Single-turn Expected output (A):** shown in the rail throughout, as Conversation does (#226 / DESIGN §9 superseded; DESIGN updates
  with the implementation).
- **A Question drops out of Ready mid-Attempt (A):** cannot be opened; Attempt resumable; deadline still runs; admin restores Ready.
- Truncated item "7"/"11" dropped by the issuer.

## Current-src baseline refresh (2026-12-15)

The registered screen `proposal/assessment-result.html` (opened at `?design=dashboard`) was
refreshed to the **current shipped employee Assessment report** (the refined-UI `src` at `900543f`),
so this ticket starts from the running UI for the issuer's next iteration.

- **Baseline:** captured from the running app at 1440×900. Default state = **Completed · weighted**
  (Amara's live Vendor spend audit report); state switches cover **Completed · MCQ only** (Keiko's
  live Incident response essentials report, including the not-enough-completions fallback and the
  no-learner-label state), **Scoring** and **Not finished** (the shipped pending-panel markup and
  copy). Counted-as-0 is not instantiated by the seeded demo data, so it is not shown.
- **Exactness:** with the review bar hidden (`?chrome=0` or *Hide chrome*) the screen is
  pixel-identical to the running `src` at 1280×800, 1366×768, 1440×900, 1440×1080 and 1920×1080.
- **Assets:** `proposal/assets/current-src.css` holds the current compiled CSS chunks (layout +
  Assessment report page) with font/media URLs pointed at `docs/review/src/assets`. The required
  older `docs/review/src/assets/captured.css` is still linked; a small `#captured-css-reset` block
  neutralises the legacy `.AssessmentResult_dashHero` fixed height (removed in the current module)
  so the stale snapshot cannot leak.
- **What is untouched:** the earlier A/B/Current design options in the proposal file are retired
  from the registered screen (they remain in git history); `proposal/report.html` for the admin
  Session-report nodes is unchanged; ticket status, title and brief were not changed. The
  source-tree capture itself was not refreshed in this pass.
- **Review:** open the screen full-tab, then *Hide chrome* to compare 1:1 with `src`.

## Report layout, label, next-steps and zero-weight pass (2026-12-15)

`proposal/assessment-result.html` (registered at `?design=dashboard`) mirrors the T-20261214-006
report pass on the current-src baseline:

- **Learner labels:** Foundational `[0, 40)`, Emerging `[40, 65)`, Practicing `[65, 85)`, Fluent
  `[85, 100]` with the T-20261214-005 descriptions; label designs **A · Definitions**, **B · Active
  definition**, **C · Cards**; MCQ-only "No learner label" kept. Future implementation applies the
  four-label scheme to all other occurrences across the codebase.
- **Layouts:** **A · Requested** (Score + label left, Next steps right; Result breakdown; What you
  did well + What to work on), **B · Feedback-led**, **C · Breakdown-led**; top row fixed, all
  content retained.
- **Next steps:** at most 3 recommended-course bullets linking to the Course Library; fallback copy
  when none; populated review state included.
- **Zero-weight dimensions:** weights 50/50/0 demonstration removes Token Efficiency entirely (row,
  gap and course); rule: any weight-0 dimension is removed from the final report; weights sum to
  100 with at least one non-zero dimension.
- Review-bar switches: state, layout, label; `?chrome=0` hides the bar. Checked at 1440×900 with
  no page scroll (fit loop `--rep-dh`); the review bar is two lines at 1440.
- Ticket brief updated; title/summary left for a person to edit.

## Report redesign — Balanced / Coaching-first / Dossier (2026-12-15, v3)

`proposal/assessment-result.html` mirrors the T-20261214-006 redesign. The earlier A/B/C layouts
were replaced after issuer review.

- **Shared top row:** full-width Result summary card — Score + learner label (2×2 definition cards
  by default) on the left; Next steps (up to 3 numbered course rows + Open Course Library link) on
  the right.
- **Layouts:** **A · Balanced** (dimension-tile breakdown middle, two-up feedback bottom),
  **B · Coaching-first** (feedback two-up middle, compact breakdown bottom), **C · Dossier**
  (full-height score/label rail; Next steps, breakdown rows and feedback in the main column).
- **Label designs:** A · Definitions (2×2 cards, default), B · Active def., C · Stacked list.
- **States:** Completed · next steps (populated Prompt foundations example), Token Efficiency 0
  (50/50/0; TE row/gap/course removed), Completed · MCQ only (Keiko), Scoring, Not finished.
- **Fit/QA:** 1440×900 single screen no scroll, with the review bar visible or hidden (the app
  height subtracts the bar and the fit loop recomputes); QA over every state × layout × label at
  1280×800, 1440×900 and 1920×1080 has no overflow and no console errors; fit settles at `--rep-dh`
  ≈0.86–0.92 at 1440 with the bar visible (≈0.90–0.98 hidden) and 1.02 for MCQ/pending. Review bar one line at
  1440; `?chrome=0` hides it. Ticket brief updated; title/summary left for a person to edit.

## Dossier-family iteration — C base + D/E/F (2026-12-15, v4)

`proposal/assessment-result.html` mirrors the T-20261214-006 v4 iteration and opens on **C · Dossier**.

- **New variants:** D · Feedback-first, E · Tiles, F · Split sit beside C · Dossier; A/B remain for
  comparison. F gives spare height to the top row so feedback is not stretched.
- **Type/colour:** five-step scale (30 / 22 / 16 / 14 / 13) and three text colours (ink `#000`,
  muted `#4c5056`, orange-deep `#c52b09`); tinted right zone, percentile pill and tinted feedback
  removed. One 104px score ring, 380px rail, 18px card padding; borderless label cells and a single
  soft breakdown band avoid nested cards.
- **Behaviour:** labels A/B/C, zero-weight removal, MCQ-only fallback, populated state and all
  links unchanged.
- **Fit/QA:** 1440×900 no scroll with the bar visible or hidden (default C: 0.80 bar / 0.86 hidden);
  QA at 1280×800, 1440×900 and 1920×1080 over every state × layout × label passes with no
  overflow/console errors; T-002 matches T-006 pixel-for-pixel. Detector clean on default C.
  Ticket brief updated; title/summary left for a person to edit.

## Dossier focus pass (2026-12-15, v5 — C only)

Mirrors T-20261214-006: C gets the larger type scale with floors, a 126–144px score ring, 34px
score, plain 1 2 3 step numerals aligned to the step-title face, and removal of "This Attempt's
result", "3 recommended", the recommendation lede and the attempt-context footer. A/B/D/E/F
untouched. Fits 1440×900 (0.68 bar / 0.78 hidden) and 1280/1366/1920 without clipping; T-002
matches T-006 pixel-for-pixel; detector clean. Ticket brief updated.

## Dossier refinement (2026-12-15, v6 — visual changes C only)

Mirrors T-20261214-006: conversation note removed; Dossier rail enlarged (420px; label copy 15px,
label name 26px, peer 24px, percentile 15px) and score wheel 144px / 38px score; feedback copy
single-sentence and em-dash-free with actionable work-on imperatives shared across layouts; C
feedback columns balanced 0.9fr / 1.1fr. Fits 1440×900 at 0.78 bar / 0.84 hidden and 1280/1366/1920
with no clipping; T-002 matches T-006; detector clean.

## Dossier rail enlargement (2026-12-15, v7 — C only)

Mirrors T-20261214-006: rail 440px; score wheel 168px / 44px score (180px / 48px at 1920); label
name 28px, definitions 16px, ranges 14px, peer 26px, percentile 16px; definitions flex to fill the
rail bottom (no whitespace under the last label). Fits 1440×900 at 0.68 bar / 0.84 hidden and
1280/1366/1920 with no clipping; T-002 matches T-006; detector clean.

## Dossier enlargement unconditional (2026-12-15, v8 — C only)

The v7 enlargement was inside `@media (min-height: 880px)` and therefore never applied in the
~720px ticket-viewer iframe. It is now unconditional: 168px wheel / 44px score (180px at 1920),
440px rail, 28px label name, 16px definitions, 14px ranges, 26px peer average; definitions fill the
rail bottom. C now has a 856px minimum design height, so 1440×900 full-tab fits while the 720px
viewer / 1366×768 / 1280×800 scroll instead of shrinking. QA: no clipped cards; T-002 matches
T-006; detector clean.

## Dossier adaptive sizing — fits every screen (2026-12-15, v9 — C only)

C now fits every screen without scrolling: 1440×900 (wheel 151–158px, label name 27–28px,
definitions 15–16px, body 13–14px), the 720px ticket viewer (wheel 120–130px, label name 22–23px,
definitions 12–13px, body 12px), 1366×768, 1280×800 and 1920×1080. The fixed 856px minimum is gone;
floors keep short-screen sizes readable and relax upward on taller screens. Definitions still fill
the rail bottom; ≤800px height hides C's Next steps footer and tightens rows. QA: no scroll, no
clipped cards, rail gap ≤16px at all sizes; T-002 matches T-006; detector clean.

## Comparison block sizing (2026-12-15, v10 — C only)

Dossier's peer label, "/ 100", "from 26 employees" and percentile sentence share one auxiliary size
(12.5px at 720/900, ~14.5px at 1920); percentile sentence reduced from 15.1px to 12.5px at 900 and
peer value increased from 25.2px to 30.2px (20 → 26px at 720). Fit unchanged: no scroll/clipping at
720/900/1366/1280/1920; T-002 matches T-006; detector clean.

## LOCKED — Dossier approved (2026-12-16)

Dossier C + learner-label definitions A is locked. The proposal shows only that screen; Layout and
Label switches are removed, State remains. T-002 mirrors T-006 pixel-for-pixel. Ticket status was
not changed: T-002 remains `implemented` from the earlier report; T-006 is `consideration` and is
the ticket to confirm for this version.

## Implemented (#367 / #365–#369, 16 December 2026)

The employee Assessment report now renders the locked **Dossier C + learner-label definitions A**
body: full-height rail (score ring, Assessment comparison, four learner labels + definitions), right
column with **Next steps** (up to three catalogue courses, category · length, anchors, Open Course
Library footer or the fallback title/note), **Result breakdown** rows with weights/peer markers and
two-up feedback; the Attempts selector, Final Score context, Back to home / Return to Assessments
and scoring/incomplete/MCQ-only states remain. Zero-weight dimensions are removed entirely (row,
gap and course); the four learner labels and three learning categories come from the shared
`learner-labels.ts` / `course-catalogue.ts` sources. The same body renders the preview report.
See T-20261214-006 for the full implementation record, tests and e2e coverage.
