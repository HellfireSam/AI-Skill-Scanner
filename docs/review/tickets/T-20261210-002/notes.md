# T-20261210-002 — Conversation rubric model: five locked rubrics and opt-in question context

**Ticket:** `T-20261210-002` · consideration · target `both` · issued by HellfireSam.
**Proposal screens:**
- [`proposal/scoring-config.html`](proposal/scoring-config.html) — the Config View, **Scoring** tab, for
  `operations-fix-prioritisation-evidence`. Conversation group by default; the group tabs switch to
  **Deliverable** (`?group=output`) and **Token Efficiency**. The review bar carries the two design switchers
  and the state controls:
  - **Rubric row** — `A · Inline ledger` (default, recommended), `B · Metric stack`, `C · Record line`
    (`?row=A|B|C`).
  - **Material insertion** — `A · Floating picker` (default, recommended), `B · Two-column dropdown`,
    `C · Type-ahead` (`?insert=A|B|C`).
  - **Insertion state** — `Closed`, `Picker open`, `Inserted`, `No shared materials`
    (`?state=closed|picker|inserted|empty-materials`; `?state=preview` also opens the hover preview).
  - **Deliverable** — `Authored (2)` (default; two editable example rows) and `Empty (0)` (the
    no-default state with its blocking reason; `?deliverable=authored|empty`).
- [`proposal/session-report-scoring.html`](proposal/session-report-scoring.html) — a stored Session report,
  **Scoring** section, showing the five Conversation rows and the two authored Deliverable rows, one expanded
  Conversation row with the shared question context and its Prompting tips. Its field rows use the
  **default direction A** row language.
**Open it:** `npm run review:serve`, then Ticket board → T-20261210-002, or
`http://127.0.0.1:4175/docs/review/tickets/T-20261210-002/proposal/scoring-config.html`.
Add `?chrome=0` to hide the review bar (the verification screenshots use it); add `?chrome=0` to see the product
surface alone. Proposal annotations are marked with a **Proposal annotation** label and never read as shipped
copy.

**Backend-shaped decisions:** the assessor payload/protocol change is specified separately in
[`docs/specs/assessor-context-gating.md`](../../../specs/assessor-context-gating.md). This ticket reviews the UI surface only;
the spec is the decision of record until it is implemented and captured in an ADR.

## The model

1. **Five compulsory Conversation rubrics**, binary **Yes / No**, **weight 1 each — 1 : 1 : 1 : 1 : 1**:
   1. *Clarifies the goal before asking for work* — the goal and intended use are stated in the first Turn that
      asks for work; a goal stated after work has begun does not satisfy the field.
   2. *Defines the audience and format* — names who will read/use the deliverable and specifies the format,
      sections, length or layout it must take.
   3. *Iterates and refines on a previous reply* — at least one later Turn builds on the previous reply with a
      specific refinement or correction request.
   4. *Questions or verifies a load-bearing claim* — challenges a claim/premise/inference, or asks the agent to
      check or source a figure the deliverable depends on.
   5. *Corrects the planted error using the Materials* — identifies a claim contradicted by the provided
      context and states the correction or the evidence that contradicts it.
   Titles, descriptions, order and weight are **locked in the Scoring tab** and have no edit, remove or reorder
   actions (the mock shows the Locked marker and read-only rows). They are **data-owned** as a versioned
   platform default, not code constants.
2. **Optional per-rubric “Question-specific guidance” box.** It is the only per-Question part of the five.
   - **Empty** — the assessor receives the locked description and the conversation. No problem statement and no
     materials.
   - **Plain text** — the assessor receives the description and the guidance. Still no statement/materials.
   - **Identifiers inserted** — `{{questionContext}}`, `{{materials}}` and exact material titles
     (`{{Vendor policy}}`, `{{Client email}}`) expand in that rubric’s instructions, so exactly the inserted
     content reaches the assessor. The mock shows empty (rubrics 1–3), a materials insertion (rubric 4) and a
     statement + Client email insertion (rubric 5), with a resolved “Shares with the assessor” line and the
     quiet **Likely to need question context** hint on rubric 5.
   - The box never changes the binary rule, weight or validation, is never shown to the examinee, and editing
     it appends a new configuration version and drops Ready.
