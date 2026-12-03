/**
 * CSRF defence for state-changing requests (G4, ticket #25).
 *
 * Auth.js issues an HttpOnly, SameSite=Lax session cookie, so a cross-site
 * `<form>` POST would normally suppress the cookie. Defence in depth still
 * requires an explicit origin check on every mutating route, because SameSite
 * behaviour differs across browsers and must not be the only control.
 *
 * The check is the standard "verify Origin with standard headers" pattern:
 *
 *   - `Sec-Fetch-Site` (a forbidden header a page cannot forge) must be
 *     `same-origin` or `none` when present; `cross-site`/`same-site` is refused;
 *   - otherwise `Origin` must equal the origin of the host the browser addressed
 *     (from the request URL / `Host` header), or one of the configured application
 *     origins (`AUTH_URL` / `APP_BASE_URL`) when a proxy rewrites Host; a request
 *     with no `Origin` is refused rather than trusted.
 *
 * Non-browser clients (curl, integration scripts, tests) must therefore send
 * `Origin: <public origin>` on POST/PUT/PATCH/DELETE. Every refusal is a machine-
 * readable `403 CSRF_FAILED` with a human-readable message.
 */

import { NextResponse } from "next/server";
import { resolveAuthSettings } from "../db/config";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export interface CsrfFailure {
  code: "CSRF_FAILED";
  message: string;
}

/** True for the HTTP methods that must never be reachable cross-site. */
export function isStateChanging(method: string): boolean {
  return !SAFE_METHODS.has(method.toUpperCase());
}

/**
 * The browser origins allowed to issue state-changing requests. Both the Auth.js
 * URL and the public app base URL count, because a deployment may serve the app
 * on a different hostname than the one written into links.
 */
export function allowedOrigins(): Set<string> {
  const settings = resolveAuthSettings();
  const origins = new Set<string>();
  for (const value of [settings.url, settings.appBaseUrl]) {
    try {
      origins.add(new URL(value).origin);
    } catch {
      // resolveAuthSettings validates these as http(s) URLs; ignore defensively.
    }
  }
  return origins;
}

/**
 * The origin of the host the browser actually addressed (from the request URL /
 * Host header). A cross-site page cannot forge it — the browser sends the target
 * host — so an Origin matching it is same-origin by definition. This keeps the
 * check correct behind proxies that preserve Host and on `localhost` as well as
 * the configured `AUTH_URL`.
 */
function requestOrigin(request: Request): string | null {
  try {
    return new URL(request.url).origin;
  } catch {
    return null;
  }
}

/** Returns null when the request may mutate, or the refusal to send. */
export function checkCsrf(request: Request): CsrfFailure | null {
  if (!isStateChanging(request.method)) return null;

  // `Sec-Fetch-Site` cannot be set by page script. When a browser sends it, it is
  // the strongest signal and needs no Origin fallback.
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null) {
    if (fetchSite === "same-origin" || fetchSite === "none") return null;
    return { code: "CSRF_FAILED", message: "Cross-site state-changing requests are refused." };
  }

  const origin = request.headers.get("origin");
  if (!origin) {
    return {
      code: "CSRF_FAILED",
      message: "A same-origin Origin header is required for state-changing requests.",
    };
  }
  // Same host the browser addressed: same-origin. The configured AUTH_URL and
  // APP_BASE_URL additionally cover deployments behind a host-rewriting proxy.
  const ownOrigin = requestOrigin(request);
  if (ownOrigin !== null && origin === ownOrigin) return null;
  const allowed = allowedOrigins();
  if (allowed.size === 0) {
    return { code: "CSRF_FAILED", message: "The application origin is not configured." };
  }
  if (allowed.has(origin)) return null;
  return { code: "CSRF_FAILED", message: "The request origin is not this application." };
}

export function csrfErrorResponse(failure: CsrfFailure): NextResponse {
  return NextResponse.json(
    { ok: false, code: failure.code, error: failure.message },
    { status: 403 },
  );
}
