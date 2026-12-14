/**
 * Assessment delivery (#334): the attempt-time half of the Assessment feature.
 *
 * A Session started under a published Assessment runs with that version's frozen
 * weights and Attempt policy, not the Question's mutable legacy columns. The
 * published version is immutable, so a later draft edit can never change what the
 * Session or its Attempts were scored under. The link is nullable: a Session
 * started directly from a Question keeps today's behaviour exactly.
 *
 * A Question may appear in more than one Assessment (the builder has always
 * allowed it). The Attempt's `assessmentVersionId` is the source of truth for its
 * weights and policy, so membership does not have to be exclusive and no Question
 * needs duplicating. This resolves the open question recorded by ADR-0059; see
 * ADR-0062.
 */

import { and, desc, eq } from "drizzle-orm";
import {
  getAssessment,
  getAssessmentVersion,
  getLatestAssessmentVersion,
} from "./assessment-repository";
import {
  loadEmployeeAssessments,
  resolveAssessmentAttemptForSession,
} from "./assessment-attempts";
import { normaliseAssessmentVersionSnapshot } from "./assessment-rules";
import { type FinalScore } from "./attempt-policy";
import { getDb } from "./db/client";
import { assessments, assessmentVersions } from "./db/schema";
import { SessionEngineError } from "./engine/types";
import { checkReadiness } from "./readiness";
import {
  getLatestValidation,
  getLatestValidations,
  getQuestionByKey,
  listActiveEmployeeSessions,
  listQuestions,
} from "./repository";
import type {
  AssessmentRecord,
  AssessmentReportGranularity,
  AssessmentVersionRecord,
  AttemptAggregation,
  AttemptPolicy,
  DimensionWeights,
  EmployeeAssessmentRow,
  QuestionRecord,
  QuestionType,
  Readiness,
} from "./types";

/** The frozen delivery settings a Session runs under. */
export interface AssessmentDeliveryContext {
  assessment: AssessmentRecord;
  version: AssessmentVersionRecord;
  /** Null when the version has no weighted Question (Multiple choice only). */
  weights: DimensionWeights | null;
  attemptPolicy: AttemptPolicy;
}

/** The Session-start input the engine resolves and stores. */
export interface AssessmentSessionStart {
  context: AssessmentDeliveryContext;
  assessmentId: number;
  assessmentVersionId: number;
  /** The Assessment-level Attempt this Session runs inside. */
  assessmentAttemptId: number;
  attemptNumber: number;
  /** The Attempt's remaining whole seconds at start; becomes the Session time limit. */
  remainingTimeLimitSeconds: number;
  /** The Question record with the version's weights, policy and remaining limit applied. */
  question: QuestionRecord;
}

/** Applies the frozen weights/policy to a Question for this Session only. */
export function questionUnderAssessment(
  question: QuestionRecord,
  context: AssessmentDeliveryContext,
): QuestionRecord {
  return {
    ...question,
    dimensionWeights: context.weights ?? question.dimensionWeights,
    maxAttempts: context.attemptPolicy.maxAttempts,
    unlimitedAttempts: context.attemptPolicy.unlimitedAttempts === true,
    attemptAggregation: context.attemptPolicy.attemptAggregation,
  };
}

/**
 * Resolves a fresh examinee Session's Assessment and its Assessment-level
 * Attempt: starts the next Attempt (or resumes the in-progress one), pins the
 * Attempt's published version, enforces the ordered progression and the deadline,
 * and derives the remaining Attempt seconds. Any failure is a closed refusal.
 */
export async function resolveAssessmentStart(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  question: QuestionRecord;
  now: string;
  attemptNumber?: number | null;
}): Promise<AssessmentSessionStart> {
  const resolved = await resolveAssessmentAttemptForSession({
    organizationId: args.organizationId,
    assessmentId: args.assessmentId,
    employeeId: args.employeeId,
    questionId: args.question.id,
    attemptNumber: args.attemptNumber ?? null,
    now: args.now,
  });
  const context: AssessmentDeliveryContext = {
    assessment: resolved.assessment,
    version: resolved.version,
    weights: resolved.snapshot.weights,
    attemptPolicy: resolved.snapshot.attemptPolicy,
  };
  return {
    context,
    assessmentId: resolved.assessment.id,
    assessmentVersionId: resolved.version.id,
    assessmentAttemptId: resolved.attempt.id,
    attemptNumber: resolved.attempt.attemptNumber,
    remainingTimeLimitSeconds: resolved.remainingTimeLimitSeconds,
    question: {
      ...questionUnderAssessment(args.question, context),
      timeLimitSeconds: resolved.remainingTimeLimitSeconds,
    },
  };
}

