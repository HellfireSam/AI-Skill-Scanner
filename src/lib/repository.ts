import { getDb } from "./db";
import { sha256, stableStringify } from "./hash";
import { slugify } from "./question-config";
import type {
  DimensionWeights,
  McOption,
  QuestionRecord,
  QuestionType,
  RubricField,
  ValidationCaseResult,
  ValidationRecord,
} from "./types";

interface FunctionRow {
  id: number;
  slug: string;
  name: string;
  sort_order: number;
}

interface QuestionRow {
  id: number;
  key: string;
  function_id: number;
  title: string;
  type: QuestionType;
  statement: string;
  desired_answer: string;
  time_limit_seconds: number;
  n_runs: number;
  dimension_weights: string;
  config_hash: string;
  archived: number;
  created_at: string;
  updated_at: string;
  function_slug: string;
  function_name: string;
}

interface FieldRow {
  id: number;
  question_id: number;
  key: string;
  label: string;
  description: string;
  kind: RubricField["kind"];
  target: number;
  weight: number;
  dimension: RubricField["dimension"];
  sort_order: number;
}

interface OptionRow {
  id: number;
  question_id: number;
  label: string;
  text: string;
  is_correct: number;
  sort_order: number;
}

interface ValidationRow {
  id: number;
  question_id: number;
  config_hash: string;
  pipeline_hash: string;
  passed: number;
  results_json: string;
  created_at: string;
}

export interface QuestionSummaryRow {
  id: number;
  key: string;
  title: string;
  type: QuestionType;
  functionId: number;
  functionSlug: string;
  functionName: string;
  timeLimitSeconds: number;
  archived: boolean;
  attempts: number;
  avgTotal: number | null;
  correctCount: number;
}

export interface AttemptFact {
  functionSlug: string;
  functionName: string;
  employeeId: number;
  questionKey: string;
  questionTitle: string;
  type: QuestionType;
  weightedTotal: number;
  outputScore: number | null;
  promptScore: number | null;
  tokenScore: number | null;
  timeScore: number | null;
  executionScore: number | null;
  createdAt: string;
}

export function listFunctions(): FunctionRow[] {
  return getDb()
    .prepare("SELECT * FROM functions ORDER BY sort_order, id")
    .all() as unknown as FunctionRow[];
}

export function getFunctionById(id: number): FunctionRow | null {
  return (getDb().prepare("SELECT * FROM functions WHERE id = ?").get(id) as unknown as FunctionRow) ?? null;
}

export function getFunctionBySlug(slug: string): FunctionRow | null {
  return (
    (getDb().prepare("SELECT * FROM functions WHERE slug = ?").get(slug) as unknown as FunctionRow) ?? null
  );
}

export function insertFunction(slug: string, name: string, sortOrder: number): number {
  const result = getDb()
    .prepare("INSERT INTO functions (slug, name, sort_order) VALUES (?, ?, ?)")
    .run(slug, name, sortOrder);
  return Number(result.lastInsertRowid);
}

export function listEmployees() {
  return getDb()
    .prepare(
      "SELECT e.id, e.name, e.email, e.function_id, e.seniority, f.slug function_slug, f.name function_name FROM employees e JOIN functions f ON f.id = e.function_id ORDER BY f.sort_order, e.name",
    )
    .all() as unknown as {
    id: number;
    name: string;
    email: string;
    function_id: number;
    seniority: string;
    function_slug: string;
    function_name: string;
  }[];
}

export function insertEmployee(name: string, email: string, functionId: number, seniority: string): number {
  const result = getDb()
    .prepare("INSERT INTO employees (name, email, function_id, seniority) VALUES (?, ?, ?, ?)")
    .run(name, email, functionId, seniority);
  return Number(result.lastInsertRowid);
}

export function getFields(questionId: number): RubricField[] {
  const rows = getDb()
    .prepare("SELECT * FROM rubric_fields WHERE question_id = ? ORDER BY sort_order, id")
    .all(questionId) as unknown as FieldRow[];
  return rows.map((row) => ({
    key: row.key,
    label: row.label,
    description: row.description,
    kind: row.kind,
    target: row.target,
    weight: row.weight,
    dimension: row.dimension,
    sortOrder: row.sort_order,
  }));
}

export function getOptions(questionId: number): McOption[] {
  const rows = getDb()
    .prepare("SELECT * FROM mc_options WHERE question_id = ? ORDER BY sort_order, id")
    .all(questionId) as unknown as OptionRow[];
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    text: row.text,
    isCorrect: row.is_correct === 1,
    sortOrder: row.sort_order,
  }));
}

