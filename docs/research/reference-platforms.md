# Reference platforms: prompt-engineering assessment

**Status:** research note from before the multi-turn direction change, kept as context for question design. It records the then-current two-type market split; the platform now has three Question Types and developer material split into Harness Profile and Judging Pipeline (see [architecture-session-engine.md](../architecture-session-engine.md), ADR-0011 and ADR-0013). Where this note says "Pipeline", read Harness Profile for execution and Judging Pipeline for scoring.

Research note for the Prompting Fluency Evaluation Platform (question design, exam UX, admin UX). Sources are the vendors' own product/support pages, fetched for this note. Pages that were JS-only or Cloudflare-blocked are flagged; their text was recovered through a reader proxy.

## Adaface — "Prompt Engineering Online Test"

**Formats.** 10 MCQs, ~25 min total, difficulty "Moderate", sold only as a custom test. Each question carries a difficulty badge (Easy/Medium) and a per-question budget in the table ("2 mins"). Options run A–F (4–6 choices), single-select, phrased as "which prompt structure would most effectively…". Each item is tagged with fine-grained topics ("JSON structure", "Prompt crafting", "Data types") plus the skill "Prompt Engineering".

**Example questions (public, verbatim).**
- *Easy — JSON Prompt Design:* "You are asked to create a prompt for a language model that outputs JSON data for a company's employee database. The JSON must include an employee's ID, name, age, and whether they are currently active." Given an example JSON block: "Which prompt structure would most effectively guide the language model to generate the correct JSON format?" Options differ only in whether types are specified ("ID should be a string" vs "ID is a number").
- *Medium — Temperature Settings:* a system prompt + main prompt yielding three character descriptions of differing verbosity, then "Which temperature setting was most likely used for each output?" with paired answers such as "A) Output A (T=0.1), Output B (T=1.0), Output C (T=0.5)".

**Evaluation.** Auto-scored MCQ only; no rubric or LLM judgement is public. Emphasis is on item quality: questions are "non-googleable", crawlers check for leaks, and leaked items are replaced.

**UX.** No editor, no run, no preview — a "Solve" button opens the candidate view of the item.

**Dashboard.** Help centre: the scorecard carries a spider/radar graph per skill category, comparing the candidate to the *company average* and the *industry average*.

**Pricing.** $500–$20,000/yr credit packs, 1 credit per candidate invite, 5 credits per ready-to-use test, 10 per custom test.

- https://www.adaface.com/assessment-test/prompt-engineering-test
- https://www.adaface.com/questions/prompt-engineering
- https://help.adaface.com/en/articles/10505845-benchmarks
- https://www.adaface.com/pricing/

## TestDome — "Prompt Engineering Test"

**Formats.** Work-sample questions in which the candidate *writes a prompt*, which is then executed and checked. Public examples are Easy, 7 min and 15 min. Admin-creatable types: Multiple Choice, Multiple Correct Answers, Text Answer, Live Coding, Fill the Blanks, File Upload, Number Picker, AI Validated Text, Recording.

**Example questions (public, verbatim).**
- *Resume Extraction (7 min):* "An HR team uses LLMs to extract data from resumes… Write a prompt for an LLM to extract the following from resumes using the output format provided in the example below: Full name - if it's not present, it should be just N/A. Years of experience - if it's not present, it should be -1. Skills - it should be None if not present." Then: "Your prompt will be passed as the system prompt to the LLM, while the resume will be passed as the first user message", followed by a concrete input resume and the expected `Full name: … / Years of experience: … / Skills: …` block.
- *Car Rental Chatbot (15 min):* categorise customer email intent "as shown in the image below" (a flowchart encoding precedence rules), expected output `Category: Pricing query`, with one worked example.

**Materials.** An input document, one worked input→output example, and an explicit execution contract ("your prompt is the system prompt, the data is the first user message"). TestDome's design note says a description that spells out every requirement can be pasted back as the answer, so question text deliberately uses images/diagrams/video and leaves the wording to the candidate.

