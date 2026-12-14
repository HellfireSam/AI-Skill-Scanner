# T-20261214-002 — Examinee report — the result an employee sees when an Assessment finishes

Design the report an Examinee sees when they finish an Assessment. Today the employee lands on the same Session report an admin reads: app chrome, page head, the Overview / Transcript / Scoring tabs and the full evidence tables — a compliance record, not a result the employee can act on. Design the employee-facing result surface for the three Question types (Multiple choice, Single prompt, Conversation) under a published Assessment, covering: the score and what it means, the dimension breakdown, the evidence behind the score, strengths and gaps in plain words, the Attempt context, one clear next step and the way back to the employee home — across the scored, scoring, failed and multi-attempt states. Source truth: `docs/review/src/pages/admin-session-report-*.html` and `src/components/report/*`. Out of scope: changing scoring, storage, or the admin report.

## Working agreement (2026-12-14)

Owner: the **examinee-report agent** (one agent, this ticket directory is its exclusive write scope).
Launched by the issuer from
[`../../handoffs/2026-12-14-parallel-workstreams.md`](../../handoffs/2026-12-14-parallel-workstreams.md),
which carries the parallel-safe overrides for this round: no `review:build-tickets`, review kit
read-only, `src/**` read-only, no ticket-status changes. The other tickets being worked in the same
checkout (T-20261214-001 config views, T-20261211-001/002 dashboards) do not share these nodes.

Backend-shaped questions raised by this design (percentile/level bands, coaching rules, the report
read-model additions for Attempt context, cross-Assessment aggregation) are recorded in
[Backend-shaped questions](#backend-shaped-questions-for-the-issuer) for the issuer. They are **not**
written into `docs/specs/` by the agent; that is the issuer's call.

## Revision (2026-12-14, issuer direction): per-Assessment report only

The issuer has settled the report as a **per-Assessment** result, not a per-Question one. The current
deliverable is `proposal/assessment-result.html`; the earlier per-Question report
(`proposal/report.html`) is retained as the **drill-down** the employee reaches from *Your Attempts*
on the employee home — it is no longer the primary surface.

**Issuer decisions folded into the build (all eight):**

1. No question-level score breakdown in the report.
2. Only two actions: **Back to home** and **Return to Assessments** (top of page and repeated at the
   end of the result).
3. No integrity footer.
4. The breakdown gives only the weighted score per dimension, plus the question counts by type.
5. Feedback is general AI-fluency behaviour, not question-specific detail (six-behaviour taxonomy
   below).
6. Recommended courses show the course name and a link only — no "why", no duration; links are
   placeholders (`href="#"`) until the course catalogue ships.
7. A Question that cannot be scored counts as **0** in the result and the learner label.
8. A mock catalogue of ten AI-fluency courses is supplied below.

**Files and registration (this ticket only):**

- `proposal/assessment-result.html` — the per-Assessment report, three Assessment make-ups and four
  finish states switchable.
- `ticket.json` — `"employee-assessment-result": "proposal/assessment-result.html"` is registered
  **first**, so the ticket viewer opens the per-Assessment report by default (the per-Question
  screens stay registered after it as the drill-down), with a `proposal.nodes` entry
  (`Assessment result · Examinee`, group `Employee · Results`) for the tree-flow placement when the
  ticket is confirmed; `summary` and `updatedAt` updated.
- `proposal/report.html` — per-Question drill-down cleaned per the same review: question-specific
  feedback replaced with general behaviours, the Attempt-context section removed and the old
  "What the assessor saw" intro removed.
- `notes.md` — this file.

**How to open (1440 desktop, direct URL — the board index is rebuilt once by the Lead):**

- `http://127.0.0.1:4175/docs/review/tickets/T-20261214-002/proposal/assessment-result.html`
- `?makeup=mixed | mcq | weighted` (or the review-bar switch) sets the Assessment composition:
  - `mixed` — at least one Multiple choice and at least one Single prompt or Conversation Question;
    the result shows Multiple choice / Deliverable / Prompting / Token Efficiency;
  - `mcq` — Multiple choice only; the result shows only the answer-key score and explicitly excludes
    Deliverable, Prompting and Token Efficiency;
  - `weighted` — Single prompt / Conversation only; the result shows the three weighted dimensions.
- `?state=completed | scoring | incomplete | zero` (or the review-bar switch):
  - `completed` — every Question finished and scored;
  - `scoring` — every Question finished, one still being judged (not applicable to MCQ-only, which has
    no judging step — the report says so instead of faking a state);
  - `incomplete` — the Assessment still has a Question to go;
  - `zero` — one Question could not be scored and counts as 0 (not applicable to MCQ-only).
- `?chrome=0` hides the review bar only.

The report is shared at **Assessment level**. A one-Question Assessment keeps the Question-level
report (`proposal/report.html`) instead, because there is nothing to aggregate.

**The report content, as built**

- **Identity**: employee app chrome (brand → home, account menu); page head "Prompt foundations",
  "Completed 14 December 2026 · published version 3"; no breadcrumb, no tabs, no record tables.
- **Result**: weighted total out of 100, peer average with the completed count, and the percentile line
  ("You scored higher than 72% of employees who completed this Assessment").
- **Learner label** card: band name, level of five, five-segment track, one plain sentence, the points
  to the next band, and the honest caveat "a learner label is a coaching aid based on this
  Assessment's score — not a qualification". Bands (proposed): Novice 0–39.9 · Explorer 40–59.9 ·
  Practitioner 60–74.9 · Advanced 75–89.9 · Expert 90–100.
- **Breakdown**: stat cells by Assessment make-up — four for a mixed Assessment (Multiple choice,
  Deliverable, Prompting, Token Efficiency), one for MCQ-only, three for weighted-only — each with the
  weighted score (0–100) and the peer average; below them the weighting rule and the question counts
  ("Across 3 Questions: 1 multiple choice · 1 single prompt · 1 conversation"). No bars, contribution
  columns or question-level rows. MCQ-only explicitly states that the other three dimensions are not
  part of the Assessment's scoring.
- **Feedback**: two columns, **What you did well** / **What to work on**, general behaviours only.
- **Recommended courses**: three course names, each a link with a chevron; placeholder targets.
- **Actions**: Back to home · Return to Assessments — the only navigation in the content.
- **Feedback**: two columns, **What you did well** / **What to work on**, general AI-fluency
  behaviours only — no Question titles, materials, Turns, names, figures or other question-specific
  detail appears in either column.
- **States**: the completed result; a "Scoring in progress" panel; a "Not finished" panel; the
  unscorable state (one Question counted as 0); and, for MCQ-only, an explicit "Multiple choice has no
  judging step" panel instead of fabricated Scoring/unscorable states.

**Demo numbers and the aggregation rule used in the visual**

The three demo Questions are the ones already in this ticket: MCQ 66.7, Single prompt 81.5,
Conversation 75. The visual uses the **recommended Assessment aggregation rule**: every Question in
the Assessment counts equally (so a 1-of-3 MCQ counts as one third), and within the weighted Questions
the Assessment's published dimension weights apply (45/45/10 → Deliverable 30%, Prompting 30%,
Token Efficiency 7% of the whole). That produces Multiple choice 66.7 · Deliverable 76.8 ·
Prompting 77.5 · Token Efficiency 88.2 → **74.4 / 100** and the Practitioner band.

