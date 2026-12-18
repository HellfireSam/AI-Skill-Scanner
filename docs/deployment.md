# Deployment and operations (pilot)

**Authoritative for:** running and operating the pilot — configuration, migrations, worker scaling, shutdown and rollback. For test procedure see [testing.md](testing.md); for local setup commands see the root [README](../README.md); current status is generated in [STATUS.md](../STATUS.md).

The pilot runs as **one image, two long-lived processes** — `web` (Next.js, via
`scripts/web.ts`) and `worker` (pg-boss jobs, via `scripts/worker.ts`) — against
Postgres. It is deliberately not serverless: SSE and background judging need
processes that stay up.

```
postgres 16  ←  migrate (one-shot, versioned Drizzle migrations)
             ←  web      :3100   GET /api/health
             ←  worker   :3101   GET /health
```

## Fixed-instrument release (#281–#294)

The release that ships the fixed five-rubric Conversation instrument, per-field assessor
context (protocol v5), the Deliverable Ready gate and Materials-as-files has its own
ordered procedure and rollback order: **[deployment-notes.md](./deployment-notes.md)**.
The machine-checkable half is the ship gate, run around the worker/web rollout:

```bash
npm run db:migrate       # migration 0026 first (additive nullable column)
npm run ship:preflight   # apply migration, health round-trip, drained judge queue
# roll the worker to protocol v5, then the web image
npm run ship:verify      # worker protocol >= web payload, health, reseeded bank
npm run reseed:conversation-rubrics   # grandfather/reseed policy, then revalidate
```

The worker must speak protocol v5 before web sends v5 payloads; the worker still accepts
v2/v4 and stored v4 evidence stays readable. See also
[conversation-instrument-reseed.md](./conversation-instrument-reseed.md) for the
grandfather/reseed policy and the reseed test.

## One-command local stack

```bash
docker compose -f infra/compose.yml up -d --build
```

This starts Postgres, applies migrations through the `migrate` service, then starts
`web` and `worker`. Both wait for Postgres and for the migration to complete.

```bash
docker compose -f infra/compose.yml ps               # health status
curl http://127.0.0.1:3100/api/health                # web readiness
curl http://127.0.0.1:3101/health                    # worker readiness
npm run seed                                         # supplied seed pack (host, once)
npm run seed:full                                    # the same plus the 134-question MCQ bank instead
docker compose -f infra/compose.yml logs -f worker   # structured JSON logs
```

### Offline acceptance / demo stack (no provider key)

The G5 acceptance journey — and any offline demo — runs the same stack with the provider
adapter in **fixture mode**, replaying committed exchanges from `data/provider-fixtures/`:

```bash
PFE_PROVIDER_MODE=fixture AUTH_SECRET=<secret> \
  docker compose -f infra/compose.yml up -d --build
docker compose -f infra/compose.yml --profile demo run --rm seed npm run seed -- --profile=legacy-pilot   # legacy fixture stack
npm run test:e2e:install                                         # once: Chromium
npm run test:e2e                                                 # the feature journeys, then the supplied-seed spec
```

