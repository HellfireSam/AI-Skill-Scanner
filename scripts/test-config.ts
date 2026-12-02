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
});

withEnv(
  {
    DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev",
    LOG_LEVEL: "debug",
    WORKER_HEALTH_PORT: "4100",
  },
  () => {
    const config = loadServerConfig();
    assert(config.logLevel === "debug", "reads LOG_LEVEL");
    assert(config.workerHealthPort === 4100, "reads WORKER_HEALTH_PORT");
  },
);

withEnv({ DATABASE_URL: "postgres://pfe:pfe@127.0.0.1:5432/pfe_dev", LOG_LEVEL: "verbose" }, () => {
  assert(configError(loadServerConfig) !== null, "rejects an unknown LOG_LEVEL");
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