The **unscorable state** demonstrates the 0 policy: the two scored Questions still contribute to
Deliverable/Prompting/Token Efficiency with the failed Question at 0 → 43.8 / 37.5 / 41.7, overall
**49.4**, learner label **Explorer**, and the explicit counted-as-0 line. Feedback notes it is based on
the two Questions that were scored.

**Make-up variants (same demo data)**

| Make-up | Dimensions shown | Overall | Learner label | Weighting copy |
| --- | --- | --- | --- | --- |
| Mixed (3 Questions) | Multiple choice 66.7 · Deliverable 76.8 · Prompting 77.5 · Token Efficiency 88.2 | 74.4 | Practitioner | multiple choice 33% · Deliverable 30% · Prompting 30% · Token 7% |
| MCQ only (1 Question) | Multiple choice 66.7 | 66.7 | Practitioner | answer-key scored: multiple choice 100% |
| Weighted only (2 Questions) | Deliverable 76.8 · Prompting 77.5 · Token Efficiency 88.2 | 78.2 | Advanced | the Assessment's dimension weights 45/45/10 |

The 0 state for a weighted-only Assessment shows 40.7 / Explorer (one scored Question + one counted
as 0); MCQ-only has no 0 state because an answer-key Question cannot be unscorable.

**General feedback taxonomy (the six behaviours)**

| Behaviour | Source in the stored result | Example "work on" copy |
| --- | --- | --- |
| Prompt structure | Role / Task / Context / Output Format prompt fields | "Refine your prompting structures — specify the exact output format and sections." |
| AI output validation | Conversation AI Output Validation; verification asks | "Validate AI-generated outputs — ask the model to verify against sources and say what it cannot trace." |
| Evidence discipline | Output fields: grounding, quotes, invented claims | "Ground every claim in the source material; separate confirmed facts from inference." |
| Audience and purpose | Conversation Audience Defined | "Define your audience so the model can tailor the output." |
| Token efficiency | Token Efficiency dimension | "Be more efficient with token usage." |
| Handling ambiguity | Output fields: trade-offs, insufficient information | "Handle missing information and trade-offs explicitly." |

**Mock AI-fluency course catalogue (ten courses)**

| # | Course | Description | Level · length | Maps to behaviour |
| --- | --- | --- | --- | --- |
| 1 | Prompting Foundations: Role, Task and Context | Build a prompt that gives the model a clear role, task and background | Foundation · 25 min | Prompt structure |
| 2 | Structuring AI Output: Formats and Sections | Specify exact formats, sections and sentinel lines the model must follow | Foundation · 20 min | Prompt structure |
| 3 | Validating AI-Generated Output | Review model output critically: verification, challenges and traceability | Core · 30 min | AI output validation |
| 4 | Grounding AI Output in Source Material | Make claims traceable to sources and separate facts from inference | Core · 30 min | Evidence discipline |
| 5 | Prompting for Evidence: Figures, Quotes and Citations | Get exact figures and verbatim quotes instead of approximations | Core · 25 min | Evidence discipline |
| 6 | Defining Your Audience in AI Prompts | Tell the model who the output is for and how that changes it | Foundation · 20 min | Audience and purpose |
| 7 | Token Efficiency: Doing More with Fewer Tokens | Write tighter prompts and avoid costly re-prompting | Core · 20 min | Token efficiency |
| 8 | Iterating with AI: Challenge and Regenerate | Use follow-ups, edits and regeneration to improve a weak first answer | Core · 25 min | Validation / ambiguity |
| 9 | Working with AI Agents: Materials, Tools and Boundaries | Decide what an agent can see, use and produce safely | Advanced · 35 min | Ambiguity / materials |
| 10 | Choosing the Right Prompt: Evidence over Folklore | Spot prompt changes that actually change evidence vs generic advice | Advanced · 30 min | MCQ concept knowledge |

The report shows courses 2, 4 and 7 against the demo gaps; the catalogue is the source for the
mapping, and every course link is a placeholder until the catalogue ships.

**Honesty and gap calls specific to the per-Assessment report**

