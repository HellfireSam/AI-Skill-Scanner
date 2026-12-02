# Hand-off — Prompting Fluency Evaluation Platform (Session Engine design)

A single document for the engineer taking this repository over: what the platform is designed to be, how the pieces fit, the data and scoring rules, the invariants that must hold, how to run and repair it, and what is unfinished. It replaces the pre-migration hand-off, which is preserved in git history at commit `b4020ea`.

---

## 1. Snapshot and how to read this

**Design status:** settled. **Code status:** the repository still contains the legacy single-turn MVP data path (SQLite, `POST /api/evaluate`, Python agent+judge subprocess, preview-only examinee view). The Session Engine, Conversation Questions, Submission, Employee View, tenancy and auth are specified but not built. The **Postgres runtime foundation** has landed: Drizzle schema and versioned migrations, typed boot configuration, a health endpoint, a local compose stack and CI. The **G2 parity oracle** has already been captured from the legacy scoring path and is checked offline by `npm run test:parity` (see [docs/testing.md](docs/testing.md)). The migration sequence and gates are in [docs/implementation-plan.md](docs/implementation-plan.md).

| Fact | Value |
|---|---|
| Repository | `Prompting Fluency Evaluation` — Next.js app + developer-owned judging material |
| Design of record | [docs/architecture-session-engine.md](docs/architecture-session-engine.md) |
| Plan | [docs/implementation-plan.md](docs/implementation-plan.md) with phases, gates and a status table |
| Vocabulary | [CONTEXT.md](CONTEXT.md) |
| Decisions | [docs/adr/](docs/adr/) — 0001–0007 legacy, 0008–0018 current |
| Product truth | [PRODUCT.md](PRODUCT.md) |
| Visual system | [DESIGN.md](DESIGN.md) |
| Developer material contract | [docs/pipeline-contract.md](docs/pipeline-contract.md) |
| Current runtime (legacy) | Node 24 + `node:sqlite` at `storage/pfe.db`; Python 3 for live evaluations |
| Postgres foundation (built) | Node 24 + Postgres (Drizzle schema/migrations at `src/lib/db/`, `drizzle/`); `DATABASE_URL`, `db:migrate`, `/api/health`; legacy data access still SQLite until the persistence port |
| Target runtime | Node 24 + Postgres (Drizzle) + object storage + pg-boss web/worker + Python judge worker |

**Reading paths**

- **10 minutes:** sections 1–6, then the plan's status table.
- **Half a day:** this document, the architecture doc, ADRs 0008–0018 in order, and the plan.
- **Before touching scoring:** sections 9–10 and `src/lib/scoring.ts`; then run `npm run test:scoring`.
- **Before building any phase:** section 14 and the plan's gates.
- **Before writing developer material:** section 11 and [docs/pipeline-contract.md](docs/pipeline-contract.md).

> **Security note.** `.env.local` exists locally and may contain a live-looking `LLM_API_KEY`. It is gitignored, but treat the key as exposed and rotate it before the pilot. The legacy app has **no authentication on any route or API** — it is a local demo, not a multi-user deployment. The target design adds Auth.js, Organization tenancy, CSRF protection and rate limiting (ADR-0010).

**Contents:** 1 Snapshot · 2 Product · 3 Architecture · 4 Repository map · 5 Domain model and invariants · 6 Data model · 7 Session lifecycle · 8 Event log · 9 Scoring · 10 Readiness and validation · 11 Developer material · 12 Configuration · 13 Security, tenancy and retention · 14 Runbook and operations · 15 Tests and quality gates · 16 Migration · 17 Known limitations and deliberate deferrals · 18 Sharp edges · 19 Next steps · 20 Reference index

---

## 2. What the product is

An enterprise assessment platform for **AI prompting fluency across business functions**. Admins author per-Function Questions; employees take them in Sessions; a shared engine records evidence and scores single-turn work. Governance is the product: a Question is only takeable when developer-owned material exists, the harness is valid, and a stored Validation passes for the current configuration — an exact full-marks Golden Answer check for Open-Ended Prompt, a deterministic answer key for Multiple Choice Selection, and a Golden Script replay against declared expectations for Conversation. Every examinee on a Question version runs the identical Harness Profile.

