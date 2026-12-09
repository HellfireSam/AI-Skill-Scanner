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
import { findCatalogModel, ProviderCatalogError, resolveProviderCatalog } from "../provider/catalog";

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

export const DEFAULT_AUTH_URL = "http://127.0.0.1:3100";

/**
 * Auth.js settings shared by boot validation and `src/lib/auth/runtime.ts`.
 *
 * This sub-schema is parsed in two places on purpose: `loadServerConfig` validates
 * it at boot (and requires the secret in production), while the auth runtime reads
 * it without needing a database URL, because Next.js may import the Auth.js
 * configuration during `next build`, which runs without runtime secrets.
 */
const authEnvShape = {
  AUTH_SECRET: z.string().trim().min(32, "AUTH_SECRET must be at least 32 characters.").optional(),
  AUTH_URL: httpUrl("AUTH_URL").optional(),
  APP_BASE_URL: httpUrl("APP_BASE_URL").optional(),
  INVITE_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(72),
  SESSION_MAX_AGE_HOURS: z.coerce.number().int().min(1).max(168).default(12),
};

const authSettingsSchema = z.object(authEnvShape);

/**
 * G4 request-hardening settings, parsed once and shared by boot validation and
 * the request-time limiter (`src/lib/rate-limit.ts`), so the runtime can never
 * silently disagree with what boot validated.
 */
const rateLimitEnvShape = {
  RATE_LIMIT_MUTATIONS_PER_MINUTE: z.coerce.number().int().min(1).max(10_000).default(60),
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(1).max(3_600).default(60),
};

const rateLimitSettingsSchema = z.object(rateLimitEnvShape);

const serverConfigSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: postgresUrl,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  LOG_LEVEL: z.enum(LOG_LEVELS).default("info"),
  WORKER_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(3101),
  ...authEnvShape,
  JUDGE_RETRY_LIMIT: z.coerce.number().int().min(0).max(10).default(3),
  JUDGE_RETRY_DELAY_SECONDS: z.coerce.number().int().min(1).max(300).default(2),
  /**
   * The hard bound for one queued judging job. A Conversation v4 judge may make a
   * large-allowance retry and spend up to two feedback repair rounds; a call can
   * take a minute on a 17-18 field instrument, so this is the outer bound on the
   * whole job (ADR-0053). It also bounds the Python subprocess and the sweep.
   */
  JUDGE_TIMEOUT_SECONDS: z.coerce.number().int().min(5).max(900).default(300),
  /**
   * The dedicated judge Model for Conversation protocol v4 (ADR-0036, #57). When
   * set it must be declared in the Provider/Model catalog; unset keeps the
   * harness Model for judging (v2 and v4 alike).
   */
  JUDGE_MODEL: z.string().trim().optional(),
  ...rateLimitEnvShape,
});

type ParsedAuthEnv = z.infer<typeof authSettingsSchema>;

export interface AuthSettings {
  /** Auth.js signing/encryption secret; a development fallback outside production. */
  secret: string;
  /** Base URL the app is served from (drives secure cookies). */
  url: string;
  /** Absolute base URL for links handed to a human, e.g. invite links. */
  appBaseUrl: string;
  secureCookies: boolean;
  sessionMaxAgeSeconds: number;
  inviteTtlHours: number;
}

function authSettingsFrom(data: ParsedAuthEnv): AuthSettings {
  const url = data.AUTH_URL ?? DEFAULT_AUTH_URL;
  return {
    secret: data.AUTH_SECRET ?? DEV_AUTH_SECRET,
    url,
    appBaseUrl: data.APP_BASE_URL ?? url,
    secureCookies: url.startsWith("https://"),
    sessionMaxAgeSeconds: data.SESSION_MAX_AGE_HOURS * 60 * 60,
    inviteTtlHours: data.INVITE_TTL_HOURS,
  };
}

/**
 * Parses the Auth.js environment without a database URL or runtime secrets.
 * Invalid values still fail loudly (they would make cookies or invite links
 * unusable); the production-secret requirement is enforced by boot validation.
 */
export function resolveAuthSettings(env: NodeJS.ProcessEnv = process.env): AuthSettings {
  const parsed = authSettingsSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".") || "config"}: ${issue.message}`);
    throw new ConfigError(`Invalid auth configuration:\n- ${issues.join("\n- ")}`, issues);
  }
  return authSettingsFrom(parsed.data);
}

export interface RateLimitSettings {
  /** Maximum state-changing requests allowed inside the window. */
  limit: number;
  /** Sliding-window length in milliseconds. */
  windowMs: number;
}

/**
 * Resolves the rate-limit window without requiring the full server config, so a
 * route handler can call it per request and tests can override the environment.
 * Boot validation (`loadServerConfig`) parses the same shared schema.
 */
export function resolveRateLimitSettings(env: NodeJS.ProcessEnv = process.env): RateLimitSettings {
  const parsed = rateLimitSettingsSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".") || "config"}: ${issue.message}`);
    throw new ConfigError(`Invalid rate-limit configuration:\n- ${issues.join("\n- ")}`, issues);
  }
  return {
    limit: parsed.data.RATE_LIMIT_MUTATIONS_PER_MINUTE,
    windowMs: parsed.data.RATE_LIMIT_WINDOW_SECONDS * 1000,
  };
}

