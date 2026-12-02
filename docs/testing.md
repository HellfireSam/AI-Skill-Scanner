# Testing and quality gates

This repository is migrating from the legacy single-turn MVP to the Session Engine. The non-negotiable gates are defined in [implementation-plan.md](./implementation-plan.md); this page records what is actually built, how to run it, and what each gate proves.

## Gates and current status

| Gate | What it proves | Status |
|---|---|---|
| **G1 — unit baseline** | `test:scoring` 39/39 and `test:questions` 16/16 pass unchanged. | Built; runs in CI |
| **G2 — fixture parity** | The legacy oracle is frozen, and the engine reproduces it byte-for-byte once the engine exists. | Oracle frozen; engine replay lands in Phase 2 |
| **G3 — rebuildability** | Projections can be dropped and rebuilt from the Event log to identical state. | Phase 2 |
| **G4 — isolation** | HTTP tests prove Organization scoping, roles, CSRF and rate limits. | Phase 3 |
| **G5 — end-to-end** | Playwright journey over the compose stack in fixture mode. | Phase 3 |
| **G6 — no legacy path** | Legacy routes and protocol v1 are deleted; typecheck, lint and build stay green. | Phase 2 cutover |

## G1 — unit baseline

```bash
npm run test:scoring    # 39 deterministic scoring-engine tests
npm run test:questions  # 16 question-input tests
```

These are pure-function tests. They do not catch a moved end-to-end behaviour; G2 does.

## G2 — fixture parity oracle

The legacy scoring path (`src/lib/scoring.ts` and `src/lib/evaluation.ts`) and the legacy Repeat Count aggregation policy (`pipelines/_shared/runs.py`) are frozen in a committed oracle **before any scoring code moves**. After the engine is built and the legacy path is deleted, the engine must reproduce this snapshot byte-for-byte.

- **Snapshot:** `data/parity/oracle.json`
- **Attempts covered:** all 12 committed Attempt fixtures — Dimension Scores, Weighted Total, Proficiency Band, field values and order, prompt-field values, tokens, agent duration and warnings.
- **Validation covered:** both committed Validation fixtures — pass/fail plus per-case fields, prompt fields, warnings, tokens and error.
- **Warning cases covered:** 2 explicit cases built from a committed Attempt fixture — a missing output judgement (field scores null, warning recorded, output aggregate renormalises over the surviving fields) and pipeline warnings plus a missing prompt judgement (warning text and order frozen). The fixture responses themselves all return every judgement, so without these the oracle would never exercise non-empty warnings.
- **Repeat Count covered:** 9 explicit cases in `data/parity/repeat-count-cases.json` that freeze the policy semantics: odd/even median, Python's round-half-to-even for both counts and mean duration, boolean majority (a tie resolves true), first-matching evidence, summed tokens, best-run output selection, field union across runs, single-run passthrough, and missing token/duration defaults.

Run the offline faithfulness check:

```bash
npm run test:parity
```

The check regenerates the oracle and asserts byte equality with the committed snapshot. The Attempt and Validation sections are rebuilt from the legacy TypeScript scoring path; the Repeat Count section is rebuilt from the frozen TypeScript mirror of `pipelines/_shared/runs.py` (the generator proves that mirror equal to the real Python policy, because the offline check must be Python-free).

It runs with **no network, no provider key, no database and no Python**: only the dependency-free `scripts/parity/paths.ts` is imported before the guards; then it blocks `fetch`, points `PFE_DB` at a scratch path it later asserts was never created, and empties `PATH` before dynamically importing the scorer.

### Regenerating the oracle

Only regenerate deliberately, and only while the legacy scoring path still exists:

```bash
npm run parity:generate
```

The generator:

1. rebuilds the Attempt and Validation sections with the legacy scoring code over the committed fixture bundle;
2. runs every Repeat Count case through the real `pipelines/_shared/runs.py` with Python 3 and requires the TypeScript mirror in `scripts/parity/legacy-runs.ts` to agree exactly;
3. writes `data/parity/oracle.json` deterministically (no timestamps, no absolute paths).

If the fixture bundle changes (for example after re-running `npm run fixtures:generate`), the generator's faithfulness assertions fail rather than silently recording a different oracle. Update the fixtures and the oracle together, and review the diff: a changed dimension score or band is a scoring change, not a snapshot refresh.

### Rules

- **Never hand-edit `data/parity/oracle.json`.** It is generated evidence.
- **Do not change `scripts/parity/legacy-runs.ts` without re-running the generator**, because it must always mirror `pipelines/_shared/runs.py`; the generator proves that against the real Python policy.
- **Parity is byte equality, not a tolerance window.** Scores, bands and validation outcomes must match exactly.
- **The oracle is the safety net, not the unit tests.** `test:scoring` and `test:questions` cover pure functions; only G2 covers the end-to-end scoring path.

## Postgres persistence foundation

The phase-1 runtime foundation has its own suites; neither needs a provider key.

```bash
npm run db:migrate     # apply the versioned migrations (repeatable deploy step)
npm run test:config    # typed boot configuration; no database needed
npm run test:db        # migrations, schema types/checks/cascades, health endpoint; needs Postgres
```

`test:db` resets the target database with `DROP SCHEMA public CASCADE`, so it refuses to run unless the database name ends in `_test` (`TEST_DATABASE_URL`; otherwise `DATABASE_URL` with `_dev` replaced by `_test`, or `_test` appended). Start Postgres first:

```bash
docker compose -f infra/compose.yml up -d
```

It proves the migrations apply and re-apply repeatably, double precision round-trips exactly, timestamptz values parse as instants, check constraints and cascades behave, boot configuration is read, and `GET /api/health` reports the database up.

The **boot smoke test** exercises the real production server end to end:

```bash
npm run build        # required first
npm run test:boot    # boots `next start` against Postgres
```

It asserts that `next start` becomes healthy (`GET /api/health` returns 200 with `database: "up"`) and that an empty `DATABASE_URL` aborts boot with a configuration error instead of starting. This is the automated proof for "boots against Postgres with validated boot configuration"; `test:db` alone cannot execute the instrumentation hook.

## CI

CI (`.github/workflows/ci.yml`) runs against a Postgres 16 service container:

```
npm ci → typecheck → lint → G1 scoring → G1 question-input → G2 parity → test:config
      → build → db:migrate → test:boot → test:db
```

No provider key or live model call is involved. G3/G4/G5/G6 join as their phases land; see the plan.

## Legacy integration test

```bash
npm run test:pipelines  # golden-answer validation runner; needs the seeded DB and, on a cache miss, a provider key
```

This is the live legacy validation path that Phase 2 replaces with offline fixture replay. It is not part of G1 or G2 and must not be required in CI.

## Reproducing CI locally

```bash
docker compose -f infra/compose.yml up -d
npm run typecheck
npm run lint
npm run test:scoring
npm run test:questions
npm run test:parity
npm run test:config
npm run build
npm run db:migrate
npm run test:boot
npm run test:db
```