/**
 * The frozen context of a Session that already pinned a published version. Null
 * for a directly-delivered Session; a missing version fails closed rather than
 * silently falling back to the Question's mutable columns.
 */
export async function assessmentContextForSession(
  organizationId: number,
  session: { assessmentId?: number | null; assessmentVersionId?: number | null },
): Promise<AssessmentDeliveryContext | null> {
  if (session.assessmentVersionId == null) return null;
  const version = await getAssessmentVersion(organizationId, session.assessmentVersionId);
  if (!version) {
    throw new SessionEngineError(
      "EVENT_LOG_CORRUPT",
      "The Session's published Assessment version is missing.",
    );
  }
  const assessment = await getAssessment(organizationId, version.assessmentId);
  if (!assessment) {
    throw new SessionEngineError(
      "EVENT_LOG_CORRUPT",
      "The Session's Assessment is missing.",
    );
  }
  return {
    assessment,
    version,
    weights: version.snapshot.weights,
    attemptPolicy: version.snapshot.attemptPolicy,
  };
}

/** The Question record a Session's Attempt and scoring must use. */
export async function questionForDeliveredSession(
  organizationId: number,
  session: { assessmentId?: number | null; assessmentVersionId?: number | null },
  question: QuestionRecord,
): Promise<QuestionRecord> {
  const context = await assessmentContextForSession(organizationId, session);
  return context ? questionUnderAssessment(question, context) : question;
}

/** One published Assessment that delivers a Question, with its delivery Functions. */
export interface QuestionAssessmentContext {
  assessmentId: number;
  assessmentName: string;
  versionId: number;
  functionNames: string[];
}

/**
 * The published Assessments each Question is delivered through (#325). A
 * Function-free Question's reader-facing Function is resolved from these
 * Assessment Examinee contexts rather than from the Question itself.
 */
export async function assessmentContextsForQuestions(
  organizationId: number,
  questionIds: readonly number[],
): Promise<Map<number, QuestionAssessmentContext[]>> {
  const wanted = new Set(questionIds);
  const contexts = new Map<number, QuestionAssessmentContext[]>();
  if (wanted.size === 0) return contexts;
  const rows = await getDb()
    .select({
      assessmentId: assessments.id,
      assessmentName: assessments.name,
      versionId: assessmentVersions.id,
      version: assessmentVersions.version,
      snapshotJson: assessmentVersions.snapshotJson,
    })
    .from(assessments)
    .innerJoin(assessmentVersions, eq(assessmentVersions.assessmentId, assessments.id))
    .where(and(eq(assessments.organizationId, organizationId), eq(assessments.status, "published")))
    .orderBy(desc(assessmentVersions.version));
  const seen = new Set<number>();
  for (const row of rows) {
    if (seen.has(row.assessmentId)) continue; // only the newest published version
    seen.add(row.assessmentId);
    // Old snapshots without the Assessment-level time limit/due date/result rule
    // resolve their defaults; the stored JSON is never rewritten.
    const snapshot = normaliseAssessmentVersionSnapshot(JSON.parse(row.snapshotJson));
    const functionNames = [
      ...new Set([
        ...(snapshot.functions ?? []).map((fn) => fn.name),
        ...(snapshot.examinees ?? []).map((examinee) => examinee.functionName),
      ]),
    ];
    for (const question of snapshot.questions ?? []) {
      if (!wanted.has(question.questionId)) continue;
      const list = contexts.get(question.questionId) ?? [];
      list.push({
        assessmentId: row.assessmentId,
        assessmentName: row.assessmentName,
        versionId: row.versionId,
        functionNames,
      });
      contexts.set(question.questionId, list);
    }
  }
  return contexts;
}

/**
 * The Function a Question screen shows (#325): the published Assessment's
 * delivery Function(s) when the Question is delivered through one, else a stored
 * historical Function, else **Unassigned**.
 */
export function questionDeliveryFunctionLabel(
  contexts: readonly QuestionAssessmentContext[] | undefined,
  legacyFunctionName: string | null | undefined,
): string {
  const functions = [...new Set((contexts ?? []).flatMap((context) => context.functionNames))];
  if (functions.length > 0) return functions.join(" · ");
  return legacyFunctionName ?? "Unassigned";
}

