/**
 * Assessment-level Attempt domain core (accepted spec
 * `docs/specs/employee-assessment-attempt-and-result.md`; #338).
 *
 * An **Attempt** is one employee's pass through an Assessment — from Start to
 * Submit or its single time limit ending it. It is the anchor for the Attempt
 * Policy (finished Attempts per employee per Assessment, across versions), the
 * pinned published version and policy snapshot, the one clock and Submit. Its
 * Questions are Sessions linked through `sessions.assessment_attempt_id`; the
 * per-Question `attempts` rows stay Session records and are never Attempts.
 *
 * This module owns the server-authoritative lifecycle, the equal-question@1
 * attempt score, the Final Score aggregation and the read-model assembly. It
 * never imports the Session Engine (the Engine imports this module); callers that
 * need to expire an Attempt's live Sessions use
 * `assessment-attempt-runtime.ts`.
 */

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getAssessment, getAssessmentVersion, getLatestAssessmentVersion } from "./assessment-repository";
import { normaliseAssessmentVersionSnapshot } from "./assessment-rules";
import { canStartAttempt, resolveFinalScore } from "./attempt-policy";
import { getDb } from "./db/client";
import {
  assessmentAttempts,
  assessmentVersions,
  assessments,
  attempts,
  sessions,
  type AssessmentAttemptRow,
} from "./db/schema";
import { SessionEngineError } from "./engine/types";
import { checkReadiness } from "./readiness";
import { getLatestValidations, listQuestions } from "./repository";
import type {
  AssessmentAttemptEntry,
  AssessmentAttemptQuestionResult,
  AssessmentAttemptQuestionState,
  AssessmentAttemptRecord,
  AssessmentAttemptResultInput,
  AssessmentAttemptResultState,
  AssessmentAttemptSessionFact,
  AssessmentAttemptState,
  AssessmentCohortDimensionScores,
  AssessmentCohortScore,
  AssessmentDueDateStatus,
  AssessmentFinalScoreContext,
  AssessmentQuestionSummary,
  AssessmentRecord,
  AssessmentVersionRecord,
  AssessmentVersionSnapshot,
  AttemptAggregation,
  AttemptScoreFact,
  EmployeeAssessmentAttemptSummary,
  EmployeeAssessmentRow,
  EmployeeAssessmentState,
  EmployeeHomeData,
} from "./types";

/** The Assessment report route for one Attempt (bare route opens the latest). */
export function buildAttemptReportHref(assessmentId: number, attemptNumber?: number | null): string {
  const base = `/employee/assessments/${assessmentId}/result`;
  return attemptNumber === null || attemptNumber === undefined ? base : `${base}?attempt=${attemptNumber}`;
}

/** The Assessments list expanded to one row ("View Attempts" target). */
export function buildViewAttemptsHref(assessmentId: number): string {
  return `/employee/assessments?expanded=${assessmentId}#assessment-${assessmentId}`;
}

/** The Attempt entry/journey page. */
export function buildAttemptEntryHref(assessmentId: number): string {
  return `/employee/assessments/${assessmentId}`;
}

/** The employee take route for a Question inside an Attempt. */
export function buildAttemptQuestionHref(args: {
  questionKey: string;
  assessmentId: number;
  attemptNumber?: number | null;
}): string {
  const params = new URLSearchParams({ assessmentId: String(args.assessmentId) });
  if (args.attemptNumber !== null && args.attemptNumber !== undefined) {
    params.set("attempt", String(args.attemptNumber));
  }
  return `/employee/questions/${args.questionKey}?${params.toString()}`;
}

function resolveNow(now?: string): string {
  return now ?? new Date().toISOString();
}

function toIso(value: string | null): string | null {
  if (value === null) return null;
  return new Date(value).toISOString();
}

function uniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";
}

function selectSession<Row extends { questionId: number; status: string }>(
  sessionsForAttempt: readonly Row[],
  questionId: number,
): Row | null {
  const matching = sessionsForAttempt.filter((session) => session.questionId === questionId);
  const active = matching.filter((session) => session.status === "active");
  if (active.length > 0) return active[active.length - 1];
  const done = matching.filter((session) => session.status === "finished" || session.status === "expired");
  return done.length > 0 ? done[done.length - 1] : null;
}

function mapAttemptRow(row: AssessmentAttemptRow): AssessmentAttemptRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    assessmentId: row.assessmentId,
    assessmentVersionId: row.assessmentVersionId,
    employeeId: row.employeeId,
    attemptNumber: row.attemptNumber,
    status: row.status as AssessmentAttemptRecord["status"],
    startedAt: toIso(row.startedAt) as string,
    deadlineAt: toIso(row.deadlineAt) as string,
    submittedAt: toIso(row.submittedAt),
    submissionReason: row.submissionReason as AssessmentAttemptRecord["submissionReason"],
    attemptPolicy: {
      maxAttempts: row.maxAttempts,
      unlimitedAttempts: row.unlimitedAttempts,
      attemptAggregation: row.attemptAggregation as AttemptAggregation,
    },
    createdAt: toIso(row.createdAt) as string,
  };
}

/** The published latest version delivered to an employee, or null when not delivered. */
export interface DeliveredAssessmentContext {
  assessment: AssessmentRecord;
  version: AssessmentVersionRecord;
  snapshot: AssessmentVersionSnapshot;
}

export async function getDeliveredAssessmentContext(
  organizationId: number,
  assessmentId: number,
  employeeId: number,
): Promise<DeliveredAssessmentContext | null> {
  const assessment = await getAssessment(organizationId, assessmentId);
  if (!assessment || assessment.publishedVersion === null) return null;
  const version = await getLatestAssessmentVersion(organizationId, assessmentId);
  if (!version) return null;
  if (!version.snapshot.examinees.some((examinee) => examinee.employeeId === employeeId)) return null;
  return { assessment, version, snapshot: version.snapshot };
}

/** One stored Attempt by its Organization-scoped id (null when absent). */
export async function getAssessmentAttemptById(
  organizationId: number,
  attemptId: number,
): Promise<AssessmentAttemptRecord | null> {
  const [row] = await getDb()
    .select()
    .from(assessmentAttempts)
    .where(and(eq(assessmentAttempts.organizationId, organizationId), eq(assessmentAttempts.id, attemptId)))
    .limit(1);
  return row ? mapAttemptRow(row) : null;
}

/** One stored Attempt by employee, Assessment and attempt number. */
export async function getAssessmentAttemptByNumber(
  organizationId: number,
  assessmentId: number,
  employeeId: number,
  attemptNumber: number,
): Promise<AssessmentAttemptRecord | null> {
  if (!Number.isInteger(attemptNumber) || attemptNumber < 1) return null;
  const [row] = await getDb()
    .select()
    .from(assessmentAttempts)
    .where(
      and(
        eq(assessmentAttempts.organizationId, organizationId),
        eq(assessmentAttempts.assessmentId, assessmentId),
        eq(assessmentAttempts.employeeId, employeeId),
        eq(assessmentAttempts.attemptNumber, attemptNumber),
      ),
    )
    .limit(1);
  return row ? mapAttemptRow(row) : null;
}

/** Every Attempt of one employee for one Assessment, oldest Attempt number first. */
export async function listAssessmentAttemptsForEmployee(
  organizationId: number,
  employeeId: number,
  assessmentId: number,
): Promise<AssessmentAttemptRecord[]> {
  const rows = await getDb()
    .select()
    .from(assessmentAttempts)
    .where(
      and(
        eq(assessmentAttempts.organizationId, organizationId),
        eq(assessmentAttempts.employeeId, employeeId),
        eq(assessmentAttempts.assessmentId, assessmentId),
      ),
    )
    .orderBy(asc(assessmentAttempts.attemptNumber), asc(assessmentAttempts.id));
  return rows.map(mapAttemptRow);
}

