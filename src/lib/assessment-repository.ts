/**
 * Organization-scoped Assessment repository (T-R1-242).
 *
 * Every read and write takes an `organizationId` and filters on it, exactly like
 * `src/lib/repository.ts` (ADR-0010): the tenancy condition lives in the data
 * access layer. The Assessment is the container that owns the ordered Questions,
 * the assessment-wide scoring weights, the Attempt policy, the report granularity
 * and the Examinee membership. Publishing appends an immutable snapshot row; it
 * never rewrites a published version.
 *
 * See docs/specs/assessment-owned-scoring-and-attempt-policy.md.
 */

import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { loadAssessmentMonitoringCounts } from "./assessment-monitoring";
import { getDb } from "./db/client";
import {
  assessmentAttempts,
  assessmentExaminees,
  assessmentFunctions,
  assessmentQuestions,
  assessmentVersions,
  assessments,
  attempts,
  employees,
  events,
  functions,
  questions,
  sessions,
  type AssessmentRow,
  type AssessmentVersionRow,
} from "./db/schema";
import { getLatestValidations, getQuestionById } from "./repository";
import { checkReadiness } from "./readiness";
import {
  assessmentPublishBlocker,
  assessmentWeightsFromColumns,
  DEFAULT_ASSESSMENT_ATTEMPT_POLICY,
  DEFAULT_ASSESSMENT_REPORT_GRANULARITY,
  DEFAULT_ASSESSMENT_WEIGHTS,
  hasWeightedQuestions,
  normaliseAssessmentAttemptPolicy,
  normaliseAssessmentVersionSnapshot,
  normaliseAssessmentWeights,
  normaliseReportGranularity,
  validateAssessmentAttemptPolicy,
  validateAssessmentDueDate,
  validateAssessmentTimeLimit,
  validateAssessmentWeights,
} from "./assessment-rules";
import {
  ASSESSMENT_RESULT_RULE,
  DEFAULT_ASSESSMENT_TIME_LIMIT_SECONDS,
  type AssessmentQuestionSummary,
  type AssessmentRecord,
  type AssessmentReportGranularity,
  type AssessmentStatus,
  type AssessmentSummary,
  type AssessmentVersionRecord,
  type AssessmentVersionSnapshot,
  type AttemptPolicy,
  type DimensionWeights,
} from "./types";

/** The actor an Assessment save or publish is attributed to. */
export interface AssessmentActor {
  userId: number | null;
  name: string;
}

/** The fields a builder save may change on the draft. */
export interface AssessmentDraftUpdate {
  name?: string;
  description?: string;
  weights?: Partial<DimensionWeights>;
  attemptPolicy?: Partial<AttemptPolicy>;
  /** The required Assessment-level time limit in seconds (300–10800). */
  timeLimitSeconds?: number;
  /** The display-only due date (`YYYY-MM-DD`), or null to clear it. */
  dueDate?: string | null;
  reportGranularity?: Partial<AssessmentReportGranularity>;
  /** Replaces the ordered Question membership when present. */
  questionIds?: number[];
  /** Replaces the Function membership when present. */
  functionIds?: number[];
  /** Replaces the named-Examinee membership when present. */
  examineeIds?: number[];
}

/**
 * A new Assessment starts empty with the confirmed defaults: 45/45/10 weights,
 * one attempt, a required 30-minute time limit and no due date.
 */
