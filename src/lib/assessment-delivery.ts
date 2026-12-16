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
import { getAssessment, getAssessmentVersion } from "./assessment-repository";
import type { AttemptScoring, SessionFinaliser } from "./assessment-attempt-clock";
import { resolveAssessmentAttemptForSession } from "./assessment-attempts";
import { normaliseAssessmentVersionSnapshot } from "./assessment-rules";
import { getDb } from "./db/client";
import { assessments, assessmentVersions } from "./db/schema";
import type { EngineOptions } from "./engine/ports";
import { SessionEngineError } from "./engine/types";
import type {
  AssessmentRecord,
  AssessmentVersionRecord,
  AttemptPolicy,
  DimensionWeights,
  QuestionRecord,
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
  finalizeSession: SessionFinaliser;
  scorePendingSessions: AttemptScoring;
  engineOptions?: EngineOptions;
}): Promise<AssessmentSessionStart> {
  const resolved = await resolveAssessmentAttemptForSession({
    organizationId: args.organizationId,
    assessmentId: args.assessmentId,
    employeeId: args.employeeId,
    questionId: args.question.id,
    attemptNumber: args.attemptNumber ?? null,
    now: args.now,
    finalizeSession: args.finalizeSession,
    scorePendingSessions: args.scorePendingSessions,
    engineOptions: args.engineOptions,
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
    // Delivery audiences are the selected named Examinees (#393): a Question's
    // reader-facing Function is derived from those Examinees' own Functions,
    // never from a retired Assessment-level Function membership.
    const functionNames = [
      ...new Set((snapshot.examinees ?? []).map((examinee) => examinee.functionName)),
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
  const functions = [...new Set((context.version.snapshot.examinees ?? []).map((entry) => entry.functionName))];
  if (functions.length > 0) return functions.join(" · ");
  return "Unassigned";
}
