# Conversation assessment: frameworks, evidence and scoring options

**Status:** research note for the Conversation assessment framework — what [CONTEXT.md](../../CONTEXT.md) calls **Assessment** and what [ADR-0011](../adr/0011-conversation-question-type.md) deliberately leaves unscored in the pilot. It records what could be verified from primary sources on **4 December 2026**; §8 compares the options and §9 separates what transfers from what does not, so that the decision can be taken against evidence rather than against a vendor's confidence. **§11 is the implementation direction**, added by the Lead on the same date and fitted to the platform's existing scoring envelope, judging pipeline and execution certificate; it was **adopted as design in [ADR-0036](../adr/0036-conversation-assessment-instrument.md)**, whose canonical instrument catalogue is [conversation-scoring-rubric.md](../conversation-scoring-rubric.md). It is designed, not built.

**Access and flags.** Fetched on 4 December 2026. The following were **not** readable as normal pages and are flagged again where they matter: `platform.claude.com/docs` and `platform.claude.com` generally return a 307 to a region-unavailable page from this environment and were read through a reader proxy; `iso.org` returns a Cloudflare challenge and the ISO 10667 abstract was taken from an official national distributor instead; `econtent.hogrefe.com`, `webstore.ansi.org` and `intrvio.com` were blocked by bot checks and are not relied on; the Claude Academy behavioural-indicator page is client-rendered (its text is absent from the HTML) and was rendered in a headless browser to be read; `anthropic.com/research/AI-fluency-index` redirects cross-origin and resolves to `academy.claude.com/tutorials/the-ai-fluency-index`, which is cited as canonical throughout. Course videos are not transcribable here — only the lesson summaries, key takeaways and exercises are worked from, so claims about what the videos say are second-hand even when the page is first-party.

**Vocabulary.** Throughout, *Attempt* is one finished Conversation Session with its frozen evidence; *Active Path* is the root-to-active-leaf transcript that will be assessed; *Event log* is the authoritative append-only record; *Harness Profile* is the fixed, versioned configuration the Agent Under Test runs under; *Rubric Field* is an admin-authored scored criterion; *Submission* is the declared answer (text plus optional files). Research sources use *indicator*, *behaviour*, *criterion* and *dimension* loosely and inconsistently — §2.5 records where those words collide.

---

## 1. What this note answers

1. What the 4D AI Fluency Framework actually publishes, and what it does not — because a rubric has to be earned from a source that provides indicators and a method, not only a vocabulary.
2. What Anthropic's AI Fluency Index measured, at what scale, and what it found about conversations as evidence — the only large public empirical study of AI fluency in conversation this research located.
3. What the AI Fluency Scan adds on top of the framework (levels, descriptors, rules of evidence, a machine-readable reference), under what licence, and how far it can be reused.
4. What AISA does, what of it is transferable to a platform that assesses a *task executed with a fixed agent* rather than a person interviewed about their own practice, and what cannot transfer without breaking our own fairness claim.
5. What a governed, auditable, multi-turn score can defensibly be built from — the assessment-science and LLM-evaluation methods that bear on it, and the options that follow.

---

## 2. Anthropic's 4D AI Fluency Framework

### 2.1 Provenance and what the site actually publishes

The framework is a *descriptive and normative model of human–AI interaction* developed by Prof Rick Dakan (Ringling College of Art and Design) and Prof Joseph Feller (University College Cork). It defines AI fluency as "the ability to work effectively, efficiently, ethically, and safely within emerging modalities (automation, agency, and augmentation) of Human-AI interaction" and describes four core competencies, the 4Ds ([aifluencyframework.org](https://aifluencyframework.org/)).

There are three things to know before treating that site as the framework's documentation:

- The site is a **repository, not the framework document**. Its sitemap contains a single page; what it holds is links out to the courses and to a libguide ([aifluencyframework.org](https://aifluencyframework.org/)). The substantive prose lives at Ringling's libguide and on Claude Academy.
- The **Practical Summary Document, Version 1.1** is the fullest prose statement: competency definitions, three subcategories per competency, and the three interaction modalities ([Ringling LibGuides — Framework for AI Fluency](https://ringling.libguides.com/ai/framework)). It is cited as Dakan & Feller, Version 1.1, Ringling.edu/ai, 2025, and licensed **CC BY-NC-ND 4.0** — no derivatives and no commercial use without permission.
- The **courses** are the framework's teaching layer, produced by Dakan, Feller and Anthropic with Irish HEA support: *AI Fluency: Framework and foundations* (14 lessons, 4 hr, 1 quiz, completion badge) ([Claude Academy](https://academy.claude.com/courses/ai-fluency-framework-foundations)) and *Teaching AI Fluency* (7 lessons, 4.5 hr) ([Claude Academy](https://academy.claude.com/courses/teaching-ai-fluency)). Course materials are **CC BY-NC-SA 4.0** ([aifluencyframework.org](https://aifluencyframework.org/)).

For our purposes the licence split is the first hard constraint: the competence names and definitions we would cite are NC-licensed, and the summary document is additionally ND. §9 returns to this.

### 2.2 The four competencies and their twelve sub-competencies

The framework's own definitions are quoted below from the Practical Summary V1.1. The right-hand column records the naming used by the course and by the AI Fluency Scan, because the two differ in ways that matter (§2.5).

| Competency | Framework definition (V1.1, quoted) | Sub-competencies (V1.1) | Course / Scan naming |
| --- | --- | --- | --- |
| **Delegation** | "Creative vision and selection of the right AI tools and techniques to realize that vision." | a) Goal and Task Awareness; b) Platform Awareness; c) Task Delegation | Course and Scan say **Problem Awareness** for (a) |
| **Description** | "Effectively describing a vision and/or tasks to prompt useful AI behaviors and outputs." | a) Product Description ("prompting to define desired output"); b) Process Description ("dialogic prompting to produce effective iterative collaboration"); c) Performance Description ("directive prompting to define future AI behaviors") | Same three names; the Scan redefines Performance as *collaboration style* |
| **Discernment** | "Accurately assessing the usefulness of AI outputs" | a) Product Discernment (output quality); b) Process Discernment ("assessing if the human-AI collaborative dynamic is fruitful"); c) Performance Discernment (evaluating AI-driven independent behaviours and user experience) | Same three names; the Scan redefines Process as *checking reasoning* and Performance as *style fit* |
| **Diligence** | "Taking responsibility and vouching for final products created using AI" | a) Creation Diligence (ethics, bias, stakeholder impacts); b) Transparency Diligence (disclosure of AI involvement); c) Deployment Diligence (verification, fact-checking, vouching) | Same three names; the Scan narrows Creation to data sensitivity and tool fit |

