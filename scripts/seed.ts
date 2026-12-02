/**
 * Rebuilds the demo dataset in Postgres from the committed fixture bundle.
 *
 * Offline and free: every Attempt is re-scored from a recorded fixture response,
 * never a live model call. Migrations are applied first, so a fresh database only
 * needs this one command after the Postgres stack is up.
 *
 * Usage: npm run seed
 */

import { closeDb } from "../src/lib/db/client";
import { runMigrations } from "../src/lib/db/migrate";
import { seedDemoData } from "../src/lib/seed";
import { EMPLOYEE_COUNTS } from "../src/lib/seed-content";

async function main(): Promise<void> {
  console.log("Applying Postgres migrations…");
  await runMigrations();

  console.log("Rebuilding the demo dataset…");
  const summary = await seedDemoData();

  console.log(`Seeded ${summary.functions} functions.`);
  console.log(`Seeded ${summary.employees} employees.`);
  console.log(`Seeded ${summary.questions} questions.`);
  console.log(`Seeded ${summary.validations} validation records.`);
  console.log(`Seeded ${summary.attempts} attempts.`);
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || "northstar-admin";
  console.log(`Seeded admin login: ${summary.adminEmail} / ${adminPassword} (demo only — change it for any real use).`);

  console.log("\nQuestion readiness:");
  for (const entry of summary.readiness) {
    const label = entry.state.status === "ready" ? "READY    " : "NOT READY";
    console.log(`  ${label}  ${entry.functionName.padEnd(11)} ${entry.key}  — ${entry.state.reason}`);
  }

  console.log(
    `\nDone. Organization "${summary.organization.name}" (${summary.organization.slug}), ` +
      `${summary.functions} functions, ${summary.employees} employees, ${summary.questions} questions, ` +
      `${summary.attempts} attempts.`,
  );
  console.log(
    `Employees per function: ${Object.entries(EMPLOYEE_COUNTS)
      .map(([key, value]) => `${key}:${value}`)
      .join(", ")}`,
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