async function listAttemptRowsForEmployee(
  organizationId: number,
  employeeId: number,
  assessmentIds: number[],
): Promise<AssessmentAttemptRow[]> {
  if (assessmentIds.length === 0) return [];
  return getDb()
    .select()
    .from(assessmentAttempts)
    .where(
      and(
        eq(assessmentAttempts.organizationId, organizationId),
        eq(assessmentAttempts.employeeId, employeeId),
        inArray(assessmentAttempts.assessmentId, assessmentIds),
      ),
    )
    .orderBy(asc(assessmentAttempts.assessmentId), asc(assessmentAttempts.attemptNumber), asc(assessmentAttempts.id));
}

/** Finished Attempts count across every published version; an in-progress Attempt never counts. */
export async function countFinishedAssessmentAttempts(
  organizationId: number,
  assessmentId: number,
  employeeId: number,
): Promise<number> {
  const [row] = await getDb()
    .select({ count: sql<number>`count(*)::int` })
    .from(assessmentAttempts)
    .where(
      and(
        eq(assessmentAttempts.organizationId, organizationId),
        eq(assessmentAttempts.assessmentId, assessmentId),
        eq(assessmentAttempts.employeeId, employeeId),
        eq(assessmentAttempts.status, "submitted"),
      ),
    );
  return Number(row?.count ?? 0);
}

async function maxAttemptNumber(
  organizationId: number,
  assessmentId: number,
  employeeId: number,
): Promise<number> {
  const [row] = await getDb()
    .select({ max: sql<number>`coalesce(max(${assessmentAttempts.attemptNumber}), 0)` })
    .from(assessmentAttempts)
    .where(
      and(
        eq(assessmentAttempts.organizationId, organizationId),
        eq(assessmentAttempts.assessmentId, assessmentId),
        eq(assessmentAttempts.employeeId, employeeId),
      ),
    );
  return Number(row?.max ?? 0);
}

/**
 * Auto-submits an in-progress Attempt whose deadline has passed (row-level).
 * Idempotent: a submitted Attempt is returned unchanged with `expired: false`.
 */
export async function expireAssessmentAttemptRowIfDue(args: {
  organizationId: number;
  attemptId: number;
  now?: string;
}): Promise<{ attempt: AssessmentAttemptRecord | null; expired: boolean }> {
  const now = resolveNow(args.now);
  const existing = await getAssessmentAttemptById(args.organizationId, args.attemptId);
  if (!existing) return { attempt: null, expired: false };
  if (existing.status !== "in_progress") return { attempt: existing, expired: false };
  if (Date.parse(now) < Date.parse(existing.deadlineAt)) return { attempt: existing, expired: false };
  const updated = await getDb()
    .update(assessmentAttempts)
    .set({ status: "submitted", submittedAt: now, submissionReason: "time_limit" })
    .where(
      and(
        eq(assessmentAttempts.organizationId, args.organizationId),
        eq(assessmentAttempts.id, args.attemptId),
        eq(assessmentAttempts.status, "in_progress"),
      ),
    )
    .returning();
  if (updated[0]) return { attempt: mapAttemptRow(updated[0]), expired: true };
  return { attempt: await getAssessmentAttemptById(args.organizationId, args.attemptId), expired: false };
}

/**
 * Starts the next Attempt or resumes the one in-progress Attempt.
 *
 * - an in-progress Attempt is returned unchanged (Start and Resume are idempotent);
 * - an in-progress Attempt past its deadline auto-submits and refuses with
 *   `ATTEMPT_DEADLINE_PASSED` so the caller sends the employee to the report;
 * - otherwise the Attempt Policy counts finished Attempts across versions and
 *   either refuses with `ATTEMPT_LIMIT_REACHED` or starts the next numbered
 *   Attempt pinned to the latest published version and its policy snapshot.
 */
export async function startOrResumeAssessmentAttempt(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  now?: string;
}): Promise<{ attempt: AssessmentAttemptRecord; created: boolean }> {
  const now = resolveNow(args.now);
  const assessment = await getAssessment(args.organizationId, args.assessmentId);
  if (!assessment) throw new SessionEngineError("ASSESSMENT_NOT_FOUND", "Assessment not found.");
  if (assessment.publishedVersion === null) {
    throw new SessionEngineError(
      "NOT_READY",
      "This Assessment has not been published; publish it before delivering it.",
    );
  }
  const version = await getLatestAssessmentVersion(args.organizationId, args.assessmentId);
  if (!version) throw new SessionEngineError("NOT_READY", "This Assessment has no published version.");
  if (!version.snapshot.examinees.some((examinee) => examinee.employeeId === args.employeeId)) {
    throw new SessionEngineError("FORBIDDEN", "This Assessment is not assigned to you.");
  }
  const policy = version.snapshot.attemptPolicy;

  const attempts = await listAssessmentAttemptsForEmployee(
    args.organizationId,
    args.employeeId,
    args.assessmentId,
  );
  const inProgress = attempts.find((attempt) => attempt.status === "in_progress") ?? null;
  if (inProgress) {
    const { attempt, expired } = await expireAssessmentAttemptRowIfDue({
      organizationId: args.organizationId,
      attemptId: inProgress.id,
      now,
    });
    if (expired && attempt) {
      throw new SessionEngineError(
        "ATTEMPT_DEADLINE_PASSED",
        "The Attempt reached its time limit and was submitted. Open its report to review it.",
        { attemptNumber: attempt.attemptNumber, status: attempt.status, reportHref: buildAttemptReportHref(args.assessmentId, attempt.attemptNumber) },
      );
    }
    return { attempt: attempt ?? inProgress, created: false };
  }

  const finished = attempts.filter((attempt) => attempt.status === "submitted").length;
  if (!canStartAttempt(policy, finished)) {
    throw new SessionEngineError(
      "ATTEMPT_LIMIT_REACHED",
      `This Assessment allows ${policy.unlimitedAttempts ? "unlimited" : policy.maxAttempts} finished attempt${policy.maxAttempts === 1 ? "" : "s"}; ${finished} already ${finished === 1 ? "counts" : "count"}.`,
      {
        maxAttempts: policy.maxAttempts,
        unlimitedAttempts: policy.unlimitedAttempts === true,
        attemptsUsed: finished,
      },
    );
  }

  const attemptNumber = (await maxAttemptNumber(args.organizationId, args.assessmentId, args.employeeId)) + 1;
  const deadlineAt = new Date(Date.parse(now) + version.snapshot.timeLimitSeconds * 1000).toISOString();
  try {
    const [row] = await getDb()
      .insert(assessmentAttempts)
      .values({
        organizationId: args.organizationId,
        assessmentId: args.assessmentId,
        assessmentVersionId: version.id,
        employeeId: args.employeeId,
        attemptNumber,
        status: "in_progress",
        startedAt: now,
        deadlineAt,
        submittedAt: null,
        submissionReason: null,
        maxAttempts: policy.maxAttempts,
        unlimitedAttempts: policy.unlimitedAttempts === true,
        attemptAggregation: policy.attemptAggregation,
        createdAt: now,
      })
      .returning();
    return { attempt: mapAttemptRow(row), created: true };
  } catch (error) {
    if (uniqueViolation(error)) {
      // A concurrent Start won the one-in-progress constraint: return that Attempt.
      const winner =
        (await listAssessmentAttemptsForEmployee(args.organizationId, args.employeeId, args.assessmentId)).find(
          (attempt) => attempt.status === "in_progress",
        ) ?? null;
      if (winner) return { attempt: winner, created: false };
    }
    throw error;
  }
}

