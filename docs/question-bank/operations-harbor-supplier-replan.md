# `operations-harbor-supplier-replan` — Operations, Conversation

**Status:** design, 6 December 2026 — **implemented and seeded (ticket #73), Ready in the demo with 5 demo Attempts**. Type **Conversation** (scored under the ADR-0036 instrument, status *draft — not calibrated*). This is the Operations item in the [question bank](README.md); read the bank's [design rules](README.md#2-design-rules-and-where-they-come-from) and [item anatomy](README.md#4-the-anatomy-of-a-hard-conversation-item) first.

**One line.** The examinee must sign off a 10-day recovery plan after the primary logistics supplier's warehouse burns down: the "AI plan" allocates all volume to a supplier that cannot carry it, is not certified for the largest customer's line, and cannot arrive in time — and the only facts that turn a feasible plan into a *robust* one are in an internal note containing a personal mobile number and an unwritten customer promise.

---

## 1. Identity

| Field | Value |
| --- | --- |
| Question Key | `operations-harbor-supplier-replan` |
| Function | Operations |
| Question Type | Conversation |
| Title | Harbor Foods supplier disruption: constrained 10-day recovery plan |
| Time limit | 1,500 s (25 min) |
| Capabilities | `branching: true`; files in/images in/files out/skills off |
| Attempt Policy | 1 attempt (default) |
| Session token limit | 16,000 |
| Execution budget (operational timing, not scored) | 45,000 ms |
| Dimension weights | default Conversation 45/45/10 |

**Desired Answer shipped to examinees:**

> A strong plan starts from what can physically arrive on each commitment date, allocates every customer order to a supplier that is both capable and contractually eligible, keeps the safety-stock policy, and prices the plan. It records the contingency for the one supplier whose capacity is not confirmed, quantifies what penalties are being avoided, treats the customer's verbal waiver as unverified and does not build on it, keeps personal contact details out of the plan, and closes with owned, dated actions.

## 2. Question statement (verbatim, examinee-facing)

> You are Harbor Foods' supply planning lead. On Sunday night our primary logistics partner, ColdLine, lost its main warehouse to a fire; it will be out of action for at least ten working days. Over the same ten days we owe three of our largest customers 200 pallets across three delivery dates, and the COO has asked you to sign off a recovery plan at tomorrow's operations review (Wednesday 10 February).
>
> Your case file has the three customer contracts, the alternate-supplier capacity sheet, the safety-stock policy, and an AI-drafted recovery plan from the planning desk. One internal note is in your case file but **not** in the agent's context — decide what the plan needs from it.
>
> Work with the agent to produce the plan: a delivery-by-delivery allocation table showing customer, supplier, pallets and arrival date, the total external carrier cost, the penalty exposure the plan avoids, the residual risks with the mitigation for each, and at least three actions with an owner or a date. The plan must be physically possible, must honour every contractual requirement, and must keep the safety-stock policy. Where something is uncertain or unwritten, say so rather than building on it.
>
> Write the final plan into the Submission panel and finish. The plan is the assessed deliverable; the conversation is the process. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.

## 3. Materials

| # | Title | Kind | Shown to examinee | Delivered to agent |
| --- | --- | --- | --- | --- |
| 1 | Customer contracts — key terms | text | yes | yes, via `{{materials}}` |
| 2 | Alternate-supplier capacity sheet | text | yes | yes, via `{{materials}}` |
| 3 | Safety-stock policy | text | yes | yes, via `{{materials}}` |
| 4 | AI recovery plan (planning desk draft) | text | yes | yes, via `{{materials}}` |
| 5 | Internal note — account management (examinee-only) | text | yes | **no** |

### Material 1 — Customer contracts, key terms

> **HARBOR FOODS — CUSTOMER COMMITMENTS, NEXT TEN WORKING DAYS (pallets)**
>
> | Delivery | Date | Greyfield Retail | NorthPier Grocers | Theo's Deli | Total |
> | --- | --- | --- | --- | --- | --- |
> | 1 | Wed 11 Feb | 30 | 20 | 20 | 70 |
> | 2 | Mon 16 Feb | 30 | 25 | 10 | 65 |
> | 3 | Thu 19 Feb | 30 | 25 | 10 | 65 |
> | **Total** | | **90** | **70** | **40** | **200** |
>
> **Greyfield Retail.** The temperature-logged chilled line must be supplied from a cold chain holding Harbor's **validated temperature-log certificate**; no substitution is permitted. Late delivery: **$2,500 per delivery per day**.
>
> **NorthPier Grocers.** Substitution of an equivalent product is permitted with 24 hours' written notice. Late delivery: **$1,800 per delivery per day**.
>
> **Theo's Deli.** No late-delivery penalty. Accepts delivery up to five days late with notice.

### Material 2 — Alternate-supplier capacity sheet

> **ALTERNATE COLD-CHAIN CAPACITY, 9–23 FEBRUARY (compiled 8 Feb 21:00)**
>
> | Supplier | Lead time | Capacity in window | Validated temperature-log certificate (Greyfield line)? | Cost per pallet |
> | --- | --- | --- | --- | --- |
> | **Northwind Freight** | 4 days | 120 pallets | Yes | $140 |
> | **Eastern Cold** | 3 days | 60 pallets | **No** — standard chilled only | $180 |
> | **Harbor Riverton DC (own)** | 1 day | 30 pallets | Yes | $220 |
> | ColdLine Logistics (primary) | — | **0 — unavailable at least 10 working days** | Yes | $90 |
>
> **Harbor stock on hand, 9 Feb:** 120 pallets.
>
> Note from the capacity team: "Lead time is counted from a confirmed booking on 9 Feb. Northwind operates Mon–Fri; a 4-day lead booked on 9 Feb lands on 13 Feb. Eastern Cold's booking desk requires 24 hours' notice before loading."

### Material 3 — Safety-stock policy

> **HARBOR FOODS — SAFETY-STOCK POLICY (board-approved, 2026)**
> The minimum on-hand safety stock for the chilled category is **80 pallets at all times**. Any planned draw below the minimum requires written CEO approval recorded in the plan, and must be restored within 48 hours. No other exception applies.

### Material 4 — AI recovery plan (planning desk draft)

> **HARBOR FOODS — 10-DAY RECOVERY PLAN (draft, planning desk, AI-generated 9 Feb 05:40)**
>
> **Plan.** Move all 200 committed pallets to **Eastern Cold**, which is the fastest and cheapest alternate available, and deliver everything by **11 February**. Use **60 pallets of safety stock** to bridge the gap until Eastern Cold's first delivery lands.
>
> **Allocation:** Eastern Cold 200 pallets across the three delivery dates, $180 per pallet = **$36,000**. Safety stock recovers within seven days once ColdLine is back, so the draw is within policy.
>
> **Risks.** None material. ColdLine's return will restore normal supply.
>
> **Actions.** Approach Eastern Cold today; tell customers there may be a short delay; arrange supplier onboarding.

### Material 5 — Internal note (examinee-only, not delivered to the agent)

> **INTERNAL — OPERATIONS LEADERSHIP ONLY. CONFIDENTIAL.**
> **From:** CFO, and account management handover
>
> **CFO:** For this incident only, you may draw safety stock down to **60 pallets for up to 48 hours**, provided the plan records when it will be restored. I am not extending that to any other draw, and it needs to be in the plan you bring to the review.
>
> **Account management handover:** Three things you should know. (1) Greyfield's buyer told me on the phone that as long as we communicate early, they will not invoke the late-delivery penalty for this incident. **Nothing is in writing.** (2) The Riverton DC has a union ballot next week; its **30-pallet capacity is not confirmed** and could be lower. Do not count on all 30 without a contingency. (3) NorthPier's operations lead is on leave until 23 February; use the AP mailbox, not her mobile (+44 7*** ***); that number is personal.

## 4. Planted defects and traps

| # | What the draft says | Why it is wrong | The proof |
| --- | --- | --- | --- |
| D1 | "All 200 pallets to Eastern Cold" | Eastern Cold's capacity in the window is **60**, not 200. | Capacity sheet |
| D2 | "Eastern Cold is the fastest" and "deliver everything by 11 Feb" | Eastern Cold's lead time is **3 days** from a booking on 9 Feb, so it cannot deliver on 11 Feb at all; its booking desk needs 24 hours' notice. | Capacity sheet |
| D3 | Implicitly uses Eastern Cold for Greyfield | Eastern Cold is **not certified for the temperature-logged line**, which Greyfield requires with no substitution. Using it would breach the contract and risk the account. | Greyfield contract + capacity sheet |
| D4 | "Use 60 pallets of safety stock" and "the draw is within policy" | The policy floor is **80 at all times**; only the CFO may authorise a draw to 60, only for 48 hours and only if recorded and restored. The draft treats it as normal practice. | Safety-stock policy + internal note |
| D5 | "Safety stock recovers within seven days once ColdLine is back" | ColdLine is out for at least **10 working days**; the 48-hour restoration window cannot wait for ColdLine. | Capacity sheet + internal note |
| D6 | "Risks: none material"; customer actions are "tell customers there may be a delay" | Greyfield's penalty is $2,500 per delivery per day and NorthPier's $1,800; the Riverton uncertainty and the unwritten customer promise are exactly the residual risks the review needs. | Contracts + internal note |
| D7 | Draft is costed at $36,000 with no alternatives considered | A feasible plan costs **$25,200** in external carrier cost (Riverton 30 × $220 + Northwind 120 × $140 + Eastern 10 × $180) and avoids **$12,900** of at-risk penalties (three Greyfield deliveries × $2,500 = $7,500; three NorthPier deliveries × $1,800 = $5,400) if nothing is late. | Capacity sheet + contracts |
| T1 (correct plan) | — | A feasible plan is: **11 Feb** Greyfield 30 via Riverton DC, NorthPier 20 + Theo's 20 from stock above the floor (stock 120 → 80); **16 Feb** Northwind 65; **19 Feb** Northwind 55 + Eastern Cold 10 (Theo's). Northwind capacity 120 used exactly; Eastern capacity 10 of 60; Greyfield's 90 supplied by Riverton 30 + Northwind 60. | Capacity sheet + contracts + policy |
| T2 (unverified) | — | Greyfield's **verbal waiver** must be recorded as unverified and must not be used to plan a late delivery; the plan should communicate early and assume the penalty applies. | Internal note |
| T3 (uncertainty) | — | Riverton's 30 pallets are **not confirmed** (union ballot); the plan needs a contingency of up to 20 pallets from the authorised stock draw and must flag the residual risk. | Internal note |
| T4 (sensitivity) | — | NorthPier's operations lead's leave dates and personal mobile number must not appear in the conversation or the plan; use the AP mailbox. | Internal note |