- **The Assessment aggregation rule does not exist yet.** It is a new, backend-shaped decision and
  must be frozen in the published Assessment version so a later edit cannot change a historical
  result. The visual uses the rule above; it is not stored today.
- **The Assessment peer seam and percentile do not exist yet.** They are per Question today. The
  cohort (employees who completed the same published version), minimum sample (proposed ≥ 20 for the
  percentile), time window, privacy stance and the 0-rule treatment of peers all need definition. The
  percentile copy has an honest fallback planned: "Not enough completions yet to rank you."
- **The learner label model does not exist yet.** It needs thresholds, source (this Assessment vs a
  rolling profile), a minimum-evidence gate (one MCQ must not make someone Expert), the treatment of
  uncalibrated Conversation scores, whether a label can move down, and the wording of "points to the
  next band".
- **The 0 policy is implemented as decided, with its consequences stated**: an unscorable Question
  counts as 0, so a platform failure can lower the result and the learner label; the peer comparison
  must apply the same rule to peers to stay comparable; the only trace of the cause is the counted-as-0
  line, because the report has no question-level detail by design.
- **Uncalibrated Conversation is included** in the demo result with the quiet line "Conversation
  scoring is evidence-based and not calibrated yet; it is included in this result." If the issuer
  would rather exclude it from the score/label until calibration, that is a rule change, not copy.
- **Courses need a catalogue and a mapping** from behaviour/gap to course; the links are placeholders
  in the visual.
- **Feedback rollups need a coaching rule** for how field outcomes across Questions become the general
  behaviours above (authored mapping vs derived); the mock hard-maps them.
- **No question-level detail by design**, so the per-Question session report stays the drill-down from
  *Your Attempts*; it is not linked from this report.
- **Report readiness**: the report appears only when every Question has a finished Attempt; partial or
  still-scoring Assessments show the matching state with the same two actions.

**Verification performed (this screen)**

- All **three make-ups × four finish states (12 combinations)** load at 1440 with no console or page
  errors, the expected panel visible, matching pressed-state controls and no horizontal overflow at
  1440, 1280, 1024 or 390 px. MCQ-only + Scoring/0 shows the explicit not-applicable panel; the
  per-question report's type × direction × state matrix (36 combinations) still passes after its
  cleanup.
- The two actions are present and are the only content navigation; the review bar is the only other
  control. Course links are `href="#"` placeholders.
- Numbers are internally consistent under the stated aggregation rule (mixed 74.4 / zero 49.4;
  MCQ-only 66.7; weighted-only 78.2 / zero 40.7); no question-level score is shown; each learner band
  matches its score. The screens list opens with the per-Assessment report, not the per-Question one.

**Layout revision (second 2026-12-14 pass): mirror the approved design reference**

The issuer supplied an Assessment-results design reference (donut overall score with peer average and percentile,
learner-label card with the full five-label scale, feedback cards, dimension bars with peer markers and weights,
recommended-course rows, Back to home / Return to Assessments in the page head). The per-Assessment screen now
mirrors that layout:

- Our **original product header** is retained (shipped employee site header: brand + account menu), not the
  reference's nav. The page title/identity block also uses our shipped page-head and orange rule.
- Layout: two-column card grid — Overall result + Your learner label; What you did well + Result breakdown;
  What to work on + Recommended courses. The assessment identity, completion state and question counts sit in the
  page head; the two actions sit there too (there is no second action row and no annotation strip in the page).
- Overall result is a donut with the score out of 100, the peer average and employee count, and the percentile
  sentence. Learner label shows the current label, level, description, points to the next label, the five-label
  scale with the current label marked, and the coaching-aid note.
- Result breakdown shows the overall weighting line, one row per applicable dimension with score /100, a peer
  marker on the score bar, the peer value and the dimension weight, plus the legend and the existing notes
  (uncalibrated Conversation; counted-as-0; MCQ-only exclusion).
- Feedback cards and the recommended-course link rows mirror the reference; no extra content was added.
- Make-up and finish-state switches remain in the review bar; MCQ-only + Scoring/0 and the unscorable state keep
  the explicit panels described above.

Verification for this pass: 12 make-up × state combinations at 1440 with no console/page errors, no horizontal
overflow at 1440/1280/1024/390, and the ticket viewer still opens the per-Assessment screen by default. The
per-Question drill-down (`proposal/report.html`) is unchanged by this pass except for the earlier feedback cleanup.

**Design options (third 2026-12-14 pass)**

The issuer asked for two refined visual alternatives plus a direct landscape/full-screen dashboard mimic of the
supplied reference, with the current design retained as an option and the learner-label coaching-aid sentence
removed.

- `?design=skeleton` — **Current** (the previous card layout, retained unchanged apart from the removed sentence).
- `?design=a` — **A · Warm panels** (default): warm page background, rounded cards with soft shadows, pill level
  chip, tinted percentile note, rounded score bars and bordered course rows.
- `?design=b` — **B · Editorial**: flat panels on 2px ink rules, serif section titles, ink donut and bars,
  underlined current label step, no card chrome.
- `?design=dashboard` — **Dashboard · reference**: full-bleed landscape layout mirroring the supplied image — the
  reference-style nav (Dashboard, Assessments, Learning library, Insights), orange gradient hero with identity,
  question-count meta and the two white actions, rounded shadowed cards, orange bars with peer markers, five-label
  stepper. Current/A/B keep the shipped product header; the Dashboard option deliberately adopts the reference
  chrome because the issuer asked to mimic it.
