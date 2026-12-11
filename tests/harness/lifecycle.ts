/**
 * Suite lifecycle: register one suite body with the `node:test` runner.
 *
 * A suite is one scenario file. The runner gives each converted suite:
 *
 * - a stable test name, so `--test-name-pattern` can select it;
 * - a per-suite timeout (a hung queue or worker test fails instead of blocking
 *   the whole run);
 * - a skip switch for environment-dependent suites;
 * - guaranteed teardown of the database pool and queue client, so a suite does
 *   not have to remember the close dance (a suite that closes early still may).
 */

import { test } from "node:test";
import { closeDb } from "../../src/lib/db/client";
import { closeQueueClient } from "../../src/lib/queue/client";

/**
 * The default ceiling for one suite. The slowest legitimate suite (the Python
 * judge suite) is well under this; a hung await is not.
 */
export const DEFAULT_SUITE_TIMEOUT_MS = 120_000;

export interface SuiteOptions {
  /** Per-suite timeout in milliseconds (defaults to {@link DEFAULT_SUITE_TIMEOUT_MS}). */
  timeoutMs?: number;
  /** Skip the suite; a string is printed as the skip reason. */
  skip?: boolean | string;
}

/** Closes the process-wide database pool and queue client, tolerating repeats. */
export async function closeHarnessResources(): Promise<void> {
  await closeQueueClient().catch(() => undefined);
  await closeDb().catch(() => undefined);
}

/**
 * Registers a suite body under `node:test`.
 *
 * The body runs exactly as the old `main()` did — scenario assertions and
 * `console.log` sections included — but a failure now throws, teardown always
 * runs, and the runner owns the exit code.
 */
export function suite(
  id: string,
  body: () => void | Promise<void>,
  options: SuiteOptions = {},
): void {
  test(
    id,
    {
      timeout: options.timeoutMs ?? DEFAULT_SUITE_TIMEOUT_MS,
      ...(options.skip === undefined ? {} : { skip: options.skip }),
    },
    async () => {
      try {
        await body();
      } finally {
        await closeHarnessResources();
      }
    },
  );
}
