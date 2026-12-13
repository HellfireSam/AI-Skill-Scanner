# T-R1-273 — Question configuration: materials, guardrails, system prompts and rubric display

Round-1 review #273, reproposed from the review kit as **one interactive page** instead of the
frozen static sections. Imported as a **consideration** ticket: it does not enter the rework space
until confirmed.

Proposal: three proposal screens on [`proposal/material-picker.html`](proposal/material-picker.html),
registered on the source-tree node ids — `admin-config-conversation` (`?config=conversation`),
`admin-config-single` (`?config=single`) and `admin-config-mcq` (`?config=mcq`).

Covers GitHub **#274 Implement the Material picker for template insertion**.

**Provenance (2026-12-12):** the shipped Conversation rubric model these config views build on — five
locked Yes/No rubrics with per-rubric question-specific guidance, and the Deliverable-from-blank Ready
gate — was confirmed in **T-20261210-002** and implemented in `src/lib/conversation-fixed-rubrics.ts`
(ADR-0057; #281–#284, #287, #289, #292). That ticket was removed from the live board on 2026-12-12
after its implementation shipped, together with T-20261210-003; their directories remain recoverable
from git history. The decision record is [`docs/specs/assessor-context-gating.md`](../../../specs/assessor-context-gating.md)
plus ADR-0057, and the config UI proposed here follows that shipped default.

## Implementation issues (2026-12-12)

Confirmed for implementation on the same day. The GitHub issue set (all labelled `ready-for-agent`,
blocking edges recorded natively):

- **#318** workbench shell — Index navigation, compact head and Validation rail.
- **#319** config-file actions — Export in the page head, Import on New question.
- **#320** rubric fields — locked Prompting anatomy and Deliverable editing.
- **#321** Materials — authoring rows, sharing and drag reorder.
- **#322** identifiers — `problemStatement`, legacy alias and reserved Material titles.
- **#323** optional system prompt on Conversation and Single prompt.
- **#324** agent-created deliverable files capability.
- **#325** Assessment-owned scoring, attempt policy and Function-free Questions (blocked by
  T-R1-242; the assessment-owned spec stays draft until that work).
- **#326** Multiple choice answer options — compact lettered list.
- **#327** close-out — refresh the source-tree snapshot and mark this ticket implemented.
- Reused tracker items: **#274** Insert control (this ticket extends it to the four token-bearing
  fields), **#270** Single prompt guardrails, **#266** Rationale, **#268** multi-select (still blocked
  on the #267 scoring decision).

The [question-config-v2](../../../specs/question-config-v2-variables-and-guardrails.md) and
[agent-created-deliverable-files](../../../specs/agent-created-deliverable-files.md) specs were
accepted with this confirmation. The
[assessment-owned-scoring spec](../../../specs/assessment-owned-scoring-and-attempt-policy.md) was
accepted on 2026-12-13 with the T-R1-242 confirmation and lands with that work.

## Implementation status (2026-12-12)

- **#318 workbench shell — implemented and merged to local `main`** (commit `a3db030`,
  merge `ef212cb`; not pushed). Three-column Index | section | Validation shell, compact head, Save /
  Save & validate in the Validation rail, Configuration plate, section-level navigation; typecheck,
  lint, fast suite, production build and the config e2e pass.
- **#319 file actions — implemented and merged to local `main`** (commit `7937f1c`,
  merge `ef212cb`; not pushed). Export
  is the page-head download icon; Import left the config page and now starts a new Question from a
  saved configuration file on the New question page (the shared contract gained a clone mode); e2e
  covers the download, the refusals and the prefill.
- **#322 identifiers — implemented and merged to local `main`** (commit `2407842`; not
  pushed). New authoring emits `{{problemStatement}}`; the legacy `{{questionContext}}` alias
  still validates, readies and resolves; the reserved Material-title rule (including the alias)
  is enforced with the editor's words; `{{materials}}` keeps its shipped multi-format contract.
- **#321 Materials plate and #323 optional system prompt — implemented and merged to local
  `main`** (commit `3d9b5d3`; not pushed). Materials are real on both weighted types (Multiple
  choice keeps none) with Add file / Upload file, row provenance and drag reorder; Conversation
  and Single prompt store an optional system prompt (empty = none sent), the provider omits an
  empty system message, and a Single prompt's examinee prompt becomes the first user message
  when a prompt is authored.
- **#320 rubric fields — implemented and merged to local `main`** (commit `54aeb66`; not
  pushed). The locked Prompting rubrics use the labelled Criteria / Question-specific guidance
  anatomy, Deliverable rows open in place and reorder by dragging, Token Efficiency keeps its
  target/limit/formula, and Browse defaults is retired from the view.
- **#326 Multiple choice answer options and Rationale — implemented and merged to local
  `main`** (commit `f095ad7`; not pushed). Auto-lettered letter-square key, Correct checks,
  icon remove disabled at two, multi-select stamp; the optional Rationale is stored in the
  instrument shell, shown after answering and never scored; #266 closes with it.
- **#274 Insert picker — implemented and merged to local `main`** (commit `37e17fc`; not
  pushed). One shared Insert control (Materials + Question variables, live preview, caret
  insertion) now serves the system prompt and every Rubric Field editor; the permanent chip
  row is retired.
