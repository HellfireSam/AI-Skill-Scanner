/**
 * Template test-database contract.
 *
 * The seeded Postgres suites depend on `scripts/test-db-template.ts`, so its
 * identity rules need a cheap suite of their own instead of being inferred from
 * whether 20 other suites happen to pass:
 *
 * - the one working-database resolver maps `_dev` to `_test`, keeps `_test`, and
 *   suffixes anything else, without touching a real database;
 * - the template identity helpers are deterministic (metadata path, object-store
 *   path, content fingerprint) and the fingerprint ignores local runtime output;
 * - when a database is available, a warm template clone completes in about a
 *   second and two clones yield the same cached seed summary.
 *
 * No provider, network or Python is involved. The database half is skipped with
 * `TEST_DB_TEMPLATE=0` and warns (then skips) when no test database is configured.
 *
 * Run with: npm run test:template-db
 */

import fs from "node:fs";
import path from "node:path";
import { closeDb } from "../src/lib/db/client";
import { loadEnv } from "../src/lib/env";
import {
  cloneTemplateIntoWorkingDatabase,
  resolveWorkingTestTarget,
  seedFingerprint,
  templateMetaPath,
  templateObjectStoreDir,
} from "./test-db-template";
import type { SeedProfile } from "./test-db-template";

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

function equal(actual: unknown, expected: unknown, message: string): void {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  assert(same, message);
  if (!same) {
    console.error(`    expected: ${JSON.stringify(expected)}`);
    console.error(`    actual:   ${JSON.stringify(actual)}`);
  }
}

function withDatabaseUrl<T>(databaseUrl: string, run: () => T): T {
  const previous = process.env.TEST_DATABASE_URL;
  process.env.TEST_DATABASE_URL = databaseUrl;
  try {
    return run();
  } finally {
    if (previous === undefined) delete process.env.TEST_DATABASE_URL;
    else process.env.TEST_DATABASE_URL = previous;
  }
}

function testResolver(): void {
  console.log("Working database resolver");
  const base = "postgres://user:pass@127.0.0.1:5432";
  equal(
    withDatabaseUrl(`${base}/pfe_dev`, () => resolveWorkingTestTarget().databaseName),
    "pfe_test",
    "a _dev database resolves to its _test sibling",
  );
  equal(
    withDatabaseUrl(`${base}/pfe_test`, () => resolveWorkingTestTarget().databaseName),
    "pfe_test",
    "an explicit _test database is preserved",
  );
  equal(
    withDatabaseUrl(`${base}/custom`, () => resolveWorkingTestTarget().databaseName),
    "custom_test",
    "any other database gets a _test suffix",
  );
  equal(
    withDatabaseUrl(`${base}/pfe_dev`, () => resolveWorkingTestTarget().adminUrl.endsWith("/postgres")),
    true,
    "the maintenance connection targets the postgres database",
  );
}

function testIdentity(): void {
  console.log("Template identity");
  const fingerprint = seedFingerprint("pilot");
  equal(seedFingerprint("pilot"), fingerprint, "the fingerprint is deterministic");
  assert(seedFingerprint("full") !== fingerprint, "the seed profile is part of the fingerprint");
  equal(
    templateObjectStoreDir(fingerprint).includes(fingerprint.slice(0, 16)),
    true,
    "the object store is keyed by the fingerprint",
  );
  equal(
    templateMetaPath("pilot", fingerprint) !== templateMetaPath("full", fingerprint),
    true,
    "the cached seed summary is keyed by profile and fingerprint",
  );

  const probeDirectory = path.join(process.cwd(), "data", "object-store");
  const probe = path.join(probeDirectory, `fingerprint-probe-${process.pid}`);
  fs.mkdirSync(probeDirectory, { recursive: true });
  fs.writeFileSync(probe, "runtime output must not rebuild the template\n", "utf8");
  try {
    equal(seedFingerprint("pilot"), fingerprint, "runtime object-store output does not change the fingerprint");
  } finally {
    fs.rmSync(probe, { force: true });
  }
}

async function testClone(): Promise<void> {
  console.log("Warm template clone");
  if ((process.env.TEST_DB_TEMPLATE ?? "").trim() === "0") {
    console.log("  - skipped: TEST_DB_TEMPLATE=0 selects the per-suite seed");
    return;
  }
  if (!process.env.TEST_DATABASE_URL?.trim() && !process.env.DATABASE_URL?.trim()) {
    console.warn("  ⚠ skipped: no TEST_DATABASE_URL or DATABASE_URL is configured");
    return;
  }

  // The first clone may build the template; the second one measures the warm path.
  const first = await cloneTemplateIntoWorkingDatabase("pilot");
  const summary = first.template.summary as { profile?: SeedProfile; questions?: number };
  equal(summary.profile, "pilot", "the cached summary reports the pilot profile");
  equal(summary.questions, 3, "the pilot template carries the three pilot Questions");

  const startedAt = Date.now();
  const second = await cloneTemplateIntoWorkingDatabase("pilot");
  const elapsed = Date.now() - startedAt;
  assert(elapsed < 2_000, `a warm clone completes in about a second (${elapsed} ms)`);
  equal(second.template.summary, first.template.summary, "two clones share the same cached seed summary");
  await closeDb();
}

async function main(): Promise<void> {
  console.log("Template test-database contract\n");
  loadEnv();
  testResolver();
  testIdentity();
  await testClone();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch(async (error) => {
  console.error(`\n✗ ${error instanceof Error ? (error.stack ?? error.message) : error}`);
  await closeDb().catch(() => undefined);
  process.exitCode = 1;
});
