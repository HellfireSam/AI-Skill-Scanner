/**
 * Drizzle migration runner. Migrations are versioned SQL files in `drizzle/`,
 * applied by `npm run db:migrate` as a deploy step before the app starts.
 */

import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { AppDatabase } from "./client";
import { getDb } from "./client";

export const MIGRATIONS_FOLDER = path.join(process.cwd(), "drizzle");

export async function runMigrations(db: AppDatabase = getDb()): Promise<void> {
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
}
