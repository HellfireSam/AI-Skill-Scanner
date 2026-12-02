/**
 * Applies the versioned Drizzle migrations to the configured Postgres database.
 * Deploy step: run before starting web or worker. Repeatable: an already-current
 * database is a no-op.
 *
 * Usage: npm run db:migrate
 */

import { closeDb } from "../src/lib/db/client";
import { runMigrations } from "../src/lib/db/migrate";

async function main(): Promise<void> {
  await runMigrations();
  console.log("Postgres migrations applied.");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
