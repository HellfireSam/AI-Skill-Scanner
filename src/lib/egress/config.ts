/**
 * Governed egress deployment configuration (ADR-0037, ticket #50).
 *
 * Every limit the port enforces is deployment configuration, resolved once and
 * validated like the extraction limits. `NETWORK_EGRESS_ENABLED` defaults **off**
 * and the search credential is never read here: the config records only the
 * credential's variable name and whether it is present, so a secret cannot leak
 * through a log line or the Platform record.
 */

import { loadEnv } from "../env";
import { flagEnabled } from "../operator-console";
import type { EgressMode } from "./types";

/** The credential environment variable each built-in search provider needs. */
export const SEARCH_CREDENTIAL_ENV: Record<string, string> = {
  brave: "BRAVE_SEARCH_API_KEY",
};

export const DEFAULT_EGRESS_SEARCH_ENDPOINT = "https://api.search.brave.com/res/v1/web/search";
export const DEFAULT_EGRESS_SEARCH_MAX_RESULTS = 5;
export const DEFAULT_EGRESS_SEARCH_SNIPPET_CHARS = 300;
export const DEFAULT_EGRESS_FETCH_MAX_BYTES = 2 * 1024 * 1024;
export const DEFAULT_EGRESS_FETCH_MAX_CHARS = 60_000;
export const DEFAULT_EGRESS_CONNECT_TIMEOUT_MS = 5_000;
export const DEFAULT_EGRESS_TOTAL_TIMEOUT_MS = 10_000;
export const DEFAULT_EGRESS_MAX_REDIRECTS = 3;
export const DEFAULT_EGRESS_MAX_SEARCHES_PER_TURN = 3;
export const DEFAULT_EGRESS_MAX_FETCHES_PER_TURN = 3;
export const DEFAULT_EGRESS_MAX_CALLS_PER_SESSION = 20;

export class EgressConfigError extends Error {
  readonly issues: string[];
  constructor(message: string, issues: string[] = []) {
    super(message);
    this.name = "EgressConfigError";
    this.issues = issues;
  }
}

export interface EgressConfig {
  /** `NETWORK_EGRESS_ENABLED`; off by default. */
  enabled: boolean;
  /** `live` calls the network, `fixture` replays committed bundles. */
  mode: EgressMode;
  /** Directory holding the committed fixture bundles. */
  fixturesDir: string;
  searchProvider: string;
  searchEndpoint: string;
  /** Name of the environment variable holding the credential (never the value). */
  searchCredentialEnv: string;
  searchCredentialConfigured: boolean;
  /** Per-call price in micro-USD; 0 means unpriced while calls stay counted. */
  priceMicroUsdPerCall: number;
  searchMaxResults: number;
  searchSnippetChars: number;
  /** Maximum response size read before the body is refused. */
  fetchMaxBytes: number;
  /** Maximum characters returned after text reduction. */
  fetchMaxChars: number;
  connectTimeoutMs: number;
  totalTimeoutMs: number;
  maxRedirects: number;
  maxSearchesPerTurn: number;
  maxFetchesPerTurn: number;
  maxCallsPerSession: number;
}

function positiveInteger(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new EgressConfigError(`${name} must be a positive whole number (got "${value}").`, [
      `${name} must be a positive whole number (got "${value}").`,
    ]);
  }
  return parsed;
}

function nonNegativeInteger(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new EgressConfigError(`${name} must be a non-negative whole number (got "${value}").`, [
      `${name} must be a non-negative whole number (got "${value}").`,
    ]);
  }
  return parsed;
}

/**
 * The egress transport mode. An unknown value is a configuration error, never a
 * silent `live`: a typo in what an operator believed was the offline path must not
 * spend network or key budget.
 */
export function resolveEgressMode(env: NodeJS.ProcessEnv = process.env): EgressMode {
  loadEnv();
  const raw = (env.PFE_EGRESS_MODE ?? "").trim().toLowerCase();
  if (raw === "" || raw === "live") return "live";
  if (raw === "fixture") return "fixture";
  throw new EgressConfigError(`PFE_EGRESS_MODE must be "live" or "fixture" (got "${raw}").`, [
    `PFE_EGRESS_MODE must be "live" or "fixture" (got "${raw}").`,
  ]);
}

/** The credential variable name for the configured search provider. */
export function searchCredentialEnvName(env: NodeJS.ProcessEnv = process.env): string {
  loadEnv();
  const provider = (env.EGRESS_SEARCH_PROVIDER ?? "brave").trim().toLowerCase() || "brave";
  return SEARCH_CREDENTIAL_ENV[provider] ?? "the search provider credential";
}

/** True when this deployment has switched governed network egress on. */
export function isNetworkEgressEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  loadEnv();
  return flagEnabled(env.NETWORK_EGRESS_ENABLED);
}

/** True when the configured search provider's credential is present (never its value). */
export function isSearchCredentialConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  loadEnv();
  const provider = (env.EGRESS_SEARCH_PROVIDER ?? "brave").trim().toLowerCase() || "brave";
  const credentialEnv = SEARCH_CREDENTIAL_ENV[provider];
  if (credentialEnv === undefined) return false;
  return (env[credentialEnv] ?? "").trim() !== "";
}

/** The enablement a Session pins at start (ADR-0037 decision 6). */
export interface EgressAvailability {
  enabled: boolean;
  credentialConfigured: boolean;
  provider: string;
  /** False when `EGRESS_SEARCH_PROVIDER` names no adapter this build contains. */
  providerKnown: boolean;
}

