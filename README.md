# Prompting Fluency Evaluation Platform

An enterprise platform for assessing employees' AI prompting fluency across business functions. Admins author per-Function Questions; employees take them in Sessions that may be single-turn or multi-turn; a shared engine records the evidence and scores single-turn work, with governed validation gates over developer-owned material.

**Design settled; migration in progress.** The repository still contains the legacy single-turn MVP data path (SQLite, one `POST /api/evaluate`, Python agent+judge subprocess, preview-only examinee view). The Session Engine, Conversation Questions, Submission, Employee View, tenancy and auth are designed and specified but not built. The **Postgres runtime foundation** has landed — Drizzle schema, versioned migrations, typed boot configuration, a health endpoint, a local compose stack and CI — while the legacy repository itself still reads and writes SQLite until the persistence port ticket.

## Status

| Area | Status |
|---|---|
| Design of record, ADRs, implementation plan | **Settled** — see the docs below |
| Legacy MVP (single-turn, SQLite, local demo) | **Current code**, being replaced |
| G2 parity oracle (legacy scoring snapshot) | **Captured** — `data/parity/oracle.json`, checked offline |
| Postgres runtime foundation (schema, migrations, config, health, CI) | **Built** — Phase 1 baseline |
| Tenancy, auth, queue, object storage | Designed — rest of Phase 1 |
| Session Engine + parity for existing types + async judging | Designed — Phase 2 |
| Conversation + Submission + Employee View + Ready gate | Designed — Phase 3 (pilot cut) |
| Files/tools, skills, guardrail expansion, retention | Designed — Phases 4–5 |
| Conversation assessment framework | Deferred — Phase 6 |

## Documentation

- **Design of record:** [docs/architecture-session-engine.md](docs/architecture-session-engine.md)
- **Migration plan and gates:** [docs/implementation-plan.md](docs/implementation-plan.md)
- **Testing and gates:** [docs/testing.md](docs/testing.md)
- **Developer material contract (harness, judging, golden material):** [docs/pipeline-contract.md](docs/pipeline-contract.md)
- **Vocabulary:** [CONTEXT.md](CONTEXT.md)
- **Product truth:** [PRODUCT.md](PRODUCT.md)
- **Visual design system:** [DESIGN.md](DESIGN.md)
- **Engineering hand-off:** [HANDOFF.md](HANDOFF.md)
- **Decisions:** [docs/adr/](docs/adr/) (ADRs 0001–0007 are the legacy record; several are superseded — read the Status line on each. ADRs 0008–0018 define the current design.)
- Market research that informed the UX: [docs/research/reference-platforms.md](docs/research/reference-platforms.md)

## Running the current (legacy) code

This is the demo of the pre-migration MVP. It is useful for seeing the product surface and for producing the fixture-based parity evidence the migration needs; it is not the target architecture.

Prerequisites: **Node.js 24+** (`node:sqlite`), **Python 3.11+** (legacy live evaluations and validation), **Docker** (local Postgres), and an OpenAI-compatible endpoint (DeepSeek by default) only if you want live agent calls.

```bash
npm install
docker compose -f infra/compose.yml up -d    # Postgres 16 on :5432 (pfe_dev + pfe_test)
cp .env.example .env.local                   # set DATABASE_URL; put your key in LLM_API_KEY for live runs
npm run db:migrate                           # apply versioned Drizzle migrations (deploy step)
npm run seed                                 # builds the legacy SQLite demo DB from committed fixtures — offline and free
npm run dev                                  # http://127.0.0.1:3100
curl http://127.0.0.1:3100/api/health        # {"status":"ok","database":"up",...}
```

The server validates its typed configuration at boot and refuses to start without a Postgres `DATABASE_URL`; `GET /api/health` round-trips Postgres and returns 503 when it is unreachable. The legacy data path still uses `storage/pfe.db` until the persistence port lands.

Windows: use PowerShell or cmd; `Copy-Item .env.example .env.local` in PowerShell, `copy .env.example .env.local` in cmd. `npm run doctor` checks Node, env, Postgres configuration and connectivity, fixtures, the seeded demo database, Python and pipeline manifests. If Python is not on `PATH`, set `PYTHON_BIN` to the interpreter and restart the dev server.