function questionRowToRecord(row: QuestionRow): QuestionRecord {
  return {
    id: row.id,
    key: row.key,
    functionId: row.function_id,
    functionSlug: row.function_slug,
    functionName: row.function_name,
    title: row.title,
    type: row.type,
    statement: row.statement,
    desiredAnswer: row.desired_answer,
    timeLimitSeconds: row.time_limit_seconds,
    nRuns: row.n_runs,
    dimensionWeights: JSON.parse(row.dimension_weights) as DimensionWeights,
    configHash: row.config_hash,
    archived: row.archived === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    fields: getFields(row.id),
    options: getOptions(row.id),
  };
}

export function getQuestionByKey(key: string): QuestionRecord | null {
  const row = getDb()
    .prepare(
      `SELECT q.*, f.slug AS function_slug, f.name AS function_name
       FROM questions q JOIN functions f ON f.id = q.function_id
       WHERE q.key = ?`,
    )
    .get(key) as unknown as QuestionRow | undefined;
  return row ? questionRowToRecord(row) : null;
}

export function listQuestions(): QuestionRecord[] {
  const rows = getDb()
    .prepare(
      `SELECT q.*, f.slug AS function_slug, f.name AS function_name
       FROM questions q JOIN functions f ON f.id = q.function_id
       ORDER BY f.sort_order, q.created_at`,
    )
    .all() as unknown as QuestionRow[];
  return rows.map(questionRowToRecord);
}

export function listQuestionSummaries(): QuestionSummaryRow[] {
  const rows = getDb()
    .prepare(
      `SELECT q.id, q.key, q.title, q.type, q.function_id, f.slug AS function_slug, f.name AS function_name,
              q.time_limit_seconds, q.archived,
              COUNT(a.id) AS attempts, AVG(a.weighted_total) AS avg_total,
              (SELECT COUNT(*) FROM mc_options o WHERE o.question_id = q.id AND o.is_correct = 1) AS correct_count
       FROM questions q
       JOIN functions f ON f.id = q.function_id
       LEFT JOIN attempts a ON a.question_id = q.id
       GROUP BY q.id
       ORDER BY f.sort_order, q.created_at`,
    )
    .all() as unknown as {
    id: number;
    key: string;
    title: string;
    type: QuestionType;
    function_id: number;
    function_slug: string;
    function_name: string;
    time_limit_seconds: number;
    archived: number;
    attempts: number;
    avg_total: number | null;
    correct_count: number;
  }[];
  return rows.map((row) => ({
    id: row.id,
    key: row.key,
    title: row.title,
    type: row.type,
    functionId: row.function_id,
    functionSlug: row.function_slug,
    functionName: row.function_name,
    timeLimitSeconds: row.time_limit_seconds,
    archived: row.archived === 1,
    attempts: row.attempts,
    avgTotal: row.avg_total,
    correctCount: Number(row.correct_count ?? 0),
  }));
}

export function computeConfigHash(record: {
  title: string;
  statement: string;
  desiredAnswer: string;
  type: QuestionType;
  functionId: number;
  timeLimitSeconds: number;
  nRuns: number;
  dimensionWeights: DimensionWeights;
  fields: RubricField[];
  options: McOption[];
}): string {
  const payload = {
    title: record.title,
    statement: record.statement,
    desiredAnswer: record.desiredAnswer,
    type: record.type,
    functionId: record.functionId,
    timeLimitSeconds: record.timeLimitSeconds,
    nRuns: record.nRuns,
    dimensionWeights: record.dimensionWeights,
    fields: [...record.fields]
      .map((field) => ({
        key: field.key,
        label: field.label,
        description: field.description,
        kind: field.kind,
        target: field.target,
        weight: field.weight,
        dimension: field.dimension,
      }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)),
    options: [...record.options]
      .map((option) => ({ label: option.label, text: option.text, isCorrect: option.isCorrect }))
      .sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)),
  };
  return sha256(stableStringify(payload));
}

export function refreshConfigHash(questionId: number): string {
  const row = getDb()
    .prepare(
      `SELECT q.*, f.slug AS function_slug, f.name AS function_name
       FROM questions q JOIN functions f ON f.id = q.function_id WHERE q.id = ?`,
    )
    .get(questionId) as unknown as QuestionRow;
  const record = questionRowToRecord(row);
  const hash = computeConfigHash(record);
  getDb().prepare("UPDATE questions SET config_hash = ? WHERE id = ?").run(hash, questionId);
  return hash;
}

export function generateUniqueKey(title: string): string {
  const base = slugify(title);
  let candidate = base;
  let n = 2;
  const exists = (key: string) =>
    getDb().prepare("SELECT 1 FROM questions WHERE key = ?").get(key) !== undefined;
  while (exists(candidate)) {
    candidate = `${base}-${n}`;
    n += 1;
  }
  return candidate;
}

