/**
 * Canonical employee read surfaces (#338, #356; #360).
 *
 * Every surface reconciles the Attempt clock once with the production
 * Session-finaliser, then returns the pure read model derived from the real
 * Assessment-level Attempts. Callers never remember to expire anything first:
 * a due Attempt and its live Sessions are already settled when the model is
 * assembled. The lower-level pure loaders live in `assessment-attempts.ts`.
 *
 * This module also retains the legacy direct-Question access gate
 * (`getEmployeeQuestionAccess`) as the historical direct-Question read seam. The
 * direct take route now redirects to Assessments (#395), so the delivered
 * Assessment read model is the only live take path; the gate remains for old
 * direct Sessions and is the one surface that reads the per-Question facts
 * directly. The parallel delivered-Assessment and employee-workspace read models
 * were retired in #360 so every employee read path has one home.
 */

import { reconcileAttemptClock } from "./assessment-attempt-runtime";
import {
  getAssessmentAttemptById,
  loadAssessmentAttemptEntry,
  loadAssessmentAttemptResultInput,
  loadAssessmentAttemptState,
  loadEmployeeAssessments,
  loadEmployeeHomeData,
} from "./assessment-attempts";
import { resolveFinalScore, type FinalScore } from "./attempt-policy";
import type { AuthIdentity } from "./auth/identity";
import type { EngineOptions } from "./engine/ports";
import { checkReadiness } from "./readiness";
import {
  getLatestValidation,
  getQuestionByKey,
  listActiveEmployeeSessions,
  listAttemptScoreFacts,
  type ActiveEmployeeSessionRow,
} from "./repository";
import type {
  AssessmentAttemptEntry,
  AssessmentAttemptResultInput,
  AssessmentAttemptState,
  EmployeeAssessmentRow,
  EmployeeHomeData,
  QuestionRecord,
  Readiness,
} from "./types";

function resolveNow(now?: string): string {
  return now ?? new Date().toISOString();
}

interface EmployeeScope {
  organizationId: number;
  employeeId: number;
  assessmentId?: number;
  engineOptions?: EngineOptions;
}

/** Reconcile the Attempt clock once for the scope this read needs. */
async function reconcileAttemptsFor(scope: EmployeeScope, now: string): Promise<void> {
  await reconcileAttemptClock({
    organizationId: scope.organizationId,
    employeeId: scope.employeeId,
    ...(scope.assessmentId !== undefined ? { assessmentId: scope.assessmentId } : {}),
    now,
    engineOptions: scope.engineOptions,
  });
}

