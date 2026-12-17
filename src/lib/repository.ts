/**
 * Organization-scoped Postgres repository.
 *
 * Every read and write takes an `organizationId` and filters on it, so a route
 * handler cannot accidentally read another tenant's data by forgetting a filter:
 * the tenancy condition lives in the data access layer (ADR-0010). The active
 * Organization is resolved once per request from the authenticated Auth.js
 * session (`src/lib/auth/`) and never accepted from the caller.
 */

import { randomInt } from "node:crypto";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { getDb, type AppDatabase } from "./db/client";
import {
  assessmentAttempts,
  assessmentQuestions,
  assessments,
  attempts,
  departments,
  employees,
  events,
  functions,
  mcOptions,
  questionAssets,
  questionConfigurations,
  questions,
  rubricFields,
  sessions,
  turns,
  usageRecords,
  validations,
  type QuestionAssetRow,
  type QuestionConfigurationRow,
  type ValidationRow,
} from "./db/schema";
import type { CostSnapshot, UsageActivity, UsageRecordFact } from "./cost";
import { orderingOptionIds } from "./ordering";
import { sha256 } from "./hash";
import { slugify } from "./question-config";
import { loadCustomJudge } from "./developer-material";
import { conversationInstrumentDefaults } from "./conversation-instrument";
import { resolveMaterialItems } from "./material-items";
import { configurationReferenceAssetIds } from "./reference-attachments";
import { normaliseProblemStatementReferences } from "./conversation-template";
import { assertModelSupportsCapabilities } from "./provider/catalog";
import { hasImageInAgentContext } from "./material-images";
import {
  EMPTY_QUESTION_LOG_FILTERS,
  questionLogKeywordPattern,
  type QuestionLogFilters,
} from "./question-log";
import { assertRegisteredSkills } from "./skills/registry";
import {
  buildDeveloperMaterial,
  computeConfigurationHash,
  computeHarnessHash,
  computeMaterialHash,
  configurationSnapshot,
  defaultConfigurationFor,
  normaliseEgressPolicy,
  normaliseGuardrailPolicy,
  normaliseScreeningPolicy,
  shellOf,
  upgradeLegacyMaterials,
} from "./question-configuration";
import { legacyEffectiveWeights, parseEffectiveWeightsJson } from "./validation-weights";
import type {
  AttemptAggregation,
  AttemptScoreFact,
  PeerAttemptFact,
  ConversationGoldenExpectations,
  DimensionWeights,
  MaterialItem,
  McOption,
  QuestionCapabilities,
  QuestionAssetExtraction,
  QuestionAssetRecord,
  EffectiveQuestionConfiguration,
  QuestionConfigurationDocument,
  QuestionConfigurationSnapshot,
  QuestionInstrumentShell,
  QuestionRecord,
  QuestionType,
  RubricField,
  SettledValidationResult,
  ValidationCaseResult,
  ValidationFingerprint,
  EgressPolicy,
  GuardrailPolicy,
  ValidationRecord,
  ValidationStatus,
} from "./types";
import {
  clampMaxAttempts,
  type AllowCopySettings,
  DEFAULT_ALLOW_COPY,
  DEFAULT_CAPABILITIES,
  resolveAllowCopy,
  isAnswerKeyQuestionType,
  isWeightedQuestionType,
  DEFAULT_GUARDRAIL_POLICY,
  DEFAULT_EGRESS_POLICY,
  guardrailPolicyFromScreening,
  normaliseAttemptAggregation,
  normaliseCapabilities,
} from "./types";

/** A Drizzle transaction from the app database, so helpers can run inside one. */
type Transaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];
type Executor = AppDatabase | Transaction;

export interface FunctionRecord {
  id: number;
  organizationId: number;
  slug: string;
  name: string;
  sortOrder: number;
}

/** A Department is the unit within a Function that an Employee belongs to. */
export interface DepartmentRecord {
  id: number;
  organizationId: number;
  functionId: number;
  slug: string;
  name: string;
  sortOrder: number;
}

export interface EmployeeRecord {
  id: number;
  name: string;
  email: string;
  functionId: number;
  departmentId: number;
  /** The employee's authored job title (#234). */
  jobTitle: string;
  functionSlug: string;
  functionName: string;
  departmentSlug: string;
  departmentName: string;
}

export interface QuestionSummaryRow {
  id: number;
  key: string;
  title: string;
  type: QuestionType;
  functionId: number | null;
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
  createdAt: string;
}

function mapFunctionRow(row: typeof functions.$inferSelect): FunctionRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    slug: row.slug,
    name: row.name,
    sortOrder: row.sortOrder,
  };
}

export async function listFunctions(organizationId: number): Promise<FunctionRecord[]> {
  const rows = await getDb()
    .select()
    .from(functions)
    .where(eq(functions.organizationId, organizationId))
    .orderBy(asc(functions.sortOrder), asc(functions.id));
  return rows.map(mapFunctionRow);
}

export async function getFunctionById(organizationId: number, id: number): Promise<FunctionRecord | null> {
  const rows = await getDb()
    .select()
    .from(functions)
    .where(and(eq(functions.organizationId, organizationId), eq(functions.id, id)))
    .limit(1);
  return rows[0] ? mapFunctionRow(rows[0]) : null;
}

export async function getFunctionBySlug(organizationId: number, slug: string): Promise<FunctionRecord | null> {
  const rows = await getDb()
    .select()
    .from(functions)
    .where(and(eq(functions.organizationId, organizationId), eq(functions.slug, slug)))
    .limit(1);
  return rows[0] ? mapFunctionRow(rows[0]) : null;
}

export async function insertFunction(
  organizationId: number,
  slug: string,
  name: string,
  sortOrder: number,
): Promise<number> {
  const [row] = await getDb()
    .insert(functions)
    .values({ organizationId, slug, name, sortOrder })
    .returning({ id: functions.id });
  return row.id;
}

function mapDepartmentRow(row: typeof departments.$inferSelect): DepartmentRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    functionId: row.functionId,
    slug: row.slug,
    name: row.name,
    sortOrder: row.sortOrder,
  };
}

/**
 * Every Department in the Organization, in Function order and then Department
 * order, so a caller can render the Function → Department hierarchy directly.
 */
export async function listDepartments(organizationId: number): Promise<DepartmentRecord[]> {
  const rows = await getDb()
    .select({ department: departments })
    .from(departments)
    .innerJoin(functions, eq(functions.id, departments.functionId))
    .where(eq(departments.organizationId, organizationId))
    .orderBy(asc(functions.sortOrder), asc(departments.sortOrder), asc(departments.id));
  return rows.map((row) => mapDepartmentRow(row.department));
}

export async function getDepartmentById(
  organizationId: number,
  id: number,
): Promise<DepartmentRecord | null> {
  const rows = await getDb()
    .select()
    .from(departments)
    .where(and(eq(departments.organizationId, organizationId), eq(departments.id, id)))
    .limit(1);
  return rows[0] ? mapDepartmentRow(rows[0]) : null;
}

/** The Function's first Department in sort order; the fallback for a caller that names no Department. */
export async function getFirstDepartmentForFunction(
  organizationId: number,
  functionId: number,
): Promise<DepartmentRecord | null> {
  const rows = await getDb()
    .select()
    .from(departments)
    .where(and(eq(departments.organizationId, organizationId), eq(departments.functionId, functionId)))
    .orderBy(asc(departments.sortOrder), asc(departments.id))
    .limit(1);
  return rows[0] ? mapDepartmentRow(rows[0]) : null;
}

export async function insertDepartment(
  organizationId: number,
  functionId: number,
  slug: string,
  name: string,
  sortOrder: number,
): Promise<number> {
  const scopedFunction = await getFunctionById(organizationId, functionId);
  if (!scopedFunction) throw new Error("Function not found in this Organization.");
  const [row] = await getDb()
    .insert(departments)
    .values({ organizationId, functionId, slug, name, sortOrder })
    .returning({ id: departments.id });
  return row.id;
}

function employeeSelection() {
  return {
    id: employees.id,
    name: employees.name,
    email: employees.email,
    functionId: employees.functionId,
    departmentId: employees.departmentId,
    jobTitle: employees.jobTitle,
    functionSlug: functions.slug,
    functionName: functions.name,
    departmentSlug: departments.slug,
    departmentName: departments.name,
  };
}

export async function listEmployees(organizationId: number): Promise<EmployeeRecord[]> {
  return getDb()
    .select(employeeSelection())
    .from(employees)
    .innerJoin(functions, eq(functions.id, employees.functionId))
    .innerJoin(departments, eq(departments.id, employees.departmentId))
    .where(eq(employees.organizationId, organizationId))
    .orderBy(asc(functions.sortOrder), asc(employees.name));
}

export async function getEmployeeById(
  organizationId: number,
  id: number,
): Promise<EmployeeRecord | null> {
  const rows = await getDb()
    .select(employeeSelection())
    .from(employees)
    .innerJoin(functions, eq(functions.id, employees.functionId))
    .innerJoin(departments, eq(departments.id, employees.departmentId))
    .where(and(eq(employees.organizationId, organizationId), eq(employees.id, id)))
    .limit(1);
  return rows[0] ?? null;
}

export async function insertEmployee(
  organizationId: number,
  name: string,
  email: string,
  functionId: number,
  departmentId: number,
  jobTitle: string,
): Promise<number> {
  const scopedFunction = await getFunctionById(organizationId, functionId);
  if (!scopedFunction) throw new Error("Function not found in this Organization.");
  const scopedDepartment = await getDepartmentById(organizationId, departmentId);
  if (!scopedDepartment) throw new Error("Department not found in this Organization.");
  if (scopedDepartment.functionId !== functionId) {
    throw new Error("The Department does not belong to the Employee's Function.");
  }
  const [row] = await getDb()
    .insert(employees)
    .values({ organizationId, name, email, functionId, departmentId, jobTitle })
    .returning({ id: employees.id });
  return row.id;
}

async function insertFields(executor: Executor, questionId: number, fields: RubricField[]): Promise<void> {
  if (fields.length === 0) return;
  await executor.insert(rubricFields).values(
    fields.map((field, index) => ({
      questionId,
      key: field.key,
      label: field.label,
      description: field.description,
      kind: field.kind,
      target: field.target,
      weight: field.weight,
      dimension: field.dimension,
      questionGuidance: field.guidance ?? null,
      behaviour: field.behaviour ?? null,
      sortOrder: index,
    })),
  );
}

/**
 * An Ordering Question's option rows are inserted in a random order so their
 * database ids cannot be sorted back into the authored answer-key order (#402).
 * `sortOrder` still carries the authored top-to-bottom key order; the ids are
 * storage identity only. A deterministic rotation is the fallback if the random
 * shuffle ever lands on the authored order.
 */
function orderingOptionInsertionOrder<
  T extends { label: string; text: string; isCorrect: boolean; sortOrder: number },
>(options: readonly T[]): T[] {
  if (options.length < 2) return [...options];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const shuffled = [...options];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const swap = randomInt(index + 1);
      [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
    }
    if (!shuffled.every((option, index) => option === options[index])) return shuffled;
  }
  return [...options.slice(1), options[0]];
}

async function insertOptions(
  executor: Executor,
  questionId: number,
  options: { label: string; text: string; isCorrect: boolean }[],
  shuffleForOrdering = false,
): Promise<void> {
  if (options.length === 0) return;
  const authored = options.map((option, index) => ({ ...option, sortOrder: index }));
  const insertion = shuffleForOrdering ? orderingOptionInsertionOrder(authored) : authored;
  await executor.insert(mcOptions).values(
    insertion.map((option) => ({
      questionId,
      label: option.label,
      text: option.text,
      isCorrect: option.isCorrect,
      sortOrder: option.sortOrder,
    })),
  );
}

async function loadFields(questionId: number): Promise<RubricField[]> {
  const rows = await getDb()
    .select()
    .from(rubricFields)
    .where(eq(rubricFields.questionId, questionId))
    .orderBy(asc(rubricFields.sortOrder), asc(rubricFields.id));
  return rows.map((row) => ({
    key: row.key,
    label: row.label,
    description: row.description,
    kind: row.kind as RubricField["kind"],
    target: row.target,
    weight: row.weight,
    dimension: row.dimension as RubricField["dimension"],
    behaviour: (row.behaviour as RubricField["behaviour"]) ?? null,
    sortOrder: row.sortOrder,
  }));
}

async function loadOptions(questionId: number): Promise<McOption[]> {
  const rows = await getDb()
    .select()
    .from(mcOptions)
    .where(eq(mcOptions.questionId, questionId))
    .orderBy(asc(mcOptions.sortOrder), asc(mcOptions.id));
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    text: row.text,
    isCorrect: row.isCorrect,
    sortOrder: row.sortOrder,
  }));
}

export function parseCapabilities(raw: string | null): QuestionCapabilities {
  if (!raw) return normaliseCapabilities(DEFAULT_CAPABILITIES);
  try {
    return normaliseCapabilities(JSON.parse(raw) as unknown);
  } catch {
    return normaliseCapabilities(DEFAULT_CAPABILITIES);
  }
}

