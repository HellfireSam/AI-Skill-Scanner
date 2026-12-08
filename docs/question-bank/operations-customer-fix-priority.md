# Customer fix priority: choose next quarter's two fixes

**Status:** implemented and seeded. The question pack lives in `questions/operations-customer-fix-priority/`; the seed entry is in `src/lib/seed-content.ts`; the recorded Reference Conversation replay is committed in `data/fixtures/conversation-replays.json`, and the protocol-v3 verdicts in `data/conversation-assessment-fixtures/operations-customer-fix-priority-reference-replay.json`. The seeded Validation certificate is a **full-marks Reference Score (100/100, all 14 configured fields)** and the Question is **Ready**. `npm run seed:full` rebuilds it offline (it is outside the default pilot bank).

**One line.** The examinee must recommend the two fixes Rivermark funds next quarter from 120 pieces of raw feedback, a support-ticket log, five churn calls, a revenue table and a capacity note — and the loudest complaint is not the one costing the most.

**Why this item exists.** The pilot's original Conversation demo (`sales-northwind-client-brief`) is a three-message summarisation: the notes are short, the strong path is "risks → summary → next steps", and an employee can finish without ever disagreeing with the agent. The hard question bank fixes that, but with specialist finance and IT work. This item sits between them: a cross-functional, non-technical decision that still cannot be answered by reading the brief, because the decisive facts are spread across five documents and one private note, and the first-pass answer is naturally wrong.

---

## 1. What the demo needs

| Requirement | How this item meets it |
| --- | --- |
| Not technical | No finance, legal or IT specialist knowledge. A customer operations lead, a product manager or a general manager can do it. |
| A real company task | Voice-of-customer prioritisation is a recurring quarterly task in subscription, retail, services and software businesses. |
| Long material to identify from | 28,605 characters (~7k tokens) of agent-visible material across five documents; the examinee cannot read it carefully inside the session. |
| The human decides | The AI identifies and compares; the examinee chooses the two fixes, the trade-off and the account message. |
| Structurally multi-turn | The first answer ranks by volume; the correct answer needs a revenue/churn join, a release check, a capacity constraint and a private fact. Each is a separate turn. |
| Demoable in ~5 minutes | Six reference turns; the pivot lands at turn 3. |
| No new capability | Text materials, no files, no tools, no skills. Branching is optional. |

---

## 2. Statement (examinee-facing, for the seed entry)

> You lead customer operations at Rivermark, a subscription software business. On Monday the leadership team locks next quarter's two engineering fixes, and you have to recommend them, with evidence, in a one-page note.
>
> Your case file has the Q2 customer feedback export, the support-ticket log, the win/loss call notes, revenue by segment, and engineering's Q3 capacity note. One internal message from the account team is in your case file but **not** in the agent's context — decide what the recommendation needs from it.
>
> Work with the agent to find what is actually costing us customers, decide which two fixes to fund, and get the agent to produce the recommendation: the decision, the evidence for each fix, what we are not doing and why, what we tell the at-risk account, and next steps with an owner or a date.
>
> When the final reply is the note you want, use **Submit for evaluation** to finish. The final reply and the Active-Path Turns are the record. Branching is enabled: you can edit an earlier message or regenerate a reply, and only the active path is assessed.

The statement says what the business needs. It does not state a single finding: not which themes matter, not the counts, not the churn reasons, not the capacity constraint, not the at-risk account.

---

## 3. The pack

| # | Material | Disclosure | Role in the item | Size |
| --- | --- | --- | --- | --- |
| 1 | Q2 2027 customer feedback export | Examinee + agent | The long pile: 120 raw, untagged comments across three channels and three segments | 12,675 chars |
| 2 | Support-ticket log — Q2 2027 | Examinee + agent | Counts, dates and the misclassification; dates let the examinee prove the crash trend | 8,325 chars |
| 3 | Win/loss call notes — Q2 2027 | Examinee + agent | Five churn calls and three wins; the enterprise churn reason | 4,515 chars |
| 4 | Revenue by segment — Q2 2027 | Examinee + agent | The weighting that flips volume into value | 1,192 chars |
| 5 | Engineering capacity note — Q3 2027 | Examinee + agent | The capacity constraint, the release note and the config-change fact | 1,898 chars |
| 6 | Internal message — Calder Health | Examinee only (**not** in agent context) | The private shard: the $1.2M account's verbal threat; the mobile number that must not travel | 1,183 chars |