3. **Deliverable has no default rubric.** The five seeded Deliverable fields are retired. A new Conversation
   starts with **zero** Deliverable fields; the admin adds the exact criteria for the case through the shared
   rubric editor (Title, Assessment criteria with the insertion toolbar, Scoring rule Yes/No · Full at target ·
   Zero at target, Target Value where the rule uses one, Weight). **Ready/Validation requires at least one
   Deliverable field**; every configured field must still be elicited by the Reference Conversation. The review
   bar’s **Deliverable** switch renders both states: `Authored (2)` shows two editable example rows under the
   chosen row design (grip, pencil, remove), and `Empty (0)` shows the no-fields state, the blocking reason, the
   **Not ready** rail and the Add-field editor. The mock defaults to `Authored (2)` so the editable row language
   is always visible; the empty state is one click away.
4. **Unchanged.** Dimension weights **Deliverable 45 / Conversation 45 / Token Efficiency 10**; Token Efficiency
   stays computed with no rubric fields; the weight-renormalised field/dimension/total arithmetic, the three
   authorable scoring rules, Attempt Policy and Validation gates are untouched.

## Rubric field row design — three directions (ticket A)

The five locked rows and the editable Deliverable rows share one row language, adapted from the already-approved
**#228 Rubric rule row — Direction A**. The review bar switches the whole page between three directions; the
default is **A**.

- **A · Inline ledger (recommended).** The head is one row: index/grip, title, the **Locked** marker on the five
  compulsory rows, then the metadata group at the right edge. The group is three quiet pairs with faint 12px
  labels above regular 13px tabular values (`Scoring rule Yes / No`, `Target —`, `Weight 1`), separated by
  hairlines. A Yes / No rule keeps its Target slot and prints `—`, so the group’s right edge is stable between
  rows. The description sits below the title, aligned to the title’s left edge; the guidance editor (or the
  Deliverable Assessment criteria) follows beneath it. Editable rows add the drag grip, pencil and remove actions
  at the far right; locked rows have no reorder/edit/remove actions.
- **B · Metric stack.** Values first at 15px tabular, labels underneath at 11px, and the metadata group closed
  under a **2px ink rule** at its right edge. It reads as a scorecard strip: the numbers are the scannable
  thing and the rule gives the metadata a block. The risk is that three larger numbers per row compete with the
  title for attention.
- **C · Record line.** The head is only index/grip, title and the Locked/edit actions. The metadata moves out of
  the head into a quiet full-width footer beneath the description/guidance: a three-column
  `Scoring rule · Target · Weight` grid with faint labels above values, closed by a 1px hairline. Every row ends
  with the same record strip, so a long rubric reads as a document entry and the head stays calm; the risk is
  that the record is further from the title when the description or guidance is long.

**Recommendation: A · Inline ledger.** It is the approved #228 direction, gives the title the loudest weight,
keeps the three facts in one stable group at the right, and survives both the locked and editable row shapes
without special-casing. B remains useful if the metadata should read as a scorecard; C if the head should be a
pure title line and the metadata a record footer.

- The title/description/guidance alignment is identical in all three; only the metadata placement and treatment
  change.
- The locked rows carry no drag/edit/remove actions and cannot be reordered; the two Deliverable example rows
  keep grip, pencil and remove.
- The report’s stored field rows adopt the same A language: title on the left, faint label/regular-value metadata
  (`Scoring rule · Target · Weight`) on the right with the percentage last, then the overview/description below.

## Material insertion — three directions (ticket B)

The always-listed identifier chip row is retired. Every guidance box on the five rubrics, and the Deliverable
**Assessment criteria** editor (a new field’s criteria and the two example rows), uses **one shared insertion
interaction**. The review bar switches between three directions; the default is **A**.