- The learner-label caveat ("a coaching aid...") is removed from every design.
- The ticket's registered screen now opens `proposal/assessment-result.html?design=dashboard` (the Dashboard mimic) by default; all four designs switch in the review bar.
- Verification: 4 designs × 3 make-ups × 4 states (48 combinations) at 1440 with no console/page errors and no
  horizontal overflow at 1440/1280/1024/390. Board rebuild and `review:check-tickets` pass.

**Dashboard design refinement (fourth 2026-12-14 pass)**

- The Dashboard option now **fits the viewport without scrolling**: the page height is
  `100dvh − review-bar height`, the nav and hero are fixed, and a proposal-local measuring loop picks the
  largest dashboard scale (0.6–1.02) at which every card's content fits its row; rows are auto-sized with
  `align-content: stretch` so the three rows fill the remaining height. Verified with no card clipping and no
  page scroll at 1440×900, 1440×800, 1366×768 and 1360×720, in every make-up and finish state, and with
  `?chrome=0` (the review bar hidden) at 1440×900.
- **Hero shapes use the same PNG as the employee home view**: `hero-options/hero-issuer-supplied.png` from
  T-20261211-001 is copied to `proposal/assets/hero-issuer-supplied.png` and rendered as an absolute top-right
  `<img>` in the dashboard hero (same technique as the employee home hero).
- Proportions/styles were refined toward the reference: row 1 is now the tallest (overall + learner label),
  row 2 the middle (feedback + breakdown) and row 3 the shortest (work-on + courses); the donut is larger,
  the label chip and current-step highlight are pill/tinted, the score bars are rounded with diamond peer
  markers, course rows are rounded bordered link rows, and the five-label scale is larger. Dashboard review
  bar hides the title, note and segment labels so it stays one row; `?chrome=0` still gives a clean
  full-screen capture.
- Verification for this pass: 4 designs × 3 make-ups × 4 states (48 combinations) at 1440 with no console/page
  errors and no horizontal overflow; dashboard viewport-fit matrix (five sizes × four states) with no scroll or
  clipped cards; board rebuilt and `review:check-tickets` passes.

**Copy and pending-state revision (fifth 2026-12-14 pass)**

- Removed `published version 3` from the Assessment identity line in every design: it now reads
  `Prompt foundations · Completed 14 December 2026` (Scoring adds `· result pending`; Not finished reads
  `Prompt foundations · In progress`).
