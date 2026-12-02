/**
 * Postgres-backed job queue (pg-boss) for the pilot.
 *
 * The worker process owns all queue consumption; the web process only enqueues.
 * This module is shared by both so queue names, retry/backoff, dead-letter and
 * the harmless demo job used to prove the plumbing have one definition.
 *
 * Judging and validation queues arrive with their own tickets; today the only
 * registered job type is `demo.echo`, which proves enqueue -> consume -> retry ->
 * dead-letter end to end without touching assessment data.
 */

import { PgBoss } from "pg-boss";
import { loadServerConfig } from "../db/config";
import type { Logger } from "../logging";

/** pg-boss keeps its own schema so app migrations and queue migrations stay separate. */
export const PG_BOSS_SCHEMA = "pgboss";

export const DEMO_JOB = "demo.echo";
export const DEMO_DEAD_LETTER_QUEUE = "demo.echo.dlq";

export interface DemoJobData {
  /** `succeed` completes first time; `flaky` fails until `failUntil`; `fail` always fails. */
  mode: "succeed" | "flaky" | "fail";
  /** For `flaky`: number of failed attempts before the job succeeds. */
  failUntil?: number;
  label?: string;
}

export interface QueueClientOptions {
  /** Queue schema; tests use the default and drop it between runs. */
  schema?: string;
  applicationName?: string;
  max?: number;
}

/** Builds an unstarted pg-boss client pointing at the configured Postgres. */
export function createQueueClient(options: QueueClientOptions = {}): PgBoss {
  const config = loadServerConfig();
  return new PgBoss({
    connectionString: config.databaseUrl,
    schema: options.schema ?? PG_BOSS_SCHEMA,
    application_name: options.applicationName ?? "pfe-worker",
    max: options.max ?? Math.max(2, Math.min(config.databasePoolMax, 5)),
    // No cron jobs at the pilot; supervising is what makes timeouts and retries fire.
    schedule: false,
    supervise: true,
    migrate: true,
    createSchema: true,
  });
}

async function ensureQueue(boss: PgBoss, name: string): Promise<void> {
  if ((await boss.getQueue(name)) === null) await boss.createQueue(name);
}

/**
 * Creates the demo queue with bounded retries, exponential backoff and a dead
 * letter queue, so a poison job is visible instead of disappearing.
 */
export async function ensureDemoQueue(boss: PgBoss): Promise<void> {
  await ensureQueue(boss, DEMO_DEAD_LETTER_QUEUE);
  if ((await boss.getQueue(DEMO_JOB)) === null) {
    await boss.createQueue(DEMO_JOB, {
      retryLimit: 2,
      retryDelay: 1,
      retryBackoff: true,
      expireInSeconds: 30,
      deleteAfterSeconds: 600,
      deadLetter: DEMO_DEAD_LETTER_QUEUE,
    });
  }
}

export async function sendDemoJob(boss: PgBoss, data: DemoJobData): Promise<string | null> {
  await ensureDemoQueue(boss);
  return boss.send(DEMO_JOB, data);
}

/**
 * Registers the demo handler. It records what happens (including retries and the
 * terminal failure that routes the payload to the dead letter queue) through the
 * structured logger, which is what the queue test asserts on.
 */
export async function registerDemoHandler(boss: PgBoss, logger: Logger): Promise<void> {
  await ensureDemoQueue(boss);
  await boss.work<DemoJobData>(DEMO_JOB, { batchSize: 1, pollingIntervalSeconds: 1 }, async ([job]) => {
    const attempt = job.retryCount + 1;
    logger.info("demo job received", {
      jobId: job.id,
      label: job.data.label ?? null,
      mode: job.data.mode,
      attempt,
    });
    if (job.data.mode === "fail") {
      throw new Error(`demo job ${job.id} failed on purpose (attempt ${attempt})`);
    }
    if (job.data.mode === "flaky" && job.retryCount < (job.data.failUntil ?? 1)) {
      throw new Error(`demo job ${job.id} is flaky until attempt ${job.data.failUntil ?? 1}`);
    }
    return { ok: true, attempts: attempt };
  });
}
