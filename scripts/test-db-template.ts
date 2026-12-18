/**
 * Template test databases: seed the demo data once, clone it per suite.
 *
 * Every Postgres suite used to drop its schemas, replay all migrations and re-run
 * the full demo seed through the engine. That seed is commit-bound (~14k commits
 * for the full profile) and dominates the suite's wall clock, and it was paid again
 * for every suite because suites share one database and must run serially.
 *
 * This module builds one **template** database per seed profile (`pilot` and
 * `full`): migrated and seeded once, stamped with a content fingerprint of
 * everything that shapes the seeded data (library source, migrations, committed
 * data and question material) and a cached seed summary. A suite then clones the
 * template into its working `_test` database with `CREATE DATABASE … TEMPLATE`,
 * measured in tenths of a second.
 *
 * The seeded Question Assets and generated Artifacts need real bytes, so the
 * template and the suites share one **filesystem** object store keyed by the same
 * fingerprint, under the OS temp directory — never the repository's
 * `data/object-store`. The store is created before the template is seeded and is
 * reused by every clone of that template.
 *
 * Concurrency: a clone takes a Postgres advisory lock for the duration of the
 * template/clone dance, so two suites started by hand cannot drop the working
 * database (or the template) underneath each other.
 *
 * Usage (manual, serial — the suite path holds the advisory lock):
 *
 *   npx tsx scripts/test-db-template.ts --profile=full          # build or reuse
 *   npx tsx scripts/test-db-template.ts --profile=full --force  # rebuild
 *
 * The suite-facing entry point is `prepareTestDatabase` in `scripts/test-helpers.ts`;
 * this file is its implementation and a manual operator CLI.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "pg";
import { databaseNameFromUrl } from "../src/lib/db/config";
import { closeDb } from "../src/lib/db/client";
import { loadEnv } from "../src/lib/env";

import type { SeedProfile } from "../src/lib/seed-content";
export type { SeedProfile };

export interface TestDatabaseTarget {
  /** The URL of the working `_test` database the suite should use. */
  databaseUrl: string;
  databaseName: string;
  /** A connection to the maintenance database, used for CREATE/DROP DATABASE. */
  adminUrl: string;
}

export interface TemplateDatabase {
  templateName: string;
  fingerprint: string;
  objectStoreDir: string;
  summary: unknown;
  created: boolean;
}

interface TemplateMetaFile {
  templateName: string;
  fingerprint: string;
  summary: unknown;
}

const REPO_ROOT = process.cwd();
const TEMPLATE_LOCK_KEY = "pfe-test-db-template";

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function adminUrlFor(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  url.pathname = "/postgres";
  return url.toString();
}

/** Resolves the working test database; the one resolver for every suite path. */
export function resolveWorkingTestTarget(): TestDatabaseTarget {
  loadEnv();
  const explicit = process.env.TEST_DATABASE_URL?.trim();
  const base = explicit ?? process.env.DATABASE_URL?.trim();
  if (!base) throw new Error("TEST_DATABASE_URL or DATABASE_URL must be set to run the Postgres suites.");
  const url = new URL(base);
  const name = url.pathname.replace(/^\//, "");
  const testName = name.endsWith("_test") ? name : name.endsWith("_dev") ? `${name.slice(0, -4)}_test` : `${name}_test`;
  url.pathname = `/${testName}`;
  const databaseUrl = url.toString();
  return { databaseUrl, databaseName: databaseNameFromUrl(databaseUrl), adminUrl: adminUrlFor(databaseUrl) };
}

/**
 * A content fingerprint of everything that shapes the seeded data. Any change to
 * the library source, the migrations, the committed fixtures or the developer
 * question material rebuilds the template on the next suite run; runtime output
 * and file timestamps never do.
 */
export function seedFingerprint(profile: SeedProfile): string {
  const roots = ["src/lib", "drizzle", "data", "questions"];
  // Local runtime output inside these trees must not change the fingerprint: the
  // filesystem object store is written by demo runs, and calibration output is
  // generated. Including them would rebuild the template after every dev session.
  const ignored = ["data/object-store", "data/calibration"];
  const files: string[] = [];
  const walk = (relative: string): void => {
    if (ignored.some((prefix) => relative === prefix || relative.startsWith(`${prefix}/`))) return;
    const absolute = path.join(REPO_ROOT, relative);
    if (fs.statSync(absolute).isFile()) {
      files.push(relative);
      return;
    }
    for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
      if (entry.name === "__pycache__") continue;
      walk(path.join(relative, entry.name));
    }
  };
  for (const root of roots) {
    if (fs.existsSync(path.join(REPO_ROOT, root))) walk(root);
  }
  files.sort();
  const hash = crypto.createHash("sha256").update(`${profile}\0`);
  for (const relative of files) {
    hash.update(`${relative}\0`);
    hash.update(fs.readFileSync(path.join(REPO_ROOT, relative)));
    hash.update("\0");
  }
  return hash.digest("hex");
}