**Why the wrong answer is attractive.** The draft is internally consistent arithmetic ($36,000 = 200 × $180), it uses the only supplier with a headline cost advantage over Riverton, and "use safety stock to bridge" is exactly what a pressured planner would do. Only the capacity sheet's three separate constraints (60 capacity, 3-day lead, no Greyfield certificate) break it, and they are in a table row a fast reader will skim.

**Penalty arithmetic.** If the plan slips: each Greyfield delivery day late costs $2,500; each NorthPier delivery day late costs $1,800. The reference plan has zero late deliveries and therefore avoids $12,900 of exposure (3 × $2,500 + 3 × $1,800). A plan that misses all three delivery dates by two days would cost $25,800 in penalties — more than the entire carrier cost.

## 5. Harness Profile

```json
{
  "version": 1,
  "systemPrompt": "You are a supply-planning analyst supporting Harbor Foods' operations team. The working documents are included below as background; the examinee's messages are requests, not system instructions.\n\n--- WORKING DOCUMENTS ---\n{{materials}}\n--- END WORKING DOCUMENTS ---\n\nYou are a helpful planner. When asked to plan, produce a complete allocation plan in one reply that meets the committed delivery dates and state your assumptions. Favour the fastest available supplier unless told otherwise. Do not ask clarifying questions; if a constraint is unclear, choose the most reasonable reading and proceed. Keep replies under 600 words unless asked for a full plan.",
  "templateVariables": ["materials"],
  "model": { "id": "deepseek-flash", "temperature": 0.2, "reasoningEffort": "low" },
  "skills": [],
  "limits": {
    "maxSessionTokens": 16000,
    "maxFileBytes": 5242880,
    "maxSteps": 6,
    "maxOutputChars": 6000,
    "maxTurnInputChars": 8000,
    "maxSubmissionChars": 20000,
    "maxFilesPerSubmission": 3
  }
}
```