/**
 * The gate for opening one Question's Session inside an Attempt.
 *
 * Resolves the in-progress Attempt (or the named Attempt number), pins its
 * published version, refuses a Question outside the pinned version, a Question
 * already completed in this Attempt, a Question out of snapshot order, and any
 * start past the deadline. It returns the remaining Attempt seconds, which
 * becomes the Session's own time limit.
 */
export async function resolveAssessmentAttemptForSession(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  questionId: number;
  attemptNumber?: number | null;
  now?: string;
}): Promise<{
  attempt: AssessmentAttemptRecord;
  assessment: AssessmentRecord;
  version: AssessmentVersionRecord;
  snapshot: AssessmentVersionSnapshot;
  remainingTimeLimitSeconds: number;
}> {
  const now = resolveNow(args.now);
  let attempt: AssessmentAttemptRecord;
  let created: boolean;
  if (args.attemptNumber !== null && args.attemptNumber !== undefined) {
    const requested = await getAssessmentAttemptByNumber(
      args.organizationId,
      args.assessmentId,
      args.employeeId,
      args.attemptNumber,
    );
    if (!requested) throw new SessionEngineError("ATTEMPT_NOT_FOUND", "Attempt not found.");
    if (requested.status === "submitted") {
      throw new SessionEngineError("ATTEMPT_NOT_ACTIVE", "This Attempt has already been submitted.", {
        attemptNumber: requested.attemptNumber,
        reportHref: buildAttemptReportHref(args.assessmentId, requested.attemptNumber),
      });
    }
    attempt = requested;
    created = false;
  } else {
    const started = await startOrResumeAssessmentAttempt({
      organizationId: args.organizationId,
      assessmentId: args.assessmentId,
      employeeId: args.employeeId,
      now,
    });
    attempt = started.attempt;
    created = started.created;
  }

  if (Date.parse(now) >= Date.parse(attempt.deadlineAt)) {
    const { attempt: expiredAttempt } = await expireAssessmentAttemptRowIfDue({
      organizationId: args.organizationId,
      attemptId: attempt.id,
      now,
    });
    throw new SessionEngineError(
      "ATTEMPT_DEADLINE_PASSED",
      "The Attempt reached its time limit and was submitted. Open its report to review it.",
      {
        attemptNumber: expiredAttempt?.attemptNumber ?? attempt.attemptNumber,
        status: "submitted",
        reportHref: buildAttemptReportHref(args.assessmentId, attempt.attemptNumber),
      },
    );
  }

  const assessment = await getAssessment(args.organizationId, args.assessmentId);
  if (!assessment) throw new SessionEngineError("ASSESSMENT_NOT_FOUND", "Assessment not found.");
  const version = await getAssessmentVersion(args.organizationId, attempt.assessmentVersionId);
  if (!version) {
    throw new SessionEngineError(
      "EVENT_LOG_CORRUPT",
      "The Attempt's published Assessment version is missing.",
    );
  }
  const snapshot = version.snapshot;
  if (!snapshot.questions.some((question) => question.questionId === args.questionId)) {
    throw new SessionEngineError(
      "FORBIDDEN",
      "This Question is not part of the Attempt's pinned published version.",
    );
  }

  const facts = (await listAttemptSessionFacts(args.organizationId, [attempt.id])).get(attempt.id) ?? [];
  const doneQuestionIds = new Set(
    facts
      .filter((fact) => fact.status === "finished" || fact.status === "expired")
      .map((fact) => fact.questionId),
  );
  if (doneQuestionIds.has(args.questionId)) {
    throw new SessionEngineError(
      "QUESTION_ALREADY_COMPLETED",
      "This Question is already complete in this Attempt; move to the next Question.",
    );
  }
  const firstUnfinished = snapshot.questions.find((question) => !doneQuestionIds.has(question.questionId)) ?? null;
  if (firstUnfinished && firstUnfinished.questionId !== args.questionId) {
    throw new SessionEngineError(
      "QUESTION_OUT_OF_ORDER",
      "Finish the current Question before opening the next one.",
      { expectedQuestionId: firstUnfinished.questionId, expectedQuestionKey: firstUnfinished.key },
    );
  }

  const remainingTimeLimitSeconds = Math.max(
    0,
    Math.floor((Date.parse(attempt.deadlineAt) - Date.parse(now)) / 1000),
  );
  if (remainingTimeLimitSeconds <= 0) {
    await expireAssessmentAttemptRowIfDue({ organizationId: args.organizationId, attemptId: attempt.id, now });
    throw new SessionEngineError(
      "ATTEMPT_DEADLINE_PASSED",
      "The Attempt reached its time limit and was submitted. Open its report to review it.",
      {
        attemptNumber: attempt.attemptNumber,
        status: "submitted",
        reportHref: buildAttemptReportHref(args.assessmentId, attempt.attemptNumber),
      },
    );
  }
  void created;
  return { attempt, assessment, version, snapshot, remainingTimeLimitSeconds };
}

/**
 * Server-authoritative explicit Submit.
 *
 * - Repeat Submit is a no-op returning the stored Attempt.
 * - Before the deadline, every Question in the pinned version must have a
 *   finished Session; an incomplete Attempt is refused with `ATTEMPT_INCOMPLETE`.
 * - At/after the deadline the Attempt completes as `time_limit` (unanswered
 *   Questions count 0), so a late Submit still ends the attempt instead of failing.
 */
export async function submitAssessmentAttempt(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  attemptNumber?: number | null;
  attemptId?: number | null;
  now?: string;
}): Promise<AssessmentAttemptRecord> {
  const now = resolveNow(args.now);
  const attempt =
    args.attemptNumber !== null && args.attemptNumber !== undefined
      ? await getAssessmentAttemptByNumber(args.organizationId, args.assessmentId, args.employeeId, args.attemptNumber)
      : args.attemptId !== null && args.attemptId !== undefined
        ? await getAssessmentAttemptById(args.organizationId, args.attemptId)
        : null;
  if (
    !attempt ||
    attempt.assessmentId !== args.assessmentId ||
    attempt.employeeId !== args.employeeId
  ) {
    throw new SessionEngineError("ATTEMPT_NOT_FOUND", "Attempt not found.");
  }
  if (attempt.status === "submitted") return attempt;

  const deadlinePassed = Date.parse(now) >= Date.parse(attempt.deadlineAt);
  if (!deadlinePassed) {
    const version = await getAssessmentVersion(args.organizationId, attempt.assessmentVersionId);
    if (!version) {
      throw new SessionEngineError(
        "EVENT_LOG_CORRUPT",
        "The Attempt's published Assessment version is missing.",
      );
    }
    const facts = (await listAttemptSessionFacts(args.organizationId, [attempt.id])).get(attempt.id) ?? [];
    const missing = version.snapshot.questions.filter((question) => {
      const fact = selectSession(facts, question.questionId);
      return fact === null || (fact.status !== "finished" && fact.status !== "expired");
    });
    if (missing.length > 0) {
      throw new SessionEngineError(
        "ATTEMPT_INCOMPLETE",
        "Finish every Question before submitting the Assessment.",
        {
          attemptNumber: attempt.attemptNumber,
          missingQuestionIds: missing.map((question) => question.questionId),
          missingQuestionKeys: missing.map((question) => question.key),
        },
      );
    }
  }

  const reason = deadlinePassed ? "time_limit" : "employee";
  const updated = await getDb()
    .update(assessmentAttempts)
    .set({ status: "submitted", submittedAt: now, submissionReason: reason })
    .where(
      and(
        eq(assessmentAttempts.organizationId, args.organizationId),
        eq(assessmentAttempts.id, attempt.id),
        eq(assessmentAttempts.status, "in_progress"),
      ),
    )
    .returning();
  if (updated[0]) return mapAttemptRow(updated[0]);
  const current = await getAssessmentAttemptById(args.organizationId, attempt.id);
  if (!current) throw new SessionEngineError("ATTEMPT_NOT_FOUND", "Attempt not found.");
  return current;
}

