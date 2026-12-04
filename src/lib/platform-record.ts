/**
 * Read-only Platform record (ADR-0027, ticket #27, Phase 1).
 *
 * One place an operator can inspect the deployment's operational settings without
 * shell access: the provider, the approved model list, the judge model and effort,
 * the queue retries and timeouts, the HTTP rate-limit window, the storage backend
 * and the scanner mode.
 *
 * **Secrets never leave the server.** The record reports only whether a secret is
 * configured; no value is ever put in this object, so neither the page nor the API
 * response can leak one. Tests assert the absence of raw secret values.
 */

import { JUDGE_PROTOCOL_VERSION } from "./judge/protocol";
import { getObjectStorageConfig } from "./storage";
import { loadEnv } from "./env";
import { approvedAgentModels, defaultAgentModel, isOperatorConsoleEnabled } from "./operator-console";
import { resolveRateLimitSettings } from "./db/config";
import { maskProviderCatalog, resolveProviderCatalog } from "./provider/catalog";
import type { PlatformCatalog } from "./provider/catalog";

/** A secret's state, never its value. */
export interface SecretStatus {
  name: string;
  purpose: string;
  configured: boolean;
}

export interface PlatformRecord {
  provider: {
    baseUrl: string;
    /** `live` or `fixture`; the offline demo and tests run fixture mode. */
    mode: string;
    defaultAgentModel: string;
    approvedAgentModels: string[];
    judgeModel: string;
    judgeReasoningEffort: string;
    judgeProtocolVersion: number;
  };
  /** The declarative Provider/Model catalog, read-only with credentials masked. */
  catalog: PlatformCatalog;
  queue: {
    retryLimit: number;
    retryDelaySeconds: number;
    timeoutSeconds: number;
  };
  http: {
    rateLimitMutationsPerMinute: number;
    rateLimitWindowSeconds: number;
    csrfOriginVerification: boolean;
  };
  storage: {
    backend: "memory" | "s3";
    bucket: string | null;
    endpointHost: string | null;
    pathStyle: boolean | null;
  };
  scanner: {
    mode: string;
    host: string | null;
    port: number | null;
  };
  console: {
    enabled: boolean;
    /** The deployment flag that must be set for operator powers to exist. */
    flagName: "OPERATOR_CONSOLE_ENABLED";
  };
  secrets: SecretStatus[];
}

function configured(value: string | undefined): boolean {
  return value !== undefined && value.trim().length > 0;
}

function hostOf(url: string): string | null {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

function integerEnv(value: string | undefined, fallback: number): number {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Builds the masked Platform record. Pure over the environment. */
export function buildPlatformRecord(env: NodeJS.ProcessEnv = process.env): PlatformRecord {
  loadEnv();
  let storage: PlatformRecord["storage"];
  try {
    const config = getObjectStorageConfig();
    storage =
      config.mode === "s3" && config.s3
        ? {
            backend: "s3",
            bucket: config.s3.bucket || null,
            endpointHost: hostOf(config.s3.endpoint),
            pathStyle: config.s3.forcePathStyle,
          }
        : { backend: "memory", bucket: null, endpointHost: null, pathStyle: null };
  } catch {
    storage = { backend: "memory", bucket: null, endpointHost: null, pathStyle: null };
  }

  const rateLimit = resolveRateLimitSettings(env);
  const scannerMode = (env.MALWARE_SCANNER ?? "deterministic").trim().toLowerCase();
  const clamavHost = (env.CLAMAV_HOST ?? "").trim();
  const catalog = resolveProviderCatalog(env);

  return {
    provider: {
      baseUrl: (env.LLM_BASE_URL ?? "https://api.deepseek.com").trim(),
      mode: (env.PFE_PROVIDER_MODE ?? "").trim().toLowerCase() === "fixture" ? "fixture" : "live",
      defaultAgentModel: defaultAgentModel(env),
      approvedAgentModels: approvedAgentModels(env),
      // The pilot judges with the same provider configuration as the agent runs.
      judgeModel: (env.LLM_MODEL ?? "deepseek-flash").trim(),
      judgeReasoningEffort: (env.LLM_REASONING_EFFORT ?? "low").trim(),
      judgeProtocolVersion: JUDGE_PROTOCOL_VERSION,
    },
    catalog: maskProviderCatalog(catalog, env),
    queue: {
      retryLimit: integerEnv(env.JUDGE_RETRY_LIMIT, 3),
      retryDelaySeconds: integerEnv(env.JUDGE_RETRY_DELAY_SECONDS, 2),
      timeoutSeconds: integerEnv(env.JUDGE_TIMEOUT_SECONDS, 120),
    },
    http: {
      rateLimitMutationsPerMinute: rateLimit.limit,
      rateLimitWindowSeconds: Math.round(rateLimit.windowMs / 1000),
      csrfOriginVerification: true,
    },
    storage,
    scanner: {
      mode: scannerMode === "clamav" ? "clamav" : "deterministic",
      host: scannerMode === "clamav" && clamavHost ? clamavHost : null,
      port: scannerMode === "clamav" && clamavHost ? integerEnv(env.CLAMAV_PORT, 3310) : null,
    },
    console: {
      enabled: isOperatorConsoleEnabled(env),
      flagName: "OPERATOR_CONSOLE_ENABLED",
    },
    secrets: [
      { name: "LLM_API_KEY", purpose: "Provider credential for agent runs and judging", configured: configured(env.LLM_API_KEY) },
      { name: "AUTH_SECRET", purpose: "Signs and encrypts session cookies", configured: configured(env.AUTH_SECRET) },
      { name: "ARTIFACT_URL_SECRET", purpose: "Signs short-lived Artifact download URLs", configured: configured(env.ARTIFACT_URL_SECRET) },
      { name: "S3_ACCESS_KEY_ID", purpose: "Object-storage access key", configured: configured(env.S3_ACCESS_KEY_ID) },
      { name: "S3_SECRET_ACCESS_KEY", purpose: "Object-storage signing secret", configured: configured(env.S3_SECRET_ACCESS_KEY) },
    ],
  };
}