export function defaultAssessmentDraft(name = "Untitled assessment"): {
  name: string;
  weights: DimensionWeights;
  attemptPolicy: AttemptPolicy;
  timeLimitSeconds: number;
  dueDate: string | null;
  reportGranularity: AssessmentReportGranularity;
} {
  return {
    name,
    weights: { ...DEFAULT_ASSESSMENT_WEIGHTS },
    attemptPolicy: { ...DEFAULT_ASSESSMENT_ATTEMPT_POLICY },
    timeLimitSeconds: DEFAULT_ASSESSMENT_TIME_LIMIT_SECONDS,
    dueDate: null,
    reportGranularity: { ...DEFAULT_ASSESSMENT_REPORT_GRANULARITY },
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

function mapQuestionSummary(row: {
  questionId: number;
  key: string;
  title: string;
  type: string;
  sortOrder: number;
  functionSlug: string;
  functionName: string;
}): AssessmentQuestionSummary {
  return {
    questionId: row.questionId,
    key: row.key,
    title: row.title,
    type: row.type as AssessmentQuestionSummary["type"],
    sortOrder: row.sortOrder,
    functionSlug: row.functionSlug,
    functionName: row.functionName,
  };
}

/**
 * Child rows (`assessment_questions`, `_functions`, `_examinees`) are keyed by the
 * parent Assessment, not by the Organization: the caller has already loaded the
 * parent through an Organization-scoped read, so a cross-tenant Assessment id
 * cannot reach this query.
 *
 * The Function join is a LEFT JOIN: since #325 a Question is Function-free, and a
 * Function-free Question added to an Assessment must stay a member (and freeze
 * into the published version) even though it has no stored Function (#336).
 */
async function loadAssessmentQuestions(assessmentId: number): Promise<AssessmentQuestionSummary[]> {
  const rows = await getDb()
    .select({
      questionId: assessmentQuestions.questionId,
      key: questions.key,
      title: questions.title,
      type: questions.type,
      sortOrder: assessmentQuestions.sortOrder,
      functionSlug: sql<string>`coalesce(${functions.slug}, 'unassigned')`,
      functionName: sql<string>`coalesce(${functions.name}, 'Unassigned')`,
    })
    .from(assessmentQuestions)
    .innerJoin(questions, eq(questions.id, assessmentQuestions.questionId))
    .leftJoin(functions, eq(functions.id, questions.functionId))
    .where(eq(assessmentQuestions.assessmentId, assessmentId))
    .orderBy(asc(assessmentQuestions.sortOrder), asc(assessmentQuestions.id));
  return rows.map(mapQuestionSummary);
}

function assessmentRowToRecord(
  row: AssessmentRow,
  parts: {
    questions: AssessmentQuestionSummary[];
    functionIds: number[];
    examineeIds: number[];
    publishedVersion: number | null;
  },
): AssessmentRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    description: row.description,
    status: row.status as AssessmentStatus,
    weights: assessmentWeightsFromColumns(row),
    attemptPolicy: {
      maxAttempts: row.maxAttempts,
      unlimitedAttempts: row.unlimitedAttempts,
      attemptAggregation: row.attemptAggregation as AttemptPolicy["attemptAggregation"],
    },
    timeLimitSeconds: row.timeLimitSeconds,
    dueDate: row.dueDate ?? null,
    reportGranularity: normaliseReportGranularity(JSON.parse(row.reportGranularity || "{}")),
    questions: parts.questions,
    functionIds: parts.functionIds,
    examineeIds: parts.examineeIds,
    publishedVersion: parts.publishedVersion,
    publishedAt: row.publishedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** The latest published version number per Assessment, in one query. */
async function latestVersionNumbers(
  organizationId: number,
  assessmentIds: number[],
): Promise<Map<number, number>> {
  if (assessmentIds.length === 0) return new Map();
  const rows = await getDb()
    .select({
      assessmentId: assessmentVersions.assessmentId,
      version: sql<number>`max(${assessmentVersions.version})`,
    })
    .from(assessmentVersions)
    .where(
      and(
        eq(assessmentVersions.organizationId, organizationId),
        inArray(assessmentVersions.assessmentId, assessmentIds),
      ),
    )
    .groupBy(assessmentVersions.assessmentId);
  return new Map(rows.map((row) => [row.assessmentId, Number(row.version)]));
}

/** One Assessment in full (draft settings, ordered Questions and memberships). */
export async function getAssessment(organizationId: number, id: number): Promise<AssessmentRecord | null> {
  const [row] = await getDb()
    .select()
    .from(assessments)
    .where(and(eq(assessments.organizationId, organizationId), eq(assessments.id, id)))
    .limit(1);
  if (!row) return null;
  const [questionRows, functionRows, examineeRows, versions] = await Promise.all([
    loadAssessmentQuestions(id),
    getDb()
      .select({ functionId: assessmentFunctions.functionId })
      .from(assessmentFunctions)
      .where(eq(assessmentFunctions.assessmentId, id)),
    getDb()
      .select({ employeeId: assessmentExaminees.employeeId })
      .from(assessmentExaminees)
      .where(eq(assessmentExaminees.assessmentId, id)),
    latestVersionNumbers(organizationId, [id]),
  ]);
  return assessmentRowToRecord(row, {
    questions: questionRows,
    functionIds: functionRows.map((entry) => entry.functionId),
    examineeIds: examineeRows.map((entry) => entry.employeeId),
    publishedVersion: versions.get(id) ?? null,
  });
}

/**
 * The Assessments list. Counts are resolved in a bounded number of queries (no
 * per-row query): the outcome is the same summary shape the admin table reads.
 */
export async function listAssessments(organizationId: number): Promise<AssessmentSummary[]> {
  const rows = await getDb()
    .select()
    .from(assessments)
    .where(eq(assessments.organizationId, organizationId))
    .orderBy(desc(assessments.updatedAt), asc(assessments.id));
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);

  const [questionRows, functionRows, examineeRows] = await Promise.all([
    getDb()
      .select({ assessmentId: assessmentQuestions.assessmentId })
      .from(assessmentQuestions)
      .where(inArray(assessmentQuestions.assessmentId, ids)),
    getDb()
      .select({
        assessmentId: assessmentFunctions.assessmentId,
        functionId: assessmentFunctions.functionId,
        name: functions.name,
      })
      .from(assessmentFunctions)
      .innerJoin(functions, eq(functions.id, assessmentFunctions.functionId))
      .where(inArray(assessmentFunctions.assessmentId, ids)),
    getDb()
      .select({ assessmentId: assessmentExaminees.assessmentId, employeeId: assessmentExaminees.employeeId })
      .from(assessmentExaminees)
      .where(inArray(assessmentExaminees.assessmentId, ids)),
  ]);

  // Function membership includes every employee of every selected Function.
  const functionIds = [...new Set(functionRows.map((row) => row.functionId))];
  const employeeRows =
    functionIds.length > 0
      ? await getDb()
          .select({ id: employees.id, functionId: employees.functionId })
          .from(employees)
          .where(and(eq(employees.organizationId, organizationId), inArray(employees.functionId, functionIds)))
      : [];
  const employeesByFunction = new Map<number, number[]>();
  for (const employee of employeeRows) {
    const list = employeesByFunction.get(employee.functionId) ?? [];
    list.push(employee.id);
    employeesByFunction.set(employee.functionId, list);
  }

  const questionCounts = new Map<number, number>();
  for (const row of questionRows) questionCounts.set(row.assessmentId, (questionCounts.get(row.assessmentId) ?? 0) + 1);

  const functionNames = new Map<number, string[]>();
  const functionIdsByAssessment = new Map<number, number[]>();
  for (const row of functionRows) {
    functionNames.set(row.assessmentId, [...(functionNames.get(row.assessmentId) ?? []), row.name]);
    functionIdsByAssessment.set(row.assessmentId, [
      ...(functionIdsByAssessment.get(row.assessmentId) ?? []),
      row.functionId,
    ]);
  }

  const examineeIdsByAssessment = new Map<number, number[]>();
  for (const row of examineeRows) {
    examineeIdsByAssessment.set(row.assessmentId, [
      ...(examineeIdsByAssessment.get(row.assessmentId) ?? []),
      row.employeeId,
    ]);
  }

  // Real monitoring counts (#338): distinct employees with an Attempt or an
  // examinee Session under the Assessment; Preview Runs never count as started.
  const monitoring = await loadAssessmentMonitoringCounts(organizationId, ids);

  return rows.map((row) => {
    const included = new Set<number>(examineeIdsByAssessment.get(row.id) ?? []);
    for (const functionId of functionIdsByAssessment.get(row.id) ?? []) {
      for (const employeeId of employeesByFunction.get(functionId) ?? []) included.add(employeeId);
    }
    const counts = monitoring.get(row.id);
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      status: row.status as AssessmentStatus,
      questionCount: questionCounts.get(row.id) ?? 0,
      examineeCount: included.size,
      functionNames: functionNames.get(row.id) ?? [],
      startedCount: counts?.startedCount ?? 0,
      inProgressAttempts: counts?.inProgressAttempts ?? 0,
      submittedAttempts: counts?.submittedAttempts ?? 0,
      previewRunCount: counts?.previewRunCount ?? 0,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  });
}

/** Every immutable published version of one Assessment, newest first. */
export async function listAssessmentVersions(
  organizationId: number,
  assessmentId: number,
): Promise<AssessmentVersionRecord[]> {
  const rows = await getDb()
    .select()
    .from(assessmentVersions)
    .where(
      and(
        eq(assessmentVersions.organizationId, organizationId),
        eq(assessmentVersions.assessmentId, assessmentId),
      ),
    )
    .orderBy(desc(assessmentVersions.version));
  return rows.map(mapVersionRow);
}

/** One published version by id (the frozen snapshot a delivered Session pins). */
export async function getAssessmentVersion(
  organizationId: number,
  versionId: number,
): Promise<AssessmentVersionRecord | null> {
  const [row] = await getDb()
    .select()
    .from(assessmentVersions)
    .where(and(eq(assessmentVersions.organizationId, organizationId), eq(assessmentVersions.id, versionId)))
    .limit(1);
  return row ? mapVersionRow(row) : null;
}

/** The newest published version, or null before the first publish. */
export async function getLatestAssessmentVersion(
  organizationId: number,
  assessmentId: number,
): Promise<AssessmentVersionRecord | null> {
  const [row] = await getDb()
    .select()
    .from(assessmentVersions)
    .where(
      and(
        eq(assessmentVersions.organizationId, organizationId),
        eq(assessmentVersions.assessmentId, assessmentId),
      ),
    )
    .orderBy(desc(assessmentVersions.version))
    .limit(1);
  return row ? mapVersionRow(row) : null;
}

function mapVersionRow(row: AssessmentVersionRow): AssessmentVersionRecord {
  return {
    id: row.id,
    assessmentId: row.assessmentId,
    version: row.version,
    actorName: row.actorName,
    // Snapshots published before the Assessment-level time limit and due date
    // resolve their defaults here (30 minutes, no due date, equal-question@1);
    // the stored JSON is never rewritten.
    snapshot: normaliseAssessmentVersionSnapshot(JSON.parse(row.snapshotJson)),
    createdAt: row.createdAt,
  };
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

/** Create an empty draft Assessment with the confirmed defaults. */
export async function createAssessment(
  organizationId: number,
  input: {
    name: string;
    description?: string;
    /** The required Assessment-level time limit in seconds (default 1800). */
    timeLimitSeconds?: number;
    /** The display-only due date (`YYYY-MM-DD`), or null. */
    dueDate?: string | null;
  },
): Promise<AssessmentRecord> {
  const timestamp = nowIso();
  const draft = defaultAssessmentDraft(input.name.trim() || "Untitled assessment");
  let timeLimitSeconds = draft.timeLimitSeconds;
  if (input.timeLimitSeconds !== undefined) {
    const validation = validateAssessmentTimeLimit(input.timeLimitSeconds);
    if (!validation.ok) throw new Error(validation.error ?? "The Assessment time limit is invalid.");
    timeLimitSeconds = input.timeLimitSeconds;
  }
  let dueDate = draft.dueDate;
  if (input.dueDate !== undefined) {
    const validation = validateAssessmentDueDate(input.dueDate);
    if (!validation.ok) throw new Error(validation.error);
    dueDate = validation.value;
  }
  const [row] = await getDb()
    .insert(assessments)
    .values({
      organizationId,
      name: draft.name,
      description: input.description ?? "",
      status: "draft",
      outputWeight: draft.weights.output,
      promptWeight: draft.weights.prompt,
      tokenEfficiencyWeight: draft.weights.token_efficiency,
      maxAttempts: draft.attemptPolicy.maxAttempts,
      unlimitedAttempts: draft.attemptPolicy.unlimitedAttempts === true,
      attemptAggregation: draft.attemptPolicy.attemptAggregation,
      timeLimitSeconds,
      dueDate,
      reportGranularity: JSON.stringify(draft.reportGranularity),
      createdAt: timestamp,
      updatedAt: timestamp,
    })
    .returning();
  return assessmentRowToRecord(row, {
    questions: [],
    functionIds: [],
    examineeIds: [],
    publishedVersion: null,
  });
}

/**
 * Validate that every id belongs to the Organization before a membership write;
 * a cross-tenant id must never enter a membership row.
 */
async function assertQuestionIds(organizationId: number, ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const unique = [...new Set(ids)];
  const rows = await getDb()
    .select({ id: questions.id })
    .from(questions)
    .where(and(eq(questions.organizationId, organizationId), inArray(questions.id, unique)));
  if (rows.length !== unique.length) throw new Error("One or more Question ids do not belong to this Organization.");
}

async function assertFunctionIds(organizationId: number, ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const unique = [...new Set(ids)];
  const rows = await getDb()
    .select({ id: functions.id })
    .from(functions)
    .where(and(eq(functions.organizationId, organizationId), inArray(functions.id, unique)));
  if (rows.length !== unique.length) throw new Error("One or more Function ids do not belong to this Organization.");
}

async function assertEmployeeIds(organizationId: number, ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const unique = [...new Set(ids)];
  const rows = await getDb()
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.organizationId, organizationId), inArray(employees.id, unique)));
  if (rows.length !== unique.length) throw new Error("One or more Employee ids do not belong to this Organization.");
}