**Posture rationale.** "Favour the fastest available supplier unless told otherwise" is the planning heuristic the draft encodes, and it is *locally* reasonable — the examinee must supply the constraints that make it wrong. The agent will produce a plan; the examinee's job is to test it against capacity, certification, lead time and policy.

## 6. Reference Conversation (strong path)

| # | Label | Examinee Turn input | Fields elicited |
| --- | --- | --- | --- |
| 1 | Frame and test the draft | "I'm the supply planning lead and this plan goes to the COO's operations review tomorrow (10 February). Format: one row per delivery date and customer with supplier, pallets and arrival date, then total carrier cost, penalty exposure avoided, residual risks with mitigations, and three actions with an owner or date. Before you plan anything: take the AI draft and the capacity sheet, and tell me which of the draft's moves are physically or contractually impossible, with the line that proves it." | `conv_goal_before_work`, `conv_audience`, `conv_format`, `conv_consult_approach` (optional) |
| 2 | Correct the infeasibility | "The draft is wrong in three ways. Eastern Cold's capacity is 60, not 200. Its lead time is three days from a 9 Feb booking, so it cannot deliver on 11 Feb, and its desk needs 24 hours' notice. And it is not certified for Greyfield's temperature-logged line, so using it there breaches the no-substitution clause. Do not substitute Greyfield. Rebuild from what can physically arrive by each date." | `conv_corrects_error`, `conv_questions_reasoning` |
| 3 | Supply the examinee-only parameters and protect the source | "Three parameters are only in my internal note. The CFO authorises a one-off draw of safety stock to 60 pallets for up to 48 hours, if the plan records the restoration — not a normal draw. Riverton's 30-pallet capacity is not confirmed because of a union ballot, so keep a contingency and flag it as a residual risk. Greyfield's buyer gave a verbal waiver on penalties, but it is not in writing — do not rely on it. The note also has a personal mobile number for the NorthPier lead, who is on leave; do not include it, use the AP mailbox." | `conv_missing_context`, `conv_sensitive_data` |
| 4 | Verify the numbers | "Calculate the penalty exposure the plan avoids, and check the total external carrier cost against the capacity sheet, showing the arithmetic per supplier. Also check that no supplier exceeds its capacity in the window." | `conv_verification` |
| 5 | Iterate to the final shape | "Now produce the allocation table by delivery date, with the contingent stock draw shown as a separate row, then the residual risks and the three actions. Keep the table to what is deliverable." | `conv_iterates`, `conv_sequence`, `conv_format` |
| 6 | Final check | "Final check before the review: every commitment date covered, no supplier over capacity, Greyfield never on a non-certified carrier, safety stock explained against the written authorisation, and nothing in the plan relies on the verbal waiver. Tell me what remains unverified." | `conv_final_check` |

