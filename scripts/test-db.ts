/**
 * Postgres integration test for the phase-1 persistence foundation.
 *
 * Proves against a real Postgres database that:
 * - the versioned Drizzle migrations apply and re-apply repeatably;
 * - the schema stores the domain rows with Postgres types (doubles round-trip,
 *   timestamps parse, checks and cascades enforce);
 * - the typed boot configuration is what the app and health endpoint use;
 * - the health route reports the database as up.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test` (TEST_DATABASE_URL, or DATABASE_URL with `_test`
 * appended). Never point this at a development or production database.
 *
 * Run with: npm run test:db
 */

import { eq, sql } from "drizzle-orm";
import { GET } from "../src/app/api/health/route";
import { checkDatabase, closeDb, getDb, getPool } from "../src/lib/db/client";
import { databaseNameFromUrl } from "../src/lib/db/config";
import { runMigrations } from "../src/lib/db/migrate";
import * as schema from "../src/lib/db/schema";
import { loadEnv } from "../src/lib/env";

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

function testDatabaseUrl(): string {
  loadEnv();
  const explicit = process.env.TEST_DATABASE_URL?.trim();
  if (explicit) return explicit;
  const base = process.env.DATABASE_URL?.trim();
  if (!base) throw new Error("TEST_DATABASE_URL or DATABASE_URL must be set to run test:db.");
  const url = new URL(base);
  const name = url.pathname.replace(/^\//, "");
  // pfe_dev -> pfe_test (the compose init script creates it); anything else gets
  // a _test suffix. The script still refuses to run unless the result ends in _test.
  const testName = name.endsWith("_test") ? name : name.endsWith("_dev") ? `${name.slice(0, -4)}_test` : `${name}_test`;
  url.pathname = `/${testName}`;
  return url.toString();
}

async function tableNames(): Promise<string[]> {
  const result = await getPool().query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
  );
  return result.rows.map((row) => row.table_name);
}