/** The canonical JSON stored in `questions.capabilities` (deterministic key order). */
export function encodeCapabilities(capabilities: QuestionCapabilities): string {
  return JSON.stringify(normaliseCapabilities(capabilities));
}

/**
 * The screening policy row value (ADR-0033). Like the Attempt Policy it is mutable
 * per Question and excluded from the configuration hash, so it lives on the
 * Question row while the configuration document carries its authored shape.
 */
export function parseGuardrailPolicy(raw: string | null, type: QuestionType): GuardrailPolicy {
  const empty: GuardrailPolicy = {
    ...DEFAULT_GUARDRAIL_POLICY,
    promptInjection: { ...DEFAULT_GUARDRAIL_POLICY.promptInjection },
    taskRelevance: { ...DEFAULT_GUARDRAIL_POLICY.taskRelevance },
  };
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(raw) as unknown;
    // A pre-change row stored the single screening policy: normalise it through
    // the one migration path (ADR-0042).
    if (parsed && typeof parsed === "object" && !("promptInjection" in parsed) && !("taskRelevance" in parsed)) {
      if (!isWeightedQuestionType(type)) return empty;
      return guardrailPolicyFromScreening(normaliseScreeningPolicy(parsed, type));
    }
    return normaliseGuardrailPolicy(parsed, type);
  } catch {
    return empty;
  }
}

/** The canonical JSON stored in `questions.screening_policy`. */
export function encodeGuardrailPolicy(policy: GuardrailPolicy): string {
  return JSON.stringify({
    modelId: policy.modelId,
    promptInjection: { ...policy.promptInjection },
    taskRelevance: { ...policy.taskRelevance },
  });
}

/**
 * The egress relevance policy row value (ADR-0037, #54). Like the Screening
 * Policy it is mutable per Question and excluded from the configuration hash, so
 * it lives on the Question row while the configuration document carries its
 * authored shape.
 */
export function parseEgressPolicy(raw: string | null, type: QuestionType): EgressPolicy {
  if (!raw) return { ...DEFAULT_EGRESS_POLICY };
  try {
    return normaliseEgressPolicy(JSON.parse(raw) as unknown, type);
  } catch {
    return { ...DEFAULT_EGRESS_POLICY };
  }
}

/** The canonical JSON stored in `questions.egress_policy`. */
export function encodeEgressPolicy(policy: EgressPolicy): string {
  return JSON.stringify({
    enabled: policy.enabled,
    scope: policy.scope,
    threshold: policy.threshold,
    modelId: policy.modelId,
  });
}

/** A stored Question Asset row shaped for the runtime and the UI. */
export function questionAssetRowToRecord(row: QuestionAssetRow): QuestionAssetRecord {
  let extraction: QuestionAssetExtraction | null = null;
  if (row.extractionJson !== null && row.extractionJson !== "") {
    try {
      extraction = JSON.parse(row.extractionJson) as QuestionAssetExtraction;
    } catch {
      extraction = null;
    }
  }
  return {
    id: row.id,
    organizationId: row.organizationId,
    questionId: row.questionId,
    storageKey: row.storageKey,
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    contentHash: row.contentHash,
    scanStatus: row.scanStatus as QuestionAssetRecord["scanStatus"],
    extractedText: row.extractedText,
    extraction,
    createdByUserId: row.createdByUserId,
    createdByName: row.createdByName,
    createdAt: row.createdAt,
  };
}

/** The Question Asset ids a Material list's file items reference. */
function materialAssetIdsFrom(materials: readonly MaterialItem[]): number[] {
  return Array.from(
    new Set(
      materials
        .filter((item) => item.kind === "file" && typeof item.assetId === "number")
        .map((item) => item.assetId as number),
    ),
  );
}

/** The Asset ids a configuration references: Material files plus reference-only uploads (#391). */
function configurationAssetIds(configuration: QuestionConfigurationDocument | null): number[] {
  if (!configuration) return [];
  return Array.from(new Set([...materialAssetIdsFrom(configuration.materials), ...configurationReferenceAssetIds(configuration)]));
}

/** Loads the Asset rows a set of ids references, Organization- and Question-scoped. */
async function loadAssetRows(
  executor: Executor,
  organizationId: number,
  questionId: number,
  ids: readonly number[],
): Promise<QuestionAssetRow[]> {
  if (ids.length === 0) return [];
  return executor
    .select()
    .from(questionAssets)
    .where(
      and(
        eq(questionAssets.organizationId, organizationId),
        eq(questionAssets.questionId, questionId),
        inArray(questionAssets.id, ids),
      ),
    );
}

/** Loads the Assets a set of ids references, shaped for the runtime and the UI. */
async function loadQuestionAssetRecords(
  executor: Executor,
  organizationId: number,
  questionId: number,
  ids: readonly number[],
): Promise<QuestionAssetRecord[]> {
  const rows = await loadAssetRows(executor, organizationId, questionId, ids);
  return rows.map(questionAssetRowToRecord);
}

/**
 * Loads specific Question Assets by id, Organization- and Question-scoped. The
 * configuration-save screening seam needs the extracted text of the Assets the
 * incoming document references, which may include an Asset uploaded but not yet
 * referenced by a stored version.
 */
