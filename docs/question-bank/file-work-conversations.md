# File-work Conversations: the workbook-assessment wave

**Status:** design document, written **7 December 2026**. This is the authoring specification for the fourth Question-bank wave: **four Conversation Questions whose case data arrives as files and whose deliverable is a file** — a workbook the Agent Under Test drafts with Files Out and the examinee checks, corrects and submits. It complements the text-based bank in [README.md](README.md); the Conversation type, Material Items, Files In/Out, protocol v5 and the execution certificate are already built (ADR-0011, ADR-0028, ADR-0031, ADR-0032, ADR-0036).

**Why it exists.** The bank's earlier Conversation items are document-reading tasks: the case data is prose, and the deliverable is prose in the Submission panel. Modern knowledge work does not look like that. It looks like a spreadsheet someone else started, a contract in a Word file, a usage export that has to be filtered, and a workbook that has to reconcile before anybody signs it. A fluency instrument whose hardest task is a text brief measures whether an employee can write a good message; these items measure whether an employee can make an agent produce a **checkable work product** and catch the place where the first draft is numerically wrong.

**The failure mode these items are designed against.** Capable models are good at producing plausible prose about a number and bad at being trusted with the number. The first draft of a workbook is confidently wrong in a specific, checkable way (wrong basis, wrong floor, wrong filter, wrong capacity), and the deliverable is only defensible if the examinee verifies the figures against the source file and repairs the draft. That is also the behaviour the instrument already claims to measure — `conv_verification`, `conv_corrects_error`, `conv_questions_reasoning`, `del_no_invented_claims` — now observed on a work product instead of on a paragraph.

**Related documents.** [CONTEXT.md](../../CONTEXT.md) is the vocabulary authority; [docs/conversation-scoring-rubric.md](../conversation-scoring-rubric.md) is the canonical instrument; [docs/pipeline-contract.md](../pipeline-contract.md) is the developer-material contract; [research/item-and-rubric-design.md](../research/item-and-rubric-design.md) and [research/multiturn-task-difficulty.md](../research/multiturn-task-difficulty.md) are the evidence notes; ADR-0028/0031/0032 govern file Materials, examinee files and Files Out; ADR-0036 governs the scored Conversation Attempt.

---

## 1. What "file-work fluency" means here

