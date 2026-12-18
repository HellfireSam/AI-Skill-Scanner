# AI Skill Scanner

An enterprise platform for assessing employees' AI prompting fluency across business functions. Admins author per-Function Questions; employees take them in Sessions that may be single-turn or multi-turn; a shared Session Engine records the evidence and scores the work against an operator-configured instrument.

**Pilot state:** the pilot cut is landed and internal-only, the offline demo is seeded from committed fixtures, the Conversation instrument is the fixed five-rubric model (ADR-0036, amended by ADR-0057) and Materials are files (ADR-0058). Current status, gates, seed counts and the decisions index are generated in [STATUS.md](STATUS.md).

## Run it

Prerequisites: **Node.js 24+**, **Postgres 16**, **Python 3.11+** for the judge-only worker, and an OpenAI-compatible endpoint only if you want live agent and judge calls.

```bash
npm install
cp .env.example .env.local                            # set DATABASE_URL; add LLM_API_KEY only for live runs
docker compose -f infra/compose.yml up -d postgres    # Postgres 16 on :5432 (pfe_dev + pfe_test)
npm run db:migrate                                    # versioned Drizzle migrations; repeatable deploy step
npm run seed                                          # supplied seed pack: 4 Assessments / 9 Questions (offline)
npm run seed:full                                     # supplied pack + the 134-question MCQ bank (offline)
npm run dev                                           # http://127.0.0.1:3100
npm run worker                                        # second terminal: queue consumer, health on :3101
curl http://127.0.0.1:3100/api/health                 # {"status":"ok","database":"up",...}
```

The whole stack in containers, which is how it deploys:

```bash
docker compose -f infra/compose.yml up -d --build
```

The server validates its typed configuration at boot and refuses to start without a Postgres `DATABASE_URL`; there is no SQLite runtime. If Python is not on `PATH`, set `PYTHON_BIN` to the interpreter before starting the worker or dev server. The exact demo counts for both seed profiles are generated in [STATUS.md](STATUS.md). Give the seed, web and worker processes one shared object store for local file-work demos (`.env.example` sets the filesystem store). `npm run doctor` checks Node, env, Postgres, fixtures, the seeded dataset, Python and developer material; `npm run clean` resets build output, caches and the local object store (`--dry-run` lists it). See [docs/deployment.md](docs/deployment.md) for secrets, migrations, worker scaling and shutdown.

## Test it

```bash
npm run typecheck          # app TypeScript (src + config; excludes tests, e2e and scripts)
npm run typecheck:test     # tests, e2e specs and scripts TypeScript
npm test                   # fast lane: every pure suite under node:test
npm run test:integration   # database lane: cloned template databases, four workers
npm run test:all           # both lanes, every non-e2e suite
npm run lint               # ESLint only
npm run check:docs         # status, catalogue, docs-truth and ticket-index checks
npm run test:e2e           # G5 Playwright journey; starts a fixture-mode webServer locally
npm run test:e2e:install   # install Chromium once
```

Every non-e2e suite is a scenario under one harness with one runner and one registry. The lanes, seed profiles, fixtures and offline guarantees are in [docs/testing.md](docs/testing.md); the current gate and CI truth is generated in [STATUS.md](STATUS.md).

## Where truth lives

The [documentation map](docs/README.md) names the four live document classes (Run, Vocabulary, Decisions, Contracts) and the authoritative document for each fact. The short version:

| Topic | Authoritative |
|---|---|
| Documentation map | [docs/README.md](docs/README.md) |
| Current status, gates, seed counts, decisions | [STATUS.md](STATUS.md) (generated) |
| Decisions | the generated [ADR index](docs/adr/README.md) — every record with its own status |
| Vocabulary | [CONTEXT.md](CONTEXT.md) |
| Product truth | [PRODUCT.md](PRODUCT.md) |
| Architecture (design of record) | [docs/architecture-session-engine.md](docs/architecture-session-engine.md) |
| Testing, gates and seed profiles | [docs/testing.md](docs/testing.md) |
| Scoring dimensions and judge rules | [docs/conversation-scoring-rubric.md](docs/conversation-scoring-rubric.md) and the generated [instrument catalogue](docs/question-bank/instrument-catalogue.md) |
| Developer material contract | [docs/pipeline-contract.md](docs/pipeline-contract.md) |
| Deployment and operations | [docs/deployment.md](docs/deployment.md) |
| Skills and governed egress | [docs/skill-catalogue.md](docs/skill-catalogue.md) |
| Visual design system | [DESIGN.md](DESIGN.md) |
| Release history (historical) | [docs/history/](docs/history/README.md) |
| Research context | [docs/research/](docs/research/) |

## Configuration and fixtures

Runtime configuration lives in [`.env.example`](.env.example) and is documented in [docs/deployment.md](docs/deployment.md); boot validation rejects an incomplete or invalid configuration. Agent, judge and fixture-generator connections resolve through the declarative Provider/Model catalog (ADR-0030). Fixture mode replays committed provider responses with no key, network or token spend:

```bash
PFE_PROVIDER_MODE=fixture
PROVIDER_FIXTURES_DIR=data/provider-fixtures
```

Regenerate the fixture bundle only when the seed material or the acceptance journey changes; the recording commands and the offline replay guarantees are in [docs/deployment.md](docs/deployment.md) and [docs/testing.md](docs/testing.md). The legacy `LLM_API_KEY` is considered exposed and must be rotated before the pilot; `npm run doctor` fails if it is configured.

## Pilot data retention (internal only)

The pilot is **internal only**. Session, Turn, Event, Artifact, Submission, Validation and Attempt data is **retained indefinitely**: there is no retention window, no per-Organization or per-employee deletion, and no Artifact purging. This is a deliberate, documented risk ([ADR-0018](docs/adr/0018-pilot-retention-deferred.md)); a documented retention and deletion policy (with object lifecycle rules) must exist **before any external customer's employee data is stored**.

## Known limitations (live)

- Single prompt results are asynchronous: the worker process must be running, and a stale-scoring sweep fails Sessions whose judge job was lost. Validation is a queued worker job too.
- The default `OBJECT_STORAGE=memory` keeps the offline demo dependency-free but is not durable; production must set `OBJECT_STORAGE=s3`. The default scanner is the deterministic EICAR scanner; production must use ClamAV.
- The per-user rate limit is process-local in the single-web-process pilot — a multi-instance deployment needs a shared store. Mutating requests require a same-origin `Origin`/`Sec-Fetch-Site` (an `AUTH_URL` mismatch, typically behind a proxy, is refused).
- Single prompt uses the same model to generate and judge today. Conversation assessment is built but **not calibrated**: scores sit behind "Not calibrated — evidence attached".
- Retention and deletion is deferred (ADR-0018); no arbitrary code execution or sandbox ships (ADR-0016); SSO, per-customer deployments, data residency and Test/cohort grouping are post-pilot.
