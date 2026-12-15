/**
 * Employee delivery read models (#336, Attempt-aware after #338; #356).
 *
 * The delivered-Assessment list and delivered-Question gate are read surfaces:
 * like every other employee Attempt read, they reconcile the Attempt clock once
 * with the production Session-finaliser before reading, so a due Attempt and its
 * live Sessions are already settled. Kept out of `assessment-delivery.ts` so the
 * Engine-facing delivery helpers stay Engine-free and this module can bind the
 * production adapter without a cycle.
 */

import { reconcileAttemptClock } from "./assessment-attempt-runtime";
import { loadEmployeeAssessments } from "./assessment-attempts";
import { getAssessment, getLatestAssessmentVersion } from "./assessment-repository";
import { type FinalScore } from "./attempt-policy";
import type { EngineOptions } from "./engine/ports";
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

interface DeliveredReadOptions {
  now?: string;
  engineOptions?: EngineOptions;
}

function resolveNow(now?: string): string {
  return now ?? new Date().toISOString();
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
  options: DeliveredReadOptions = {},
): Promise<DeliveredAssessment[]> {
  const now = resolveNow(options.now);
  await reconcileAttemptClock({
    organizationId,
    employeeId,
    now,
    engineOptions: options.engineOptions,
  });
  const rows = await loadEmployeeAssessments(organizationId, employeeId, now);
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

/**
 * The gate for one Question an employee opens from a published Assessment (#336).
 * Returns null when the Assessment is not published, does not contain the Question
 * in its latest published version, or does not assign the employee — the take page
 * renders not-found, so a delivery that is not this employee's never leaks.
 *
 * The Attempt count, Final Score and policy come from the Assessment-level
 * Attempts (#338); the Question's availability still requires a Ready Question.
 */
export async function getDeliveredAssessmentQuestionAccess(
  args: {
    organizationId: number;
    employeeId: number;
    assessmentId: number;
    questionKey: string;
  } & DeliveredReadOptions,
): Promise<DeliveredQuestionAccess | null> {
  const { organizationId, employeeId, assessmentId, questionKey } = args;
  const now = resolveNow(args.now);
  await reconcileAttemptClock({
    organizationId,
    employeeId,
    assessmentId,
    now,
    engineOptions: args.engineOptions,
  });
  const assessment = await getAssessment(organizationId, assessmentId);
  if (!assessment || assessment.publishedVersion === null) return null;
  const version = await getLatestAssessmentVersion(organizationId, assessmentId);
  if (!version) return null;
  const question = await getQuestionByKey(organizationId, questionKey);
  if (!question) return null;
  if (!version.snapshot.questions.some((entry) => entry.questionId === question.id)) return null;
  if (!version.snapshot.examinees.some((examinee) => examinee.employeeId === employeeId)) return null;
  const rows = await loadEmployeeAssessments(organizationId, employeeId, now);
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
