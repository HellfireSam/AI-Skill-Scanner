# Documentation map

Start here. This page says which document is authoritative for what; when two documents disagree
about a fact, the document named here for that fact wins. Generated facts — status, gates, seed
counts and the decision index — are produced from source and checked in `npm run check:docs`, so they cannot
drift by hand.

## The four live classes

| Class | Authoritative | Covers |
|---|---|---|
| **Run** | [README](../README.md), [deployment.md](deployment.md), [testing.md](testing.md) | How to install and run the app, how to operate it, and how to run the suites and read each gate |
| **Vocabulary** | [CONTEXT.md](../CONTEXT.md) | The domain terms; use exactly these words |
| **Decisions** | [STATUS.md](../STATUS.md) and the generated [ADR index](adr/README.md) | Current status, gates and seed counts; every decision with its own status; the durable ADR bodies |
| **Contracts** | [pipeline-contract.md](pipeline-contract.md), [question-config/conversation-question-config.md](question-config/conversation-question-config.md), [conversation-scoring-rubric.md](conversation-scoring-rubric.md) with the generated [instrument catalogue](question-bank/instrument-catalogue.md), [skill-catalogue.md](skill-catalogue.md), [specs/](specs/README.md) | The developer material and seed contract, the configuration-file contract, the scoring rules, Skill packages and governed egress, and the one-page reviewed backend specs |

Supporting live documents:

- [PRODUCT.md](../PRODUCT.md) — product truth and commitments; [DESIGN.md](../DESIGN.md) — the visual
  design system; [architecture-session-engine.md](architecture-session-engine.md) — the design of
  record for structure and behaviour.
- [question-bank/README.md](question-bank/README.md) — the authoring specification for the seeded
  bank, including the design notes for
  [operations-customer-fix-priority](question-bank/operations-customer-fix-priority.md) and
  [operations-fix-prioritisation-evidence](question-bank/operations-fix-prioritisation-evidence.md).
- [conversation-instrument-reseed.md](conversation-instrument-reseed.md) — the operative reseed
  policy; [question-configuration-console.md](question-configuration-console.md) — the console plan;
  [deployment-notes.md](deployment-notes.md) — deployment, migration and rollback ordering.

## Non-live corpora (kept, not authority)

- [review/WORKFLOW.md](review/WORKFLOW.md) — the Wireframe Reworker design-review workflow contract;
  [review/BOOTUP.md](review/BOOTUP.md) boots the review surfaces. Nothing under `docs/review/` ships;
  the retired history is on the `repo-archive` branch ([review/ARCHIVE.md](review/ARCHIVE.md)).
- [history/README.md](history/README.md) — the historical release narrative and the retired plan and
  walkthrough.
- [research/](research/) — primary-source research notes, explicitly research-era.
- [agents/domain.md](agents/domain.md) — workflow notes for agents working in this repository.

## Where a fact lives

| Question | Document |
|---|---|
| Is the build green; what does each CI job and gate run; how many Questions, per-Question Session records and Assessment-level Attempts does the demo seed; what is each ADR's status | [STATUS.md](../STATUS.md) and [adr/README.md](adr/README.md) (generated) |
| How do I install, run or deploy it, and how do I roll back | [README](../README.md), [deployment.md](deployment.md), [deployment-notes.md](deployment-notes.md) |
| How do I run the tests; what does each gate prove | [testing.md](testing.md) |
| What does a domain term mean | [CONTEXT.md](../CONTEXT.md) |
| Why was a decision made | the record for it in [adr/](adr/), indexed in [adr/README.md](adr/README.md) |
| What does the product promise | [PRODUCT.md](../PRODUCT.md) |
| What does the interface look like and why | [DESIGN.md](../DESIGN.md) |
| How is the system built | [architecture-session-engine.md](architecture-session-engine.md) |
| How do I author a Question, a Material or a Skill | [question-config/conversation-question-config.md](question-config/conversation-question-config.md), [question-bank/README.md](question-bank/README.md), [skill-catalogue.md](skill-catalogue.md) |
| How does the design-review workflow work | [review/WORKFLOW.md](review/WORKFLOW.md) (contract), [review/BOOTUP.md](review/BOOTUP.md) (boot) |
| What did the documentation look like before | [history/README.md](history/README.md) |

If a fact is missing from this map, add it to the document that owns it and link that document
here — do not start a second ledger.
