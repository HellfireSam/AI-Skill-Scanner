# T-R1-242 — Assessments builder: assessment-wide scoring and attempt policy

**Ticket:** T-R1-242 · consideration · target `both` · issued by Review round 1.
**Surface:** [`proposal/assessment-builder.html`](proposal/assessment-builder.html) — one file, the assessment
builder only, with two content layouts.
**Open it:** `npm run review:serve`, then Ticket board → T-R1-242, or
`http://127.0.0.1:4175/docs/review/tickets/T-R1-242/proposal/assessment-builder.html`.
Add `?chrome=0` to see the product surface without the review bar.

## Round 2 scope change (2026-12-11)

The issuer split the two tickets to stop them claiming the same rework node:

- **This ticket owns the Assessments list, the builder and the Index panel design.** That is the
  settled contribution here.
- **The Question configuration page, and the vertical Index panel as its navigation, moved to
  T-R1-273.** This ticket no longer claims `question-config-conversation` in
  `proposal.screens`; the three config screens that were then still in
  `proposal/assessment-builder.html` were a **reference implementation of the panel**, not this
  ticket's deliverable, and round 3 removed them. T-R1-273 owns the config page's field surfaces,
  its Insert control and its navigation.
- Reason: the rest of the config UI in this file is not refreshed, so only the vertical panel feature
  is taken from here. T-R1-273 already has the current field surfaces and the Insert work.

## Where the proposal landed

The panel question is settled: **Safe · The Index** is the left vertical panel and the shell for the
assessment builder. The same panel design is adopted for Question configuration by **T-R1-273**, which
owns that page (round 2 scope change above). The two bold directions from the
previous round (The Spine, The Dossier) are gone from the file; their screenshots are in
`proposal/archive/` and are superseded — they are not referenced by the current surface.

Three changes since the previous round:

1. **The panel rows are label-only.** Every `span.abp-meta` (the small state/meta text: `Not ready`, `3`,
   `43`, `Set`, `Custom`) is removed, together with its CSS. A row is a section name and nothing else. Section
   state now lives where it can be acted on: the persistent bar (`1 Question not ready`), the identity line of
   the panel (`Draft · not visible to Examinees`), the page itself (Publish summary, Question readiness) and,
   for a Question, the Validation destination.
2. **The panel is synced to Question configuration.** Question, Scoring, Agent, Reference conversation
   (Conversation), Reference Prompt (Single prompt) and — for MCQ — Question, Scoring. Validation is a panel
   destination and its content renders in the main area instead of a right-hand rail.
3. **The content area has two layouts.** A · Expanded and B · Centred, switchable at any time; only the main
   column changes, never the panel.

## Revival (2026-12-12) — restored from repo-archive

The ticket was retired to `repo-archive` with the rest of the review history and has been brought
back onto `main` for continued work, together with T-R1-271 and T-R1-273 (see
[`docs/review/ARCHIVE.md`](../../ARCHIVE.md)).

What changed on restore:

- **The builder proposal now runs on the current review assets.** The archived `round-1/assets`
  stylesheet and review chrome were replaced with `docs/review/src/assets/captured.css` + the
  review kit (`kit.css`, `kit.js`, `KIT.init()`), the static product header is rendered by this
  proposal, and the back link points at the local list screen. The builder behaviour, sections and
  variants are unchanged.
- **The Assessments list screen was recreated locally** (`proposal/assessments-list.html`) on the
  current assets: search input, one separator under the filter row, icon-only edit actions, the four
  seeded assessments and a New-assessment action into the builder. It no longer depends on the
  archived round-1 surface.

The archive branch is untouched and still holds the original snapshot. Status remains
`consideration`.

## Round 3 scope change (2026-12-11) — the Assessment owns scoring and attempts

The issuer moved two authored settings out of every Question config into the Assessment. This
supersedes round 2 wherever it reaches the Question config views.

1. **New Scoring section in the builder.** The Index gains **Scoring** after Questions: one
   Deliverable / Prompting / Token Efficiency split (45 / 45 / 10 default, whole percentages,
   must total 100) that every Single prompt and Conversation Question in the Assessment is scored
   with. It reuses the shipped Scoring-dimensions plate: three dimension cards with their own %
   input, the allocation ruler, and Reset to defaults. The Publish summary gains a Scoring row and
   the publish copy now names the weights in the freeze list.
