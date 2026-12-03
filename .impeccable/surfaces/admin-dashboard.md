---
version: 2
slug: "admin-dashboard"
primary_target: "admin/dashboard"
related_targets: ["admin/questions","admin/questions/[key]/config","admin/questions/[key]/examinee","admin/questions/new","admin/configuration","admin/platform","employee"]
---

# Surface brief — Admin + Examinee redesign

## Scope and mode

Whole Admin View (dashboard, question log, config workbench, new question, examinee preview, the read-only Question configuration register and the read-only Platform record) plus the Employee View. Operate mode: the visitor is completing a task; familiarity and scanability outrank expression. A live demo to client executives is the operating scene, so the surface must read from a distance and stay credible under scrutiny.

## Audience, job, action

- Consultant driving an AI-readiness demo; client executives judging whether the assessment is rigorous.
- Admin (the internal operator) authoring a question, configuring its harness and reference material, running validation, reading the question log.
- Examinee (via Preview Run) taking one question under a timer, then reading full scoring evidence.
- Action: understand that every score is measured and governed, then configure a question or drill into its evidence.

## Content, proof, constraints

- Real seeded data: 58 scored attempts, 4 functions, proficiency bands, five dimensions, execution certificates, test cases and reference answers.
- Governance proof: Ready requires a settled **execution certificate** for the current configuration — the replay runs and every rubric field is judged; a low Reference Answer score is a displayed baseline with a drift flag, never a pass line. Every instrument change is an immutable configuration version with an actor. Preview Runs are not recorded. Judging code and scoring constants are developer-owned and not editable.
- Constraint: routes, behaviour, terminology (Reference Answer, Reference Conversation, execution certificate) and synthetic-data labelling are preserved. No invented claims. Northstar Group framing removed. No cream/serif editorial, no gamification, no generic SaaS card aesthetics. Navigation and controls stay standard web app patterns — a tablist is a standard pattern.

## Chosen direction and memorable moment

**Evidence Plate.** The app is a measurement instrument; every headline number is printed as an annotated figure with its unit, n, and a hairline callout to the evidence that produced it. The memorable moment: opening a question and seeing its execution certificate and Reference Answer score in a fixed aside while the tabs change — proof that the instrument's state survives whatever you are editing.

## Config workbench direction

One long config form became four task tabs — **Question**, **Assessment**, **Agent**, **Validation** — under a single action bar (`Save`, `Save & validate`, archive/delete overflow). A fixed aside at `xl` carries readiness, the Reference Score with drift, the execution certificate (the page's one focal plate) and the configuration version with its actor; below `xl` the aside becomes a disclosure above the tab content. Progressive disclosure holds density: harness limits collapse to a one-line summary with an Edit disclosure, advanced sampling sits under Advanced, while rubric fields, scores and Test Cases stay visible. The numbered rail retires on this page because four task tabs already say where things are.

## Unresolved decisions

- Resolved: the config page adopts tabs rather than the rail; the instrument aside is fixed because the certificate must survive tab changes (One Focal Surface + Receding Evidence rules unchanged).
- Open: whether the consolidated register gains sorting by reference-score drift in a later phase.

## Direction contract

THESIS: This is a measurement instrument, not a dashboard: every score is printed as an annotated figure with its unit, sample size and a callout to the evidence that produced it; the category's KPI-card grid is refused.

OWN-WORLD: Cool plate-white ground, graphite ink and hairline rules; one measurement blue and one signal red; a technical grotesque with tabular mono numerals; fig.-numbered annotations and small-caps figure labels; square corners on data surfaces; colour only does jobs (series, band state, evidence links).

STORY: The executive understands in ten seconds that every number is measured and traceable; believes that nothing can be taken until its configuration has an execution certificate; opens a question to see the certificate and rubric evidence behind its score, and sees an operator able to reconfigure the instrument without a deploy.

FIRST VIEWPORT: Standard top bar and a section rail. The dashboard leads with one dominant annotated plate — weighted totals by function as measured bars with 60/80 band cut-lines, margin annotations (n, band thresholds, dimension model) — the KPI row demoted to a measurement strip beneath it; readiness/validation status visible in a right-hand evidence column; primary action "New question" in the top bar. A question's config page leads with the tab strip, then the active tab's form, with the certificate fixed in the aside.

FORM: Scientific/technical figure plate; position 6 of my ordered grounded list; seed: seed:e52d02de50ac4245.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
