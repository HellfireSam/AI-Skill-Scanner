# T-20261214-003 — Assessment creation — Admin list, builder, examinees, Publish, reports and question picker

Refine the Assessment creation process for the Admin view, keeping the settled T-R1-242 builder
structure and the T-20261214-001 reorder / left-Index coherence.

## Issuer's comments (verbatim, 2026-12-14)

1. The assessment tab should align with the style of other tabs as well. Currently, it has a slightly
   different styling. Refer to the question log tab for reference.
2. For the reordering element, please refer to T-20261214-001 for more coherence.
3. For the assessment builder's left hand side, please refer to T-20261214-001 for more coherence.
4. Time limit should be set as a configurable field in the assessment builder.
5. For the report granularity, because we have now aligned on the decision that there would only be one
   report granularity to be shared with the examinee, there is no need for this tab.
6. The select examinee for assessment UIUX is currently really bad. Please propose a smoother and more
   professional UIUX for that. I want a list of scrollable employees in case the admin does not know the
   exact names of the employees they want from memory. I want the admin to be able to select all
   employees of a certain function or department all at once, and the admin can add or remove on top of
   that.
7. The current `Publish` UI is too busy and amateur-looking; not all information needs to be shown on the
   tab. Please revise the UIUX.
8. Add a reports column to the assessment list, storing the reports of all attemptees.
9. For the single prompt session, currently the examinee can see the progress of the scoring. However,
   this is not the desired outcome. Please refer to the handling of the conversation questions where the
   session view jumps directly to the report upon submission.
10. For the UIUX of adding new questions: when the user clicks add question, there is a right hand side
    panel that scrolls into place, showing a list of questions where the user can categorise by question
    type, and also search with keywords.

## Scope and reference hierarchy

- **Affected rework nodes and screens**
  - `assessments` → `proposal/assessments-list.html` (points 1 and 8)
  - `assessment-builder` → `proposal/assessment-builder.html` (points 2–7 and 10)
  - `employee-session-single` → `proposal/single-prompt-session.html` (point 9)
- **Source truth to start from**: `docs/review/src/pages/admin-assessments.html`,
  `docs/review/src/pages/admin-assessment-builder.html`,
  `docs/review/src/pages/employee-session-single.html`; the shipped production components
  `src/components/assessments/AssessmentBuilder.tsx`, `src/app/admin/assessments/**`,
  `src/components/config/**`, `src/components/examinee/**`, `src/app/sessions/[sessionId]/**`,
  `src/components/report/**`.
- **Reference designs (read-only, read them before composing)**
  - `docs/review/tickets/T-R1-242/proposal/assessments-list.html` and
    `.../assessment-builder.html` — the settled builder shell (one section per page, Index, builder
    bar, content layout A · Expanded).
  - `docs/review/tickets/T-20261214-001/proposal/assessment-builder.html` — the app-wide reorder
    screen (motion B chosen) and its left-hand Index. **This ticket's builder screen supersedes
    T-20261214-001's `assessment-builder` screen once confirmed; carry its decisions forward rather
    than regressing them.** T-20261214-001's config screens (`admin-config-*`) are untouched.
  - `docs/review/tickets/T-20261214-001/proposal/config-workbench.html` — the settled
    `.abp-index` left-index treatment that point 3 asks the builder to match.
  - `docs/review/tickets/T-20261214-002/proposal/assessment-result.html` — the decided per-Assessment
    examinee report. Point 9's "jumps directly to the report" should land on this result, so keep the
    hand-off coherent with it; do not redesign that report here.
  - `docs/review/src/pages/admin-question-log.html` — the styling reference for point 1.
  - `docs/review/kit/` — compose from the kit snippets and captured stylesheet. Do not edit the kit
    this round (parallel-safety override); proposal-local CSS/JS is allowed, per the T-20261214-001
    precedent, and missing reusable components are reported as kit-promotion candidates.

## Parallel-safe working agreement (this round)

Two agents work in this checkout at once; T-20261214-004 is the other ticket. Rules override
`WORKFLOW.md` where they differ:

- The only writable path is `docs/review/tickets/T-20261214-003/**`. Everything else is read-only:
  `src/**`, `docs/review/src/**`, `docs/review/rework/**`, `docs/review/kit/**`, the other ticket
  directories (including T-20261214-001/002 and their uncommitted work), `docs/review/tickets/index.json`
  and `docs/review/rework/manifest.json`.
