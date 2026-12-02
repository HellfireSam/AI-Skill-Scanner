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
import { createFixtureProvider, loadFixtureBundle } from "./fixture";
import type { FixtureBundle } from "./fixture";
import { createOpenAiCompatibleProvider } from "./openai-compatible";
import type { Provider, ToolExecutor } from "./types";

export * from "./types";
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

export interface CreateProviderOptions {
  /** Structured logger passed to the live adapter. */
  logger?: Logger;
  /** Tool executor enabling the adapter's tool loop. */
  executeTool?: ToolExecutor;
  /** Overrides `PROVIDER_FIXTURES_DIR` in fixture mode. */
  fixturesDir?: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function defaultFixturesDir(): string {
  return path.join(process.cwd(), "data", "provider-fixtures");
}

/**
 * Selects the provider from environment configuration.
 *
 * `PFE_PROVIDER_MODE=fixture` loads and merges every JSON bundle in
 * `PROVIDER_FIXTURES_DIR`; a missing/empty/unreadable bundle raises
 * `ProviderConfigError` instead of silently falling back to the network. Any
 * other mode (including unset) builds the live OpenAI-compatible adapter from
 * `loadEnv()`/`getLlmConfig()`.
 */
export function createProviderFromConfig(options: CreateProviderOptions = {}): Provider {
  loadEnv();
  const mode = (process.env.PFE_PROVIDER_MODE ?? "").trim().toLowerCase();

  if (mode === "fixture") {
    const dir =
      options.fixturesDir ??
      process.env.PROVIDER_FIXTURES_DIR ??
      defaultFixturesDir();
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

  const llm = getLlmConfig();
  return createOpenAiCompatibleProvider({
    baseUrl: llm.baseUrl,
    apiKey: llm.apiKey,
    model: llm.model,
    timeoutMs: llm.timeoutMs,
    logger: options.logger,
    executeTool: options.executeTool,
  });
}
