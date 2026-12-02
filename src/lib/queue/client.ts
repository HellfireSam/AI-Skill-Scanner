/**
 * Queue client for the web/engine process.
 *
 * The worker process owns queue *consumption* (`scripts/worker.ts`). The web
 * process still needs a started pg-boss client to enqueue judging jobs inside the
 * same Postgres transaction as the Session finish (ADR-0012), so this lazily
 * starts a producer-only client once per process and reuses it across requests
 * and dev hot reloads.
 */

import type { PgBoss } from "pg-boss";
import { createLogger } from "../logging";
import { createQueueClient } from "./index";
import { ensureJudgeQueue } from "./judge";
import { ensureValidationQueue } from "./validation";

const globalForQueue = globalThis as unknown as { __pfeQueueClient?: Promise<PgBoss> };

const logger = createLogger({ component: "web", queue: "pg-boss" });

/** Starts (once) and returns the producer-side queue client. */
export function getQueueClient(): Promise<PgBoss> {
  if (!globalForQueue.__pfeQueueClient) {
    globalForQueue.__pfeQueueClient = (async () => {
      const boss = createQueueClient({ applicationName: "pfe-web" });
      boss.on("error", (error: unknown) => logger.error("queue error", { error }));
      await boss.start();
      await ensureJudgeQueue(boss);
      await ensureValidationQueue(boss);
      return boss;
    })().catch((error: unknown) => {
      globalForQueue.__pfeQueueClient = undefined;
      throw error;
    });
  }
  return globalForQueue.__pfeQueueClient;
}

/** Drains the producer-side queue client on graceful shutdown. */
export async function closeQueueClient(): Promise<void> {
  const pending = globalForQueue.__pfeQueueClient;
  if (!pending) return;
  globalForQueue.__pfeQueueClient = undefined;
  try {
    const boss = await pending;
    await boss.stop({ close: true, graceful: true, timeout: 10_000 });
  } catch (error) {
    logger.error("queue client close failed", { error });
  }
}
