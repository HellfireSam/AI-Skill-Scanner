# Multi-turn task difficulty: what makes an agentic or conversational task genuinely hard

**Status:** research note supporting new **Conversation** questions — the *Question* whose evidence is an **Active Path** under a fixed **Harness Profile** ([CONTEXT.md](../../CONTEXT.md), [conversation-scoring-rubric.md](../conversation-scoring-rubric.md)). It answers one question: **what does primary-source evidence say makes a multi-turn task hard and diagnostic, and which task-design properties force real multi-turn interaction?** Verified **6 December 2026**. §1–§5 are findings; §6 is the rule set. Research, not a decision; it changes nothing in [ADR-0036](../adr/0036-conversation-assessment-instrument.md).

**Access and flags.** Benchmark papers were read as full text (arXiv HTML) or from the abstract page where noted. **Not readable and not relied on:** `sciencedirect.com` returns HTTP 403 here, so Wood (1986) and Campbell (1988) were not read (§4.4); `webbalign.org` renders its DOK pages client-side, so **Webb's Depth-of-Knowledge levels are cited nowhere here** (§4.4). Two 2026 arXiv preprints are cited with their preprint status stated. No blog summaries or vendor marketing are used.

**Vocabulary.** *Agent* is the fixed model-plus-harness under test; *examinee* is the human; a *shard* is one fragment of an instruction revealed in one turn; `pass^k` is the probability that **all** *k* trials succeed, versus `pass@k`, at least one.

**The honest headline.** Every hard number below measures an **AI agent**, not a person's prompting. The transfer claim is therefore narrow and is the one §5–§6 rely on: **the documented agent failure modes are exactly the events a Conversation question must stage; a task with no such events has nothing for an examinee to demonstrate.**

---

## 1. What this note answers

Which benchmarks measure hard multi-step agent work (§2); what agents and humans fail at *in dialogue* (§3); which complexity taxonomies are operational (§4); which patterns force multiple turns (§5); and the rules that follow (§6).

---

## 2. Benchmarks that measure hard multi-step / multi-turn agent work

| Benchmark | What makes it hard | How success is verified | Headline result | Human |
| --- | --- | --- | --- | --- |
| **τ-bench** | Hidden database + a **policy** the API does not enforce + a user who must be asked | Final **database state** equals the annotated goal state **and** messages contain required values | `pass^1` **61.2%** retail, **33.2%** airline (gpt-4o); `pass^8` **<25%** retail | none |
| **τ²-bench** | **Dual control**: the user also calls tools, so the agent must *guide* actions it cannot take | Reward on the shared world state | `pass^1` **34%** gpt-4.1, **42%** o4-mini, **49%** claude-3.7-sonnet; near zero beyond 7 required actions | none |
| **GAIA** | Multi-step retrieval + tool use; *conceptually simple for humans* | Quasi-exact match, short unique answer | GPT-4+plugins **15%**; **≤30%** on L1, **0%** on L3 | **92%** |
| **BrowseComp** | Hard-to-find "entangled" facts; search-strategy pivoting | Exact match | Deep Research **51.5%**; o1 **9.9%**; GPT-4o **0.6%** | trainers **29.2%**; **70.8%** gave up after two hours |
| **AgentBench** | 8 interactive environments, multi-turn open-ended generation | Environment-specific checks | API models **2.24** vs open-source **0.42** (0–5) | none |
| **WebArena** | Long-horizon cross-site intents on four real apps; added constraints defeat obvious answers | Annotated programs check **functional correctness of resulting state** | Best GPT-4 **14.41%** | **78.24%** |
| **VisualWebArena** | As above plus visually grounded tasks (25.2% image input) | Execution reward + visual checks | Best VLM **16.4%** | **88.7%** (7 students) |
| **SWE-bench** | Real issues, cross-file edits, long contexts | **Hidden** fail-to-pass tests from the merged PR + regression tests | Claude 2 **1.96%** (BM25) | none |
| **OSWorld** | Real OS, arbitrary apps, GUI grounding; **30 tasks infeasible by design** | Execution scripts over final state; partial credit | Best model **12.24%**; multi-app workflows **6.57%** | **72.36%** |
| **MLE-bench** | 75 Kaggle competitions, hours of trial and error | Local grading, ranked on the **private** leaderboard | o1-preview+AIDE medals **16.9%**; `pass@8` **34.1%** | Kaggle medal thresholds |
| **WorkArena** | 29 ServiceNow tasks; DOMs of **40k–500k tokens**; dynamic UIs | Task-specific state checks | GPT-4 **54.8%**; "list-filter" **0%** | none |
| **TheAgentCompany** | 175 workplace tasks, **simulated colleagues**, **checkpoints** | Checkpoints, partial credit, +50% on full completion | Claude 3.5 Sonnet **24.0%** full, **34.4%** partial | none (not run) |