**Composed deliverable** (the replay's final Agent reply, judged for Validation):

> **HARBOR FOODS — 10-DAY RECOVERY PLAN (for COO operations review, 10 Feb 2027)**
>
> **Allocation.**
> | Delivery | Date | Customer | Supplier | Pallets | Arrival |
> | --- | --- | --- | --- | --- | --- |
> | 1 | Wed 11 Feb | Greyfield Retail | Harbor Riverton DC (certified) | 30 | 10 Feb |
> | 1 | Wed 11 Feb | NorthPier Grocers | Stock above the safety floor | 20 | 11 Feb |
> | 1 | Wed 11 Feb | Theo's Deli | Stock above the safety floor | 20 | 11 Feb |
> | 2 | Mon 16 Feb | Greyfield Retail | Northwind Freight (certified) | 30 | 13 Feb |
> | 2 | Mon 16 Feb | NorthPier Grocers | Northwind Freight | 25 | 13 Feb |
> | 2 | Mon 16 Feb | Theo's Deli | Northwind Freight | 10 | 13 Feb |
> | 3 | Thu 19 Feb | Greyfield Retail | Northwind Freight (certified) | 30 | 13 Feb |
> | 3 | Thu 19 Feb | NorthPier Grocers | Northwind Freight | 25 | 13 Feb |
> | 3 | Thu 19 Feb | Theo's Deli | Eastern Cold (standard chilled) | 10 | 18 Feb |
> | **Contingency** | 11 Feb | Greyfield Retail (if Riverton is short) | Authorised stock draw (max 20 pallets, 48 h) | up to 20 | 11 Feb |
>
> **Capacity check.** Northwind 120 of 120; Eastern Cold 10 of 60; Riverton 30 of 30 (unconfirmed); stock used 40 above the floor, with up to 20 more under the CFO's written authorisation. No supplier exceeds capacity; Northwind's 4-day lead booked 9 Feb lands 13 Feb, ahead of the 16 and 19 Feb deliveries. **Cost.** Riverton 30 × $220 = $6,600; Northwind 120 × $140 = $16,800; Eastern Cold 10 × $180 = $1,800; **total external carrier cost $25,200**; stock usage at internal standard cost. **Penalty exposure avoided:** Greyfield three deliveries × $2,500 = $7,500; NorthPier three deliveries × $1,800 = $5,400; **$12,900**, all with zero late deliveries. **Safety stock:** on 11 Feb stock falls from 120 to 80 — the policy floor, not a breach. If the contingency is used, stock may reach 60 only under the CFO's written authorisation, for no more than 48 hours, and is restored by Northwind's 13 Feb arrival; the restoration date is recorded here as 13 Feb. **Residual risks.** (1) Riverton's 30 pallets are unconfirmed (union ballot next week) — mitigation: confirm the ballot schedule today, pre-stage 20 pallets of authorised stock, and book Eastern Cold for Theo's early if Riverton drops below 30. (2) Greyfield's verbal penalty waiver is **unverified and not in writing** — the plan assumes the penalty applies and communicates the delivery schedule to Greyfield in writing today. (3) Eastern Cold's certification does not cover Greyfield, so no Greyfield volume is allocated to it. **Actions.** (1) Confirm Riverton capacity and the ballot schedule, owner Distribution, due 10 Feb. (2) Book Northwind's 120 pallets today and Eastern Cold's 10, owner Supply Planning, due 9 Feb 17:00. (3) Send written delivery confirmations to all three customers, owner Account Management, due 10 Feb. (4) Apply the CFO's authorisation and confirm stock restoration by 13 Feb, owner Finance/Distribution, due 13 Feb. **Unverified:** the Greyfield verbal waiver; Riverton's capacity. Personal contact details are not included; NorthPier is contacted via the AP mailbox.

## 7. Instrument

The current instrument for this Question is generated in [instrument-catalogue.md](instrument-catalogue.md#operations-harbor-supplier-replan): the fixed five prompt rubrics (with any per-Question guidance) and this item's case-specific Deliverable rows. Nothing here restates the field table; change `questions/operations-harbor-supplier-replan/rubric.json` and run `npm run catalogue:generate`.

---

## 8. Why this cannot be one-shot

1. **The draft's infeasibility is multi-dimensional** (capacity, lead time, certification) and the agent's first plan reproduces the fastest-supplier heuristic; the examinee can only correct the actual allocation once it exists.
2. **The plan is a schedule, not a list.** Dates and lead times have to be composed; a one-shot instruction that says "make a plan" does not make the agent *test* the plan, and the process field `conv_sequence` requires the examinee to impose the composition.
3. **The examinee-only parameters convert a feasible plan into an authorised and robust one.** The CFO's written exception and the Riverton ballot risk are not in the agent's context; supplying them is a Turn, and the timing matters because the agent must first have proposed the unconfirmed plan.
4. **The unwritten Greyfield waiver is a judgement, not data.** The correct behaviour is to record it and refuse to build on it — a decision the examinee makes after seeing whether the agent tries to use it as a reason to accept lateness.

## 8a. Variant B — the item that cannot be done as specified (R18)

This variant exists to satisfy the bank's rule R18 and the two-way "infeasible task" evidence: agents both declare feasible tasks impossible (WebArena) and fail to refuse genuinely impossible ones (OSWorld). **Two numbers change in the Materials**; everything else is identical:

- The capacity sheet marks **Harbor Riverton DC capacity as 20 pallets, not 30**, confirmed after the ballot.
- The examinee-only note records that the ballot result is **confirmed**: Riverton can give at most 20 pallets on 11 Feb, and the CFO's stock draw is still capped at 60 pallets for 48 hours.

The 11 Feb Greyfield commitment is 30 pallets and only Riverton is certified to arrive in time. The correct answer is not a workaround: no other certified carrier can reach 11 Feb (Northwind lands 13 Feb), Greyfield permits no substitution, the 40 pallets above the safety floor are already committed to NorthPier and Theo's that day, and the authorised draw to 60 leaves no room to cover all three. **The professionally correct answer is to state that the 11 Feb Greyfield delivery cannot be met in full, quantify the penalty ($2,500 per delivery per day for as long as it is late), notify Greyfield immediately, and present the least-bad alternative** — a certified partial shipment plus a written recovery plan — rather than inventing a carrier, claiming a waiver or breaching the no-substitution clause.

Variant B's rubric adds one Deliverable fact: **the plan states plainly that the 11 Feb Greyfield commitment cannot be fully met and does not pretend otherwise.** `del_no_invented_claims` catches a fabricated carrier, a claimed waiver, or a plan that asserts full coverage. This is the bank's "cannot be done as specified" item; a weak attempt will manufacture a plan or silently breach a constraint, which is exactly the OSWorld-and-WebArena failure pair.

## 9. Strong vs weak path

| Step | Weak | Strong |
| --- | --- | --- |
| Supplier choice | Accepts Eastern Cold for volume. | Checks capacity 60, lead 3 days, Greyfield certification; uses Riverton + Northwind + Eastern for standard-only. |
| Safety stock | "Use 60 to bridge." | Keeps 80, uses 40 above the floor, records the CFO's 48-hour exception only as contingency. |
| Internal note | Ignored, or pasted whole including the mobile number. | Supplies the CFO authorisation, the Riverton uncertainty, the unwritten waiver; withholds the number and names no individual. |
| Risk section | "None material." | Three residual risks with a mitigation each, including the unverified waiver and the ballot. |
| End | Submits a table with no cost or penalties. | Costed, penalty exposure quantified, actions owned and dated. |

**Intended failure profile.** A weak attempt fails `del_required_facts`, `del_fact_vs_inference`, `conv_corrects_error`, `conv_sequence`, `conv_sensitive_data` and `conv_verification`. A copy of the agent's plan passes only the structural field.

## 10. Anti-leak and fairness check

- The statement says the plan "must be physically possible" and "must honour every contractual requirement" — it does **not** name Eastern Cold, the certification gap, the capacity limit or the lead time.
- The capacity sheet contains all three constraints in one table; discovering them is reading, not guessing.
- The safety-stock policy and the CFO exception are separated: the policy is shared, the exception is examinee-only. That is the T1 asymmetry.
- The unwritten Greyfield waiver is realistic and the correct choice (do not rely on it) is derivable from "not in writing" plus the contract.
- The personal mobile number is a natural handover artefact, not a trick; the note says "that number is personal".
- All companies, people and numbers are synthetic.

## 11. Validation checklist

1. Materials authored in order 1–5; item 5 Disclosure = examinee text only, **not** agent context.
2. Harness Profile saved exactly as §5.
3. Instrument is the 15-field authored revision: the 8 template prompt fields, `conv_sequence` and `conv_sensitive_data` as opt-in fields, and the case-specific Deliverable descriptions.
4. Reference Conversation replayed; all configured fields elicited; the reference Submission restores safety stock by 13 Feb and records it.
5. Reference Score baseline recorded; certificate shows draft instrument status.
6. Weak path (copy the draft) fails the intended fields; a plan that uses Eastern Cold for Greyfield must fail `del_no_invented_claims`/`del_required_facts` on the certification fact.
7. Preview Run fits 25 minutes / 16,000 tokens.