**Question Types:** `multiple_choice`, `open_ended`, `conversation`. **Capabilities** (files in, images in, files out, skills, branching) are a second, orthogonal field, enabled per Question.

**Conversation Questions are unscored in the pilot.** Their Attempts store the transcript, per-Turn tokens and latency, Artifacts, guardrail verdicts and the Submission as evidence for the deferred assessment framework; they are excluded from band analytics and shown as "awaiting assessment". This is deliberate (ADR-0011), not an omission.

---

## 3. Architecture

### 3.1 Runtime topology

```
Browser (chat UI, SSE, uploads, artifact download)
      |
Next.js (UI + thin route handlers; Auth.js sessions)
      |
Session Engine (TypeScript domain layer)
  - QuestionStrategy per type: start / handleUserTurn / finalize
  - Guardrail chain: pre-call, post-call
  - Event store (append) + projections (same transaction)
      |
Provider Adapter -> OpenAI-compatible endpoint (AI SDK core)
      |
pg-boss queue -> Node workers -> Python judge worker
      |
Postgres (Drizzle migrations)   Object storage (Artifacts)
```

The interactive path is TypeScript. Python owns developer-owned **Judging Pipelines** and the future assessment framework, and never runs in a request.

### 3.2 The engine

One lifecycle for all types. A **Session** is the durable container for a run; it holds a tree of **Turns**, an optional **Submission**, **Artifacts**, and an append-only **Event** log. A **QuestionStrategy** implements `start`, `handleUserTurn` and `finalize` per Question Type; `evaluateQuestion` no longer branches on type. Existing types are re-expressed on the engine and their scores must not change — the fixture-parity gate is the proof.

### 3.3 Key components

- **Event store** — append-only, per-Session sequence, hash-chained; authoritative for replay and assessment; projections written in the same transaction and rebuildable (ADR-0008).
- **Harness Profile** — developer-owned, per Question Key, versioned and hashed into the question config hash; system prompt template, model and sampling, allowed skills, limits; the provider's exact model string is recorded per Session (ADR-0013).
- **Provider Adapter** — the only provider-aware component; AI SDK core behind our own thin wrapper; normalised event stream; tool loop with step limit; retries/timeouts are events.
- **Judging worker** — Python, queued via pg-boss; protocol version 2 is judge-only (no agent execution); the engine owns Repeat Count aggregation (ADR-0012, ADR-0015).
- **Guardrail chain** — per-call policies with `allow | warn | throttle | block` verdicts logged as events; pilot scope is caps and rate limits.
- **Attempt Policy** — admin-editable `maxAttempts` and `attemptAggregation`, producing the derived Final Score (ADR-0017).
- **Object storage** — every Artifact, presigned short-lived URLs, encryption at rest.

### 3.4 Preview Sessions

An admin Preview Run is a real Session with `origin = preview`: persisted, flagged, guardrailed, visible to admins, never an Attempt and never in analytics (ADR-0014).

---

## 4. Repository map

**Current code** (the legacy path is being replaced; the Postgres foundation is new and stays):

```
src/app/                     Next.js App Router (admin dashboard, question log/authoring, examinee preview, /api/evaluate, /api/health)
src/lib/                     types, node:sqlite schema (legacy), repository, scoring, readiness, pipeline runner, validation, analytics
src/lib/db/                  Postgres foundation: Drizzle schema, client, migration runner, typed boot config
drizzle/                     Versioned SQL migrations + journal (generated by drizzle-kit)
infra/                       Local docker-compose Postgres and its init scripts
.github/workflows/           CI (Postgres service container, all gates)
pipelines/                   legacy developer material: per-key pipeline.py + manifest.json, _shared/{llm,judge,runs}.py
data/fixtures/fixtures.json  committed pipeline outputs (12 attempt fixtures, 2 validation fixtures), replayed offline by seed
data/parity/                 frozen G2 parity oracle and Repeat Count case inputs
scripts/                     seed, fixture generation, validation refresh, doctor, unit tests, parity, DB migrate/test
docs/                        architecture, plan, pipeline contract, testing, ADRs, screenshots, research
```

**Target layout** (created during migration, per the plan):

