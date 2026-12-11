# Session Engine architecture (design of record)

**Status:** accepted. This document is the design of record for the platform after the multi-turn direction change. Phases 1–4 are complete and the pilot cut is landed: the engine is the only path, the legacy single-turn surface is deleted, the offline demo is produced through the engine, and the G5 acceptance run closes Phase 3. Phase 4 is complete: the declarative Provider/Model catalog (ADR-0030, #31) owns Provider connections, Model capabilities and pricing for the Agent, the judge and the fixture generator; the local document extraction port (ADR-0029, #32) turns accepted uploads into text with provenance and explicit failure; Materials are disclosed Material Items over immutable Question Assets with pinned Session configuration — text, documents and, since #43, PNG/JPEG images that are delivered natively to a vision-capable Agent rather than extracted (ADR-0028, #34/#43) —; Files Out runs the built-in `create_document` Tool through the bounded Tool loop to produce deterministic generated Artifacts (ADR-0032, #33); and Files In/Images In send examinee Turn inputs into the model as extracted text or native image parts with recorded evidence (ADR-0031, #35). Phase 5 has started: developer-defined Skill packages are registered read-only, whitelisted per Question and executed through the same bounded Tool loop with every invocation recorded (ADR-0035, #36). The pilot is internal only and retains all data indefinitely until a retention and deletion policy exists (ADR-0018); retention hooks are not implemented by the Phase 4/5 slices. Later phases are specified in [implementation-plan.md](./implementation-plan.md). Vocabulary is defined in [CONTEXT.md](../CONTEXT.md); decisions are recorded in [docs/adr/](./adr/).

## Implementation status

| Area | Status |
|---|---|
| Design (this document, CONTEXT.md, ADRs 0008–0046, implementation plan) | **Settled** |
| Ready and Validation (queued, derived Ready with harness/model invalidation) | **Built** — ticket #14; no request path runs Python or the provider |
| Postgres runtime foundation (Drizzle schema + migrations, typed boot config, health endpoint, CI) | **Built** — Phase 1 baseline |
| Persistence port, demo seed and Organization-scoped repository | **Built** — SQLite removed; every request's Organization comes from the authenticated session |
| Seed profiles: default **pilot bank** (three Questions, one per Question Type) vs explicit **full** catalogue, with scored demo Attempts for the pilot Conversation (#168/#169/#171) | **Built** — `npm run seed` (pilot) and `npm run seed:full`; the profile is explicit at the seed entry point and every suite pins the profile it needs; `test:persistence`/`test:analytics` prove pilot then full |
| Pilot-cut rubric model, superseded in the fixed-instrument wave: the fixed five Conversation rubrics plus per-Question guidance and authored Deliverable fields, per-field assessor context / protocol v5, the Deliverable-from-blank Ready gate, plain-word source references and no admin-visible hashes (#164–#167, #281–#294, ADR-0036 amendment, ADR-0057) | **Built** — `src/lib/conversation-fixed-rubrics.ts` + `data/instruments/conversation-default.json` (five fixed rubrics; one shared save/reseed normalisation), `src/lib/rubric-display.ts` plain words, the every-configured-field certificate rule, the Deliverable Ready gate and worded readiness/report copy |
| Containerised web + worker, pg-boss queue, structured logs, health checks | **Built** — one image, two processes; queue integration test proves retry/dead-letter |
| Provider adapter (streaming, tool loop, retries/timeouts, offline fixture mode) | **Built** — contract-tested against a local stub |
| Provider/Model catalog, capability metadata and OpenRouter-compatible seam (#31, ADR-0030) | **Built** — declarative Providers/Models with boot and save validation, one resolution function for Agent/judge/fixtures, masked Platform record |
| Document extraction port with local adapters and provenance (#32, ADR-0029) | **Built** — offline fixtures for PDF/DOCX/XLSX/CSV/TSV/TXT/MD/JSON, limits, truncation and explicit needs-OCR failure |
| Material Items, Question Assets (text, documents and PNG/JPEG images), Material upload/download, Session configuration pinning (#34, ADR-0028; #43–#44); Material-title prompt identifiers with a hidden positional alias (#41–#42, #215–#216) | **Built** — G7 `test:materials`: contract, migration, document extraction and image no-extraction, upload/scan, image preview and signed downloads, Ready invalidation with the vision gate, pinned Turns/evidence, and the shared template-variable contract |
| Files Out: bounded Tool loop, `create_document` and deterministic DOCX/XLSX/CSV/Markdown builders (#33, ADR-0032) | **Built** — generated-kind Artifacts with Tool-call provenance, downloads, evidence, G3 rebuild and a recorded step-limit verdict; `test:tools` |
| Files In/Images In: Turn-input Artifacts, extracted document text, native image parts, forwarded document/image Materials and vision gating (#35, ADR-0031; #45) | **Built** — G7 `test:files`: upload route Capability/flag/type/size/count enforcement, extraction at upload, per-Turn file cap, in-Agent-context image delivery (provider payload capture), forwarded-image provenance/refusals, evidence + G3 linking, transcript/Session report rows and the certificate scope note |
| File-work Conversations: binary seed Materials as Question Assets, Submission and Files Out document extraction for protocol v4, Files Out exercised by the Reference Conversation replay, a shared filesystem object store and four seeded Workbook Questions (#95–#104, ADR-0040) | **Built** — G12: seeded XLSX/DOCX/PNG Materials, generated workbooks recorded and attached as Submissions, the judge reading the workbook's extracted cells, `requiredArtifacts` checked in the certificate, and the file-work Questions Ready with scored file-submission demo Attempts |
| Skills: repository-defined versioned packages, read-only registry, per-Question whitelist and recorded Tool invocations (#36, ADR-0035); sample packages `table-analysis`, `business-dates` and `data-extraction` (#46–#48) | **Built** — G8 `test:skills`: content hashes, whitelist and `SKILL_EXECUTION_ENABLED` gates, `skill_invoked`/`tool_call`/`tool_result` Events, Turn projection, G3 rebuild, frozen evidence, and deterministic bounded sample Tools |
| Governed network egress (`network: true` Skill packages, `src/lib/egress/`, offline fixture replay), the `web-research` search/fetch package and the recorded guardrails: per-Question `EgressPolicy` with the advisory relevance warning, fail-closed untrusted-content screening, `egress_call` evidence and `egress` usage/cost activity (#50–#54, ADR-0037) | **Built** — `test:egress`: URL/DNS/redirect/timeout/size/content-type rules, budgets, fixture replay, the async/network Skill contract, masked Platform record, the G6 network guard, relevance warn/outage, page block/outage refusals, warning rendering and egress cost snapshots |
| Auth.js login, roles and route tenancy | **Built** — invite-based credentials, admin/employee roles, session-derived Organization, HTTP-seam suite |
| Session Engine spine: Session/Turn/Event projections + rebuild, Multiple Choice end-to-end, Preview Sessions, session endpoints | **Built** — ticket #9 |
| Single prompt on the engine with asynchronous queued judging, Repeat Count execution, G2 engine replay | **Built** — ticket #12 |
| Phase 2 cutover: legacy surface deleted, demo seeded through the engine, G6 build guard | **Built** — ticket #15 |
| Conversation type: branching Turn tree, active path, one Session token limit, Submission engine, unscored evidence Attempts | **Built** — ticket #16 (ADR-0020) |
| Conversation assessment instrument (fixed five-rubric instrument, per-field assessor context / protocol v5, separate judge Model, certificate extension) | **Built (calibration pending)** — ADR-0036/ADR-0057, [conversation-scoring-rubric.md](./conversation-scoring-rubric.md), G11 `test:conversation-assessment` + `test:assessor-context` |
| Per-Question Capabilities: typed, stored, hashed, snapshotted, admin-editable through the question API; branching gated | **Built** — #16; Config View capability controls with Conversation authoring (#20) |
| Conversation Ready: admin-triggered queued Reference Conversation replay through the same `validation.run` job; replay expectations stored on the certificate; admin preview of not-ready Conversations | **Built** — #16, #20 (ADR-0022) |
| Conversation chat surface: pure transcript reducer, composer, edit/regenerate controls, timer, Standard-harness stamp, guardrail limit messages | **Built** — #17 |
| Attempt Policy (`maxAttempts`, aggregation), attempt limit enforcement, per-Attempt policy snapshots and derived Final Score | **Built** — #21 (ADR-0023) |
| SSE session Event stream with sequence ids and resumable reconnect; idempotent Turn submission | **Built** — ticket #16 |
| Object storage port, upload pipeline with malware scanning, content-addressed Artifacts, signed download URLs | **Built** — ticket #18 (ADR-0021) |
| Submission panel: the confirmed final response (final Agent reply + generated Active-Path files) composed at finish by the shared finish/confirmed-response predicate, rendered read-only as stored evidence; no typed declared answer | **Built** — #19, reshaped by #143/#145 (ADR-0045) |
| Pilot dashboard analytics: scored vs No-score Attempts, Function grouping, derived Final Scores, per-Question counts/token usage, Preview exclusion | **Built** — #23 |
| Screening: deterministic rules + catalog classifier, fail-closed verdicts, resumable blocked Turn, Material-save and Tool-argument screening, advisory duplicate/padding | **Built** — Phase 5 (#37, ADR-0033) |
| Usage/cost: immutable Cost Snapshots, per-Turn/Attempt totals, read-only dashboards by Question/Function/employee/day split by activity | **Built** — Phase 5 (#38, ADR-0034) |
| Session report: shared read-only record for Attempts and Preview Sessions (provenance, active-path transcript, per-Turn tokens/latency, tool calls, Artifacts, guardrail verdicts, Submission downloads, scored field evidence); admin Session register separates Attempts from Previews | **Built** — #22 |
| Employee View: Ready-only Question list for the Function with attempt counts/remaining attempts/Final Score, start and resume (one live Session per Question, resumed after reload/reconnect/deployment), take/resume on the Examinee View, own read-only Attempt history, Conversations with no instrument shown as **No score** | **Built** — #24 |
| Hardening: CSRF origin verification on every mutating route, per-user rate limiting, route-by-route auth/role/ownership/tenancy proof and the one error contract — the G4 boundary suite | **Built** — #25 |
| G5 acceptance run and pilot release | **Built (pilot cut, #170)** — one Playwright journey over the compose stack in fixture mode, seeded with the **pilot** profile: admin login and persisted Preview Run of the retained Conversation, a workbench edit dropping Ready and the validation restoring it, employee invite/login and the Ready list, then the fix-prioritisation Conversation from streamed replies through branching and confirm-and-submit to a stored Attempt and its Session report (provider exchanges committed under `data/provider-fixtures/` and proven offline by `test:acceptance-fixtures`); G1–G11 all run in CI |
| Operator console (#27, ADRs 0024–0027) | **Built** — deployment flag; read-only Configuration Register and masked Platform record; execution-certificate Ready with Reference Score/drift and generic judging fallback; database-backed immutable configuration versions with actor, DB-resolved runtime, four-tab workbench with `Save`/`Save & validate`, history/rollback and Session/Attempt provenance |

## 1. What the architecture is

One engine serves every Question Type. A **Session** is the durable container for one run at a Question; it holds a tree of **Turns**, a **Submission** for Conversation questions, **Artifacts**, and an append-only **Event** log. The same engine runs `multiple_choice`, `open_ended` and `conversation` questions through a strategy per type, so there is one lifecycle, one guardrail chain and one evidence model rather than a branch per type.

```
Browser (chat UI, SSE, uploads, artifact download)
      |
Next.js (UI + thin route handlers; Auth.js sessions)
      |
Session Engine (TypeScript domain layer)
  - QuestionStrategy per type: start / handleUserTurn / finalize
  - Guardrail chain: pre-call, post-call
  - Event store (append) + projections (same transaction)
  - Provider Adapter -> OpenAI-compatible endpoint (thin fetch adapter, ADR-0019)
      |
pg-boss job queue --> Node workers (upload scan/extraction) --> Python judge worker
      |
Postgres (migrations via Drizzle)   Object storage (Artifacts)
```

The interactive path is TypeScript. Python remains the language of developer-owned **Judging Pipelines** (the shared generic engine, or an optional per-Question `judge.py` override) and the future assessment framework, running only behind the queue.

## 2. Naming: type and capabilities

A Question is described by two orthogonal fields:

- **Question Type** (`type`): `multiple_choice`, `open_ended`, `conversation` — the interaction model.
- **Capabilities**: `filesIn`, `imagesIn`, `filesOut`, `skills[]`, `branching` — optional interaction features enabled per Question.

Type answers "what kind of interaction is this"; capabilities answer "what is enabled". Capabilities are **operator/Admin-owned** question configuration, and a disabled Capability is enforced by the engine and the upload path rather than merely hidden. The Harness Profile is likewise operator configuration stored in the database; ADR-0024 and ADR-0026 supersede ADR-0013, and the repository `questions/<key>/harness.json` file is only the seed-migration source. The catalog rejects a saved Capability the selected Model cannot support (ADR-0030).

## 3. Domain model

```
Organization 1--* Function 1--* Question
Question 1--* Session            Session 0..1 Attempt
Question 1--1 Harness Profile    (operator-owned, in the configuration version, versioned by hash)
Session 1--* Turn                (tree via parentTurnId; one active path)
Session 0..1 Submission          (Conversation only: text + Artifacts)
Session 1--* Event               (append-only, ordered, hash-chained)
Turn 1--* Artifact               (uploaded or generated)
Question 1--1 Attempt Policy     (maxAttempts + aggregation)
Question 1--* Material Item      (ordered, inside a configuration version)
Material Item 0..1--1 Question Asset (immutable, content-addressed file)
```

- **Session**: one run at a Question, origin `examinee | preview`, status `active | finished | expired | abandoned`. A Session taken by an employee becomes an Attempt when it finishes; a preview Session never does.
- **Turn**: one examinee input plus everything the Agent Under Test produces in response to it, including Tool calls and any generated Artifacts. The unit of branching.
- **Material Item**: one unit of a Conversation's Materials — a text block or a Question Asset — with its own shown-to-examinee, downloadable and in-Agent-context Disclosure channels (ADR-0028). Materials live only in the configuration document.
- **Question Asset**: an immutable, content-addressed file owned by a Question's configuration, with its extracted text and extraction provenance; configuration versions reference it by id.
- **Submission**: the confirmed final response for a Conversation — the final Agent reply on the Active Path plus the Artifacts the Agent generated on that path, composed at finish (ADR-0045). At most one per Session, fixed once the Session is terminal. A historical Session may also carry a manual Submission attachment recorded before confirm-and-submit; new Sessions never create one.
- **Artifact**: any file or image stored with a Session, identified by content hash and kind: a Submission attachment or a file the Agent Under Test generated through a Tool (ADR-0032).
- **Event**: immutable, ordered record of something that happened in a Session; authoritative for replay and assessment.
- **Attempt**: a finished examinee Session, storing Dimension Scores and Weighted Total where scoring applies, its Submission, and the evidence needed to assess it.
- **Harness Profile**: operator-configured, versioned execution configuration (system prompt with question-context variables, model and sampling, allowed skills, limits), stored in the database as part of the immutable configuration version. A Session pins its configuration version and every Turn resolves from it (ADR-0028).
- **Attempt Policy**: admin-editable, per question: `maxAttempts` (default 1) and `attemptAggregation` (`first | latest | highest | average`, default `highest`).
- **Question content**: the operator authors the statement, Materials (the content supplied to a Conversation's Agent Under Test), desired answer, time limit, Capabilities and Attempt Policy, plus the Harness Profile, Test Cases/Reference Answers and Reference Conversation; judging code and scoring constants stay developer-owned.

## 4. Session lifecycle and branching

1. **Start**: creates a Session (origin, status `active`, harness version, config hash, model id). Opening a Session does not consume an Attempt.
2. **Turns**: each user input creates a Turn (`parentTurnId` = the active leaf); the engine runs the agent loop, streams events, and records usage, latency, tool calls and artifacts.
3. **Branching** (Conversation, when `branching` is on): editing an earlier Turn or regenerating a Turn creates a new sibling Turn under its parent and moves the active chain; the displaced subtree is retained but inactive. The active path is derived from the Turn tree: the newest root wins (editing the first Turn creates a new root) and at every level the newest child wins, so the chain needs no extra pointer column and rebuilds from the log. An append must hang under the active leaf as it is at insert time; if another request recorded a Turn while the model was generating, the engine returns `409 TURN_CONFLICT` rather than silently branching. No branch-navigation UI in the MVP.
4. **Submission**: Conversation only. The engine composes one Submission at finish from the Active Path — the final Agent reply plus generated files, extracted for the judge — so there is no typed declared answer and no draft to revise; the examinee confirms via confirm-and-submit. A Conversation Attempt exists only when the Session has at least one Turn; an expiry with Turns composes the same response and an expiry with no Turns is abandoned.
5. **Finish**: explicit confirm-and-submit (Conversation requires at least one Turn; the composed final response is the deliverable) or automatic on the time limit (`expired`).
   - Finished examinee Session with at least one real Turn → **Attempt**. A time-limit expiry with zero Turns → `abandoned`, no Attempt.
   - Finished preview Session → persisted, flagged, judged when its instrument has rubric fields, never an Attempt.
6. **Scoring**: `multiple_choice` is scored deterministically and synchronously at finish. `open_ended` creates the Attempt in a `scoring` state and enqueues the judge job; the result appears when the score lands. `conversation` creates an unscored Attempt with its frozen evidence snapshot when the pinned instrument has no rubric fields; with rubric fields it creates a `scoring` Attempt, enqueues the protocol v5 judge in the same transaction, and stores the field evidence and Weighted Total when the result lands (ADR-0036).
7. **Abandoned**: a Session left active past its window becomes `abandoned`; no Attempt; does not consume an attempt under the Attempt Policy.

## 5. Event log

- Append-only, per Session, with monotonic `seq`, timestamp, actor, kind, payload and `prevHash`/`hash` for tamper evidence. In the schema the Event log deliberately has no foreign key to the `sessions` projection row: the log is the root, so projections (the Session row, its Turns and its Attempt) can be dropped and rebuilt from zero.
- Written in the same transaction as its projections; projections are rebuildable from zero and have a rebuild test.
- No session mutation may bypass the event store.
- Event kinds: `session_started`, `user_prompt`, `artifact_added`, `skill_invoked`, `model_request`, `model_response`, `tool_call`, `tool_result`, `artifact_created`, `egress_call`, `usage`, `guardrail_verdict`, `turn_refused`, `turn_interrupted`, `branch_created`, `submission_updated`, `judging_started`, `judging_completed`, `session_finished`, `session_expired`.
- **Consumers**: the UI (projections), the guardrail chain (usage and verdicts), Ready validation (replay), the SSE session API (the log tailed in sequence order with `Event seq` as the frame id and `Event kind` as the frame type, resumable via `?after=`/`Last-Event-ID`), and the deferred assessment framework, which reads **only** the event log.
- Evidence contract for an unscored Conversation Attempt (frozen now so assessment can be built later without migration): every `user_prompt` with full text; per-Turn active path ids; per-Turn token usage and latency; tool calls and Artifacts; guardrail verdicts; the Submission; harness version, config hash and model id; Session start/end timestamps. The read-only **Session report** (#22) renders this contract for stored Attempts and Preview Sessions together with provenance, app-signed Artifact downloads and, for scored types, the stored EvaluationResult with dimension and field evidence; the admin Session register separates Employee Attempts from Preview Sessions and employees read only their own examinee records.

## 6. Question strategies

```ts
interface QuestionStrategy {
  readonly type: QuestionType;
  // No Turn cap (ADR-0043): a Conversation runs until its Session token limit is
  // spent; Single prompt and Multiple Choice are inherently single-Turn.
  start(context): Promise<{ harnessVersion: number | null; modelId: string | null }>;
  handleUserTurn(context): Promise<{
    examineeInput: string | null;
    selectedOptionIds: number[] | null;
    runs?: AgentRunEvidence[];
  }>;
  finalize(context): Promise<StrategyOutcome>;
}
```

`StrategyOutcome` is either `{ kind: "scored", result }` (Multiple Choice, scored
at finish) or `{ kind: "deferred", request }` (Single prompt: the engine
creates the `scoring` Attempt and enqueues the protocol v2 judge request in the
same transaction). The engine owns Event appends, projection writes, the agent
execution port and judge dispatch; a strategy validates and produces Turn content
or a judge request and never needs a database handle. The streaming form
(`AsyncIterable<SessionEvent>`) arrives with the Conversation turn loop in Phase
3, where model tokens stream to SSE; the engine still owns the
`model_request`/`model_response`/`usage` Event writes.

| Type | Behaviour |
|---|---|
| `multiple_choice` | One Turn, deterministic answer-key scoring, no model call, synchronous result. |
| `open_ended` | One Turn; the examinee's prompt is the system prompt (parity with today); agent runs through the engine; judging is asynchronous through the queue; Repeat Count applies. |
| `conversation` | N Turns, branching, tools and skills per capabilities, Submission; `finalize` stores the evidence and, when the pinned instrument has rubric fields, dispatches the async v4 judge. |

`evaluateQuestion` and the `/api/evaluate` route are deleted; a strategy registry resolves the type. The 39 scoring and 16 question-input unit tests remain the functional baseline, extended by engine, API and e2e tests.

## 7. Harness Profile

Operator-owned, per Question, stored in the database as part of the immutable configuration version and hashed into the question config hash. The repository `questions/<key>/harness.json` file is the seed-migration source only: ADR-0024 and ADR-0026 supersede ADR-0013, so the Agent tab in the workbench is the editing surface and every save requires revalidation. The Model id is a catalog id resolved to a Provider connection by ADR-0030. Fields:

- system prompt, with template variables for question context and materials;
- model id and sampling (temperature, top-p, reasoning effort);
- allowed skills/tools;
- the Session token limit (the hard cap every Turn and model call counts against, hidden reasoning included) and the Target token usage (the Token Efficiency scoring target, which never blocks; ADR-0044) plus file-size and step limits. There is no Turn cap and no per-Turn token block (ADR-0043); the provider completion allowance is internal and derived from the Session limit and the remaining budget.

Rules: every examinee on the same question version runs the identical harness; the Agent tab edits it and the execution certificate carries a replay action; changing it appends a configuration version and drops Ready until the new version is replayed; the provider's exact model string is recorded on the Session and a change under a frozen profile drops Ready (model-drift guard). For `open_ended`, for score parity, the examinee's prompt stays in the system role and the harness carries model, sampling and limits only.

## 8. Provider adapter

One provider-specific component, a thin adapter over the OpenAI-compatible chat-completions API implemented directly on `fetch` (ADR-0019). It:

1. maps a provider-neutral request (system prompt, turn path, Artifacts, tools, settings) to the provider format;
2. normalises streaming into one event stream (token, tool-call start/end, done, error);
3. maps responses and usage back into internal types;
4. maps Artifacts (text and image parts) into the provider format; documents are turned into text by the local extraction port (#32, ADR-0029) before the request is built, and images travel natively when the Model declares vision (ADR-0030);
5. runs the tool loop with a maximum step count;
6. applies retries, timeouts and rate-limit handling, logging each failure.

Configuration comes from the declarative Provider/Model catalog (ADR-0030): the default deployment declares one OpenAI-compatible DeepSeek Provider and the approved Models, each with declared vision/tools/reasoning capabilities, a context window and per-token pricing. The catalog resolves a Model id to its Provider connection (base URL, credential from the named environment variable, optional attribution headers) through one function shared by the Agent Under Test, the judge path and the fixture generator. An OpenRouter-compatible Provider is configuration alone — a base URL and optional attribution headers — proven by a stub second Provider in the provider contract tests; no routing or fallback is introduced. The Model a Question's Harness Profile selects must support that Question's Capabilities (Images In needs vision, Files Out/Skills need tools). Separating the judge model for Single prompt v2 remains a documented post-pilot improvement because it re-baselines every validation; Conversation protocol v5 resolves its own `JUDGE_MODEL` through the catalog (boot-validated, masked, cost-attributed), so an instrumented Conversation is not self-graded while v2 and its stored certificates stay untouched. A local OpenAI-compatible endpoint (vLLM/Ollama) is a catalog entry.

## 9. Judging worker and Repeat Count

- `open_ended` finish: Attempt created in `scoring`, a pg-boss job is enqueued in the same transaction as the `session_finished` event. The pg-boss `db` option lets the job INSERT join the engine's Postgres transaction, so finish and dispatch commit or roll back together.
- The Python judge worker receives the recorded agent output(s), rubric fields and budgets; it emits output/prompt field values, evidence, tokens and duration; the engine applies the existing scoring math (`applyJudgeOutcome`) and appends `judging_started`/`judging_completed` Events. The queue payload never stores the provider credential; the worker rehydrates it from its own environment.
- Protocol version 2 is **judge-only**: pipelines no longer execute the agent and no longer build the system prompt.
- Repeat Count: the engine makes N agent calls for the single Turn, the worker judges each output, and aggregation in `src/lib/repeat-count.ts` reproduces the frozen legacy policy (consensus counts/booleans, mean duration, summed tokens, best-matching output; G2 parity cases freeze it). Repeat Count is Single prompt only.
- Reportable judge failures retry with backoff; after the configured retries the terminal failure is recorded on the Attempt (`failed` + error) and the Session (`judge_status = failed`), so nothing is silently stranded. Ready validation runs on the same worker/queue model (#14): the admin trigger writes the `queued` run row and publishes the `validation.run` job in one transaction, the worker replays every Reference Answer through the harness and judge, and the stored run records the config hash, material hash, configuration version, harness hash, Harness Profile version and model string that Ready compares against. A Question with no custom `judge.py` uses the shared generic judging engine. Retries, backoff, a hard timeout, dead-letter visibility and a stale-run sweep apply to it exactly as they do to judging.

## 10. Scoring boundary

Preserved for existing types: three Scoring Dimensions with per-type applicability (ADR-0041), admin-editable weights summing to 100, `fieldScore` semantics, weight renormalisation over surviving dimensions, the Weighted Total formula and the multi-select negative-marking rule. (Proficiency Bands are retired for now; ADR-0046.) These are frozen by a fixture-parity gate; see the plan.

Conversation Questions are scored by the **assessment instrument** (ADR-0036, [conversation-scoring-rubric.md](./conversation-scoring-rubric.md)): the confirmed final response composed from the Active Path (final Agent reply plus the generated Artifacts on it, ADR-0045) under the Deliverable (`output`) dimension, the Active-Path Turn inputs under the Conversation (`prompt`) dimension, and Token Efficiency as the one computed dimension (ADR-0041), judged asynchronously through conversation protocol v5 by a separate judge Model, with per-field assessor context (ADR-0057). There is no new Scoring Dimension, Attempt column or Attempt status: the Attempt is created in `scoring`, moves to `scored` when the result lands (or `failed` on a terminal error — never a fabricated score), and the stored `EvaluationResult` carries per-field evidence with Turn anchors/quotes and the judge identity. A Question with no rubric fields keeps the older behaviour: an unscored evidence Attempt shown as **No score**, excluded from score distributions; the pilot dashboard keeps scored and no-score Conversation Attempts apart (#23, #61). Displaced Turns stay evidence and are not judged. The full seed profile's instrumented Conversation Attempts are scored through this path from committed protocol v5 judge fixtures (recorded-shape; re-record before a live pilot), alongside the eight pre-instrument Attempts that stay unscored; the default pilot profile seeds scored demo Attempts for its Conversation Question (#168/#169). The seeded default and the full catalogue are two explicit seed profiles (see [testing.md § Seed profiles and demo data](./testing.md#seed-profiles-and-demo-data)).

Attempt Policy produces the **Final Score** for dashboard aggregation: the per-question rule (`first | latest | highest | average`, default `highest`) applied across an employee's Attempts. The policy is admin-editable and excluded from the config hash; only finished Attempts count against `maxAttempts` (opening or abandoning a Session consumes nothing, an unscored Conversation Attempt does count), and a start beyond the limit is rejected with `409 ATTEMPT_LIMIT_REACHED`. Stored Attempt scores are never rewritten; the Final Score is a derived view and the policy in force is snapshotted on each Attempt (ADR-0023).

## 11. Submission

Conversation only. One per Session, composed at finish from the Active Path: the final Agent reply plus the Artifacts the Agent generated on that path, extracted for the judge (#143/#145, ADR-0045). There is no typed declared answer and no separate submission step beyond **Confirm and submit**: the examinee confirms the conversation, and the same shared predicate and composition serve the engine, the confirmation dialog and the Session report read model. A manual Submission attachment from a historical Session is rendered as stored evidence but is never created by a new Session. Submission Artifacts are **not** the same as `filesIn`: `filesIn` governs files sent into the conversation as model input, enforced by the Turn-input path and evidenced per Turn (ADR-0031). Single prompt and Multiple Choice Selection Sessions have no separate Submission.

## 12. Files and artifacts

- **Upload (built, #18):** object storage through a port (in-memory offline, S3-compatible with SigV4 in deployment), multipart upload through the app server, MIME/extension/magic-byte and size validation, malware scanning through a scanner port (deterministic offline, ClamAV in production; scan-before-record, fail closed), content-addressed objects keyed by SHA-256 with per-Session Artifact metadata and an `artifact_added` Event, and short-lived app-signed download URLs (no storage credentials in the browser). Accepted kinds are PDF, DOCX, XLSX, CSV, TXT, MD, JSON, PNG and JPEG. Extraction (PDF/DOCX/XLSX/CSV → text/tables) and image handling are Phase 4.
- **Files in (built, #35/#45):** a files-enabled Question lets the examinee attach a document or image to a Turn, or forward a downloadable Material by reference — including an image Material, which reuses the same native-part request path. Documents are extracted once at upload and inserted as text; images are never extracted and become native `image_url` data-URL parts only on a vision-capable Model (`VISION_UNSUPPORTED` otherwise). `filesIn`/`imagesIn` and `FILE_CAPABILITIES_ENABLED` are enforced at upload, forward and request build, the per-Turn `maxFilesPerTurn` cap bounds a Turn, and the input Artifacts (never duplicated for a forward), evidence and Event-log link are recorded (ADR-0031).
- **Materials in the Agent context (built, #43–#44):** a Text Material keeps the rendered `{{materials}}` context; a document contributes its extracted text; a disclosed PNG/JPEG image is read from its pinned immutable Asset on every model call and sent as native `image_url` data-URL parts in one leading user message (the prompt carries only a filename note). Ready, save and start require a vision-capable Model whenever an image is in context, the Session report lists the delivered image Materials (filename, MIME type, size, download; the content hash stays in the read model and evidence rather than in the copy, #167), and each call pays its input-token cost (ADR-0028/ADR-0031 addenda).
- **Files out:** Phase 4 produces documents through deterministic builders in a locked-down worker. There is **no arbitrary code execution** and no sandbox in the pilot (ADR-0016); a workspace-style agentic type is out of scope.

## 13. Skills

Built (#36, ADR-0035; governed egress ADR-0037). Developer-defined, versioned Skill packages live in the repository (`src/lib/skills/`) with a manifest (name, version, description, operator-readable instructions, Tools with JSON parameter schemas) and in-process handlers; the package content is hashed over manifest, schemas, handler source and declared shared behaviour. The registry exposes a read-only list and `capabilities.skills` is the per-Question whitelist of registered names, validated at save and Ready and included in the configuration hash. `SKILL_EXECUTION_ENABLED` (default off) gates whitelisting and execution and is snapshotted at Session start. Whitelisted Tools are offered through the provider adapter's bounded Tool loop; every invocation is recorded as `skill_invoked` plus `tool_call`/`tool_result` Events, projected onto the Turn and frozen in evidence, and a handler failure becomes a recorded failed result fed back to the model. No Skill handler executes arbitrary code, spawns a process or opens a sandbox (ADR-0016, re-confirmed).

This build registers six packages. The offline packages are `policy-reference` and `renewal-math` (the original demo tools), `table-analysis` (summary statistics, group-by/sum, top-N and two-table comparison over JSON rows), `business-dates` (working-day offsets/counts and week/month/quarter/year boundaries on UTC dates with holidays) and `data-extraction` (CSV/JSON parsing, bounded regex extraction and Markdown tables) (#46–#48); their handlers are synchronous and their content hashes are unchanged by the egress work. The sixth is the networked `web-research` package (`search_web` + `fetch_page`, #51–#52). Each package declares JSON schemas, operator-readable instructions and bounded, model-visible refusals; the catalogue and fixture-regeneration steps are in [skill-catalogue.md](./skill-catalogue.md).

### 13.1 Governed network egress

A package manifest may declare `network: true`; the declaration joins the package content hash (only when declared, so existing hashes stay byte-identical), the whitelist/Ready gates and the toolkit. Only a declared handler receives the governed egress port (`src/lib/egress/`); an undeclared handler has no network seam, and a declared handler without a port fails closed with a recorded refusal. Handlers may return `string | Promise<string>`; invocation recording, projection and evidence are unchanged.

The port enforces ADR-0037's mandatory rules on every call and redirect hop: HTTPS only, the default port, no embedded credentials; DNS resolution with a denylist for loopback/private/CGNAT/link-local (including the metadata address)/IPv6 unique-local/link-local/multicast/reserved and IPv4-mapped/6to4 forms, with the connection pinned to the validated address; at most three re-validated redirects with no https→http downgrade; connect and total timeouts; byte and character caps; a content-type allowlist (HTML/XHTML/text/JSON; PDFs and binaries refused); per-Turn/per-Session call budgets. `NETWORK_EGRESS_ENABLED` (default off) and the search credential presence are snapshotted at Session start and gate save, start and every call; `PFE_EGRESS_MODE=live|fixture` is independent of the provider mode. Fixture replay swaps only the transport, so the same validation runs over recorded bytes with no network, key or token spend; bundles are keyed by the stable request hash under `data/egress-fixtures/` and recorded with `npm run fixtures:egress`. Every external call is recorded as an `egress_call` Event (kind, query/URL, final URL, status, bytes, characters, latency, normalised content hash, provider request id, error, and the guardrail verdicts attributed to that call — never the credential or the page body) and one immutable `usage_records.activity = 'egress'` row (provider label, zero tokens, duration, the configured per-call price through the Cost Snapshot path, denominated in the deployment catalog currency); `/admin/cost` reports egress as its own activity. Availability/budget refusals never reach the transport, so they are not external calls: they surface as failed Tool results and recorded verdicts. The recorded guardrail layer wraps the port: the deterministic ADR-0033 rules run on every search batch and fetched page always, the Question's Screening Policy classifier runs on fetched pages when enabled (a block refuses the page as a failed Tool result, an outage refuses it as unavailable, and the Turn always continues), and the per-Question `EgressPolicy` relevance classifier records an advisory, examinee-visible warning that can never block. Search results and page text are framed as untrusted external data, with envelope markers neutralised. No Skill handler calls the network itself, and G6 fails the build on a raw `fetch`/`undici`/`node:http(s)`/`node:net`/`node:dns` call in the Skills/Tools/extraction path or on a direct import of the port's transport/address internals from that path.

## 14. Guardrails

Every model call passes a guardrail chain whose verdicts are logged. Outcomes: `allow`, `warn`, `throttle`, `block`, configured per Question.

- **Pilot scope (ADR-0043, amended by ADR-0044):** two authored token numbers — the **Session token limit**, which caps every Turn and every model call (hidden reasoning included), and the **Target token usage**, which is the Token Efficiency scoring target and never blocks; the limit and not the target drives the examinee's warning and refusal. There is no Turn cap and no per-Turn token block; the provider completion allowance is an internal derived detail, not configuration. Also: file type/size limits, output-size limit, per-employee rate limit, one active Session per employee per Question at a time. Enforced in the engine, not the UI.
- **Built (ADR-0033):** blocking, fail-closed screening of examinee-originated content before the model call — deterministic high-confidence rules then a catalog-resolved classifier — with recorded `guardrail_verdict` detail, a resumable Session on a block, Material-save and Tool-argument screening, and advisory duplicate/padding detection at finish. Screening is opt-in per Question and excluded from the configuration/material hashes (Attempt Policy precedent).
- **Built (ADR-0037, #54):** the governed-egress guardrails — untrusted-content screening of every search batch and fetched page (deterministic rules always, the Question's screening classifier when enabled, a refused source as a failed Tool result with the Turn continuing), the advisory per-Question relevance warning (`EgressPolicy`, excluded from the config/material hashes and pinned at Session start), and the recorded `egress_call` evidence + `egress` usage/cost activity.
- **Built (ADR-0034):** immutable Cost Snapshots per usage event (`usage_records`), denormalised token/cost totals on Turns and Attempts, and read-only cost reporting by Question, Function, employee and day split by activity. A gateway (LiteLLM) remains a documented later option for budget enforcement; there are no caps, alerts or gateway at the pilot, and the event log plus usage rows remain the source of truth for usage.

## 15. Ready and Validation

Ready is derived, never stored (ADR-0025, ADR-0026). It is an **execution certificate**: the replay completes and every Rubric Field returns a judgement, and the Reference Answer's score is recorded per Test Case as a baseline with a drift flag rather than a pass line.

- **`multiple_choice`:** answer key and applicable weights valid. No validation.
- **`open_ended`:** the configuration has a Harness Profile and at least one Test Case with a Reference Answer; a settled Validation covers the current config hash, material hash, configuration version, harness hash, Harness Profile version and provider model string; the replay completed and every Rubric Field returned a judgement. A low Reference Score does not block Ready; an execution error or a missing judgement does.
- **`conversation`:** the configuration is valid (Harness Profile with a system prompt, Reference Conversation of Turn inputs — there is no authored Submission, supported template variables) and a settled replay passes — the script runs to completion within limits, the **derived** expectations hold (the declared `requiredToolCalls`/`requiredArtifacts` where the item declares them, and no guardrail block), every configured rubric field is judged and elicited, the replayed final Agent reply and generated Artifacts are judged as the composed deliverable, and the certificate stores the expectations, configuration version, harness hash, provider model string, config hash and material hash.

Validation is triggered explicitly (admin action in the workbench, run as a queued job) and invalidated by any instrument change — configuration, Capabilities, harness, Test Cases, Reference Conversation, Materials, judging code or provider model string. Every instrument save appends an immutable configuration version with its actor, so the certificate's version is always comparable and rollback is a new version that requires revalidation. Only Ready Questions can be taken by employees; an admin may still preview a structurally valid but not-Ready Conversation, and the Not Ready reason is shown before an employee could take it.

## 16. Attempt policy and the employee experience

Employees authenticate with invite-based credentials, see the Ready Questions for their Function, and may retry up to the Question's `maxAttempts`. Exactly one active Session per employee per Question; opening or abandoning a Session never consumes an attempt. Each employee sees their own Attempts and evidence read-only. There is no Test/cohort/assignment entity in the pilot; that is a product decision for later. The Employee View that surfaces these rules is built (#24): `src/lib/employee-workspace.ts` derives the Ready-only list with attempt counts, remaining attempts and Final Scores, lapses due Sessions lazily on read, reports the live Session to resume (a live Session on a Question that has dropped out of Ready is listed resume-only so revalidation cannot strand work), and the single-turn runner recovers a reload between Turn and Finish by finishing the stored Turn; `/employee` prints the Ready list and own Attempt history, and `/employee/questions/<key>` takes or resumes a Session on the shared Examinee View. The policy enforcement and derived Final Score are built (#21).

## 17. Preview Sessions

An admin's Preview Run is a real Session with `origin = preview`: stored, flagged, guardrailed, subject to retention, visible in the admin Session report, never an Attempt, never in analytics (ADR-0014).

## 18. Persistence, tenancy and security

- **Postgres** with Drizzle migrations; every table carries an Organization reference; tenancy is enforced in the repository layer, not per route.
- **Object storage** (S3-compatible) for Artifacts and exported logs; signed short-lived URLs; encryption at rest.
- **Auth.js** self-hosted, invite-based credentials, roles admin/employee; no SSO at pilot, with an OIDC/SAML adapter as the documented path.
- **CSRF protection** on every state-changing route (`src/lib/auth/csrf.ts`): `Sec-Fetch-Site` must be `same-origin`/`none` when the browser sends it, otherwise `Origin` must equal the host the browser addressed (or a configured `AUTH_URL`/`APP_BASE_URL` origin when a proxy rewrites Host); a missing Origin is refused with `403 CSRF_FAILED`. The check lives in `requireSession`, so a mutating route cannot forget it; the anonymous invite exchange guards explicitly, and Auth.js/sign-out keep their own framework origin checks.
- **Per-user rate limiting** on state-changing requests (`src/lib/rate-limit.ts`): a sliding window keyed by the authenticated user, default 60 requests per 60 s (`RATE_LIMIT_MUTATIONS_PER_MINUTE`/`RATE_LIMIT_WINDOW_SECONDS`), refusing with `429 RATE_LIMITED` and `Retry-After`; safe GET/HEAD requests are never counted. Process-local in the single-web-process pilot; a multi-instance deployment swaps the bucket map for a shared store behind the same seam.
- **One error contract**: `{ ok: false, code, error }` with a stable code→status mapping (401 unauthenticated, 403 forbidden/CSRF, 404 including cross-tenant records, 409 conflicts, 422 invalid input, 423 guardrail block, 429 rate limited, 500 internal), built once in `src/lib/api-error.ts` and the engine's HTTP mapper.
- **Authentication, roles and tenancy** on every session/upload/report/admin route, with cross-tenant records returning 404 and no existence leak; the G4 HTTP-boundary suite (`npm run test:security`) proves all of it. Secrets in the platform store; the legacy exposed `LLM_API_KEY` is rotated before pilot.
- **Retention:** pilot retains all data indefinitely (ADR-0018); a documented retention/deletion policy is required before any external customer data is stored.

## 19. Out of scope and deferred

- Conversation assessment calibration (two-rater κ ≥ 0.6 study on the first real pilot's Attempts; the instrument ships labelled not calibrated) — designed in ADR-0036 and [conversation-scoring-rubric.md](./conversation-scoring-rubric.md); the instrument itself is built.
- Arbitrary code execution sandbox and files generated by code — deferred (ADR-0016).
- Gateway budget enforcement and retention/deletion — later (retention is a Phase 5 exit condition under ADR-0018; a gateway is not built).
- Test/cohort entity, per-customer deployments, SSO, data residency, per-Organization retention controls — post-pilot.
- Workspace-style agentic question type — concept only.
