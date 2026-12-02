# Hand-off — Prompting Fluency Evaluation Platform

A single document for the engineer taking this repository over: what it does, how the pieces fit, every module's public functions, the data and scoring rules, how to run and repair it, and what is unfinished.

---

## 1. Snapshot and how to read this

**Status:** working end-to-end MVP. `npm run typecheck` is clean; `npm run test:scoring` is 39/39; `npm run test:questions` is 16/16. The demo database is seeded and the dev server runs at `http://127.0.0.1:3100`.

| Fact | Value |
|---|---|
| Repository | `Prompting Fluency Evaluation` — Next.js app + Python pipelines |
| Branch | `ui/impeccable-redesign` at `31e819c`, 2 commits ahead of `main` (`8106a2d`) |
| What is on the branch | UI/design-system redesign only ("Evidence Plate"); architecture and behaviour are unchanged from `main` |
| Stack | Next.js 15.5.29 (App Router), React 19.3.1, TypeScript 5.9.3, Tailwind 3.4.19, `node:sqlite` |
| Runtime | Node 24.21.0, Python 3.11.2 (both locally verified) |
| Persistence | SQLite at `storage/pfe.db` (gitignored, rebuilt by `npm run seed`) |
| Demo data | 4 functions, 66 employees, 4 questions, 58 attempts; a fresh seed stores 2 validations (a working database accumulates one row per validation run) |
| Docs of record | [README.md](README.md) (operator), [CONTEXT.md](CONTEXT.md) (vocabulary), [PRODUCT.md](PRODUCT.md) (product truth), [DESIGN.md](DESIGN.md) (visual system), [docs/adr/](docs/adr/) (decisions), [docs/pipeline-contract.md](docs/pipeline-contract.md) (developer pipeline contract) |

**Reading paths**

- **10 minutes:** sections 1–3 + the demo path in section 15.
- **Half a day:** everything, then read the seven ADRs in order; they explain *why* the odd bits are the way they are.
- **Before touching scoring:** section 9 and `src/lib/scoring.ts`; then run `npm run test:scoring`.
- **Before adding/repairing a question pipeline:** section 11 and `docs/pipeline-contract.md`.
- **Before building the employee experience:** sections 10, 17, 19; the data model and invariants already anticipate it.

> **Security note — read before sharing this working tree.** `.env.local` exists locally and contains a live-looking `LLM_API_KEY`. It is gitignored and not in any commit (`git ls-files` confirms), but treat the key as exposed if this directory has been copied. Rotate/remove it before handing the directory to anyone else. The app has **no authentication on any route or API** — it is a local demo, not a multi-user deployment.

**Contents**