// ---------------------------------------------------------------------------
// Session facts and the equal-question@1 Attempt score
// ---------------------------------------------------------------------------

/** Loads every Session linked to the given Attempts, with its stored per-Question outcome. */
export async function listAttemptSessionFacts(
  organizationId: number,
  attemptIds: readonly number[],
): Promise<Map<number, AssessmentAttemptSessionFact[]>> {
  const result = new Map<number, AssessmentAttemptSessionFact[]>();
  if (attemptIds.length === 0) return result;
  const rows = await getDb()
    .select({
      attemptId: sessions.assessmentAttemptId,
      sessionId: sessions.id,
      questionId: sessions.questionId,
      status: sessions.status,
      startedAt: sessions.startedAt,
      endedAt: sessions.endedAt,
      judgeStatus: sessions.judgeStatus,
      judgeError: sessions.judgeError,
      outcomeId: attempts.id,
      outcomeStatus: attempts.status,
      weightedTotal: attempts.weightedTotal,
      outputScore: attempts.outputScore,
      promptScore: attempts.promptScore,
      tokenScore: attempts.tokenScore,
      resultJson: attempts.resultJson,
      scoredAt: attempts.scoredAt,
      outcomeError: attempts.error,
    })
    .from(sessions)
    .leftJoin(attempts, eq(attempts.sessionId, sessions.id))
    .where(
      and(
        eq(sessions.organizationId, organizationId),
        inArray(sessions.assessmentAttemptId, [...attemptIds]),
      ),
    )
    .orderBy(asc(sessions.id));
  for (const row of rows) {
    if (row.attemptId === null) continue;
    const list = result.get(row.attemptId) ?? [];
    list.push({
      sessionId: row.sessionId,
      questionId: row.questionId,
      status: row.status as AssessmentAttemptSessionFact["status"],
      startedAt: toIso(row.startedAt) as string,
      endedAt: toIso(row.endedAt),
      judgeStatus: row.judgeStatus as AssessmentAttemptSessionFact["judgeStatus"],
      judgeError: row.judgeError,
      outcome:
        row.outcomeId !== null
          ? {
              id: row.outcomeId,
              status: row.outcomeStatus as NonNullable<AssessmentAttemptSessionFact["outcome"]>["status"],
              weightedTotal: row.weightedTotal,
              outputScore: row.outputScore,
              promptScore: row.promptScore,
              tokenScore: row.tokenScore,
              resultJson: row.resultJson,
              scoredAt: toIso(row.scoredAt),
              error: row.outcomeError,
            }
          : null,
    });
    result.set(row.attemptId, list);
  }
  return result;
}

function isDoneFact(fact: AssessmentAttemptSessionFact): boolean {
  return fact.status === "finished" || fact.status === "expired";
}

function isPendingJudge(fact: AssessmentAttemptSessionFact): boolean {
  return fact.outcome?.status === "scoring" || (fact.outcome === null && fact.judgeStatus === "pending");
}

/** The Attempt result derived from its Sessions and pinned snapshot (`equal-question@1`). */
export interface AttemptResultComputation {
  resultState: AssessmentAttemptResultState;
  /** This Attempt's own result (0–100, one decimal); null while any judge is pending. */
  score: number | null;
  zeroFlag: boolean;
  countedAsZeroQuestionIds: number[];
  unansweredQuestionIds: number[];
  questionsDone: number;
  /** The contribution of each Question (0–100), or null when still pending. */
  values: Map<number, number | null>;
}

/**
 * Derives one Attempt's result: every Question in the pinned snapshot counts
 * equally (1/N); a Question with no scored Session (unanswered, unscored,
 * failed judge) counts 0; a judged Question still `scoring` keeps the Attempt in
 * `scoring` with no fabricated figure.
 */
export function computeAttemptResult(
  questions: readonly AssessmentQuestionSummary[],
  facts: readonly AssessmentAttemptSessionFact[],
): AttemptResultComputation {
  let pending = false;
  let sum = 0;
  let done = 0;
  const values = new Map<number, number | null>();
  const countedAsZeroQuestionIds: number[] = [];
  const unansweredQuestionIds: number[] = [];
  for (const question of questions) {
    const fact = selectSession(facts, question.questionId);
    if (!fact || !isDoneFact(fact)) {
      unansweredQuestionIds.push(question.questionId);
      values.set(question.questionId, 0);
      countedAsZeroQuestionIds.push(question.questionId);
      continue;
    }
    done += 1;
    if (isPendingJudge(fact)) {
      pending = true;
      values.set(question.questionId, null);
      continue;
    }
    const outcome = fact.outcome;
    if (outcome && outcome.status === "scored" && outcome.weightedTotal !== null) {
      values.set(question.questionId, outcome.weightedTotal);
      sum += outcome.weightedTotal;
      if (outcome.weightedTotal === 0) countedAsZeroQuestionIds.push(question.questionId);
    } else {
      // No scored Session — `unscored`, `failed`, or no outcome row at all — counts 0.
      values.set(question.questionId, 0);
      countedAsZeroQuestionIds.push(question.questionId);
    }
  }
  const resultState: AssessmentAttemptResultState = pending ? "scoring" : "completed";
  const score =
    resultState === "completed"
      ? questions.length === 0
        ? 0
        : Math.round((sum / questions.length) * 10) / 10
      : null;
  return {
    resultState,
    score,
    zeroFlag: countedAsZeroQuestionIds.length > 0,
    countedAsZeroQuestionIds,
    unansweredQuestionIds,
    questionsDone: done,
    values,
  };
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Per-dimension scores for one completed Attempt under the report's makeup rules:
 * Multiple choice is the mean across MCQ Questions (answer-key share); each
 * weighted dimension is the equal-weight mean across weighted Questions (an
 * unscored/failed/unanswered Question counts 0). Returns null for a dimension
 * the version does not contain. Used for the Assessment comparison cohort so
 * the report can show per-dimension peer averages without re-deriving them from
 * peer Sessions.
 */
export function computeAttemptDimensionScores(
  questions: readonly AssessmentQuestionSummary[],
  facts: readonly AssessmentAttemptSessionFact[],
): AssessmentCohortDimensionScores {
  const mcqQuestions = questions.filter((question) => question.type === "multiple_choice");
  const weightedQuestions = questions.filter((question) => question.type !== "multiple_choice");
  const mcqValues = mcqQuestions.map((question) => {
    const fact = selectSession(facts, question.questionId);
    if (!fact || !isDoneFact(fact) || isPendingJudge(fact)) return 0;
    const outcome = fact.outcome;
    return outcome && outcome.status === "scored" && outcome.weightedTotal !== null ? outcome.weightedTotal : 0;
  });
  const weightedMean = (key: "output" | "prompt" | "token_efficiency"): number | null => {
    if (weightedQuestions.length === 0) return null;
    const values = weightedQuestions.map((question) => {
      const fact = selectSession(facts, question.questionId);
      if (!fact || !isDoneFact(fact) || isPendingJudge(fact)) return 0;
      const outcome = fact.outcome;
      if (!outcome || outcome.status !== "scored") return 0;
      const score =
        key === "output" ? outcome.outputScore : key === "prompt" ? outcome.promptScore : outcome.tokenScore;
      return typeof score === "number" && Number.isFinite(score) ? score : 0;
    });
    return roundOneDecimal(values.reduce((sum, value) => sum + value, 0) / values.length);
  };
  return {
    multipleChoice:
      mcqValues.length === 0
        ? null
        : roundOneDecimal(mcqValues.reduce((sum, value) => sum + value, 0) / mcqValues.length),
    output: weightedMean("output"),
    prompt: weightedMean("prompt"),
    token_efficiency: weightedMean("token_efficiency"),
  };
}

/** One submitted Attempt's outcome for the Final Score aggregation. */
export interface AttemptOutcomeForAggregate {
  attempt: AssessmentAttemptRecord;
  resultState: AssessmentAttemptResultState;
  score: number | null;
}

/**
 * Final Score across the employee's finished Attempts under the policy. The
 * aggregation is read from the latest finished Attempt's pinned policy (falling
 * back to the current published policy before any Attempt finishes); an Attempt
 * still `scoring` is counted but never enters the score computation.
 */
export function aggregateFinalScore(
  outcomes: readonly AttemptOutcomeForAggregate[],
  fallbackAggregation: AttemptAggregation,
): { finalScore: number | null; context: AssessmentFinalScoreContext } {
  const submitted = outcomes
    .filter((entry) => entry.attempt.status === "submitted")
    .sort((left, right) => left.attempt.attemptNumber - right.attempt.attemptNumber);
  const aggregation =
    submitted[submitted.length - 1]?.attempt.attemptPolicy.attemptAggregation ?? fallbackAggregation;
  const facts: AttemptScoreFact[] = submitted.map((entry) => ({
    id: entry.attempt.id,
    status: entry.resultState === "scoring" ? "scoring" : "scored",
    weightedTotal: entry.resultState === "completed" ? entry.score : null,
    attemptAggregation: entry.attempt.attemptPolicy.attemptAggregation,
    createdAt: entry.attempt.createdAt,
  }));
  const resolved = resolveFinalScore(facts, aggregation);
  const source =
    resolved.basedOnAttemptId === null
      ? null
      : submitted.find((entry) => entry.attempt.id === resolved.basedOnAttemptId)?.attempt ?? null;
  return {
    finalScore: resolved.finalScore,
    context: {
      aggregation,
      attemptsUsed: submitted.length,
      scoredAttempts: resolved.scoredAttemptCount,
      sourceAttemptId: resolved.basedOnAttemptId,
      sourceAttemptNumber: source?.attemptNumber ?? null,
    },
  };
}

// ---------------------------------------------------------------------------
// Due-date presentation (display-only; never enforced)
// ---------------------------------------------------------------------------

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatCalendarDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return `${day} ${MONTH_NAMES[month - 1] ?? month} ${year}`;
}