export async function getQuestionAssetsByIds(
  organizationId: number,
  questionId: number,
  assetIds: readonly number[],
): Promise<QuestionAssetRecord[]> {
  const ids = Array.from(new Set(assetIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (ids.length === 0) return [];
  const rows = await getDb()
    .select()
    .from(questionAssets)
    .where(
      and(
        eq(questionAssets.organizationId, organizationId),
        eq(questionAssets.questionId, questionId),
        inArray(questionAssets.id, ids),
      ),
    );
  return rows.map(questionAssetRowToRecord);
}

/**
 * Every Asset stored for one Question, including an upload no saved configuration
 * version references yet. The authored-text path needs the whole immutable set to
 * refuse a file name the Question already holds; the workbench read model keeps
 * loading only the Assets a version references.
 */
export async function listQuestionAssets(
  organizationId: number,
  questionId: number,
): Promise<QuestionAssetRecord[]> {
  const rows = await getDb()
    .select()
    .from(questionAssets)
    .where(and(eq(questionAssets.organizationId, organizationId), eq(questionAssets.questionId, questionId)))
    .orderBy(desc(questionAssets.id));
  return rows.map(questionAssetRowToRecord);
}

/**
 * Resolves the content hashes for a configuration's file Material Items and
 * rejects an id that is not a stored Asset of this Question, so a save can never
 * reference another tenant's file or a draft id that never completed upload.
 */
async function materialAssetRecords(
  executor: Executor,
  organizationId: number,
  questionId: number,
  assetIds: readonly number[],
): Promise<QuestionAssetRecord[]> {
  const ids = [...new Set(assetIds)];
  if (ids.length === 0) return [];
  const rows = await loadAssetRows(executor, organizationId, questionId, ids);
  const found = new Set(rows.map((row) => row.id));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw new MaterialAssetError(
      `Material file Asset ${missing[0]} was not found for this Question; upload the file again before saving.`,
    );
  }
  return rows.map(questionAssetRowToRecord);
}

/** The immutable configuration row shaped for the runtime. */
function configurationRowToEffective(row: QuestionConfigurationRow): EffectiveQuestionConfiguration {
  const snapshot = JSON.parse(row.snapshotJson) as QuestionConfigurationSnapshot;
  // Legacy stored answer-key snapshots may carry a top-level `materials` field
  // (#265). It is retained in the row but inert and never part of a read model
  // (#421, ADR-0082).
  if (isAnswerKeyQuestionType(snapshot.shell.type) && "materials" in snapshot) {
    delete (snapshot as { materials?: unknown }).materials;
  }
  return {
    version: row.version,
    actorName: row.actorName,
    actorUserId: row.actorUserId,
    createdAt: row.createdAt,
    snapshot,
    configHash: row.configHash,
    harnessHash: row.harnessHash,
    materialHash: row.materialHash,
    modelId: row.modelId,
  };
}

/**
 * True when the latest stored answer-key snapshot still carries legacy top-level
 * Materials (#265). They are inert on read (#421, ADR-0082) and must be cleared on
 * the next save, so any save of that Question appends a Materials-free version.
 */
async function latestSnapshotHasLegacyAnswerKeyMaterials(
  organizationId: number,
  questionId: number,
): Promise<boolean> {
  const row = await loadLatestConfigurationRow(getDb(), organizationId, questionId);
  if (!row) return false;
  try {
    const snapshot = JSON.parse(row.snapshotJson) as {
      shell?: { type?: string };
      materials?: unknown;
    };
    return (
      snapshot.shell?.type !== undefined &&
      isAnswerKeyQuestionType(snapshot.shell.type as QuestionType) &&
      "materials" in snapshot
    );
  } catch {
    return false;
  }
}

async function loadLatestConfigurationRow(
  executor: Executor,
  organizationId: number,
  questionId: number,
): Promise<QuestionConfigurationRow | null> {
  const rows = await executor
    .select()
    .from(questionConfigurations)
    .where(
      and(
        eq(questionConfigurations.organizationId, organizationId),
        eq(questionConfigurations.questionId, questionId),
      ),
    )
    .orderBy(desc(questionConfigurations.version))
    .limit(1);
  return rows[0] ?? null;
}

/** The latest immutable configuration version for a Question, Organization-scoped. */
export async function getLatestQuestionConfiguration(
  organizationId: number,
  questionId: number,
): Promise<EffectiveQuestionConfiguration | null> {
  const rows = await getDb()
    .select()
    .from(questionConfigurations)
    .where(
      and(
        eq(questionConfigurations.organizationId, organizationId),
        eq(questionConfigurations.questionId, questionId),
      ),
    )
    .orderBy(desc(questionConfigurations.version))
    .limit(1);
  return rows[0] ? configurationRowToEffective(rows[0]) : null;
}

/** The full immutable history for a Question, newest first. */
export async function listQuestionConfigurations(
  organizationId: number,
  questionId: number,
): Promise<Array<Omit<EffectiveQuestionConfiguration, "snapshot"> & { snapshot: QuestionConfigurationSnapshot }>> {
  const rows = await getDb()
    .select()
    .from(questionConfigurations)
    .where(
      and(
        eq(questionConfigurations.organizationId, organizationId),
        eq(questionConfigurations.questionId, questionId),
      ),
    )
    .orderBy(desc(questionConfigurations.version));
  return rows.map((row) => configurationRowToEffective(row));
}

/**
 * Builds a Question record from a row and, optionally, a specific immutable
 * configuration version. The default is the latest version; a Session passes the
 * version it pinned at start, so an in-flight Turn keeps the Materials, Harness
 * Profile, Capabilities and rubric it began under (ADR-0028).
 */
async function questionRowToRecord(
  row: typeof questions.$inferSelect & { functionSlug: string | null; functionName: string | null },
  configurationRowOverride?: QuestionConfigurationRow,
): Promise<QuestionRecord> {
  const configurationRow =
    configurationRowOverride ??
    (await loadLatestConfigurationRow(getDb(), row.organizationId, row.id));
  const snapshot = configurationRow
    ? (JSON.parse(configurationRow.snapshotJson) as QuestionConfigurationSnapshot)
    : null;
  const shell = snapshot?.shell ?? null;
  const type = (shell?.type ?? row.type) as QuestionType;
  const versionConfiguration = snapshot?.configuration
    ? upgradeLegacyMaterials(snapshot.configuration, type)
    : null;
  // Screening is mutable per Question policy (ADR-0033), resolved from the row
  // like the Attempt Policy: a screening-only save updates this row without a new
  // version, and every read (workbench, start) sees the current policy.
  const configuration =
    versionConfiguration === null
      ? null
      : {
          ...versionConfiguration,
          // A historical snapshot may predate Forwardable (#399): resolve it from
          // Allow download in the in-memory read model without rewriting the record.
          materials: resolveMaterialItems(versionConfiguration.materials),
          guardrails: parseGuardrailPolicy(row.screeningPolicy, type),
          egress: parseEgressPolicy(row.egressPolicy, type),
        };
  const fields = shell?.fields ?? (await loadFields(row.id));
  const options = shell?.options ?? (await loadOptions(row.id));
  // Weighted Question Materials live in the configuration document. An
  // answer-key Question carries no Materials (#421, ADR-0082): any legacy stored
  // answer-key items are inert and never resolved into a read model.
  const materials: MaterialItem[] = isAnswerKeyQuestionType(type)
    ? []
    : configuration?.materials ?? [];
  const materialAssetIds = configuration ? configurationAssetIds(configuration) : [];
  const materialAssets = await loadQuestionAssetRecords(getDb(), row.organizationId, row.id, materialAssetIds);
  const assetHashes = Object.fromEntries(materialAssets.map((asset) => [asset.id, asset.contentHash]));
  const material =
    configurationRow && configuration
      ? buildDeveloperMaterial({
          questionKey: row.key,
          type,
          fields,
          configuration,
          version: configurationRow.version,
          customJudge: loadCustomJudge(row.key),
          assets: materialAssets,
          assetHashes,
        })
      : null;
  return {
    id: row.id,
    key: row.key,
    functionId: row.functionId,
    functionSlug: row.functionSlug,
    functionName: row.functionName,
    ownerAssessmentId: row.ownerAssessmentId ?? null,
    title: row.title,
    type,
    statement: shell?.statement ?? row.statement,
    materials,
    materialAssets,
    desiredAnswer: row.desiredAnswer,
    timeLimitSeconds: shell?.timeLimitSeconds ?? row.timeLimitSeconds,
    nRuns: shell?.nRuns ?? row.nRuns,
    dimensionWeights: shell?.dimensionWeights ?? (JSON.parse(row.dimensionWeights) as DimensionWeights),
    capabilities: shell?.capabilities ?? parseCapabilities(row.capabilities),
    // Attempt Policy is deliberately excluded from the instrument snapshot/hash
    // (ADR-0017): it is mutable per Question, so the row is authoritative even
    // when a pinned configuration version is being resolved.
    maxAttempts: row.maxAttempts,
    unlimitedAttempts: row.unlimitedAttempts,
    attemptAggregation: row.attemptAggregation as AttemptAggregation,
    configHash: configurationRow?.configHash ?? row.configHash,
    archived: row.archived,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    fields,
    options,
    rationale: shell?.rationale ?? "",
    configuration,
    configurationVersion: configurationRow?.version ?? null,
    material,
    allowCopy: resolveAllowCopy(shell),
  };
}

function selectQuestionWithFunction() {
  return getDb()
    .select({
      id: questions.id,
      organizationId: questions.organizationId,
      key: questions.key,
      functionId: questions.functionId,
      ownerAssessmentId: questions.ownerAssessmentId,
      title: questions.title,
      type: questions.type,
      statement: questions.statement,
      desiredAnswer: questions.desiredAnswer,
      timeLimitSeconds: questions.timeLimitSeconds,
      nRuns: questions.nRuns,
      dimensionWeights: questions.dimensionWeights,
      capabilities: questions.capabilities,
      maxAttempts: questions.maxAttempts,
      unlimitedAttempts: questions.unlimitedAttempts,
      attemptAggregation: questions.attemptAggregation,
      screeningPolicy: questions.screeningPolicy,
      egressPolicy: questions.egressPolicy,
      configHash: questions.configHash,
      archived: questions.archived,
      createdAt: questions.createdAt,
      updatedAt: questions.updatedAt,
      functionSlug: functions.slug,
      functionName: functions.name,
    })
    .from(questions)
    .leftJoin(functions, eq(functions.id, questions.functionId));
}

export async function getQuestionByKey(organizationId: number, key: string): Promise<QuestionRecord | null> {
  const rows = await selectQuestionWithFunction()
    .where(and(eq(questions.organizationId, organizationId), eq(questions.key, key)))
    .limit(1);
  const row = rows[0];
  return row ? questionRowToRecord(row) : null;
}

/**
 * Resolves a Question at a specific immutable configuration version. A Session
 * uses this for every Turn after start, so an edit made mid-Session cannot change
 * the Materials, Harness Profile or Capabilities the examinee already saw (ADR-0028).
 */
export async function getQuestionAtConfigurationVersion(
  organizationId: number,
  key: string,
  version: number,
): Promise<QuestionRecord | null> {
  const rows = await selectQuestionWithFunction()
    .where(and(eq(questions.organizationId, organizationId), eq(questions.key, key)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const configurationRows = await getDb()
    .select()
    .from(questionConfigurations)
    .where(
      and(
        eq(questionConfigurations.organizationId, organizationId),
        eq(questionConfigurations.questionId, row.id),
        eq(questionConfigurations.version, version),
      ),
    )
    .limit(1);
  const configurationRow = configurationRows[0];
  if (!configurationRow) return null;
  return questionRowToRecord(row, configurationRow);
}

/** Scoped by Organization, like every repository read (ADR-0010). */
export async function getQuestionById(organizationId: number, questionId: number): Promise<QuestionRecord | null> {
  return loadScopedQuestion(organizationId, questionId);
}

/**
 * The one Question-log filter builder (#105): the summary list the page renders and
 * the full Question records it resolves readiness from apply the exact same three
 * facets in SQL, so the page never loads the bank and re-filters it in memory. A
 * facet that is null contributes no constraint; the keyword is escaped and matched
 * case-insensitively against the title and the Question key.
 */
function questionLogWhere(organizationId: number, filters: QuestionLogFilters) {
  const conditions = [eq(questions.organizationId, organizationId)];
  if (filters.functionSlug !== null) conditions.push(eq(functions.slug, filters.functionSlug));
  if (filters.type !== null) conditions.push(eq(questions.type, filters.type));
  if (filters.keyword !== "") {
    const pattern = questionLogKeywordPattern(filters.keyword);
    conditions.push(
      sql`(${questions.title} ILIKE ${pattern} OR ${questions.key} ILIKE ${pattern})`,
    );
  }
  return and(...conditions);
}

export async function listQuestions(
  organizationId: number,
  filters: QuestionLogFilters = EMPTY_QUESTION_LOG_FILTERS,
): Promise<QuestionRecord[]> {
  const rows = await selectQuestionWithFunction()
    .where(questionLogWhere(organizationId, filters))
    .orderBy(asc(functions.sortOrder), asc(questions.createdAt));
  return Promise.all(rows.map((row) => questionRowToRecord(row)));
}

export async function listQuestionSummaries(
  organizationId: number,
  filters: QuestionLogFilters = EMPTY_QUESTION_LOG_FILTERS,
): Promise<QuestionSummaryRow[]> {
  const rows = await getDb()
    .select({
      id: questions.id,
      key: questions.key,
      title: questions.title,
      type: questions.type,
      functionId: questions.functionId,
      functionSlug: functions.slug,
      functionName: functions.name,
      timeLimitSeconds: questions.timeLimitSeconds,
      archived: questions.archived,
      attempts: sql<number>`count(${attempts.id})::int`,
      avgTotal: sql<string | null>`avg(${attempts.weightedTotal})`,
      correctCount: sql<number>`(SELECT COUNT(*)::int FROM mc_options o WHERE o.question_id = ${questions.id} AND o.is_correct)`,
    })
    .from(questions)
    .leftJoin(functions, eq(functions.id, questions.functionId))
    .leftJoin(attempts, eq(attempts.questionId, questions.id))
    .where(questionLogWhere(organizationId, filters))
    .groupBy(questions.id, functions.id, functions.sortOrder, questions.createdAt)
    .orderBy(asc(functions.sortOrder), asc(questions.createdAt));
  return rows.map((row) => ({
    id: row.id,
    key: row.key,
    title: row.title,
    type: row.type as QuestionType,
    functionId: row.functionId,
    functionSlug: row.functionSlug ?? "unassigned",
    functionName: row.functionName ?? "Unassigned",
    timeLimitSeconds: row.timeLimitSeconds,
    archived: row.archived,
    attempts: Number(row.attempts ?? 0),
    avgTotal: row.avgTotal === null ? null : Number(row.avgTotal),
    correctCount: Number(row.correctCount ?? 0),
  }));
}

async function loadScopedQuestion(organizationId: number, questionId: number): Promise<QuestionRecord | null> {
  const rows = await selectQuestionWithFunction()
    .where(and(eq(questions.organizationId, organizationId), eq(questions.id, questionId)))
    .limit(1);
  const row = rows[0];
  return row ? questionRowToRecord(row) : null;
}

/** Question keys are unique per Organization; they are plain identifiers, not links. */
async function questionKeyExists(organizationId: number, key: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: questions.id })
    .from(questions)
    .where(and(eq(questions.organizationId, organizationId), eq(questions.key, key)))
    .limit(1);
  return rows.length > 0;
}

export async function generateUniqueKey(
  organizationId: number,
  title: string,
  exceptQuestionId?: number,
): Promise<string> {
  const base = slugify(title);
  let candidate = base;
  let n = 2;
  while (true) {
    const rows = await getDb()
      .select({ id: questions.id })
      .from(questions)
      .where(and(eq(questions.organizationId, organizationId), eq(questions.key, candidate)))
      .limit(1);
    if (rows.length === 0 || rows[0].id === exceptQuestionId) return candidate;
    candidate = `${base}-${n}`;
    n += 1;
  }
}

/** Who saved a configuration version; the seed migration has no user identity. */
export interface ConfigurationActor {
  userId: number | null;
  name: string;
}

export const SEED_CONFIGURATION_ACTOR: ConfigurationActor = { userId: null, name: "Initial setup" };

/** Appends an immutable configuration version and returns it. */
async function insertConfigurationVersion(
  executor: Executor,
  input: {
    organizationId: number;
    questionId: number;
    version: number;
    actor: ConfigurationActor;
    snapshot: QuestionConfigurationSnapshot;
    configHash: string;
    harnessHash: string;
    materialHash: string;
    modelId: string;
  },
): Promise<void> {
  await executor.insert(questionConfigurations).values({
    organizationId: input.organizationId,
    questionId: input.questionId,
    version: input.version,
    actorUserId: input.actor.userId,
    actorName: input.actor.name,
    snapshotJson: JSON.stringify(input.snapshot),
    configHash: input.configHash,
    harnessHash: input.harnessHash,
    materialHash: input.materialHash,
    modelId: input.modelId,
    createdAt: new Date().toISOString(),
  });
}

/** Hashes for a shell + document pair, plus the optional custom judging code. */
function configurationHashes(
  questionKey: string,
  shell: ReturnType<typeof shellOf>,
  configuration: QuestionConfigurationDocument,
  assetHashes: Readonly<Record<number, string>> = {},
) {
  const customJudge = loadCustomJudge(questionKey);
  return {
    configHash: computeConfigurationHash(shell, shell.type, configuration, assetHashes),
    harnessHash: computeHarnessHash(configuration.harness),
    materialHash: computeMaterialHash(configuration, customJudge?.hash ?? "generic-judge", assetHashes),
    modelId: configuration.harness.model.id,
  };
}

export interface QuestionWriteInput {
  key?: string;
  /** Null for a Function-free Question (#325): delivery comes from an Assessment. */
  functionId: number | null;
  /** The owning Assessment (#394); a new Question is created inside its Assessment. */
  ownerAssessmentId?: number | null;
  title: string;
  type: QuestionType;
  statement: string;
  desiredAnswer: string;
  timeLimitSeconds: number;
  nRuns: number;
  dimensionWeights: DimensionWeights;
  capabilities?: QuestionCapabilities;
  maxAttempts?: number;
  /** The explicit Unlimited attempts policy value (#128). */
  unlimitedAttempts?: boolean;
  attemptAggregation?: AttemptAggregation;
  fields: RubricField[];
  options?: { label: string; text: string; isCorrect: boolean }[];
  /** Answer-key only: the optional examinee-facing rationale (#326). */
  rationale?: string;
  /** The three per-Question Allow copying settings (#389). */
  allowCopy?: AllowCopySettings;
  /** The complete configuration document; already normalised by the caller. */
  configuration?: QuestionConfigurationDocument | null;
  /**
   * Answer-key only (#265): the Material Items a Multiple choice Question shows
   * to the Examinee. Already normalised by the caller; a weighted Question keeps
   * its items inside `configuration.materials`.
   */
  materials?: MaterialItem[];
}

/** One embedded config-file Asset already validated and stored by the importer (#426). */
export interface EmbeddedQuestionAssetInput {
  sourceAssetId: number;
  contentHash: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  scanStatus: "clean";
  extractedText: string | null;
  extraction: QuestionAssetExtraction | null;
}

export interface QuestionWriteOptions {
  actor?: ConfigurationActor;
  /** Rollback appends a version even when the restored instrument is identical. */
  forceVersion?: boolean;
  /**
   * Seed-only: create the pre-instrument version of a Conversation Question with
   * no default rubric fields. The demo needs the historical configuration version
   * so its pre-instrument Attempts stay unscored (no backfill, ADR-0036); the
   * instrument is authored as the next version after those Attempts exist.
   */
  skipConversationInstrument?: boolean;
  /**
   * Clone the file Material Assets an imported configuration references from
   * this same-Organization source Question (#319). The new Question gets its own
   * Asset rows (same content-addressed bytes), so a cloned Question is
   * self-contained and the source Question can be edited independently.
   */
  cloneMaterialAssetsFromQuestionId?: number;
  /**
   * Embed Assets imported from a `pfe-question-config/2` file (#426): the bytes
   * are already content-addressed in storage; Create records the new Question's
   * immutable Asset rows, deduplicates by content hash + file name, and remaps the
   * configuration references to the new ids without needing the source Question.
   */
  embeddedQuestionAssets?: readonly EmbeddedQuestionAssetInput[];
}

/**
 * Save-time capability enforcement (ADR-0030): a Question's Capabilities must be
 * supported by the declared capabilities of its Harness Profile's Model. The
 * pure check lives in the catalog module so the console, the API and Ready all
 * agree; this is the single write choke point above the repository.
 */
function assertCapabilitiesMatchModel(
  capabilities: QuestionCapabilities,
  configuration: QuestionConfigurationDocument | null,
  imageMaterialInContext = false,
): void {
  if (!configuration) return;
  assertModelSupportsCapabilities(
    capabilities,
    configuration.harness.model.id,
    configuration.harness.model.reasoningEffort,
    imageMaterialInContext,
  );
}

/** Raised when a saved configuration references a Material Asset it does not own. */
export class MaterialAssetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MaterialAssetError";
  }
}