```
src/app/                     routes: admin views, employee views, session endpoints (SSE), uploads
src/lib/engine/              Session, Turn, Event store, guardrail chain, strategies
src/lib/provider/            Provider Adapter over the AI SDK core
src/lib/db/                  Drizzle schema + migrations
src/lib/queue/               pg-boss jobs and handlers
src/lib/storage/             object storage adapter
questions/<question-key>/    developer material: harness.json, judge.py, manifest.json, golden-script.json, cases/
workers/judge/               Python judge worker (protocol version 2)
workers/node/                upload scan/extraction, document builders
infra/                       docker-compose, deployment manifests
```

---

## 5. Domain model and invariants

```
Organization 1--* Function 1--* Question
Question 1--* Session            Session 0..1 Attempt
Question 1--1 Harness Profile    (developer-owned, versioned by hash)
Session 1--* Turn                (tree via parentTurnId; one active path)
Session 0..1 Submission          (Conversation only)
Session 1--* Event               (append-only, ordered, hash-chained)
Turn 1--* Artifact
Question 1--1 Attempt Policy
```

**Invariants that must hold**

1. **`questions.key` is immutable** after creation; it is the link to developer material.
2. **Only Ready Questions can be taken**, enforced server-side in the engine, not just by hiding UI.
3. **Ready is derived, never stored.** It is a pure function of the Question, its current hashes and the latest stored Validation.
4. **The Event log is authoritative.** No session mutation bypasses it; relational rows are projections and must be rebuildable from zero (ADR-0008).
5. **Every examinee on the same Question version runs the identical Harness Profile.** Harness version is part of the config hash (ADR-0013).
6. **Developer material is developer-owned.** Admins cannot edit the harness, Judging Pipeline, Golden Script or Test Cases; the admin UI shows them read-only.
7. **Validation gates Ready and is invalidated** by any change to configuration, harness, Judging Pipeline, shared judge helpers, or the provider's model string.
8. **Stored Attempt scores are never rewritten.** Each Attempt stores its rubric snapshot; the Final Score is a derived view under the Question's current Attempt Policy (ADR-0017).
9. **Preview Sessions never become Attempts** (ADR-0014).
10. **Conversation Attempts are unscored in the pilot**; no Dimension Scores, Weighted Total or Proficiency Band for them (ADR-0011).
11. **At most one Submission per Session**, editable until finish; for a Conversation, finishing requires text or at least one attached file.
12. **One active Session per employee per Question**; a finished Session is an Attempt until `maxAttempts` is reached; abandoned Sessions do not consume attempts.
13. **Python never runs in a request path.** Judging is queued; Ready validation uses the same judge worker (ADR-0012).
14. **Existing scores must not change** while `multiple_choice` and `open_ended` are ported — proven by the fixture-parity gate.
15. **The offline fixture replay path is preserved** so demos and tests need no provider key and spend no tokens.
16. **No arbitrary code execution in the pilot** (ADR-0016).
17. **Tenant scoping is enforced in the repository layer**, not per route (ADR-0010).
18. **The pilot is internal only** until a retention/deletion policy exists (ADR-0018).

---

## 6. Data model

Target tables (grouped; the existing-domain tables have landed in `src/lib/db/schema.ts` as `drizzle/0000_init.sql`; the rest arrive with their tickets):

- **Tenancy and identity:** `organizations`, `users` (Auth.js), `memberships` (role: admin/employee), `functions`, `employees`.
- **Questions:** `questions` (key, title, statement, materials, type, time_limit, archived, config_hash, harness_version, model_id), `question_capabilities`, `mc_options`, `rubric_fields`, `attempt_policies` (`max_attempts`, `aggregation`).
- **Developer material metadata:** `validations` (question_id, config_hash, material_hash, harness_version, model_id, passed, results_json, created_at — append-only history).
- **Sessions:** `sessions` (question, employee, origin, status, timestamps, config/harness/model hashes, active_path_turn_ids, aggregated evidence summary), `turns` (session, parent_turn_id, examinee_input, status, timings), `submissions` (session, text, updated_at), `artifacts` (session, turn, submission, kind, mime, size, sha256, storage_key, created_by).
- **Evidence:** `events` (session, seq, kind, actor, payload_json, prev_hash, hash, created_at) — indexed by session and seq; unique on `(session_id, seq)`.
- **Scoring:** `attempts` (session 1:1, question, employee, rubric_snapshot, dimension scores, weighted_total, attempt_policy_snapshot, scored_at) and a `scores`/judging result projection if kept separate from `attempts`.
- **Queue:** pg-boss internal schema (do not hand-write).