- **Do not run `npm run review:build-tickets`.** The Lead rebuilds the shared board index once after
  both proposals land. Preview by direct URL on the already-running review server
  (`http://127.0.0.1:4175/docs/review/tickets/T-20261214-003/proposal/...`). Do not start, restart or
  duplicate the review server.
- Do not run git commands that change state (no add/commit/push/checkout/stash/reset/clean); the tree
  carries other agents' uncommitted work. Do not run production build/dev servers (`npm run dev`,
  `npm run build`, `next`) — the shared runtime is the review server only.
- Never confirm/reject/edit/mark-implemented a ticket; never call the ticket edit API.
- One final write per file; report when done and stop.

## Backend-shaped consequences (record in notes, do not invent in the mock)

- **Assessment time limit** (point 4): the stored model today has a per-Question `timeLimitSeconds`
  (Session time limit); there is no Assessment-level time limit field. Show the field and state what
  it would mean; flag the storage/migration/precedence decision (Assessment default vs Question
  override, what the snapshot freezes) as a `docs/specs/` candidate rather than inventing the schema.
- **Reports column** (point 8): the product already stores one Session report per Attempt. Decide what
  "reports of all attemptees" shows on a list row (count, link to the Question/Session report list, or
  a rolled-up report), and flag any read-model/export gap. Do not invent stored fields.
- **Report granularity removal** (point 5): `reportGranularity` is currently a stored, publish-frozen
  Assessment field with Assessment/Question scopes. The ticket removes the builder surface because the
  decision is one examinee-shared granularity; note the model/API/migration consequence (drop the field
  or fix it to one agreed value) as an implementation/spec follow-up. The proposal should not show the
  removed tab anywhere, including the Publish summary and any preview copy that references levels.
- **Single prompt hand-off** (point 9): match the Conversation behaviour — the examinee should not see
  a scoring-progress view; the session hands off to the report on submission. Check what the Conversation
  flow actually does in `src/` and mirror it (loading/hand-off state, error state, report destination).
  If the Conversation flow still shows a scoring state anywhere, state the exact difference.

## Deliverable

- The three proposal screens above, composed from the kit + captured stylesheet, real product copy,
  1440 desktop, no iframe-specific CSS/JS.
- `ticket.json`: register `proposal.screens` for the three nodes, update `summary` and `updatedAt`.
  Do not edit `ticket.json` fields owned by the issuer (title/brief/status/nodes).
- This `notes.md`: what changed, how to open/switch, what to look at, decisions taken without asking,
  known gaps/open questions (including the backend-shaped list above).

## Proposal (2026-12-14, assessment-creation agent)

**Files written (this ticket only):**

- `proposal/assessments-list.html` — the Assessments list, points 1 and 8.
- `proposal/assessment-builder.html` — the builder, points 2–7 and 10.
- `proposal/single-prompt-session.html` — the Single prompt session, point 9.
- `proposal/reorder.css`, `proposal/reorder.js` — copied **verbatim** from
  `T-20261214-001/proposal/` per the handoff composition guidance; the settled
  grip-only drag + FLIP engine (motion B, keyboard path, reduced motion) is reused, not re-implemented.
- `ticket.json` — `proposal.screens` registered for the three nodes, `summary` and `updatedAt`
  updated. Title, brief, status and nodes are untouched.
- This `notes.md`.

The `T-20261214-001` and `T-R1-242` proposal files were **read only**; T-001's `assessment-builder`
screen is superseded by this one once this ticket is confirmed (per the handoff), so its decisions were
carried forward here instead of editing it.

**Registered screens:**

| Rework node | Proposal screen |
| --- | --- |
| `assessments` | `proposal/assessments-list.html` |
| `assessment-builder` | `proposal/assessment-builder.html` |
| `employee-session-single` | `proposal/single-prompt-session.html` |

### How to open and switch (1440 desktop, direct URL — the board index is rebuilt once by the Lead)

Base: `http://127.0.0.1:4175/docs/review/tickets/T-20261214-003/proposal/`

- **Assessments list** — `assessments-list.html`
  - Reports column variant in the review bar or by URL: `?reports=A` (default, recommended —
    rolled-up attemptee report list) / `?reports=B` (per-Question Session lists).
  - The Status and Function filter rows and the keyword search work in the page: filters combine,
    the count updates, and the empty state offers a clear action.