**Evaluation.** Per-question validator: candidate prompt + question-specific test data → GPT-4o, then the output is checked against requirements. Because of LLM non-determinism the same answer is run several times *in parallel* and marked correct if **at least one** response passes (deliberately permissive, to avoid failing a good answer on one unlucky run). Free-form outputs are judged by a second LLM prompt using structured JSON output for a clean pass/fail. Candidates are not asked to request JSON; plain "Some category: Answer" text is the expected style. A question is only valid once its own correct answer scores 100% on its test cases.

**UX mechanics.** Run button → test-case status list → improve → run again → continue with the rest of the test. Per-question time limit; expiry auto-submits that answer for 0.

**Scoring formulas (verified, admin-visible).** MCQ = 100% or 0. MCA = `selectedCorrect/totalCorrect − selectedWrong/totalWrong`, with negative marking so "select all" loses, and the question score floored at 0. Questions are worth 3–10 points, overridable per test; test score = sum of question scores.

**Admin UX.** Create Question → *Summary* tab (name, skill, topics, expected time, points) and *Content* tab (rich description with images/videos/links) plus an internal answers section, then "Preview as Candidate" before saving. Tests: Settings (timing policy), Questions (drag to reorder, edit per-question time and points), Candidates.

**Pricing.** From $7 per candidate.

- https://www.testdome.com/tests/prompt-engineering-test/277
- https://blog.testdome.com/how-testdome-automatically-evaluates-prompt-engineering-tests/
- https://support.testdome.com/support/solutions/articles/44002267103-question-types-and-scoring
- https://support.testdome.com/support/solutions/articles/44002761398-creating-custom-questions

## Codility — "AI for Business" / AI skills assessment

The closest analogue to our product: function-tailored AI tasks for **sales, marketing, finance, operations and customer** roles, 5–60 min, completed inside an AI workspace. Runs across Screen, Interview and Skills Intelligence.

**Formats (six, per their technical report).** Decision briefing; AI output audit; research drilldown; **prompt engineering** ("writes a prompt that must reliably produce an accurate, audit-ready piece of work"); "lean, ~5 min — writes one prompt, or corrects one flawed AI draft"; "inbox, ~10 min — answers a workplace email from two sources, where the assistant's first answer is designed to mislead".

**Materials.** The task arrives as an *email from a manager with files attached*. Public demo inbox (each item states the number to verify): "Vendor switch: is $84,000 right? The AI summary says switching vendors saves $84,000 in year 1. Can you confirm before Thursday?" (vendor_quotes.xlsx); "The AI summary says usage at Northwind grew 12%. Can you check it against the data before our call?" (northwind_usage.csv). Planted errors and a fluent-but-misleading assistant answer are intentional; the deliverable is a short written reply ("Hi Tom, the summary missed the $60,000 onboarding fee. Year 1 saves $24,000.").

**Evaluation.** A deterministic NLP engine scores the deliverable against a per-task rubric, explicitly with **no generative model in the scoring path**, so the same answer always earns the same score. 5–8 criteria for short tasks, ~12 for long ones. Each criterion either requires conclusions/figures/concepts (with negation and scope checks, so quoting a flawed draft earns nothing for correcting it) or compares meaning against 4–6 golden answers, and criteria now carry **graded credit (0 / half / full)**. Release gate: a task ships only when concise-but-correct answers score ≥80%. The report shows score/100, time spent, completion date, the written response and the full assistant conversation; "AI insights" quotes the candidate's own prompts. Their study: engine agreed with 3 expert raters at .77 (experts agreed with each other at .91); a whole-response LLM judge was *repeatable but poorly correlated with experts* — their argument for criterion-level scoring over a holistic verdict.

**UX mechanics.** Header timer with task progress ("38 min · Task 1 2 3 · Submit task"); an AI Assistant pane ("Worked for 2s · 1 step") beside the writing area, with attached files open throughout. Business tasks use a plain "Response" text editor (formatting has no effect on the score), copy-paste is detected, and coding-only signals (CodeHealth, linear-typing) are suppressed for text tasks.

