# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The MVP is demoed by a **consultant presenting AI-readiness to client executives**, usually screen-shared in a live sales or advisory session. The executives are evaluating whether this is a serious, governed assessment instrument rather than a quiz toy.

The product roles the app actually serves, recorded from the repository:

- **Admins** (L&D / people-analytics) who author questions, run pipeline validation, monitor attempts and scores.
- **Examinees** who take a question under a timer; today this is reachable as the admin's Preview Run only.
- **Employees** are in scope as a chapter of the product but the Employee View is deliberately not built yet.

## Product Purpose

Assess employees' AI prompting fluency across business functions. Admins author per-Function Questions and monitor seeded activity; examinees take a Question under a timer; a shared scoring engine turns each Attempt into five normalised Dimension Scores and a Weighted Total, with rubric evidence attached. Success means an executive can see a credible, governed assessment system, and an admin can author, validate and monitor one without hidden machinery.

## Positioning

**The governance is the product.** A Question is only takeable once a developer-owned Pipeline exists, covers its current Rubric Fields, and a stored Golden Answer validation passes on every Test Case for the current configuration. Every displayed score traces back to rubric evidence and to the configuration it was scored under. A neighbouring quiz tool could copy the dashboard; it could not truthfully copy that gate.

## Operating Context

- The surface is shown live, often screen-shared to several people at once, and read from a distance during a demo; it is also operated for real by an admin.
- Seeded attempts (58 across Sales / Finance / IT; Operations empty) are the dashboard's data. Evaluation calls use a live DeepSeek model behind a cached adapter.
- Pipeline Validation makes real model calls and takes roughly 60-120 seconds; repeat runs are cached.
- Preview Runs from the Examinee View are evaluated but never recorded as Attempts.
- Pipeline implementations are Python and stay developer-owned outside the admin interface.
- The app is a Next.js 15 / React 19 / Tailwind app, Node 24 with `node:sqlite`, seeded offline from committed fixtures.

## Capabilities and Constraints

- Existing routes, behaviour, data and workflows are in scope to redesign visually; content truth is preserved.
- Admin View: Function-grouped dashboard, Question Log, Config View (design, rubric fields, weights, Test Cases, validation, lifecycle), new-question authoring, Examinee View preview with live evaluation and full result evidence.
- Employee View is a documented "coming soon" placeholder.
- The five Scoring Dimensions are Output Scoring, Prompt Scoring, Token Efficiency, Time Spent, Execution Time; Multiple Choice questions carry only Output and Time Spent.
- Repeat Count (1-5) executes independent runs; quality is consensus, Execution Time mean, Token Efficiency sum.
- **Explicit user decision:** remove the fictional "Northstar Group" organisation framing from the interface. Keep the product name **Prompting Fluency**. No invented customers, benchmarks, pricing or deployment claims.

## Brand Commitments

- Product name: **Prompting Fluency**. Admin framing stays ("Admin", "Admin View").
- The vocabulary in `CONTEXT.md` is the product's voice: Function, Question, Question Key, Rubric Field, Scoring Dimension, Weighted Total, Proficiency Band, Pipeline, Validation, Ready, Attempt, Preview Run, Config View, Examinee View.
- No real-client framing: the "Northstar Group" demo org is removed.

## Evidence on Hand

- Seeded fixtures and database via `npm run seed`: 4 Functions, 4 Questions, 58 Attempts with realistic times and tokens.
- Two working open-ended pipelines (`sales-northwind-risk-register`, `finance-vendor-invoice-audit`) with real Test Cases, Golden Answers, validation records and manifests.
- One Multiple Choice question (IT) scored deterministically.
- Committed incumbent screenshots under `docs/screenshots/`.
- These are synthetic demo data and must be labelled as such wherever a viewer could mistake them for real customer results.

## Product Principles

1. **Never let governance hide.** Readiness, validation and the developer-owned boundary should be visible where a question is, not buried in a status sentence.
2. **Evidence over assertion.** A number without its rubric evidence and configuration is a claim, not a measurement.
3. **Executive-legible in ten seconds, expert-deep on demand.** The demo viewer must read the system at a glance; the admin must be able to drill without losing place.
4. **Synthetic is labelled.** Demo data never masquerades as customer evidence.
5. **The instrument, not the game.** Serious assessment software; no gamification, no hype, no mascots.