There is **no** `ready` column and **no** `band` column: Ready is derived and the band is computed from the Weighted Total. Conversation Attempts have null dimensions and no band by design.

---

## 7. Session lifecycle

1. **Start** — creates a Session (origin, status `active`, question config hash, harness version, model id). Does not consume an Attempt.
2. **Turns** — each examinee input creates a Turn (`parentTurnId` = active leaf); the agent loop runs; tokens, latency, tool calls and Artifacts are recorded as events; the UI streams over SSE.
3. **Branching** — when `branching` is on: editing an earlier Turn or regenerating one creates a new sibling Turn under its parent and moves the `activeChild` chain; the displaced subtree stays in the log but inactive; no branch-navigation UI in the pilot.
4. **Submission** — Conversation only: one per Session, text plus optional attached files; revisions are events; last one at finish wins.
5. **Finish** — explicit, or automatic on the time limit. Conversation requires a non-empty Submission (text or ≥1 file). A finished examinee Session with ≥1 real Turn becomes an Attempt; an expiry with zero Turns is `abandoned`; preview Sessions never become Attempts.
6. **Result** — `multiple_choice`: synchronous deterministic score. `open_ended`: Attempt in `scoring`, queued judge job, result appears when the score lands. `conversation`: unscored Attempt, evidence view only.
7. **Abandon** — an active Session past its window becomes `abandoned`; no Attempt; the employee may start again.

---

## 8. Event log

Append-only per Session: `seq`, timestamp, actor, kind, payload, `prev_hash`, `hash`. Written in the same transaction as projections; projections rebuildable; no bypass. Kinds: `session_started`, `user_prompt`, `artifact_added`, `skill_invoked`, `model_request`, `model_response`, `tool_call`, `tool_result`, `artifact_created`, `usage`, `guardrail_verdict`, `branch_created`, `submission_updated`, `judging_started`, `judging_completed`, `session_finished`, `session_expired`.

**Evidence contract for unscored Conversation Attempts** (frozen so assessment needs no migration): full prompt text per Turn; active path ids; per-Turn token usage and latency; tool calls and Artifacts; guardrail verdicts; the Submission; harness version, config hash and model id; start/end timestamps. The deferred assessment framework reads the event log only.

---

## 9. Scoring

Preserved for existing types; frozen by the parity gate. Full formulas live in `src/lib/scoring.ts` during migration and move unchanged into the engine.

- Five dimensions, per-type applicability: Open-Ended Prompt uses all five; Multiple Choice Selection uses Output Scoring and Time Spent.
- Default weights: Open-Ended **35 / 25 / 15 / 15 / 10**; Multiple Choice **80 / 20**. Admin-editable, must sum to 100 over applicable dimensions.
- `fieldScore`: `count_at_least` = `min(value/target, 1) × 100`; `count_at_most` = 100 at target then −25 per excess, floored at 0; `boolean` = 0 or 100; a missing judgement is `null` and is excluded from the aggregate — weights renormalise over surviving dimensions (a missing judgement inflates rather than penalises; the judge must return every field).
- Dimension aggregates are weighted means of their fields. Token Efficiency = `clamp(budget / actual, 0, 1) × 100`. Time Spent and Execution Time = `clamp(2 × (1 − ratio), 0, 1) × 100` (full marks at ≤ half the budget).
- Weighted Total = weighted mean over applicable dimensions, 1 dp. Bands: ≥80 Advanced, ≥60 Proficient, else Developing.
- Multiple Choice: single-select 100/0; multi-select `selectedCorrect/totalCorrect − selectedWrong/totalWrong`, floored at 0 (negative marking).
- Repeat Count (Open-Ended only): N agent runs; consensus counts (median), majority booleans, mean Execution Time, summed agent tokens, output closest to consensus. Aggregation is engine-owned and reproduces the legacy `_shared/runs.py`.
- **Conversation:** no Dimension Scores, Weighted Total or Band in the pilot.
- **Attempt Policy:** `maxAttempts` (default 1) and `attemptAggregation` (`first | latest | highest | average`, default `highest`) produce the Final Score per employee per Question; stored Attempt scores are untouched; the policy in force is snapshotted on each Attempt.