- **Assessment builder** — `assessment-builder.html`
  - Sections are the index panel / review-bar links, `?section=` or `#`: `publish`, `details`,
    `questions`, `scoring`, `examinees`, `policy` (Attempt policy). `?section=examinees` etc.
  - Variants in the review bar or by URL:
    - `?picker=A` (default, recommended — staged list + selection rail) / `?picker=B` (directory table);
    - `?publish=A` (default, recommended — gate first) / `?publish=B` (facts first);
    - `?panel=A` (default, recommended — 480 px) / `?panel=B` (640 px) for the Add question panel;
    - `?readiness=blocked` (default, one demo Question is not ready) / `?readiness=ready` (the gate
      passes and both Publish actions enable — this is a demo state switch, not a design variant).
  - Interactions that are the decision: `Add question` opens the right-hand panel (question bank, type
    filters with counts, keyword search, multi-select, add); drag from a grip reorders with FLIP and the
    keyboard path (focus a grip, Alt / Ctrl / Cmd + ↑ ↓ / Home / End) moves the row; examinee Function
    checkboxes, Department "Select all / Remove all" actions and individual checkboxes all update the
    count and the selection summary; the time-limit field validates (empty ⇒ a publish blocker); Publish
    stays unavailable until the gate is clear.
  - `?chrome=0` hides the review bar only. `?picker=B&publish=B&panel=B&readiness=ready` combines.
- **Single prompt session** — `single-prompt-session.html`
  - States in the review bar or by URL: `?view=writing` (default) / `?view=handoff`.
  - Type at least 10 characters, then **Submit & evaluate**: the workspace is replaced by the hand-off
    state (no scoring steps, no scoring timer, no stages, no score) and the page opens the decided
    per-Assessment result — `../../T-20261214-002/proposal/assessment-result.html?design=dashboard&makeup=mixed&state=completed`.
    Browser Back returns here. Add `?nav=0` to inspect the hand-off without leaving the proposal. The
    countdown auto-submits at 0:00, matching the shipped behaviour.

### What to look at first

1. `assessment-builder.html?section=examinees` — scroll the 66-employee directory, search a name, toggle
   the whole Business Function, "Remove all 18" in Finance, then add one person back; compare A and B.
2. `assessment-builder.html?section=policy` — the new session time-limit field, then clear it and go to
   Publish to see the gate pick the blocker up.
3. `assessment-builder.html?section=publish&readiness=ready` — the calm gate with the publish action, in
   both publish layouts.
4. `assessment-builder.html?section=questions` — Add question, filter to Conversation, search “renewal”,
   add, then reorder the list by grip drag and by keyboard.
5. `single-prompt-session.html` — submit and watch the hand-off open the T-20261214-002 result.

### What changed, against the issuer's comments

1. **Assessments tab alignment.** The page now uses the Question log's own structure: the page head with
   one primary action and the orange rule, two underline `.filter-link` rows (Status, and Function as the
   Question log has), the keyword search form, and the shipped `.data` table with `.row-title`,
   `.row-action`, `.status` and `.num` cells. The bespoke `.al-*` table/tabs from T-R1-242 are gone.
   "Closed" was dropped from the status filters because the shipped `AssessmentStatus` is
   `draft | published` only. The page lede no longer mentions report granularity.
2. **Reordering.** Carried forward unchanged from T-20261214-001: a drag starts only from the grip, the
   other rows FLIP (motion B — ghost follows the pointer), the keyboard path works from the focused grip,
   and reduced motion removes the animation but keeps the move.
3. **Builder left side.** The settled `.abp-index`: white identity block, grey label-only list, group
   labels, active row on white with a hairline, no state/meta text in the index.
4. **Configurable time limit.** Attempt policy now leads with **Session time limit** in minutes
   (default 20), with live helper copy and a publish blocker when empty. The publish snapshot facts show
   it, and the read-only Question-limits list below it makes the precedence question visible. The session
   screen's context banner shows both: “20-minute Assessment limit · 10-minute Question limit”.
5. **Report granularity removed.** The section, its `GRANULARITY` data, its `granularityBody`, the
   Report-granularity publish row, the “report granularity” mentions in the Details lede / file copy /
   Publish lede / Publish note, and the whole preview screen (whose only entry point and copy referred to
   the removed levels) are gone. No product copy in any of the three screens refers to it.
