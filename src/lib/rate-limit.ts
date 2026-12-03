/**
 * Per-user rate limiting for state-changing API requests (G4, ticket #25).
 *
 * The pilot runs one web process, so a process-local sliding-window limiter is
 * enough to stop a single employee (or a compromised session) hammering the
 * cost-bearing routes: starting Sessions, submitting Turns, finishing, uploading
 * and revising Submissions. A multi-instance deployment would swap the `buckets`
 * map for a shared store; the seam (`checkRateLimit`) stays the same.
 *
 * Keys are per authenticated user, and the counters are in-memory and reset on
 * restart. Refusals are a machine-readable `429 RATE_LIMITED` with `Retry-After`.
 */

import { NextResponse } from "next/server";
import { loadEnv } from "./env";

const DEFAULT_LIMIT = 60;
const DEFAULT_WINDOW_SECONDS = 60;

export interface RateLimitSettings {
  limit: number;
  windowMs: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

interface Bucket {
  /** Monotonic-ish request timestamps inside the current window. */
  hits: number[];
}

const buckets = new Map<string, Bucket>();

function positiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Reads the configured window on demand (not cached) so a deployment can change
 * it without a code change and tests can exercise a small window explicitly.
 */
export function rateLimitSettings(env: NodeJS.ProcessEnv = process.env): RateLimitSettings {
  loadEnv();
  return {
    limit: positiveInt(env.RATE_LIMIT_MUTATIONS_PER_MINUTE, DEFAULT_LIMIT),
    windowMs: positiveInt(env.RATE_LIMIT_WINDOW_SECONDS, DEFAULT_WINDOW_SECONDS) * 1000,
  };
}

/**
 * Records one attempt for `key` and decides whether it is allowed.
 *
 * Sliding window: expired timestamps are dropped before the limit is compared, so
 * a burst cannot be hidden by a moving fixed window.
 */
export function checkRateLimit(
  key: string,
  now: number = Date.now(),
  settings: RateLimitSettings = rateLimitSettings(),
): RateLimitDecision {
  const bucket = buckets.get(key) ?? { hits: [] };
  const cutoff = now - settings.windowMs;
  bucket.hits = bucket.hits.filter((at) => at > cutoff);
  if (bucket.hits.length >= settings.limit) {
    buckets.set(key, bucket);
    const retryMs = bucket.hits[0] + settings.windowMs - now;
    return {
      allowed: false,
      limit: settings.limit,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)),
    };
  }
  bucket.hits.push(now);
  buckets.set(key, bucket);
  return {
    allowed: true,
    limit: settings.limit,
    remaining: settings.limit - bucket.hits.length,
    retryAfterSeconds: 0,
  };
}

export function rateLimitResponse(decision: RateLimitDecision): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      code: "RATE_LIMITED",
      error: `Too many requests. Try again in ${decision.retryAfterSeconds} second${
        decision.retryAfterSeconds === 1 ? "" : "s"
      }.`,
      limit: decision.limit,
      retryAfterSeconds: decision.retryAfterSeconds,
    },
    { status: 429, headers: { "Retry-After": String(decision.retryAfterSeconds) } },
  );
}

/** Test hook: forget every window so suites stay independent. */
export function resetRateLimitBuckets(): void {
  buckets.clear();
}
