# T-R1-273 — The one Insert control for Materials and question variables

Round-1 review #273, reproposed from the review kit as **one interactive page** instead of the
frozen static sections. Imported as a **consideration** ticket: it does not enter the rework space
until confirmed.

Proposal: [`proposal/material-picker.html`](proposal/material-picker.html) — registered as the
`question-config-conversation` screen with `?config=conversation`.

Covers GitHub **#274 Implement the Material picker for template insertion**.

## Round 3 scope change (2026-12-11, issuer review)

Three fixes from the issuer's comments on the round-2 proposal:

1. **Save and Save & validate moved out of the full-width bar and into the Validation panel.**
   The bar between the page head and the shell is gone. The two page actions now sit at the top of
   the right-hand Validation panel, which is sticky, so they stay in view while a long section
   scrolls. The bar's config utilities moved to the foot of the Index panel: *Import config* /
   *Export config* / *Archive / delete*. The Validation panel is the natural home: *Save & validate*
   is the action that runs the replay, so it replaces the separate *Run validation* button rather
   than sitting beside it.
2. **The duplicated Index heading is removed.** The *Question config / Prioritisation of engineering
   fixes supported by evidence / Conversation · Ready* block at the top of the left panel repeated
   the page head; it is deleted, so the question title appears once, in the page head. The panel is
   now a pure index (grouped section names only).
3. **The Index is two-level and more granular.** Under each page section sit its own sections, and
   one entry opens exactly one section (no more long tab pages that stack three plates):
   - **Question** — Question design · Guardrails · Attempt policy
   - **Scoring** — Scoring dimensions · Rubric fields · Answer options (Multiple choice)
   - **Agent** — Agent configuration · Limits
   - **Reference** — Reference conversation (Conversation) · Reference Prompt (Single prompt)
4. **One rule under the page head.** A section now opens directly under the page's orange rule, so
   the plate's own black opening rule is dropped on those surfaces — there is no second black line
   immediately under the orange line.
5. **Answer options is Multiple choice only.** Conversation and Single prompt have no Answer
   options section: no Index row, no panel and no deep link. The row is hidden in the initial
   markup as well as by the per-config filter, so it cannot appear before the config script runs
   (or on a page where scripting is unavailable).

The Validation panel also becomes config-aware: replay configs show the last certificate, while
Multiple choice says `Ready — deterministic answer key` and hides the certificate, because
answer-key questions do not run a replay pipeline.

## Round 2 scope change (2026-12-11)

1. **The invented `Partial credit` option is removed.** It was never a product scoring rule. The
   canonical list in `src/lib/scoring-rules.ts` is **Yes / No**, **Full at target** and **Zero at
   target** (`Count at most` is retired and replay-only). Partial credit is produced by the counted
   rules in proportion to the value — "Full at target 4" scores 3 of 4 as 75 — never by an invented
   fractional judgement (ADR-0036: *partial credit is expressed as counts or multiple thresholds,
   never as an invented 0.5*; the Conversation rubric rule says *the judge never invents 0.5*). The
   Scoring rule select now offers only the canonical three, with a helper line naming the counted
   rule as the source of partial credit.
2. **The Question configuration page now belongs to this ticket, including its navigation.** The
   issuer adopted the vertical left panel from T-R1-242 (Safe · The Index) here. T-R1-242's scope is
   reduced to the Assessments list, the builder and the panel design itself; the config page and its
   navigation are owned here.

## Refined scope (what this ticket now decides)

1. **One Insert control**, above the field it belongs to, replacing the shipped permanent chip row
   (`TemplateVariableChips` in `src/components/config/`). No chip row survives anywhere.
