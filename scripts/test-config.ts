/**
 * Deterministic tests for boot configuration validation. No database, no
 * network: these run before the Postgres-dependent suite.
 *
 * Run with: npm run test:config
 */

import { ConfigError, databaseNameFromUrl, loadServerConfig } from "../src/lib/db/config";
import {
  ProviderCatalogError,
  capabilityCompatibilityError,
  defaultProviderCatalog,
  findCatalogModel,
  maskProviderCatalog,
  parseProviderCatalog,
  resolveApprovedAgentModels,
  resolveModelConnection,
  resolveProviderCatalog,
  resetProviderCatalogCache,
} from "../src/lib/provider/catalog";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

function withEnv(vars: Record<string, string | undefined>, run: () => void): void {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    // The catalog memoises on its shaping env vars; a test's env churn must not
    // leak a cached catalog into the next case.
    resetProviderCatalogCache();
  }
}

function configError(run: () => void): ConfigError | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof ConfigError ? error : null;
  }
}

console.log("loadServerConfig");
withEnv({ DATABASE_URL: "postgres://pfe:secret@127.0.0.1:5432/pfe_dev", NODE_ENV: "test", DATABASE_POOL_MAX: "5" }, () => {
  const config = loadServerConfig();
  assert(config.databaseUrl === "postgres://pfe:secret@127.0.0.1:5432/pfe_dev", "accepts a postgres:// URL");
  assert(config.nodeEnv === "test", "reads NODE_ENV");
  assert(config.databasePoolMax === 5, "parses DATABASE_POOL_MAX");
  assert(config.logLevel === "info", "defaults LOG_LEVEL to info");
  assert(config.workerHealthPort === 3101, "defaults WORKER_HEALTH_PORT to 3101");
  assert(config.rateLimitMutationsPerMinute === 60, "defaults RATE_LIMIT_MUTATIONS_PER_MINUTE to 60");
  assert(config.rateLimitWindowSeconds === 60, "defaults RATE_LIMIT_WINDOW_SECONDS to 60");
});

withEnv(
  {
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
    LOG_LEVEL: "debug",
    WORKER_HEALTH_PORT: "4100",
    RATE_LIMIT_MUTATIONS_PER_MINUTE: "240",
    RATE_LIMIT_WINDOW_SECONDS: "30",
  },
  () => {
    const config = loadServerConfig();
    assert(config.logLevel === "debug", "reads LOG_LEVEL");
    assert(config.workerHealthPort === 4100, "reads WORKER_HEALTH_PORT");
    assert(config.rateLimitMutationsPerMinute === 240, "reads RATE_LIMIT_MUTATIONS_PER_MINUTE");
    assert(config.rateLimitWindowSeconds === 30, "reads RATE_LIMIT_WINDOW_SECONDS");
  },
);

withEnv({ DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev", LOG_LEVEL: "verbose" }, () => {
  assert(configError(loadServerConfig) !== null, "rejects an unknown LOG_LEVEL");
});

withEnv({ DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev", RATE_LIMIT_MUTATIONS_PER_MINUTE: "0" }, () => {
  assert(configError(loadServerConfig) !== null, "rejects a zero rate-limit budget");
});
withEnv({ DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev", WORKER_HEALTH_PORT: "70000" }, () => {
  assert(configError(loadServerConfig) !== null, "rejects WORKER_HEALTH_PORT outside the TCP range");
});

withEnv({ DATABASE_URL: "postgresql://pfe:pfe@localhost:5432/pfe", NODE_ENV: undefined, DATABASE_POOL_MAX: undefined }, () => {
  const config = loadServerConfig();
  assert(config.databaseUrl.startsWith("postgresql://"), "accepts a postgresql:// URL");
  assert(config.nodeEnv === "development", "defaults NODE_ENV to development");
  assert(config.databasePoolMax === 10, "defaults DATABASE_POOL_MAX to 10");
});

withEnv({ DATABASE_URL: undefined }, () => {
  const error = configError(loadServerConfig);
  assert(error !== null, "rejects a missing DATABASE_URL");
  assert(
    error?.issues.some((issue) => issue.includes("DATABASE_URL")) ?? false,
    "reports DATABASE_URL in the issue list",
  );
});

