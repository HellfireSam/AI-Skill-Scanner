/**
 * Persistence port integration test.
 *
 * Proves against a real Postgres database that:
 * - `npm run seed` rebuilds the demo dataset offline from the committed fixtures;
 * - the seed is repeatable and scoped to the demo Organization;
 * - every repository read and write is Organization-scoped, so one tenant cannot
 *   see or write another tenant's records;
 * - the admin surfaces' data (dashboard, question log, readiness) resolves from
 *   the seeded Postgres dataset;
 * - no SQLite runtime or local database file remains.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test` (TEST_DATABASE_URL, or DATABASE_URL with `_test`
 * appended). Never point this at a development or production database.
 *
 * Run with: npm run test:persistence
 */

import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { buildDashboard } from "../src/lib/analytics";
import { closeDb, getDb } from "../src/lib/db/client";
import { runMigrations } from "../src/lib/db/migrate";
import { attempts, events, functions, organizations, sessions, validations } from "../src/lib/db/schema";
import {
  countAttempts,
  createQuestion,
  deleteQuestion,
  getLatestValidation,
  getQuestionByKey,
  insertAttempt,
  listEmployees,
  listFunctions,
  listQuestionSummaries,
  listQuestions,
  updateQuestion,
} from "../src/lib/repository";
import { checkReadiness } from "../src/lib/readiness";
import { getSessionEvents, verifyEventChain } from "../src/lib/engine";
import { seedDemoData } from "../src/lib/seed";
import { DEMO_ORGANIZATION_SLUG } from "../src/lib/tenancy";
import { defaultWeights } from "../src/lib/question-config";
import { defaultPromptFields } from "../src/lib/question-config";
import type { RubricField } from "../src/lib/types";
import { resetTestDatabase } from "./test-helpers";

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

function sourceFiles(dir: string, files: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      sourceFiles(full, files);
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      files.push(full);
    }
  }
  return files;
}

function testFields(): RubricField[] {
  return defaultPromptFields().map((field, index) => ({ ...field, sortOrder: index }));
}