2. **The same control on all four token-bearing fields**, in the three shipped config views:

   | Config view | Section | Field | In this proposal |
   | --- | --- | --- | --- |
   | Conversation | Question → Guardrails | *What counts as task-relevant for this question?* | `data-t273-field="relevance"` |
   | Conversation + Single prompt | Scoring → Rubric fields | **Assessment criteria** | `data-t273-field="criteria"` |
   | Conversation + Single prompt | Scoring → Rubric fields | **Question-specific guidance** | `data-t273-field="guidance"` |
   | Conversation | Agent → Agent configuration | **System prompt** | `data-t273-field="system-prompt"` |

   The shipped Single prompt view has no Guardrails scope and no system prompt, so those two panels
   carry no control there and say so on the page.
3. **The interaction is live, in one page.** Insert opens a floating picker; a row click inserts
   `{{Material title}}` or `{{questionContext}}` / `{{materials}}` at the caret of that field, closes
   the picker, returns focus and leaves the caret after the token; outside click and **Esc** close
   it; opening a second picker closes the first. The config switcher and the Index both work without
   a reload.
4. **The hover preview is capped and scrolls.** `.kit-preview-body` gets `max-height: 232px;
   overflow-y: auto` plus an obvious affordance: a visible scrollbar, a fade at the cut and a footer
   that reads *Scroll for the full material* until the body reaches the end, then *End of material*.
5. **The empty state is a state, not a disabled button.** With no Material shared with the agent the
   picker still opens: the Materials rows are replaced by a line naming the empty state, the question
   variables stay insertable, and the field itself carries the reason under the toolbar.
6. **The Index is the page's navigator.** A two-level list; every entry is label-only and opens one
   section at a time. Groups and entries are filtered per config: Conversation has Guardrails and the
   Reference conversation; Single prompt has neither and has Reference Prompt instead; Multiple
   choice has Question design / Attempt policy / Scoring dimensions / Answer options only.
7. **Page actions live with Validation.** *Save* and *Save & validate* are in the Validation panel;
   the config utilities are in the Index foot. The page head keeps the shipped Reports and Open
   examinee view actions only.

Out of scope: the judge payload and the template contract (no backend-shaped decision here; #274
implements the surface).

## Round-1 defects this fixes

- **(a) Frozen in the ticket viewer.** Round-1 was five static `?view=` sections; the Insert button
  did nothing. This is one page with real handlers, verified inside `tickets/ticket.html?id=T-R1-273`
  at 1390 px: Insert opens, hover previews, a row click inserts.
- **(b) Truncated preview.** Round-1's `review.css` `.material-picker-preview-body { overflow: hidden }`
  cut the material off. The preview here keeps a capped height and scrolls its body
  (`scrollHeight 794 > clientHeight 232`, computed `overflow-y: auto`), with the end-of-content
  affordance above.
- **(c) Duplicate heading and floating save bar (round 3).** The Index repeated the page title and
  status, and the full-width Save bar sat between the page head and the shell. Both are gone.

## Files

- `proposal/material-picker.html` — the whole proposal, one file. Links
  `../../../src/assets/captured.css`, `../../../kit/kit.css`, `../../../kit/kit.js` + `KIT.init()`;
  proposal-local CSS and a small local script live in the file. **No kit file, captured file, src
  file, round-1 file or other ticket was touched.**
- `ticket.json` — `proposal.screens.question-config-conversation` unchanged; summary, brief,
  `updatedAt` updated; `proposal.nodes` kept; status unchanged (`consideration`).
- `notes.md` — this file.
- `proposal/captures/config-index-1440.png` — round-3 evidence: the two-level Index, no duplicated
  heading, no save bar, no doubled rule under the orange line, and the Save actions in the
  Validation panel.
- `proposal/captures/config-single-1440.png` — round-3 evidence: Single prompt exposes no Answer
  options section and no Guardrails (Reference Prompt instead of Reference conversation).
- `proposal/captures/validation-actions-1440.png` — round-3 evidence: the Validation panel with
  *Save* and *Save & validate*.
- `proposal/captures/scoring-rule-1440.png` — round-2 evidence: the canonical Scoring rule select
  with no Partial credit.

## How to review

