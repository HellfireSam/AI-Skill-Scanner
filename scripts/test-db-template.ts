/**
 * Template test databases: seed the demo data once, clone it per suite.
 *
 * Every Postgres suite currently drops its schemas, replays all migrations and
 * re-runs the full demo seed through the engine. That seed is commit-bound (~14k
 * commits for the full profile) and dominates the suite's wall clock, and it is
 * paid again for every suite because suites share one database and must run
 * serially.
 *
 * This module builds one **template** database per seed profile (`pilot` and
 * `full`): migrated and seeded once, stamped with a fingerprint of everything
 * that shapes the seeded data (the library source, migrations, committed data and
 * the question material) and the seed summary the suite normally receives. A
 * suite then clones the template into its working `_test` database with
 * `CREATE DATABASE … TEMPLATE`, which is measured in tenths of a second.
 *
 * The seeded Question Assets and generated Artifacts need real bytes, so the
 * template and the suites share one **filesystem** object store keyed by the same
 * fingerprint, under the OS temp directory — never the repository's
 * `data/object-store`. The store is created before the template is seeded and is
 * reused by every clone of that template.
 *
 * Usage:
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
import { closeDb } from "../src/lib/db/client";
import { loadEnv } from "../src/lib/env";

export type SeedProfile = "pilot" | "full";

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

const REPO_ROOT = process.cwd();

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function adminUrlFor(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  url.pathname = "/postgres";
  return url.toString();
}

/** Resolves the working test database exactly as the suites always have. */
export function resolveWorkingTestTarget(): TestDatabaseTarget {
  loadEnv();
  const explicit = process.env.TEST_DATABASE_URL?.trim();
  const base = explicit ?? process.env.DATABASE_URL?.trim();
  if (!base) throw new Error("TEST_DATABASE_URL or DATABASE_URL must be set to run the Postgres suites.");
  const url = new URL(base);
  const name = url.pathname.replace(/^\//, "");
  const testName = name.endsWith("_test")
    ? name
    : name.endsWith("_dev")
      ? `${name.slice(0, -4)}_test`
      : `${name}_test`;
  url.pathname = `/${testName}`;
  return { databaseUrl: url.toString(), databaseName: testName, adminUrl: adminUrlFor(url.toString()) };
}

/**
 * A fingerprint of everything that shapes the seeded data. Any change to the
 * library source, the migrations, the committed fixtures or the developer
 * question material rebuilds the template on the next suite run.
 */
export function seedFingerprint(profile: SeedProfile): string {
  const roots = ["src/lib", "drizzle", "data", "questions"];
  // Local runtime output inside these trees must not change the fingerprint: the
  // filesystem object store is written by demo runs, and calibration output is
  // generated. Including them would rebuild the template after every dev session.
  const ignored = ["data/object-store", "data/calibration"];
  const entries: string[] = [];
  const walk = (relative: string): void => {
    if (ignored.some((prefix) => relative === prefix || relative.startsWith(`${prefix}/`))) return;
    const absolute = path.join(REPO_ROOT, relative);
    const stat = fs.statSync(absolute);
    if (stat.isFile()) {
      entries.push(`${relative}\0${stat.size}\0${stat.mtimeMs}`);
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
  entries.sort();
  return crypto.createHash("sha256").update(`${profile}\0${entries.join("\n")}`).digest("hex");
}

/** One filesystem object store per seed fingerprint; shared by a template and its clones. */
export function templateObjectStoreDir(fingerprint: string): string {
  return path.join(os.tmpdir(), `pfe-test-object-store-${fingerprint.slice(0, 16)}`);
}

function templateNameFor(workingDatabase: string, profile: SeedProfile): string {
  return `${workingDatabase}_tpl_${profile}`;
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

interface TemplateMetaRow {
  fingerprint: string;
  summary: unknown;
}

/** Reads the fingerprint/summary stamp from an existing template, if any. */
async function readTemplateMeta(templateName: string, target: TestDatabaseTarget): Promise<TemplateMetaRow | null> {
  const url = new URL(target.databaseUrl);
  url.pathname = `/${templateName}`;
  const client = new Client({ connectionString: url.toString() });
  try {
    await client.connect();
    await client.query(
      "create table if not exists test_template_meta (id integer primary key default 1, fingerprint text not null, summary jsonb not null, created_at timestamptz not null default now())",
    );
    const result = await client.query<{ fingerprint: string; summary: unknown }>(
      "select fingerprint, summary from test_template_meta where id = 1",
    );
    return result.rows[0] ?? null;
  } catch {
    return null;
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function writeTemplateMeta(templateName: string, target: TestDatabaseTarget, meta: TemplateMetaRow): Promise<void> {
  const url = new URL(target.databaseUrl);
  url.pathname = `/${templateName}`;
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  try {
    await client.query(
      "create table if not exists test_template_meta (id integer primary key default 1, fingerprint text not null, summary jsonb not null, created_at timestamptz not null default now())",
    );
    await client.query(
      "insert into test_template_meta (id, fingerprint, summary) values (1, $1, $2) on conflict (id) do update set fingerprint = excluded.fingerprint, summary = excluded.summary, created_at = now()",
      [meta.fingerprint, JSON.stringify(meta.summary)],
    );
  } finally {
    await client.end().catch(() => undefined);
  }
}

/**
 * Ensures the template for this profile exists and is current.
 *
 * The working process briefly points itself at the template database to run the
 * migrations and the demo seed through the real engine, then closes that pool and
 * switches back; the caller is responsible for the final working-database URL.
 */
export async function ensureTemplateDatabase(
  profile: SeedProfile,
  options: { force?: boolean } = {},
): Promise<TemplateDatabase> {
  const target = resolveWorkingTestTarget();
  const templateName = templateNameFor(target.databaseName, profile);
  const fingerprint = seedFingerprint(profile);
  const objectStoreDir = templateObjectStoreDir(fingerprint);
  fs.mkdirSync(objectStoreDir, { recursive: true });

  const existing = await withAdmin(target, async (admin) => (await databaseExists(admin, templateName)) ? true : false);
  if (existing && !options.force) {
    const meta = await readTemplateMeta(templateName, target);
    if (meta !== null && meta.fingerprint === fingerprint) {
      return {
        templateName,
        fingerprint,
        objectStoreDir,
        summary: meta.summary,
        created: false,
      };
    }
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
    await writeTemplateMeta(templateName, target, { fingerprint, summary });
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
 */
export async function cloneTemplateIntoWorkingDatabase(
  profile: SeedProfile,
  options: { forceTemplate?: boolean } = {},
): Promise<{ target: TestDatabaseTarget; template: TemplateDatabase }> {
  const target = resolveWorkingTestTarget();
  const template = await ensureTemplateDatabase(profile, { force: options.forceTemplate });

  // Drop this process's pool first: terminating its connections underneath a live
  // pool would surface as an unhandled "administrator command" error (a suite may
  // prepare twice, e.g. pilot then full).
  await closeDb().catch(() => undefined);
  await withAdmin(target, async (admin) => {
    await terminateConnections(admin, target.databaseName);
    await dropDatabase(admin, target.databaseName);
    await createDatabase(admin, target.databaseName, template.templateName);
  });

  process.env.DATABASE_URL = target.databaseUrl;
  return { target, template };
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
  const template = await ensureTemplateDatabase(profile, { force });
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