- `npm run seed` is required before the first `npm run dev`; the SQLite database is gitignored. Never commit `.env.local`.
- `npm run db:migrate` is required once per database (and after pulling a migration); it is repeatable.
- Demo path: Dashboard (58 seeded Attempts across Sales, Finance, IT; Operations empty) → Question Log → Sales/Finance Config View and Examinee View (real agent + judge, five dimensions, evidence) → IT multiple choice → Operations Not Ready → authoring flows.
- Preview Runs in the legacy Examinee View are evaluated but not recorded.

## How scoring works (unchanged for existing types)

Each Attempt is normalised into 0–100 Dimension Scores and a Weighted Total.

| Dimension | Open-Ended Prompt | Multiple Choice Selection | Measurement |
|---|---|---|---|
| Output Scoring | yes | yes (answer correctness) | Rubric-field judgements from an LLM judge; each field is `count_at_least`, `count_at_most`, or `boolean` |
| Prompt Scoring | yes | no | Prompt elements (Context, Task, Role, Output Format) judged 0/1 each |
| Token Efficiency | yes | no | Agent tokens vs the question's token budget: `clamp(budget / actual, 0, 1) × 100` |
| Time Spent | yes | yes | Time used vs the limit: full marks at ≤ half the limit, linear to 0 at the limit |
| Execution Time | yes | no | Agent wall-clock vs the execution budget: full marks at ≤ half the budget |

- Default weights: Open-Ended Prompt **35 / 25 / 15 / 15 / 10**; Multiple Choice Selection **80 / 20**. Weights are admin-editable and must sum to 100 over applicable dimensions.
- Multiple choice scoring is deterministic: single-select 100/0; multi-select uses `selectedCorrect/totalCorrect − selectedWrong/totalWrong`, floored at 0 (negative marking).
- Repeat Count (N, 1–5) is **Open-Ended only** in the target design: consensus quality, mean Execution Time, summed tokens. Finance demonstrates N = 2.
- Every Attempt stores the rubric snapshot it was scored with, so historical scores stay stable.
- **Conversation Questions are unscored in the pilot.** Their Attempts store the transcript, per-Turn tokens and latency, Artifacts, guardrail verdicts and the Submission as evidence for the deferred assessment framework, and are excluded from Proficiency Band analytics.
- **Attempt Policy:** each Question defines `maxAttempts` (default 1) and which Attempt produces the Final Score (`first`, `latest`, `highest` — default — or `average`).

## Ready lifecycle (target design)

- **Open-Ended Prompt:** Ready iff the Judging Pipeline resolves, the manifest covers every current output Rubric Field, a stored Validation passes for the current config hash and pipeline hash, and the developer-owned harness version is unchanged.
- **Multiple Choice Selection:** Ready once the answer key, applicable dimensions and weights are configured.
- **Conversation:** Ready iff the harness is valid and a stored Golden Script replay passes its declared expectations within limits (no exact-output comparison).
- Validation is triggered explicitly from the Config View and runs as a queued job; the validation and live scoring share one judge worker. Any change to configuration, harness, Judging Pipeline or the provider's model version returns the Question to Not Ready.
- Only Ready Questions can be taken.

## Target architecture (summary)

```
Browser (chat UI, SSE, uploads, artifact download)
      |
Next.js (UI + thin route handlers; Auth.js)
      |
Session Engine (TypeScript) — strategies per type, guardrail chain, event store + projections
      |
Provider Adapter -> OpenAI-compatible endpoint (AI SDK core)
      |
pg-boss queue -> Node workers -> Python judge worker (developer-owned Judging Pipelines)
      |
Postgres (Drizzle)   Object storage (Artifacts)
```

Legacy layout for the current code: `src/app` (admin/examinee routes), `src/lib` (schema, repository, scoring, readiness, pipeline runner), `src/lib/db` (Postgres schema, client, migrations runner, boot config), `drizzle/` (versioned migrations), `infra/` (local compose stack), `pipelines/` (legacy Python agent+judge pipelines), `data/fixtures/fixtures.json`, `data/parity/` (G2 oracle), `scripts/` (seed, fixture generation, tests), `.github/workflows/` (CI). The target layout is described in [docs/architecture-session-engine.md](docs/architecture-session-engine.md); migration decomposes the legacy pipelines into harness, judge and golden material.

## Runtime configuration

Postgres runtime foundation (required in development and deployed environments):

```bash
DATABASE_URL=postgres://pfe:pfe@127.0.0.1:5432/pfe_dev
# Integration tests reset this database; its name must end in _test:
TEST_DATABASE_URL=postgres://pfe:pfe@127.0.0.1:5432/pfe_test
DATABASE_POOL_MAX=10
```

