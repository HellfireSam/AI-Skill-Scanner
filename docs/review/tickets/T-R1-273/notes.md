# T-R1-273 — The one Insert control for Materials and question variables

Round-1 review #273, reproposed from the review kit as **one interactive page** instead of the
frozen static sections. Imported as a **consideration** ticket: it does not enter the rework space
until confirmed.

Proposal: [`proposal/material-picker.html`](proposal/material-picker.html) — registered as the
`question-config-conversation` screen with `?config=conversation`.

Covers GitHub **#274 Implement the Material picker for template insertion**.

## Round 2 scope change (2026-12-11)

Two changes the issuer settled on review of the first cut:

1. **The invented `Partial credit` option is removed.** It was never a product scoring rule. The
   canonical list in `src/lib/scoring-rules.ts` is **Yes / No**, **Full at target** and **Zero at
   target** (`Count at most` is retired and replay-only). Partial credit is produced by the counted
   rules in proportion to the value — "Full at target 4" scores 3 of 4 as 75 — never by an invented
   fractional judgement (ADR-0036: *partial credit is expressed as counts or multiple thresholds,
   never as an invented 0.5*; the Conversation rubric rule says *the judge never invents 0.5*). The
   Scoring rule select now offers only the canonical three, with a helper line naming the counted
   rule as the source of partial credit.
2. **The Question configuration page now belongs to this ticket, including its navigation.** The
   issuer wants the vertical left panel from T-R1-242 (Safe · The Index) here, switching between
   **Question · Scoring · Agent · Reference conversation / Reference Prompt**. The shipped horizontal
   mode strip is gone from this page. T-R1-242's scope is reduced to the Assessments list, the builder
   and the panel design itself; its three config screens remain in its file for reference only.
   This also removes the duplicate rework-node claim: `question-config-conversation` is registered by
   this ticket only.

## Refined scope (what this ticket now decides)

1. **One Insert control**, above the field it belongs to, replacing the shipped permanent chip row
   (`TemplateVariableChips` in `src/components/config/`). No chip row survives anywhere.
2. **The same control on all four token-bearing fields**, in the three shipped config views:

   | Config view | Tab | Field | In this proposal |
   | --- | --- | --- | --- |
   | Conversation | Question | Guardrails → *What counts as task-relevant for this question?* | `data-t273-field="relevance"` |
   | Conversation + Single prompt | Scoring | Rubric field editor → **Assessment criteria** | `data-t273-field="criteria"` |
   | Conversation + Single prompt | Scoring | Rubric field editor → **Question-specific guidance** | `data-t273-field="guidance"` |
   | Conversation | Agent | **System prompt** | `data-t273-field="system-prompt"` |

   The shipped Single prompt view has no Guardrails scope and no system prompt (`AgentTab.tsx`
   renders the system prompt only for `type === "conversation"`), so those two panels carry no
   control there and say so on the page.
3. **The interaction is live, in one page.** Insert opens a floating picker; a row click inserts
   `{{Material title}}` or `{{questionContext}}` / `{{materials}}` at the caret of that field, closes
   the picker, returns focus and leaves the caret after the token; outside click and **Esc** close
   it; opening a second picker closes the first. The mode strip (Question → Scoring → Agent →
   Reference) and the config switcher both work without a reload.
4. **The hover preview is capped and scrolls.** `.kit-preview-body` gets `max-height: 232px;
   overflow-y: auto` plus an obvious affordance: a visible scrollbar, a fade at the cut and a footer
   that reads *Scroll for the full material* until the body reaches the end, then *End of material*.
5. **The empty state is a state, not a disabled button.** With no Material shared with the agent the
   picker still opens: the Materials rows are replaced by a line naming the empty state, the question
   variables stay insertable, and the field itself carries the reason under the toolbar.

