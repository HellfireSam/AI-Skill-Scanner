# Hard but fair: item and rubric design for multi-turn performance tasks

**Status:** research note on Question items and Rubric Fields for the Conversation Question type, recording what could be verified from primary sources on **6 December 2026**. §2–§6 give the evidence by strand, §7 what could not be verified, and **§8 the rules a designer can apply**, each traced to its section.

**Access and flags.** The 2014 *Standards* are open access, but **both open-access PDFs carry a font encoding that defeats text extraction** here, so no standard number is quoted from them; §2 uses the site's own account of the revision plus a comparable testing-organisation standard. `platform.claude.com` and `platform.openai.com` are region- and Cloudflare-blocked and were read through a reader proxy; PMC and ScienceDirect block browsing, so abstracts came through the EuropePMC REST API.

**Vocabulary.** *Item* is a Question version (task, materials, Harness Profile); *Field* is one admin-authored criterion with a verbatim rule; *Attempt* is one finished Session; *Active Path* the transcript that is judged; *Judge* the LLM returning per-field verdicts.

---

## 1. What this note answers

What the standards and work-sample literature require before a performance score can carry a decision; how construct-earned difficulty differs from confusion; what the rubric and LLM-judge literature says about agreement; and what transfers from OSCE assessment to a 20-minute task.

---

## 2. Reliability, validity and fairness

### 2.1 The standards layer