6. **Select examinees rebuilt.** The directory is the real seeded Organization: 2 Functions, 5
   Departments, all 66 employees (names/emails/titles generated with the shipped seed algorithm;
   headcounts 18 + 8 + 20 + 12 + 8). A whole Function is included with one checkbox; every Department has
   a Select all / Remove all action; individuals can be checked or unchecked on top. Search matches name,
   email, job title, Function and Department; Function and Department selects filter the list; the count,
   empty state and selection summary (Functions, added by name, removed, names) stay in step. The demo
   state is Business included, `Keiko Duarte` added by name, `Daniel Dubois` removed — 46 of 66.
   Variant A (recommended) puts the directory beside the selection rail; variant B turns the list into a
   table with Function/Department columns and one selection bar under it.
7. **Publish calmed.** The gate and the publish action are kept; the per-row state column, the duplicated
   callout and the long paragraph are gone. Variant A leads with one gate card (status, the blocking item
   and its review link, Publish / Save draft), then a single read-only “What publishing freezes” list and
   one short footnote; variant B puts the compact gate strip first and the facts in a two-column grid. The
   builder-bar gate mirrors the page. The demo has one not-ready Question, so the blocked gate is the
   default; `?readiness=ready` shows the pass state and enables both Publish actions. The bar gate and
   both Publish actions stay in sync with field edits live (time limit, weights, examinee selection), so
   the bar can never show "Ready to publish" while a section is blocking.
8. **Reports column.** Added after Status: A · “29 of 46 reported” links to a rolled-up attemptee report
   list (one row per examinee who has a report — the recommended read); B · “29 reports” links to the
   shipped per-Question Session report lists. Draft/no-reports rows show “—”. No new stored field is
   invented: a report already exists per Attempt; the rolled-up list is a read-model gap (below).
9. **Single prompt session.** The scoring-progress view is removed — no stage list, no scoring timer, no
   progress bar, no intermediate “Submitted” screen. The shipped Conversation behaviour was read in
   `src/components/examinee/ConversationRunner.tsx`: on finish it closes the stream and
   `router.replace('/sessions/<id>')`; the report route owns the pending state (`ATTEMPT_STATUS_COPY.scoring`
   stamp) instead of the runner showing a scoring surface. `SubmitConversationCard` confirms the finish and
   calls `onFinished`, which is what triggers that redirect. The proposal mirrors this: the workspace is
   replaced by one calm hand-off state and the page opens the decided per-Assessment result
   (T-20261214-002). The shipped `ExamineeRunner` (single-turn) is the surface that shows scoring stages
   (`AGENT_STAGES` / `JUDGE_STAGES`, run and scoring timers, `measure-sweep`, then the inline
   `EvaluationResultView`) — that is exactly what this ticket removes. The shipped single-prompt session
   *also* differs from Conversation in that it renders the result inline with a “View report” link rather
   than navigating; the proposal follows Conversation and the per-Assessment result.
10. **Add question panel.** Add question opens a right-hand panel that slides in over a scrim beneath the
    review bar. It carries the real seeded question bank (19 titles/types/Functions), a keyword search,
    question-type chips with counts (All / Multiple choice / Single prompt / Conversation), a scrolling
    result list that marks not-ready questions and disables questions already in the Assessment, a live
    selected count and an Add button. Escape, Cancel, the close button or the scrim close it; focus returns
    to Add question. Panel width is the open A/B choice.

### Decisions taken without asking

- **Time limit lives on the Attempt policy page** (first block), not Details: it is a delivery constraint
  and the section already carries the other per-Session rules. Whether it should be its own page or move
  to Details is a one-line change.
- **Time limit is the Assessment ceiling**, with the per-Question limit still applying inside it; the
  precedence and storage questions are flagged below rather than decided.
- **Examinee removal is shown as an individual override** on top of Function inclusion. The stored model
  has `functionIds` + `examineeIds` only (add-on-top), so the negative override is the gap recorded
  below.
- **Department bulk actions resolve to individual employee choices in the mock** (the stored snapshot is
  an employee list); whether a Department is stored as a unit is part of the same gap.
- **A Function checkbox changes selection only; the directory keeps every employee listed.** Unchecking
  a Function leaves its rows and Department headers in the list (unchecked), so an individual from an
  excluded Function can still be added by name and a whole Department of it can be selected on top — the
  demo state relies on this (IT is excluded while `Keiko Duarte` is added by name). Search and the
  Function/Department filters are what hide rows and empty group headers; a Department header is shown
  exactly while that Department has visible rows.
- **Reports column A is recommended** (rolled-up attemptee report list) because the list row is about the
  Assessment, not about one Question; B is kept because it needs no new read model.