export function egressAvailability(env: NodeJS.ProcessEnv = process.env): EgressAvailability {
  loadEnv();
  const provider = (env.EGRESS_SEARCH_PROVIDER ?? "brave").trim().toLowerCase() || "brave";
  return {
    enabled: flagEnabled(env.NETWORK_EGRESS_ENABLED),
    credentialConfigured: isSearchCredentialConfigured(env),
    provider,
    providerKnown: SEARCH_CREDENTIAL_ENV[provider] !== undefined,
  };
}

/** Resolves the deployment's egress limits, validating them like boot config. */
export function resolveEgressConfig(env: NodeJS.ProcessEnv = process.env): EgressConfig {
  loadEnv();
  const provider = (env.EGRESS_SEARCH_PROVIDER ?? "brave").trim().toLowerCase() || "brave";
  const credentialEnv = SEARCH_CREDENTIAL_ENV[provider];
  const mode = resolveEgressMode(env);
  return {
    enabled: flagEnabled(env.NETWORK_EGRESS_ENABLED),
    mode,
    fixturesDir: (env.EGRESS_FIXTURES_DIR ?? "data/egress-fixtures").trim() || "data/egress-fixtures",
    searchProvider: provider,
    searchEndpoint: (env.EGRESS_SEARCH_ENDPOINT ?? DEFAULT_EGRESS_SEARCH_ENDPOINT).trim(),
    searchCredentialEnv: credentialEnv ?? "",
    searchCredentialConfigured: credentialEnv !== undefined && (env[credentialEnv] ?? "").trim() !== "",
    priceMicroUsdPerCall: nonNegativeInteger(
      env.EGRESS_SEARCH_PRICE_MICRO_USD,
      0,
      "EGRESS_SEARCH_PRICE_MICRO_USD",
    ),
    searchMaxResults: positiveInteger(env.EGRESS_SEARCH_MAX_RESULTS, DEFAULT_EGRESS_SEARCH_MAX_RESULTS, "EGRESS_SEARCH_MAX_RESULTS"),
    searchSnippetChars: positiveInteger(
      env.EGRESS_SEARCH_SNIPPET_CHARS,
      DEFAULT_EGRESS_SEARCH_SNIPPET_CHARS,
      "EGRESS_SEARCH_SNIPPET_CHARS",
    ),
    fetchMaxBytes: positiveInteger(env.EGRESS_FETCH_MAX_BYTES, DEFAULT_EGRESS_FETCH_MAX_BYTES, "EGRESS_FETCH_MAX_BYTES"),
    fetchMaxChars: positiveInteger(env.EGRESS_FETCH_MAX_CHARS, DEFAULT_EGRESS_FETCH_MAX_CHARS, "EGRESS_FETCH_MAX_CHARS"),
    connectTimeoutMs: positiveInteger(
      env.EGRESS_CONNECT_TIMEOUT_MS,
      DEFAULT_EGRESS_CONNECT_TIMEOUT_MS,
      "EGRESS_CONNECT_TIMEOUT_MS",
    ),
    totalTimeoutMs: positiveInteger(env.EGRESS_TOTAL_TIMEOUT_MS, DEFAULT_EGRESS_TOTAL_TIMEOUT_MS, "EGRESS_TOTAL_TIMEOUT_MS"),
    maxRedirects: nonNegativeInteger(env.EGRESS_MAX_REDIRECTS, DEFAULT_EGRESS_MAX_REDIRECTS, "EGRESS_MAX_REDIRECTS"),
    maxSearchesPerTurn: positiveInteger(
      env.EGRESS_MAX_SEARCHES_PER_TURN,
      DEFAULT_EGRESS_MAX_SEARCHES_PER_TURN,
      "EGRESS_MAX_SEARCHES_PER_TURN",
    ),
    maxFetchesPerTurn: positiveInteger(
      env.EGRESS_MAX_FETCHES_PER_TURN,
      DEFAULT_EGRESS_MAX_FETCHES_PER_TURN,
      "EGRESS_MAX_FETCHES_PER_TURN",
    ),
    maxCallsPerSession: positiveInteger(
      env.EGRESS_MAX_CALLS_PER_SESSION,
      DEFAULT_EGRESS_MAX_CALLS_PER_SESSION,
      "EGRESS_MAX_CALLS_PER_SESSION",
    ),
  };
}

/**
 * Boot validation (ADR-0037 decision 6): network access is an explicit deployment
 * posture, so a deployment that switches it on must be completely configured or
 * fail to start rather than fail an examinee's research Task later. Fixture mode
 * needs no credential because it makes no live call.
 */
export function validateEgressBootConfig(env: NodeJS.ProcessEnv = process.env): void {
  const availability = egressAvailability(env);
  if (!availability.enabled) return;
  const issues: string[] = [];
  // Resolve every numeric limit too: a malformed cap must fail startup, not the
  // first research Turn that happens to need it.
  try {
    resolveEgressConfig(env);
  } catch (error) {
    if (error instanceof EgressConfigError) issues.push(...error.issues);
    else throw error;
  }
  if (!availability.providerKnown) {
    issues.push(
      `EGRESS_SEARCH_PROVIDER "${availability.provider}" has no adapter in this build (supported: ${Object.keys(
        SEARCH_CREDENTIAL_ENV,
      ).join(", ")}).`,
    );
  }
  const mode = (env.PFE_EGRESS_MODE ?? "").trim().toLowerCase();
  const fixture = mode === "fixture";
  if (!fixture && availability.providerKnown && !availability.credentialConfigured) {
    issues.push(
      `NETWORK_EGRESS_ENABLED is on but ${SEARCH_CREDENTIAL_ENV[availability.provider]} is not configured; set the search credential or switch PFE_EGRESS_MODE=fixture.`,
    );
  }
  if (issues.length > 0) {
    throw new EgressConfigError(`Invalid network egress configuration:\n- ${issues.join("\n- ")}`, issues);
  }
}
