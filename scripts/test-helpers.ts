/**
 * Shared safety helpers for the Postgres integration suites.
 *
 * The suites reset the target database with `DROP SCHEMA public CASCADE`, so the
 * database name must end in `_test`. Never point these at a development or
 * production database: `TEST_DATABASE_URL` is the explicit override.
 */

import { databaseNameFromUrl } from "../src/lib/db/config";
import { getPool } from "../src/lib/db/client";
import { loadEnv } from "../src/lib/env";
import { resetProviderCatalogCache } from "../src/lib/provider/catalog";

export function resolveTestDatabaseUrl(): { databaseUrl: string; databaseName: string } {
  loadEnv();
  const explicit = process.env.TEST_DATABASE_URL?.trim();
  const base = explicit ?? process.env.DATABASE_URL?.trim();
  if (!base) throw new Error("TEST_DATABASE_URL or DATABASE_URL must be set to run the Postgres suites.");
  const url = new URL(base);
  const name = url.pathname.replace(/^\//, "");
  // pfe_dev -> pfe_test (the compose init script creates it); anything else gets
  // a _test suffix. The suite still refuses to run unless the result ends in _test.
  const testName = name.endsWith("_test")
    ? name
    : name.endsWith("_dev")
      ? `${name.slice(0, -4)}_test`
      : `${name}_test`;
  url.pathname = `/${testName}`;
  return { databaseUrl: url.toString(), databaseName: databaseNameFromUrl(url.toString()) };
}

/** Points the process at the test database and drops the app's schemas. */
export async function resetTestDatabase(): Promise<{ databaseUrl: string; databaseName: string }> {
  const { databaseUrl, databaseName } = resolveTestDatabaseUrl();
  if (!databaseName.endsWith("_test")) {
    throw new Error(
      `Refusing to reset "${databaseName}": the test database name must end in "_test" (set TEST_DATABASE_URL).`,
    );
  }
  process.env.DATABASE_URL = databaseUrl;
  await getPool().query("DROP SCHEMA IF EXISTS public CASCADE");
  await getPool().query("DROP SCHEMA IF EXISTS drizzle CASCADE");
  await getPool().query("CREATE SCHEMA public");
  return { databaseUrl, databaseName };
}

/**
 * Runs `run` with the given environment overrides, then restores them and clears
 * the memoised Provider/Model catalog (whose shaping inputs just changed).
 */
export function withEnv<T>(vars: Record<string, string | undefined>, run: () => T): T {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetProviderCatalogCache();
  }
}

/** The async form of {@link withEnv}: the overrides hold until the promise settles. */
export async function withEnvAsync<T>(
  vars: Record<string, string | undefined>,
  run: () => Promise<T>,
): Promise<T> {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetProviderCatalogCache();
  }
}