export interface QuestionWriteInput {
  key?: string;
  functionId: number;
  title: string;
  type: QuestionType;
  statement: string;
  desiredAnswer: string;
  timeLimitSeconds: number;
  nRuns: number;
  dimensionWeights: DimensionWeights;
  fields: RubricField[];
  options?: { label: string; text: string; isCorrect: boolean }[];
}

export function createQuestion(input: QuestionWriteInput): QuestionRecord {
  const now = new Date().toISOString();
  const key = input.key && input.key.trim() ? input.key.trim() : generateUniqueKey(input.title);
  const existing = getDb().prepare("SELECT 1 FROM questions WHERE key = ?").get(key);
  if (existing) throw new Error(`Question key "${key}" already exists.`);
  const result = getDb()
    .prepare(
      `INSERT INTO questions
        (key, function_id, title, type, statement, desired_answer, time_limit_seconds, n_runs, dimension_weights, config_hash, archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, ?, ?)`,
    )
    .run(
      key,
      input.functionId,
      input.title,
      input.type,
      input.statement,
      input.desiredAnswer,
      input.timeLimitSeconds,
      input.nRuns,
      JSON.stringify(input.dimensionWeights),
      now,
      now,
    );
  const questionId = Number(result.lastInsertRowid);
  writeFields(questionId, input.fields);
  writeOptions(questionId, input.options ?? []);
  refreshConfigHash(questionId);
  const created = getQuestionByKey(key);
  if (!created) throw new Error("Failed to create question");
  return created;
}