async function main(): Promise<void> {
  console.log("schema reset and migrations");
  const { databaseName } = await resetTestDatabase();
  console.log(`Persistence port test against database "${databaseName}"\n`);
  await runMigrations();

  console.log("offline demo seed");
  const summary = await seedDemoData();
  assert(summary.organization.slug === DEMO_ORGANIZATION_SLUG, "the seed creates the demo Organization");
  assert(summary.functions === 4, "the seed creates 4 Functions");
  assert(summary.employees === 66, "the seed creates 66 Employees");
  assert(summary.questions === 4, "the seed creates 4 Questions");
  assert(summary.attempts === 58, "the seed replays 58 offline Attempts");
  assert(summary.validations === 2, "the seed stores 2 Validation records");
  assert(
    summary.readiness.find((entry) => entry.key === "it-json-incident-extraction")?.state.status === "ready",
    "the Multiple Choice Question is Ready from its answer key",
  );
  assert(
    summary.readiness.find((entry) => entry.key === "sales-northwind-risk-register")?.state.status === "ready",
    "the validated Open-Ended Question is Ready",
  );
  assert(
    summary.readiness.find((entry) => entry.key === "operations-supplier-escalation-summary")?.state.status ===
      "not_ready",
    "the Open-Ended Question without developer material is Not Ready",
  );

  console.log("demo evidence is produced through the Session Engine");
  const db = getDb();
  const sessionRows = await db.select().from(sessions).where(eq(sessions.organizationId, summary.organization.id));
  assert(sessionRows.length === 58, "the seed creates one Session per demo Attempt");
  assert(
    sessionRows.every((row) => row.origin === "examinee" && row.status === "finished"),
    "every demo Session is a finished examinee Session",
  );
  const attemptRows = await db.select().from(attempts).where(eq(attempts.organizationId, summary.organization.id));
  assert(attemptRows.length === 58, "the seed creates 58 Attempt projections");
  assert(
    attemptRows.every((row) => row.sessionId !== null && row.resultJson !== null && row.scoredAt !== null),
    "every demo Attempt is scored and linked to its Session",
  );
  const eventRows = await db.select().from(events).where(eq(events.organizationId, summary.organization.id));
  assert(eventRows.length > 58 * 3, "every demo Session has a multi-event, hash-chained log");
  const sampleEvents = await getSessionEvents(summary.organization.id, sessionRows[0].id);
  assert(verifyEventChain(sampleEvents).ok, "a seeded Session's Event chain verifies");
  assert(
    sampleEvents.some((event) => event.kind === "session_started") &&
      sampleEvents.some((event) => event.kind === "session_finished"),
    "the seeded Event log covers start and finish",
  );
  const validationRows = await db
    .select()
    .from(validations)
    .where(eq(validations.organizationId, summary.organization.id));
  assert(validationRows.length === 2, "the seed stores 2 Validation runs");
  assert(
    validationRows.every(
      (row) => row.status === "passed" && row.harnessVersion !== null && row.modelId !== null,
    ),
    "every seeded Validation is a settled run with harness and model provenance",
  );

  console.log("repeatable, scoped seed");
  const reseeded = await seedDemoData();
  assert(reseeded.attempts === 58, "re-running the seed does not duplicate Attempts");
  const questions = await listQuestions(summary.organization.id);
  assert(questions.length === 4, "re-running the seed leaves 4 Questions");
  assert((await listEmployees(summary.organization.id)).length === 66, "re-running the seed leaves 66 Employees");

  console.log("admin surfaces from Postgres");
  const dashboard = await buildDashboard(summary.organization.id, null);
  assert(dashboard.kpis.attempts === 58, "the dashboard sees all 58 seeded Attempts");
  assert(dashboard.functions.length === 4, "the dashboard groups by the 4 Functions");
  assert(dashboard.filteredFunction === null, "no Function filter is applied by default");
  const finance = await buildDashboard(summary.organization.id, "finance");
  assert(finance.kpis.attempts === 18, "the Finance filter narrows the dashboard to 18 Attempts");
  const summaries = await listQuestionSummaries(summary.organization.id);
  const it = summaries.find((entry) => entry.key === "it-json-incident-extraction");
  assert(it?.attempts === 20 && it.correctCount === 1, "the Question log summary counts Attempts and the answer key");
  const readyQuestion = questions.find((entry) => entry.key === "sales-northwind-risk-register");
  assert(
    readyQuestion !== undefined &&
      checkReadiness(readyQuestion, await getLatestValidation(summary.organization.id, readyQuestion.id)).status ===
        "ready",
    "readiness for the seeded Question resolves from the stored Validation",
  );
  assert(
    (await countAttempts(summary.organization.id, readyQuestion?.id ?? -1)) === 20,
    "attempt counts are read per scoped Question",
  );

  console.log("Organization scoping");
  const [otherOrganization] = await getDb()
    .insert(organizations)
    .values({ slug: "other-org", name: "Other Organization", createdAt: new Date().toISOString() })
    .returning();
  const [otherFunction] = await getDb()
    .insert(functions)
    .values({ organizationId: otherOrganization.id, slug: "sales", name: "Sales", sortOrder: 1 })
    .returning({ id: functions.id });
  const otherQuestion = await createQuestion(otherOrganization.id, {
    key: "other-org-question",
    functionId: otherFunction.id,
    title: "Other Organization Question",
    type: "open_ended",
    statement: "A question that belongs to another Organization.",
    desiredAnswer: "",
    timeLimitSeconds: 600,
    nRuns: 1,
    dimensionWeights: defaultWeights("open_ended"),
    fields: testFields(),
  });
  assert(otherQuestion.key === "other-org-question", "a Question can be created for another Organization");
  assert(
    (await getQuestionByKey(summary.organization.id, "other-org-question")) === null,
    "a Question from another Organization is not found",
  );
  assert(
    (await getQuestionByKey(otherOrganization.id, "sales-northwind-risk-register")) === null,
    "the demo Organization's Questions are not visible to another Organization",
  );
  assert(
    (await listFunctions(otherOrganization.id)).length === 1,
    "lists are scoped to the caller's Organization",
  );
  assert(
    (await listQuestions(summary.organization.id)).length === 4,
    "another Organization's Question does not leak into the demo Organization's list",
  );
  assert(
    (await listQuestions(otherOrganization.id)).length === 1,
    "the other Organization sees only its own Question",
  );
  let crossTenantAttemptRejected = false;
  try {
    await insertAttempt(summary.organization.id, {
      questionId: otherQuestion.id,
      employeeId: 1,
      promptText: "cross-tenant",
      selectedOptions: null,
      agentOutput: null,
      result: {},
      rubricSnapshot: {},
      weightedTotal: 0,
      outputScore: null,
      promptScore: null,
      tokenScore: null,
      timeScore: null,
      executionScore: null,
    });
  } catch {
    crossTenantAttemptRejected = true;
  }
  assert(crossTenantAttemptRejected, "an Attempt cannot be written against another Organization's Question");

  console.log("question writes");
  const demoFunctions = await listFunctions(summary.organization.id);
  const created = await createQuestion(summary.organization.id, {
    key: "persistence-write-probe",
    functionId: demoFunctions[0].id,
    title: "Persistence write probe",
    type: "multiple_choice",
    statement: "A probe Question for the repository write path.",
    desiredAnswer: "",
    timeLimitSeconds: 120,
    nRuns: 1,
    dimensionWeights: defaultWeights("multiple_choice"),
    fields: [],
    options: [
      { label: "A", text: "First", isCorrect: true },
      { label: "B", text: "Second", isCorrect: false },
    ],
  });
  assert(created.configHash.length === 64, "creating a Question stores a config hash");
  const updated = await updateQuestion(summary.organization.id, created.key, { title: "Persistence write probe v2" });
  assert(updated.title === "Persistence write probe v2", "updating a Question persists the change");
  assert(
    updated.configHash !== created.configHash,
    "a configuration change refreshes the config hash",
  );
  const deleted = await deleteQuestion(summary.organization.id, created.key);
  assert(deleted.deleted, "a Question without Attempts can be deleted");
  assert((await getQuestionByKey(summary.organization.id, created.key)) === null, "the deleted Question is gone");

  console.log("no SQLite runtime remains");
  assert(!fs.existsSync(path.join(process.cwd(), "src", "lib", "db.ts")), "the legacy SQLite module is deleted");
  // The G6 guard *mentions* the forbidden import in order to detect it; runtime
  // code must never reference it.
  const sqliteImports = sourceFiles(path.join(process.cwd(), "src"))
    .concat(sourceFiles(path.join(process.cwd(), "scripts")))
    .concat(sourceFiles(path.join(process.cwd(), "workers")))
    .filter((file) => !file.endsWith("test-persistence.ts"))
    .filter((file) => !file.endsWith("guard-legacy.ts") && !file.endsWith("test-legacy-guard.ts"))
    .filter((file) => fs.readFileSync(file, "utf8").includes("node:sqlite"));
  assert(sqliteImports.length === 0, `no source file imports node:sqlite (${sqliteImports.join(", ") || "none"})`);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(`\n✗ ${error instanceof Error ? error.stack ?? error.message : error}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
