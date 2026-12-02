/**
 * HTTP-boundary helpers for the Session endpoints.
 *
 * Route handlers stay thin: they resolve the authenticated identity, enforce
 * ownership/role on the Session, call one engine operation and map the engine's
 * machine-readable errors onto the existing API error contract. Ownership is
 * checked from a non-mutating Session access read, so an unauthorised reader can
 * never trigger lazy expiry on someone else's Session.
 */

import { NextResponse } from "next/server";
import type { AuthIdentity } from "../auth/identity";
import { authErrorResponse } from "../auth/session";
import { createLogger } from "../logging";
import { getSessionAccess } from "./index";
import { SessionEngineError, type SessionAccess } from "./types";

const logger = createLogger({ component: "web", route: "sessions" });

export function sessionErrorResponse(error: unknown, operation: string): NextResponse {
  if (error instanceof SessionEngineError) {
    return NextResponse.json(
      { ok: false, code: error.code, error: error.message, ...error.details },
      { status: error.status },
    );
  }
  logger.error("session operation failed", { operation, error });
  return NextResponse.json(
    { ok: false, code: "INTERNAL_ERROR", error: "The Session request failed." },
    { status: 500 },
  );
}

export function forbiddenResponse(message: string): NextResponse {
  return authErrorResponse("FORBIDDEN", message);
}

export function invalidInputResponse(message: string): NextResponse {
  return NextResponse.json({ ok: false, code: "INVALID_INPUT", error: message }, { status: 422 });
}

export function sessionNotFoundResponse(): NextResponse {
  return NextResponse.json({ ok: false, code: "SESSION_NOT_FOUND", error: "Session not found." }, { status: 404 });
}

/** An employee reads only their own examinee Sessions; an admin reads the Organization's. */
export function canReadSession(identity: AuthIdentity, session: SessionAccess): boolean {
  if (identity.organizationId !== session.organizationId) return false;
  if (identity.role === "admin") return true;
  return session.origin === "examinee" && session.employeeId === identity.employeeId;
}

/** Only the owner may act on a Session: an employee their examinee run, an admin a Preview. */
export function canMutateSession(identity: AuthIdentity, session: SessionAccess): boolean {
  if (identity.organizationId !== session.organizationId) return false;
  if (identity.role === "admin") return session.origin === "preview";
  return session.origin === "examinee" && session.employeeId === identity.employeeId;
}

export function parseSessionId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export type SessionAccessMode = "read" | "mutate";

export type SessionAccessResult =
  | { ok: true; access: SessionAccess }
  | { ok: false; response: NextResponse };

/** Resolves the Session within the caller's Organization and authorises the action. */
export async function requireSessionAccess(
  identity: AuthIdentity,
  rawSessionId: string,
  mode: SessionAccessMode,
): Promise<SessionAccessResult> {
  const sessionId = parseSessionId(rawSessionId);
  if (sessionId === null) return { ok: false, response: sessionNotFoundResponse() };
  let access: SessionAccess;
  try {
    access = await getSessionAccess(identity.organizationId, sessionId);
  } catch (error) {
    return { ok: false, response: sessionErrorResponse(error, "access") };
  }
  const allowed = mode === "read" ? canReadSession(identity, access) : canMutateSession(identity, access);
  if (!allowed) {
    return {
      ok: false,
      response: forbiddenResponse(
        mode === "read" ? "This Session belongs to someone else." : "You cannot act on this Session.",
      ),
    };
  }
  return { ok: true, access };
}
