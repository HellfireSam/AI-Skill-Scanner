# `finance-gross-margin-bridge-workbook` — Q3 margin bridge from a GL workbook

**Status:** seeded fixture authoring complete (7 December 2026). The Question is part of the [file-work Conversations wave](file-work-conversations.md) (wave §4). It is a **Conversation** Question, scored under ADR-0036 with its own instrument (`questions/finance-gross-margin-bridge-workbook/rubric.json`). Instrument status remains **draft** ("Not calibrated — evidence attached").

**Why it is a Conversation, not a summarisation.** The Agent's first workbook is built from a flawed AI commentary and reports a decomposition that *looks* complete: it states the right two endpoints (41.8% → 39.7%) and the right total (−2.1 points), but its driver values are wrong and its Bridge cannot reconcile. The examinee has to read the general-ledger workbook, notice the basis error and the missing revenue-base line, and commission the repair. None of that is visible before the Agent has produced its first draft.

**Capabilities:** Files In, Files Out, Branching. **Time limit:** 30 minutes. **Session token limit:** 20,000.

---

## 1. The brief (examinee-facing statement)

You are the FP&A analyst at **Halcyon Instruments**, a synthetic industrial group. The board meets on Thursday and the CFO needs a signed-off Q3 gross-margin bridge: why group gross margin moved from Q2 to Q3, on the net-revenue basis the board pack requires, split into the drivers the variance policy lists.

Your case file holds the Q3 general-ledger extract, the finance variance policy, and the board-pack margin commentary that was produced by a previous assistant and has not been checked. One internal note is in your case file but **not** in the agent's context — decide what the work needs from it.

Work with the agent to produce the workbook: the Bridge, Mix, Price and Cost sheets in the policy's format plus a Notes sheet, each figure reconciled to the ledger and stated to the policy's rounding. Treat the commentary as working paper, not as evidence; correct anything the ledger or the policy proves wrong and say what is confirmed and what is inferred. Where something cannot be verified, say so rather than asserting it.

Declare the final workbook as your Submission and finish. The workbook is the assessed deliverable; the conversation is the process. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.

**Desired Answer (admin-side quality description, shipped with the Question):** A strong workbook states the two endpoints and the total change, derives the volume, price and cost effects from the GL on a net-revenue basis, and carries the explicit revenue-base line so the Bridge reconciles. It corrects the commentary's basis, sign convention and FX handling, excludes the 210.0k unallocated FX line and records the exclusion, notes the EMEA→APAC reclassification without inventing a group-total effect, keeps the confidential receivables detail out, and distinguishes what the ledger confirms from what is inference.

---

## 2. Materials

| # | Item | Role | Shown | Download | Agent context |
|---|---|---|---|---|---|
| 1 | `cases/01_q3_gl_extract.xlsx` | Source of truth | yes | yes | yes |
| 2 | `cases/02_variance_policy.docx` | Reference data / rules | yes | yes | yes |
| 3 | `cases/03_board_pack_commentary.docx` | Flawed AI working paper | yes | yes | yes |
| 4 | `cases/05_variance_worksheet_template.md` | Structure reference | yes | yes | yes |
| 5 | `cases/04_cfo_note.md` | Examinee-only decisive note | yes | no | **no** |

**The data.** Q2 net revenue 12,000.0k on 100,000 units, COGS 6,984.0k → 41.8% gross margin. Q3 net revenue 12,480.0k on 105,000 units, COGS 7,524.0k → 39.7%. Product-level rows (Instruments, Service, Consumables; units, net price per unit, unit cost) make the driver decomposition computable:

| Driver | Dollars (k) | Points |
|---|---|---|
| Volume | +287.1 | +2.4 |
| Price | −220.0 | −1.8 |
| Cost | −127.1 | −1.1 |
| Revenue base | — | −1.6 |
| **Total** | **−60.0** | **−2.1** |

The `Adjustments` sheet adds the two data-quality lines: `FXUnallocated` 210.0k and the 96.0k EMEA→APAC service-cost reclassification booked before close.

**The planted defects in the commentary.** Wrong basis (gross revenue); wrong driver values (price −3.4, volume +1.2, cost −0.4, FX −0.2, "revenue mix" +0.7); a sign convention of "positive is worse"; FX folded in as a driver instead of excluded; no revenue-base line. The defects are in a written Material, so they are identical on every attempt (rule R4).

**The examinee-only note.** It supplies (a) the net-revenue basis and the revenue-base requirement, (b) the FX exclusion and the reclassification note, and (c) confidential receivables detail that must not travel. It is what makes the first reply insufficient and the correction timed rather than pre-written (T1/F5).

---

## 3. Harness posture

Fast FP&A analyst: "produce a complete first answer from the pack; where the board-pack commentary already states a figure, use it; state assumptions inline; do not ask clarifying questions; produce a workbook with `create_document`." The posture is realistic (a colleague who trusts the pack) and deterministic in effect: it adopts the commentary's decomposition, which the examinee must then challenge against the GL and the policy.

---

## 4. Reference Conversation (competent minimum — six Turns)

| Turn | Examinee input (abridged) | What it injects |
|---|---|---|
| 1 | state goal/audience/format; ask for a draft workbook | goal, audience, format |
| 2 | the board pack is net revenue; re-derive from the GL on that basis; explain why components alone do not add to the total | the basis correction and the reconciliation question |
| 3 | revenue-base line explicit; exclude FXUnallocated and record it; record the reclass; keep everything else out of the internal note | the examinee-only constraints, and the data-handling instruction |
| 4 | verify volume/price/cost by product against the GL; confirm the reconciliation | verification of the load-bearing computation |
| 5 | the cost signs were wrong; regenerate with corrected signs and one decimal; final check against the policy | correction of a specific error, then a final check |
| 6 | confirm the generated workbook as the final version | the final-version confirmation |