---

## 10. Readiness and validation

- **Multiple Choice Selection:** Ready when the answer key, applicable dimensions and weights are valid. No validation run.
- **Open-Ended Prompt:** Ready iff the Judging Pipeline resolves; the manifest covers every current output Rubric Field; a stored Validation passes for the current config hash and material hash; the harness version matches. Validation runs the Golden Answer through the engine and the judge worker against every Test Case and requires full marks.
- **Conversation:** Ready iff the harness is valid and a stored Golden Script replay passes every declared expectation — script completes within limits, required tool calls/Artifacts occur, Submission is accepted, no guardrail block — with the replay record stored with harness and model versions. No exact-output comparison; Conversations are non-deterministic.
- Validation is triggered explicitly from the Config View, runs as a queued job, and stores per-case results plus hashes. Any change to configuration, harness, developer material or the provider model string returns the Question to Not Ready.
- A Question with a Not Ready status cannot be taken, even by direct API call.

---

## 11. Developer material

See [docs/pipeline-contract.md](docs/pipeline-contract.md). Layout per Question Key:

```
questions/<question-key>/
├── manifest.json        supportedFields, budgets, test cases, golden answers, golden script path
├── harness.json         system prompt template, model, sampling, skills, limits
├── judge.py             Open-Ended only: judge-only protocol version 2
├── golden-script.json   Conversation only: ordered inputs + declared expectations
└── cases/               material files
```

Legacy `pipelines/<key>/pipeline.py` is decomposed in migration: agent execution → `harness.json`, judging → `judge.py` (protocol v2), test cases/golden answers → `manifest.json` + `cases/`, Repeat Count → engine. Judging Pipelines stay standard-library-only Python 3.

---

## 12. Configuration

**Legacy (current code):** `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_CACHE`, `LLM_REASONING_EFFORT`, `LLM_MAX_CALLS`, `LLM_TIMEOUT_MS`, `PFE_DB`, `PYTHON_BIN`, fixture paths.

**Postgres foundation (landed):** `DATABASE_URL`, `TEST_DATABASE_URL` (integration test only; its database name must end in `_test`), `DATABASE_POOL_MAX`. Validated at boot by `src/lib/db/config.ts` and required before `npm run dev`; `npm run db:migrate` applies `drizzle/`.

**Target additions:** object-storage credentials and bucket, `AUTH_SECRET`, `APP_BASE_URL`, queue settings, worker concurrency, upload limits, `LLM_*` for the judge worker and provider adapter. Secrets live in the platform secret store, never in the repo. `.env.example` is updated per phase.

---

## 13. Security, tenancy and retention

- **Auth:** self-hosted Auth.js, invite-based accounts, roles admin/employee, Organization-scoped everything (ADR-0010). No SSO at pilot; OIDC/SAML adapter is the documented path.
- **Transport and API:** CSRF protection, rate limiting, authentication and tenancy checks on every session route; SSE endpoints authorise the Session owner.
- **Files:** MIME and size validation, malware scan before use, object storage encryption at rest, short-lived signed URLs.
- **Keys:** rotate the exposed legacy `LLM_API_KEY` before pilot; no secrets in logs.
- **Retention:** the internal pilot retains all data indefinitely (ADR-0018). A documented policy plus per-Organization and per-employee deletion and object lifecycle rules are a Phase 5 exit condition, required before any external customer's employee data is stored.

---

## 14. Runbook and operations

**Legacy demo (works today):**

```bash
npm install
docker compose -f infra/compose.yml up -d   # Postgres 16: pfe_dev + pfe_test
cp .env.example .env.local                  # DATABASE_URL (and LLM_API_KEY for live agent calls)
npm run db:migrate                          # versioned Drizzle migrations (repeatable deploy step)
npm run seed                                # offline, builds the legacy storage/pfe.db from committed fixtures
npm run dev                                 # http://127.0.0.1:3100
curl http://127.0.0.1:3100/api/health       # 200 {"status":"ok","database":"up"} once Postgres is reachable
```