Open the ticket viewer (`http://127.0.0.1:4175/docs/review/tickets/ticket.html?id=T-R1-273`) or the
proposal directly at 1440.

- **Config switcher** — review bar, *Config*: Conversation / Single prompt / Multiple choice. It
  swaps the page head and the section list. Switching keeps the section you are on when the new
  config has it; otherwise it lands on the section that carries that config's control. First load
  opens Question design (Conversation), Rubric fields (Single prompt) and Answer options (Multiple
  choice). `?config=single` and `?config=mcq` are linkable.
- **The Index** — left panel, two levels. Question / Scoring / Agent / Reference are group labels;
  the rows under them open one section each. Arrow keys, Home/End move between rows; the current
  section is highlighted and the group stays visible.
- **Deep links** — `?node=guardrails`, `?node=rubric-fields`, `?node=agent-configuration`, … open a
  section directly; `?tab=scoring` still works and opens the first row of that group.
- **Save & validate** — review bar / Validation panel, right: *Save* and *Save & validate* above the
  certificate. The panel is sticky, so the actions stay visible while a long section scrolls.
  **Import config / Export config / Archive / delete** are in the foot of the Index panel. All are
  static in this mock; the ticket's decision is the Insert control and its navigation.
- **Empty state** — review bar, *Materials*: 2 shared / None shared. `?sharing=none` is linkable.
- **The control** — on each field the compact **Insert ⌄** button sits above the textarea, right
  aligned. Click it, hover a row (preview appears beside the picker and scrolls), click a row
  (token inserted at the caret, picker and preview close, focus returns). Esc or a click elsewhere
  closes. Near the bottom of a long form the popover flips above the toolbar instead of running off
  the viewport.
- **What to look at (one sentence):** the same Insert button, the same picker and the same scrollable
  preview are identical on all four fields and on all three config views — the only thing that
  changes is which section owns them.

## Design decisions taken (issuer did not specify)

