/**
 * Request-level session resolution and route guards.
 *
 * Auth.js issues an encrypted JWT session cookie (A256CBC-HS512). This module
 * reads it from the raw request so route handlers stay testable in-process and
 * so every route reaches the same Organization/role decision:
 *
 *   request -> signed cookie -> verified claims -> membership row -> identity
 *
 * A revoked membership therefore ends access immediately even while an issued
 * token is still cryptographically valid.
 */

import { NextResponse } from "next/server";
import { decode, encode } from "next-auth/jwt";
import { checkRateLimit, rateLimitResponse } from "../rate-limit";
import { checkCsrf, csrfErrorResponse, isStateChanging } from "./csrf";
import type { AuthIdentity, Role } from "./identity";
import { resolveIdentity } from "./identity";
import { authSessionCookie, loadAuthRuntimeConfig } from "./runtime";

interface SessionClaims {
  sub?: string;
  org?: number;
  iat?: number;
  exp?: number;
}

export interface SessionCookie {
  name: string;
  value: string;
  /** Ready-to-send `Cookie` request header. */
  header: string;
  maxAgeSeconds: number;
}

function cookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    if (key !== name) continue;
    const value = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

/** Issues a real Auth.js session cookie for an identity (used by login and tests). */
export async function createSessionCookie(identity: Pick<AuthIdentity, "userId" | "organizationId">): Promise<SessionCookie> {
  const config = loadAuthRuntimeConfig();
  const cookie = authSessionCookie(config);
  const token = await encode({
    token: { sub: String(identity.userId), org: identity.organizationId },
    secret: config.secret,
    salt: cookie.name,
    maxAge: config.sessionMaxAgeSeconds,
  });
  return {
    name: cookie.name,
    value: token,
    header: `${cookie.name}=${encodeURIComponent(token)}`,
    maxAgeSeconds: config.sessionMaxAgeSeconds,
  };
}

/** Decodes and validates the session cookie, returning the cookie name too. */
async function readClaims(request: Request): Promise<SessionClaims | null> {
  const config = loadAuthRuntimeConfig();
  const cookie = authSessionCookie(config);
  const raw = cookieValue(request.headers.get("cookie"), cookie.name);
  if (!raw) return null;
  let claims: SessionClaims | null;
  try {
    claims = (await decode({ token: raw, secret: config.secret, salt: cookie.name })) as SessionClaims | null;
  } catch {
    return null;
  }
  if (!claims || typeof claims.sub !== "string" || typeof claims.org !== "number") return null;
  return claims;
}

/** Resolves the authenticated identity for a request, or null. */
export async function getSessionFromRequest(request: Request): Promise<AuthIdentity | null> {
  const claims = await readClaims(request);
  if (!claims || typeof claims.org !== "number") return null;
  const userId = Number(claims.sub);
  if (!Number.isInteger(userId) || userId <= 0) return null;
  return resolveIdentity(userId, claims.org);
}

export function authErrorStatus(code: "UNAUTHENTICATED" | "FORBIDDEN"): number {
  return code === "UNAUTHENTICATED" ? 401 : 403;
}

export function authErrorResponse(
  code: "UNAUTHENTICATED" | "FORBIDDEN",
  message: string,
): NextResponse {
  return NextResponse.json({ ok: false, code, error: message }, { status: authErrorStatus(code) });
}

export type GuardResult =
  | { ok: true; identity: AuthIdentity }
  | { ok: false; response: NextResponse };

/**
 * Any authenticated member of the Organization.
 *
 * Every state-changing request also passes the G4 guards here, so no route can
 * forget them: CSRF origin verification first (before touching the session, so a
 * cross-site request learns nothing), then the per-user rate limit once the
 * identity is known.
 */
export async function requireSession(request: Request): Promise<GuardResult> {
  const mutating = isStateChanging(request.method);
  if (mutating) {
    const csrfFailure = checkCsrf(request);
    if (csrfFailure) return { ok: false, response: csrfErrorResponse(csrfFailure) };
  }
  const identity = await getSessionFromRequest(request);
  if (!identity) {
    return { ok: false, response: authErrorResponse("UNAUTHENTICATED", "Sign in to continue.") };
  }
  if (mutating) {
    const decision = checkRateLimit(`user:${identity.userId}`);
    if (!decision.allowed) return { ok: false, response: rateLimitResponse(decision) };
  }
  return { ok: true, identity };
}

/** An authenticated member with a role in `roles` (default: admin only). */
export async function requireRole(request: Request, roles: Role[] = ["admin"]): Promise<GuardResult> {
  const result = await requireSession(request);
  if (!result.ok) return result;
  if (!roles.includes(result.identity.role)) {
    return {
      ok: false,
      response: authErrorResponse("FORBIDDEN", "Your role cannot perform this action."),
    };
  }
  return result;
}

export async function requireAdmin(request: Request): Promise<GuardResult> {
  return requireRole(request, ["admin"]);
}
