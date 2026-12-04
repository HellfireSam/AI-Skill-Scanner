/**
 * Public surface of the provider adapter, plus configuration-driven selection.
 *
 * Live mode uses the OpenAI-compatible adapter against `LLM_BASE_URL` with the
 * configured model (DeepSeek `deepseek-flash` by default). Fixture mode
 * (`PFE_PROVIDER_MODE=fixture`) replays recorded bundles from
 * `PROVIDER_FIXTURES_DIR` (default `data/provider-fixtures`), so the demo and
 * tests need neither a network nor a provider key.
 */

import path from "node:path";
import { getLlmConfig, loadEnv } from "../env";
import type { Logger } from "../logging";
import {
  resolveDefaultModelId,
  resolveModelConnection,
  resolveProviderCatalog,
} from "./catalog";
import type { ModelConnection, ProviderCatalog } from "./catalog";
import { createFixtureProvider, loadFixtureBundle } from "./fixture";
import type { FixtureBundle } from "./fixture";
import { createOpenAiCompatibleProvider } from "./openai-compatible";
import { errorMessage } from "./shared";
import type { Provider, ToolExecutor } from "./types";

export * from "./types";
export * from "./catalog";
export { createFixtureProvider, loadFixtureBundle, recordProvider, requestKey } from "./fixture";
export type { FixtureBundle, RecordedExchange } from "./fixture";
export { createOpenAiCompatibleProvider } from "./openai-compatible";
export type { FetchLike, OpenAiCompatibleOptions } from "./openai-compatible";

/** Raised when fixture mode is selected but no usable fixture bundle exists. */
export class ProviderConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderConfigError";
  }
}

/** Everything the adapter needs from a resolved Provider/Model connection. */
export interface ProviderConnectionOptions {
  logger?: Logger;
  executeTool?: ToolExecutor;
  env?: NodeJS.ProcessEnv;
}

/**
 * Builds the one OpenAI-compatible adapter for an already-resolved connection.
 * Callers that already resolved a Model (the Agent harness) use this rather than
 * resolving the catalog twice; the factory below is the resolve-then-build form.
 */
export function createProviderFromConnection(
  connection: ModelConnection,
  options: ProviderConnectionOptions = {},
): Provider {
  const env = options.env ?? process.env;
  const llm = getLlmConfig();
  return createOpenAiCompatibleProvider({
    baseUrl: connection.baseUrl,
    apiKey: connection.apiKey,
    model: connection.providerModelId,
    extraHeaders: connection.extraHeaders,
    reasoningEffort: (env.LLM_REASONING_EFFORT ?? llm.reasoningEffort).trim(),
    timeoutMs: llm.timeoutMs,
    logger: options.logger,
    executeTool: options.executeTool,
  });
}

export interface CreateProviderOptions {
  /** Structured logger passed to the live adapter. */
  logger?: Logger;
  /** Tool executor enabling the adapter's tool loop. */
  executeTool?: ToolExecutor;
  /** Overrides `PROVIDER_FIXTURES_DIR` in fixture mode. */
  fixturesDir?: string;
  /**
   * Catalog Model id to resolve in live mode. Defaults to the deployment default
   * (`LLM_MODEL`). Fixture mode replays by request key, so it ignores this.
   */
  modelId?: string;
  /** Injected catalog for contract tests; defaults to the deployment catalog. */
  catalog?: ProviderCatalog;
  /** Injected environment for contract tests; defaults to `process.env`. */
  env?: NodeJS.ProcessEnv;
}

function defaultFixturesDir(): string {
  return path.join(process.cwd(), "data", "provider-fixtures");
}

/** Validates `PFE_PROVIDER_MODE` and resolves the effective mode. */
function resolveProviderMode(): "live" | "fixture" {
  const rawMode = (process.env.PFE_PROVIDER_MODE ?? "").trim().toLowerCase();
  if (rawMode !== "" && rawMode !== "live" && rawMode !== "fixture") {
    throw new ProviderConfigError(
      `PFE_PROVIDER_MODE must be "live" or "fixture" (got "${process.env.PFE_PROVIDER_MODE ?? ""}"). ` +
        "Refusing to fall back to live network calls from a mistyped mode.",
    );
  }
  return rawMode === "fixture" ? "fixture" : "live";
}

/** True when the deployment replays recorded provider fixtures (validated loudly). */
export function isFixtureProviderMode(): boolean {
  return resolveProviderMode() === "fixture";
}

/** Loads and merges the recorded bundle; a missing/empty one is a hard error. */
function createProviderFromFixtureConfig(options: CreateProviderOptions): Provider {
  const dir = options.fixturesDir ?? process.env.PROVIDER_FIXTURES_DIR ?? defaultFixturesDir();
  let bundle: FixtureBundle;
  try {
    bundle = loadFixtureBundle(dir);
  } catch (error) {
    throw new ProviderConfigError(
      `Fixture mode requires a readable provider fixture directory: ${errorMessage(error)}`,
    );
  }
  if (bundle.exchanges.length === 0) {
    throw new ProviderConfigError(
      `Fixture mode found no recorded exchanges in "${dir}". Record a bundle with recordProvider first.`,
    );
  }
  return createFixtureProvider(bundle);
}

/** The provider plus the wire model id a request should carry for that Model. */
export interface ResolvedProvider {
  provider: Provider;
  /**
   * The wire model id to send. Fixture mode keys requests by the stored catalog
   * id (the recordings were made against the harness id), while live mode sends
   * the Provider's own model id.
   */
  providerModelId: string;
}

/**
 * Selects the provider from environment configuration and resolves the Model.
 *
 * `PFE_PROVIDER_MODE=fixture` loads and merges every JSON bundle in
 * `PROVIDER_FIXTURES_DIR`; a missing/empty/unreadable bundle raises
 * `ProviderConfigError` instead of silently falling back to the network. Live
 * mode resolves the catalog Model to its Provider connection through the single
 * `resolveModelConnection` function.
 */
export function createProviderForModel(
  modelId: string,
  options: CreateProviderOptions = {},
): ResolvedProvider {
  loadEnv();
  if (resolveProviderMode() === "fixture") {
    return { provider: createProviderFromFixtureConfig(options), providerModelId: modelId };
  }
  const env = options.env ?? process.env;
  const catalog = options.catalog ?? resolveProviderCatalog(env);
  // The one resolve-then-build path: the Agent, judge and fixture paths all end
  // here, so they can never disagree about which Provider serves a Model. An
  // unknown Model throws the catalog's clear error rather than sending an
  // unknown string to a Provider and failing the Session later.
  const connection = resolveModelConnection(catalog, modelId, env);
  return {
    provider: createProviderFromConnection(connection, {
      logger: options.logger,
      executeTool: options.executeTool,
      env,
    }),
    providerModelId: connection.providerModelId,
  };
}

/** Builds the provider for the requested (or deployment default) Model. */
export function createProviderFromConfig(options: CreateProviderOptions = {}): Provider {
  loadEnv();
  const env = options.env ?? process.env;
  return createProviderForModel(
    options.modelId ??
      resolveDefaultModelId(options.catalog ?? resolveProviderCatalog(env), env),
    options,
  ).provider;
}