withEnv({ DATABASE_URL: "sqlite:///tmp/pfe.db" }, () => {
  const error = configError(loadServerConfig);
  assert(error !== null, "rejects a non-Postgres DATABASE_URL");
});

withEnv({ DATABASE_URL: "postgres://pfe:secret@127.0.0.1:5432/pfe_dev", NODE_ENV: "staging" }, () => {
  const error = configError(loadServerConfig);
  assert(error !== null, "rejects an unknown NODE_ENV");
});

withEnv({ DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe", DATABASE_POOL_MAX: "0" }, () => {
  assert(configError(loadServerConfig) !== null, "rejects a pool size of zero");
});
withEnv({ DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe", DATABASE_POOL_MAX: "101" }, () => {
  assert(configError(loadServerConfig) !== null, "rejects a pool size above 100");
});
withEnv({ DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe", DATABASE_POOL_MAX: "lots" }, () => {
  assert(configError(loadServerConfig) !== null, "rejects a non-numeric pool size");
});

console.log("configuration errors");
withEnv({ DATABASE_URL: "postgres://pfe:secret@127.0.0.1:5432/pfe_dev", DATABASE_POOL_MAX: "nope" }, () => {
  const error = configError(loadServerConfig);
  const text = `${error?.message ?? ""} ${(error?.issues ?? []).join(" ")}`;
  assert(!text.includes("secret"), "never echoes the database password in an error");
});

console.log("databaseNameFromUrl");
assert(databaseNameFromUrl("postgres://user:pass@host:5432/pfe_dev") === "pfe_dev", "extracts the database name");
assert(databaseNameFromUrl("postgres://user:pass@host:5432/pfe_test?sslmode=require") === "pfe_test", "ignores query parameters");
withEnv({}, () => {
  let threw = false;
  try {
    databaseNameFromUrl("postgres://user:pass@host:5432/");
  } catch {
    threw = true;
  }
  assert(threw, "rejects a URL without a database name");
});

console.log("Provider/Model catalog");
const defaults = defaultProviderCatalog();
const defaultFlash = findCatalogModel(defaults, "deepseek-flash");
const defaultChat = findCatalogModel(defaults, "deepseek-chat");
assert(
  defaults.providers.length === 1 && defaults.providers[0].id === "deepseek" && defaults.providers[0].kind === "openai-compatible",
  "the default catalog declares one OpenAI-compatible Provider",
);
assert(
  defaultFlash?.capabilities.vision === true &&
    defaultFlash.capabilities.tools === true &&
    defaultFlash.capabilities.reasoning === true,
  "deepseek-flash is declared vision-, tools- and reasoning-capable",
);
assert(
  (defaultFlash?.pricing.inputPerToken ?? 0) > 0 && (defaultFlash?.pricing.outputPerToken ?? 0) > 0,
  "deepseek-flash carries per-token pricing",
);
assert(defaultChat?.capabilities.vision === false, "deepseek-chat is declared text-only (no vision)");

withEnv(
  {
    LLM_BASE_URL: "https://proxy.example.com/v1",
    LLM_API_KEY: "sk-catalog-resolution-test",
    LLM_MODEL: "deepseek-flash",
    APPROVED_AGENT_MODELS: "deepseek-flash,deepseek-chat",
  },
  () => {
    const catalog = resolveProviderCatalog();
    const connection = resolveModelConnection(catalog, "deepseek-flash");
    assert(connection.baseUrl === "https://proxy.example.com/v1", "resolves a Model to the configured Provider base URL");
    assert(connection.apiKey === "sk-catalog-resolution-test", "resolves the Provider credential by apiKeyEnv");
    assert(connection.providerModelId === "deepseek-flash", "resolves the wire model id");
    const approved = resolveApprovedAgentModels(catalog);
    assert(
      approved.includes("deepseek-flash") && approved.includes("deepseek-chat"),
      "the approved list is derived from the declared allowlist",
    );
  },
);

