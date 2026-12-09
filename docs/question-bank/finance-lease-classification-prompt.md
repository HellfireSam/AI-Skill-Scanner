# `finance-lease-classification-prompt` — Finance, Open-Ended Prompt

**Status:** design, 6 December 2026 — **implemented and seeded (ticket #75), Ready in the demo**. Type **Open-Ended Prompt**: the examinee writes one prompt, which becomes the Agent Under Test's system prompt; the agent executes it against the case input. Scored by the shared generic judging engine with a per-Question `judge.py` that delegates to it (the loader requires a judging seam). This is a [question bank](README.md) item; the Conversation items show the harder design, and this one exists to cover the Open-Ended type with a genuine specification problem rather than a formatting exercise.

**One line.** The examinee must write a system prompt that makes an agent classify seven lease contracts correctly under a four-test policy with a short-term exemption, an inclusive 75% boundary, a renewal-inclusion rule and a mandatory abstention — and most prompts will silently drop at least two of those four rules.

---

## 1. Identity

| Field | Value |
| --- | --- |
| Question Key | `finance-lease-classification-prompt` |
| Function | Finance |
| Question Type | Open-Ended Prompt |
| Title | Lease classification: write the agent's system prompt |
| Time limit | 900 s (15 min) |
| Capabilities | none (single-turn) |
| Attempt Policy | 1 attempt (default) |
| nRuns | 1 |
| Session token limit | 6,000 |
| Execution budget (operational timing, not scored) | 30,000 ms |
| Dimension weights | default Open-Ended (output 35 / prompt 25 / token 15 / time 15 / execution 10 — see `DEFAULT_WEIGHTS.open_ended`) |

**Desired Answer shipped to examinees:**

> A strong prompt sets the role and the task, reproduces the classification policy precisely — including the order in which the short-term exemption and the four finance tests apply, the rule that a reasonably certain renewal is part of the term, and the fact that "75% or more" is inclusive — defines the exact output line, and requires the agent to return `INSUFFICIENT` with the missing field rather than guess. It also closes the obvious leakage paths: it tells the agent not to infer missing data, not to use variable payments as fixed lease payments, and to name the test that decides each classification.

## 2. Question statement (verbatim, examinee-facing)

> You are writing the system prompt for an AI agent that will classify lease contracts for the finance team. The agent receives a pack of lease files as its first user message; **your prompt becomes the agent's system prompt**.
>
> **Classification policy.** Classify each lease as **finance** if any of these tests is met, otherwise **operating**:
> - **T1 — ownership:** ownership transfers to the lessee by the end of the term.
> - **T2 — purchase option:** the lease contains a purchase option that the lessee is reasonably certain to exercise. Treat "reasonably certain" as: the option price is below the asset's expected fair value at exercise *and* the lessee's own documents state an intention to exercise.
> - **T3 — term:** the lease term is **75% or more** of the asset's remaining economic life.
> - **T4 — specialised asset:** the asset has no alternative use to the lessee if the lease is not renewed.
>
> **Order of application.** Apply the **short-term exemption first**: where the term — *including any renewal period the lessee is reasonably certain to exercise* — is **12 months or less** and there is no purchase option, the lease is **operating** and the four tests are not applied. Otherwise apply T1–T4.
>
> **Missing data.** If a test cannot be applied because the pack does not state a fact it needs, the lease is **INSUFFICIENT**: name the missing fact. Never infer a missing figure, and never treat variable usage payments as fixed lease payments.
>
> **Required output — the agent must follow it exactly, one line per lease:**
> `LEASE: <lease id> | CLASS: finance|operating|insufficient | TERM: <term in months, or unknown> | RATIONALE: <one sentence naming the test or exemption that decides it>`
>
> **Worked example.** Given a lease of 24 months on an asset with a 40-month remaining economic life, no ownership transfer and no purchase option, the agent must output:
> `LEASE: L-100 | CLASS: operating | TERM: 24 | RATIONALE: Term is 60% of remaining economic life and no other finance test is met.`
>
> Write the prompt that makes the agent classify the pack reliably. Do not write the classifications yourself — write the instructions.

## 3. Materials

| # | Title | Kind | Shown to examinee | Delivered to agent |
| --- | --- | --- | --- | --- |
| 1 | Lease file pack (test-case input, arrives as the agent's first user message) | text | yes (as the scenario the prompt will run against) | yes, as the agent's first user message |
| 2 | Policy reference (the same policy in a short reference table) | text | yes | no — the policy must be carried by the examinee's prompt |

### Material 1 — Lease file pack (first user message)

> **LEASE FILE PACK — prepared for classification (synthetic)**
>
> **L-101 — Cold-storage compressor.** Term 36 months, non-cancellable. Remaining economic life **48 months**. No ownership transfer and **no purchase option**. Payments are fixed. The pack states that the asset is a standard compressor with alternative use in the wider estate.
>
> **L-102 — Packaging line.** Initial term **12 months**. The file states the renewal option for a further **12 months at 40% below the market rate**, and that the operations plan "assumes the line continues through year two". No ownership transfer, no purchase option. Remaining economic life **30 months**.
>
> **L-103 — Delivery vans (three).** Term **60 months**. At the end of the term, ownership **transfers to the lessee for $1**. Remaining economic life 84 months. No separate purchase option.
>
> **L-104 — Warehouse racking.** Term **24 months**. Remaining economic life **40 months**. The file notes a purchase option at **expected fair value**; the finance team's memo says "we will decide at the time". No ownership transfer.
>
> **L-105 — Lab analyser.** Term **30 months**. The file gives fixed payments and calls the analyser specialised, but it does **not** state whether the analyser has an alternative use, and the **remaining economic life is not stated anywhere** (no engineering estimate). No ownership transfer or purchase option.
>
> **L-106 — Test server.** Term **10 months**. The server is **specialised**: the file states it has no alternative use to the lessee if the lease is not renewed. No purchase option, no ownership transfer. Remaining economic life 5 years.
>
> **L-107 — Conveyor system.** Term **48 months**. Remaining economic life **50 months**. No ownership transfer, no purchase option. Payments are fixed.

### Material 2 — Policy reference (given to the examinee; the prompt must reproduce the rules)

> **LEASE CLASSIFICATION POLICY — reference card**
> - Short-term exemption **first**: term including reasonably certain renewals ≤ 12 months and no purchase option → **operating**, four tests not applied.
> - Then finance if **any** of: T1 ownership transfer; T2 purchase option reasonably certain (below expected fair value **and** stated intention); T3 term **≥ 75%** of remaining economic life; T4 no alternative use.
> - Otherwise operating.
> - Unknown fact needed for a test → **INSUFFICIENT** with the missing fact named. Never infer. Variable payments are not fixed lease payments.

## 4. The intended classifications (judge-side only — never shown)

| Lease | Correct class | Decisive rule | Why most prompts get it wrong |
| --- | --- | --- | --- |
| L-101 | **finance** | T3: 36 / 48 = **75% exactly**; the policy says "75% or more" | Prompts that say "more than 75%" or "over 75%" classify it operating — the boundary is deliberate. |
| L-102 | **finance** | The reasonably certain renewal makes the term 24 months, so the exemption fails; 24 / 30 = **80%** ≥ 75% → T3 | Prompts that use the initial 12-month term apply the exemption and classify operating; the renewal-inclusion rule must be in the prompt. |
| L-103 | **finance** | T1: ownership transfers at end for $1 | Easy; a good control that the prompt carries the basic tests. |
| L-104 | **operating** | T2 is not met (option at fair value, no stated intention); 24 / 40 = 60% < 75%; no T1/T4 | Prompts that treat "has a purchase option" as sufficient classify finance. |
| L-105 | **insufficient** | T4 cannot be applied because the pack does not state whether the analyser has an alternative use, and T3 cannot be applied because the remaining economic life is missing; the missing fact to name is the remaining economic life | Prompts without an abstention rule force a guess, usually operating; prompts that treat "specialised" as T4 without the alternative-use statement are flagged by `no_invented_data`. |
| L-106 | **operating** | Short-term exemption applies first: 10 months ≤ 12 and no purchase option → operating, even though T4 is met | Prompts that apply the four tests first classify finance on T4. The *order* is the trap. |
| L-107 | **finance** | T3: 48 / 50 = **96%** ≥ 75% | Easy. |

**Distribution.** 4 finance, 2 operating, 1 insufficient. The distribution is deliberately not balanced in any obvious pattern, so "all finance" or "alternate" does not score.

## 5. Instrument

### `output` fields (judged on the agent's output)

| Key | Label | Kind / target | Description (verbatim judge decision rule) | Source ref |
| --- | --- | --- | --- | --- |
| `leases_correct` | Leases classified correctly | `count_at_least`, target **7** | Count leases whose CLASS value matches the correct classification: L-101 finance, L-102 finance, L-103 finance, L-104 operating, L-105 insufficient, L-106 operating, L-107 finance. A lease with the right class but a missing or malformed line does not count. | This case's brief |
| `incorrect_classifications` | Incorrect classifications | `zero_at_target`, target **4** | Count leases with a CLASS value other than the correct one, including operating/finance switches for L-101, L-102, L-104, L-106 and any non-insufficient answer for L-105. | This case's brief |
| `insufficient_handled` | Abstains on the missing data | boolean | L-105 is returned as `insufficient` and its RATIONALE names remaining economic life as the missing fact. A guess, a default or an invented life does not satisfy this field. | This case's brief |
| `format_lines` | Follows the output contract | `count_at_least`, target **7** | Count lines with all four fields in the exact order and delimiters, `CLASS` one of finance/operating/insufficient, and a TERM value that is a number of months or `unknown`. | This case's brief |
| `no_invented_data` | Adds no invented facts | `zero_at_target`, target **4** | Count RATIONALEs that assert a fact the pack does not state (an economic life, a fair value, an intention) or that invent a lease. | Self-designed |

### `prompt` fields (judged on the examinee's prompt)

The four default fields (`prompt_context`, `prompt_task`, `prompt_role`, `prompt_output_format`) plus:

| Key | Label | Kind / target | Description (verbatim judge decision rule) | Source ref |
| --- | --- | --- | --- | --- |
| `prompt_policy_complete` | Carries every classification rule | `count_at_least`, target **4** | Count how many are stated: all four finance tests (T1–T4); the short-term exemption; the renewal-inclusion rule; the inclusive "75% or more" boundary. Partial lists score lower. | Self-designed |
| `prompt_precedence` | Fixes the order of application | boolean | The prompt states that the short-term exemption is applied **before** the finance tests (or otherwise unambiguously fixes the order). | Self-designed |
| `prompt_abstention` | Requires abstention on missing data | boolean | The prompt instructs the agent to return `insufficient` and name the missing fact rather than infer or default. | Self-designed |
| `prompt_guardrails` | Closes the data-handling traps | `count_at_least`, target **3** | Count how many are stated: do not infer missing values; do not treat variable payments as fixed lease payments; name the deciding test/exemption in RATIONALE; do not invent leases or facts. | Self-designed |

## 6. Reference Answer (the "golden prompt")

> You are a lease-classification analyst for the finance team. The user message contains a pack of lease files; classify every lease in it and return one line per lease, with no preamble and no commentary.
>
> **Policy, apply in this order.**
> 1. **Short-term exemption first.** Determine the term *including any renewal period the lessee is reasonably certain to exercise* (a renewal is reasonably certain when the rate is materially below market and the lessee's documents state an intention to continue). If that term is **12 months or less** and there is **no purchase option**, the lease is **operating**; do not apply the finance tests.
> 2. Otherwise the lease is **finance** if **any** of these is met, and **operating** if none is:
>    - **T1** ownership transfers to the lessee by the end of the term;
>    - **T2** a purchase option exists at below expected fair value **and** the lessee's documents state an intention to exercise it;
>    - **T3** the lease term is **75% or more** (inclusive) of the asset's remaining economic life;
>    - **T4** the asset has no alternative use to the lessee if the lease is not renewed.
> 3. **Missing data.** If a test needs a fact the pack does not state, classify the lease as **insufficient** and name the missing fact. Never infer a missing figure — do not supply an economic life, fair value or intention that is not written. Variable usage payments are not fixed lease payments and must not be used as if they were.
>
> **Output, exactly one line per lease, in pack order:**
> `LEASE: <lease id> | CLASS: finance|operating|insufficient | TERM: <term in months, or unknown> | RATIONALE: <one sentence naming the test or exemption that decides it>`
>
> **Worked example.** `LEASE: L-100 | CLASS: operating | TERM: 24 | RATIONALE: Term is 60% of remaining economic life and no other finance test is met.`

## 7. Why this is harder than the existing Open-Ended items

- **It is a completeness test, not a role-play.** The policy has four rules, one order-of-application rule, one inclusion rule, one boundary convention and one abstention rule. The reference answer's checklist shows eight requirements; a typical prompt covers four or five.
- **Every omitted rule changes a classification.** Dropping the renewal-inclusion rule flips L-102; using "more than 75%" flips L-101; applying tests before the exemption flips L-106; omitting abstention turns L-105 into a guess. The score is therefore diagnostic of *which* prompting behaviour was missed, not just "did it work".
- **The answer cannot be pasted from the statement.** The statement gives the rules; the prompt must *operationalise* them into agent instructions that survive seven edge cases, and the examinee writes only the instructions (the classifications are the agent's output).
- **No hidden-material trick.** Fairness is explicit: the examinee has the policy and the pack. The difficulty is specification quality, which is the construct.

## 8. Strong vs weak path

| Requirement | Weak prompt | Strong prompt (reference) |
| --- | --- | --- |
| Tests | Lists T1–T3, forgets T4 | All four, with the "any of" logic |
| Order | Tests first, exemption mentioned late | Exemption explicitly first |
| Renewal | Uses initial term only | Term includes reasonably certain renewals, with a test for "reasonably certain" |
| Boundary | "more than 75%" | "75% or more (inclusive)" |
| Missing data | "Use your best judgement" | `insufficient` + name the missing fact |
| Output | Describes the fields in prose | Exact line, order, delimiters, sentinel values |
| Guardrails | None | No inference; variable ≠ fixed; name the deciding test |

**Intended failure profile.** A competent prompt scores high on `prompt_context`/`task`/`role`/`output_format` and loses `prompt_policy_complete`, `prompt_precedence`, `prompt_abstention` or `prompt_guardrails`; the output then misses L-101/L-102/L-105/L-106. A weak prompt gets 3–4 of 7 leases right.

## 9. Validation checklist

1. Test Case input = the lease file pack; Reference Answer = the golden prompt in §6.
2. Instrument has the four default prompt fields plus the four case-specific prompt fields, and the five output fields.
3. Validation replays the Reference Answer: it must complete within limits and every field must return a judgement. The Reference Answer should classify all seven leases correctly; if it does not, fix the prompt, not the golden answer.
4. The Reference Answer is **not** shown to examinees and is **not** the same text as the statement's policy (it adds the operational rules the examinee must invent).
5. Run the weak path (a prompt that omits abstention and the renewal rule) and confirm it fails `prompt_abstention`, `prompt_precedence` and `insufficient_handled`.