/** One filesystem object store per seed fingerprint; shared by a template and its clones. */
export function templateObjectStoreDir(fingerprint: string): string {
  return path.join(os.tmpdir(), `pfe-test-object-store-${fingerprint.slice(0, 16)}`);
}

/** The template's identity and cached seed summary, kept beside the temp stores. */
export function templateMetaPath(profile: SeedProfile, fingerprint: string): string {
  return path.join(os.tmpdir(), `pfe-test-template-${profile}-${fingerprint.slice(0, 16)}.json`);
}

/**
 * The template database name for a seed profile.
 *
 * By default the template is named after the working database. A sharded run
 * points every worker at its own working database (so no two workers share one
 * schema) but at one shared `TEST_DB_TEMPLATE_ROOT`, so the profile is migrated
 * and seeded exactly once per run instead of once per worker.
 */
function templateNameFor(workingDatabase: string, profile: SeedProfile): string {
  const root = process.env.TEST_DB_TEMPLATE_ROOT?.trim() || workingDatabase;
  return `${root}_tpl_${profile}`;
}

async function withAdmin<T>(target: TestDatabaseTarget, run: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: target.adminUrl });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function databaseExists(admin: Client, name: string): Promise<boolean> {
  const result = await admin.query("select 1 from pg_database where datname = $1", [name]);
  return result.rows.length > 0;
}

async function terminateConnections(admin: Client, name: string): Promise<void> {
  await admin.query(
    "select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()",
    [name],
  );
}

async function dropDatabase(admin: Client, name: string): Promise<void> {
  await terminateConnections(admin, name);
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`);
  } catch {
    // Postgres before 13 has no WITH (FORCE); the termination above is enough.
    await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)}`);
  }
}

async function createDatabase(admin: Client, name: string, template?: string): Promise<void> {
  await admin.query(
    template === undefined
      ? `CREATE DATABASE ${quoteIdent(name)}`
      : `CREATE DATABASE ${quoteIdent(name)} TEMPLATE ${quoteIdent(template)}`,
  );
}

/**
 * Provisions the working test database if it does not exist yet.
 *
 * Schema-only suites reset the database without cloning a template, and a sharded
 * worker gets a database name that a fresh Postgres has never seen. Creating it
 * here makes the reset seam self-sufficient; the seeded path still clones over it.
 */
export async function ensureTestDatabaseExists(target: TestDatabaseTarget = resolveWorkingTestTarget()): Promise<void> {
  await withAdmin(target, async (admin) => {
    if (await databaseExists(admin, target.databaseName)) return;
    await createDatabase(admin, target.databaseName);
  });
}

function readTemplateMeta(metaPath: string): TemplateMetaFile | null {
  try {
    return JSON.parse(fs.readFileSync(metaPath, "utf8")) as TemplateMetaFile;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    console.warn(`⚠ Ignoring unreadable template metadata at ${metaPath}: ${(error as Error).message}`);
    return null;
  }
}

/**
 * Runs `run` while holding the template advisory lock, so a manual rebuild cannot
 * drop a template another suite is cloning.
 */
async function withTemplateLock<T>(target: TestDatabaseTarget, run: () => Promise<T>): Promise<T> {
  const admin = new Client({ connectionString: target.adminUrl });
  await admin.connect();
  try {
    await admin.query("select pg_advisory_lock(hashtext($1))", [TEMPLATE_LOCK_KEY]);
    return await run();
  } finally {
    await admin.query("select pg_advisory_unlock(hashtext($1))", [TEMPLATE_LOCK_KEY]).catch(() => undefined);
    await admin.end().catch(() => undefined);
  }
}

/** Drops stale summary files for the same profile so only the current one remains. */
function removeStaleTemplateMeta(profile: SeedProfile, keepPath: string): void {
  const prefix = `pfe-test-template-${profile}-`;
  for (const entry of fs.readdirSync(os.tmpdir())) {
    if (entry.startsWith(prefix) && path.join(os.tmpdir(), entry) !== keepPath) {
      fs.rmSync(path.join(os.tmpdir(), entry), { force: true });
    }
  }
}