- **#324 agent-created deliverable files — implemented and merged to local `main`** (not
  pushed). Both weighted types author the Files in the deliverable capability (CSV/TXT/MD/XLSX
  subset, default off); the runtime bounds the document Tool by the authored formats and the
  Question's file limits; created files are immutable Session Artifacts assessed with the
  deliverable (a Single prompt's judge receives their extracted text); ADR-0060 records the
  decision and the session-UI half is raised as **#335**.
- **#270 single-prompt guardrails — implemented and merged to local `main`** (not pushed).
  Both weighted types carry the two always-enforced guardrail cards; a Single prompt screens its
  one submission before the agent, keeps the prompt and reason for revision, records the refusal
  with no Turn or Attempt, and resolves identifiers in the authored relevance statement.
  ADR-0061 records the decision; the question-config-v2 spec is now fully implemented.
- **#334 Assessment delivery (T-R1-242 attempt-time half) — implemented and merged to local
  `main`** (not pushed). Sessions/Attempts carry nullable Assessment links; a delivered Session
  resolves the frozen published version's weights and Attempt policy, snapshots them on the
  Attempt, counts Attempts under its Assessment, and a Question may belong to several Assessments
  (ADR-0062). This unblocks **#325**, the remaining implementation issue; **#327** is the close-out. **#325** stays blocked by T-R1-242, which the issuer chose to
  confirm and implement before the Question config can drop the Function, weights and Attempt policy
  surfaces (`ui/question-config-workbench` now carries the T-R1-242 Assessments work plus #318/#319).

## Round 9 — choices locked (2026-12-12, issuer review)

The issuer chose **option A for both** remaining variant groups, and asked for the ticket to be
confirmed and implemented in `src/`:

- **Visual treatment A · Current.** The shipped monochrome language stays; the B · Tinted layers,
  C · Dark rail and D · Editorial proposals are removed from the review surface and their captures
  deleted. Their designs remain in this file's history and in git.
- **Files capability A · Inset title.** The inset-title tile is the one capability design; the
  B · Format cards, C · Deliverable preview and D · Settings row alternatives are removed.

The proposal therefore carries one design, not a variant switch: page head A · Compact, config
actions B · Page-head icon, Validation as the third column, files capability A · Inset title, and the
current visual language. The ticket is **confirmed** and moves into the rework space; implementation
is tracked on GitHub issues (see the implementation issue set linked from the ticket board) and the
build follows the [round-8 implementation issue breakdown](https://github.com/HellfireSam/AI-Skill-Scanner/issues).

## Round 8 scope change (2026-12-12, issuer review) — layout fixes, locked decisions, bolder proposals

Six issuer requests on the round-7 proposal. This round supersedes round 7 wherever they conflict; the
ticket scope (the three config views, one Insert control, assessment-owned scoring and attempts) is
unchanged.

1. **Validation is the third column on the right again.** The round-7 markup had a tag-nesting defect
   — an extra `</div>` after the Question design panel and two stray closing tags in the Agent
   configuration panel — so `.t273-shell` closed early and the Validation rail rendered as a
   full-width block *below* the page instead of the third column. The DOM is repaired:
   `.t273-shell` is `Index | section | Validation` again and Validation is a sticky right-hand
   column. The three-column layout now holds down to 1080 px (it used to collapse at 1280), so both
   the ticket viewer (~1390) and a 1280 laptop show it; below that the rail stacks under the section
   and below 1024 the Index becomes the horizontal strip.
2. **The Index column is placed and aligned.** A round-7 override (`position: relative; top: 10px`)
   had replaced the panel's sticky positioning, dropping it 10 px below the shell top and letting it
   scroll away. It is sticky again, aligned with the top of the shell, grey for the full page height
   (full-height divider), and it gains a small **On this page** header with a `1 of 6` position hint
   that follows the open section.
3. **Config actions: B · Page-head icon is locked.** Export is the download icon in the page actions
   (tooltip "Export configuration"); the A · Design footer and C · Validation rail variants are
   removed. The Configuration plate carries Archive / delete only and says where Export lives.
   Import config stays off this page (New question gap).
4. **Page head: A · Compact is locked.** The B · At a glance and C · Band variants are removed. The
   compact block stays: kicker + type chip, title, normal-width lede, page actions right.
5. **Files capability: A · Inset title is the chosen direction, with new designs proposed on top.**
   A is the round-7 inset tile, tightened so the title sits in an inset header band (file icon,
   title, optional marker, Allow) with the formats as chips beneath. New proposals:
   - **B · Format cards** — one colour-coded card per format (extension, use-case hint, selected
     state), the boldest of the four.
   - **C · Deliverable preview** — the deliverable's would-be files rendered as cards under the
     format chips, so the outcome is visible; the example files follow the format state and collapse
     to "final reply only" when the capability is off.
   - **D · Settings row** — the quiet round-7 baseline, kept for comparison.
   Behaviour is unchanged: CSV/TXT/MD/XLSX, created files are part of the deliverable, and the
   session UI for showing created files remains the round-6 gap for a separate ticket.
6. **Bolder visual proposals on top of the current view.** A new review-bar group *Visual treatment*
   adds three alternatives that change only colour, surfaces and type scale — layout, copy and every
   interaction is identical:
   - **B · Tinted layers** — question-type colour on the type chip, page-head wash and rule;
     colour-coded section-header bands and Index groups (Question / Scoring / Agent / Reference);
     green-tinted Validation panel.
   - **C · Dark rail** — a full-bleed dark page-head band, a dark Index column with the orange active
     row, and a dark Validation column with an orange rule.
   - **D · Editorial** — warm paper surface, serif display and section titles, a 4 px orange rule,
     orange-washed Validation panel and an ink primary action.
   A · Current remains the shipped monochrome language. The locked decisions above hold in all four.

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

## Round 4 scope change (2026-12-11, issuer review)

The issuer asked to make the mock genuinely tryable across the three question types, and to rebuild
Multiple choice's answer key from the rejected T-R1-263 (whose answer-options UI was satisfactory),
adding an optional Rationale field.

1. **The three question types are live.** Switching type now loads that type's own seeded content:
   title, function, time limit, problem statement, expected output, agent name/description and
   rubric set. Conversation shows the Rivermark evidence question; Single prompt shows the vendor
   invoice audit; Multiple choice shows the JSON incident extraction question. A type switch
   discards in-progress edits (mock convenience, not product behaviour).
2. **Rubric fields are editable in place.** The group tabs switch (Conversation: Deliverable (5) ·
   Conversation (9) · Token Efficiency; Single prompt: Output (4) · Prompt (4) · Token Efficiency —
   the shipped single-prompt groups, captured from `admin-config-single`). The pen opens that
   field's editor under the row; the editor carries the field's Assessment criteria and
   Question-specific guidance with a working Insert control, Scoring rule, Target Value and Weight.
   Rule/target/weight/title edits update the collapsed row; Target Value hides for `Yes / No`; Add
   field appends to the open group; remove deletes; an empty group shows the product's empty line
   ("No Deliverable fields yet. Add one to score this dimension"); the Token Efficiency group
   authors Target token usage against the read-only Session token limit, with the shipped copy.
3. **Multiple choice answer options rebuilt from T-R1-263** (see
   `round-1/263-mcq-workbench/surface.html`): *Enable multiple selection*, a hairline option list with
   the letter square filling black for a correct option, Correct checkboxes, Add option, per-row
   remove, and the optional **Rationale (Optional)** field under the list. Per the issuer, the
   "Why this is correct" sub-heading is gone; only the Rationale label remains. The Rationale is
   examinee-facing (shown after answering), and its hint says it is not scored.
   - The header stamp follows the key: `single-select` or `multi-select · N correct`; multiple
     selection turns on automatically, checked and locked, at two or more correct options.
   - Removing options re-letters the list; remove is disabled at two options.
   - A blank key (no correct option) puts Validation at **Not ready** with the blocking reason and
     shows the red inline warning; ticking a correct option returns it to Ready.
4. **Reference conversation is editable.** Add turn appends a turn; each turn moves up/down and can
   be removed; turns renumber and the move buttons disable at the ends.
5. **Save and Save & validate report what they did.** Save shows *Saved just now*. Save & validate
   updates the certificate's Issued time and the last-validated line on Conversation/Single prompt;
   on Multiple choice it refuses an empty key, then reports the validated answer key. The Validation
   status follows the answer key automatically and returns to Ready when switching back to a replay
   type.

**Terminology note:** the mock has no section called *Answer dimensions*; the answer-key plate is
called **Answer options** in the shipped product and in T-R1-263, so that is the name it keeps. The
only naming edit carried over from the issuer's comment is dropping the *Why this is correct*
sub-heading so the field reads **Rationale (Optional)**.

## Round 5 scope change (2026-12-11, issuer review) — assessment-owned scoring and attempts

This round moves two settings out of the Question config and aligns the rubric model with the
shipped five-rubric Conversation instrument. It supersedes the rounds above wherever they conflict.

1. **Scoring weights are set once on the Assessment, not per Question.** The *Scoring dimensions*
   section and its Index row are removed from all three config views. The assessment-wide
   Deliverable / Prompting / Token Efficiency split now lives in T-R1-242's builder. A Question
   takes no weight of its own. The two judged dimensions are named **Deliverable** and
   **Prompting** (previously Output / Conversation); Token Efficiency is the engine's computed
   measurement. Multiple choice is deterministic — its answer key decides the score, so it carries
   no weights UI anywhere.
2. **The Attempt policy is set once on the Assessment.** The *Attempt policy* section and its Index
   row are removed from all three config views; the builder's Attempt policy section (maximum
   attempts + final-score aggregation) is the only home. No read-only pointer is left behind in the
   config surfaces.
3. **Question-specific guidance exists only on the five locked Prompting rubrics.** The five
   Conversation rubrics are the shipped locked set — Prompt Clarity, Context Sufficiency,
   Instruction Structure, AI Output Validation, Audience Defined — Yes / No, weight 1, with their
   titles, descriptions, rule and weight platform-owned. Their editor exposes only the optional
   Question-specific guidance (with Insert). Authored Deliverable and Single prompt rubric fields
   keep **Title + Assessment criteria + Scoring rule / Target Value / Weight**; they no longer carry
   a guidance box. The mock is aligned to the shipped capture (`Deliverable (5) · Prompting (5)`),
   replacing the earlier 5 + 9 authored seed.
4. **The Insert control still serves every token-bearing field.** Conversation: Guardrails relevance
   scope, the Assessment criteria of the authored Deliverable fields, the Question-specific guidance
   of the five locked Prompting rubrics, and the system prompt. Single prompt: the Assessment
   criteria of its rubric fields only. Multiple choice: none (no assessor-authored prose).
5. **Registration.** The ticket now registers all three config views on the source-tree node ids —
   `admin-config-conversation`, `admin-config-single`, `admin-config-mcq` — so a confirmed proposal
   replaces the shipped screens in the rework tree instead of adding duplicate nodes. The previous
   `question-config-*` proposal nodes are gone.

The data model, publish snapshot and migration consequences are specified in
[`docs/specs/assessment-owned-scoring-and-attempt-policy.md`](../../../specs/assessment-owned-scoring-and-attempt-policy.md).

## Round 6 scope change (2026-12-11, issuer review) — the configuration surfaces

A large refinement round on the three config views. It supersedes the earlier surfaces where they
conflict; the ticket scope (the three config views, one Insert control, assessment-owned scoring and
attempts) is unchanged.

### Materials and identifiers

1. **The Materials section returns** to Question design for Conversation and Single prompt: authored
   and uploaded files, each with its type, provenance ("Authored in the app" / "Uploaded file"),
   disclosure and an agent-sharing checkbox. Materials can be reordered by dragging the grip,
   removed, and added inline. Multiple choice keeps no Materials (no agent, no materials).
2. **Reserved titles are enforced in the mock.** A Material title cannot be `questionContext`,
   `problemStatement` or `materials` (reserved template variables), contain braces, or repeat another
   Material's title; the add form reports the same rule the shipped save path uses. The rule is
   recorded for implementation in the round-6 spec.
3. **One canonical identifier set.** The Insert control now emits `{{problemStatement}}` (the shipped
   `questionContext` name is retired from the picker) and `{{materials}}`. The two question-variable
   rows read **Problem statement** and **Materials** — no identifier suffix on the row title.
4. **`{{materials}}` previews its resolved text**: the preview shows each shared Material's extracted
   text under `--- File: name (mime) ---` headers (and the native-image note for image files), built
   from the Materials list, not from prose about it. It updates when Materials are added, removed or
   unshared.
5. **The preview hints are gone.** The *Scroll for the full material* / *End of material* footer and
   its fade were removed; the preview body simply scrolls. While the picker preview is open the
   selected row keeps an `is-active` highlight (also while the reviewer scrolls the preview), so the
   reviewer can tell which Material the content belongs to.

### Rubric display

6. **The rubric body is the authored criteria**, at full row width, and preserves authored line
   breaks (`white-space: pre-wrap`). The old truncated preview string and its `82ch` cap are gone; an
   authored criteria edit is reflected in the row live.
7. **The Locked indicator is removed.** The five Prompting rubrics remain platform-owned in behaviour
   (no remove, no add in the group) but carry no `Locked` badge; their guidance-only editor copy is
   explanatory, not a badge.
8. **Authored Deliverable rows can be reordered by dragging** the grip (the Prompting rubrics stay in
   their fixed order).
9. **Prompting rubric anatomy — three switchable designs** (review bar *Prompting anatomy*):
   - **A · Labelled blocks (recommended, default).** The fixed criteria sit under a small-caps
     *Criteria* label; the per-Question guidance is a separate labelled block under a hairline. The
     cleanest read and the one closest to the shipped rubric language.
   - **B · Two-column.** On wide screens the criteria take the main column and the guidance becomes a
     tinted right-hand rail with a dividing rule; stacks on narrow screens. Makes fixed-vs-variable
     structurally obvious at a glance.
   - **C · Annotation.** The criteria read as the main paragraph with no label; guidance becomes a
     left-ruled annotation block labelled in the orange accent, like an examiner's note. The most
     editorial, least UI-like treatment.
10. **Drag reorder for the Materials rows and the authored Deliverable rows** is real HTML5 drag with
    a grab handle, a drop indicator and an opacity change; the list order follows the drop.

### Agent, guardrails, limits

11. **The system prompt is optional on both question types**, behind a *Send a system prompt to the
    agent (optional)* checkbox. Conversation defaults to on; Single prompt defaults to off with an
    empty field. Unchecked hides the field and states that the agent runs with its own default
    behaviour. The Insert control is available whenever the field is on.
12. **Single prompt gains Guardrails.** It has the same Prompt injection and Relevance check panels
    as Conversation, including the token-bearing relevance scope, plus the session mechanism: the
    submitted prompt is checked first; a failed check rejects the submission and keeps the prompt in
    the editor for the examinee to revise, and nothing reaches the agent until a submission passes.
13. **Visible helper lines become info hints (`i`)** — hover/focus tooltips using the shipped
    `FieldInfo` chrome: temperature, both guardrail confidence thresholds, and the Token Efficiency
    target. The Token Efficiency hint states the formula: score = 100 × target ÷ tokens spent,
    capped at 100 (at/under target = 100; twice the target = 50). The *target must be less than or
    equal to the session token limit* line is removed with the visible hint.
14. **The Import / Export / Archive utilities move out of the Index foot.** Three switchable designs
    (review bar *Config file*):
    - **A · Design footer (recommended, default).** A *Configuration file* plate at the end of
      Question design: Import / Export as secondary buttons, Archive as a quiet danger action.
    - **B · Page menu.** A *More* disclosure in the page actions holding Import / Export / Archive,
      keeping the section pages untouched.
    - **C · Validation rail.** A quiet Import · Export · Archive row under the Save actions in
      Validation, next to the actions that commit the configuration.

### Explainer copy

15. **The per-config note is product help copy**, now full content width and rewritten for admins:
    Conversation (multi-turn chat + deliverable; scores deliverable, prompting, tokens), Single
    prompt (one prompt, guardrail check, agent run, output; scores output, prompt quality, tokens),
    Multiple choice (deterministic answer key; no agent/materials/weights).
16. **Review callouts are review-only.** The `kit-note` blocks (e.g. the removed Single prompt "no
    system prompt" callout) do not ship; they exist to frame the review and are dropped by the
    implementation ticket. The MCQ rationale/expected-output note remains as a review question.

### Round 6 follow-up (2026-12-11) — Function-free design and agent-created files

17. **The per-Question Function selector is removed.** A Question is not designed for one Function:
    the same Problem statement, materials, agent, rubric and limits are used to assess every Function
    the Question is assigned to, and a Question may assess several Functions at once. The Time limit
    stays (one setting for every Function the Question is used in). Nothing else in the config is
    Function-scoped; Function membership lives with the Assessment's Examinees, not the Question.
18. **The Agent can be allowed to create deliverable files.** Agent configuration gains an optional
    *Files in the deliverable* capability: an enable switch and format choices for **CSV, TXT, MD and
    XLSX**. Created files are attached to the deliverable and assessed with it, like an uploaded
    file; turning the capability off means the final reply is the whole deliverable. The control
    warns when no format is chosen.
19. **Gap: the session UI is not designed here.** The Question config only declares the capability.
    The session surfaces still need to tell the examinee that the agent may create files and to show
    the files it created as part of the deliverable/submission (transcript file cards, a deliverable
    files list before submit, report listing). That is a **separate session-UI ticket**; this ticket
    records the gap in its brief and summary so it is not lost.
20. **Spec:** the capability, the agent tool, the submission/assessor contract and the session-UI
    consequence are in [`docs/specs/agent-created-deliverable-files.md`](../../../specs/agent-created-deliverable-files.md).

### Backend-shaped consequences (spec)

The identifier rename, the reserved titles, the optional system prompt, the Single prompt guardrail
mechanism and the `{{materials}}` multi-format contract are recorded in
[`docs/specs/question-config-v2-variables-and-guardrails.md`](../../../specs/question-config-v2-variables-and-guardrails.md).
The scoring weights / attempt policy remain in
[`docs/specs/assessment-owned-scoring-and-attempt-policy.md`](../../../specs/assessment-owned-scoring-and-attempt-policy.md).

## Round 7 scope change (2026-12-11, issuer review) — head, config actions, capability designs

Supersedes the corresponding round-6 items.

1. **Prompting anatomy is locked to A · Labelled blocks.** The B/C variants and the review-bar switch are
   removed; the criteria sit under the small-caps *Criteria* label and the guidance under its own
   labelled block. The design is settled for implementation.
2. **Page head redesigned (three switchable designs).** The old page head had a large empty gap and a
   wide one-line explainer. The variants are:
   - **A · Compact (recommended, default)** — breadcrumb, type chip and title, the explainer as a
     normal-width lede, actions inline; tighter vertical rhythm.
   - **B · At a glance** — title and lede on the left, a bordered right rail with the actions and an
     at-a-glance list (Type, Time limit, Functions, Scoring).
   - **C · Band** — a full-bleed grey band with the type chip, title and actions in one row, and the
     explainer folded into an *About this question type* disclosure so it no longer sits wide under the title.
3. **The Index column is grey for the full page height**, not only for its content: a column background
   runs from the top of the shell to its bottom, while the sticky Index floats above it.
4. **Config actions are export-only and use a download icon.** Import config is removed from this page —
   importing configuration belongs on the **New question** page (gap recorded for that page). Three
   placements are proposed for the export action:
   - **A · Design footer (recommended, default)** — Export config (download icon) in the Configuration
     plate at the end of Question design, with Archive / delete.
   - **B · Page-head icon** — an icon-only export button in the page actions (tooltip “Export configuration”),
     with Archive / delete staying in the Configuration plate.
   - **C · Validation rail** — a quiet Export config action under Save / Save & validate, next to the
     actions that commit the configuration.
5. **The system prompt is now always visible and optional.** The hidden toggle from round 6 was the wrong
   read of “optional”: both Conversation and Single prompt now show the System prompt field in Agent
   configuration with an *optional* marker and a placeholder explaining that an empty field means no system
   prompt is sent. The field no longer disappears; Single prompt starts empty, Conversation keeps its copy.
6. **The files capability got three professional designs** (review bar *Files capability*):
   - **A · Settings row (recommended, default)** — file icon, title + description and an allow control on
     one row, format chips beneath, quiet summary line.
   - **B · Definition rows** — a labelled two-column layout (*Files* / *Formats*) matching the rest of the
     configuration field rows.
   - **C · Inset tile** — a bordered, tinted panel with the allow control, segmented format chips and the
     summary inside.
   The behaviour is unchanged: CSV/TXT/MD/XLSX, created files are part of the deliverable, and the
   session UI for showing created files remains the round-6 gap for a separate ticket.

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
   | Conversation (five locked Prompting rubrics only) | Scoring → Rubric fields | **Question-specific guidance** | `data-t273-field="guidance"` |
   | Conversation | Agent → Agent configuration | **System prompt** | `data-t273-field="system-prompt"` |

   Authored fields carry only Assessment criteria: the guidance control exists for the five locked
   Prompting rubrics, which are the only rubric fields with per-Question guidance. The shipped
   Single prompt view has no Guardrails scope and no system prompt, so those two panels carry no
   control there and say so on the page.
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
   section at a time. Groups and entries are filtered per config: Conversation has Question design /
   Guardrails / Rubric fields / Agent / Reference conversation; Single prompt has Question design /
   Rubric fields / Agent / Reference Prompt; Multiple choice has Question design / Answer options
   only. Scoring dimensions and Attempt policy are no longer sections in any config — they live on
   the Assessment (T-R1-242).
7. **Page actions live with Validation.** *Save* and *Save & validate* are in the Validation panel;
   the config utilities are in the Index foot. The page head keeps the shipped Reports and Open
   examinee view actions only.
8. **The configuration is live** (round 4): section content, rubric field editing (Insert on the
   authored Assessment criteria and on the locked Prompting rubrics' guidance), answer-key editing
   with the Rationale, reference turns, and the Save/validate seam all respond, so the three types
   can be tried like the shipped product.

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
  `../../src/assets/captured.css`, `../../../kit/kit.css`, `../../../kit/kit.js` + `KIT.init()`;
  proposal-local CSS and a small local script live in the file. **No kit file, captured file, src
  file, round-1 file or other ticket was touched.**
- `ticket.json` — title, summary, brief and notes updated; `proposal.screens` registers
  `admin-config-conversation`, `admin-config-single` and `admin-config-mcq`; status unchanged
  (`consideration`).
- `notes.md` — this file.
- `proposal/captures/config-index-1440.png` — round-8 evidence: compact page head (A), page-head
  Export icon (B), full-height grey Index column, Validation as the third column.
- `proposal/captures/config-actions-b-1440.png` — the locked B · Page-head icon export action.
- `proposal/captures/validation-column-1440.png` — the sticky Validation rail while a section scrolls.
- `proposal/captures/files-inset-title-1440.png` — A · Inset title (the locked capability design).
- `proposal/captures/locked-guidance-1440.png` — the locked labelled-blocks Prompting anatomy.
- `proposal/captures/system-prompt-single-1440.png` — Single prompt Agent configuration with the
  always-visible optional system prompt and the files capability.
- `proposal/captures/materials-1440.png` — the restored Materials section.
- `proposal/captures/picker-materials-1440.png` — the Insert picker and the resolved `{{materials}}` preview.
- `proposal/captures/rubric-editor-1440.png`, `scoring-rule-1440.png` — the authored Deliverable editor.
- `proposal/captures/config-single-1440.png` — Single prompt Guardrails and the submission mechanism.
- `proposal/captures/answer-options-1440.png` — Multiple choice answer options.

The round-7 head B/C, config-actions A/C and files A/B/C captures were removed with the variants they
showed; they remain in git history (round-7 commit).

## How to review

Open the ticket viewer (`http://127.0.0.1:4175/docs/review/tickets/ticket.html?id=T-R1-273`) or the
proposal directly at 1440.

- **Config switcher** — review bar, *Config*: Conversation / Single / Multiple (the page's type chip
  shows the full type name). It loads
  that type's seeded question content (title, function, time limit, statement, expected output,
  agent copy, rubric set), swaps the page head and the section list. Switching keeps the section you
  are on when the new config has it; otherwise it lands on the section that carries that config's
  control. First load opens Question design (Conversation), Rubric fields (Single prompt) and Answer
  options (Multiple choice). `?config=single` and `?config=mcq` are linkable. A switch resets
  in-progress edits (mock convenience).
- **The Index** — left panel, two levels. Question / Scoring / Agent / Reference are group labels;
  the rows under them open one section each. Arrow keys, Home/End move between rows; the current
  section is highlighted and the group stays visible.
- **Deep links** — `?node=guardrails`, `?node=rubric-fields`, `?node=agent-configuration`, … open a
  section directly; `?tab=scoring` still works and opens the first row of that group.
- **Rubric fields are live** — group tabs (Deliverable / Prompting / Token Efficiency for
  Conversation; Deliverable / Prompting / Token Efficiency for Single prompt) switch the list. The
  pen opens that field's editor in place. Authored fields: Title, Assessment criteria (with the
  Insert control), Scoring rule, Target Value (hidden for `Yes / No`) and Weight; edits sync the
  collapsed row; Add field appends; remove deletes. The five locked Prompting rubrics carry a Locked
  marker and a guidance-only editor (with the Insert control); they have no Remove action and their
  group has no Add field. Removing every authored field shows the product's empty line; the Token
  Efficiency group authors Target token usage against the read-only Session token limit. Editors
  close when another opens.
- **Answer options (Multiple choice) are live** — rebuilt from T-R1-263: *Enable multiple
  selection*, the option list with the letter square filling for a correct option, Correct
  checkboxes, Add option and per-row remove; the header stamp reads `single-select` or
  `multi-select · N correct`. Two or more correct options auto-enable (and lock) multiple
  selection. Remove is disabled at two options; removing re-letters the list. A key with no correct
  option puts Validation at *Not ready* with the blocking reason. The optional **Rationale
  (Optional)** field sits under the list; T-R1-263's *Why this is correct* sub-heading is gone.
- **Reference conversation is live** — Add turn appends a turn; each turn moves up/down and can be
  removed; turns renumber and the move buttons disable at the ends.
- **Save / Save & validate** — right-hand Validation panel, the sticky third column. *Save* shows
  *Saved just now*. *Save & validate* updates the certificate's Issued time and last-validated line
  on Conversation / Single prompt, and on Multiple choice refuses an empty key then reports the
  validated answer key. **Export** is the download icon in the page head; **Archive / delete** is in
  the Configuration plate at the end of Question design. Import config is not on this page.
- **Locked choices** — visual treatment A · Current and files capability A · Inset title are settled
  (round 9); there are no treatment or capability variant switches. Open Agent configuration to see
  the inset-title capability tile; toggling Allow or a format updates its summary.
- **Empty state** — review bar, *Materials*: 2 shared / None. `?sharing=none` is linkable.
- **The Insert control** — on each field the compact **Insert ⌄** button sits above the textarea,
  right aligned. On the Guardrails relevance scope and the Agent system prompt it is visible in the
  section; on Assessment criteria and Question-specific guidance it is inside a rubric field editor,
  so click a field's pen first. Click Insert, hover a row (preview appears beside the picker and
  scrolls), click a row (token inserted at the caret, picker and preview close, focus returns). Esc
  or a click elsewhere closes. Near the bottom of a long form the popover flips above the toolbar
  instead of running off the viewport.
- **What to look at (one sentence):** the three question types are now tryable configuration
  surfaces — switch type, move between sections, open a rubric field and use Insert, re-key the
  Multiple choice answer options, add a reference turn, then Save & validate.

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
- **Each type carries its own content.** Question design and agent copy come from the shipped
  capture/seed for that type. Conversation's rubric model follows the shipped capture: five locked
  Prompting rubrics from `src/lib/conversation-fixed-rubrics.ts` (Prompt Clarity, Context
  Sufficiency, Instruction Structure, AI Output Validation, Audience Defined) plus five authored
  Deliverable fields. Single prompt's groups are renamed **Deliverable (4) / Prompting (4)**; its
  titles come from `admin-config-single` and its Prompting-group rule wording is review copy (the
  repo has no seeded single-prompt rubric) — a content job, not this decision. Multiple choice comes
  from `admin-config-mcq`. Switching type resets in-progress edits; the draft lives in memory only.
- **Rubric editors open one at a time, in the row.** The collapsed row shows the rule/target/weight;
  the pen reveals the editor. Authored fields get Title + Assessment criteria + rule/target/weight
  (with Insert on the criteria); the five locked Prompting rubrics get a guidance-only editor (with
  Insert) and show a Locked marker, no Remove action and no Add field in their group. Target Value
  is hidden for `Yes / No`; the Token Efficiency group uses the shipped target-token-usage copy and
  the read-only Session token limit.
- **The Multiple choice answer options are T-R1-263's UI.** The plate is titled **Answer options**
  (sentence case, as shipped; there is no *Answer dimensions* section), the list replaces the old
  four boxed forms, and the optional field is labelled exactly **Rationale (Optional)** — the
  *Why this is correct* sub-heading is dropped per the issuer. Multiple selection follows the key
  (auto-checked and locked at two or more correct), and the `single-select` / `multi-select · N
  correct` stamp is the header state.
- **Rationale and Expected output both stay for now.** The Rationale (from T-R1-263) is examinee-
  facing after answering; the shipped Expected output is still in Multiple choice Question design,
  so the page carries an inline review note flagging the overlap — T-R1-263 retired Expected output
  for Multiple choice in favour of the Rationale. Say which one should stay.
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
- **No scoring plate in the config views.** The per-Question scoring dimensions plates are removed;
  the assessment-wide Deliverable / Prompting / Token Efficiency split (45 / 45 / 10 default) is
  owned by T-R1-242 and specified in `docs/specs/assessment-owned-scoring-and-attempt-policy.md`.
  Multiple choice's fixed Output 100 card goes with it.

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
8. **Rubric copy per type.** Conversation now follows the shipped locked five (Prompt Clarity,
   Context Sufficiency, Instruction Structure, AI Output Validation, Audience Defined) plus five
   authored Deliverable fields. Single prompt's groups are Deliverable / Prompting with titles from
   the captured view; its Prompting-group rule wording is review copy because the repo has no seeded
   single-prompt rubric. Confirm the vendor-invoice wording before implementation — a content job,
   not this decision.
9. **Multiple choice now carries both Rationale and Expected output.** The Rationale (T-R1-263's
   optional field, examinee-facing after answering) repeats the shipped Expected output in Question
   design; T-R1-263 retired Expected output for Multiple choice in favour of the Rationale. The
   proposal keeps both and flags the overlap inline — say which one should stay.
10. **Is any interaction still missing?** The three types are editable (rubric fields, answer key,
   reference turns, save/validate). Persistence, actual validation runs and real import/export are
   out of the mock: Save and Save & validate only report the seam. Name the next interaction to
   demo if one matters.

## Verification

Playwright, headless Chromium, against the proposal directly at 1440 × 1000 and against
`tickets/ticket.html?id=T-R1-273` (1390 px iframe): 46 round-8 assertions, zero console/page errors,
plus the round-7 core/interaction/editor passes (unchanged by this round's markup and JS edits).
Round 8 covered:

- the shell DOM is exactly `Index | section | Validation`; the Validation rail is the right-hand
  third column and is sticky; the Index is sticky, its top is aligned with the shell top and the grey
  column runs the full page height; the `1 of 6` hint follows the open section;
- three columns hold at 1390, 1280, 1180, 1120 and 1090; no horizontal overflow at 1440, 1280, 1024,
  900 or 390; the rail stacks below 1080 and the Index becomes a horizontal strip below 1024;
- the page head and config-actions variant switches are gone: Export is the page-head icon (and
  reports the seam), the Configuration plate holds Archive / delete only, Page head is compact;
- the four files-capability designs switch; C's deliverable preview follows the checked formats and
  collapses to the empty state when the capability is off; the summary reports the state;
- the four visual treatments switch with identical layout and no overflow;
- the Insert picker still opens, previews and inserts at the caret; the sticky Index and rail sit
  immediately under the sticky review bar while scrolling;
- each config's sections, page title, type chip and Index hint update on a type switch.

- the page loads with no errors in a tab and in the ticket viewer, no horizontal overflow at 1440,
  1280 or 1024;
- each config exposes exactly its sections and each `?node=` opens exactly one panel with the nav
  selection in step; Conversation and Single prompt have no Answer options row (Multiple choice
  does), including with scripting disabled;
- the active section has no top border, so no black rule draws under the page's orange line;
- the config switcher keeps the current section when present, otherwise lands on the control
  section, and loads the type's own title/function/time/statement/expected/agent copy and rubric
  set (Conversation vs Single prompt vs Multiple choice);
- rubric fields: group tabs switch; the pen opens/closes a field editor and closes the previous one;
  the authored editor's Assessment-criteria Insert and the locked editor's guidance Insert open the
  picker, preview on hover and insert at the caret; rule/title/target/weight edits sync the collapsed
  row for authored fields; Target Value hides for `Yes / No`; Add field appends to authored groups;
  remove deletes authored fields; the locked Prompting rows have no remove and their group no add;
  the Token Efficiency group shows the goal input and read-only session limit and hides Add field;
- the token-bearing fields all use the same picker with the capped scrolling preview — Guardrails
  relevance scope, authored Assessment criteria, locked-rubric Question-specific guidance and the
  system prompt in Conversation; Assessment criteria only in Single prompt; Esc and outside click
  close it; the empty state (`?sharing=none`) keeps the question variables insertable;
- Multiple choice: add option (lettered E), remove (disabled at two, list re-letters), Correct
  toggling fills the letter square, two-or-more correct auto-checks and locks multiple selection and
  updates the stamp, zero correct puts Validation at Not ready and shows the warning, Save & validate
  refuses an empty key and reports a valid one;
- Reference conversation: add turn, move up/down reorder, remove, renumber, end buttons disabled;
- Save shows *Saved just now*; Save & validate updates the replay certificate time/line;
- arrow-key / Home / End navigation moves between the visible Index rows;
- the sticky Validation panel keeps the Save actions in view while the main column scrolls.

Screenshots are in `proposal/captures/`.

## Unresolved / caveats

- Round 5 moves scoring weights and Attempt policy to the Assessment (T-R1-242). The data-model
  consequences — storage, defaults, publish snapshot, migration of the existing per-Question
  weights/policy — are recorded in `docs/specs/assessment-owned-scoring-and-attempt-policy.md`;
  nothing in this mock defines them.
- The preview floats over the field while open (round-1 decision 2). If the issuer reads that as
  hiding the caret, the alternative is a two-column picker (`data-design="B"`) that pushes the
  preview into the same popover — a one-line design change, not a rebuild.
- The popover flip above the toolbar is an addition beyond the brief; it only triggers near the
  viewport bottom.
- Visual treatment A · Current is chosen: no colour/type treatment ships from this ticket. The mock's
  B/C/D explorations stay in git history only.
- Below 1080 px the Validation rail stacks under the section, and below 1024 px the Index becomes the
  horizontal strip. That is the product's own responsive behaviour, not a desktop regression.
- Import / Export / Archive stay static, and Save / Save & validate only simulate the seam — this
  ticket decides the Insert control, the navigation and the editing surface, not persistence or the
  real validation pipeline.
- Draft edits live in memory: moving between sections keeps them, switching question type resets the
  seeds. That is a mock convenience, not product behaviour.
- Removing every rubric field in a group keeps the Add field action in the plate head (and the Index
  count updates), so the group is recoverable.