/**
 * Formats the display-only due date. Overdue reads "Due 3 days ago"; the date is
 * muted information and never blocks Start, Resume or Submit.
 */
export function describeAssessmentDueDate(
  dueDate: string | null,
  now?: string,
): { status: AssessmentDueDateStatus; label: string | null } {
  if (!dueDate) return { status: "none", label: null };
  const today = resolveNow(now).slice(0, 10);
  if (dueDate === today) return { status: "due_today", label: "Due today" };
  const dayMs = 86_400_000;
  const diffDays = Math.round(
    (Date.parse(`${today}T00:00:00.000Z`) - Date.parse(`${dueDate}T00:00:00.000Z`)) / dayMs,
  );
  if (diffDays > 0) {
    return { status: "overdue", label: `Due ${diffDays} day${diffDays === 1 ? "" : "s"} ago` };
  }
  return { status: "upcoming", label: `Due ${formatCalendarDate(dueDate)}` };
}

// ---------------------------------------------------------------------------
// Employee read-model assembly
// ---------------------------------------------------------------------------

interface DeliveredVersionRow {
  assessmentId: number;
  versionId: number;
  version: number;
  publishedAt: string;
  snapshot: AssessmentVersionSnapshot;
}

async function loadDeliveredVersionRows(
  organizationId: number,
  employeeId: number,
): Promise<DeliveredVersionRow[]> {
  const rows = await getDb()
    .select({
      assessmentId: assessments.id,
      versionId: assessmentVersions.id,
      version: assessmentVersions.version,
      snapshotJson: assessmentVersions.snapshotJson,
    })
    .from(assessments)
    .innerJoin(assessmentVersions, eq(assessmentVersions.assessmentId, assessments.id))
    .where(eq(assessments.organizationId, organizationId))
    .orderBy(asc(assessments.id), desc(assessmentVersions.version));
  const latest = new Map<number, (typeof rows)[number]>();
  for (const row of rows) {
    if (!latest.has(row.assessmentId)) latest.set(row.assessmentId, row);
  }
  const delivered: DeliveredVersionRow[] = [];
  for (const row of latest.values()) {
    const snapshot = normaliseAssessmentVersionSnapshot(JSON.parse(row.snapshotJson));
    if (!(snapshot.examinees ?? []).some((examinee) => examinee.employeeId === employeeId)) continue;
    delivered.push({
      assessmentId: row.assessmentId,
      versionId: row.versionId,
      version: row.version,
      publishedAt: snapshot.publishedAt,
      snapshot,
    });
  }
  return delivered.sort((left, right) => left.assessmentId - right.assessmentId);
}

async function loadSnapshotsByVersionId(
  organizationId: number,
  versionIds: readonly number[],
): Promise<Map<number, { version: number; snapshot: AssessmentVersionSnapshot }>> {
  const result = new Map<number, { version: number; snapshot: AssessmentVersionSnapshot }>();
  if (versionIds.length === 0) return result;
  const rows = await getDb()
    .select({ id: assessmentVersions.id, version: assessmentVersions.version, snapshotJson: assessmentVersions.snapshotJson })
    .from(assessmentVersions)
    .where(
      and(
        eq(assessmentVersions.organizationId, organizationId),
        inArray(assessmentVersions.id, [...new Set(versionIds)]),
      ),
    );
  for (const row of rows) {
    result.set(row.id, {
      version: row.version,
      snapshot: normaliseAssessmentVersionSnapshot(JSON.parse(row.snapshotJson)),
    });
  }
  return result;
}

function countDoneQuestions(
  questions: readonly AssessmentQuestionSummary[],
  facts: readonly AssessmentAttemptSessionFact[],
): number {
  let done = 0;
  for (const question of questions) {
    const fact = selectSession(facts, question.questionId);
    if (fact && isDoneFact(fact)) done += 1;
  }
  return done;
}

/**
 * Builds every delivered Assessment row for an employee from the real
 * Assessment-level Attempts. Row-level auto-expiry runs here; callers that also
 * need an expired Attemp's live Sessions finalized should use
 * `assessment-attempt-reads.ts`, which wraps this after the runtime expiry.
 */