2. **Multiple choice takes no weight.** The Scoring section hides when the Assessment has no
   weighted Questions (review-bar toggle **Weighted / MCQ only** demonstrates the empty state), and
   one line of copy says Multiple choice Questions are scored by their answer key.
3. **Attempt policy stays here, and only here.** The builder's existing Attempt policy section
   (maximum attempts + final-score aggregation) is now the only home; T-R1-273 removes the
   per-Question section. The asymmetry flagged in the previous round is resolved in favour of the
   Assessment.
4. **The embedded Question config screens were removed.** They were a round-2 reference copy; with
   the config views changing in the same wave they would drift, and T-R1-273 owns them. This
   proposal is now the builder only (the review bar has no screen switcher).
5. **The dimension vocabulary is Deliverable / Prompting / Token Efficiency**, shared with
   T-R1-273. The report preview uses it too.

The data model, publish snapshot, validation semantics and migration consequences are specified in
[`docs/specs/assessment-owned-scoring-and-attempt-policy.md`](../../../specs/assessment-owned-scoring-and-attempt-policy.md).

## Decision 1 — Content layout A · Expanded vs B · Centred

Both variants change **only** the right-hand content area; the 288 px panel, the bar and the section model are
identical. Switch them in the review bar (**Content · A · Expanded / B · Centred**) or by URL
(`?content=expanded` / `?content=centred`); the choice holds as you move between sections and screens.

| | A · Expanded | B · Centred |
| --- | --- | --- |
| Width at 1440 | fills the remaining width — 1024 px in a tab, 974 px inside the ticket viewer | a 900 px column centred in the remaining space — 62 px gutters in a tab, 37 px in the viewer |
| Best for | the Examinees table, the Questions list, the Publish summary, wide rubric and materials rows | long single-column reading, wide monitors, a fixed measure while editing |
| Cost | lines get long unless prose is capped (it is: ledes, notes and callouts keep a 72–76 ch measure) | loses ~124 px of table width at 1440, and the right-hand space is spent on symmetric whitespace |

**Recommendation: A · Expanded**, with the prose caps that are already in the file. The builder is a working
surface, not a document: the Examinees table, the Questions list and the Publish summary all gain readable
width, and the panels of the config views stretch without any control becoming unusably wide (form fields keep
a 900 px measure). B · Centred is the right choice only when the author works on a monitor much wider than
1440, where an expanded column would push related values too far apart. Both are built, so the issuer can pick
per surface at confirmation.

## Decision 2 — The panel design adopted for Question configuration (implemented in T-R1-273)

The shipped configuration pages are a main column with a **Validation rail on the right**. The Index panel
takes over the navigation there; T-R1-273 implements this, while the screens in this file stay as the
reference design:

| Question type | Panel items | Validation |
| --- | --- | --- |
| Conversation | Question · Scoring · Agent · Reference conversation | Validation destination (pipeline certificate) |
| Single prompt | Question · Scoring · Agent · Reference Prompt | Validation destination (pipeline certificate) |
| Multiple choice | Question · Scoring | Validation destination (answer key; no pipeline) |

- The panel groups are **Configuration** and **Review**; Validation sits under Review so the destination is
  visibly not another editing section. It is still a peer item: selecting it renders only the Validation page
  in the main area, and Previous/Next move through it like any other section.
- The bar is persistent and mirrors the builder's: back to Question log, the surface name
  (`Question configuration`), the Question type and readiness, then **Save**, **Save & validate** and
  **Archive / delete**. The panel identity block carries the record: question title and `Business ·
  Conversation · Ready`.
- **Import config / Export config moved to the bottom of the Question section** (a "Configuration file" plate),
  the same place the builder keeps its Assessment file. They are record-level actions, not working actions;
  keeping them in the bar crowded it at 1440. Flagged as an open question below.
- Content is representative and compact, drawn from the shipped captures: Question design fields, Materials,
  Attempt policy; Scoring dimensions and rubric fields; Agent model, temperature and system prompt; the five
  reference turns or the two Reference Prompt test cases; the Validation certificate (result, issued, assessor
  model, reference score, replay log). Capabilities and Guardrails plates are omitted — the decision is the
  shell, not the field-level configuration.

## What is wired

- **No screen switcher** (round 3): the proposal is the builder only. Question configuration lives in
  T-R1-273, keyed on the source nodes `admin-config-*`.
