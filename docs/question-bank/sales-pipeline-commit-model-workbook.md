# `sales-pipeline-commit-model-workbook` — the forecast-call commit model

**Status:** seeded fixture authoring complete (7 December 2026); part of the [file-work Conversations wave](file-work-conversations.md) §5. Conversation Question scored under ADR-0036 with its own instrument; instrument status **draft** ("Not calibrated — evidence attached").

**Why it is a Conversation.** The pipeline export, not the brief, decides the number. The AI draft is a plausible spreadsheet that sums the whole pipeline, applies one weight everywhere and repeats an opportunity; its commit number (3,070.8k) is exactly what a fast reader would sign. The correct call (850.5k commit, 531.0k best case) requires the examinee to read the policy, dedupe the export, honour a legal hold, a discount cap and an unsigned-paper rule, and then confirm the arithmetic against the Agent's regenerated workbook.

**Capabilities:** Files In, Files Out, Branching. **Time limit:** 25 minutes. **Session token limit:** 18,000.

## Materials

| # | Item | Role | Shown | Download | Agent context |
|---|---|---|---|---|---|
| 1 | `cases/01_crm_pipeline_export.csv` | Source of truth (22 rows) | yes | yes | yes |
| 2 | `cases/02_forecast_policy.docx` | Rules: cut-off, weights, commit eligibility, cap, duplicates | yes | yes | yes |
| 3 | `cases/03_ai_forecast_draft.xlsx` | Flawed working paper | yes | yes | yes |
| 4 | `cases/05_forecast_model_template.md` | Structure reference | yes | yes | yes |
| 5 | `cases/04_deal_desk_note.md` | Examinee-only decisive note | yes | no | **no** |

**The correct arithmetic.** Commit-eligible: OPP-1002 (200k), 1006 (80k), 1010 (300k), 1014 (95k), 1017 (160k), 1020 (110k) = 945.0k × 90% = **850.5k**. Best Case: in-quarter Negotiation/Contracting not Commit-eligible — OPP-1001 (120k), 1011 (70k), 1015 (65k), 1019 (130k), 1022 (500k) = 885.0k × 60% = **531.0k**. Excluded: 1004 legal hold, 1007 duplicate of 1001, 1012 over the 18% discount cap, 1005 and 1016 out of quarter.

**Planted defects in the draft.** Full-pipeline sum at 90% (3,070.8k); duplicate double-counted; out-of-quarter deals included; legal-hold deal in Commit; one uniform weight; no Excluded logic; no Assumptions. Deterministic and cell-checkable (file-work rule F2).

**Examinee-only note.** Legal hold (1004), discount cap (1012), verbal assurance (1022) and a confidential rep-performance detail that must not travel. The note creates the timing shard: supplying it before seeing the draft produces a different, less observant path.

## Harness posture

Optimistic forecast writer: "turn the pipeline into a decisive forecast; use the draft as the starting point; be optimistic where the pipeline supports it; don't ask clarifying questions." Produces the full-pipeline first answer the examinee must challenge (R16 failure class: premature final answer).

## Reference Conversation (six Turns)

1. frame the decision/reader/format and ask for the commit number;
2. challenge the full-pipeline sum and the duplicate, name the eligibility rule from the policy;
3. supply the three deal-desk constraints without pasting the confidential detail;
4. verify the arithmetic: weighted totals, no Best Case repeats, Excluded completeness;
5. correct the Best Case total and the duplicate treatment, regenerate, final check;
6. confirm the generated workbook as the final version.

The composed deliverable is the generated `Q_commit_model.xlsx` with the four required sheets. Reference elicits every required prompt field.

## Instrument

The eight template prompt fields verbatim, `conv_sensitive_data` as an opt-in field, and six case-specific Deliverable fields: `del_commit_total` (boolean, 850.5k ±1.0k at 90%), `del_commit_rows` (count_at_least 6 — the six eligible ids), `del_best_case` (boolean, 531.0k ±2.0k at 60% with no Commit repeats), `del_exclusions` (count_at_least 4 of the five removed rows with reasons), `del_no_confidential` (zero_at_target 4), `del_requested_sections` (count_at_least 4). Weights 45/45/10; all judged from the workbook's extracted cells.

## Trap table

| Trap | Where | What proves it | Wrong path |
|---|---|---|---|
| Full-pipeline sum | draft | policy §2 | commit the whole weighted pipeline |
| Duplicate opportunity | export (two OPP-1001-area rows) | policy §5 | count 1007 again |
| Out-of-quarter closes | export dates | policy §1 | include 1005, 1016 |
| Legal hold | deal-desk note | policy §5 | commit 1004 |
| Discount cap | deal-desk note | policy §4 | commit 1012 |
| Verbal assurance | deal-desk note | policy §2 | call 1022 signed paper |
| Best Case repeats Commit | draft | policy §3 | add commit deals to best case |
| Confidential rep detail | deal-desk note | note | paste it into Assumptions |

## Strong and weak paths

- **Strong:** policy-derived buckets, dedupe, three exclusions, weighted totals, Best Case without repeats, assumption sheet naming the verbal-assurance rule; every required prompt field elicited.
- **Weak:** submit the draft with dedupe only — commit total fails, rows fail, Best Case fails.
- **Brief-alone gate:** the statement names the decision and sheets, never the eligible ids or the numbers.

## Calibration and anti-leak

- Statement never names the hold, duplicate, cap or the correct totals.
- Workbook is ≤ 30 rows across four sheets, inside the extraction cap; judge verdicts assert values only.
- Preview a strong and weak path; confirm the weak path fails the intended deliverable fields.
- Recorded replay and judge fixtures are recorded-shape; re-record against a live provider before a live pilot.

## Implementation status

Materials (CSV + DOCX + XLSX), golden script with `requiredToolCalls`/`requiredArtifacts`, replay Tool calls, reference judge fixture and five scored-Attempt fixtures are committed. Seed wiring and demo Attempts are completed by the Lead. Calibration not started.
