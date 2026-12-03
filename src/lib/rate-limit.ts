/**
 * Per-user rate limiting for state-changing API requests (G4, ticket #25).
 *
 * The pilot runs one web process, so a process-local sliding-window limiter is
 * enough to stop a single employee (or a compromised session) hammering the
 * cost-bearing routes: starting Sessions, submitting Turns, finishing, uploading
 * and revising Submissions (admin authoring and validation triggers are covered
 * too, so every authenticated caller shares one ceiling). A multi-instance
 * deployment would swap the `buckets` map for a shared store; the seam
 * (`checkRateLimit`) stays the same.
 *
 * Keys are per authenticated user, and the counters are in-memory and reset on
 * restart. Refusals are a machine-readable `429 RATE_LIMITED` with `Retry-After`.
 */

import { NextResponse } from "next/server";
import { apiError } from "./api-error";
import { resolveRateLimitSettings, type RateLimitSettings } from "./db/config";

export type { RateLimitSettings } from "./db/config";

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

/**
 * Reads the configured window on demand (not cached) so a deployment can change
 * it without a code change and tests can exercise a small window explicitly.
 * Boot validation parses the same shared schema (`src/lib/db/config.ts`).
 */
export function rateLimitSettings(env: NodeJS.ProcessEnv = process.env): RateLimitSettings {
  return resolveRateLimitSettings(env);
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
  const response = apiError(
    "RATE_LIMITED",
    `Too many requests. Try again in ${decision.retryAfterSeconds} second${
      decision.retryAfterSeconds === 1 ? "" : "s"
    }.`,
    429,
    { limit: decision.limit, retryAfterSeconds: decision.retryAfterSeconds },
  );
  response.headers.set("Retry-After", String(decision.retryAfterSeconds));
  return response;
}

/** Test hook: forget every window so suites stay independent. */
export function resetRateLimitBuckets(): void {
  buckets.clear();
}