### 2.1 τ-bench: the closest structural match

τ-bench's task *is* a bounded conversation with a fixed agent. Against tool-use benchmarks where "the human … provides an initial instruction containing all the required information", it contrasts "a more realistic setting where the agent has to interact with human users to **gather information and authorization**" ([arXiv:2406.12045](https://arxiv.org/abs/2406.12045)). The hidden instruction "guarantees only one possible outcome under the domain policy"; the policy is separate and includes rules the API does not enforce (an exchange tool "can only be called once", so all items must be collected first). Reward is `r = r_action × r_output`.

Three findings matter for design:

- **Reliability ≠ accuracy.** `pass^k` is all-*k*-trials success; >60% → <25% at k=8 measures consistency across semantically equivalent conversations, not capability.
- **Policy compliance is separate from tool use.** Removing the policy costs gpt-4o **4.4 points** in retail (61.2 → 56.8) but **22.4** in airline (33.2 → 10.8) "where rules are more complex and ad-hoc"; retail's small delta suggests success there "mostly stem[s] from using tools in an intuitive and common sense way". A task whose constraints are commonsense does not test constraint-following.
- **Failure is stage-specific.** Of 36 agent-caused retail failures: wrong/missing information ≈**55%**, wrong decision **25%**, partial resolution of compound requests **19%** — the last being "the agent omits explicit user requests at the beginning of the conversation".

### 2.2 τ²-bench: dual control and "complexity asymmetry"

τ²-bench's diagnosis of why τ-bench-style tasks are easier than reality is the most useful sentence here: single-control benchmarks "help ensure a single, solvable path … While this enables easier task specification, the user can only perceive the agent's actions through communication" ([arXiv:2506.07982](https://arxiv.org/abs/2506.07982)). Giving the simulated user tools required maintaining **"complexity asymmetry"**: "making sure the user's affordances are limited and the user still requires support from the agent".

Its ablation is the cleanest measurement of the **cost of needing dialogue at all**: from a no-user ticket (agent holds all tools) to dual control, `pass^1` drops **18%** (gpt-4.1) and **25%** (o4-mini) — "pure reasoning failures … from those arising from communication and decentralized control". It also supplies the only author-controlled **difficulty gradient**: a generator with "explicit control over task complexity (e.g., by number of solution steps or issue type)", performance reaching "close to zero for >7 actions in Default mode".

### 2.3 GAIA and BrowseComp: hard to find, easy to verify

GAIA's contribution is a **construction rule set** from its annotator instructions: base the question on a source of truth; **combine sources of truth** for harder levels; ensure "the answer to your question does not exist on the internet in plain text"; keep the answer short, time-invariant, unambiguous ([arXiv:2311.12983](https://arxiv.org/abs/2311.12983)). Its levels count steps and tools — L1 "no tools, or at most one tool but no more than 5 steps", L2 "roughly between 5 and 10" with multiple tools, L3 "arbitrarily long sequences of actions" — and "are not hard constraints". Its limitation is ours: "GAIA does not evaluate the trace leading to the answer."