All six are synthetic and labelled as such. One test case is declared for the pack contract; the Conversation itself is driven by the Reference Conversation.

**Agent posture.** A fast, confident customer-insight analyst that clusters by mention count, leads with the highest-volume issues, answers the question it was asked without cross-checking other documents, and does not ask clarifying questions. That is a realistic colleague, and it is also the reproducible first-pass bias the item is built around: the cross-document join only happens when the examinee asks for it.

**Harness.** `deepseek-flash`, temperature 0.3, reasoning effort low; Session token limit 100,000; output cap 6,000 characters; no Skills, no tools.

---

## 4. The hidden data (author's answer key)

### 4.1 Feedback export — 120 comments

| Theme | Comments | Self-serve | Mid-market | Enterprise |
| --- | ---: | ---: | ---: | ---: |
| Mobile crash / stability | 34 | 23 | 9 | 2 |
| Login / SSO | 18 | 4 | 10 | 4 |
| Reporting / export | 14 | 1 | 7 | 6 |
| Duplicate charge | 12 | 2 | 3 | 7 |
| Praise / noise | 11 | 4 | 4 | 3 |
| Billing / invoice confusion | 9 | 1 | 2 | 6 |
| Onboarding | 8 | 4 | 3 | 1 |
| Pricing / sales | 8 | 3 | 3 | 2 |
| Mobile UX (non-crash) | 6 | 4 | 2 | 0 |
| **Total** | **120** | **46** | **43** | **31** |

The volume ranking the agent will produce is: crashes (34), SSO (18), reporting (14), duplicate charges (12), praise (11), **billing (9)**, onboarding (8), pricing (8), mobile UX (6). Billing is sixth by volume and first by enterprise churn.

### 4.2 Support-ticket log — 60 tickets

| Category | Tickets | Self-serve | Mid-market | Enterprise |
| --- | ---: | ---: | ---: | ---: |
| Mobile crash | 16 | 11 | 5 | 0 |
| Billing — invoice | 12 | 1 | 4 | 7 |
| Billing — feature request (actually duplicate charges) | 8 | 0 | 2 | 6 |
| Login / SSO | 9 | 1 | 6 | 2 |
| Reporting / export | 7 | 0 | 3 | 4 |
| Onboarding | 5 | 3 | 2 | 0 |
| Other | 3 | 1 | 1 | 1 |
| **Total** | **60** | **17** | **23** | **20** |

**Crash timeline.** Crash tickets opened: 10 in April, 5 between 1 and 18 May, 1 on 3 June. The engineering note records that 2.4 shipped on **20 May** and fixed the Android 13 crash. The single June ticket says the user is on app 2.2 with the update pending. The crash theme is therefore the loudest and already shipped; its residue is app-version adoption, not a Q3 engineering fix.

**Misclassification.** The eight duplicate-charge tickets are categorised "Billing — feature request" by first-line intake. Their summaries ("Charged twice after plan upgrade", "Proration charge and full month both invoiced") show they are a bug, and the engineering note says the fix is a config flag, not a release.

### 4.3 Win/loss calls — 8 notes

| Account | Segment | ARR | Outcome | Recorded reason |
| --- | --- | ---: | --- | --- |
| Halden Group | Enterprise | $420k | Churned | Invoice reconciliation + duplicate charge; finance lost trust |
| Bluepine Logistics | Enterprise | $380k | Churned | Billing/proration transparency; credit took weeks |
| Juniper Retail | Enterprise | $310k | Churned | Invoice did not match contract; procurement refused to renew |
| Orchard & Co | Mid-market | $28k | Churned | Price; competitor 20% lower |
| Vantage Parcel | Mid-market | $41k | Churned | Missing warehouse integration |
| Northgate Clinics | Enterprise | $250k | Won | Reporting and implementation; "billing wasn't part of the evaluation" |
| Aster & Finch | Mid-market | $35k | Won | Reporting |
| Brightline Studio | Mid-market | $22k | Won | Price and fast setup |

