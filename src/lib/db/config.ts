/**
 * Typed server configuration, validated at boot.
 *
 * Boot validation is deliberate: a missing or malformed `DATABASE_URL` must fail
 * loudly at startup instead of surfacing as a confusing 500 on the first request,
 * and must never log a secret value.
 */

import { z } from "zod";
import { loadEnv } from "../env";
import { LOG_LEVELS } from "../logging";

export class ConfigError extends Error {
  readonly issues: string[];
  constructor(message: string, issues: string[] = []) {
    super(message);
    this.name = "ConfigError";
    this.issues = issues;
  }
}

const postgresUrl = z.string().trim().refine((value) => /^postgres(ql)?:\/\//.test(value), {
  message: "DATABASE_URL must be set to a postgres:// or postgresql:// connection string.",
});

const httpUrl = (label: string) =>
  z
    .string()
    .trim()
    .refine((value) => /^https?:\/\/[^\s]+$/.test(value), { message: `${label} must be an http(s) URL.` });

/**
 * Development-only fallback for the Auth.js signing secret. It is deliberately
 * long enough for HS512 and obviously not a production credential; boot refuses
 * to start in production without a real `AUTH_SECRET`.
 */
export const DEV_AUTH_SECRET = "pfe-development-only-auth-secret-do-not-use-in-production";

const serverConfigSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: postgresUrl,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  LOG_LEVEL: z.enum(LOG_LEVELS).default("info"),
  WORKER_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(3101),
  AUTH_SECRET: z.string().trim().min(32, "AUTH_SECRET must be at least 32 characters.").optional(),
  AUTH_URL: httpUrl("AUTH_URL").optional(),
  APP_BASE_URL: httpUrl("APP_BASE_URL").optional(),
  INVITE_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(72),
  SESSION_MAX_AGE_HOURS: z.coerce.number().int().min(1).max(168).default(12),
  JUDGE_RETRY_LIMIT: z.coerce.number().int().min(0).max(10).default(3),
  JUDGE_RETRY_DELAY_SECONDS: z.coerce.number().int().min(1).max(300).default(2),
  JUDGE_TIMEOUT_SECONDS: z.coerce.number().int().min(5).max(900).default(120),
  JUDGE_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(1),
});

export interface ServerConfig {
  nodeEnv: "development" | "test" | "production";
  databaseUrl: string;
  databasePoolMax: number;
  logLevel: "debug" | "info" | "warn" | "error";
  workerHealthPort: number;
  /** Auth.js signing/encryption secret; a development fallback outside production. */
  authSecret: string;
  /** Base URL the app is served from; drives secure cookies and invite links. */
  authUrl: string;
  /** Absolute URL used to build invite links (defaults to `authUrl`). */
  appBaseUrl: string;
  /** True when cookies must carry the `__Secure-` prefix (https deployments). */
  secureCookies: boolean;
  inviteTtlHours: number;
  sessionMaxAgeSeconds: number;
  judgeRetryLimit: number;
  judgeRetryDelaySeconds: number;
  judgeTimeoutSeconds: number;
  judgeConcurrency: number;
}

export const DEFAULT_AUTH_URL = "http://127.0.0.1:3100";

export function loadServerConfig(): ServerConfig {
  loadEnv();
  const parsed = serverConfigSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".") || "config"}: ${issue.message}`);
    throw new ConfigError(`Invalid server configuration:\n- ${issues.join("\n- ")}`, issues);
  }
  const nodeEnv = parsed.data.NODE_ENV;
  // A production deployment must never sign sessions with the checked-in dev key.
  if (nodeEnv === "production" && !parsed.data.AUTH_SECRET) {
    const message = 'AUTH_SECRET must be set in production (generate one with `openssl rand -base64 32`).';
    throw new ConfigError(`Invalid server configuration:\n- ${message}`, [message]);
  }
  const authUrl = parsed.data.AUTH_URL ?? DEFAULT_AUTH_URL;
  const authSecret = parsed.data.AUTH_SECRET ?? DEV_AUTH_SECRET;
  return {
    nodeEnv,
    databaseUrl: parsed.data.DATABASE_URL,
    databasePoolMax: parsed.data.DATABASE_POOL_MAX,
    logLevel: parsed.data.LOG_LEVEL,
    workerHealthPort: parsed.data.WORKER_HEALTH_PORT,
    authSecret,
    authUrl,
    appBaseUrl: parsed.data.APP_BASE_URL ?? authUrl,
    secureCookies: authUrl.startsWith("https://"),
    inviteTtlHours: parsed.data.INVITE_TTL_HOURS,
    sessionMaxAgeSeconds: parsed.data.SESSION_MAX_AGE_HOURS * 60 * 60,
    judgeRetryLimit: parsed.data.JUDGE_RETRY_LIMIT,
    judgeRetryDelaySeconds: parsed.data.JUDGE_RETRY_DELAY_SECONDS,
    judgeTimeoutSeconds: parsed.data.JUDGE_TIMEOUT_SECONDS,
    judgeConcurrency: parsed.data.JUDGE_CONCURRENCY,
  };
}

/**
 * Auth cookie names used by Auth.js with a JWT session strategy. The `salt` for
 * JWT encode/decode is the cookie name, so the app and the tests must agree on
 * this function exactly.
 */
export const AUTH_SESSION_COOKIE = "authjs.session-token";
export const AUTH_SECURE_SESSION_COOKIE = "__Secure-authjs.session-token";

export function sessionCookieName(secureCookies: boolean): string {
  return secureCookies ? AUTH_SECURE_SESSION_COOKIE : AUTH_SESSION_COOKIE;
}

/** The database name from a Postgres connection string; used by safety checks. */
export function databaseNameFromUrl(databaseUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new ConfigError("DATABASE_URL is not a valid URL.");
  }
  const name = parsed.pathname.replace(/^\//, "");
  if (!name) throw new ConfigError("DATABASE_URL must include a database name.");
  return name;
}