async function main(): Promise<void> {
  const databaseUrl = testDatabaseUrl();
  const databaseName = databaseNameFromUrl(databaseUrl);
  if (!databaseName.endsWith("_test")) {
    throw new Error(
      `Refusing to reset "${databaseName}": the test database name must end in "_test" (set TEST_DATABASE_URL).`,
    );
  }
  process.env.DATABASE_URL = databaseUrl;
  console.log(`Postgres integration test against database "${databaseName}"\n`);

  console.log("schema reset and migrations");
  // Drop the migration bookkeeping schema too, otherwise the migrator thinks the
  // migration already ran and leaves the fresh public schema empty.
  await getPool().query("DROP SCHEMA IF EXISTS public CASCADE");
  await getPool().query("DROP SCHEMA IF EXISTS drizzle CASCADE");
  await getPool().query("CREATE SCHEMA public");
  assert((await tableNames()).length === 0, "starts from an empty schema");

  await runMigrations();
  const migrated = await tableNames();
  const expectedTables = ["attempts", "employees", "functions", "mc_options", "questions", "rubric_fields", "validations"];
  assert(
    expectedTables.every((table) => migrated.includes(table)),
    `migrations create the domain tables (${migrated.join(", ")})`,
  );

  await runMigrations();
  assert((await tableNames()).length === migrated.length, "migrations are repeatable (second run is a no-op)");

  console.log("domain rows and Postgres types");
  const db = getDb();
  const iso = new Date("2026-12-01T10:00:00.000Z").toISOString();
  const [fn] = await db
    .insert(schema.functions)
    .values({ slug: "sales", name: "Sales", sortOrder: 1 })
    .returning();
  const [employee] = await db
    .insert(schema.employees)
    .values({ name: "Ada Lovelace", email: "ada@example.test", functionId: fn.id, seniority: "Senior" })
    .returning();
  const [question] = await db
    .insert(schema.questions)
    .values({
      key: "test-question",
      functionId: fn.id,
      title: "Test question",
      type: "open_ended",
      timeLimitSeconds: 600,
      nRuns: 2,
      dimensionWeights: JSON.stringify({
        output: 35,
        prompt: 25,
        token_efficiency: 15,
        time_spent: 15,
        execution_time: 10,
      }),
      configHash: "abc123",
      createdAt: iso,
      updatedAt: iso,
    })
    .returning();
  assert(question.nRuns === 2, "inserts and reads a question");
  assert(
    new Date(question.createdAt).getTime() === Date.parse(iso),
    "timestamptz round-trips through a parseable ISO instant",
  );

  await db.insert(schema.rubricFields).values({
    questionId: question.id,
    key: "risks_identified",
    label: "Risks identified",
    kind: "count_at_least",
    target: 3,
    weight: 2,
    dimension: "output",
    sortOrder: 0,
  });
  await db.insert(schema.mcOptions).values({
    questionId: question.id,
    label: "A",
    text: "First option",
    isCorrect: true,
    sortOrder: 0,
  });
  await db.insert(schema.validations).values({
    questionId: question.id,
    configHash: "abc123",
    pipelineHash: "def456",
    passed: true,
    resultsJson: "[]",
    createdAt: iso,
  });
  const [attempt] = await db
    .insert(schema.attempts)
    .values({
      questionId: question.id,
      employeeId: employee.id,
      promptText: "A prompt",
      resultJson: "{}",
      rubricSnapshot: "{}",
      weightedTotal: 79.1,
      outputScore: 75.5,
      timeScore: 100,
      createdAt: iso,
    })
    .returning();
  assert(attempt.weightedTotal === 79.1, "double precision round-trips the weighted total exactly");
  assert(attempt.outputScore === 75.5, "double precision round-trips a dimension score exactly");

  console.log("constraints and cascades");
  let rejectedInvalidType = false;
  try {
    await db.execute(
      sql`insert into questions (key, function_id, title, type, dimension_weights, created_at, updated_at)
          values ('bad-question', ${fn.id}, 'Bad', 'essay', '{}', now(), now())`,
    );
  } catch {
    rejectedInvalidType = true;
  }
  assert(rejectedInvalidType, "questions.type check constraint rejects an unknown type");

  const [cascadeQuestion] = await db
    .insert(schema.questions)
    .values({
      key: "cascade-question",
      functionId: fn.id,
      title: "Cascade",
      type: "multiple_choice",
      dimensionWeights: "{}",
      createdAt: iso,
      updatedAt: iso,
    })
    .returning();
  await db.insert(schema.rubricFields).values({
    questionId: cascadeQuestion.id,
    key: "field",
    label: "Field",
    kind: "boolean",
    dimension: "output",
  });
  await db.insert(schema.validations).values({
    questionId: cascadeQuestion.id,
    configHash: "x",
    pipelineHash: "y",
    passed: false,
    resultsJson: "[]",
    createdAt: iso,
  });
  await db.delete(schema.questions).where(eq(schema.questions.id, cascadeQuestion.id));
  const leftoverFields = await db
    .select()
    .from(schema.rubricFields)
    .where(eq(schema.rubricFields.questionId, cascadeQuestion.id));
  const leftoverValidations = await db
    .select()
    .from(schema.validations)
    .where(eq(schema.validations.questionId, cascadeQuestion.id));
  assert(leftoverFields.length === 0, "deleting a question cascades to rubric fields");
  assert(leftoverValidations.length === 0, "deleting a question cascades to validations");

  console.log("boot configuration and health");
  const config = await import("../src/lib/db/config");
  const loaded = config.loadServerConfig();
  assert(loaded.databaseUrl === databaseUrl, "the server reads the typed DATABASE_URL");
  assert(loaded.databasePoolMax >= 1, "the server reads a valid pool size");
  const health = await checkDatabase();
  assert(health.ok, `checkDatabase reports the database up (${health.latencyMs}ms)`);

  const response = await GET();
  const body = (await response.json()) as { status: string; database: string };
  assert(response.status === 200, "GET /api/health returns 200 with Postgres up");
  assert(body.status === "ok" && body.database === "up", "health body reports status ok and database up");

  console.log(
    `\n${passed} passed, ${failed} failed${failed > 0 ? " — persistence foundation is NOT verified" : ""}`,
  );
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