- **Scoring section**: dimension inputs, allocation ruler and Reset to defaults respond; the Publish
  summary and the status line follow the split; the **Weighted / MCQ only** review-bar toggle hides
  the section and its Index row to show the no-weighted-Questions state.
- **Content layout** switch: A · Expanded / B · Centred (`data-kit-set="content:…"`, reflected as
  `body[data-content]`, `?content=…`).
- **Sections** in the left panel (and Previous/Next, and in-page links): one section page at a time, no
  scroll-spy. Deep links: `#publish`, `#examinees`, `#validation`, and so on; back/forward and hand-edited
  hashes land on the matching page.
- **Builder behaviours kept:** search filters the Examinee rows and reports the count, the empty state offers
  Clear search, Add examinee and Add question append a row (Publish counts follow), Save draft shows
  "Saved just now", granularity radios update the draft, Preview report opens the report preview and returns to
  Report granularity, and name edits in Details update the panel identity.
- Static by design: the drag-reorder grips, Import/Export, Import Examinees, the config bar actions and the
  disabled Publish. Publish is disabled because one Question is not ready.

## What to look at

1. **Builder → Publish**, then switch A → B: the rule, the summary and the callout move from filling the width
   to a centred 900 px column; the panel does not move.
2. **Builder → Examinees** in both layouts: the table is the clearest test of A vs B.
3. **Scoring** in both layouts: Publish → Scoring in the Index; the three weights, the ruler and Reset;
   then check the Publish summary row. Switch the review bar to **MCQ only** and confirm the section and
   its row disappear.
4. **Attempt policy**: still one section on the builder (maximum attempts + final-score aggregation) —
   the only home for it.
5. **The panel rows**: labels only. `document.querySelectorAll('.abp-meta').length` is `0`; no state text is
   left in the panel.

## Open questions

1. **Layout:** is A · Expanded right as the default, or should B · Centred win on the config views only?
   (The switch is global today; it could become per surface.)
2. **Panel state:** the removed spans were the per-section state (`Not ready`, `3`, `43`, `Set`, `Custom`).
   The panel identity line still carries the record's own state (`Draft · not visible to Examinees`,
   `Conversation · Ready`), as the Index panel always has. If "no state in the panel" is meant literally, that
   line can go too — say so and it is a two-line change.
3. **Validation grouping:** Validation sits under a `Review` group heading. Should it instead be a peer item
   with a divider, or fold into Scoring?
4. **Validation page content:** the page shows the certificate and the replay log entry point. Should it also
   show the last replay's pass/fail detail, or stay a one-line status plus the log?
5. **Config bar actions:** Import config / Export config now live on the Question section. Keep that, or return
   them to the bar (it crowds the bar at 1440)?
6. **Attempt policy placement:** resolved in round 3 — assessment-level only; the Question config no longer
   carries it. The open part is the data model in the spec (per-Question Final Score under the Assessment
   policy).
7. **Reference turns:** the conversation reference is rendered as read-only rows for compactness. Should the
   product keep editable turn inputs?
8. **Section model (unchanged from the previous round):** one page per panel item rather than one page per
   group. The shell supports either.

## Ownership note

`question-config-*` is **not registered by this ticket** (round 2 scope change); round 3 also removes the
embedded reference screens. T-R1-273 owns the Question configuration page, the vertical panel as its
navigation, the field surfaces and the Insert control. This ticket owns the Assessments list, the builder and
the Index panel design, and does not change any file outside `docs/review/tickets/T-R1-242/`.

## Files

- `proposal/assessment-builder.html` — the proposal: the builder (Details · Questions · Scoring · Examinees ·
  Attempt policy · Report granularity · Publish) + both content layouts.
- `proposal/captures/assessment-scoring-1440.png` — round-3 evidence: the assessment-wide Scoring
  section (Deliverable 45 / Prompting 45 / Token Efficiency 10, the allocation ruler, Reset and the
  "applies to every weighted Question" copy), clean chrome.
- `proposal/captures/assessment-publish-1440.png` — round-3 evidence: the Publish summary with the
  Scoring row and the freeze note.
- `proposal/captures/assessment-scoring-mcq-only-1440.png` — round-3 evidence: the **MCQ only** state,
  where the Scoring section and its Index row are absent.
- `proposal/archive/T-R1-242-panel-*-1440.png`, `...-390.png` — the previous round's Index / Spine / Dossier
  captures. Superseded; kept for history only.

