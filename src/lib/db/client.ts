/**
 * Postgres connection and Drizzle client.
 *
 * The pool is created lazily so `next build` never needs a live database. A
 * global singleton keeps the dev server's hot reload from leaking pools.
 */

import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { loadServerConfig } from "./config";
import * as schema from "./schema";

export type AppDatabase = NodePgDatabase<typeof schema>;

interface DatabaseState {
  url: string;
  pool: Pool;
  db: AppDatabase;
}

const globalForDb = globalThis as unknown as { __pfePostgres?: DatabaseState };

export function getPool(): Pool {
  const state = ensureState();
  return state.pool;
}

export function getDb(): AppDatabase {
  const state = ensureState();
  return state.db;
}

function ensureState(): DatabaseState {
  const config = loadServerConfig();
  const existing = globalForDb.__pfePostgres;
  if (existing && existing.url === config.databaseUrl) return existing;
  if (existing) {
    // Configuration changed in-process (tests); retire the old pool.
    void existing.pool.end().catch(() => undefined);
  }
  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: config.databasePoolMax,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    application_name: "prompting-fluency-evaluation",
  });
  const db = drizzle(pool, { schema });
  const state: DatabaseState = { url: config.databaseUrl, pool, db };
  globalForDb.__pfePostgres = state;
  return state;
}

export interface DatabaseHealth {
  ok: boolean;
  latencyMs: number;
  error?: string;
}

/** Round-trips a trivial query so the health endpoint reports real connectivity. */
export async function checkDatabase(): Promise<DatabaseHealth> {
  const startedAt = Date.now();
  try {
    await getPool().query("select 1 as ok");
    return { ok: true, latencyMs: Date.now() - startedAt };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function closeDb(): Promise<void> {
  const state = globalForDb.__pfePostgres;
  if (!state) return;
  globalForDb.__pfePostgres = undefined;
  await state.pool.end();
}