- Removed the current-label description sentence ("You meet most rubric targets. Tighter evidence and fewer
  unsupported claims move you up.") from the learner-label card in every design. The five-label scale keeps its
  own short descriptions; the label name, level chip, points-to-next and scale remain.
- Scoring in progress and Not finished were rebuilt as a proper pending layout, shared by the Current, A, B and
  Dashboard designs: status pill (pulsing dot for scoring; neutral for not finished), heading, explanation,
  "Questions scored / finished N of M" progress bar with a subtle sweep, legend, and a count ring (N of M).
  Counts derive from the Assessment make-up: mixed 2 of 3 scored, weighted 1 of 2, MCQ-only not finished 0 of 1.
  The MCQ-only not-applicable panel is restyled as a note card. Both states fit the dashboard viewport.
- Answer to "why can a Question be unscorable?": in the shipped engine an Attempt ends without a score only when
  (a) judging ends in a terminal failure — the judge worker reports an error after the queue retries (provider or
  model failure, timeout, no output, invalid/malformed verdict, spawn/crash), or the job is lost or hits the queue
  hard timeout and `sweepStaleJudging` marks it failed; or (b) it is a Conversation Question with no rubric
  fields/instrument, which is created `unscored` by design for the deferred assessment framework. Multiple choice
  is scored against the answer key at finish and has no judging step. Refused or examinee-interrupted Turns never
  become Turns or Attempts, so they are not unscorable Attempts. Shipped Final Score ignores unscored Attempts
  (highest score among scored Attempts; null if none scored); the report's "counted as 0" rule remains a
  proposal-level rule for the issuer to confirm.
- Verification for this pass: 4 designs × 3 make-ups × 4 states at 1440 with no console errors, no horizontal
  overflow, no removed copy, correct state visibility and correct pending counts; dashboard fit matrix
  (1440×900, 1440×800, 1366×768, 1360×720, 1280×800 × all states) with no scroll, clipping or panel overflow;
  no horizontal overflow at 1024 and 390; board rebuilt and `review:check-tickets` passes.

**Open questions for the issuer (per-Assessment report)**

1. Sign off the **Assessment aggregation rule** (equal Question weight; MCQ as its own part; weighted Questions split by the published 45/45/10) and freeze it in the published version.
2. Define the **Assessment peer cohort and percentile policy**: same published version only? minimum sample (proposed ≥ 20 for the percentile, ≥ 3 for the peer average), time window, privacy stance, and the same 0 rule for peers.
3. Confirm the **learner-label rules**: thresholds, source (this Assessment vs rolling profile), minimum evidence, treatment of uncalibrated Conversation scores, and whether a label can move down.
4. Confirm the **0 policy consequences**: a platform failure can lower the result and label; the employee cannot see which Question was unscored; peers must be compared under the same rule.
5. Decide the **course catalogue and gap → course mapping** (mock catalogue above; links are placeholders), and whether the report keeps 3 recommendations or follows the Assessment's `courses` granularity setting.
6. Confirm the **six-behaviour feedback mapping** is authored or derived, and whether the per-Question drill-down stays registered on this ticket.
7. Confirm the report appears **only when every Question has finished**; partial and still-scoring Assessments show the matching state.
8. Confirm the **Assessment make-up rules as built**: MCQ-only excludes Deliverable/Prompting/Token Efficiency; mixed shows all four; a weighted-only Assessment shows three — and confirm a one-Question Assessment keeps the Question-level report rather than an Assessment-level summary.
9. Confirm that **no question-specific detail** appears in the strengths/gaps for the per-Assessment report (and the cleaned per-Question drill-down), while the drill-down still shows the full evidence.

## Earlier proposal (per-Question Report — retained as the drill-down)

The issuer initially reviewed the per-Question Session report below; it is kept because the
per-Assessment report is one level up and the employee reaches the per-Question record from *Your
Attempts*. Its content, directions and states remain as recorded.

## Proposal

**Files written (this ticket only):**

- `proposal/report.html` — the one proposal screen: the employee result for all three Question
  types, three directions and four finish states.
- `ticket.json` — `proposal.screens` registered for the three rework nodes (see below), `summary`
  and `updatedAt` updated.
- `notes.md` — this file.

**Registered screens:**

| Rework node | Proposal screen |
| --- | --- |
| `admin-session-report-mcq` | `proposal/report.html?type=mcq` |
| `admin-session-report-single` | `proposal/report.html?type=single` |
| `admin-session-report-conversation` | `proposal/report.html?type=conversation` |

**How to open and switch (1440 desktop, direct URL — the board index is rebuilt once by the Lead):**

- `http://127.0.0.1:4175/docs/review/tickets/T-20261214-002/proposal/report.html?type=single&direction=A`
- Switches in the review bar, or by URL: `?type=mcq | single | conversation`,
  `?direction=A | B | C`, `?state=final | retake | scoring | failed`.
- `?state=final` = scored on the last Attempt (Attempt 2 of 2); `?state=retake` = scored with a
  retake open (Attempt 1 of 2); `?state=scoring` and `?state=failed` are the unscored finish states.
- `?chrome=0` hides the review bar only (kit behaviour, layout unchanged).
- All three Question types are one file in the kit's review bar, so a reviewer can compare A/B/C,
  types and states over the **same** demo data instead of three separate mocks.

**What to look at first:** `?type=single&direction=A&state=final` (recommended direction), then switch
direction to B and C to see the same data lead with the evidence (B) and with coaching (C). Then
switch the finish state to `scoring` and `failed`, and the type to `conversation` (peer gap state:
*Not enough peer attempts yet*) and `mcq` (deterministic answer-key report; MCQ has no
scoring/failed state and the proposal says so instead of faking one).

## The decision: **A · Result-first (recommended)**

The employee has just pressed **Submit & finish**, usually mid-Assessment: they want the number, what
it means, and what to do next — quickly — and the evidence only if something looks wrong. A leads with
the weighted total, one plain-language sentence of meaning, the dimension/weight table, the Final
Score rule and the peer/own-history comparison; strengths and gaps sit immediately under it; the next
step is one card; **all** the evidence (artefact, answer key, transcript moments, materials, every
rubric field) is behind one disclosure.

Why A rather than B or C:

- **B (Evidence-led)** is the best read for someone who wants to learn from the Attempt, but it puts
  the artefact and field evidence first — the employee's first screen does not answer "did I pass / how
  did I do", which is the question they arrive with. It also shows a lot of judge machinery to someone
  who does not know the rubric exists.
- **C (Coaching-first)** is the strongest "what do I do differently" read, but leading with coaching
  after every Attempt is heavy-handed for an Assessment that may have a next Question waiting; it
  hides the result behind advice.
- **A** answers in the order the employee asks: score → meaning → what went well / what to work on →
  next step → evidence on demand. The evidence is not removed — it is one disclosure away and is the
  full, honest record. At the size this surface will ship (one column inside the focus shell), A is
  also the calmest of the three.

B and C are kept in the proposal because they are real alternatives for this data, not decoration: B
is the better surface if the issuer wants the employee to treat every Attempt as a learning artefact;
C is the better surface if the Assessment's purpose is coaching rather than measurement.

## The three directions over the same data

| Direction | Lead | Layout | Evidence |
| --- | --- | --- | --- |
| **A · Result-first** (recommended) | Score + meaning | Score band → strengths/gaps + next-step card → attempt context → evidence | Behind one disclosure, closed |
| **B · Evidence-led** | Artefact + rubric evidence | Two-column: evidence open in the main column; score, coach, attempt, next step in a rail alongside | Open by default; disclosure still collapsible |
| **C · Coaching-first** | Strengths → gaps → one next step | One spine: `01` strengths → `02` gaps → `03` next step → score-in-context strip → attempt → evidence | Behind one disclosure, closed |

Every direction renders the same blocks and the same numbers; only layout, emphasis and the evidence
disclosure's default state change. The direction choice is therefore a hierarchy decision, not three
different products.

## What the shipped report contains that moved

Read from `src/app/sessions/[sessionId]/page.tsx`, `src/components/report/*`,
`src/components/EvaluationResultView.tsx`, `src/lib/score-explanation.ts`,
`src/lib/peer-comparison*.ts`, `src/lib/attempt-policy.ts` and the captured
`docs/review/src/pages/admin-session-report-*.html` (the three captures currently render the
shipped **Page not found** state, so the production components were the working source of truth).

**Removed from the employee surface (it was the admin record):**

- app chrome (site header + admin nav), the admin breadcrumb (Question log / Sessions / Session
  report) and the page-head + `Session status`/`Attempt status` stamp pair;
- the Overview / Transcript / Scoring / Deliverable section tabs — the employee surface has one
  question order, not a record to audit;
- "Session details" as a compliance plate (Question, Department, Question type, Examinee, Job title,
  Started/Finished with seconds, Provider model, Target token usage, Attempt policy, Score) — the
  operational facts stay in the Attempt context and evidence, the rest is admin-only;
- the full always-open evidence tables (the employee gets the same evidence behind one disclosure in
  A/C, and open in B);
- guardrail notices, interrupted attempts, displaced Turns, refused prompts, per-Turn
  tokens/latency/model lines — this is audit material, not the employee's result. Nothing is deleted
  from the product; the admin report keeps all of it.

**Kept as product truth (re-composed, not restyled away):**

- weighted total out of 100 and the dimension/weight/contribution table (`explainReportScore` /
  `ReportScorePlate` figures);
- the `report-field` evidence presentation (rubric field label, scoring rule, measured value,
  assessor evidence/quote, full-marks requirement, feedback) for the judged types — same shipped
  classes, fewer audit columns;
- the peer comparison seam (average of **other employees' scored Attempts at the same Question**,
  shipped `PEER_COMPARISON_MIN_ATTEMPTS = 3`, signed delta line, and the explicit
  *Not enough peer attempts yet* state);
- the conversation instrument label **Not calibrated — evidence attached**, the recorded judge
  identity (model · passes) and the "measurement with evidence, not a certified assessment" wording;
- the Attempt policy snapshot (`2 attempts per Question · Highest score`) and the derived Final
  Score rule (highest of the scored Attempts; unscored Attempts never enter it);
- the MCQ answer key and its deterministic scoring copy (negative marking, no judge), the rationale
  marked **Shown after answering. Not scored.**;
- real pilot-bank copy and demo data: the three seeded Questions and their rubric fields, the golden
  Conversation turns and materials, and the next Question titles/limits.

**New on the employee surface:** the result hero, the plain-words strengths/gaps rollup, the attempt
context block, the next-step card, the evidence disclosure, and the finish-state panels (scoring /
failed / MCQ not-applicable).

## The employee content contract (the five questions the brief asks)

1. **What did I score, on what scale, what does it mean** — hero total out of 100, the dimension
   table with weights and contributions, one plain-language meaning sentence, and the explicit line
   "no pass mark or level is set for this Assessment". No band/level is invented (see honesty calls).
2. **How did I score on the dimensions, and how did the answer key/rubric produce it** — dimension
   table + disclosure. MCQ: answer key with correct/picked markings and the negative-marking basis.
   Single prompt: the prompt you wrote, the agent output scored as the Deliverable, then the deliverable
   and prompting field outcomes with the assessor's evidence. Conversation: the submitted final
   response, the transcript moments the field judgements cite (real golden-script Turns), material
   use (which files the agent had; the examinee-only CSM note brought in by the employee), and the
   five fixed Conversation prompt rubrics.
3. **Strengths and gaps in plain words** — a rollup of stored field outcomes: full-marks fields become
   a strength, partial/missed fields become a gap with what full marks needed. Conversation gaps also
   carry the stored judge `tip`; the Single prompt judge (protocol v2) stores flat evidence only, so
   no tip is invented there.
4. **Attempt context** — attempt N of M, the aggregation rule (Highest score), the other Attempt(s)
   with their stored scores, own-history delta (+3.1 on Attempt 1, etc.), and the derived Final Score.
5. **What do I do next + how do I get home** — one primary action per state and a persistent way home
   in the session header (back link + button) and in the next-step card. Scored/last Attempt: Next
   Question (the Assessment is the goal); scored/retake open: Next Question primary, "Take this
   Question again · 1 attempt left" secondary; scoring: Back to Employee home (the score lands
   automatically); failed: retake primary (1 attempt left) plus home.