The Assessments list screen is unchanged and still points at the round-1 artefact.

## Confirmation (2026-12-13) — choices locked

The issuer directed that this ticket be confirmed and implemented first, with the choice
**weighted, expanded**:

- **Content layout A · Expanded** is the product default: the content area fills the remaining
  width, prose capped at a readable measure. The rejected **B · Centred** variant is removed from
  the proposal surface (review-bar switch, the `body[data-content="centred"]` rule and its URL
  sync); it remains only in git history and this note.
- The builder's **default state is Weighted** — the Scoring section is shown whenever the
  Assessment has Single prompt or Conversation Questions. The review-bar **Weighted / MCQ only**
  control stays a review aid that demonstrates the no-weighted-Questions state; it is not a
  product decision.
- The ticket is **confirmed** and enters the rework space.

The [assessment-owned-scoring spec](../../../specs/assessment-owned-scoring-and-attempt-policy.md)
is **accepted** with this confirmation — it is this ticket's backend half, and it leaves the
Question config views to T-R1-273 (#325). The durable decision is
[ADR-0059](../../../adr/0059-assessment-container-owned-scoring.md) (the container owns scoring and
the Attempt policy; the judged result is the *Conversation Assessment*). Implementation is tracked on GitHub issues
**#328–#333**:

- **#328** Assessment entity, schema, migration and persistence.
- **#329** Assessments list page.
- **#330** Assessment builder shell, Details and Questions.
- **#331** Assessment builder Scoring — assessment-wide dimension weights.
- **#332** Assessment builder Attempt policy, Report granularity and Publish freeze.
- **#333** Assessment builder Examinees — Function membership and named examinees.

Native blocking edges are wired (#329/#330 ← #328; #331 ← #330; #332 ← #330, #331; #333 ← #330),
and **#325** (T-R1-273: drop the Question-authored Function, weights and Attempt policy) is blocked
by #331, #332 and #333.


## Implementation status (2026-12-13)

Implemented and merged to local `main` (`ef212cb`, fast-forward from
`ui/question-config-workbench`; **not pushed to origin yet**):

- **#328 Assessment entity** — `assessments`, ordered `assessment_questions`,
  `assessment_functions`, `assessment_examinees`, immutable `assessment_versions`;
  pure rules in `src/lib/assessment-rules.ts`; Organization-scoped repository in
  `src/lib/assessment-repository.ts`; migration `drizzle/0027`; integration suite
  `npm run test:assessments` (draft round-trip, publish freeze, org scoping, checks).
- **#329 Assessments list** — `/admin/assessments` with search, status tabs,
  counts and the edit-icon action; "Assessments" added to the primary navigation.
- **#330 Builder shell** — `/admin/assessments/[id]` with the Index shell (one
  section at a time, deep links, keyboard navigation), sticky builder bar, Details
  and Questions (add/remove/reorder, readiness summary).
- **#331 Scoring** — assessment-wide Deliverable / Prompting / Token Efficiency
  split (45/45/10 default, whole percentages totalling 100, Reset), hidden when the
  Assessment has no weighted Questions.
- **#333 Examinees** — Function membership with employee counts plus named
  Examinees; the publish snapshot resolves both.
- **#332 Attempt policy, Report granularity and the publish freeze** — authored
  once per Assessment; Publish appends the immutable version (Questions + order,
  weights, policy, Examinee snapshot, granularity) and the builder shows the
  blocking reason when it cannot publish. An edited published Assessment returns
  to Draft; an incomplete weight split saves as a draft and only blocks
  publishing; an MCQ-only version records no weights. The *Attempt-time*
  consumption of the published version (delivery, and the per-Attempt weights
  snapshot) is split to **#334** because nothing starts an Assessment Session yet.
- Review: the two-axis `/code-review` (standards + spec) findings were addressed
  (new-assessment route, draft/publish semantics, MCQ snapshot, visible disabled
  Export reason, design-token fix, self-contained e2e, docs/testing + seed-counts).
- Verification: `npm run typecheck`, `npm run lint`, `npm run build`, the fast
  suite (25/25), the `assessments`/`persistence`/`configuration` integration
  suites and `e2e/assessments.spec.ts` + `e2e/config-file-actions.spec.ts` pass on
  the merged tree. ADR-0059 records the durable decision and resolves the
  *Assessment* / *Conversation Assessment* vocabulary in `CONTEXT.md`.