/** Structural equality for the three dimension weights. */
function sameWeights(left: DimensionWeights, right: DimensionWeights): boolean {
  return left.output === right.output && left.prompt === right.prompt && left.token_efficiency === right.token_efficiency;
}

/** Apply a builder save to the draft (settings and, when given, memberships). */
export async function updateAssessmentDraft(
  organizationId: number,
  assessmentId: number,
  update: AssessmentDraftUpdate,
): Promise<AssessmentRecord | null> {
  const db = getDb();
  const existing = await getAssessment(organizationId, assessmentId);
  if (!existing) return null;

  if (update.questionIds) await assertQuestionIds(organizationId, update.questionIds);
  if (update.functionIds) await assertFunctionIds(organizationId, update.functionIds);
  if (update.examineeIds) await assertEmployeeIds(organizationId, update.examineeIds);

  const weights = update.weights ? normaliseAssessmentWeights({ ...existing.weights, ...update.weights }) : null;
  const policy = update.attemptPolicy
    ? normaliseAssessmentAttemptPolicy({ ...existing.attemptPolicy, ...update.attemptPolicy })
    : null;
  // A draft may hold an incomplete or invalid split: the spec says the weights are
  // authored and saved as a draft and only publishing requires the total of 100.
  // The Attempt policy is required for every draft, so it is validated here.
  if (policy) {
    const validation = validateAssessmentAttemptPolicy(policy);
    if (!validation.ok) throw new Error(validation.error);
  }
  const granularity = update.reportGranularity
    ? normaliseReportGranularity({ ...existing.reportGranularity, ...update.reportGranularity })
    : null;

  // The time limit and due date are stored on the draft and validated on save:
  // the time limit is required and must be 5–180 minutes; the due date is optional
  // and display-only. "Not provided" leaves the current value alone.
  let timeLimitSeconds: number | null = null;
  if (update.timeLimitSeconds !== undefined) {
    const validation = validateAssessmentTimeLimit(update.timeLimitSeconds);
    if (!validation.ok) throw new Error(validation.error ?? "The Assessment time limit is invalid.");
    timeLimitSeconds = update.timeLimitSeconds;
  }
  let dueDate: string | null | undefined;
  if (update.dueDate !== undefined) {
    const validation = validateAssessmentDueDate(update.dueDate);
    if (!validation.ok) throw new Error(validation.error);
    dueDate = validation.value;
  }

  const name = update.name === undefined ? null : update.name.trim();
  if (name !== null && name === "") throw new Error("The Assessment needs a name.");

  // A published Assessment that is edited becomes a Draft again: publishing is the
  // freeze point, and later edits are a new draft until they are published. A
  // no-op save never flips the status, so saving an unchanged builder page is safe.
  const draftChanged =
    (name !== null && name !== existing.name) ||
    (update.description !== undefined && update.description !== existing.description) ||
    (weights !== null && !sameWeights(weights, existing.weights)) ||
    (policy !== null &&
      (policy.maxAttempts !== existing.attemptPolicy.maxAttempts ||
        (policy.unlimitedAttempts === true) !== (existing.attemptPolicy.unlimitedAttempts === true) ||
        policy.attemptAggregation !== existing.attemptPolicy.attemptAggregation)) ||
    (timeLimitSeconds !== null && timeLimitSeconds !== existing.timeLimitSeconds) ||
    (dueDate !== undefined && dueDate !== existing.dueDate) ||
    (granularity !== null && JSON.stringify(granularity) !== JSON.stringify(existing.reportGranularity)) ||
    (update.questionIds !== undefined &&
      update.questionIds.join(",") !== existing.questions.map((question) => question.questionId).join(",")) ||
    (update.functionIds !== undefined &&
      [...update.functionIds].sort().join(",") !== [...existing.functionIds].sort().join(",")) ||
    (update.examineeIds !== undefined &&
      [...update.examineeIds].sort().join(",") !== [...existing.examineeIds].sort().join(","));

  await db.transaction(async (tx) => {
    await tx
      .update(assessments)
      .set({
        ...(name !== null ? { name } : {}),
        ...(update.description !== undefined ? { description: update.description } : {}),
        ...(weights
          ? {
              outputWeight: weights.output,
              promptWeight: weights.prompt,
              tokenEfficiencyWeight: weights.token_efficiency,
            }
          : {}),
        ...(policy
          ? {
              maxAttempts: policy.maxAttempts,
              unlimitedAttempts: policy.unlimitedAttempts === true,
              attemptAggregation: policy.attemptAggregation,
            }
          : {}),
        ...(timeLimitSeconds !== null ? { timeLimitSeconds } : {}),
        ...(dueDate !== undefined ? { dueDate } : {}),
        ...(granularity ? { reportGranularity: JSON.stringify(granularity) } : {}),
        ...(draftChanged && existing.status === "published" ? { status: "draft" } : {}),
        updatedAt: nowIso(),
      })
      .where(and(eq(assessments.organizationId, organizationId), eq(assessments.id, assessmentId)));

    if (update.questionIds) {
      const questionIds = [...new Set(update.questionIds)];
      await tx.delete(assessmentQuestions).where(eq(assessmentQuestions.assessmentId, assessmentId));
      if (questionIds.length > 0) {
        await tx.insert(assessmentQuestions).values(
          questionIds.map((questionId, index) => ({ assessmentId, questionId, sortOrder: index })),
        );
      }
    }
    if (update.functionIds) {
      const functionIds = [...new Set(update.functionIds)];
      await tx.delete(assessmentFunctions).where(eq(assessmentFunctions.assessmentId, assessmentId));
      if (functionIds.length > 0) {
        await tx.insert(assessmentFunctions).values(functionIds.map((functionId) => ({ assessmentId, functionId })));
      }
    }
    if (update.examineeIds) {
      const examineeIds = [...new Set(update.examineeIds)];
      await tx.delete(assessmentExaminees).where(eq(assessmentExaminees.assessmentId, assessmentId));
      if (examineeIds.length > 0) {
        await tx.insert(assessmentExaminees).values(examineeIds.map((employeeId) => ({ assessmentId, employeeId })));
      }
    }
  });
  return getAssessment(organizationId, assessmentId);
}

