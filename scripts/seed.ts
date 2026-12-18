/**
 * Rebuilds the demo dataset in Postgres from the committed fixture bundle.
 *
 * Offline and free: every Attempt is re-scored from a recorded fixture response,
 * never a live model call. Migrations are applied first, so a fresh database only
 * needs this one command after the Postgres stack is up.
 *
 * The seed profile is explicit:
 *   npm run seed            # the supplied nine-Question pack in four Assessments
 *   npm run seed:full       # the same plus the 134-question MCQ bank
 *   tsx scripts/seed.ts --profile=full   # the same, spelled out
 *   tsx scripts/seed.ts --profile=legacy-pilot   # test-only frozen fixture stack
 */

import { closeDb } from "../src/lib/db/client";
import { runMigrations } from "../src/lib/db/migrate";
import { seedDemoData } from "../src/lib/seed";
import {
  DEFAULT_SEED_PROFILE,
  SEED_DEPARTMENTS,
  SEED_FUNCTIONS,
  type SeedProfile,
} from "../src/lib/seed-content";

function parseSeedProfile(argv: string[]): SeedProfile {
  const fullFlag = argv.includes("--full");
  const profileFlag = argv.find((arg) => arg.startsWith("--profile="));
  if (fullFlag && profileFlag) {
    throw new Error("Pass either --full or --profile=<pilot|full>, not both.");
  }
  if (fullFlag) return "full";
  if (profileFlag) {
    const value = profileFlag.slice("--profile=".length);
    // `legacy`/`legacy-pilot` are test-only frozen fixture profiles; the e2e
    // acceptance stack uses `legacy-pilot` while feature suites still need the
    // old rich demo Questions. The shipped demo profiles are `pilot` and `full`.
    if (value === "pilot" || value === "full" || value === "legacy" || value === "legacy-pilot") return value;
    throw new Error(`Unknown seed profile "${value}". Use --profile=pilot, --profile=full or a test-only legacy profile.`);
  }
  return DEFAULT_SEED_PROFILE;
}

async function main(): Promise<void> {
  const profile = parseSeedProfile(process.argv.slice(2));
  console.log("Applying Postgres migrations…");
  await runMigrations();

  console.log(`Rebuilding the demo dataset (${profile} profile)…`);
  const summary = await seedDemoData({ profile });
  if (summary.profile !== profile) {
    throw new Error(`The seed reported profile "${summary.profile}" but "${profile}" was requested.`);
  }

  console.log(`Seed profile: ${summary.profile}`);
  console.log(`Seeded ${summary.functions} functions.`);
  console.log(`Seeded ${summary.departments} departments.`);
  console.log(`Seeded ${summary.employees} employees.`);
  console.log(`Seeded ${summary.questions} questions.`);
  console.log(`Seeded ${summary.validations} validation records.`);
  console.log(`Seeded ${summary.attempts} per-Question Session records (engine attempts rows).`);
  console.log(`Seeded ${summary.assessmentAttempts} Assessment-level Attempts.`);
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || "admin";
  console.log(`Seeded admin login: ${summary.adminEmail} / ${adminPassword} (demo only — change it for any real use).`);
  const reviewEmails = [process.env.REVIEW_EMPLOYEE_EMAIL, process.env.REVIEW_IT_EMPLOYEE_EMAIL]
    .map((email) => (email ?? "").trim())
    .filter((email) => email.length > 0);
  if (reviewEmails.length > 0) {
    console.log(`Seeded review employee logins: ${reviewEmails.join(", ")} (passwords from REVIEW_* environment).`);
  }

  console.log("\nQuestion readiness:");
  for (const entry of summary.readiness) {
    const label = entry.state.status === "ready" ? "READY    " : "NOT READY";
    console.log(`  ${label}  ${entry.functionName.padEnd(11)} ${entry.key}  — ${entry.state.reason}`);
  }

  console.log(
    `\nDone (${summary.profile} profile). Organization "${summary.organization.name}" (${summary.organization.slug}), ` +
      `${summary.functions} functions, ${summary.departments} departments, ${summary.employees} employees, ` +
      `${summary.questions} questions, ${summary.attempts} per-Question Session records, ` +
      `${summary.assessmentAttempts} Assessment-level Attempts.`,
  );
  console.log(
    `Employees per function: ${SEED_FUNCTIONS.map((fn) => {
      const count = SEED_DEPARTMENTS.filter((department) => department.functionSlug === fn.slug).reduce(
        (sum, department) => sum + department.employeeCount,
        0,
      );
      return `${fn.slug}:${count}`;
    }).join(", ")}`,
  );
  console.log(
    `Employees per department: ${SEED_DEPARTMENTS.map(
      (department) => `${department.slug}:${department.employeeCount}`,
    ).join(", ")}`,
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