**Dashboard.** Skills Intelligence shows per-function team rows contrasting *training completed* ("12 of 12 trained") with *demonstrated* ("3 of 12 advanced or expert"), under a headline like "100% completed AI training / 47% advanced or expert at checking AI output, on real tasks"; proficiency runs novice→expert; baseline vs follow-up uses the same criteria; the individual report keeps score, response, conversation and integrity signals side by side.

**Positioning / viability.** Online plans $800/mo or from $4,800/yr, while **AI skills assessment for sales/marketing/finance roles and Skills Intelligence are Enterprise-only**, quoted. They market "no AI model grades the response" as a governance feature, and recommend ≥2 tasks (3+ when stakes are high) per decision. Their report also found most prompt-engineering-style tasks were answerable by an external model from the description alone (7 of 9 prompt-engineering tasks) — task design, not scoring, is the hard part.

- https://www.codility.com/ai-skills-across-the-business/
- https://www.codility.com/platform/business/skills-intelligence/
- https://www.codility.com/lab/ai-skills-assessment-technical-report/
- https://www.codility.com/pricing/
- https://support.codility.com/hc/en-us/articles/48085620611217-AI-for-Business-Tasks
- https://support.codility.com/hc/en-us/articles/39207269592209-AI-Generated-Feedback

## Other references

**Anthropic — "Define success criteria and build evaluations"** (platform.claude.com/docs/en/test-and-evaluate/develop-tests). Criteria must be specific and measurable; the grader hierarchy is code-based > human > LLM-as-judge; LLM grading tips are detailed rubrics, binary output ("output only 'correct' or 'incorrect'") or a 1–5 scale, a different model from the one that generated the output, and reliability-testing the judge before scaling. It treats operational metrics as first-class ("response time (ms)", "95% of requests under 200ms"), which is the framing our Execution Time dimension needs. No token-efficiency metric appears in any of the three vendors' public documentation; that dimension is ours to define.

## Takeaways for our MVP

1. **Our two-type split is the market norm**: single/multi-select MCQ (Adaface, TestDome) plus "write a prompt that gets executed against hidden material" (TestDome, Codility). No product found scores the prompt itself on five dimensions — that is our differentiator.
2. **Make the open-ended question a task, not a topic.** Attach the material (deal notes, invoice export), state the exact output contract with sentinel values, and give one worked input→output example. This is what makes both deterministic checks and judge scoring possible.
3. **Copy TestDome's multi-select maths** for Multiple Choice Selection: `selectedCorrect/totalCorrect − selectedWrong/totalWrong`, floored at 0 — otherwise "select all" scores full marks.
4. **Gate "Ready" the way TestDome gates a question:** Ready only when a golden answer scores full marks on its Test Cases. This gives the admin a real validation step and maps exactly onto our Harness Profile / Test Case / Ready vocabulary.
5. **Nondeterminism needs a stated policy.** TestDome repeats each validation N times in parallel and passes if any run passes; Codility removes generative models from scoring entirely. For us, fix per question whether Execution Time is the mean of N runs and Token Efficiency their sum, and store N — otherwise the two efficiency dimensions are not comparable across attempts.
6. **Score at criterion level, not one holistic verdict.** Codility measured a repeatable whole-response judge that still disagreed with experts; per-Rubric-Field 0/1 verdicts are auditable and map directly onto our Rubric Fields.
7. **Admin dashboard pattern worth stealing:** per-Function rows contrasting "assigned/trained" with "demonstrated", plus score distributions per dimension. Adaface's radar (candidate vs company vs industry average) is a cheap second view if one chart is not enough.
8. **Keep the rubric out of the Examinee View.** Both copy a task as a scenario plus an example, never as a requirements list that can be pasted back as the prompt — Codility's data shows that is exactly how prompt-engineering items leak their answer.