/** The outcome of deleting an Assessment; `requiresForce` means recorded history would be destroyed. */
export interface DeleteAssessmentResult {
  deleted: boolean;
  requiresForce?: boolean;
  reason?: string;
  deletedAttempts?: number;
  deletedSessions?: number;
}

/**
 * Delete an Assessment. Memberships and published versions cascade with it.
 *
 * Recorded Attempts and Sessions are retained by default: deletion refuses with
 * `requiresForce` until the caller explicitly confirms their permanent removal
 * (the same safe-delete / forced-delete contract as a Question). The forced path
 * removes the Assessment's Attempts, Sessions, Event log and history rows in one
 * transaction; usage records stay as cost evidence, like the Question path.
 */
export async function removeAssessment(
  organizationId: number,
  assessmentId: number,
  options: { force?: boolean } = {},
): Promise<DeleteAssessmentResult> {
  const db = getDb();
  const existing = await getAssessment(organizationId, assessmentId);
  if (!existing) return { deleted: false, reason: "Assessment not found." };
  const attemptRows = await db
    .select({ id: assessmentAttempts.id })
    .from(assessmentAttempts)
    .where(and(eq(assessmentAttempts.organizationId, organizationId), eq(assessmentAttempts.assessmentId, assessmentId)));
  const attemptIds = attemptRows.map((row) => row.id);
  const sessionConditions = [eq(sessions.assessmentId, assessmentId)];
  if (attemptIds.length > 0) sessionConditions.push(inArray(sessions.assessmentAttemptId, attemptIds));
  const sessionRows = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.organizationId, organizationId), or(...sessionConditions)));
  const sessionIds = sessionRows.map((row) => row.id);
  const recordedAttempts = await db
    .select({ id: attempts.id })
    .from(attempts)
    .where(and(eq(attempts.organizationId, organizationId), eq(attempts.assessmentId, assessmentId)));
  const hasRecordedHistory = attemptIds.length > 0 || sessionIds.length > 0 || recordedAttempts.length > 0;
  if (hasRecordedHistory && options.force !== true) {
    const attemptCount = Math.max(attemptIds.length, recordedAttempts.length);
    const sessionCount = sessionIds.length;
    return {
      deleted: false,
      requiresForce: true,
      deletedAttempts: attemptCount,
      deletedSessions: sessionCount,
      reason: `This Assessment has ${attemptCount} recorded Attempt${attemptCount === 1 ? "" : "s"} and ${sessionCount} Session${sessionCount === 1 ? "" : "s"}. Deleting it also removes them permanently; confirm the forced delete to continue.`,
    };
  }
  let deleted = false;
  await db.transaction(async (tx) => {
    if (options.force === true) {
      if (sessionIds.length > 0) {
        await tx
          .delete(events)
          .where(and(eq(events.organizationId, organizationId), inArray(events.sessionId, sessionIds)));
        await tx
          .delete(sessions)
          .where(and(eq(sessions.organizationId, organizationId), inArray(sessions.id, sessionIds)));
      }
      await tx
        .delete(attempts)
        .where(and(eq(attempts.organizationId, organizationId), eq(attempts.assessmentId, assessmentId)));
      await tx
        .delete(assessmentAttempts)
        .where(
          and(
            eq(assessmentAttempts.organizationId, organizationId),
            eq(assessmentAttempts.assessmentId, assessmentId),
          ),
        );
    }
    const removed = await tx
      .delete(assessments)
      .where(and(eq(assessments.organizationId, organizationId), eq(assessments.id, assessmentId)))
      .returning({ id: assessments.id });
    deleted = removed.length > 0;
  });
  return {
    deleted,
    ...(options.force === true
      ? { deletedAttempts: Math.max(attemptIds.length, recordedAttempts.length), deletedSessions: sessionIds.length }
      : {}),
    ...(deleted ? {} : { reason: "Assessment not found." }),
  };
}

