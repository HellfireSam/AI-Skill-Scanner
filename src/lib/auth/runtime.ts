/**
 * Auth runtime settings.
 *
 * Reads the shared Auth.js settings parser without requiring a database URL:
 * Auth.js and the session helpers must be importable during `next build`, which
 * runs without runtime secrets or a live Postgres. Production boot validation
 * (`loadServerConfig`) is what turns a missing `AUTH_SECRET` or an insecure
 * non-loopback `AUTH_URL` into a startup failure.
 */

import type { AuthSettings } from "../db/config";
import { resolveAuthSettings, sessionCookieName } from "../db/config";
import { loadEnv } from "../env";

export type AuthRuntimeConfig = AuthSettings;

export function loadAuthRuntimeConfig(): AuthRuntimeConfig {
  loadEnv();
  return resolveAuthSettings();
}

/** Cookie name/salt used for the JWT session and by tests minting a real cookie. */
export function authSessionCookie(config: AuthRuntimeConfig = loadAuthRuntimeConfig()): {
  name: string;
  secure: boolean;
} {
  return { name: sessionCookieName(config.secureCookies), secure: config.secureCookies };
}
