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
import type { SeedSummary } from "../src/lib/seed";
import type { SeedProfile } from "../src/lib/seed-content";
import { resetObjectStorageForTests } from "../src/lib/storage";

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

/**
 * Re-issues the latest certificate against the Question's **current** hashes.
 *
 * Some suites change a configuration input that is outside the instrument (a
 * guardrail policy) but run after the legacy text Materials were converted to file
 * Assets by that save (#291). The conversion legitimately changes the material
 * hash and drops Ready; this helper re-baselines the same certificate so the suite
 * can keep testing the guardrail's own hash/version behaviour instead of the
 * conversion once. Never used by production code.
 */
export async function rebaselineCertificate(
  organizationId: number,
  questionId: number,
): Promise<void> {
  const { getLatestValidation, insertValidation, getQuestionById } = await import("../src/lib/repository");
  const latest = await getLatestValidation(organizationId, questionId);
  const question = await getQuestionById(organizationId, questionId);
  if (!latest || !question?.material) return;
  await insertValidation(organizationId, {
    questionId,
    actorUserId: latest.actorUserId,
    actorName: latest.actorName,
    configHash: question.configHash,
    materialHash: question.material.materialHash,
    harnessVersion: question.material.harness.version,
    modelId: question.material.harness.model.id,
    configurationVersion: question.configurationVersion,
    harnessHash: question.material.harnessHash,
    passed: latest.passed,
    results: latest.results,
    error: latest.error,
    expectations: latest.expectations,
    createdAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
  });
}

/** One prepared suite database: the working URL plus the demo seed summary. */
export interface PreparedTestDatabase {
  databaseUrl: string;
  databaseName: string;
  summary: SeedSummary;
}

/**
 * Seeds the working test database the long way: drop schemas, migrate, seed.
 *
 * This is the fallback when template cloning is unavailable (the database role
 * lacks CREATEDB, or `TEST_DB_TEMPLATE=0`); it is also the path that keeps the
 * seed itself covered when a suite deliberately tests it.
 */
async function seedWorkingTestDatabase(profile: SeedProfile): Promise<PreparedTestDatabase> {
  const { databaseUrl, databaseName } = await resetTestDatabase();
  const { runMigrations } = await import("../src/lib/db/migrate");
  const { seedDemoData } = await import("../src/lib/seed");
  await runMigrations();
  const summary = await seedDemoData({ profile });
  return { databaseUrl, databaseName, summary };
}

/**
 * Prepares a suite database for the given demo seed profile.
 *
 * Preferred path: clone the profile's template database (migrated and seeded once
 * by `scripts/test-db-template.ts`) into the working `_test` database. The demo
 * seed is the suite's dominant fixed cost, and a clone is measured in tenths of a
 * second instead of ~15 s. The template and its clones share one filesystem object
 * store under the OS temp directory (never the repository's `data/object-store`)
 * so the seeded Question Assets and generated Artifacts are readable.
 *
 * Set `TEST_DB_TEMPLATE=0` to force the per-suite seed, and pass
 * `{ objectStorage: false }` from a suite that owns its object-store setup.
 */
export async function prepareTestDatabase(
  profile: SeedProfile,
  options: { objectStorage?: boolean } = {},
): Promise<PreparedTestDatabase> {
  if ((process.env.TEST_DB_TEMPLATE ?? "").trim() === "0") {
    return seedWorkingTestDatabase(profile);
  }
  const { cloneTemplateIntoWorkingDatabase, seedFingerprint, templateObjectStoreDir } = await import(
    "./test-db-template"
  );
  if (options.objectStorage !== false && (process.env.TEST_DB_OBJECT_STORAGE ?? "").trim() !== "0") {
    const fingerprint = seedFingerprint(profile);
    process.env.OBJECT_STORAGE = "filesystem";
    process.env.OBJECT_STORAGE_DIR = templateObjectStoreDir(fingerprint);
    resetObjectStorageForTests();
  }
  try {
    const { target, template } = await cloneTemplateIntoWorkingDatabase(profile);
    resetProviderCatalogCache();
    return {
      databaseUrl: target.databaseUrl,
      databaseName: target.databaseName,
      summary: template.summary as SeedSummary,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/permission denied to create database|42501/.test(message)) throw error;
    console.warn(
      "⚠ Template test databases need the CREATEDB privilege; falling back to a per-suite seed.",
    );
    console.warn(
      `  Grant it once (${message.trim()}) with: ALTER ROLE <your-test-role> CREATEDB;` +
        " or set TEST_DB_TEMPLATE=0 to skip the template path.",
    );
    return seedWorkingTestDatabase(profile);
  }
}