const openRouterOverlay = {
  providers: [
    {
      id: "openrouter",
      kind: "openai-compatible",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKeyEnv: "OPENROUTER_API_KEY",
      extraHeaders: { "HTTP-Referer": "https://pilot.example.com", "X-Title": "AI Skill Scanner" },
    },
  ],
  models: [
    {
      id: "openrouter/deepseek-v3",
      providerId: "openrouter",
      providerModelId: "deepseek/deepseek-chat-v3",
      capabilities: { vision: false, tools: true, reasoning: true },
      contextWindow: 64000,
      pricing: { currency: "USD", inputPerToken: 0.0000005, outputPerToken: 0.0000015 },
    },
  ],
};
withEnv(
  {
    LLM_MODEL: "deepseek-flash",
    APPROVED_AGENT_MODELS: "deepseek-flash,openrouter/deepseek-v3",
    PROVIDER_CATALOG_JSON: JSON.stringify(openRouterOverlay),
    OPENROUTER_API_KEY: "sk-or-catalog-test",
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
  },
  () => {
    const catalog = resolveProviderCatalog();
    assert(
      catalog.providers.length === 2 && catalog.models.length === 3,
      "PROVIDER_CATALOG_JSON adds a second Provider and its Model by configuration alone",
    );
    const connection = resolveModelConnection(catalog, "openrouter/deepseek-v3");
    assert(connection.provider.id === "openrouter", "the added Model resolves to the added Provider");
    assert(connection.providerModelId === "deepseek/deepseek-chat-v3", "the wire model id is the Provider's id");
    assert(connection.apiKey === "sk-or-catalog-test", "a second Provider resolves its own credential");
    assert(
      connection.extraHeaders["HTTP-Referer"] === "https://pilot.example.com",
      "Provider attribution headers resolve with the connection",
    );
    const masked = maskProviderCatalog(catalog);
    const serialized = JSON.stringify(masked);
    assert(!serialized.includes("sk-or-catalog-test"), "the masked catalog never contains a credential value");
    assert(
      masked.providers.some((provider) => provider.id === "openrouter" && provider.credentialConfigured === true),
      "the masked catalog reports the second credential as configured",
    );
    assert(
      masked.providers.some((provider) => provider.id === "openrouter" && provider.extraHeaderNames.includes("HTTP-Referer")),
      "the masked catalog lists header names only",
    );
    const config = loadServerConfig();
    assert(typeof config.databaseUrl === "string", "boot accepts a catalog that adds an OpenRouter-compatible Provider");
  },
);

function catalogError(run: () => void): ProviderCatalogError | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof ProviderCatalogError ? error : null;
  }
}