export interface ServerConfig extends AuthSettings {
  nodeEnv: "development" | "test" | "production";
  databaseUrl: string;
  databasePoolMax: number;
  logLevel: "debug" | "info" | "warn" | "error";
  workerHealthPort: number;
  judgeRetryLimit: number;
  judgeRetryDelaySeconds: number;
  judgeTimeoutSeconds: number;
  /** Dedicated Conversation judge Model when configured, else null (harness fallback). */
  judgeModelId: string | null;
  /** Per-user limit on state-changing requests inside the window. */
  rateLimitMutationsPerMinute: number;
  rateLimitWindowSeconds: number;
}

export function loadServerConfig(): ServerConfig {
  loadEnv();
  const parsed = serverConfigSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".") || "config"}: ${issue.message}`);
    throw new ConfigError(`Invalid server configuration:\n- ${issues.join("\n- ")}`, issues);
  }
  // The Provider/Model catalog is part of the typed boot configuration: a
  // malformed catalog, an unknown Provider reference or an approved/default Model
  // missing from it must fail startup, not the first Session (ADR-0030).
  try {
    resolveProviderCatalog();
  } catch (error) {
    if (error instanceof ProviderCatalogError) {
      const catalogIssues = error.issues.length > 0 ? error.issues : [error.message];
      throw new ConfigError(`Invalid Provider/Model catalog configuration:\n- ${catalogIssues.join("\n- ")}`, catalogIssues);
    }
    throw error;
  }
  const nodeEnv = parsed.data.NODE_ENV;
  // The dedicated Conversation judge Model (ADR-0036, #57) is deployment
  // configuration, so an unknown id must fail boot rather than the first scored
  // Conversation Attempt.
  const judgeModelId = parsed.data.JUDGE_MODEL ?? null;
  if (judgeModelId !== null) {
    const catalog = resolveProviderCatalog();
    if (findCatalogModel(catalog, judgeModelId) === null) {
      const message = `JUDGE_MODEL "${judgeModelId}" is not declared in the Provider/Model catalog (${catalog.models
        .map((model) => model.id)
        .join(", ")}).`;
      throw new ConfigError(`Invalid server configuration:\n- ${message}`, [message]);
    }
  }
  // A production deployment must never sign sessions with the checked-in dev key.
  if (nodeEnv === "production" && !parsed.data.AUTH_SECRET) {
    const message = 'AUTH_SECRET must be set in production (generate one with `openssl rand -base64 32`).';
    throw new ConfigError(`Invalid server configuration:\n- ${message}`, [message]);
  }
  if (nodeEnv === "production" && !parsed.data.AUTH_URL) {
    const message = "AUTH_URL must be set in production so session cookies and invite links are correct.";
    throw new ConfigError(`Invalid server configuration:\n- ${message}`, [message]);
  }
  const auth = authSettingsFrom(parsed.data);
  // Session cookies are `Secure` on an https AUTH_URL. A production deployment
  // outside localhost must not serve an insecure login cookie; loopback is
  // allowed for the local compose demo (browsers treat it as trustworthy).
  if (nodeEnv === "production" && !auth.secureCookies) {
    const hostname = new URL(auth.url).hostname;
    const loopback = hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
    if (!loopback) {
      const message = "AUTH_URL must be https in production (outside localhost) so session cookies are Secure.";
      throw new ConfigError(`Invalid server configuration:\n- ${message}`, [message]);
    }
  }
  return {
    ...auth,
    nodeEnv,
    databaseUrl: parsed.data.DATABASE_URL,
    databasePoolMax: parsed.data.DATABASE_POOL_MAX,
    logLevel: parsed.data.LOG_LEVEL,
    workerHealthPort: parsed.data.WORKER_HEALTH_PORT,
    judgeRetryLimit: parsed.data.JUDGE_RETRY_LIMIT,
    judgeRetryDelaySeconds: parsed.data.JUDGE_RETRY_DELAY_SECONDS,
    judgeTimeoutSeconds: parsed.data.JUDGE_TIMEOUT_SECONDS,
    judgeModelId,
    rateLimitMutationsPerMinute: parsed.data.RATE_LIMIT_MUTATIONS_PER_MINUTE,
    rateLimitWindowSeconds: parsed.data.RATE_LIMIT_WINDOW_SECONDS,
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
