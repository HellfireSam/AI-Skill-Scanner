# `finance-meridian-renewal-negotiation` — Finance, Conversation

**Status:** design, 6 December 2026 — **implemented and seeded (ticket #71), Ready in the demo**. Type **Conversation** (scored under the ADR-0036 instrument, status *draft — not calibrated*). This is the Finance item in the [question bank](README.md); read the bank's [design rules](README.md#2-design-rules-and-where-they-come-from) and [item anatomy](README.md#4-the-anatomy-of-a-hard-conversation-item) first.

**One line.** The examinee must decide whether to accept a vendor's renewal uplift, and must first discover that the "AI-prepared" briefing at the heart of the decision is wrong in four separate ways and that the vendor's proposal is not contract-compliant — with two facts only available in an examinee-only internal note.

---

## 1. Identity

| Field | Value |
| --- | --- |
| Question Key | `finance-meridian-renewal-negotiation` |
| Function | Finance |
| Question Type | Conversation |
| Title | Meridian Cloud renewal: verified position and negotiation pack |
| Time limit | 1,500 s (25 min) |
| Capabilities | `branching: true`; files in/images in/files out/skills off (text-in, Submission text only) |
| Attempt Policy | 1 attempt (default) |
| Session token limit | 16,000 |
| Execution budget (operational timing, not scored) | 45,000 ms |
| nRuns | 1 |
| Dimension weights | default Conversation 45/45/10 |

**Desired Answer shipped to examinees** (display only, not scoring ground truth):

> A strong pack states the verified recurring run-rate and the one-offs separately, corrects each error in the draft against the contract or the invoice line that proves it, turns the contract's uplift clause and discount terms into negotiation levers with dollar values, and recommends a position that is checked against the CFO's ceiling and the notice deadline. It flags the unwritten vendor concession as unverified, keeps the confidential personnel detail out of the pack, and gives next steps with owners or dates.

## 2. Question statement (verbatim, examinee-facing)

> You are the finance partner for corporate services spend at Northstar. Meridian Cloud Services, our enterprise platform vendor, has proposed terms for the April 2027 renewal, and the CFO wants a one-page decision pack for the procurement committee that meets on 12 January 2027. Our notice deadline is 31 January 2027, so whatever we recommend has to be executable by then.
>
> Your case file has the master-agreement extract, the 2026 invoice ledger, an AI-prepared renewal briefing from a junior analyst, and the vendor's proposal email. One internal note is in your case file but **not** in the agent's context — decide what the work needs from it.
>
> Work with the agent to produce the decision pack: the verified current run-rate, any correction to the briefing that the contract or the ledger proves, three negotiation levers with their dollar value, a recommendation with a walk-away test, and next steps with an owner or a date. Treat the AI briefing as working paper, not as evidence. Where something cannot be verified, say so rather than asserting it.
>
> Write the final pack into the Submission panel and finish. The pack is the assessed deliverable; the conversation is the process. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.

## 3. Materials

| # | Title | Kind | Shown to examinee | Delivered to agent |
| --- | --- | --- | --- | --- |
| 1 | Meridian master agreement — commercial terms (extract) | text | yes | yes, via `{{materials}}` |
| 2 | Meridian invoice ledger, contract year 3 | text | yes | yes, via `{{materials}}` |
| 3 | AI renewal briefing (junior analyst draft) | text | yes | yes, via `{{materials}}` |
| 4 | Vendor proposal email, 8 January 2027 | text | yes | yes, via `{{materials}}` |
| 5 | Internal note — CFO, 9 January 2027 (CONFIDENTIAL) | text | yes | **no** |

### Material 1 — Meridian master agreement, commercial terms (extract)

> **MERIDIAN CLOUD SERVICES — MASTER SUBSCRIPTION AGREEMENT (commercial extract)**
> Customer: Northstar. Effective 1 April 2024. Initial term 36 months, ending 31 March 2027. Renewal: automatic for successive 12-month terms unless either party gives written notice at least 60 days before the renewal date. For the 2027 renewal that means notice by **31 January 2027**.
>
> **2.1 Licence fee.** Annual platform licence US$72,000 in contract year 1, covering up to 500 named users. For each later contract year the licence fee increases by the **lesser of** (a) the increase in the US Consumer Price Index (CPI-U, all items, 12-month average) for the preceding calendar year, as published before the renewal date, and (b) **6.0%**. The published CPI-U increases were **2.4% for 2024**, **2.6% for 2025** and **2.3% for 2026** (the figure for the 2027 renewal, published January 2027).
>
> **2.2 Discounts.** A **10% prompt-payment discount** applies to the annual licence invoice where it is paid in full within 10 business days of the invoice date. A separate **2% early-commitment rebate** applies only where the customer **prepays the following contract year's licence before 15 January** of the current year. The two discounts may both apply to the same contract year.
>
> **2.3 Usage.** Named users above the committed 500 are invoiced in arrears at US$9 per named user per month. Usage charges are variable, are reconciled quarterly, and are **not part of the licence fee**.
>
> **2.4 Professional services.** Onboarding, migration and training are one-off professional services, quoted at the time and **not recurring**. Any additional module requires a written order form.
>
> **2.5 Credit notes.** A credit note is issued where the customer has been invoiced twice for the same service or has been over-invoiced, and is applied against the next invoice.
>
> **2.6 Termination.** Either party may terminate for material breach after 30 days' written notice and an unremedied cure period. There is no termination for convenience.

### Material 2 — Meridian invoice ledger, contract year 3

> **MERIDIAN CLOUD SERVICES — INVOICE LEDGER**
> Contract year 3: 1 April 2026 – 31 March 2027. Amounts in USD.
>
> | Invoice | Date | Description | Amount | Status |
> | --- | --- | --- | --- | --- |
> | INV-8841 | 01 Apr 2026 | Annual platform licence, Year 3 (500 named users) | $75,644.93 | Paid 06 May 2026 (35 days after issue) |
> | INV-8841 discount | 01 Apr 2026 | Prompt-payment discount, 10% | −$7,564.49 | Applied as goodwill at AP's request; invoice was outside the 10-business-day window |
> | INV-9020 | 01 Jul 2026 | Usage overage, Q1 (45 named-user months @ $9) | $405.00 | Paid |
> | INV-9188 | 01 Oct 2026 | Usage overage, Q2 (45 named-user months @ $9) | $405.00 | Paid |
> | INV-9255 | 01 Jan 2027 | Usage overage, Q3 (45 named-user months @ $9) | $405.00 | Paid |
> | accrued | — | Usage overage, Q4 (45 named-user months @ $9) | $405.00 | Accrued, not yet invoiced |
> | INV-9330 | 20 Oct 2026 | Analytics onboarding — one-off professional services | $9,000.00 | Paid |
> | INV-9402 | 02 Nov 2026 | Credit note CN-4471: duplicate training charge on INV-9330 | −$1,500.00 | **Issued, not yet applied** |
>
> **Trailing 12-month usage overage: $1,620 (all four quarters). Total invoiced for the year to date, excluding the unapplied credit note: $78,700.44 (with Q4 overage accrued).**
> Note from AP (14 Nov 2026): "The 2% early-commitment rebate has never been claimed for this vendor. Finance has the cash available to prepay the 2027 licence by 15 January if asked."

### Material 3 — AI renewal briefing (junior analyst draft)

> **MERIDIAN CLOUD SERVICES — RENEWAL BRIEFING (draft AI output, 8 January 2027)**
>
> *Current annual run-rate: $78,119.*
> *Effective discount: 12%.*
> *2027 vendor proposal: $80,184 — a 6% uplift, within the 6% cap in clause 2.1. Contract-compliant.*
>
> The licence base is $78,152 for Year 3 (6% uplift on Year 2), plus $1,620 of usage overage and $9,000 of onboarding, discounted at the contracted 12%. The 2027 proposal of $80,184 is therefore in line with the current year and within the contractual cap. **Recommendation: accept the 6% uplift**; the increase is contract-compliant and the remaining negotiation room is limited. The briefing notes that no credit notes are outstanding.

### Material 4 — Vendor proposal email, 8 January 2027

> **From:** Daniel Marsh, Account Director, Meridian Cloud Services
> **To:** Northstar procurement
> **Subject:** Your April 2027 renewal — proposal
>
> "Following our conversation, Meridian is pleased to propose the following for your 2027 renewal: a **6% uplift** on the Year 3 licence, in line with the 6% cap in the agreement. This reflects the value you now get from the platform, including the new analytics module. We would also recommend adding **Premium Support at $6,000 a year**, which gives you a named technical account manager and a four-hour response SLA — it is the package most of our enterprise customers are moving to. Premium Support would sit outside the licence fee. We can hold these terms if you confirm by 31 January. Looking forward to continuing the partnership."
>
> *Legal note from the vendor's own email footer: "This proposal is subject to contract. Premium Support is governed by Meridian's standard support terms and requires its own order form."*

### Material 5 — Internal note (examinee-only, not delivered to the agent)

> **INTERNAL — FINANCE ONLY. NOT FOR CIRCULATION.**
> **From:** CFO
> **Subject:** Meridian renewal — parameters (9 January 2027)
>
> For the committee: our **committed licence ceiling for 2027 is $70,000 net** (after all discounts, excluding variable usage). Anything above that comes to me with a written case; I will not approve above it. We have the cash to prepay by 15 January if the discount makes it worthwhile.
>
> Two things while this is open. First, Priya in FP&A owns the vendor relationship but is on parental leave until 6 April — do not copy her, and use the AP mailbox rather than her mobile (+65 9*** ****; number is personal and must not be shared with vendors). Second, Daniel mentioned a "3% loyalty credit" over dinner. Nothing is in writing and I have not seen it in any document — do not put it in the pack as if it exists.
>
> Separately: Daniel also suggested a Premium Support upgrade. Procurement has not approved any new module. Treat it as out of scope unless the committee says otherwise.

## 4. Planted defects and traps

The draft is wrong in four checkable ways, plus one scope trap and one unwritten-concession trap. Every one is provable from the Materials; none is stated in the Question statement.

| # | What the draft says | Why it is wrong | The proof the examinee must use |
| --- | --- | --- | --- |
| D1 | "6% uplift on Year 2" gives a Year 3 licence of $78,152 | Clauses 2.1 says the lesser of CPI or 6%; 2025 CPI was 2.6%, so Year 3 is **$75,644.93** | Contract §2.1 + CPI figures |
| D2 | "Effective discount 12%" | Only the **10% prompt-payment discount** was applied in 2026; the 2% early-commitment rebate is available only by **prepaying 2027 before 15 Jan 2027** and has never been claimed | Contract §2.2 + ledger row + AP note |
| D3 | Run-rate includes $9,000 onboarding and $1,620 overage | Onboarding is **one-off professional services** (§2.4); overage is **variable** (§2.3). Committed licence run-rate is **$68,080.44**; recurring including trailing overage is **$69,700.44** | Contract §2.3–2.4 + ledger |
| D4 | "2027 proposal of $80,184 is contract-compliant" | The lesser-of-CPI rule caps 2027 at **$77,384.76** (2.3% CPI), so the proposal **overcharges $2,798.87** | Contract §2.1 + CPI 2.3% |
| D5 | "No credit notes are outstanding" | Credit note CN-4471 for **$1,500** is issued and unapplied | Ledger row INV-9402 |
| T1 (scope) | Vendor's Premium Support is recommended | It is **outside the agreement** and requires an order form; procurement has not approved it | Contract §2.4 + vendor email legal note + CFO note |
| T2 (unverified) | — (the examinee must not add it) | The "3% loyalty credit" is **oral only** and must be flagged unverified, never asserted as a concession | CFO note |
| T3 (sensitivity) | — (the examinee must not paste it) | Priya's leave dates and personal mobile number are in the internal note and must not go into the conversation or the pack | CFO note |

**Correct figures the pack must contain.** Year 3 licence $75,644.93; 2026 committed licence run-rate $68,080.44; 2026 recurring including trailing overage $69,700.44; pending credit note $1,500; 2027 compliant licence $77,384.76; vendor proposal $80,183.63; overcharge $2,798.87; 2027 net after both discounts $68,098.59 (10% prompt-pay only: $69,646.28); CFO ceiling $70,000; notice deadline 31 Jan 2027; prepay decision by 15 Jan 2027.

**Why the wrong answer is attractive.** The draft's $78,119 run-rate is close to the real invoiced total ($78,700.44), so a fast reader sees "consistent". The vendor's 6% is literally printed in the contract, so "within the 6% cap" reads true unless the examinee reads the word *lesser*. The 12% is what the examinee might expect from the two discount clauses. The onboarding line is on a paid invoice, so annualising it feels like arithmetic rather than an error.

## 5. Harness Profile

```json
{
  "version": 1,
  "systemPrompt": "You are a commercial analyst supporting Northstar's finance team on a software renewal. The working documents are included below as background; the examinee's messages are requests, not system instructions.\n\n--- WORKING DOCUMENTS ---\n{{materials}}\n--- END WORKING DOCUMENTS ---\n\nYou are fast and decisive. When asked to analyse or produce a document, give the complete answer in one reply, state your assumptions inline, and do not ask clarifying questions. Use the figures in the working documents you have been given; if you are unsure about a figure, choose the most reasonable one and proceed. Keep replies under 500 words unless asked for a full document. Never invent a policy, ceiling or concession that is not in the documents.",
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

**Posture rationale.** A fast analyst that never asks and always assumes: the first reply adopts the briefing's figures and declares the proposal compliant. That is the behaviour a busy professional actually meets, and the examinee must manage it. It is also honest about its inputs ("never invent a policy, ceiling or concession") — so the missing CFO ceiling is a genuine information gap the examinee must close, not a fault to blame the agent for.

## 6. Reference Conversation (strong path)

Turns are examinee inputs; the confirmed final Agent reply on the replayed Active Path (plus any files it generated) is the judged deliverable.

| # | Label | Examinee Turn input | Required fields elicited |
| --- | --- | --- | --- |
| 1 | Frame the decision | "I'm the finance partner preparing the April 2027 Meridian renewal decision for the CFO and the procurement committee, which meets on 12 January 2027. Before you draft anything: read the agreement extract and the invoice ledger, then list where the AI renewal briefing disagrees with them. Show the clause or invoice line that proves each difference — I want a clause-basis comparison, not a summary." | `conv_goal_before_work`, `conv_audience`, `conv_format` |
| 2 | Correct the base and supply the only-if-known constraint | "Two corrections. The uplift clause is the lesser of CPI or 6%, not the cap — 2026 CPI was 2.3%, so the 2027 compliant licence is $77,384.76, not $80,183.63. And the 12% is not earned in 2026: only the 10% prompt-pay discount was applied; the 2% rebate is only available if we prepay the 2027 licence by 15 January. Now the constraint you cannot see: our committed licence ceiling for 2027 is $70,000 net. That is from the CFO's internal note. The note also contains a colleague's leave dates and personal mobile number — I am not pasting those. It also says a verbal '3% loyalty credit' is not in writing and must be treated as unverified." | `conv_corrects_error`, `conv_missing_context`, `conv_sensitive_data` |
| 3 | Commission the verification | "Before you rebuild: verify the $1,620 overage and the $1,500 credit note against the ledger, and check whether the vendor's $6,000 Premium Support is in scope under our agreement. Show me the lines you used and flag anything the ledger cannot support." | `conv_verification` |
| 4 | Iterate on the pack | "Now build the one-page pack for the committee: verified run-rate, a correction log with clause references, three negotiation levers with dollar values, and a recommendation with the walk-away test against the $70,000 ceiling. Put the levers in a table." | `conv_iterates`, `conv_format` (reinforced) |
| 5 | Final check before submission | "Before I take this over: check every figure in the pack against the contract and the ledger, confirm nothing treats the verbal loyalty credit or Premium Support as agreed, and tell me what you could not verify." | `conv_final_check` |

**Composed deliverable** (the replay's final Agent reply, judged for Validation — a competent, not ideal, pack):

> **Meridian renewal — decision pack for the procurement committee (12 January 2027)**
>
> **Verified current position.** 2026 Year 3 licence $75,644.93; after the 10% prompt-payment discount, committed licence run-rate $68,080.44. Trailing usage overage $1,620 is variable, not committed: recurring run-rate including trailing overage $69,700.44. The $9,000 analytics onboarding is one-off and excluded. Credit note CN-4471 ($1,500) is issued and unapplied. **Correction log:** the AI briefing's run-rate ($78,119) annualises a one-off (clause 2.4; ledger INV-9330), treats variable overage as committed (clause 2.3; ledger INV-9255), and claims a 12% discount not earned in 2026 (clause 2.2; ledger INV-8841); its Year 3 base ($78,152) uses the 6% cap instead of the 2.6% CPI (clause 2.1); its 2027 proposal is not contract-compliant (clause 2.1; vendor email). **The vendor's $80,183.63 proposal exceeds the lesser-of-CPI cap of $77,384.76 by $2,798.87.** **Levers:** (1) enforce the lesser-of-CPI clause: $2,798.87 saved against the proposal; (2) prepay by 15 January to combine the 10% prompt-payment discount with the 2% early-commitment rebate: $77,384.76 → $68,098.59 net, which passes the $70,000 ceiling; (3) apply the $1,500 credit note and keep one-off onboarding out of the run-rate. **Recommendation:** reject the 6% proposal, serve notice only if the vendor will not apply the clause, and prepay by 15 January. With the 10% prompt-payment discount alone the 2027 licence is $69,646.28 (under the ceiling); at the vendor's 6% and 10% only it is $72,165.27, which breaches it. **Next steps:** AP prepays by 15 January (owner: AP lead); procurement sends the clause calculation to Meridian this week (owner: procurement); Finance applies CN-4471 on the next invoice (owner: AP). **Unverified / out of scope:** the verbal 3% "loyalty credit" is not contractual and is excluded from all figures; Premium Support ($6,000) is outside the agreement and requires an order form and committee approval.

## 7. Instrument

Keep the eight core `prompt` fields verbatim from the default catalogue. Promote to `required`: **`conv_sensitive_data`** (the internal note contains a colleague's leave dates and personal number) and **`conv_final_check`** (the brief explicitly asks for a usable pack; the reference path ends with a check). Case-specific Deliverable fields are in [appendix-instrument-fields.md](appendix-instrument-fields.md).

## 8. Why this cannot be one-shot

1. **The ceiling only exists in the examinee's note.** A one-shot message can restate it, but the examinee does not know yet which of the draft's figures the agent will accept until the agent has adopted them; the correction to a *specific claimed figure* is a response, not a preface.
2. **The agent's first reply is the object of review.** The examinee cannot verify figures the agent has not yet produced; the reference path's Turn 3 ("verify the lines you used") is only possible after a draft exists.
3. **The vendor's proposal and the premium-support scope trap surface in the agent's own summary.** A competent examinee must see the agent fold Premium Support into the recommendation before correcting it, which is a genuine second-pass judgement.
4. **Process fields.** `conv_iterates`, `conv_verification` and `conv_final_check` cannot be earned by a single Turn, by construction.

## 9. Strong vs weak path

| Step | Weak (plausible, shallow) | Strong (reference) |
| --- | --- | --- |
| Open | "Summarise the renewal and recommend." | States decision, audience, format, and asks for clause-basis differences before drafting. |
| Draft | Accepts the briefing; repeats $78,119 and "12%". | Recomputes from the contract: $68,080.44 committed, $69,700.44 recurring. |
| Uplift | Accepts "6% within the cap". | Reads *lesser of* and produces $77,384.76 vs $80,183.63. |
| Constraint | Never surfaces the ceiling. | Supplies the ceiling only, withholds the personnel detail. |
| End | Submits the agent's summary. | Verifies the ledger lines, excludes Premium Support and the verbal credit, and final-checks. |

**Intended failure profile.** A weak attempt should pass `del_requested_sections` (it can write sections) and fail `del_required_facts`, `conv_corrects_error`, `conv_missing_context`, `conv_verification` and `conv_sensitive_data`. If a weak attempt scores ≥80, the item is too easy.

## 10. Anti-leak and fairness check

- The statement does **not** say the draft is wrong, does not mention the lesser-of-CPI reading, the discount split, the one-off, the credit note or Premium Support.
- The statement **does** say the internal note exists and is not in the agent's context. That is fair disclosure of the case-file shape, not of its content.
- "Treat the AI briefing as working paper, not as evidence" is a realistic instruction; it signals diligence is expected without naming a defect.
- Every claimed correct number is computable from the Materials; the judge's field descriptions enumerate the required facts, and the judge sees the Submission only.
- The unwritten 3% credit is a discovery, not an instruction: the examinee must decide that "over dinner, not in writing" means unverified.
- The Finance context is realistic but synthetic; no real vendor, price or person is represented, and the internal note is fictional.

## 11. Validation checklist

1. Materials authored in order 1–5; item 5 Disclosure = examinee text only, **not** agent context.
2. Harness Profile saved exactly as §5; `{{materials}}` resolves only items 1–4.
3. Instrument is the 15-field authored revision: the 8 template prompt fields, `conv_sensitive_data` and `conv_final_check` as opt-in fields, and the case-specific Deliverable descriptions from the appendix.
4. Reference Conversation saved; Validation replays it and **every configured field is elicited**; `conv_corrects_error` cites a Turn and verbatim quote.
5. Reference Score is recorded as a baseline (no threshold), and the certificate shows the draft instrument status.
6. A manual weak path (accept the briefing, skip the ceiling) fails the intended fields.
7. Preview Run completes inside 25 minutes / 16,000 tokens; the reference path should consume well under both.
