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
| [Materials as files](materials-as-files.md) | **accepted / implemented** (#285, #286, #291, #293); **amended 17 Dec 2026 (#407):** repeated content under a new file name; **amended (#421):** the answer-key family carries no Materials | T-20261210-003 (three-column workspace) | [ADR-0058](../adr/0058-materials-as-files.md), [ADR-0076](../adr/0076-repeated-material-content.md), [ADR-0082](../adr/0082-answer-key-family-no-materials.md) |
| [Assessment-owned scoring weights and attempt policy](assessment-owned-scoring-and-attempt-policy.md) | **accepted / implemented** — container and builder (#328–#333), published-Assessment delivery (#334); **partially superseded 14 Dec 2026** — Attempts and the Attempt Policy move to the Assessment level, see the accepted spec and ADR-0065; **amended 17 Dec 2026 (#428):** Validation resolves the owning Assessment's current dimension weights | T-R1-242 (assessments builder) · T-R1-273 (question configs) | [ADR-0059](../adr/0059-assessment-container-owned-scoring.md), [ADR-0062](../adr/0062-published-assessment-delivery.md), [ADR-0065](../adr/0065-assessment-level-attempt-model.md), [ADR-0085](../adr/0085-validation-resolves-assessment-dimension-weights.md) |
| [Question config v2 — identifiers, optional system prompts and single-prompt guardrails](question-config-v2-variables-and-guardrails.md) | **accepted / implemented** — identifiers (#322), optional system prompts (#323), Single-prompt guardrails (#270) and the Assessment-owned authoring removal with Function-free Questions (#325) | T-R1-273 (question configs) | [ADR-0060](../adr/0060-agent-created-deliverable-files.md), [ADR-0061](../adr/0061-single-prompt-submission-guardrails.md), [ADR-0063](../adr/0063-function-free-questions.md) |
| [Agent-created deliverable files](agent-created-deliverable-files.md) | **accepted / implemented** (#324; session UI follow-up raised) | T-R1-273 (question configs) | [ADR-0060](../adr/0060-agent-created-deliverable-files.md) |
| [One Reference prompt per Single prompt Question](reference-prompt-model.md) | **accepted / implemented** (T-20261214-001, 2026-12-14); **amended 17 Dec 2026 (#410):** the Reference prompt may carry reference-only attachments | T-20261214-001 (Question config cleanup and reorder) | [ADR-0064](../adr/0064-one-reference-prompt.md), [ADR-0077](../adr/0077-single-prompt-materials-attachments.md) |
| [Employee Assessment attempt, completion and report](employee-assessment-attempt-and-result.md) | **accepted / implemented** — 14 Dec 2026, after the issuer's four grilling rounds (Assessment-level Attempts, per-Attempt Assessment report, required Assessment time limit, display-only due date, result rules, read models, slices); implementation #337–#347. **Amended 16 Dec 2026 (T-20261214-003):** per-Rubric-Field feedback from the stored overview and general tip, feedback coverage, report granularity retired, authored Deliverable Behaviour tag (#380–#385). **Amended 17 Dec 2026 (#406):** general prompting advice from the code-owned catalogue replaces the stored commentary on both coaching cards; **amended 17 Dec 2026 (#420/#422/#423):** skip Questions and submit at any stage, the simple single-column answer-key surface, and the cleaned session chrome | T-20261214-006 (employee walkthrough) · T-20261214-007 (admin preview) · T-20261214-008 (Course Library) · T-20261214-003 (granularity retirement) | [ADR-0065](../adr/0065-assessment-level-attempt-model.md), [ADR-0075](../adr/0075-general-prompting-advice.md), [ADR-0083](../adr/0083-skip-questions-and-submit-at-any-stage.md) |
| [Assessment-level Attempt — route, read-model and API contract](assessment-attempt-api-contract.md) | **published** — #338, 14 Dec 2026 (the contract every employee, preview, report and verification ticket codes against); **amended 17 Dec 2026 (#420):** Submit at any stage, live-Session settlement and `submitEligible` | T-20261214-006 · T-20261214-007 | [ADR-0065](../adr/0065-assessment-level-attempt-model.md), [ADR-0083](../adr/0083-skip-questions-and-submit-at-any-stage.md) |
| [Classification taxonomy and legacy cleanup](classification-taxonomy-and-legacy-cleanup.md) | **accepted / implemented** (#387, #388, 16 Dec 2026) | T-20261216-001 (pilot cleanup) | [ADR-0066](../adr/0066-legacy-cleanup-and-classification-taxonomy.md) |
| [Question content controls and editable Prompting rubrics](question-content-controls-and-editable-prompting-rubrics.md) | **accepted / implemented** (#389, #390, 16 Dec 2026); **amended (#421):** answer-key Questions carry no Materials | T-20261216-001 | [ADR-0067](../adr/0067-question-content-controls-and-editable-prompting-rubrics.md), [ADR-0082](../adr/0082-answer-key-family-no-materials.md) |
| [Reference conversation attachments](reference-conversation-attachments.md) | **accepted / implemented** (#391, 16 Dec 2026); **extended 17 Dec 2026 (#410):** Single prompt Reference prompt attachments | T-20261216-001 | [ADR-0068](../adr/0068-reference-conversation-attachments.md), [ADR-0077](../adr/0077-single-prompt-materials-attachments.md) |
| [Peer comparison and named audience](peer-comparison-and-named-audience.md) | **accepted / implemented** (#392, #393, 16 Dec 2026) | T-20261216-001 | [ADR-0069](../adr/0069-peer-comparison-and-assessment-type-named-audience.md) |
| [Question ownership and Assessment authoring](question-ownership-and-assessment-authoring.md) | **accepted / implemented** (#394, #395, #396, 16 Dec 2026) | T-20261216-001 | [ADR-0070](../adr/0070-strict-question-ownership-assessment-authoring-and-question-log-retirement.md) |
| [Employee dashboard analytics](employee-dashboard-analytics.md) | **accepted / implemented** (#397, 16 Dec 2026); **amended 17 Dec 2026 (#412):** Key takeaways render the shared general prompting advice catalogue and the course journey section is removed from Learning progress | T-20261216-001 | [ADR-0071](../adr/0071-employee-dashboard-analytics.md), [ADR-0075](../adr/0075-general-prompting-advice.md) |
| [Shared application chrome](shared-application-chrome.md) | **accepted / implemented** (#398, 16 Dec 2026) | T-20261216-001 | [ADR-0072](../adr/0072-shared-application-chrome-and-underline-convention.md) |
| [Question and Assessment config files with embedded Materials](config-files-with-embedded-materials.md) | **accepted / implemented** for the Question (#426) and Assessment (#427) config files, 17 Dec 2026 | #413 | [ADR-0084](../adr/0084-versioned-config-files-with-embedded-materials.md) |
| [Forwardable Material permission](forwardable-materials.md) | **accepted / implemented** (#399, 17 Dec 2026); **extended 17 Dec 2026 (#408–#410):** Single prompt authoring, Attach to prompt and Reference prompt attachments | T-20261216-001 | [ADR-0073](../adr/0073-forwardable-material-permission.md), [ADR-0077](../adr/0077-single-prompt-materials-attachments.md) |