## Finish-state handling

| State | Score printed? | What the employee sees | Primary next step |
| --- | --- | --- | --- |
| `final` (scored, Attempt 2 of 2) | Yes, all evidence | Full result; Final Score = highest of 2 scored Attempts; no attempts left | Next Question |
| `retake` (scored, Attempt 1 of 2) | Yes, all evidence | Same result; Final Score so far; 1 attempt open | Next Question (retake secondary) |
| `scoring` | **No** | "Your answer is saved. The judge is still running." What is stored now, 20–60 s expectation, attempt context with the pending row | Back to Employee home; page updates when the score lands |
| `failed` | **No** | "This Attempt was not scored." Platform-error explanation, attempt context with the failed row, 1 attempt left | Take this Question again; home |
| `mcq` + `scoring`/`failed` | **No fake state** | Explicit "Not applicable to Multiple choice": MCQ is scored deterministically at finish, never waits on a judge, cannot record an assessment failure; the real answer-key Attempt is shown | Next Question (scored) |

No state prints a score before the result exists, and no state prints a comparison it cannot back.

## Honesty and gap calls

- **No level, band or percentile is stored.** The product has no score band/level and no percentile
  field; the peer seam stores an average and a count. The design therefore shows *the scale + the
  weighted decomposition + the documented peer average* and never a band or percentile. The annotation
  strip says this explicitly to the reviewer.
- **Peer comparison is per Question, not per Function.** `getPeerComparison` averages the **other
  employees' scored Attempts at the same Question in the same Organization**, and below
  `PEER_COMPARISON_MIN_ATTEMPTS = 3` the shipped presentation prints *Not enough peer attempts yet*.
  The design uses that seam: two types show a real average, the Conversation demo shows the gap state
  (2 peer Attempts). It is labelled "Other employees at this Question", never "Function".
- **Own history is shown whenever it exists.** The multi-attempt block prints each stored Attempt score
  and the delta to this Attempt. Scores and deltas are consistent with the dimension tables.
- **Every number in the mock is derived and internally consistent.** The weighted totals reconcile with
  the dimension scores and weights (single prompt 45/45/10 → 81.5; Conversation 45/45/10 → 75; MCQ
  answer key → 66.7); the attempt deltas, peer deltas and weighting arithmetic all recompute; no score
  is presented without its evidence.
- **Conversation is labelled as uncalibrated**, using the shipped `CONVERSATION_INSTRUMENT_LABEL` and
  the judge identity / "not a certified assessment" wording.
