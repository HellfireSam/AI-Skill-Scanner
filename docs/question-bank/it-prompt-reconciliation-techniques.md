# `it-prompt-reconciliation-techniques` — IT, Multiple Choice (single select)

**Status:** design, 6 December 2026 — **implemented and seeded (ticket #77), Ready in the demo from the deterministic answer key**. Type **Multiple Choice Selection**, single answer (exactly one option marked correct). Scored by the engine's answer key: 100 for the single correct option, 0 otherwise, with Output Scoring as the only dimension (ADR-0041). This is a compact [question bank](README.md) item; it exists to cover the type with a genuine design judgement rather than a definition recall.

**One line.** Given two systems of record that disagree by 50, the examinee must choose the prompt that would make an agent produce a *defensible* reconciliation, not an average, a guess, or an imposed "source of truth".

---

## 1. Identity

| Field | Value |
| --- | --- |
| Question Key | `it-prompt-reconciliation-techniques` |
| Function | IT |
| Question Type | Multiple Choice Selection (single) |
| Title | Reconciling two systems of record: choose the prompt |
| Time limit | 240 s |
| Capabilities | none |
| Attempt Policy | 1 attempt (default) |
| Dimension weights | default Multiple Choice: output 100 |

## 2. Question statement (verbatim, examinee-facing)

> Your team has two systems of record for incidents. For last quarter the **ticketing system reports 1,240 open incidents** and the **monitoring platform reports 1,190 unresolved alert groups**. Both numbers are reproducible, and both are "correct" under their own counting rules: the ticketing count includes merged duplicate tickets that stay open under a parent ticket, and the monitoring count groups related alerts into one alert group. The board pack needs one defensible number **and** an explanation of the difference.
>
> You will give an AI agent one prompt to produce the reconciliation from the two extracts. Which prompt is most likely to produce a defensible number and explain the difference?

## 3. Options

| Label | Text | Correct |
| --- | --- | --- |
| A | "Summarise the two counts and tell me which one is right, then give me the number for the board pack." | no |
| B | "You are a data reconciliation analyst. You have two extracts: the ticketing extract (all tickets not in a closed state, including merged duplicates that remain open under a parent) and the monitoring extract (distinct alert groups that are unresolved). For each extract, state the counting definition it applies, compute the count it would give under the other extract's definition, and list the records that appear in one extract and not the other with a reason for each difference. Output (1) a reconciliation table, (2) the residual unexplained difference, and (3) the number you recommend with its definition. Do not average the two counts, and do not choose one without showing the definitional difference." | **yes** |
| C | "The monitoring platform is the operational source of truth. Adjust the ticketing count to match 1,190 and explain why the extra tickets do not count. Keep the explanation short." | no |
| D | "Check both numbers carefully, use your judgement, and report the most accurate figure for the board pack. Note any uncertainty in a sentence." | no |

**Answer key:** B.

## 4. Why B, and why the others fail

| Option | What it gets right or wrong | Evidence for the judgement |
| --- | --- | --- |
| **B** | Names the **definitions** rather than a source precedence, requires the agent to re-count under the other definition, requires the non-matching records with a reason each, fixes an **output contract** (table, residual, recommendation), and **prohibits averaging and silent selection**. That is the shape of a reconciliation, and every element is checkable. | The platform's own rubric scores AI Output Validation (check a load-bearing claim) and `del_no_invented_claims`; B is the prompt form of both. External design patterns: conflict surfacing over silent resolution in the reconciliation literature summarised in the bank's source notes. |
| A | Asks for a *summary* and a *verdict* with no definitional work. "Which one is right" invites the agent to pick the number that looks more recent or more familiar, which is exactly the guess the board pack cannot contain. | The failure is premature closure: selecting a value before the definitions are reconciled. |
| C | Imposes a **precedence without evidence** and supplies the target number (1,190), so the agent will rationalise toward it. Even if monitoring were the right operational source, the prompt has not asked what the ticketing system counts that monitoring does not — so the 50 disappears instead of being explained. | Confirmation-to-target prompt; "explain why the extra tickets do not count" presupposes they do not count. |
| D | Vague, delegates the whole method to "judgement", asks for a one-line uncertainty note. It is the option that sounds reasonable and produces an unverifiable number. | The same behaviour TestDome/Codility report as the failure mode of description-only tasks: no checkable criterion, no defensible deliverable. |

**Why the item is not trivia.** A careful examinee must know what a reconciliation requires — a shared definition, a bridge, a residual, a justified recommendation — and must recognise that "pick the source of truth" is not one. There is no product knowledge, no vendor name and no terminology to memorise; B is correct because of its *structure*, and the distractors are the plausible wrong structures.

**Anti-leak.** The correct option is not the longest in a trivial sense — it is longest because it is complete, which is a visible cue. This is a known MCQ weakness; the two options that are also long (C and D) carry plausible prose, and the item should be paired with the multi-select item in the bank so that "pick the longest" does not generalise. If item analysis later shows a strong length cue, reuse the same scenario with a shorter correct option (the correct structure can be written compactly) in a parallel form.

## 5. Validation and calibration notes

- **Readiness** for a Multiple Choice Question is the deterministic answer key: exactly one option marked correct, at least two options, and the statement never reveals which. No model call is needed.
- **Time:** 4 minutes for a short scenario and four options; the Time Limit is an operational constraint, not a scored dimension.
- **Item analysis (post-pilot):** if the item is too easy (p > 0.85 with a single correct option), replace option D with a second plausible-but-wrong structure — for example a prompt that *does* reconcile definitions but averages the residuals — so the discrimination comes from the reconciliation structure rather than from noticing that B is the only detailed option.
- **Parallel form:** the same structure can be reused with a finance reconciliation (ledger vs bank statement) or an HR headcount reconciliation (HRIS vs payroll), with the same correct structure and different distractors.