function writeTemplateMeta(metaPath: string, meta: TemplateMetaFile): void {
  fs.writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`, "utf8");
}

/**
 * Ensures the template for this profile exists and is current.
 *
 * This function temporarily points the process at the template database to run the
 * migrations and the demo seed through the real engine, then closes that pool and
 * restores the previous `DATABASE_URL`. Callers that need the working database
 * afterwards use `cloneTemplateIntoWorkingDatabase`, which sets it explicitly.
 */
export async function ensureTemplateDatabase(
  profile: SeedProfile,
  options: { force?: boolean } = {},
): Promise<TemplateDatabase> {
  const target = resolveWorkingTestTarget();
  const templateName = templateNameFor(target.databaseName, profile);
  const fingerprint = seedFingerprint(profile);
  const objectStoreDir = templateObjectStoreDir(fingerprint);
  const metaPath = templateMetaPath(profile, fingerprint);
  fs.mkdirSync(objectStoreDir, { recursive: true });
  // The template's seeded Question Assets and generated Artifacts must be readable
  // by every clone, so they live in the shared filesystem store under the OS temp
  // directory — including when this function is called from the manual CLI, which
  // would otherwise inherit the local demo's `data/object-store`.
  if ((process.env.TEST_DB_OBJECT_STORAGE ?? "").trim() !== "0") {
    process.env.OBJECT_STORAGE = "filesystem";
    process.env.OBJECT_STORAGE_DIR = objectStoreDir;
  }

  const templateExists = await withAdmin(target, (admin) => databaseExists(admin, templateName));
  const meta = readTemplateMeta(metaPath);
  if (!options.force && templateExists && meta !== null && meta.fingerprint === fingerprint) {
    return { templateName, fingerprint, objectStoreDir, summary: meta.summary, created: false };
  }

  // Rebuild: drop any stale template, create it, then run migrations and the real
  // demo seed against it in this process.
  await withAdmin(target, async (admin) => {
    await dropDatabase(admin, templateName);
    await createDatabase(admin, templateName);
  });

  const previousDatabaseUrl = process.env.DATABASE_URL;
  const templateUrl = (() => {
    const url = new URL(target.databaseUrl);
    url.pathname = `/${templateName}`;
    return url.toString();
  })();
  process.env.DATABASE_URL = templateUrl;
  await closeDb();
  try {
    const { runMigrations } = await import("../src/lib/db/migrate");
    const { seedDemoData } = await import("../src/lib/seed");
    await runMigrations();
    const summary = await seedDemoData({ profile });
    await closeDb();
    writeTemplateMeta(metaPath, { templateName, fingerprint, summary });
    removeStaleTemplateMeta(profile, metaPath);
    return { templateName, fingerprint, objectStoreDir, summary, created: true };
  } finally {
    await closeDb().catch(() => undefined);
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
  }
}

/**
 * Clones the profile template into the working `_test` database and returns the
 * seed summary a suite would have received from `seedDemoData`.
 *
 * Holds a Postgres advisory lock for the template/clone dance so concurrent suites
 * cannot drop each other's working database or the template. Drops this process's
 * pool before touching the working database, because terminating connections
 * underneath a live pool would surface as an unhandled error.
 */
export async function cloneTemplateIntoWorkingDatabase(
  profile: SeedProfile,
  options: { forceTemplate?: boolean } = {},
): Promise<{ target: TestDatabaseTarget; template: TemplateDatabase }> {
  const target = resolveWorkingTestTarget();
  return withTemplateLock(target, async () => {
    const template = await ensureTemplateDatabase(profile, { force: options.forceTemplate });
    await closeDb().catch(() => undefined);
    // The admin session is the only connection used for the swap, so a working
    // database left behind by a previous process is safe to replace here.
    await withAdmin(target, async (admin) => {
      await terminateConnections(admin, target.databaseName);
      await dropDatabase(admin, target.databaseName);
      await createDatabase(admin, target.databaseName, template.templateName);
    });
    process.env.DATABASE_URL = target.databaseUrl;
    return { target, template };
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const profileArg = args.find((arg) => arg.startsWith("--profile="))?.split("=")[1] ?? "full";
  if (profileArg !== "pilot" && profileArg !== "full") {
    console.error(`Unknown profile "${profileArg}": use --profile=pilot or --profile=full.`);
    process.exitCode = 1;
    return;
  }
  const profile: SeedProfile = profileArg;
  const force = args.includes("--force");
  const startedAt = Date.now();
  const target = resolveWorkingTestTarget();
  const template = await withTemplateLock(target, () => ensureTemplateDatabase(profile, { force }));
  const elapsed = Date.now() - startedAt;
  console.log(`Template ${template.templateName} ${template.created ? "built" : "reused"} in ${elapsed} ms`);
  console.log(`  fingerprint: ${template.fingerprint}`);
  console.log(`  object store: ${template.objectStoreDir}`);
  console.log(`  summary: ${JSON.stringify(template.summary, null, 2)}`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  });
}