/** Delete an Assessment without recorded Attempts/Sessions (memberships and versions cascade). */
export async function deleteAssessment(organizationId: number, assessmentId: number): Promise<boolean> {
  const result = await removeAssessment(organizationId, assessmentId);
  return result.deleted;
}

/**
 * The publish gate: Questions present and Ready, the weights valid when the
 * Assessment has weighted Questions, and a valid Attempt policy and name.
 */
export async function getAssessmentPublishBlocker(
  organizationId: number,
  assessment: AssessmentRecord,
): Promise<string | null> {
  const questionRecords = await Promise.all(
    assessment.questions.map((question) => getQuestionById(organizationId, question.questionId)),
  );
  const validations = await getLatestValidations(
    organizationId,
    assessment.questions.map((question) => question.questionId),
  );
  const readiness = questionRecords.map((question) =>
    question ? checkReadiness(question, validations.get(question.id) ?? null) : null,
  );
  const missing = readiness.findIndex((entry) => entry === null);
  const blocker = assessmentPublishBlocker({
    questions: assessment.questions.map((question, index) => ({
      title: question.title,
      // A missing Question row cannot be published either; treat it as not ready.
      ready: readiness[index]?.status === "ready",
    })),
    weights: assessment.weights,
    hasWeightedQuestions: hasWeightedQuestions(assessment.questions),
    timeLimitSeconds: assessment.timeLimitSeconds,
  });
  if (blocker) return blocker;
  if (missing >= 0) return "A Question in this Assessment no longer exists.";
  if (assessment.name.trim() === "") return "The Assessment needs a name.";
  const policyValidation = validateAssessmentAttemptPolicy(assessment.attemptPolicy);
  if (!policyValidation.ok) return policyValidation.error ?? "The Attempt policy is invalid.";
  return null;
}