- **Orientation:** [1 Snapshot](#1-snapshot-and-how-to-read-this) · [2 Product](#2-what-the-product-is) · [3 Architecture](#3-architecture) · [4 Repository map](#4-repository-map)
- **Model and code:** [5 Domain model](#5-domain-model-and-invariants) · [6 Data model](#6-data-model) · [7 Function reference](#7-function-reference) · [8 HTTP API](#8-http-api-reference)
- **Rules:** [9 Scoring](#9-scoring-engine-all-numbers-the-product-shows) · [10 Readiness and validation](#10-readiness-and-validation-lifecycle) · [11 Pipeline contract](#11-pipeline-contract-developer-owned) · [12 Seeding and fixtures](#12-seeding-and-fixtures)
- **Interface and operations:** [13 UI and design](#13-ui-architecture-and-design-system) · [14 Configuration](#14-configuration-and-environment) · [15 Runbook](#15-runbook-and-troubleshooting) · [16 Tests](#16-tests-and-quality-gates) · [17 Limitations](#17-known-limitations-and-deliberate-deferrals) · [18 Gotchas](#18-sharp-edges-and-gotchas) · [19 Next steps](#19-suggested-next-steps-prioritised) · [20 Reference index](#20-reference-index)

---

## 2. What the product is

An enterprise assessment platform for **AI prompting fluency across business functions**. Admins author per-function questions; examinees answer under a timer; every attempt is normalised into five dimension scores and a weighted total, with rubric evidence attached.

The central product claim is **governance**: a question is only takeable (`Ready`) when a developer-owned Python pipeline exists, covers the question's current output rubric fields, and a stored "golden answer" validation passes on every test case for the current configuration. A neighbouring quiz tool could copy the dashboard; it could not truthfully copy that gate.

**In scope and working**

- Admin dashboard: seeded programme analytics — weighted-total distribution, per-function records, per-dimension averages, readiness gate panel.
- Question log with Ready/Not Ready status and reasons.
- Config View: edit design, time limit, Repeat Count (N), dimension weights, rubric fields, answer options, question type; run validation; archive/delete.
- New-question authoring.
- Examinee View (admin Preview Run): countdown, one submission, live agent + LLM judge pipeline, five-dimension result with per-field evidence and raw agent output. Multiple choice runs deterministically with no pipeline.
- Seeded fixture replay so the demo opens offline and spends no model tokens.

**Deliberately out of scope / not built**

- Employee View: no login, no assignments, no attempt history UI. The `/employee` route is a specification placeholder.
- Preview Runs are evaluated and displayed but never persisted (ADR-0006). The only write path for attempts is the seed script.
- No auth, authorisation, tenancy, audit trail, or CSRF protection.
- No schema migrations (see section 18).
- No CI, lint script, API tests or end-to-end tests.

**Vocabulary discipline:** the product's language is defined in [CONTEXT.md](CONTEXT.md) and used consistently in code, UI and docs — *Function, Question, Question Key, Rubric Field, Scoring Dimension, Weighted Total, Proficiency Band, Pipeline, Validation, Ready, Attempt, Preview Run, Config View, Examinee View*. New code should keep that vocabulary (e.g. `QuestionRecord`, not `Task`).

---

## 3. Architecture

### 3.1 Runtime topology

Two runtimes in one process tree: the Next.js server owns orchestration, timing, scoring, persistence and UI; Python subprocesses own question-specific agent execution and judging.

```
┌──────────────────────────── Browser ─────────────────────────────┐
│ Admin pages (React Server Components)    Client widgets           │
│   /admin/dashboard                       ConfigEditor            │
│   /admin/questions                       NewQuestionForm         │
│   /admin/questions/[key]/config          ValidatePanel           │
│   /admin/questions/[key]/examinee        DangerZone              │
│   /employee (placeholder)                ExamineeRunner          │
└───────────────┬──────────────────────────────┬───────────────────┘
                │ server render (direct lib calls) │ fetch /api/*
                ▼                                  ▼
┌───────────────────────── Next.js 15 on Node 24 ──────────────────┐
│ App Router pages and route handlers                              │
│                                                                  │
│ src/lib/repository ── src/lib/db ── node:sqlite ── storage/pfe.db│
│ src/lib/readiness · registry · scoring                           │
│ src/lib/evaluation · validation · analytics                      │
│                          │                                       │
│ src/lib/pipeline-runner  │ spawn(python, [pipeline.py])          │
└──────────────────────────┼───────────────────────────────────────┘
                           ▼
┌──────────────── Python 3.11 subprocess (one per pipeline call) ──┐
│ pipelines/<question-key>/pipeline.py                             │
│   imports pipelines/_shared/llm.py      OpenAI-compatible client │
│   imports pipelines/_shared/judge.py    per-field verdicts       │
│   imports pipelines/_shared/runs.py     repeat-run aggregation   │
└──────────────────────────┬───────────────────────────────────────┘
                           ▼
          https://api.deepseek.com (configurable) + .cache/llm/
```

### 3.2 Layers and dependency rules

The code is intentionally layered and acyclic. Keep it that way.

| Layer | Files | Responsibility | May import |
|---|---|---|---|
| Contract & constants | `src/lib/types.ts` | All shared types, dimension lists, default weights, labels | nothing |
| Pure utilities | `src/lib/hash.ts`, `src/lib/scoring.ts` | Hashing and all scoring math; no database, filesystem or network access | `node:crypto`, `types` |
| Configuration | `src/lib/env.ts` | Minimal `.env` loader + path/LLM config | node built-ins |
| Persistence | `src/lib/db.ts`, `src/lib/repository.ts` | Schema, connection, raw SQL queries and writes | node built-ins, `env`, `db`, `hash`, `question-config`, `types` |
| Pipeline boundary | `src/lib/registry.ts`, `src/lib/pipeline-runner.ts` | Discover/parse/hash manifests; spawn Python and validate the JSON protocol | `env`, `hash`, `types` |
| Domain orchestration | `src/lib/readiness.ts`, `validation.ts`, `evaluation.ts`, `analytics.ts`, `fixtures.ts` | Gate computation, validation, scoring orchestration, dashboard aggregation | the layers above |
| Seed content | `src/lib/seed-content.ts` | Hard-coded demo functions/employees/questions/variants | `question-config`, `types` |
| Delivery | `src/app/**`, `src/components/**` | Next.js pages/route handlers and React UI | `src/lib`, `components` |
| Scripts | `scripts/**` | Seed, fixture generation, validation refresh, tests, doctor | `src/lib` |

No ORM, no query builder, no state-management library, no CSS-in-JS. Raw SQL with positional parameters; Tailwind plus hand-written component classes in `globals.css`.

### 3.3 Primary request flows

**A. Authoring (admin edits a question)**

1. Client component collects local form state and `PATCH /api/questions/[key]` (or `POST /api/questions` on create).
2. `parseQuestionBody` (`src/lib/question-input.ts`) validates and normalises: title ≥ 3 chars, statement ≥ 10 chars, valid function, time limit clamped to 30–3600 s, N clamped to 1–5, applicable weights exactly 100, fields/options well-formed.
3. `updateQuestion` (`src/lib/repository.ts`) rewrites question row + rubric fields/options, then recomputes the config hash — which is what invalidates any stored validation.
4. The route returns `{ok: true, key}`; the client calls `router.refresh()` so the server component re-renders with the new readiness reason.

**B. Validation (admin clicks "Run pipeline validation")**

1. `POST /api/questions/[key]/validate` → `validateQuestionPipeline` (`src/lib/validation.ts`).
2. `pipelineGate` checks a valid manifest exists and `supportedFields` covers every current output rubric field.
3. For **every** test case in the manifest: run the pipeline with the **golden answer as the prompt**, the question's N, and the question's current output + prompt fields.
4. Judge values are scored; validation passes only if **every field scores exactly 100** on every case. Results are stored with the current config hash and pipeline hash.
5. Ready status is recomputed on the next render from the stored validation (never guessed at runtime).

**C. Preview / evaluation (examinee submits)**

1. `ExamineeRunner` posts to `/api/evaluate` with `{questionKey, prompt | selectedOptionIds, timeSpentMs}`.
2. `evaluateQuestion` re-checks readiness server-side; invalid/not-ready submissions are rejected.
3. Multiple choice: deterministic key scoring; no pipeline. Open-ended: `runPipeline` with `manifest.testCases[0]` (the live-run case), then the shared scoring engine.
4. The response is a full `EvaluationResult`; **nothing is written to the database** (`preview: true` is hard-coded in `evaluation.ts`).
5. The client renders `EvaluationResultView` — weighted total, dimension bars, per-field evidence tables, answer key (MC), raw agent output.

**D. Read (dashboard / question log / config / examinee pages)**

Server components call `src/lib` directly (no HTTP hop): repository queries → `buildDashboard` / `checkReadiness` → render. Admin pages are `force-dynamic`; every request re-reads SQLite and re-hashes pipelines, so status is always current.

### 3.4 Where state lives

| State | Location | Format | Rebuilt by |
|---|---|---|---|
| Canonical data | `storage/pfe.db` | SQLite, WAL mode, FK on | `npm run seed` (destroys and recreates) |
| Pipeline definitions | `pipelines/<question-key>/` | `manifest.json` + `pipeline.py` + `cases/*.md` | developers, by hand |
| Seed fixture bundle | `data/fixtures/fixtures.json` | JSON (attempts + validations) | `npm run fixtures:generate` / `fixtures:validations` |
| LLM response cache | `.cache/llm/<sha256>.json` | one JSON record per identical request | first live call; delete to bust |
| Config | `.env.local` (gitignored), `.env.example` (tracked) | KEY=VALUE | hand-edited |
| Build output | `.next/` | Next.js artifacts | `npm run build` / `dev` |

### 3.5 Deployment assumptions

The app assumes a **long-running Node process with a writable working directory and Python 3 on `PATH`**. It is not serverless-compatible as written: SQLite is local, pipelines are spawned subprocesses with a 120 s timeout, request handlers declare `maxDuration = 180`, and the LLM cache/dB live on disk. A container image would need Node 24, Python 3.11+, a persistent volume, and the `pipelines/` + `data/fixtures/` directories. No container/CI/deployment config exists yet.

---

## 4. Repository map

```
.
├── src/
│   ├── app/                          Next.js App Router
│   │   ├── layout.tsx                root layout + metadata
│   │   ├── page.tsx                  redirects / → /admin/dashboard
│   │   ├── not-found.tsx             404 shell
│   │   ├── globals.css               fonts, design tokens, all component classes
│   │   ├── admin/
│   │   │   ├── layout.tsx            admin top bar, nav, footer
│   │   │   ├── dashboard/page.tsx    programme measurement dashboard
│   │   │   └── questions/
│   │   │       ├── page.tsx          question log (register + reference)
│   │   │       ├── new/page.tsx      create question shell
│   │   │       └── [key]/
│   │   │           ├── config/page.tsx     Config View shell
│   │   │           └── examinee/page.tsx   Examinee View shell
│   │   ├── api/
│   │   │   ├── evaluate/route.ts                   POST evaluation
│   │   │   └── questions/
│   │   │       ├── route.ts                        POST create
│   │   │       └── [key]/
│   │   │           ├── route.ts                    PATCH update/archive, DELETE
│   │   │           └── validate/route.ts           POST validation
│   │   └── employee/page.tsx         "coming soon" specification placeholder
│   ├── components/
│   │   ├── charts.tsx                hand-rolled SVG histogram/matrix/mini-bar
│   │   ├── ui.tsx                    stamps, page header, measure strip, headings
│   │   ├── NavLinks.tsx              client nav with active state
│   │   ├── AutoGrowTextarea.tsx      auto-sizing textarea
│   │   ├── EvaluationResultView.tsx  full result render
│   │   ├── config/
│   │   │   ├── ConfigEditor.tsx      edit design/weights/rubric/options
│   │   │   ├── NewQuestionForm.tsx   create question form
│   │   │   ├── ValidatePanel.tsx     run validation + certificate
│   │   │   └── DangerZone.tsx        archive/delete lifecycle
│   │   └── examinee/ExamineeRunner.tsx  timer + submission + result
│   └── lib/                          see section 7 for every module
├── pipelines/
│   ├── _shared/llm.py                HTTP client, disk cache, call budget
│   ├── _shared/judge.py              output/prompt judge prompts + JSON parsing
│   ├── _shared/runs.py               N-run aggregation policy
│   ├── sales-northwind-risk-register/{manifest.json,pipeline.py,cases/*}
│   └── finance-vendor-invoice-audit/{manifest.json,pipeline.py,cases/*}
├── scripts/
│   ├── seed.ts                       rebuild SQLite from seed content + fixtures
│   ├── generate-fixtures.ts          real model calls → data/fixtures/fixtures.json
│   ├── generate-validations.ts       refresh validation records in fixtures
│   ├── test-scoring.ts               deterministic scoring unit tests
│   ├── test-question-input.ts        authoring/parsing unit tests
│   ├── test-pipelines.ts             golden-answer validation integration test
│   └── doctor.ts                     first-run readiness check
├── data/fixtures/fixtures.json       committed outputs of real pipeline runs
├── docs/
│   ├── adr/0001–0007                  architecture decision records
│   ├── pipeline-contract.md          developer-facing pipeline contract
│   ├── research/reference-platforms.md  market research behind the model
│   └── screenshots/                  7 current UI screenshots
├── public/fonts/                     self-hosted Schibsted Grotesk + Fragment Mono
├── .impeccable/                      design-system artifacts (generated JSON, surface brief, review images)
├── storage/pfe.db                    gitignored, seeded database
├── .cache/llm/                       gitignored, response cache
├── package.json / package-lock.json
├── next.config.ts / tsconfig.json / tailwind.config.ts / postcss.config.js
├── .env.example / .env.local         env template / local secrets (gitignored)
├── .gitattributes                    LF enforced for source/data files
└── README.md / CONTEXT.md / PRODUCT.md / DESIGN.md
```

---

## 5. Domain model and invariants

### 5.1 The demo business functions

The demo models four functions; four questions exercise the three question states.

| Function | Employees (seeded) | Attempts (seeded) | Question | Type | State | Pipeline |
|---|---:|---:|---|---|---|---|
| Sales | 20 | 20 | `sales-northwind-risk-register` — Northwind renewal risk register | Open-ended | **Ready** | yes, 2 test cases, N=1, 10 min |
| Finance | 18 | 18 | `finance-vendor-invoice-audit` — Vendor invoice discrepancy audit | Open-ended | **Ready** | yes, 2 test cases, N=2, 10 min |
| IT | 20 | 20 | `it-json-incident-extraction` — JSON incident extraction prompt | Multiple choice (single-select) | **Ready** (answer key) | none by design, 3 min |
| Operations | 8 | 0 | `operations-supplier-escalation-summary` — Supplier escalation summary | Open-ended | **Not Ready** | missing — the governance story |

Operations exists to demonstrate the gate: authored, configured, but no `pipelines/operations-supplier-escalation-summary/`, so it cannot be taken.

### 5.2 Core entities

| Entity | Meaning | Storage |
|---|---|---|
| Function | Organisational unit grouping questions/employees | `functions` |
| Employee | Person in a function; assessed by attempts | `employees` |
| Question | Assessment item with immutable key, type, design, rubric, weights | `questions` + `rubric_fields` + `mc_options` |
| Question Key | Immutable identifier linking question to pipeline directory | `questions.key` |
| Test Case | Developer-owned scenario + material + golden answer | pipeline `manifest.json` |
| Golden Answer | Developer reference prompt that must score full marks in validation; never shown | pipeline `cases/*` |
| Desired Answer | Admin-authored worked example shown to examinee; never scored | `questions.desired_answer` |
| Rubric Field | Named criterion, kind, target, weight, dimension | `rubric_fields` |
| Scoring Dimension | One of five normalised axes | derived |
| Pipeline | Developer Python logic that runs agent + judge | `pipelines/<key>/` |
| Validation | Stored result of golden answer through pipeline on all cases | `validations` |
| Attempt | Completed scored run, with rubric snapshot | `attempts` |
| Preview Run | Admin's Examinee View run; evaluated, not stored | none |

### 5.3 Invariants to preserve

1. **`questions.key` is immutable** after creation and is the link to `pipelines/<key>/`. `updateQuestion` ignores key changes; `generateUniqueKey` creates `slug`, `slug-2`, … on collision.
2. **Only Ready questions can be evaluated.** Enforced server-side in `evaluateQuestion`, not just by hiding the Preview button. The Examinee page also renders a blocked state for non-ready questions.
3. **Ready is derived, never stored.** It is a pure function of the question, its latest validation, the pipeline files on disk, and the current hashes. Edit anything and the reason text changes immediately on next render.
4. **Validation is the gate for open-ended questions.** It runs real model calls and requires exact full marks (score 100 on every field); a single missed field fails the case.
5. **Two hashes protect Ready:** the question's config hash and the pipeline hash (which includes the shared Python harness). Any change invalidates; re-validation restores.
6. **Rubric snapshots make history stable.** Every attempt stores `rubric_snapshot` (config hash, weights, fields or answer key) so later question edits do not rewrite past scores.
7. **Preview Runs never become Attempts.** There is no persistence path outside `scripts/seed.ts`; `preview: true` is hard-coded.
8. **Pipelines are developer-owned.** The admin UI can never edit pipeline logic, test cases or golden answers; it shows them read-only.
9. **Weights must sum to 100 over applicable dimensions** (open-ended all five; multiple choice output + time only).
10. **Repeat Count N runs inside the pipeline.** Tokens sum across runs, execution duration is the mean, quality verdicts are consensus (median counts / majority booleans).

---

## 6. Data model

### 6.1 Entity relationships

```
functions 1 ─── * employees
functions 1 ─── * questions 1 ─── * rubric_fields
                           1 ─── * mc_options
                           1 ─── * validations
                           1 ─── * attempts * ─── 1 employees
```

### 6.2 Schema (`src/lib/db.ts`)

**`functions`** — `id` PK, `slug` UNIQUE, `name`, `sort_order`.

**`employees`** — `id` PK, `name`, `email` UNIQUE, `function_id` FK → functions, `seniority` (default `'Mid'`; seed uses Junior/Mid/Senior/Lead).

**`questions`** — `id` PK, `key` UNIQUE, `function_id` FK, `title`, `type` CHECK (`open_ended`/`multiple_choice`), `statement`, `desired_answer`, `time_limit_seconds` default 600, `n_runs` default 1, `dimension_weights` (JSON text), `config_hash` default `''`, `archived` 0/1, `created_at`, `updated_at`.

**`rubric_fields`** — `id` PK, `question_id` FK CASCADE, `key`, `label`, `description`, `kind` CHECK (`count_at_least`/`count_at_most`/`boolean`), `target` REAL, `weight` REAL, `dimension` CHECK (`output`/`prompt`), `sort_order`; `UNIQUE(question_id, key)`.

**`mc_options`** — `id` PK, `question_id` FK CASCADE, `label`, `text`, `is_correct` 0/1, `sort_order`.

**`validations`** — `id` PK, `question_id` FK CASCADE, `config_hash`, `pipeline_hash`, `passed` 0/1, `results_json` (array of `ValidationCaseResult`), `created_at`.

**`attempts`** — `id` PK, `question_id` FK (no cascade), `employee_id` FK, `prompt_text` nullable, `selected_options` JSON nullable, `agent_output` nullable, `result_json` (full `EvaluationResult`), `rubric_snapshot` JSON, `weighted_total` REAL, `output_score`/`prompt_score`/`token_score`/`time_score`/`execution_score` REAL nullable, `created_at`.

Indexes: `attempts(question_id)`, `attempts(employee_id)`, `validations(question_id)`. Connection sets `PRAGMA journal_mode = WAL` and `PRAGMA foreign_keys = ON`; the connection is cached on `globalThis.__pfeDb` so Next dev HMR does not reopen it.

**Schema management:** `migrate()` only executes `CREATE TABLE IF NOT EXISTS`. There is no schema version table and no ALTER migration path — an existing `storage/pfe.db` will **not** pick up new columns. The workflow is `npm run seed` (destroys and recreates). If real data ever needs preserving, add migrations before the first production deployment.

### 6.3 JSON columns

- `questions.dimension_weights` — `{output, prompt, token_efficiency, time_spent, execution_time}`.
- `validations.results_json` — `ValidationCaseResult[]`: per test case `{testCaseId, label, passed, agentOutput, fields, promptFields, tokens, error}`.
- `attempts.result_json` — the entire `EvaluationResult` returned to the examinee.
- `attempts.rubric_snapshot` — `{configHash, pipelineHash?, dimensionWeights, fields?}` for open-ended, `{configHash, dimensionWeights, answerKey}` for MC.

---

## 7. Function reference

Every exported function/constant in `src/lib` and the React components, grouped by module. Signatures are simplified where the full type is obvious; see the source for exact types.

### 7.1 `src/lib/types.ts` — shared contract

No imports. Defines all types and the display/normalisation constants used everywhere.

- **Types** — `QuestionType` (`open_ended` | `multiple_choice`), `Dimension` (`output` | `prompt` | `token_efficiency` | `time_spent` | `execution_time`), `FieldKind` (`count_at_least` | `count_at_most` | `boolean`), `FieldDimension` (`output` | `prompt`), `ProficiencyBand`.
- **Interfaces** — `DimensionWeights`, `RubricField`, `McOption`, `QuestionRecord` (the fully hydrated question: fields + options + function + hash), `PipelineTestCase`, `PipelineManifest`, `PipelineManifestEntry` (`{manifest, hash, dir}`), `FieldJudgement`, `TokenUsage`, `PipelineResponse`, `FieldResult`, `DimensionScore`, `McResultDetail`, `EvaluationResult`, `ValidationCaseResult`, `ValidationRecord`, `Readiness`, `FunctionSummary`.
- **Constants** — `DIMENSIONS` (canonical order), `DIMENSION_LABELS`, `DIMENSION_SHORT`, `FIELD_KIND_LABELS`, `DEFAULT_WEIGHTS` (open **35/25/15/15/10**, MC **80/0/0/20/0**).

If you add a dimension or field kind, start here; its `Record` types will force you through scoring, authoring UI, pipeline payloads and the dashboard.

### 7.2 `src/lib/hash.ts` and `src/lib/env.ts` — utilities and config

**hash.ts**

- **`sha256(input)`** — hex SHA-256 of a string.
- **`shortHash(input, length = 10)`** — truncated SHA-256. *Currently unused.*
- **`stableStringify(value)`** — JSON with recursively sorted object keys (arrays preserve order). Used for the config hash so property order cannot change the hash.

**env.ts**

- **`loadEnv()`** — one-shot minimal `.env.local` then `.env` loader. Parses `KEY=VALUE`, ignores comments/blank lines, strips surrounding quotes, and **does not override** variables already present in `process.env`.
- **`getLlmConfig()`** — returns `{baseUrl, apiKey, model, reasoningEffort, cacheEnabled, cacheDir, maxCallsPerEvaluation, timeoutMs}`. Defaults: `https://api.deepseek.com`, `deepseek-flash`, `low`, cache on, `.cache/llm`, max calls 5, timeout 45 000 ms.
- **`getDbPath()`** — `PFE_DB` override or `storage/pfe.db`.
- **`getRootDir()`** — `process.cwd()`. *Currently unused.*
- **`getPipelinesDir()`** — `<cwd>/pipelines`.
- **`getFixturesDir()`** — `<cwd>/data/fixtures`.

### 7.3 `src/lib/db.ts` and `src/lib/repository.ts` — persistence

**db.ts**

- **`getDb()`** — returns the cached `DatabaseSync` connection, creating the directory, opening the file, setting WAL + foreign keys and running the schema.
- **`resetDb()`** — closes the cached connection, deletes `pfe.db`, `-wal`, `-shm`, then returns a fresh connection. Used only by the seed script.

**repository.ts** — all SQL lives here. Read functions hydrate rows into `QuestionRecord`/interfaces; write functions maintain the config hash.

Functions: `listFunctions`, `getFunctionById`, `getFunctionBySlug`, `insertFunction`, `listEmployees`, `insertEmployee`, `getFields`, `getOptions`, `getQuestionByKey`, `listQuestions`, `listQuestionSummaries`, `computeConfigHash`, `refreshConfigHash`, `generateUniqueKey`, `createQuestion`, `updateQuestion`, `deleteQuestion`, `deleteQuestionForce`, `countAttempts`, `getLatestValidation`, `insertValidation`, `insertAttempt`, `listAttemptFacts`, `getAttemptById`, `counts`.

Details worth knowing:

- **`computeConfigHash(record)`** — hash payload: title, statement, desiredAnswer, type, functionId, timeLimitSeconds, nRuns, dimensionWeights, fields sorted by key (key/label/description/kind/target/weight/dimension — **sortOrder excluded**), options sorted by label (label/text/isCorrect). **Excluded:** id, key, archived, createdAt, updatedAt. Consequence: archiving does not change the hash, but archived state blocks readiness separately.
- **`refreshConfigHash(questionId)`** — re-reads the row, computes and persists the hash, returns it. Called by create/update/validate.
- **`generateUniqueKey(title)`** — slugified title, suffix `-2`, `-3`, … until unique.
- **`createQuestion(input)`** — generates/validates key, inserts the question row then fields/options, then refreshes the hash. Not wrapped in a transaction; inputs are validated first, so a mid-write failure is unlikely but would leave a partial question. Throws on duplicate key.
- **`updateQuestion(key, patch)`** — `patch` is partial; missing fields fall back to existing values (this is why `DangerZone` can PATCH only `{archived}`). Rewrites fields/options when supplied, refreshes hash.
- **`deleteQuestion(key)`** — refuses if attempts exist (returns `{deleted:false, reason}`); otherwise deletes (children cascade).
- **`deleteQuestionForce(key)`** — transaction: deletes attempts then question; returns `deletedAttempts`. Rolls back and returns a reason on failure.
- **`getLatestValidation(questionId)`** — most recent row by id, regardless of pass/hash. Readiness then compares hashes itself.
- **`insertValidation` / `insertAttempt`** — plain inserts returning the record/id.
- **`listAttemptFacts`** — the dashboard's flat fact table (function, employee, question, type, five scores, weighted total, timestamp). **It does not filter archived questions** — their attempts stay in analytics.
- **`getAttemptById(id)`** — parses `result_json`. *Currently unused (no attempt-history API yet).*
- **`counts()`** — table counts. *Currently unused.*
- **`listQuestionSummaries`** — question + function + attempt count + average weighted total + correct-option count (for multi-select badges).

### 7.4 `src/lib/question-config.ts` and `src/lib/question-input.ts` — authoring rules

**question-config.ts**

- **`slugify(input)`** — lowercase, NFKD normalise, non-alphanumerics → `-`, trim, 60-char cap, fallback `question`.
- **`defaultPromptFields()`** — the four generic prompt elements: Context, Task, Role, Output Format (all boolean, target 1, weight 1, dimension `prompt`).
- **`defaultWeights(type)`** — copy of `DEFAULT_WEIGHTS[type]`.
- **`fieldKindFromInput(value)`** — validates a kind string. *Currently unused.*
- **`normalizeFieldKey(label, existing)`** — slug with underscores + collision suffix. *Currently unused (server parser does its own keying).*
- **`nextOptionLabel(index)`** — A, B, C… *Currently unused.*
- **`emptyOptions()`** — four blank options with A correct, B–D incorrect. *Currently unused; `ConfigEditor` has a local duplicate.*

**question-input.ts** — the server-side authority for anything coming from the authoring clients.

- **`parseQuestionBody(body, existing?)`** — returns `{ok:true, value: ParsedQuestion}` or `{ok:false, error}`. On PATCH, `existing` supplies defaults. Rules:
  - type must be `open_ended` or `multiple_choice`;
  - title ≥ 3 trimmed chars; statement ≥ 10; valid positive `functionId`;
  - `timeLimitSeconds` clamped 30–3600; `nRuns` clamped 1–5;
  - weights merged over existing/defaults, non-negative, and must sum to 100 over applicable dimensions (`validateWeights`);
  - open-ended fields: label required, key slugged + sanitised + de-duplicated, kind/dimension enum-validated, target ≥ 0, weight > 0; MC always yields `fields: []`;
  - MC options: array, ≥ 2, every text required, labels default A/B/…, at least one correct; open-ended yields `options: undefined`;
  - `archived` may be set explicitly.
- Private helpers `parseFields`/`parseOptions` enforce the detail above; they are not exported.

### 7.5 `src/lib/scoring.ts` — the measurement engine

Pure functions; this is the file to read before changing any number the product shows. Full formulas in section 9.

- **`clamp(n, min, max)`** — bounds helper.
- **`round(n, digits = 1)`** — round-half-up to 1 decimal by default.
- **`applicableDimensions(type)`** — MC → `["output","time_spent"]`; open-ended → all five.
- **`fieldScore(field, rawValue)`** — 0–100 for one rubric value; `null`/`undefined` → 0.
- **`fieldResultsFor(fields, values, warnings)`** — joins configured fields to judge judgements; missing judgement → `value:null, score:null` plus a warning (`"No judgement returned for rubric field …"`).
- **`aggregateFields(fieldResults, dimension)`** — weighted average of field scores in that dimension (fields with `score:null` ignored); returns `{score, basis}`; `null` if no fields or total weight 0.
- **`tokenEfficiencyScore(tokens, budget)`** — `clamp(budget / total, 0, 1) × 100`; `null` when no token usage.
- **`timeSpentScore(timeSpentMs, timeLimitSeconds)`** — `clamp(2 × (1 − ratio), 0, 1) × 100` (full marks at ≤ half the limit, linear to 0 at the limit); `null` if no limit.
- **`executionTimeScore(agentDurationMs, executionBudgetMs)`** — same curve against the execution budget.
- **`dimensionEntry(dimension, weight, score, basis)`** — builds a `DimensionScore`; `applicable = score !== null && weight > 0`.
- **`weightedTotalFrom(dimensions)`** — weighted average over applicable scored dimensions, re-normalised by their total weight; `null` if none.
- **`bandOf(total)`** — `Advanced` ≥ 80, `Proficient` ≥ 60, else `Developing`; `null` for `null`.
- **`formatDuration(ms)`** — `123ms` / `4.2s` / `3m 40s`.
- **`describeFields(fieldResults)`** — `"3 full · 1 partial · 0 missed"`. *Currently unused.*
- **`validateWeights(type, weights)`** — applicable sum within 0.01 of 100, total > 0, no negatives; returns `{ok, error?}`.

### 7.6 `src/lib/registry.ts` and `src/lib/pipeline-runner.ts` — pipeline boundary

**registry.ts** — discovers and validates pipeline directories.

- **`listPipelineKeys()`** — immediate subdirectories of `pipelines/`, excluding names starting with `_` or `.`, sorted.
- **`scanPipelines()`** — `{entries: Map<key, PipelineManifestEntry>, errors: Map<key, string>}`; used by `doctor`.
- **`loadPipeline(key)`** — `{entry, error}`; `{null, null}` if no directory, `{null, message}` if the directory exists but the manifest/script is invalid.
- Private **`parseManifest(key, dir)`** validates: `manifest.json` + `pipeline.py` exist; JSON parses; `key` equals directory; `version` is a number; `supportedFields` is a string array; `tokenBudget` positive; `executionBudgetMs` is used when it is a number > 0 and otherwise defaults to 15 000; agent name/description strings; ≥ 1 test case with unique ids and resolvable `input`/`inputFile` and `goldenAnswer`/`goldenAnswerFile`. Computes the pipeline hash.
- Private **`hashSharedHarness()`** — SHA-256 of concatenated `_shared/*.py` file contents, cached by a key of `name:mtimeMs:size`; if `_shared/` is absent, returns `"no-shared-harness"`.
- **Pipeline hash** = `sha256(manifestRaw + "\n---pipeline.py---\n" + pipelineRaw + "\n---shared---\n" + sharedHash)`. Manifest text is hashed verbatim, so even formatting edits invalidate existing validations.

**pipeline-runner.ts** — the process boundary. Never imported by client code.

- **`class PipelineError extends Error`** — has `detail` (stderr tail or actionable hint).
- **`resolvePython()`** — if `PYTHON_BIN` set, use it; on Windows probe `python`, `py`, `python3`; elsewhere `python3`, `python`. Result cached per process, so changing `PYTHON_BIN` requires a server restart. Throws a friendly "Python 3 was not found on PATH" error.
- **`runPipeline(args)`** — builds the protocol request, spawns `<python> pipelines/<key>/pipeline.py` with the pipeline dir as cwd, writes JSON to stdin, collects stdout/stderr, enforces a **120 s process timeout** (SIGKILL), then validates: non-empty stdout, valid JSON, `protocolVersion === 1`, `ok === true`; throws `PipelineError` otherwise. Returns `{response, wallMs}` (`wallMs` is currently unused by scoring).
  - Request fields: `protocolVersion`, `questionKey` (manifest key), `prompt`, `runs` (clamped 1–5), `testCase`, `outputFields`/`promptFields` (key,label,description,kind,target), `llm` config with absolute `cacheDir` and `maxCalls = max(4, LLM_MAX_CALLS) × runs`.
  - Environment: `PYTHONUNBUFFERED=1`, `PYTHONDONTWRITEBYTECODE=1`, `PYTHONUTF8=1`, `PYTHONIOENCODING=utf-8`, `windowsHide: true`.
- Private **`spawnAndCollect`** — promise wrapper around `spawn`, kill-on-timeout, stderr tail in errors.

### 7.7 `src/lib/readiness.ts` — the gate

- **`pipelineGate(question)`** — structural check only. MC always returns `{ok:false, reason:"Multiple Choice questions are scored deterministically."}` (the caller handles MC first). For open-ended: load pipeline (invalid manifest / missing directory → reason), require ≥ 1 output rubric field, require every output field key in `supportedFields` (reason lists missing field labels). Does not look at validation.
- **`checkReadiness(question, validation)`** — full readiness, in strict precedence order:
  1. archived → not ready;
  2. invalid weights → not ready;
  3. MC → ready iff ≥ 2 options and ≥ 1 correct option, else not ready (no pipeline);
  4. open-ended gate failure → not ready;
  5. no stored validation → "Not validated";
  6. validation pipeline hash ≠ current pipeline hash → "Needs revalidation — the pipeline code changed…";
  7. validation config hash ≠ current config hash → "Needs revalidation — the question configuration changed…";
  8. validation not passed → "Validation failed…";
  9. otherwise ready, with the last validation timestamp in the reason.

  Returns `{status, reason, pipeline, validation}`. The `reason` strings are user-facing copy — see section 10.

### 7.8 `src/lib/evaluation.ts` and `src/lib/validation.ts` — the two scoring paths

**evaluation.ts**

- **`class EvaluationError extends Error`** — `code: "NOT_READY" | "INVALID_INPUT" | "PIPELINE_FAILED"`.
- **`evaluateQuestion({question, prompt?, selectedOptionIds?, timeSpentMs})`** — the single entry point for a submission:
  - loads latest validation, runs `checkReadiness`; not ready → `NOT_READY` (reason as message);
  - clamps `timeSpentMs` to `[0, limit×1000]`;
  - MC → `scoreMultipleChoice`; open-ended → trims prompt, requires ≥ 10 chars (`INVALID_INPUT`), uses `readiness.pipeline.manifest.testCases[0]`, runs the pipeline, scores; pipeline exceptions become `PIPELINE_FAILED`.
- **`mcCorrectnessScore(options, selectedOptionIds)`** — deterministic key scoring (section 9).
- **`scoreMultipleChoice(question, selectedOptionIds, timeSpentMs)`** — builds the two applicable dimensions (output correctness + time), weighted total, band, `mc` detail, and a full `EvaluationResult` with `preview: true`.
- **`scoreOpenEnded({question, entry, prompt, response, timeSpentMs})`** — joins response judgements to fields, aggregates output/prompt dimensions, computes token/time/execution dimensions from the manifest budgets, builds the weighted total and full result. Throws `NOT_READY` if no pipeline entry.
- **`allFieldsFullMarks(fields)`** — `every(score === 100)` (vacuously true for an empty list — important for prompt-less rubrics).

**validation.ts**

- **`class ValidationError extends Error`**.
- **`validateQuestionPipeline(question)`** — gate check; for each manifest test case sequentially: run pipeline with **golden answer as prompt**, `runs = question.nRuns`, current fields; score fields; `passed = allFieldsFullMarks(output) && allFieldsFullMarks(prompt)`; capture errors per case instead of throwing. Then refresh the config hash and insert a `validations` row with the current config + pipeline hash. Returns the stored record.
- **`clearValidationsForQuestion(questionId)`** — deletes all validation rows for a question. *Currently unused.*

Note: validations accumulate — each run appends a row; only the latest by id is used. A seeded DB normally has 2 rows; a demo DB where validation has been clicked repeatedly will have more (the working copy currently has 16, 8 per open-ended question). This is harmless but explains surprising row counts.

### 7.9 `src/lib/analytics.ts`, `fixtures.ts`, `seed-content.ts` — data for the demo

**analytics.ts**

- **`buildDashboard(filterSlug)`** — reads functions, employees and attempt facts; returns `{kpis, functions, histogram, dimensionAverages, filteredFunction}`:
  - `kpis`: attempts, average weighted total, employees in scope, distinct employees assessed;
  - per-function summary: attempts, employees, assessed, avg total, band counts;
  - histogram: five 20-point bins (`0–19`, `20–39`, `40–59`, `60–79`, `80–100`) with per-function counts;
  - dimension averages per function for all five dimensions (null when no scored values).
- **`bandColor(band)`** — CSS var for band. *Currently unused (charts has its own helper).*
- **`FUNCTION_COLORS`** — four series colours then muted/graphite.
- **`BAND_KEYS`** — `["Developing","Proficient","Advanced"]`. *Re-exported; unused.*

**fixtures.ts**

- **`fixturesPath()`** — `data/fixtures/fixtures.json`.
- **`loadFixtures()`** — parses bundle or `null` if missing; normalises missing arrays to `[]`.
- **`saveFixtures(bundle)`** — pretty-prints JSON + newline.
- Types: `AttemptFixture` (`questionKey, variantId, label, prompt, testCaseId, response, baseTimeSpentMs`), `ValidationFixture` (`questionKey, passed, results`), `FixtureBundle`.

**seed-content.ts** — all hard-coded demo content.

- **Data** — `SEED_FUNCTIONS` (4), `EMPLOYEE_COUNTS` (20/18/20/8), `SEED_QUESTIONS` (4, with statements, desired answers, rubric fields, MC options), `PROMPT_VARIANTS` (6 quality levels per open-ended question, each with prompt + base time), `ANSWER_PATTERNS` (10 alternating correct/incorrect MC patterns with times).
- **`buildEmployees()`** — deterministic 66 employees from first/last name pools, unique names, emails `first.last@northstar-demo.com`, rotating seniority. (The "Northstar" org framing was removed from the UI but survives in these synthetic email addresses — harmless, but a cleanup candidate.)
- **`deterministicJitter(seed)`** — 32-bit FNV-style hash → multiplier `0.88–1.12`, used to vary seeded writing times reproducibly.

### 7.10 React components

| Component | Kind | Responsibility |
|---|---|---|
| `ui.tsx` | server-safe | `Stamp`, `TypeMark`, `StatusStamp`, `BandStamp`, `PageHeader`, `MeasureStrip`, `MeasureCell`, `SectionHeading`, `DimensionLabel`, `EmptyState`, `formatScore` |
| `charts.tsx` | server-safe | `HistogramChart` (hand-rolled SVG, band cut-lines at 60/80, hatching), `HistogramBands` (mobile), `DimensionMatrix`, `BandMiniBar`, `Legend` |
| `NavLinks.tsx` | client | Top-bar links with active state; Employee View carries a "Soon" badge |
| `AutoGrowTextarea.tsx` | client | Textarea that grows to content (judge instructions) |
| `ConfigEditor.tsx` | client | Full edit form: design, type, time, N, weights, rubric fields, options. Local `useState`; PATCH on save; `router.refresh()` after. Type conversion resets defaults client-side; server re-validates. |
| `NewQuestionForm.tsx` | client | Create form with type-dependent defaults; POST then routes to Config View. Note: N is not part of creation — it is edited in Config View. |
| `ValidatePanel.tsx` | client | Runs validation, shows elapsed time, renders the certificate (pass/fail per case, per-field values/scores) |
| `DangerZone.tsx` | client | Archive/restore (`PATCH {archived}`) and delete (two confirmations if attempts exist; sends `?force=1`) |
| `ExamineeRunner.tsx` | client | Timer with auto-submit at 0, single submission, MC selection or prompt editor, cosmetic stage list while running, error/reload handling; renders `EvaluationResultView` |
| `EvaluationResultView.tsx` | server-safe | Weighted total + band, dimension strip with basis text, MC answer key, output/prompt evidence tables, agent output, warnings |

### 7.11 Python harness (`pipelines/_shared/`)

**`llm.py`**

- **`class LlmError(Exception)`** — actionable model/transport failure.
- **`class LlmClient(config)`** — from `request["llm"]` (never env): base URL, API key, model, reasoning effort, cache on/off + directory, per-process call budget, timeout. Tracks cumulative input/output tokens.
  - **`usage()`** — `{input, output, total}` accumulated across all calls in the process (including cache hits).
  - **`chat(messages, max_tokens=1200, temperature=0.0, json_mode=False, use_cache=True)`** — returns `{content, usage, model, elapsedMs, cached}`. Raises when the call budget is exhausted, the key is missing, the response is empty/shape-invalid, or HTTP fails. Content-addressed disk cache keyed by SHA-256 of `{model, messages, temperature, max_tokens, reasoning_effort, response_format?}`. Cache hits still consume call budget and accumulate usage. If a request with `response_format` gets an HTTP error, retries once without JSON mode.
  - Private `_post(payload)` — `urllib` POST to `<baseUrl>/chat/completions` with bearer auth and timeout.
- **`run_agent(client, system_prompt, user_message, max_tokens=1400)`** — sends the examinee prompt as the **system** message and test-case material as the first **user** message, temperature 0.
- **`emit(response)`** — prints one JSON document to stdout (the only thing stdout may contain).

**`judge.py`**

- **`extract_json(text)`** — tolerates code fences and surrounding prose; requires a JSON object.
- **`judge_output(client, test_case_input, agent_output, output_fields)`** — one judge call scoring all output fields; returns `{field_key: {value, evidence}}`; uses exact counting rules for each kind; evidence quotes ≤ 20 words; retries once with +2 500 tokens and cache bypass; raises if no requested fields are returned.
- **`judge_prompt(client, prompt_text, prompt_fields)`** — one call deciding explicit presence (boolean) of each prompt element, with evidence.
- Private `_call_with_retry`, `_normalise_value` (boolean truthiness or non-negative rounded count), `_evidence` (≤ 400 chars), `_field_specs`.

**`runs.py`**

- **`aggregate_runs(runs)`** — the single aggregation policy. One run → that run unchanged. N runs → consensus (median for numbers, majority for booleans), evidence from a matching run, `agentOutput` from the run closest to the consensus, tokens **summed**, `agentDurationMs` **mean**, model from the best run.

**`pipeline.py`** — both current pipelines are identical in shape: parse stdin JSON; construct `LlmClient`; loop `runs` times (agent → output judge → prompt judge); aggregate; compute `judgeTokens` as total usage minus agent tokens; emit the response including `runs`. All exceptions are caught and emitted as `{ok:false, error}`; the process exits 0. `sys.path` is extended to `../_shared`, and each file imports `llm`, `judge`, `runs` as top-level modules.

---

## 8. HTTP API reference

Only mutations and evaluation are HTTP; all reads happen in server components through `src/lib`. All handlers are `dynamic = "force-dynamic"`; evaluate and validate also set `maxDuration = 180`. **No authentication, authorisation, rate limiting or CSRF protection exists.**

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| POST | `/api/evaluate` | `{questionKey, prompt?, selectedOptionIds?, timeSpentMs}` | 200 `{ok:true, result: EvaluationResult}` | 400 missing key; 404 question; 409 not ready; 422 invalid input; 502 pipeline failed; 500 other |
| POST | `/api/questions` | Question definition (same shape as PATCH) | 200 `{ok:true, key}` | 400 parse/function error; 500 other |
| PATCH | `/api/questions/[key]` | Partial question definition, including `{archived}` | 200 `{ok:true, key}` | 404 missing; 400 parse/function; 500 other |
| DELETE | `/api/questions/[key]` | — (`?force=1` to delete with attempts) | 200 `{ok:true, deletedAttempts}` | 404 missing; 409 attempts without force; 409 delete failure; 500 other |
| POST | `/api/questions/[key]/validate` | — | 200 `{ok:true, validation}` | 400 non-open-ended or `ValidationError`; 404 missing; 502 pipeline/validation failure |

**Evaluate request/response shape**

```jsonc
// request
{ "questionKey": "sales-northwind-risk-register",
  "prompt": "You are a customer-success risk analyst…",
  "timeSpentMs": 220120 }

// response (abridged)
{ "ok": true, "result": {
  "questionKey": "…", "questionTitle": "…", "type": "open_ended",
  "prompt": "…", "agentOutput": "RISK: …", "model": "deepseek-flash",
  "tokens": { "input": 457, "output": 2061, "total": 2518 },
  "agentDurationMs": 10729, "judgeDurationMs": null,
  "timeSpentMs": 220120, "timeLimitSeconds": 600,
  "dimensions": [ { "dimension": "output", "label": "Output Scoring", "score": 100,
                    "weight": 35, "applicable": true, "basis": "4 fields · weights sum to 8" }, … ],
  "weightedTotal": 93.6, "band": "Advanced",
  "fieldResults": [ { "key": "risks_identified", "value": 10, "score": 100, "evidence": "…" }, … ],
  "promptFieldResults": [ … ], "mc": null, "warnings": [],
  "preview": true, "evaluatedAt": "…" } }
```

There is **no endpoint to list questions or attempts**; add one when the Employee View needs history.

---

## 9. Scoring engine (all numbers the product shows)

### 9.1 Applicability

| Dimension | Open-ended | Multiple choice |
|---|---|---|
| Output Scoring | yes | yes (answer correctness) |
| Prompt Scoring | yes | no |
| Token Efficiency | yes | no |
| Time Spent | yes | yes |
| Execution Time | yes | no |

Default weights: open-ended **35 / 25 / 15 / 15 / 10**; MC **80 / 0 / 0 / 20 / 0**. Admin edits must keep the applicable sum at 100.

### 9.2 Field scoring (`fieldScore`, 0–100)

| Kind | Formula |
|---|---|
| `boolean` | 100 when true, 0 when false |
| `count_at_least` | `clamp(value / target, 0, 1) × 100`; `target ≤ 0` is treated as 1; values above target cap at 100 |
| `count_at_most` | 100 when `value ≤ target`; otherwise `max(0, 100 − 25 × (value − target))` |
| missing judgement | score `null` (not zero) |

A dimension score is the **weighted average of its fields by field weight**; fields with `null` scores are excluded. No fields → `null`, with basis text "No rubric fields configured."

### 9.3 Efficiency and timing

- **Token Efficiency** = `clamp(tokenBudget / tokens.total, 0, 1) × 100`; `null` if tokens missing or total ≤ 0. For N > 1, `tokens.total` is the sum across runs, so the manifest budget covers all runs.
- **Time Spent** = `clamp(2 × (1 − clamp(ms / (limit×1000), 0, 1)), 0, 1) × 100`. Full marks at ≤ half the limit; linear to 0 at the limit.
- **Execution Time** = same curve using `agentDurationMs` against `manifest.executionBudgetMs`. Under N runs, duration is the mean and excludes judge time.

### 9.4 Weighted total and bands

`weightedTotal = round(Σ(score × weight) / Σ(weight))` over dimensions where `score !== null` and `weight > 0`, to 1 decimal; `null` if no applicable scored dimension.

Bands: **Developing < 60**, **Proficient 60–79.9**, **Advanced ≥ 80**.

### 9.5 Multiple choice maths (`mcCorrectnessScore`)

- **Single correct option:** 100 only when exactly one option is selected and it is correct; otherwise 0.
- **Multi-select (≥ 2 correct):** `selectedCorrect/totalCorrect − selectedWrong/totalWrong`, clamped to `[0,1]`, × 100. `totalWrong = max(options − totalCorrect, 1)`. This is negative marking: selecting everything scores 0; one correct out of two with one wrong selected can cancel to 0.
- Multi-select is authored by ticking more than one correct option; the UI badges it "MC · multi-select".

### 9.6 Worked example (one seeded attempt — current working DB, id 3)

Sales, "Chloe Larsen", seeded fixture (synthetic, not a real employee):

| Dimension | Score | Weight | Basis stored |
|---|---:|---:|---|
| Output Scoring | 100 | 35 | 4 fields, weights sum to 8 |
| Prompt Scoring | 75 | 25 | 4 elements, Role judged false |
| Token Efficiency | 99.3 | 15 | 2,518 of 2,500 budget (101% used) |
| Time Spent | 100 | 15 | 3m 40s of a 10m limit |
| Execution Time | 100 | 10 | agent 10.7s against a 25s budget |

Weighted total: `(100×35 + 75×25 + 99.3×15 + 100×15 + 100×10) / 100 = 93.6` → **Advanced**.

### 9.7 Edge behaviour to know

- A dimension with a `null` score is dropped from the weighted total's denominator, so missing judgements can *inflate* the total rather than penalise it. In practice validation prevents missing judge fields, but a provider that omits a field would silently renormalise.
- `allFieldsFullMarks([])` is true; a rubric with no prompt fields passes the prompt part of validation vacuously.
- `tokenEfficiencyScore` uses input + output tokens (total), not output alone.
- `round()` is display-oriented; internal comparisons (e.g. validation requires exactly 100) should tolerate float representation carefully if you change formulas.

---

## 10. Readiness and validation lifecycle

### 10.1 Decision order (`checkReadiness`)

```
archived? ────────────────► Not ready ("Archived — hidden from examinees.")
weights invalid? ─────────► Not ready (weight error text)
multiple_choice?
  options < 2? ───────────► Not ready ("At least two answer options are required.")
  no correct option? ─────► Not ready ("Answer key incomplete — mark at least one correct option.")
  otherwise ──────────────► Ready ("Ready — deterministic answer key.")
open-ended:
  pipelineGate fails? ────► Not ready (manifest invalid / no pipeline / no output fields / field mismatch)
  no validation? ─────────► Not ready ("Not validated — run pipeline validation in the Config View.")
  pipeline hash changed? ─► Not ready ("Needs revalidation — the pipeline code changed…")
  config hash changed? ───► Not ready ("Needs revalidation — the question configuration changed…")
  validation failed? ─────► Not ready ("Validation failed — the golden answer did not score full marks…")
  otherwise ──────────────► Ready ("Ready — last validated <date>.")
```

### 10.2 What invalidation means in practice

- **Editing anything in the Config View** (design, weights, rubric, options, time limit, N, type) changes `config_hash` → existing validation no longer matches → question flips to "Needs revalidation" (unless the edit is archiving, which is excluded from the hash and handled separately).
- **Editing `pipeline.py`, `manifest.json`, or any `pipelines/_shared/*.py`** changes the pipeline hash → "Needs revalidation — the pipeline code changed".
- **Adding an output rubric field the manifest does not support** produces "Field mismatch" (and validation cannot fix it until the developer updates `supportedFields`).
- **Changing type** clears the opposing scoring configuration via the parser/editor (MC fields → none; open-ended options → none) and resets weights client-side to the type defaults; the server still enforces weights and options.
- **Archiving** does not invalidate validation; restoring returns the question to its previous Ready/Not Ready state.

### 10.3 What validation actually does

1. Structural gate (`pipelineGate`).
2. For each manifest test case, sequentially:
   - run `pipeline.py` with `prompt = goldenAnswer`, `runs = question.nRuns`, `testCase = case material`, current output/prompt fields;
   - score every returned judgement with `fieldScore`;
   - `passed` iff every output field and every prompt field scored exactly 100.
3. Refresh the question's config hash (`refreshConfigHash`) and store `{questionId, configHash, pipelineHash, passed, results, createdAt}`. Refreshing immediately before insert guarantees the stored pair matches the current configuration and pipeline.

A failed case records the error string and `passed:false`; the overall validation fails and Ready stays off. Validation results are rendered in `ValidatePanel` as a certificate (per-case pass/fail, field value vs target, score).

---

## 11. Pipeline contract (developer-owned)

Full developer documentation: [docs/pipeline-contract.md](docs/pipeline-contract.md). Summary for the hand-off:

### 11.1 Layout

```
pipelines/<question-key>/
├── manifest.json        declarative: supported fields, budgets, agent metadata, test cases
├── pipeline.py          executable: stdin JSON → stdout JSON
└── cases/               optional material files referenced by the manifest
```

Adding a directory named after an existing admin-created question is what moves it from "No pipeline found" to validatable.

### 11.2 Manifest fields

| Field | Meaning |
|---|---|
| `key` | Must equal the directory name |
| `version` | Number; displayed in Config View |
| `supportedFields` | Output rubric field keys the pipeline can score; mismatch blocks Ready |
| `tokenBudget` | Agent tokens considered efficient; Token Efficiency = `clamp(budget / actual, 0, 1) × 100` |
| `executionBudgetMs` | Agent wall-clock budget (default 15 000 if omitted) |
| `agent` | `{name, description}` display metadata |
| `testCases` | ≥ 1; each has unique `id`, `label`, and `input`/`inputFile` + `goldenAnswer`/`goldenAnswerFile`. `testCases[0]` is the live-run case; all cases are validated |

Prompt-dimension fields are judged generically by `_shared/judge.py`, so admins can add prompt elements without touching a pipeline. Only output fields need `supportedFields`.

### 11.3 Protocol

- **Request (stdin):** `{protocolVersion:1, questionKey, prompt, runs, testCase:{id,label,input}, outputFields:[{key,label,description,kind,target}], promptFields:[…], llm:{baseUrl,apiKey,model,reasoningEffort,cacheEnabled,cacheDir,maxCalls,timeoutMs}}`.
- **Response (stdout):** `{protocolVersion:1, ok:true, agentOutput, outputValues:{key:{value,evidence}}, promptValues:{…}, tokens:{input,output,total}, judgeTokens:{…}, agentDurationMs, model, runs?}`.
- **Failure:** `{protocolVersion:1, ok:false, error:"…"}` and **exit 0**. Never let a raw stack trace reach stdout.
- `tokens` = **agent tokens only**, summed across N runs. `judgeTokens` is informational. `agentDurationMs` = mean agent duration across N runs, excluding judging.
- Prompts are sent as the agent's **system** message; test-case material as the **first user** message. No follow-up turns.
- Pipelines must be **standard-library-only Python 3** — no pip installs.
- Server enforcement: 120 s subprocess timeout, `runs` clamped 1–5, call budget `max(4, LLM_MAX_CALLS) × runs`, stdout must be exactly one JSON document, exit code must be 0.

### 11.4 Repeat Count aggregation (`_shared/runs.py`)

| Quantity | Policy |
|---|---|
| Rubric counts | median across runs |
| Rubric booleans | majority |
| Evidence | from a run whose value matches the consensus |
| Agent output | from the run closest to the consensus verdicts |
| Agent tokens | **summed** (budget covers all runs) |
| Agent duration | **mean** |
| Judge tokens | informational, reported as process total minus agent tokens |

Changing N changes the config hash, so re-validate afterwards.

### 11.5 Current pipelines

| Key | Test cases | Output fields | Budgets | Notes |
|---|---|---:|---|---|
| `sales-northwind-risk-register` | 2 (Northwind, Contoso) | 4 | 2 500 tokens / 25 s | N=1, 10 min limit |
| `finance-vendor-invoice-audit` | 2 (Meridian Q3/Q4) | 4 | 5 000 tokens / 25 s | N=2, 10 min limit |
| `operations-supplier-escalation-summary` | — | 3 | — | **No pipeline directory** — intentionally Not Ready |

### 11.6 Adding a pipeline

1. Admin creates the question and configures output rubric fields (status: Not Ready, "No pipeline found").
2. Developer creates `pipelines/<key>/{manifest.json,pipeline.py,cases/*}`, listing every output field in `supportedFields`, with at least one test case and a golden answer prompt.
3. Admin runs validation; all cases must pass (every field 100).
4. Question becomes Ready. Any subsequent config/pipeline/shared-harness edit invalidates it until re-validated.

---

## 12. Seeding and fixtures

### 12.1 `npm run seed` (offline, free)

1. `resetDb()` — deletes and recreates `storage/pfe.db`.
2. Insert 4 functions, 66 employees (20 Sales / 18 Finance / 20 IT / 8 Operations).
3. Insert 4 questions from `SEED_QUESTIONS` with defaults: weights, prompt fields, MC options; Finance `nRuns: 2`, MC weights 80/20.
4. Load `data/fixtures/fixtures.json`; for each open-ended question insert one stored **validation** (created 2 days ago) from the fixture, paired with the current question config hash and pipeline hash.
5. Insert attempts:
   - **Open-ended:** cycle the function's employees through the 6 fixture variants (expert → poor), score each with `scoreOpenEnded` using the stored fixture response and a jittered writing time, snapshot the rubric. Sales 20, Finance 18.
   - **Multiple choice:** cycle 10 alternating correct/incorrect patterns over IT's 20 employees, score with `scoreMultipleChoice`, snapshot the answer key. IT 20.
   - Operations 0.
6. Print readiness for every question and totals (4 functions, 66 employees, 4 questions, 58 attempts).

Seeding requires **no Python and no model calls** — it only parses manifests and replays responses.

### 12.2 Fixture bundle (`data/fixtures/fixtures.json`)

- `generatedAt`, `model` (`deepseek-flash`), `attempts` (12: 6 per open-ended question), `validations` (2: one per open-ended question, each with 2 case results).
- Attempt fixtures hold the exact `PipelineResponse` from a real run plus the scripted prompt, variant id, test case id and a base writing time.
- Generated once by `npm run fixtures:generate` (real model calls, ~5–10 minutes) and committed so the demo replays deterministically with no API key.

### 12.3 Regeneration workflow

```bash
# Full regeneration (pipelines, test cases, golden answers or seed rubrics changed)
npm run seed                 # questions must exist in the DB first
npm run fixtures:generate    # real model calls; rewrites the fixture bundle
npm run seed                 # replay the new fixtures into a fresh DB

# Weight/budget-only edits (golden answers unchanged → cached, fast)
npm run seed                 # apply the new config to the DB
npm run fixtures:validations # re-run validations against the current DB config
npm run seed                 # write the refreshed validations into a fresh DB
```

Regenerate when pipelines, test cases, golden answers or the seed questions' rubrics change. For weight/budget-only edits, refresh validations only (golden answers unchanged → cached) and re-seed.

### 12.4 Determinism notes

- Attempt timestamps are relative to *seed time* (`now − 3 days − index × 19h` for open-ended, `× 13h` for MC), so re-seeding shifts dates.
- Writing times are multiplied by `deterministicJitter(employee:question[:variant])` (`0.88–1.12`), so the dashboard distribution is stable across seeds.
- Multiple employees share each fixture response; repeated scores/outputs are expected and documented (ADR-0006).
- `fixtures:generate` calls `listQuestions()` from SQLite, so the DB must already be seeded.

---

## 13. UI architecture and design system

### 13.1 Routes

| Route | Rendering | Purpose |
|---|---|---|
| `/` | redirect | → `/admin/dashboard` |
| `/admin/dashboard` | server, dynamic | Programme measurement: scope filter (`?function=slug`), histogram, function table, dimension matrix, readiness panel, method table |
| `/admin/questions` | server, dynamic | Question log with readiness, attempts, averages, Config/Preview actions, reference panel |
| `/admin/questions/new` | server shell + client form | Create question |
| `/admin/questions/[key]/config` | server shell + client widgets | Authoring, validation certificate, pipeline/test-case read-only view, lifecycle |
| `/admin/questions/[key]/examinee` | server shell | Blocked state if not ready; otherwise `ExamineeRunner` |
| `/employee` | static server | "Employee experience is next" specification placeholder |
| `not-found` | static | 404 shell |

Admin layout: top bar (brand, `NavLinks`, synthetic-data note, Admin stamp), content wrapper, footer stating seeded data and "Preview runs are not recorded". Root layout sets the title template `%s · Prompting Fluency`.

### 13.2 Rendering and state conventions

- Server components own reads and pass plain serialisable props to client components.
- Client components own ephemeral form state (`useState`) and call the API; after a successful mutation they call `router.refresh()` so the server re-renders (no client-side cache library).
- No global state, no context, no SWR/React Query.
- Charts are server-rendered inline SVG (no chart dependency).
- `AutoGrowTextarea` handles long judge instructions.

### 13.3 Design system — "The Evidence Plate"

The visual system is documented in [DESIGN.md](DESIGN.md) (510 lines) and generated artifacts in `.impeccable/design.json`; the surface brief is `.impeccable/surfaces/admin-dashboard.md`. Read DESIGN.md before changing UI. Key facts:

- **Concept:** the app is a measurement instrument; every headline number is an annotated figure plate with figure reference, band cut-lines, reading block, provenance caption. KPI-card grid explicitly refused.
- **Surfaces ranked:** paper ground (`--paper`), plate (`--plate`), panel (`--panel`) for supporting/evidence surfaces, sink. At most one focal plate per page.
- **Square corners** on data surfaces (0 px); 2 px radius only on pressable controls. Hairline rules instead of shadows.
- **Colour does jobs:** measurement blue `#1f4e79` for interaction/evidence/band limits; signal red `#b33a28` for failure; ready green `#2e6b4a` and pending ochre `#6e5010` encode band/gate state only; four series inks for functions/dimensions.
- **Type:** Schibsted Grotesk (language) + Fragment Mono (keys, hashes, units, figure refs); 11 px functional floor; tabular numerals.
- **Zones:** pages name groups with an 11 px mono label + hairline rule (`Measurement`, `Record`, `Method`); 48 px between groups, 24 px inside.
- **Tokens are defined twice:** `tailwind.config.ts` (utility classes) and `src/app/globals.css` `:root` (CSS variables for SVG/inline styles). Keep them in sync; `globals.css` also holds ~500 lines of component classes (`plate`, `panel`, `stamp`, `data-table`, `measure-strip`, `figure-ref`, `kv`, etc.).
- **Fonts self-hosted** in `public/fonts/` (SIL OFL 1.1) with `@font-face` in `globals.css`; no runtime third-party fetch.
- **Accessibility:** visible `:focus-visible` outline, `aria-current`, aria labels on charts/tables/nav, `prefers-reduced-motion` kill-switch, light-only (`color-scheme: light`), contrast documented in DESIGN.md.
- **Screenshots** live in `docs/screenshots/` and are refreshed with UI changes (dashboard, question log, config, examinee result, multi-select cases).
- The redesign is on the current branch only; `main` still has the pre-redesign UI. If you deploy `main`, visuals revert.

---

## 14. Configuration and environment

`.env.local` (gitignored) is loaded by `src/lib/env.ts` for both the Next server and CLI scripts.

| Variable | Default | Purpose |
|---|---|---|
| `LLM_BASE_URL` | `https://api.deepseek.com` | OpenAI-compatible base URL |
| `LLM_API_KEY` | empty | Required for live calls and fixture generation; pipelines raise a clear `LlmError` when missing |
| `LLM_MODEL` | `deepseek-flash` | Model id used by agent and judge (same model by design — known limitation) |
| `LLM_REASONING_EFFORT` | `low` | Passed through as `reasoning_effort` |
| `LLM_CACHE` | `1` | `0` disables the response cache |
| `LLM_MAX_CALLS` | `5` | Base call budget; effective budget is `max(4, value) × N` per pipeline process |
| `LLM_TIMEOUT_MS` | `45000` | Per HTTP request timeout in the Python client |
| `PFE_DB` | `storage/pfe.db` | Database path override |
| `PYTHON_BIN` | unset | Explicit Python interpreter path (Windows / unusual installs) |

Fixed values in code: dev/start port `3100`, pipeline subprocess timeout `120 s`, route `maxDuration = 180 s`, evaluation minimum prompt length `10` characters.

Gitignored generated state: `storage/`, `.cache/`, `.next/`, `*.tsbuildinfo`, `.env.local`, `node_modules/`. `.env.example` is tracked; `.env.local` is not.

---

## 15. Runbook and troubleshooting

### 15.1 First run

```bash
npm install
cp .env.example .env.local        # add LLM_API_KEY
npm run seed                      # offline; creates storage/pfe.db
npm run dev                       # http://127.0.0.1:3100
npm run doctor                    # optional: Node, env, key presence, fixtures, DB, Python, pipelines, server
```

### 15.2 Demo path (5 minutes)

1. **Dashboard** — 58 attempts, KPI strip, per-function records, distribution, dimension matrix, readiness panel.
2. **Question log** — Sales/Finance/IT Ready, Operations Not Ready with the missing-pipeline reason.
3. **Sales Config View** — edit design/rubric/weights; see read-only pipeline + test cases + validation certificate; open Examinee View.
4. **Examinee View** — countdown, write a prompt, submit, watch live stages, read full result (this makes real model calls; repeated runs are cached).
5. **Finance** — same flow with a different rubric shape and N=2.
6. **IT** — multiple choice, deterministic, no pipeline.
7. **Operations Config View** — the governance story: configured but not validatable.
8. **New question** — create one; it starts Not Ready until a developer adds a pipeline and validation passes.

### 15.3 Common operations

| Task | Command / action |
|---|---|
| Rebuild demo DB | `npm run seed` (stop/restart `npm run dev` afterwards — the server keeps the old file handle) |
| Validate a question | Config View → **Run pipeline validation** (60–120 s first time; cached on repeat) |
| Clear model cache | delete `.cache/llm/` or set `LLM_CACHE=0` |
| Regenerate all fixtures | `npm run seed` → `npm run fixtures:generate` → `npm run seed` |
| Refresh validations after weight/budget edits | `npm run seed` → `npm run fixtures:validations` → `npm run seed` (cached, fast) |
| Check environment | `npm run doctor` |
| Type-check | `npm run typecheck` |
| Unit tests | `npm run test:scoring`, `npm run test:questions` |
| Integration test | `npm run test:pipelines` (needs a seeded DB; cached; appends validations — the live key is needed only on a cache miss) |
| Production build | `npm run build` then `npm start` (port 3100; needs Node 24 + Python + seeded DB) |

### 15.4 Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Pages show empty data / `no such table` | DB not seeded | `npm run seed` |
| `Python 3 was not found on PATH` | Python missing or not on PATH | install Python 3.11+; optionally set `PYTHON_BIN` and restart the server |
| `No pipeline found` | directory missing or key mismatch | create `pipelines/<question-key>/` with manifest + pipeline |
| `Field mismatch — the pipeline cannot score …` | admin added output field not in `supportedFields` | implement it and list it in the manifest |
| `Needs revalidation` | config/pipeline/`_shared` changed after validation | run validation again |
| Validation passes locally but question stays Not Ready | validation stored for old hash | check `getLatestValidation` vs current hashes; re-run from Config View |
| `Judge returned unusable JSON after a retry` | truncated judge response (reasoning model) | reduce evidence quote sizes or raise judge token budget in `_shared/judge.py` |
| Live evaluation takes 20–40 s | reasoning model, uncached | expected first time; repeated demos hit cache |
| `Evaluation exceeded the N-call model budget` | too many judge retries / low `LLM_MAX_CALLS` | raise `LLM_MAX_CALLS`, or improve judge output reliability |
| Cached results look stale while iterating prompts | content-addressed cache | delete `.cache/llm/` or `LLM_CACHE=0` |
| Port 3100 busy | another dev server | stop it; the port is fixed in package scripts |
| Seed while server running | server holds old DB handle | restart `npm run dev` |
| `SELF_SIGNED_CERT` / HTTP errors from provider | proxy/TLS environment | configure provider URL/cert or use a reachable OpenAI-compatible endpoint |

Windows-specific: use PowerShell or cmd.exe; pipelines are probed as `python`, then `py`, then `python3`; the runner forces `PYTHONUTF8`/`PYTHONIOENCODING`; `.gitattributes` enforces LF for `.py`, `.json`, `.md`, `.ts`, `.tsx`; `Copy-Item` is PowerShell-only (cmd uses `copy`). See README for the full Windows quick start.

---

## 16. Tests and quality gates

| Command | What it covers | Status |
|---|---|---|
| `npm run typecheck` | Strict TypeScript over the whole repo | Clean (verified) |
| `npm run test:scoring` | 39 assertions: field kinds, aggregation, time/token/execution formulas, weighted total, bands, weight validation, MC single/multi correctness | 39/39 (verified) |
| `npm run test:questions` | 16 assertions: MC parsing, multi-select authoring, no-correct-option rejection, type conversion, weight guard, N clamp | 16/16 (verified) |
| `npm run test:pipelines` | Integration: golden-answer validation for every open-ended question (needs a seeded DB; cached) | Not run in this audit; uses cached model responses (live key only on a cache miss) and appends validations |
| `npm test` | Runs scoring + question-input + pipelines sequentially | Requires a seeded DB for the last step |

**Coverage gaps:** no unit tests for readiness/config-hash invalidation, repository SQL, API route handlers, React components, or end-to-end flows; no lint script, no CI workflow, no migration tests. If you add features, prioritize tests around `checkReadiness`, `computeConfigHash`, and the evaluate/validate routes — those are the governance-critical paths.

---

## 17. Known limitations and deliberate deferrals

From the README and ADRs, still true:

1. **Employee View missing** — no login, assignment, or history; `/employee` is a specification placeholder. The data model already attributes attempts to employees/functions.
2. **Preview Runs are not Attempts** (ADR-0006) — the Evaluate flow never persists. Adding employee records requires a deliberate new write path.
3. **Same model generates and judges** — self-grading bias; ADR-0005 notes `deepseek-v4-pro` can be selected via env for a stronger judge. A separate judge model is future work.
4. **Three dimensions are design claims, not market practice** — no external benchmark for Prompt Scoring, Token Efficiency, or Execution Time (research note documents this). Weights/budgets are product choices.
5. **Seeded attempts replay 12 fixture outputs** across 58 employees — repeated scores/outputs if inspected closely; every score is still computed by the real scoring engine.
6. **N runs are sequential inside one pipeline process** — cost and latency scale with N; budgets cover all runs.
7. **No schema migrations** — `CREATE TABLE IF NOT EXISTS` only; re-seed is the upgrade path.
8. **No auth/authorisation** on pages or APIs; no tenancy; not safe for exposure beyond localhost.
9. **Client-reported writing time** — `timeSpentMs` comes from the browser and is clamped server-side; a real employee deployment should measure server-side.
10. **No attempt-history API/UI**, no pagination, no audit log.
11. **Deletion is destructive** — `force=1` removes the question and all attempts; archive is the reversible option.
12. **Synthetic data labelling** — footer/header say "Synthetic demo data"; emails still use `@northstar-demo.com` from the removed fictional org (minor cleanup).
13. **No CI/lint/e2e**; typecheck + 55 unit assertions are the current safety net.

---

## 18. Sharp edges and gotchas

These are the non-obvious behaviours most likely to bite the next engineer.

1. **`preview: true` is hard-coded** in both scoring paths; there is no "record attempt" branch. If you add persistence, change the service/route, not the UI flag.
2. **Config hash excludes `archived`, `key`, `id`, timestamps and `sortOrder`.** Adding a new editable field to the question requires adding it to `computeConfigHash`, or edits silently won't invalidate validation.
3. **Pipeline hash includes manifest text verbatim.** Reformatting `manifest.json` (or a comment in `pipeline.py`, or any `_shared/*.py` edit) invalidates every question's Ready status.
4. **Shared-harness hash is cached by `mtimeMs:size`.** Two same-size edits within the same mtime tick in one server process could be missed; restart if a `_shared` change doesn't invalidate.
5. **`getLatestValidation` does not filter by pass or hash.** A failed validation for the current hashes produces "Validation failed"; an old passed validation with changed hashes produces "Needs revalidation".
6. **Validations accumulate; latest wins.** The working DB currently has 16 rows (8 per open-ended question) from repeated validation runs, while a fresh seed inserts 2. Don't treat row counts as seed counts.
7. **Validation is sequential per test case** and each case runs N pipeline runs. With a 120 s process timeout per run and a 180 s route limit, a slow multi-case validation can hit the route duration on some hosts even though each subprocess is within its own limit.
8. **`allFieldsFullMarks([])` is true.** If a rubric has no prompt fields, that half of validation is vacuous; if output fields were empty, `pipelineGate` blocks first.
9. **A `null` dimension is removed from the weighted-total denominator.** Missing judge fields therefore renormalise rather than zero the score.
10. **The dashboard includes attempts from archived questions.** `listAttemptFacts` does not filter `archived`; archiving hides a question from readiness/preview but not from analytics.
11. **`resolvePython` caches the interpreter per process.** Changing `PYTHON_BIN` requires a server restart.
12. **Pipeline stdout must be exactly one JSON document.** Any `print()` before `emit()` corrupts the protocol; diagnostics belong on stderr.
13. **Pipeline errors must exit 0 with `ok:false`.** Non-zero exit becomes a generic "Pipeline exited with code …" and loses the structured error.
14. **`maxCalls` is multiplied by N** and judge retries consume budget; `max(4, LLM_MAX_CALLS)` means a low setting is silently raised to 4.
15. **The timer auto-submit sends the full time limit** as `timeSpentMs`, guaranteeing a Time Spent score of 0 on expiry — intentional, but easy to misread as a bug when demoing.
16. **Examinee View never receives `isCorrect`** for MC options; correctness is server-side only. Don't "helpfully" add it to the client props.
17. **PATCH is partial-merge.** `parseQuestionBody` falls back to existing values, which is what makes `{archived}` work; sending `fields: []` explicitly *does* clear fields for open-ended.
18. **Question type conversion resets client defaults but the server only enforces rules.** If you add fields/weights to the form, mirror the reset in both `ConfigEditor.changeType` and `NewQuestionForm.changeType`.
19. **`storage/pfe.db` is replaced by seed.** A running dev server keeps the old file descriptor — restart after re-seeding.
20. **No auth anywhere.** Every mutation endpoint is open to anything that can reach port 3100; the SQLite DB and `.env.local` are local files.
21. **`.env.local` contains a real-looking API key locally.** It is gitignored and untracked; rotate it before sharing this directory.

---

## 19. Suggested next steps (prioritised)

1. **Decide branch policy.** The UI redesign (`ui/impeccable-redesign`) is 2 commits ahead of `main` and not merged. Merge or keep as the working branch deliberately; otherwise a deploy from `main` silently reverts the visual identity.
2. **Security hygiene.** Rotate/remove the local API key; document that APIs are unauthenticated; add auth before any shared deployment.
3. **Schema migration path.** Add a `schema_version` table and ALTER migrations before real data exists; today re-seeding is the only upgrade.
4. **Build the Employee View** as the product intends: authentication, function-scoped assignments, server-side timing, an attempt write path (with `preview:false`), and history/review pages. Reuse `evaluateQuestion` but persist the result and employee/question references.
5. **Separate the judge model** and add judge-reliability checks (compare against a second model / spot-check evidence). The self-grading limitation is documented but is the biggest scoring credibility risk.
6. **Add API/route tests and an end-to-end smoke test** (seed → evaluate MC → evaluate cached open-ended → validate), plus a lint script and CI workflow (typecheck + unit tests on PR).
7. **Define deployment topology.** Either a container with Node 24 + Python 3 + persistent volume, or move pipeline execution behind a service. The current single-process subprocess model is the main scaling constraint.
8. **Harden the governance path with tests** around `checkReadiness`, `computeConfigHash` and invalidation; these are the product's core claim and currently only manually exercised.
9. **Clean up dead code and leftovers** (`normalizeFieldKey`, `fieldKindFromInput`, `nextOptionLabel`, `emptyOptions`, `clearValidationsForQuestion`, `getAttemptById`, `describeFields`, `shortHash`, `bandColor`, `BAND_KEYS`, `counts`, `getRootDir`; duplicate `emptyOptions` in `ConfigEditor`; `@northstar-demo.com` emails).
10. **Add attempt history/read APIs** and pagination if the dataset grows; today all analytics are in-memory aggregations over every attempt.

---

## 20. Reference index

**Decision records** — read these for rationale:

| ADR | Decision |
|---|---|
| [0001](docs/adr/0001-nextjs-with-embedded-sqlite.md) | One Next.js app with embedded `node:sqlite` |
| [0002](docs/adr/0002-python-pipeline-subprocesses.md) | Pipelines are Python subprocesses behind a JSON contract |
| [0003](docs/adr/0003-five-dimension-scoring.md) | Five-dimension scoring with per-type applicability |
| [0004](docs/adr/0004-ready-is-stored-validation.md) | Ready is a stored validation, not a runtime guess |
| [0005](docs/adr/0005-llm-adapter-cache-fallback.md) | One LLM adapter with response cache |
| [0006](docs/adr/0006-preview-runs-and-seeded-attempts.md) | Preview Runs are not Attempts; dashboard seeded from fixtures |
| [0007](docs/adr/0007-repeat-runs.md) | Repeat Count: N runs, fixed aggregation policy |

**Where to go for a given task**

| If you need to… | Start at |
|---|---|
| Change scoring maths | `src/lib/scoring.ts` + section 9 + `scripts/test-scoring.ts` |
| Change readiness rules | `src/lib/readiness.ts` + `src/lib/repository.ts` (`computeConfigHash`) + ADR-0004 |
| Add/modify a pipeline | `docs/pipeline-contract.md`, `pipelines/_shared/`, section 11 |
| Add a question field or type rule | `src/lib/question-input.ts`, `src/lib/types.ts`, `src/components/config/ConfigEditor.tsx` |
| Change evaluation persistence | `src/lib/evaluation.ts`, `src/app/api/evaluate/route.ts`, `insertAttempt` |
| Change dashboard analytics | `src/lib/analytics.ts`, `src/app/admin/dashboard/page.tsx`, `src/components/charts.tsx` |
| Change demo data | `src/lib/seed-content.ts`, `scripts/seed.ts`, `data/fixtures/fixtures.json` |
| Change visual design | `DESIGN.md`, `src/app/globals.css`, `tailwind.config.ts`, `.impeccable/design.json` |
| Diagnose a first-run failure | `npm run doctor`, section 15.4 |

**Source of truth:** `README.md` for running, `CONTEXT.md` for vocabulary, `PRODUCT.md` for product truth, `DESIGN.md` for visuals, `docs/adr/` for decisions, `docs/pipeline-contract.md` for the developer contract, and this file for the engineering map. If they disagree, the code in `src/lib` wins — then fix the docs.