Source: [Ringling LibGuides — Framework for AI Fluency](https://ringling.libguides.com/ai/framework).

Two properties of this structure matter for a rubric. First, the sub-competencies are **not parallel in kind**: Delegation's are about the shape of the work, Description's about the prompt, Discernment's about evaluation, and Diligence's about accountability. A rubric that scores all twelve on one scale assumes they are commensurable, which the framework never claims. Second, the framework is a **model of practice, not of task performance**: nothing in V1.1 defines levels, weights, observable evidence or a scoring rule. That work is done elsewhere, by other people (§4), and that is where the licensing and fidelity questions begin.

### 2.3 The three engagement modes

The framework names three modalities, defined as follows ([Ringling LibGuides](https://ringling.libguides.com/ai/framework); the course repeats them as Automation "AI executes specific tasks based on your instructions", Augmentation "you and AI collaborate as creative thinking and task execution partners", Agency "you guide AI to work independently on your behalf" — [Claude Academy, The 4D Framework](https://academy.claude.com/courses/ai-fluency-framework-foundations/the-4d-framework)):

- **Automation** — "AI performs tasks independently, but based on direct human instructions".
- **Augmentation** — "AI and human co-define and co-execute tasks in an iterative way".
- **Agency** — "Human configures AI to independently perform future tasks (including for others)".

The framework is explicit that interactions "often bridge multiple modalities, and practitioners often move between contexts even within single projects or workflows" ([Ringling LibGuides](https://ringling.libguides.com/ai/framework)). This is directly relevant to a Conversation Question: examinees will move between automation (one-shot delegation) and augmentation (iterative co-work) *within a single Active Path*, so a per-mode score would have to be per-Turn or per-episode, not per-Attempt.

The AI Fluency Scan fixes the same three definitions in machine-readable form and records the mode on every piece of evidence ([aifluencyscan.com/spec](https://aifluencyscan.com/spec); [referential.json](https://aifluencyscan.com/referential.json)).

### 2.4 The indicator taxonomy: 24 behaviours, of which 11 are conversation-observable

This is the part of the framework most often missing from summaries, and the part a rubric actually needs. Anthropic publishes a behavioural-indicator inventory of **24 indicators** across the four dimensions — Description 8, Delegation 7, Discernment 5, Diligence 4 — each with "what it sounds like" example phrases and suggested tactics ([Claude Academy — The 4 Ds of AI Fluency: Behavioral Indicators](https://academy.claude.com/tutorials/the-4-ds-of-ai-fluency-behavioral-indicators)).

The page is client-rendered, so its list does not appear in the HTML; the indicators, in page order, are:

| # | Indicator (verbatim) | Dimension | In the Index's 11? |
| --- | --- | --- | --- |
| 1 | You clearly define the audience for your output. | Description | yes |
| 2 | You specify the format and structure you need. | Description | yes |
| 3 | You communicate the tone and style that fits your voice. | Description | yes |
| 4 | You break complex tasks into smaller steps for the AI to follow. | Description | no |
| 5 | You build on previous exchanges to refine your work together. | Description | yes |
| 6 | You provide examples of what good looks like. | Description | yes |
| 7 | You tell the AI how you want it to interact with you. | Description | yes |
| 8 | You set boundaries on what the AI should and shouldn't do. | Description | no |
| 9 | You clarify your goal before asking AI for help. | Delegation | yes |
| 10 | You consult AI about how to approach a problem before diving into execution. | Delegation | yes |
| 11 | You recognize when a task isn't right for AI. | Delegation | no |
| 12 | You consider what AI does well and where it struggles. | Delegation | no |
| 13 | You stay involved rather than just accepting what AI produces. | Delegation | no |
| 14 | You choose the right tool or approach for the job. | Delegation | no |
| 15 | You adjust who does what as the work evolves. | Delegation | no |
| 16 | You check facts and claims that matter. | Discernment | yes |
| 17 | You notice when AI's reasoning doesn't hold up. | Discernment | yes |
| 18 | You recognize when AI might be missing important context. | Discernment | yes |
| 19 | You assess whether you and AI are making progress together. | Discernment | no |
| 20 | You notice when AI's communication style isn't working for you. | Discernment | no |
| 21 | You're mindful about what information you share with AI. | Diligence | no |
| 22 | You're honest about AI's role in your work when it matters. | Diligence | no |
| 23 | You take responsibility for what you share or submit. | Diligence | no |
| 24 | You consider the consequences of putting this work into the world. | Diligence | no |

Source for the 24 and their grouping: [Claude Academy, Behavioural Indicators](https://academy.claude.com/tutorials/the-4-ds-of-ai-fluency-behavioral-indicators) (rendered). The "In the Index's 11?" column is my reading of that list against the eleven Index labels in §3.2; Anthropic does not publish the mapping table itself.

**A caution about this column.** Reading the eleven Index labels back onto the twenty-four, the ones Anthropic excluded include several that a transcript arguably does show — breaking a task into steps (#4), setting boundaries (#8), staying involved (#13), assessing progress (#19), noticing style friction (#20). That suggests the 11/24 split is an *operational* choice about what eleven binary classifiers could reliably detect at scale, not a claim that only eleven are ever visible in a conversation. The AI Fluency Index says as much in its own words: the other 13 "happen outside Claude.ai's chat interface, so they're much harder for us to track", and it names disclosure and consequence-consideration as examples ([AI Fluency Index](https://academy.claude.com/tutorials/the-ai-fluency-index)). "Harder to track at scale from logs" and "not observable in a transcript" are different claims, and a controlled, bounded Conversation Question is not the same instrument as a log sample.

### 2.5 The naming drift, which a governed rubric has to pin

The same framework appears under different labels in its own channels:

- Delegation's first sub-competency is **"Goal and Task Awareness"** in the Practical Summary V1.1 ([Ringling LibGuides](https://ringling.libguides.com/ai/framework)) and **"Problem Awareness"** in the course's stated learning outcomes ("Make strategic Delegation decisions using Problem Awareness, Platform Awareness, and Task Delegation") ([Claude Academy, course page](https://academy.claude.com/courses/ai-fluency-framework-foundations)).
- Discernment's third sub-competency is **"Performance Discernment"** in V1.1 and about "AI outputs, processes, and behavior" in the course page.
- The word **"behaviour"** is used at two granularities: the Scan calls the twelve *sub-competencies* "twelve behaviours", while Anthropic calls the twenty-four indicators "behaviours" ([aifluencyscan.com/framework](https://aifluencyscan.com/framework); [Behavioural Indicators](https://academy.claude.com/tutorials/the-4-ds-of-ai-fluency-behavioral-indicators)).

For a platform whose positioning is that "every displayed score must trace to rubric evidence and the configuration version it was scored under", this is not pedantry: citing "the 4D framework" without pinning *which document, which version, which label* reintroduces exactly the provenance gap the product exists to close. Any rubric must name its source document and version the way a Harness Profile version is named.

### 2.6 What the framework does provide for assessment

The framework's teaching layer sets out an assessment method, and it is more useful than the competency list:

- **Three complementary approaches** — **outcome-based** ("what students produce through AI collaboration"), **process-based** ("examining how students work with AI over time") and **reflection-based** ("evaluating metacognitive awareness") — of which "combining all three assessment approaches provides the most complete picture" ([Teaching AI Fluency, lesson 4](https://academy.claude.com/courses/teaching-ai-fluency/how-do-we-assess-the-4ds)).
- Two principles stated in that lesson: **"Observable actions and concrete artifacts are more reliable than assumptions about understanding"**, and **"Assessment should be a learning opportunity, not just measurement"** ([same](https://academy.claude.com/courses/teaching-ai-fluency/how-do-we-assess-the-4ds)).
- The course's own framing per competency: for Delegation "we assess goal-setting, task breakdown, tool selection"; for Description "conversation quality and iterative refinement"; for Discernment "critical thinking skills"; for Diligence "ethical decision-making and accountability" ([same](https://academy.claude.com/courses/teaching-ai-fluency/how-do-we-assess-the-4ds)).

That is a defensible assessment *philosophy* — process evidence counts, artefacts count, reflection is not a consolation prize — and it is the sentence that legitimises scoring an Active Path at all. It is still not a rubric: no levels, no indicators per level, no evidence rules, no reliability requirement. Those are supplied, if at all, by the two downstream projects in §4 and §5.

**Sources for §2**
- [aifluencyframework.org](https://aifluencyframework.org/)
- [Ringling LibGuides — Framework for AI Fluency (Practical Summary V1.1)](https://ringling.libguides.com/ai/framework)
- [Claude Academy — AI Fluency: Framework and foundations](https://academy.claude.com/courses/ai-fluency-framework-foundations)
- [Claude Academy — The 4D Framework (lesson 3)](https://academy.claude.com/courses/ai-fluency-framework-foundations/the-4d-framework)
- [Claude Academy — The 4 Ds of AI Fluency: Behavioral Indicators](https://academy.claude.com/tutorials/the-4-ds-of-ai-fluency-behavioral-indicators)
- [Claude Academy — Teaching AI Fluency](https://academy.claude.com/courses/teaching-ai-fluency)
- [Claude Academy — How do we assess the 4Ds? (lesson 4)](https://academy.claude.com/courses/teaching-ai-fluency/how-do-we-assess-the-4ds)

---

## 3. Anthropic's AI Fluency Index

### 3.1 What was measured, and how

The AI Fluency Index is an Anthropic Education Report, originally published **23 February 2026**, authored by Kristen Swanson with Drew Bent, Zoe Ludwig, Rick Dakan and Joe Feller ([AI Fluency Index](https://academy.claude.com/tutorials/the-ai-fluency-index)).

The method, as stated in the report and its footnotes:

- **Sample:** 9,830 conversations on Claude.ai that "included several back-and-forths with Claude", drawn from a **7-day window, 20–26 January 2026**. A screener excluded greetings, single-word exchanges, test messages and pure chitchat; a manual review of 200 screened-out chats found none qualified for any indicator ([footnote 1](https://academy.claude.com/tutorials/the-ai-fluency-index)).
- **Instruments:** "11 separate binary classifiers (one per behavioral indicator) using Claude Sonnet 4 for behavioral classification and Claude Haiku 3.5 for language detection". A conversation could show several indicators ([footnote 1](https://academy.claude.com/tutorials/the-ai-fluency-index)).
- **Privacy:** conversations were analysed through Anthropic's privacy-preserving analysis tool, Clio ([report](https://academy.claude.com/tutorials/the-ai-fluency-index)).
- **Stability checks:** rates held across the seven days (most behaviours within 1–5 percentage points; Saturday iteration 81.4% against a weekday peak of 87.9%) and across six languages (English, French, Spanish, Chinese, Japanese, German) within 3 percentage points ([footnote 2](https://academy.claude.com/tutorials/the-ai-fluency-index)).
- **Coverage:** "Of these 24 behaviors, 11 … are directly observable when humans interact with Claude on Claude.ai or Claude Code. The other 13 … happen outside Claude.ai's chat interface, so they're much harder for us to track" ([report](https://academy.claude.com/tutorials/the-ai-fluency-index)).

### 3.2 The eleven markers and their base rates

Prevalence across the 9,830 conversations, as published ([report, chart and caption](https://academy.claude.com/tutorials/the-ai-fluency-index)):

| Marker | Rate | Framework dimension (my mapping, §2.4) |
| --- | --- | --- |
| Iterates and refines | 85.7% | Description |
| Clarifies goal before asking for help | 51.1% | Delegation |
| Provides examples of what good looks like | 41.1% | Description |
| Specifies format and structure needed | 30.0% | Description |
| Sets interaction mode | 30.0% | Description |
| Communicates tone and style preferences | 22.7% | Description |
| Identifies when AI might be missing context | 20.3% | Discernment |
| Defines audience for the output | 17.6% | Description |
| Questions when AI reasoning doesn't hold up | 15.8% | Discernment |
| Consults AI on approach before execution | 10.1% | Delegation |
| Checks facts and claims that matter | 8.7% | Discernment |

Note the shape: six of the eleven are Description, two are Delegation, three are Discernment, and **none is Diligence** — which the AI Fluency Scan states explicitly ("none of them belongs to Diligence", [Scan /framework](https://aifluencyscan.com/framework)).

### 3.3 Findings that bear on assessing a conversation

1. **Iteration is the master variable.** 85.7% of conversations showed iteration and refinement. Conversations with it exhibit "2.67 additional fluency behaviors—roughly double the non-iterative rate of 1.33", are "5.6x more likely" to involve questioning the model's reasoning and "4x more likely" to show missing-context identification ([report](https://academy.claude.com/tutorials/the-ai-fluency-index)).
2. **The artifact effect.** 12.3% of conversations involved artifacts (code, documents, interactive tools). In those, description and delegation behaviours rise (+14.7pp clarify goal, +14.5pp format, +13.4pp examples, +9.7pp iteration) while **all three discernment behaviours fall** (−5.2pp missing context, −3.7pp checking facts, −3.1pp questioning reasoning) ([report](https://academy.claude.com/tutorials/the-ai-fluency-index)).
3. The report's own reading of that: "when AI produces artifacts … users are *less* likely to question its reasoning", which it connects to a companion study on coding skills ([report](https://academy.claude.com/tutorials/the-ai-fluency-index)).

### 3.4 The limitations Anthropic states

The report is unusually candid, and every one of these bears on using it as a scoring basis ([report, Limitations](https://academy.claude.com/tutorials/the-ai-fluency-index)):

- **Sample:** Claude.ai users in multi-turn conversations in one week, likely skewing to early adopters; "a baseline for *this* population, not … a universal benchmark"; single week, no seasonal or longitudinal view; Claude.ai only.
- **Partial framework coverage:** only 11 of 24 indicators; "all behaviors related to the responsible and ethical use of AI outputs occur outside of these conversations".
- **Binary classification:** "we classify each behavior as either present or absent. But this likely misses significant nuance—like arguable or partial demonstrations of behaviors, or overlapping signals between them."
- **Implicit behaviours:** people may fact-check "against their own knowledge" without expressing it in the conversation — "especially relevant for our data on artifacts".
- **Correlational:** "We don't know whether one behavior *causes* another".

### 3.5 What the Index can and cannot support

Three consequences for a Conversation Question, stated as my reading of the above:

- **Base rates are not levels.** "Checks facts 8.7%" describes how often a marker appears in a population of conversations; it says nothing about whether an employee *should* check facts on a given task, or what a good score is. Any rubric that turned 8.7% into a pass line would be measuring the population, not the examinee.
- **The common markers do not discriminate.** In an enterprise population already using AI, "iterates and refines" (85.7%) will be near-universal and therefore nearly useless for ranking, while "checks facts" (8.7%) and "questions reasoning" (15.8%) are the scarce, differentiating behaviours. But scarcity has a scoring cost: on a short task many examinees will simply not *elicit* the behaviour, and absence must not be read as inability (the Scan formalises this as rule R6, §4.4).
- **Our question design may suppress the behaviour we most want to score.** Our Agent Under Test can produce files (Files Out), i.e. exactly the "polished artifact" condition in which Anthropic measured a *drop* in discernment. That is a design risk with evidence behind it, not a hypothetical.

**Sources for §3**
- [Anthropic Education Report: The AI Fluency Index](https://academy.claude.com/tutorials/the-ai-fluency-index) (canonical; `anthropic.com/research/AI-fluency-index` redirects here)
- [Claude Academy — The 4 Ds of AI Fluency: Behavioral Indicators](https://academy.claude.com/tutorials/the-4-ds-of-ai-fluency-behavioral-indicators)

---

## 4. The AI Fluency Scan

### 4.1 What it is

An independent, open *assessment reference* for AI fluency, built on the 4D framework, authored by Giacomo Maria Pilia, at **v0.7 "pilot · descriptors under review"**. It states plainly that it is "not affiliated with Anthropic", "not a certification and not a compliance determination" ([aifluencyscan.com](https://aifluencyscan.com/framework); [spec](https://aifluencyscan.com/spec)). Its own summary of what it adds to the framework is precise: "The framework says what to look for. This specification adds what an assessment needs, levels, falsifiable descriptors, a rule of evidence, a placement method, a calibration requirement, and serves it over MCP" ([spec §intro](https://aifluencyscan.com/spec)).

The 4D framework is not a test; the Scan's claim is to be the thing the CEFR is to a grammar — "The 4D framework is the grammar. This specification is the attempt at the CEFR" ([spec §1](https://aifluencyscan.com/spec)).

### 4.2 The 12 × 4 = 48 descriptor grid

Twelve sub-competencies (three per competency) × four levels = **48 descriptors**, one sentence per cell. Levels: **L1 Starter, L2 Practitioner, L3 Proficient, L4 Champion**, with these summaries ([spec §3](https://aifluencyscan.com/spec); identifiers unchanged in `referential.json`):

| Level | Summary (quoted) |
| --- | --- |
| L1 Starter | "Uses AI when asked, on tasks already framed by others." |
| L2 Practitioner | "Works with AI on their own scope, with explicit specifications and corrections." |
| L3 Proficient | "Chooses when, how and in which mode to work with AI, evaluates reasoning, verifies what matters, and takes responsibility." |
| L4 Champion | "Codifies a reusable practice and makes it usable by others…" |

The **48-cell grid** is completed by the twelve sub-competency rows, each with four descriptors. The scale is read with four rules: a level is read from "what a third person could see in the work"; **volume does not count** ("Heavy use at level 1 stays level 1"); the top level means writing down a practice others reuse, not managing people; and "hard tasks tell levels apart" ([Scan /framework](https://aifluencyscan.com/framework)).

Two design choices are worth carrying forward. The **descriptor writing rules** — "one sentence; one observable action verb with 'the person' as subject; no adverb of degree; falsifiable on real work; no product or version named; each level includes the previous one and states what is new" ([spec §3](https://aifluencyscan.com/spec)) — are a usable editorial standard for Rubric Fields regardless of whether the grid is adopted. And **L4 is defined so it cannot be self-declared**: every L4 cell ends "and others use it", so "in a team where nothing circulates, nobody can reach level 4" ([Scan /framework](https://aifluencyscan.com/framework)).

The Scan is explicit that **the original framework has no levels** and that the four-level scale is its addition ([Scan /framework](https://aifluencyscan.com/framework)) — the single most important provenance fact about the grid.

### 4.3 The 24-indicator claim and the 11-in-conversation cap

The Scan's central premise for anyone assessing conversations is:

> "Anthropic's AI Fluency Index: 9,830 real conversations on one tool, one week of January 2026. It measures conversations, not people, on eleven of the framework's twenty-four indicators, the ones a conversation shows; none of them belongs to Diligence." ([Scan /framework](https://aifluencyscan.com/framework))

and in the specification: "The Index says so itself: it measures conversations, not people; it sees 11 behaviours out of 24; none of the 11 belongs to Diligence" ([spec §1](https://aifluencyscan.com/spec)).

That single fact drives the Scan's **rule of evidence**, which is where the requirement on our Session evidence becomes concrete:

| Family | Approach | Weight | What it sees well | Blind to |
| --- | --- | --- | --- | --- |
| `trace` | process | 0.6 | description, discernment, problem/task delegation | all of transparency, most of diligence, platform knowledge beyond fit |
| `situational` | outcome + process | 1.0 | all twelve under controlled conditions | real practice over time |
| `artifact` | outcome | 0.8 | diligence, delegation | quality of the interaction |
| `reflection` | reflection | 0.4 | diligence, delegation rationale | whether stated practice is followed |
| `self_rating` | reflection | 0.1 | knowledge of rules, self-perception | actual application; "never places anyone" |

Source: [spec §4](https://aifluencyscan.com/spec) and [method](https://aifluencyscan.com/method).

### 4.4 The ten evidence rules

The rules are the most directly reusable artefact in the whole Scan, because they are stated as constraints a score must satisfy rather than as preferences ([spec §4](https://aifluencyscan.com/spec)):

| Rule | Content | Why it matters to us |
| --- | --- | --- |
| R1 | L2 or above requires at least one non-`self_rating` piece of evidence | a claim in the Submission can never carry a level |
| R2 | any `delegation.*` or `diligence.*` placement requires situational, artifact or reflection evidence | conversation alone cannot place Delegation or Diligence above L2 |
| R3 | L4 requires two families and one human review | top band needs a human |
| **R4** | **trace evidence alone caps the placement at L2 on every sub-component** | **the decisive constraint for a conversation-only instrument** |
| **R5** | **transparency is never placed from trace evidence** | disclosure is not in the transcript |
| R6 | "Absence of a behaviour is not evidence of a lower level unless the situation called for the behaviour; otherwise the evidence is recorded as 'not elicited'" | protects an examinee whose task never needed fact-checking |
| R7 | a profile is complete only with two of the three official approaches | partial profiles must say so |
| R8 | every placement returns the next level's descriptor | fits our band/feedback language |
| R9 | trace evidence is self-service and may not be required | conflicts with an employment assessment by construction |
| R10 | self-report subtypes are "an estimate labelled 'not calibrated'" until agreement statistics are published | exactly our situation |

Two of these deserve emphasis for us. **R4** means that if we build a conversation-only rubric on this reference, it can, by its own rules, only ever reach level 2 of 4 — so adopting the Scan's scale without its other evidence families would cap every employee at "Practitioner". **R9** means the Scan's trace instrument is designed for voluntary self-diagnosis and would be invalid under requirement; an employment assessment is a requirement by definition. Adopting the Scan wholesale would therefore import a rule that forbids our use case.

### 4.5 Placement, aggregation and the refusal of a single score

The Scan computes a placement **per person, per sub-competency** over the last six months (default) with linear temporal decay to half weight at the window's end; the retained level is the highest level with at least two concordant pieces of evidence **from different families**, otherwise the level below. Confidence is high with three or more pieces from two or more families within one level, medium with two pieces or one family, low with one piece or a two-level spread ([spec §5](https://aifluencyscan.com/spec)).

Aggregation is deliberately non-averaging: competency display is "a distribution of the three sub-component placements, never a mean"; "**No single global score is computed by default**"; the shareable card shows the 4×3 grid with confidence, never "a number that could travel alone" ([spec §5](https://aifluencyscan.com/spec)). The one summary it does add, the **consolidated level**, is a floor: "the highest level *n* such that at least 9 of the 12 sub-components are at *n* or above and no measured sub-component is below *n*−1" ([spec §5](https://aifluencyscan.com/spec)).

This is a direct challenge to our product's current shape, which resolves an Attempt to a Weighted Total and a Proficiency Band. The Scan's argument — false precision, distributions rather than means — is coherent, but it is an argument about *placing a person across months*, not about scoring one task. It is cited here because it explains why the Scan is not simply "a rubric we could drop in": its output unit is a person, ours is an Attempt.

### 4.6 Calibration and release criteria

The Scan puts a number on its own release gate: a descriptor set, classifier or case enters production only when "two independent raters agree on its calibration set of real, anonymised productions already placed by two humans. Initial threshold: Cohen's κ ≥ 0.6, to be revised empirically". Four release checks apply to every descriptor: "each criterion is clearly distinguishable from its neighbours; the progression between levels is logical and achievable; each indicator is an observable behaviour rather than an assumption about understanding; and the wording is clear to the person being assessed, not only to the assessor". Its own test: "**two evaluators observing the same person on the same work must place them at the same level.**" ([spec §6](https://aifluencyscan.com/spec)).

It also states, unmistakably, that this has not happened yet: "Until that test is passed on a real sample, the reference describes, it does not evaluate" ([spec §6](https://aifluencyscan.com/spec)), and the reference file itself carries `"status": "draft, not calibrated"` ([referential.json](https://aifluencyscan.com/referential.json)). A six-week pilot protocol with gates is published ([method](https://aifluencyscan.com/method)): 40 of 48 descriptors read the same way by two reviewers, no gesture where almost everyone does the same, 60% participation, κ ≥ 0.6, then a decision.

### 4.7 Licensing — the part that decides reuse

The Scan is explicit and unusually careful about this, because it sits on an NC-licensed framework ([method, Licences](https://aifluencyscan.com/method); [spec footer](https://aifluencyscan.com/spec)):

- **Its own layer** — "Scale, descriptors and situations under **CC BY 4.0**"; "The code is under **Apache 2.0**".
- **The framework it quotes** — "The 4D framework is the work of Rick Dakan and Joseph Feller with Anthropic, under **CC BY-NC-SA 4.0**: internal adaptation with attribution is fine, **commercial use needs the authors' permission**" ([method](https://aifluencyscan.com/method)).
- It names the licence itself as a validity threat: "The source framework is CC BY-NC-SA; strict separation between what quotes it and what is built on top, full attribution, a non-commercial open project" ([spec §9](https://aifluencyscan.com/spec)).

For a commercial enterprise platform this is the operative finding. A CC BY 4.0 descriptor *layer* is reusable with attribution, but the competency names and definitions it quotes are NC, and the Scan's own position is that a commercial product built on top needs the framework authors' permission. Whether the quoted one-line definitions are themselves protectable is a legal question this note cannot answer; what is clear is that **an enterprise product citing the 4D framework should get written permission or legal advice before shipping a score derived from it**, and that the Scan is not a licence to do so.

### 4.8 The machine-readable reference

`referential.json` (94 KB) is the part most directly reusable as a *shape*, whatever one thinks of the content. Its top-level keys, in order ([referential.json](https://aifluencyscan.com/referential.json)):

`name`, `url`, `versions` (`framework: "4d@2026.09"`, `scale: "scale@0.5"`, `instrument: "scenario-test@0.3"`, `site: "site@0.7"`), `status` (`"draft, not calibrated"`), `licence` (this reference / source framework / affiliation), `levels` (id + label in en/fr + summary in en/fr), `interaction_modes` (id + quoted definition), `competencies` → `sub_competencies` → `descriptors` (`L1`–`L4`, each with `en`, `fr`, `short_en`, `short_fr`) plus a per-sub-competency `trace_observability` of `high | medium | low | not in traces`, `measurement_rules`, `situation_packs`, `two_step_prompts` (weights 0.6 recognition, 0.5 practice).

The whole instrument behind it is served over MCP as "five versioned resources and fifteen tools in three layers" ([spec §8](https://aifluencyscan.com/spec)), with a deterministic marker layer that "detects the eleven Index behaviours in English, French and Italian with present / partial / absent and a mandatory excerpt" ([spec §8](https://aifluencyscan.com/spec)).

### 4.9 What is genuinely reusable, and what is not

**Reusable as a pattern (not necessarily as content):**

- The **version-triple discipline** (`framework@`, `scale@`, `instrument@`) and a `status: draft, not calibrated` field in the reference itself. This is the machine-readable equivalent of our "configuration version it was scored under" requirement and is the single best structural idea in the Scan.
- **Descriptor writing rules** (§4.2) and the **cumulative level** requirement ("each level includes the previous one and states what is new").
- The **evidence-record fields**: sub-component(s), level observed or "not elicited", family, interaction mode, short justification, confidence, rater (model/human/both), versions of instrument/framework/scale, date, and consent scope ([spec §4](https://aifluencyscan.com/spec)). That is close to the minimum provenance row a governed score needs.
- **"Not elicited" as a distinct state from "absent"** (R6) — essential in a bounded conversation where not every behaviour has an occasion.
- **Returning the next level's descriptor** (R8: "every placement is returned with the next level's descriptor as the demonstration to aim for") as the feedback unit, which fits a band-plus-guidance report better than a bare number.
- The **κ ≥ 0.6 release gate and four descriptor checks** (§4.6) as a Ready-stage criterion for a rubric version.
- The **judge output contract**: present / partial / absent **plus a mandatory excerpt** for each detection, explicitly so the examinee "can contest it" ([spec §8](https://aifluencyscan.com/spec); [method](https://aifluencyscan.com/method)). This is directly adoptable whatever rubric we choose.
- The **five evidence families and their weights**, as a language for saying what our instrument can and cannot see.

**Not reusable, or reusable only with a wrongness warning:**

- **The scale itself as a person-level instrument.** The unit is a person over six months with temporal decay and cross-family concordance ([spec §5](https://aifluencyscan.com/spec)); our unit is one Attempt on one Question.
- **R4/R9.** A trace-only cap at L2 and a self-service-only rule are both incompatible with an assessed conversation under a fixed harness, as noted in §4.4.
- **The `situational` and `reflection` families.** They are separate instruments (a situational judgement test and reflective artefacts) we do not have, and the SJT is self-report ("what would you do" / "the last time this happened"), scored by declared keys, not by observing work ([spec §6](https://aifluencyscan.com/spec)).
- **The gestures.** They are an SJT with hand-written scoring keys; the Scan itself says "These keys are declared, not calibrated" ([spec §6](https://aifluencyscan.com/spec)). They are an example of item design, not a scoring method for a transcript.
- **The descriptors as a faithful rendering of the framework.** As §2.2 shows, the Scan reassigns two of the three Discernment sub-competencies relative to V1.1 and narrows Creation Diligence to data handling. Adopting the grid means adopting a reinterpretation, and any attribution should say so.

**Sources for §4**
- [AI Fluency Scan — /framework](https://aifluencyscan.com/framework)
- [AI Fluency Scan — /spec (reviewer specification)](https://aifluencyscan.com/spec)
- [AI Fluency Scan — /method](https://aifluencyscan.com/method)
- [AI Fluency Scan — /test](https://aifluencyscan.com/test)
- [AI Fluency Scan — /referential.json](https://aifluencyscan.com/referential.json)

---

## 5. AISA — AI Fluency Assessment

### 5.1 What it is and how it works

AISA is a commercial conversational AI-fluency assessment operated by Common Wisdom Consultancy Ltd (England and Wales), in which a candidate chats with an AI interviewer and receives scores, a report and a certificate; there is an employer dashboard for teams and hiring ([AISA Terms of Service](https://aisa.to/terms)). It presents itself as the answer to multiple-choice AI testing, with four stated validity arguments: adaptive to role and depth, keeps pace with the field, "every score has an evidence trail" (a verbatim quote), and better candidate experience ([AISA Methodology](https://aisa.to/methodology)).

The mechanism is a **dual-track architecture**: **Track A**, the conversationalist, is "the only AI the candidate sees… gets steering notes from the evaluator but never sees scores"; **Track B**, the evaluator, "runs silently on every message" producing evidence, scores and steering notes, and "Track B evaluates *before* Track A replies — the next response already reflects the latest steering" ([Methodology](https://aisa.to/methodology)).

That ordering is the architectural heart of the product and, as §5.7 shows, the single feature that cannot transfer to us.

### 5.2 The rubric: 5 dimensions, 11 criteria, and weights

Weights are published and sum to 100: Prompting & Communication 23%, Critical Thinking 22%, Technical Understanding 20%, Workflow & Application 25%, Safety & Responsibility 10% ([AISA Rubric](https://aisa.to/resources/the-aisa-rubric)).

| Dimension (weight) | Criteria |
| --- | --- |
| Prompting & Communication (23%) | P1 Prompt Design; P2 Iterative Dialogue; P3 Context & Memory Management |
| Critical Thinking (22%) | T1 Output Evaluation; T2 Limitation Awareness |
| Technical Understanding (20%) | U1 AI Fundamentals; U2 Tool Landscape |
| Workflow & Application (25%) | W1 Workflow Integration; W2 Task Decomposition; W3 Domain Application |
| Safety & Responsibility (10%) | S1 AI Safety & Responsibility |

Source: [AISA Rubric](https://aisa.to/resources/the-aisa-rubric); the same list appears on [Methodology](https://aisa.to/methodology).

Each criterion is scored **1–10** against five bands: 1–2 Novice ("Unaware that this is a distinct skill"), 3–4 Developing ("Aware … but inconsistently"), 5–6 Competent ("functional, repeatable techniques"), 7–8 Proficient ("intentional and can explain *why*"), 9–10 Expert ("principle level") ([AISA Rubric](https://aisa.to/resources/the-aisa-rubric)). The composite normalises the weighted dimensions to 0–100 ([same](https://aisa.to/resources/the-aisa-rubric)). The rubric states that "scores are based on **evidence observed during the conversation**, not self-reported claims", and that S1 below 4 "signals that someone will benefit from guidance on safe AI use" — a threshold, not a veto ([same](https://aisa.to/resources/the-aisa-rubric)).

The vendor's stated design rationale for eleven criteria is worth recording: they tested frameworks with 6 and with 20 criteria; "Six wasn't enough resolution… Twenty was too granular — inter-rater reliability collapsed because the distinctions between adjacent criteria became subjective" ([AISA Rubric](https://aisa.to/resources/the-aisa-rubric)). That is a *vendor claim* about an unpublished study, but it is a plausible and testable design hypothesis for our own rubric size.

### 5.3 Three-layer scoring and the evidence hierarchy

The scoring pipeline is three layers, each adding reliability ([Methodology](https://aisa.to/methodology)):

1. **Evidence extraction** — Track B scores every candidate message against the rubric, "extracting verbatim quotes with confidence levels. Evidence is classified: demonstrated > described > managed."
2. **Confidence-weighted aggregation** — "Multiple evidence pieces per criterion are blended by confidence (high/medium/low). Peak performance is weighted alongside sustained performance".
3. **Holistic calibration pass** — "A more capable model (Claude Opus) reviews the full transcript and adjusts scores that the per-turn evaluator got wrong. It must provide disconfirming evidence for every adjustment."

The **evidence hierarchy with caps** is published in the quality audit: "demonstrated proficiency scores across the full 1–10 range, while **described practice caps at 5 and vocabulary alone at 4**, so confident talk never outscores proof" ([AISA Quality Audit](https://aisa.to/resources/assessment-quality-framework)). This is the most directly transferable single idea in AISA: a *ceiling* attached to weaker evidence types, rather than a blanket discount.

### 5.4 Integrity, personas, adaptivity

- **Integrity:** separate scoring ("nothing said in the conversation can talk the scorer up"), no answer key because questions adapt, and "Every session is checked. Answers that are not the candidate's own are flagged in the report, and no certificate is issued" ([Methodology](https://aisa.to/methodology)). The Terms add that flagged sessions "may be marked on the resulting report" with an appeal route ([Terms §6](https://aisa.to/terms)).
- **Personas:** ten profiles ("The Oracle", "The Architect", "The Copy-Paster", "The Bystander"…) derived from the shape of the dimension scores, with the explicit caveat that "Personas reflect interaction style — usage patterns, habits, and mindset. They correlate with the score but don't directly map to it" ([Methodology](https://aisa.to/methodology)).
- **Adaptivity:** "The adaptive system classifies candidates into proficiency bands from the second exchange and adjusts question complexity and exercise difficulty in real time" ([Quality Audit](https://aisa.to/resources/assessment-quality-framework)).

### 5.5 Reliability and validity claims — labelled as vendor claims

None of the following has a published instrument, dataset, pre-registration or third-party replication that I could find. They are **vendor claims**, published on the vendor's own pages:

| Claim | Figure | Source |
| --- | --- | --- |
| Retake stability | "98% of people who retake AISA land in the same or an adjacent tier" | [Quality Audit](https://aisa.to/resources/assessment-quality-framework) |
| Retake correlation | "r = 0.79 between attempts" | [Quality Audit](https://aisa.to/resources/assessment-quality-framework) |
| Coverage of Anthropic markers | "93% of Anthropic's observable fluency markers covered by AISA" | [Methodology](https://aisa.to/methodology) |
| Coverage of DOL framework | "100% of DOL sub-competencies… 25/25 across 5 content areas" | [Methodology](https://aisa.to/methodology) |
| Coverage of Turing framework | "15/16 worker AI fluency skills measured in full" | [Methodology](https://aisa.to/methodology) |
| Volume | "1,800 completed assessments" (Methodology) / "3,000+ assessments run" (Quality Audit) | [Methodology](https://aisa.to/methodology); [Quality Audit](https://aisa.to/resources/assessment-quality-framework) |
| Self-overestimation | "professionals rate themselves an average of 18.5 points higher than they actually score" | [AISA Rubric](https://aisa.to/resources/the-aisa-rubric) |
| Overall self-audit | "4.6 out of 5" against AERA/APA/NCME and ISO 10667 | [Quality Audit](https://aisa.to/resources/assessment-quality-framework) |

Three problems are visible without leaving the vendor's own pages:

1. **The 93% is not reproducible from the published mapping.** The cross-reference page maps eight "Anthropic findings" to AISA criteria in prose and adds "4 of AISA's 11 criteria have no equivalent in Anthropic's framework", but nowhere shows how 93% was computed, what the denominator is, or which of the 11 markers is not covered ([AISA — Anthropic cross-reference](https://aisa.to/anthropic-fluency-comparison.html)).
2. **The same page misstates the Index it is comparing to.** Its side-by-side table says Anthropic measured "9 observable behaviours"; Anthropic's report says eleven ([cross-reference](https://aisa.to/anthropic-fluency-comparison.html) vs [Index](https://academy.claude.com/tutorials/the-ai-fluency-index)). A vendor that miscounts the study it is aligning to has not done the alignment carefully.
3. **The audit is self-scored.** It is an article by the founder rating the product against ten qualities he chose, with "evidence" that is almost entirely narrative ([Quality Audit](https://aisa.to/resources/assessment-quality-framework)). It cites the right literature (Messick, Schmidt & Hunter, Sackett et al., the 2014 Standards, ISO 10667) — which is to its credit — but citing a standard is not being audited against it.

### 5.6 Licensing and reuse

The Terms are decisive for option (b): "We own the platform: the assessment methodology, **rubric**, software, design, reports format, and all AISA branding"; users may not "Use the service to build a competing assessment product"; and "The assessment record belongs to us" ([AISA Terms §8, §6](https://aisa.to/terms)). The rubric is *published for transparency and buyer scrutiny*, not licensed for reuse. No open licence appears on the rubric page. Adopting AISA's rubric wholesale would therefore require a commercial agreement, and the terms contemplate exactly the competing-product case.

### 5.7 What transfers, and what does not

The decisive structural difference: **AISA interviews a person about their own AI practice; we assess a task executed with a fixed agent.** That is not a difference of degree.

**Does not transfer:**

- **The dual-track steering loop.** Track B's scores feed steering notes into Track A *before it replies* ([Methodology](https://aisa.to/methodology)). In our product the Agent Under Test must behave identically for every examinee on a question version — that is the fairness claim stamped in the chat surface ([CONTEXT.md](../../CONTEXT.md): "the agent is configured by the platform for every examinee on a question version"). A scoring model that changes the agent's next message would make the harness differ between examinees and inside a single examinee's attempt.
- **Adaptivity.** AISA varies questions to the candidate by design; that is its anti-memorisation story and its stated fairness story ("Every candidate is assessed by the same AI interviewer against the same published rubric") ([Quality Audit](https://aisa.to/resources/assessment-quality-framework)). We cannot have both adaptive questioning and "every examinee on a Question version runs an identical harness" — and for a governed product the identical-harness claim is the one that has to win.
- **Interview-shaped rubrics.** U1 AI Fundamentals and U2 Tool Landscape are knowledge constructs elicited by probing ("How AI works — tokens, training, inference. Requires direct probing") ([cross-reference](https://aisa.to/anthropic-fluency-comparison.html)). A fixed-harness task cannot measure them, and should not try.
- **Self-report evidence.** "Described practice" is a legitimate evidence type when you are interviewing someone about practice; in our setting it is a Submission claim, and the Scan's R1/R10 and AISA's own caps both say claims must not carry a level.

**Transfers:**

- **Separating the scorer from the agent.** Not the steering loop — the *separation*. Our Judging Pipeline already runs offline and never runs the Agent Under Test ([CONTEXT.md](../../CONTEXT.md): "It does not run the Agent Under Test"). AISA's justification for separation ("nothing said in the conversation can talk the scorer up") is the same property, and it is worth stating explicitly in our own rubric documentation.
- **Caps by evidence type** (demonstrated > described > managed; described ≤ 5) — the cheapest defence against a fluent examinee who narrates good practice in the Submission instead of doing it.
- **Verbatim-quote-per-score** as a hard output contract. Both AISA and the Scan converge on it ([AISA Rubric](https://aisa.to/resources/the-aisa-rubric); [Scan spec §8](https://aifluencyscan.com/spec)), which strengthens the case for making it non-negotiable in ours.
- **Confidence-weighted aggregation with peak and sustained components.** Their claim that "a single brilliant answer counts, but consistency matters more" ([Methodology](https://aisa.to/methodology)) is a design question we will face the moment an Active Path has eight Turns: sum, mean, best, or last.
- **A calibration pass with mandatory disconfirming evidence** as a second stage, *after* per-criterion scoring — architecturally compatible with our Per-Rubric-Field verdicts, unlike the steering loop.
- **Personas as context, never as score** — a warning as much as a pattern.
- **The 1–10 band descriptions** as a model for rubric-field anchors; they are plain-language and observable ("can explain *why*", "adapts to novel situations") ([AISA Rubric](https://aisa.to/resources/the-aisa-rubric)).

**Sources for §5**
- [AISA — Methodology](https://aisa.to/methodology)
- [AISA — The AISA Rubric: 5 Dimensions, 11 Criteria](https://aisa.to/resources/the-aisa-rubric)
- [AISA — Quality Audit: Validity, Reliability & Evidence](https://aisa.to/resources/assessment-quality-framework)
- [AISA — Anthropic cross-reference](https://aisa.to/anthropic-fluency-comparison.html)
- [AISA — Terms of Service](https://aisa.to/terms)

---

## 6. Other vendors: what they actually score

The three vendor write-ups already in [reference-platforms.md](./reference-platforms.md) (Adaface, TestDome, Codility) are reused rather than re-researched; what follows adds only the conversation-specific reading.

### 6.1 Codility — deterministic deliverable scoring, transcript as exhibit

Codility's AI-for-Business tasks run inside an AI workspace and score the **written deliverable** with a deterministic NLP engine and a per-task rubric, "explicitly with no generative model in the scoring path, so the same answer always earns the same score"; 5–8 criteria for short tasks, ~12 for long ones; criteria carry graded credit (0 / half / full); a task ships only when concise-but-correct answers score ≥80% ([reference-platforms.md](./reference-platforms.md#codility--ai-for-business--ai-skills-assessment), citing [Codility technical report](https://www.codility.com/lab/ai-skills-assessment-technical-report/)).

The conversation-specific detail is what the report *does with* the transcript: "the full assistant conversation" is shown alongside the score, and "AI insights" quotes the candidate's own prompts ([reference-platforms.md](./reference-platforms.md#codility--ai-for-business--ai-skills-assessment)). In other words, **the conversation is evidence for a human reader, not a scored object**. That is a coherent design and it is the strongest existing precedent for option (c).

Their agreement study is the most useful number in this whole note for our purposes: "engine agreed with 3 expert raters at .77 (experts agreed with each other at .91); a whole-response LLM judge was *repeatable but poorly correlated with experts* — their argument for criterion-level scoring over a holistic verdict" ([reference-platforms.md](./reference-platforms.md#codility--ai-for-business--ai-skills-assessment)). Two findings in one sentence: criterion-level deterministic scoring can approach human agreement, and a holistic judge can be *stable and still wrong*.

Codility's own task-design finding also bears on our Conversation Questions: "most prompt-engineering-style tasks were answerable by an external model from the description alone (7 of 9 prompt-engineering tasks)", so "task design, not scoring, is the hard part" ([reference-platforms.md](./reference-platforms.md#codility--ai-for-business--ai-skills-assessment)).

### 6.2 TestDome — run-and-check, repeated in parallel

TestDome's prompt tasks execute the candidate's prompt against question-specific test data and check the output; because of model non-determinism "the same answer is run several times *in parallel* and marked correct if **at least one** response passes", and free-form outputs are judged by a second LLM prompt with structured JSON output ([reference-platforms.md](./reference-platforms.md#testdome--prompt-engineering-test), citing [TestDome's engineering note](https://blog.testdome.com/how-testdome-automatically-evaluates-prompt-engineering-tests/)). Their scoring formulas are verified and admin-visible, and a question is only valid once its own correct answer scores 100% on its test cases ([reference-platforms.md](./reference-platforms.md#testdome--prompt-engineering-test)).

Conversation-specific reading: TestDome's repeat policy ("pass if any run passes") is deliberately **permissive on the agent side**, and it is the opposite of what a conversation score needs. For a multi-turn Attempt the agent's stochasticity is *inside* the evidence being scored: if the agent happens to hallucinate, the examinee's discernment is being tested; if it happens not to, it is not. Repeat-and-pass is not available to us, which pushes the design toward either a fixed/recorded agent response (a replayable Reference Conversation, which we already have as a Validation instrument) or an explicit statement that agent variance is part of the measured construct.

### 6.3 Adaface — MCQ only

Auto-scored multiple choice, no rubric or LLM judgement public, items checked for leakage and replaced when leaked, radar chart against company and industry averages ([reference-platforms.md](./reference-platforms.md#adaface--prompt-engineering-online-test)). Relevant only as the control case: MCQ is the one format whose determinism and auditability are trivially defensible, and it is also the format the conversation product exists to go beyond.

### 6.4 Other verifiable vendors

I did not find a publicly documented, conversation-native AI-skills assessment with a published rubric other than AISA. One candidate page ("AI Fluency Scoring and Answer Authenticity", `intrvio.com`) was blocked by a bot checkpoint and is not relied on. The three above plus AISA are the verifiable set; anything else would be assertion.

**Sources for §6**
- [reference-platforms.md](./reference-platforms.md) — the repo's existing vendor write-ups, with their own source links
- [Codility — AI skills assessment technical report](https://www.codility.com/lab/ai-skills-assessment-technical-report/)
- [TestDome — How TestDome automatically evaluates prompt engineering tests](https://blog.testdome.com/how-testdome-automatically-evaluates-prompt-engineering-tests/)
- [Adaface — Prompt Engineering Online Test](https://www.adaface.com/assessment-test/prompt-engineering-test)

---

## 7. Methods that bear on scoring a multi-turn session

### 7.1 Rubric and checklist-based LLM judging

- **Anthropic's own guidance** ranks graders: "1. Code-based grading: Fastest and most reliable… 2. Human grading: Most flexible and high quality, but slow and expensive… 3. LLM-based grading: Fast and flexible… **Test to ensure reliability first, then scale**". Its LLM-grading tips: detailed rubrics, "instruct the LLM to output only 'correct' or 'incorrect', or to judge from a scale of 1–5", and "a grader model with thinking on, so that it reasons before it produces an evaluation score" ([Anthropic — Define success criteria and build evaluations](https://platform.claude.com/docs/en/test-and-evaluate/develop-tests), read via reader proxy; this page is region-blocked from this environment).
- **G-Eval** established the chain-of-thought + form-filling pattern for LLM judges and reported a Spearman correlation of 0.514 with human judgement on summarisation, "outperforming all previous methods by a large margin" — while flagging "the potential issue of LLM-based evaluators having a bias towards the LLM-generated texts" ([arXiv:2303.16634](https://arxiv.org/abs/2303.16634)).
- **CheckEval** is the strongest published argument for the per-criterion binary verdict we already use. It attributes "rating inconsistencies, with low agreement and high rating variance across different evaluator models" to "subjective evaluation criteria combined with Likert scale scoring", and replaces them with "decomposed binary questions". Across 12 evaluator models it "strongly correlates with human judgments", "dramatically improves the average agreement across evaluator models by 0.45", reduces variance, and is "more interpretable because it decomposes evaluation criteria into traceable binary decisions" ([arXiv:2403.18771](https://arxiv.org/abs/2403.18771)).
- **Prometheus 2** is the open-weight counterpart: an evaluator LM that handles "both direct assessment and pair-wise ranking formats grouped with a user-defined evaluation criteria", motivated by proprietary judges' problems of "transparency, controllability, and affordability" ([arXiv:2405.01535](https://arxiv.org/abs/2405.01535)). Relevant if a governance story ever requires a judge we can pin and self-host — which, given that our provenance story names the model id, is not a distant concern.

**The synthesis for us:** the literature supports *many binary verdicts with explicit criteria*, not one scale judgement. That is exactly the shape of our existing Rubric Fields, which means the deferred assessment does not need a new scoring primitive — it needs criteria.

### 7.2 Per-criterion vs holistic, and judge consensus

- **Position bias is real and manipulable.** "The quality ranking of candidate responses can be easily hacked by simply altering their order of appearance in the context"; with ChatGPT as evaluator, Vicuna-13B "could beat ChatGPT on 66 over 80 tested queries". The proposed mitigations — multiple pieces of evidence before rating, balanced-position aggregation, human-in-the-loop for hard cases — are all applicable to a rubric judge that sees Turns in order ([arXiv:2305.17926](https://arxiv.org/abs/2305.17926)).
- **Self-preference is real and measurable.** "LLMs such as GPT-4 and Llama 2 have non-trivial accuracy at distinguishing themselves from other LLMs and humans", and fine-tuning reveals "a linear correlation between self-recognition capability and the strength of self-preference bias" ([arXiv:2404.13076](https://arxiv.org/abs/2404.13076)). Consequence: the judge should not be the model under test, which in our case means the judge model should differ from the Harness Profile's model wherever the score attributes behaviour to the agent's output.
- **Multi-sample and multi-agent aggregation.** MT-Bench reports that "strong LLM judges like GPT-4 can match both controlled and crowdsourced human preferences well, achieving over 80% agreement, the same level of agreement between humans", having first enumerated "position, verbosity, and self-enhancement biases, as well as limited reasoning ability" ([arXiv:2306.05685](https://arxiv.org/abs/2306.05685)). ChatEval applies a multi-agent debate framework on the reasoning that "best practices of human evaluation processes often involve multiple human annotators collaborating" ([arXiv:2308.07201](https://arxiv.org/abs/2308.07201)).
- **Reliability over repeated trials** has a clean formalisation worth borrowing for a conversation score: τ-bench's `pass^k`, which measures an agent's consistency over multiple trials rather than its best run — with the finding that agents "are quite inconsistent (pass^8 < 25% in retail)" ([arXiv:2406.12045](https://arxiv.org/abs/2406.12045)). Our [CONTEXT.md](../../CONTEXT.md) already says conversation consistency "is instead measured across Sessions, by the deferred assessment framework"; `pass^k` is the metric shape that sentence implies.
- **What Codility measured** (already in §6.1) is the cautionary case: a whole-response judge that was repeatable but poorly correlated with experts. Agreement with humans, not self-consistency, is the bar.

### 7.3 Agreement statistics

Nothing in the sources above gives us a number we can adopt; what they give us is the requirement. The Scan sets **Cohen's κ ≥ 0.6** as an initial release threshold and commits to publishing it with each instrument version (§4.6). AISA reports "r = 0.79 between attempts" and "98% in the same or adjacent tier" as a *vendor claim* (§5.5). Codility reports .77 engine-vs-experts against .91 expert-vs-expert (§6.1). For a multi-rater, multi-criterion design the relevant family is: κ or weighted κ for categorical verdicts, ICC for continuous scores, and generalizability theory when the facets (rater, task, occasion, criterion) are to be decomposed. Krippendorff's alpha is the standard tool when raters are missing or the scale is ordinal ([Krippendorff, *Computing Krippendorff's Alpha-Reliability*](https://repository.upenn.edu/asc_papers/43)).

The practical rule the evidence supports: **state the agreement coefficient, the sample it was computed on, and the number of raters, before letting a rubric version near Ready** — the same way a Harness Profile version is named.

### 7.4 Conversation-based assessment and evidence-centred design

This is the education-research line that has actually built and scored conversational assessments, and it is the most directly analogous body of work to our problem.

- **Evidence-Centred Design (ECD)** is the standard method for building an assessment so that the evidence collected bears on the construct claimed. ETS's brief introduction is the canonical short reference: Mislevy, Almond & Lukas, *A Brief Introduction to Evidence-Centered Design*, ETS Research Report RR-03-16 (2003) ([ETS](https://www.ets.org/research/policy_research_reports/publications/report/2003/hsgs.html)).
- **Conversation-based assessment (CBA)** gives a learner "opportunities to converse with one or more artificial agents about a given domain" to elicit evidence "that may not be captured by traditional assessments"; ETS's comparison of a knowledge-engineered CBA with a prompt-engineered LLM CBA found the LLM version produced "more complex conversations" and richer mixed-initiative dialogue, but that "the potential number of conversational paths and turns is exponential with PE and therefore present a challenge for scoring that did not exist in the original KE CBAs" — and its discussion states "We must also determine a method for scoring these conversations" ([Forsyth, Zapata-Rivera, Graf & Jiang, EDM 2024](https://educationaldatamining.org/EDM2024/proceedings/2024.EDM-posters.100/index.html)).
- That paper's structure mirrors ours closely: a designed scenario, an agent, a bounded conversation, and evidence extracted afterwards. Its finding is the warning: **branching is what makes a conversation good evidence and hard to score**. Our branching (edit/regenerate) multiplies paths in the same way; the Active Path is what tames it, which is an argument for the existing design rather than against it.

**The design lesson from ECD** is that a score is only defensible if the chain *construct → evidence → task* is written down. In our vocabulary: the rubric field must name the construct, the Active Path must contain the evidence, and the question's materials/harness must make that evidence *likely* — which is precisely what the Index's artifact effect warns us can fail.

### 7.5 Standards

- **The *Standards for Educational and Psychological Testing*** (AERA/APA/NCME, 2014) is the reference document for validity, reliability/precision and fairness; it is now **open access**, with the 2014 English edition downloadable in full ([testingstandards.net](https://www.testingstandards.net/open-access-files.html)). Its own account of the 2014 revision includes a new chapter on fairness, and it names "the tension between the use of proprietary algorithms and test users' need to evaluate complex applications in areas such as automated scoring of essays … and computer-based testing" as a major technology issue ([testingstandards.net — About](https://www.testingstandards.net/about.html)). That sentence names the exact tension our governance positioning responds to: an opaque automated score is a recognised problem in the Standards, not merely a commercial inconvenience.
- **ISO 10667** is the work-and-organisational assessment standard, in two parts: **Part 1** sets "requirements and guidance for clients working with one or more service provider(s) to carry out the assessment of an individual, a group or an organization for work-related purposes", covering the needs and rationale for assessment, the conditions of use, decisions about approach, competence of persons involved, and "the decisions about the access, use and storage of assessment results and subsequent reports"; **Part 2** covers the service provider. Annex B explains "validity, reliability, fairness, standardization" ([ISO 10667-1:2020, abstract via SFS](https://store.sfs.fi/en/iso-10667-1-2020); the `iso.org` page itself is Cloudflare-blocked from here).
- Note that AISA cites "ISO 10667 (2011)"; the current edition is **2020** (published 10 November 2020, replacing the 2011 edition), which is the one to cite ([SFS record](https://store.sfs.fi/en/iso-10667-1-2020)).

**Why both matter to a Conversation Question:** ISO 10667-1 puts obligations on the *client* — the employer — not only on us, including how results may be accessed and stored. Our frozen evidence snapshot, provenance and "no score without a rubric version" are the artefact that makes those obligations answerable. The 2014 Standards give the vocabulary for the argument: is the inference valid for the *use* (a development conversation, a promotion decision), and is the score fair across groups.

**Sources for §7**
- [Anthropic — Define success criteria and build evaluations](https://platform.claude.com/docs/en/test-and-evaluate/develop-tests)
- [G-Eval (arXiv:2303.16634)](https://arxiv.org/abs/2303.16634) · [CheckEval (arXiv:2403.18771)](https://arxiv.org/abs/2403.18771) · [Prometheus 2 (arXiv:2405.01535)](https://arxiv.org/abs/2405.01535)
- [Judging LLM-as-a-Judge / MT-Bench (arXiv:2306.05685)](https://arxiv.org/abs/2306.05685) · [Large Language Models are not Fair Evaluators (arXiv:2305.17926)](https://arxiv.org/abs/2305.17926) · [LLM Evaluators Recognize and Favor Their Own Generations (arXiv:2404.13076)](https://arxiv.org/abs/2404.13076) · [ChatEval (arXiv:2308.07201)](https://arxiv.org/abs/2308.07201)
- [τ-bench (arXiv:2406.12045)](https://arxiv.org/abs/2406.12045)
- [Mislevy, Almond & Lukas — A Brief Introduction to Evidence-Centered Design (ETS RR-03-16)](https://www.ets.org/research/policy_research_reports/publications/report/2003/hsgs.html)
- [Forsyth et al. — Complex Conversations: LLM vs. Knowledge Engineering Conversation-based Assessment (EDM 2024)](https://educationaldatamining.org/EDM2024/proceedings/2024.EDM-posters.100/index.html)
- [The Standards for Educational and Psychological Testing (open access)](https://www.testingstandards.net/open-access-files.html) · [About the 2014 revision](https://www.testingstandards.net/about.html)
- [ISO 10667-1:2020 (abstract)](https://store.sfs.fi/en/iso-10667-1-2020)
- [Krippendorff — Computing Krippendorff's Alpha-Reliability](https://repository.upenn.edu/asc_papers/43)

---

## 8. Structured evaluation of the options

### 8.1 Which 4D sub-competencies a fixed-harness conversation can actually evidence

Before comparing options, the constraint that shapes all of them: of the framework's twelve sub-competencies, only some can be evidenced by an Active Path produced under a harness the examinee did not configure. This table is my analysis, grounded in the definitions in §2.2 and the observability evidence in §3–4; it is the single most decision-relevant artefact in this note.

| Sub-competency | Evidenced by an Active Path? | Why |
| --- | --- | --- |
| Delegation — Problem Awareness | **Yes** | the opening Turns show whether goal, context and constraints were stated before work began |
| Delegation — Platform Awareness | **No, by construction** | the Harness Profile fixes the model, tools and Skills; the examinee cannot choose or demonstrate tool fit |
| Delegation — Task Delegation | **Partly** | the examinee can say "I decide X, you produce Y", but cannot change the split of tools; only the conversational split is visible |
| Description — Product | **Yes, strongly** | format, audience, tone, exclusions and examples are all in the Turns (the six most common Index markers) |
| Description — Process | **Yes** | steps, checkpoints and "ask me first" instructions appear or do not |
| Description — Performance | **Partly** | the collaboration posture can be requested, but the agent's persona is authored by the platform |
| Discernment — Product | **Yes, with a caveat** | corrections and verification requests are visible; silent verification against the examinee's own knowledge is not (Index limitation) |
| Discernment — Process | **Yes** | challenging a flawed premise or asking for reasoning is directly visible |
| Discernment — Performance | **Partly** | whether the examinee notices a poor interaction style and changes it is visible over Turns |
| Diligence — Creation | **Partly** | what the examinee pastes into the chat is visible (data sensitivity); ethics and bias reasoning usually is not |
| Diligence — Transparency | **No** | disclosure happens to third parties outside the conversation (Scan R5) |
| Diligence — Deployment | **Partly** | verification requests are visible; whether the examinee verified before submitting is not, unless the Submission says so — which is a claim |

Read across: a Conversation Question can evidence **five sub-competencies well, five partly, and two not at all** (Platform Awareness and Transparency). That is a smaller claim than "the 4D framework is assessed", and a governance product should make the smaller claim.

### 8.2 The options

**Table A — what each option measures and how it scores**

| Option | What it measures | Unit of evidence | Scoring method | Determinism / auditability |
| --- | --- | --- | --- | --- |
| **(a) Platform-native 4D rubric** — admin-authored Rubric Fields derived from the 4D sub-competencies, scored by the existing Judging Pipeline over the Active Path | the behaviours we choose to name, per Rubric Field | per-Turn user text (+ Submission) mapped to fields | per-criterion binary/ordinal judge verdicts, weighted to dimensions and bands | deterministic *input* (frozen evidence, pinned model ids) but stochastic verdicts; auditable via quotes + rubric version |
| **(b) AISA wholesale** — adopt the 11 criteria, 1–10 anchors, three-layer scoring, dual-track | practice across a person's AI work, elicited by interview | adaptive dialogue with the person | 1–10 per criterion, confidence-weighted, Opus calibration pass | proprietary, unpublished instrument; adaptive questioning means no two attempts share a form |
| **(c) Deterministic deliverable checker** (Codility-style) with the transcript as an exhibit | the quality/correctness of the declared Submission against a per-task rubric | the Submission text/files only | deterministic NLP against criteria with graded credit; no generative model in the path | fully deterministic and replayable; same answer, same score |
| **(d) One holistic LLM judge over the whole conversation** | a global impression of the collaboration | the whole Active Path in one prompt | one verdict or one score from one prompt | stochastic and largely unexplainable; no per-criterion evidence |
| **(e) Hybrid** — deterministic checks (Submission + conversation invariants) plus binary per-criterion judge verdicts over a structured transcript, aggregated | named criteria, some machine-checkable, some judged | each criterion's own evidence slice | binary verdicts → rubric arithmetic → bands; judge never sees a single holistic question | each component's determinism is stated; auditable per criterion; judge variance measurable |
| **(f) Expert-rater panel with LLM assistance** | the constructs as trained humans define them | sampled Attempts read by humans, LLM pre-scores as a first pass | human verdicts, adjudication of disagreements | slow, expensive, and the only source of a ground truth to calibrate against |
| **(g) Adopt the AI Fluency Scan grid** (48 descriptors, L1–L4) and its trace-instrument output contract | a person's level per sub-competency over months | conversation traces + other families | descriptor matching with present/partial/absent + excerpt; cross-family placement; no global score | versioned reference (`4d@2026.09`, `scale@0.5`); but declared *not calibrated* and caps traces at L2 |
| **(h) Harness-derived process metrics** as a scoring layer | process facts, not fluency: branch/regenerate counts, guardrail verdicts, tokens per Turn, latency | Event log and frozen evidence | deterministic computation | fully deterministic and cheap; silent on whether the behaviour was *good* |

**Table B — fit for a governed, multi-turn Conversation Question**

| Option | Requirements it imposes on our Session evidence | Strengths | Limitations | Fit |
| --- | --- | --- | --- | --- |
| **(a) Native 4D rubric** | per-Turn text, Turn order, Active Path ids, Submission; judge must see the harness config to interpret what was possible | uses the existing Judging Pipeline, Rubric Fields and provenance; speakable to buyers in the market's language | inherits every 4D observation gap (§8.1); needs its own calibration; the framework source is NC-licensed | **Retained** — the most defensible content source *if* the rubric is authored, not copied |
| **(b) AISA wholesale** | a live interviewer that adapts and steers; a person's own history; self-report | published rubric, evidence quotes, caps by evidence type, a real psychometric vocabulary | breaks the identical-harness claim (steering, adaptivity); interviews a person, not a task; proprietary and unlicensed for reuse; claims unreplicated | **Ruled out** |
| **(c) Deterministic checker alone** | only the Submission; transcript at most as an exhibit | maximum auditability; Codility reports .77 agreement with experts | makes a Conversation Question indistinguishable from an Open-Ended Prompt with a chat window; cannot see process, iteration, branching or discernment; Codility's own data shows tasks often answerable from the description | **Ruled out as the whole score**; retained as a layer inside (e) |
| **(d) One holistic judge** | the transcript, unstructured | cheap, one call, reads the whole arc | Codility: repeatable but poorly correlated with experts; CheckEval: subjective criteria plus Likert-scale scoring produce high agreement failure and variance; position and verbosity biases; no evidence per claim | **Ruled out** |
| **(e) Hybrid** | a structured transcript with Turn ids, tool calls, artifacts and harness config; a declared Submission; deterministic checks defined per question | each criterion traceable; deterministic where it can be; judge variance measurable; matches the existing per-field verdict model | more machinery per question (two scoring paths, one rubric); aggregation choices must be fixed and versioned | **Best supported by the evidence** |
| **(f) Expert panel** | sampled Attempts and a rating protocol | the only way to produce the agreement statistics that make any of the others defensible | cost and latency; not a production path | **Retained as calibration, not as scoring** |
| **(g) Scan grid** | transcripts *plus* artifact/reflection/situational families; voluntary trace export | the best-developed open descriptor set; versioned reference; evidence rules; κ gate | not calibrated; trace-only caps at L2 (R4) and forbids required trace evidence (R9); reassigns Discernment definitions; framework NC licence | **Retained as an input** to rubric authoring, not as the scale |
| **(h) Process metrics** | the Event log (branching, regenerate, guardrail verdicts, tokens, latency) | deterministic, cheap, genuinely unavailable to (c) | measures the process, not its quality; trivially gameable if scored (ask for more branches) | **Retained as evidence, not as score** |

### 8.3 Why the ruled-out options are ruled out — with evidence

- **(d) holistic judge.** Three independent lines converge. Codility measured a whole-response judge that was "repeatable but poorly correlated with experts" and moved to criterion-level scoring ([reference-platforms.md](./reference-platforms.md#codility--ai-for-business--ai-skills-assessment)). CheckEval attributes low agreement and high variance precisely to "subjective evaluation criteria combined with Likert scale scoring" and fixes it with binary decomposition ([arXiv:2403.18771](https://arxiv.org/abs/2403.18771)). And ADR-0011 had already reached a compatible conclusion from the product side: it rejected adding the type "with a provisional five-dimension score" on the grounds that "the existing dimensions do not map to multi-turn work, and a whole-conversation judge would pre-empt the deferred assessment framework" ([ADR-0011](../adr/0011-conversation-question-type.md)). The research supports the repo's existing instinct, and sharpens *why*: the objection to a holistic judge is not only sequencing, it is reliability.
- **(c) deterministic checker alone.** It fails the product's own reason for the Conversation type. ADR-0011 records that "the existing dimensions do not map to multi-turn work" and that the point of the type is iterative, branching, file-bearing work ([ADR-0011](../adr/0011-conversation-question-type.md)). A checker sees only the Submission, so iteration, branching, correction and discernment — the behaviours the Index found to be far more prevalent in iterative conversations ([Index](https://academy.claude.com/tutorials/the-ai-fluency-index)) — are invisible. It is also the option most exposed to Codility's finding that tasks are often answerable from the description.
- **(b) AISA wholesale.** Four independent failures: (i) the steering loop changes the agent's next message, which is incompatible with an identical harness; (ii) adaptivity means no two examinees take the same assessment, which sacrifices comparability for anti-memorisation; (iii) the construct is a person's practice elicited by interview — the vendor's own mapping says U1 "requires direct probing", and U2/W3 concern tool-landscape knowledge and domain-specific workflows, none of which a fixed task can show; (iv) the terms reserve the methodology and rubric and forbid building a competing product ([Terms §8](https://aisa.to/terms)). The reliability claims that would justify the effort are self-published and unreplicated (§5.5).
- **(f) as the only method.** It is the only route to calibrated agreement, and it cannot be the production path at enterprise volume — which is the same trade-off AISA and Codility both resolved by automating and calibrating separately ([Quality Audit](https://aisa.to/resources/assessment-quality-framework); [reference-platforms.md](./reference-platforms.md#codility--ai-for-business--ai-skills-assessment)).
- **(g) as the scale.** It is not calibrated by its author's own statement, and its evidence rules forbid the two things a conversation-only instrument most needs: placing above L2 (R4) and requiring trace evidence from an employee (R9) ([spec §4, §6](https://aifluencyscan.com/spec)).
- **(h) as a score.** The Scan's own Goodhart warning applies: "Known behaviours can be performed mechanically" ([spec §9](https://aifluencyscan.com/spec)). A metric that rewards branch count will produce branching.

### 8.4 What would change these judgements

Stated so the Lead can see the load-bearing assumptions:

- If our question design cannot reliably *elicit* discernment behaviours (the artifact effect), option (e)'s judge layer has little to score and the design work moves to materials and agent behaviour, not to the scorer.
- If an expert panel cannot reach acceptable agreement (κ ≈ 0.6+) on our rubric fields within a pilot, no option survives — the rubric, not the pipeline, is the problem.
- If the licence position on the 4D framework (NC) cannot be resolved for commercial use, option (a)'s content and option (g)'s grid both need replacement by an internally authored construct vocabulary, and the market language we can use changes.

---

## 9. Synthesis: what is transferable and what is not

| Element | Source | Verdict | Why |
| --- | --- | --- | --- |
| The four competencies and their definitions | Dakan & Feller / Anthropic | **Transferable as vocabulary, with permission** | they are the market's shared language; the source is NC (V1.1 also ND), so commercial use needs the authors' permission and a pinned version |
| The three engagement modes | Dakan & Feller | **Transferable as context** | a mode label per Turn/episode is descriptive and cheap; it explains *why* a score applies, it does not itself score |
| The 24 behavioural indicators | Anthropic (Academy) | **Transferable as the indicator source** | the only published inventory at indicator granularity; use it to author fields, not as a scale |
| The 11 conversation-observable markers and their base rates | Anthropic (Index) | **Transferable as priors, not as levels** | tells us which behaviours are common (poor discriminators) and which are scarce (good discriminators, but often not elicited) |
| "Observable actions and concrete artifacts are more reliable than assumptions about understanding" | Anthropic (Teaching AI Fluency) | **Transferable as a principle** | the justification for scoring process evidence at all, and for capping self-report |
| Outcome / process / reflection as three evidence approaches | Anthropic (Teaching AI Fluency) | **Partially transferable** | we have outcome (Submission) and process (Active Path); reflection would need a new instrument, and shouldn't be simulated by the judge |
| The 48-cell descriptor grid and four levels | AI Fluency Scan | **Transferable with caution** | usable as authored scaffolding; it is a reinterpretation of the framework, uncalibrated, and trace-capped at L2 |
| Descriptor writing rules (observable verb, falsifiable, cumulative levels) | AI Fluency Scan | **Fully transferable** | pure editorial method, no licensing constraint, immediately useful for Rubric Fields |
| Evidence-record fields and version-triple (`framework@`, `scale@`, `instrument@`) | AI Fluency Scan | **Fully transferable** | exactly the provenance shape our governance claim needs |
| "Not elicited" as distinct from "absent" | AI Fluency Scan (R6) | **Fully transferable** | the single most important scoring nuance for a bounded conversation |
| Trace-only cap at L2 (R4) and self-service-only (R9) | AI Fluency Scan | **Not transferable** | both are rules for a voluntary person-level instrument; R9 would forbid employment assessment outright |
| κ ≥ 0.6 release gate and four descriptor checks | AI Fluency Scan | **Fully transferable as a gate** | gives the Ready stage a calibration criterion it currently lacks for conversation |
| Present / partial / absent + mandatory excerpt | Scan and AISA | **Fully transferable** | a concrete judge output contract that makes contestability real |
| Caps by evidence type (demonstrated > described > managed) | AISA | **Transferable as design** | cheap defence against a fluent Submission; the specific caps (≤5, ≤4) are unvalidated vendor numbers |
| Confidence-weighted aggregation (peak + sustained) | AISA | **Transferable as a design question** | forces an explicit, versioned aggregation rule for multi-Turn evidence |
| Second-stage calibration pass with disconfirming evidence | AISA | **Transferable, offline only** | compatible with our Judging Pipeline; incompatible is the real-time steering version |
| Personas | AISA | **Transferable with a hard boundary** | useful as context and development guidance; must never become a score or a label attached to an employee |
| Dual-track steering loop and adaptive questioning | AISA | **Not transferable** | both break the identical-harness claim that the product is built on |
| 1–10 band descriptions | AISA | **Transferable as anchor style** | plain-language, observable anchors; the 1–10 scale itself is unnecessary given our bands |
| Interview-shaped criteria (AI Fundamentals, Tool Landscape, Domain Application) | AISA | **Not transferable** | knowledge elicited by probing, not behaviour in a fixed task |
| Deterministic deliverable scoring with graded credit | Codility | **Transferable as a layer** | the deterministic part of the hybrid; also the release gate (concise-but-correct answers score ≥80%) |
| Whole-response judge as a warning | Codility | **Transferable as evidence** | the measured case for per-criterion verdicts |
| Repeat-and-pass for non-determinism | TestDome | **Not transferable** | agent variance is inside the construct for a conversation, not noise to average away |
| `pass^k` / consistency across sessions | τ-bench | **Transferable as a metric shape** | matches [CONTEXT.md](../../CONTEXT.md)'s intent that conversation consistency is measured across Sessions |
| Evidence-Centred Design (construct → evidence → task) | Mislevy et al. (ETS) | **Transferable as method** | the discipline that makes the "rubric field ⇒ Turn evidence ⇒ question design" chain explicit |
| CBA scoring challenge under branching | Forsyth et al. (EDM 2024) | **Transferable as a warning** | exponential paths are the price of good conversation evidence; the Active Path is the mitigation |
| Validity / reliability / fairness framing | AERA/APA/NCME Standards (2014) | **Transferable as the argument** | and its explicit note on proprietary automated scoring endorses our transparency stance |
| Client and provider obligations for work-related assessment | ISO 10667-1/-2 (2020) | **Transferable as compliance scope** | tells us what an employer-buyer will be asked to show, which our frozen evidence can answer |

**Takeaways for the decision** (findings, not instructions):

1. **The 4D framework is a vocabulary and a pedagogy, not a rubric.** It publishes competencies, sub-competencies and 24 indicators — and no levels (the Scan says so explicitly), no evidence rules and no psychometrics. Any claim that a Conversation score "is the 4D framework" is overreach; the defensible claim is that fields are *derived from* a pinned version of it.
2. **The only large empirical study of AI fluency in conversation measures 11 of 24 indicators and none of Diligence, and says so.** Its base rates are population priors, not standards: iteration at 85.7% will not discriminate an enterprise population, while fact-checking at 8.7% will — but only where the task elicits it.
3. **Conversation evidence alone cannot reach the framework's higher levels.** The Scan's R4 caps trace-only placement at L2, and our fixed harness removes Platform Awareness and Transparency entirely (§8.1). A governed product should score what the Active Path can show and state what it cannot.
4. **AISA is the richest design source and the clearest architectural mismatch.** Its evidence caps, quote-per-score and calibration pass transfer; its adaptive interview and real-time steering break the identical-harness claim that is our differentiator.
5. **The literature converges on many binary criterion verdicts, not one holistic judgement** — which is the shape the repo already has in Rubric Fields, and the shape Codility's measured agreement supports.
6. **Every calibrated figure in this space is either vendor-published or still a target.** AISA's 0.79/98%, Codility's .77 and the Scan's κ ≥ 0.6 *threshold* all point the same way: the number that makes a rubric defensible is the one computed on our own Attempts, with expert raters, before the rubric reaches Ready.

---

## 10. Evidence gaps

What could not be verified, what is marketing, and what would need an experiment or expert calibration.

| Gap | Status | What would settle it |
| --- | --- | --- |
| Whether the 24 indicators can be reliably detected in a *bounded* transcript (rather than a log sample) | **unverified** — Anthropic reports no per-indicator reliability, only classifier-based presence/absence | a coding study: two raters tag the same Attempts against the indicator definitions; report κ per indicator |
| Whether the 11/24 split is a real observability limit or an operational choice | **my inference** from §2.4; not stated by Anthropic | ask Anthropic, or run the experiment above: if raters can see #4/#8/#13/#19/#20 in transcripts, the limit is operational |
| The Index's classifier accuracy | **not published** in the report | nothing available; treat base rates as indicative, not precise |
| AISA's 93% overlap, r = 0.79, 98% tier stability, 1,800/3,000 assessments, 18.5-point overestimation, 4.6/5 audit | **vendor claims** — no instrument, dataset or replication published; the audit is self-scored; the cross-reference miscounts the Index (9 vs 11) | an independent replication, or the vendor publishing item-level data |
| AISA's "4 of 11 criteria have no equivalent in Anthropic's framework" and the 93% | **internally inconsistent** on the vendor's own pages | a published, item-by-item mapping table with a denominator |
| AI Fluency Scan calibration | **explicitly absent**: `"status": "draft, not calibrated"`, "the reference describes, it does not evaluate" | the Scan's own six-week pilot with κ ≥ 0.6 published |
| Whether Scan descriptors match the framework's own documents | **divergent** in Discernment naming and in Creation Diligence's scope (§2.2, §4.9) | a version-pinned reading of the framework's terminology sheet; or the Scan publishing which document it quotes |
| Claude's "monthly recap / Reflect page" of fluency indicators (claimed by the Scan, consumer-only, since July 2026) | **unverified** — not found in the course or support pages read here | check `support.claude.com` directly; the Scan is the only source read for it |
| Codility's .77 / .91 agreement | **vendor-published** in their technical report; methodology not independently replicated | independent audit; but it is the best-documented number in this market |
| TestDome's permissive repeat policy and its false-positive rate | **not published** | their own validation data |
| Whether an LLM judge can apply 4D-style field definitions consistently across Turns | **unverified for this construct**; CheckEval/G-Eval report agreement on generation-quality tasks, not on AI-fluency constructs | a calibration run: 50–100 Attempts, three judges × two runs, expert panel as criterion; report agreement per field and stability across runs |
| Aggregation rule for multi-Turn evidence (sum, mean, peak, last) | **not settled anywhere**; AISA asserts "peak alongside sustained" without publishing the function | decide it explicitly and version it; then test sensitivity (does the band change with the rule?) |
| File-bearing Turns and artifact-producing agents | **our own evidence gap** — [CONTEXT.md](../../CONTEXT.md) records that Conversation Validation does not exercise file-bearing examinee Turns, and the Index suggests artifact conversations depress discernment | a Validation variant that exercises files; and a design experiment on whether artifacts suppress the behaviour we want to see |
| Whether reflection evidence should be collected at all | **open** — the framework says the three approaches together are the most complete picture, but reflection is a separate instrument we have not designed | a product decision informed by whether Delegation/Diligence must be placed (they cannot be, from trace alone) |
| ISO 10667-1/-2 full text | **not read** — the standards are paywalled; only the abstract was available | purchase, or rely on Annex B's summary of validity/reliability/fairness/standardisation; treat as scope-setting, not as a detailed checklist |
| The 2014 Standards' specific standards on automated scoring | **not read in full** — only the site's description of the revision | the open-access PDF is available ([testingstandards.net](https://www.testingstandards.net/open-access-files.html)); a targeted read of the fairness and automated-scoring standards is the obvious next step if a buyer asks |
| Whether the 4D NC licence permits a commercial rubric derived from the framework | **legal question, not researchable here** | legal advice; the Scan's own position is that commercial use "needs the authors' permission" |
| Non-English assessment | **not researched** | the Index found behaviour rates stable across six languages; that is not the same as a rubric being equally valid in translation, which the Standards would require evidence for |

**What is marketing rather than evidence, stated plainly:** AISA's coverage percentages, its reliability figures and its self-audit score; AISA's claim to "go deeper" than Anthropic; the Scan's implicit claim that a 48-descriptor grid is a scale; and any vendor claim that a conversation score is "objective". The two sources that are candid about their limits — the Index's Limitations section and the Scan's "not calibrated" status — are the two whose claims this note relies on most.

---

## 11. Implementation direction

**Added by the Lead.** This section is the decision the research was commissioned for. It takes §8's evidence as given and fits one direction to the platform's actual machinery: the five-dimension scoring envelope frozen by the parity gate, admin-authored Rubric Fields, the asynchronous Judging Pipeline, the execution certificate, and the event log. The target is the Phase 6 **Assessment** framework in [implementation-plan.md](../history/implementation-plan.md) and the deferred scoring in [ADR-0011](../adr/0011-conversation-question-type.md). **The direction below was adopted as design in [ADR-0036](../adr/0036-conversation-assessment-instrument.md) and is built (calibration pending); the canonical instrument catalogue is [conversation-scoring-rubric.md](../conversation-scoring-rubric.md).** This section records the research-era proposal: the pilot cut later reclassified parts of it (the constant documented template, the authored revision, plain-word provenance, and every configured field being required — ADR-0036's pilot-cut amendment).

### 11.1 The decision

**Score a Conversation Attempt with a platform-native, admin-authored rubric over two arms of the existing instrument — the Submission (outcome) and the Active-Path Turns (process) — plus the three efficiency measurements; judge it asynchronously through a new conversation protocol version; and gate it with the same execution-certificate Validation.** This is option **(e) hybrid** from §8.2, with (a) as the content source, (f) as the calibration instrument, (h) as evidence only, and (c) folded in as the deterministic layer where a field is genuinely checkable.

Five properties make it the best fit rather than merely a defensible one:

1. **It reuses the frozen scoring envelope.** The `output` dimension scores the Submission; the `prompt` dimension scores the examinee's Turn inputs across the Active Path; `token_efficiency`, `time_spent` and `execution_time` are the existing engine computations. No new `Dimension`, no new dimension or Attempt column, no new `Attempt` status; the only schema changes are two nullable authoring columns on `rubric_fields` — elicitation (§11.4) and the field's source reference (§11.8). `scoringColumns` maps exactly five fixed dimensions ([`src/lib/engine/attempts.ts:56`](../../src/lib/engine/attempts.ts)); the schema already has one column each ([`src/lib/db/schema.ts:555`](../../src/lib/db/schema.ts)) and the rubric-field dimension check already permits `output` and `prompt` ([`src/lib/db/schema.ts:219`](../../src/lib/db/schema.ts)). The G2 parity boundary for Multiple Choice and Open-Ended is untouched.
2. **It is admin-authored, not developer-authored.** Fields go through the existing Assessment tab, config hash and rubric snapshot, so the operator owns the instrument and the developer owns only the judge engine. That is the app's existing division of labour ([ADR-0024](../adr/0024-admin-owned-question-configuration.md), [ADR-0026](../adr/0026-db-backed-question-configuration.md)).
3. **It is asynchronous like judging.** The Conversation `finalize` already runs inside the finish transaction; it becomes a `scoring` Attempt plus a queued job, exactly as Open-Ended does ([`src/lib/engine/index.ts`](../../src/lib/engine/index.ts), [ADR-0012](../adr/0012-async-judging-via-queue.md)).
4. **It is covered by the certificate.** The Reference Conversation replay gains the assessment step, so a score is only takeable on a configuration whose reference replay was itself judged — the Open-Ended Ready contract ([ADR-0025](../adr/0025-execution-validated-ready.md)) applied to a Conversation. Without this, a conversational number would be the one number the platform cannot explain.
5. **It is opt-in and additive.** A Conversation Question with no rubric fields keeps today's behaviour: unscored, "awaiting assessment". Existing stored Attempts are never re-scored ([ADR-0017](../adr/0017-attempt-policy.md), [ADR-0023](../adr/0023-attempt-policy-snapshots-and-final-score.md)). The offline demo gains scored Conversation Attempts through the engine, with committed judge fixtures, in the pattern already used by the Open-Ended seed ([`src/lib/seed.ts`](../../src/lib/seed.ts)).

From each source the direction adopts exactly what §9 says transfers:

| Source | Adopted | Rejected |
| --- | --- | --- |
| Anthropic 4D / Index / Teaching AI Fluency | the 24-indicator inventory as the **field-authoring source**; outcome + process as the two approaches we can evidence; "concrete artifacts are more reliable than assumptions" as the justification for scoring a task; the 11 Index markers as **priors, not standards** | any claim that the score "is the 4D framework"; reflection evidence simulated by the judge; a person-level placement |
| AI Fluency Scan | R6 "not elicited" as a first-class state; present/absent plus mandatory excerpt; descriptor writing rules; the `framework@ / scale@ / instrument@` version triple; the κ ≥ 0.6 release gate; returning the next descriptor | R4's trace-only L2 cap, R9's self-service rule, the four levels, the 48-cell grid as our scale, the "no global score" output unit |
| AISA | separation of scorer from the agent (already structural in our pipeline); evidence caps (demonstrated > described); one verbatim quote per score; an offline calibration pass with disconfirming evidence; peak and sustained as separate questions | the dual-track steering loop, adaptive questioning, interview-shaped criteria, the 5 × 11 rubric, personas as labels, the 1–10 scale |
| Codility | deterministic scoring of checkable criteria, graded only where a criterion is genuinely graded; the measured argument for criterion-level over whole-response judging | the transcript-as-exhibit-only design; the absence of process evidence |
| TestDome | nothing structurally; its permissive repeat-and-pass policy is the cautionary case, because agent variance is *inside* our construct | repeat-and-pass |
| CheckEval / MT-Bench / position-bias and self-preference work | binary per-criterion verdicts; judge agreement measured, not assumed; a judge model distinct from the model under test | one holistic verdict; position- or verbosity-based grading |
| τ-bench, ECD, 2014 Standards, ISO 10667 | consistency across Sessions as a derived `pass^k`-shaped indicator; construct → evidence → task written down per Question; validity/reliability/fairness as the claim being made | using any of them as a licence for a person-level label |

### 11.2 The claim the platform is willing to make

The direction deliberately makes the **smaller claim** that §8.1 supports. A Conversation Question assesses:

- **well** — Delegation: Problem Awareness; Description: Product and Process; Discernment: Product and Process;
- **partly** — Delegation: Task Delegation; Description: Performance; Discernment: Performance; Diligence: Creation and Deployment (the data-handling and verification-request edge only);
- **not at all** — Delegation: Platform Awareness (the harness fixes the model, tools and Skills) and Diligence: Transparency (disclosure happens outside the transcript, Scan R5).

So the product does **not** display a "4D score", an "AI fluency level", or a persona. A scored Attempt is "Conversation assessment — conversation-observable behaviours plus the declared deliverable", with the product's existing 0–100 dimension scores and 60/80 bands. Copy, dashboard labels and the certificate must carry that narrower construct, and the Question's own assessment description should name which construct groups it targets — the ECD chain written down, not implied.

**Licensing is a build prerequisite, not a footnote.** The framework's prose is CC BY-NC-SA (V1.1 additionally ND) and the Scan's own position is that commercial use needs the authors' permission (§4.7, §9). Therefore: field text is **authored by us**, the framework is cited as a pinned reference (`AI Fluency Framework, Dakan & Feller with Anthropic, V1.1 / course 2025`) with attribution, and no Scan descriptor or AISA rubric text is copied. Legal advice or written permission is an ADR input before the instrument ships to a customer; the internal pilot can proceed with the citation-and-own-text position. This is the one item in §10 the direction cannot close by engineering.

### 11.3 What is scored, and how the arithmetic stays the frozen arithmetic

**Dimensions (existing enum, conversation applicability changed):**

| Dimension | Conversation meaning | Source | Default weight |
| --- | --- | --- | --- |
| `output` (display: *Deliverable*) | the Submission — text plus extracted text of attached Artifacts — against admin-authored delivery fields | the declared deliverable | 35 |
| `prompt` (display: *Conversation*) | the examinee's Turn inputs across the Active Path, against admin-authored process fields | the Active Path | 35 |
| `token_efficiency` | session tokens (including displaced Turns; the real consumption already recorded) vs the Session token limit | engine | 10 |
| `time_spent` | Session start → finish vs the time limit | engine | 10 |
| `execution_time` | summed Agent Under Test latency vs the execution budget | engine | 10 |

The per-type display labels are a small UI change (the enum and columns do not move); `CONTEXT.md`'s **Prompt Scoring** is generalised to "the examinee's prompting behaviour across the Attempt's Active Path" for this type. Defaults live in `DEFAULT_WEIGHTS` ([`src/lib/types.ts:153`](../../src/lib/types.ts)) and `validateWeights` ([`src/lib/scoring.ts:196`](../../src/lib/scoring.ts)) starts enforcing sum-to-100 for Conversation.

**Fields stay binary or counted — no partial grades and no Likert scale.** The evidence is unambiguous that decomposed binary criteria agree better than holistic scales (§7.1), and our `FieldKind` already has exactly the right vocabulary (`boolean`, `count_at_least`, `count_at_most`). A field is a single observable question with a description and a target:

| Construct group | Example field (admin-authored text; not copied) | Kind | Target |
| --- | --- | --- | --- |
| Delegation · Problem Awareness | States the goal, the audience and what a finished result must satisfy before the first work request | `boolean` | 1 |
| Delegation · Task Delegation | States the split of work (examinee decides X, agent produces Y) in at least one Turn | `boolean` | 1 |
| Description · Product | Specifies the deliverable's format and structure, not merely its topic | `boolean` | 1 |
| Description · Product | Provides or requests an example of what good looks like | `boolean` | 1 |
| Description · Process | Sequences a complex request into ordered steps or checkpoints | `boolean` | 1 |
| Description · Performance | Sets the collaboration posture (e.g. challenge the draft, state uncertainty) before friction | `boolean` | 1 |
| Discernment · Product | Requests verification of a load-bearing figure or claim | `count_at_least` | 1 |
| Discernment · Process | Questions a reasoning step or premise that does not hold | `boolean` | 1 |
| Discernment · Performance | Changes the working setup after friction instead of repeating the same request | `boolean` | 1 |
| Diligence · Deployment | Asks for or states a check on the final deliverable before submission | `boolean` | 1 |
| Diligence · Creation | Withholds or anonymises sensitive material the task does not need | `boolean` | 1 |
| Outcome · Deliverable | Includes the required facts/figures for the case | `count_at_least` | This case's brief |
| Outcome · Deliverable | Contains unsupported or invented claims | `count_at_most` | 0 |

Two consequences of the per-field design worth stating, because they replace hidden weighting logic:

- **"Peak" and "sustained" are two fields, not an aggregation parameter.** AISA blends them inside the scorer (§5.3); we express "did it once" and "did it in at least N Turns" as separate admin-authored fields. The arithmetic then stays the frozen `fieldScore` + weight-renormalised mean ([`src/lib/scoring.ts`](../../src/lib/scoring.ts)) with no unversioned constant.
- **A partial demonstration is a zero on a binary field, or a lower count on a counted field.** The judge may not invent a 0.5. If a behaviour needs graded credit, the operator authors two thresholds; that is the same discipline Codility applies to graded criteria (§6.1) without importing its NLP engine.

**Explicit, versioned aggregation rule:** a counted field is the number of Active-Path Turns on which the behaviour is evidenced; a boolean is whether it is evidenced on at least one; a field score is `fieldScore` as today; a dimension is the weight-renormalised mean of its judged fields; a Weighted Total is the weight-renormalised mean of applicable dimensions. Token, time and execution scorers are unchanged. The rule is written in the ADR and in the authoring guidance so a band change from a rubric edit is visible, not mysterious.

The **verbatim default field catalogue** — every dimension, every field's judge-facing wording, kind, target and elicitation status, and the source each row took inspiration from — now lives as a canonical design document: [conversation-scoring-rubric.md](../conversation-scoring-rubric.md). It is the alignment artefact for scoring; this section remains the decision and architecture record.

### 11.4 "Not elicited" is a first-class outcome

*Pilot-cut note: the per-field `elicitation` (required/conditional) declaration this section proposes was retired by #164 — every configured field is required at Validation, and a field is either in the Question's instrument or not. ADR-0036's pilot-cut amendment records the decision; `source_ref` and the `elicited` verdict are unchanged.*

This is the single most important scoring-science fix (Scan R6; §4.4, §9; §10's elicitation gap). A bounded task will not occasion every behaviour — the Index found fact-checking in only 8.7% of conversations and its artifact effect shows polished deliverable conditions *suppress* discernment (§3.3). Scoring absence as zero would punish an examinee for the task's design.

- Add `elicited` to a Conversation field judgement: `true`, or `false` with a reason.
- `elicited: false` → the field is excluded from the aggregate and the surviving field weights renormalise (the engine already renormalises across surviving dimensions; the same rule extends to fields). It is not a zero and not a partial.
- Add a per-field **`elicitation`** declaration in authoring: `required` (the Question claims to assess it, so the task must occasion it) or `conditional` (scored only when the occasion naturally arises). This needs two nullable columns on `rubric_fields`: `elicitation` (default `required`) and `source_ref`, which names the field's authoritative source (§11.8); no other schema change.
- **Ready enforces elicitation.** The Reference Conversation replay is the proof: if a required field comes back `elicited: false` on the reference transcript, the replay fails with the field named ("the Reference Conversation does not elicit field X") instead of the rubric silently scoring everyone at zero. Conditional fields may be absent.
- The certificate requires a judgement for every field: elicited, or not-elicited with a reason. The existing "every field judged" gate ([`src/lib/scoring.ts:245`](../../src/lib/scoring.ts)) extends to this state rather than being weakened.

### 11.5 What the judge sees, and where the evidence comes from

**The Event log is authoritative; the payload is assembled from it** ([ADR-0008](../adr/0008-session-engine-and-event-log.md), [`docs/architecture-session-engine.md:114`](../architecture-session-engine.md)). The frozen `attempts.evidence_json` is the convenience snapshot (ADR-0020) and is used as a cross-check, not the source. This matters because the snapshot omits facts the assessment legitimately needs: displaced-Turn content (ids only), per-Turn writing time, Submission revision history, full tool payloads and the start-time rubric snapshot — all of which are in the log and the projections rebuilt from it.

The conversation judge request carries (protocol §11.6):

- the **pinned** configuration identity and instrument: question title/statement, material text (disclosed Material Items, extracted text), Capabilities and Harness limits as they were at Session start — the judge must know what was possible before it can say what was chosen;
- the **Active Path** as ordered Turns: `turnId`, `seq`, examinee input, agent output, per-Turn tokens and latency, tool calls, artifact ids;
- **branch activity** as counts only (`branch_created` edits/regenerations, displaced Turn count) — context for revisions, never judged text;
- the **Submission**: text, plus the extracted text of attached Artifacts (the judge cannot open a DOCX; extraction already exists, [ADR-0029](../adr/0029-document-extraction-port.md));
- the guardrail verdicts;
- the **rubric fields** with labels and descriptions.

It does **not** carry the Reference Conversation, the judging model's own prior outputs, other examinees' data, or the rubric in any form an examinee could see. The judge treats the transcript as data, never as instructions — examinee text is untrusted input, and the deferred injection screening ([#37](https://github.com/HellfireSam/AI-Skill-Scanner/issues/37)) does not remove that obligation.

### 11.6 Protocol version 3 and the pipeline

The judge worker remains judge-only and standard-library-only. The v2 shape cannot carry a conversation: it caps `agentOutputs` at five ([`workers/judge/judge_engine.py:222`](../../workers/judge/judge_engine.py)) and has a single `prompt` block. Version 3 is a superset, not a fork; `src/lib/judge/protocol.ts` already reserves the case ("Empty for Conversation judging later", [`protocol.ts:55`](../../src/lib/judge/protocol.ts)).

```
Request  { protocolVersion: 3, questionKey,
           context: { statement, materialsText, capabilities, limits,
                      provenance: { configurationVersion, harnessHash, configHash,
                                    materialHash, modelId } },
           conversation: { turns: [{ turnId, seq, examineeInput, agentOutput,
                                     tokens, latencyMs, toolCalls, artifactIds }],
                           branchActivity: { edits, regenerations, displacedTurns },
                           submission: { text, artifactTexts: [{ name, text }] },
                           guardrailVerdicts },
           promptFields: [...], outputFields: [...],
           judgePasses: 1..3,
           llm: { ... } }

Response { protocolVersion: 3, ok: true,
           judged: [{ promptValues: { key: { value, evidence, elicited, turnIds, quote } },
                      outputValues: { key: { value, evidence, elicited } },
                      agreement: { key: "2/3" }, judgeTokens, judgeDurationMs }],
           warnings: [] }
```

- **One judged entry** — the Attempt is one unit; per-field evidence carries the Turn anchor and mandatory quote. Binary/counted values only; `elicited` as §11.4; `agreement` when `judgePasses > 1`.
- **Queue and transaction.** Reuse `judge.run`, its stately key, retry/backoff, timeout, DLQ, secret-stripping and the transaction join ([`src/lib/queue/judge.ts`](../../src/lib/queue/judge.ts), [`src/lib/judge/index.ts`](../../src/lib/judge/index.ts)). The Conversation `finalize` returns a deferred outcome, the Attempt is created in `scoring` with the rubric snapshot and null result, and the job is enqueued in the same transaction as `session_finished` — the same guarantee Open-Ended already has.
- **Idempotency.** Reuse `sessions.judge_status = 'pending'` as the apply gate and the session-keyed stately job: a Session has exactly one offline judging job, and "the judge is working" is what assessment is. Do not add a parallel status column in this phase; split only if parallel jobs arrive.
- **Application.** `applyJudgeOutcome` (or a conversation sibling sharing the same math) scores against the **rubric snapshot**, not the live Question ([`src/lib/engine/index.ts:328`](../../src/lib/engine/index.ts)), writes the five dimension columns and `weighted_total`, stores `result_json` with the per-field evidence including turn anchors and agreement, flips the Attempt to `scored`, and appends `judging_started` / `judging_completed`. Terminal failure → `failed` + error, never a fabricated score; the retry and stale-sweep paths already exist.
- **Cost is bounded and recorded.** Judge tokens and duration are recorded like agent usage; `maxCalls` and the hard timeout apply. The pass count is a per-Question or deployment setting, not unbounded.
- **Judge model.** Today agent and judge resolve through the same catalog model ([ADR-0030](../adr/0030-provider-model-catalog.md)); same-model judging is a measured self-preference risk (§7.2). Make the judge Model a deployment-level choice, record it in `result_json` and the certificate, and prefer a different model family where the catalog offers one. Do not block the first slice on it; do not claim calibrated bands without it.

### 11.7 Validation and the execution certificate

A scored Conversation must satisfy the same contract Open-Ended does, or the platform's central claim ("a number without its evidence and configuration is a claim, not a measurement") becomes false for the newest Question Type.

In the `validation.run` Conversation branch ([`src/lib/conversation-validation.ts`](../../src/lib/conversation-validation.ts)):

1. replay the Reference Conversation through the harness as today;
2. run the same v3 assessment over the replayed transcript and the script's declared Submission;
3. require a judgement for every field — elicited, or not-elicited with a reason — and require every **required** field to be elicited (the elicitation proof, §11.4);
4. store the field judgements, the **Reference Score** (weighted 0–100) with the existing drift flag, the judge model string, judge protocol version and judge agreement in the certificate (`validations.results_json` / `expectations_json` already hold per-case rows and shape; conversation case rows already exist as `turn-N`). The Reference Score is **recorded, reported and drift-tracked, never gated on**;
5. include **judge identity in the fingerprint.** A Question without `judge.py` currently hashes the literal `"generic-judge"` ([`src/lib/repository.ts:761`](../../src/lib/repository.ts)), so editing the shared conversation judge would silently keep Ready. Put the conversation judge identity (engine version + protocol version + judge model catalog id) into the validation's existing `pipelineHash` and compare it in the Ready derivation ([`src/lib/readiness.ts`](../../src/lib/readiness.ts)) — no migration, and a judge change re-baselines honestly.

**No score threshold gates Ready** (decision taken 4 December 2026). A high-water mark on the Reference Score — the TestDome/Codility pattern — is not usable here while the agent and the judge are both non-deterministic: it would make readiness flaky, block legitimate rubrics on a lucky or unlucky replay, and turn the Reference Score into the full-marks oracle ADR-0025 deliberately retired. Ready therefore rests only on non-score conditions: the replay completed, every field was judged (with elicitation satisfied for required fields), and the configuration, harness, model and judge identity match the certificate. A later phase can add a **soft warning** from drift (e.g. "the Reference Score moved more than X since the last certificate") without making a Question unready; that keeps the option open without importing a gate now.

A Conversation Question with **no rubric fields** keeps today's behaviour: structural validation only, Attempts unscored, "awaiting assessment". This is what makes the phase additive and lets the seeded demo question migrate at its own pace. The certificate aside, the Register and the Config View must show which mode a Question is in, and must state that the Reference Score is a baseline, not a pass line.

### 11.8 Authoring, task design and the ECD chain

Scoring process behaviour only works if the task occasions it. The direction therefore treats task design as part of the instrument, not as content.

**How much of the rubric can be sourced.** The short answer: nearly all of the *method* and most of the *process field content* can be traced to authoritative sources; very little of the *task-specific content* can; and the *weights, targets and thresholds* are local by definition. The order of authority is: **Anthropic first-party** (the pinned 4D framework and the 24-indicator inventory) for construct and indicator content → **independent open reference** (the Scan) for rules, descriptor-writing method and vocabulary → **standards and psychometrics** (AERA/APA/NCME, ISO 10667, the LLM-judge literature) for validity, reliability and calibration → **vendor cases** (Codility, TestDome, AISA) for task and scoring *patterns*, not rubric text. The US DOL AI Literacy Framework, the Turing AI Skills for Business framework and EU AI Act Article 4 are **programme-level** references (workforce literacy, buyer compliance), not turn-level rubric content, and should be cited that way if a buyer asks.

| Rubric layer | Authoritative source | How much can be sourced | What must be local |
| --- | --- | --- | --- |
| Which behaviours to assess | 4D framework V1.1 sub-competencies and the 24-indicator inventory (Anthropic, pinned); the 11 Index markers as prioritisation priors | **almost all of the candidate list** — 24 indicators cover the space; the Index orders them by observability | which subset this Question targets, and the explicit exclusion statement (§11.2) |
| The field sentence a judge applies | indicator "what it sounds like" language; Scan descriptor writing rules; AISA anchor style as a model | **roughly 60–80% of process fields** can open from a published indicator and be rewritten to our template; the rest are platform-specific composition | wording we own (licence), task-specific detail (the planted flaw, the required facts), and every threshold |
| Field targets and thresholds | nothing normative exists; Index base rates are population priors, not standards | **low** — base rates can inform prioritisation, not pass marks | all targets, set per Question and validated by κ |
| Judge evidence rules and output contract | Scan R6 and evidence families; AISA evidence caps and quote-per-score; CheckEval binary decomposition; ECD | **all of the method** | implementation, prompt hardening and the aggregation rule |
| Task and item design | Codility task patterns, TestDome's output contract, AISA's scenario shapes, the Scan's gesture structure | **patterns and checklists fully; case content not at all** | materials, planted flaws, expected facts, harness sequencing |
| Weights, bands and the composite | product decision; AISA's weights are not transferable and the Scan rejects a global score | **none** | every weight, band boundary and sensitivity decision, calibrated locally |
| Validity, reliability, fairness and compliance framing | the 2014 Standards, ISO 10667-1/-2:2020, EU AI Act Article 4 as buyer context, the κ ≥ 0.6 gate | **the whole method and the claim vocabulary** | doing the calibration on our own Attempts and publishing the result |

For a typical ten-field Conversation rubric this means, as an estimate rather than a measurement, about **6–7 process fields traceable to a published indicator**, **2–3 deliverable fields authored for the case**, **100% of the judging method sourced**, and **all weights and thresholds local**. That is the right shape: start from authoritative constructs and rules, never from zero, and keep the case-specific and numerical decisions where they can be calibrated.

**Sourcing policy, to be enforced by the authoring surface:**

- **Every field carries a plain-word `source_ref`**, e.g. `Anthropic's 4D Framework · Description #5` (indicator 5, "build on previous exchanges"), `Anthropic's 4D Framework · Description`, `Scan evidence rule R6`, or `This case's brief`. A field with no external source is permitted but must be recorded as `Self-designed` and is the first candidate for review. Legacy machine-tag values are resolved to these words and are never shown raw. The reference travels with the configuration version and the certificate, so "this rubric is grounded in framework X" becomes an auditable claim rather than a sticker.
- **A source is necessary, not sufficient.** A field that cites an indicator but fails κ is rewritten or dropped; the calibration record is the proof, the citation is the provenance.
- **Licensing shapes what can be copied, not what can be cited.** Own the field wording; do not copy CC BY-NC-SA/ND framework prose, Scan descriptors or AISA rubric text. The Scan's descriptor layer is CC BY 4.0 and may inform authoring with attribution, but it is `draft, not calibrated` and built on the NC framework. The US DOL framework is public US government guidance ([TEN 07-25](https://www.dol.gov/agencies/eta/advisories/ten-07-25), 10 February 2026, verified); the Turing AI Skills for Business framework is in national consultation (v3) and its site is all-rights-reserved ([Turing](https://www.turing.ac.uk/skills/collaborate/ai-skills-business-framework)) — cite, do not copy; EU AI Act Article 4 ([AI Act Service Desk](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-4), verified) is a duty on employers to support staff AI literacy and a reason enterprises buy assessment, not a source of fields.
- **Do not let programme-level frameworks expand the Attempt-level construct.** DOL's 25 sub-competencies, Turing's four personas and the AI Act's literacy duty describe organisation-level programmes. Mapping a Question's fields to them is useful for a buyer deck or a coverage matrix, and it must not smuggle AI-fundamentals or tool-landscape items into a fixed-harness conversation, which cannot evidence them (§11.2).

The field-authoring rules then follow:

- **Write the chain down.** The Question's assessment configuration names the construct groups it targets; each field's description names the evidence the judge should look for in a Turn. That is ECD's construct → evidence → task chain ([§7.4](#74-conversation-based-assessment-and-evidence-centred-design)) made explicit in the authoring surface rather than in a developer's head.
- **Plant something to discern.** A scored Conversation's Materials include at least one load-bearing claim that is wrong, missing or unsupported, so Discernment fields have an occasion. This is what makes the difference between a conversation question and a chat-quality question. The Index's artifact effect is a design warning: handing the examinee a polished Files Out deliverable before the verification Turn suppresses exactly the behaviour being scored (§3.3) — sequence Materials and Turns so the examinee must evaluate before the final artifact is produced.
- **The Reference Conversation must exercise the required fields.** It is the elicitation proof and the Reference Score baseline; a reference that never verifies a claim cannot validate a verification field (§11.7).
- **Descriptor writing rules** (Scan §4.2, fully transferable): one sentence, one observable action with "the examinee" as subject, no adverb of degree, falsifiable on a real Attempt, no product or version named, each field clearly distinguishable from its neighbours. Fields that divide raters are rewritten, not kept.
- **Start small.** Six to ten fields across at most four construct groups, weighted so no single field dominates, is a better first instrument than a 40-field inventory — AISA's own reported experience that eleven criteria was the reliability sweet spot is a vendor claim, but its reasoning (adjacent criteria become subjective) is sound (§5.2). The operator can add fields; the certificate re-runs on save.
- **Never show the rubric.** Not in the Examinee View, not in Materials, not in the Agent Under Test's system prompt. A known rubric is performable mechanically (the Scan's own Goodhart warning, §8.3).
- **Optional deterministic checks stay developer-owned.** Where a delivery field is genuinely machine-checkable, the optional per-Question `judge.py` already permits a deterministic check ([`docs/pipeline-contract.md:15`](../pipeline-contract.md)); admin-authored deterministic field kinds are a later slice, not this one, because they add an authoring surface the pilot has not needed.

### 11.9 Surfaces

| Surface | Change |
| --- | --- |
| **Session report** | keep the frozen Conversation evidence; add the stored dimension entries with per-field evidence — Turn anchor, quote, elicited flag, agreement — the same "number with its evidence" pattern as Open-Ended. The plate currently keys its stamp on Question Type ([`src/components/report/SessionReport.tsx:56`](../../src/components/report/SessionReport.tsx)); it must key on Attempt status so a scored Conversation prints its result. |
| **Employee View** | scored Conversation Attempts show dimension breakdown and band; a `scoring` Attempt shows an "assessing" state; legacy `unscored` Attempts keep "awaiting assessment". Final Score under the Attempt Policy then applies with no special case. |
| **Dashboard / analytics** | `listAttemptFacts` already admits only `scored` + `weighted_total` ([`src/lib/repository.ts:1588`](../../src/lib/repository.ts)), so scored Conversations enter distributions, dimension averages and bands with no query change; `unscored` stays the awaiting count. Copy and the per-Question record distinguish scored from awaiting. |
| **Admin View** | the Assessment tab becomes available for Conversation (today hidden, [`src/components/config/ConfigEditor.tsx:173`](../../src/components/config/ConfigEditor.tsx)); the API stops dropping Conversation fields ([`src/lib/question-input.ts:74`](../../src/lib/question-input.ts)); the certificate aside shows Reference Score, agreement and elicitation result. |
| **Configuration Register / Platform record** | show the Question's assessment mode (scored instrument vs awaiting assessment) and the judge model, as the Register already shows effective model and certificate state. |
| **Copy and docs** | a truth pass, listed in §11.11. |

**Consistency across Sessions** gets specified now and built later, as `CONTEXT.md` already intends. The metric shape is `pass^k`-like (§7.2): per employee per Question, the proportion of scored Attempts whose dimension scores stay within a declared band, plus the dispersion of each dimension — shown as a development indicator on the dashboard, never a dimension, never part of the Final Score, never a label on a person. Attempt Policy retries are the trajectory evidence for that indicator (first Attempt versus latest Attempt under the Question's aggregation rule), read as development evidence and never folded back into a stored score.

### 11.10 Calibration and the release gate

The instrument is not ready to be called calibrated when the code merges. The sequence, cheapest first:

1. **Judge self-agreement.** `judgePasses` 2–3 (judge passes, not agent runs — the examinee's Turns are fixed), majority per field, disagreement recorded per field and Attempt. This is a stability check, not validity.
2. **Reference stability.** Re-run the certificate across days and models; record the Reference Score spread per field.
3. **Human calibration — the release gate for the *claim*, not for Ready.** Two raters score a sample of stored Attempts against the same fields; report percent agreement and Cohen's κ per field and per construct group. The Scan's initial **κ ≥ 0.6 between two independent raters** is the starting bar (§4.6); fields below it are rewritten or dropped before the instrument is advertised. This is option (f) doing the work no automated scorer can do, and it is the same move Codility describes (§6.1, §9). It governs whether the pilot may call its bands calibrated; it never blocks a Question from being taken, and it is not a Reference Score threshold.
4. **Judge-model separation** as soon as the catalog makes it cheap; record the judge model in every certificate and result (§11.6).
5. **Publish the numbers with the instrument version.** A per-Question **instrument status** (calibrating / calibrated) and the agreement table belong beside the Reference Score; the Scan's version triple is the model (§4.8). Until step 3 passes, bands are shown as the product's normal measurement but labelled with the instrument status, not presented as a certified assessment.

The platform must never infer a persona, a "type", or a hiring recommendation from a Conversation Attempt. That is AISA's product shape, not ours, and §9 marks it transferable only with a hard boundary.

### 11.11 Delivery sequence, gates and documentation truth pass

Each slice is offline-testable with no provider key, matching the repo's convention ([`docs/testing.md`](../testing.md)).

| Slice | Work | Gate |
| --- | --- | --- |
| **1. Protocol v3 + conversation judge** | `src/lib/judge/protocol.ts`, `workers/judge/{main,judge_engine}.py`, judge fixtures, prompt hardening | `test:conversation-assessment`: offline fixture replay, coverage validation, `elicited` handling, agreement, injection-resistance cases |
| **2. Engine scoring path** | Conversation `finalize` → `scoring` Attempt + queued job; apply / failure / retry / stale sweep; `judge_status`; scoring math reuse | `test:engine` / `test:conversation` extended; G3 projection rebuild still green; a recorded conversation scores through the engine |
| **3. Instrument wiring** | Conversation fields in API + Assessment tab; the two authoring columns (`elicitation`, `source_ref`); config hash/rubric snapshot; `applicableDimensions` and default weights; analytics/Employee View/dashboard conditions | `test:scoring` (existing types unchanged), `test:configuration`, `test:analytics`; G2 parity untouched |
| **4. Certificate** | `conversation-validation.ts` assessment step; Reference Score + drift; `pipelineHash` judge identity; Ready branch | `test:validation`, `test:readiness`: a replay with an unelicited required field fails; judge change drops Ready |
| **5. Surfaces** | Session report, employee copy, dashboard copy, register, authoring guidance | `test:session-report`, `test:workspace`, e2e journey extension |
| **6. Calibration + ADR + docs** | re-judge/agreement script, human worksheet, instrument status; ADR-0033; seed the demo question's fields and one or two scored Conversation Attempts with committed judge fixtures | calibration script runs offline; seeded arithmetic in docs updated |

**Documentation truth pass** is part of the work, not cleanup: `CONTEXT.md` (**Assessment**, **Awaiting assessment**, **Prompt Scoring**, add **Not elicited**, **Judge agreement**, **Instrument calibration**), `PRODUCT.md` (remove "Conversation scoring out of scope" and state the narrower construct), `docs/architecture-session-engine.md` §10/§15/§19, `docs/implementation-plan.md` Phase 6 and status table, `docs/pipeline-contract.md` (protocol v3), `docs/testing.md`, `README.md` and `HANDOFF.md`. The repo's doc-truth convention makes this a merge condition ([`docs/implementation-plan.md:72`](../history/implementation-plan.md)). A new **ADR-0033 — Conversation assessment: instrument, protocol v3 and certificate** records the decision, the aggregation rule, the elicitation rule, the licence position and the calibration gate.

### 11.12 Rejected alternatives, briefly

The full evidence is in §8.2–§8.3; the short form the ADR should carry:

- **AISA wholesale** — breaks the identical-harness claim through steering and adaptivity, assesses an interview about practice rather than a task, and its terms reserve the rubric and methodology for a commercial licence (§5.7). Rejected.
- **The AI Fluency Scan scale** — explicitly "draft, not calibrated"; trace-only capped at L2 by its own R4; R9 would forbid required assessment; the person-over-months unit is not an Attempt (§4.4, §4.5). Rejected as a scale; adopted as rules and vocabulary.
- **One holistic LLM judge** — repeatable but poorly correlated with experts in the one measured case, unexplainable per criterion, vulnerable to position and self-preference bias (§7.1–§7.2). Rejected.
- **Deterministic checker alone** — cannot see process, and Codility's own finding that description-only tasks are often answerable from the description makes it fragile (§6.1). Retained only as a layer for checkable fields.
- **Submission-only** — collapses Conversation into a slower Open-Ended question and discards the multi-Turn evidence the platform uniquely owns. Rejected.
- **Whole-tree assessment** — rewards work the examinee cannot see or navigate and lets one edit change the denominator (ADR-0020). Rejected; the tree stays evidence.
- **Process metrics as a score** — branch counts, token ratios and guardrail counts are deterministic but score the process, not its quality, and are trivially gameable (§8.3). Retained as evidence and as the consistency indicator.
- **Keeping Conversation unscored indefinitely** — contradicts the product's Phase 6 and leaves the eight seeded Attempts as the only permanent evidence. Retained only as the fallback for Questions with no rubric fields.

### 11.13 Risks and open questions to carry into the ADR

- **Licence.** NC/ND framework prose, a Scan layer that is CC BY 4.0 but built on it, and AISA terms that reserve its rubric. Own the field text; get legal advice or permission before external customers (§11.2).
- **Elicitation failure is the construct risk, not the judge risk.** If the materials and Reference Conversation do not occasion discernment, the judge has nothing to score and the score measures compliance with a task. The validation gate catches the reference case; the calibration study catches the population case.
- **The artifact effect.** Files Out makes polished outputs easy; the Index measured discernment falling when artifacts appear. Sequence the task so evaluation happens before production (§3.3).
- **Judge bias and stability.** Position/order, verbosity, self-preference and non-English invariance are all documented risks (§7.2, §10). Mitigations: chronological order because temporality is the construct (not shuffled comparison), quotes per verdict, judge model separate, agreement recorded, calibration by humans.
- **Cost.** N Turns × F fields × P passes; bounded by `judgePasses`, `maxCalls`, timeouts and token budgets; exposed per Attempt like agent usage.
- **Late assessment and the derived Final Score.** `resolveFinalScore` is time-of-read ([`src/lib/attempt-policy.ts:39`](../../src/lib/attempt-policy.ts)), so a late score can change a dashboard Final Score without rewriting an Attempt. That is correct for the policy model but must be documented for operators.
- **Preview Sessions stay unscored** in this phase (ADR-0014). The admin's instrument check is the certificate replay; previewing the exact score experience is a later product question, not a gap in the measurement.
- **Existing unscored Attempts remain unscored.** No backfill; the demo keeps its eight awaiting-assessment Attempts as legacy evidence and gains scored ones, which changes the documented 66-Attempt arithmetic and must be updated everywhere it appears.
- **Open:** should a later phase add an optional **reflection** evidence field (the framework's third approach) to the Submission, and would that justify higher bands for Delegation/Diligence? §9 marks it partially transferable; it is not needed to ship the short-loop instrument, and it must never be scored as if it were observed behaviour.