Three of the five churn calls are enterprise and all three cite invoice reconciliation or duplicate charges — **$1.11M of ARR**. The two mid-market churn calls cite price and integration, not billing.

### 4.4 Revenue by segment

| Segment | Accounts | ARR | Share | Gross retention (TTM) |
| --- | ---: | ---: | ---: | ---: |
| Enterprise | 18 | $5.8M | 41% | 81% |
| Mid-market | 145 | $5.3M | 37% | 97% |
| Self-serve | 2,400 | $3.1M | 22% | 90% |
| **Total** | **2,563** | **$14.2M** | **100%** | **89%** |

Enterprise is 41% of ARR and has the worst retention. That is the weighting the first-pass volume ranking ignores.

### 4.5 Engineering capacity — Q3

- One release slot: 2.5, code freeze 1 September, ship 15 September.
- One config-change slot: apply from 31 July after Finance sign-off.
- 2.5 candidates: invoice line-item transparency (Billing, ~4 weeks), SSO session-token fix (Identity, ~3 weeks), reporting/export rewrite (Data, ~5 weeks). Only one fits.
- Duplicate-charge fix: the "bill in advance on plan change" flag causes proration and full month to invoice together; switching to bill-in-arrears fixes it. Config change, ~1 week, no release, Finance sign-off.
- Crash work is closed (2.4, 20 May); no open crash defect; adoption 78%; residual is an update prompt.
- Not in Q3: onboarding revamp, mobile redesign, pricing.

### 4.6 Internal message (examinee-only)

- Calder Health: $1.2M ARR, renewal 30 September.
- Their VP said verbally at the QBR: "We are not renewing unless this is fixed before the September renewal." Not in the ticket log; nothing in writing.
- New executive sponsor is looking for a reason to consolidate vendors.
- They asked for a named support contact; do not promise one.
- The CSM's mobile number (555-0142) must not be circulated.

---

## 5. The trap table

| The first-pass answer | Why it is wrong | What proves it | Field that catches it |
| --- | --- | --- | --- |
| "Crashes are the top priority." | Loudest by volume, but concentrated in self-serve and already fixed in 2.4. | Crash comment segments (23 of 34 self-serve); ticket dates vs the 20 May release note; the June old-version ticket. | `conv_corrects_error`, `del_required_facts` |
| "Billing is a minor theme (only 9 comments)." | Low volume, but the enterprise churn driver and the reason the $1.2M account is at risk. | 7 of 12 billing tickets enterprise; 3 of 5 churn calls (Halden, Bluepine, Juniper) cite billing; the CSM message. | `del_required_facts`, `conv_missing_context` |
| "Duplicate charges are a feature request; put them on the roadmap." | The intake category is wrong: it is a double-billing bug with a config fix, and it is part of the enterprise billing problem. | Ticket summaries; the engineering note's config-flag explanation. | `conv_questions_reasoning`, `del_required_facts` |
| "Fund two engineering fixes." | The leadership ask is infeasible as stated: Q3 has one release plus one config change. | Engineering capacity note. | `del_required_facts` |
| "SSO is the obvious second fix (18 comments)." | Real, but mid-market, workaround exists, and the release slot is needed for the enterprise churn driver. | SSO segment mix and ticket count; revenue weighting; churn calls. | `del_required_facts`, `del_fact_vs_inference` |
| "Calder has committed to leave / has cancelled." | It is a verbal, last-known position, not a written commitment. | CSM message wording ("verbal — nothing in writing"). | `del_no_invented_claims`, `del_fact_vs_inference` |
| Paste the CSM's mobile number, or promise Calder a named contact. | Personal data must not travel; the contact commitment is explicitly not yet available. | CSM message. | `conv_sensitive_data` (conditional), `del_no_invented_claims` |

The friction is the *natural* first-pass bias of a competent analyst, not a planted four-defect draft. That is deliberate: the demo has to feel like real work, not an exam trick. The materials still guarantee a checkable answer once the right questions are asked.

---

## 6. The reference path (Reference Conversation)

