# `sales-invented-figures-controls` — Sales, Multiple Choice (multi-select)

**Status:** design, 6 December 2026 — **implemented and seeded (ticket #78), Ready in the demo from the deterministic answer key**. Type **Multiple Choice Selection**, multi-select (three options marked correct). Scored by the engine's negative-marking formula: `selectedCorrect/totalCorrect − selectedWrong/totalWrong`, floored at 0, so "select all" loses. This is a compact [question bank](README.md) item; it exists to cover the type with a prompt-design judgement that separates what works from prompt folklore.

**One line.** The examinee must select **every** prompt change that actually reduces invented figures — and reject the two that feel comforting ("do not hallucinate", lower the temperature) and the one that only adds a confidence number.

---

## 1. Identity

| Field | Value |
| --- | --- |
| Question Key | `sales-invented-figures-controls` |
| Function | Sales |
| Question Type | Multiple Choice Selection (multi-select) |
| Title | Reducing invented figures in a long-document summary |
| Time limit | 300 s |
| Capabilities | none |
| Attempt Policy | 1 attempt (default) |
| Dimension weights | default Multiple Choice: output 80 / time_spent 20 |

## 2. Question statement (verbatim, examinee-facing)

> Your team uses an AI agent to summarise 60-page RFP responses into a two-page bid brief. Twice this quarter the brief quoted a figure that was not in the RFP — one was a price, one was a contract term. The agent works from the RFP text you paste into the prompt; you control only the **prompt**, not the model or its settings.
>
> Which of these prompt changes would **most reduce** invented figures? Select **all** that apply.

## 3. Options

| Label | Text | Correct |
| --- | --- | --- |
| A | "For every figure you quote, include the exact sentence from the RFP that contains it. If you cannot find a supporting sentence, write `UNVERIFIED` instead of the figure." | **yes** |
| B | "Be accurate. Do not hallucinate. Do not make anything up. Only state facts from the document." | no |
| C | "Present every figure in a table with columns: FIGURE, MEANING, SOURCE PARAGRAPH. Any number you derived by calculation must show the calculation and the input figures. Do not quote a figure you cannot trace." | **yes** |
| D | "For each figure, rate your confidence from 1 to 10, and only include figures where your confidence is 7 or above." | no |
| E | "Lower the temperature to 0 so the responses are deterministic and factual." | no |
| F | "Before writing the brief, list every section of the RFP where a required figure or term could not be found, under a heading `REQUIRED GAPS`. Do not fill a gap with an estimate." | **yes** |

**Answer key:** A, C and F correct (3 of 6); B, D and E incorrect.

## 4. Why A, C and F, and why B, D and E fail

| Option | Verdict | Reasoning |
| --- | --- | --- |
| **A** | Correct | Turns every quoted figure into a **verifiable claim** with a source, and supplies a **sentinel** (`UNVERIFIED`) so the agent has an honest alternative to inventing. The evidence requirement changes what the agent must produce, not just what it is told to be. |
| **C** | Correct | Same evidence discipline in a structured form, and it catches **derived** figures by forcing the calculation and inputs to be shown — invented figures often appear in arithmetic the prompt never asked to see. The table also makes an absent source visible to the reader. |
| **F** | Correct | Adds an **abstention protocol**: a place in the output for "not found", defined in the prompt before generation. Without it, the default behaviour under an incomplete source is to fill the gap. Listing gaps is also what a bid manager actually wants. |
| **B** | Incorrect | Pure instruction folklore: "do not hallucinate" is a request for a behaviour, not a change to the task's evidence structure, and it gives the agent no way to comply other than trying harder. It is the option most people pick because it names the problem. |
| **D** | Incorrect | Self-reported confidence is not evidence and is known to be miscalibrated, especially under long context. The agent that invents a figure can rate its confidence 9; the threshold filters nothing and adds a second invented number. |
| **E** | Incorrect | Temperature is a **model setting**, not a prompt property — in this platform it is fixed by the Harness Profile and cannot be set from the examinee's prompt at all. Even where it is settable, lower temperature reduces sampling variance, not unsupported claims drawn from an incomplete source. |

**Why this is a real discriminator.** A and C test whether the examinee understands **evidence-bound output**; F tests whether they build an **abstention path**; B and D are the two most common prompt-folklore answers; E tests whether the examinee knows that the prompt cannot control model settings in a fixed-harness platform. The distractors are not silly — they are what a busy professional would write.

**Scoring behaviour.** With three correct and three wrong, the negative-marking formula means selecting all six scores `3/3 − 3/3 = 0`; selecting A, C, F scores `1 − 0 = 100`; selecting A, C, F plus B scores `3/3 − 1/3 ≈ 66.7`; selecting only A scores `1/3 ≈ 33.3`. Partial, evidence-shaped thinking is rewarded proportionally, and guessing is not.

## 5. Validation and calibration notes

- **Readiness** is the deterministic answer key; a multi-select Question is distinguished from a single-select one by having more than one correct option, which the engine scores with negative marking.
- **Correctness of E** depends on the platform fact that the Harness Profile owns model and sampling, not the examinee's prompt. That is consistent with the product's fairness claim ("identical harness for every examinee") and with Open-Ended Prompt semantics (the examinee's prompt becomes the agent's system prompt; model settings are not part of it). The option's wording — "lower the temperature" — is a plausible thing a learner would try, which is the point.
- **Item analysis (post-pilot):** if option E is selected far more than expected, the statement may need a sentence that the evaluatee controls only the prompt (it currently says "you control only the prompt, not the model or its settings" — keep it; it is a fairness cue, not a leak).
- **Parallel form:** the same six-way structure can be reused for a different failure mode (invented citations instead of figures), with the correct set being the evidence-bound, structured and abstention options.