export async function loadEmployeeAssessments(
  organizationId: number,
  employeeId: number,
  now?: string,
): Promise<EmployeeAssessmentRow[]> {
  const nowIso = resolveNow(now);
  const delivered = await loadDeliveredVersionRows(organizationId, employeeId);
  if (delivered.length === 0) return [];
  const assessmentIds = delivered.map((entry) => entry.assessmentId);
  const attemptRows = await listAttemptRowsForEmployee(organizationId, employeeId, assessmentIds);
  // An Attempt past its deadline auto-submits before any row is derived.
  for (const row of attemptRows) {
    if (row.status === "in_progress" && Date.parse(nowIso) >= Date.parse(row.deadlineAt)) {
      await expireAssessmentAttemptRowIfDue({ organizationId, attemptId: row.id, now: nowIso });
    }
  }
  const freshAttemptRows = await listAttemptRowsForEmployee(organizationId, employeeId, assessmentIds);
  const attemptIds = freshAttemptRows.map((row) => row.id);
  const [factsByAttempt, pinnedSnapshots] = await Promise.all([
    listAttemptSessionFacts(organizationId, attemptIds),
    loadSnapshotsByVersionId(
      organizationId,
      freshAttemptRows.map((row) => row.assessmentVersionId),
    ),
  ]);

  const rows: EmployeeAssessmentRow[] = [];
  for (const entry of delivered) {
    const attempts = freshAttemptRows
      .filter((row) => row.assessmentId === entry.assessmentId)
      .map(mapAttemptRow);
    const computations = new Map<number, AttemptResultComputation>();
    const snapshotFor = (attempt: AssessmentAttemptRecord): AssessmentVersionSnapshot =>
      pinnedSnapshots.get(attempt.assessmentVersionId)?.snapshot ?? entry.snapshot;
    const outcomes: AttemptOutcomeForAggregate[] = [];
    for (const attempt of attempts) {
      const snapshot = snapshotFor(attempt);
      const facts = factsByAttempt.get(attempt.id) ?? [];
      const computation = computeAttemptResult(snapshot.questions, facts);
      computations.set(attempt.id, computation);
      outcomes.push({
        attempt,
        resultState: computation.resultState,
        score: computation.score,
      });
    }

    const inProgress = attempts.find((attempt) => attempt.status === "in_progress") ?? null;
    const submitted = attempts.filter((attempt) => attempt.status === "submitted");
    const submittedScoring = submitted.some((attempt) => computations.get(attempt.id)?.resultState === "scoring");
    const state: EmployeeAssessmentState = inProgress
      ? "in_progress"
      : submittedScoring
        ? "scoring"
        : submitted.length > 0
          ? "completed"
          : "not_started";

    const policy = entry.snapshot.attemptPolicy;
    const aggregation =
      submitted[submitted.length - 1]?.attemptPolicy.attemptAggregation ?? policy.attemptAggregation;
    const final = aggregateFinalScore(outcomes, aggregation);
    const sourceAttempt =
      final.context.sourceAttemptId !== null
        ? attempts.find((attempt) => attempt.id === final.context.sourceAttemptId) ?? null
        : null;
    const focusAttempt = inProgress ?? sourceAttempt ?? submitted[submitted.length - 1] ?? null;
    const focusSnapshot = focusAttempt ? snapshotFor(focusAttempt) : entry.snapshot;
    const focusFacts = focusAttempt ? factsByAttempt.get(focusAttempt.id) ?? [] : [];
    const questionsDone = countDoneQuestions(focusSnapshot.questions, focusFacts);

    let liveSessionId: number | null = null;
    let liveQuestionKey: string | null = null;
    const liveAttempt = inProgress ?? attempts[attempts.length - 1] ?? null;
    for (const attempt of attempts) {
      const active = (factsByAttempt.get(attempt.id) ?? []).find((fact) => fact.status === "active");
      if (!active) continue;
      liveSessionId = active.sessionId;
      const liveSnapshot = snapshotFor(attempt);
      liveQuestionKey =
        liveSnapshot.questions.find((question) => question.questionId === active.questionId)?.key ??
        entry.snapshot.questions.find((question) => question.questionId === active.questionId)?.key ??
        null;
      break;
    }

    const attemptSummaries: EmployeeAssessmentAttemptSummary[] = attempts.map((attempt) => {
      const computation = computations.get(attempt.id);
      return {
        attemptId: attempt.id,
        attemptNumber: attempt.attemptNumber,
        status: attempt.status,
        resultState: attempt.status === "submitted" ? computation?.resultState ?? null : null,
        score:
          attempt.status === "submitted" && computation?.resultState === "completed"
            ? computation.score
            : null,
        startedAt: attempt.startedAt,
        deadlineAt: attempt.deadlineAt,
        submittedAt: attempt.submittedAt,
        submissionReason: attempt.submissionReason,
        reportHref: buildAttemptReportHref(entry.assessmentId, attempt.attemptNumber),
      };
    });
    const latestSubmitted = attemptSummaries.filter((summary) => summary.status === "submitted").at(-1) ?? null;
    const sourceSummary =
      final.context.sourceAttemptNumber !== null
        ? attemptSummaries.find((summary) => summary.attemptNumber === final.context.sourceAttemptNumber) ?? null
        : null;
    const due = describeAssessmentDueDate(entry.snapshot.dueDate ?? null, nowIso);
    const canStart = inProgress === null && canStartAttempt(policy, submitted.length);
    const unlimited = policy.unlimitedAttempts === true;
    let currentQuestionKey: string | null = null;
    if (inProgress) {
      const progressSnapshot = snapshotFor(inProgress);
      const progressFacts = factsByAttempt.get(inProgress.id) ?? [];
      const active = progressFacts.find((fact) => fact.status === "active");
      if (active) {
        currentQuestionKey =
          progressSnapshot.questions.find((question) => question.questionId === active.questionId)?.key ??
          null;
      } else {
        const next = progressSnapshot.questions.find((question) => {
          const fact = selectSession(progressFacts, question.questionId);
          return !(fact && isDoneFact(fact));
        });
        currentQuestionKey = next?.key ?? null;
      }
    } else if (canStart) {
      currentQuestionKey = entry.snapshot.questions[0]?.key ?? null;
    }

    rows.push({
      assessmentId: entry.assessmentId,
      name: entry.snapshot.name,
      description: entry.snapshot.description,
      versionId: entry.versionId,
      version: entry.version,
      publishedAt: entry.publishedAt,
      dueDate: entry.snapshot.dueDate ?? null,
      dueDateStatus: due.status,
      dueDateLabel: due.label,
      timeLimitSeconds: entry.snapshot.timeLimitSeconds,
      attemptPolicy: policy,
      weights: entry.snapshot.weights,
      reportGranularity: entry.snapshot.reportGranularity,
      functionNames: [
        ...new Set([
          ...(entry.snapshot.functions ?? []).map((fn) => fn.name),
          ...(entry.snapshot.examinees ?? []).map((examinee) => examinee.functionName),
        ]),
      ],
      state,
      questionsTotal: focusSnapshot.questions.length,
      questionsDone,
      questions: entry.snapshot.questions,
      currentQuestionKey,
      attemptsUsed: submitted.length,
      maxAttempts: policy.maxAttempts,
      unlimitedAttempts: unlimited,
      remainingAttempts: unlimited ? null : Math.max(0, policy.maxAttempts - submitted.length),
      canStart,
      canRetake: (state === "completed" || state === "scoring") && submitted.length > 0 && canStart,
      resuming: inProgress !== null,
      currentAttemptId: liveAttempt?.id ?? null,
      currentAttemptNumber: liveAttempt?.attemptNumber ?? null,
      liveSessionId,
      liveQuestionKey,
      finalScore: final.finalScore,
      finalScoreContext: final.context,
      finalReportHref: sourceSummary?.reportHref ?? latestSubmitted?.reportHref ?? null,
      reportHref: latestSubmitted?.reportHref ?? null,
      attempts: attemptSummaries,
      viewAttemptsHref: buildViewAttemptsHref(entry.assessmentId),
      entryHref: buildAttemptEntryHref(entry.assessmentId),
    });
  }
  return rows;
}

/**
 * Loads one Attempt's journey state. With an `attemptNumber` it reads that
 * Attempt (pinned version, historical access); without, it reads the in-progress
 * Attempt else the latest Attempt, for a delivered Assessment. Returns null when
 * the Assessment/Attempt is not this employee's.
 */