/** Every delivered Assessment row for the employee, at `/employee/assessments`. */
export async function buildEmployeeAssessmentsList(args: {
  organizationId: number;
  employeeId: number;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<EmployeeAssessmentRow[]> {
  const now = resolveNow(args.now);
  await reconcileAttemptsFor(args, now);
  return loadEmployeeAssessments(args.organizationId, args.employeeId, now);
}

/** The home read model: outstanding/completed rows and the one next-work action. */
export async function buildEmployeeHomeData(args: {
  organizationId: number;
  employeeId: number;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<EmployeeHomeData> {
  const now = resolveNow(args.now);
  await reconcileAttemptsFor(args, now);
  return loadEmployeeHomeData(args.organizationId, args.employeeId, now);
}

/** The Attempt entry/journey page state and its one next action. */
export async function buildAssessmentAttemptEntry(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<AssessmentAttemptEntry | null> {
  const now = resolveNow(args.now);
  await reconcileAttemptsFor(args, now);
  return loadAssessmentAttemptEntry({ ...args, now });
}

/**
 * One Attempt's journey state: the named Attempt (historical access, pinned
 * version) or, when omitted, the in-progress Attempt else the latest Attempt.
 * Every due Attempt for the employee/Assessment is reconciled first, so a named
 * historical Attempt read can never see a stale in-progress Attempt either.
 */
export async function buildAssessmentAttemptState(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  attemptNumber?: number | null;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<AssessmentAttemptState | null> {
  const now = resolveNow(args.now);
  await reconcileAttemptsFor(args, now);
  return loadAssessmentAttemptState({
    organizationId: args.organizationId,
    assessmentId: args.assessmentId,
    employeeId: args.employeeId,
    attemptNumber: args.attemptNumber ?? null,
    now,
  });
}

/**
 * The Assessment report inputs for one Attempt (bare opens the latest Attempt),
 * with the Final Score context and the same-version peer cohort.
 */
export async function buildAssessmentAttemptResultInput(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  attemptNumber?: number | null;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<AssessmentAttemptResultInput | null> {
  const now = resolveNow(args.now);
  await reconcileAttemptsFor(args, now);
  return loadAssessmentAttemptResultInput({
    organizationId: args.organizationId,
    assessmentId: args.assessmentId,
    employeeId: args.employeeId,
    attemptNumber: args.attemptNumber ?? null,
  });
}

/**
 * A Question the employee is trying to take directly, with the gate that decides
 * whether they may. The field names follow the legacy pre-Assessment direct
 * take-page contract: `attemptsUsed` counts finished per-Question Session
 * records and `finalScore` is the legacy per-Question result, not an
 * Assessment-level Attempt count or Final Score.
 */
export interface EmployeeQuestionAccess {
  question: QuestionRecord;
  readiness: Readiness;
  attemptsUsed: number;
  maxAttempts: number;
  /** True when the Question's stored legacy limit is Unlimited (#128): `maxAttempts` is inert. */
  unlimitedAttempts: boolean;
  remainingAttempts: number;
  finalScore: FinalScore;
  /** A live Session to resume, or null. */
  activeSession: ActiveEmployeeSessionRow | null;
}

/**
 * The gate for one direct-Question take link (`/employee/questions/<key>`
 * without an Assessment). It reconciles the Attempt clock once for the employee,
 * then reports the legacy per-Question readiness and Session-record facts plus
 * any live Session to resume. Returns null when the Question does not exist in
 * the Organization or belongs to another Function — the caller renders
 * not-found, so the route never reveals material that is not this employee's to
 * see, and an unknown or other-Function link reconciles nothing.
 *
 * Assessment-delivered take links resolve through `buildEmployeeAttemptTakeView`;
 * this gate serves only historical direct-Question links and old direct Sessions
 * (the direct route itself now redirects to Assessments, #395).
 */
export async function getEmployeeQuestionAccess(
  identity: AuthIdentity,
  questionKey: string,
): Promise<EmployeeQuestionAccess | null> {
  if (identity.role !== "employee" || identity.employeeId === null || identity.functionId === null) {
    return null;
  }
  const question = await getQuestionByKey(identity.organizationId, questionKey);
  if (!question || question.functionId !== identity.functionId) return null;

  const now = resolveNow();
  await reconcileAttemptsFor(
    { organizationId: identity.organizationId, employeeId: identity.employeeId },
    now,
  );
  const [activeSessions, validation, facts] = await Promise.all([
    listActiveEmployeeSessions(identity.organizationId, identity.employeeId),
    getLatestValidation(identity.organizationId, question.id),
    listAttemptScoreFacts(identity.organizationId, identity.employeeId, question.id),
  ]);
  const readiness = checkReadiness(question, validation);
  // A legacy direct Session record keeps the aggregation it was created under
  // (#334); fall back to the Question's stored value when no record exists.
  const aggregation = facts.at(-1)?.attemptAggregation ?? question.attemptAggregation;
  const finalScore = resolveFinalScore(facts, aggregation);
  const attemptsUsed = finalScore.attemptCount;
  return {
    question,
    readiness,
    attemptsUsed,
    maxAttempts: question.maxAttempts,
    unlimitedAttempts: question.unlimitedAttempts === true,
    remainingAttempts:
      question.unlimitedAttempts === true ? 0 : Math.max(0, question.maxAttempts - attemptsUsed),
    finalScore,
    activeSession: activeSessions.find((session) => session.questionId === question.id) ?? null,
  };
}

/** Re-exported for callers that only need the id-based read. */
export { getAssessmentAttemptById };
