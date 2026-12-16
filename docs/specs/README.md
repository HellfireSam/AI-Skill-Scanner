# Specs — backend-shaped decisions, reviewed outside the UIUX loop

`docs/specs/` holds one-page decision drafts for work that is **not** a UI/interaction
question: judge payload and protocol changes, storage and migration, validation semantics,
models and limits. They are shipped documentation, not review artefacts.

## Why this exists

The Wireframe Reworker tickets are fast only while they stay visual. When a mock also has to
define an assessor payload, a protocol version, a fixture regeneration plan or a data
migration, the loop turns into a backend design review and the iteration time multiplies.
Backend-shaped decisions therefore get their own short spec, reviewed on its own, and the
UIUX ticket links to it and shows only the surface.

## Lifecycle

```
draft ──(reviewed and agreed)──▶ accepted ──(implemented)──▶ captured in an ADR
  │                                   │
  └──(rejected)──▶ kept as history    └── the implementing change carries the spec link
```

- **draft** — being reviewed; do not implement against it.
- **accepted** — agreed direction; implementation tickets may cite it.
- **implemented** — the behaviour shipped; the durable decision moves to `docs/adr/`.
  The spec stays as the working description and is linked from the ADR.

## Writing one

- One page, plain Markdown, no UI mock-up. State the decision, the constraints, the
  alternatives rejected and the implementation consequences.
- Name the UIUX ticket it belongs to, if any, and the implementation issue that will carry
  it (raised only after the design is confirmed).
- Keep UI copy and visual questions in the ticket; keep protocol, storage, migration and
  validation rules here.

## Index

| Spec | Status | Related UIUX ticket | Decision record |
| --- | --- | --- | --- |
| [Assessor context gating](assessor-context-gating.md) | **accepted / implemented** (#281–#284, #287, #289, #292) | T-20261210-002 (Conversation rubric model) | [ADR-0057](../adr/0057-per-field-assessor-context-protocol-v5.md) |
| [Materials as files](materials-as-files.md) | **accepted / implemented** (#285, #286, #291, #293) | T-20261210-003 (three-column workspace) | [ADR-0058](../adr/0058-materials-as-files.md) |
| [Assessment-owned scoring weights and attempt policy](assessment-owned-scoring-and-attempt-policy.md) | **accepted / implemented** — container and builder (#328–#333), published-Assessment delivery (#334); **partially superseded 14 Dec 2026** — Attempts and the Attempt Policy move to the Assessment level, see the accepted spec and ADR-0065 | T-R1-242 (assessments builder) · T-R1-273 (question configs) | [ADR-0059](../adr/0059-assessment-container-owned-scoring.md), [ADR-0062](../adr/0062-published-assessment-delivery.md), [ADR-0065](../adr/0065-assessment-level-attempt-model.md) |
| [Question config v2 — identifiers, optional system prompts and single-prompt guardrails](question-config-v2-variables-and-guardrails.md) | **accepted / implemented** — identifiers (#322), optional system prompts (#323), Single-prompt guardrails (#270) and the Assessment-owned authoring removal with Function-free Questions (#325) | T-R1-273 (question configs) | [ADR-0060](../adr/0060-agent-created-deliverable-files.md), [ADR-0061](../adr/0061-single-prompt-submission-guardrails.md), [ADR-0063](../adr/0063-function-free-questions.md) |
| [Agent-created deliverable files](agent-created-deliverable-files.md) | **accepted / implemented** (#324; session UI follow-up raised) | T-R1-273 (question configs) | [ADR-0060](../adr/0060-agent-created-deliverable-files.md) |
| [One Reference prompt per Single prompt Question](reference-prompt-model.md) | **accepted / implemented** (T-20261214-001, 2026-12-14) | T-20261214-001 (Question config cleanup and reorder) | [ADR-0064](../adr/0064-one-reference-prompt.md) |
| [Employee Assessment attempt, completion and report](employee-assessment-attempt-and-result.md) | **accepted / implemented** — 14 Dec 2026, after the issuer's four grilling rounds (Assessment-level Attempts, per-Attempt Assessment report, required Assessment time limit, display-only due date, result rules, read models, slices); implementation #337–#347. **Amended 16 Dec 2026 (T-20261214-003):** per-Rubric-Field feedback from the stored overview and general tip, feedback coverage, report granularity retired, authored Deliverable Behaviour tag (#380–#385) | T-20261214-006 (employee walkthrough) · T-20261214-007 (admin preview) · T-20261214-008 (Course Library) · T-20261214-003 (granularity retirement) | [ADR-0065](../adr/0065-assessment-level-attempt-model.md) |
| [Assessment-level Attempt — route, read-model and API contract](assessment-attempt-api-contract.md) | **published** — #338, 14 Dec 2026 (the contract every employee, preview, report and verification ticket codes against) | T-20261214-006 · T-20261214-007 | [ADR-0065](../adr/0065-assessment-level-attempt-model.md) |