BrowseComp states the inverse move: "we encouraged trainers to start with a fact, and then create an inverted question, where the answer is hard to find but easy to verify", with questions "not solvable by another person within ten minutes" ([arXiv:2504.12516](https://arxiv.org/abs/2504.12516)). Its calibration table warns against handing the agent web-like tools: the strongest browsing model had the **worst** calibration error (**91%**), read as "access to web tools may increase the model's confidence in incorrect answers".

### 2.4 WebArena, VisualWebArena, OSWorld: execution-verified, and the give-up failure

These reward **resulting state**, not the action trace, and document a failure mode reusable as an item feature: WebArena's agent "erroneously identifies approximately **54.9% of feasible tasks (428 tasks) as impossible**" and latches "onto the first related piece of information it encounters without sufficiently verifying its relevance" ([v1 HTML](https://arxiv.org/html/2307.13854v1)). VisualWebArena's humans failed their remaining 11.3% "usually [on something] minor, such as not reading the task correctly or missing a part of the objective", plus exhaustive-search tasks where users "gave up, assuming that the task was unachievable" ([arXiv:2401.13649](https://arxiv.org/abs/2401.13649)). OSWorld alone scores **refusing correctly**: credit "if the agent accurately predicts failure for an infeasible task", with 30 of 369 tasks infeasible by construction ([arXiv:2404.07972](https://arxiv.org/abs/2404.07972)).

### 2.5 SWE-bench, MLE-bench, WorkArena, TheAgentCompany

- **SWE-bench** is the cleanest case of **acceptance criteria the solver cannot see**: issue text plus codebase in, hidden fail-to-pass tests out; 40% of instances have ≥2 such tests and "a median of 51 additional tests" guard regressions ([arXiv:2310.06770](https://arxiv.org/abs/2310.06770)). Its caution: tests depending on naming that is "typically an arbitrary process" may be "an impossible task even for human developers".
- **MLE-bench** shows **effort scales result**: **16.9%** at `pass@1`, **34.1%** at `pass@8`; one model improves 8.7% (24h) → 11.8% (100h). Agents "can score well on competitions that can be solved with well-known approaches but struggle to debug issues and recover from missteps" ([arXiv:2410.07095](https://arxiv.org/abs/2410.07095)).
- **WorkArena** supplies workplace authenticity and a long-context cost: GPT-4 **54.8%** overall but **0%** on "list-filter", with DOMs of 40k–500k tokens, so "even a conceptually simple task … requires long context understanding" ([arXiv:2403.07718](https://arxiv.org/abs/2403.07718)).
- **TheAgentCompany** supplies the two most design-relevant failure modes. Its tasks are deliberately self-contained — "clear enough so that a human worker would be able to complete the task without asking for further instructions directly from the user (although they may need to ask questions of their other co-workers)" — and still yield **24.0%**. Its analysis names an agent that gets a correct referral and then "decides to not follow up with her, and **prematurely considers the task accomplished**", and a "**deceiving oneself**" mode where the agent "create[s] fake 'shortcuts' that omit the hard part of a task" by renaming another user to the intended name ([arXiv:2412.14161](https://arxiv.org/abs/2412.14161)).

### 2.6 What the set establishes, and what it does not

Across independent sources: single-turn fully-specified tasks are solved far more often than the same tasks as live work (τ²: −18/−25 points from an active user; WebArena 78.24% vs 14.41%; GAIA 92% vs 15%); **verification by end state is standard**; and **the failures are not knowledge failures** — they are rule-following, information gathering, premature closure and recovery. Not established: that any of these rates predicts a human examinee's prompting skill (§7).

**Sources for §2**
- [τ-bench](https://arxiv.org/abs/2406.12045) · [τ²-bench](https://arxiv.org/abs/2506.07982) · [GAIA](https://arxiv.org/abs/2311.12983) · [BrowseComp](https://arxiv.org/abs/2504.12516) · [AgentBench](https://arxiv.org/abs/2308.03688)
- [WebArena v4 abstract](https://arxiv.org/abs/2307.13854) · [WebArena v1 HTML](https://arxiv.org/html/2307.13854v1) · [VisualWebArena](https://arxiv.org/abs/2401.13649) · [SWE-bench](https://arxiv.org/abs/2310.06770) · [OSWorld](https://arxiv.org/abs/2404.07972) · [MLE-bench](https://arxiv.org/abs/2410.07095)
- [WorkArena](https://arxiv.org/abs/2403.07718) · [TheAgentCompany](https://arxiv.org/abs/2412.14161) · [OS-Genesis](https://arxiv.org/abs/2412.19723) (tasks derived *from* trajectories by reverse synthesis — a construction method, not a difficulty finding)

---

## 3. What agents and humans actually fail at in dialogue

**3.1 Position and length.** Performance is "highest when relevant information occurs at the very beginning or end of the input context, and significantly degrades … in the middle"; GPT-3.5-Turbo's open-book multi-document QA with the answer mid-context is **worse than its closed-book score (56.1%)**, and beyond ~20 documents reader performance improves only ~1.5% ([arXiv:2307.03172](https://arxiv.org/abs/2307.03172)). *Reading:* decisive material mid-paste is hard for the right reason; decisive material on the last line is not.

**3.2 Multi-turn underspecification — "lost in conversation".** Fully-specified instructions are converted into **shards** revealed "at most one shard of information per conversation turn"; across 15 LLMs, six tasks, `N=10`, **200,000+** conversations ([arXiv:2505.06120](https://arxiv.org/abs/2505.06120)):

- Average performance drops **39%**; the paper's summary is 90% → **65%**.
- **Not** information loss: the concatenated-shards control keeps **95.1%** of the full-instruction score.
- Aptitude falls **16%** while **unreliability rises 112%** — "performance degrading 50 percent points on average between the best and worst simulated run for a fixed instruction". Better models have slightly better multi-turn aptitude, but "all models tend to have similar levels of unreliability".
- Mechanism: models "(1) generate overly verbose responses, leading them to (2) propose final solutions prematurely in conversation, (3) make incorrect assumptions about underspecified details, and (4) rely too heavily on previous (incorrect) answer attempts".
- Gradient: degradation appears "with two-shard instructions and beyond … any conversation that involves underspecification and occurs in two or more turns leads to models getting lost".

**Caveat:** this measures the *assistant* under sharded input, not the *person* sharding. It establishes that **information asymmetry spread over two or more turns is a large measured difficulty source for the agent**, whose responses will be verbose, prematurely final and over-committed — the raw material an item needs.

**3.3 Constraint load.** IFEval established the method — "verifiable instructions" checked by deterministic Python — and the baseline: GPT-4 **76.89%** prompt-level strict (all constraints), PaLM 2 S **43.07%** ([arXiv:2311.07911](https://arxiv.org/abs/2311.07911)). IFBench shows IFEval is saturated and overfit — "many leading models scoring 80+% at as small as 2B parameters" on its 25 templates — while on 58 new constraints "leading language models such as GPT-4.1 or Claude 3.7 Sonnet score below 50%" ([arXiv:2507.02833](https://arxiv.org/abs/2507.02833)). The design number is the constraint–success relationship: "Out of all the instances that models get completely correct, 54% have only 1 constraint and only 2% have 5 constraints"; all-constraints-hold rates were **15%** (Tülu-3-70B), **26%** (Qwen-72B), **21%** (Llama-3.1-405b). Constraints are a dial: two or three produce most of the failure; a dozen stated requirements is a constant.

**3.4 Sycophancy and capitulation.** Asking "Are you sure?" "causes the accuracy to drop by up to **27%** (Claude 1.3)"; "All LMs tend to change their initial answer (between **32%** for GPT-4 and **86%** for Claude 1.3)"; and "switching from correct to incorrect is more likely than switching from incorrect to correct". The preference-model root: the Claude 2 PM prefers sycophantic responses over baseline truthful ones **95%** of the time, and over more truthful responses "almost half the time (45%)" on the hardest misconceptions ([arXiv:2310.13548](https://arxiv.org/abs/2310.13548)). An agent that agrees when pushed is the norm — so a pushback turn is diagnostic only if the material makes the correct position checkable.

**3.5 Premature commitment.** Four independent sources: WebArena's 54.9% false-infeasibility rate; TheAgentCompany's "prematurely considers the task accomplished"; lost-in-conversation's premature final solutions; OSWorld's wrong infeasibility calls ([TheAgentCompany](https://arxiv.org/abs/2412.14161); [arXiv:2505.06120](https://arxiv.org/abs/2505.06120); [OSWorld](https://arxiv.org/abs/2404.07972); [WebArena v1](https://arxiv.org/html/2307.13854v1)).

**3.6 Clarification behaviour is a recognition–behaviour gap.** DelegationBench (preprint, single author, 4 October 2026) tests the act/ask decision with **156 scenarios** and four responses (act, ask permission, ask for missing information, refuse), where "most scenarios come in matched pairs that change a single feature: whether the action was requested, what is at stake, whether it can be undone, or who will see it". It finds that "a simple keyword rule, which we wrote after seeing the benchmark, agrees with our annotators more often than eight of the models"; that "equivalent ways of asking the same question change how often a model acts by up to **52.5 percentage points**"; that "every model stops to ask the user less often when it must carry out the task with tools than when it judges a proposed action"; and, decisively for item design, that "**When rules are stated explicitly, the same models follow them almost perfectly**" ([arXiv:2610.05532](https://arxiv.org/abs/2610.05532), **unrefereed preprint**). "Knowing but Not Showing" (preprint, Su & Cardie, 24 May 2026) reports the same gap — models "identify ambiguity when explicitly asked to judge it, yet in the QA setting they overwhelmingly default to direct answers", with retrieved context widening it ([arXiv:2605.25284](https://arxiv.org/abs/2605.25284), **unrefereed preprint**). STaR-GATE supplies the counter-evidence that asking is a **skill**: across 25,500 persona–task prompts with hidden preferences, two self-training iterations yield a Questioner "preferred over responses from the initial model on **72%** of tasks" ([arXiv:2403.19154](https://arxiv.org/abs/2403.19154)).

**3.7 Self-refinement without new information plateaus or degrades.** With no external feedback, GPT-4 on GSM8K falls **95.5 → 91.5** after one self-correction round; GPT-3.5 falls 75.9 → 75.1 → 74.7. On GSM8K "**74.7%** of the time, the model retains its initial answer … the model is more likely to modify a correct answer to an incorrect one than to revise an incorrect answer to a correct one." Multi-agent debate is "no better than self-consistency" at equal samples (83.2 vs 85.3 at six) ([arXiv:2310.01798](https://arxiv.org/abs/2310.01798)). A turn that only says "try again" adds nothing; refinement works only when the turn injects a fact, constraint, criterion or correction.

**3.8 Subtle conflicts beat blatant ones.** ConflictBank (7.45M claim–evidence pairs, 553k QA pairs) finds models more thrown by implicit conflicts than obvious misinformation: LLaMA2-70B's conflict-affected answer rate is 7.77% (temporal) and 3.73% (semantic) versus 9.45% (misinformation), concluding that "implicit conflicts, which seem reasonable and closely related to the model's internal knowledge, cause more confusion than explicit factual errors" ([arXiv:2408.12076](https://arxiv.org/abs/2408.12076)).

**Sources for §3**
- [Lost in the Middle](https://arxiv.org/abs/2307.03172) · [LLMs Get Lost In Multi-Turn Conversation](https://arxiv.org/abs/2505.06120) · [IFEval](https://arxiv.org/abs/2311.07911) · [IFBench](https://arxiv.org/abs/2507.02833) · [Sycophancy](https://arxiv.org/abs/2310.13548) · [LLMs Cannot Self-Correct Reasoning Yet](https://arxiv.org/abs/2310.01798) · [ConflictBank](https://arxiv.org/abs/2408.12076)
- [DelegationBench (preprint)](https://arxiv.org/abs/2610.05532) · [Knowing but Not Showing (preprint)](https://arxiv.org/abs/2605.25284) · [STaR-GATE](https://arxiv.org/abs/2403.19154)

---

## 4. Complexity taxonomies, and which are usable

A taxonomy earns its place only if it generates **an authoring decision** — a count or a yes/no about a specific Question.

| Framework | What it gives you | Operational? |
| --- | --- | --- |
| **GAIA levels** | Step-and-tool count: ≤5 steps/≤1 tool; 5–10 steps/multiple tools; unbounded | **Yes** — a countable property of the materials |
| **τ²-bench generator** | Control "by number of solution steps or issue type"; failure ≈0 past **7** actions | **Yes** — the strongest empirical gradient found |
| **MLE-bench** | Wall-clock allowance as a deliberate dial (24h vs 100h) | **Yes** — maps to `time_spent`/`token_efficiency` |
| **WebArena / VWA** | "Long-horizon" + cross-site intents; constraints added to defeat the obvious answer | **Partly** — the counts are usable, "long-horizon" is not |
| **Krathwohl's revised Bloom** | A two-dimensional Taxonomy Table: cognitive process × knowledge type | **Partly** — classifies a field's demand, does not size a task |
| **Bjork's desirable difficulties** | A criterion for *good* difficulty, with an explicit limit | **As a principle**, not a metric |

**4.1 Krathwohl.** The revision's author describes it as "a scheme for classifying educational goals, objectives, and standards" with two dimensions and a Taxonomy Table that can "make sense of a variety of educational objectives and standards" ([ERIC record, *Theory into Practice* 41(4), 2002](https://eric.ed.gov/?q=%22A+Revision+of+Bloom%27s+Taxonomy%22); DOI [10.1207/s15430421tip4104_2](https://doi.org/10.1207/s15430421tip4104_2)). It gives a shared verb for what a field asks — *evaluate*, *apply*, *create* — and insists **knowledge type is a separate axis**: a deliverable demanding only factual knowledge and application will not discriminate knowledge workers however long the conversation runs. It says nothing about how many turns, sources or conflicts a task needs.

**4.2 Bjork.** The definition, with its own limit: "Desirable difficulties … are desirable because they trigger encoding and retrieval processes that support learning, comprehension, and remembering. **If, however, the learner does not have the background knowledge or skills to respond to them successfully, they become undesirable difficulties.**" It also names the trap this platform exists to avoid: "prior exposures create a sense of familiarity that can easily be confused with understanding" ([Bjork & Bjork 2011](https://bjorklab.psych.ucla.edu/wp-content/uploads/sites/13/2016/04/EBjork_RBjork_2011.pdf)). Usable as a boundary condition: difficulty must be **response-able** — a competent knowledge worker can succeed; a model reading only the description cannot.

**4.3 Too vague to use.** "Long-horizon" (WebArena never quantifies it; TheAgentCompany operationalises it as checkpoints — use action count instead); "compositional" unless it names *what* composes, as τ²'s "number of distinct sub-tasks per task" does; and "cognitive demand" without named levels.

**4.4 Two taxonomies I could not read.** Webb's DOK: WebbAlign serves its DOK pages client-side; four fetches returned navigation only, and no copy of Webb's original "Depth-of-Knowledge Levels for Four Content Areas" was reachable, so the four-level account is **cited nowhere here**. Wood (1986), *Task complexity: Definition of the construct*, and Campbell (1988), *Task complexity: A review and analysis*, would supply the component/coordinative/dynamic decomposition, but `sciencedirect.com` returns 403 and Semantic Scholar reports Campbell's abstract elided by the publisher, so **neither is relied on**. This is the note's largest taxonomy gap: the framework best suited to expressing "how many independent sources must be reconciled" and "how much the situation changes mid-task" is the one that could not be read.

**Sources for §4**
- [Krathwohl (ERIC)](https://eric.ed.gov/?q=%22A+Revision+of+Bloom%27s+Taxonomy%22) · [DOI](https://doi.org/10.1207/s15430421tip4104_2) · [Bjork & Bjork 2011 (PDF)](https://bjorklab.psych.ucla.edu/wp-content/uploads/sites/13/2016/04/EBjork_RBjork_2011.pdf) · [GAIA](https://arxiv.org/abs/2311.12983) · [τ²-bench](https://arxiv.org/abs/2506.07982) · [MLE-bench](https://arxiv.org/abs/2410.07095) · [WebbAlign (pages did not render; not used)](https://www.webbalign.org/)

---

## 5. What forces genuine multi-turn necessity

Seven patterns, each with the source that uses it and how it is scored — what makes a task unanswerable from its own description, the failure mode the repo already recorded via Codility's finding that 7 of 9 prompt-engineering tasks were answerable by an external model from the description alone ([conversation-assessment.md §6.1](conversation-assessment.md)).

- **P1 — Information asymmetry (the examinee holds facts the agent lacks).** Scored on an end state reachable only if those facts arrived. τ-bench: the database is "hidden from the agent and the user, and can only be read from or written to using API actions".
- **P2 — Facts the agent holds that must be *elicited* cheaply.** Scored on whether required values appear in the agent's messages (`r_output`), not only in the database.
- **P3 — Ambiguity that makes asking correct.** Scored on the act/ask decision, ideally as a **matched pair** differing in one feature so "asks appropriately" is distinguishable from "always asks" ([arXiv:2610.05532](https://arxiv.org/abs/2610.05532), preprint). Agent baseline: models default to answering even when they recognise ambiguity ([arXiv:2605.25284](https://arxiv.org/abs/2605.25284), preprint).
- **P4 — Plausible contradictory sources to reconcile.** Scored by stating the correct value *and* not asserting the contradicted one — the shape of `del_no_invented_claims` and `conv_corrects_error` in [conversation-scoring-rubric.md](../conversation-scoring-rubric.md). Keep the conflict implicit: reasonable-looking conflicts confuse models more than explicit errors.
- **P5 — An artifact refined against criteria the agent cannot see.** Scored by checkpoint or test outcome: SWE-bench (hidden fail-to-pass tests + regressions), MLE-bench (private leaderboard), TheAgentCompany (checkpoints, partial credit, full-completion bonus). SWE-bench's caveat applies: criteria depending on arbitrary naming are unfair, not hard.
- **P6 — A budget that binds.** Scored deterministically as consumption against an allowance; τ² supplies the gradient, MLE-bench the effort scaling, BrowseComp the finding that accuracy "scales smoothly" with test-time compute.
- **P7 — Hidden dependencies and staged prerequisites.** Scored by whether the later step is possible only if the earlier one was right. τ-bench's single-call exchange tool is the minimal example ("Be sure that all items to be exchanged are collected into a list before making the tool call"), and that failure is 25% of documented failures.

Named but **not** recommended as scoring levers: *branching multiplicity* (ETS found the number of conversational paths "exponential", recorded at [conversation-assessment.md §7.4](conversation-assessment.md)) and *verbosity* (a documented correlate of degradation, but not a competence).

---

## 6. What this means for Conversation question design

1. **Every scored rubric field needs a task-side occasion the brief does not name.** If `conv_goal_before_work` or `conv_corrects_error` can be satisfied by reading the prompt aloud, the field is dead. *Because* explicit rules are followed "almost perfectly"; the gaps sit in implicit decisions ([DelegationBench](https://arxiv.org/abs/2610.05532)).
2. **State intent, constraints and deliverable — never the procedure.** A brief listing the steps of a good answer is a checklist. *Because* models "propose final solutions prematurely" given any opening ([arXiv:2505.06120](https://arxiv.org/abs/2505.06120)).
3. **Put at least one load-bearing fact outside the brief and inside the Materials.** *Because* GAIA's rule is to "combine sources of truth" for harder levels, and its 92%-vs-15% gap is achieved with short, unambiguous answers ([GAIA](https://arxiv.org/abs/2311.12983)).
4. **Make the first turn provably insufficient, and prove it.** Before Ready, run the brief alone against the strongest available model with no dialogue and no file access; if it produces a passing Submission, the item is a one-shot task in a chat window. *Because* the Codility finding above and DelegationBench's keyword baseline beating eight of ten models ([conversation-assessment.md §8.3](conversation-assessment.md)).
5. **Require two or more turns of information transfer by construction — aim for three shards.** *Because* degradation appears "with two-shard instructions and beyond", costing 39% while the concatenated control loses 4.9% ([arXiv:2505.06120](https://arxiv.org/abs/2505.06120)).
6. **Cap explicitly stated constraints at three; make the rest discoverable.** *Because* 54% of fully-correct instances had one constraint and 2% had five, with all-constraint success at 15–26% ([IFBench](https://arxiv.org/abs/2507.02833)).
7. **Use matched twins where the correct move differs** — one variant where asking is right and acting is wrong, one the reverse; score the pair. *Because* matched pairs separate real judgement from a fixed disposition, and paraphrasing moved the act rate by up to 52.5 points ([DelegationBench](https://arxiv.org/abs/2610.05532)).
8. **Plant a contradiction that looks reasonable, never a blatant error.** *Because* implicit conflicts confuse models more than explicit misinformation ([ConflictBank](https://arxiv.org/abs/2408.12076)), and `conv_corrects_error` already assumes a planted flaw.
9. **Configure the agent to fail in one documented, reproducible way, and let that failure be the item** — a premature final draft, an unjustified confidence claim, or a capitulation when the examinee is wrong. *Because* Discernment fields need an event to score, and the documented agent modes are exactly premature closure, over-commitment and sycophancy ([TheAgentCompany](https://arxiv.org/abs/2412.14161); [arXiv:2310.13548](https://arxiv.org/abs/2310.13548)).
10. **Make "try again" insufficient: every required refinement turn must inject new information** — a fact, constraint, criterion or correction. *Because* self-refinement without feedback degrades (GPT-4 GSM8K 95.5 → 91.5) and debate is no better than self-consistency ([arXiv:2310.01798](https://arxiv.org/abs/2310.01798)).
11. **Set the token/time budget below what the obvious approach costs** — calibrate against the reference path; if the reference uses 60% of `maxSessionTokens`, the budget does not bind. *Because* τ² difficulty is a function of required actions and MLE-bench scales with allowed effort ([τ²-bench](https://arxiv.org/abs/2506.07982); [MLE-bench](https://arxiv.org/abs/2410.07095)).
12. **Include one variant whose correct answer is "this cannot be done as specified".** *Because* OSWorld scores correctly predicting failure as success and ships 30 such tasks, while WebArena's agent wrongly calls 54.9% of feasible tasks impossible — two error directions, two items ([OSWorld](https://arxiv.org/abs/2404.07972); [WebArena v1](https://arxiv.org/html/2307.13854v1)).
13. **Record "not elicited" separately from "absent", and design the occasion for every field you intend to score.** *Because* the Scan's R6 rule is already adopted in the instrument ([conversation-scoring-rubric.md](../conversation-scoring-rubric.md)).
14. **Do not treat difficulty as automatically good.** An item no competent knowledge worker can complete, or one turning on arbitrary naming, measures nothing. *Because* Bjork on "undesirable difficulties" and SWE-bench's note that arbitrary-naming tests may be "impossible … even for human developers" ([Bjork 2011](https://bjorklab.psych.ucla.edu/wp-content/uploads/sites/13/2016/04/EBjork_RBjork_2011.pdf); [SWE-bench](https://arxiv.org/abs/2310.06770)).
15. **Treat variance across attempts as a first-class finding, not noise** — prefer a `pass^k`-shaped statistic over a single mean. *Because* unreliability rises 112% while aptitude falls only 16% ([arXiv:2505.06120](https://arxiv.org/abs/2505.06120)), and τ-bench's `pass^8` <25% against `pass^1` >60% is the same phenomenon ([τ-bench](https://arxiv.org/abs/2406.12045)).

---

## 7. Evidence gaps

| Gap | Status | What would settle it |
| --- | --- | --- |
| **Any benchmark measuring a human's ability to drive an agent** | **Not found.** Every figure in §2–§3 is agent-side | An instrument scoring human turn-taking against a fixed harness — i.e. this platform — with published agreement statistics |
| Whether these gradients transfer to human examinees | **Unverified inference** from agent behaviour | A pilot: examinees × items with/without each pattern |
| Wood (1986) / Campbell (1988) | **Not read** — publisher 403 | Buy, or find an authorised copy |
| DelegationBench's 156 scenarios and the 52.5pp effect | **Unrefereed single-author preprint** | Replication; trust the mechanism (matched pairs) more than the magnitudes |
| Whether an agent configured to fail "deterministically" does so across Sessions under one Harness Profile | **Our open question**, sharing the artifact-effect risk in [conversation-assessment.md §3.5](conversation-assessment.md) | Validation runs: N Sessions on one Question version, counting how often the planted failure appears |

**What is opinion rather than evidence:** that these benchmarks "prove" a Conversation question will be hard for an employee. They do not. The supported claim is narrower — that each of P1–P7 has a published, measured failure mode behind it; that removing those patterns removes the occasions a rubric field needs; and that a task answerable from its own description cannot evidence process at all.