/** The instrument shell used for hashing and snapshots; options carry synthetic ids. */
function shellFromValues(values: {
  type: QuestionType;
  statement: string;
  timeLimitSeconds: number;
  nRuns: number;
  dimensionWeights: DimensionWeights;
  capabilities: QuestionCapabilities;
  maxAttempts: number;
  unlimitedAttempts?: boolean;
  attemptAggregation: AttemptAggregation;
  fields: RubricField[];
  options: Array<{ label: string; text: string; isCorrect: boolean }> | McOption[];
  rationale?: string;
  allowCopy?: AllowCopySettings;
}): QuestionInstrumentShell {
  // The optional rationale enters the snapshot only when authored, so a Question
  // without one hashes exactly as before (#326).
  const rationale = isAnswerKeyQuestionType(values.type) ? (values.rationale ?? "").trim() : "";
  // An Ordering Question's item ids are ranked by item text, never by authored
  // position, so the stored snapshot ids cannot encode the answer key (#402) and
  // an item keeps its id when the key is reordered.
  const orderingIds = values.type === "ordering" ? orderingOptionIds(values.options) : null;
  return {
    type: values.type,
    statement: values.statement,
    timeLimitSeconds: values.timeLimitSeconds,
    nRuns: values.nRuns,
    dimensionWeights: values.dimensionWeights,
    capabilities: values.capabilities,
    maxAttempts: values.maxAttempts,
    unlimitedAttempts: values.unlimitedAttempts === true,
    attemptAggregation: values.attemptAggregation,
    // One normalisation point for every shell writer (route, seed, rollback): the
    // legacy questionContext identifier is stored as problemStatement (#322).
    fields: values.fields.map((field) => ({
      ...field,
      description: normaliseProblemStatementReferences(field.description),
      ...(field.guidance ? { guidance: normaliseProblemStatementReferences(field.guidance) } : {}),
    })),
    ...(rationale !== "" ? { rationale } : {}),
    allowCopy: resolveAllowCopy(values),
    options: values.options.map((option, index) => ({
      id: orderingIds
        ? orderingIds[index]
        : "id" in option && typeof option.id === "number"
          ? option.id
          : index + 1,
      label: option.label,
      text: option.text,
      isCorrect: option.isCorrect,
      sortOrder: index,
    })),
  };
}

export async function createQuestion(
  organizationId: number,
  input: QuestionWriteInput,
  options: QuestionWriteOptions = {},
): Promise<QuestionRecord> {
  if (input.functionId !== null) {
    const scopedFunction = await getFunctionById(organizationId, input.functionId);
    if (!scopedFunction) throw new Error("Function not found in this Organization.");
  }
  const ownerAssessmentId = input.ownerAssessmentId ?? null;
  if (ownerAssessmentId !== null) {
    const [owner] = await getDb()
      .select({ id: assessments.id })
      .from(assessments)
      .where(and(eq(assessments.organizationId, organizationId), eq(assessments.id, ownerAssessmentId)))
      .limit(1);
    if (!owner) throw new Error("The owning Assessment was not found in this Organization.");
  }
  const key =
    input.key && input.key.trim() ? input.key.trim() : await generateUniqueKey(organizationId, input.title);
  if (await questionKeyExists(organizationId, key)) {
    throw new Error(`Question key "${key}" already exists.`);
  }
  const configuration = isAnswerKeyQuestionType(input.type)
    ? null
    : (input.configuration ?? defaultConfigurationFor(input.type));
  // An answer-key Question has no configuration document and no Materials
  // (#421, ADR-0082): any supplied legacy Materials are ignored on write.
  const capabilities = input.capabilities ?? DEFAULT_CAPABILITIES;
  assertRegisteredSkills(capabilities.skills);
  assertCapabilitiesMatchModel(capabilities, configuration);
  const configuredMaterialIds = configuration ? configurationAssetIds(configuration) : [];
  const embeddedAssets = options.embeddedQuestionAssets ?? [];
  if (embeddedAssets.length > 0 && configuredMaterialIds.length === 0) {
    throw new MaterialAssetError(
      "The imported configuration does not reference the embedded Assets it carries.",
    );
  }
  let importedSourceAssets: QuestionAssetRecord[] = [];
  if (configuredMaterialIds.length > 0) {
    if (embeddedAssets.length > 0) {
      const embeddedBySource = new Map(embeddedAssets.map((asset) => [asset.sourceAssetId, asset]));
      const missingEmbedded = configuredMaterialIds.filter((id) => !embeddedBySource.has(id));
      if (missingEmbedded.length > 0) {
        throw new MaterialAssetError(
          `The imported configuration references Asset id${missingEmbedded.length === 1 ? "" : "s"} ${missingEmbedded.join(", ")}, which the file does not embed.`,
        );
      }
      for (const asset of embeddedAssets) {
        if (asset.scanStatus !== "clean") {
          throw new MaterialAssetError(
            `The imported file Material "${asset.filename}" did not pass the malware scan.`,
          );
        }
      }
    } else {
      const sourceQuestionId = options.cloneMaterialAssetsFromQuestionId;
      if (sourceQuestionId === undefined) {
        throw new Error("Upload Material files after the Question exists, then add them in the workbench.");
      }
      importedSourceAssets = await getQuestionAssetsByIds(organizationId, sourceQuestionId, configuredMaterialIds);
      const byId = new Map(importedSourceAssets.map((asset) => [asset.id, asset]));
      const missing = configuredMaterialIds.filter((id) => !byId.has(id));
      if (missing.length > 0) {
        throw new MaterialAssetError(
          `The imported configuration references Asset id${missing.length === 1 ? "" : "s"} ${missing.join(", ")}, which are not on the source Question in this Organization.`,
        );
      }
      for (const asset of importedSourceAssets) {
        if (asset.scanStatus !== "clean") {
          throw new MaterialAssetError(`The imported file Material "${asset.filename}" did not pass the malware scan.`);
        }
      }
    }
  }
  // A new Conversation Question starts from the constant documented template
  // (#165): the 13 `template` fields, editable in the Scoring tab. The default
  // never resolves a per-Question seed revision, so a key collision cannot hand a
  // case-specific instrument to a new Question; an explicit field list (the seed,
  // a rollback) wins.
  let fields = input.fields;
  let dimensionWeights = input.dimensionWeights;
  if (input.type === "conversation" && fields.length === 0 && options.skipConversationInstrument !== true) {
    const defaults = conversationInstrumentDefaults();
    fields = defaults.fields;
    const suppliedTotal = Object.values(dimensionWeights).reduce((sum, value) => sum + (Number(value) || 0), 0);
    if (suppliedTotal === 0) dimensionWeights = defaults.dimensionWeights;
  }
  const maxAttempts = clampMaxAttempts(input.maxAttempts);
  const unlimitedAttempts = input.unlimitedAttempts === true;
  const attemptAggregation = normaliseAttemptAggregation(input.attemptAggregation);
  const shell = shellFromValues({
    type: input.type,
    statement: input.statement,
    timeLimitSeconds: input.timeLimitSeconds,
    nRuns: input.nRuns,
    dimensionWeights,
    capabilities,
    maxAttempts,
    unlimitedAttempts,
    attemptAggregation,
    fields,
    options: input.options ?? [],
    rationale: input.rationale,
    allowCopy: input.allowCopy,
  });
  const actor = options.actor ?? SEED_CONFIGURATION_ACTOR;
  const now = new Date().toISOString();
  const db = getDb();
  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(questions)
      .values({
        organizationId,
        key,
        functionId: input.functionId,
        ownerAssessmentId,
        title: input.title,
        type: input.type,
        statement: input.statement,
        desiredAnswer: input.desiredAnswer,
        timeLimitSeconds: input.timeLimitSeconds,
        nRuns: input.nRuns,
        dimensionWeights: JSON.stringify(dimensionWeights),
        capabilities: encodeCapabilities(capabilities),
        maxAttempts,
        unlimitedAttempts,
        attemptAggregation,
        screeningPolicy: configuration ? encodeGuardrailPolicy(configuration.guardrails) : null,
        egressPolicy: configuration ? encodeEgressPolicy(configuration.egress) : null,
        configHash: "",
        archived: false,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: questions.id });
    let finalConfiguration = configuration;
    const assetHashes: Record<number, string> = {};
    const remap = new Map<number, number>();
    if (embeddedAssets.length > 0) {
      // Deduplicate by the Question Asset identity (Question + content hash + file
      // name, ADR-0076): identical embedded entries share one new immutable row,
      // while identical content under another file name stays a distinct Asset
      // sharing the content-addressed storage object.
      const createdByKey = new Map<string, number>();
      for (const asset of embeddedAssets) {
        const key = `${asset.contentHash}\u0000${asset.filename}`;
        let createdId = createdByKey.get(key);
        if (createdId === undefined) {
          const [created] = await tx
            .insert(questionAssets)
            .values({
              organizationId,
              questionId: row.id,
              storageKey: asset.storageKey,
              filename: asset.filename,
              mimeType: asset.mimeType,
              sizeBytes: asset.sizeBytes,
              contentHash: asset.contentHash,
              scanStatus: asset.scanStatus,
              extractedText: asset.extractedText,
              extractionJson: asset.extraction === null ? null : JSON.stringify(asset.extraction),
              createdByUserId: actor.userId,
              createdByName: actor.name,
              createdAt: now,
            })
            .returning({ id: questionAssets.id });
          createdId = created.id;
          createdByKey.set(key, createdId);
          assetHashes[createdId] = asset.contentHash;
        }
        remap.set(asset.sourceAssetId, createdId);
      }
    } else if (importedSourceAssets.length > 0) {
      for (const source of importedSourceAssets) {
        const [cloned] = await tx
          .insert(questionAssets)
          .values({
            organizationId,
            questionId: row.id,
            storageKey: source.storageKey,
            filename: source.filename,
            mimeType: source.mimeType,
            sizeBytes: source.sizeBytes,
            contentHash: source.contentHash,
            scanStatus: source.scanStatus,
            extractedText: source.extractedText,
            extractionJson: source.extraction === null ? null : JSON.stringify(source.extraction),
            createdByUserId: actor.userId,
            createdByName: actor.name,
            createdAt: now,
          })
          .returning({ id: questionAssets.id });
        remap.set(source.id, cloned.id);
        assetHashes[cloned.id] = source.contentHash;
      }
    }
    if (remap.size > 0) {
      const remapMaterials = (items: MaterialItem[]): MaterialItem[] =>
        items.map((item) => {
          if (item.kind !== "file" || item.assetId === undefined) return item;
          const mapped = remap.get(item.assetId);
          return mapped === undefined ? item : { ...item, assetId: mapped };
        });
      if (finalConfiguration) {
        const remapAttachments = <T extends { source: string; assetId?: number }>(attachments: T[]): T[] =>
          attachments.map((attachment) => {
            if (attachment.source !== "upload" || attachment.assetId === undefined) return attachment;
            const mapped = remap.get(attachment.assetId);
            return mapped === undefined ? attachment : { ...attachment, assetId: mapped };
          });
        const remappedReference = finalConfiguration.referenceConversation
          ? {
              ...finalConfiguration.referenceConversation,
              turns: finalConfiguration.referenceConversation.turns.map((turn) => ({
                ...turn,
                ...(turn.attachments ? { attachments: remapAttachments([...turn.attachments]) } : {}),
              })),
            }
          : null;
        finalConfiguration = {
          ...finalConfiguration,
          materials: remapMaterials(finalConfiguration.materials),
          referenceConversation: remappedReference,
          // Reference prompt attachments (#410): a cloned Single prompt owns its
          // own reference-only Asset rows too.
          ...(finalConfiguration.referencePromptAttachments
            ? { referencePromptAttachments: remapAttachments([...finalConfiguration.referencePromptAttachments]) }
            : {}),
        };
      }
    }
    const hashes = finalConfiguration
      ? configurationHashes(key, shell, finalConfiguration, assetHashes)
      : {
          configHash: computeConfigurationHash(shell, input.type, null, assetHashes),
          harnessHash: "",
          materialHash: "",
          modelId: "",
        };
    await tx.update(questions).set({ configHash: hashes.configHash }).where(eq(questions.id, row.id));
    if (ownerAssessmentId !== null) {
      // A Question created inside its Assessment joins the ordered membership at
      // once, so the owning Assessment can open its Config View immediately (#394).
      const [last] = await tx
        .select({ sortOrder: assessmentQuestions.sortOrder })
        .from(assessmentQuestions)
        .where(eq(assessmentQuestions.assessmentId, ownerAssessmentId))
        .orderBy(desc(assessmentQuestions.sortOrder))
        .limit(1);
      await tx.insert(assessmentQuestions).values({
        assessmentId: ownerAssessmentId,
        questionId: row.id,
        sortOrder: (last?.sortOrder ?? -1) + 1,
      });
    }
    await insertFields(tx, row.id, fields);
    await insertOptions(tx, row.id, input.options ?? [], input.type === "ordering");
    await insertConfigurationVersion(tx, {
      organizationId,
      questionId: row.id,
      version: 1,
      actor,
      snapshot: configurationSnapshot(shell, finalConfiguration),
      ...hashes,
    });
  });
  const created = await getQuestionByKey(organizationId, key);
  if (!created) throw new Error("Failed to create question");
  return created;
}

