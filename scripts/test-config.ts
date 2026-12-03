/**
 * Deterministic tests for boot configuration validation. No database, no
 * network: these run before the Postgres-dependent suite.
 *
 * Run with: npm run test:config
 */

import { ConfigError, databaseNameFromUrl, loadServerConfig } from "../src/lib/db/config";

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
  },
  () => {
    const config = loadServerConfig();
    assert(config.judgeRetryLimit === 3, "defaults the judge retry limit to 3");
    assert(config.judgeRetryDelaySeconds === 2, "defaults the judge retry delay to 2s");
    assert(config.judgeTimeoutSeconds === 120, "defaults the judge hard timeout to 120s");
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