- `src/lib/db/schema.ts` is the Drizzle source of truth; `drizzle/` holds the versioned SQL migrations. Change the schema, run `npm run db:generate`, review and commit the SQL, then apply it with `npm run db:migrate`.
- Deploy step: `npm run db:migrate` before starting the web process. Migrations are versioned and repeatable; the deploy command is safe to re-run.
- Local stack: `docker compose -f infra/compose.yml up -d` starts Postgres 16 with both `pfe_dev` and `pfe_test`. CI uses a Postgres service container instead.
- `GET /api/health` is the readiness probe: `200` when configuration is valid and Postgres is reachable, `503` when the database is down.
- The legacy SQLite data path (`src/lib/db.ts`, `storage/pfe.db`) remains until the persistence port ticket; no admin behaviour changes yet. The Postgres singleton is deliberately named separately from the SQLite one so the two can coexist during the migration.


## Model configuration (legacy and pilot)

```
LLM_BASE_URL=https://api.deepseek.com
LLM_API_KEY=...
LLM_MODEL=deepseek-flash
LLM_CACHE=1
LLM_REASONING_EFFORT=low
```

The platform uses an OpenAI-compatible chat-completions API. `deepseek-flash` is a reasoning model, so token budgets include reasoning tokens. Responses are cached by content hash in `.cache/llm/`. The same model currently generates and judges on Open-Ended Prompt (a documented self-grading limitation; separating the judge model is post-pilot because it re-baselines validation). **The legacy `LLM_API_KEY` in this working tree must be rotated before the pilot.**

## Regenerating fixtures

Only if legacy pipelines, golden answers or test cases change; the fixture set is the basis of the offline demo and the parity gate.

```bash
npm run fixtures:generate     # real model calls, ~5–10 minutes
npm run seed
npm run fixtures:validations  # after weight/budget-only edits (cached, fast)
```

## Tests

```bash
npm run typecheck       # TypeScript, no database required
npm run lint            # ESLint (next/core-web-vitals)
npm run test:scoring    # 39 deterministic scoring-engine tests (G1)
npm run test:questions  # 16 question-input tests (G1)
npm run test:parity     # G2 oracle: legacy scoring snapshot reproduced byte-for-byte, offline
npm run test:config     # typed boot configuration, no database required
npm run test:boot       # production server boot + /api/health (needs a build and Postgres)
npm run test:db         # Postgres migrations, schema behaviour and health endpoint (needs a Postgres _test database)
npm run test:pipelines  # legacy golden-answer validation runner (needs cache or a key; writes validations)
```

The G2 oracle is committed at `data/parity/oracle.json`: 12 Attempt fixtures, 2 Validation fixtures, 2 explicit warning cases (missing judgement and pipeline-warning ordering) and 9 explicit Repeat Count aggregation cases captured from the legacy scoring path before it moves. `npm run test:parity` rebuilds it with no network, key, database or Python. Regenerate only deliberately with `npm run parity:generate` (requires Python for the legacy policy cross-check). See [docs/testing.md](docs/testing.md).

CI (`.github/workflows/ci.yml`) runs typecheck, lint, the G1 baseline, the G2 oracle, boot-config tests, the production build, `db:migrate`, a production boot/health smoke test and the Postgres integration test against a Postgres service container — with no provider key. The migration adds the remaining gates that matter: **fixture parity through the new engine**, projection rebuild, API/tenancy isolation and end-to-end tests. See [docs/implementation-plan.md](docs/implementation-plan.md).

## Known limitations and deliberate deferrals

- The Employee View, Conversation Question, Submission, Session Engine, tenancy and auth are designed but not built; the plan defines the phases and gates. The Postgres foundation, migrations and CI baseline are built, but the repository still reads and writes SQLite until the persistence port.
- Conversation Questions are unscored until the assessment framework exists; whether assessment scores the active path or the whole tree is deliberately open.
- Same model generates and judges for Open-Ended Prompt today.
- Retention and deletion policy is deliberately deferred for the internal pilot, and must be written before any external customer's employee data is stored ([ADR-0018](docs/adr/0018-pilot-retention-deferred.md)).
- No arbitrary code execution, sandbox or workspace agent type in the pilot ([ADR-0016](docs/adr/0016-no-code-execution-sandbox-at-pilot.md)).
- SSO, per-customer deployments, data residency and Test/cohort groupings are post-pilot.