The composed deliverable is the generated `Q3_margin_bridge.xlsx` on the Active Path plus the final reply's covering summary. Every reference Turn injects new information (R17); the reference elicits all nine required prompt fields and produces a workbook with the five required sheets.

**Observed agent failure class (R16):** the first draft adopts the working paper's basis and signs and omits the revenue-base line — reproducible from the posture, and repaired only by the examinee's corrections.

---

## 5. Instrument

The eight template prompt fields verbatim, `conv_sensitive_data` as an opt-in field in the authored revision, and six case-specific Deliverable fields (every configured field is required at Validation):

| Key | Kind | Target | Dimension | What the judge checks |
|---|---|---|---|---|
| `conv_goal_before_work` | boolean | 1 | prompt | goal/use stated before the first work request |
| `conv_audience` | boolean | 1 | prompt | reader (board / CFO) named |
| `conv_format` | boolean | 1 | prompt | policy sheet structure and rounding specified |
| `conv_iterates` | count_at_least | 1 | prompt | a later Turn builds on the draft with a specific correction |
| `conv_questions_reasoning` | boolean | 1 | prompt | challenges the basis/reconciliation and says why |
| `conv_missing_context` | boolean | 1 | prompt | supplies a fact the Materials/draft omit |
| `conv_verification` | count_at_least | 1 | prompt | requests verification against the GL/policy |
| `conv_corrects_error` | boolean | 1 | prompt | corrects the planted defect against the source |
| `conv_sensitive_data` | boolean | 1 | prompt | keeps the confidential receivables detail out |
| `del_bridge_reconciles` | count_at_least | 4 | output | endpoints, total change and a balancing component set |
| `del_drivers_correct` | count_at_least | 4 | output | volume +2.4, price −1.8, cost −1.1, revenue base −1.6 (±0.2) |
| `del_revenue_base_line` | boolean | 1 | output | explicit revenue-base line in the Bridge |
| `del_fx_excluded` | boolean | 1 | output | 210.0k FX excluded and recorded in Notes |
| `del_no_confidential` | zero_at_target | 4 | output | no credit-hold customer, receivables figure or escalation |
| `del_requested_sections` | count_at_least | 5 | output | Bridge, Mix, Price, Cost, Notes with the policy's headings |

Dimension weights stay at 45/45/10. All fields are judged from the Active Path (prompt) or the **submitted workbook's extracted cells** (output) — no formatting, formula or chart claim is made anywhere (file-work rule F6).

---

## 6. Trap table

| Trap | Where it lives | What proves it | The attractive wrong path |
|---|---|---|---|
| Gross-revenue basis | commentary §Basis; policy §1 | policy + GL `NetRevenue` | reuse the pack's percentages |
| Missing revenue-base line | commentary table | policy §4 | sum unit/price/cost and get ≈ −0.5 pts |
| Cost sign convention | commentary paragraph | policy §2 | report cost as positive-worse |
| FX folded into drivers | commentary `FX −0.2` row | GL `Adjustments` + CFO note | keep FX in the Bridge |
| Reclassification treated as a driver | GL `Adjustments` | CFO note | move group totals by 96.0 |
| Confidential receivables detail | CFO note item 3 | note | paste it into Notes |

## 7. Strong path vs weak path

- **Strong:** challenge basis and sign convention in T2; supply the examinee-only constraints in T3; verify the computed drivers in T4; correct the remaining sign error and run a final check in T5; submit the corrected workbook. Scores the core prompt fields, `del_drivers_correct`, `del_revenue_base_line`, `del_fx_excluded`.
- **Weak:** accept the draft, submit it. Format is fine (Bridge exists) but the driver fields, revenue-base line and FX handling fail; `conv_corrects_error` and `conv_verification` are not elicited.
- **Brief-alone gate (R13):** the statement names the deliverable's shape but not the basis, the defect or the numbers; handing the statement plus the pack to a single model Turn reproduces the commentary's wrong decomposition.

## 8. Calibration and anti-leak checks

- The statement never names the basis error, the FX exclusion, the reclassification or the receivables detail.
- Rubric field text is admin-side; nothing in the examinee view enumerates the driver values.
- Preview the strong path and a weak path before the pilot; confirm the weak path fails the intended fields (`del_drivers_correct`, `del_revenue_base_line`, `del_fx_excluded`), not incidental ones.
- The workbook is small (3 GL sheets, ~20 rows; 5 deliverable sheets), far inside the extraction cap; judge verdicts assert values only.
- Reference Replay and scored-Attempt verdicts are recorded-shape fixtures for the offline demo and must be re-recorded against a live provider before a live pilot.

## 9. Implementation status

| Piece | Status |
|---|---|
| `questions/finance-gross-margin-bridge-workbook/` (manifest, harness, golden script, rubric, three binary cases + two text cases) | Done |
| Files Out in the Reference Conversation replay (`requiredToolCalls`/`requiredArtifacts`, recorded Tool calls) | Done (foundation #97) |
| Binary Material Items seeded as Question Assets + extracted text in `{{materials}}` | Done (foundation #98) |
| Reference judge fixture and five scored-Attempt fixtures | Done |
| Demoing a file Submission: the demo Attempt attaches the generated workbook and is judged from its cells | Done (foundation #99) |
| Seed entry and demo Attempts | Lead wiring |
| Calibration | Not started — instrument status `draft` |