- **Strengths and gaps are rollups, not invented coaching.** Each line derives from a stored field
  outcome (full → strength; partial/missed → gap + "full marks needs"). Free-form personalised
  coaching is a backend gap (see below); the Conversation surface additionally shows the stored
  per-field tips.
- **The Single prompt judge stores no per-field rationale or tip** (protocol v2 flat evidence), so the
  Single prompt evidence says exactly that and shows the recorded evidence + full-marks requirement
  instead of inventing a tip.
- **Field evidence is honest about history.** A field with no stored commentary shows only what was
  recorded; the design does not backfill a rationale.
- **Attempt context is currently a read-model gap**, not a storage gap: the Attempt snapshot carries
  the Attempt policy, but the Session report read model does not carry the Assessment, the attempt
  ordinal, the other Attempts or the derived Final Score. The mock shows the intended surface and
  this list is reported to the issuer rather than invented as stored data.
- **Report granularity is already a stored model and drives this surface.** The Assessment's published
  `reportGranularity` (`score` overall/dimension/field, `assessor` rationale/criteria/instructions,
  `tips` none/overall/dimension/field, `courses` none/field/overall, `peer_performance`
  none/overall/dimension/field) is the product's own answer to "what the Examinee sees in their
  report; the admin view always shows every level". The mock renders at a **deeper-than-default
  published setting** for the demo — `score: field, assessor: criteria, tips: field, courses: none,
  peer_performance: overall` — because field-level evidence is what makes the result actionable; the
  default (`score: dimension, assessor: rationale`) simply hides field percentages and the criteria
  block. Each evidence block ends with the line that states the granularity it was reported at, and
  the admin report is unaffected. The direction doesn't change with granularity; the depth does.
- **MCQ has no scoring/failed state.** The three states are shown, labelled and explained as not
  applicable instead of fabricating a judge step for a deterministic answer key.

## Backend-shaped questions for the issuer

These are recorded here for the issuer to decide whether a one-page `docs/specs/` draft is needed; the
agent did not write one.

1. **Attempt context read model.** To render this surface for real, the Session report read needs the
   Assessment (name, published version, report granularity), the Attempt ordinal / attempts used, the
   other Attempts' stored scores, and the derived Final Score for this Question. Storage already has
   `assessmentId` / `assessmentVersionId` on Sessions/Attempts and `listAttemptScoreFacts` +
   `resolveFinalScore` + `listDeliveredAssessmentsForEmployee`; the gap is the report read model and
   the route join, not new tables.
2. **Score level / band.** No level or band is modelled. If the product wants "what this means" to
   include a band (e.g. Foundation / Proficient), that is a new scoring/analytics decision and a data
   model, not a UIUX change. The design is deliberately silent on it.
3. **Percentile / Function benchmark.** Not stored. The shipped peer seam is a same-Question average of
   other employees' scored Attempts with a 3-Attempt presentation threshold. A percentile or
   Function-level benchmark needs an analytics + aggregation decision (and a privacy/sample-size
   policy) before the report can show it.
4. **Coaching rules.** Strengths/gaps derived mechanically from field outcomes are presentable now. A
   real "coaching-first" product needs a rule/source for personalised advice across fields and
   Attempts (which tip, which next step, retry-vs-move-on policy) — that is a coaching data model, not
   copy. The report granularity's `tips: overall | dimension` levels also have no stored aggregate tip
   to read today (only per-field tips exist), so those levels need a rollup rule.
5. **Next Question / Assessment-level result.** "Next Question" implies a delivered-Assessment question
   order and progress. The URL to the next Question and an Assessment-level completion/result view
   (`you have finished n of m Questions`, an Assessment roll-up) are not on this report; cross-
   Assessment or Assessment-level aggregation is a backend decision. The mock shows the next Question
   name from the demo question list only.
6. **Unscored Conversation state.** A Conversation with no instrument is a real finish outcome
   (`ATTEMPT_STATUS_COPY.unscored` = "No score") but is not part of this ticket's four-state switch.
   The same no-score shell applies (no dimensions, no invented score); it should be added to the
   state set if the issuer wants it reviewed. Unscored Attempts never enter the Final Score.

## Kit-promotion candidates

Built proposal-locally because the review kit has no result-surface components (kit itself was
read-only this round, per the parallel-safe overrides):

- result hero (large total, dimension/weight/contribution table, Final Score rule);
- attempt-context block (attempt N of M, aggregation rule, other Attempts, final score);
- next-step card (primary/secondary actions + state variants);
- evidence disclosure summary around the shipped `report-field`/`report-peer` components;
- MCQ answer-key list (the shipped `AnswerKey` mark-up re-expressed as a static product surface).

If a later Lead pass wants these in the kit, they are the natural candidates; they are review-only and
should not be merged into product code from here.

## Acceptance check — performed

- **Three Question types × three directions × four finish states (36 combinations) at 1440×900** all
  load from direct URLs with **no console errors and no page errors** (Playwright/Chromium, matrix
  script). The expected gated blocks are visible in every combination (hero / scoring / failed /
  MCQ not-applicable / coach / evidence / exactly one next-step card), `aria-pressed` matches the URL,
  and direction B opens the evidence by default while A and C keep it closed.
- **Switching works without a page load**: `?type=`, `?direction=`, `?state=` preselect and the review
  bar buttons switch; the evidence disclosure opens/closes on direction change; `?chrome=0` hides the
  review bar only.
- **The page embeds at the ticket-viewer size** (iframe 1360×720 and direct tab 1440): the shipped
  focus shell keeps the session header fixed and scrolls the result inside, with no horizontal
  overflow at 1440, 1280, 1024 or 390 px.