export async function updateQuestion(
  organizationId: number,
  key: string,
  patch: Partial<QuestionWriteInput> & { archived?: boolean },
  options: QuestionWriteOptions = {},
): Promise<QuestionRecord> {
  const existing = await getQuestionByKey(organizationId, key);
  if (!existing) throw new Error(`Question ${key} not found`);
  if (patch.functionId !== undefined && patch.functionId !== null) {
    const scopedFunction = await getFunctionById(organizationId, patch.functionId);
    if (!scopedFunction) throw new Error("Function not found in this Organization.");
  }
  const type = patch.type ?? existing.type;
  const fields = patch.fields ?? existing.fields;
  // A type change clears incompatible configuration instead of leaving stale
  // settings that no longer apply (user story 50).
  const suppliedConfiguration = patch.configuration !== undefined ? patch.configuration : existing.configuration;
  const configuration = isAnswerKeyQuestionType(type)
    ? null
    : type !== existing.type && !(options.forceVersion === true && patch.configuration !== undefined)
      ? defaultConfigurationFor(type)
      : suppliedConfiguration ?? defaultConfigurationFor(type);
  // An answer-key Question carries no Materials (#421, ADR-0082): a save
  // normalises any legacy stored Materials away instead of preserving them.
  const capabilities = normaliseCapabilities(patch.capabilities ?? existing.capabilities);
  assertRegisteredSkills(capabilities.skills);
  const materialAssets = await materialAssetRecords(
    getDb(),
    organizationId,
    existing.id,
    configuration ? configurationAssetIds(configuration) : [],
  );
  assertCapabilitiesMatchModel(
    capabilities,
    configuration,
    hasImageInAgentContext(configuration?.materials ?? [], materialAssets),
  );
  const maxAttempts = clampMaxAttempts(patch.maxAttempts ?? existing.maxAttempts);
  const unlimitedAttempts =
    patch.unlimitedAttempts === undefined ? existing.unlimitedAttempts === true : patch.unlimitedAttempts === true;
  const attemptAggregation = normaliseAttemptAggregation(patch.attemptAggregation ?? existing.attemptAggregation);
  const statement = patch.statement ?? existing.statement;
  const timeLimitSeconds = patch.timeLimitSeconds ?? existing.timeLimitSeconds;
  const nRuns = patch.nRuns ?? existing.nRuns;
  const dimensionWeights = patch.dimensionWeights ?? existing.dimensionWeights;
  const optionsForShell = patch.options ?? existing.options;
  const shell = shellFromValues({
    type,
    statement,
    timeLimitSeconds,
    nRuns,
    dimensionWeights,
    capabilities,
    maxAttempts,
    unlimitedAttempts,
    attemptAggregation,
    fields,
    options: optionsForShell,
    rationale: patch.rationale ?? existing.rationale,
    allowCopy: patch.allowCopy ?? existing.allowCopy,
  });
  const assetHashes = Object.fromEntries(materialAssets.map((asset) => [asset.id, asset.contentHash]));
  const hashes = configuration
    ? configurationHashes(key, shell, configuration, assetHashes)
    : {
        configHash: computeConfigurationHash(shell, type, null, assetHashes),
        harnessHash: "",
        materialHash: "",
        modelId: "",
      };
  const instrumentChanged = hashes.configHash !== existing.configHash;
  // The screening policy is excluded from the configuration hash (ADR-0033) and
  // from versioning: like the Attempt Policy it is mutable per Question, so a
  // screening-only save updates the row without invalidating Ready. A Session
  // snapshots the policy at start, so an in-flight Session keeps its rules.
  const legacyAnswerKeyMaterials =
    isAnswerKeyQuestionType(type) && (await latestSnapshotHasLegacyAnswerKeyMaterials(organizationId, existing.id));
  const shouldVersion =
    instrumentChanged ||
    legacyAnswerKeyMaterials ||
    existing.configurationVersion === null ||
    options.forceVersion === true;
  const version = shouldVersion ? (existing.configurationVersion ?? 0) + 1 : existing.configurationVersion;
  const actor = options.actor ?? SEED_CONFIGURATION_ACTOR;
  const now = new Date().toISOString();
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx
      .update(questions)
      .set({
        functionId: patch.functionId === undefined ? existing.functionId : patch.functionId,
        title: patch.title ?? existing.title,
        type,
        statement,
        desiredAnswer: patch.desiredAnswer ?? existing.desiredAnswer,
        timeLimitSeconds,
        nRuns,
        dimensionWeights: JSON.stringify(dimensionWeights),
        capabilities: encodeCapabilities(capabilities),
        maxAttempts,
        unlimitedAttempts,
        attemptAggregation,
        screeningPolicy: configuration ? encodeGuardrailPolicy(configuration.guardrails) : null,
        egressPolicy: configuration ? encodeEgressPolicy(configuration.egress) : null,
        configHash: hashes.configHash,
        archived: patch.archived ?? existing.archived,
        updatedAt: now,
      })
      .where(and(eq(questions.organizationId, organizationId), eq(questions.id, existing.id)));
    if (patch.fields) {
      await tx.delete(rubricFields).where(eq(rubricFields.questionId, existing.id));
      await insertFields(tx, existing.id, patch.fields);
    }
    if (patch.options) {
      await tx.delete(mcOptions).where(eq(mcOptions.questionId, existing.id));
      await insertOptions(tx, existing.id, patch.options, type === "ordering");
    }
    if (shouldVersion) {
      await insertConfigurationVersion(tx, {
        organizationId,
        questionId: existing.id,
        version: version ?? 1,
        actor,
        snapshot: configurationSnapshot(shell, configuration),
        ...hashes,
      });
    }
  });
  const updated = await getQuestionByKey(organizationId, key);
  if (!updated) throw new Error("Failed to update question");
  return updated;
}

export interface QuestionAssetInsert {
  organizationId: number;
  questionId: number;
  storageKey: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentHash: string;
  scanStatus: "clean" | "infected" | "error";
  extractedText: string | null;
  extraction: QuestionAssetExtraction | null;
  createdByUserId: number | null;
  createdByName: string | null;
  createdAt: string;
}

/** Records one immutable Question Asset (ADR-0028). Never updates an existing row. */
export async function insertQuestionAsset(input: QuestionAssetInsert): Promise<QuestionAssetRecord> {
  const [row] = await getDb()
    .insert(questionAssets)
    .values({
      organizationId: input.organizationId,
      questionId: input.questionId,
      storageKey: input.storageKey,
      filename: input.filename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      contentHash: input.contentHash,
      scanStatus: input.scanStatus,
      extractedText: input.extractedText,
      extractionJson: input.extraction === null ? null : JSON.stringify(input.extraction),
      createdByUserId: input.createdByUserId,
      createdByName: input.createdByName,
      createdAt: input.createdAt,
    })
    .onConflictDoNothing()
    .returning();
  if (row) return questionAssetRowToRecord(row);
  // #407: uniqueness is per Question + content hash + file name, so an identical
  // upload (same bytes, same file name) reuses the immutable Asset while the same
  // bytes under a different file name records a distinct row.
  const existing = await findQuestionAssetByHashAndFilename(
    input.organizationId,
    input.questionId,
    input.contentHash,
    input.filename,
  );
  if (!existing) throw new Error("The Question Asset could not be recorded.");
  return existing;
}

/** One Question Asset, Organization-scoped (cross-tenant ids are simply absent). */
export async function getQuestionAsset(
  organizationId: number,
  assetId: number,
): Promise<QuestionAssetRecord | null> {
  const rows = await getDb()
    .select()
    .from(questionAssets)
    .where(and(eq(questionAssets.organizationId, organizationId), eq(questionAssets.id, assetId)))
    .limit(1);
  return rows[0] ? questionAssetRowToRecord(rows[0]) : null;
}

/**
 * Content lookup within one Question. Since #407 the same bytes may be stored
 * under several file names, so this is ambiguous by design; it returns the
 * earliest-recorded matching Asset deterministically. Callers that need a
 * specific file name use `findQuestionAssetByHashAndFilename`.
 */
export async function findQuestionAssetByHash(
  organizationId: number,
  questionId: number,
  contentHash: string,
): Promise<QuestionAssetRecord | null> {
  const rows = await getDb()
    .select()
    .from(questionAssets)
    .where(
      and(
        eq(questionAssets.organizationId, organizationId),
        eq(questionAssets.questionId, questionId),
        eq(questionAssets.contentHash, contentHash),
      ),
    )
    .orderBy(asc(questionAssets.id))
    .limit(1);
  return rows[0] ? questionAssetRowToRecord(rows[0]) : null;
}

/** Content + file name lookup within one Question (the #407 uniqueness key). */
export async function findQuestionAssetByHashAndFilename(
  organizationId: number,
  questionId: number,
  contentHash: string,
  filename: string,
): Promise<QuestionAssetRecord | null> {
  const rows = await getDb()
    .select()
    .from(questionAssets)
    .where(
      and(
        eq(questionAssets.organizationId, organizationId),
        eq(questionAssets.questionId, questionId),
        eq(questionAssets.contentHash, contentHash),
        eq(questionAssets.filename, filename),
      ),
    )
    .limit(1);
  return rows[0] ? questionAssetRowToRecord(rows[0]) : null;
}

export async function countSessionsForQuestion(organizationId: number, questionId: number): Promise<number> {
  const [row] = await getDb()
    .select({ value: count() })
    .from(sessions)
    .where(and(eq(sessions.organizationId, organizationId), eq(sessions.questionId, questionId)));
  return Number(row?.value ?? 0);
}

async function sessionIdsForQuestion(organizationId: number, questionId: number): Promise<number[]> {
  const rows = await getDb()
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.organizationId, organizationId), eq(sessions.questionId, questionId)));
  return rows.map((row) => row.id);
}

/**
 * Deletes a Question only when it has no recorded evidence. Attempts and Sessions
 * (including Preview Sessions) are evidence: they force the admin to archive
 * instead of silently destroying the Event log. `deleteQuestionForce` is the
 * explicit, documented destruction path.
 */
export async function deleteQuestion(
  organizationId: number,
  key: string,
): Promise<{ deleted: boolean; reason?: string }> {
  const question = await getQuestionByKey(organizationId, key);
  if (!question) return { deleted: false, reason: "Question not found." };
  const attemptCount = await countAttempts(organizationId, question.id);
  if (attemptCount > 0) {
    return { deleted: false, reason: "Question has recorded Attempts and can only be archived." };
  }
  const sessionCount = await countSessionsForQuestion(organizationId, question.id);
  if (sessionCount > 0) {
    return {
      deleted: false,
      reason: `Question has ${sessionCount} recorded Session${sessionCount === 1 ? "" : "s"} and can only be archived.`,
    };
  }
  await getDb()
    .delete(questions)
    .where(and(eq(questions.organizationId, organizationId), eq(questions.id, question.id)));
  return { deleted: true };
}

export async function deleteQuestionForce(
  organizationId: number,
  key: string,
): Promise<{ deleted: boolean; deletedAttempts: number; deletedSessions: number; reason?: string }> {
  const question = await getQuestionByKey(organizationId, key);
  if (!question) return { deleted: false, deletedAttempts: 0, deletedSessions: 0, reason: "Question not found." };
  const attemptCount = await countAttempts(organizationId, question.id);
  const sessionIds = await sessionIdsForQuestion(organizationId, question.id);
  const db = getDb();
  try {
    await db.transaction(async (tx) => {
      await tx
        .delete(attempts)
        .where(and(eq(attempts.organizationId, organizationId), eq(attempts.questionId, question.id)));
      // The Event log is deliberately not FK-linked to Sessions, so a forced
      // deletion must remove it explicitly; this is the only destructive path.
      if (sessionIds.length > 0) {
        await tx.delete(events).where(and(eq(events.organizationId, organizationId), inArray(events.sessionId, sessionIds)));
      }
      await tx
        .delete(sessions)
        .where(and(eq(sessions.organizationId, organizationId), eq(sessions.questionId, question.id)));
      await tx
        .delete(questions)
        .where(and(eq(questions.organizationId, organizationId), eq(questions.id, question.id)));
    });
  } catch (error) {
    return { deleted: false, deletedAttempts: 0, deletedSessions: 0, reason: (error as Error).message };
  }
  return { deleted: true, deletedAttempts: attemptCount, deletedSessions: sessionIds.length };
}

