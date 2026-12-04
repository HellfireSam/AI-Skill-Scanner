# ADR-0034: Immutable Cost Snapshots and read-only usage/cost reporting

**Status:** accepted (Phase 5, ticket #38)
**Complements:** ADR-0008 (Event log is authoritative), ADR-0017 (Attempt Policy snapshot), ADR-0019 (fetch-based provider adapter), ADR-0030 (Provider/Model catalog), ADR-0033 (screening usage attribution).

## Context

The Provider/Model catalog already declared per-token pricing ([ADR-0030](0030-provider-model-catalog.md)) and the Platform record printed it, but the platform recorded only token counts. Operators could not answer "what did this Question, this Function or this employee cost", and the deployment could not state a cost per assessment before scaling beyond one web replica. Tokens from the Agent Under Test, the judge, screening and a future provider-backed extractor were not separated, and nothing stopped a later price change from rewriting historical cost.

## Decision

**One price source, snapshotted per usage event.** `usage_records` is an immutable append-only table: one row per model usage event with Organization, Session, Question, employee, Turn, Attempt, activity (`agent | judge | screening | extraction`), Model id, token counts, duration, the catalog `pricing` in force at that moment, the provider-reported cost when the Provider returned one, and the computed `cost_amount`/`cost_currency`. Provider-reported cost takes precedence over the catalog price (`cost_source = provider`); an unpriced or unknown Model records a zero cost with `pricing_json = null` instead of failing a Session. The catalog remains the only price source (the Platform record shows it read-only), and a price change affects new rows only: stored rows are never updated. `usage_records` deliberately has no foreign key to the Session/Turn/Attempt projections, like `events`, so a G3 rebuild cannot destroy cost evidence; the Session id is the durable link.

**Totals are denormalised for aggregation.** `turns` and `attempts` carry `tokens_total`, `cost_amount` and `cost_currency`, written in the same transaction as the usage rows so the dashboards aggregate without replaying evidence. A Conversation Turn's total is the Agent Under Test runs plus any screening calls on the Turn; a finished Attempt's total is the Session's Turns (judge usage is added to the Attempt when the judge result lands, since judging is asynchronous). The Attempt's totals ride in the `session_finished`/`judging_completed` Event snapshot, so G3 restores them. An Attempt's cost is a cost of the finished assessment; abandoned Sessions keep their usage rows because their cost is real.

**Read-only reporting, no enforcement.** `src/lib/cost.ts` owns the pure cost snapshot and aggregation; `src/lib/cost-report.ts` loads the Organization-scoped facts. The report totals tokens and cost and breaks them down by Question, Function, employee and UTC day, each split by activity. Preview Sessions are excluded from every analytic total; usage in another currency is excluded rather than converted and the exclusion is stated. `/admin/cost` (admin-authenticated) and `GET /api/admin/cost` are reporting-only — **there are no budget caps, threshold alerts or gateway enforcement**, and a reporting outage never blocks an employee mid-assessment. Extraction is local and deterministic in the pilot, so its extraction activity reports zero; the activity split is the seam for a future provider-backed extractor.

**A repeatable fixture-mode load/cost run.** `npm run load:cost` (manual, never a CI gate) re-seeds the demo, runs N finished Conversation assessments through the real engine with a deterministic Agent (fixture mode, no network or token spend), probes the pg-boss producer path with an enqueue+delete probe, and reports throughput and cost per assessment against the documented targets in [deployment.md](../deployment.md) (≥ 20 assessments/minute and ≤ $0.01 per assessment at the documented Turn shape, single web replica). Scaling beyond one web replica should not be planned until that run has been executed against the deployment's own catalog prices.

## Consequences

- Dashboards cannot drift from recorded usage: they aggregate the same immutable rows that the Turn/Attempt totals were written from, and a `test:cost` suite proves snapshot persistence, provider-reported precedence, aggregation, Preview exclusion and rebuild-stable totals.
- Cost evidence survives a projection rebuild, but it is **not** deleted with a Session (retention is deferred under ADR-0018); the internal-only pilot stance applies.
- Judge usage lands asynchronously, so an Attempt's cost is final only after judging; a failed judge job leaves the Agent cost recorded and no judge row, which is accurate.
- A multi-currency deployment must normalise its catalog to one currency for a single total; the report excludes (and names) other currencies rather than inventing an exchange rate.
- Validation replay and authoring runs are not counted as assessment cost (they have no employee Attempt and no Question/Function/employee attribution); the Agent, judge, screening and extraction activities are the assessment-cost split.
- No new deployment configuration: prices come from the existing `PROVIDER_CATALOG_JSON` overlay.
