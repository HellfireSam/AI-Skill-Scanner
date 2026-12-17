/**
 * Postgres integration test for the phase-1 persistence foundation.
 *
 * Proves against a real Postgres database that:
 * - the versioned Drizzle migrations apply and re-apply repeatably;
 * - the schema stores the domain rows with Postgres types (doubles round-trip,
 *   timestamps parse, checks and cascades enforce);
 * - the typed boot configuration is what the app and health endpoint use;
 * - the health route reports the database as up;
 * - the #175 Functions data migration merges Sales/Finance/Operations into
 *   Business, leaves IT in place, repoints every Question and Employee and is
 *   repeatable-safe.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test` (TEST_DATABASE_URL, or DATABASE_URL with `_test`
 * appended). Never point this at a development or production database.
 *
 * Run with: npm run test:db
 */
import fs from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { GET } from "../src/app/api/health/route";
import { checkDatabase, closeDb, getDb, getPool } from "../src/lib/db/client";
import { MIGRATIONS_FOLDER, runMigrations } from "../src/lib/db/migrate";
import * as schema from "../src/lib/db/schema";
import { suite, assert, resetTestDatabase } from "../tests/harness/index";

suite("db", async () => {


async function tableNames(): Promise<string[]> {
  const result = await getPool().query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
  );
  return result.rows.map((row) => row.table_name);
}

async function main(): Promise<void> {
  console.log("schema reset and migrations");
  const { databaseUrl, databaseName } = await resetTestDatabase();
  console.log(`Postgres integration test against database "${databaseName}"\n`);
  // The helper drops the migration bookkeeping schema too, otherwise the migrator
  // would think the migration already ran and leave the fresh public schema empty.
  assert((await tableNames()).length === 0, "starts from an empty schema");

  await runMigrations();
  const migrated = await tableNames();
  const expectedTables = [
    "attempts",
    "departments",
    "employees",
    "functions",
    "mc_options",
    "organizations",
    "questions",
    "rubric_fields",
    "validations",
  ];
  assert(
    expectedTables.every((table) => migrated.includes(table)),
    `migrations create the domain tables (${migrated.join(", ")})`,
  );

  await runMigrations();
  assert((await tableNames()).length === migrated.length, "migrations are repeatable (second run is a no-op)");

  console.log("domain rows and Postgres types");
  const db = getDb();
  const iso = new Date("2026-12-01T10:00:00.000Z").toISOString();
  const [organization] = await db
    .insert(schema.organizations)
    .values({ slug: "test-org", name: "Test Organization", createdAt: iso })
    .returning();
  const [fn] = await db
    .insert(schema.functions)
    .values({ organizationId: organization.id, slug: "test-function", name: "Test Function", sortOrder: 1 })
    .returning();
  const [department] = await db
    .insert(schema.departments)
    .values({ organizationId: organization.id, functionId: fn.id, slug: "test-department", name: "Test Department", sortOrder: 1 })
    .returning();
  const [employee] = await db
    .insert(schema.employees)
    .values({
      organizationId: organization.id,
      name: "Ada Lovelace",
      email: "ada@example.test",
      functionId: fn.id,
      departmentId: department.id,
      jobTitle: "Senior Analyst",
    })
    .returning();
  const [question] = await db
    .insert(schema.questions)
    .values({
      organizationId: organization.id,
      key: "test-question",
      functionId: fn.id,
      title: "Test question",
      type: "open_ended",
      timeLimitSeconds: 600,
      nRuns: 2,
      dimensionWeights: JSON.stringify({
        output: 50,
        prompt: 35,
        token_efficiency: 15,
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
    organizationId: organization.id,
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
      organizationId: organization.id,
      questionId: question.id,
      employeeId: employee.id,
      promptText: "A prompt",
      resultJson: "{}",
      rubricSnapshot: "{}",
      weightedTotal: 79.1,
      outputScore: 75.5,
      createdAt: iso,
    })
    .returning();
  assert(attempt.weightedTotal === 79.1, "double precision round-trips the weighted total exactly");
  assert(attempt.outputScore === 75.5, "double precision round-trips a dimension score exactly");
  assert(!("timeScore" in attempt) && !("executionScore" in attempt), "the retired time score columns are not in the read model");

  console.log("constraints and cascades");
  let rejectedInvalidType = false;
  try {
    await db.execute(
      sql`insert into questions (organization_id, key, function_id, title, type, dimension_weights, created_at, updated_at)
          values (${organization.id}, 'bad-question', ${fn.id}, 'Bad', 'essay', '{}', now(), now())`,
    );
  } catch {
    rejectedInvalidType = true;
  }
  assert(rejectedInvalidType, "questions.type check constraint rejects an unknown type");

  const [cascadeQuestion] = await db
    .insert(schema.questions)
    .values({
      organizationId: organization.id,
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
    organizationId: organization.id,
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

  console.log("Question Asset uniqueness: Question + content hash + file name (#407)");
  const insertAsset = async (filename: string, contentHash: string) => {
    const [row] = await db
      .insert(schema.questionAssets)
      .values({
        organizationId: organization.id,
        questionId: question.id,
        storageKey: `org/${organization.id}/question-assets/${contentHash}`,
        filename,
        mimeType: "text/plain",
        sizeBytes: 1,
        contentHash,
        scanStatus: "clean",
        extractedText: null,
        extractionJson: null,
        createdByUserId: null,
        createdByName: "test",
        createdAt: iso,
      })
      .returning();
    if (!row) throw new Error("the Question Asset row was not returned");
    return row;
  };
  const assetFirst = await insertAsset("copy.txt", "shared-hash");
  const sameBytesOtherName = await insertAsset("copy-alt.txt", "shared-hash");
  assert(
    sameBytesOtherName.id !== assetFirst.id,
    "the same content hash under a different file name is allowed as a distinct row",
  );
  const sameNameOtherBytes = await insertAsset("copy.txt", "other-hash");
  assert(
    sameNameOtherBytes.id !== assetFirst.id,
    "a different content hash under the same file name is allowed as a distinct row",
  );
  let rejectedRepeatedAsset = false;
  try {
    await insertAsset("copy.txt", "shared-hash");
  } catch {
    rejectedRepeatedAsset = true;
  }
  assert(
    rejectedRepeatedAsset,
    "the unique index rejects the same Question + content hash + file name twice",
  );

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

  console.log("Functions collapse to Business and IT (#175)");
  // The data migration is journaled and normally runs once, so a fresh database
  // would only ever prove it is a no-op. Run the committed SQL against a
  // pre-migration-shaped Organization to prove the merge itself: Business is
  // created, every Question and Employee is repointed, the retired Functions are
  // deleted and IT moves to order 2. Running it a second time must change nothing.
  const collapseMigrationPath = path.join(MIGRATIONS_FOLDER, "0024_collapse_functions.sql");
  if (!fs.existsSync(collapseMigrationPath)) {
    throw new Error(`Missing the Functions data migration at ${collapseMigrationPath}`);
  }
  const collapseStatements = fs
    .readFileSync(collapseMigrationPath, "utf8")
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter((statement) => statement !== "");
  const applyCollapseMigration = async (): Promise<void> => {
    for (const statement of collapseStatements) await db.execute(sql.raw(statement));
  };
  const [legacyOrganization] = await db
    .insert(schema.organizations)
    .values({ slug: "collapse-org", name: "Collapse Org", createdAt: iso })
    .returning();
  const legacyFunctionRows = await db
    .insert(schema.functions)
    .values([
      { organizationId: legacyOrganization.id, slug: "sales", name: "Sales", sortOrder: 1 },
      { organizationId: legacyOrganization.id, slug: "finance", name: "Finance", sortOrder: 2 },
      { organizationId: legacyOrganization.id, slug: "it", name: "IT", sortOrder: 3 },
      { organizationId: legacyOrganization.id, slug: "operations", name: "Operations", sortOrder: 4 },
    ])
    .returning();
  const legacyFunctionIds = new Map(legacyFunctionRows.map((row) => [row.slug, row.id]));
  const legacyFunctionId = (slug: string): number => {
    const id = legacyFunctionIds.get(slug);
    if (id === undefined) throw new Error(`The legacy ${slug} Function was not inserted.`);
    return id;
  };
  // These synthetic legacy rows are inserted after migration 0032 has already
  // run, so every Employee needs a Department. The one Department points at the
  // retained IT Function: the collapse migration deletes Sales, Finance and
  // Operations, and a Department FK to a deleted Function would block that
  // DELETE. (In a real database the collapse migration runs before Departments
  // exist, so this ordering only exists inside this test.)
  const [legacyDepartment] = await db
    .insert(schema.departments)
    .values({
      organizationId: legacyOrganization.id,
      functionId: legacyFunctionId("it"),
      slug: "legacy-service-desk",
      name: "Legacy Service Desk",
      sortOrder: 1,
    })
    .returning();
  const legacyQuestions = [
    { key: "legacy-sales-question", functionSlug: "sales" },
    { key: "legacy-finance-question", functionSlug: "finance" },
    { key: "legacy-it-question", functionSlug: "it" },
    { key: "legacy-operations-question", functionSlug: "operations" },
  ];
  await db.insert(schema.questions).values(
    legacyQuestions.map(({ key, functionSlug }) => ({
      organizationId: legacyOrganization.id,
      key,
      functionId: legacyFunctionId(functionSlug),
      title: `Legacy ${functionSlug} question`,
      type: "open_ended" as const,
      dimensionWeights: JSON.stringify({ output: 50, prompt: 35, token_efficiency: 15 }),
      configHash: "legacy",
      createdAt: iso,
      updatedAt: iso,
    })),
  );
  await db.insert(schema.employees).values(
    legacyQuestions.map(({ functionSlug }) => ({
      organizationId: legacyOrganization.id,
      name: `Legacy ${functionSlug} Employee`,
      email: `legacy.${functionSlug}@example.test`,
      functionId: legacyFunctionId(functionSlug),
      departmentId: legacyDepartment.id,
      jobTitle: "Consultant",
    })),
  );
  await applyCollapseMigration();
  const collapsedFunctions = await db
    .select()
    .from(schema.functions)
    .where(eq(schema.functions.organizationId, legacyOrganization.id))
    .orderBy(schema.functions.sortOrder);
  assert(
    collapsedFunctions.map((row) => `${row.slug}:${row.name}:${row.sortOrder}`).join(",") ===
      "business:Business:1,it:IT:2",
    "the migration leaves Business (order 1) and IT (order 2) and deletes Sales, Finance and Operations",
  );
  const collapsedBusinessId = collapsedFunctions[0]?.id;
  const collapsedItId = collapsedFunctions[1]?.id;
  const collapsedQuestions = await db
    .select()
    .from(schema.questions)
    .where(eq(schema.questions.organizationId, legacyOrganization.id));
  assert(
    collapsedQuestions.length === legacyQuestions.length &&
      collapsedQuestions.every((row) =>
        row.key === "legacy-it-question"
          ? row.functionId === collapsedItId
          : row.functionId === collapsedBusinessId,
      ),
    "the migration repoints every non-IT Question to Business (and leaves the IT Question on IT)",
  );
  const collapsedEmployees = await db
    .select()
    .from(schema.employees)
    .where(eq(schema.employees.organizationId, legacyOrganization.id));
  assert(
    collapsedEmployees.length === 4 &&
      collapsedEmployees.every((row) =>
        row.email === "legacy.it@example.test"
          ? row.functionId === collapsedItId
          : row.functionId === collapsedBusinessId,
      ),
    "the migration repoints every Employee, so no Employee is orphaned",
  );
  const otherOrganizationFunctions = await db
    .select()
    .from(schema.functions)
    .where(eq(schema.functions.organizationId, organization.id));
  assert(
    otherOrganizationFunctions.length === 1 &&
      otherOrganizationFunctions[0]?.slug === "test-function" &&
      otherOrganizationFunctions[0]?.name === "Test Function",
    "the migration only touches Organizations that carry a retired Function",
  );
  await applyCollapseMigration();
  const collapsedAgain = await db
    .select()
    .from(schema.functions)
    .where(eq(schema.functions.organizationId, legacyOrganization.id))
    .orderBy(schema.functions.sortOrder);
  assert(
    collapsedAgain.map((row) => row.slug).join(",") === "business,it",
    "the Functions migration is repeatable-safe: a second run changes nothing",
  );

}

await main();
});