The vertical left config navigator is now **in scope** (round 2, above). Out of scope: the judge payload
and the template contract (no backend-shaped decision here; #274 implements the surface).

## Round-1 defects this fixes

- **(a) Frozen in the ticket viewer.** Round-1 was five static `?view=` sections; the Insert button
  did nothing. This is one page with real handlers, verified inside
  `tickets/ticket.html?id=T-R1-273` at 1390 px: Insert opens, hover previews, a row click inserts.
- **(b) Truncated preview.** Round-1's `review.css` `.material-picker-preview-body { overflow: hidden }`
  cut the material off. The preview here keeps a capped height and scrolls its body
  (`scrollHeight 794 > clientHeight 232`, computed `overflow-y: auto`), with the end-of-content
  affordance above.

## Files

- `proposal/material-picker.html` — the whole proposal, one file. Links
  `../../../src/assets/captured.css`, `../../../kit/kit.css`, `../../../kit/kit.js` + `KIT.init()`;
  proposal-local CSS and a small local script live in the file. **No kit file, captured file, src
  file, round-1 file or other ticket was touched.**
- `ticket.json` — `proposal.screens.question-config-conversation` now points at the proposal; summary,
  brief, `updatedAt` updated; `proposal.nodes` kept; status unchanged (`consideration`).
- `notes.md` — this file.
- `proposal/captures/config-index-1440.png` and `proposal/captures/scoring-rule-1440.png` — round-2
evidence (vertical panel; the canonical Scoring rule select with no Partial credit).

## How to review

Open the ticket viewer (`http://127.0.0.1:4175/docs/review/tickets/ticket.html?id=T-R1-273`) or the
proposal directly at 1440.

- **Config switcher** — review bar, *Config*: Conversation / Single prompt / Multiple choice. It swaps
  the page head, the shipped horizontal mode strip (Conversation: Question · Scoring · Agent ·
  Reference conversation; Single prompt: … · Reference Prompt; Multiple choice: Question · Scoring
  only) and the applicable panels. Switching lands on a tab that carries the control, so nothing looks
  empty: Single prompt opens **Scoring**, Multiple choice opens **Scoring** (the answer key and the gap
  note). `?config=single` and `?config=mcq` are linkable.
- **Tabs** — the shipped `mode-strip`: Question → Scoring → Agent → Reference, all in one page.
  `?tab=scoring` opens that panel.
- **Empty state** — review bar, *Materials*: 2 shared / None shared. `?sharing=none` is linkable.
- **The control** — on each field the compact **Insert ⌄** button sits above the textarea, right
  aligned. Click it, hover a row (preview appears beside the picker and scrolls), click a row
  (token inserted at the caret, picker and preview close, focus returns). Esc or a click elsewhere
  closes. Near the bottom of a long form the popover flips above the toolbar instead of running off
  the viewport.
- **What to look at (one sentence):** the same Insert button, the same picker and the same scrollable
  preview are identical on all four fields and on all three config views — the only thing that
  changes is which field owns them.

## Design decisions taken (issuer did not specify)

- **Toolbar position:** in the field's label row, right aligned, not a second row of its own — one
  line of chrome per field.
- **Config switching lands on the tab that carries the control** rather than the shipped landing tab
  (`initialIndex` in the captures). Single prompt therefore opens Scoring; the shipped Single prompt
  view lands on Question, which has no Insert in this design. This is a review convenience — say if
  you would rather the switch kept whatever tab is open.
- **Preview placement:** beside the picker, keeping the round-1 decision that the picker floats over
  the editor and never takes layout space. Consequence: while the picker is open the preview covers
  much of the field; Esc or a click elsewhere dismisses it before editing. The alternative (stack the
  preview under the list) doubles the popover height and is worse on a long form.
- **Preview header** shows the exact identifier that will be inserted (`{{Q2 2027 customer feedback
  export}}`) with the kind in the sub-line, so the reviewer checks both the token and the content in
  one place.
- **Only agent-shared Materials are offered.** The seeded `CSM internal message — Calder Health
  (examinee-only)` Material is deliberately absent and the picker footer says only shared Materials
  can be inserted. The examinee-only reference in the *guidance* field copy is authored text, not a token.
- **`{{materials}}` is offered as a second question variable** beside `{{questionContext}}`, because
  the shipped template contract has it (`config-copy.ts` materials hint) and the round-1 notes named it.
- **The MCQ *Gap* note is a review annotation, not product copy.** It is a `.kit-note` inside the
  Answer options plate; the implementation should not ship that text.
- **New product copy added for review** (wording is a design call, not from src): the quiet line
  under each field (*The check runs before the agent replies, so a Material identifier is resolved to
  its text first* / *Every Material identifier here is resolved before the assessor reads the field* /
  *Leave empty to judge from the conversation alone…*), the picker footer, and the per-config
  annotation line under the page head.
- **The scoring dimensions plates follow the captures**: Conversation shows Deliverable 45 /
  Conversation 45 / Token Efficiency 10; Single prompt shows Output Scoring 50 / Prompt Scoring 35 /
  Token Efficiency 15; Multiple choice shows Output 100.

## Open questions for the issuer

1. **Multiple choice has no home for the control.** Its Scoring tab is dimensions + an answer key
   (`AnswerOptionsSection`), and it has no system prompt and no Guardrails, so there is no
   assessor-authored prose to insert into. The proposal shows the Answer options plate with the gap
   called out rather than inventing a field. Options: (a) leave MCQ without the control — recommended;
   (b) put it on *Expected output* on the MCQ Question tab, which is examinee-facing prose and would
   make the token contract ambiguous; (c) wait until MCQ gains a rubric field.
2. **The vertical config navigator is now this ticket's shell** (round 2). Panels open one section
   at a time; the Insert control sits on whatever field surface the panel opens, unchanged. Validation
   stays the right-hand rail for now; whether it moves into the panel is an open T-R1-273 question.
3. **Group order inside the picker** — Materials first, then Question variables (round-1 open
   question, unchanged).
4. **Search inside the picker** — not built. Two Materials fit; when the library grows past a screen,
   add a filter row under the picker head.
5. **Cap height of the preview** — 232 px body (≈ 13 lines at 11.5/1.6). Confirm that is tall enough;
   it is one CSS value.
6. **Last-used Material** — the picker does not preselect or remember the last row (round-1 open
   question).
7. **Does the Guardrails relevance scope really take identifiers?** The shipped field has no chip row
   today (only the system prompt, Assessment criteria and Question-specific guidance do). This
   proposal adds the control there because the issuer's scope names it; confirm the runtime resolves
   `{{…}}` in that field before implementation.
8. **Rubric field copy** — the Single prompt view reuses the Conversation seed's rubric card
   (*States the required facts and figures*) so one component drives both configs; the real
   vendor-invoice rubric wording is a later content job, not this decision.

## Verification

Playwright, headless Chromium, 1440 × 1000, against the proposal directly and against
`tickets/ticket.html?id=T-R1-273`: 54 assertions, zero console/page errors. Covered: zero errors;
Insert opens the picker; hover shows the preview; the preview body scrolls
(`scrollHeight > clientHeight`, `overflow-y: auto`) and reports its end; a row click inserts the token
at the caret, closes the picker **and** the preview, and leaves the caret after the token; Esc and
outside click close; the empty state; both Scoring fields; the Agent system prompt; the config
switcher (Conversation / Single prompt / Multiple choice, including the shipped tab frames); and the
same interaction inside the ticket viewer iframe (1390 px wide). Round 2 adds: the Index panel is a
vertical `tablist` at the left (Question / Scoring / Agent / Reference conversation), arrow keys,
Home/End and the config switcher all move between sections, the panel identity line follows the
config, and the Scoring rule select no longer offers `Partial credit`. Screenshots are in
`proposal/captures/`.

## Unresolved / caveats

- The preview floats over the field while open (round-1 decision 2). If the issuer reads that as
  hiding the caret, the alternative is a two-column picker (`data-design="B"`) that pushes the preview
  into the same popover — a one-line design change, not a rebuild.
- The popover flip above the toolbar is an addition beyond the brief; it only triggers near the
  viewport bottom.
