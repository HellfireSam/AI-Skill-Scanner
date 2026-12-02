import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getDbPath } from "./env";

declare global {
  // eslint-disable-next-line no-var
  var __pfeDb: DatabaseSync | undefined;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS functions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  function_id INTEGER NOT NULL REFERENCES functions(id),
  seniority TEXT NOT NULL DEFAULT 'Mid'
);

CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  function_id INTEGER NOT NULL REFERENCES functions(id),
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('open_ended','multiple_choice')),
  statement TEXT NOT NULL DEFAULT '',
  desired_answer TEXT NOT NULL DEFAULT '',
  time_limit_seconds INTEGER NOT NULL DEFAULT 600,
  n_runs INTEGER NOT NULL DEFAULT 1,
  dimension_weights TEXT NOT NULL,
  config_hash TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mc_options (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  text TEXT NOT NULL,
  is_correct INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rubric_fields (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK (kind IN ('count_at_least','count_at_most','boolean')),
  target REAL NOT NULL DEFAULT 0,
  weight REAL NOT NULL DEFAULT 1,
  dimension TEXT NOT NULL CHECK (dimension IN ('output','prompt')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE(question_id, key)
);

CREATE TABLE IF NOT EXISTS validations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  config_hash TEXT NOT NULL,
  pipeline_hash TEXT NOT NULL,
  passed INTEGER NOT NULL,
  results_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES questions(id),
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  prompt_text TEXT,
  selected_options TEXT,
  agent_output TEXT,
  result_json TEXT NOT NULL,
  rubric_snapshot TEXT NOT NULL,
  weighted_total REAL NOT NULL,
  output_score REAL,
  prompt_score REAL,
  token_score REAL,
  time_score REAL,
  execution_score REAL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attempts_question ON attempts(question_id);
CREATE INDEX IF NOT EXISTS idx_attempts_employee ON attempts(employee_id);
CREATE INDEX IF NOT EXISTS idx_validations_question ON validations(question_id);
`;

function migrate(db: DatabaseSync): void {
  db.exec(SCHEMA);
}

export function getDb(): DatabaseSync {
  if (globalThis.__pfeDb) return globalThis.__pfeDb;
  const dbPath = getDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  migrate(db);
  globalThis.__pfeDb = db;
  return db;
}

/** Drop and recreate the database file. Used by the seed script. */
export function resetDb(): DatabaseSync {
  const dbPath = getDbPath();
  if (globalThis.__pfeDb) {
    try {
      globalThis.__pfeDb.close();
    } catch {
      // ignore
    }
    globalThis.__pfeDb = undefined;
  }
  for (const suffix of ["", "-wal", "-shm"]) {
    const file = `${dbPath}${suffix}`;
    if (fs.existsSync(file)) fs.rmSync(file, { force: true });
  }
  return getDb();
}
