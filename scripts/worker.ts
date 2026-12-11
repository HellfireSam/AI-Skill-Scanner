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
import { validateEgressBootConfig } from "../src/lib/egress/config";
import { createLogger } from "../src/lib/logging";
import { DEMO_JOB, PG_BOSS_SCHEMA, createQueueClient, registerDemoHandler } from "../src/lib/queue";
import { applyJudgeFailure, applyJudgeOutcome, beginJudging, sweepStaleJudging } from "../src/lib/engine";
import { JUDGE_JOB, registerJudgeHandler, syncJudgeQueueSettings } from "../src/lib/queue/judge";
import { CONVERSATION_JUDGE_PROTOCOL_VERSION } from "../src/lib/judge/protocol-v4";
import {
  VALIDATION_EXPIRE_SECONDS,
  VALIDATION_JOB,
  registerValidationHandler,
} from "../src/lib/queue/validation";
import { failStaleValidations } from "../src/lib/repository";

let logger = createLogger({ component: "worker" });
let healthy = false;

async function main(): Promise<void> {
  const config = loadServerConfig();
  // Governed network egress is an explicit deployment posture (ADR-0037).
  validateEgressBootConfig();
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
        // The Conversation judge protocol this worker image speaks (#290). The
        // ship gate requires this to be at least the version the live web app sends.
        judgeProtocolVersion: CONVERSATION_JUDGE_PROTOCOL_VERSION,
        judgeProtocolVersions: [2, 4, CONVERSATION_JUDGE_PROTOCOL_VERSION],
      }),
    );
  });
  await new Promise<void>((resolve, reject) => {
    health.once("error", reject);
    health.listen(healthPort, () => resolve());
  });

  await boss.start();
  await registerDemoHandler(boss, logger.child({ queue: DEMO_JOB }));
  // Apply the configured hard timeout/retry settings to a queue that may already
  // exist (queue options only take effect at creation). The Conversation assessor
  // needs the longer JUDGE_TIMEOUT_SECONDS allowance (ADR-0053).
  await syncJudgeQueueSettings(boss);
  await registerJudgeHandler(boss, logger.child({ queue: JUDGE_JOB }), {
    // Judging is asynchronous: the worker applies the result through the engine's
    // scoring math and records judging Events; a terminal failure is recorded
    // instead of stranding the Attempt in `scoring`.
    onStarted: async (metadata) => {
      if (metadata.sessionId === undefined) return;
      await beginJudging(metadata);
    },
    onOutcome: async (metadata, _request, result) => {
      if (metadata.sessionId === undefined) return; // validation/one-off jobs have no Session
      await applyJudgeOutcome(metadata, result);
    },
    onTerminalFailure: async (metadata, error) => {
      if (metadata.sessionId === undefined) return;
      await applyJudgeFailure(metadata, error);
    },
  });
  logger.info("judge worker registered", { queue: JUDGE_JOB });
  // Queued Validation replays the Golden Answer through the same harness and
  // judge worker as live scoring; the run row is settled passed/failed.
  await registerValidationHandler(boss, logger.child({ queue: VALIDATION_JOB }));
  logger.info("validation worker registered", { queue: VALIDATION_JOB });
  healthy = true;
  logger.info("worker ready", { jobs: [DEMO_JOB, JUDGE_JOB, VALIDATION_JOB], healthPort });

  // A hard-killed or lost judge job never reaches the handler's catch. Sweep
  // Sessions stuck in `scoring` so they get a recorded terminal failure.
  const staleAfterMs = Math.max(config.judgeTimeoutSeconds * 2_000, 120_000);
  const sweep = setInterval(() => {
    void sweepStaleJudging(staleAfterMs)
      .then((failedCount) => {
        if (failedCount > 0) logger.warn("stale judging sessions failed", { failedCount, staleAfterMs });
      })
      .catch((error: unknown) => logger.error("stale judging sweep failed", { error }));
  }, 60_000);
  sweep.unref();

  // A validation job hard-killed at its expiry can leave its run row `running`
  // with no result (and no Session projection to sweep). Fail it after twice the
  // job timeout so the Question shows a failure and can be revalidated.
  const validationStaleAfterMs = VALIDATION_EXPIRE_SECONDS * 2_000;
  const validationSweep = setInterval(() => {
    const cutoff = new Date(Date.now() - validationStaleAfterMs).toISOString();
    void failStaleValidations(cutoff)
      .then((failedCount) => {
        if (failedCount > 0) logger.warn("stale validation runs failed", { failedCount, validationStaleAfterMs });
      })
      .catch((error: unknown) => logger.error("stale validation sweep failed", { error }));
  }, 60_000);
  validationSweep.unref();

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
      clearInterval(sweep);
      clearInterval(validationSweep);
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
