/**
 * Shared safety helpers for the Postgres integration suites.
 *
 * The suites reset the target database with `DROP SCHEMA public CASCADE`, so the
 * database name must end in `_test`. Never point these at a development or
 * production database: `TEST_DATABASE_URL` is the explicit override.
 */

import fs from "node:fs";
import path from "node:path";
import { getPool } from "../src/lib/db/client";
import { resetProviderCatalogCache } from "../src/lib/provider/catalog";
import type { SeedSummary } from "../src/lib/seed";
import type { SeedProfile } from "../src/lib/seed-content";
import { resetObjectStorageForTests } from "../src/lib/storage";
import { ensureTestDatabaseExists, resolveWorkingTestTarget } from "./test-db-template";

/** The one working-test-database resolver, shared with the template module. */
export const resolveTestDatabaseUrl = resolveWorkingTestTarget;

/** Points the process at the test database and drops the app's schemas. */
export async function resetTestDatabase(): Promise<{ databaseUrl: string; databaseName: string }> {
  const target = resolveTestDatabaseUrl();
  const { databaseUrl, databaseName } = target;
  if (!databaseName.endsWith("_test")) {
    throw new Error(
      `Refusing to reset "${databaseName}": the test database name must end in "_test" (set TEST_DATABASE_URL).`,
    );
  }
  // A sharded worker's database may not exist yet; a schema reset is also the first
  // caller when no template clone ran. Provisioning here keeps both paths working.
  await ensureTestDatabaseExists(target);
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
    effectiveWeights: latest.effectiveWeights ?? null,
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
  const { seedFingerprint } = await import("./test-db-template");
  await pointObjectStoreAtTemplate(seedFingerprint(profile));
  await runMigrations();
  const summary = await seedDemoData({ profile });
  return { databaseUrl, databaseName, summary };
}

/**
 * Points a suite's object storage at the template's shared temp store, before any
 * seeded bytes are written or read. No-op when a suite owns its object store.
 */
async function pointObjectStoreAtTemplate(fingerprint: string): Promise<void> {
  if ((process.env.TEST_DB_OBJECT_STORAGE ?? "").trim() === "0") return;
  const { templateObjectStoreDir } = await import("./test-db-template");
  const templateDir = templateObjectStoreDir(fingerprint);
  const slot = process.env.TEST_DB_WORKER_SLOT?.trim();
  const storeDir = slot ? prepareWorkerObjectStore(templateDir, slot) : templateDir;
  process.env.OBJECT_STORAGE = "filesystem";
  process.env.OBJECT_STORAGE_DIR = storeDir;
  resetObjectStorageForTests();
}

/**
 * Gives one sharded worker its own copy of the template's seeded object store.
 *
 * The template's bytes are written once when it is seeded; a worker only reads
 * those seeded keys and writes its own content-addressed uploads, so a copy keeps
 * uploads isolated without re-seeding. The marker makes the copy a one-time cost
 * per fingerprint per worker.
 */
function prepareWorkerObjectStore(templateDir: string, slot: string): string {
  const workerDir = `${templateDir}-w${slot}`;
  const marker = path.join(workerDir, ".pfe-worker-object-store");
  if (fs.existsSync(marker)) return workerDir;
  fs.rmSync(workerDir, { recursive: true, force: true });
  fs.mkdirSync(workerDir, { recursive: true });
  if (fs.existsSync(templateDir)) fs.cpSync(templateDir, workerDir, { recursive: true });
  fs.writeFileSync(marker, `${templateDir}\n`, "utf8");
  return workerDir;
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
 * Set `TEST_DB_TEMPLATE=0` to force the per-suite seed (the fallback used when
 * the role lacks CREATEDB).
 */
export async function prepareTestDatabase(profile: SeedProfile): Promise<PreparedTestDatabase> {
  if ((process.env.TEST_DB_TEMPLATE ?? "").trim() === "0") {
    return seedWorkingTestDatabase(profile);
  }
  // A concurrent manual rebuild can briefly remove a template or hold the working
  // database; those are transient and a single retry re-checks/recreates the
  // template. A missing CREATEDB privilege is not transient and falls back.
  const transient = new Set(["3D000", "42P04", "55006"]);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { cloneTemplateIntoWorkingDatabase } = await import("./test-db-template");
      const { target, template } = await cloneTemplateIntoWorkingDatabase(profile);
      await pointObjectStoreAtTemplate(template.fingerprint);
      resetProviderCatalogCache();
      return {
        databaseUrl: target.databaseUrl,
        databaseName: target.databaseName,
        summary: template.summary as SeedSummary,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const code = (error as { code?: string }).code;
      if (attempt === 0 && code !== undefined && transient.has(code)) {
        console.warn(`⚠ Retrying template clone after a transient database error (${code}).`);
        continue;
      }
      if (code !== "42501" && !/permission denied to create database/.test(message)) throw error;
      console.warn("⚠ Template test databases need the CREATEDB privilege; falling back to a per-suite seed.");
      console.warn(
        `  Grant it once (${message.trim()}) with: ALTER ROLE <your-test-role> CREATEDB;` +
          " or set TEST_DB_TEMPLATE=0 to skip the template path.",
      );
      return seedWorkingTestDatabase(profile);
    }
  }
  throw new Error("Template database preparation failed after a retry.");
}
