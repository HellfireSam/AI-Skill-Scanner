# ADR-0036: Conversation assessment instrument — configuration-driven rubric, protocol v3 and execution certificate

**Status:** accepted and **built (calibration pending)** — Phase 6 (spec #55, tickets #56–#62). The instrument, protocol v3, the separate judge Model, the scoring path, the execution certificate and the surfaces are implemented; `test:conversation-assessment` is the offline G11 gate. The two-rater calibration study has not run (it needs the first real pilot's Attempts), so every surface labels the instrument “Not calibrated — evidence attached”, the status stays `draft`, and no code path claims calibration. Stored unscored Attempts are never backfilled: the seeded demo keeps its pre-instrument Attempts unscored and authors the instrument as a later configuration version. The remaining Phase 6 work is the demo's scored Conversation Attempts with committed v3 judge fixtures and the live-fixture re-record note (#62).

**Charter addenda (spec #55).** Two decisions were taken when the phase was chartered: protocol v3 resolves a **separate judge Model** through the Provider catalog (`JUDGE_MODEL`, boot-validated, masked, cost-attributed, identity in `pipelineHash`), so Conversation is not self-graded — v2/Open-Ended keep the harness model so G2 parity and stored validations are untouched; and the seeded default instrument enables the **13 required fields** (8 `prompt` + 5 `output`), with the 8 conditional `prompt` fields as explicit Admin opt-in instead of on-by-default. The phase starts after the governed-egress batch (#49–#54, ADR-0037), which is now complete.
**Complements:** ADR-0003 (five-dimension scoring), ADR-0008 (event log), ADR-0011 (Conversation type and the unscored MVP), ADR-0012 (async judging), ADR-0017/ADR-0023 (Attempt Policy and Final Score), ADR-0020 (Turn tree, SSE and frozen evidence), ADR-0024/ADR-0026 (admin-owned, database-backed configuration), ADR-0025 (execution-validated Ready), ADR-0030 (Provider/Model catalog).

## Context

ADR-0011 deliberately left Conversation Attempts unscored: the single-turn dimensions did not map to multi-turn work, and a whole-conversation judge would have pre-empted the assessment framework. The evidence contract and the Event log were frozen so the framework could be built later without a schema migration. The pilot now stores Conversation Attempts as `unscored`, shows them as "awaiting assessment" and excludes them from bands (Phase 3).

[The research note](../research/conversation-assessment.md) evaluated the available frameworks, vendors and scoring methods. Its conclusions that shape this decision:

- The 4D framework publishes competencies, sub-competencies and a 24-indicator inventory, but **no levels, evidence rules or psychometrics**; the AI Fluency Scan adds levels and evidence rules but declares itself *draft, not calibrated*, caps trace-only placement at L2 and forbids required trace evidence; AISA's adaptive interview and real-time steering would break the platform's identical-harness claim and its rubric is not licensed for reuse.
- Decomposed **binary per-criterion judging** agrees better with expert judgement than a single holistic verdict (CheckEval; Codility's measured criterion-level agreement), and it is the shape the platform already uses for Rubric Fields.
- A bounded conversation cannot evidence every construct: Platform Awareness and Transparency are out by construction; Diligence is present only at the data-handling and verification edge.
- Base rates are priors, not standards; a behaviour the task never occasions must be recorded as **not elicited**, not scored zero.
- Every calibrated number in the market is either vendor-published or still a target; the number that makes a rubric defensible has to be computed on our own Attempts with human raters.

The operator-facing detail — every dimension, every verbatim field, and the inspiration for each row — is [conversation-scoring-rubric.md](../conversation-scoring-rubric.md). This ADR records the decision and its boundaries.

## Decision

**1. The instrument is configuration, not code.** The rubric is an ordered set of Rubric Fields stored per Question in `rubric_fields` and authored through the Assessment tab, using the existing configuration-version machinery: every save appends an immutable Configuration Version with an actor, a Session pins the version it started under, and a change drops Ready until revalidation. The default instrument is a **data-only seed** catalogue (for example `questions/<key>/rubric.json`, migrated into `rubric_fields`); the runtime never reads the seed file. Two nullable authoring columns are added: `elicitation` (`required | conditional`) and `source_ref` (the field's authoritative source, for provenance).

Consequence: field wording, targets, weights, ordering, elicitation, source references, dimension weights, budgets and case content can all be tuned by an Admin without a code change. The tuning surface is documented in [conversation-scoring-rubric.md §9](../conversation-scoring-rubric.md#9-tuning-and-scaling-what-is-data-what-is-code). Only structural changes — a new Scoring Dimension, a new Field Kind, a new judge protocol, a new evidence type or a change to the score curves/bands — need code.

**2. Conversation reuses the five-dimension envelope.** `output` scores the **Submission** (Deliverable); `prompt` scores the examinee's **Turn inputs on the Active Path** (Conversation); `token_efficiency`, `time_spent` and `execution_time` are the existing engine computations. Default dimension weights are 35/35/10/10/10, stored per Question and admin-editable. There is **no new Scoring Dimension, no new dimension or Attempt column and no new Attempt status**: `scoringColumns` already maps exactly five dimensions and the Attempt score columns already exist. Existing Multiple Choice and Open-Ended scores are untouched (G2 parity remains the safety net).

The process fields are a binary/counted rubric over the published 4D indicator inventory; the deliverable fields are case-specific and self-designed. Field kinds stay `boolean | count_at_least | count_at_most`; partial credit is expressed as counts or multiple thresholds, never as an invented 0.5.

**3. The assessed transcript is the Active Path plus the declared Submission.** Displaced branch Turns stay in the Event log as evidence and may be counted as revision context, but are never judged text. The whole tree is not scored: the examinee cannot navigate displaced branches, and a single edit would otherwise change the denominator of the score. The panel that judges the Attempt sees the **pinned** configuration (statement, Materials, Capabilities, Harness limits), the Active Path with Turn ids and quotes, the Submission and its attachments' extracted text, and the branch counts — never the Reference Conversation or another examinee's data. The payload is assembled from the Event log, the authoritative record.

**4. Judging is asynchronous and versioned.** A new **protocol version 3** (conversation) is a superset of the judge-only protocol v2 and is dispatched on `session_finished` through the existing `judge.run` queue and transaction join. The Attempt is created in `scoring` with the rubric snapshot; the worker returns one judged entry with a per-field value, `elicited` state, Turn anchor and verbatim quote; the engine applies it through the existing scoring math and moves the Attempt to `scored` (or `failed` on a terminal error — never a fabricated score). Idempotency reuses the Session's `judge_status = 'pending'` gate; a Session has exactly one offline judging job, so no parallel status column is added in this phase. v2 is unchanged for Open-Ended.

**5. The Reference Conversation is replayed and judged, but no score threshold gates Ready.** The Conversation `validation.run` branch gains the assessment step: after the harness replay it judges the replayed transcript and the declared Submission, requires a judgement for every field and requires every **required** field to be elicited (the elicitation proof), and stores the field judgements, a **Reference Score** baseline with the existing drift flag, the judge model, judge protocol version and judge agreement in the certificate. The Reference Score is **recorded, reported and drift-tracked, never gated on**. TestDome/Codility-style high-water marks are not usable while both the agent and the judge are non-deterministic; a later phase may add a soft drift warning without making a Question unready.

The certificate's fingerprint includes the **judge identity** (engine version, protocol version, judge model catalog id) in the validation's `pipelineHash`, so a change to the shared conversation judge re-baselines honestly instead of silently retaining Ready. A Question with **no Conversation rubric fields** keeps today's behaviour: structural validation only, Attempts unscored, shown as awaiting assessment.

**6. Calibration is a claim-level gate, not a readiness gate.** Judge self-agreement (2–3 judge passes, majority per field), reference stability, then a two-rater human study reporting per-field agreement and Cohen's κ. The starting bar is κ ≥ 0.6 between two independent raters, following the AI Fluency Scan's release criterion; fields below it are rewritten or dropped. Until it passes, the instrument is labelled "calibrating" beside the score; it never blocks a Question from being taken. The platform does not infer personas, "types" or hiring recommendations from an Attempt.

**7. Opt-in and additive.** No backfill: existing `unscored` Attempts stay unscored, because stored Attempts are never re-scored (ADR-0017/ADR-0023). The offline demo gains scored Conversation Attempts through the engine with committed judge fixtures, alongside the legacy awaiting-assessment ones. Preview Sessions remain unscored in this phase (ADR-0014).

## Consequences

- **Schema:** two nullable `rubric_fields` columns only. No new dimension, no new Attempt column, no migration of stored Attempts, no change to the Event contract.
- **Judging protocol:** v3 is additive; the v2 Open-Ended path and its parity fixtures are unchanged. The Python worker stays judge-only and standard-library-only.
- **Coverage:** the instrument claims Conversation-observable behaviours plus the declared deliverable. It explicitly does not claim Delegation–Platform Awareness, Diligence–Transparency, AI fundamentals/tool-landscape knowledge, reflection or a person-level level; copy, certificate and dashboard labels must say so.
- **Licence and provenance:** the 4D framework prose is CC BY-NC-SA (V1.1 also ND), the Scan's descriptor layer is CC BY 4.0 but uncalibrated, and AISA's rubric is reserved. Field wording is authored locally; the framework is cited as a pinned reference and each field records its `source_ref`. Legal advice or permission precedes external customer use.
- **Risk carried:** elicitation failure (materials that never occasion discernment), the artifact effect (polished Files Out outputs suppressing evaluation), same-model judging bias until the judge Model is separated, judge cost on long transcripts, and the calibration debt. These are recorded in [conversation-scoring-rubric.md](../conversation-scoring-rubric.md) and the research note.
- **Documentation truth:** while this is designed and not built, every canonical doc must describe this as design — not as delivered. `CONTEXT.md`, `PRODUCT.md`, `implementation-plan.md`, `architecture-session-engine.md`, `pipeline-contract.md`, `README.md` and `HANDOFF.md` are updated with that distinction; the default instrument is [conversation-scoring-rubric.md](../conversation-scoring-rubric.md).

## Phasing (Phase 6; each slice offline-testable)

1. **Protocol v3 + conversation judge** — types, Python worker, fixtures, injection-resistant prompts; `test:conversation-assessment`.
2. **Engine scoring path** — Conversation `finalize` → `scoring` Attempt + queued job; apply/failure/retry/stale sweep; recorded conversations score through the engine.
3. **Instrument wiring** — Conversation fields in the API and Assessment tab; the two authoring columns; config hash/rubric snapshot; applicability and default weights; analytics/Employee View/dashboard conditions.
4. **Certificate** — assessment step, Reference Score + drift, judge identity in `pipelineHash`, Ready branch.
5. **Surfaces** — Evidence Plate field evidence with Turn anchors, employee/dashboard copy, register, authoring guidance.
6. **Calibration + docs** — re-judge/agreement script, human worksheet, instrument status; seed the demo Question's fields and scored Attempts; ADR/doc truth pass.

## Alternatives rejected

- **Adopting AISA's rubric or the Scan's scale** — architectural mismatch (adaptive interview/steering), uncalibrated, and not licensed for reuse; both remain design references only.
- **One holistic LLM judge** — measured as repeatable but poorly correlated with experts; unexplainable per criterion.
- **Submission-only scoring** — collapses Conversation into a slower Open-Ended question and discards the multi-turn evidence.
- **Whole-tree scoring** — rewards work the examinee cannot see or navigate and destabilises the denominator.
- **A Reference Score threshold gate** — flaky and misleading with a non-deterministic agent and judge; it would recreate the full-marks oracle ADR-0025 retired.
- **Scoring-by-code** — any design where tuning wording or thresholds needs a developer is rejected by §1 of this ADR; the default catalogue is data.

## Implementation status (Phase 6)

- **Schema/configuration (#59):** `rubric_fields.elicitation` and `source_ref`; Conversation applies to the five dimensions (default 35/35/10/10/10); the 21-field default catalogue ships as data (`data/instruments/conversation-default.json`) and enables the 13 required fields; the Scoring tab authors the full instrument; fields/weights enter the configuration version, hash and Session snapshot; a Question with no fields keeps the unscored evidence path.
- **Protocol v3 + judge Model (#57):** `src/lib/judge/protocol-v3.ts`, the payload builder, the judge-only Python worker path (standard library only, injection-resistant prompts) and `JUDGE_MODEL` (catalog-validated at boot, masked in the Platform record, used by v3 only; v2 stays on the harness Model).
- **Scoring path (#58):** a finish creates the `scoring` Attempt with the frozen evidence and enqueues v3 in the same transaction; `applyConversationJudgeOutcome` scores the five dimensions, stores per-field evidence with Turn anchors/quotes, attributes judge usage to the judge Model, is idempotent, records terminal failures and is covered by the stale sweep and G3 rebuild.
- **Certificate (#60):** the Conversation `validation.run` branch judges the replayed Reference Conversation, requires every field judged and every required field elicited, records the Reference Score with drift and the judge identity inside the material/pipeline fingerprint; the score never gates Ready.
- **Surfaces + calibration (#61/#62):** the Evidence Plate prints per-field evidence with anchors and the judge identity, the employee/dashboard/register copy uses “Not assessed” / “Not calibrated — evidence attached”, and `npm run calibration:agreement` emits per-field judge self-agreement plus the two-rater worksheet and κ command.
- **Gate:** `npm run test:conversation-assessment` (G11) covers protocol, payload, certificate, scoring path, idempotency, sweep and judge-Model separation offline against real Postgres and the real Python worker.
