/**
 * Route-handler adapters.
 *
 * Route suites invoke the real Next route handlers in-process: the handler
 * functions take a `Request` and return a `Response`. These adapters are the
 * shared way to build that request (the app origin, the JSON body and the signed
 * session cookie); suites on the old pattern still construct `Request` directly.
 */

import type { AuthIdentity } from "../../src/lib/auth/identity";
import { createSessionCookie } from "../../src/lib/auth/session";

/**
 * The origin route handlers see. Auth.js verifies the origin against the same
 * deployment URL the app uses, so a route-level suite must send it too.
 */
export const TEST_BASE_URL = process.env.APP_BASE_URL?.trim() || "http://127.0.0.1:3100";

export interface RequestOptions {
  /** HTTP method; defaults to POST when a JSON body is present, otherwise GET. */
  method?: string;
  /** Raw form/multipart/string body; pass a `BodyInit`. */
  body?: BodyInit;
  /** JSON body, serialised with `content-type: application/json`. */
  json?: unknown;
  /** Session cookie header value (see {@link sessionCookie}). */
  cookie?: string | null;
  /** Extra headers merged over the defaults. */
  headers?: Record<string, string>;
  /** Override the origin (defaults to {@link TEST_BASE_URL}). */
  baseUrl?: string;
}

/**
 * Builds an in-process `Request` for a route-handler call.
 *
 * `path` may be relative to the test origin (`/api/sessions`) or absolute.
 */
export function request(path: string, options: RequestOptions = {}): Request {
  const origin = options.baseUrl ?? TEST_BASE_URL;
  const headers: Record<string, string> = { origin, ...options.headers };
  let body: BodyInit | undefined;
  if (options.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.json);
  } else if (options.body !== undefined) {
    body = options.body;
  }
  if (options.cookie) headers.cookie = options.cookie;
  const method = options.method ?? (body === undefined ? "GET" : "POST");
  const url = path.startsWith("http://") || path.startsWith("https://") ? path : new URL(path, origin).toString();
  return new Request(url, {
    method,
    ...(body === undefined ? {} : { body }),
    headers,
  });
}

/** Mints the signed session cookie header for an authenticated identity. */
export async function sessionCookie(identity: AuthIdentity): Promise<string> {
  return (await createSessionCookie(identity)).header;
}

/** Reads a JSON response body, falling back to `{}` for empty/error bodies. */
export async function jsonBody<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}
