/**
 * The harness assertion surface.
 *
 * Every suite crosses this seam instead of copying ~30 lines of
 * `assert`/`passed`/`failed` counters. Assertions **throw** on failure, which is
 * what lets the `node:test` runner isolate a failure to one test, report it with
 * a readable message and continue with the rest of the file.
 */

/** Thrown when a harness assertion fails; a thin `Error` so the runner prints the message. */
export class AssertionFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AssertionFailure";
  }
}

function format(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "bigint") return `${value}n`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * Asserts a truthy condition.
 *
 * Deliberately not an `asserts` predicate: the pre-harness suites were written
 * against a plain boolean assertion, so narrowing here would change TypeScript's
 * flow analysis inside converted scenarios (and reject otherwise valid
 * re-assertions about the same value).
 */
export function assert(condition: unknown, message: string): void {
  if (!condition) throw new AssertionFailure(message);
}

/**
 * Asserts structural equality by JSON identity — the comparison every suite
 * already relied on — and prints both sides when it fails.
 */
export function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) === JSON.stringify(expected)) return;
  throw new AssertionFailure(
    `${message}\n    expected: ${format(expected)}\n    actual:   ${format(actual)}`,
  );
}

/** Asserts a numeric value is within `tolerance` of `expected` (default 0.05). */
export function close(
  actual: number | null | undefined,
  expected: number,
  message: string,
  tolerance = 0.05,
): void {
  if (actual !== null && actual !== undefined && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance) {
    return;
  }
  throw new AssertionFailure(
    `${message}\n    expected: ${expected} ± ${tolerance}\n    actual:   ${format(actual)}`,
  );
}

/** Asserts a string matches a regular expression. */
export function matches(actual: string | null | undefined, pattern: RegExp, message: string): void {
  if (typeof actual === "string" && pattern.test(actual)) return;
  throw new AssertionFailure(
    `${message}\n    expected to match: ${pattern}\n    actual: ${format(actual)}`,
  );
}

/** Asserts a synchronous function throws; `check` narrows the expected error. */
export function throws(run: () => unknown, message: string, check?: (error: unknown) => boolean): unknown {
  try {
    run();
  } catch (error) {
    if (check !== undefined && !check(error)) {
      throw new AssertionFailure(`${message} (threw an unexpected error: ${format(error)})`);
    }
    return error;
  }
  throw new AssertionFailure(message);
}

/** Asserts an async function rejects; `check` narrows the expected error. */
export async function rejects(
  run: () => unknown | Promise<unknown>,
  message: string,
  check?: (error: unknown) => boolean,
): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    if (check !== undefined && !check(error)) {
      throw new AssertionFailure(`${message} (threw an unexpected error: ${format(error)})`);
    }
    return error;
  }
  throw new AssertionFailure(message);
}