- **"Closed" removed** from the Assessments status filters (not a shipped status).
- **The builder preview screen was removed**, because preview only existed to show the removed report
  levels; the examinee result itself is T-20261214-002's screen.
- **Demo data**: the demo Assessment keeps T-R1-242's “Q2 prompting foundations”, its three Questions and
  its overall readiness (one Conversation not ready); Publishers/Examinees numbers are consistent demo
  values, not invented stored fields. The list numbers keep the shipped list's shape (Examinees,
  Questions, Started) and add the Reports count.
- **Scoring page styling**: T-R1-242's `.dimension-card` / `.weight-ruler` markup had no stylesheet
  anywhere (not in `captured.css`, not in the T-R1-242 file); proposal-local CSS now renders it in the
  product language. No behaviour changed.

### Backend-shaped gaps (not invented in the mock)

- **Assessment time limit** (point 4). The stored model has only per-Question
  `timeLimitSeconds`; `AssessmentRecord` / `AssessmentVersionSnapshot` have no Assessment-level limit. This
  proposal shows the field, the ceiling semantics and the Publish snapshot fact. Still to decide in a
  `docs/specs/` page: where it is stored, whether publishing freezes it, precedence when a Question limit
  is longer than the Assessment limit (cap vs refuse), whether the session still auto-submits at 0:00, and
  whether the existing `attemptPolicy` envelope is the right home or a new field/migration is needed.
- **Reports for all attemptees on the list** (point 8). One Session report per Attempt is already stored
  (`session-report` read model / `getSessionReport`), and `AssessmentSummary` already carries
  `startedCount`; there is no Assessment-level report count or attemptee report list. Variant A needs a
  read model / route that lists the delivered Assessment's attemptees with their per-Assessment result;
  variant B reuses the existing per-Question Session list route. Also to decide: does the number count
  examinees who have at least one report, or all reports, and does the list show a rolled-up result? No
  new stored report field is needed; an export is a separate decision.
- **Retiring Report granularity** (point 5). `reportGranularity` is stored on the Assessment, frozen in the
  published `AssessmentVersionSnapshot`, and read by the examinee report. Removing the builder surface
  leaves the field in the model and API; a one-page spec is needed for either dropping it (migration,
  historical snapshots, export/import files) or fixing it to the agreed single shared report. This proposal
  only removes the UI surface and every reference to it.
- **Individual remove on top of an included Function** (point 6). The stored Assessment is
  `functionIds` + `examineeIds` (whole Functions plus named examinees *added* on top). “Remove an individual
  from an included Function” needs an exclusion list (or per-employee override) in the model, API,
  publish snapshot and import/export file; Department bulk selection needs a rule for whether a Department
  is stored or resolved to employees at publish. The mock shows the interaction only.
- **Single prompt hand-off destination** (point 9). No storage change, but the shipped single-turn flow
  renders the result inline in the session and links to the per-Question Session report; Conversation
  redirects on finish. The proposal routes the Single prompt session to the per-Assessment result
  (T-20261214-002) and assumes it is the last unfinished Question. Still to decide: the result route for an
  Assessment finish, where the next-Question redirect goes when the Assessment is not finished, and the
  exact hand-off while judging is still pending (the result route owns the pending state today only for
  the per-Question report).
- **Attempt policy** is unchanged by this ticket; the time-limit field sits beside it.

### Kit-promotion candidates (kit was read-only this round)

Built proposal-locally because the kit has no such components; all are review-only and should not be
merged into product code from here:

- the examinee selection surface (grouped scrollable directory, Function/Department bulk controls,
  selection summary rail);
- the publish readiness gate + snapshot facts list;
- the right-hand question-picker drawer (type chips, search, add footer);
- the session hand-off state (status kicker, title, indeterminate rule, report action);
- the scoring dimension cards + weight ruler CSS (the markup existed in T-R1-242 with no stylesheet).

`reorder.css`/`reorder.js` are still owned by T-20261214-001; if that ticket changes them, copy the new
version rather than forking.

### Acceptance check — performed

- All three screens open by direct URL at 1440 with **no console or page errors** (Chromium via
  Playwright; every section, every variant group and every state was loaded).
