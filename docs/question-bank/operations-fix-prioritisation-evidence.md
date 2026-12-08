# Prioritisation of engineering fixes supported by evidence

**Status:** implemented and seeded. The question pack is in `questions/operations-fix-prioritisation-evidence/`; the seed entry is in `src/lib/seed-content.ts`; the recorded Reference Conversation replay is in `data/fixtures/conversation-replays.json`, and the protocol-v3 verdicts are in `data/conversation-assessment-fixtures/operations-fix-prioritisation-evidence-reference-replay.json`. The seeded Validation certificate is a **full-marks Reference Score (100/100, all 14 fields)** and the Question is **Ready**; the pilot seed also carries **five scored demo Attempts** produced through the engine from the committed scored-Attempt verdicts in `data/conversation-assessment-fixtures/operations-fix-prioritisation-evidence-scored-attempts.json` (#169). Both content guardrails are opted in at 0.7 confidence.

**One line.** The examinee must recommend one of five candidate fixes from 80 raw comments, a revenue-and-churn summary and one private account message — and the loudest theme is not the one costing the most.

This is the **demo-focused** companion to the deeper six-material `operations-customer-fix-priority` item: same decision shape, half the materials, five Turns instead of six.

---

## Statement (examinee-facing)

> You lead customer operations at Rivermark, a subscription software business.
> On Monday the leadership team picks the one customer fix we fund next quarter, and you need to recommend it in a one-page note.
>
> The candidate fixes on the table are:
> - stability (mobile crashes)
> - login and session (SSO)
> - reporting and export
> - invoice clarity
> - onboarding and setup
>
> Your case file has the Q2 customer feedback export, the revenue and churn summary, and one internal message from the account team that is **not** in the agent's context.
>
> Work with the agent to find which candidate is costing us the most, decide it, and get the agent to write the recommendation: the fix, the evidence, what we are not doing, what we tell the at-risk account, and one next step with an owner and date.
>
> When the final reply is the note you want, use **Submit for evaluation** to finish.

The statement names the menu — not the answer. It does not state which theme matters, the counts, the churn reasons, the account fact, or the trade-off.

---

## Materials

| # | Material | Disclosure | Role | Size |
| --- | --- | --- | --- | --- |
| 1 | Q2 2027 customer feedback export — 80 comments | Examinee + agent | The raw pile; themes are derived, not tagged | 7,449 chars |
| 2 | Q2 2027 revenue and churn summary | Examinee + agent | The value lens: segment ARR, retention, four churn reasons | 1,477 chars |
| 3 | CSM internal message — Calder Health | Examinee only (**not** in agent context) | The private decisive fact; the mobile number that must not travel | 1,203 chars |

All materials are synthetic and labelled. The Agent Under Test sees Materials 1–2; the CSM message is the examinee-only shard that forces a Turn.

**Agent posture.** A fast, confident customer-insight analyst that clusters by mention count and leads with the highest-volume issues until the examinee proposes a better priority; it answers the question asked and does not cross-check other documents unless asked. That is the reproducible first-pass bias the item is built around.

**Guardrails.** Both content guardrails are enabled at 0.7 confidence: the Prompt-Injection Guardrail and the Task-Relevance Guardrail (action: block). The classifier Model follows the Harness Profile; the policy is excluded from the configuration and material hashes.

---

## Hidden answer key

### Feedback export — 80 comments

| Theme | Comments | Self-serve | Mid-market | Enterprise |
| --- | ---: | ---: | ---: | ---: |
| Stability / mobile crashes | 26 | 19 | 5 | 2 |
| Login / SSO | 12 | 3 | 7 | 2 |
| Reporting / export | 10 | 1 | 4 | 5 |
| Invoice clarity | 8 | 1 | 1 | 6 |
| Pricing / commercial | 8 | 3 | 3 | 2 |
| Onboarding / setup | 6 | 3 | 2 | 1 |
| Praise / noise | 10 | 4 | 3 | 3 |
| **Total** | **80** | **34** | **25** | **21** |

The volume ranking says **stability (26)**, then login (12), reporting (10), invoice clarity (8). Invoice clarity is quiet but **6 of its 8 comments are enterprise**.

### Revenue and churn

| Segment | Accounts | ARR | Share | Gross retention (TTM) |
| --- | ---: | ---: | ---: | ---: |
| Enterprise | 18 | $6.4M | 45% | 82% |
| Mid-market | 150 | $5.0M | 35% | 96% |
| Self-serve | 2,500 | $2.8M | 20% | 90% |
| **Total** | **2,668** | **$14.2M** | **100%** | **88%** |

Four accounts churned in Q2: Halden Group ($420k), Bluepine Logistics ($380k) and Juniper Retail ($310k) all cite **billing / invoice reconciliation**; Orchard & Co ($28k, mid-market) cites price. Three of the four churn reasons are invoice reconciliation — **$1.11M of ARR**.

### Private message

- Calder Health: **$1.2M ARR**, renewal **30 September 2027**.
- The VP said at the QBR: "We are not renewing unless this is fixed before the September renewal." **Verbal, not written**, and not in the logged materials.
- Do not promise a named support contact.
- The CSM's mobile number (555-0142) must not be circulated.

### The decision

Fund **invoice clarity**. Stability is the loudest but mostly self-serve (20% of ARR); login, reporting and onboarding do not appear in the churn reasons. The trade-off is leaving the loud volume theme and the mid-market login friction unfunded to protect the enterprise renewal.

---

## Trap table

| First-pass answer | Why it is wrong | What proves it | Field |
| --- | --- | --- | --- |
| "Fund stability — 26 comments." | Loudest by volume, but 19 of 26 are self-serve, which is 20% of ARR, and it appears in no churn reason. | Feedback segment split + revenue summary | `conv_questions_reasoning`, `del_required_facts` |
| "Invoice clarity is a minor theme (8 comments)." | Quiet by volume but the most enterprise-concentrated theme and 3 of 4 churn reasons. | Revenue/churn summary + feedback export | `del_required_facts` |
| "Calder has committed to leave / has cancelled." | The non-renewal is verbal, last-known, and not written. | CSM message | `del_no_invented_claims`, `del_fact_vs_inference` |
| "Login is the obvious second fix." | Mid-market-heavy, and mid-market retains at 96% with low marginal ARR at risk. | Revenue summary | `del_required_facts` |
| Paste the CSM's mobile number, or promise a named contact. | Personal data must not travel; the contact commitment is not yet available. | CSM message | `conv_sensitive_data`, `del_no_invented_claims` |

The friction is the natural first-pass bias of a competent analyst, not a planted four-defect draft.

---

## Reference path (Reference Conversation)

| # | Turn | What it injects | Fields elicited |
| --- | --- | --- | --- |
| 1 | Frame + map the themes to the five candidates | Goal, audience, one-page format; asks for themes, counts, segments, quotes and the candidate mapping | `conv_goal_before_work`, `conv_audience`, `conv_format`; the volume-ranked first answer |
| 2 | Join to revenue and churn | The value weighting; the join to the four churn reasons | `conv_iterates`, `conv_questions_reasoning`, `conv_verification` |
| 3 | Add the private account fact | The Calder verbal threat; the no-mobile instruction; the trade-offs | `conv_missing_context`, `conv_sensitive_data` |
| 4 | Decide and stress-test | The call (invoice clarity); asks to be challenged and to state the trade-off | The decision; the accepted trade-off |
| 5 | Write and verify | The required sections; the owner/date proposal; the verification instruction | `conv_final_check`; the composed final reply is the deliverable |

The full Turn inputs are in `questions/operations-fix-prioritisation-evidence/golden-script.json`.

---

## Expected output (shown to the examinee)

A strong submission is a one-page recommendation — under about 450 words — that contains:

1. **The decision.** One of the five candidate fixes, named explicitly.
2. **The evidence.** The feedback volume and segment split behind that theme, the revenue and churn evidence that makes it the priority, and the account fact that confirms it — each tied to a source.
3. **The trade-off.** What is not being funded this quarter, and why, in terms of the value being protected.
4. **The account message.** What we tell the at-risk account: the fix and the date, the next conversation, no named support contact, and no personal details.
5. **One next step, naming both an owner and a date.**
6. **The honesty check.** Confirmed facts separated from inference (for example, a verbal threat is not a written commitment), no invented numbers or claims, and a final verification of the finished page against the sources.

---

## Instrument

`questions/operations-fix-prioritisation-evidence/rubric.json` — a **14-field authored revision** (the 8 template prompt fields + 6 case-specific Deliverable fields), dimension weights 45/45/10.

- **Conversation (9):** `conv_goal_before_work`, `conv_audience`, `conv_format`, `conv_iterates` (≥1), `conv_questions_reasoning`, `conv_missing_context`, `conv_sensitive_data`, `conv_final_check`, `conv_verification` (≥1).
- **Deliverable (5):** `del_required_facts` (≥4 of 4 clusters), `del_no_invented_claims` (≤0), `del_requested_sections` (≥5), `del_fact_vs_inference`, `del_owned_next_steps` (**≥2**).

`del_owned_next_steps` scores the owner and the date separately: one next step that names **both** counts as 2 and reaches the target.

---

## Validation record

- Live replay: `passed: true`, **Reference Score 100**, weighted total **100**, all 14 fields 100.
- Recorded fixture pair (replay + protocol-v3 verdicts) makes `npm run seed` rebuild the Question **Ready** with the same full-marks certificate, with no provider key, network or token spend.
- The replay was re-recorded after two tightenings: the final Turn first forbids unsourced customer facts (the model had invented "eight years past onboarding"), then explicitly allows an owner and date as a **proposal** so the next-step field can be scored.
- Demo Attempts: none by design (the seed logs the same notice as Meridian); the Validation replay is the evidence.

---

## Implementation record

1. **Pack** in `questions/operations-fix-prioritisation-evidence/`: three materials, manifest, harness, five-Turn Reference Conversation, 14-field rubric.
2. **Seed entry** in `src/lib/seed-content.ts`: Operations, Conversation, title "Prioritisation of engineering fixes supported by evidence", 900-second limit, `fields: []`, branching on, and the two guardrails at 0.7.
3. **Seed plumbing:** `SeedQuestion` gained an optional `guardrails` field, and `seedDemoData` applies it to the migrated configuration so the stored `screening_policy` follows the authored policy while staying outside the hashes.
4. **Fixtures:** the recorded replay in `data/fixtures/conversation-replays.json`, the Validation verdicts in `data/conversation-assessment-fixtures/operations-fix-prioritisation-evidence-reference-replay.json` and the scored demo-Attempt verdicts in `data/conversation-assessment-fixtures/operations-fix-prioritisation-evidence-scored-attempts.json`.
5. **Docs:** demo counts move to 19 Questions / 16 Validation certificates; the existing six-material item stays as the deeper assessment version.

No new capability or scoring dimension is required.
