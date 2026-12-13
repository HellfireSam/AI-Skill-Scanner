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

import {
  getAssessment,
  getAssessmentVersion,
  getLatestAssessmentVersion,
} from "./assessment-repository";
import { SessionEngineError } from "./engine/types";
import type { AssessmentRecord, AssessmentVersionRecord, AttemptPolicy, DimensionWeights, QuestionRecord } from "./types";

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