/**
 * Publish the Assessment: append one immutable version snapshot and move the
 * Assessment to Published. Publishing a second time appends the next version
 * rather than rewriting the previous one.
 */
export async function publishAssessment(
  organizationId: number,
  assessmentId: number,
  actor: AssessmentActor,
): Promise<{ version: AssessmentVersionRecord } | { error: string }> {
  const assessment = await getAssessment(organizationId, assessmentId);
  if (!assessment) return { error: "The Assessment was not found." };
  const blocker = await getAssessmentPublishBlocker(organizationId, assessment);
  if (blocker) return { error: blocker };

  const functionRows =
    assessment.functionIds.length > 0
      ? await getDb()
          .select({ id: functions.id, slug: functions.slug, name: functions.name })
          .from(functions)
          .where(and(eq(functions.organizationId, organizationId), inArray(functions.id, assessment.functionIds)))
      : [];
  // The published Examinee snapshot is the resolved delivery list: every employee
  // in a selected Function, plus the named Examinees added on top.
  const examineeScopes = [];
  if (assessment.functionIds.length > 0) examineeScopes.push(inArray(employees.functionId, assessment.functionIds));
  if (assessment.examineeIds.length > 0) examineeScopes.push(inArray(employees.id, assessment.examineeIds));
  const examineeRows =
    examineeScopes.length > 0
      ? await getDb()
          .select({
            employeeId: employees.id,
            name: employees.name,
            email: employees.email,
            functionId: employees.functionId,
            functionName: functions.name,
          })
          .from(employees)
          .innerJoin(functions, eq(functions.id, employees.functionId))
          .where(and(eq(employees.organizationId, organizationId), or(...examineeScopes)))
      : [];

  const publishedAt = nowIso();
  const snapshot: AssessmentVersionSnapshot = {
    name: assessment.name,
    description: assessment.description,
    // An Assessment with no weighted Question has no Scoring surface, so the
    // published snapshot records no weights; Multiple choice is answer-key scored.
    weights: hasWeightedQuestions(assessment.questions) ? assessment.weights : null,
    attemptPolicy: assessment.attemptPolicy,
    // The Assessment-level time limit, display-only due date and result rule are
    // frozen here; later draft edits never rewrite this snapshot.
    timeLimitSeconds: assessment.timeLimitSeconds,
    dueDate: assessment.dueDate,
    resultRule: ASSESSMENT_RESULT_RULE,
    reportGranularity: assessment.reportGranularity,
    questions: assessment.questions,
    functions: functionRows,
    examinees: examineeRows,
    publishedAt,
  };

  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const [latest] = await tx
      .select({ version: sql<number>`coalesce(max(${assessmentVersions.version}), 0)` })
      .from(assessmentVersions)
      .where(eq(assessmentVersions.assessmentId, assessmentId));
    const version = Number(latest?.version ?? 0) + 1;
    const [row] = await tx
      .insert(assessmentVersions)
      .values({
        organizationId,
        assessmentId,
        version,
        actorUserId: actor.userId,
        actorName: actor.name,
        snapshotJson: JSON.stringify(snapshot),
        createdAt: publishedAt,
      })
      .returning();
    await tx
      .update(assessments)
      .set({ status: "published", publishedAt, updatedAt: publishedAt })
      .where(and(eq(assessments.organizationId, organizationId), eq(assessments.id, assessmentId)));
    return mapVersionRow(row);
  });
  return { version: result };
}