- **Validation stays the right-hand panel, and the Save actions moved into it.** The issuer's
  comment suggested "the validation tab"; this reads it as the Validation surface that already sits
  on the page. If the intent was instead to make Validation a *destination in the left Index* (as in
  T-R1-242's reference config screens), that is a one-step move now that the Index is one-section-
  at-a-time — say so and it moves.
- **`Save & validate` replaces `Run validation`.** The panel used to carry *Run validation*; keeping
  it beside *Save & validate* would duplicate the action. *View replay log* stays on the certificate.
- **The Index foot holds the config utilities** (Import / Export / Archive / delete) instead of the
  removed bar, and the panel carries the line *One section at a time. Save & validate lives in
  Validation.*
- **The Index is a pure index** — no record title, no status, no row meta (matching the settled
  T-R1-242 panel). Record state lives in the page head and the Validation panel.
- **Config switching keeps the section when it exists** because the sections now carry real content
  on their own (Question design is a legitimate landing for every config). When the new config lacks
  the current section, the switch lands on the control section so the review is never stranded:
  Rubric fields for the token fields, Answer options for the Multiple choice gap.
- **Preview placement:** beside the picker, keeping the round-1 decision that the picker floats over
  the editor and never takes layout space. While the picker is open the preview covers much of the
  field; Esc or a click elsewhere dismisses it before editing.
- **Preview header** shows the exact identifier that will be inserted
  (`{{Q2 2027 customer feedback export}}`) with the kind in the sub-line, so the reviewer checks both
  the token and the content in one place.
- **Only agent-shared Materials are offered.** The seeded `CSM internal message — Calder Health
  (examinee-only)` Material is deliberately absent and the picker footer says only shared Materials
  can be inserted. The examinee-only reference in the *guidance* field copy is authored text, not a
  token.
- **`{{materials}}` is offered as a second question variable** beside `{{questionContext}}`, because
  the shipped template contract has it (`config-copy.ts` materials hint) and the round-1 notes named
  it.
- **The MCQ *Gap* note is a review annotation, not product copy.** It is a `.kit-note` inside the
  Answer options plate; the implementation should not ship that text.
- **New product copy added for review** (wording is a design call, not from src): the quiet line
  under each field, the picker footer, the per-config annotation under the page head, and the
  Validation panel's save note.
- **The scoring dimensions plates follow the captures**: Conversation shows Deliverable 45 /
  Conversation 45 / Token Efficiency 10; Single prompt shows Output Scoring 50 / Prompt Scoring 35 /
  Token Efficiency 15; Multiple choice shows Output 100.

## Open questions for the issuer

1. **Is the Validation panel the right home for Save / Save & validate?** If you meant a Validation
   destination inside the left Index, the move is mechanical (add the row, render the panel in the
   main column, drop the right rail). The rail is what round 2 had and what the round-3 comment was
   read against.
2. **Multiple choice has no home for the control.** Its Scoring section is dimensions + an answer
   key (`AnswerOptionsSection`), and it has no system prompt and no Guardrails, so there is no
   assessor-authored prose to insert into. The proposal shows the Answer options plate with the gap
   called out rather than inventing a field. Options: (a) leave MCQ without the control —
   recommended; (b) put it on *Expected output* on the MCQ Question, which is examinee-facing prose
   and would make the token contract ambiguous; (c) wait until MCQ gains a rubric field.
3. **Group order inside the picker** — Materials first, then Question variables (round-1 open
   question, unchanged).
4. **Search inside the picker** — not built. Two Materials fit; when the library grows past a
   screen, add a filter row under the picker head.
5. **Cap height of the preview** — 232 px body (≈ 13 lines at 11.5/1.6). Confirm that is tall enough;
   it is one CSS value.
6. **Last-used Material** — the picker does not preselect or remember the last row.
7. **Does the Guardrails relevance scope really take identifiers?** The shipped field has no chip row
   today (only the system prompt, Assessment criteria and Question-specific guidance do). This
   proposal adds the control there because the issuer's scope names it; confirm the runtime resolves
   `{{…}}` in that field before implementation.
8. **Rubric field copy** — the Single prompt view reuses the Conversation seed's rubric card
   (*States the required facts and figures*) so one component drives both configs; the real
   vendor-invoice rubric wording is a later content job, not this decision.

## Verification

Playwright, headless Chromium, against the proposal directly at 1440 × 1000 and against
`tickets/ticket.html?id=T-R1-273` (1390 px iframe): 50 assertions, zero console/page errors. Covered:

- the page loads with no errors in a tab and in the ticket viewer, no horizontal overflow at 1440,
  1280 or 1024;
- each config exposes exactly its sections and each `?node=` opens exactly one panel with the nav
  selection in step; Conversation and Single prompt have no Answer options row (Multiple choice
  does), including with scripting disabled;
- the active section has no top border, so no black rule draws under the page's orange line;
- the config switcher keeps the current section when present and otherwise lands on the control
  section;
- the four token-bearing fields (Guardrails relevance, Assessment criteria, Question-specific
  guidance, system prompt) each open the same picker, show the preview, insert at the caret, close
  and return focus; the preview body is capped at 232 px with `overflow-y: auto`; Esc closes;
- the empty state (`?sharing=none`) keeps the question variables insertable;
- arrow-key / Home / End navigation moves between the visible Index rows;
- the sticky Validation panel keeps the Save actions in view while the main column scrolls.

Screenshots are in `proposal/captures/`.

## Unresolved / caveats

- The preview floats over the field while open (round-1 decision 2). If the issuer reads that as
  hiding the caret, the alternative is a two-column picker (`data-design="B"`) that pushes the
  preview into the same popover — a one-line design change, not a rebuild.
- The popover flip above the toolbar is an addition beyond the brief; it only triggers near the
  viewport bottom.
- The Save / Import / Export / Archive controls are static in this mock: this ticket decides the
  Insert control and the navigation, not the persistence plumbing.
