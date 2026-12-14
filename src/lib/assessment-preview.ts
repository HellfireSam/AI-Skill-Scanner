/**
 * The admin **Assessment preview** model (#346; settled decision 22, spec §8).
 *
 * Pure and database-free: the server loader in `assessment-preview-server.ts`
 * reads the Assessment, its version/draft Questions and the Preview Sessions;
 * this module owns the one preview gate rule, the synthetic in-memory Attempt
 * input built from Preview Sessions, and the preview route hrefs.
 *
 * Preview Runs never create an Attempt, a stored report, a monitoring count, a
 * peer or a percentile. The synthetic Attempt below is only the shape
 * `computeEmployeeAssessmentReport` consumes; it is never written anywhere.
 */

import { computeAttemptResult } from "./assessment-attempts";
import {
  ASSESSMENT_RESULT_RULE,
  type AssessmentAttemptQuestionResult,
  type AssessmentAttemptRecord,
  type AssessmentAttemptResultInput,
  type AssessmentAttemptSessionFact,
  type AssessmentQuestionSummary,
  type AssessmentRecord,
  type AssessmentVersionSnapshot,
  type QuestionType,
} from "./types";

// ---------------------------------------------------------------------------
// Route hrefs
// ---------------------------------------------------------------------------

/** The Assessment preview route (Question 1 unless a Question is named). */
export function assessmentPreviewHref(assessmentId: number, questionKey?: string | null): string {
  const base = `/admin/assessments/${assessmentId}/preview`;
  return questionKey ? `${base}?question=${encodeURIComponent(questionKey)}` : base;
}

/** The preview report surface, on the same pinned preview route. */
export function assessmentPreviewReportHref(assessmentId: number): string {
  return `/admin/assessments/${assessmentId}/preview?view=report`;
}

/** The builder the preview started from. */
export function assessmentPreviewBuilderHref(assessmentId: number): string {
  return `/admin/assessments/${assessmentId}`;
}

/** "30 min" for the frozen Assessment time limit (display only). */
export function previewTimeLimitLabel(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe % 60 === 0) return `${safe / 60} min`;
  return `${Math.floor(safe / 60)} min ${safe % 60} s`;
}

// ---------------------------------------------------------------------------
// The one preview gate (material-valid, not Ready)
// ---------------------------------------------------------------------------

export interface AssessmentPreviewQuestionState {
  questionId: number;
  questionKey: string;
  title: string;
  type: QuestionType;
  sortOrder: number;
  /** `previewMaterialValid(question)` — Ready never gates an admin preview. */
  materialValid: boolean;
  materialReason: string;
}

export interface AssessmentPreviewBlocker {
  questionId: number;
  questionKey: string;
  title: string;
  reason: string;
}

export interface AssessmentPreviewGate {
  ok: boolean;
  /** The first blocker's reason, word for word; empty when the gate is open. */
  reason: string;
  source: "published" | "draft";
  versionId: number | null;
  versionNumber: number | null;
  questions: AssessmentPreviewQuestionState[];
  blockers: AssessmentPreviewBlocker[];
}

export const PREVIEW_NO_QUESTIONS_REASON =
  "Add at least one Question before previewing this Assessment.";
export const PREVIEW_MISSING_QUESTION_REASON = "This Question no longer exists.";

/**
 * The Assessment preview opens when every included Question is material-valid
 * (the same `previewMaterialValid` rule the Question log, Session register and
 * Examinee preview page use). Ready gates employees only. A Draft previews
 * before publish; a published Assessment walks the latest published version.
 */