function writeFields(questionId: number, fields: RubricField[]): void {
  getDb().prepare("DELETE FROM rubric_fields WHERE question_id = ?").run(questionId);
  const stmt = getDb().prepare(
    `INSERT INTO rubric_fields (question_id, key, label, description, kind, target, weight, dimension, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  fields.forEach((field, index) => {
    stmt.run(
      questionId,
      field.key,
      field.label,
      field.description,
      field.kind,
      field.target,
      field.weight,
      field.dimension,
      index,
    );
  });
}

function writeOptions(
  questionId: number,
  options: { label: string; text: string; isCorrect: boolean }[],
): void {
  getDb().prepare("DELETE FROM mc_options WHERE question_id = ?").run(questionId);
  const stmt = getDb().prepare(
    "INSERT INTO mc_options (question_id, label, text, is_correct, sort_order) VALUES (?, ?, ?, ?, ?)",
  );
  options.forEach((option, index) => {
    stmt.run(questionId, option.label, option.text, option.isCorrect ? 1 : 0, index);
  });
}

export function updateQuestion(
  key: string,
  patch: Partial<QuestionWriteInput> & { archived?: boolean },
): QuestionRecord {
  const existing = getQuestionByKey(key);
  if (!existing) throw new Error(`Question ${key} not found`);
  const now = new Date().toISOString();
  getDb()
    .prepare(
      `UPDATE questions SET
        function_id = ?, title = ?, type = ?, statement = ?, desired_answer = ?,
        time_limit_seconds = ?, n_runs = ?, dimension_weights = ?, archived = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(
      patch.functionId ?? existing.functionId,
      patch.title ?? existing.title,
      patch.type ?? existing.type,
      patch.statement ?? existing.statement,
      patch.desiredAnswer ?? existing.desiredAnswer,
      patch.timeLimitSeconds ?? existing.timeLimitSeconds,
      patch.nRuns ?? existing.nRuns,
      JSON.stringify(patch.dimensionWeights ?? existing.dimensionWeights),
      (patch.archived ?? existing.archived) ? 1 : 0,
      now,
      existing.id,
    );
  if (patch.fields) writeFields(existing.id, patch.fields);
  if (patch.options) writeOptions(existing.id, patch.options);
  refreshConfigHash(existing.id);
  const updated = getQuestionByKey(key);
  if (!updated) throw new Error("Failed to update question");
  return updated;
}

export function deleteQuestion(key: string): { deleted: boolean; reason?: string } {
  const question = getQuestionByKey(key);
  if (!question) return { deleted: false, reason: "Question not found." };
  const attempts = countAttempts(question.id);
  if (attempts > 0) {
    return { deleted: false, reason: "Question has recorded attempts and can only be archived." };
  }
  getDb().prepare("DELETE FROM questions WHERE id = ?").run(question.id);
  return { deleted: true };
}

export function deleteQuestionForce(key: string): { deleted: boolean; deletedAttempts: number; reason?: string } {
  const question = getQuestionByKey(key);
  if (!question) return { deleted: false, deletedAttempts: 0, reason: "Question not found." };
  const attempts = countAttempts(question.id);
  const db = getDb();
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM attempts WHERE question_id = ?").run(question.id);
    db.prepare("DELETE FROM questions WHERE id = ?").run(question.id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    return { deleted: false, deletedAttempts: 0, reason: (error as Error).message };
  }
  return { deleted: true, deletedAttempts: attempts };
}

export function countAttempts(questionId: number): number {
  const row = getDb()
    .prepare("SELECT COUNT(*) AS c FROM attempts WHERE question_id = ?")
    .get(questionId) as unknown as { c: number };
  return Number(row.c);
}

export function getLatestValidation(questionId: number): ValidationRecord | null {
  const row = getDb()
    .prepare("SELECT * FROM validations WHERE question_id = ? ORDER BY id DESC LIMIT 1")
    .get(questionId) as unknown as ValidationRow | undefined;
  if (!row) return null;
  return {
    id: row.id,
    questionId: row.question_id,
    configHash: row.config_hash,
    pipelineHash: row.pipeline_hash,
    passed: row.passed === 1,
    results: JSON.parse(row.results_json) as ValidationCaseResult[],
    createdAt: row.created_at,
  };
}

export function insertValidation(input: {
  questionId: number;
  configHash: string;
  pipelineHash: string;
  passed: boolean;
  results: ValidationCaseResult[];
  createdAt?: string;
}): ValidationRecord {
  const createdAt = input.createdAt ?? new Date().toISOString();
  const result = getDb()
    .prepare(
      `INSERT INTO validations (question_id, config_hash, pipeline_hash, passed, results_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.questionId,
      input.configHash,
      input.pipelineHash,
      input.passed ? 1 : 0,
      JSON.stringify(input.results),
      createdAt,
    );
  return {
    id: Number(result.lastInsertRowid),
    questionId: input.questionId,
    configHash: input.configHash,
    pipelineHash: input.pipelineHash,
    passed: input.passed,
    results: input.results,
    createdAt,
  };
}

export function insertAttempt(input: {
  questionId: number;
  employeeId: number;
  promptText: string | null;
  selectedOptions: number[] | null;
  agentOutput: string | null;
  result: unknown;
  rubricSnapshot: unknown;
  weightedTotal: number;
  outputScore: number | null;
  promptScore: number | null;
  tokenScore: number | null;
  timeScore: number | null;
  executionScore: number | null;
  createdAt?: string;
}): number {
  const createdAt = input.createdAt ?? new Date().toISOString();
  const result = getDb()
    .prepare(
      `INSERT INTO attempts
        (question_id, employee_id, prompt_text, selected_options, agent_output, result_json, rubric_snapshot,
         weighted_total, output_score, prompt_score, token_score, time_score, execution_score, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.questionId,
      input.employeeId,
      input.promptText,
      input.selectedOptions ? JSON.stringify(input.selectedOptions) : null,
      input.agentOutput,
      JSON.stringify(input.result),
      JSON.stringify(input.rubricSnapshot),
      input.weightedTotal,
      input.outputScore,
      input.promptScore,
      input.tokenScore,
      input.timeScore,
      input.executionScore,
      createdAt,
    );
  return Number(result.lastInsertRowid);
}

export function listAttemptFacts(): AttemptFact[] {
  const rows = getDb()
    .prepare(
      `SELECT f.slug AS function_slug, f.name AS function_name, a.employee_id, q.key AS question_key,
              q.title AS question_title, q.type, a.weighted_total, a.output_score, a.prompt_score,
              a.token_score, a.time_score, a.execution_score, a.created_at
       FROM attempts a
       JOIN questions q ON q.id = a.question_id
       JOIN functions f ON f.id = q.function_id
       ORDER BY a.created_at`,
    )
    .all() as unknown as {
    function_slug: string;
    function_name: string;
    employee_id: number;
    question_key: string;
    question_title: string;
    type: QuestionType;
    weighted_total: number;
    output_score: number | null;
    prompt_score: number | null;
    token_score: number | null;
    time_score: number | null;
    execution_score: number | null;
    created_at: string;
  }[];
  return rows.map((row) => ({
    functionSlug: row.function_slug,
    functionName: row.function_name,
    employeeId: row.employee_id,
    questionKey: row.question_key,
    questionTitle: row.question_title,
    type: row.type,
    weightedTotal: row.weighted_total,
    outputScore: row.output_score,
    promptScore: row.prompt_score,
    tokenScore: row.token_score,
    timeScore: row.time_score,
    executionScore: row.execution_score,
    createdAt: row.created_at,
  }));
}

export function getAttemptById(id: number): unknown | null {
  const row = getDb().prepare("SELECT result_json FROM attempts WHERE id = ?").get(id) as unknown as
    | { result_json: string }
    | undefined;
  return row ? JSON.parse(row.result_json) : null;
}

export function counts(): { functions: number; employees: number; questions: number; attempts: number } {
  const query = (table: string) =>
    Number((getDb().prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as unknown as { c: number }).c);
  return {
    functions: query("functions"),
    employees: query("employees"),
    questions: query("questions"),
    attempts: query("attempts"),
  };
}
