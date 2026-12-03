/**
 * Employee View read model (ticket #24).
 *
 * The employee half of the Session Engine: which Questions are actually takeable
 * for the signed-in employee's Function, how many finished Attempts each already
 * has, how many remain under its Attempt Policy, whether a live Session should be
 * resumed rather than restarted, and the employee's own read-only Attempt history.
 *
 * Three rules live here rather than in the page:
 *
 * - **Only Ready Questions are listed.** Readiness is derived from the current
 *   configuration, developer material, Harness Profile version, provider model
 *   string and the settled Validation — the same derivation the engine checks at
 *   start. A Question that is not Ready is absent from the employee list; the
 *   admin sees the exact reason through the Config View.
 * - **Expiry is lazy.** A live Session whose time limit has passed is expired on
 *   read, so a browser tab closed on a Conversation cannot block a fresh start
 *   with a stale `SESSION_ACTIVE` conflict. (Zero-Turn expiry is abandoned and
 *   consumes no Attempt; expiry with Turns becomes an Attempt — the engine owns
 *   that rule.)
 * - **Attempt counts are finished Attempts.** Abandoned Sessions never consume an
 *   attempt, and an active Session is resumed rather than counted twice.
 *
 * Server-only: it reads Postgres and triggers the engine's lazy expiry.
 */

import { canStartAttempt, resolveFinalScore, type FinalScore } from "./attempt-policy";
import type { AuthIdentity } from "./auth/identity";
import { expireIfDue } from "./engine";
import { checkReadiness } from "./readiness";
import {
  getLatestValidation,
  listActiveEmployeeSessions,
  listAttemptScoreFacts,
  listQuestions,
  type ActiveEmployeeSessionRow,
} from "./repository";
import { bandOf } from "./scoring";
import type { AttemptAggregation, ProficiencyBand, QuestionRecord, QuestionType, Readiness } from "./types";

/** One Ready Question as the employee sees it, with the policy arithmetic resolved. */
export interface EmployeeAssessmentRow {
  questionId: number;
  questionKey: string;
  title: string;
  type: QuestionType;
  /** Timed-Session length in seconds, shown before start. */
  timeLimitSeconds: number;
  /** Finished Attempts; abandoned Sessions never count. */
  attemptsUsed: number;
  maxAttempts: number;
  /** `maxAttempts - attemptsUsed`, never negative. */
  remainingAttempts: number;
  /** True only when attempts remain and no active Session is in flight. */
  canStart: boolean;
  /** A live Session to resume, or null. Exactly one per Question is enforced. */
  activeSessionId: number | null;
  activeSessionStartedAt: string | null;
  /** Derived Final Score under the Question's Attempt Policy (null for Conversations). */
  finalScore: number | null;
  finalScoreBand: ProficiencyBand | null;
  aggregation: AttemptAggregation;
  /** Finished Attempts with no score by design (Conversation, awaiting assessment). */
  awaitingAssessment: number;
}

export interface EmployeeWorkspace {
  functionSlug: string | null;
  functionName: string | null;
  assessments: EmployeeAssessmentRow[];
}

/** A Question the employee is trying to take, with the gate that decides whether they may. */
export interface EmployeeQuestionAccess {
  question: QuestionRecord;
  readiness: Readiness;
  attemptsUsed: number;
  maxAttempts: number;
  remainingAttempts: number;
  finalScore: FinalScore;
  /** A live Session to resume, or null. */
  activeSession: ActiveEmployeeSessionRow | null;
}

/** A Session is due when its time limit has passed; the engine will expire it on read. */
function isDue(session: ActiveEmployeeSessionRow, nowMs: number): boolean {
  const deadline = Date.parse(session.startedAt) + session.timeLimitSeconds * 1000;
  return nowMs >= deadline;
}

/**
 * Expires every live Session whose time limit has passed, then returns the
 * surviving ones keyed by Question id. A queue outage during expiry is not fatal:
 * the engine retries on the next read, and the take page's Start path expires the
 * Session again before it opens a new one.
 */
