/**
 * Next.js server instrumentation. Runs once at server boot (dev, start, worker
 * process entry) and fails fast if the typed server configuration is invalid.
 *
 * The positive `=== "nodejs"` check is required: Next compiles this file for the
 * edge runtime too, and the guard lets that compilation drop the Node.js-only
 * configuration import instead of trying to bundle `node:fs`.
 *
 * The production build phase is skipped on purpose: `next build` must not need a
 * live database or runtime secrets.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.NEXT_PHASE === "phase-production-build") return;
    const { loadServerConfig } = await import("./lib/db/config");
    const { validateEgressBootConfig } = await import("./lib/egress/config");
    const { createLogger } = await import("./lib/logging");
    const logger = createLogger({ component: "boot" });
    try {
      loadServerConfig();
      // Governed network egress is an explicit deployment posture (ADR-0037): a
      // deployment that switches it on without a resolvable provider or credential
      // fails to start rather than failing an examinee's research Task later.
      validateEgressBootConfig();
      logger.info("server configuration validated");
    } catch (error) {
      // Next logs a thrown instrumentation error but keeps serving; a
      // misconfigured server must not start at all.
      logger.error("server configuration is invalid", { error });
      process.exit(1);
    }
  }
}
