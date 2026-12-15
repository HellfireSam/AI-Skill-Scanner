/**
 * Suite and case lifecycle: register scenario cases with the `node:test` runner.
 *
 * A suite is one test file. Converted suites declare their scenarios with
 * `case()` inside a **synchronous** `suite()` callback; each case becomes a
 * nested `node:test` subtest, so it has its own name, timeout, filtering by
 * `--test-name-pattern` and independent failure result. Suites not yet migrated
 * keep the legacy form — an `async` callback that runs as one test.
 *
 * Every suite still gets:
 *
 * - a stable suite name (the parent `describe`/`test`), so suite selection works;
 * - the same per-suite timeout ceiling (inherited by its cases);
 * - a skip switch for environment-dependent suites;
 * - guaranteed teardown of the database pool and queue client once its cases
 *   (or legacy body) finish, so a suite does not have to remember the close
 *   dance; case-registered teardown runs even when a case fails or times out.
 */

import { after, describe, it, test } from "node:test";
import { closeDb } from "../../src/lib/db/client";
import { closeQueueClient } from "../../src/lib/queue/client";

/**
 * The default ceiling for one suite, inherited by its cases. The slowest
 * legitimate suite (the Python judge suite) is well under this; a hung await is not.
 */
export const DEFAULT_SUITE_TIMEOUT_MS = 120_000;

export interface SuiteOptions {
  /** Per-suite timeout in milliseconds (defaults to {@link DEFAULT_SUITE_TIMEOUT_MS}). */
  timeoutMs?: number;
  /** Skip the suite; a string is printed as the skip reason. */
  skip?: boolean | string;
  /**
   * Explicit body form. Defaults to `legacy` for an `async` function and
   * `cases` otherwise; set it when wrapping or binding a legacy body so the
   * harness never has to infer the form from the function's constructor.
   */
  mode?: "cases" | "legacy";
}

export interface CaseOptions {
  /** Per-case timeout in milliseconds (defaults to the suite's timeout). */
  timeoutMs?: number;
  /** Skip the case; a string is printed as the skip reason. */
  skip?: boolean | string;
}

type Body = () => void | Promise<void>;

/** Closes the process-wide database pool and queue client, tolerating repeats. */
export async function closeHarnessResources(): Promise<void> {
  await closeQueueClient().catch(() => undefined);
  await closeDb().catch(() => undefined);
}

interface Registration {
  timeoutMs: number;
  cases: number;
}

/** The suite whose synchronous registration callback is currently running. */
let activeRegistration: Registration | null = null;

function nodeOptions(timeoutMs: number, skip: boolean | string | undefined) {
  return {
    timeout: timeoutMs,
    ...(skip === undefined ? {} : { skip }),
  };
}

function isAsyncFunction(body: Body): boolean {
  return Object.prototype.toString.call(body) === "[object AsyncFunction]";
}

/**
 * Registers one scenario case as a nested `node:test` subtest of the enclosing
 * suite. Call it synchronously from the `suite()` registration callback; the
 * case runs after registration, in declaration order.
 *
 * The API is exported as `case` (import it aliased where the reserved word
 * cannot be a binding: `import { case as testCase } from "../tests/harness"`).
 */
function registerCase(name: string, body: Body, options: CaseOptions = {}): void {
  if (activeRegistration === null) {
    throw new Error(
      "case() must be called synchronously from a suite() registration callback; " +
        "a legacy async suite body runs later and cannot declare cases.",
    );
  }
  activeRegistration.cases += 1;
  const timeoutMs = options.timeoutMs ?? activeRegistration.timeoutMs;
  it(name, nodeOptions(timeoutMs, options.skip), async () => {
    await body();
  });
}

/**
 * Registers a suite under `node:test`.
 *
 * **Case-registered** (a synchronous body calling `case()`): the suite becomes
 * a `node:test` suite whose cases are nested subtests; `--test-name-pattern`
 * selects individual cases and a failing case does not hide later ones.
 *
 * **Legacy sequential** (an `async` body, or `mode: "legacy"`): the body runs as
 * one test exactly as before the migration.
 */
export function suite(id: string, body: Body, options: SuiteOptions = {}): void {
  const timeoutMs = options.timeoutMs ?? DEFAULT_SUITE_TIMEOUT_MS;
  const legacy = options.mode === "legacy" || (options.mode !== "cases" && isAsyncFunction(body));
  if (legacy) {
    test(
      id,
      {
        timeout: timeoutMs,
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
    return;
  }

  describe(
    id,
    {
      timeout: timeoutMs,
      ...(options.skip === undefined ? {} : { skip: options.skip }),
    },
    () => {
      after(closeHarnessResources);
      const registration: Registration = { timeoutMs, cases: 0 };
      activeRegistration = registration;
      try {
        const result: unknown = body();
        if (result !== null && typeof result === "object" && "then" in result) {
          throw new Error(
            `suite "${id}" registered cases with a synchronous callback that returned a promise; ` +
              "await setup inside a before hook or inside the cases instead, or pass mode: \"legacy\" for an async body.",
          );
        }
      } finally {
        activeRegistration = null;
      }
      if (registration.cases === 0) {
        throw new Error(
          `suite "${id}" registered no cases; use a synchronous callback with case(), an async legacy body, or mode: "legacy".`,
        );
      }
    },
  );
}

export { registerCase, registerCase as case };
