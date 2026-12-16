# Deployment notes: fixed rubric model, protocol v5 and the three-column workspace

Issues **#290** (ship gate) and **#294** (durable record) · applies to the release that
ships the fixed five-rubric Conversation instrument (#281), per-Question guidance (#282),
per-field assessor context gating / protocol v5 (#283), the Deliverable-from-blank Ready
gate (#284), text Materials as files (#285/#291), the three-column Conversation workspace
(#286) and the regenerated fixtures (#287).

Operators should read this before the first deploy and keep it with the release. The
machine-checkable half is `npm run ship:preflight` / `npm run ship:verify`
(`scripts/ship-gate.ts`); the grandfather/reseed policy is in
[conversation-instrument-reseed.md](./conversation-instrument-reseed.md).

## What ships (and what does not change)

| Area | Shipped change |
| --- | --- |
| Conversation instrument | Five locked boolean Conversation rubrics, weight 1 each, in fixed order, plus the Question's authored Deliverable rows. Only the optional per-Question guidance is editable on the fixed five. |
| Ready gate | A Conversation with no Deliverable field is Not Ready (`Add at least one Deliverable rubric field before validating.`). A settled passing Validation remains the other half of Ready. |
| Assessor payload | Protocol **v5**: context is per field. No global statement or Material list enters the judge payload; a field's locked description plus its guidance/criteria (with identifiers resolved) is the field's instructions. |
| Judge worker | Accepts protocol 2, 4 and **5**. Stored v4 evidence stays readable, so historical Attempts and certificates keep rendering. New jobs speak v5. |
| Materials | Every authored Material is an immutable Question Asset. Legacy inline text items convert on the next configuration save; a text Material's content is edited through the explicit replace flow under the same filename/title. |
| Workspace | Three-column Conversation session (brief rail · tabbed read-only viewer · chat), collapsing to a centred two-column chat when no file is open; image zoom, spreadsheet range-to-TSV copy and paged large grids (#293). |
| Data | Migration **0026** adds one nullable column, `rubric_fields.question_guidance`. Additive only; no data rewrite, no backfill, no new Attempt column. |
| Unchanged | Scoring curves, the certificate rule (every configured field elicited, Reference Score never gates), dimension weights (45/45/10), attempt policy and the stored Session/Event contract. |

## Preconditions

- The target database is backed up per the normal release procedure.
- `FILE_CAPABILITIES_ENABLED` is on for any deployment whose existing Questions still
  carry legacy inline text Materials — the conversion on save needs it. (It defaults on
  outside production; production deployments set it explicitly.)
- The worker image and the web image are the **same release**: the worker must speak v5
  before web starts sending v5 payloads.

## Deployment order

Do these in order. `npm run ship:preflight` covers steps 1–2 and 4.

1. **Apply migration 0026 before the new code.**
   ```bash
   npm run db:migrate
   ```
   `npm run ship:preflight` also applies it (idempotent) and then verifies the journal is
   fully applied and `rubric_fields.question_guidance` exists. The column is nullable and
   ignored by the old web image, so applying it first is safe.

2. **Drain the judge queue before rolling the worker.** Let the current worker consume
   every `judge.run` and `validation.run` job and confirm none are queued, retried or
   active. Dead-lettered jobs are already-failed evidence sitting in the replay queue, so
   preflight reports them (and their count) rather than blocking on them — inspect or replay
   them before the pilot, but they never reach the new worker:
   ```bash
   npm run ship:preflight   # fails while any judge/validation job is queued or running
   ```
   Why: the old worker cannot read a v5 payload. Web must not send v5 until the worker is
   v5, and no queued v4 job should be left to fail behind the new image. The new worker
   accepts v4, so a v4 job that is still in flight is handled — the drain makes that
   explicit rather than hopeful.

3. **Roll the worker to the protocol-v5 image.** Wait for its health probe:
   ```bash
   curl -fsS "$WORKER_URL/health"
   # {"status":"ok","worker":"up","judgeProtocolVersion":5,"judgeProtocolVersions":[2,4,5],…}
   ```
   The worker keeps reading protocol-2 and protocol-4 requests, so any job whose request
   was persisted under v4 still completes.

4. **Confirm the worker speaks the version the new web will send, then roll the web
   image.** The old web still reports its payload version; the new worker reports 5 and
   accepts 2/4/5, so `worker >= web` already holds. `npm run ship:preflight` performs both
   probes plus the drain check before the roll; roll the web image only after the worker
   probe reads v5. Then confirm the new web image:
   ```bash
   curl -fsS "$WEB_URL/api/health"
   # {"status":"ok","database":"up","latencyMs":…,"judgeProtocolVersion":5}
   ```
   `npm run ship:verify` asserts `worker.judgeProtocolVersion >= web.judgeProtocolVersion`
   **and** that the live web sends the shipped v5 — so it can only pass after the web roll.
   That is why it is a post-roll check (used in step 7), not a pre-roll one.

5. **Reseed/convert the pilot and dev bank** so no deployment ships a mix of 9-field and
   5-field instruments:
   ```bash
   npm run reseed:conversation-rubrics -- --dry-run   # review the per-Question report
   npm run reseed:conversation-rubrics                 # write one new version per changed Question
   ```
   Stored configuration versions are grandfathered; the script writes new versions only.
   Every Conversation Question ends with exactly the five fixed rubrics and at least one
   Deliverable row. The reseed also converts legacy inline text Materials (new material
   hash).

6. **Revalidate.** A reseeded Question is Not Ready until a fresh Validation passes. In
   the pilot bank that means re-running Validation for the Conversation Questions from the
   Config View (or, offline, a re-seed). Historical Attempts and Validations keep
   resolving against their pinned configuration versions; nothing is re-scored.

7. **Run the test gates, then the post-roll ship gate.**
   ```bash
   npm run typecheck && npm run typecheck:test && npm run lint && npm run check:docs
   # the deterministic suites (see .github/workflows/ci.yml for the exact list)
   npm run ship:preflight   # migration, health, drained queue (already done above; final check)
   npm run ship:verify      # protocol ordering + reseeded bank, after the web roll
   npm run test:e2e         # last: the journey consumes the seeded pilot bank
   ```
   `ship:verify` checks the live protocol ordering, the deployed health/database
   round-trip and the reseeded bank (five fixed rubrics + ≥1 Deliverable per Question, at
   least one Ready Conversation). Run it before `test:e2e`, because the journey edits the
   pilot Question's configuration and adds its own probe Questions.

8. **Smoke the surfaces** (covered by the G5 Playwright journey; do them by hand only if
   the journey cannot run):
   - employee: sign in, a Ready Conversation starts, the three-column workspace opens a
     file tab, a Turn round-trips, Submit reaches the Session report;
   - admin: the Config View opens, the Scoring tab shows the locked five with guidance and
     the Deliverable group, Save drops Ready, Validation restores it;
   - report/validation: a scored demo Attempt opens its Session report with per-field
     evidence; the validation/report read paths show the new field labels.

## Rollback order

Reverse of the forward order, and the same rule holds: **never leave a new-payload web in
front of an old worker.**

1. **Drain the judge queue** (`npm run ship:preflight` reports the queue state; stop new
   Session traffic or wait for idle).
2. **Roll web back to the previous image** (protocol-v4 payload). The v5 worker accepts
   v4 requests, so this is safe without touching the worker.
3. **Only then, if needed, roll the worker back** to the previous image (protocol 2/4).
   Rolling the worker back first would make the still-v5 web send payloads the old worker
   cannot read.
4. **Leave migration 0026 in place.** It is a nullable additive column the previous code
   ignores; there is no down migration and no reason to drop it during an incident.
   Reseeded configuration versions also stay — they are immutable history, and a per-
   Question Config View rollback is the supported way to restore an older instrument for
   one Question if the business asks.
5. **Verify** the old protocol ordering with the health endpoints; while web is back on v4,
   `ship:verify`'s "web sends the shipped v5" check will (correctly) fail, so confirm the
   rollback with `curl` on both health endpoints instead of treating that failure as a new
   incident.

## What to watch after the deploy

- `/api/health` (web) and `/health` (worker): both must report the same or
  worker-newer protocol ordering.
- Dead-letter queues `judge.run.dlq` / `validation.run.dlq`: an empty judge queue plus no
  new dead letters means the rollout did not strand a job.
- Seeded bank after reseed: five fixed rubrics per Conversation Question, at least one
  Deliverable field, at least one Ready Conversation. A Question that reseeds but cannot
  validate shows the Validation reason in the Config View.
- Judge failures that name "no Active-Path Turn anchor" or a missing field mean a stale
  fixture or an old worker, not a scoring-curve change.