/** Finished Attempts count against maxAttempts; Sessions that never became Attempts do not. */
export async function countAttemptsForEmployee(
  organizationId: number,
  employeeId: number,
  questionId: number,
  assessmentId: number | null = null,
): Promise<number> {
  const [row] = await getDb()
    .select({ value: count() })
    .from(attempts)
    .where(
      and(
        eq(attempts.organizationId, organizationId),
        eq(attempts.employeeId, employeeId),
        eq(attempts.questionId, questionId),
        // A delivered Assessment has its own Attempt policy (#334); a direct
        // Question keeps the pre-Assessment question-level count.
        assessmentId === null
          ? isNull(attempts.assessmentId)
          : eq(attempts.assessmentId, assessmentId),
      ),
    );
  return Number(row?.value ?? 0);
}

/** The stored score facts one employee/Question Final Score is derived from. */
export async function listAttemptScoreFacts(
  organizationId: number,
  employeeId: number,
  questionId: number,
  assessmentId: number | null = null,
): Promise<AttemptScoreFact[]> {
  const rows = await getDb()
    .select({
      id: attempts.id,
      status: attempts.status,
      weightedTotal: attempts.weightedTotal,
      attemptAggregation: attempts.attemptAggregation,
      createdAt: attempts.createdAt,
    })
    .from(attempts)
    .where(
      and(
        eq(attempts.organizationId, organizationId),
        eq(attempts.employeeId, employeeId),
        eq(attempts.questionId, questionId),
        assessmentId === null
          ? isNull(attempts.assessmentId)
          : eq(attempts.assessmentId, assessmentId),
      ),
    )
    .orderBy(asc(attempts.createdAt), asc(attempts.id));
  return rows.map((row) => ({
    id: row.id,
    status: row.status as AttemptScoreFact["status"],
    weightedTotal: row.weightedTotal,
    attemptAggregation: row.attemptAggregation as AttemptScoreFact["attemptAggregation"],
    createdAt: new Date(row.createdAt).toISOString(),
  }));
}

/**
 * The Rubric Field keys a stored Attempt already scored under (any status except
 * `unscored`). A Conversation instrument may not drop or rename one of these keys:
 * the field key is the immutable link between a stored score/evidence row and the
 * configuration version that produced it (ADR-0036, #59). Adding a new behaviour
 * means adding a new key.
 */
export async function listRubricFieldKeysUsedByAttempts(
  organizationId: number,
  questionId: number,
): Promise<string[]> {
  const rows = await getDb()
    .select({ rubricSnapshot: attempts.rubricSnapshot })
    .from(attempts)
    .where(
      and(
        eq(attempts.organizationId, organizationId),
        eq(attempts.questionId, questionId),
        ne(attempts.status, "unscored"),
      ),
    );
  const keys = new Set<string>();
  for (const row of rows) {
    try {
      const snapshot = JSON.parse(row.rubricSnapshot) as { fields?: Array<{ key?: unknown }> };
      for (const field of snapshot.fields ?? []) {
        if (typeof field.key === "string") keys.add(field.key);
      }
    } catch {
      // A corrupt snapshot is not a reason to block a save; the field key check is
      // a guardrail, not a readiness gate.
    }
  }
  return [...keys];
}

export async function countAttempts(organizationId: number, questionId: number): Promise<number> {
  const [row] = await getDb()
    .select({ value: count() })
    .from(attempts)
    .innerJoin(questions, eq(questions.id, attempts.questionId))
    .where(and(eq(attempts.organizationId, organizationId), eq(questions.organizationId, organizationId), eq(attempts.questionId, questionId)));
  return Number(row?.value ?? 0);
}

const IN_FLIGHT_VALIDATION_STATUSES: ValidationStatus[] = ["queued", "running"];
const SETTLED_VALIDATION_STATUSES: ValidationStatus[] = ["passed", "failed"];

/** Common scope for a single validation row; every read/write is tenant-filtered. */
function validationScope(organizationId: number, validationId: number) {
  return and(eq(validations.organizationId, organizationId), eq(validations.id, validationId));
}

function validationRowToRecord(row: ValidationRow, questionWeights?: string | null): ValidationRecord {
  // #428: a new record stored its effective weights; a legacy row with none reads
  // with the Question's recorded weights (marked legacy) or as unknown — never a
  // fabricated Assessment set.
  const effectiveWeights =
    parseEffectiveWeightsJson(row.effectiveWeightsJson) ?? legacyEffectiveWeights(questionWeights ?? null);
  return {
    id: row.id,
    questionId: row.questionId,
    configHash: row.configHash,
    materialHash: row.pipelineHash,
    harnessVersion: row.harnessVersion,
    modelId: row.modelId,
    configurationVersion: row.configurationVersion,
    harnessHash: row.harnessHash,
    actorUserId: row.actorUserId,
    actorName: row.actorName,
    status: row.status as ValidationRecord["status"],
    passed: row.passed,
    results: JSON.parse(row.resultsJson) as ValidationCaseResult[],
    effectiveWeights,
    error: row.error,
    expectations: row.expectationsJson
      ? (JSON.parse(row.expectationsJson) as ConversationGoldenExpectations)
      : null,
    createdAt: row.createdAt,
    completedAt: row.completedAt,
  };
}

/** One row per validation run; the newest id is the most recent run. */
async function findValidation(
  organizationId: number,
  questionId: number,
  settledOnly: boolean,
): Promise<ValidationRecord | null> {
  const filters = [eq(validations.organizationId, organizationId), eq(validations.questionId, questionId)];
  if (settledOnly) filters.push(inArray(validations.status, SETTLED_VALIDATION_STATUSES));
  const rows = await getDb()
    .select({ validation: validations, questionWeights: questions.dimensionWeights })
    .from(validations)
    .innerJoin(questions, eq(questions.id, validations.questionId))
    .where(and(...filters))
    .orderBy(desc(validations.id))
    .limit(1);
  return rows[0] ? validationRowToRecord(rows[0].validation, rows[0].questionWeights) : null;
}

/**
 * The latest **settled** (passed/failed) Validation. Ready derives only from
 * settled runs; a queued or running run never masks the certificate it replaces.
 */
export function getLatestValidation(organizationId: number, questionId: number): Promise<ValidationRecord | null> {
  return findValidation(organizationId, questionId, true);
}

/**
 * The latest settled Validation per Question, in one query (#105). The Question
 * log's readiness column must not become an N+1 just because the list is filtered;
 * the result is keyed by Question id and a Question with no settled run is absent.
 */
export async function getLatestValidations(
  organizationId: number,
  questionIds: readonly number[],
): Promise<Map<number, ValidationRecord>> {
  const latest = new Map<number, ValidationRecord>();
  if (questionIds.length === 0) return latest;
  const rows = await getDb()
    .select({ validation: validations, questionWeights: questions.dimensionWeights })
    .from(validations)
    .innerJoin(questions, eq(questions.id, validations.questionId))
    .where(
      and(
        eq(validations.organizationId, organizationId),
        inArray(validations.questionId, [...questionIds]),
        inArray(validations.status, SETTLED_VALIDATION_STATUSES),
      ),
    )
    .orderBy(desc(validations.id));
  for (const row of rows) {
    if (!latest.has(row.validation.questionId)) {
      latest.set(row.validation.questionId, validationRowToRecord(row.validation, row.questionWeights));
    }
  }
  return latest;
}

/** The latest run of any status, used by the Config View to show queued/running. */
export function getLatestValidationRun(organizationId: number, questionId: number): Promise<ValidationRecord | null> {
  return findValidation(organizationId, questionId, false);
}

/**
 * The previous settled Validation at the exact same fingerprint as `current`
 * (same config hash, material hash, harness version and model string). Drift
 * compares Reference Scores only within this set: a different configuration is a
 * deliberate change, not drift (ADR-0025).
 */
export async function getPreviousValidationAtFingerprint(
  organizationId: number,
  current: ValidationRecord,
): Promise<ValidationRecord | null> {
  const rows = await getDb()
    .select({ validation: validations, questionWeights: questions.dimensionWeights })
    .from(validations)
    .innerJoin(questions, eq(questions.id, validations.questionId))
    .where(
      and(
        eq(validations.organizationId, organizationId),
        eq(validations.questionId, current.questionId),
        inArray(validations.status, SETTLED_VALIDATION_STATUSES),
        eq(validations.configHash, current.configHash),
        eq(validations.pipelineHash, current.materialHash),
        current.harnessVersion === null
          ? isNull(validations.harnessVersion)
          : eq(validations.harnessVersion, current.harnessVersion),
        current.modelId === null ? isNull(validations.modelId) : eq(validations.modelId, current.modelId),
        lt(validations.id, current.id),
      ),
    )
    .orderBy(desc(validations.id))
    .limit(1);
  return rows[0] ? validationRowToRecord(rows[0].validation, rows[0].questionWeights) : null;
}

export async function getValidationById(
  organizationId: number,
  validationId: number,
): Promise<ValidationRecord | null> {
  const rows = await getDb()
    .select({ validation: validations, questionWeights: questions.dimensionWeights })
    .from(validations)
    .innerJoin(questions, eq(questions.id, validations.questionId))
    .where(and(eq(validations.organizationId, organizationId), eq(validations.id, validationId)))
    .limit(1);
  return rows[0] ? validationRowToRecord(rows[0].validation, rows[0].questionWeights) : null;
}

async function assertQuestionInOrganization(
  organizationId: number,
  questionId: number,
  executor: Executor = getDb(),
): Promise<void> {
  const [question] = await executor
    .select({ id: questions.id })
    .from(questions)
    .where(and(eq(questions.organizationId, organizationId), eq(questions.id, questionId)))
    .limit(1);
  if (!question) throw new Error("Question not found in this Organization.");
}

export interface ValidationWriteInput extends SettledValidationResult {
  questionId: number;
  actorUserId?: number | null;
  actorName?: string | null;
  createdAt?: string;
  completedAt?: string | null;
  error?: string | null;
}

/** Appends a settled Validation certificate (seed and offline generators). */
export async function insertValidation(
  organizationId: number,
  input: ValidationWriteInput,
): Promise<ValidationRecord> {
  await assertQuestionInOrganization(organizationId, input.questionId);
  const createdAt = input.createdAt ?? new Date().toISOString();
  const [row] = await getDb()
    .insert(validations)
    .values({
      organizationId,
      questionId: input.questionId,
      actorUserId: input.actorUserId ?? null,
      actorName: input.actorName ?? null,
      configHash: input.configHash,
      pipelineHash: input.materialHash,
      harnessVersion: input.harnessVersion ?? null,
      modelId: input.modelId ?? null,
      configurationVersion: input.configurationVersion ?? null,
      harnessHash: input.harnessHash ?? null,
      effectiveWeightsJson: input.effectiveWeights ? JSON.stringify(input.effectiveWeights) : null,
      status: input.passed ? "passed" : "failed",
      passed: input.passed,
      resultsJson: JSON.stringify(input.results),
      error: input.error ?? null,
      expectationsJson: input.expectations ? JSON.stringify(input.expectations) : null,
      createdAt,
      completedAt: input.completedAt ?? createdAt,
    })
    .returning();
  return validationRowToRecord(row);
}

export type QueuedValidationInput = ValidationFingerprint & {
  questionId: number;
  actorUserId?: number | null;
  actorName?: string | null;
};

/** Inserts the `queued` run row; accepts a transaction so the job can be enqueued atomically. */
export async function insertQueuedValidation(
  organizationId: number,
  input: QueuedValidationInput,
  executor: Executor = getDb(),
): Promise<ValidationRecord> {
  await assertQuestionInOrganization(organizationId, input.questionId, executor);
  const createdAt = new Date().toISOString();
  const [row] = await executor
    .insert(validations)
    .values({
      organizationId,
      questionId: input.questionId,
      actorUserId: input.actorUserId ?? null,
      actorName: input.actorName ?? null,
      configHash: input.configHash,
      pipelineHash: input.materialHash,
      harnessVersion: input.harnessVersion,
      modelId: input.modelId,
      configurationVersion: input.configurationVersion ?? null,
      harnessHash: input.harnessHash ?? null,
      status: "queued",
      passed: false,
      resultsJson: "[]",
      error: null,
      createdAt,
      completedAt: null,
    })
    .returning();
  return validationRowToRecord(row);
}

/**
 * Claims a run for execution and marks it `running`. A retried job may claim a
 * row left `running` by an expired attempt; an already settled row is not
 * claimed again, so a late duplicate job is a no-op.
 */
export async function markValidationRunning(organizationId: number, validationId: number): Promise<boolean> {
  const rows = await getDb()
    .update(validations)
    .set({ status: "running" })
    .where(and(validationScope(organizationId, validationId), inArray(validations.status, IN_FLIGHT_VALIDATION_STATUSES)))
    .returning({ id: validations.id });
  return rows.length > 0;
}