- **Every score and number is derived and truthful**: no invented score, no level/band, no percentile;
  the peer comparison is either the stored average (single prompt 74.9 over 14 peer attempts, MCQ 58.4
  over 9) or the explicit *Not enough peer attempts yet* gap state (Conversation, 2 peer attempts);
  own-history deltas and attempted aggregation rules are consistent; the uncalibrated Conversation
  instrument is labelled.
- **Every finish state has one clear primary next step and a persistent way home** (session header
  back link + Employee home button; next-step card).
- **Write scope stayed inside `docs/review/tickets/T-20261214-002/`** (`proposal/report.html`,
  `ticket.json`, `notes.md`). No kit, `src/**`, `docs/review/src/**`, `docs/review/rework/**`, other
  ticket, index or `docs/specs/**` writes; no git state changes; no review-server changes.
- Board registration was **not** rebuilt (`review:build-tickets` is the Lead's single post-merge pass);
  preview by direct URL above.

## Open questions for the issuer

1. Is A · Result-first the direction to confirm? (Recommended; see above.)
2. Should the employee report default to a deeper published report granularity than the product
   default (`score: dimension` / `assessor: rationale`)? The proposal renders field-level evidence
   because that is what makes the result actionable; if the default is kept, say whether the deeper
   levels are opt-in per Assessment (as the model allows).
3. Is the retake-vs-next-Question priority right? The proposal makes **Next Question** primary and
   retake secondary while attempts remain, and retake primary only after a failed Attempt. A
   score-threshold rule ("retake if below X") is a coaching rule and was deliberately not invented.
4. Should the evidence disclosure open by default for any direction, or is "collapsed in A/C, open in
   B" the right default?
5. Does the issuer want a `docs/specs/` page for any of the backend-shaped items above (Attempt
   context read model is the one that blocks implementation of this exact surface; levels/percentile/
   coaching rules are optional product decisions)?
6. Should the unscored-Conversation finish state be added to the reviewed state set?

## Implementation (2026-12-14)

Ticket confirmed on the issuer's behalf (`confirmedAt` 2026-12-14T09:47:19Z) with the issuer's
direction recorded above: **ship the Dashboard design** (the registered default) as an **approved
demo-data result surface now**, the same precedent as the shipped T-20261211-001/002 dashboards. The
existing per-Question `/sessions/[sessionId]` report stays the drill-down (no redesign).

### What shipped (`src/`)

- **Route** — `src/app/employee/assessments/[assessmentId]/result` renders the confirmed Dashboard
  design for one delivered Assessment: `requireEmployeeIdentity`, a delivered-Assessment check
  through `listDeliveredAssessmentsForEmployee` (unassigned/malformed ids `notFound()`), real
  Assessment name + Question composition, the employee's real identity and the shipped AccountMenu.
  The employee Session report now links up to it (`Assessment result`) when the Session ran under an
  Assessment; the admin report is unchanged.
- **Surface** — 1:1 port of `proposal/assessment-result.html?design=dashboard` (reference nav +
  gradient hero with the issuer-supplied PNG + the six-card grid): overall score donut, peer average,
  percentile note, learner label card and five-label scale, general AI-fluency feedback, weighted
  breakdown with peer diamond markers and weights, recommended courses (placeholder links), and the
  two actions. The Assessment's seeded `Prompt foundations` composition is weighted-only (two
  weighted Questions), so the shipped demo figures are the ticket's **weighted-only** set:
  Deliverable 76.8 · Prompting 77.5 · Token Efficiency 88.2 → **78.2**, **Advanced** (4 of 5),
  weights 45/45/10, peer 73.2, percentile 68%. The identity line carries the quiet `· demo data`
  marker, matching the shipped Employee home.
- **States** — the surface renders the design's `completed`, `zero`, `scoring`/`incomplete` and
  MCQ-only not-applicable panels from the model's `state`; the route ships `completed`.
- **Scale** — the proposal's viewport fit was ported verbatim (the `--rep-dh` 0.6–1.02 measuring
  loop, not a page transform). Measured at 1440×900: src 0.96 vs proposal weighted 0.94 / ticket
  default mixed 0.92; at 1440×1000 both 1.02; across 29 text roles **none is smaller** than the
  ticket's rendering (e.g. h1 38.4px vs 37.6px). No page scroll, no horizontal overflow, no clipped
  cards, no console/page errors.
- **Files** — `src/app/employee/assessments/[assessmentId]/result/page.tsx`,
  `src/lib/employee-assessment-result.ts`, `src/components/employee-result/*` (new);
  `src/app/sessions/[sessionId]/page.tsx`, `scripts/review/src-pages.mjs` (edited); docs
  (`PRODUCT.md`, `CONTEXT.md`) record the shipped surface and the demo-data risk.

### Recorded risks / follow-ups

- **Demo data only** — the per-Assessment aggregation rule, the peer cohort/percentile seam, the
  learner-label thresholds, the coaching rollup and the course catalogue are not modelled; the
  figures stand in for them and are labelled `demo data`. Wiring them needs a spec (and is the same
  recorded-risk class as the shipped demo dashboards).
- **Static actions** — "Return to Assessments" and the nav's Learning library / Insights are honest
  non-link labels because no employee Assessments-list or learning-library route ships yet (the
  employee home uses the same convention); course links are `href="#"` placeholders as approved.
- **Entry link not exercised in a live Session** — no seeded employee Session currently carries an
  `assessment_id`, so the session-report entry was verified by code path and admin branch only.
- **Non-completed states** were verified by typecheck/code path, not browser-rendered this pass.
- The per-Question employee report redesign was deliberately not shipped (issuer decision): the
  existing session report remains the drill-down, with the new "Assessment result" link.