// ---------------------------------------------------------------------------
// The employee delivery surface (#336, Attempt-aware after #338)
// ---------------------------------------------------------------------------
//
// These compatibility shapes keep the shipped take/home components compiling
// until #343/#345 move them to the canonical read models in
// `assessment-attempt-reads.ts`; they now read the real Assessment-level
// Attempts. No per-Question Attempt count or Final Score is derived here.

/** One Question as an employee sees it under a published Assessment. */
export interface DeliveredAssessmentQuestion {
  questionId: number;
  questionKey: string;
  title: string;
  type: QuestionType;
  /** The live Question's stored Session length; null when the Question record is gone. */
  timeLimitSeconds: number | null;
  /** True when the live Question is still Ready, so a new Session can start. */
  available: boolean;
  /** Finished Attempts under this Assessment (Assessment-level; abandoned starts never count). */
  attemptsUsed: number;
  maxAttempts: number;
  unlimitedAttempts: boolean;
  remainingAttempts: number;
  /** True when this is the current Question, it is Ready and no Session is live. */
  canStart: boolean;
  /** The live Session for this Question, whichever Assessment started it. */
  activeSession: { sessionId: number; startedAt: string; assessmentId: number | null } | null;
  /** The Assessment's Final Score (null until a scored Attempt exists). */
  finalScore: number | null;
  /** The aggregation the Attempts were snapshotted under. */
  aggregation: AttemptAggregation;
}

/**
 * One published Assessment delivered to an employee, with the frozen context an
 * Examinee needs: the published Attempt policy, weights and report granularity,
 * the Questions in delivery order and the employee's own Attempt facts.
 */
export interface DeliveredAssessment {
  assessmentId: number;
  name: string;
  description: string;
  versionId: number;
  version: number;
  publishedAt: string;
  /** Null when the published version has no weighted Question (Multiple choice only). */
  weights: DimensionWeights | null;
  attemptPolicy: AttemptPolicy;
  reportGranularity: AssessmentReportGranularity;
  /** The Functions the published version delivers to. */
  functionNames: string[];
  questions: DeliveredAssessmentQuestion[];
  /** The canonical Attempt-aware list row (state, Attempts, Final Score, due date, hrefs). */
  attemptRow: EmployeeAssessmentRow;
}

/**
 * Every published Assessment that delivers to this employee (#336): an Assessment
 * whose latest published Examinee snapshot names them directly or through a
 * Function. The Attempt facts, Final Score and state are the real
 * Assessment-level Attempts (#338).
 */
export async function listDeliveredAssessmentsForEmployee(
  organizationId: number,
  employeeId: number,
): Promise<DeliveredAssessment[]> {
  const rows = await loadEmployeeAssessments(organizationId, employeeId);
  if (rows.length === 0) return [];
  const questionIds = [...new Set(rows.flatMap((row) => row.questions.map((question) => question.questionId)))];
  const [questions, validations, activeSessions] = await Promise.all([
    listQuestions(organizationId),
    getLatestValidations(organizationId, questionIds),
    listActiveEmployeeSessions(organizationId, employeeId),
  ]);
  const liveQuestions = new Map(questions.map((question) => [question.id, question]));
  const activeByQuestion = new Map(activeSessions.map((session) => [session.questionId, session]));

  return rows.map((row): DeliveredAssessment => {
    const questionRows: DeliveredAssessmentQuestion[] = row.questions.map((summary) => {
      const live = liveQuestions.get(summary.questionId) ?? null;
      const readiness = live ? checkReadiness(live, validations.get(live.id) ?? null) : null;
      const active = activeByQuestion.get(summary.questionId) ?? null;
      const available = readiness?.status === "ready";
      return {
        questionId: summary.questionId,
        questionKey: summary.key,
        title: summary.title,
        type: summary.type,
        timeLimitSeconds: live?.timeLimitSeconds ?? null,
        available,
        attemptsUsed: row.attemptsUsed,
        maxAttempts: row.maxAttempts,
        unlimitedAttempts: row.unlimitedAttempts,
        remainingAttempts: row.remainingAttempts ?? 0,
        canStart:
          available &&
          active === null &&
          summary.key === row.currentQuestionKey &&
          (row.canStart || row.resuming),
        activeSession: active
          ? { sessionId: active.sessionId, startedAt: active.startedAt, assessmentId: active.assessmentId }
          : null,
        finalScore: row.finalScore,
        aggregation: row.finalScoreContext.aggregation,
      };
    });
    return {
      assessmentId: row.assessmentId,
      name: row.name,
      description: row.description,
      versionId: row.versionId,
      version: row.version,
      publishedAt: row.publishedAt,
      weights: row.weights,
      attemptPolicy: row.attemptPolicy,
      reportGranularity: row.reportGranularity,
      functionNames: row.functionNames,
      questions: questionRows,
      attemptRow: row,
    };
  });
}