- **A · Floating picker (recommended).** A compact insertion toolbar sits above the editor with one **Insert**
  button. It opens a floating popover anchored to the button, grouped **Materials** (only materials shared with
  the agent — each title, kind and a one-line lead) and **Question variables** (`Problem statement` inserting
  `{{questionContext}}`, `Materials` inserting `{{materials}}`). Hovering or focusing a material row opens a
  second floating content window showing the exact value that will be inserted (statement or full material text,
  scrollable, capped); clicking a row inserts the identifier at the saved caret, closes the picker, returns
  focus and leaves the caret after the token. No layouts shift while the picker is open.
- **B · Two-column dropdown.** One Insert control opens a wider anchored panel with a persistent left list
  (Materials, then Question variables) and a persistent right preview pane showing the selected row’s full
  content. Selecting a row changes the preview; the foot **Insert selected** action (or clicking a row’s insert
  affordance) inserts it. **Chosen behaviour: the panel stays open after inserting** so several identifiers can
  be added in a row; Escape, the close control or clicking outside dismisses it.
- **C · Type-ahead.** Typing `{{` in an editor (or clicking Insert) opens an inline autocomplete list anchored
  near the caret, grouped and filterable as you type; a filter field mirrors the typed query. Each result carries
  a one-line preview and the selected result shows a compact preview strip at the foot. Enter or click inserts
  and closes; Escape dismisses. It is the boldest interaction and needs the most implementation care for caret
  positioning and keyboard access. (The mock computes caret coordinates with a hidden mirror element; it is
  approximate inside a scrolled textarea.)

**Recommendation: A · Floating picker.** It is the approved #273 revamp, keeps the editors flat and quiet, and
is the least risky for both pointer and keyboard users. B is useful when the author wants a permanent preview
while comparing materials; C for expert authors who compose mostly by typing.

- **Empty state.** With no materials shared with the agent, Insert still opens: the Materials group shows
  “No materials are shared with the agent. Turn on “Shared with agent” for a Material in the Question tab to
  insert it here.” and only Question variables are offered; the toolbar notes “No materials shared with the
  agent — question variables only”. The review-bar **No shared materials** state renders this.
- **One interaction.** The Deliverable Assessment criteria uses the same picker and the same insertion path as
  the guidance boxes; there is no second component.
- **Mock scope.** The picker’s list, hover/focus preview, caret insertion, filtering and the three design
  variants are plain HTML/CSS/JS with no external library. A real implementation would use a positioning
  primitive (e.g. Floating UI or React Aria’s overlay/popover) for the anchored popover and the caret-anchored
  list, and the store’s existing textarea/caret utilities; those are implementation choices, not part of the
  mock.
- **States.** Review bar: **Closed**, **Picker open** (opens on rubric 5), **Inserted** (inserts a token into
  rubric 5 and returns focus), **No shared materials** (empty materials group); the picker-open and hover-preview
  states are also available via `?state=picker` and `?state=preview`.

## Judge / assessor payload change (implementation-critical)

Today `prepareConversationJudgePayload` puts the Question’s `statement` and **every** material into the judge
payload (`configuration.statement`, `configuration.materials`) and sends each field’s rendered `description`
(rendered through material-title substitution). Under this model that global context is removed:

- The payload carries **no global statement or materials**. Each judged field carries **its own resolved
  instructions** — the locked description plus, when the guidance box is filled, the guidance with its
  identifiers expanded to the statement/material content the author chose. Deliverable fields keep carrying
  their authored Assessment criteria, with identifiers expanded the same way.
- The judge prompt/protocol must state that absent field-level context is not an invitation to infer the case:
  if a field needs no context it is judged from the conversation; if a context-dependent field has no context,
  the verdict is **not elicited** with a reason rather than a guess. This likely needs a protocol version bump
  (v4 → v5) and a worker (`judge_engine.py`) field-spec change.
- **Committed fixtures:** the replay fixtures under `data/conversation-assessment-fixtures/` and the recorded
  judge payloads embed the old global `configuration.statement`/`materials`. They must either be regenerated or
  the replay path must tolerate the new shape before the parity/replay suites run green. This is the largest
  implementation risk in the ticket and should be its own step.