/**
 * The Question's recorded dimension weights, read for the legacy fallback when a
 * settled Validation row stores no effective weights (#428). Returns null when
 * the Question row is gone, so the record reads as unknown rather than invented.
 */
async function questionDimensionWeightsForValidation(
  organizationId: number,
  questionId: number,
): Promise<string | null> {
  const [row] = await getDb()
    .select({ dimensionWeights: questions.dimensionWeights })
    .from(questions)
    .where(and(eq(questions.organizationId, organizationId), eq(questions.id, questionId)))
    .limit(1);
  return row?.dimensionWeights ?? null;
}

/**
 * Applies a completed validation run (idempotent: only a queued/running row
 * settles). The outcome's own failure reason is stored with it: a replay that
 * ran but did not pass (a halted Turn, a missing judgement, an unelicited field)
 * is as explainable to the operator as a terminal worker error (#146).
 */
export async function settleValidation(
  organizationId: number,
  validationId: number,
  input: SettledValidationResult,
): Promise<ValidationRecord | null> {
  const completedAt = new Date().toISOString();
  const rows = await getDb()
    .update(validations)
    .set({
      status: input.passed ? "passed" : "failed",
      passed: input.passed,
      resultsJson: JSON.stringify(input.results),
      configHash: input.configHash,
      pipelineHash: input.materialHash,
      harnessVersion: input.harnessVersion,
      modelId: input.modelId,
      configurationVersion: input.configurationVersion ?? null,
      harnessHash: input.harnessHash ?? null,
      effectiveWeightsJson: input.effectiveWeights ? JSON.stringify(input.effectiveWeights) : null,
      // A passing outcome carries no error; a failing one preserves whatever the
      // evaluation reported, so Ready and the Validation panel can name it.
      error: input.error ?? null,
      expectationsJson: input.expectations ? JSON.stringify(input.expectations) : null,
      completedAt,
    })
    .where(and(validationScope(organizationId, validationId), inArray(validations.status, IN_FLIGHT_VALIDATION_STATUSES)))
    .returning();
  if (!rows[0]) return null;
  return validationRowToRecord(
    rows[0],
    await questionDimensionWeightsForValidation(organizationId, rows[0].questionId),
  );
}

/** Records a terminal failure for a queued/running run (queue retries exhausted). */
export async function failValidation(
  organizationId: number,
  validationId: number,
  error: string,
): Promise<ValidationRecord | null> {
  const completedAt = new Date().toISOString();
  const rows = await getDb()
    .update(validations)
    .set({ status: "failed", passed: false, error, completedAt })
    .where(and(validationScope(organizationId, validationId), inArray(validations.status, IN_FLIGHT_VALIDATION_STATUSES)))
    .returning();
  if (!rows[0]) return null;
  return validationRowToRecord(
    rows[0],
    await questionDimensionWeightsForValidation(organizationId, rows[0].questionId),
  );
}

/**
 * Fails validation runs whose worker job was lost, expired or hard-killed past
 * the queue timeout. Without this a `running` row would block new runs forever
 * (there is no Session/Attempt projection to sweep like judging has).
 */
export async function failStaleValidations(olderThanIso: string): Promise<number> {
  const rows = await getDb()
    .update(validations)
    .set({
      status: "failed",
      passed: false,
      error: "Validation timed out before the worker recorded a result.",
      completedAt: new Date().toISOString(),
    })
    .where(
      and(
        inArray(validations.status, IN_FLIGHT_VALIDATION_STATUSES),
        sql`${validations.createdAt} < ${olderThanIso}`,
      ),
    )
    .returning({ id: validations.id });
  return rows.length;
}

export async function insertAttempt(
  organizationId: number,
  input: {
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
    createdAt?: string;
  },
): Promise<number> {
  const [question] = await getDb()
    .select({ id: questions.id })
    .from(questions)
    .where(and(eq(questions.organizationId, organizationId), eq(questions.id, input.questionId)))
    .limit(1);
  if (!question) throw new Error("Question not found in this Organization.");
  const [employee] = await getDb()
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.organizationId, organizationId), eq(employees.id, input.employeeId)))
    .limit(1);
  if (!employee) throw new Error("Employee not found in this Organization.");
  const createdAt = input.createdAt ?? new Date().toISOString();
  const [row] = await getDb()
    .insert(attempts)
    .values({
      organizationId,
      questionId: input.questionId,
      employeeId: input.employeeId,
      promptText: input.promptText,
      selectedOptions: input.selectedOptions ? JSON.stringify(input.selectedOptions) : null,
      agentOutput: input.agentOutput,
      resultJson: JSON.stringify(input.result),
      rubricSnapshot: JSON.stringify(input.rubricSnapshot),
      weightedTotal: input.weightedTotal,
      outputScore: input.outputScore,
      promptScore: input.promptScore,
      tokenScore: input.tokenScore,
      createdAt,
    })
    .returning({ id: attempts.id });
  return row.id;
}

export async function listAttemptFacts(organizationId: number): Promise<AttemptFact[]> {
  const rows = await getDb()
    .select({
      functionSlug: functions.slug,
      functionName: functions.name,
      employeeId: attempts.employeeId,
      questionKey: questions.key,
      questionTitle: questions.title,
      type: questions.type,
      weightedTotal: attempts.weightedTotal,
      outputScore: attempts.outputScore,
      promptScore: attempts.promptScore,
      tokenScore: attempts.tokenScore,
      createdAt: attempts.createdAt,
    })
    .from(attempts)
    .innerJoin(questions, eq(questions.id, attempts.questionId))
    .leftJoin(functions, eq(functions.id, questions.functionId))
    .where(
      and(
        eq(attempts.organizationId, organizationId),
        eq(questions.organizationId, organizationId),
        // Only scored Attempts enter analytics; `scoring`/`failed` Open-Ended
        // Attempts have no Weighted Total and must not fabricate one.
        eq(attempts.status, "scored"),
        isNotNull(attempts.weightedTotal),
      ),
    )
    .orderBy(asc(attempts.createdAt));
  return rows.map((row) => ({
    functionSlug: row.functionSlug ?? "unassigned",
    functionName: row.functionName ?? "Unassigned",
    employeeId: row.employeeId,
    questionKey: row.questionKey,
    questionTitle: row.questionTitle,
    type: row.type as QuestionType,
    weightedTotal: row.weightedTotal as number,
    outputScore: row.outputScore,
    promptScore: row.promptScore,
    tokenScore: row.tokenScore,
    createdAt: row.createdAt,
  }));
}

/**
 * The current Rubric Field keys for one Question, ordered as authored. The peer
 * comparison seam passes these in so a configured field no peer stored a value
 * for is still an explicit empty sample (#179).
 */
export async function listRubricFieldKeys(organizationId: number, questionId: number): Promise<string[]> {
  const rows = await getDb()
    .select({ key: rubricFields.key })
    .from(rubricFields)
    .innerJoin(questions, eq(questions.id, rubricFields.questionId))
    .where(and(eq(questions.organizationId, organizationId), eq(rubricFields.questionId, questionId)))
    .orderBy(asc(rubricFields.sortOrder), asc(rubricFields.id));
  return rows.map((row) => row.key);
}

/**
 * Every stored scored Attempt at one Question: the facts the peer comparison
 * read seam aggregates (ticket #179). Preview Sessions never create Attempts, so
 * they cannot appear here; non-scored records are excluded at the source and the
 * pure aggregate re-checks the status.
 */
export async function listPeerAttemptFacts(
  organizationId: number,
  questionId: number,
): Promise<PeerAttemptFact[]> {
  const rows = await getDb()
    .select({
      employeeId: attempts.employeeId,
      status: attempts.status,
      weightedTotal: attempts.weightedTotal,
      outputScore: attempts.outputScore,
      promptScore: attempts.promptScore,
      resultJson: attempts.resultJson,
    })
    .from(attempts)
    .where(
      and(
        eq(attempts.organizationId, organizationId),
        eq(attempts.questionId, questionId),
        eq(attempts.status, "scored"),
      ),
    )
    .orderBy(asc(attempts.id));
  return rows.map((row) => ({
    employeeId: row.employeeId,
    status: row.status as PeerAttemptFact["status"],
    weightedTotal: row.weightedTotal,
    outputScore: row.outputScore,
    promptScore: row.promptScore,
    resultJson: row.resultJson,
  }));
}

export interface FinalScoreFactRow extends AttemptScoreFact {
  employeeId: number;
  questionId: number;
  questionKey: string;
  questionTitle: string;
  functionSlug: string;
  attemptAggregation: AttemptAggregation;
}

/** Every Attempt fact needed to derive Final Scores for the dashboard. */
export async function listFinalScoreFacts(organizationId: number): Promise<FinalScoreFactRow[]> {
  const rows = await getDb()
    .select({
      id: attempts.id,
      employeeId: attempts.employeeId,
      questionId: attempts.questionId,
      questionKey: questions.key,
      questionTitle: questions.title,
      functionSlug: functions.slug,
      attemptAggregation: questions.attemptAggregation,
      status: attempts.status,
      weightedTotal: attempts.weightedTotal,
      createdAt: attempts.createdAt,
    })
    .from(attempts)
    .innerJoin(questions, eq(questions.id, attempts.questionId))
    .leftJoin(functions, eq(functions.id, questions.functionId))
    .leftJoin(sessions, eq(sessions.id, attempts.sessionId))
    .leftJoin(
      assessmentAttempts,
      and(
        eq(assessmentAttempts.id, sessions.assessmentAttemptId),
        eq(assessmentAttempts.organizationId, organizationId),
      ),
    )
    .where(
      and(
        eq(attempts.organizationId, organizationId),
        eq(questions.organizationId, organizationId),
        // A `pending` Session record in an in-progress Assessment Attempt is not
        // a final score fact yet; once the Attempt is submitted it stays in the
        // facts and counts 0 under the 0-rule if it is still pending (#366).
        or(
          ne(attempts.status, "pending"),
          eq(assessmentAttempts.status, "submitted"),
        ),
      ),
    )
    .orderBy(asc(attempts.createdAt), asc(attempts.id));
  return rows.map((row) => ({
    id: row.id,
    employeeId: row.employeeId,
    questionId: row.questionId,
    questionKey: row.questionKey,
    questionTitle: row.questionTitle,
    functionSlug: row.functionSlug ?? "unassigned",
    attemptAggregation: row.attemptAggregation as AttemptAggregation,
    status: row.status as AttemptScoreFact["status"],
    weightedTotal: row.weightedTotal,
    createdAt: new Date(row.createdAt).toISOString(),
  }));
}

export interface QuestionTokenUsage {
  questionId: number;
  tokens: number;
}

/**
 * Recorded Agent Under Test token usage per Question, for the pilot dashboard's
 * per-Question usage column. A Turn with Repeat Count runs stores every run's
 * usage in `runsJson`, so all runs are summed; single-run Turns fall back to the
 * `tokensJson` projection. Only examinee Sessions are counted — Preview Sessions
 * are excluded from every analytic — but abandoned/expired examinee Sessions are
 * included because their token spend is real cost.
 */
export async function listQuestionTokenUsage(organizationId: number): Promise<QuestionTokenUsage[]> {
  const rows = await getDb()
    .select({ questionId: sessions.questionId, tokensJson: turns.tokensJson, runsJson: turns.runsJson })
    .from(turns)
    .innerJoin(sessions, eq(sessions.id, turns.sessionId))
    .where(
      and(
        eq(turns.organizationId, organizationId),
        eq(sessions.organizationId, organizationId),
        eq(sessions.origin, "examinee"),
      ),
    );
  const byQuestion = new Map<number, number>();
  for (const row of rows) {
    const total = turnTokenTotal(row.runsJson, row.tokensJson);
    if (total === 0) continue;
    byQuestion.set(row.questionId, (byQuestion.get(row.questionId) ?? 0) + total);
  }
  return [...byQuestion.entries()].map(([questionId, tokens]) => ({ questionId, tokens }));
}

/** Sums every recorded run's total tokens when per-run evidence exists. */
function turnTokenTotal(runsJson: string | null, tokensJson: string | null): number {
  const readTotal = (value: unknown): number => {
    if (!value || typeof value !== "object") return 0;
    const total = (value as { total?: unknown }).total;
    return typeof total === "number" && Number.isFinite(total) ? total : 0;
  };
  if (runsJson) {
    try {
      const runs = JSON.parse(runsJson) as { tokens?: unknown }[];
      if (Array.isArray(runs) && runs.length > 0) {
        const summed = runs.reduce((sum, run) => sum + readTotal(run?.tokens), 0);
        if (summed > 0) return summed;
      }
    } catch {
      // Fall through to the single-run projection.
    }
  }
  if (!tokensJson) return 0;
  try {
    return readTotal(JSON.parse(tokensJson));
  } catch {
    return 0;
  }
}

