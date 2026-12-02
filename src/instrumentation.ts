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
    try {
      loadServerConfig();
    } catch (error) {
      // Next logs a thrown instrumentation error but keeps serving; a
      // misconfigured server must not start at all.
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    }
  }
}