async function liveSessionsByQuestion(
  organizationId: number,
  employeeId: number,
): Promise<Map<number, ActiveEmployeeSessionRow>> {
  const active = await listActiveEmployeeSessions(organizationId, employeeId);
  const nowMs = Date.now();
  const due = active.filter((session) => isDue(session, nowMs));
  if (due.length === 0) return new Map(active.map((session) => [session.questionId, session]));

  for (const session of due) {
    try {
      await expireIfDue(organizationId, session.sessionId);
    } catch {
      // Leave it to the next read; the engine's lazy expiry is idempotent.
    }
  }
  const surviving = await listActiveEmployeeSessions(organizationId, employeeId);
  return new Map(surviving.map((session) => [session.questionId, session]));
}

/**
 * Every Ready Question for the employee's Function with attempt counts and
 * remaining attempts. A Function-less account sees an empty workspace rather than
 * another Function's Questions.
 */
export async function buildEmployeeWorkspace(identity: AuthIdentity): Promise<EmployeeWorkspace> {
  const base: EmployeeWorkspace = {
    functionSlug: identity.functionSlug,
    functionName: identity.functionName,
    assessments: [],
  };
  if (identity.role !== "employee" || identity.employeeId === null || identity.functionId === null) {
    return base;
  }
  const employeeId = identity.employeeId;
  const questions = (await listQuestions(identity.organizationId)).filter(
    (question) => question.functionId === identity.functionId && !question.archived,
  );
  const activeByQuestion = await liveSessionsByQuestion(identity.organizationId, employeeId);

  const assessments = await Promise.all(
    questions.map(async (question): Promise<EmployeeAssessmentRow | null> => {
      const readiness = checkReadiness(
        question,
        await getLatestValidation(identity.organizationId, question.id),
      );
      // Only Ready Questions are visible to employees; the reason stays admin-side.
      if (readiness.status !== "ready") return null;
      const facts = await listAttemptScoreFacts(identity.organizationId, employeeId, question.id);
      const finalScore = resolveFinalScore(facts, question.attemptAggregation);
      const attemptsUsed = finalScore.attemptCount;
      const activeSession = activeByQuestion.get(question.id) ?? null;
      return {
        questionId: question.id,
        questionKey: question.key,
        title: question.title,
        type: question.type,
        timeLimitSeconds: question.timeLimitSeconds,
        attemptsUsed,
        maxAttempts: question.maxAttempts,
        remainingAttempts: Math.max(0, question.maxAttempts - attemptsUsed),
        canStart: activeSession === null && canStartAttempt(question, attemptsUsed),
        activeSessionId: activeSession?.sessionId ?? null,
        activeSessionStartedAt: activeSession?.startedAt ?? null,
        finalScore: finalScore.finalScore,
        finalScoreBand: bandOf(finalScore.finalScore),
        aggregation: question.attemptAggregation,
        awaitingAssessment: finalScore.attemptCount - finalScore.scoredAttemptCount,
      };
    }),
  );

  return { ...base, assessments: assessments.filter((row): row is EmployeeAssessmentRow => row !== null) };
}

/**
 * The gate for one Question a signed-in employee is trying to take. Returns null
 * when the Question does not exist in the Organization or belongs to another
 * Function — the caller renders not-found, so the route never reveals material
 * that is not this employee's to see.
 */
export async function getEmployeeQuestionAccess(
  identity: AuthIdentity,
  questionKey: string,
): Promise<EmployeeQuestionAccess | null> {
  if (identity.role !== "employee" || identity.employeeId === null || identity.functionId === null) {
    return null;
  }
  const question = (await listQuestions(identity.organizationId)).find(
    (candidate) => candidate.key === questionKey,
  );
  if (!question || question.functionId !== identity.functionId) return null;

  const activeByQuestion = await liveSessionsByQuestion(identity.organizationId, identity.employeeId);
  const readiness = checkReadiness(
    question,
    await getLatestValidation(identity.organizationId, question.id),
  );
  const facts = await listAttemptScoreFacts(identity.organizationId, identity.employeeId, question.id);
  const finalScore = resolveFinalScore(facts, question.attemptAggregation);
  const attemptsUsed = finalScore.attemptCount;
  return {
    question,
    readiness,
    attemptsUsed,
    maxAttempts: question.maxAttempts,
    remainingAttempts: Math.max(0, question.maxAttempts - attemptsUsed),
    finalScore,
    activeSession: activeByQuestion.get(question.id) ?? null,
  };
}