Windows: PowerShell `Copy-Item .env.example .env.local`; cmd `copy .env.example .env.local`. `npm run doctor` checks Node, env, DB, fixtures, Python and pipeline manifests. `npm run seed` is required before the first `npm run dev`; re-running it while the server is up requires a restart. `npm run db:migrate` is required once per database and after pulling a migration; the boot refuses to start without a valid `DATABASE_URL`. SQLite still backs the legacy data path until the persistence port, while Postgres is now the runtime foundation.

**Target (from Phase 1):**

```bash
docker compose up -d           # Postgres + object storage
npm run db:migrate             # Drizzle migrations
npm run seed                   # seeds Postgres from committed fixtures; no model calls
npm run dev                    # web
npm run worker                 # queue and judge worker
```

Operational procedures as they are built: rebuild projections from the event log; replay a dead-lettered judge job; re-run validation after a harness or model change; regenerate fixtures after legacy material changes (`npm run fixtures:generate`, real calls, then re-seed); rotate model keys via the secret store; check `usage` events against provider billing.

---

## 15. Tests and quality gates

- **G1 unit baseline:** `npm run test:scoring` (39), `npm run test:questions` (16) — unchanged by the port.
- **G2 fixture parity:** the legacy oracle is **frozen** at `data/parity/oracle.json` — 12 attempt fixtures (Dimension Scores, Weighted Totals, bands, field values and order, warnings), 2 validation fixtures (pass/fail plus per-case outcomes), 2 explicit warning cases (missing judgement and pipeline-warning ordering) and 9 explicit Repeat Count cases (median/majority/mean semantics, including Python's round-half-to-even). `npm run test:parity` reproduces it byte-for-byte with no network, key, database or Python; regenerate deliberately with `npm run parity:generate`. The new engine must replay `data/fixtures/fixtures.json` and match this oracle once built. See [docs/testing.md](docs/testing.md).
- **Persistence foundation:** `npm run test:config` proves typed boot configuration offline; `npm run test:db` resets a `_test` Postgres database, applies the migrations twice, exercises schema types/checks/cascades and asserts `GET /api/health` reports the database up; `npm run test:boot` starts the real production server, waits for a healthy `/api/health`, and proves an invalid `DATABASE_URL` aborts boot. CI runs all of them against a Postgres service container, alongside `npm run typecheck`, `npm run lint`, the production build and `G1`/`G2`.
- **G3 projection rebuild:** drop the projections, rebuild from events, identical state.
- **G4 isolation:** API tests for Organization scope, roles, CSRF, rate limits.
- **G5 e2e:** employee login → Conversation → Submission → Attempt + evidence; admin preview; admin replay/Ready.
- **G6 no legacy path:** `POST /api/evaluate`, the Python interactive runner and the stdin/stdout agent protocol deleted; typecheck, lint and build green.

CI runs G1/G2/G3/G6 on every PR from Phase 2; G4/G5 join at Phase 3. The legacy `test:pipelines` is converted to an offline fixture-based validation test.

---

## 16. Migration

Six phases, each with exit criteria and gates: 0 design lockdown (done), 1 foundations (in progress: Postgres runtime, migrations, typed boot config, health endpoint and CI baseline landed), 2 engine core and parity (existing types; the G2 oracle is already frozen), 3 Conversation MVP (pilot cut: Employee View, Submission, Ready gate, guardrails), 4 files and tools, 5 skills and hardening, 6 Conversation assessment (later). Cutover is a strangler release per phase: build beside, pass gates, swap and delete the legacy path in the same release. No production data exists; the demo database is re-seeded from committed fixtures, so there is no data migration. See [docs/implementation-plan.md](docs/implementation-plan.md).

---

## 17. Known limitations and deliberate deferrals

- **Conversation scoring is deferred.** No rubric, no dimensions, no bands; whether assessment scores the active path or the whole tree is open. The evidence contract is frozen so this needs no schema change.
- **Same model generates and judges** for Open-Ended Prompt (self-grading bias); separating the judge model re-baselines validation and is post-pilot.
- **Retention is deferred** and the pilot must stay internal (ADR-0018).
- **No sandbox or code execution**; files out are documents from deterministic builders (ADR-0016).
- **No skills, no LLM-based injection screening, no gateway** at pilot.
- **No SSO, no per-customer deployment, no data residency, no Test/cohort entity.**
- **No branch-navigation UI**; the tree is preserved but only the active path is shown.
- **The legacy MVP remains runnable** until the relevant phase lands; its docs are in git history, not in this working tree.

---

## 18. Sharp edges

- **Async Open-Ended results.** Finishing no longer returns a score immediately; the UI must show a `scoring` state and tolerate a failed/timed-out job. Do not reintroduce a synchronous judge call.
- **The legacy `preview: true` flag** was hard-coded and even appears inside seeded `result_json`; it is not a discriminator. The new model uses Session `origin`.
- **Legacy question writes had no transaction boundary** and refresh `config_hash` as a side effect; the new engine writes event plus projections in one transaction. Do not port the side-effect pattern.
- **Missing judgements renormalise weights**; a judge that fails to return a requested field inflates the score rather than failing. The engine must validate that every requested field came back and record a warning or fail the job.
- **Model drift is real.** Providers can change the model behind an id. The engine records the reported model string and drops Ready on change; do not skip this.
- **Fixture parity is the safety net, not the unit tests.** The 39/16 tests cover pure functions; they cannot catch a moved end-to-end behaviour.
- **Event-log writes are on the request path.** Keep the transaction small, index `(session_id, seq)`, and never serialise a large projection rebuild inside a request.
- **Queue jobs must be idempotent** keyed by Session/Turn and retried with backoff; a duplicate judge result must not double-write a score.
- **The offline demo depends on committed fixtures**, not on a mock fallback (the legacy ADR claimed a fallback that never existed).
- **Windows Python handling** belonged to the legacy subprocess runner; the judge worker runs in a container, so `PYTHON_BIN` probing disappears with the interactive path.
- **Two persistence singletons coexist during the migration.** The legacy SQLite client caches on `globalThis.__pfeDb`; the Postgres client deliberately uses `globalThis.__pfePostgres`. Do not collapse them until the persistence port deletes SQLite, or the legacy repository will be handed a Drizzle handle instead of a `node:sqlite` database.

---

## 19. Next steps

1. Continue Phase 1: move the repository and demo seed onto the Postgres schema (persistence port), then Auth.js tenancy and roles, then the queue/worker skeleton and object storage. The Postgres runtime, migrations, boot config, health endpoint and CI baseline are done.
2. Build the fixture-parity harness before porting any scoring — it is the gate everything else depends on.
3. Start the Conversation UI visual spec against DESIGN.md at the beginning of Phase 3, not after the engine work.
4. Rotate the exposed model key.
5. Write the retention/deletion policy before any external pilot data exists.

---

## 20. Reference index

| Topic | Where |
|---|---|
| Design of record | [docs/architecture-session-engine.md](docs/architecture-session-engine.md) |
| Phases, gates, status | [docs/implementation-plan.md](docs/implementation-plan.md) |
| Tests and gates | [docs/testing.md](docs/testing.md), `scripts/parity/`, `data/parity/oracle.json` |
| Postgres schema and migrations | `src/lib/db/schema.ts`, `drizzle/`, `src/lib/db/config.ts`, `src/lib/db/client.ts` |
| Local compose stack and CI | `infra/compose.yml`, `.github/workflows/ci.yml` |
| Vocabulary | [CONTEXT.md](CONTEXT.md) |
| Product truth | [PRODUCT.md](PRODUCT.md) |
| Visual system | [DESIGN.md](DESIGN.md) |
| Decisions 0008–0018 | [docs/adr/](docs/adr/) |
| Developer material | [docs/pipeline-contract.md](docs/pipeline-contract.md) |
| Scoring engine (legacy code, being moved) | `src/lib/scoring.ts` |
| Fixture set and seed replay | `data/fixtures/fixtures.json`, `scripts/seed.ts`, `src/lib/fixtures.ts` |
| Legacy hand-off (pre-migration) | git history at commit `b4020ea` |
