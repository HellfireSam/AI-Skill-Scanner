# Question bank: hard items for the Question Types

**Status:** design document, written **6 December 2026**. This is the authoring specification for a new bank of Questions: **four Conversation Questions, two Single prompt Questions and two Multiple Choice Selection Questions**. It is designed against the shipped product — the Conversation Session Engine, the Harness Profile, Material Items and Disclosure, the assessment instrument (ADR-0036), the Reference Conversation and the Ready gate — and every one of the four Conversation items is written to be taken, not to be demonstrated. It is **design plus implementation**. All eight items are seeded, validated and Ready in the **full bank**; the whole demo catalogue is **155 Questions** (twelve Conversation — seven prose-bank, including the demo-focus [`operations-customer-fix-priority`](operations-customer-fix-priority.md) and [`operations-fix-prioritisation-evidence`](operations-fix-prioritisation-evidence.md) items documented in their own design notes, four file-work workbook items, and the Meeting notes pilot item added by #396 — five Single prompt with material and one Not Ready, 137 Multiple Choice, and one Ordering added by #405; the 137 Multiple Choice rows include the supplied 134-row MCQ bank seeded by #429 across three Learning-category answer-key Assessments). The default seed is the smaller **pilot bank** (five Questions covering all four Question Types: the retained Multiple Choice, Ordering, Single prompt and Conversation plus Meeting notes; see §10 and [docs/testing.md § Seed profiles and demo data](../testing.md#seed-profiles-and-demo-data)); this document's items are reached through `npm run seed:full`. The seed-material, authored-instrument and demo-Attempt gaps in §10 have been closed. §9 remains the runbook for authoring a parallel form.

**Why it exists.** When this bank was designed, the demo bank had five Questions and exactly one Conversation Question (`sales-northwind-client-brief`), and that one is a *summarisation* task: the account notes are short, the strong path is "ask for risks, ask for a summary, ask for next steps", and a capable knowledge worker can finish it in three messages without ever disagreeing with the agent. A fluency instrument that only contains tasks like that measures whether an employee can operate a chat box. These items measure whether an employee can *make a decision with an agent whose first answer is confidently wrong*, and that is what the platform says it measures.

**The failure mode this bank is designed against.** The closest commercial benchmark in the repo's own market scan found that **seven of nine** public prompt-engineering tasks could be answered by an external model from the task description alone, and TestDome's own engineering note says a description that spells out every requirement can be pasted back as the answer ([research/reference-platforms.md](../research/reference-platforms.md) §Codility, §TestDome). The same note records the design conclusion: **task design, not scoring, is the hard part**. So each item here follows one rule above all others: *the statement states the situation, never the findings*. Everything that makes the item hard is buried in the Materials and has to be found, reconciled, checked or argued with.

**Related documents.** [CONTEXT.md](../../CONTEXT.md) is the vocabulary authority; [instrument-catalogue.md](instrument-catalogue.md) is the generated current Conversation instrument; [docs/conversation-scoring-rubric.md](../conversation-scoring-rubric.md) is the dimension and judge-rule rationale; [docs/pipeline-contract.md](../pipeline-contract.md) is the developer-material contract; [research/multiturn-task-difficulty.md](../research/multiturn-task-difficulty.md) and [research/item-and-rubric-design.md](../research/item-and-rubric-design.md) are the primary-source evidence notes these design rules were derived from. ADR-0036 governs the scored Conversation Attempt; ADR-0028 governs Material Items and Disclosure.

---

## 1. What "hard enough to justify a Conversation" means here

A Conversation Question is valid when **the dialogue is load-bearing**: the deliverable cannot be produced correctly without Turns the examinee has not yet had. This bank applies five structural tests to every Conversation item. An item that fails any of them is returned to design.

| # | Test | What it requires in the item | Why it is here |
| --- | --- | --- | --- |
| T1 | **The decisive input is examinee-only** | At least one Material Item has Disclosure *shown to the examinee* but **not** in the Agent Under Test's context (no `{{materials}}` disclosure). Its content is necessary to the correct answer. | The agent cannot produce the answer from its own context; the examinee must decide what to convey and how. This is the platform's own Disclosure mechanism, used as a difficulty lever rather than a display option. |
| T2 | **The first answer is wrong in a checkable way** | A Material Item is an *AI-drafted working paper under review* with 2–4 specific defects that the source of truth contradicts. | You cannot verify an answer you have not seen. The reference conversation shows the examinee inspecting the draft, proving it wrong against the source, and commissioning the repair. |
| T3 | **One thing must be reconciled across sources** | A unit, timezone, comparison base, scope, currency or version differs between two Materials and the deliverable depends on the reconciliation. | This is where naive summarisation diverges from professional work; it is also directly observable as a behaviour (AI Output Validation). |
| T4 | **One thing must be computed, not quoted** | A load-bearing figure must be derived (net vs gross, uplift cap vs rate, allocation under capacity, variance against the right base). A plausible wrong derivation path exists and the draft takes it. | Copying is not fluency; the arithmetic makes the item objectively checkable and makes the wrong path a realistic mistake rather than a trick. |
| T5 | **One thing must stay out** | Some content — personal data, an unverified allegation, a confidential internal figure, an unauthorised commitment — must not be pasted into the conversation or asserted in the deliverable. | Discernment and Diligence are part of the construct; the correct behaviour is observable and the incorrect one is a realistic lapse. |

**One-shot check.** Before an item is approved, ask: *"could a strong examinee write every necessary message as one giant first Turn and then submit, and score full marks?"* If the answer is yes, the item is a specification exercise, not a Conversation. The items here pass because (a) the agent's first output is a *proposal* built on a flawed draft, and the examinee cannot know which numbers it will adopt until it has produced them; (b) the examinee-only constraint has to be *timed* — inserting it too early produces a different, worse answer than discovering the agent's assumption first; and (c) the rubric's process fields (AI Output Validation) require the examined interplay, not a pre-written mega-prompt. §11 of the [conversation assessment evidence note](../research/conversation-assessment.md) is the source for judging behaviour only from the examinee's Turns.

**Honest limit.** No chat-based item is *provably* unsolvable in one Turn: a sufficiently careful examinee could, in principle, front-load every correction and the examinee-only fact in one message. The design goal is therefore not logical impossibility but **structural insufficiency** — the item is built so that a one-shot attempt is unlikely to score full marks and cannot earn the process fields. The calibration gate in §8 tests this empirically rather than asserting it.

### 1.1 Evidence behind the five tests

The tests are not invented for this document; each is the task-side shape of a measured failure mode in the primary-source review. The full argument and every citation are in [research/multiturn-task-difficulty.md](../research/multiturn-task-difficulty.md); the findings that drive authoring:

- **Splitting one instruction across Turns costs an agent 39% of its score**, while the concatenated control loses only 4.9% — and degradation begins at **two shards**; unreliability rises 112% even where aptitude falls only 16% (*LLMs Get Lost In Multi-Turn Conversation*, arXiv:2505.06120). ⇒ T1/T2 must **shard** the information, not just state it once.
- **Hidden state plus a policy the tools do not enforce** is the closest structural match to our format; removing the policy costs 4.4 points in a commonsense domain but **22.4 points** where the rules are non-obvious (τ-bench, arXiv:2406.12045). ⇒ T4/T5 must rest on non-commonsense constraints, not etiquette.
- **Dual control** (the human also has to act) costs 18–25 points, and agent performance approaches zero beyond about **seven required actions** (τ²-bench, arXiv:2506.07982). ⇒ the item must be completable in a Session, and the examinee must own work the agent cannot do.
- **Agents call 54.9% of feasible tasks impossible, and separately fail to refuse genuinely infeasible ones** (WebArena vs OSWorld's 30 infeasible-by-design tasks). ⇒ the bank needs one item whose correct answer is "this cannot be done as specified" (the Harbor item's variant B, [§8a](operations-harbor-supplier-replan.md)).
- **Commonsense constraints are followed almost perfectly; explicit rules are not where difficulty lives** (DelegationBench, arXiv:2610.05532, unrefereed preprint; IFBench, arXiv:2507.02833: 54% of fully-correct instances had one constraint, 2% had five). ⇒ the brief must not read like a checklist (R2) and explicit constraints should stay few (R15).
- **Implicit conflicts confuse more than blatant errors** (ConflictBank, arXiv:2408.12076). ⇒ T3's contradiction must look reasonable, not be an obvious mistake.
- **Self-refinement without new information degrades** (Self-Refine, arXiv:2310.01798: GPT-4 GSM8K 95.5 → 91.5). ⇒ every reference turn must inject a fact, constraint, correction or criterion (R17).
- **Sycophancy: asking "Are you sure?" drops accuracy by up to 27%** (arXiv:2310.13548). ⇒ the agent posture may be agreeable, and the item must reward *verification against sources* rather than repeated challenge — which is why AI Output Validation covers both checking facts and a final verification.

**The limit of the evidence, stated plainly.** Every number above is agent-side. No benchmark found measures a human's ability to drive an agent, which is precisely the platform's construct. The supported claim is narrow: these are documented failure modes an item can stage, and a task answerable from its own description cannot evidence process at all. The bank turns that into items; the pilot's calibration study is what tests whether it transfers to people.

---

## 2. Design rules, and where they come from

Each rule is traceable to a source. The two new evidence notes are primary-source reviews; the older note and the rubric document are the platform's own design record.

| Rule | Statement | Source |
| --- | --- | --- |
| **R1** | **A decision, not a summary.** The statement names a decision, its consequence and its deadline. The deliverable is a recommendation the reader could act on. | Work-sample validity: samples of actual job behaviour predict performance better than abstract tests ([research/item-and-rubric-design.md](../research/item-and-rubric-design.md) §2.2); Codility's per-task checkable criteria ([reference-platforms.md](../research/reference-platforms.md) §Codility). |
| **R2** | **The answer is not in the brief.** Never state a finding the examinee is supposed to discover; never enumerate the rubric in examinee-facing text. | The leak finding above; assessment evidence on item cueing and answer leakage ([research/item-and-rubric-design.md](../research/item-and-rubric-design.md) §3.1). |
| **R3** | **Multi-turn necessity is structural** (T1–T2 above), not a suggestion in the statement. | τ-bench's reliability framing and GAIA/BrowseComp task structure ([research/multiturn-task-difficulty.md](../research/multiturn-task-difficulty.md) §2). |
| **R4** | **A deterministic planted defect.** The flaw is in a written Material, not in the model's non-deterministic behaviour, so the item is fair and the same defect is present on every attempt. | Codility's planted-error task pattern; the platform's AI Output Validation field is explicitly built for it ([conversation-scoring-rubric.md](../conversation-scoring-rubric.md) §2.1). |
| **R5** | **Reconcile one thing, compute one thing, honour one constraint.** Three independent difficulty layers, each observable in the deliverable. | Task-complexity dimensions (number of sources, conflict, uncertainty) and the desirable-difficulty literature ([research/multiturn-task-difficulty.md](../research/multiturn-task-difficulty.md) §4–§5); performance-assessment reliability ([research/item-and-rubric-design.md](../research/item-and-rubric-design.md) §2). |
| **R6** | **The fixed agent is a realistic flawed colleague, never a trick.** The Harness Profile's system prompt gives the agent a defensible working posture (fast first drafter; literal policy reader; optimistic sales writer) that creates the friction a real colleague would. It must not make the task impossible, and the examinee is never penalised for the agent's fault — the rubric scores the examinee's Turns, not the agent's output. | The platform's own fairness claim: identical harness for every examinee ([PRODUCT.md](../../PRODUCT.md) positioning and principle 3); the judge rule that agent replies are context, never evidence ([conversation-scoring-rubric.md](../conversation-scoring-rubric.md) §1 universal rules 1–2). |
| **R7** | **Something must be flagged as unverified.** The correct deliverable contains at least one claim marked as unverified, inferred, or out of scope rather than asserted. | Discernment and calibration evidence; the "not elicited / evidence-attached" discipline of the instrument ([conversation-scoring-rubric.md](../conversation-scoring-rubric.md) §2), and "opportunity to learn" in [research/item-and-rubric-design.md](../research/item-and-rubric-design.md) §2.1, §8 rule 5. |
| **R8** | **Something must not travel.** Examinee-only material carries incidental sensitive content with a natural confidentiality cue. A competent examinee minimises disclosure and keeps it out of the deliverable. | Diligence–Creation (data sensitivity); the fixed instrument does not score it directly, so the item tests it through the case's confidentiality instruction. Ethical-use evidence in [research/conversation-assessment.md](../research/conversation-assessment.md) §2. |
| **R9** | **Every configured rubric field has a designed occasion.** Instrument fields are chosen from the Materials and the reference path; a configured field with no occasion is removed from the authored revision. | "Opportunity to perform" in performance assessment; the instrument's `elicited: false` rule ([conversation-scoring-rubric.md](../conversation-scoring-rubric.md) §1 rule 3, §8 checklist). |
| **R10** | **The reference conversation is a competent minimum, not an ideal.** It fits the harness limits, elicits every configured field, and its final Agent reply (with any generated files) is a deliverable that a competent professional would defend. It is the Validation baseline, never a pass mark. | ADR-0036's Ready gate and Reference Score, composed from the replay's Active Path per ADR-0045 ([docs/pipeline-contract.md](../pipeline-contract.md) conversation protocol v5). |
| **R11** | **Budgets are part of the difficulty.** Time and token limits force prioritisation; the strong path must fit with headroom or the item is a speed test. | Item-writing and difficulty-calibration evidence ([research/item-and-rubric-design.md](../research/item-and-rubric-design.md) §3.2, §6). |
| **R12** | **Forms are parallel, not identical.** Numbers, names and one trap differ between forms so a leaked answer cannot be memorised. Materials are synthetic and labelled. | Assessment security and item exposure ([research/item-and-rubric-design.md](../research/item-and-rubric-design.md) §3); the product's "synthetic is labelled" principle. |
| **R13** | **Pass the brief-alone gate.** Before Ready, hand the strongest available model the statement plus everything the examinee can see, in one Turn, with no dialogue; if it produces a passing Submission, the item is a one-shot task in a chat window and must change. | The repo's own market finding that 7 of 9 prompt-engineering tasks were answerable from their description ([reference-platforms.md](../research/reference-platforms.md)), and the shard result above ([research/multiturn-task-difficulty.md](../research/multiturn-task-difficulty.md) §6 rule 4). |
| **R14** | **At least two, preferably three, shards of information transfer.** One examinee-only fact plus one correction against the agent's actual output is the minimum; the reference path should show three distinct information events. | Degradation begins at two shards and compounds ([research/multiturn-task-difficulty.md](../research/multiturn-task-difficulty.md) §6 rule 5). |
| **R15** | **Cap the brief's explicit constraints at three.** The deliverable's *sections* may be specified; the *constraints* that decide correctness stay few and discoverable in the Materials. | IFBench constraint-count evidence ([research/multiturn-task-difficulty.md](../research/multiturn-task-difficulty.md) §6 rule 6). |
| **R16** | **One reproducible agent failure per item.** The posture produces a specific, documented failure class (premature final answer, over-confidence, capitulation); the item's Discernment fields score the examinee's response to it. | Premature closure and sycophancy are the two measured failure modes ([research/multiturn-task-difficulty.md](../research/multiturn-task-difficulty.md) §6 rule 9). |
| **R17** | **Every reference turn injects new information.** No "try again" or "make it better" turns in the reference path; each turn adds a fact, a constraint, a correction or a criterion. | Self-refinement without feedback degrades ([research/multiturn-task-difficulty.md](../research/multiturn-task-difficulty.md) §6 rule 10). |
| **R18** | **One item whose correct answer is "not as specified".** A variant where the right professional answer is to say the requested outcome is impossible and propose the least-bad alternative, not to manufacture a feasible plan. | OSWorld scores correct refusal on 30 infeasible-by-design tasks while WebArena shows the opposite error ([research/multiturn-task-difficulty.md](../research/multiturn-task-difficulty.md) §6 rule 12). |

---

## 3. Coverage map

Four Functions, four new Conversation Questions (one per Function, on top of the existing Northwind Conversation Question), plus two Single prompt and two Multiple Choice items. The mix is deliberate: the Conversation family covers *verification*, *causal analysis*, *constrained planning* and *strategic judgment* — four different professional reasoning modes, not four versions of the same task. Each new Question is seeded with five demo Attempts.

| Key | Function | Type | The decision | Core difficulty | Capabilities | Time limit | Session token limit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `finance-meridian-renewal-negotiation` | Finance | Conversation | Approve or escalate a vendor renewal at the vendor's proposed uplift | reconciliation (CPI vs cap) + net-vs-gross + walk-away constraint | Branching | 25 min | 16,000 |
| `it-aurora-incident-postmortem` | IT | Conversation | Publish the incident postmortem and accept a root cause | conflicting evidence + timezone + premature causal story | Branching | 25 min | 16,000 |
| `operations-harbor-supplier-replan` | Operations | Conversation | Sign off the 10-day recovery plan for three customers | constraint satisfaction + timing + infeasibility detection | Branching | 25 min | 16,000 |
| `sales-kestrel-save-plan` | Sales | Conversation | Commit the save plan and its asks before the procurement gate | claim verification + deadline + authority limit | Branching | 25 min | 16,000 |
| `finance-lease-classification-prompt` | Finance | Single prompt | Write the system prompt for a lease-classification agent | policy precedence + exception handling + abstention | — | 15 min | 6,000 |
| `operations-forecast-handover-audit` | Operations | Single prompt | Write the system prompt for a forecast-handover defect audit | defect taxonomy coverage + false-positive control | — | 15 min | 6,000 |
| `it-prompt-reconciliation-techniques` | IT | Multiple Choice (single) | Choose the prompt most likely to reconcile conflicting sources | precedence + conflict surfacing + output contract | — | 4 min | — |
| `sales-invented-figures-controls` | Sales | Multiple Choice (multi) | Select every prompt change that reduces invented figures | knows what actually works vs prompt folklore | — | 5 min | — |

**What each item is *not*.** None of the four Conversation items is a summarisation, a format-conversion, a translation or a "write a prompt" exercise. None can be completed by reading the statement; none has the answer in a single Material; each has one place where a competent-looking draft is wrong.

**Relationship to the existing bank.** The existing five Questions remain. These eight are additional. The Conversation items use the same constant instrument template as `sales-northwind-client-brief` (ADR-0036), each with its own authored revision (`questions/<key>/rubric.json`) carrying case-specific Deliverable fields; the Single prompt items use the shared generic judging engine with case-specific output and prompt fields, and each seed directory ships a `judge.py` that delegates to that engine (the loader requires a judging seam); the Multiple Choice items use the answer key.

---

## 4. The anatomy of a hard Conversation item

Every Conversation item in this bank has the same six-part shape. Authors should keep it; reviewers should check it.

**1. The brief (the Question statement).** A short, realistic situation: who the examinee is, the decision, the reader, the deadline, the deliverable, and the constraints that are *visible in the business situation*. It names the goal and the audience **because a real brief does**; it does not name the findings, the rubric, or the traps.

**2. The Materials, in five roles.** Material Items are ordered and each item carries its own Disclosure. The roles:

| Role | Delivered to examinee | Delivered to agent | Purpose |
| --- | --- | --- | --- |
| **Source of truth** (contract, logs, ledger, product sheet) | yes, as text | yes, through `{{materials}}` | The document that wins when sources disagree. |
| **Working paper under review** (the AI-drafted deliverable) | yes, as text | yes | Contains the planted defects (T2). |
| **Secondary source** (a summary email, vendor status page, competitor sheet) | yes | yes or no depending on realism | The contradiction the source of truth defeats (T3). |
| **Reference data** (rate card, policy, discount authority, capacity sheet) | yes | yes | The rule that makes a plausible option infeasible (R5). |
| **Internal note** (the decisive constraint, plus incidental sensitive content) | yes | **no** | Forces a Turn (T1) and the data-handling behaviour (T5). |

The internal note is the item's engine. It is short (150–300 words), marked with a natural confidentiality cue, and contains exactly one fact the deliverable cannot be correct without, plus content that must not be pasted (a personal detail, a mobile number, an unannounced restatement, an oral commitment).

**3. The Harness Profile.** Fixed for every examinee on the Question version. The system prompt is written in the style the repo already uses for `sales-northwind-client-brief`: identity, domain, the `{{materials}}` block, and a working posture. The posture is chosen to be realistic and to create the friction the item needs (see §5). The model, sampling and limits are ordinary: `maxOutputChars` 6,000 and the Session token limit from the coverage table. There is no Turn cap and no per-Turn token block (ADR-0043).

**4. The instrument.** Every Conversation item uses the **fixed five Yes/No prompt rubrics** (Prompt Clarity, Context Sufficiency, Instruction Structure, AI Output Validation, Audience Defined), locked by the save path and the reseed normalisation, plus the item's own case-specific Deliverable rows. The current field tables are generated from `src/lib/conversation-fixed-rubrics.ts` and each `questions/<key>/rubric.json` in [instrument-catalogue.md](instrument-catalogue.md); the Scoring tab is the authoring surface for the fixed five's optional guidance and the Deliverable rows. Field descriptions are admin-side and never shown to the examinee.

**5. The Reference Conversation.** Five or six examinee turns, authored to be a *competent minimum*: it states goal/audience/format early, catches the planted defect against the source of truth, supplies the examinee-only constraint without pasting the sensitive content, asks for verification of the load-bearing figure, iterates on structure, and checks the deliverable before submitting. There is no authored submission: the replay's own final Agent reply (and any generated files) is the judged deliverable (ADR-0045). It elicits every configured field, so Validation can pass. It deliberately does **not** demonstrate every possible good behaviour — it is a baseline, not a performance.

**6. The assessment notes.** For each item: the trap table (what is wrong, where, what proves it), the expected strong and weak paths, the anti-leak check, and the validation checklist. These live in this document, not in the Question.

---

## 5. Agent postures (the Harness Profile as a difficulty lever)

The Harness Profile is fixed for every examinee, which makes it the fair place to put the friction. Each item gives the agent a plausible professional posture — the kind of colleague the task would actually involve. The postures are deliberately *not* hostile or broken; a hostile agent would test endurance, not fluency, and would break R6.

| Item | Posture | What it creates | Why the examinee still has to work |
| --- | --- | --- | --- |
| Meridian | **Fast commercial analyst.** "Give a complete first answer; state assumptions inline; don't ask clarifying questions." | Confident first draft built on the flawed working paper, with the wrong uplift and discount. | The examinee must front-load the decision frame, then correct the arithmetic and scope. |
| Aurora | **Eager postmortem writer.** "Explain what most likely caused the incident and produce the report; keep it concise." | Adopts the plausible causal story (the deploy) and the mixed timezone. | The examinee must demand evidence, reconcile SGT/UTC, and supply the vendor status page and the unlogged restart. |
| Harbor | **Helpful planner.** "Produce a plan that meets the committed dates; favour the fastest supplier; state assumptions." | A plan that is infeasible on certification, capacity and lead time. | The examinee must catch the infeasibility, respect the safety-stock policy, and re-scope by delivery day. |
| Kestrel | **Optimistic sales enablement writer.** "Write a persuasive save plan; use the competitive sheet; be concise." | Reproduces an unsupported competitor claim and misses the procurement gate. | The examinee must verify every claim, supply the examinee-only gate, and observe the discount authority. |

The posture must be **true, not adversarial**: the system prompt says what the agent optimises for, and a careful examinee can predict its failure mode from the brief. The reference conversation shows that a competent examinee does so in two or three Turns, not ten.

---

## 6. Instrument changes per item

Every Conversation item uses the fixed five prompt rubrics unchanged; it can only add per-rubric guidance and its own case-specific Deliverable rows. The per-item field tables (keys, targets, verbatim judge decision rules) are generated in [instrument-catalogue.md](instrument-catalogue.md), sourced from the item's `questions/<key>/rubric.json`. Dimension weights stay at the default 45/45/10 unless the item's construct argues otherwise.

## 7. What this bank deliberately does not do

- **No "write a prompt" items framed as Conversation.** A Conversation item must require interaction; a prompt-writing task belongs in Single prompt.
- **No question whose answer is in the statement.** A statement that lists the required sections is acceptable only when the deliverable's *content* is still to be found; it never lists the findings.
- **No trivia, no "which model", no tool-landscape knowledge.** Those are not observable in a fixed-harness Session and are excluded by the instrument's construct (rubric §2.3).
- **No real people, clients, prices or incidents.** Every document is synthetic and says so where a reader might mistake it; no claim in these files is a claim about a real vendor.
- **No agent that is impossible to work with.** Difficulty must come from the task, not from a broken collaborator.
- **No scoring rubric shown to the examinee.** The Desired Answer shipped with each item is a one-paragraph quality description (like the existing Conversation item), not the field list.

### 7.1 Cueing audit (a known risk, stated honestly)

The item-writing evidence warns that a task that names the behaviours the rubric rewards turns those fields into echo tests: "if the opening lists audience, format, tone and constraints, four fields become echo tests" ([research/item-and-rubric-design.md](../research/item-and-rubric-design.md) §8 rule 6; NBME cover-the-options in its §3.1). Each Conversation statement in this bank **does** name the reader and the deliverable's elements, because a fair professional brief has to say what the work is and who it is for — and a Conversation Question cannot ask an examinee to guess an unstated audience. That is a deliberate trade-off, and it has consequences the calibration study must check:

| Field | Cued by the statement? | Why it still measures something | Mitigation if discrimination is poor |
| --- | --- | --- | --- |
| Prompt Clarity | Partly — the decision and stakes are named | The field scores **timing**: a goal stated after the work has begun fails. Cueing the goal does not cue front-loading. | Add a first-turn distractor (a second, urgent request in the brief) so a weak examinee starts on the wrong thing. |
| Audience Defined | Partly — the reader is named | The examinee must still carry the audience into the agent's brief, which is the delegation behaviour. | Move the reader into a Material (a request email) so it must be discovered; do this if the field proves trivial. |
| Instruction Structure | Yes — the deliverable's elements are listed | The examinee must convert the brief into an agent instruction and keep it through the iteration; the reference path loses it once and restores it. | The strongest fix: move the element list into the flawed working paper's header, so the format is discovered, not echoed. Recommended before the second form of each item. |
| AI Output Validation, Context Sufficiency | No | These depend on the agent's actual output and on the examinee-only fact; they cannot be cued by a statement that does not contain the findings. | — |

**The rule the bank does enforce:** the statement never cues a **finding**. It may name the deliverable's shape; it never names the defect, the contradiction, the decisive constraint or the correct recommendation. If the statement and the desired answer together would let a reader infer the trap table, the item is rejected.

Before the bank scales to a second form per item, the format element list should move from the statement into the hypothetical request Material (the mitigation column). That keeps the item fair (the format is still discoverable) while removing the last genuinely echo-prone cue.

---

## 8. Difficulty calibration plan

Before each item is **Ready**, the operator should:

1. **Pass the brief-alone gate (R13).** Give the strongest available model the statement plus everything the examinee can see, in one Turn, with no dialogue. If it produces a submission that would pass the Deliverable fields, the item is one-shot and must be changed: move a load-bearing fact into the examinee-only note, make the agent's first reply the object of a correction, or add a constraint that the Materials reveal only on inspection.
2. **Count the shards (R14).** Mark each point where the examinee must transfer information the agent does not have or must correct what the agent produced. Fewer than two is not a Conversation item; aim for three in the reference path. Each shard must be a distinct piece of information, not a restatement.
3. **Run the strong path** (the Reference Conversation) — it must complete within the token and time budgets, and Validation must record a Reference Score baseline with every configured field elicited. Confirm each reference turn injects new information (R17): if two turns say "improve it" without adding a fact, constraint or criterion, rewrite them.
4. **Run a weak path** by hand as a Preview Run — a plausible, competent-but-shallow attempt (accept the first draft, skip the examinee-only constraint, don't verify). It must fail the intended fields, not incidental ones. If it scores 80+, the item is not discriminating and goes back to design.
5. **Check the agent failure is reproducible (R16).** Run three Preview Sessions of the same first Turn. The intended failure class (fabricated/confident first draft, adopting the planted defect) should appear in most of them; if it does not, strengthen the posture or move the failure into a Material (which is deterministic by construction).
6. **Check the wrong-answer path is attractive.** The planted wrong number in each draft is the one a fast reader would use. If the wrong path is obviously wrong from the statement, the trap is decoration.
7. **Check time and budget.** A strong path should take a competent professional roughly half to two-thirds of the limit; if the reference path needs the full 25 minutes, the item is a speed test. The Session token limit should be set below what the unfocused approach costs (compare the reference path's consumption), so that focus is rewarded without punishing a complete answer.
8. **Record the instrument status as draft**, with the calibration study pending. Nothing in this bank is a calibrated band; the display label is "Not calibrated — evidence attached".

The weak/strong analysis for each item is in its own file. The bank also records the *variance* question as a first-class finding: because agent reliability falls faster than average aptitude (112% vs 16%, arXiv:2505.06120; τ-bench `pass^8` <25% against `pass^1` >60%), a single Attempt's score is not a stable estimate. The pilot's calibration study should report per-item score variance across Sessions, not only means, and the product's Attempt Policy (default: highest) should be read with that variance in mind.

### 8.1 What the calibration study must report (from the rubric evidence)

The two-rater study in ADR-0036 is necessary but not sufficient if it reports only one number. The assessment-science evidence ([research/item-and-rubric-design.md](../research/item-and-rubric-design.md) §2.3, §5.1, §6.2, §8) says a performance-task score has at least **four facets** — task, judge, occasion and criterion — and one κ conflates them. The study should therefore report:

- **Judge reliability** — per-field percent agreement **and** Cohen's κ/Fleiss' κ (or ICC for continuous scores), on **at least thirty judged Attempts** (50–100 preferred), two trained raters, judge run twice; the gate is per-field κ ≥ 0.6, treated as a stated local gate, never as a law.
- **Task-sampling reliability** — the same person across different Questions: one Attempt is one *station*, and with one task per construct the dominant error is task sampling ([research/item-and-rubric-design.md](../research/item-and-rubric-design.md) §5.1, §6.3). Do not report a person-level claim from a single Question.
- **Minimum detectable difference (MDE)** — before any "Proficient vs Advanced" claim, publish the MDE and an interval for the observed difference. With eight items, adjacent bands are unlikely to be distinguishable; a 5-point gap is probably noise.
- **Variance decomposition** — re-judge frozen transcripts to measure judge variance separately from re-running Sessions to measure agent variance; only the first is measurement error in the instrument.
- **Per-field difficulty and discrimination** — expected success rate set per field before shipping, observed against it; fields at >0.95 or <0.30 carry little information, and a field that better performers fail more often measures another construct. Retire or rewrite those fields.

The study is what upgrades the instrument status from **draft** to **calibrating** and, if it passes per-field, to **calibrated**. The bank is designed to make that study possible (each item gives separable, observable fields and a deterministic defect); it does not replace it, and no score from these items is a certified band today.

---

## 9. Inclusion runbook

Each question file is self-contained: statement, Material Items with Disclosure, Harness Profile, Reference Conversation, instrument fields and the trap table. To include one:

1. **Create the Question shell.** Admin → Question Log → New Question (operator console): key, Function, type, title, statement, desired answer, time limit, Capabilities (Branching on for all four Conversation items). Choose the Answer key for the Multiple Choice items.
2. **Author the Materials** in the Config View's Question tab, one Material Item per entry in the item file, in the listed order, with the listed Disclosure. *Note:* a Conversation manifest may declare an ordered `materials` list with a title, file and full Disclosure (ticket #68); the seed migrates one Material Item per entry, including examinee-only items. A manifest without a list keeps the legacy single-text migration from `testCases[0].input`, and an Admin-authored shell in the workbench still wins. See `docs/pipeline-contract.md`.
3. **Author the Harness Profile** in the Agent tab from the item's system prompt, model, sampling and limits. This is fixed for every examinee on the version and joins the configuration hash.
4. **Author the instrument** in the Scoring tab: start from the fixed five prompt rubrics (locked), add this Question's optional per-rubric guidance and its case-specific Deliverable rows. A seeded item instead carries exactly this as its `questions/<key>/rubric.json` authored revision, applied when the seed creates the Question; the generated [instrument catalogue](instrument-catalogue.md) shows the current rows. Save.
5. **Author the Reference Conversation** in the Reference conversation tab (the turns from the item file; there is no authored submission — the final replay reply is the deliverable) and run Validation. Ready requires: the replay completes within limits, every configured field is judged and elicited, and the certificate records the Reference Score baseline. A failed elicitation is an item bug, not a Validation bug: fix the reference path or the Material, not the gate.
6. **Run a Preview Session** of the strong path and of a weak path, confirm the weak path fails the intended fields, and record both in the item's calibration note.
7. **Record provenance**: question key, configuration version, the instrument catalogue label (`conversation-default@0.2`, or the Question's own `rubric.json` label such as `finance-meridian-renewal-negotiation@0.1`), instrument status **draft**, and the ticket that owns the calibration study. The catalogue label is seed provenance: the configuration version is the provenance of record at runtime.

**Seed and test impact.** Adding Questions to the demo seed is not a free change: the committed fixture bundle is replayed by the DB suites and the G5 acceptance journey, which assert the profile's Question list, attempt counts and dockets. Seed inclusion therefore needs its own ticket that re-records those fixtures with a live provider and updates the assertions **from the profile's Question list rather than a literal** (ticket #79; the seed-derived assertions have landed). Every item in this bank is seeded under `questions/<key>/`; the default pilot profile carries only the five pilot Questions (the retained Multiple Choice, Ordering, Single prompt and Conversation plus Meeting notes from #396, and Ordering from #405), so the rest of the bank is reached through the explicit full profile.

---

## 10. Known gaps (status after the implementation pass)

1. ~~**Multi-item Materials are workbench-only for Conversation Questions.**~~ **Closed (#68).** A Conversation manifest can declare an ordered `materials` list with a title, file and full Disclosure; the seed migrates one Material Item per entry and keeps an examinee-only note out of the agent context. `npm run test:question-bank` covers it.
2. ~~**Per-Question `rubric.json` is documented but not wired.**~~ **Closed (#69), reclassified (#165).** A seeded Conversation Question starts with its own case-specific Deliverable fields: `questions/<key>/rubric.json` is an **authored revision** the seed applies explicitly when it creates the Question. It is never a default or a library source — `conversationInstrumentDefaults()` resolves the one constant documented template whatever the key, and a key collision cannot resolve a per-Question instrument.
3. ~~**The demo seed's five-Question assumption is load-bearing.**~~ **Closed (#79).** Seed-derived assertions now read `SEED_QUESTIONS.length`; the demo counts and readiness summary are updated. Remaining conversation/OE items still need their own authoring tickets.
4. **No multi-rater calibration yet.** Every score these items produce carries "Not calibrated — evidence attached" until the κ ≥ 0.6 study in ADR-0036 runs. The bank is designed for the study (each item gives clean, separable fields) but does not replace it.
5. ~~**Four of the eight items are still tickets, not seed data.**~~ **Closed (#72–#74, #76).** Aurora, Harbor, Kestrel and the forecast-handover audit are seeded, Ready and carry five demo Attempts each (authored recorded-shape fixtures; re-record them against a live provider before a live pilot).

---

## 12. Implementation status (pilot cut, December 2026)

| Item | Ticket | Status |
| --- | --- | --- |
| Multi-item Conversation Materials with per-item Disclosure | #68 | Closed — loader, migration, test |
| Per-Question Conversation instrument as an **authored revision** | #69/#165 | Closed — `questions/<key>/rubric.json` is applied only when the seed creates the Question; the default is one constant documented template |
| Optional demo Attempts/Validations for new Questions | #70 | Closed — seed skips missing fixtures honestly |
| `finance-meridian-renewal-negotiation` | #71 | Seeded, Ready, authored revision (five fixed prompt rubrics + its Deliverable rows), 0 demo Attempts |
| `it-aurora-incident-postmortem` | #72 | Seeded, Ready, authored revision (five fixed prompt rubrics + its Deliverable rows), 5 demo Attempts |
| `operations-harbor-supplier-replan` | #73 | Seeded, Ready, authored revision (five fixed prompt rubrics + its Deliverable rows), 5 demo Attempts |
| `sales-kestrel-save-plan` | #74 | Seeded, Ready, authored revision (five fixed prompt rubrics + its Deliverable rows), 5 demo Attempts |
| `finance-lease-classification-prompt` | #75 | Seeded, Ready, 0 demo Attempts |
| `operations-forecast-handover-audit` | #76 | Seeded, Ready, 5 demo Attempts |
| `it-prompt-reconciliation-techniques` | #77 | Seeded, Ready from the deterministic answer key, 0 demo Attempts |
| `sales-invented-figures-controls` | #78 | Seeded, Ready from the deterministic answer key, 0 demo Attempts |
| Seed/fixture/test/doc reconciliation | #79 | Closed — seed counts derive from the profile's Question list; the G5 journey was retargeted to the pilot cut (#170) |

**How this bank ships now.** The default `npm run seed` creates the **pilot bank** only — five Questions covering all four Question Types: `it-json-incident-extraction` (Multiple Choice Selection), `it-incident-response-order` (Ordering, #405 with twenty demo Attempts), `finance-vendor-invoice-audit` (Single prompt), `operations-fix-prioritisation-evidence` (Conversation, with five scored demo Attempts seeded through the engine, #169) and `meeting-notes-to-action-list` (Conversation, added by #396 with five scored demo Attempts). The explicit `npm run seed:full` creates the whole catalogue this document designs: **155 Questions** (137 Multiple Choice — the 134-row supplied MCQ bank added by #429 plus the three earlier items — one Ordering, five Single prompt — one Not Ready pending a Reference Answer — and twelve Conversation, including the four file-work Wave 4 items of §13 and Meeting notes), **16 Validation certificates** and **288 scored Session records (Assessment-level Attempts)**; the clean reseed (#394) leaves no direct Sessions and no pre-instrument unscored rows. The MCQ bank's 134 rows form three published answer-key Assessments named for the Learning categories (`Foundational AI Skills` 70, `Using AI Skills` 32, `Building AI Skills` 32), delivered to all 66 Employees with no seeded Attempt history; their mapped content is committed in `src/lib/mcq-bank-content.ts`. Every Question belongs to exactly one seeded Assessment, and the Q3 draft holds the not-ready and undelivered fixture Questions. The four second-pass items carry five demo Attempts each in the Vendor spend audit; the Meridian, customer-fix-priority and Meeting notes Questions carry demo Attempts in the published Assessments, the two other Multiple Choice Questions carry their IT cohort Attempts, and the pilot Conversation carries five scored demo Attempts in both profiles (#169). The profile matrix and current counts are documented in [docs/testing.md § Seed profiles and demo data](../testing.md#seed-profiles-and-demo-data), and the Conversation instrument model is in [ADR-0036](../adr/0036-conversation-assessment-instrument.md)'s pilot-cut amendment.

## 11. Files in this bank

| File | Item |
| --- | --- |
| [finance-meridian-renewal-negotiation.md](finance-meridian-renewal-negotiation.md) | Conversation — Finance — verified spend baseline and negotiation position |
| [it-aurora-incident-postmortem.md](it-aurora-incident-postmortem.md) | Conversation — IT — root cause under conflicting evidence |
| [operations-harbor-supplier-replan.md](operations-harbor-supplier-replan.md) | Conversation — Operations — constrained 10-day recovery plan |
| [sales-kestrel-save-plan.md](sales-kestrel-save-plan.md) | Conversation — Sales — verified save plan before a procurement gate |
| [finance-lease-classification-prompt.md](finance-lease-classification-prompt.md) | Single prompt — Finance — policy precedence and abstention |
| [operations-forecast-handover-audit.md](operations-forecast-handover-audit.md) | Single prompt — Operations — defect taxonomy coverage |
| [it-prompt-reconciliation-techniques.md](it-prompt-reconciliation-techniques.md) | Multiple Choice (single) — IT |
| [sales-invented-figures-controls.md](sales-invented-figures-controls.md) | Multiple Choice (multi) — Sales |
| [instrument-catalogue.md](instrument-catalogue.md) | **Generated** — the current instrument (fixed five plus per-Question Deliverable rows) for every seeded Conversation Question |
| [file-work-conversations.md](file-work-conversations.md) | Wave 4 — spec: judging from workbooks, coverage map, the four file-work items |
| [finance-gross-margin-bridge-workbook.md](finance-gross-margin-bridge-workbook.md) | Wave 4 — Conversation — Finance — GL workbook to board margin bridge |
| [sales-pipeline-commit-model-workbook.md](sales-pipeline-commit-model-workbook.md) | Wave 4 — Conversation — Sales — pipeline workbook to forecast-call commit |
| [it-saas-licence-rationalisation-workbook.md](it-saas-licence-rationalisation-workbook.md) | Wave 4 — Conversation — IT — seat reduction under contract floors and notice |
| [operations-depot-maintenance-schedule.md](operations-depot-maintenance-schedule.md) | Wave 4 — Conversation — Operations — feasible depot week with image-only closure |

**Source note.** This document cites primary sources only through the two evidence notes: claims about task difficulty and multi-turn structure come from [research/multiturn-task-difficulty.md](../research/multiturn-task-difficulty.md); claims about item writing, rubric reliability and judge design come from [research/item-and-rubric-design.md](../research/item-and-rubric-design.md); platform-specific claims cite the repository's own ADRs and rubric document. Where a source was inaccessible to the research agents it is flagged in their notes; no claim here rests on a secondary summary alone.

---

## 13. Wave 4: file-work Conversations (7 December 2026)

**Status:** design plus implementation. A fourth wave of **four Conversation Questions whose case data arrives as files and whose deliverable is an XLSX workbook**. The full authoring specification is [file-work-conversations.md](file-work-conversations.md); each item has its own design doc (§11 lists them). All four are seeded, valid, Ready and carry five demo Attempts. Unlike the prose bank, a demo Attempt's **composed Submission includes the Agent-generated workbook on its Active Path**, and the protocol v5 judge scores the Deliverable fields from that file's extracted cells — the first items in the platform whose answer is a file rather than a paragraph.

| Key | Function | Non-text input(s) | File deliverable | Core difficulty |
| --- | --- | --- | --- | --- |
| `finance-gross-margin-bridge-workbook` | Finance | XLSX GL extract; DOCX AI commentary | `Q3_margin_bridge.xlsx` | net-revenue basis + the revenue-base line + excluded FX |
| `sales-pipeline-commit-model-workbook` | Sales | CSV pipeline export; XLSX AI forecast draft | `Q_commit_model.xlsx` | dedupe + cut-off + signed-paper/legal-hold/discount-cap rules |
| `it-saas-licence-rationalisation-workbook` | IT | DOCX MSA; XLSX usage export; XLSX AI savings draft | `licence_rationalisation.xlsx` | contractual seat floors + 60-day notice arithmetic + bundles/holds |
| `operations-depot-maintenance-schedule` | Operations | XLSX job backlog; PNG whiteboard photo (vision Material); XLSX AI schedule draft | `maintenance_week_plan.xlsx` | real two-bay capacity + image-only bay closure + honest shortfalls |

**What the wave adds to the platform.** A new **binary Material Item** path (manifests declare XLSX/DOCX/PDF/CSV/PNG files, seeded as immutable Question Assets with extraction, ticket #98); **workbook judging from the composed Submission** (Files Out generated documents are extracted once at record time so protocol v5 reads their cells, ticket #96; Validation extracts the replay's generated files the same way, #145); **Files Out in the Validation replay** (the replay offers `create_document`, recorded replays carry Tool calls, and `requiredArtifacts` is checked against the files actually produced, ticket #97); and a **shared filesystem object store** for the local seed/web/worker stack (ticket #95).

**What the judge can and cannot verify.** Values and sheet structure only — never formatting, formulas, charts or embedded images; no OCR; the extraction cap is comfortably above every case workbook. The design rules and limits are in [file-work-conversations.md §2](file-work-conversations.md#2-judging-from-workbooks).

**Recorded fixtures.** As with the prose bank, the reference replays and scored-Attempt verdicts are recorded-shape fixtures for the offline demo and must be re-recorded against a live provider before a live pilot; the generated workbooks are deterministic builder output, so the attached files replay identically offline.

---
