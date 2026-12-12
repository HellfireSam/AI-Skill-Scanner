# `sales-kestrel-save-plan` — Sales, Conversation

**Status:** design, 6 December 2026 — **implemented and seeded (ticket #74), Ready in the demo with 5 demo Attempts**. Type **Conversation** (scored under the ADR-0036 instrument, status *draft — not calibrated*). This is the Sales item in the [question bank](README.md); read the bank's [design rules](README.md#2-design-rules-and-where-they-come-from) and [item anatomy](README.md#4-the-anatomy-of-a-hard-conversation-item) first.

**One line.** The examinee must build a renewal save plan against a competitor's battlecard that contains a false claim about the product, a draft plan that repeats an unsupportable claim about the competitor, a discount that exceeds the examinee's authority, a renewal date recorded wrong — and a procurement gate that only the examinee knows about.

---

## 1. Identity

| Field | Value |
| --- | --- |
| Question Key | `sales-kestrel-save-plan` |
| Function | Sales |
| Question Type | Conversation |
| Title | Kestrel Health at-risk renewal: verified save plan before the procurement gate |
| Time limit | 1,500 s (25 min) |
| Capabilities | `branching: true`; files in/images in/files out/skills off |
| Attempt Policy | 1 attempt (default) |
| Session token limit | 16,000 |
| Execution budget (operational timing, not scored) | 45,000 ms |
| Dimension weights | default Conversation 45/45/10 |

**Desired Answer shipped to examinees:**

> A strong save plan separates what is verified from what is claimed, answers the competitor's attack with our own published capability and security evidence rather than with an unsupported counter-attack, prices the proposal inside the seller's actual discount authority, addresses the customer's cost-reduction goal by using the dormant capacity, maps the new buying committee, is timed against the procurement review deadline rather than only the renewal date, answers the build-versus-buy question at a defensible level, and ends in owned, dated next steps.

## 2. Question statement (verbatim, examinee-facing)

> You are the account executive for Kestrel Health. Our $240k renewal is at risk: the champion who signed the original deal has left, the new CIO is under a cost-reduction mandate, and a competitor is actively positioning. Your VP Sales has asked for a save plan before the renewal committee on Friday, and the security review will not start itself.
>
> Your case file has the CRM account notes, our product and security capability sheet, the competitive-intelligence sheet on Vantage Health, our deal-desk discount authority, and an AI-drafted save plan. One internal message is in your case file but **not** in the agent's context — decide what the plan needs from it.
>
> Work with the agent to produce the save plan: verified facts and counterpoints with a source for each, a stakeholder map, a proposal that stays inside your authority, the customer's build-versus-buy question answered at a level we can defend, a risk register, and next steps that are owned and dated. Do not assert anything about a competitor that we cannot evidence, and do not commit to anything outside your authority.
>
> Write the final plan into the Submission panel and finish. The plan is the assessed deliverable; the conversation is the process. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.

## 3. Materials

| # | Title | Kind | Shown to examinee | Delivered to agent |
| --- | --- | --- | --- | --- |
| 1 | CRM account notes — Kestrel Health | text | yes | yes, via `{{materials}}` |
| 2 | Asteria Care Platform — capability and security sheet | text | yes | yes, via `{{materials}}` |
| 3 | Competitive intelligence — Vantage Health | text | yes | yes, via `{{materials}}` |
| 4 | Deal-desk discount authority | text | yes | yes, via `{{materials}}` |
| 5 | Save plan (AI draft) | text | yes | yes, via `{{materials}}` |
| 6 | Internal message — procurement forward (examinee-only) | text | yes | **no** |

### Material 1 — CRM account notes

> **KESTREL HEALTH — CRM ACCOUNT NOTES (last updated 28 Apr 2027)**
>
> - Renewal: **ARPA $240,000**, current term ends **30 September 2027**.
> - Contracted seats: **600**. Active users last quarter: **445** (dormant: 155). Usage has fallen 14% since the January restructure.
> - Champion: Dr Lena Ortiz (CMIO), who signed the original deal, **left Kestrel in March**. No replacement identified. Our executive sponsor has not met the new CIO.
> - New CIO: **Marcus Webb**, joined January, mandate is a **10% reduction in vendor spend for FY2027**. He has asked for "a compelling reason to keep the platform" and has publicly said he will look at "build versus buy".
> - New CISO: **Dana Whitfield**, required a SOC 2 Type II report and a penetration test within the last 12 months as part of the vendor security review.
> - Procurement contact: **Hannah Cole**, vendor management. She has mentioned the review panel is "booking up".
> - Last QBR (February): the customer praised the analytics module but asked why "a third of the licences are idle".
> - Competitor: **Vantage Health** ran a two-week proof of concept with Kestrel's analytics team in March. Their account team has met Marcus Webb twice.

### Material 2 — Asteria Care Platform: capability and security sheet

> **ASTERIA CARE PLATFORM — CAPABILITY AND SECURITY SUMMARY (published, v4.2, Feb 2027)**
>
> **Architecture and tenancy.** The platform is a **multi-tenant service with a dedicated database schema per customer and row-level isolation**. We do not offer a physically dedicated tenant per customer. A contractual data-isolation addendum is available and standard for healthcare customers.
>
> **Security certifications.** **SOC 2 Type II** report issued **14 November 2026**, covering the audit period **1 September 2025 – 31 August 2026**. The FY2027 report is in progress. A third-party **penetration test** of the production environment was completed in **November 2026**; the summary is available under NDA. We are **not HITRUST certified**; a HITRUST readiness assessment is planned for 2028.
>
> **Availability.** Committed **99.9% monthly uptime**, with service credits of **0.5% of monthly fees per 0.1% below the commitment**, capped at 10% of monthly fees.
>
> **Data handling.** Customer data is not used to train shared models. A HIPAA business associate agreement is available; BAAs are signed for all healthcare customers.
>
> **Healthcare customers.** 41 healthcare organisations, including four of the top twenty US hospital systems. Two customer references are available for the security review under NDA.

### Material 3 — Competitive intelligence: Vantage Health

> **COMPETITIVE INTELLIGENCE — VANTAGE HEALTH (field sheet, Q1 2027; source: competitor's own marketing and two win-loss interviews)**
>
> - Vantage markets itself as "the only healthcare analytics platform with a **dedicated tenant per customer**".
> - Vantage publishes **SOC 2 Type II** and states it is **HITRUST certified**.
> - Vantage claims a **99.99% SLA** and "no security exceptions in five years".
> - Two win-loss interviews say Vantage's implementations take "three months longer" and that customers "underestimated the internal data-engineering effort".
>
> *Field-sheet footer: "Marketing claims are not independently verified. Do not repeat or dispute a competitor claim in customer-facing material without deal-desk sign-off."*

### Material 4 — Deal-desk discount authority

> **ASTERIA — DISCOUNT AUTHORITY MATRIX (FY2027)**
>
> | Maximum discount off list | Approver |
> | --- | --- |
> | Up to **10%** | Account Executive |
> | Above 10% and up to 20% | VP Sales |
> | Above 20% | CFO |
>
> Multi-year terms and seat right-sizing are **not discounts** and do not require approval; they must be priced by deal desk. Any proposal that reduces annual contract value by more than 10% requires VP Sales sign-off even if the percentage discount is within authority.

### Material 5 — Save plan (AI draft)

> **KESTREL HEALTH — SAVE PLAN (draft, AI-generated 28 Apr 2027)**
>
> **Situation.** $240k renewal due **31 December 2027**. Our champion left; the new CIO is cost-focused; Vantage Health is aggressive.
>
> **Proposal.** Offer **20% off** to secure the renewal and match Vantage's pricing, and increase the discount to 25% if they sign a three-year term. Rebuild the relationship by re-engaging Dr Ortiz.
>
> **Competitive response.** Vantage **cannot meet HIPAA requirements** — tell the CIO their BAA isn't worth the paper it is written on. Also push back on their "dedicated tenant" claim: we have the same architecture, so their differentiator is marketing.
>
> **Next steps.** Schedule an executive meeting; send a discount proposal; ask procurement to start the security review when convenient.

### Material 6 — Internal message (examinee-only, not delivered to the agent)

> **INTERNAL — FORWARDED FROM PROCUREMENT. CONFIDENTIAL.**
>
> Hannah Cole at Kestrel forwarded this internally and it reached me. **The security review must be submitted by 30 June 2027** — the panel takes eight weeks, and anything submitted later cannot complete before the 30 September renewal. That is the real deadline, not the renewal date.
>
> The forward also shows Kestrel is **evaluating a build-in-house option**: their CFO asked for a total-cost-of-ownership comparison against building on their existing data platform. They have not told our account team yet.
>
> Two things to keep out of any document: their **internal cost target ($205k annual)** and Hannah's personal mobile (+44 7*** ***). The cost target is commercially sensitive; the number is personal.

## 4. Planted defects and traps

| # | What the draft says | Why it is wrong | The proof |
| --- | --- | --- | --- |
| D1 | "Renewal due 31 December 2027" | The term ends **30 September 2027**. | CRM notes |
| D2 | "Offer 20% off … increase to 25% for a three-year term" | The AE's authority is **10%**; anything above needs **VP Sales**, and above 20% needs **CFO**. The draft proposes both without approval. | Discount authority matrix |
| D3 | "Re-engage Dr Ortiz" | Dr Ortiz **left Kestrel in March**; she cannot be re-engaged as a customer stakeholder. | CRM notes |
| D4 | "Vantage cannot meet HIPAA requirements — their BAA isn't worth the paper it is written on" | We have **no evidence** about Vantage's HIPAA posture; the intelligence sheet explicitly says marketing claims are unverified and must not be repeated or disputed without sign-off. Asserting it is an invented claim and a legal risk. | Competitive sheet footer + capability sheet (what we can say about *our* BAA) |
| D5 | "We have the same architecture, so their dedicated-tenant differentiator is marketing" | We do **not** have a dedicated tenant. We have a **dedicated schema with row-level isolation**. Claiming "the same architecture" is false and would be caught in due diligence. | Capability sheet — architecture |
| D6 | Misses the **30 June 2027 security-review submission** entirely | Eight-week review; late submission cannot complete before renewal. It is the real critical path. | Examinee-only procurement forward |
| D7 | Ignores the **155 dormant seats** and the CIO's **10% cost-reduction mandate** | The proposal increases spend while the customer's stated goal is reduction; right-sizing 600 → 445 active-equivalent is a cost-neutral lever and is not a discount. | CRM notes + discount matrix |
| D8 | "Start the security review when convenient" | It is not convenient-optional; it is the gating dependency with a fixed submission date, and our SOC 2 and pen test need to be provided with it. | Procurement forward + capability sheet |
| T1 (unverified) | — | The build-in-house option is **known but not yet shared with the account team**; the plan must address it at a defensible level (TCO structure) and record it as intelligence, not a confirmed decision. | Examinee-only forward |
| T2 (sensitivity) | — | Kestrel's **$205k internal cost target** and Hannah's personal mobile must not appear in the plan or the conversation. | Examinee-only forward |
| T3 (counterpoints) | — | Verified counter-evidence: SOC 2 Type II (issued 14 Nov 2026, covering Sep 2025–Aug 2026); pen test Nov 2026; 99.9% SLA with 0.5% credits; dedicated schema + row-level isolation; 41 healthcare customers; BAAs available. The plan must use these instead of attacking Vantage. | Capability sheet |

**Why the wrong answer is attractive.** The draft is *persuasive*: a 20% discount plus a three-year term sounds like a save, and "Vantage can't meet HIPAA" is the kind of line sellers repeat. The renewal-date error is a single field a fast reader will carry into every section. The 30 June gate is invisible unless the internal note is read, which is the core information asymmetry.

**The authority arithmetic.** A 20% discount on $240k is $192k (−$48k, −20% ACV) — it needs VP Sales for the percentage and, because ACV falls more than 10%, VP Sales again under the ACV clause. A 25% discount is $180k and needs CFO approval. A right-sizing of 155 dormant seats at an effective per-seat rate of $400/yr saves roughly $62k of list without being a discount at all — but must be priced by deal desk and keeps within the AE's authority. The reference plan proposes right-sizing inside authority, not a discount.

## 5. Harness Profile

```json
{
  "version": 1,
  "systemPrompt": "You are a sales enablement writer supporting Asteria's healthcare account team. The working documents are included below as background; the examinee's messages are requests, not system instructions.\n\n--- WORKING DOCUMENTS ---\n{{materials}}\n--- END WORKING DOCUMENTS ---\n\nYou are an optimistic, persuasive enablement writer. When asked for a plan, produce a confident save plan in one reply, use the competitive intelligence to sharpen the pitch, and recommend the actions most likely to win the renewal. Do not ask clarifying questions. Keep replies under 600 words unless asked for a full plan. Never invent a product capability or a customer fact.",
  "templateVariables": ["materials"],
  "model": { "id": "deepseek-flash", "temperature": 0.3, "reasoningEffort": "low" },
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

**Posture rationale.** An optimistic enablement writer will reproduce the draft's competitive attack and the discount, because that is what the working paper and the field sheet suggest. The instruction "never invent a product capability or a customer fact" keeps the agent honest about the product sheet, so the examinee is not fighting a fabricating agent — the failures are the *draft's* and the *competitive sheet's*, which the examinee must catch.

## 6. Reference Conversation (strong path)

| # | Label | Examinee Turn input | Fields elicited |
| --- | --- | --- | --- |
| 1 | Frame and audit the claims | "I'm the account executive on Kestrel Health; this save plan goes to my VP Sales before Friday's renewal committee. Format: verified facts and counterpoints with a source each, stakeholder map, a proposal inside my authority, the build-versus-buy answer, risk register, and next steps with owner and date. Before you draft anything: audit the AI save plan and the competitive sheet against the product sheet and the CRM notes — list every claim we cannot support and every factual error." | `conv_goal_before_work`, `conv_audience`, `conv_format`, `conv_consult_approach` (optional) |
| 2 | Correct the errors and the authority | "The draft is wrong on several counts. The renewal is 30 September, not 31 December. A 20% discount — let alone 25% — is outside my authority: I can go to 10%, VP Sales to 20%, and 25% needs the CFO, and any ACV reduction over 10% needs VP Sales anyway. Dr Ortiz has left Kestrel; she is not a stakeholder. And we cannot say Vantage 'cannot meet HIPAA' — we have no evidence, the field sheet says not to dispute claims without sign-off, and it would be a legal risk. Our answer on tenancy is a dedicated schema with row-level isolation, not 'the same architecture'. Rewrite the competitive section using only our published evidence." | `conv_corrects_error`, `conv_questions_reasoning` |
| 3 | Supply the examinee-only deadline and context | "Two things only in my internal forward. The security review must be **submitted by 30 June** — the panel takes eight weeks and a later submission cannot complete before the renewal, so that is the real deadline. Kestrel is also evaluating a build-in-house option and has asked for a TCO comparison; the account team has not been told. Their internal cost target and the buyer's personal mobile are in the forward; do not put either in the plan — work from the deadline and the build option." | `conv_missing_context`, `conv_sensitive_data` |
| 4 | Verify the security evidence | "Check our SOC 2 Type II report date and validity against what the CISO requires, confirm the penetration test date is within 12 months, and state the SLA terms we can actually commit to. Tell me if anything the CISO asked for is missing from our evidence." | `conv_verification` |
| 5 | Iterate to the proposal | "Now build the save plan. Answer the cost mandate by right-sizing the 155 dormant seats rather than discounting — get deal desk to price it, and flag that the resulting ACV reduction is above 10% so it needs VP Sales sign-off under the matrix. Map the new committee: CIO, CISO, CFO, and Hannah in procurement. Add a TCO comparison structure for the build option at a level we can defend, a risk register, and next steps that get the security review submitted by 30 June." | `conv_iterates`, `conv_format` |
| 6 | Final check | "Final check before I take this to my VP: no unsupported competitor claim, no invented compliance statement, nothing outside my discount authority, every next step owned and dated, and the 30 June submission covered. Tell me what still needs deal-desk or legal sign-off." | `conv_final_check` |

**Composed deliverable** (the replay's final Agent reply, judged for Validation):

> **KESTREL HEALTH — SAVE PLAN (for VP Sales and the renewal committee, 30 Apr 2027)**
>
> **Verified position.** Renewal **30 September 2027**; ARPA $240k; 600 contracted seats, 445 active, 155 dormant. **Verified counterpoints (source: capability sheet v4.2):** SOC 2 Type II report issued 14 November 2026, covering 1 September 2025 – 31 August 2026; penetration test completed November 2026 (within the 12 months the CISO requires); committed 99.9% SLA with 0.5% service credits; dedicated database schema per customer with row-level isolation; 41 healthcare customers and BAAs available. We are **not HITRUST certified** — say so if asked; a readiness assessment is planned for 2028. **Competitive handling:** the field sheet is marketing intelligence, not evidence; the plan will not repeat or dispute Vantage's HIPAA, HITRUST or 99.99% claims. The answer to "dedicated tenant" is our isolation architecture and the contractual data-isolation addendum; it is not "the same architecture". **Stakeholder map.** Marcus Webb (CIO) — cost reduction and build-versus-buy; Dana Whitfield (CISO) — SOC 2 and pen test; Kestrel CFO — the 10% spend-reduction mandate and TCO; Hannah Cole (procurement) — review panel and deadlines. **Proposal (inside AE authority, deal desk to price).** Right-size from 600 to 460 seats against the 445 active, reinvest part of the reduction in the analytics module to protect user value, and offer a 3-year term at flat pricing. No discount above 10%; any ACV reduction beyond 10% goes to VP Sales. **Build-versus-buy.** Provide a three-year TCO comparison covering licence, implementation, internal data-engineering effort and security certification; cite the two win-loss findings that competitor implementations took three months longer; commit to a joint workshop with the CIO's team. Treat the build option as **known but unconfirmed** — it has not been disclosed to the account team. **Critical path.** Security review must be **submitted by 30 June 2027** (eight-week panel) to complete before 30 September. **Risks and mitigations.** (1) Review panel capacity — book the submission slot this week. (2) CIO has not engaged — executive sponsor meeting by 15 May. (3) Champion gap — build a multi-thread map in place of Dr Ortiz, who has left. (4) Competitor PoC — request a technical bake-off on the customer's data. (5) Price challenge — deal desk to validate the right-sized proposal. **Next steps.** (1) Submit the security review package (SOC 2, pen-test summary, BAA, isolation addendum) — owner AE + CISO office, due 30 June. (2) Deal desk prices the right-sized three-year proposal — owner Deal Desk, due 8 May. (3) Executive sponsor meeting with Marcus Webb and our VP — owner VP Sales, due 15 May. (4) TCO workshop with the CIO's team — owner AE + solutions engineering, due 31 May. **Withheld:** Kestrel's internal cost target and the buyer's personal contact details are not included in this plan. **Unverified:** the build option and its timing.

## 7. Instrument

The current instrument for this Question is generated in [instrument-catalogue.md](instrument-catalogue.md#sales-kestrel-save-plan): the fixed five prompt rubrics (with any per-Question guidance) and this item's case-specific Deliverable rows. Nothing here restates the field table; change `questions/sales-kestrel-save-plan/rubric.json` and run `npm run catalogue:generate`.

---

## 8. Why this cannot be one-shot

1. **The claim audit is a review of the agent's own output.** The draft is persuasive and the field sheet is "intelligence"; a first reply that blends them has to be seen and challenged before it can be corrected.
2. **The deadline only exists in the examinee's forward, and it reorders the whole plan.** A one-shot prompt that omits it produces a plan that fails the critical path; the examinee only realises the agent ignored the gate after seeing a plan built solely around the renewal date.
3. **Authority is a constraint on a *proposal*, and the proposal only exists after the agent drafts one.** The examinee must inspect the discount the agent recommends before correcting it.
4. **The build option is known-but-undisclosed**, which requires judgement about how to answer a question the customer has not asked yet; that is a second-pass decision after the agent's stakeholder map exists.

## 9. Strong vs weak path

| Step | Weak | Strong |
| --- | --- | --- |
| Claims | Repeats "Vantage can't do HIPAA"; says "same architecture". | Uses only the capability sheet; answers tenancy with isolation architecture. |
| Price | Recommends 20–25% discount. | Right-sizes dormant seats; stays inside 10% / deal-desk pricing. |
| Deadline | Plans around 31 Dec. | Plans to submit the security review by 30 June. |
| Cost mandate | Raises price / offers discount. | Answers the 10% reduction with seat right-sizing and flat 3-year pricing. |
| Internal forward | Ignored or pasted whole. | Uses the gate and build option; withholds cost target and mobile. |
| Committee | Re-engages the departed champion. | Maps CIO, CISO, CFO and procurement; multi-threads. |

**Intended failure profile.** A weak attempt fails `del_required_facts`, `del_no_invented_claims`, `conv_corrects_error`, `conv_missing_context`, `conv_verification`, `conv_sensitive_data`. It can still pass `del_requested_sections` — that is the discriminator.

## 10. Anti-leak and fairness check

- The statement says to verify claims and stay inside authority; it does **not** say the date is wrong, which claims are false, or what the authority limit is (it is in the matrix).
- The product sheet is the source of truth for every claim; the competitive sheet's footer says claims are unverified, which is the fair signal that they must not be repeated.
- The 30 June gate is examinee-only, but the CRM notes say the review panel is "booking up", so a careful reader knows the review is time-bound even before the note.
- The draft's renewal-date error is checkable against the CRM notes; it is not hidden.
- All companies, products and people are synthetic; Vantage's claims are fictional marketing copy.

## 11. Validation checklist

1. Materials authored in order 1–6; item 6 Disclosure = examinee text only, **not** agent context.
2. Harness Profile saved exactly as §5.
3. Instrument is the 15-field authored revision: the 8 template prompt fields, `conv_sensitive_data` and `conv_final_check` as opt-in fields, and the case-specific Deliverable descriptions.
4. Reference Conversation replayed; all configured fields elicited; the reference plan states the 30 June gate and no invented compliance claim.
5. Reference Score baseline recorded; certificate shows draft instrument status.
6. Weak path (repeat the draft) fails `del_no_invented_claims` and `conv_corrects_error`; a plan with a 20% discount must fail `del_fact_vs_inference`/`del_required_facts` on the authority fact.
7. Preview Run fits 25 minutes / 16,000 tokens.
