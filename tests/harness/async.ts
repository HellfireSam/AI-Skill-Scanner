/**
 * Shared asynchronous waiting and the deterministic test clock.
 *
 * Queue/worker suites poll for a state transition; engine suites drive a clock
 * so time-based rules are deterministic. Both patterns were copied per suite and
 * now live here once.
 */

import { AssertionFailure } from "./assertions";

/** Resolves after `ms` milliseconds. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface WaitForOptions {
  /** Give up after this many milliseconds (default 30 s). */
  timeoutMs?: number;
  /** Poll interval (default 50 ms). */
  intervalMs?: number;
  /** Failure message when the wait times out. */
  message?: string;
}

/**
 * Polls `read` until it returns a defined, non-null value, then returns it.
 *
 * A timed-out wait throws an {@link AssertionFailure} naming the wait, so the
 * failure reads as a test failure instead of an unhandled rejection.
 */
export async function waitFor<T>(
  read: () => T | null | undefined | Promise<T | null | undefined>,
  options: WaitForOptions = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const intervalMs = options.intervalMs ?? 50;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== null && value !== undefined) return value;
    if (Date.now() >= deadline) {
      throw new AssertionFailure(options.message ?? `waitFor timed out after ${timeoutMs} ms`);
    }
    await sleep(intervalMs);
  }
}

/** A deterministic clock a scenario can advance by hand. */
export interface TestClock {
  /** The clock function the engine/handlers accept. */
  clock(): string;
  /** Moves the clock forward. */
  advance(ms: number): void;
  /** The current instant as an ISO string. */
  now(): string;
}

/** Builds a {@link TestClock} starting at `startIso`. */
export function makeClock(startIso: string): TestClock {
  let current = new Date(startIso).getTime();
  return {
    clock: (): string => new Date(current).toISOString(),
    advance(ms: number): void {
      current += ms;
    },
    now(): string {
      return new Date(current).toISOString();
    },
  };
}