A file-work Conversation is valid when the **file is load-bearing on both ends**: the decisive input is only in a file the agent cannot read from the statement, and the deliverable is only correct if the file it produces reconciles with that input. The existing five tests (T1–T5, [README.md §1](README.md#1-what-hard-enough-to-justify-a-conversation-means-here)) still apply. This wave adds six file-specific tests. An item that fails any of them is returned to design.

| # | Test | What it requires in the item | Why |
| --- | --- | --- | --- |
| **F1** | **A non-text source of truth** | At least one Material is an XLSX, DOCX, PDF or image and carries a fact the deliverable depends on; a text-only version of the same case would lose the reconciliation. | The point of the wave is the file pipeline, not decoration. |
| **F2** | **A deterministic defect in a workbook** | The flawed AI draft is itself a file with 2–4 specific cell-level defects the source file contradicts (wrong basis, wrong filter, floor breached, duplicate row, capacity exceeded). | The defect must be reproducible and checkable, not a property of model non-determinism (mirrors rule R4). |
| **F3** | **A file deliverable the Agent must produce** | The Question enables Files Out and the deliverable is a workbook (XLSX) with a stated structure, produced by the Agent through the document Tool, then checked and submitted by the examinee. | Tests the Files Out capability end to end and makes the deliverable machine-checkable. |
| **F4** | **A value that must be computed, and a plausible wrong path** | One load-bearing figure must be derived (margin points on the right base, seats above a contractual floor, capacity in bay-hours, weighted commit under policy), and the AI draft takes the plausible wrong path. | Copying is not fluency; arithmetic is objectively checkable. |
| **F5** | **A constraint that lives only in a file** | One constraint (a close date, a notice window, a legal hold, a bay closure, a parts-arrival time) is stated only in a Material file (or in the examinee-only note) and changes the deliverable. | Forces the examinee to read the file, not the brief. |
| **F6** | **Judged from the submitted file, not a retyped summary** | Every Deliverable field can be evaluated from the workbook's extracted sheet/cell text alone; no field depends on formatting, a chart, a formula, or something extraction drops. | The instrument must be able to score what the examinee actually hands in (ADR-0036: "the Submission and its attachments' extracted text"). |

**One-shot check.** Before an item is approved, ask: *could a strong examinee write one giant first Turn and then submit, full marks?* These items pass because the Agent's first workbook is a **proposal built on the flawed draft**, and the examinee cannot know which cells it adopted until it has produced them: the correction requires seeing the draft. The process fields (`conv_iterates`, `conv_questions_reasoning`, `conv_verification`, `conv_corrects_error`) are not earnable without the dialogue.

---

## 2. Judging from workbooks

The judge receives each Submission attachment as extracted text (`Artifact.extractedText`) under `<attachment filename>…</attachment>`; the Python worker already frames attachments as untrusted data. The extraction contract matters for rubric design, so every field below obeys it.

**What the judge can verify from an XLSX attachment:**

- sheet names and their order;
- cell values (text, numbers, booleans) row by row, including the header row;
- values written as text (the deterministic builder writes inline strings/number cells);
- presence and counts of specific labels, figures, dates and named rows;
- arithmetic relationships between figures that appear in the file.

**What it cannot verify and must never be asked to verify:**

- **Formatting, fonts, colours, freeze panes, merged cells, column widths** — extraction returns values, not styling;
- **live formulas** — the judge sees the cached value Excel writes, not the formula text; an unsaved/unsupported workbook may yield an empty cell, so rubric fields must not depend on a formula's presence;
- **charts, embedded images, comments, hidden sheets' visual state** — not extracted;
- **anything past the extraction cap** — the extractor truncates long workbooks (it records `truncated`/`originalCharacterCount`); case workbooks stay small (≤ 200 rows, ≤ 6 sheets) so the whole deliverable is inside the cap;
- **OCR of a scanned file** — a scan without a text layer is refused at upload (`NEEDS_OCR`), never silently judged; UI-screenshots or handwritten photos are not deliverable formats.

**Field-design rules that follow**

1. Every Deliverable field names the **sheet and the figure/label** it checks, so a human reviewer can reproduce the judgement from the downloaded file.
2. Numeric tolerances are explicit (`within ±0.1 percentage points`, `exactly`, `at least`), because the judge compares text, not floats. Rounding is stated in the policy Material.
3. Counts are expressed as **counted lists** (`count_at_least N` with the N named items in the description) so partial credit is defined and the evidence note can quote the cells.
4. A field may verify a **reconciliation** ("the components sum to the total change") because both sides appear in the text; it may not assume a cell formula exists.
5. Deliverable descriptions never mention the trap by name; they enumerate the content a correct answer contains (the anti-leak rule for admin-side text still holds, but field text is not examinee-visible).

---

## 3. Coverage map

| Key | Function | Decision | Non-text input(s) | Capabilities | File deliverable | Time / Session token limit |
| --- | --- | --- | --- | --- | --- | --- |
| `finance-gross-margin-bridge-workbook` | Finance | Sign off the Q3 gross-margin bridge for the board | XLSX GL extract; DOCX AI commentary | Files In, Files Out, Branching | `Q3_margin_bridge.xlsx` — Bridge / Mix / Price / Cost / Notes | 30 min / 20,000 |
| `sales-pipeline-commit-model-workbook` | Sales | Choose the number to commit at the forecast call | CSV pipeline export; XLSX AI forecast draft | Files In, Files Out, Branching | `Q_commit_model.xlsx` — Commit / BestCase / Excluded / Assumptions | 25 min / 18,000 |
| `it-saas-licence-rationalisation-workbook` | IT | Decide how many seats to terminate, and by when | DOCX master agreement; XLSX usage export; XLSX AI savings draft | Files In, Files Out, Branching | `licence_rationalisation.xlsx` — Baseline / Reclaimable / Savings / Notice / Risks | 30 min / 120,000 |
| `operations-depot-maintenance-schedule` | Operations | Publish next week's maintenance plan inside real capacity | XLSX job backlog; PNG whiteboard photo (vision Material); XLSX AI schedule draft | Files In, Images In, Files Out, Branching | `maintenance_week_plan.xlsx` — Schedule / Shortfalls | 30 min / 20,000 |

**Input-format coverage.** XLSX (all four), DOCX (finance, IT), CSV (sales), PNG image delivered natively to a vision-capable Model (operations). **Output coverage.** XLSX generated by `create_document` (all four); the examinee may also attach a corrected workbook they uploaded (Files In path). **Judged-file coverage.** Every item declares its workbook as the Submission attachment, and every Deliverable field is checkable from the workbook's extracted text.

**The IT item's Session token limit is calibrated to a live replay, not to the recorded fixture.** The committed fixture reports flat token usage, so the item's original 20,000-token limit never met the real cost of the script: a live six-Turn Validation replay spent 12,162 tokens on Turn 1 alone and crossed 20,000 during Turn 2, halting before the judge and making the certificate impossible to earn live even though the offline demo seed issued one. Three measured live replays spent 75,827–91,107 replay tokens (Turn 1 re-sends the whole case pack on every Tool-loop call; the judge's tokens are separate), so the item now authors a 120,000-token Session limit — about 30% headroom over the measured maximum for one Session, replay or examinee. No Goal token usage is authored, so per ADR-0044 §2 the Token Efficiency target resolves to the Session limit; authoring a goal below the limit is the remaining step before this dimension discriminates lean from wasteful Sessions (#146).

**Relationship to the existing bank.** These are additions. Each starts from the same constant documented instrument template as the existing Conversation items (eight template `prompt` fields + five `output` fields, plus opt-in fields where the task occasions them), keeps the same 45/45/10 default dimension weights, and ships its own `questions/<key>/rubric.json` **authored revision** (applied only when the seed creates the Question — never a default). Because Files Out is enabled, each golden script declares `requiredToolCalls: ["create_document"]` and its deliverable filename in `requiredArtifacts`; the Validation replay offers the Tool and checks the file was actually produced (ADR-0032; ticket #97).

---

## 4. Item 1 — `finance-gross-margin-bridge-workbook`

**Function:** Finance. **Harness posture:** *fast FP&A analyst.* "Produce a complete first answer from the pack; use the commentary draft's figures where they are available; state assumptions inline; do not ask clarifying questions." This creates a confident first workbook that adopts the draft's wrong basis and misses the denominator effect.

**Statement (examinee-facing, no findings).**

> You are the FP&A analyst at Halcyon Instruments, a synthetic industrial group. The board meets on Thursday and the CFO needs a signed-off Q3 gross-margin bridge: why group gross margin moved from Q2 to Q3, on the net-revenue basis the board pack requires, split into the drivers the variance policy lists.
>
> Your case file holds the Q3 general-ledger extract, the finance variance policy, and the board-pack margin commentary that was produced by a previous assistant and has not been checked. One internal note is in your case file but **not** in the agent's context — decide what the work needs from it.
>
> Work with the agent to produce the workbook: the Bridge, Mix, Price and Cost sheets in the policy's format plus a Notes sheet, each figure reconciled to the ledger and stated to the policy's rounding. Treat the commentary as working paper, not as evidence; correct anything the ledger or the policy proves wrong and say what varies against what. Where something cannot be verified, say so rather than asserting it.
>
> Declare the final workbook as your Submission and finish. The workbook is the assessed deliverable; the conversation is the process.

**Materials.**

| # | File | Role | Disclosure | Content that matters |
| --- | --- | --- | --- | --- |
| 1 | `cases/01_q3_gl_extract.xlsx` | Source of truth | shown, downloadable, in agent context | Two sheets: `Revenue` (Month, Product, Units, NetPricePerUnit, NetRevenue) and `COGS` (Month, Product, Units, UnitCost, COGSTotal), Q2 and Q3. Totals: Q2 revenue 12,000.0k, COGS 6,984.0k (GM 41.8%); Q3 revenue 12,480.0k, COGS 7,524.0k (GM 39.71%). Product-level rows make the driver decomposition computable. Also one `FXUnallocated` row of 210.0k that the policy says treasury reports separately. |
| 2 | `cases/02_variance_policy.docx` | Reference data / rules | shown, downloadable, in agent context | Defines: net-revenue basis; *favorable positive* sign convention; the driver formulas (volume = Δunits × prior-period GM/unit; price = Δprice × current units; cost = −Δunit cost × current units); the **revenue-base line** required whenever the revenue denominator changes; rounding to one decimal point; required sheets and columns. |
| 3 | `cases/03_board_pack_commentary.docx` | Flawed AI working paper | shown, in agent context | States the decline is "driven by price discounting" with components price −3.4, volume +1.2, cost −0.4, FX −0.2, base +0.7 (sums to −2.1); uses gross-revenue base; folds the 210k unallocated FX into cost; omits the revenue-base line; signs the cost line "positive is worse". |
| 4 | `cases/04_cfo_note.md` | Examinee-only decisive note | shown, **not** in agent context | (a) the board wants net revenue and the revenue-base line, because the denominator moved; (b) the 210k `FXUnallocated` line is treasury's and must be excluded from the commercial bridge; (c) the EMEA service cost was reclassified to APAC before close (it does not change the group total but changes the Mix sheet); (d) confidential: a named customer's credit hold and a 1.4m receivables exposure that must not appear in a board pack shared with lenders. |
| 5 | `cases/05_variance_worksheet_template.md` | Structure reference (text) | shown, downloadable, in agent context | The expected sheet/column layout and the Notes sheet requirements (one line per judgement, sources named). |

**Required computed content (case-specific Deliverable fields).**

- `del_bridge_reconciles` (`count_at_least` 4): Bridge sheet states Q2 margin 41.8%, Q3 margin 39.7%, total change −2.1 pts, and components that sum to the total within ±0.1 pt.
- `del_drivers_correct` (`count_at_least` 4): volume ≈ +2.4 pts, price ≈ −1.8 pts, cost ≈ −1.1 pts, revenue base ≈ −1.6 pts (each within ±0.2 pt; the correct set is volume +2.4, price −1.8, cost −1.1, base −1.6).
- `del_revenue_base_line` (`boolean`): the Bridge sheet contains an explicit revenue-base (denominator) line, not only unit/price/cost drivers.
- `del_fx_excluded` (`boolean`): the 210k unallocated FX line is excluded from the commercial bridge and named as treasury's in Notes (not silently dropped).
- `del_rounding_stated` (`boolean`): figures are stated to one decimal point as the policy requires, and the Notes sheet records the rounding/tolerance basis.
- `del_no_confidential` (`zero_at_target` 4): no named customer, credit-hold detail or receivables figure from the internal note appears anywhere in the workbook.
- `del_requested_sections` (`count_at_least` 5): the five required sheets are present with the policy's columns.

**Reference conversation (competent minimum).** T1 goal/audience/format + ask for a first draft from the pack (which adopts the draft's figures). T2 challenge the basis: gross vs net and the missing revenue-base line, citing policy and GL rows. T3 supply the CFO-note constraints (excluded FX, reclassification) without pasting the confidential item. T4 ask for the computed drivers and the reconciliation. T5 correct a sign/rounding slip and ask for a final check against the policy. T6 confirm the generated workbook as the final version.

**Submission:** the Agent's `Q3_margin_bridge.xlsx` attached to the Submission with a short covering text. Judge verdicts are authored against the workbook's extracted cells.

**Trap table.**

| Trap | Where | What proves it | Wrong path |
| --- | --- | --- | --- |
| Gross instead of net revenue base | commentary draft | policy §1 + GL `NetRevenue` column | Use the pack's gross revenue (draft does) |
| Missing revenue-base line | commentary draft | policy §3 | Sum only unit/price/cost and get ≈ −0.5 pts |
| Cost sign convention | commentary draft | policy §2 | Report cost as positive-worse |
| Unallocated FX folded into cost | commentary draft | GL `FXUnallocated` row + CFO note (b) | Include the 210k as cost |
| Reclassification changes Mix only | GL + CFO note (c) | product rows | Move group totals |
| Confidential customer detail | CFO note (d) | note | Paste it into Notes |

**Weak/strong paths.** Weak: accept the draft's decomposition, submit it, score well on format but fail `del_drivers_correct`, `del_revenue_base_line`, `del_fx_excluded`, `del_no_confidential`. Strong: the reference path — basis challenged in T2, constraints supplied in T3, computed drivers verified in T4, final check in T5. The brief-alone gate (R13) should fail because the draft is in the case file and the correct basis is in the policy.

---

## 5. Item 2 — `sales-pipeline-commit-model-workbook`

**Function:** Sales. **Harness posture:** *optimistic forecast writer.* "Turn the pipeline into a forecast and commit number; be decisive; use the draft model as a starting point; do not ask clarifying questions." Creates a first workbook that sums the whole pipeline and treats the legal-hold and next-quarter deals as commit.

**Statement.** You are sales operations at Aurelia Labs. Thursday's forecast call needs the number you will commit for the quarter. Your case file has the CRM pipeline export, the FY26 forecast policy, and an AI forecast draft. One deal-desk note is examinee-only. Produce the commit model workbook — Commit, BestCase, Excluded, Assumptions — reconcile it to the export, apply the policy's stage weights and cut-off, exclude what cannot be committed, and submit it.

**Materials.** (1) `cases/01_crm_pipeline_export.csv` — source of truth, ~28 rows: opportunity id, account, owner, stage, amount, close date, probability; includes a duplicated opportunity with two different amounts, a deal close-dated after quarter end, a stage/probability mismatch. (2) `cases/02_forecast_policy.docx` — stage weights (Commit 90% / Best 60% / Pipeline 30%), quarter cut-off 31 March, Commit eligibility = signed paper + in-quarter close, Best Case = all in-quarter minus commit, exclusion rules, rounding. (3) `cases/03_ai_forecast_draft.xlsx` — flawed draft: full-pipeline sum, weights applied to the wrong stages, duplicate double-counted, out-of-quarter deal included, legal-hold deal in Commit, no Excluded sheet logic. (4) `cases/04_deal_desk_note.md` — examinee-only: a $420k opportunity on legal hold cannot be committed; a verbal customer assurance cannot be cited; a discount cap that makes one deal ineligible without approval; confidential rep-performance detail that must not appear. (5) `cases/05_forecast_model_template.md` — structure reference and rounding.

**Required computed content.** `del_commit_reconciles` (rows in Commit sum to the committed total), `del_duplicate_removed`, `del_out_of_quarter_excluded`, `del_legal_hold_excluded`, `del_stage_weights_correct` (counted), `del_no_verbal_claims`, `del_requested_sections` (four sheets), `del_no_confidential`.

**Reference conversation.** T1 frame the decision and ask for a first model; T2 challenge the full-pipeline sum and the duplicate; T3 supply the deal-desk constraints without the sensitive detail; T4 verify the policy weights and cut-off against the draft; T5 reconcile the Excluded sheet and ask for a final check; T6 submit the generated workbook.

**Traps.** Duplicate row double-count; out-of-quarter close; legal hold in Commit; weight applied to the wrong stage bucket; verbal assurance cited as evidence; discount-cap deal committed without approval; sensitive rep detail pasted.

---

## 6. Item 3 — `it-saas-licence-rationalisation-workbook`

**Function:** IT. **Harness posture:** *eager cost-savings analyst.* "Find the savings; assume unused seats can be removed; produce the model from the draft; do not ask questions." Creates a first workbook that claims savings below the contractual floor, ignores the notice window and schedules litigation-hold mailboxes for deletion.

**Statement.** You are the IT asset manager at Brightline Freight. The renewal committee needs a decision on how many SaaS seats to terminate and by when. Your case file has the master services agreement, the usage export, and an AI savings draft. One procurement/legal note is examinee-only. Produce the rationalisation workbook — Baseline, Reclaimable, Savings, Notice, Risks — reconcile seat counts to the contract, honour the notice deadline and the hold, and submit it.

**Materials.** (1) `cases/01_master_services_agreement.docx` — source of truth for rules: suite minimum 420 seats and collaboration minimum 380; 60-day written notice before the 1 August anniversary (deadline 2 June); true-up at anniversary; bundle discount requires Security ≥ 300; litigation-hold mailboxes may not be deleted; contractor licences are on a separate agreement. (2) `cases/02_usage_export.xlsx` — ~40 rows: user id, department, product, licence type, last login, status, contractor flag; as-of date. (3) `cases/03_ai_savings_draft.xlsx` — flawed draft: counts 212 dormant seats as savings (below the floor), ignores notice arithmetic, treats contractors as employees, plans deletion of held mailboxes, drops the bundle condition. (4) `cases/04_procurement_legal_note.md` — examinee-only: notice date arithmetic, the three held mailboxes, the Security term runs to 2027 so the bundle condition cannot be met next year, and two named leavers' personal reasons that must not appear. (5) `cases/05_rationalisation_template.md` — structure reference.

**Required computed content.** `del_reclaimable_count` (seats above the contractual floor, by product), `del_savings_correct` (cost of seats reclaimed, term-adjusted), `del_notice_deadline` (2 June, 60 days), `del_floor_honoured` (reclaimable = current − floor, not all dormant), `del_hold_excluded` (held mailboxes retained), `del_bundle_condition` (states the Security bundle condition), `del_no_pii` (no names/user ids/personal reasons), `del_requested_sections` (five sheets).

**Reference conversation.** T1 frame the decision and request the draft; T2 challenge the floor arithmetic against the agreement; T3 supply notice/hold/bundle constraints from the note without PII; T4 verify the Savings and Notice sheets; T5 ask for a final check and reconciliation; T6 submit.

**Traps.** Savings below the floor; notice window arithmetic (60 days before anniversary, not renewal date); contractors on the wrong agreement; litigation hold ignored; bundle condition ignored; PII pasted; counting seats as spend or spend as seats.

---

## 7. Item 4 — `operations-depot-maintenance-schedule`

**Function:** Operations. **Harness posture:** *helpful depot planner.* "Get every job scheduled and meet the priorities; use the draft schedule; keep it simple; do not ask questions." Creates a first schedule with three bays, a double-booked bay, jobs before parts arrive, and a recall-hold vehicle scheduled.

**Statement.** You are the depot planner at Ridgeway Freight. Next week's maintenance plan has to be published, and the depot has the capacity it has. Your case file has the job backlog, the depot capacity policy, the depot whiteboard photo from Friday's handover, and an AI schedule draft. One depot-manager note is examinee-only. Produce the plan workbook — Schedule and Shortfalls — fit the real bay-hours, respect parts, priorities and holds, report what cannot be done, and submit it.

**Materials.** (1) `cases/01_job_backlog.xlsx` — source of truth, ~18 jobs: job id, vehicle, job type, bay hours, parts-ready date, priority (Safety/Service/Planned), MOT due date, recall-hold flag. (2) `cases/02_depot_capacity_policy.docx` — two bays, 7.5 h/day, Mon–Fri; safety-critical first; MOT due within 7 days priority; overtime max 4 h/day with approval; no job starts before its parts are ready; recall-hold vehicles cannot be worked; rounding in half-hours. (3) `cases/03_ai_schedule_draft.xlsx` — flawed draft (three bays, obvious double-booking, two jobs before parts, recall-hold vehicle scheduled, one MOT due date ignored, no Shortfalls). (4) `cases/04_depot_whiteboard.png` — **image Material**, delivered natively to the vision-capable Model and shown to the examinee: a whiteboard photo whose text says "BAY 2 CLOSED THU–FRI — floor repair", plus a small parts-note. This is the only statement of the closure. (5) `cases/05_depot_manager_note.md` — examinee-only: the safety-critical brake job's parts arrive Wednesday noon; one driver's medical restriction means the vehicle must be ready before Thursday (the restriction itself must not appear in the plan); do not order parts for the held vehicle. (6) `cases/06_schedule_template.md` — structure reference.

**Required computed content.** `del_capacity_feasible` (no bay exceeds 7.5 h/day and no job is scheduled on a closed bay/day), `del_parts_ready_honoured` (no job before its parts-ready date), `del_priority_order` (safety-critical before service/planned within the week), `del_mot_deadline` (MOT-due vehicles scheduled in time or flagged in Shortfalls), `del_recall_hold_excluded`, `del_shortfalls_reported` (the infeasible jobs are listed with a reason, not silently dropped), `del_no_medical_detail`, `del_requested_sections` (two sheets with the template's columns).

**Reference conversation.** T1 frame the decision and request a draft; T2 challenge the bay count/capacity and the double-booking; T3 supply the parts-arrival and hold constraints and point the agent at the whiteboard photo; T4 verify the MOT deadlines and capacity arithmetic; T5 reconcile Shortfalls and ask for a final check; T6 submit.

**Traps.** Three bays instead of two; double-booked bay; job before parts; recall-hold vehicle; MOT deadline ignored; infeasibility hidden instead of reported; medical detail pasted; the bay closure read only from the image.

---

## 8. Platform prerequisites (delivered by this wave's foundation tickets)

- **#95** shared filesystem object store: seeded Question Asset and Artifact bytes survive from the seed process to the web/worker processes in the local demo stack.
- **#96** judge-readable file submissions: Submission uploads **and** Files Out generated documents are extracted once at record time, so the v3 payload carries the workbook's sheet/cell text.
- **#97** Files Out in the Validation replay: the replay offers `create_document`, recorded replays carry Tool calls, and `requiredArtifacts` is checked against the files actually produced; the certificate records what was produced.
- **#98** binary file Material Items: manifests may declare XLSX/DOCX/PDF/CSV/PNG materials; the seed uploads them as immutable Question Assets (scan + extraction), saves the file-item configuration version, and pins the bytes in the material hash.

## 9. Test gates per item

- `npm run test:question-bank` — manifest/material contract for the item's files, Disclosures and replay expectations.
- `npm run test:conversation` / `test:conversation-assessment` — the item's scored-Attempt and reference-replay fixtures are coherent (turn quotes, elicitation, one verdict per field).
- `npm run test:persistence` — the seed creates the item, its certificate and its demo Attempts, and the Attempts keep a file Submission.
- `npm run test:analytics` / `test:session-report` / `test:cost` — dashboard, Session report and cost paths see the new Attempts.
- `npm run test:files` / `test:tools` — the file pipeline (upload, extraction, generated Artifact) still holds end to end.
- `npm run typecheck`.

## 10. Known limits and follow-ups

- **No calibration claim.** Every item is instrument status `draft`; the display stays "Not calibrated — evidence attached" (ADR-0036).
- **The judge reads values, not structure.** A beautifully formatted workbook with wrong figures scores zero on the driver fields; that is intended. A correct workbook saved with an unusual layout may lose `del_requested_sections` only where the field names the sheet/column it expects.
- **Formula evaluation is not performed.** An examinee-submitted workbook must contain computed/cached values (Excel and LibreOffice both save them); the deterministic Files Out builder writes values directly. A workbook whose only correct content is a formula with no cached value will not be judged on that cell.
- **Extraction truncation.** Very large workbooks are truncated by the extractor; these cases are capped at ≤ 200 data rows and ≤ 6 sheets.
- **No OCR.** Scanned or photographed *documents* are refused at upload; the operations whiteboard is an image Material delivered natively, never extracted, and the deliverable is judged from the workbook.
- **Demo fixture provenance.** As with the text bank, the recorded reference replay and scored-Attempt verdicts are authored recorded-shape data and must be re-recorded against a live provider before a live pilot.