/** One Question's take gate inside a published Assessment (#336). */
export interface DeliveredQuestionAccess {
  assessment: AssessmentRecord;
  version: AssessmentVersionRecord;
  weights: DimensionWeights | null;
  attemptPolicy: AttemptPolicy;
  question: QuestionRecord;
  readiness: Readiness;
  /** Finished Attempts under this Assessment. */
  attemptsUsed: number;
  maxAttempts: number;
  unlimitedAttempts: boolean;
  remainingAttempts: number;
  finalScore: FinalScore;
  activeSession: { sessionId: number; startedAt: string; assessmentId: number | null } | null;
}

/**
 * The gate for one Question an employee opens from a published Assessment (#336).
 * Returns null when the Assessment is not published, does not contain the Question
 * in its latest published version, or does not assign the employee — the take page
 * renders not-found, so a delivery that is not this employee's never leaks.
 *
 * The Attempt count, Final Score and policy come from the Assessment-level
 * Attempts (#338); the Question's availability still requires a Ready Question.
 */
export async function getDeliveredAssessmentQuestionAccess(args: {
  organizationId: number;
  employeeId: number;
  assessmentId: number;
  questionKey: string;
}): Promise<DeliveredQuestionAccess | null> {
  const { organizationId, employeeId, assessmentId, questionKey } = args;
  const assessment = await getAssessment(organizationId, assessmentId);
  if (!assessment || assessment.publishedVersion === null) return null;
  const version = await getLatestAssessmentVersion(organizationId, assessmentId);
  if (!version) return null;
  const question = await getQuestionByKey(organizationId, questionKey);
  if (!question) return null;
  if (!version.snapshot.questions.some((entry) => entry.questionId === question.id)) return null;
  if (!version.snapshot.examinees.some((examinee) => examinee.employeeId === employeeId)) return null;
  const rows = await loadEmployeeAssessments(organizationId, employeeId);
  const row = rows.find((entry) => entry.assessmentId === assessmentId);
  if (!row) return null;

  const readiness = checkReadiness(question, await getLatestValidation(organizationId, question.id));
  const attemptPolicy = version.snapshot.attemptPolicy;
  const unlimited = attemptPolicy.unlimitedAttempts === true;
  const active = (await listActiveEmployeeSessions(organizationId, employeeId)).find(
    (session) => session.questionId === question.id,
  );
  const finalScore: FinalScore = {
    aggregation: row.finalScoreContext.aggregation,
    finalScore: row.finalScore,
    basedOnAttemptId: row.finalScoreContext.sourceAttemptId,
    attemptCount: row.attemptsUsed,
    scoredAttemptCount: row.finalScoreContext.scoredAttempts,
  };
  return {
    assessment,
    version,
    weights: version.snapshot.weights,
    attemptPolicy,
    question,
    readiness,
    attemptsUsed: row.attemptsUsed,
    maxAttempts: attemptPolicy.maxAttempts,
    unlimitedAttempts: unlimited,
    remainingAttempts: row.remainingAttempts ?? 0,
    finalScore,
    activeSession: active
      ? { sessionId: active.sessionId, startedAt: active.startedAt, assessmentId: active.assessmentId }
      : null,
  };
}

/**
 * The Function a delivered Session's report shows (#336): the employee's Function
 * in the published Examinee snapshot, else the published delivery Function(s),
 * else the Question's legacy stored Function. A direct Session keeps the legacy
 * resolution exactly.
 */
export function deliveryFunctionName(
  context: AssessmentDeliveryContext | null,
  employeeId: number | null | undefined,
  legacyFunctionName: string | null | undefined,
): string {
  if (!context) return legacyFunctionName ?? "Unassigned";
  const examinee = (context.version.snapshot.examinees ?? []).find((entry) => entry.employeeId === employeeId);
  if (examinee) return examinee.functionName;
  const functions = [...new Set((context.version.snapshot.functions ?? []).map((entry) => entry.name))];
  if (functions.length > 0) return functions.join(" · ");
  return "Unassigned";
}
