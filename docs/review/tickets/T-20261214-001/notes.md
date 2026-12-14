# T-20261214-001 — Question configuration — page cleanup and the app-wide drag-to-reorder interaction

Rework the three Question configuration views (Multiple choice, Single prompt, Conversation) and the app-wide drag-to-reorder interaction. Copy and actions: (1) remove the Conversation lede sentence 'Author the problem statement, the materials, the agent and the optional system prompt here.'; (2) remove the left Index header 'On this page' and its 'N of M' counter; (3) remove 'Deliverable / Prompting weights and the Attempt policy are set on the Assessment.' from the Scoring view; (4) remove the Configuration plate ('Configuration' plus 'Export this Question's saved configuration file from the page-head download icon. Importing a configuration file now starts a new Question on the New question page. Archive or delete this Question here.') and move Archive / delete to the page-head actions beside Export / Reports / Open examinee view, or into the right-hand Validation rail — show both placements as switchable variants for the issuer to choose; (5) remove the Index footer 'One section at a time. Save & validate lives in Validation.' Reordering: (6) remove the up/down arrow buttons from every row that can be dragged (Materials items, rubric fields, Reference conversation turns, Assessment-builder Questions); (7) make a drag start only from a visible grab handle, never from a click anywhere in the row or card; (8) animate the reorder so the other rows move to their new places (FLIP), with a lifted drag ghost and/or placeholder slot — a smooth, professional 1440 desktop interaction. Apply the same interaction to every drag-to-reorder surface in the app; the Conversation session material tab strip already implements pointer drag with FLIP and is the reference pattern, and the Reference conversation (arrows only today) gains the same drag interaction. Keep: the three-column workbench, the Index as the left navigator, the Validation rail, export/download, archive/delete behaviour and its confirmation, the authored Materials / rubric / agent / reference content, and every existing save and validation semantic. Out of scope: backend changes; the review kit and the source tree are read-only.

## Working agreement (2026-12-14)

Owner: the **config-page agent** (one agent, this ticket directory is its exclusive write scope). The
issuer launched it from
[`../../handoffs/2026-12-14-parallel-workstreams.md`](../../handoffs/2026-12-14-parallel-workstreams.md),
which also carries the parallel-safe overrides for this round (no `review:build-tickets`, review kit
read-only, `src/**` read-only, no ticket-status changes). Two other tickets are being worked in the
same checkout (T-20261211-001/002 dashboards, T-20261214-002 examinee report); neither touches this
ticket's nodes.

Registration expected on delivery: one config-workbench proposal with `?config=mcq|single|conversation`
plus an Assessment-builder screen, mapped to `admin-config-mcq`, `admin-config-single`,
`admin-config-conversation` and `assessment-builder` in `proposal.screens`.

Two variant groups are open for the issuer: Archive / delete placement (page-head actions vs the
Validation rail) and the reorder motion (2–3 real variants). The keyboard-reorder fallback after the
arrows are removed and `prefers-reduced-motion` behaviour must be stated in this file.

`assessment-builder` is in this ticket because the app-wide reorder interaction changes that page too.
Its proposal screen supersedes the implemented T-R1-242 capture for that node once this ticket is
confirmed (same page and layout; only the reorder affordance and motion change).

## Proposal (2026-12-14)

**Files written** (all inside this ticket directory):
- `proposal/config-workbench.html` — the three Question config views in one shell. Query: `?config=conversation|single|mcq` (default conversation), `?archive=A|B`, `?motion=A|B|C`; the review bar switches all three groups live. Composed from the shipped captured pages (`captured.css`), `kit.css`/`kit.js`, and the kit snippets; no iframe CSS or body zoom, designed at 1440 in a normal tab.
- `proposal/assessment-builder.html` — the Assessment-builder Questions list with the same grip-only drag + FLIP interaction. Base is the T-R1-242 builder shell (the screen of record for this node, layout unchanged); only the reorder affordance/motion and its small review note are new.
- `proposal/reorder.js`, `proposal/reorder.css` — the shared, dependency-free reorder engine and the grip/ghost/placeholder/motion styles. Proposal-local for now; **kit-promotion candidate** (the kit has no reorder component — see below).

**Open directly** (the ticket-detail page may lag until the Lead rebuilds the generated indexes — expected):
- `http://127.0.0.1:4175/docs/review/tickets/T-20261214-001/proposal/config-workbench.html`
- `…/proposal/config-workbench.html?config=single` · `?config=mcq`
- `…/proposal/config-workbench.html?archive=B` · `?motion=B` (or `C`)
- `…/proposal/assessment-builder.html#questions`

### Copy / action changes
1. **Conversation lede** — removed the trailing sentence "Author the problem statement, the materials, the agent and the optional system prompt here."; the assessment summary before it is kept.
2. **Left-hand Index, all three views** — removed "On this page" and the "N of M" counter from the head, and the footer "One section at a time. Save & validate lives in Validation." The grouped section navigation is kept and still switches the section panels.
3. **Scoring view** — removed "Deliverable / Prompting weights and the Attempt policy are set on the Assessment." from the Rubric fields view on Conversation and Single prompt (Multiple choice's Scoring group is Answer options and carries no weights line).
4. **Configuration plate, all three** — removed entire: the "Configuration" heading, the export/import/archive paragraph and its Archive / delete button. Export stays on the page-head download icon; Reports and Open examinee view are kept. Archive / delete now has **two switchable placements** (below). Its behaviour and the confirmation dialog are the shipped Lifecycle dialog ("Archive question" / "Delete permanently"; delete keeps the shipped double `window.confirm` — the proposal mocks the confirmation, it does not change it).
5. **Reorder arrows** — the up/down arrow buttons are gone from every draggable row: config Materials items, Deliverable rubric fields and Reference conversation turns; the Assessment-builder Questions keep no arrows. Locked Conversation Prompting-rubric rows stay non-draggable and keep no arrows (they show a quiet "Locked" marker).

### Reorder interaction (the app-wide decision)
One engine, identical on all four surfaces: config Materials items, rubric fields, Reference conversation turns, and Assessment-builder Questions.
- **A drag starts only from the grip.** The row/card itself is no longer `draggable`; clicking it still focuses its text field and its edit/expand/remove actions still work. The grip is a real `<button>`, focusable, with a title/aria-label and a hover/focus treatment (hairline box + ink) so it is obvious.
- **FLIP motion:** first rects are measured, the row is moved in the DOM, every row that shifted is inverted and played to identity at **170 ms** (`cubic-bezier(.2,0,.2,1)`), with a lifted drag ghost and/or a landing slot depending on the motion variant. The move is immediate, not a drop animation.
- **Keyboard fallback:** focus a grip and press **Alt / Ctrl / Cmd + ArrowUp / ArrowDown** to move the row one slot (Home / End jump to the ends). Focus stays on the grip and each move is announced through an `aria-live` status. This mirrors the session material tab strip's Alt+Arrow pattern and is stated in the grip tooltip and the product notes. *Decision:* accept Alt, Ctrl and Cmd (the brief did not settle the chord); no separate "move up/down" menu item — the grip plus shortcut is the path.
- **prefers-reduced-motion:** the FLIP and ghost transitions are skipped entirely (duration 0) and the drag/keyboard reorder still fully works. Verified in a reduced-motion browser context (0 running animations during a drag, reorder still applies).
- **Renumbering after a reorder:** Materials keeps `01/02/03` and the row aria-labels; Reference turns renumber "Turn N input" labels/ids; Assessment-builder renumbers its rows. Order changes are authoring state only — Save / Save & validate semantics are untouched (and not mocked here).
- Patterns consulted: the production Conversation material tab strip (`src/components/examinee/MaterialViewer.tsx`, `src/lib/material-workspace.ts` — fixed ghost, landing slot, FLIP on the other tabs) and public FLIP / pointer-drag guidance (Paul Lewis' FLIP, dnd-kit's keyboard sensor conventions). No new dependency was added.

### Variants
| Group | Options | Chosen |
| --- | --- | --- |
| Archive / delete placement | **A · Page head, directly below Open examinee view** — quiet signal button under the action row · **B · Validation rail** — compact "Lifecycle" row inside the Validation plate | **A** (2026-12-14) |
| Reorder motion | **A · Lift + FLIP placeholder** — dashed landing slot left behind, lifted shadowed card follows the pointer · **B · Ghost follows pointer + FLIP** — translucent ghost with an orange edge, the row dims and rows FLIP · **C · Minimal FLIP only** — no ghost; the row dims and everything else FLIPs | **B** (2026-12-14) |

### What to look at
- **Conversation** (default): Rubric fields — the metadata rows should read `Scoring rule Full at target │ Target 4 │ Weight 1` with hairline separators and no bold. Materials panel (Question design) — drag item 1 by its grip to the end and watch the other cards FLIP (motion B = ghost follows the pointer); try a drag from the title field (nothing happens) and keyboard-reorder a grip. Then Rubric fields — Deliverable and Prompting rows drag, Prompting is locked (no grips/arrows), and **Token Efficiency** now shows Target token usage with the formula tooltip plus the read-only Session token limit. Reference conversation turns drag and each row has its delete icon in the top-right corner.
- **Single prompt**: Archive / delete directly below Open examinee view; Rubric fields — no weights line, Deliverable and Prompting rows drag from the grip, Token Efficiency shows 5,000 against the 5,000 limit; **Reference prompt** now shows one authored prompt (the one Validation inserts and the judge scores) instead of the captured Test Cases — check the copy and that there is exactly one field.
- **Multiple choice**: the two-section Index with no head/footer, page-head Archive, no Configuration plate; **Question design now carries the Materials plate** (examinee-only: no agent channel), and **Answer options** has the fixed head row, no explainer line, and grip-drag rows that re-letter A/B/C/D on drop (the correct option keeps its Correct mark).
- **Assessment builder** (`#questions`): drag a Question by its grip; keyboard path; the other builder sections still render and work.
- Check the (i) tooltips on **Agent configuration → Temperature** ("0 = deterministic, 2 = creative · Default 0.3") and on the **Guardrails** thresholds ("0 = lenient, 1 = strict · Default 0.7") — neither helper line is visible until hover/focus. Then switch **A/B** archive placement and **B/A/C** motion in the review bar (or by query) and repeat a drag.

### Round 2 feedback folded in (2026-12-14)
1. **Token Efficiency group restored to the shipped design.** The earlier "Token Efficiency is measured, not authored" plate is replaced by the real authoring group from `src/components/config/scoring/TokenEfficiencyPanel.tsx` + `scoring-copy.ts`: the note "Token Efficiency has no rubric fields: it compares the tokens the agent spends with the target below", an editable **Target token usage** field, a read-only **Session token limit** ("set on the Agent tab"), and the shipped validation hint. The formula lives in the shipped `FieldInfo` (i) tooltip next to the field title: *score = target token usage ÷ tokens used, held within (0, 1] — full marks at or below the target, falling in proportion above it, with no threshold and no floor*. Values follow the current captured harness: Conversation 100,000 (limit 100,000), Single prompt 5,000 (limit 5,000) — the seeded questions record no explicit goal, so `src/lib/session-limits.ts` resolves the target to the Session limit; the field is editable and the two-number save rule is unchanged.
2. **No full-caps labels.** The shipped stylesheet uppercases several config labels by CSS (the HTML is sentence case). Overridden in the proposal: rubric "Criteria" / "Question-specific guidance", the "Locked" marker, the Index group labels and the page-kicker type chip now read sentence case. No copy changed — only the transform.
3. **Reference conversation rows cleaned up.** The delete action is now an icon in the **top-right corner of each row** (absolutely placed), the grip sits at the left, and the turn body is a single column — the old trailing action column and its empty gutter are gone.
4. **Archive / delete directly below Open examinee view.** Variant A is now the page-head stack: Export / Reports / Open examinee view on one line, Archive / delete right-aligned immediately underneath them. Variant B (Validation rail) stays switchable.
5. **Threshold default hidden in the info tooltip.** "0 = lenient, 1 = strict · Default 0.7" is no longer a visible hint under the field; it is the shipped `FieldInfo` (i) tooltip next to "Confidence threshold" on both guardrails (Prompt injection and Relevance check) in Conversation and Single prompt. The visible line and the input's `aria-describedby` to it are removed; the tooltip is the description.
6. **Reorder motion B chosen.** The ghost-follows-pointer + FLIP variant is the default on both screens (review bar defaults to B and the engine falls back to B); A and C remain switchable for comparison.

### Round 3 feedback folded in (2026-12-14)
1. **Revised page ledes (one lens, all three views).** Conversation now reads exactly: *"The examinee works with an AI agent in chat to perform a task, then submits a final deliverable. The AI assessor scores the deliverable, the prompting across the turns and token efficiency."* Single prompt and Multiple choice are rewritten in the same third-person, subject-first lens:
   - Single prompt: *"The examinee writes a single prompt, the agent runs it and returns the output. The AI assessor scores the output, the prompt's quality and token efficiency."*
   - Multiple choice: *"The examinee picks from a fixed set of options and the answer key decides the score. There is no agent and no AI assessor."*
   - **Round 7:** both were trimmed to the Conversation description's length and lens — one process sentence plus one scoring sentence, no extra clauses (guardrails/materials/weights/Insert detail was too detailed). Final lengths: Conversation 32 words / 2 sentences, Single prompt 26 / 2, Multiple choice 24 / 2.
2. **MCQ Materials restored (src #265).** The review capture (`docs/review/src/pages/admin-config-mcq.html`, source commit `0ea6e91`) predates commit `e586134` "feat(config): Multiple Choice Materials … (#265)"; `src/components/config/QuestionTab.tsx` now renders `MaterialsEditor` on the Question design section of **every** Question Type, with `examineeOnly` for Multiple choice. The proposal adds that plate with the examinee-only copy: subtitle "Supporting materials the examinee can read while answering. This Question type has no agent, so materials are shown to the examinee only", the empty state "No materials yet. Add a file or upload one; the examinee can read it while answering.", and the Add file / Upload file head actions. The captured MCQ question has zero materials, so the plate shows its empty state. *It was not removed deliberately — the captured snapshot simply predates the feature.* An audit of `git log 0ea6e91..HEAD` over the config sources found **no other config feature drift**: MCQ Materials (#265) is the only commit after the capture, and every other removal in this proposal is one the ticket asked for (Configuration plate, arrows, Index head/counter/footer, Scoring weights line, Conversation lede sentence).
   - Side finding for implementation: `src/lib/question-config.ts` `configLedeFor("multiple_choice")` still says "There is no agent, no materials…", which #265 made false. The proposal's revised MCQ lede is the corrected copy.
3. **MCQ Answer options head fixed.** The "single-select" stamp and the "+ Add option" button were jammed on one baseline line (the capture's `<div class="shrink-0">` wrapper has no row layout). The head is now a `flex flex-wrap items-center gap-2` row — no overlap.
4. **Remove the multi-select explainer.** The section subtitle "Tick every correct option. One tick = single-select; two or more = multi-select with negative marking." is removed.
5. **MCQ options drag-to-reorder.** Each option row now has the same grip as the other surfaces (`data-reorder-item`, grip-only drag, FLIP, reduced-motion, keyboard Alt/Ctrl/Cmd + arrows). Options auto-letter on drop: A/B/C…, textarea id/placeholder, `Option X text` label, "Mark option X correct" aria-label and the remove aria-label all re-letter; the correct flag travels with its option text, and the hairline between rows is normalised after a reorder. This is a new (fifth) reorder surface; the other four are unchanged.

### Round 4 feedback folded in (2026-12-14)
**Single prompt · Reference Prompt is one reference prompt, not a case list.** The captured design ("Test cases and Reference Answers", 2 cases with Label, Test Case id, Input material, Reference Answer and a live-run radio) is replaced by one plate — **Reference prompt** — holding the single prompt Validation inserts and replays; the judge scores the agent response against this Question's rubric. There is no case list, no Add/Remove, no count stamp, no live-run radio and no Test Case id. The one textarea is prefilled with the captured first case's reference prompt text (the authored copy is kept); the index label is sentence-cased to "Reference prompt". The review annotation on the plate states the retired case model.
- **Contract gap (needs a spec before implementation):** the configuration contract currently stores `testCases: ConfigurationTestCase[]` (`label`, `id`, `input`, `referenceAnswer`, `isLiveCase`) and Validation reports are per Test Case. Moving to one reference prompt changes the configuration-file schema and the validation-report shape, so it needs a one-page spec under `docs/specs/` before the src change — out of this UIUX proposal's write scope.
- **Open question:** the retired Test Cases each carried an **Input material**; the one-reference-prompt design has no such field, so the replay input would have to come from the Question's Materials plate (empty for this captured Single prompt question). Confirm whether the reference prompt should be validated against the Question Materials, and whether any case data must be migrated into Materials.

### Round 5 feedback folded in (2026-12-14)
**Agent configuration · Temperature default hid in the info tooltip.** The visible helper line "0 = deterministic, 2 = creative · Default 0.3" is removed from under the Temperature field on Conversation and Single prompt; it now lives in the shipped `FieldInfo` (i) button next to the "Temperature" label, shown on hover/focus. The input's `aria-describedby` to the removed line is cleaned up; the tooltip is the description. This uses the same transform as the guardrail threshold defaults, so the two shipped default-value lines now share one pattern.

### Round 6 feedback folded in (2026-12-14)
**Rubric-field metadata separators and weight.** In the Deliverable and Prompting rubric rows, the metadata line now reads `Scoring rule Full at target │ Target 3 │ Weight 2` — the centre dot is gone and the three groups are separated by **two small vertical hairlines** (one hairline per group boundary). No metadata text is bold any more: the rule value, the Target value and the Weight value are normal weight (`font-weight: 400`), with the "Scoring rule" / "Target" / "Weight" labels staying quiet/faint. Rows with only two groups (the editable Prompting rows: `Scoring rule Yes / No │ Weight 1`) get one hairline. Implemented proposal-locally with `.rubric-meta-block` / `.rubric-meta-item` (hairline via `border-left`), applied to the Scoring (Rubric fields) panels of Conversation and Single prompt — no copy changed, and the locked Conversation Prompting rows still show no metadata at all.

### Round 8 feedback folded in (2026-12-14)
**Questions are Function-free — the Function labels are gone.** The captured config breadcrumbs read "Question log / Business" and "Question log / IT", but Questions no longer carry a Function; every Question is treated equally and the only categorical difference is its Question type. In the proposal:
- The config breadcrumb (Conversation, Single prompt, Multiple choice) is now just **Question log** (the Function segment and its separator are removed; the Question type already sits in the page kicker).
- The Assessment-builder Questions rows no longer print a Function next to the type (they read e.g. "Conversation · Needs revalidation — the configured material changed", not "Conversation · Business · …"); the new-Question placeholder dropped its Function too.
- **Kept deliberately:** the Assessment-builder's Examinee **Function** filter/table — Functions still group *people* for delivery; the change is only about Questions.
- Implementation note: the current src route still renders `questionDeliveryFunctionLabel(...)` in the config breadcrumb (`src/app/admin/questions/[key]/config/page.tsx`) and the builder question rows carry a function; removing those is part of implementing this ticket.

### Decisions taken without asking
- Issuer picked **motion B** (ghost follows pointer + FLIP) and **archive placement A** (page head, directly below Open examinee view) on 2026-12-14; both are the defaults now, and A/C motion and archive B remain switchable for comparison without any other change.
- Grip is a button with tooltip + aria-label; keyboard chord accepts Alt/Ctrl/Cmd and Home/End (brief did not settle it; documented here).
- Variant B's rail home is a compact row inside the existing Validation plate, not a new plate — that keeps the removed Configuration copy from creeping back.
- The config proposal composes all three captured views into one document with per-view namespaced ids (no duplicate ids, one URL per node) so every section, not just the changed ones, is the shipped truth.
- Single prompt's Prompting rubric rows are not rendered by the static capture; the proposal shows four editable prompt rows using the current fixed-five labels to prove that non-locked rows drag. Mock content — only the affordance is under review.

### Open questions / gaps
- **Single prompt Prompting group:** confirm it stays author-editable (the code says only Conversation's `prompt` dimension is locked; the capture does not include this group's rows).
- **Screen-reader menu:** the keyboard shortcut + live announcement is the fallback. A "Move up / Move down" item in a grip menu would be the belt-and-braces version if the issuer wants it.
- **Kit promotion:** promote `reorder.js` + `reorder.css` to the review kit as a `snippets/reorder-list.html` component (`kit-reorder` styles/JS) so future proposals reuse it instead of copying it per ticket. Today it is proposal-local, per the parallel-safety override (kit is read-only this round).
- The captured source pages carry dangling `aria-controls` on collapsed rubric-editor buttons (`rubric-field-N`, `text-material-form`) because the static capture does not render the editors; inherited from shipped truth, not introduced here.
- **Source capture is stale vs `src/`:** the config snapshot predates MCQ Materials (#265, commit `e586134`). When this ticket is implemented the source tree should be recaptured so the MCQ Materials plate appears in the source snapshot too; the src MCQ lede copy ("no materials") also needs correcting.
- MCQ Materials drag is not demonstrated because the captured Multiple choice question has zero materials; the plate is shown in its examinee-only empty state (the same reorder engine is wired for material lists there, so seeded materials will drag).
- **Breadcrumb second segment:** the proposal keeps only "Question log" as the parent now that Functions are gone. If the issuer wants a second crumb it would have to be the Question type or title; the type is already in the kicker, so the proposal leaves it out.
- **Single prompt reference-prompt model:** confirm the one-reference-prompt surface (dropping Label / Test Case id / live-run case / per-case Input material) and where the replay input comes from (Question Materials vs a retained input field). Configuration-file/validation-report implications need the `docs/specs/` one-pager noted in round 4 before implementation.
- T-R1-242's builder-of-record screens never showed up/down arrows (the shipped `src/` builder does, with whole-row HTML5 drag). The screen keeps the settled T-R1-242 layout, adds grip-only drag + FLIP, and states the change in a review annotation; the shipped builder gets the same change at implementation.

### Acceptance check (verified at 1440, direct URLs, no console errors)
- Conversation / Single prompt / Multiple choice: Index has no "On this page", no "N of M", no footer line; page head shows Archive / delete in the selected placement; no Configuration plate anywhere; Scoring (Rubric fields) has no weights line on Single prompt and Conversation; the Conversation lede sentence is gone.
- Arrows are absent on every listed surface; a pointer drag cannot start outside the grip (verified by dragging from a row body); rows animate to their new positions (FLIP animations running mid-drag); Reference conversation turns drag; Assessment-builder Questions drag; locked rubric rows have no grip and do not drag.
- Round 2: Token Efficiency shows Target token usage + Session token limit + formula tooltip (hover/focus reveals it); no full-caps config labels (computed `text-transform: none`); Reference conversation delete icons sit in each row's top-right corner; Archive / delete is immediately below Open examinee view in the page head (right edges aligned) and variant B still puts it in the rail; the "0 = lenient…" line is only in the guardrail tooltips; reorder motion defaults to B on both screens and still FLIPs, keyboard-reorders and survives reduced motion.
- Round 3: the three ledes match the requested wording/lens; MCQ Question design has the examinee-only Materials plate (`Add file` / `Upload file`, examinee-only empty copy); the MCQ Answer options head shows "single-select" and "+ Add option" side by side with no overlap; the "Tick every correct option…" line is gone; MCQ option rows have grips, drag with FLIP/ghost (motion B), re-letter A–D on drop and at keyboard moves, the correct option keeps its mark, row hairlines stay correct, drag cannot start from the option textarea, and reduced motion still reorders with no animation. Regression: Materials, rubric rows and Reference turns still drag; Token Efficiency, caps, Reference delete corner and archive placement unchanged; no console errors, no duplicate ids, no overflow.
- Round 4: Single prompt's Reference prompt section has exactly one Reference prompt field (one textarea, prefilled with the retained authored prompt), no Test cases heading, no Add/Remove, no Label / Test Case id / live-run controls and no count; the index label reads "Reference prompt"; the label/textarea association is intact, there are no duplicate ids and no console errors, and every other section/view is unchanged.
- Round 5: the Temperature default line is not visible in Agent configuration; the Temperature label carries the shipped (i) button and hover/focus reveals "0 = deterministic, 2 = creative · Default 0.3" on both Conversation and Single prompt, with no dangling `aria-describedby`, no duplicate ids, no console errors; guardrail threshold tooltips, Token Efficiency formula tooltip and every other unchanged section still render.
- Round 6: Deliverable metadata groups render as `Scoring rule … │ Target N │ Weight N` with exactly two 1px hairline separators (one between each pair), no `·` separator and no bold (`font-weight: 400` on the rule, Target and Weight values); rows without a target show one separator; nothing else moved, no duplicate ids, no overflow, no console errors.
- Round 7: the three page ledes use the same two-sentence lens and a similar length (Conversation 32 words, Single prompt 26, Multiple choice 24); the Single prompt and MCQ descriptions no longer carry the extra materials/guardrails/weights/Insert/no-agent clauses; no other content changed.
- Round 8: every config breadcrumb reads only "Question log" (no Business/IT segment); no Question row anywhere in the proposal prints a Question Function; the Assessment-builder examinee Function filter is unchanged (people still have Functions); no other content changed, no duplicate ids/overflow/console errors.
- Write scope: only `docs/review/tickets/T-20261214-001/` was written.

## Implementation (2026-12-14)

Ticket confirmed on the issuer's behalf (`confirmedAt` 2026-12-14T09:47:19Z) with the chosen variants
**Archive / delete placement A** (page head, directly below Open examinee view) and **reorder motion
B** (ghost follows pointer + FLIP). Implemented in `src/` in the same change; the source tree was
recaptured from the shipped app; the ticket is marked implemented.

### What shipped (`src/`)

- **Page cleanup** — Conversation lede sentence removed; Index head ("On this page" / "N of M") and
  footer gone on all three Question types; Scoring weights line removed; the Configuration plate and
  its copy removed; `Archive / delete` now sits directly below Export / Reports / Open examinee view
  in the page head (`LifecycleAction` + the unchanged Lifecycle dialog, both delete confirmations
  kept); revised one-lens page ledes for all three types (`configLedeFor`); Function segment removed
  from the config breadcrumb (it reads **Question log** only); no full-caps labels on the workbench
  (Index group labels, type chip, locked-rubric labels are sentence case).
- **Field info** — Temperature and both guardrail confidence thresholds show their default/range
  helper in the shipped (i) tooltip (`src/components/config/FieldInfo.tsx`); the visible helper lines
  and their `aria-describedby` wiring are gone. Token Efficiency already shipped the FieldInfo
  formula tooltip; its Target token usage / Session token limit group is unchanged and matches the
  restored design.
- **Rubric rows** — metadata renders as `Scoring rule … │ Target N │ Weight N` with hairline
  separators and normal-weight values; up/down arrows are gone from every draggable row.
- **MCQ** — the Answer options head is a wrapping flex row (stamp + Add option no longer jam); the
  multi-select explainer line is removed; option rows carry the shared grip and re-letter A/B/C/D on
  drop (the correct flag travels with its text).
- **Drag-to-reorder (app-wide)** — one shared, dependency-free engine in
  `src/components/reorder/useReorder.ts` + `ReorderGrip.tsx`: a drag starts **only** from the
  visible grip (row bodies still focus/edit); FLIP at 170 ms (`cubic-bezier(.2,0,.2,1)`) with a
  lifted ghost following the pointer and the dragged row dimmed; keyboard fallback **Alt / Ctrl /
  Cmd + Arrow** (Home / End to the ends) with focus kept on the grip and a polite `aria-live`
  announcement; `prefers-reduced-motion` skips the FLIP/ghost motion while the reorder still works.
  Wired to all five surfaces: config Materials, rubric fields, Reference conversation turns (delete
  icon now in each row's top-right corner), MCQ Answer options (auto-reletter) and Assessment-builder
  Questions. Locked Conversation Prompting rows keep no grip and no arrows. Order changes are
  authoring state only; Save / Save & validate semantics are untouched.
- **One Reference prompt** (issuer chose "implement it now") — implemented end to end and recorded in
  [`docs/specs/reference-prompt-model.md`](../../../specs/reference-prompt-model.md) and
  [ADR-0064](../../../adr/0064-one-reference-prompt.md). The configuration document gains a canonical
  `referencePrompt`; the contract derives the one internal replay case (`reference-prompt`) from it
  and uses the Question's Materials as the replay input, so Validation, the judge payload and the
  stored per-case report shape keep working. Legacy documents without `referencePrompt` keep their
  Test Cases untouched and show their live/first Reference Answer in the editor; the first re-save
  writes `referencePrompt` and collapses the list to the single derived case (one new configuration
  version). The exported file contract stays `pfe-question-config/1` (optional `referencePrompt`
  string, older files import unchanged). UI: one Reference prompt plate with one textarea and the
  approved copy, no case list, count, Test Case id, per-case input material or live-run radio; the
  Index label is sentence case **Reference prompt**. Replay log's third edit link targets it.
- **Files** — `src/components/reorder/*` (new); `src/components/config/FieldInfo.tsx`,
  `src/components/config/LifecycleAction.tsx` (new); `ConfigEditor`, `MaterialsEditor`, `AgentTab`,
  `QuestionTab`, `ReferenceTab`, `RubricFieldEditor`, `ScoringTabPanel`, `AnswerOptionsSection`,
  `RubricSection`, `imported-configuration`, `useConfigurationDraft`, `scoring/types`;
  `src/components/assessments/AssessmentBuilder.tsx`; `src/app/admin/questions/[key]/config/page.tsx`;
  `src/lib/question-config.ts`, `question-configuration.ts`, `question-config-file.ts`, `types.ts`;
  `src/app/globals.css` (reorder grip/ghost/lifted, rubric metadata, config head actions,
  sentence-case overrides); docs (`specs`, ADR-0064, CONTEXT/PRODUCT/DESIGN, ADR-0063 status note);
  `scripts/test-configuration.ts` (reference-prompt contract test) and `scripts/test-scoring-editor.ts`
  (updated labels/targets).

### Verification performed

- `npx tsc --noEmit` clean; eslint clean on every changed file; `npm run build` succeeds.
- Fast suite and the configuration suite (including the new one-Reference-prompt contract test) pass;
  docs/status/ticket gates pass apart from a parallel ticket's note (T-004) outside this scope.
- Browser check at 1440 on the shipped app: Index has no head/counter/footer; no Configuration
  plate; Archive / delete sits below the page-head action row and opens the Lifecycle dialog;
  rubric metadata hairlines/normal weight; Temperature and guardrail defaults only in the (i)
  tooltips; Reference prompt plate has one textarea and no case list; MCQ options drag from the grip
  and re-letter A/B/C/D with the correct flag travelling; keyboard reorder moves rows and keeps
  focus; pointer drag shows the ghost and runs FLIP animations on the other rows. (Source tree
  recapture from the same app shows the shipped state.)
- No element is scaled down vs the ticket: the config surfaces use the shipped captured stylesheet
  classes at the 1440 desktop layout (no zoom, no `transform: scale`, no iframe CSS); the source
  capture reproduces the shipped app at the same viewport.

### Remaining gaps / follow-ups

- **T-003 supersedes the Assessment-builder screen** once confirmed (the builder's Index/head/publish
  redesign is T-003's scope); this ticket only changed the builder's reorder affordance and removed
  its arrows, which T-003 builds on.
- **Reference-prompt migration choice** (implemented as specified): a legacy multi-case Question
  collapses to its live/first Reference Answer on first re-save; Validation keeps the per-case report
  wrapper containing one case; the replay input is the Question Materials. Whether to drop the
  per-case wrapper from the report/file later is a follow-up.
- **Kit promotion** — the reorder engine is proposal-reusable but was not promoted into the review
  kit this round; `snippets/reorder-list.html` remains a candidate.
- **Source tree** was recaptured from the new build, so the config snapshots now show the shipped
  cleanup/reorder and the MCQ Materials plate; old T-R1-242/T-R1-273 ticket screens stay historical.
