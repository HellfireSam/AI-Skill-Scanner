---
version: 1
slug: "admin-dashboard"
primary_target: "admin/dashboard"
related_targets: ["admin/questions","admin/questions/[key]/config","admin/questions/[key]/examinee","admin/questions/new","employee"]
---

# Surface brief — Admin + Examinee redesign

## Scope and mode

Whole Admin View (dashboard, question log, config view, new question, examinee preview) plus the Employee View placeholder. Operate mode: the visitor is completing a task; familiarity and scanability outrank expression. A live demo to client executives is the operating scene, so the surface must read from a distance and stay credible under scrutiny.

## Audience, job, action

- Consultant driving an AI-readiness demo; client executives judging whether the assessment is rigorous.
- Admin authoring a question, running validation, reading the question log.
- Examinee (via Preview Run) taking one question under a timer, then reading full scoring evidence.
- Action: understand that every score is measured and governed, then drill into a question's evidence or validate it.

## Content, proof, constraints

- Real seeded data: 58 attempts, 4 functions, proficiency bands, five dimensions, validation records, pipeline manifests.
- Governance proof: Ready requires a stored golden-answer Validation against the current config; Preview Runs are not recorded; pipelines are developer-owned.
- Constraint: routes, behaviour, terminology and synthetic-data labelling are preserved. No invented claims. Northstar Group framing removed. No cream/serif editorial, no gamification, no generic SaaS card aesthetics. Navigation and controls stay standard web app patterns.

## Chosen direction and memorable moment

**Evidence Plate.** The app is a measurement instrument; every headline number is printed as an annotated figure with its unit, n, and a hairline callout to the evidence that produced it. The memorable moment: opening a question and seeing its Validation certificate and rubric evidence laid out like a figure plate, not a settings page.

## Unresolved decisions

- Exact subset of routes to restructure vs. restyle (routes preserved; navigation may gain a section rail).
- Whether the dashboard keeps the per-function filter as chips or moves it into the plate's legend.

## Direction contract

THESIS: This is a measurement instrument, not a dashboard: every score is printed as an annotated figure with its unit, sample size and a callout to the evidence that produced it; the category's KPI-card grid is refused.

OWN-WORLD: Cool plate-white ground, graphite ink and hairline rules; one measurement blue and one signal red; a technical grotesque with tabular mono numerals; fig.-numbered annotations and small-caps figure labels; square corners on data surfaces; colour only does jobs (series, band state, evidence links).

STORY: The executive understands in ten seconds that every number is measured and traceable; believes that nothing can be taken until its validation passes; opens a question to see the validation certificate and rubric evidence behind its score.

FIRST VIEWPORT: Standard top bar and a section rail. The dashboard leads with one dominant annotated plate — weighted totals by function as measured bars with 60/80 band cut-lines, margin annotations (n, band thresholds, dimension model) — the KPI row demoted to a measurement strip beneath it; readiness/validation status visible in a right-hand evidence column; primary action "New question" in the top bar.

FORM: Scientific/technical figure plate; position 6 of my ordered grounded list; seed: seed:e52d02de50ac4245.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
