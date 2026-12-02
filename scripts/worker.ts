/**
 * Worker process entrypoint.
 *
 * The pilot runs one codebase as two container processes: the Next.js `web`
 * process and this `worker`, which owns pg-boss consumption: the demo plumbing
 * job and the judge-only Python worker (protocol version 2). It is a long-lived
 * process by design (SSE and background jobs cannot run on serverless).
 *
 * Operationally it provides:
 * - a `GET /health` probe on `WORKER_HEALTH_PORT` (default 3101) that reports 200
 *   only once the queue has started;
 * - structured JSON logs with the queue and job names;
 * - graceful shutdown on SIGTERM/SIGINT: stop accepting jobs, finish the current
 *   batch, close the queue pool and the app pool.
 *
 * Usage: npm run worker
 */

import { createServer } from "node:http";
import { closeDb } from "../src/lib/db/client";
import { loadServerConfig } from "../src/lib/db/config";
import { createLogger } from "../src/lib/logging";
import { DEMO_JOB, PG_BOSS_SCHEMA, createQueueClient, registerDemoHandler } from "../src/lib/queue";
import { JUDGE_JOB, registerJudgeHandler } from "../src/lib/queue/judge";

let logger = createLogger({ component: "worker" });
let healthy = false;

async function main(): Promise<void> {
  const config = loadServerConfig();
  // The validated boot config is the single source of truth for the log level.
  logger = createLogger({ component: "worker" }, { level: config.logLevel });
  const healthPort = config.workerHealthPort;
  logger.info("worker starting", {
    nodeEnv: config.nodeEnv,
    logLevel: config.logLevel,
    queueSchema: PG_BOSS_SCHEMA,
    healthPort,
  });

  const boss = createQueueClient();
  boss.on("error", (error: unknown) => logger.error("queue error", { error }));

  const health = createServer((request, response) => {
    if (request.url !== "/health" && request.url !== "/api/health") {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "not_found" }));
      return;
    }
    response.writeHead(healthy ? 200 : 503, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        status: healthy ? "ok" : "starting",
        worker: "up",
        queueSchema: PG_BOSS_SCHEMA,
      }),
    );
  });
  await new Promise<void>((resolve, reject) => {
    health.once("error", reject);
    health.listen(healthPort, () => resolve());
  });

  await boss.start();
  await registerDemoHandler(boss, logger.child({ queue: DEMO_JOB }));
  try {
    await registerJudgeHandler(boss, logger.child({ queue: JUDGE_JOB }));
    logger.info("judge worker registered", { queue: JUDGE_JOB });
  } catch (error) {
    // A missing Python interpreter must not take down the whole worker: the
    // queue still retries and dead-letters, and the weakness is reported here.
    logger.error("judge worker unavailable", { error });
  }
  healthy = true;
  logger.info("worker ready", { jobs: [DEMO_JOB, JUDGE_JOB], healthPort });

  let stopping = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    healthy = false;
    logger.info("worker shutting down", { signal });
    const force = setTimeout(() => {
      logger.error("worker shutdown timed out", { signal });
      process.exit(1);
    }, 20_000);
    try {
      health.close();
      await boss.stop({ close: true, graceful: true, timeout: 15_000 });
      await closeDb();
      clearTimeout(force);
      logger.info("worker stopped", { signal });
      process.exit(0);
    } catch (error) {
      clearTimeout(force);
      logger.error("worker shutdown failed", { error });
      process.exit(1);
    }
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch(async (error) => {
  logger.error("worker failed to start", { error });
  await closeDb().catch(() => undefined);
  process.exit(1);
});
