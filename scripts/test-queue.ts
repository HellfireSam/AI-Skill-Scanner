/**
 * Queue integration test (pg-boss against real Postgres).
 *
 * Proves the operational queue contract the worker ships on:
 * - a job is enqueued, consumed and completed;
 * - a failing job is retried with backoff and then succeeds;
 * - a poison job is retried to its limit and routed to the dead letter queue,
 *   where it is visible for replay instead of disappearing;
 * - every transition is recorded as a structured, secret-redacted log line.
 *
 * The target database name must end in `_test`; the script drops the `pgboss`
 * schema before it runs. It never touches the app's public schema.
 *
 * Run with: npm run test:queue
 */

import { PgBoss } from "pg-boss";
import { closeDb, getPool } from "../src/lib/db/client";
import type { LogFields } from "../src/lib/logging";
import { createLogger } from "../src/lib/logging";
import {
  DEMO_DEAD_LETTER_QUEUE,
  DEMO_JOB,
  createQueueClient,
  registerDemoHandler,
  sendDemoJob,
} from "../src/lib/queue";
import type { DemoJobData } from "../src/lib/queue";
import { resolveTestDatabaseUrl } from "./test-helpers";

let passed = 0;
let failed = 0;
const logLines: LogFields[] = [];

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor<T>(check: () => Promise<T | null>, timeoutMs: number, intervalMs = 250): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value !== null) return value;
    await sleep(intervalMs);
  }
  return null;
}

async function jobState(boss: PgBoss, queue: string, id: string): Promise<string | null> {
  const jobs = await boss.findJobs(queue, { id });
  return jobs[0]?.state ?? null;
}

async function main(): Promise<void> {
  console.log("pg-boss queue integration");
  const { databaseUrl, databaseName } = resolveTestDatabaseUrl();
  if (!databaseName.endsWith("_test")) {
    throw new Error(`Refusing to run against "${databaseName}": the database name must end in "_test".`);
  }
  // Point this process at the resolved test database before the pool or the
  // queue client is created. Without this, a local `.env.local` DATABASE_URL of
  // `pfe_dev` would make the suite drop and consume the *dev* pgboss schema while
  // the running worker shares it (the CI environment sets DATABASE_URL directly,
  // which hid the footgun).
  process.env.DATABASE_URL = databaseUrl;
  console.log(`Queue test against database "${databaseName}"\n`);

  await getPool().query("DROP SCHEMA IF EXISTS pgboss CASCADE");

  const logger = createLogger(
    { component: "queue-test" },
    {
      level: "debug",
      write: (record) => {
        logLines.push(record);
        console.log(`    log ${record.level as string}: ${record.msg as string}`);
      },
    },
  );

  const boss = createQueueClient({ applicationName: "pfe-queue-test" });
  boss.on("error", (error: unknown) => {
    console.error("pg-boss error", error);
    failed += 1;
  });

  try {
    await boss.start();
    await registerDemoHandler(boss, logger);

    const queue = await boss.getQueue(DEMO_JOB);
    assert(queue?.retryLimit === 2, "the demo queue retries failed jobs twice");
    assert(queue?.retryDelay === 1 && queue.retryBackoff === true, "retries use exponential backoff");
    assert(queue?.deadLetter === DEMO_DEAD_LETTER_QUEUE, "the demo queue has a dead letter queue");

    console.log("enqueue -> consume -> complete");
    const successId = await sendDemoJob(boss, { mode: "succeed", label: "hello" });
    assert(typeof successId === "string", "send returns a job id");
    const completed = await waitFor(
      async () => ((await jobState(boss, DEMO_JOB, successId as string)) === "completed" ? true : null),
      20_000,
    );
    assert(completed === true, "the worker consumes and completes the job");
    assert(
      logLines.some((line) => line.msg === "demo job received" && line.label === "hello"),
      "consumption is recorded in the structured log",
    );

    console.log("retry with backoff until success");
    const flakyId = await sendDemoJob(boss, { mode: "flaky", failUntil: 1, label: "flaky" });
    const flakyCompleted = await waitFor(
      async () => ((await jobState(boss, DEMO_JOB, flakyId as string)) === "completed" ? true : null),
      30_000,
    );
    const flakyJob = (await boss.findJobs(DEMO_JOB, { id: flakyId as string }))[0];
    assert(flakyCompleted === true, "a flaky job eventually completes");
    assert(flakyJob?.retryCount === 1, "the flaky job completed on its retry");
    assert(
      logLines.filter((line) => line.msg === "demo job received" && line.label === "flaky").length >= 2,
      "each retry attempt is observed by the worker",
    );

    console.log("retry limit -> dead letter queue");
    const poisonId = await sendDemoJob(boss, { mode: "fail", label: "poison" });
    const deadLettered = await waitFor(async () => {
      const jobs = await boss.findJobs(DEMO_DEAD_LETTER_QUEUE);
      return jobs.length > 0 ? jobs : null;
    }, 60_000);
    assert(deadLettered !== null && deadLettered.length === 1, "the poison job is copied to the dead letter queue");
    const deadJob = deadLettered?.[0];
    assert(
      (deadJob?.data as DemoJobData | undefined)?.label === "poison",
      "the dead letter payload preserves the original job data",
    );
    assert(
      (await jobState(boss, DEMO_JOB, poisonId as string)) === "failed",
      "the original job is marked failed after its retries",
    );
    assert(
      logLines.filter((line) => line.msg === "demo job received" && line.label === "poison").length === 3,
      "the poison job ran exactly three times (initial attempt plus two retries)",
    );

    console.log("structured, redacted logging");
    logger.info("secret probe", { apiKey: "sk-do-not-log", nested: { authorization: "Bearer x" } });
    const probe = logLines.find((line) => line.msg === "secret probe");
    assert(probe?.apiKey === "[redacted]", "a credential-shaped field is redacted");
    assert(
      (probe?.nested as Record<string, unknown> | undefined)?.authorization === "[redacted]",
      "nested credential fields are redacted",
    );
    assert(
      logLines.every((line) => typeof line.time === "string" && typeof line.level === "string"),
      "every log line carries a timestamp and level",
    );
  } finally {
    await boss.stop({ close: true, graceful: true, timeout: 15_000 }).catch(() => undefined);
    await getPool()
      .query("DROP SCHEMA IF EXISTS pgboss CASCADE")
      .catch(() => undefined);
    await closeDb();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch(async (error) => {
  console.error(`\n✗ ${error instanceof Error ? (error.stack ?? error.message) : error}`);
  await closeDb().catch(() => undefined);
  process.exit(1);
});
