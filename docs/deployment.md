# Deployment and operations (pilot)

The pilot runs as **one image, two long-lived processes** — `web` (Next.js) and
`worker` (pg-boss jobs) — against Postgres. It is deliberately not serverless:
SSE and background judging need processes that stay up.

```
postgres 16  ←  migrate (one-shot, versioned Drizzle migrations)
             ←  web      :3100   GET /api/health
             ←  worker   :3101   GET /health
```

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
npm run seed                                         # demo data (host, once)
docker compose -f infra/compose.yml logs -f worker   # structured JSON logs
```

The demo can also run without containers, against host Postgres:

```bash
docker compose -f infra/compose.yml up -d postgres
npm run db:migrate && npm run seed
npm run dev       # web, port 3100
npm run worker    # second terminal, worker + queue health on 3101
```

## Configuration and secrets

All configuration is validated at boot (`src/lib/db/config.ts`); a missing or
malformed `DATABASE_URL` aborts the process with a readable error and never echoes
the password.

| Variable | Purpose | Default |
|---|---|---|
| `DATABASE_URL` | Postgres connection (required) | — |
| `DATABASE_POOL_MAX` | App connection pool size | `10` |
| `LOG_LEVEL` | `debug`, `info`, `warn`, `error` | `info` |
| `WORKER_HEALTH_PORT` | Worker health probe port | `3101` |
| `LLM_BASE_URL` / `LLM_MODEL` | OpenAI-compatible provider | DeepSeek `deepseek-flash` |
| `LLM_API_KEY` | Provider key — **secret store only** | — |
| `TEST_DATABASE_URL` | Integration suites (`_test` suffix required) | — |

**Secrets come from the platform secret store**, never from the repo or the image.
`infra/Dockerfile` bakes no credentials; compose reads `LLM_API_KEY` from the host
environment (or the deployment platform's secret injection). Logs are structured
JSON with credential-shaped fields redacted (`src/lib/logging.ts`), so a key cannot
leak into the log store through our own log calls.

> **Rotate the exposed key.** The legacy `LLM_API_KEY` in the pre-migration working
> tree is considered exposed ([HANDOFF.md](../HANDOFF.md)). Rotate it in the
> provider console, then set the replacement only in the platform secret store. The
> pilot may not store real employee data until the retention policy exists
> (ADR-0018); this deployment is internal-only.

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
`0`. A 20-second hard deadline protects a rollout from a hung job. The web process
uses Next.js's normal shutdown.

## Queue operations

pg-boss keeps its state in the `pgboss` schema of `DATABASE_URL` — separate from
the app tables, so app migrations never touch queue state. The worker creates and
migrates that schema on first start, so the database role needs `CREATE` on the
database (or pre-create the `pgboss` schema) in a locked-down deployment.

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

`.github/workflows/ci.yml` runs typecheck, lint, the G1/G2 gates, the production
build, the Postgres persistence suites, the queue integration test and a container
image build guard. Nothing needs a provider key or the public network.
