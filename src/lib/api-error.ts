/**
 * The one API error contract (G4, ticket #25).
 *
 * Every non-2xx JSON response carries `{ ok: false, code, error }`: a stable
 * machine-readable `code` the client branches on and a human-readable `error` the
 * interface can print. The status is one of the documented classes; the same
 * code family always maps to the same status:
 *
 *   400/422 invalid input (`INVALID_INPUT`, `VALIDATION_NOT_APPLICABLE`)
 *   401 unauthenticated (`UNAUTHENTICATED`)
 *   403 forbidden or CSRF (`FORBIDDEN`, `CSRF_FAILED`)
 *   404 not found, including cross-tenant records (`*_NOT_FOUND`)
 *   409 conflicts (`NOT_READY`, `SESSION_ACTIVE`, `RATE_LIMITED` is 429, …)
 *   423 guardrail block (`GUARDRAIL_BLOCKED`)
 *   429 rate limited (`RATE_LIMITED`)
 *   500 internal (`INTERNAL_ERROR`)
 *
 * This helper exists so route handlers do not each invent their own shape; the
 * Session routes keep their domain-specific mapping in `engine/http.ts`, which is
 * built on the same shape.
 */

import { NextResponse } from "next/server";

export function apiError(
  code: string,
  error: string,
  status: number,
  extra: Record<string, unknown> = {},
): NextResponse {
  return NextResponse.json({ ok: false, code, error, ...extra }, { status });
}

export function invalidInput(error: string): NextResponse {
  return apiError("INVALID_INPUT", error, 422);
}

export function internalError(): NextResponse {
  return apiError("INTERNAL_ERROR", "The request failed.", 500);
}
