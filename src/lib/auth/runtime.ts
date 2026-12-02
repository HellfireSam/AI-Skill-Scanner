/**
 * Auth runtime settings.
 *
 * Reads the same environment contract that the boot validator (`db/config.ts`)
 * enforces, but without touching the database: Auth.js and the session helpers
 * must be importable during `next build`, which runs without runtime secrets or
 * a live Postgres. Production boot validation is what turns a missing
 * `AUTH_SECRET` into a startup failure.
 */

import { DEFAULT_AUTH_URL, DEV_AUTH_SECRET, sessionCookieName } from "../db/config";
import { loadEnv } from "../env";

export interface AuthRuntimeConfig {
  secret: string;
  /** Base URL the app is served from (drives secure cookies). */
  url: string;
  /** Absolute base URL for links handed to a human, e.g. invite links. */
  appBaseUrl: string;
  secureCookies: boolean;
  sessionMaxAgeSeconds: number;
  inviteTtlHours: number;
}

function positiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function loadAuthRuntimeConfig(): AuthRuntimeConfig {
  loadEnv();
  const url = process.env.AUTH_URL?.trim() || DEFAULT_AUTH_URL;
  return {
    secret: process.env.AUTH_SECRET?.trim() || DEV_AUTH_SECRET,
    url,
    appBaseUrl: (process.env.APP_BASE_URL?.trim() || url).replace(/\/+$/, ""),
    secureCookies: url.startsWith("https://"),
    sessionMaxAgeSeconds: positiveInt(process.env.SESSION_MAX_AGE_HOURS, 12) * 60 * 60,
    inviteTtlHours: positiveInt(process.env.INVITE_TTL_HOURS, 72),
  };
}

/** Cookie name/salt used for the JWT session and by tests minting a real cookie. */
export function authSessionCookie(config: AuthRuntimeConfig = loadAuthRuntimeConfig()): {
  name: string;
  secure: boolean;
} {
  return { name: sessionCookieName(config.secureCookies), secure: config.secureCookies };
}