For a host-only acceptance run, bring up Postgres and let Playwright start the fixture-mode web and
worker processes itself (the local webServer, #362); it rebuilds the `legacy-pilot` fixture on each run,
and the final `zz-supplied-seed.spec.ts` reseeds the supplied `npm run seed` pilot:

```bash
docker compose -f infra/compose.yml up -d postgres
npm run test:e2e:install
npm run test:e2e
```

The `seed` service is behind the `demo` profile because a pilot deployment seeds its own
data; `run --rm seed` rebuilds the demo Organization and exits. Fixture mode makes no model
call and spends no tokens, so the stack needs no `LLM_API_KEY`.

The demo can also run without containers, against host Postgres:

```bash
docker compose -f infra/compose.yml up -d postgres
npm run db:migrate && npm run seed      # or seed:full for the whole catalogue
npm run dev       # web, port 3100
npm run worker    # second terminal, worker + queue health on 3101
```

## Configuration and secrets

Server configuration is validated at boot (`src/lib/db/config.ts`): a missing or
malformed `DATABASE_URL`, an unknown `LOG_LEVEL`, an invalid `WORKER_HEALTH_PORT`
or a malformed Provider/Model catalog aborts the process with a readable error and
never echoes a secret. The catalog is part of that validation: an unknown Provider
reference, a duplicate id, a negative price, or an `LLM_MODEL`/`APPROVED_AGENT_MODELS`
entry missing from the catalog fails startup (ADR-0030). Provider mode is validated
when the provider is created, so a mistyped `PFE_PROVIDER_MODE` fails loudly instead
of silently falling back to live network calls.

| Variable | Purpose | Default |
|---|---|---|
| `DATABASE_URL` | Postgres connection (required) | — |
| `DATABASE_POOL_MAX` | App connection pool size | `10` |
| `LOG_LEVEL` | `debug`, `info`, `warn`, `error` | `info` |
| `WORKER_HEALTH_PORT` | Worker health probe port | `3101` |
| `PFE_PROVIDER_MODE` | `live` (default) or `fixture`; a mistyped value fails loudly | `live` |
| `PROVIDER_FIXTURES_DIR` | Recorded provider bundle directory in fixture mode | `data/provider-fixtures` |
| `LLM_BASE_URL` / `LLM_MODEL` | Base URL and default Model id of the built-in DeepSeek catalog Provider | `https://api.deepseek.com` / `deepseek-flash` |
| `LLM_API_KEY` | Credential for the built-in Provider (named by its `apiKeyEnv`) — **secret store only** | — |
| `PROVIDER_CATALOG_JSON` | Deployment catalog overlay that adds or overrides Providers and Models (validated at boot) | — (built-in DeepSeek declaration) |
| `AUTH_SECRET` | Auth.js session signing/encryption key — **secret store only**; required when `NODE_ENV=production` | dev-only fallback outside production |
| `AUTH_URL` | Public base URL of the app; https switches session cookies to `__Secure-` | `http://127.0.0.1:3100` |
| `APP_BASE_URL` | Absolute base URL used in invite links | `AUTH_URL` |
| `INVITE_TTL_HOURS` | One-time invite lifetime | `72` |
| `SESSION_MAX_AGE_HOURS` | JWT session lifetime | `12` |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | Demo admin created by `npm run seed` (demo data only) | `admin@hk.pwc.com` / `admin` |
| `JUDGE_RETRY_LIMIT` / `JUDGE_RETRY_DELAY_SECONDS` | Judging queue retries and initial backoff delay | `3` / `2` |
| `JUDGE_TIMEOUT_SECONDS` | Judging job hard timeout (pg-boss expiry + subprocess kill); the worker re-applies it to an existing queue | `300` |
| `JUDGE_LLM_TIMEOUT_MS` | Per-call HTTP bound for the Conversation assessor (ADR-0053); read with a safe clamp like `LLM_TIMEOUT_MS`, and the shared `LLM_TIMEOUT_MS` still wins when it is higher | `120000` |
| `JUDGE_MODEL` | Dedicated Conversation (protocol v5) judge Model id; must be declared in the Provider/Model catalog. Unset falls back to `LLM_MODEL`; Single prompt v2 always uses `LLM_MODEL` | unset |
| `OBJECT_STORAGE` | `memory` (in-process; the code default for tests), `filesystem` (one-machine dev/demo, so the seed and the web/worker processes share bytes; `.env.example` uses this) or `s3` (durable pilot storage) | `memory` (code); `.env.example` ships `filesystem` |
| `OBJECT_STORAGE_DIR` | Shared directory for `OBJECT_STORAGE=filesystem` (the demo compose stack mounts a named volume here) | `data/object-store` |
| `S3_ENDPOINT` / `S3_BUCKET` / `S3_REGION` | S3-compatible object storage (required when `OBJECT_STORAGE=s3`) | — / — / `us-east-1` |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | Bucket credentials — **secret store only**, never sent to the browser | — |
| `S3_FORCE_PATH_STYLE` | Path-style URLs (MinIO and most S3 clones) | `true` |
| `MALWARE_SCANNER` | `deterministic` (offline demo/tests) or `clamav` (production) | `deterministic` |
| `CLAMAV_HOST` / `CLAMAV_PORT` / `CLAMAV_TIMEOUT_MS` | clamd endpoint when `MALWARE_SCANNER=clamav` | — / `3310` / `10000` |
| `ARTIFACT_URL_SECRET` | HMAC key for short-lived Artifact download URLs; falls back to `AUTH_SECRET` | `AUTH_SECRET` |
| `RATE_LIMIT_MUTATIONS_PER_MINUTE` | Per-user cap on state-changing API requests inside the window | `60` |
| `RATE_LIMIT_WINDOW_SECONDS` | Sliding-window length for the per-user rate limit | `60` |
| `OPERATOR_CONSOLE_ENABLED` | Server-side deployment flag for the operator console (Platform, Usage & cost and the Configuration Register). Off unless set; the internal demo/test stack sets it on. Question authoring inside Assessments is an Organization Admin capability and is not gated (#395). | off |
| `SETTINGS_PAGES_ENABLED` | Hides the read-only Settings pages (Usage & cost, Configuration Register, Platform Record) and their APIs when off. Default-off at the pilot; the pages, read models and APIs stay in the codebase. | off |
| `EGRESS_RELEVANCE_ENABLED` | Makes the per-Question network-egress relevance policy authorable and enforced. Hidden and forced off at the pilot; the governed-egress machinery and `NETWORK_EGRESS_ENABLED` are retained. | off |
| `APPROVED_AGENT_MODELS` | Comma-separated catalog Model ids the config workbench may choose; must all be declared in the catalog, and the default `LLM_MODEL` is always included | `LLM_MODEL` |
| `FILE_CAPABILITIES_ENABLED` | Gate for creating file Material Items and accepting Material uploads (the per-Question Capabilities remain the real enablement) | on outside production, off in production |
| `SKILL_EXECUTION_ENABLED` | Gate for saving a per-Question Skill whitelist, starting a Question with Skills and offering Skill Tools; snapshotted at Session start, so flipping it affects new saves/starts only (ADR-0035). Hidden at the pilot: the Config View offers no Skill control, a stored whitelist is inert, and enabling this flag re-enables whitelisting and execution. | off |
| `NETWORK_EGRESS_ENABLED` | Deployment posture for governed Tool network access; also requires a Question that whitelists a `network: true` Skill package. Snapshotted at Session start (ADR-0037) | off |
| `PFE_EGRESS_MODE` | `live` calls the search provider/fetches pages; `fixture` replays committed egress bundles with no network, key or token spend (independent of `PFE_PROVIDER_MODE`) | `live` |
| `EGRESS_FIXTURES_DIR` | Directory of committed egress fixture bundles | `data/egress-fixtures` |
| `EGRESS_SEARCH_PROVIDER` / `EGRESS_SEARCH_ENDPOINT` | Provider-agnostic search adapter (Brave first) and its fixed-host endpoint | `brave` / Brave web endpoint |
| `BRAVE_SEARCH_API_KEY` | Search-provider credential — **secret store only**; boot fails when egress is on in live mode without it, and the Platform record reports only configured/not-configured | — |
| `EGRESS_SEARCH_PRICE_MICRO_USD` | Per-call price for the immutable `egress` usage rows, denominated in the deployment catalog currency (0 = unpriced while calls are still counted) | `0` |
| `EGRESS_SEARCH_MAX_RESULTS` / `EGRESS_SEARCH_SNIPPET_CHARS` | Result and snippet bounds applied inside the port | `5` / `300` |
| `EGRESS_FETCH_MAX_BYTES` / `EGRESS_FETCH_MAX_CHARS` | Page byte cap before reading and character cap after text reduction | `2097152` / `60000` |
| `EGRESS_CONNECT_TIMEOUT_MS` / `EGRESS_TOTAL_TIMEOUT_MS` | Connect and total call timeouts | `5000` / `10000` |
| `EGRESS_MAX_REDIRECTS` | Re-validated redirect hops per call | `3` |
| `EGRESS_MAX_SEARCHES_PER_TURN` / `EGRESS_MAX_FETCHES_PER_TURN` / `EGRESS_MAX_CALLS_PER_SESSION` | Governed call budgets; a refusal is a recorded failed Tool result | `3` / `3` / `20` |
| `EXTRACTION_MAX_BYTES` | Uploaded-document size cap checked before extraction parses anything | `10485760` (10 MiB) |
| `EXTRACTION_MAX_CHARACTERS` | Extracted-text cap; longer text is truncated with a recorded flag | `120000` |
| `EXTRACTION_TIMEOUT_MS` | Wall-clock budget for one extraction adapter call | `10000` |
| `TEST_DATABASE_URL` | Integration suites (`_test` suffix required) | — |

**Operator-console deployment posture.** Set `OPERATOR_CONSOLE_ENABLED=true` only for the
internal operator deployment that owns the instrument. It is a server-side flag, not a role:
with it off, the `/admin/configuration` and `/admin/platform` pages return 404, so a future
customer-Organization Admin cannot inherit operator powers. The console still requires the
`admin` role and an Organization scope, and its routes go through the same CSRF and
rate-limit boundary as the rest of the Admin View. The Platform record reports secrets only
as configured/not configured. Since #395, Question authoring, validation, preview and config
export/import inside Assessments are an Organization Admin capability and are not gated by
`OPERATOR_CONSOLE_ENABLED`.

**Provider/Model catalog (ADR-0030).** Which Providers and Models the deployment offers is
declarative. The built-in catalog declares the DeepSeek Provider (base URL from `LLM_BASE_URL`)
and the approved Models; extend or override it with `PROVIDER_CATALOG_JSON`, whose shape is
`{ "providers": [...], "models": [...] }`. A matching id is merged over the declared entry (the
fields it sets replace; `capabilities`, `pricing` and `extraHeaders` merge one level deeper), a new
id is appended, and a providers-only or models-only overlay is valid. An
OpenRouter-compatible Provider needs no code:

```json
{
  "providers": [
    {
      "id": "openrouter",
      "kind": "openai-compatible",
      "baseUrl": "https://openrouter.ai/api/v1",
      "apiKeyEnv": "OPENROUTER_API_KEY",
      "extraHeaders": { "HTTP-Referer": "https://pilot.example.com", "X-Title": "AI Skill Scanner" }
    }
  ],
  "models": [
    {
      "id": "openrouter/deepseek-v3",
      "providerId": "openrouter",
      "providerModelId": "deepseek/deepseek-chat-v3",
      "capabilities": { "vision": false, "tools": true, "reasoning": true },
      "contextWindow": 64000,
      "pricing": { "currency": "USD", "inputPerToken": 0.0000005, "outputPerToken": 0.0000015 }
    }
  ]
}
```

Each Provider's credential is resolved from the environment variable named by its
`apiKeyEnv` (never stored in the catalog), so adding a Provider cannot mix keys. Adding a
Model does not approve it: put its id in `APPROVED_AGENT_MODELS`. The Platform record shows the
catalog read-only with credentials masked. There is no catalog-editing UI, no routing and no
fallback.

**Skills (ADR-0035).** Developer-defined Skill packages are registered in the repository. At the pilot
the Skills Capability is hidden from the Config View: no Question can whitelist or execute a Skill, a
stored whitelist is inert (it never refuses a save or makes a Question Not Ready), and document
generation through Files Out is unaffected. `SKILL_EXECUTION_ENABLED` defaults off and, when a deployment
re-enables it, gates saving a whitelist, starting a Skills-enabled Question and offering Skill Tools; it
is snapshotted at Session start, so flipping it never changes an in-flight Session. Every invocation is
recorded as `skill_invoked` plus `tool_call`/`tool_result` Events and frozen in the Turn evidence. No
Skill handler spawns a process or opens a sandbox; the G6 guard enforces that.

**Governed network egress (ADR-0037).** A Skill package may declare `network: true` (currently
`web-research` with `search_web` and `fetch_page`). Its handlers never call the network: the engine injects
one governed egress port (`src/lib/egress/`) that enforces HTTPS-only transport, DNS resolution with a
private/loopback/link-local/metadata denylist and pinned resolution, at most three re-validated redirects,
connect/total timeouts, byte and character caps, a content-type allowlist (HTML/XHTML/text/JSON; PDFs and
binaries refused) and per-Turn/per-Session call budgets, records every call as an `egress_call` Event and an immutable `egress` usage row at `EGRESS_SEARCH_PRICE_MICRO_USD`, and reports egress as its own `/admin/cost` activity. `NETWORK_EGRESS_ENABLED`
defaults off; saving a networked whitelist, starting the Question and every call are refused while the
flag or the search credential is missing. The flag and credential presence are snapshotted at Session
start, so flipping them affects new saves/starts only. `PFE_EGRESS_MODE=fixture` replays the committed
bundles under `EGRESS_FIXTURES_DIR` with no network, key or token spend; regenerate them with
`npm run fixtures:egress` against a live deployment (never in CI). Search results and page text are
framed as untrusted external data and the offered Tool descriptions require citation. The **recording
guardrails** are built: the deterministic screening rules inspect every search batch and fetched page
always (plus the Question's Screening Policy classifier on fetched pages when enabled), refusing a hostile source as a
failed Tool result while the Turn continues; and a per-Question **Egress Policy** (authored in the
Question workbench, excluded from the validation hash, pinned at Session start) records an advisory,
examinee-visible relevance warning that can never block. The workbench starts the scope from the
Question statement + Materials; an enabled policy saved with an empty scope is filled from that derived
statement, and the runtime derives it again if a pinned policy still has none. Review the `egress_call` Events, the
`guardrail_verdict` verdicts and the `egress` cost rows in `/admin/cost`. See
[skill-catalogue.md](./skill-catalogue.md).

**Screening (ADR-0033).** A per-Question screening policy (`enabled`, `action`, `threshold`, optional catalog
Screening Model) is authored in the workbench and resolved from `questions.screening_policy`, so enabling it appends
no configuration version and keeps Ready. When enabled, every Turn's typed text and extracted document text is
inspected before the model call: deterministic high-confidence rules block, then a catalog-resolved classifier
blocks or warns above the threshold. A block returns HTTP 423, records a `guardrail_verdict`, consumes no Attempt
and leaves the Session resumable; a classifier outage fails closed with a distinguishable verdict. Material Items are
screened when saved and Tool arguments before execution. Screening is **off by default per Question**; enable it on
every Conversation Question before go-live, bind it to a Model in the catalog, and budget one short classifier call
per screened source (its tokens appear in the cost report's Screening activity).

**Usage and cost (ADR-0034).** Model prices come from the Provider/Model catalog (`pricing`; override per deployment
with `PROVIDER_CATALOG_JSON`). Every usage event writes an immutable `usage_records` row with the price in force at
that moment (a provider-reported cost wins), and token/cost totals are stored on each Turn and Attempt. `/admin/cost`
and `GET /api/admin/cost` are read-only dashboards by Question, Function, employee and day split by activity (Agent
Under Test, judge, screening, extraction); Preview Sessions are excluded. **There are no budget caps, alerts or
gateway**: reporting never blocks an assessment. A price change affects new usage only; historical cost is never
rewritten. Run the manual fixture-mode load/cost probe before planning more replicas (see below).

**Materials, Files In/Out (ADR-0028/ADR-0031/ADR-0032/ADR-0067/ADR-0073).** Material Items are authored in the workbench: text
blocks plus uploaded documents stored as immutable, content-addressed Question Assets. Uploads reuse
the upload validation, malware scanning (fail closed) and signed-download contract, and extraction
runs at upload. `FILE_CAPABILITIES_ENABLED` gates creating file Materials and accepting uploads; it
defaults on outside production and off in production until operations sign off, while the
per-Question Capabilities remain the real enablement. Each Material carries independent **Allow
download** (default off) and **Forwardable** (default off) permissions; a historical snapshot or
export without Forwardable resolves it from Allow download. With Files In/Images In enabled, an
examinee can attach documents (extracted to text) or images (native parts on a vision-capable catalog
Model) to a Turn, or attach a forwardable Material by reference even when Allow download is off; the
Turn caps files with `maxFilesPerTurn` and the evidence records exactly what the Agent received. With Files Out enabled, the Agent can call the
built-in `create_document` Tool; deterministic in-process builders produce DOCX/XLSX/CSV/Markdown
deliverables as generated Artifacts with Tool-call provenance. PDF output is out of scope and no
document or Skill path spawns a process.

**Document extraction (ADR-0029).** Accepted uploads are extracted locally in the worker with no
network: PDF (page markers; image-only PDFs are rejected as needing OCR), DOCX, XLSX (per-sheet
text), CSV/TSV and TXT/MD/JSON pass-through. `EXTRACTION_MAX_BYTES`, `EXTRACTION_MAX_CHARACTERS`
and `EXTRACTION_TIMEOUT_MS` bound one extraction, and extractor name/version, page/sheet counts
and truncation are stored as provenance. OCR is not implemented.

**Secrets come from the platform secret store**, never from the repo or the image.
`AUTH_SECRET` (generate with `openssl rand -base64 32`) signs and encrypts session
cookies; web and worker must receive the same value, and rotating it signs every
user out. Set `AUTH_URL` to the deployed https origin so Auth.js marks the session
cookie `Secure` (`HttpOnly` and `SameSite=Lax` are always set). The login surface is
`/login`; invite links are `/invite/<token>` and are single-use.
`infra/Dockerfile` bakes no credentials; compose reads `LLM_API_KEY` from the host
environment (or the deployment platform's secret injection). Logs are structured
JSON with credential-shaped fields redacted (`src/lib/logging.ts`), so a key cannot
leak into the log store through our own log calls.

**State-changing requests must be same-origin.** Every mutating API request — and the
invite-redemption Server Action — is checked for CSRF (`src/lib/auth/csrf.ts`): the browser's `Sec-Fetch-Site` must be
`same-origin`/`none`, or its `Origin` header must equal the host the browser
addressed (or a configured `AUTH_URL`/`APP_BASE_URL` origin, which covers a proxy
that rewrites Host). A foreign `Origin` or a missing one is refused with
`403 CSRF_FAILED`. In most deployments the Host-derived check is enough; if a
reverse proxy rewrites the Host to an internal name, set `AUTH_URL`/`APP_BASE_URL`
to the exact public origin. Non-browser clients (curl, load tests) must send
`Origin: <public origin>` on POST/PUT/PATCH/DELETE.

**Rate limiting is process-local.** `RATE_LIMIT_MUTATIONS_PER_MINUTE` is enforced in
the single `web` process with an in-memory sliding window; it resets on restart and
does not coordinate across instances. The pilot runs one web process; scaling to
several replicas requires moving the bucket behind a shared store (the same
`checkRateLimit` seam) before the limit means anything globally.

> **Rotate the exposed key.** The legacy `LLM_API_KEY` in the pre-migration working
> tree is considered exposed. The exposed value has
> been removed from this working tree, and `npm run doctor` fails if the known
> exposed key fingerprint is still configured. To rotate:
>
> 1. Revoke/rotate the key in the provider console.
> 2. Store the new key in the platform secret store and inject it as
>    `LLM_API_KEY`; never commit it or bake it into the image.
> 3. Restart web and worker and confirm `npm run doctor` passes.
>
> The pilot may not store real employee data until the retention policy exists
> (ADR-0018); this deployment is internal-only.

## Object storage and Artifacts

Artifacts are stored through an `ObjectStorage` port (`src/lib/storage/`): the
S3-compatible adapter signs SigV4 PUT/GET/DELETE with `fetch`, and an in-memory
adapter keeps the offline demo and tests dependency-free. Bytes are
content-addressed (`org/<organization>/artifacts/<sha256>`), so identical files
share one object; metadata lives in Postgres.

Uploads go **through the app server** as `multipart/form-data`
(`POST /api/sessions/<id>/artifacts`). The engine checks the extension, the
declared MIME type and the magic bytes, enforces the Harness Profile's
`maxFileBytes` and `maxFilesPerSubmission`, and scans the bytes before it records
anything. `MALWARE_SCANNER=clamav` streams the file to clamd over the INSTREAM
protocol; an unreachable or unexpected scanner **rejects** the upload (an
unscanned file is never recorded and can never be attached to a Submission).
Rejected uploads return a machine-readable code (`ARTIFACT_TYPE_REJECTED`,
`ARTIFACT_TOO_LARGE`, `ARTIFACT_LIMIT_REACHED`, `ARTIFACT_SCAN_BLOCKED`,
`ARTIFACT_SCAN_FAILED`, `STORAGE_FAILED`).

Downloads are **app-signed short-lived URLs** (`ARTIFACT_URL_SECRET`, default TTL
300 s): the URL is an HMAC capability over the Artifact id, Organization and
expiry. The app streams the object itself, so neither bucket credentials nor S3
presigned URLs reach the browser. The compose stack defaults to `memory` storage
and the deterministic scanner; a deployment sets `OBJECT_STORAGE=s3`,
`MALWARE_SCANNER=clamav` and the related secrets.

## Judging worker

The `worker` process consumes the `judge.run` queue and invokes the Python 3
judge-only worker (`workers/judge/main.py`) for each job. The worker never runs
the Agent Under Test: the engine records the agent output(s), and the judge
returns rubric values and evidence over protocol version 2 (Single prompt) or
protocol version 5 (Conversation, scoring the Active Path plus the declared
Submission and attributing usage to `JUDGE_MODEL` when configured). The web process
enqueues the job inside the same Postgres transaction that creates the `scoring`
Attempt (pg-boss `db` option), so a judge job is never orphaned from its Session.

- **Material:** `questions/<question-key>/` (manifest, `harness.json`, `judge.py`,
  cases). It is baked into the image; a change requires a rebuild and a
  re-validation of the affected Questions.
- **Retries and timeout:** failed jobs retry with exponential backoff
  (`JUDGE_RETRY_LIMIT`, `JUDGE_RETRY_DELAY_SECONDS`) and are killed at
  `JUDGE_TIMEOUT_SECONDS`. Jobs are idempotent per Session/Turn via a `stately`
  singleton key.
- **Result application:** the worker records `judging_started` before invoking the
  judge, then applies a successful result through the engine's scoring path
  (`judging_completed`, the Attempt and Session updated). A job that exhausts its
  retries records a terminal failure on the Attempt instead of leaving it in
  `scoring` forever, and the worker also sweeps Sessions still `pending` past twice
  the judge timeout so hard-killed or lost jobs are failed too.
- **Credential hygiene:** queued payloads never contain `LLM_API_KEY`; the worker
  rehydrates it from its own environment.
- **Dead letters:** a poison job is copied to `judge.run.dlq` with the complete
  payload. Replay it with
  `npm run judge:replay -- --job <id>` (re-enqueue) or add `--now` to re-run the
  recorded payload in-process and print the result; replaying an already-judged
  Session is a no-op.
- **No provider key is needed for the queue tests**; `npm run test:judge` uses a
  local OpenAI-compatible stub and `_test` Postgres.

## Queued validation

The same `worker` process consumes the `validation.run` queue. An admin triggers
Validation from a Question's Config View; the web process inserts a `queued`
`validations` row and publishes the job, so no request runs the provider or
Python. The worker marks the row `running`, replays every Reference Answer through
the Harness Profile and the judge worker, and settles the row `passed`/`failed`
with per-case results plus the config hash, material hash, Harness Profile version
and model string. Ready derives from the latest settled passing row.

- **Transactional dispatch:** the `queued` run row and its job are written in one
  transaction through the pg-boss `db` option, so a crash cannot leave a row
  without a consumer.
- **Retries and timeout:** one retry with exponential backoff, a 15-minute job
  timeout, one in-flight run per Question via a `stately` singleton key and a
  partial unique index.
- **Dead letters:** a poison run is copied to `validation.run.dlq`; the stored run
  is recorded `failed` with its error on the terminal attempt so the Question shows
  the reason instead of staying `queued`. The worker also fails runs stuck
  `queued`/`running` past twice the job timeout, covering a job that was
  hard-killed or lost before the handler could record anything.
- **Operations:** re-run Validation from the Config View after any configuration,
  Harness Profile, developer-material or model change, and whenever the provider
  reports a different model string.

## Migrations

Migrations are versioned SQL in `drizzle/` and applied by `npm run db:migrate`:

```bash
npm run db:generate   # after changing src/lib/db/schema.ts — review and commit the SQL
npm run db:migrate    # deploy step; repeatable, already-current is a no-op
```

The compose `migrate` service runs the deploy step before web/worker start. In a
PaaS/VM deployment, run it as a release command before rolling the new image.
Never edit a migration that has shipped; add a new one.

## Health checks and logging

- **web** — `GET /api/health`: `200` when configuration is valid and Postgres
  answers; `503` when the database is unreachable. Compose uses this as the web
  health check.
- **worker** — `GET /health`: `200` only after pg-boss has started and handlers are
  registered; `503` while starting or shutting down. Compose uses this as the
  worker health check.
- Both processes write one JSON object per line (`time`, `level`, `msg`, plus
  fields) to stdout/stderr, which container log collectors index directly.

## Graceful shutdown

On `SIGTERM`/`SIGINT` the worker stops accepting jobs, waits for the in-flight batch
(`boss.stop({ graceful: true })`), closes the queue pool and the app pool, and exits
`0`. The web process (`scripts/web.ts`) stops accepting connections, drains
in-flight requests, closes its producer-side queue client (started lazily for
transactional judge enqueue), closes the Postgres pool and exits `0`. Both have a
20-second hard deadline so a rollout cannot hang on one process. `npm run web`
and `npm run worker` run the same wrappers on the host.

## Queue operations

pg-boss keeps its state in the `pgboss` schema of `DATABASE_URL` — separate from
the app tables, so app migrations never touch queue state. Both the worker (consumer)
and the web process (producer, lazily started for transactional judge enqueue)
create and migrate that schema on first start, so the database role needs
`CREATE` on the database (or pre-create the `pgboss` schema and its queues) in a
locked-down deployment. Do not scale beyond one web replica until the repeatable
fixture-mode load/cost run has been executed against this deployment's own catalog
prices: `PFE_PROVIDER_MODE=fixture npm run load:cost -- --assessments 10 --turns 3`
(re-run after the demo seed; it writes Sessions/Attempts to the target database and
probes the queue producer). The documented targets on one replica are **≥ 20
assessments/minute** and **≤ $0.01 per assessment** at the documented Turn shape
(3 Turns × 420 recorded tokens); record the run's actual numbers before scaling.

- The demo queue `demo.echo` has `retryLimit: 2`, exponential backoff and a dead
  letter queue `demo.echo.dlq`; `npm run test:queue` proves enqueue → consume →
  retry → dead-letter and asserts the structured logs.
- Failed jobs that exhaust retries are copied to the dead letter queue instead of
  disappearing. Inspect them with `boss.findJobs("demo.echo.dlq")`; the judging and
  validation tickets add their job types and a replay tool on the same schema.
- Run one worker process per queue until throughput requires more; queue polling,
  retries and dead-lettering are safe to run concurrently because jobs are claimed
  with `FOR UPDATE SKIP LOCKED` by pg-boss.

## CI

`.github/workflows/ci.yml` runs the app and test typechecks, ESLint, the
documentation/status checks (`npm run check:docs`), the production build and the fast and
integration lanes on every change. A shared **docker-image job** builds the image once; the
**container stack health check** and a separate **G5 acceptance job** load that same image, and
both are gated by changed paths or the `run-containers` / `run-acceptance` pull-request labels.
The container check boots this compose stack and waits for the web (`/api/health`) and worker
(`/health`) probes; the acceptance job boots the stack in fixture mode, seeds the offline demo,
runs the Playwright journey (`e2e/`) and uploads failure traces. Nothing needs a provider key or
the public network.

## Single-replica assumptions

Two pieces of runtime state are deliberately process-local at the pilot: the per-user rate
limiter (see above) and the in-flight Turn registry that backs the Conversation Stop control
(`src/lib/engine/active-runs.ts`). With one web container both work as documented; behind more
than one web replica a Stop reaches only the replica serving the Turn, and rate limits are per
replica. Plan a shared store before scaling the web tier beyond one replica.
