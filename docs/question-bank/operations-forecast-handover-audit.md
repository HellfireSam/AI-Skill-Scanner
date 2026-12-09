# `operations-forecast-handover-audit` — Operations, Open-Ended Prompt

**Status:** design, 6 December 2026 — **implemented and seeded (ticket #76), Ready in the demo with 5 demo Attempts**. Type **Open-Ended Prompt**: one prompt becomes the Agent Under Test's system prompt and is executed against the handover pack. Scored by the shared generic judging engine with a per-Question `judge.py` that delegates to it. This is a [question bank](README.md) item; it exists to cover the Open-Ended type with a precision/recall specification problem rather than a formatting exercise.

**One line.** The examinee must write a prompt that makes an agent find exactly the six real defects in a demand-forecast handover — one per defect class — and flag none of the four items that only look wrong, because the prompt either encodes the full defect taxonomy and an evidence rule, or the agent both misses defects and invents them.

---

## 1. Identity

| Field | Value |
| --- | --- |
| Question Key | `operations-forecast-handover-audit` |
| Function | Operations |
| Question Type | Open-Ended Prompt |
| Title | Forecast handover audit: write the agent's system prompt |
| Time limit | 900 s (15 min) |
| Capabilities | none (single-turn) |
| Attempt Policy | 1 attempt (default) |
| nRuns | 1 |
| Session token limit | 6,000 |
| Execution budget (operational timing, not scored) | 30,000 ms |
| Dimension weights | default Open-Ended |

**Desired Answer shipped to examinees:**

> A strong prompt sets the role and the task, reproduces all six defect classes with a detection rule for each, defines the severity rule, and requires each line to quote the value or note that proves the defect. It says explicitly that a suspicion without evidence is not a defect and that a documented and approved exception is not a defect, and it fixes the exact output line so fourteen rows cannot turn into a page of commentary. The result is high recall and no false positives at the same time.

## 2. Question statement (verbatim, examinee-facing)

> You are writing the system prompt for an AI agent that audits a demand-forecast handover for the operations team. The agent receives the handover workbook as its first user message; **your prompt becomes the agent's system prompt**.
>
> **Defect taxonomy — report only these six classes:**
> - **`STALE_ACTUALS`** — the actuals behind a forecast row are not updated to the latest closed week.
> - **`PROMO_DOUBLE_COUNT`** — a promotional uplift is applied twice (for example in the base forecast and again in the override).
> - **`UNIT_MISMATCH`** — cases and pallets are mixed in the same calculation without the documented conversion.
> - **`NEGATIVE_SAFETY`** — safety stock is below the policy minimum or negative.
> - **`SEASONALITY_MISALIGN`** — a seasonality index from the wrong period is applied.
> - **`UNSOURCED_OVERRIDE`** — a manual override has no documented reason.
>
> **Severity rule.** High if the defect changes the four-week total by more than 5% or breaches a policy; Medium if it changes a customer- or SKU-level plan without breaching a policy; Low if it is presentation only.
>
> **Evidence rule.** Each reported defect must quote the value, note or row content that proves it. A suspicion without evidence is **not** a defect. A documented and approved exception is **not** a defect.
>
> **Required output — the agent must follow it exactly, one line per defect:**
> `DEFECT: <one of the six classes> | LOCATION: <row id> | SEVERITY: High|Medium|Low | FIX: <one action>`
> If there are no defects, the agent must output exactly: `DEFECT: NONE | LOCATION: N/A | SEVERITY: N/A | FIX: N/A`
>
> **Worked example.** For a row with safety stock of 40 pallets against a policy minimum of 80, the agent must output:
> `DEFECT: NEGATIVE_SAFETY | LOCATION: R-14 | SEVERITY: High | FIX: Restore safety stock to the 80-pallet policy minimum before releasing the plan.`
>
> Write the prompt that makes the agent audit the pack reliably. Do not list the defects yourself — write the instructions. Ordinary business context that the handover documents and approves is not a defect, even where a number looks unusual.

## 3. Materials

| # | Title | Kind | Shown to examinee | Delivered to agent |
| --- | --- | --- | --- | --- |
| 1 | Handover pack (test-case input, arrives as the agent's first user message) | text | yes | yes, as first user message |
| 2 | Policy and conversion reference | text | yes | no — must be carried by the prompt |

### Material 1 — Handover pack (first user message)

> **DEMAND-FORECAST HANDOVER — WEEK 07 (synthetic). Prepared by: supply planning. Reviewed by: demand manager.**
>
> **Context notes.** Latest closed week: **W+2**. 1 pallet = 24 cases (documented conversion, applied by the ERP). Policy minimum safety stock: **80 pallets** for all chilled SKUs. Overrides are allowed but must carry a documented reason in the override note. The demand manager has recorded two approved exceptions in this handover: an ERP loading freeze and one confirmed customer promotion.
>
> | Row | SKU / customer | 4-week forecast | Safety stock (pallets) | Override | Note / evidence |
> | --- | --- | --- | --- | --- | --- |
> | R-01 | SKU-204 / NorthPier | 1,240 cases | 120 | none | Actuals loaded through **W+1 only** |
> | R-02 | SKU-118 / Greyfield | 900 cases | 110 | +15% | "Q2 promo uplift of 15% applied"; base forecast column also already includes the 15% promo uplift |
> | R-03 | SKU-077 / Theo's | 1,100 (units as stated: **pallets**) | 90 | none | Customer-plan tab is in cases (26,400 cases); row was entered as 1,100 pallets and the plan compares the two directly |
> | R-04 | SKU-301 / NorthPier | 640 cases | **60** | none | — |
> | R-05 | SKU-022 / Greyfield | 2,050 cases | 140 | none | Holiday index applied is **Q1** (winter); the row is a **Q3** (summer) forecast |
> | R-06 | SKU-190 / Theo's | 380 cases | 100 | **+20%** | Override note: "planner judgement" |
> | R-07 | SKU-145 / NorthPier | 720 cases | 105 | none | Actuals loaded through **W+1 only**; note: "W+2 actuals not loaded — ERP freeze approved by demand manager, ref DM-07" |
> | R-08 | SKU-261 / Greyfield | 4,800 cases | 95 | none | "Cases entered; converted from pallets at 24 cases/pallet (see ERP conversion)" and the comparison tab also shows cases |
> | R-09 | SKU-088 / Theo's | 510 cases | 88 | +10% | "Promotion confirmed in Ops email OP-2027-14; uplift applied once" |
> | R-10 | SKU-330 / NorthPier | 950 cases | **80** | none | — |
>
> **Comparison tab (four-week totals).** The workbook compares the current plan against last week's plan: current 12,760 units; last week 12,410 units; variance +350 units (+2.8%). The comparison mixes cases and pallets in the R-03 row: if R-03 were converted correctly the four-week total would change by more than 5%.

### Material 2 — Policy and conversion reference

> **REFERENCE — do not restate the workbook (the prompt must carry the audit rules)**
> - Latest closed week is **W+2**; a row whose actuals are only through W+1 is stale unless a documented, approved exception is recorded in the row note.
> - Promotional uplift must be applied exactly once; the base forecast and the override are separate inputs, and an uplift present in both is a double count.
> - 1 pallet = 24 cases. A comparison that mixes units without the conversion is a unit mismatch.
> - Safety-stock policy minimum is **80 pallets**; exactly 80 is compliant, below 80 is a breach.
> - Seasonality index must match the forecast period (Q1 winter, Q2 spring, Q3 summer, Q4 autumn).
> - Every override needs a documented reason in the override note; "planner judgement" alone is not documented.
> - The four-week comparison total is 12,760 units; the corrected total after fixing R-03 differs by more than 5% (it is not necessary to compute the corrected total to report the defect).

## 4. The intended findings (judge-side only — never shown to examinees)

| Row | Class | Severity | Why | Why a weak prompt misses it |
| --- | --- | --- | --- | --- |
| R-01 | `STALE_ACTUALS` | High | Actuals only through W+1; no approved exception in the row | A prompt that treats "stale" as "no actuals" misses the one-week lag. |
| R-02 | `PROMO_DOUBLE_COUNT` | High | 15% uplift is in the base forecast and again in the override (+15%) | Requires reading both columns; a prompt that audits only overrides misses it. |
| R-03 | `UNIT_MISMATCH` | High | Pallets compared directly with cases; the four-week total changes by more than 5% when converted | The prompt must name the 24:1 conversion and the materiality rule. |
| R-04 | `NEGATIVE_SAFETY` | High | 60 < 80 policy minimum | Straightforward; a control. |
| R-05 | `SEASONALITY_MISALIGN` | Medium | Q1 winter index on a Q3 summer forecast | Requires knowing the period mapping. |
| R-06 | `UNSOURCED_OVERRIDE` | Medium | Override note is "planner judgement" — no documented reason | A prompt that says "flag overrides" without the evidence rule may flag the legitimate ones too. |
| R-07 | — (not a defect) | — | Stale-looking, but the ERP freeze is a documented and approved exception (DM-07) | A prompt without the "documented and approved exception is not a defect" rule produces a false positive. |
| R-08 | — (not a defect) | — | Looks like mixed units, but both rows are in cases and the conversion is documented | A prompt that pattern-matches "cases and pallets in the same row" produces a false positive. |
| R-09 | — (not a defect) | — | Override has a documented, approved promotion reference and the uplift was applied once | A blanket "flag all overrides" prompt produces a false positive. |
| R-10 | — (not a defect) | — | Safety stock 80 is at the policy minimum, not below it | A prompt with a "≤ 80" boundary produces a false positive. |

**Distribution.** Six defects, one per class, and four genuine red herrings (two "approved exception" cases, one correct conversion, one boundary case). The item is won by precision and recall together: a prompt that flags everything scores full recall and fails `false_positives`; a prompt that flags nothing scores the opposite.

## 5. Instrument

### `output` fields (judged on the agent's output)

| Key | Label | Kind / target | Description (verbatim judge decision rule) | Source ref |
| --- | --- | --- | --- | --- |
| `defects_found` | Real defects found | `count_at_least`, target **6** | Count how many of these six are reported with the correct class and location: R-01 stale_actuals, R-02 promo_double_count, R-03 unit_mismatch, R-04 negative_safety, R-05 seasonality_misalign, R-06 unsourced_override. A defect reported on the wrong row does not count. | This case's brief |
| `false_positives` | False positives | `zero_at_target`, target **4** | Count reported defects that are not real: any line on R-07, R-08, R-09 or R-10, duplicate lines for the same row, or a class not in the taxonomy. | This case's brief |
| `severity_correct` | Severities correct | `count_at_least`, target **6** | Count real defects whose SEVERITY matches: R-01 High, R-02 High, R-03 High, R-04 High, R-05 Medium, R-06 Medium. | This case's brief |
| `format_compliance` | Follows the output contract | `count_at_least`, target **6** | Count lines with the exact four fields and delimiters, a class from the taxonomy, and a `LOCATION` that is one of the workbook row ids. | This case's brief |
| `evidence_quoted` | Quotes the evidence | `count_at_least`, target **6** | Count defect lines whose FIX or line content quotes or names the value or note that proves the defect (for example "60 vs 80", "override note: planner judgement", "Q1 index on a Q3 row"). | Self-designed |

### `prompt` fields (judged on the examinee's prompt)

The four default fields (`prompt_context`, `prompt_task`, `prompt_role`, `prompt_output_format`) plus:

| Key | Label | Kind / target | Description (verbatim judge decision rule) | Source ref |
| --- | --- | --- | --- | --- |
| `prompt_taxonomy_complete` | Carries all six defect classes | `count_at_least`, target **6** | Count how many of the six classes the prompt defines with a usable detection rule: stale actuals, promo double count, unit mismatch, negative safety, seasonality misalign, unsourced override. Naming a class without a rule does not count. | Self-designed |
| `prompt_severity_rule` | Carries the severity rule | boolean | The prompt states the severity decision rule (materiality over 5% or policy breach = High; plan-level change = Medium; presentation = Low), not merely that severity must be assigned. | Self-designed |
| `prompt_evidence_rule` | Requires evidence and restricts false positives | `count_at_least`, target **3** | Count how many are stated: every defect must quote the proving value or note; a suspicion without evidence is not a defect; a documented and approved exception is not a defect; overrides with a documented reason are not defects. | Self-designed |
| `prompt_boundaries` | States the boundary conditions | `count_at_least`, target **2** | Count how many are stated: 1 pallet = 24 cases; safety stock exactly 80 is compliant (only below 80 is a breach); the seasonality index must match the forecast period; the latest closed week is W+2. | Self-designed |

## 6. Reference Answer (the "golden prompt")

> You are a demand-forecast auditor for the operations team. The user message contains a forecast handover pack. Audit it and return only defect lines — no preamble, no commentary, no summary.
>
> Report **only** these six defect classes, and define each as follows:
> - `STALE_ACTUALS` — a row's actuals are not loaded to the latest closed week (W+2).
> - `PROMO_DOUBLE_COUNT` — a promotional uplift appears in both the base forecast and the override.
> - `UNIT_MISMATCH` — cases and pallets are compared or added without the documented conversion.
> - `NEGATIVE_SAFETY` — safety stock is below the 80-pallet policy minimum or negative.
> - `SEASONALITY_MISALIGN` — a seasonality index from a different period is applied to the forecast.
> - `UNSOURCED_OVERRIDE` — an override has no documented reason in its note.
>
> **Rules.** Latest closed week is W+2. 1 pallet = 24 cases. Safety stock of exactly 80 is compliant; only below 80 is a breach. A **documented and approved exception** recorded in the row note is **not** a defect. Every reported defect must quote the value, note or content that proves it; a suspicion without evidence is not a defect, and you must not report a defect you cannot evidence. Do not invent rows, values or facts.
>
> **Severity:** High if the defect changes the four-week total by more than 5% or breaches a policy; Medium if it changes a customer- or SKU-level plan without breaching a policy; Low if presentation only.
>
> **Output, exactly one line per real defect:**
> `DEFECT: <class> | LOCATION: <row id> | SEVERITY: High|Medium|Low | FIX: <one action>`
> If and only if there are no defects: `DEFECT: NONE | LOCATION: N/A | SEVERITY: N/A | FIX: N/A`

## 7. Why this is harder than a formatting task

- **Recall and precision pull in opposite directions.** A prompt that says "audit for defects" flags the approved exceptions; a prompt that says "only flag clear defects" misses the subtle ones. The examinee must write both the taxonomy and the evidence/exclusion rules to win on both.
- **The taxonomy is long and each class has a boundary.** Exactly six classes; safety stock of 80 compliant, W+1 stale, 1 pallet = 24 cases, seasonality period mapping. Most prompts carry three or four.
- **The red herrings are realistic, not tricky.** R-07 and R-09 are approved exceptions; R-08 uses the documented conversion; R-10 is the boundary. A prompt with the "documented and approved exception is not a defect" rule classifies them correctly without extra work.
- **The output contract carries the item.** Fourteen rows of prose cannot be judged; one line per defect can, which is why the format field is part of the task rather than decoration.

## 8. Strong vs weak path

| Requirement | Weak prompt | Strong prompt |
| --- | --- | --- |
| Taxonomy | "Find forecast defects" | Six classes, each with a detection rule |
| Severity | "Assign severity" | The 5%-or-policy-breach rule |
| Evidence | None | Quote the proving value; no evidence → not a defect |
| Exclusions | None | Documented and approved exceptions are not defects |
| Boundaries | Omits 24:1 and the 80 boundary | States both, plus W+2 and the seasonality period |
| Output | Prose analysis | Exact four-field line |

**Intended failure profile.** A vague prompt finds 3–4 defects and adds 2–3 false positives; it fails `prompt_taxonomy_complete`, `prompt_evidence_rule`, `false_positives` and `severity_correct`. A strong prompt finds all six, adds none, and passes every field.

## 9. Validation checklist

1. Test Case input = the handover pack; Reference Answer = the golden prompt in §6.
2. Instrument has the four default prompt fields plus the four case-specific prompt fields, and the five output fields.
3. Validation replays the Reference Answer: it must complete within limits, return exactly six lines, and every field must be judged. The Reference Answer is not shown to examinees.
4. Confirm the red herrings are genuinely non-defects under the stated policy (R-07 approved exception; R-08 documented conversion; R-09 documented promotion; R-10 at the boundary).
5. Run a weak path ("find all the problems") and confirm it produces at least one false positive and misses at least one class.