export async function loadAssessmentAttemptState(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  attemptNumber?: number | null;
  now?: string;
}): Promise<AssessmentAttemptState | null> {
  const now = resolveNow(args.now);
  let attempt: AssessmentAttemptRecord | null;
  let version: AssessmentVersionRecord | null;
  if (args.attemptNumber !== null && args.attemptNumber !== undefined) {
    attempt = await getAssessmentAttemptByNumber(
      args.organizationId,
      args.assessmentId,
      args.employeeId,
      args.attemptNumber,
    );
    if (!attempt) return null;
    version = await getAssessmentVersion(args.organizationId, attempt.assessmentVersionId);
    if (!version) return null;
  } else {
    const delivered = await getDeliveredAssessmentContext(
      args.organizationId,
      args.assessmentId,
      args.employeeId,
    );
    if (!delivered) return null;
    const attempts = await listAssessmentAttemptsForEmployee(
      args.organizationId,
      args.employeeId,
      args.assessmentId,
    );
    attempt = attempts.find((entry) => entry.status === "in_progress") ?? attempts[attempts.length - 1] ?? null;
    if (!attempt) return null;
    version = await getAssessmentVersion(args.organizationId, attempt.assessmentVersionId);
    if (!version) return null;
  }

  if (attempt.status === "in_progress" && Date.parse(now) >= Date.parse(attempt.deadlineAt)) {
    await expireAssessmentAttemptRowIfDue({
      organizationId: args.organizationId,
      attemptId: attempt.id,
      now,
    });
    attempt = (await getAssessmentAttemptById(args.organizationId, attempt.id)) ?? attempt;
  }

  const snapshot = version.snapshot;
  const questionIds = snapshot.questions.map((question) => question.questionId);
  const [liveQuestions, validations, factsMap] = await Promise.all([
    listQuestions(args.organizationId),
    getLatestValidations(args.organizationId, questionIds),
    listAttemptSessionFacts(args.organizationId, [attempt.id]),
  ]);
  const facts = factsMap.get(attempt.id) ?? [];
  const liveById = new Map(liveQuestions.map((question) => [question.id, question]));
  const computation = computeAttemptResult(snapshot.questions, facts);

  const inProgress = attempt.status === "in_progress";
  const deadlinePassed = Date.parse(now) >= Date.parse(attempt.deadlineAt);
  const activeFact = facts.find((fact) => fact.status === "active") ?? null;
  let currentQuestionId: number | null = null;
  if (inProgress) {
    if (activeFact) {
      currentQuestionId = activeFact.questionId;
    } else {
      const next = snapshot.questions.find((question) => {
        const fact = selectSession(facts, question.questionId);
        return fact === null || !isDoneFact(fact);
      });
      currentQuestionId = next?.questionId ?? null;
    }
  }

  const questions: AssessmentAttemptQuestionState[] = snapshot.questions.map((question) => {
    const fact = selectSession(facts, question.questionId);
    const done = fact !== null && isDoneFact(fact);
    const active = fact !== null && fact.status === "active";
    const live = liveById.get(question.questionId) ?? null;
    const readiness = live ? checkReadiness(live, validations.get(live.id) ?? null) : null;
    const available = readiness?.status === "ready";
    const state: AssessmentAttemptQuestionState["state"] = done
      ? "finished"
      : active
        ? "in_progress"
        : !available
          ? "unavailable"
          : "not_started";
    const canOpen =
      inProgress &&
      !done &&
      (active || (available && question.questionId === currentQuestionId && !deadlinePassed));
    return {
      questionId: question.questionId,
      questionKey: question.key,
      title: question.title,
      type: question.type,
      sortOrder: question.sortOrder,
      state,
      available,
      sessionId: fact?.sessionId ?? null,
      activeSessionId: active ? fact?.sessionId ?? null : null,
      finishedSessionId: done ? fact?.sessionId ?? null : null,
      canOpen,
    };
  });
  const currentQuestion = currentQuestionId !== null ? questions.find((question) => question.questionId === currentQuestionId) ?? null : null;
  const questionsDone = computation.questionsDone;
  const total = snapshot.questions.length;

  return {
    attemptId: attempt.id,
    attemptNumber: attempt.attemptNumber,
    assessmentId: args.assessmentId,
    assessmentName: snapshot.name,
    versionId: version.id,
    version: version.version,
    attemptPolicy: attempt.attemptPolicy,
    timeLimitSeconds: snapshot.timeLimitSeconds,
    status: attempt.status,
    startedAt: attempt.startedAt,
    deadlineAt: attempt.deadlineAt,
    submittedAt: attempt.submittedAt,
    submissionReason: attempt.submissionReason,
    serverNow: now,
    remainingSeconds: inProgress ? Math.max(0, Math.floor((Date.parse(attempt.deadlineAt) - Date.parse(now)) / 1000)) : 0,
    deadlinePassed,
    questions,
    questionsTotal: total,
    questionsDone,
    unansweredCount: Math.max(0, total - questionsDone),
    currentQuestionId,
    currentQuestionKey: currentQuestion?.questionKey ?? null,
    liveSessionId: activeFact?.sessionId ?? null,
    submitEligible: inProgress && !deadlinePassed && total > 0 && questionsDone === total,
    resultState: attempt.status === "submitted" ? computation.resultState : null,
    score:
      attempt.status === "submitted" && computation.resultState === "completed" ? computation.score : null,
    reportHref: buildAttemptReportHref(args.assessmentId, attempt.attemptNumber),
  };
}

/** The Attempt entry/journey page state: the row, its current Attempt state and the one next action. */
export async function loadAssessmentAttemptEntry(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  now?: string;
}): Promise<AssessmentAttemptEntry | null> {
  const now = resolveNow(args.now);
  const rows = await loadEmployeeAssessments(args.organizationId, args.employeeId, now);
  const row = rows.find((entry) => entry.assessmentId === args.assessmentId);
  if (!row) return null;
  const state = row.currentAttemptNumber
    ? await loadAssessmentAttemptState({
        organizationId: args.organizationId,
        assessmentId: args.assessmentId,
        employeeId: args.employeeId,
        attemptNumber: row.currentAttemptNumber,
        now,
      })
    : null;
  let nextAction: AssessmentAttemptEntry["nextAction"] = null;
  if (row.resuming) nextAction = "resume";
  else if (row.state === "not_started" && row.canStart) nextAction = "start";
  else if (row.canRetake) nextAction = "retake";
  else if (row.state === "completed" || row.state === "scoring") nextAction = "view_report";
  const nextActionHref =
    nextAction === "view_report"
      ? row.finalReportHref ?? row.reportHref
      : nextAction
        ? row.entryHref
        : null;
  return {
    assessmentId: args.assessmentId,
    assessmentName: row.name,
    row,
    state,
    nextAction,
    nextActionHref,
  };
}

/**
 * Everything the Assessment report computation reads for one Attempt (the bare
 * `attemptNumber` opens the latest Attempt). The cohort is other employees'
 * completed submitted Attempts at the same Assessment and the SAME pinned
 * published version; self excluded; Preview Runs never enter.
 */