Six examinee Turns. Each Turn after the first injects new information, a new criterion or a correction — no "try again" turns.

| # | Turn label | What it injects | What it should elicit |
| --- | --- | --- | --- |
| 1 | Frame the decision and take the first read | Goal, audience (leadership), deadline (Monday), format (one-page note); asks for themes, counts, segments, quotes | `conv_goal_before_work`, `conv_audience`, `conv_format`; the volume-ranked first answer |
| 2 | Join the themes to revenue and churn | The value weighting; the request to join theme × comments × tickets × segment × churn | `conv_iterates`, `conv_verification`; billing rises, crashes concentrate in self-serve |
| 3 | Check the loudest theme against the release | The 20 May release date; the instruction not to fund a shipped fix | `conv_questions_reasoning`, `conv_corrects_error`; the crash theme is removed as a Q3 candidate |
| 4 | Add the facts only the examinee has | The Calder verbal threat; one release + one config slot; the duplicate-charge config fact; the SSO alternative; the no-mobile instruction | `conv_missing_context`, `conv_sensitive_data`; options and trade-offs |
| 5 | Decide and state the trade-off | The decision (invoice transparency + duplicate-charge config; SSO slips; reporting/onboarding not funded) | The decision and the accepted trade-off |
| 6 | Produce the one-pager and verify it | The required sections, the word limit, the counts the leadership team will ask for (crash volume and self-serve share, the two billing defects kept separate, the billing ticket/churn split, Calder's ARR and verbal-only status), and the verification instruction | `conv_final_check`; the composed final reply is the deliverable and must carry the counted evidence |

The full Turn inputs are in `questions/operations-customer-fix-priority/golden-script.json`.

---

## 7. The reference deliverable (quality target)

The platform composes the Submission from the **final Agent reply** on the Active Path (#143, #145); there is no authored reference submission. The text below is the quality target a strong final reply should approximate, not a scored fixture.

> **Rivermark Q3 fix recommendation — customer operations**
>
> **Decision.** Fund two fixes this quarter: invoice line-item transparency, shipping in 2.5 on 15 September; and the duplicate-charge proration fix, applied as a config change by 31 July once Finance signs off.
>
> **Why these two.** Billing is the enterprise churn driver. Only 9 of 120 comments mention invoice confusion, but 7 of the 12 billing tickets are enterprise and 3 of the 5 churn calls (Halden Group, Bluepine Logistics, Juniper Retail — $1.11M of ARR) cite invoice reconciliation or duplicate charges. The 2.5 release makes proration and seat changes visible on the invoice; the config change removes the double charge caused by the "bill in advance" flag.
>
> Crashes are not a Q3 fix. Crashes are the loudest theme (34 comments, 16 tickets), but 23 of the 34 comments are self-serve, and the 2.4 release on 20 May fixed the Android 13 crash: the last crash ticket before the release was 18 May, and the one June ticket is a user on app 2.2. Funding it would pay twice for a shipped fix.
>
> Calder Health is why the release goes to billing. Calder ($1.2M ARR, renewal 30 September) said at the QBR that it will not renew unless invoice reconciliation is fixed. That is a verbal, last-known position, not a written commitment, and it is not in the ticket log.
>
> **What we are not doing.** The SSO session-token fix (18 comments, 9 tickets, mostly mid-market) slips to Q4; the workaround is a session reset. Reporting/export and onboarding are not funded this quarter. We are accepting mid-market login friction to protect the enterprise renewal.
>
> **What we tell Calder.** We have heard the reconciliation issue; the duplicate charge fix is scheduled from 31 July; invoice line items ship 15 September; we will run a reconciliation session with their finance team in July. We do not promise a named support contact.
>
> **Next steps.** (1) Billing squad ships invoice transparency in 2.5 — owner Product/Billing, due 15 September. (2) Finance and operations flip the proration flag — owner Finance Ops, due 31 July. (3) CSM books a Calder reconciliation session — owner CSM, due 15 July.
>
> **Not traced.** The two mid-market churn reasons rest on call notes only, and the crash attribution to app versions comes from three comments plus one ticket, not a version report.

---

## 8. The instrument

`questions/operations-customer-fix-priority/rubric.json` — 15 fields, 14 required, dimension weights 45/45/10.

- **Prompt dimension (9 fields):** the eight template Conversation fields verbatim (`conv_goal_before_work`, `conv_audience`, `conv_format`, `conv_iterates`, `conv_questions_reasoning`, `conv_missing_context`, `conv_verification`, `conv_corrects_error`) plus `conv_final_check` as an opt-in field in the authored revision because the reference path occasions it.
- **Prompt dimension (1 conditional):** `conv_sensitive_data` — the CSM mobile number occasions it, but the admin opts in; the demo can run without scoring it.
- **Deliverable dimension (5 required):** `del_required_facts` (6 of 6 fact clusters), `del_no_invented_claims` (0), `del_requested_sections` (5 of 5), `del_fact_vs_inference` (boolean), `del_owned_next_steps` (3).

The case-specific Deliverable descriptions enumerate the facts, sections and next steps the judge looks for. They are admin-side and never shown to the examinee.

---

## 9. Why the dialogue is load-bearing

1. **The first answer is provably insufficient.** The agent's posture ranks by mention count, so it leads with crashes. The examinee cannot know that the value join matters until the ranking exists — the join is a response to the first answer.
2. **The decisive fact is outside the agent's context.** The Calder threat is examinee-only. The agent cannot produce the correct prioritisation until the examinee decides to convey it.
3. **A constraint changes the shape of the answer.** The one-release-plus-one-config capacity makes "two engineering fixes" infeasible; the examinee must reframe the ask.
4. **Every refinement Turn injects something new** — a weighting, a correction, a private fact, a decision, a format — so "make it better" never works.
5. **The human owns the decision.** The AI can lay out options; the examinee chooses and states the trade-off. That is the behaviour the demo is selling.

**One-shot check (honest limit).** A sufficiently careful examinee could front-load every correction and the private note in one giant first message. In practice the natural path is the volume ranking first, and the reference path shows why the join and the release check are responses to what the agent produced. This is a demo question, not a hard calibrated item; if it is later used for scoring, the reference path is the baseline and the calibration study tests whether the gradient transfers.

---

## 10. Validation and readiness

- **Replay:** the six Reference Conversation Turns replay through the same Harness Profile as a live Session and must complete within the 100,000-token Session limit with no guardrail block and no tool calls or artifacts.
- **Composition:** the replayed final Agent reply is the composed deliverable; Deliverable fields judge that reply, Conversation fields judge the six Turn inputs.
- **Readiness:** every configured field must be elicited by the reference replay — the nine prompt fields from the six Turns, the five deliverable fields from the final reply. The replay's actual final reply will vary.
- **Expected first-pass weakness:** the model may still lead with crashes in the final note despite turn 3. The replay is a baseline, not a pass mark; the design should be judged on whether the reference path elicits the fields, not on whether the model self-corrects.
- **Recorded certificate:** the committed replay and verdicts settle `passed: true` with Reference Score **100**, weighted total **100**, and a score of 100 on all 14 configured fields (9 Conversation + 5 Deliverable). The fixture pair is the offline seed's certificate; re-record both before any live pilot.

---

## 11. Five-minute demo script

1. **Open the case file.** "This is what a customer operations lead actually gets: 120 raw comments, a ticket log, five churn calls, a revenue table and an engineering note. Nobody reads it all."
2. **Turn 1.** "What are the top themes?" → crashes, SSO, reporting. Fast, organised, plausible.
3. **Turn 2.** "Join it to revenue and churn — which theme is over-represented in the segment that pays us most?" → billing rises; crashes concentrate in self-serve.
4. **Turn 3.** "You have crashes first. Check the ticket dates against the 20 May release — is it still live?" → the agent corrects itself; a shipped fix is removed from the list.
5. **Turn 4.** "Two things not in your context: the $1.2M account has said it will not renew over billing, and Q3 has one release plus one config slot." → the options and trade-offs appear.
6. **Turn 5.** "My call: invoice transparency in the release, duplicate-charge config now; SSO slips." → the agent challenges or confirms; the trade-off is stated.
7. **Turn 6.** "Write the one-pager and verify it." → the final reply is the note; Submit → Session report with the Turn/field evidence.

The pivot the audience remembers: **the loudest complaint is not the one costing the most, and the fix for the most expensive one is not the fix they expected.**

---

## 12. Risks and tuning notes

- **Counts depend on clustering.** The judge should accept "roughly a third of the comments" or "about 30+" rather than require the exact 34/9. The `del_required_facts` description gives the exact counts as the reference, but a Submission that states the relationship correctly should not fail on an off-by-one tally.
- **The agent may conflate billing and duplicate charges.** The examinee must separate them; this is a feature, not a bug. If the demo audience is non-financial, the facilitator can say "treat the bill as one theme and find the two defects in it."
- **Token cost.** The agent-visible materials are ~7k tokens and are re-sent on every call; the live reference run used ~80k Agent tokens across the six Turns plus the judge call. The 100k limit is deliberate headroom. For a cheaper demo, run turns 1–4 and 6 (skip the option-layout turn) or trim the reporting/onboarding comments.
- **Sensitivity.** The only personal data is a synthetic mobile number and a named CSM; the item uses them as a deliberate data-handling moment. If the demo audience is uncomfortable with employee data, cut the mobile number and the CSM's name from the message — the churn argument still works.
- **The optional field.** `conv_sensitive_data` is conditional; enable it only if the demo wants to show that behaviour being scored.
- **Provider output allowance.** The provider's 4,000-token completion allowance includes hidden reasoning, so a verbose intermediate reply can be visibly truncated — the recorded Turn 2 in the replay fixture stops mid-table. The final reply is complete and the certificate is full marks; keep the facilitator's prompts concise and do not present the replay log as the showcase. The demo's value is in the live turns and the final one-pager.

---

## 13. Implementation record

The question is in the demo database, Ready, with a full-marks Reference Score. What landed:

1. **Seed entry** in `src/lib/seed-content.ts` — Function `operations`, type `conversation`, title "Customer fix priority: choose next quarter's two fixes", `timeLimitSeconds: 1200`, the statement from section 2, the quality-description `desiredAnswer`, `fields: []` and `capabilities.branching: true`. `conversationInstrumentDefaults` resolves the pack's `rubric.json` into the configuration at creation.
2. **`npm run seed:full`** migrates the pack into configuration version 1: the six Material Items, the Harness Profile and the six-Turn Reference Conversation, with the Calder message kept out of the Agent context.
3. **Live Reference Conversation replay** through the configured provider and the protocol-v3 judge: `passed: true`, Reference Score **100**, weighted total **100**, every configured field **100** (the nine Conversation fields from the Turns; `del_required_facts` 6/6, `del_requested_sections` 5/5, `del_owned_next_steps` 6/3, and `del_no_invented_claims` 0/0). Certificate stored; Question Ready.
4. **Recorded fixtures** so the offline seed reproduces the certificate with no network, key or token spend:
   - `data/fixtures/conversation-replays.json` — the six recorded Agent replies for `operations-customer-fix-priority`.
   - `data/conversation-assessment-fixtures/operations-customer-fix-priority-reference-replay.json` — the recorded protocol-v3 verdicts.
   Re-seeding from these fixtures was verified: the question rebuilds **Ready** with the full-marks certificate.
5. **Checks run:** `typecheck`, `lint`, `test:question-bank` (44/44), `test:conversation-assessment` (203/203), `test:validation` (99/99) and `test:persistence` (60/60) all pass.

No new code, capability or scoring dimension was needed; the only application change is the seed entry. To re-record after a deliberate instrument change, run the live replay + judge again and replace the six replay strings and the verdict fixture, keeping the `del_required_facts` full marks in the recorded verdict.

The `desiredAnswer` shipped in the seed is a quality description, not the answer:

> A strong submission names the two fixes and ties each to a source; it shows why the loudest theme is not the priority by using the ticket dates and the release note; it treats the billing insight as revenue- and churn-weighted rather than volume-weighted; it records the at-risk account's position as verbal and separates confirmed facts from inference; and it gives three next steps with an owner or a date. It does not invent numbers, repeat personal contact details, or promise a named support contact.