withEnv(
  {
    LLM_MODEL: "deepseek-flash",
    APPROVED_AGENT_MODELS: "deepseek-flash",
    PROVIDER_CATALOG_JSON: JSON.stringify({ models: [{ id: "deepseek-flash", pricing: { inputPerToken: 0.000001 } }] }),
  },
  () => {
    const catalog = resolveProviderCatalog();
    const flash = findCatalogModel(catalog, "deepseek-flash");
    assert(flash?.pricing.inputPerToken === 0.000001, "a models-only overlay can override one nested price");
    assert(
      flash?.pricing.outputPerToken === defaultFlash?.pricing.outputPerToken,
      "an overlay merges over the declared Model instead of replacing it entirely",
    );
    assert(catalog.providers.length === 1, "a models-only overlay keeps the declared Providers");
  },
);
withEnv(
  {
    LLM_MODEL: "deepseek-flash",
    APPROVED_AGENT_MODELS: "deepseek-flash",
    PROVIDER_CATALOG_JSON: JSON.stringify({
      providers: [{ id: "deepseek", extraHeaders: { "X-Title": "AI Skill Scanner" } }],
    }),
  },
  () => {
    const catalog = resolveProviderCatalog();
    const connection = resolveModelConnection(catalog, "deepseek-flash");
    assert(
      connection.extraHeaders["X-Title"] === "AI Skill Scanner",
      "a providers-only overlay can add attribution headers to the declared Provider",
    );
    assert(connection.baseUrl.length > 0, "the declared Provider's inherited fields survive a partial overlay");
  },
);
withEnv(
  {
    LLM_MODEL: "deepseek-flash",
    APPROVED_AGENT_MODELS: "deepseek-flash",
    PROVIDER_CATALOG_JSON: JSON.stringify({ providers: [], models: [] }),
  },
  () => {
    assert(catalogError(() => resolveProviderCatalog()) !== null, "an empty overlay is rejected instead of doing nothing");
  },
);
withEnv({ PROVIDER_CATALOG_JSON: "{" }, () => {
  assert(catalogError(() => resolveProviderCatalog()) !== null, "rejects an invalid PROVIDER_CATALOG_JSON document");
});
withEnv(
  {
    PROVIDER_CATALOG_JSON: JSON.stringify({
      providers: [{ id: "openai-compatible", kind: "openai-compatible", baseUrl: "https://example.com", apiKeyEnv: "EXAMPLE_KEY" }],
      models: [
        {
          id: "orphan",
          providerId: "missing-provider",
          providerModelId: "orphan",
          capabilities: { vision: false, tools: false, reasoning: false },
          contextWindow: 1000,
          pricing: { currency: "USD", inputPerToken: 0, outputPerToken: 0 },
        },
      ],
    }),
  },
  () => {
    const error = catalogError(() => resolveProviderCatalog());
    assert(error !== null, "rejects a Model that names an undeclared Provider");
    assert(error?.issues.some((issue) => issue.includes("missing-provider")) ?? false, "the issue names the unknown Provider");
  },
);
withEnv(
  {
    PROVIDER_CATALOG_JSON: JSON.stringify({
      providers: [{ id: "dupe", kind: "openai-compatible", baseUrl: "https://example.com", apiKeyEnv: "EXAMPLE_KEY" }],
      models: [
        {
          id: "same-id",
          providerId: "dupe",
          providerModelId: "a",
          capabilities: { vision: false, tools: false, reasoning: false },
          contextWindow: 1000,
          pricing: { currency: "USD", inputPerToken: 0, outputPerToken: 0 },
        },
        {
          id: "same-id",
          providerId: "dupe",
          providerModelId: "b",
          capabilities: { vision: false, tools: false, reasoning: false },
          contextWindow: 1000,
          pricing: { currency: "USD", inputPerToken: 0, outputPerToken: 0 },
        },
      ],
    }),
  },
  () => {
    assert(catalogError(() => resolveProviderCatalog()) !== null, "rejects a duplicate catalog Model id");
  },
);
withEnv(
  {
    PROVIDER_CATALOG_JSON: JSON.stringify({
      providers: [{ id: "bad-pricing", kind: "openai-compatible", baseUrl: "https://example.com", apiKeyEnv: "EXAMPLE_KEY" }],
      models: [
        {
          id: "bad-price",
          providerId: "bad-pricing",
          providerModelId: "bad-price",
          capabilities: { vision: false, tools: false, reasoning: false },
          contextWindow: 1000,
          pricing: { currency: "USD", inputPerToken: -1, outputPerToken: 0 },
        },
      ],
    }),
  },
  () => {
    assert(catalogError(() => resolveProviderCatalog()) !== null, "rejects a negative declared price");
  },
);
withEnv(
  {
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
    LLM_MODEL: "not-a-declared-model",
    APPROVED_AGENT_MODELS: "deepseek-flash",
  },
  () => {
    const error = configError(loadServerConfig);
    assert(error !== null, "boot rejects an LLM_MODEL missing from the catalog");
    assert(
      error?.issues.some((issue) => issue.includes("not-a-declared-model")) ?? false,
      "the boot error names the undeclared Model",
    );
  },
);
withEnv(
  {
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
    LLM_MODEL: "deepseek-flash",
    APPROVED_AGENT_MODELS: "deepseek-flash,not-a-declared-model",
  },
  () => {
    const error = configError(loadServerConfig);
    assert(error !== null, "boot rejects an approved Model missing from the catalog");
    assert(
      error?.issues.some((issue) => issue.includes("not-a-declared-model")) ?? false,
      "the boot error names the undeclared approved Model",
    );
  },
);