export function evaluateAssessmentPreviewGate(args: {
  source: "published" | "draft";
  versionId: number | null;
  versionNumber: number | null;
  questions: readonly AssessmentPreviewQuestionState[];
}): AssessmentPreviewGate {
  const blockers: AssessmentPreviewBlocker[] = [];
  for (const question of args.questions) {
    if (!question.materialValid) {
      blockers.push({
        questionId: question.questionId,
        questionKey: question.questionKey,
        title: question.title,
        reason: question.materialReason,
      });
    }
  }
  if (args.questions.length === 0) {
    return {
      ok: false,
      reason: PREVIEW_NO_QUESTIONS_REASON,
      source: args.source,
      versionId: args.versionId,
      versionNumber: args.versionNumber,
      questions: [],
      blockers: [],
    };
  }
  return {
    ok: blockers.length === 0,
    reason: blockers[0]?.reason ?? "",
    source: args.source,
    versionId: args.versionId,
    versionNumber: args.versionNumber,
    questions: [...args.questions],
    blockers,
  };
}

/** The snapshot a never-published Draft previews (what publishing would freeze). */
export function draftPreviewSnapshot(assessment: AssessmentRecord): AssessmentVersionSnapshot {
  const hasWeighted = assessment.questions.some((question) => question.type !== "multiple_choice");
  return {
    name: assessment.name,
    description: assessment.description,
    weights: hasWeighted ? assessment.weights : null,
    attemptPolicy: assessment.attemptPolicy,
    timeLimitSeconds: assessment.timeLimitSeconds,
    dueDate: assessment.dueDate,
    resultRule: ASSESSMENT_RESULT_RULE,
    reportGranularity: assessment.reportGranularity,
    questions: assessment.questions,
    functions: [],
    examinees: [],
    publishedAt: assessment.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// Preview Sessions → the in-memory Assessment report input
// ---------------------------------------------------------------------------

/**
 * The stored Preview Session facts the preview report reads. Preview Sessions
 * are `origin = 'preview'` rows with no `attempts` row: their result is the
 * Session's own `resultJson` and judge state.
 */
export interface PreviewSessionRecord {
  id: number;
  questionId: number;
  status: "active" | "finished" | "expired" | "abandoned";
  startedAt: string;
  endedAt: string | null;
  judgeStatus: "pending" | "completed" | "failed" | null;
  judgeError: string | null;
  resultJson: string | null;
}

interface ParsedPreviewResult {
  weightedTotal?: unknown;
  evaluatedAt?: unknown;
  dimensions?: { dimension?: string; score?: unknown }[];
}

function parsePreviewResult(resultJson: string | null): ParsedPreviewResult | null {
  if (!resultJson) return null;
  try {
    const parsed: unknown = JSON.parse(resultJson);
    if (typeof parsed !== "object" || parsed === null) return null;
    return parsed as ParsedPreviewResult;
  } catch {
    return null;
  }
}

function previewDimensionScore(
  parsed: ParsedPreviewResult,
  dimension: "output" | "prompt" | "token_efficiency",
): number | null {
  const entry = parsed.dimensions?.find((candidate) => candidate.dimension === dimension);
  return typeof entry?.score === "number" && Number.isFinite(entry.score) ? entry.score : null;
}

/** The latest Preview Session for each Question (highest id). */
export function latestPreviewSessionsByQuestion(
  sessions: readonly PreviewSessionRecord[],
): Map<number, PreviewSessionRecord> {
  const latest = new Map<number, PreviewSessionRecord>();
  for (const session of sessions) {
    const existing = latest.get(session.questionId);
    if (!existing || session.id > existing.id) latest.set(session.questionId, session);
  }
  return latest;
}

function previewSessionFact(session: PreviewSessionRecord): AssessmentAttemptSessionFact {
  const parsed = parsePreviewResult(session.resultJson);
  const weightedTotal =
    parsed && typeof parsed.weightedTotal === "number" && Number.isFinite(parsed.weightedTotal)
      ? parsed.weightedTotal
      : null;
  let outcome: AssessmentAttemptSessionFact["outcome"] = null;
  if (weightedTotal !== null) {
    outcome = {
      id: session.id,
      status: "scored",
      weightedTotal,
      outputScore: parsed ? previewDimensionScore(parsed, "output") : null,
      promptScore: parsed ? previewDimensionScore(parsed, "prompt") : null,
      tokenScore: parsed ? previewDimensionScore(parsed, "token_efficiency") : null,
      resultJson: session.resultJson,
      scoredAt:
        parsed && typeof parsed.evaluatedAt === "string" ? parsed.evaluatedAt : session.endedAt,
      error: null,
    };
  } else if (session.judgeStatus === "pending") {
    outcome = {
      id: session.id,
      status: "scoring",
      weightedTotal: null,
      outputScore: null,
      promptScore: null,
      tokenScore: null,
      resultJson: null,
      scoredAt: null,
      error: null,
    };
  } else if (session.judgeStatus === "failed") {
    outcome = {
      id: session.id,
      status: "failed",
      weightedTotal: null,
      outputScore: null,
      promptScore: null,
      tokenScore: null,
      resultJson: null,
      scoredAt: null,
      error: session.judgeError,
    };
  } else if (
    session.resultJson !== null ||
    session.status === "finished" ||
    session.status === "expired"
  ) {
    // A terminal Preview Session with no scored total is `unscored` (the 0-rule
    // counts it 0 in the report; the Session keeps its own state).
    outcome = {
      id: session.id,
      status: "unscored",
      weightedTotal: null,
      outputScore: null,
      promptScore: null,
      tokenScore: null,
      resultJson: session.resultJson,
      scoredAt: null,
      error: null,
    };
  }
  return {
    sessionId: session.id,
    questionId: session.questionId,
    status: session.status,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    judgeStatus: session.judgeStatus,
    judgeError: session.judgeError,
    outcome,
  };
}

function isTerminalPreviewSession(session: PreviewSessionRecord): boolean {
  return session.status === "finished" || session.status === "expired";
}

/** The first Question in delivery order without a terminal Preview Session. */
export function firstUnfinishedPreviewQuestionKey(
  snapshot: Pick<AssessmentVersionSnapshot, "questions">,
  sessions: readonly PreviewSessionRecord[],
): string | null {
  const latest = latestPreviewSessionsByQuestion(sessions);
  for (const question of snapshot.questions) {
    const session = latest.get(question.questionId);
    if (!session || !isTerminalPreviewSession(session)) return question.key;
  }
  return null;
}

export interface BuiltPreviewReportInput {
  input: AssessmentAttemptResultInput;
  /** True while a Question has no terminal Preview Session (no figures shown). */
  incomplete: boolean;
  nextQuestionKey: string | null;
}

/**
 * Builds the in-memory `AssessmentAttemptResultInput` from the version's
 * Questions and their latest Preview Sessions. Same equal-question@1 aggregation
 * as an Attempt; the cohort is empty (Preview Runs never enter peers, percentiles
 * or any Assessment monitoring count) and the synthetic Attempt is never stored.
 */
export function buildPreviewReportInput(args: {
  organizationId: number;
  assessmentId: number;
  version: { id: number; version: number } | null;
  snapshot: AssessmentVersionSnapshot;
  sessions: readonly PreviewSessionRecord[];
  now?: string;
}): BuiltPreviewReportInput {
  const now = args.now ?? new Date().toISOString();
  const latest = latestPreviewSessionsByQuestion(args.sessions);
  const questions = args.snapshot.questions;
  const factsByQuestion = new Map<number, AssessmentAttemptSessionFact>();
  for (const question of questions) {
    const session = latest.get(question.questionId);
    if (session) factsByQuestion.set(question.questionId, previewSessionFact(session));
  }
  const facts = questions.flatMap((question) => {
    const fact = factsByQuestion.get(question.questionId);
    return fact ? [fact] : [];
  });
  const computation = computeAttemptResult(questions, facts);
  const incomplete = questions.some((question) => {
    const session = latest.get(question.questionId);
    return !session || !isTerminalPreviewSession(session);
  });
  const resultState: AssessmentAttemptResultInput["resultState"] = incomplete
    ? "in_progress"
    : computation.resultState;
  const resultQuestions: AssessmentAttemptQuestionResult[] = questions.map((question) => ({
    questionId: question.questionId,
    questionKey: question.key,
    title: question.title,
    type: question.type,
    sortOrder: question.sortOrder,
    session: factsByQuestion.get(question.questionId) ?? null,
    countedAsZero: computation.countedAsZeroQuestionIds.includes(question.questionId),
    value: computation.values.get(question.questionId) ?? null,
  }));

  const startedTimes = [...latest.values()]
    .map((session) => Date.parse(session.startedAt))
    .filter((value) => Number.isFinite(value));
  const endedTimes = [...latest.values()]
    .filter(isTerminalPreviewSession)
    .map((session) => session.endedAt)
    .filter((value): value is string => typeof value === "string" && Number.isFinite(Date.parse(value)))
    .map((value) => Date.parse(value));
  const startedAt =
    startedTimes.length > 0 ? new Date(Math.min(...startedTimes)).toISOString() : now;
  const submittedAt =
    !incomplete && endedTimes.length > 0
      ? new Date(Math.max(...endedTimes)).toISOString()
      : incomplete
        ? null
        : now;

  // The synthetic in-memory Attempt: never written, never in a cohort or an
  // Attempt count. Its negative ids keep it disjoint from every stored row.
  const attempt: AssessmentAttemptRecord = {
    id: -(args.assessmentId + 1),
    organizationId: args.organizationId,
    assessmentId: args.assessmentId,
    assessmentVersionId: args.version?.id ?? 0,
    employeeId: -1,
    attemptNumber: 1,
    status: incomplete ? "in_progress" : "submitted",
    startedAt,
    deadlineAt: new Date(
      Date.parse(startedAt) + Math.max(0, args.snapshot.timeLimitSeconds) * 1000,
    ).toISOString(),
    submittedAt,
    submissionReason: incomplete ? null : "employee",
    attemptPolicy: args.snapshot.attemptPolicy,
    createdAt: startedAt,
  };

  const composition = {
    total: questions.length,
    multipleChoice: questions.filter((question) => question.type === "multiple_choice").length,
    singlePrompt: questions.filter((question) => question.type === "open_ended").length,
    conversation: questions.filter((question) => question.type === "conversation").length,
  };

  const input: AssessmentAttemptResultInput = {
    assessmentId: args.assessmentId,
    assessmentName: args.snapshot.name,
    description: args.snapshot.description,
    attempt,
    version: {
      id: args.version?.id ?? 0,
      version: args.version?.version ?? 0,
      snapshot: args.snapshot,
    },
    questions: resultQuestions,
    sessions: facts,
    composition,
    resultState,
    score: resultState === "completed" ? computation.score : null,
    zeroFlag: computation.zeroFlag,
    countedAsZeroQuestionIds: computation.countedAsZeroQuestionIds,
    completedAt: resultState === "in_progress" ? null : submittedAt,
    finalScore: null,
    finalScoreContext: {
      aggregation: args.snapshot.attemptPolicy.attemptAggregation,
      attemptsUsed: 0,
      scoredAttempts: 0,
      sourceAttemptId: null,
      sourceAttemptNumber: null,
    },
    finalScoreReportHref: null,
    cohort: [],
    attemptScores: [],
    reportHref: assessmentPreviewReportHref(args.assessmentId),
    viewAttemptsHref: "/admin/assessments",
    courseLibraryHref: "/employee/course-library",
  };

  return {
    input,
    incomplete,
    nextQuestionKey: firstUnfinishedPreviewQuestionKey(args.snapshot, args.sessions),
  };
}

/** Re-exported so callers/tests can type a preview question summary. */
export type { AssessmentQuestionSummary };