/**
 * Earlier examinee Conversation Submissions on the same Question, newest first.
 * The finish-time duplicate advisory compares against these (ADR-0033); only
 * examinee Sessions are considered, so a Preview cannot pollute the signal.
 */
export async function listPriorConversationSubmissions(
  organizationId: number,
  questionId: number,
  excludeSessionId: number,
  limit = 200,
): Promise<string[]> {
  const rows = await getDb()
    .select({ text: sessions.submissionText })
    .from(sessions)
    .where(
      and(
        eq(sessions.organizationId, organizationId),
        eq(sessions.questionId, questionId),
        eq(sessions.origin, "examinee"),
        ne(sessions.id, excludeSessionId),
        isNotNull(sessions.submissionText),
      ),
    )
    .orderBy(desc(sessions.createdAt))
    .limit(limit);
  return rows.map((row) => row.text ?? "").filter((text) => text.trim() !== "");
}

/** A Preview Session has no Attempt row; its scored result lives in the Session result JSON. */
function previewWeightedTotal(resultJson: string | null): number | null {
  if (!resultJson) return null;
  try {
    const parsed = JSON.parse(resultJson) as { weightedTotal?: unknown };
    return typeof parsed.weightedTotal === "number" && Number.isFinite(parsed.weightedTotal)
      ? parsed.weightedTotal
      : null;
  } catch {
    return null;
  }
}

/** One row in the admin Session register: a stored Session and its Attempt, if any. */
export interface TerminalSessionRow {
  sessionId: number;
  questionId: number;
  questionKey: string;
  questionTitle: string;
  type: QuestionType;
  functionSlug: string;
  functionName: string;
  origin: "examinee" | "preview";
  status: "finished" | "expired";
  employeeId: number | null;
  employeeName: string | null;
  /** The employee's email; the Session register filters search it (#225). */
  employeeEmail: string | null;
  startedAt: string;
  endedAt: string | null;
  attemptId: number | null;
  attemptStatus: "pending" | "scored" | "scoring" | "failed" | "unscored" | null;
  /** The Session's judging state; a Preview has no Attempt to carry it. */
  judgeStatus: "pending" | "completed" | "failed" | null;
  /** The Attempt's Weighted Total, or a scored Preview's result total (it has no Attempt row). */
  resultScore: number | null;
  scoredAt: string | null;
}

/**
 * The Session register: terminal Sessions for one Question, one Employee or the
 * whole Organization, with their Attempt when one exists. The employee search and
 * finished-date bounds are applied in SQL so the register never loads every
 * terminal Session to filter it in memory (#225). Abandoned Sessions never carry
 * evidence and active Sessions are not yet frozen, so both are excluded.
 * Preview Sessions stay in the list with a null employee and Attempt; the admin
 * page separates them from employee Attempts, and an employee's own list filters
 * to their terminal Sessions.
 */
export async function listTerminalSessions(
  organizationId: number,
  filters: {
    questionId?: number;
    employeeId?: number;
    /** Case-insensitive name/email fragment, matched in SQL (#225). */
    employeeSearch?: string;
    /** Inclusive finished-day bounds, matched in SQL (#225). */
    finishedFrom?: string;
    finishedTo?: string;
  } = {},
): Promise<TerminalSessionRow[]> {
  const conditions = [
    eq(sessions.organizationId, organizationId),
    eq(questions.organizationId, organizationId),
    inArray(sessions.status, ["finished", "expired"]),
  ];
  if (filters.questionId !== undefined) conditions.push(eq(sessions.questionId, filters.questionId));
  if (filters.employeeId !== undefined) conditions.push(eq(sessions.employeeId, filters.employeeId));
  if (filters.employeeSearch !== undefined && filters.employeeSearch.trim() !== "") {
    const pattern = questionLogKeywordPattern(filters.employeeSearch);
    conditions.push(sql`(${employees.name} ILIKE ${pattern} OR ${employees.email} ILIKE ${pattern})`);
  }
  if (filters.finishedFrom !== undefined) {
    conditions.push(sql`${sessions.endedAt} >= ${`${filters.finishedFrom}T00:00:00.000Z`}`);
  }
  if (filters.finishedTo !== undefined) {
    conditions.push(sql`${sessions.endedAt} <= ${`${filters.finishedTo}T23:59:59.999Z`}`);
  }
  const rows = await getDb()
    .select({
      sessionId: sessions.id,
      questionId: sessions.questionId,
      questionKey: questions.key,
      questionTitle: questions.title,
      type: questions.type,
      functionSlug: functions.slug,
      functionName: functions.name,
      origin: sessions.origin,
      status: sessions.status,
      employeeId: sessions.employeeId,
      employeeName: employees.name,
      employeeEmail: employees.email,
      startedAt: sessions.startedAt,
      endedAt: sessions.endedAt,
      attemptId: attempts.id,
      attemptStatus: attempts.status,
      judgeStatus: sessions.judgeStatus,
      weightedTotal: attempts.weightedTotal,
      resultJson: sessions.resultJson,
      scoredAt: attempts.scoredAt,
    })
    .from(sessions)
    .innerJoin(questions, eq(questions.id, sessions.questionId))
    .leftJoin(functions, eq(functions.id, questions.functionId))
    .leftJoin(employees, eq(employees.id, sessions.employeeId))
    .leftJoin(attempts, eq(attempts.sessionId, sessions.id))
    .where(and(...conditions))
    .orderBy(desc(sessions.endedAt), desc(sessions.id));
  return rows.map((row) => ({
    sessionId: row.sessionId,
    questionId: row.questionId,
    questionKey: row.questionKey,
    questionTitle: row.questionTitle,
    type: row.type as QuestionType,
    functionSlug: row.functionSlug ?? "unassigned",
    functionName: row.functionName ?? "Unassigned",
    origin: row.origin as TerminalSessionRow["origin"],
    status: row.status as TerminalSessionRow["status"],
    employeeId: row.employeeId,
    employeeName: row.employeeName,
    employeeEmail: row.employeeEmail,
    startedAt: new Date(row.startedAt).toISOString(),
    endedAt: row.endedAt ? new Date(row.endedAt).toISOString() : null,
    attemptId: row.attemptId,
    attemptStatus: row.attemptStatus as TerminalSessionRow["attemptStatus"],
    judgeStatus: row.judgeStatus as TerminalSessionRow["judgeStatus"],
    resultScore: row.attemptId !== null ? row.weightedTotal : previewWeightedTotal(row.resultJson),
    scoredAt: row.scoredAt ? new Date(row.scoredAt).toISOString() : null,
  }));
}

export interface ActiveEmployeeSessionRow {
  sessionId: number;
  questionId: number;
  startedAt: string;
  timeLimitSeconds: number;
  /** The published Assessment the live Session was started under, or null. */
  assessmentId: number | null;
}

/**
 * The employee's live examinee Sessions, at most one per Question (a partial
 * unique index enforces it). The direct-Question access gate uses this to show
 * Resume instead of Start, and to lazily expire Sessions whose time limit has
 * passed so a stale "active" row never blocks a fresh attempt.
 */
export async function listActiveEmployeeSessions(
  organizationId: number,
  employeeId: number,
): Promise<ActiveEmployeeSessionRow[]> {
  const rows = await getDb()
    .select({
      sessionId: sessions.id,
      questionId: sessions.questionId,
      startedAt: sessions.startedAt,
      timeLimitSeconds: sessions.timeLimitSeconds,
      assessmentId: sessions.assessmentId,
    })
    .from(sessions)
    .where(
      and(
        eq(sessions.organizationId, organizationId),
        eq(sessions.employeeId, employeeId),
        eq(sessions.origin, "examinee"),
        eq(sessions.status, "active"),
      ),
    )
    .orderBy(asc(sessions.startedAt));
  return rows.map((row) => ({
    sessionId: row.sessionId,
    questionId: row.questionId,
    startedAt: new Date(row.startedAt).toISOString(),
    timeLimitSeconds: row.timeLimitSeconds,
    assessmentId: row.assessmentId ?? null,
  }));
}

export async function counts(
  organizationId: number,
): Promise<{ functions: number; employees: number; questions: number; attempts: number }> {
  const result = await getDb().execute<{
    functions: number;
    employees: number;
    questions: number;
    attempts: number;
  }>(sql`
    SELECT
      (SELECT COUNT(*)::int FROM functions WHERE organization_id = ${organizationId}) AS functions,
      (SELECT COUNT(*)::int FROM employees WHERE organization_id = ${organizationId}) AS employees,
      (SELECT COUNT(*)::int FROM questions WHERE organization_id = ${organizationId}) AS questions,
      (SELECT COUNT(*)::int FROM attempts WHERE organization_id = ${organizationId}) AS attempts`);
  const row = result.rows[0];
  return {
    functions: Number(row?.functions ?? 0),
    employees: Number(row?.employees ?? 0),
    questions: Number(row?.questions ?? 0),
    attempts: Number(row?.attempts ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Usage records (ADR-0034, ticket #38)
// ---------------------------------------------------------------------------

/** One immutable usage event to record inside the caller's transaction. */
export interface UsageRecordInsert {
  organizationId: number;
  sessionId: number;
  questionId: number;
  employeeId: number | null;
  turnId: number | null;
  attemptId: number | null;
  activity: UsageActivity;
  modelId: string | null;
  tokens: { input: number; output: number; total: number };
  cost: CostSnapshot;
  durationMs: number | null;
  createdAt: string;
}

/** Writes one usage event's immutable row (ADR-0034). */
export async function insertUsageRecords(
  executor: Executor,
  rows: readonly UsageRecordInsert[],
): Promise<void> {
  if (rows.length === 0) return;
  await executor.insert(usageRecords).values(
    rows.map((row) => ({
      organizationId: row.organizationId,
      sessionId: row.sessionId,
      questionId: row.questionId,
      employeeId: row.employeeId,
      turnId: row.turnId,
      attemptId: row.attemptId,
      activity: row.activity,
      modelId: row.modelId,
      tokensInput: row.tokens.input,
      tokensOutput: row.tokens.output,
      tokensTotal: row.tokens.total,
      pricingJson: row.cost.pricing === null ? null : JSON.stringify(row.cost.pricing),
      providerCostAmount: row.cost.providerReported?.amount ?? null,
      providerCostCurrency: row.cost.providerReported?.currency ?? null,
      costAmount: row.cost.amount,
      costCurrency: row.cost.currency,
      costSource: row.cost.source,
      durationMs: row.durationMs,
      createdAt: row.createdAt,
    })),
  );
}

/**
 * Every usage fact for one Organization, joined to its Question/Function/employee
 * for the read-only cost report. Preview rows are returned and filtered by the
 * aggregation so the report can report how many were excluded.
 */
export async function listUsageRecords(organizationId: number): Promise<UsageRecordFact[]> {
  const rows = await getDb()
    .select({
      sessionId: usageRecords.sessionId,
      questionId: usageRecords.questionId,
      questionKey: questions.key,
      questionTitle: questions.title,
      functionSlug: functions.slug,
      functionName: functions.name,
      employeeId: usageRecords.employeeId,
      employeeName: employees.name,
      turnId: usageRecords.turnId,
      attemptId: usageRecords.attemptId,
      activity: usageRecords.activity,
      modelId: usageRecords.modelId,
      tokensInput: usageRecords.tokensInput,
      tokensOutput: usageRecords.tokensOutput,
      tokensTotal: usageRecords.tokensTotal,
      costAmount: usageRecords.costAmount,
      costCurrency: usageRecords.costCurrency,
      costSource: usageRecords.costSource,
      durationMs: usageRecords.durationMs,
      createdAt: usageRecords.createdAt,
      origin: sessions.origin,
    })
    .from(usageRecords)
    .innerJoin(
      sessions,
      and(eq(sessions.id, usageRecords.sessionId), eq(sessions.organizationId, organizationId)),
    )
    .innerJoin(questions, eq(questions.id, usageRecords.questionId))
    .leftJoin(functions, eq(functions.id, questions.functionId))
    .leftJoin(employees, eq(employees.id, usageRecords.employeeId))
    .where(eq(usageRecords.organizationId, organizationId))
    .orderBy(asc(usageRecords.createdAt), asc(usageRecords.id));
  return rows.map((row) => ({
    sessionId: row.sessionId,
    questionId: row.questionId,
    questionKey: row.questionKey,
    questionTitle: row.questionTitle,
    functionSlug: row.functionSlug ?? "unassigned",
    functionName: row.functionName ?? "Unassigned",
    employeeId: row.employeeId,
    employeeName: row.employeeName ?? null,
    turnId: row.turnId,
    attemptId: row.attemptId,
    activity: row.activity as UsageActivity,
    modelId: row.modelId,
    tokensInput: row.tokensInput,
    tokensOutput: row.tokensOutput,
    tokensTotal: row.tokensTotal,
    costAmount: row.costAmount,
    costCurrency: row.costCurrency,
    costSource: row.costSource as "provider" | "pricing",
    durationMs: row.durationMs,
    createdAt: new Date(row.createdAt).toISOString(),
    origin: row.origin as "examinee" | "preview",
  }));
}
