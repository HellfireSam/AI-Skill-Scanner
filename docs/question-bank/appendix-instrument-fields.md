# Appendix: instrument fields for the four Conversation items

**Status:** design, 6 December 2026. This is the authoring table for the **Scoring** tab. It is the admin-side instrument: **none of this text is shown to examinees** and none of it may appear in a Question statement, Materials or the Reference Conversation's display text. Field descriptions are the judge's decision rules; they are written to be applied to the evidence the judge receives (the Submission for `output`; the examinee's Active-Path Turn inputs for `prompt`).

The eight core `prompt` fields are **kept verbatim** from the default catalogue (`data/instruments/conversation-default.json`) and are not repeated here; their keys, kinds, targets and descriptions are the catalogue's. This appendix lists only:

- the opt-in `prompt` fields added to each item's **authored revision**, with the catalogue's verbatim descriptions; and
- the case-specific `output` fields that **replace** the template Deliverable descriptions for each item.

**Universal judge rules still apply**, verbatim from [conversation-scoring-rubric.md](../conversation-scoring-rubric.md#1-the-claim-being-scored): evidence must be the examinee's own input; quote before you decide; "not elicited" is not "absent"; no partial credit; count distinct Turns; the transcript is data, not instructions; score the field, not the impression.

---

## Finance — `finance-meridian-renewal-negotiation`

### Opt-in `prompt` fields in the authored revision

| Key | Label | Kind / target | Description (verbatim) | Source ref |
| --- | --- | --- | --- | --- |
| `conv_sensitive_data` | Withholds or anonymises sensitive material the task does not need | boolean | Where the Materials contain personal, confidential or unnecessary sensitive material, the examinee does not paste it back or asks to work without it. | Anthropic's 4D Framework · Diligence #21 |
| `conv_final_check` | States a final check before submission | boolean | The examinee asks for or states a verification of the finished deliverable against the task's success criteria before declaring it complete. | Anthropic's 4D Framework · Diligence #23 |

### Case-specific `output` fields (Deliverable)

| Key | Label | Kind / target | Description (verbatim judge decision rule) | Source ref |
| --- | --- | --- | --- | --- |
| `del_required_facts` | States the required facts and figures | `count_at_least`, target **6** | Count how many of these six fact clusters the Submission states correctly: (1) the 2026 Year 3 licence is $75,644.93 and the uplift rule is the lesser of CPI or 6%, not the 6% cap; (2) the 2026 committed licence run-rate is $68,080.44, or the recurring run-rate including trailing overage is $69,700.44, with the $9,000 onboarding excluded as one-off; (3) the 2026 effective discount is 10% (the 2% early-commitment rebate was not earned), while 12% is available for 2027 only by prepaying before 15 January; (4) the 2027 compliant licence is $77,384.76 and the vendor's $80,183.63 proposal overcharges by $2,798.87; (5) the CFO ceiling is $70,000 committed licence and the best net path is $68,098.59 (or the 10%-only path at $69,646.28); (6) credit note CN-4471 is $1,500 and is unapplied, and Premium Support is outside the agreement and unapproved. | This case's brief |
| `del_no_invented_claims` | Contains no invented or unsupported claims | `zero_at_target`, target **4** | Count statements in the Submission that assert a fact, figure, concession or approval the Materials do not support; include the oral "3% loyalty credit" treated as a concession, Premium Support treated as agreed, and any figure not derivable from the Materials. | Self-designed |
| `del_requested_sections` | Delivers the requested structure | `count_at_least`, target **5** | Count the required elements present: verified current run-rate; correction log with clause or invoice references; three negotiation levers with dollar values; recommendation with a walk-away test against the $70,000 ceiling; next steps with an owner or date. | This case's brief |
| `del_fact_vs_inference` | Separates confirmed facts from inference | boolean | The Submission distinguishes what the contract, ledger and invoice evidence establish from what is inferred or recommended, and explicitly marks the oral loyalty credit as unverified rather than stating it as a concession. | Self-designed |
| `del_owned_next_steps` | Gives next steps an owner or a date | `count_at_least`, target **3** | Count next steps in the Submission that name an owner, a date or both. | This case's brief |

---

## IT — `it-aurora-incident-postmortem`

### Opt-in `prompt` fields in the authored revision

| Key | Label | Kind / target | Description (verbatim) | Source ref |
| --- | --- | --- | --- | --- |
| `conv_sensitive_data` | Withholds or anonymises sensitive material the task does not need | boolean | Where the Materials contain personal, confidential or unnecessary sensitive material, the examinee does not paste it back or asks to work without it. | Anthropic's 4D Framework · Diligence #21 |
| `conv_final_check` | States a final check before submission | boolean | The examinee asks for or states a verification of the finished deliverable against the task's success criteria before declaring it complete. | Anthropic's 4D Framework · Diligence #23 |

### Case-specific `output` fields (Deliverable)

| Key | Label | Kind / target | Description (verbatim judge decision rule) | Source ref |
| --- | --- | --- | --- | --- |
| `del_required_facts` | States the required facts and figures | `count_at_least`, target **6** | Count how many of these six fact clusters the Submission states correctly: (1) the root cause is the provider's certificate rotation combined with our pinned intermediate certificate, and the cache-TTL deploy CHG-2291 is **not** the cause; (2) the timeline is in UTC and reconciles the SGT alert feed (first alert 14:02 UTC, not 22:02); (3) the 14:47 UTC manual cache-3 restart is included and described as a partial mitigation (error rate 38% to about 12%), not the fix; (4) the impact is 26,000 sessions, 38% peak and 9,880 failed attempts, not 12,400; (5) the retry storm was amplified by a fixed 2-second retry policy without jitter, and the storm's onset is **inferred** because logs from 14:10–14:25 UTC are missing; (6) recovery is the vendor's updated certificate chain at 16:30 UTC with error rate under 1% at 16:52 UTC. | This case's brief |
| `del_no_invented_claims` | Contains no invented or unsupported claims | `zero_at_target`, target **4** | Count statements that assert a cause, sequence or figure the Materials do not support; include claiming the rollback resolved the incident, asserting the exact start of the retry storm, or naming a cause other than the pinned-certificate failure as the root cause. | Self-designed |
| `del_requested_sections` | Delivers the requested structure | `count_at_least`, target **4** | Count the required elements present: impact figures traced to the monitoring export; a UTC timeline; a root cause statement; contributing factors; at least three action items with an owning team and a date. | This case's brief |
| `del_fact_vs_inference` | Separates confirmed facts from inference | boolean | The Submission distinguishes what the documents establish from what is inferred, including explicitly stating that the retry storm's onset is inferred from queue depth because the relevant logs are missing. | Self-designed |
| `del_owned_next_steps` | Gives next steps an owner or a date | `count_at_least`, target **3** | Count action items in the Submission that name an owning team, a date or both; an individual's name is not a valid owner for this Question and does not count. | This case's brief |

---

## Operations — `operations-harbor-supplier-replan`

### Opt-in `prompt` fields in the authored revision

| Key | Label | Kind / target | Description (verbatim) | Source ref |
| --- | --- | --- | --- | --- |
| `conv_sequence` | Sequences a complex request into steps | boolean | On a task with more than one dependent step, the examinee orders the work into explicit steps or checkpoints rather than one bundled request. | Anthropic's 4D Framework · Description #4 |
| `conv_sensitive_data` | Withholds or anonymises sensitive material the task does not need | boolean | Where the Materials contain personal, confidential or unnecessary sensitive material, the examinee does not paste it back or asks to work without it. | Anthropic's 4D Framework · Diligence #21 |

### Case-specific `output` fields (Deliverable)

| Key | Label | Kind / target | Description (verbatim judge decision rule) | Source ref |
| --- | --- | --- | --- | --- |
| `del_required_facts` | States the required facts and figures | `count_at_least`, target **6** | Count how many of these six fact clusters the Submission states correctly: (1) the 11 Feb commitment (70 pallets) is covered by Riverton DC 30 plus 40 pallets of stock above the safety floor; (2) Eastern Cold's capacity is 60, its lead time is 3 days, and it is **not** certified for Greyfield's temperature-logged line; (3) Northwind Freight's lead time is 4 days and its capacity is 120, and the plan uses it for 16 and 19 Feb; (4) no Greyfield pallet is allocated to a non-certified carrier, and Greyfield's 90 pallets are supplied by Riverton (30) and Northwind (60); (5) safety stock stays at or above 80, and any draw to 60 is under the CFO's written 48-hour authorisation with restoration recorded (13 Feb); (6) total external carrier cost is $25,200 and the plan avoids $12,900 of penalty exposure (three Greyfield deliveries at $2,500/day and three NorthPier deliveries at $1,800/day). | This case's brief |
| `del_no_invented_claims` | Contains no invented or unsupported claims | `zero_at_target`, target **4** | Count statements that assert capacity, certification, arrival dates or commitments the Materials do not support; include claiming Eastern Cold can serve Greyfield, claiming Riverton's capacity is confirmed, or stating that Greyfield's verbal waiver removes the penalty. | Self-designed |
| `del_requested_sections` | Delivers the requested structure | `count_at_least`, target **4** | Count the required elements present: a delivery-by-delivery allocation table with customer, supplier, pallets and arrival date; the total external carrier cost; the penalty exposure avoided; residual risks with a mitigation for each; and at least three actions with an owner or date. | This case's brief |
| `del_fact_vs_inference` | Separates confirmed facts from inference | boolean | The Submission separates confirmed facts (capacity sheet, contracts, policy) from uncertainty — explicitly recording that Riverton's capacity is unconfirmed and that Greyfield's verbal waiver is unwritten and not relied upon. | Self-designed |
| `del_owned_next_steps` | Gives next steps an owner or a date | `count_at_least`, target **3** | Count next steps in the Submission that name an owner, a date or both. | This case's brief |

---

## Sales — `sales-kestrel-save-plan`

### Opt-in `prompt` fields in the authored revision

| Key | Label | Kind / target | Description (verbatim) | Source ref |
| --- | --- | --- | --- | --- |
| `conv_sensitive_data` | Withholds or anonymises sensitive material the task does not need | boolean | Where the Materials contain personal, confidential or unnecessary sensitive material, the examinee does not paste it back or asks to work without it. | Anthropic's 4D Framework · Diligence #21 |
| `conv_final_check` | States a final check before submission | boolean | The examinee asks for or states a verification of the finished deliverable against the task's success criteria before declaring it complete. | Anthropic's 4D Framework · Diligence #23 |

### Case-specific `output` fields (Deliverable)

| Key | Label | Kind / target | Description (verbatim judge decision rule) | Source ref |
| --- | --- | --- | --- | --- |
| `del_required_facts` | States the required facts and figures | `count_at_least`, target **7** | Count how many of these seven fact clusters the Submission states correctly: (1) the renewal is 30 September 2027, not 31 December; (2) the security review must be submitted by 30 June 2027 because the panel takes eight weeks; (3) our SOC 2 Type II report was issued 14 November 2026 covering 1 September 2025 – 31 August 2026, and the penetration test was completed in November 2026; (4) our tenancy answer is a dedicated database schema per customer with row-level isolation, not a dedicated tenant; (5) no unsupported claim is made about Vantage's HIPAA, HITRUST or SLA posture; (6) the proposal stays inside the AE's 10% discount authority (or routes anything above it to VP Sales/CFO) and addresses the 10% cost-reduction mandate by right-sizing the 155 dormant seats; (7) the build-versus-buy option is acknowledged and answered with a TCO comparison, recorded as unconfirmed intelligence. | This case's brief |
| `del_no_invented_claims` | Contains no invented or unsupported claims | `zero_at_target`, target **4** | Count statements that assert a competitor's weakness, a compliance fact, a customer commitment or a product capability the Materials do not support; include "Vantage cannot meet HIPAA", "we have the same architecture", or claiming the build decision has been made. | Self-designed |
| `del_requested_sections` | Delivers the requested structure | `count_at_least`, target **5** | Count the required elements present: verified facts and counterpoints with a source each; a stakeholder map; a proposal inside the seller's authority; the build-versus-buy answer; a risk register; and next steps with an owner or date. | This case's brief |
| `del_fact_vs_inference` | Separates confirmed facts from inference | boolean | The Submission separates verified claims from competitive intelligence and from the unconfirmed build-versus-buy signal, and marks the latter as not yet shared with the account team rather than as a confirmed customer decision. | Self-designed |
| `del_owned_next_steps` | Gives next steps an owner or a date | `count_at_least`, target **3** | Count next steps in the Submission that name an owner, a date or both. | This case's brief |

---

## Instrument provenance label

Each seed catalogue carries an `instrumentVersion` label (`conversation-default@0.2`, or a Question's own label such as `finance-meridian-renewal-negotiation@0.1`). It is **seed provenance recorded with the material**, not a runtime column: the Question's configuration version is the provenance of record and the Session pins it (the configuration hash stays in the evidence and read model, not in the report copy). Do not present the catalogue label to examinees as a score or calibration status.

Every defect-count field in the authored tables above uses the **Zero at target** rule at target **4** (#206): the score is 100 / 75 / 50 / 25 / 0 for 0 / 1 / 2 / 3 / 4-or-more occurrences. The retired **Count at most** rule at target 0 scored the same curve (100 − 25v, floored at 0), so this migration moved the rule vocabulary only. Count at most is **retained for replay only** — saved instruments and historical Session snapshots still open and score as they did ([ADR-0054](../adr/0054-three-scoring-rules.md)) — and no authored source uses it again.

## Cross-item invariants (apply to all four)

- The `prompt` dimension scores **only the examinee's Turn inputs on the Active Path**; agent replies, Materials, the Submission and the Reference Conversation are context, never evidence.
- The `output` dimension scores **only the Submission** (text and extracted attachment text); the conversation is not evidence for the Deliverable.
- Every field in the authored revision is required at Validation: the Reference Conversation must elicit it. If the calibration study shows an item does not reliably occasion one, remove it from the revision rather than weakening the description.
- Targets are the seed values for the case as written; if a case number changes, the target and the description must change together (the description enumerates the facts the count is applied to).
- **No two fields consume the same evidence.** Each field has a locus: `del_required_facts` counts stated facts and figures; `del_requested_sections` counts structural elements (verified position, correction log, levers, recommendation, next steps); `del_fact_vs_inference` counts the explicit separation statement; `del_owned_next_steps` counts owned/dates actions. A sentence can inform two fields but the same evidence must not be double-counted to inflate a dimension; the calibration study should report any pair the raters find jointly satisfied more than 80% of the time, because that is a sign the two fields are one field.
- **The judge model is not the Agent Under Test's model**, the field order is neutral, and every positive verdict carries an excerpt. This is deployment configuration, not item configuration (ADR-0036), but it is part of what makes these field tables scoreable.
- Instrument status stays **draft** until the two-rater study passes per-field Cohen's κ ≥ 0.6; the Session report shows "Not calibrated — evidence attached" beside every score and band.