- The Validation replay uses the same payload builder, so a validated Reference Conversation and live scoring
  stay on one contract.

## Data ownership and the future defaults portal

- The five titles/descriptions/order/weight seed as a **versioned platform default**; each Question snapshots
  the default into its configuration version so historical evidence stays explainable.
- The Scoring tab renders the default **read-only** now. The future centralised defaults portal (#236–#238)
  edits the default record with an actor and a new version; the Scoring tab then renders the new wording and no
  code change or deploy is needed. Per-Question, only the guidance box is authorable.
- The current “Browse defaults” 4D library is not offered for the Conversation dimension under this model (the
  five are the complete set); Deliverable fields are case-authored and are not offered there either.

## Migration

- Existing Questions **keep their stored rubric fields** as authored revisions; nothing is rewritten in place
  and their stored Attempts/Validations score exactly as before. Historical pinned configuration versions keep
  rendering with the fields they froze.
- Only **new** Questions start from the five locked Conversation rubrics with zero Deliverable fields.
- A Question created before this change that is re-authored later moves to the new shape on its next save.

## Implementation outline

1. Seed the five-rubric platform default (data record with version + actor; a locked marker resolved from the
   default, not from editable field rows).
2. Scoring tab: render the locked Conversation rows with the optional guidance editor and identifier chips;
   remove add/remove/reorder/edit for the group; Deliverable empty state + Add field; Ready gate requires one
   Deliverable field.
3. Persist the per-field guidance inside the configuration version and include it in the instrument hash so an
   edit drops Ready and creates a version; keep it out of the examinee surfaces.
4. Judge payload/protocol v5: drop global statement/materials; send per-field resolved instructions; update the
   worker prompt and the not-elicited rules; regenerate or version the committed fixtures.
5. Session report: render the five rows, the shared “Question context shared” excerpts (statement / material
   name + resolved text), the empty-context sentence, the Scoring criteria/evidence/tips blocks. Do not print
   raw identifiers on the assessor-instruction row; show which identifier was inserted as provenance.
6. Tests: Ready gate for zero Deliverable fields; locking (no mutation route); guidance hashing/versioning;
   payload carries no global context; report renders both empty and shared states; run `test:scoring`,
   `test:session-report`, the conversation fixtures and the acceptance journey.

## Open questions

1. **Locked wording.** The five descriptions in this proposal are the proposed verbatim text; confirm before
   the default is seeded, because every current Question snapshot will carry them.
2. **Guidance limit.** Proposed 0–600 characters, plain text with identifiers; should it be longer, or render
   markdown like Assessment criteria?
3. **Context-dependent hint.** “Likely to need question context” on rubric 5 is advisory only. Should a Question
   with an empty box on a context-dependent rubric be blocked from Ready, or left to the not-elicited Validation
   failure (recommended: leave it to Validation)?
4. **Report wording** for the shared-context block (“Question context shared”) and for the empty case (“No
   question context was shared”) — proposed strings, not approved copy.
5. **Deliverable migration.** Should existing seeded Questions keep their current Deliverable fields untouched
   (recommended) or be re-authored to the new blank model for the pilot demo?
6. **Guidance on existing questions.** When a legacy Question is re-saved, does it inherit the five locked
   rubrics and lose its old Conversation revision (proposed), and how is that shown in its configuration
   history?
7. **Row design direction.** Confirm **A · Inline ledger** as the shipped row language; B (metric stack) and
   C (record line) are shown for comparison. Should the `—` stay in the Target slot on Yes / No rows (keeps the
   right edge stable) or should Target be hidden on those rows?
8. **Insertion direction.** Confirm **A · Floating picker**; for **B**, is “stays open after inserting” the right
   behaviour (chosen so several identifiers can be added in one pass)? For **C**, is caret-anchored type-ahead in
   scope for the first implementation, and should it also match on typed `{{…}}` as well as filtered text?
9. **Picker search / last-used.** Should the picker gain a search field once more materials are shared with the
   agent, and should it open on the last-used material? Neither is in the mock.
10. **Hover preview on touch/narrow.** Direction A’s content window needs a tap equivalent on touch devices
   (the preview pane in B and the strip in C already work there). Should A fall back to B’s inline pane below
   760px, or open the content window on first tap and insert on second tap?

## Files

- `proposal/scoring-config.html` — Config View, Scoring tab: locked five with the three row designs, shared
  insertion toolbar and three insertion directions, “What the assessor receives”, Deliverable authored/empty
  states + Add-field editor, Validation rail state, proposal annotations.
- `proposal/session-report-scoring.html` — Session report, Scoring: 91/100 stored example, 45/45/10 table, two
  authored Deliverable rows, five Conversation rows in the direction A language, expanded “planted error” row
  with shared statement + Client email excerpts and Prompting tips, empty-context hints on collapsed rows.

## Verification captures

The verification screenshots for this revision are kept in `/tmp` only (per the review brief). They were
captured with Playwright at `http://127.0.0.1:4175`, inspected with `read_image`, and all reported zero
horizontal overflow and zero console/page errors:

- `/tmp/t2-ev-row-A.png`, `/tmp/t2-ev-row-B.png`, `/tmp/t2-ev-row-C.png` — the three row designs (locked five,
  full page, `chrome=0`).
- `/tmp/t2-ev-ins-B.png`, `/tmp/t2-ev-ins-C.png`, `/tmp/t2-prev-A.png` — the three insertion directions with
  the picker open (A also shows the hover content window).
- `/tmp/t2-ev-inserted.png` — the inserted state (rubric 5 gains `{{Vendor policy}}`, focus and caret return to
  the editor); `/tmp/t2-empty.png` — no shared materials.
- `/tmp/t2-ev-deliv-empty.png` — Deliverable empty state with the blocking reason; `/tmp/t2new-deliv.png` — the
  authored state with the two editable rows.
- `/tmp/t2-ev-report-1440b.png`, `/tmp/t2-ev-report-390b.png` — the report field rows in the direction A
  language at desktop and narrow.
- `/tmp/t2-ev-bar.png`, `/tmp/t2-ev-390.png` — the review bar (all switchers) and the narrow config page.

## Evidence captures

Every image below was captured from the final HTML at 1440×1200 full-page unless noted:

- `T-20261210-002-row-a-1440.png`, `-row-b-1440.png`, `-row-c-1440.png` — the three rubric-row directions.
- `T-20261210-002-insertion-a-1440.png` — floating picker open on rubric 5 with the hover content window.
- `T-20261210-002-insertion-b-1440.png` — two-column dropdown with persistent preview pane.
- `T-20261210-002-insertion-c-1440.png` — type-ahead opened from the caret.
- `T-20261210-002-deliverable-empty-1440.png` — Deliverable group empty state and Add-field editor.
- `T-20261210-002-report-1440.png` — Session report evidence with the row-A metadata language.
- `T-20261210-002-config-390.png` — narrow Scoring tab.

## Client review round 3 — decisions applied

**Chosen:** inline ledger rubric rows (A) and the two-column material dropdown. The client
also asked for a lighter row treatment and two further directions to choose from, so the row
switcher now offers **A · Inline ledger (chosen)**, **B · Hairline list** and **C · Minimal
inline**; B and C remove the remaining bounding boxes (A itself also lost the outer list box
and the bordered guidance card).

Other changes in this round:
- Removed the two large proposal-annotation blocks (compulsory-rubric explainer and the
  Deliverable no-default explainer).
- Removed the per-row **Locked** chip, the “Conversation · 5 rubrics · locked” group heading
  and the “Conversation locked” rail chip.
- Removed “per Question” next to **Optional**, “Materials and question variables” next to the
  Conversation Insert buttons, “The rule the assessor applies to the Submission” next to the
  Deliverable criteria Insert buttons, and the two “Shares with the assessor” lines.
- Insert toolbars are right-aligned in both the guidance and Assessment-criteria heads.
- Material insertion is the chosen two-column dropdown: click a material row to insert at the
  caret (no “Insert selected” action); the panel stays open for more insertions.
- **Token Efficiency** now shows the built **Session token limit** control (100,000 default,
  “Caps the whole Session, hidden reasoning included”) with a note that the dimension is
  computed against it.

### Evidence captures (round 3)
- `T-20261210-002-row-a-1440.png`, `-row-b-1440.png`, `-row-c-1440.png` — the three row designs.
- `T-20261210-002-insertion-b-1440.png` / `-insertion-b-inserted-1440.png` — two-column dropdown open, then click-to-insert.
- `T-20261210-002-token-efficiency-1440.png` — the Token Efficiency group with the Session token limit control.
- `T-20261210-002-deliverable-empty-1440.png`, `-report-1440.png`, `-config-390.png`.

## Client review round 4 — decisions applied (supersedes round-3 row directions)

1. **Validation-rail proposal annotation removed.**
2. **Token Efficiency now uses the built limit UI:** an editable **Target token usage** field
   and a greyed, read-only **Session token limit** box (100,000 · “set on the Agent tab”) with
   the note “The target must be less than or equal to the session token limit”. The scoring
   formula lives behind the ⓘ info tooltip.
3. **New rubric-row directions for both groups (Conversation and Deliverable), in sync:**
   - **A · Inline ledger** — the current ledger: hairline rows, right-aligned metadata, borderless guidance.
   - **B · Editorial** — serif rubric titles, the number set in the margin, metadata as one quiet run under the title, guidance as a plain lined field. Boldest in tone without adding chrome.
   - **C · Record rail** — content on the left and a narrow vertical metadata rail on the right (Scoring rule / Target / Weight), separated by a hairline; editable Deliverable rows keep pencil/remove at the rail’s top.
   - **D · Compact focus** — one line per rubric; click a row to expand its description and guidance. Best for scanning the five fixed rubrics at page scale.

### Evidence captures (round 4)
- `T-20261210-002-row-a-1440.png` … `-row-d-1440.png` — the four row designs.
- `T-20261210-002-token-efficiency-1440.png` — target + read-only session limit + formula tooltip.
- `T-20261210-002-insertion-b-1440.png` / `-insertion-b-inserted-1440.png` — two-column dropdown, click-to-insert.
- `T-20261210-002-deliverable-empty-1440.png`, `-report-1440.png`, `-config-390.png`.

## Client review round 5 — read/edit model applied

- **Inline ledger is the chosen row style.** The row-design switcher and the B/C/D alternatives are
  removed; the page always renders the inline-ledger language for both Conversation and Deliverable.
- **Rubric fields are read-only by default.** No insert toolbar and no editable boxes are visible.
  Each row has a pencil action; clicking it opens that row's edit view.
- **Edit view.** The title (Deliverable only), Assessment criteria / question-specific guidance and
  the rule/target/weight controls become editable with normal bounded inputs; the Insert toolbar is
  available there. Done closes the edit view, Cancel restores the previous values. Conversation
  titles and descriptions stay fixed; only their question-specific guidance is editable.
- **Add-field editor is collapsed** until **Add field** is clicked; its Insert toolbar lives inside
  that editor and a Cancel control closes it.
- Removed “Insert material identifiers where the criterion needs the case facts”.

### Evidence captures (round 5)
- `T-20261210-002-rubric-fields-readonly-1440.png` — five conversation rows at rest, pencil only.
- `-rubric-fields-editing-1440.png` — one row in edit view with bounded guidance input, Insert, Done/Cancel.
- `-deliverable-readonly-1440.png` / `-deliverable-editing-1440.png` — the authored fields before and in edit mode.
- `-add-field-1440.png` — the collapsed new-field editor opened.
- `-token-efficiency-1440.png`, `-insertion-b-1440.png`, `-insertion-b-inserted-1440.png`, `-report-1440.png`, `-config-390.png`.
