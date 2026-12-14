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

import { and, asc, desc, eq } from "drizzle-orm";
import {
  getAssessment,
  getAssessmentVersion,
  getLatestAssessmentVersion,
} from "./assessment-repository";
import { normaliseAssessmentVersionSnapshot } from "./assessment-rules";
import { canStartAttempt, resolveFinalScore, type FinalScore } from "./attempt-policy";
import { getDb } from "./db/client";
import { assessments, assessmentVersions } from "./db/schema";
import { SessionEngineError } from "./engine/types";
import { checkReadiness } from "./readiness";
import {
  getLatestValidation,
  getLatestValidations,
  getQuestionByKey,
  listActiveEmployeeSessions,
  listAttemptScoreFacts,
  listQuestions,
} from "./repository";
import type {
  AssessmentRecord,
  AssessmentReportGranularity,
  AssessmentVersionRecord,
  AttemptAggregation,
  AttemptPolicy,
  DimensionWeights,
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
  /** The Question record with the version's weights and Attempt policy applied. */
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
 * Resolves a fresh examinee Session's Assessment: published, containing the
 * Question and assigning the Employee. Any failure is a closed refusal.
 */
export async function resolveAssessmentStart(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  question: QuestionRecord;
}): Promise<AssessmentSessionStart> {
  const assessment = await getAssessment(args.organizationId, args.assessmentId);
  if (!assessment) throw new SessionEngineError("ASSESSMENT_NOT_FOUND", "Assessment not found.");
  if (assessment.publishedVersion === null) {
    throw new SessionEngineError(
      "NOT_READY",
      "This Assessment has not been published; publish it before delivering it.",
    );
  }
  const version = await getLatestAssessmentVersion(args.organizationId, assessment.id);
  if (!version) {
    throw new SessionEngineError("NOT_READY", "This Assessment has no published version.");
  }
  const inVersion = version.snapshot.questions.some((question) => question.questionId === args.question.id);
  if (!inVersion) {
    throw new SessionEngineError(
      "FORBIDDEN",
      "This Question is not part of the Assessment's published version.",
    );
  }
  const assigned = version.snapshot.examinees.some((examinee) => examinee.employeeId === args.employeeId);
  if (!assigned) {
    throw new SessionEngineError("FORBIDDEN", "This Assessment is not assigned to you.");
  }
  const context: AssessmentDeliveryContext = {
    assessment,
    version,
    weights: version.snapshot.weights,
    attemptPolicy: version.snapshot.attemptPolicy,
  };
  return {
    context,
    assessmentId: assessment.id,
    assessmentVersionId: version.id,
    question: questionUnderAssessment(args.question, context),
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
// The employee delivery surface (#336)
// ---------------------------------------------------------------------------

/** One Question as an employee sees it under a published Assessment. */
export interface DeliveredAssessmentQuestion {
  questionId: number;
  questionKey: string;
  title: string;
  type: QuestionType;
  /** The live Question's Session length; null when the Question record is gone. */
  timeLimitSeconds: number | null;
  /** True when the live Question is still Ready, so a new Session can start. */
  available: boolean;
  /** Finished Attempts under this Assessment; abandoned starts never count. */
  attemptsUsed: number;
  maxAttempts: number;
  unlimitedAttempts: boolean;
  remainingAttempts: number;
  /** True only when the Question is Ready, attempts remain and no Session is live. */
  canStart: boolean;
  /** The live Session for this Question, whichever Assessment started it. */
  activeSession: { sessionId: number; startedAt: string; assessmentId: number | null } | null;
  /** Derived Final Score from this Assessment's Attempts (null for unscored work). */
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
}

/**
 * Every published Assessment that delivers to this employee (#336): an Assessment
 * whose latest published Examinee snapshot names them directly or through a
 * Function. The delivery rule is the engine's, not the draft status: an Assessment
 * edited after publishing still delivers its latest published version until the
 * next publish, so a pending draft never withdraws an instrument an employee can
 * already take (ADR-0062).
 *
 * A Question can belong to more than one of the returned Assessments; it is
 * listed under each, and its Attempts and Final Score are scoped to that
 * Assessment's window rather than to the Question's whole history.
 */
export async function listDeliveredAssessmentsForEmployee(
  organizationId: number,
  employeeId: number,
): Promise<DeliveredAssessment[]> {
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

  // Only the newest published version is the live delivery snapshot.
  const latest = new Map<number, (typeof rows)[number]>();
  for (const row of rows) {
    if (!latest.has(row.assessmentId)) latest.set(row.assessmentId, row);
  }
  const deliveredVersions = [...latest.values()]
    .map((row) => ({
      row,
      snapshot: normaliseAssessmentVersionSnapshot(JSON.parse(row.snapshotJson)),
    }))
    .filter(({ snapshot }) => (snapshot.examinees ?? []).some((examinee) => examinee.employeeId === employeeId));
  if (deliveredVersions.length === 0) return [];

  const questionIds = [
    ...new Set(deliveredVersions.flatMap(({ snapshot }) => (snapshot.questions ?? []).map((entry) => entry.questionId))),
  ];
  const [questions, validations, activeSessions] = await Promise.all([
    listQuestions(organizationId),
    getLatestValidations(organizationId, questionIds),
    listActiveEmployeeSessions(organizationId, employeeId),
  ]);
  const liveQuestions = new Map(questions.map((question) => [question.id, question]));
  const activeByQuestion = new Map(activeSessions.map((session) => [session.questionId, session]));

  return Promise.all(
    deliveredVersions.map(async ({ row, snapshot }): Promise<DeliveredAssessment> => {
      const attemptPolicy = snapshot.attemptPolicy;
      const unlimited = attemptPolicy.unlimitedAttempts === true;
      const questions: DeliveredAssessmentQuestion[] = await Promise.all(
        (snapshot.questions ?? []).map(async (summary): Promise<DeliveredAssessmentQuestion> => {
          const live = liveQuestions.get(summary.questionId) ?? null;
          const readiness = live ? checkReadiness(live, validations.get(live.id) ?? null) : null;
          // The Attempt facts are filtered by Assessment (#334): a direct Session or
          // another Assessment's Attempts never consume this policy.
          const facts = await listAttemptScoreFacts(organizationId, employeeId, summary.questionId, row.assessmentId);
          const aggregation = facts.at(-1)?.attemptAggregation ?? attemptPolicy.attemptAggregation;
          const finalScore = resolveFinalScore(facts, aggregation);
          const active = activeByQuestion.get(summary.questionId) ?? null;
          const attemptsUsed = finalScore.attemptCount;
          return {
            questionId: summary.questionId,
            questionKey: summary.key,
            title: summary.title,
            type: summary.type,
            timeLimitSeconds: live?.timeLimitSeconds ?? null,
            available: readiness?.status === "ready",
            attemptsUsed,
            maxAttempts: attemptPolicy.maxAttempts,
            unlimitedAttempts: unlimited,
            remainingAttempts: unlimited ? 0 : Math.max(0, attemptPolicy.maxAttempts - attemptsUsed),
            canStart: readiness?.status === "ready" && active === null && canStartAttempt(attemptPolicy, attemptsUsed),
            activeSession: active
              ? { sessionId: active.sessionId, startedAt: active.startedAt, assessmentId: active.assessmentId }
              : null,
            finalScore: finalScore.finalScore,
            aggregation,
          };
        }),
      );
      return {
        assessmentId: row.assessmentId,
        name: snapshot.name,
        description: snapshot.description,
        versionId: row.versionId,
        version: row.version,
        publishedAt: snapshot.publishedAt,
        weights: snapshot.weights,
        attemptPolicy,
        reportGranularity: snapshot.reportGranularity,
        functionNames: [
          ...new Set([
            ...(snapshot.functions ?? []).map((functionRecord) => functionRecord.name),
            ...(snapshot.examinees ?? []).map((examinee) => examinee.functionName),
          ]),
        ],
        questions,
      };
    }),
  );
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
 * The Attempt count, Final Score and policy all come from the published version
 * (#334), not the live Question or the draft.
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

  const readiness = checkReadiness(question, await getLatestValidation(organizationId, question.id));
  const facts = await listAttemptScoreFacts(organizationId, employeeId, question.id, assessmentId);
  const attemptPolicy = version.snapshot.attemptPolicy;
  const aggregation = facts.at(-1)?.attemptAggregation ?? attemptPolicy.attemptAggregation;
  const finalScore = resolveFinalScore(facts, aggregation);
  const unlimited = attemptPolicy.unlimitedAttempts === true;
  const active = (await listActiveEmployeeSessions(organizationId, employeeId)).find(
    (session) => session.questionId === question.id,
  );
  return {
    assessment,
    version,
    weights: version.snapshot.weights,
    attemptPolicy,
    question,
    readiness,
    attemptsUsed: finalScore.attemptCount,
    maxAttempts: attemptPolicy.maxAttempts,
    unlimitedAttempts: unlimited,
    remainingAttempts: unlimited ? 0 : Math.max(0, attemptPolicy.maxAttempts - finalScore.attemptCount),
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