const textOnlyCatalog = parseProviderCatalog({
  providers: [{ id: "text-only-provider", kind: "openai-compatible", baseUrl: "https://example.com", apiKeyEnv: "EXAMPLE_KEY" }],
  models: [
    {
      id: "text-only-model",
      providerId: "text-only-provider",
      providerModelId: "text-only",
      capabilities: { vision: false, tools: false, reasoning: false },
      contextWindow: 1000,
      pricing: { currency: "USD", inputPerToken: 0, outputPerToken: 0 },
    },
  ],
});
const textOnlyModel = findCatalogModel(textOnlyCatalog, "text-only-model");
if (!textOnlyModel) throw new Error("test catalog is missing its Model");
const baseCapabilities = { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true };
assert(
  capabilityCompatibilityError(textOnlyModel, baseCapabilities, "low")?.includes("reasoning-capable") === true,
  "a reasoning effort on a non-reasoning Model is a capability gap",
);
assert(
  capabilityCompatibilityError(textOnlyModel, { ...baseCapabilities, imagesIn: true }, undefined)?.includes("vision-capable") === true,
  "Images In on a non-vision Model is a capability gap",
);
assert(
  capabilityCompatibilityError(textOnlyModel, { ...baseCapabilities, filesOut: true }, undefined)?.includes("tool-capable") === true,
  "Files Out on a non-tool Model is a capability gap",
);
assert(
  capabilityCompatibilityError(textOnlyModel, { ...baseCapabilities, skills: ["summarise"] }, undefined)?.includes("tool-capable") === true,
  "a Skill whitelist on a non-tool Model is a capability gap",
);
assert(
  capabilityCompatibilityError(defaultChat!, baseCapabilities, "low") === null,
  "a compatible Model/Capability pair reports no gap",
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;

console.log("Auth.js runtime configuration");
withEnv(
  {
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
    NODE_ENV: "development",
    AUTH_SECRET: undefined,
    AUTH_URL: undefined,
    APP_BASE_URL: undefined,
  },
  () => {
    const config = loadServerConfig();
    assert(config.secret.length >= 32, "development falls back to a long local signing secret");
    assert(config.url === "http://127.0.0.1:3100", "defaults AUTH_URL to the local app URL");
    assert(config.appBaseUrl === config.url, "defaults APP_BASE_URL to AUTH_URL");
    assert(config.secureCookies === false, "http AUTH_URL does not mark cookies secure");
    assert(config.inviteTtlHours === 72, "defaults INVITE_TTL_HOURS to 72");
    assert(config.sessionMaxAgeSeconds === 12 * 60 * 60, "defaults the session to 12 hours");
  },
);

withEnv(
  {
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
    NODE_ENV: "production",
    AUTH_SECRET: undefined,
  },
  () => {
    const error = configError(loadServerConfig);
    assert(error !== null, "production refuses to boot without AUTH_SECRET");
    assert(error?.issues.some((issue) => issue.includes("AUTH_SECRET")) ?? false, "the issue names AUTH_SECRET");
  },
);

withEnv(
  {
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
    NODE_ENV: "production",
    AUTH_SECRET: "a-production-length-auth-secret-0123456789",
    AUTH_URL: undefined,
  },
  () => {
    const error = configError(loadServerConfig);
    assert(error !== null, "production refuses to boot without an explicit AUTH_URL");
    assert(error?.issues.some((issue) => issue.includes("AUTH_URL")) ?? false, "the issue names AUTH_URL");
  },
);

withEnv(
  {
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
    NODE_ENV: "production",
    AUTH_SECRET: "a-production-length-auth-secret-0123456789",
    AUTH_URL: "http://pilot.example.com",
  },
  () => {
    assert(
      configError(loadServerConfig) !== null,
      "production refuses an insecure non-loopback AUTH_URL (Secure cookies would be impossible)",
    );
  },
);

withEnv(
  {
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
    NODE_ENV: "production",
    AUTH_SECRET: "a-production-length-auth-secret-0123456789",
    AUTH_URL: "http://127.0.0.1:3100",
  },
  () => {
    const config = loadServerConfig();
    assert(config.secureCookies === false, "loopback http AUTH_URL is allowed for the local demo");
  },
);

withEnv(
  {
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
    NODE_ENV: "production",
    AUTH_SECRET: "a-production-length-auth-secret-0123456789",
    AUTH_URL: "https://pilot.example.com",
  },
  () => {
    const config = loadServerConfig();
    assert(config.secureCookies === true, "production https AUTH_URL marks cookies Secure");
  },
);

withEnv(
  {
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
    NODE_ENV: "production",
    AUTH_SECRET: "a-production-length-auth-secret-0123456789",
    AUTH_URL: "https://pilot.example.com",
    APP_BASE_URL: "https://pilot.example.com/app",
    INVITE_TTL_HOURS: "24",
    SESSION_MAX_AGE_HOURS: "8",
  },
  () => {
    const config = loadServerConfig();
    assert(config.secureCookies === true, "https AUTH_URL marks cookies secure");
    assert(config.appBaseUrl === "https://pilot.example.com/app", "reads APP_BASE_URL for invite links");
    assert(config.inviteTtlHours === 24, "reads INVITE_TTL_HOURS");
    assert(config.sessionMaxAgeSeconds === 8 * 60 * 60, "reads SESSION_MAX_AGE_HOURS");
  },
);

withEnv({ DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev", AUTH_SECRET: "too-short" }, () => {
  assert(configError(loadServerConfig) !== null, "rejects an AUTH_SECRET shorter than 32 characters");
});
withEnv({ DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev", AUTH_URL: "not-a-url" }, () => {
  assert(configError(loadServerConfig) !== null, "rejects a malformed AUTH_URL");
});

console.log("Judging queue configuration");
withEnv(
  {
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
    JUDGE_RETRY_LIMIT: undefined,
    JUDGE_RETRY_DELAY_SECONDS: undefined,
    JUDGE_TIMEOUT_SECONDS: undefined,
    JUDGE_MODEL: undefined,
  },
  () => {
    const config = loadServerConfig();
    assert(config.judgeRetryLimit === 3, "defaults the judge retry limit to 3");
    assert(config.judgeRetryDelaySeconds === 2, "defaults the judge retry delay to 2s");
    assert(config.judgeTimeoutSeconds === 300, "defaults the judge hard timeout to 300s (ADR-0053)");
    assert(config.judgeModelId === null, "an unset JUDGE_MODEL keeps the harness Model");
  },
);
withEnv(
  {
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
    JUDGE_RETRY_LIMIT: undefined,
    JUDGE_RETRY_DELAY_SECONDS: undefined,
    JUDGE_TIMEOUT_SECONDS: undefined,
    JUDGE_MODEL: "deepseek-chat",
  },
  () => {
    const config = loadServerConfig();
    assert(config.judgeModelId === "deepseek-chat", "reads a catalog-declared JUDGE_MODEL");
  },
);
withEnv(
  { DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev", JUDGE_MODEL: "not-a-catalog-model" },
  () => {
    assert(configError(loadServerConfig) !== null, "boot refuses a JUDGE_MODEL the Provider/Model catalog does not declare");
  },
);
withEnv(
  {
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
    JUDGE_RETRY_LIMIT: "5",
    JUDGE_RETRY_DELAY_SECONDS: "3",
    JUDGE_TIMEOUT_SECONDS: "45",
  },
  () => {
    const config = loadServerConfig();
    assert(config.judgeRetryLimit === 5, "reads JUDGE_RETRY_LIMIT");
    assert(config.judgeRetryDelaySeconds === 3, "reads JUDGE_RETRY_DELAY_SECONDS");
    assert(config.judgeTimeoutSeconds === 45, "reads JUDGE_TIMEOUT_SECONDS");
  },
);
withEnv({ DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev", JUDGE_TIMEOUT_SECONDS: "1" }, () => {
  assert(configError(loadServerConfig) !== null, "rejects a judge timeout below the 5s floor");
});