The *Standards* govern validity, reliability/precision and fairness ([testingstandards.net](https://www.testingstandards.net/open-access-files.html)). Their first-party account of the 2014 revision records a new fairness chapter and names as a major technology issue "the tension between the use of proprietary algorithms and test users' need to evaluate complex applications in areas such as automated scoring of essays" ([About the 2014 revision](https://www.testingstandards.net/about.html)).

Because the body text was unreadable here, operational detail comes from the **ETS Standards for Quality and Fairness (2014)** ([ETS](https://praxis.ets.org/on/demandware.static/-/Library-Sites-ets-praxisLibrary/default/dw0c7ee2d6/pdfs/standards-quality-fairness.pdf)):

- **4.1** requires a clear description of the construct, the claims made about test takers, the intended score interpretation, and the population.
- **6.2** requires that for a performance test a programme report "statistics describing the reliability of the scoring process **and** statistics describing the reliability of the entire measurement process (including the selection of the tasks … and the scorers)" — task sampling and rater agreement are separate reliabilities.
- **6.3** requires consistency "across raters and across tasks", and decision consistency near any cut score; **7.3** requires items that "minimize construct-irrelevant variance", to be "removed to the extent possible".
- **12.2** requires cautioning users about "the need to consider whether or not test takers have had the **opportunity to learn**" the content measured — the standards-level home of "credit only what the task elicited".

**6.1** makes required reliability "a matter of professional judgment taking into account the intended use of the scores and the consequences of a wrong decision", so "κ ≥ 0.6" is a local gate, not a law; cut-score studies must use "rational, clearly described procedures".

On format, Schmidt & Hunter's meta-analysis of 19 selection procedures found the three highest-validity pairings were "GMA plus a work sample test (mean validity of **.63**)", GMA plus an integrity test (.65), and GMA plus a structured interview (.63) ([Schmidt & Hunter 1998](https://doi.org/10.1037/0033-2909.124.2.262)). A work sample adds validity on top of general mental ability, which licenses assessing performance rather than knowledge — but the criterion is supervisor-rated performance, not "prompting fluency", so this supports the *format*, not our construct.

### 2.2 Agreement statistics and their thresholds

| Statistic | Bands | Meaning for a Field |
| --- | --- | --- |
| Cohen's κ (2 raters), Fleiss' κ (3+); bands usually cited to Landis & Koch 1977 and reproduced by [McHugh 2012](https://biochemia-medica.com/en/journal/22/3/10.11613/BM.2012.031) | ≤0 none; .01–.20 slight; .21–.40 fair; .41–.60 moderate; .61–.80 substantial; .81–1.00 almost perfect | McHugh: "any kappa below 0.60 indicates inadequate agreement" |
| Percent agreement ([McHugh](https://biochemia-medica.com/en/journal/22/3/10.11613/BM.2012.031)) | 80% conventional minimum | report alongside κ, which falls as the base rate leaves 50% |
| ICC ([Koo & Li 2016](https://doi.org/10.1016/j.jcm.2016.02.012)) | <0.5 poor; 0.5–0.75 moderate; 0.75–0.90 good; >0.90 excellent | for continuous or band scores; state the ICC form |

McHugh's floor is "not less than 30 comparisons"; κ's assumptions "are not well supported". Generalizability theory decomposes rather than summarises, distinguishing "the sources of inconsistencies in observed scores that arise … over replications of a measurement procedure" ([Brennan 2010](https://doi.org/10.1080/08957347.2011.532417)); a conversation score has task, judge, occasion and criterion facets.

### 2.3 Validity and construct-irrelevant variance

Messick treats validity as "a more comprehensive theory of construct validity that addresses both score meaning and social values", with six aspects — content, substantive, structural, generalizability, external, consequential — functioning "as general validity criteria or standards for all educational and psychological measurement, including performance assessments" ([Messick 1995](https://doi.org/10.1037/0003-066X.50.9.741)). Construct-irrelevant variance is his "excess reliable variance that is irrelevant to the interpreted construct" ([Downing 2002](https://doi.org/10.1097/00001888-200210001-00032)).

Downing's 2005 study shows reliability will not save you. Across four medical examinations, **36–65% of items were flawed**; flawed items were **0–15 percentage points harder** than standard items on the same construct; **646 (53%) of students passed the standard items, 575 (47%) the flawed items**, median difference **3.5 points, range −1 to 35**; yet "item flaws had little effect on test score reliability or other psychometric quality indices" ([Downing 2005](https://doi.org/10.1007/s10459-004-4019-5)). **A rubric can be perfectly reliable and still be unfair**, because the variance that makes it hard is the wrong variance.

**Sources:** [Standards](https://www.testingstandards.net/open-access-files.html) · [ETS Standards](https://praxis.ets.org/on/demandware.static/-/Library-Sites-ets-praxisLibrary/default/dw0c7ee2d6/pdfs/standards-quality-fairness.pdf) · [Schmidt & Hunter 1998](https://doi.org/10.1037/0033-2909.124.2.262) · [McHugh 2012](https://biochemia-medica.com/en/journal/22/3/10.11613/BM.2012.031) · [Landis & Koch 1977](https://doi.org/10.2307/2529310) · [Koo & Li 2016](https://doi.org/10.1016/j.jcm.2016.02.012) · [Brennan 2010](https://doi.org/10.1080/08957347.2011.532417) · [Messick 1995](https://doi.org/10.1037/0003-066X.50.9.741) · [Downing 2002](https://doi.org/10.1097/00001888-200210001-00032) · [Downing 2005](https://doi.org/10.1007/s10459-004-4019-5)

---

## 3. Item writing, difficulty and discrimination

### 3.1 Two kinds of item flaw

The NBME item-writing manual (hosted PDF) separates the failure modes ([NBME](https://health.uconn.edu/faculty-development/wp-content/uploads/sites/69/2017/06/constructing_written_test_questions.pdf)). **Irrelevant difficulty**: flaws that "make the item challenging for reasons unrelated to the trait that is the focus of assessment and can add construct-irrelevant variance". **Cueing**: flaws that "cue the more savvy and confident test-takers … and aid them in guessing the right answer". Its goal is ours: an examinee's probability of answering correctly "should be determined by his or her amount of expertise", not by "test-taking strategies".

Three rules translate. **"Cover the options"** becomes: the brief and the agent's opening let a good examinee see what a good outcome is, without the rubric being visible. **"All options should be homogeneous and plausible, to avoid cueing"** becomes: the agent must not enumerate the behaviours the rubric rewards, or fields become echo tests. **"Remove technical flaws"** becomes: flaws are fixed at authoring, not compensated for in scoring. They are consistent with Haladyna, Downing & Rodriguez's taxonomy of **31 guidelines**, validated against **27 textbooks** and **27 research studies** ([Haladyna et al. 2002](https://doi.org/10.1207/s15324818ame1503_5)).

### 3.2 Difficulty and discrimination indices

NBME defines **difficulty (P-value)** as "the percent of overall test-takers who got a certain item correct", and rules that "items that are very easy (P-value > .95) or very hard (P-value < .30) do not provide much information about the population as a whole". The observed P must be compared with the author's expectation: difficulty is a design claim that is tested. **Discrimination** is the item-total point-biserial correlation; near zero means "little to no relationship between item performance and overall test performance", and a negative value means the item measures something else, is flawed and guessable, or is miskeyed.

One peer-reviewed study applies difficulty ≥78% easy, 78–25% acceptable, <25% difficult; discrimination ≤.20 poor, .21–.24 acceptable, .25–.34 good, ≥.35 excellent ([Rezigalla et al. 2024](https://doi.org/10.1186/s12909-024-05433-y)) — conventions, not a standard; the robust rule is NBME's, that a field whose discrimination is at or below zero measures another construct or is flawed. On a conversation item the P-value must be computed on a declared per-field success criterion, which makes each field a mini-item estimated from Attempts, so calibration Attempts must be separate from live ones.

### 3.3 Criterion-referenced, not norm-referenced

"A criterion-referenced test is used to identify an individual's status with respect to an established standard of performance", while "a norm-referenced measure is used to identify an individual's performance in relation to the performance of others"; the choice affects "variability, item construction, reliability, validity, item analysis, reporting, and interpretation" ([Popham & Husek 1969](https://doi.org/10.1111/j.1745-3984.1969.tb00654.x)). Our bands are criterion-referenced claims, so difficulty need not centre near .50: a mastery item most competent employees pass is legitimate. Selecting fields by discrimination against a total score optimises the wrong thing. A band boundary is a cut score, and a band without a decision-consistency estimate is an unreported one (ETS 6.3).

Automated item generation offers volume, not evidence: Gierl, Lai & Turner report **1,248 items from one item model**, while conceding that "the outcomes from an item analysis … provide evidence about the psychometric characteristics of items" ([Gierl et al. 2012](https://mcc.ca/wp-content/uploads/AIG-Gierl-Lai-Turner-Medical-Education-Journal.pdf)). Every generated item still needs its own difficulty, discrimination and agreement data.

**Sources:** [NBME guide](https://health.uconn.edu/faculty-development/wp-content/uploads/sites/69/2017/06/constructing_written_test_questions.pdf) · [Haladyna et al. 2002](https://doi.org/10.1207/s15324818ame1503_5) · [Rezigalla et al. 2024](https://doi.org/10.1186/s12909-024-05433-y) · [Popham & Husek 1969](https://doi.org/10.1111/j.1745-3984.1969.tb00654.x) · [Gierl et al. 2012](https://mcc.ca/wp-content/uploads/AIG-Gierl-Lai-Turner-Medical-Education-Journal.pdf)

---

## 4. Rubric design and judge reliability

### 4.1 What the rubric reviews found

Jonsson & Svingby reviewed **75 studies**: reliable scoring "can be enhanced by the use of rubrics, **especially if they are analytic, topic-specific, and complemented with exemplars and/or rater training**"; "rubrics do not facilitate valid judgment of performance assessments per se"; and rubrics "seem to have the potential of promoting learning" ([Jonsson & Svingby 2007](https://doi.org/10.1016/j.edurev.2007.05.002)). Brookhart & Chen add that rubrics "yield information of sufficient quality if certain conditions are met, most notably having **clear and focused criteria**" ([Brookhart & Chen 2015](https://doi.org/10.1080/00131911.2014.929565)).

Brookhart's review of 51 higher-education rubrics found most were analytic and descriptive with four or five levels; **7 of 51** used rating-scale language or "counted occurrences of elements instead of describing quality"; and "no relationship was found between type or quality of rubric and study results. All studies described positive outcomes for rubric use" ([Brookhart 2018](https://doi.org/10.3389/feduc.2018.00022)). **The literature is dominated by small positive studies and could not separate good rubrics from bad by outcome:** "our rubric version has published agreement on our Attempts" is supportable, "our rubric is validated" is not.

### 4.2 Anchors, counts and double counting

Aviation's NOTECHS is the best-documented anchor system outside education: four categories, "each subdivided into Elements and behavioural markers. The latter are examples of effective and ineffective behaviours", with "training guidelines for raters" ([NOTECHS](https://doi.org/10.4324/9781315194035-1)). The pattern is what Fields need: a category not directly scoreable, elements that are, and markers concrete enough that two raters point at the same event.

Two problems follow. **Counts versus quality**: a count criterion is legitimate when the count *is* the construct and the threshold is declared ("requested a source for at least one claim"), illegitimate when it proxies a quality ("used two examples" for "used examples well"). **Double counting**: if two fields consume the same evidence the composite weights it twice, and no agreement statistic reveals it. The check is mechanical: name each field's evidence locus and make loci disjoint or explicitly nested.

### 4.3 What the LLM-judge literature measures

- **G-Eval**: "a Spearman correlation of **0.514** with human on summarization task", while flagging "the potential issue of LLM-based evaluators having a bias towards the LLM-generated texts" ([arXiv:2303.16634](https://arxiv.org/abs/2303.16634)).
- **CheckEval** attributes "low agreement and high rating variance across different evaluator models" to "subjective evaluation criteria combined with Likert scale scoring", replaces them with "decomposed binary questions", and across **12 evaluator models** reports it "dramatically improves the average agreement … by **0.45** and reduces the score variance" ([arXiv:2403.18771](https://arxiv.org/abs/2403.18771)).
- **MT-Bench**: "strong LLM judges like GPT-4 can match both controlled and crowdsourced human preferences well, achieving **over 80% agreement**, the same level of agreement between humans", having enumerated "position, verbosity, and self-enhancement biases" ([arXiv:2306.05685](https://arxiv.org/abs/2306.05685)). **Position bias is manipulable**: rankings "can be easily hacked by simply altering their order of appearance", so "Vicuna-13B could beat ChatGPT on **66 over 80** tested queries" ([arXiv:2305.17926](https://arxiv.org/abs/2305.17926)). **Self-preference** is real: LLMs "have non-trivial accuracy at distinguishing themselves from other LLMs and humans", with "a linear correlation between self-recognition capability and the strength of self-preference bias" ([arXiv:2404.13076](https://arxiv.org/abs/2404.13076)).
- **Prometheus 2** is the open-weight option, handling direct assessment and pairwise ranking "with a user-defined evaluation criteria" ([arXiv:2405.01535](https://arxiv.org/abs/2405.01535)).

First-party guidance converges. Anthropic ranks code-based grading first and LLM grading third ("**test to ensure reliability first, then scale**"), recommends "detailed, clear rubrics" with an automatic-fail clause, suggests outputting "only 'correct' or 'incorrect'", and notes it is "generally best practice to evaluate with a different model from the one used to generate the evaluated output" ([Anthropic](https://platform.claude.com/docs/en/test-and-evaluate/develop-tests), via proxy). OpenAI recommends running "multiple candidate responses and ground truths through your LLM judge to ensure grading is stable", with "few-shot examples of great, fair, and poor answers" ([OpenAI](https://developers.openai.com/api/docs/guides/graders), via proxy).

The calibration method follows: binary fields with verbatim rules; an excerpt per verdict; more than one judge run on the same frozen transcript; comparison against two trained raters on at least 30 Attempts, preferably 50–100; and per-field agreement, not one overall figure. Per-field reporting matters because κ depends on the base rate: a field satisfied almost always can post 95% agreement and κ near zero. NBME's ">.95 or <.30 is uninformative" and McHugh's base-rate warning are one phenomenon: **extreme-prevalence fields carry little information.**

**Sources:** [Jonsson & Svingby 2007](https://doi.org/10.1016/j.edurev.2007.05.002) · [Brookhart & Chen 2015](https://doi.org/10.1080/00131911.2014.929565) · [Brookhart 2018](https://doi.org/10.3389/feduc.2018.00022) · [NOTECHS](https://doi.org/10.4324/9781315194035-1) · [G-Eval](https://arxiv.org/abs/2303.16634) · [CheckEval](https://arxiv.org/abs/2403.18771) · [Prometheus 2](https://arxiv.org/abs/2405.01535) · [MT-Bench](https://arxiv.org/abs/2306.05685) · [Position bias](https://arxiv.org/abs/2305.17926) · [Self-preference](https://arxiv.org/abs/2404.13076) · [Anthropic](https://platform.claude.com/docs/en/test-and-evaluate/develop-tests) · [OpenAI](https://developers.openai.com/api/docs/guides/graders)

---

## 5. Simulation and OSCE-style assessment

The OSCE was designed "to improve the validity and reliability of assessment of performance", and the AMEE guide covers station development, "choosing scoring rubrics, training examiners and standardised patients" ([AMEE Guide No. 81](https://doi.org/10.3109/0142159x.2013.818634)). The central finding transfers hardest: "the major source of measurement error is **variation in examinee performance from station to station** (termed content specificity)", so "tests must include large numbers of stations to obtain a stable, reproducible assessment". By contrast, "disagreements among raters … and differences between SPs … appear to have less effect on the precision of scores, as long as examinees are randomly assigned to raters and SPs" ([van der Vleuten & Swanson 1990](https://doi.org/10.1080/10401339009539432)). **Task sampling variance dominates rater variance.**

Checklist versus global rating is more nuanced than either camp claims. Regehr et al. studied 53 surgery residents on eight 15-minute stations ([Regehr et al. 1998](https://doi.org/10.1097/00001888-199809000-00020)). Interstation reliabilities were **α = .79 for the checklist, .89 for checklist plus global rating, .85 for the global rating alone**. Predicting training level, R² was **.584 for the checklist alone**, rising to **.711** when the global rating was added — but **.711 for the global rating alone**, the checklist adding nothing once the global was in (p > .10). With Jonsson & Svingby this is the sharpest tension in the literature: **analytic, topic-specific criteria maximise scoring reliability, while a global rating can capture level information the checklist misses.**

One recent simulation (preprint, not peer-reviewed) resampled a 17-station examination: **α ≈ .32–.61 at 6 stations, ≈ .64–.70 at 17**, G-coefficients **≈.18–.42 and ≈.36–.70**, still below the conventional **≥.80** ([Kumar et al. 2026](https://doi.org/10.20944/preprints202607.0344.v1)). Even a well-run OSCE struggles to reach .80.

Aviation adds a discipline, not a number: bounded episodes, a trained observer, markers one can point to. **Transfers:** standardised conditions; behavioural markers rather than trait adjectives; rater training and exemplars; separate reporting of task and rater variance; the station, not the candidate, as the sampling unit. **Does not transfer:** **station equivalence** — an OSCE station is the same stimulus for everyone, a language agent is not, so station-to-station variance and agent-sampling variance are confounded; **real-time human observation** — a judge sees a transcript, not hesitation or tone; **many short stations** — eight stations gave α ≈ .79–.89, and one 20-minute conversation is one station, so either the item supplies several scorable episodes (the episode becomes the sampling unit) or the score carries a one-station interval; **checklist completion as the score** — a summed checklist is the more auditable instrument, not automatically the more valid one.

**Sources:** [AMEE Guide No. 81](https://doi.org/10.3109/0142159x.2013.818634) · [van der Vleuten & Swanson 1990](https://doi.org/10.1080/10401339009539432) · [Regehr et al. 1998](https://doi.org/10.1097/00001888-199809000-00020) · [Kumar et al. 2026 (preprint)](https://doi.org/10.20944/preprints202607.0344.v1) · [NOTECHS](https://doi.org/10.4324/9781315194035-1)

---

## 6. Difficulty calibration under non-determinism

### 6.1 pass@k and pass^k

`pass@k` was introduced with HumanEval as "the chance that at least one out of k i.i.d. task trials is successful", estimated without bias from n samples per task, with **n = 200 and k ≤ 100** and an explicit warning that the naive `1-(1-p)^k` estimator has high variance ([Chen et al. 2021](https://arxiv.org/abs/2107.03374)). The paper sampled at temperature **0.6** "to cover all k in pass@k": estimator and sampling policy are chosen together.

`pass^k` is the reliability counterpart: "the chance that all k i.i.d. task trials are successful, averaged across tasks", with unbiased estimator `E_task[(c choose k)/(n choose k)]` ([τ-bench](https://arxiv.org/abs/2406.12045)). gpt-4o reached pass^1 of roughly **61% on τ-retail and 35% on τ-airline**, but "**pass^8 < 25% in retail**": pass@k asks whether a system *ever* succeeds, pass^k whether it succeeds *every time*.

### 6.2 Error bars and the minimum detectable difference

Miller treats an eval's questions as "drawn at random from a … super-population", recommends clustered standard errors "when questions are drawn in related groups", variance reduction "by resampling answers" (scoring K answers as the mean gives `Var(s_i) = σ_i²/K`), paired question-level comparisons, and power analysis ([Miller 2024](https://arxiv.org/abs/2411.00640)). Detecting **δ = 0.03** at 80% power and α = .05 needs about **969 independent questions**, whence "new evals should contain at least 1,000 questions". At n = 198, raising K from 1 to 10 cut the minimum detectable effect from **13.2% to 7.5%**.

### 6.3 What a small item bank can support

The minimum detectable difference scales as 1/√n: with a handful of items, the smallest difference the instrument can distinguish is on the order of tens of percentage points, not the one or two points between adjacent display bands. Show the interval, do not claim a small band difference is measured, and treat repeated Sessions as the route to precision. The two variance sources also separate cleanly: **judge variance** is measured by re-judging the *same frozen transcript* several times and should approach zero after calibration, while **agent variance** is measured by re-running the same decisions against the same Harness Profile and belongs to the stimulus.

**Sources:** [Chen et al. 2021](https://arxiv.org/abs/2107.03374) · [τ-bench](https://arxiv.org/abs/2406.12045) · [Miller 2024](https://arxiv.org/abs/2411.00640) · [HELM](https://arxiv.org/abs/2211.09110)

---

## 7. Evidence gaps

The numbering and wording of the 2014 Standards were **not read** (unusable text layer here), so the ETS standards are a proxy, not a substitute. Whether **κ ≥ .60** suits our fields is **not settled**; whether **binary beats 3-level fields here** is **inferred from CheckEval**, which measured generation-quality tasks; whether a **global rating adds incremental validity here** is **open**; and the **bank's minimum detectable difference** is computable, not computed.

---

## 8. Concrete rubric-and-item design rules

1. **Write the construct → evidence → task chain before any field:** the construct, the Turn that would show it, and what in the item makes it likely. *ETS 4.1/7.3 (§2.1); Messick (§2.3).*
2. **Make every field one binary decision with a verbatim rule and a declared evidence window** — "the first Turn states the intended audience", not "communication is clear". *Anthropic, CheckEval (§4.3); Brookhart (§4.1).*
3. **Prefer N binary fields to one 1–5 field, capped by the decisions you must support.** Binary decomposition raised average agreement by 0.45 and lowered variance; levels should match "the number of reliable distinctions … possible and helpful". *CheckEval (§4.3); Brookhart (§4.1).*
4. **Make fields topic-specific, with exemplars and rater training.** Reliability gains come from rubrics that are "analytic, topic-specific, and complemented with exemplars and/or rater training". *Jonsson & Svingby (§4.1).*
5. **Give every field a "not elicited" state, and score it only where the item forced the behaviour.** Absence is not inability when the task never created the occasion. *ETS 12.2 (§2.1); van der Vleuten (§5).*
6. **Strip cueing: the agent must not name the behaviours the rubric rewards.** If the opening lists audience, format, tone and constraints, four fields become echo tests. *NBME (§3.1).*
7. **Strip irrelevant difficulty: no ambiguity, hidden requirements, or reading load that is not the construct.** Flawed items were 0–15 points harder and changed pass/fail for 6% of students while leaving reliability intact. *NBME (§3.1); Downing 2005 (§2.3).*
8. **Set an expected success rate per field, and retire fields whose discrimination is at or below zero.** Above .95 or below .30 carries little information; a field better performers fail more often measures another construct. *NBME (§3.2); McHugh (§2.2).*
9. **Do not let two fields consume the same evidence.** Make loci disjoint or explicitly nested; double counting doubles a weight without moving any agreement statistic. *ETS 7.3 (§2.1); §4.2.*
10. **Judge with a model different from the Agent Under Test, neutralise order, and require an excerpt per verdict.** Self-preference scales with self-recognition; order alone moved 66 of 80 comparisons. *§4.3.*
11. **Calibrate on ≥30 Attempts (better 50–100), two trained raters, judge run twice, and publish per-field percent agreement and κ (or ICC).** Treat κ ≥ .60 as a stated gate, not a law. *McHugh, Koo & Li (§2.2); ETS 6.1/6.3.*
12. **Treat one Attempt as one station: report task-sampling reliability separately from judge reliability, publish the minimum detectable difference, and keep judge variance and agent variance apart.** With few items, adjacent bands are not distinguishable. *van der Vleuten, Regehr (§5); ETS 6.2; Miller (§6.2).*
13. **Prefer a success criterion the item can defend over a discriminating one the construct cannot.** pass@k rewards any success; pass^k asks for consistency, which is what an employer buys. *Chen, τ-bench (§6.1).*