- Every issuer point is visible or interactable: list styling + Reports column and its A/B switch; grip
  drag reorder by pointer **and** keyboard; time-limit field (and its blocker); no Report granularity
  section or product copy anywhere; Select examinees scroll/search/filter/select-all-by-Function and
  -Department/individual add-remove/counts/empty state in both variants (Department headers and their
  Select all / Remove all control are visible while the Department has visible rows — Finance 17 of 18 →
  Select all 18 → 18 of 18 → Remove all 18 → 0 of 18 — and hidden when search/filter leaves no rows in
  them); Publish gate blocked and ready, with the publish action in both layouts; Add question panel
  open/filter/search/add/close at both widths; Single prompt submit → hand-off → T-20261214-002 result
  navigation (and `?nav=0` to stay). The builder-bar Save/Publish hints appear only on a deliberate click
  of Save draft or a real Publish button (never on section navigation or typing), and the bar never reads
  "Ready to publish" while a gate blocker exists.
- **Live gate sync.** The bar gate text and every `button[data-publish-action]` (bar and Publish page)
  update in place through `syncBar()` on every edit that can change a blocker — the time-limit field,
  scoring weights (and Reset to defaults), Function/Department/individual examinee selection and Clear
  selection — without re-rendering the section, so focus and scroll stay put. Verified with
  `?readiness=ready`: clearing Session time limit → "Session time limit missing" + Publish disabled,
  restoring 20 → "Ready to publish" + enabled; Deliverable weight 10 → "Scoring totals 65%" + disabled,
  Reset to defaults → ready; Clear selection → "No Examinees selected" + disabled, re-including a
  Function or one individual or a Department Select all → ready; with `?readiness=blocked` the question
  blocker always remains and a second blocker is counted ("2 items need attention"). A Publish button
  re-enabled by `syncBar()` still fires its click handler.
- Variant and state controls switch without reload; `?chrome=0` hides only the review bar; no horizontal
  overflow at 1440.
- Write scope stayed inside `docs/review/tickets/T-20261214-003/` (`proposal/*` incl. the two copied
  reorder assets, `ticket.json`, `notes.md`). No kit, `src/**`, `docs/review/src/**`, `docs/review/rework/**`,
  other ticket, index or `docs/specs/**` writes; no git state changes; no review-server changes; no
  `review:build-tickets` (the Lead's single rebuild is pending).

### Open questions for the issuer

1. Reports column: A · rolled-up attemptee report list (recommended) or B · per-Question Session lists?
   And should the count be examinees with a report or all reports?
2. Select examinees: A · staged list + selection rail (recommended) or B · directory table? Is individual
   **removal** from an included Function in scope for the stored model (it needs an exclusion list)?
3. Publish: A · gate first (recommended) or B · facts first? Is the amount of snapshot detail right, or
   should the facts move into a disclosure?
4. Add-question panel width: A · 480 px (recommended) or B · 640 px? Should the panel also filter by
   Function, and should it allow adding a not-ready Question (currently allowed, which keeps the gate
   closed)?
5. Time limit: is the Attempt policy page the right home, and is “Assessment ceiling over the per-Question
   limit” the intended rule? Should the field replace per-Question limits instead?
6. Single prompt hand-off: is the per-Assessment result the destination even when Questions remain, or
   should a mid-Assessment finish go to the next Question (the ticket says the report)?
7. Report granularity retirement: drop the stored field (migration + historical snapshots + import/export)
   or fix it to the one agreed shared report? A `docs/specs/` page is recommended either way.
8. Should the Reports column eventually offer an export, and does the rolled-up attemptee list need its
   own screen in a later ticket?

## Implementation note (2026-12-16, #383)

Issue #383 settled open question 7: report granularity is retired, not migrated.

- The Assessment has one fixed report granularity. The builder no longer offers a Report granularity
  section, summary row, freeze item or copy; the Assessments list lede no longer mentions it.
- `reportGranularity` is no longer authored or required by the Assessment draft, API or import/export.
  An older payload that still carries it is tolerated and ignored (`parseDraftUpdate`), never parsed
  into the update.
- The historical `assessments.report_granularity` column and values inside old published snapshots
  remain in place and readable, but no report, preview or feedback path reads them; no data migration
  and no snapshot rewrite were needed.
- Shipped docs were updated: `CONTEXT.md`, `PRODUCT.md`, `docs/architecture-session-engine.md`,
  `docs/specs/employee-assessment-attempt-and-result.md` and `docs/testing.md`.
- Covered by `test:assessments` (draft round-trip, publish freeze, historical snapshot read inert),
  `test:authoring-draft` (older payload tolerated), the report/preview suites and the e2e Assessments
  builder spec (the Report granularity tab is absent).
- The proposal mock remains the design record; this note records the shipped state only.
