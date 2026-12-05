/**
 * Web process entrypoint for the pilot stack.
 *
 * `next start` owns the HTTP lifecycle but gives us no structured lifecycle logs
 * and no explicit database-pool drain on shutdown. This wrapper uses Next's
 * programmatic API instead, so the `web` container:
 * - validates boot configuration before listening;
 * - logs start/ready/shutdown/stop as structured JSON;
 * - on SIGTERM/SIGINT stops accepting connections, waits for in-flight requests,
 *   closes the Postgres pool and exits 0 (with a hard deadline for a hung server).
 *
 * `npm start` still runs plain `next start` for single-process deployments and the
 * boot smoke test; compose and the container image use this wrapper.
 *
 * Usage: npm run web
 */

import { createServer } from "node:http";
import next from "next";
import { closeDb } from "../src/lib/db/client";
import { loadServerConfig } from "../src/lib/db/config";
import { validateEgressBootConfig } from "../src/lib/egress/config";
import { createLogger } from "../src/lib/logging";
import { closeQueueClient } from "../src/lib/queue/client";

async function main(): Promise<void> {
  const config = loadServerConfig();
  // Governed network egress is an explicit deployment posture (ADR-0037); an
  // enabled deployment with missing provider configuration must not start.
  validateEgressBootConfig();
  const logger = createLogger({ component: "web" }, { level: config.logLevel });
  const port = Number(process.env.PORT ?? "3100");

  logger.info("web starting", { nodeEnv: config.nodeEnv, port });
  // Production entrypoint: local development uses `npm run dev` (`next dev`).
  const app = next({ dev: false, dir: process.cwd() });
  await app.prepare();
  const handle = app.getRequestHandler();

  const server = createServer((request, response) => handle(request, response));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, () => resolve());
  });
  logger.info("web ready", { port });

  let stopping = false;
  const shutdown = (signal: string): void => {
    if (stopping) return;
    stopping = true;
    logger.info("web shutting down", { signal });
    const force = setTimeout(() => {
      logger.error("web shutdown timed out", { signal });
      process.exit(1);
    }, 20_000);
    server.close(async (error) => {
      try {
        // The web process owns a producer-side queue client for transactional
        // judge enqueue; drain it before the database pool.
        await closeQueueClient();
        await closeDb();
      } catch (closeError) {
        logger.error("web database pool close failed", { error: closeError });
      }
      clearTimeout(force);
      if (error) {
        logger.error("web shutdown failed", { error });
        process.exit(1);
      }
      logger.info("web stopped", { signal });
      process.exit(0);
    });
    // Health probes and browsers use keep-alive sockets; without this the close
    // callback waits for idle connections and the rollout hangs until the force
    // deadline. Live requests still get to finish.
    server.closeIdleConnections();
    setTimeout(() => server.closeAllConnections(), 5_000).unref();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch(async (error) => {
  createLogger({ component: "web" }).error("web failed to start", { error });
  await closeDb().catch(() => undefined);
  process.exit(1);
});