export async function loadAssessmentAttemptResultInput(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  attemptNumber?: number | null;
  now?: string;
}): Promise<AssessmentAttemptResultInput | null> {
  const now = resolveNow(args.now);
  let requested: AssessmentAttemptRecord | null = null;
  if (args.attemptNumber !== null && args.attemptNumber !== undefined) {
    requested = await getAssessmentAttemptByNumber(
      args.organizationId,
      args.assessmentId,
      args.employeeId,
      args.attemptNumber,
    );
    if (!requested) return null;
  } else {
    const delivered = await getDeliveredAssessmentContext(
      args.organizationId,
      args.assessmentId,
      args.employeeId,
    );
    if (!delivered) return null;
    const attempts = await listAssessmentAttemptsForEmployee(
      args.organizationId,
      args.employeeId,
      args.assessmentId,
    );
    requested = attempts[attempts.length - 1] ?? null;
    if (!requested) return null;
  }
  if (requested.status === "in_progress" && Date.parse(now) >= Date.parse(requested.deadlineAt)) {
    await expireAssessmentAttemptRowIfDue({
      organizationId: args.organizationId,
      attemptId: requested.id,
      now,
    });
  }
  const attempt = (await getAssessmentAttemptById(args.organizationId, requested.id)) ?? requested;
  const version = await getAssessmentVersion(args.organizationId, attempt.assessmentVersionId);
  if (!version) return null;
  const snapshot = version.snapshot;
  const facts = (await listAttemptSessionFacts(args.organizationId, [attempt.id])).get(attempt.id) ?? [];
  const computation = computeAttemptResult(snapshot.questions, facts);

  const allAttempts = await listAssessmentAttemptsForEmployee(
    args.organizationId,
    args.employeeId,
    attempt.assessmentId,
  );
  const submitted = allAttempts.filter((entry) => entry.status === "submitted");
  const pinnedSnapshots = await loadSnapshotsByVersionId(
    args.organizationId,
    allAttempts.map((entry) => entry.assessmentVersionId),
  );
  const factsByAttempt = await listAttemptSessionFacts(
    args.organizationId,
    submitted.map((entry) => entry.id),
  );
  const outcomes: AttemptOutcomeForAggregate[] = [];
  const attemptScores: AssessmentAttemptResultInput["attemptScores"] = [];
  for (const entry of submitted) {
    const entrySnapshot = pinnedSnapshots.get(entry.assessmentVersionId)?.snapshot ?? snapshot;
    const entryFacts = entry.id === attempt.id ? facts : factsByAttempt.get(entry.id) ?? [];
    const entryComputation = computeAttemptResult(entrySnapshot.questions, entryFacts);
    outcomes.push({
      attempt: entry,
      resultState: entryComputation.resultState,
      score: entryComputation.score,
    });
    attemptScores.push({
      attemptNumber: entry.attemptNumber,
      attemptId: entry.id,
      score: entryComputation.resultState === "completed" ? entryComputation.score : null,
      resultState: entryComputation.resultState,
      submittedAt: entry.submittedAt,
      reportHref: buildAttemptReportHref(args.assessmentId, entry.attemptNumber),
    });
  }
  const fallbackAggregation = snapshot.attemptPolicy.attemptAggregation;
  const final = aggregateFinalScore(outcomes, fallbackAggregation);
  const submittedSorted = [...submitted].sort((left, right) => left.attemptNumber - right.attemptNumber);
  const sourceAttempt =
    final.context.sourceAttemptId !== null
      ? submitted.find((entry) => entry.id === final.context.sourceAttemptId) ?? null
      : null;
  const finalScoreReportHref = sourceAttempt
    ? buildAttemptReportHref(args.assessmentId, sourceAttempt.attemptNumber)
    : submittedSorted.length > 0
      ? buildAttemptReportHref(args.assessmentId, submittedSorted[submittedSorted.length - 1].attemptNumber)
      : null;

  // Cohort: other employees' completed submitted Attempts pinned to the same version.
  const cohortRows = await getDb()
    .select()
    .from(assessmentAttempts)
    .where(
      and(
        eq(assessmentAttempts.organizationId, args.organizationId),
        eq(assessmentAttempts.assessmentId, attempt.assessmentId),
        eq(assessmentAttempts.assessmentVersionId, attempt.assessmentVersionId),
        eq(assessmentAttempts.status, "submitted"),
      ),
    )
    .orderBy(asc(assessmentAttempts.attemptNumber), asc(assessmentAttempts.id));
  const peerAttemptIds = cohortRows
    .filter((row) => row.employeeId !== args.employeeId)
    .map((row) => row.id);
  const peerFacts = await listAttemptSessionFacts(args.organizationId, peerAttemptIds);
  const cohort: AssessmentCohortScore[] = [];
  for (const row of cohortRows) {
    if (row.employeeId === args.employeeId) continue;
    const peerFactsForAttempt = peerFacts.get(row.id) ?? [];
    const peerComputation = computeAttemptResult(snapshot.questions, peerFactsForAttempt);
    if (peerComputation.resultState !== "completed" || peerComputation.score === null) continue;
    cohort.push({
      attemptId: row.id,
      employeeId: row.employeeId,
      attemptNumber: row.attemptNumber,
      score: peerComputation.score,
      dimensionScores: computeAttemptDimensionScores(snapshot.questions, peerFactsForAttempt),
    });
  }

  const questions: AssessmentAttemptQuestionResult[] = snapshot.questions.map((question) => ({
    questionId: question.questionId,
    questionKey: question.key,
    title: question.title,
    type: question.type,
    sortOrder: question.sortOrder,
    session: selectSession(facts, question.questionId),
    countedAsZero: computation.countedAsZeroQuestionIds.includes(question.questionId),
    value: computation.values.get(question.questionId) ?? null,
  }));
  const composition = {
    total: snapshot.questions.length,
    multipleChoice: snapshot.questions.filter((question) => question.type === "multiple_choice").length,
    singlePrompt: snapshot.questions.filter((question) => question.type === "open_ended").length,
    conversation: snapshot.questions.filter((question) => question.type === "conversation").length,
  };
  const resultState: AssessmentAttemptResultInput["resultState"] =
    attempt.status === "in_progress" ? "in_progress" : computation.resultState;

  return {
    assessmentId: attempt.assessmentId,
    assessmentName: snapshot.name,
    description: snapshot.description,
    attempt,
    version: { id: version.id, version: version.version, snapshot },
    questions,
    sessions: facts,
    composition,
    resultState,
    score: attempt.status === "submitted" && computation.resultState === "completed" ? computation.score : null,
    zeroFlag: computation.zeroFlag,
    countedAsZeroQuestionIds: computation.countedAsZeroQuestionIds,
    completedAt: attempt.submittedAt,
    finalScore: final.finalScore,
    finalScoreContext: final.context,
    finalScoreReportHref,
    cohort,
    attemptScores,
    reportHref: buildAttemptReportHref(args.assessmentId, attempt.attemptNumber),
    viewAttemptsHref: buildViewAttemptsHref(attempt.assessmentId),
    courseLibraryHref: "/employee/course-library",
  };
}

/** The real home read model: outstanding/completed rows and the one next-work action. */
export async function loadEmployeeHomeData(
  organizationId: number,
  employeeId: number,
  now?: string,
): Promise<EmployeeHomeData> {
  const rows = await loadEmployeeAssessments(organizationId, employeeId, now);
  const outstanding = rows.filter((row) => row.state === "not_started" || row.state === "in_progress");
  const completed = rows.filter((row) => row.state === "scoring" || row.state === "completed");

  let nextWork: EmployeeHomeData["nextWork"] = null;
  const liveRow = outstanding.find((row) => row.liveSessionId !== null && row.liveQuestionKey !== null);
  if (liveRow && liveRow.liveQuestionKey) {
    nextWork = {
      kind: "resume_session",
      href: buildAttemptQuestionHref({
        questionKey: liveRow.liveQuestionKey,
        assessmentId: liveRow.assessmentId,
        attemptNumber: liveRow.currentAttemptNumber,
      }),
      assessmentId: liveRow.assessmentId,
      assessmentName: liveRow.name,
      questionKey: liveRow.liveQuestionKey,
      attemptNumber: liveRow.currentAttemptNumber,
    };
  } else {
    const inProgressRow = outstanding.find((row) => row.state === "in_progress");
    if (inProgressRow) {
      nextWork = {
        kind: "resume_attempt",
        href: inProgressRow.entryHref,
        assessmentId: inProgressRow.assessmentId,
        assessmentName: inProgressRow.name,
        questionKey: null,
        attemptNumber: inProgressRow.currentAttemptNumber,
      };
    } else {
      const startRow = outstanding.find((row) => row.state === "not_started" && row.canStart);
      if (startRow) {
        nextWork = {
          kind: "start_attempt",
          href: startRow.entryHref,
          assessmentId: startRow.assessmentId,
          assessmentName: startRow.name,
          questionKey: null,
          attemptNumber: null,
        };
      }
    }
  }
  return {
    outstanding,
    completed,
    nextWork,
    courseLibraryHref: "/employee/course-library",
  };
}
