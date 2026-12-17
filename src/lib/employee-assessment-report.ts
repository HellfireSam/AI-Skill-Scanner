/**
 * The employee **Assessment report** computation (#344; settled decisions 7–15,
 * 21–22, spec §4).
 *
 * Pure: it takes the canonical `AssessmentAttemptResultInput` assembled by
 * `buildAssessmentAttemptResultInput` (or, for the admin preview report in #346,
 * an in-memory equivalent with no stored Attempt) and derives the report model
 * the surfaces render. Nothing is read from Postgres and nothing is written.
 *
 * The Attempt's arithmetic is not re-derived here: `assessment-attempt-result.ts`
 * owns the equal-question@1 score, per-question contribution and 0-rule flags,
 * the macro/mixed composition and the dimension scores/weights, and both stored
 * and preview inputs carry that one `result` model. This module renders it and
 * adds report presentation only:
 *
 * - **Main result = this Attempt's own result.** The report renders
 *   `input.result.score` and the canonical `input.result.questions`; it performs
 *   no scoring or 0-rule arithmetic of its own.
 * - **Dimensions.** The report renders `input.result.dimensions` (labels,
 *   scores and whole-percent weights as computed once); it adds only the
 *   per-dimension peer average taken over the cohort's canonical dimension
 *   scores.
 * - **0-rule.** The canonical result supplies `zeroFlag`, the zero-question
 *   counts and the counted-as-zero ids; the report turns them into the aggregate
 *   note and never names a Question. A genuinely scored zero (e.g. every
 *   answer-key option wrong) still flags `zeroFlag` but is not described as
 *   "could not be scored".
 * - **Learner label.** The four T-005 bands (Foundational, Emerging, Practicing,
 *   Fluent; `learner-labels.ts`) from this Attempt's score, shown on every
 *   completed Attempt, including answer-key-only and Ordering Attempts. No
 *   rolling profile; a label can move down.
 * - **Strengths/gaps.** Derived per **Rubric Field** from the stored field
 *   outcomes (`EvaluationResult.fieldResults` / `promptFieldResults`): every
 *   elicited field short of full marks (the same full-marks rule the assessor
 *   uses) appears under What to work on; What you did well contains only fields
 *   met in full. There is no stored per-Question wording on these cards (#406):
 *   every point renders one sentence of code-owned general prompting advice
 *   from `prompting-advice.ts` (explicit bank-field entry, then Behaviour
 *   fallback, then a safe general fallback). Repeated occurrences of one field
 *   across Questions and different fields that resolve to the same advice group
 *   into one item; the cards never name a Rubric Field, key or Question, never
 *   show a per-question overview or prompting-tip line, and never show met /
 *   not-met status. The six-behaviour taxonomy is only the course
 *   classification layer, resolved from the explicit field mapping or an authored
 *   Behaviour tag; the model keeps every contributing field's behaviour for Next
 *   steps. Token Efficiency keeps its dimension-level point and threshold with
 *   its own one-sentence advice pair. Each bullet is one sentence with no
 *   em-dash. The report body renders at most three points per coaching card
 *   (`FEEDBACK_POINT_LIMIT`), best strengths and worst gaps first; the model
 *   keeps every advice point and every recorded gap's behaviour for Next steps
 *   and coverage. An answer-key-only or field-outcome-free Attempt yields no
 *   invented copy.
 * - **Coverage.** The model exposes the feedback coverage facts (scored,
 *   unscored, failed and unanswered Questions; fields with outcomes, without
 *   outcomes, not elicited, with/without commentary and unclassified) and turns
 *   them into honest notes and empty states, so a clean card is never claimed when
 *   coverage is incomplete. Missing stored commentary is no longer a coverage
 *   caveat: the advice is code-owned and is derived from the scored field
 *   outcomes alone, so seeded and historical Attempts with no commentary still
 *   receive advice.
 * - **Zero-weight dimensions.** Any dimension whose weight is 0 is removed from
 *   the report entirely: no Result breakdown row, no related feedback point
 *   (its field/token contributions are filtered out) and no related course. An
 *   answer-key-only Attempt still has no dimension rows and uses the foundation
 *   Next steps (no answer-key concept course).
 * - **Next steps.** Up to three approved catalogue courses
 *   (`course-catalogue.ts`, never duplicated here) chosen from the gap fields'
 *   mapped behaviours (then an MCQ gap) and linked to their Course Library row
 *   anchors, with the category and length shown beside each title. An
 *   answer-key-only Attempt (Multiple choice and/or Ordering) instead lists the
 *   three Foundational AI Skills courses; the mixed-Answer-key concept course
 *   remains available only to mixed Attempts.
 * - **Assessment comparison.** Peer average and percentile from ≥1 other
 *   employee's completed submitted Attempts at the same Assessment and pinned
 *   version (self excluded, same 0-rule, Preview Runs never enter); the honest
 *   no-peers-yet state when none exist. The percentile is defined as the share of
 *   peer Attempts scoring **strictly lower** than this Attempt's score, rounded to
 *   the nearest whole percent (ties are not "higher than"); aggregate only, no
 *   individual peer data or small-cell output.
 * - **States.** `scoring` (a judge is still pending — no figures, refresh),
 *   `completed`, `incomplete` (an in-progress Attempt — no fabricated completed
 *   figures, offers Continue back to the Attempt entry route). Completion date
 *   comes from the stored submission time.
 * - **Context line.** Attempt N of M, the aggregation, and the **Final Score**
 *   always labelled with its Attempt context (`(from Attempt N)` when the Final
 *   Score came from a different Attempt than the one being viewed).
 * - **Actions.** Back to home, Return to Assessments, View Attempts; the
 *   in-progress state adds Continue assessment. There is **no Retake** here —
 *   Retake lives only on the Assessments list.
 */

import {
  CLASSIFICATION_TAXONOMY,
  courseLibraryHref,
  coursesForBehaviour,
  coursesInCategory,
  defaultAssessmentType,
  answerKeyCourse,
  resolveFieldBehaviour,
  type ClassificationTaxonomy,
  type CourseCatalogueEntry,
  type CourseCategory,
  type FeedbackBehaviour,
} from "./classification-taxonomy";
import { formatScore } from "./format";
import {
  promptingAdviceForField,
  TOKEN_EFFICIENCY_PROMPTING_ADVICE,
  type PromptingAdvice,
} from "./prompting-advice";
import {
  LEARNER_LABEL_BANDS,
  learnerLabelForScore,
  type LearnerLabelBand,
  type LearnerLabelName,
} from "./learner-labels";
import {
  isAnswerKeyQuestionType,
  type AssessmentAttemptMakeup,
  type AssessmentAttemptQuestionResult,
  type AssessmentAttemptResultComposition,
  type AssessmentAttemptResultDimension,
  type AssessmentAttemptResultInput,
  type AssessmentAttemptSessionFact,
  type AssessmentFinalScoreContext,
  type AttemptAggregation,
  type EvaluationResult,
  type FieldResult,
} from "./types";

// ---------------------------------------------------------------------------
// Learner labels (the four T-005 bands; one source in `learner-labels.ts`)
// ---------------------------------------------------------------------------

export {
  LEARNER_LABEL_BANDS,
  learnerLabelForScore,
  type LearnerLabelBand,
  type LearnerLabelName,
};

export interface AssessmentReportLearnerLabel {
  name: LearnerLabelName;
  /** The human "3 of 4" chip. */
  level: string;
  /** 1-based position on the four-band scale. */
  levelNumber: number;
  /** Points still needed for the next band (one decimal), null at Fluent. */
  pointsToNext: number | null;
  nextLabel: LearnerLabelName | null;
  /** "to reach Fluent", or null at Fluent. */
  nextLabelText: string | null;
}

function learnerLabelFor(score: number): AssessmentReportLearnerLabel {
  const band = learnerLabelForScore(score);
  const index = LEARNER_LABEL_BANDS.findIndex((entry) => entry.name === band.name);
  const next = LEARNER_LABEL_BANDS[index + 1] ?? null;
  if (!next) {
    return {
      name: band.name,
      level: `${index + 1} of ${LEARNER_LABEL_BANDS.length}`,
      levelNumber: index + 1,
      pointsToNext: null,
      nextLabel: null,
      nextLabelText: null,
    };
  }
  const points = Math.max(0, roundOneDecimal(next.minScore - Math.max(0, Math.min(100, score))));
  return {
    name: band.name,
    level: `${index + 1} of ${LEARNER_LABEL_BANDS.length}`,
    levelNumber: index + 1,
    pointsToNext: points,
    nextLabel: next.name,
    nextLabelText: `to reach ${next.name}`,
  };
}

// ---------------------------------------------------------------------------
// Report model types
// ---------------------------------------------------------------------------

export type AssessmentReportState = "completed" | "scoring" | "incomplete";
export type AssessmentReportMakeup = AssessmentAttemptMakeup;
export type AssessmentReportComposition = AssessmentAttemptResultComposition;

export interface AssessmentReportDimension {
  key: "multiple_choice" | "ordering" | "output" | "prompt" | "token_efficiency";
  label: string;
  /** Equal-weight mean of the Questions in this dimension, one decimal (0–100). */
  score: number;
  /** Share of the whole result as a whole percent. */
  weight: number;
  /**
   * Peer average for this dimension (one decimal), shown beside the bar once
   * the cohort has at least one peer Attempt; null otherwise (#392).
   */
  peerAverage: number | null;
}

/** One Attempt in the report's Attempts selector. */
export interface AssessmentReportAttemptLink {
  attemptNumber: number;
  attemptId: number;
  /** This Attempt's own score while completed, else null. */
  score: number | null;
  /** ISO submission timestamp, or null while pending. */
  completedAt: string | null;
  reportHref: string;
  /** True when this Attempt is the Final Score source under the aggregation. */
  isFinalSource: boolean;
  /** "Highest score" etc. on the Final Score source; null otherwise. */
  flag: string | null;
}

export interface AssessmentReportFeedbackPoint {
  /** The one-sentence general prompting advice this coaching item renders. */
  text: string;
  /** True when the point is a strength (every scored occurrence met in full). */
  met: boolean;
  /** The first contributing behaviour; internal/not rendered, null when Unclassified. */
  behaviour: FeedbackBehaviour | null;
  /**
   * Every contributing field's mapped behaviour, in gap order; internal, never
   * rendered. Next steps reads this list so two fields that share one advice
   * never lose a behaviour.
   */
  behaviours: FeedbackBehaviour[];
  /** Contributing Rubric Field keys (or `token_efficiency`); internal, never rendered. */
  keys: string[];
  /** 1-based Question positions represented by this point, in Attempt order. */
  questionNumbers: number[];
  /** Scored occurrences contributing to this advice; 1 for Token Efficiency. */
  occurrences: number;
  /** Scored occurrences short of full marks; 0 for a strength. */
  missed: number;
}

/**
 * The feedback coverage facts the report exposes for honest notes, tests and
 * the admin preview. Employee-facing copy uses only counts and positions.
 */
export interface AssessmentReportCoverage {
  questionsTotal: number;
  questionsScored: number;
  questionsCountedAsZero: number;
  questionsUnanswered: number;
  questionsFailed: number;
  questionsUnscored: number;
  questionsPendingScoring: number;
  /** Scored weighted Questions with no stored Rubric Field entries. */
  questionsWithoutFieldOutcomes: number;
  /**
   * The field-outcome counters below are counted **per scored field result**
   * (a field judged in N Questions counts N times), not by distinct field key.
   * They are internal diagnostics; employee copy uses plain feedback language
   * and never names a Rubric Field.
   */
  /** Elicited field results with a numeric stored outcome. */
  fieldsWithOutcomes: number;
  /** Field results with no numeric outcome (a null score or a missing judgement). */
  fieldsWithoutOutcomes: number;
  /** Field results the task gave no occasion to judge. */
  fieldsNotElicited: number;
  /** Field results with a stored employee-facing overview. */
  fieldsWithCommentary: number;
  /** Field results with no stored overview; advice is code-owned so this is diagnostics only. */
  fieldsWithoutCommentary: number;
  /** Field results with no behaviour/course classification (Unclassified). */
  fieldsUnclassified: number;
  /**
   * True when every Question was scored and every scored Rubric Field result has
   * an outcome and an occasion: no missing, unanswered, failed, unoccasioned or
   * unjudged result. Missing commentary alone does not make coverage incomplete.
   */
  complete: boolean;
}

export interface AssessmentReportCourse {
  slug: string;
  name: string;
  /** The learning category shown beside the length in Next steps. */
  category: CourseCategory;
  lengthMinutes: number;
  behaviour: string;
  /** The Course Library row anchor: `/employee/course-library#<slug>`. */
  href: string;
}

export interface AssessmentReportComparison {
  /** Peer Attempts in the cohort (always ≥0). UI only prints it when available. */
  peerCount: number;
  /** Mean of peer Attempt scores, one decimal; null with no peer Attempts (#392). */
  average: number | null;
  averageAvailable: boolean;
  /** Share of peer Attempts scoring strictly lower, whole percent; null with no peers (#392). */
  percentile: number | null;
  percentileAvailable: boolean;
  percentileSentence: string | null;
  /** The honest no-peers-yet state, or null once a peer Attempt exists. */
  fallback: string | null;
}

export interface AssessmentReportNotes {
  /** Aggregate counted-as-zero note (never per-Question). */
  zero: string | null;
  /** "Feedback is based on the N Questions that were scored." when some counted 0. */
  feedback: string | null;
  /** Honest note when some outcomes, fields or Questions are not covered by the feedback. */
  feedbackCoverage: string | null;
  /** Honest empty-feedback copy for a weighted or mixed Attempt with no scored field outcomes; the answer-key-only report omits it. */
  feedbackEmpty: string | null;
  /** Honest copy when feedback was computed but no strength was recorded. */
  strengthsEmpty: string | null;
  /** Honest copy when feedback was computed but no gap was recorded. */
  gapsEmpty: string | null;
  /** Next steps fallback title: "No recommended next steps for this Attempt." */
  coursesEmpty: string | null;
  /** The explanatory note under the Next steps fallback title. */
  coursesEmptyNote: string | null;
}

export interface AssessmentReportActions {
  backToHomeHref: string;
  returnToAssessmentsHref: string;
  viewAttemptsHref: string;
  continueAssessmentHref: string;
}

export interface AssessmentReportModel {
  assessmentId: number;
  assessmentName: string;
  description: string;
  attemptNumber: number;
  /** M in "Attempt N of M": the pinned Attempt Policy's allowance (finite history when Unlimited). */
  attemptTotal: number;
  attemptLabel: string;
  attemptPolicy: AssessmentAttemptResultInput["attempt"]["attemptPolicy"];
  aggregation: AttemptAggregation;
  aggregationLabel: string;
  state: AssessmentReportState;
  makeup: AssessmentReportMakeup;
  composition: AssessmentReportComposition;
  questionsTotal: number;
  questionsFinished: number;
  questionsScored: number;
  completedAt: string | null;
  completionLabel: string;
  /** "{Assessment name} · Attempt N of M · Completed 14 December 2026" (or pending/in progress). */
  identityLine: string;
  /** "Attempt 1 of 2 · highest counts · Final Score 78 (from Attempt 2)". */
  contextLine: string;
  finalScore: number | null;
  finalScoreContext: AssessmentFinalScoreContext;
  /** This Attempt's own result; null unless the result is `completed`. */
  attemptScore: number | null;
  zeroFlag: boolean;
  zeroQuestionCount: number;
  learnerLabel: AssessmentReportLearnerLabel | null;
  labelAvailable: boolean;
  dimensions: AssessmentReportDimension[];
  /** Submitted Attempts, oldest first, for the report's Attempts selector. */
  attempts: AssessmentReportAttemptLink[];
  /** "Multiple choice 33% · Deliverable 30% · …", null for answer-key-only / pending states. */
  weightingLine: string | null;
  strengths: AssessmentReportFeedbackPoint[];
  gaps: AssessmentReportFeedbackPoint[];
  courses: AssessmentReportCourse[];
  comparison: AssessmentReportComparison | null;
  /** Live feedback coverage facts; zeroed counts outside the completed state. */
  coverage: AssessmentReportCoverage;
  notes: AssessmentReportNotes;
  actions: AssessmentReportActions;
  reportHref: string;
  courseLibraryHref: string;
}

/**
 * The part of a feedback point the employee's report renders: only the
 * one-sentence general prompting advice. The behaviour classification, field
 * keys, counts and coverage diagnostics stay in the full model for tests and
 * the admin preview; they are stripped before the report is handed to the
 * employee page's client component.
 */
export type AssessmentReportFeedbackPointView = Pick<AssessmentReportFeedbackPoint, "text">;

/** A Next steps course in the employee payload: no internal behaviour tag. */
export type AssessmentReportCourseView = Omit<AssessmentReportCourse, "behaviour">;

/** The employee client payload: the rendered report without internal diagnostics. */
export type AssessmentReportViewModel = Omit<
  AssessmentReportModel,
  "coverage" | "strengths" | "gaps" | "courses"
> & {
  strengths: AssessmentReportFeedbackPointView[];
  gaps: AssessmentReportFeedbackPointView[];
  courses: AssessmentReportCourseView[];
};

/**
 * Projects the full report onto the employee-visible client model. Keeps the
 * rendered feedback wording only; no field keys, behaviour tags, counts or
 * coverage diagnostics cross into the employee page's serialized props.
 */
export function employeeAssessmentReportView(report: AssessmentReportModel): AssessmentReportViewModel {
  const { coverage: _coverage, strengths, gaps, courses, ...rest } = report;
  const pointView = (point: AssessmentReportFeedbackPoint): AssessmentReportFeedbackPointView => ({
    text: point.text,
  });
  const courseView = ({ behaviour: _behaviour, ...course }: AssessmentReportCourse): AssessmentReportCourseView =>
    course;
  return {
    ...rest,
    strengths: strengths.map(pointView),
    gaps: gaps.map(pointView),
    courses: courses.map(courseView),
  };
}

// ---------------------------------------------------------------------------
// Pending-panel copy (shared with the admin preview report)
// ---------------------------------------------------------------------------

export interface PendingPanelCopy {
  pill: string;
  title: string;
  copy: string;
  rowLabel: string;
  doneLabel: string;
  waitLabel: string;
  ringSuffix: string;
  help: string;
}

/** "Scoring in progress": the Attempt is submitted, a judge is still pending. */
export const SCORING_COPY: PendingPanelCopy = {
  pill: "Scoring in progress",
  title: "Your Assessment report is nearly ready",
  copy: "One or more Questions are still being scored. Your overall result, learner label, feedback and courses appear here when they land, usually within 20–60 seconds. This Attempt is already submitted; its Final Score is pending.",
  rowLabel: "Questions scored",
  doneLabel: "Scored",
  waitLabel: "Still scoring",
  ringSuffix: "scored",
  help: "You can leave this page; the result will be waiting when you come back.",
};

/** "Assessment not finished": the Attempt is still in progress. */
export const INCOMPLETE_COPY: PendingPanelCopy = {
  pill: "Assessment not finished",
  title: "This result isn't ready yet",
  copy: "Finish every Question in this Assessment to see your overall result, learner label and feedback. Your finished Questions are saved.",
  rowLabel: "Questions finished",
  doneLabel: "Finished",
  waitLabel: "Not finished",
  ringSuffix: "finished",
  help: "Your finished Questions are saved. Continue this Assessment at the next unfinished Question.",
};

/** Answer-key-only: the honest "no judging step" panel, never a fake wait (#404). */
export const ANSWER_KEY_NOT_APPLICABLE_COPY = {
  helper: "Not applicable to an answer-key Assessment",
  title: "Answer-key Questions have no judging step",
  copy: "Multiple choice and Ordering Questions are scored against their answer keys at finish. There is no judge, so an Assessment of answer-key Questions only never waits in Scoring and a Question cannot be counted as unscorable. If submitting errors, no Attempt is recorded at all.",
  help: "There is nothing to wait for on this Assessment; the answer-key result is final.",
};

// ---------------------------------------------------------------------------
// Comparison and behaviour thresholds (documented and tested)
// ---------------------------------------------------------------------------

/**
 * Each coaching card ("What you did well" / "What to work on") renders at most
 * this many points: the best strengths and the worst gaps the model ordered.
 * The model keeps every point for Next steps and feedback coverage.
 */
export const FEEDBACK_POINT_LIMIT = 3;

/** Show the peer average once at least this many peer Attempts exist (#392: ≥1). */
export const COMPARISON_AVERAGE_MIN_ATTEMPTS = 1;
/** Show the percentile once at least this many peer Attempts exist (#392: ≥1). */
export const COMPARISON_PERCENTILE_MIN_ATTEMPTS = 1;

/**
 * Token Efficiency is a Scoring Dimension, not a Rubric Field: it keeps the
 * existing dimension-level strength threshold (a mean at or above 75). Rubric
 * Fields use the assessor's full-marks rule instead, not this threshold.
 */
export const TOKEN_EFFICIENCY_STRENGTH_THRESHOLD = 75;

/** Context-line wording for each Attempt aggregation. */
export const AGGREGATION_CONTEXT_LABELS: Record<AttemptAggregation, string> = {
  first: "first score",
  latest: "latest score",
  highest: "highest score",
  average: "average score",
};

/** Flag on the Final Score source Attempt in the report's Attempts selector. */
export const AGGREGATION_ATTEMPT_FLAGS: Record<AttemptAggregation, string | null> = {
  first: "First attempt",
  latest: "Latest attempt",
  highest: "Highest score",
  average: null,
};

// ---------------------------------------------------------------------------
// Small pure helpers
// ---------------------------------------------------------------------------

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return count === 1 ? singular : pluralForm;
}

/** Formats an ISO instant as a UTC calendar date, e.g. "14 December 2026". */
export function formatReportDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getUTCDate()} ${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/**
 * Parses the contract's `?attempt=<attemptNumber>` report parameter. Absent (or
 * empty) means the latest Attempt; anything that is not a positive safe integer
 * is invalid (the route turns that into `notFound()`).
 */
export function parseAttemptParameter(
  raw: string | string[] | undefined | null,
): { valid: true; attemptNumber: number | null } | { valid: false } {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === undefined || value === null || value === "") return { valid: true, attemptNumber: null };
  if (!/^\d+$/.test(value)) return { valid: false };
  const attemptNumber = Number(value);
  if (!Number.isSafeInteger(attemptNumber) || attemptNumber <= 0) return { valid: false };
  return { valid: true, attemptNumber };
}

function scoredOutcome(
  question: AssessmentAttemptQuestionResult,
): NonNullable<AssessmentAttemptSessionFact["outcome"]> | null {
  const outcome = question.session?.outcome;
  if (!outcome || outcome.status !== "scored") return null;
  return outcome;
}

// ---------------------------------------------------------------------------
// Cohort comparison
// ---------------------------------------------------------------------------

/**
 * The Assessment comparison percentile: the share of peer Attempts whose score
 * is **strictly lower** than `score`, rounded to the nearest whole percent.
 * Ties are not "higher than", so a cohort of identical scores yields 0%.
 */
export function percentileRank(score: number, peerScores: readonly number[]): number {
  if (peerScores.length === 0) return 0;
  const lower = peerScores.filter((peer) => peer < score).length;
  return Math.round((lower / peerScores.length) * 100);
}

function buildComparison(
  attemptScore: number | null,
  input: AssessmentAttemptResultInput,
): AssessmentReportComparison | null {
  if (attemptScore === null) return null;
  // Defensive self-exclusion: the backend cohort already excludes the viewed
  // employee's own Attempts, and this also guards a preview caller's in-memory
  // input. Preview Runs never enter `cohort`.
  const peers = input.cohort.filter(
    (entry) => entry.employeeId !== input.attempt.employeeId && entry.attemptId !== input.attempt.id,
  );
  const peerScores = peers.map((entry) => entry.score);
  const peerCount = peerScores.length;
  const averageAvailable = peerCount >= COMPARISON_AVERAGE_MIN_ATTEMPTS;
  const percentileAvailable = peerCount >= COMPARISON_PERCENTILE_MIN_ATTEMPTS;
  const average = averageAvailable ? roundOneDecimal(mean(peerScores)) : null;
  const percentile = percentileAvailable ? percentileRank(attemptScore, peerScores) : null;
  // #392: with ≥1 peer Attempt both the average and the percentile show; the
  // only fallback is the honest no-peers-yet state.
  const fallback =
    peerCount === 0
      ? "No peer attempts yet. The peer average and percentile appear once another employee has submitted this Assessment."
      : null;
  return {
    peerCount,
    average,
    averageAvailable,
    percentile,
    percentileAvailable,
    percentileSentence:
      percentile === null
        ? null
        : `You scored higher than ${percentile}% of employees who completed this Assessment.`,
    fallback,
  };
}

// ---------------------------------------------------------------------------
// Strengths and gaps
// ---------------------------------------------------------------------------

interface ParsedEvaluationResult {
  fieldResults?: FieldResult[];
  promptFieldResults?: FieldResult[];
  dimensions?: EvaluationResult["dimensions"];
}

function parseStoredResult(resultJson: string | null): ParsedEvaluationResult | null {
  if (!resultJson) return null;
  try {
    const parsed: unknown = JSON.parse(resultJson);
    if (typeof parsed !== "object" || parsed === null) return null;
    return parsed as ParsedEvaluationResult;
  } catch {
    return null;
  }
}

type ActiveDimensions = ReadonlySet<AssessmentAttemptResultDimension["key"]> | null;

/** True when the dimension is active (or the report has no dimension filter). */
function dimensionIsActive(active: ActiveDimensions, key: string): boolean {
  return active === null || active.has(key as AssessmentAttemptResultDimension["key"]);
}

/** One scored Rubric Field occurrence in one scored Question, in Attempt order. */
interface FieldOccurrence {
  key: string;
  label: string;
  questionNumber: number;
  score: number;
  /** True when the stored score is full marks (the assessor's own full-marks rule). */
  met: boolean;
  /** The stored employee-facing one-line overview, or null when absent. */
  overview: string | null;
  /** The stored general prompting tip, or null when absent. */
  tip: string | null;
  /** The resolved course/behaviour classification; null when Unclassified. */
  behaviour: FeedbackBehaviour | null;
}

interface CollectedFieldOutcomes {
  occurrences: FieldOccurrence[];
  fieldsNotElicited: number;
  fieldsWithoutOutcomes: number;
  questionsWithoutFieldOutcomes: number;
}

function nonEmptyText(value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  return text === "" ? null : text;
}

/**
 * Collects every scored Rubric Field outcome of the completed Attempt in
 * Question order. A zero-weight dimension contributes nothing; a Question that
 * was not scored contributes nothing (the 0-rule counts it 0 and coverage names
 * it); a not-elicited or outcome-less field is counted for coverage and never
 * invented into a strength or a gap.
 */
function collectFieldOutcomes(
  questions: readonly AssessmentAttemptQuestionResult[],
  activeDimensions: ActiveDimensions,
  taxonomy: ClassificationTaxonomy,
): CollectedFieldOutcomes {
  const occurrences: FieldOccurrence[] = [];
  let fieldsNotElicited = 0;
  let fieldsWithoutOutcomes = 0;
  let questionsWithoutFieldOutcomes = 0;

  questions.forEach((question, index) => {
    // An answer-key Question records its answer-key share and no field outcomes.
    if (isAnswerKeyQuestionType(question.type)) return;
    const outcome = scoredOutcome(question);
    // Unscored / failed / unanswered Questions contribute no field outcomes.
    if (!outcome) return;
    const parsed = parseStoredResult(outcome.resultJson);
    const allFields = [...(parsed?.fieldResults ?? []), ...(parsed?.promptFieldResults ?? [])];
    // A Question with no stored field entries at all is a genuine coverage gap; a
    // Question whose fields all sit in a zero-weight dimension is deliberately
    // outside the feedback, not missing.
    if (allFields.length === 0) {
      questionsWithoutFieldOutcomes += 1;
      return;
    }
    const fields = allFields.filter((field) => dimensionIsActive(activeDimensions, field.dimension));
    for (const field of fields) {
      if (field.elicited === false) {
        fieldsNotElicited += 1;
        continue;
      }
      if (typeof field.score !== "number" || !Number.isFinite(field.score)) {
        fieldsWithoutOutcomes += 1;
        continue;
      }
      occurrences.push({
        key: field.key,
        label: field.label,
        questionNumber: index + 1,
        score: field.score,
        met: field.score >= 100,
        overview: nonEmptyText(field.overview),
        tip: nonEmptyText(field.tip),
        behaviour: resolveFieldBehaviour(field, taxonomy),
      });
    }
  });

  return { occurrences, fieldsNotElicited, fieldsWithoutOutcomes, questionsWithoutFieldOutcomes };
}

interface QuestionCoverageCounts {
  questionsScored: number;
  questionsUnanswered: number;
  questionsFailed: number;
  questionsUnscored: number;
  questionsPendingScoring: number;
}

function countQuestionCoverage(
  questions: readonly AssessmentAttemptQuestionResult[],
): QuestionCoverageCounts {
  let questionsScored = 0;
  let questionsUnanswered = 0;
  let questionsFailed = 0;
  let questionsUnscored = 0;
  let questionsPendingScoring = 0;
  for (const question of questions) {
    const session = question.session;
    const outcome = session?.outcome ?? null;
    if (session === null || session.status === "active" || session.status === "abandoned") {
      questionsUnanswered += 1;
      continue;
    }
    if (outcome?.status === "scored") {
      questionsScored += 1;
      continue;
    }
    if (outcome?.status === "scoring" || (outcome === null && session.judgeStatus === "pending")) {
      questionsPendingScoring += 1;
      continue;
    }
    if (outcome?.status === "failed" || (outcome === null && session.judgeStatus === "failed")) {
      questionsFailed += 1;
      continue;
    }
    questionsUnscored += 1;
  }
  return { questionsScored, questionsUnanswered, questionsFailed, questionsUnscored, questionsPendingScoring };
}

/** The Token Efficiency dimension's per-Question scores; empty when the dimension is inactive. */
function collectTokenScores(
  questions: readonly AssessmentAttemptQuestionResult[],
  activeDimensions: ActiveDimensions,
): number[] {
  if (!dimensionIsActive(activeDimensions, "token_efficiency")) return [];
  const scores: number[] = [];
  for (const question of questions) {
    if (isAnswerKeyQuestionType(question.type)) continue;
    const outcome = scoredOutcome(question);
    if (!outcome) continue;
    const parsed = parseStoredResult(outcome.resultJson);
    let tokenScore = outcome.tokenScore;
    if (tokenScore === null || tokenScore === undefined) {
      const tokenDimension = parsed?.dimensions?.find((dimension) => dimension.dimension === "token_efficiency");
      tokenScore = tokenDimension?.score ?? null;
    }
    if (typeof tokenScore === "number" && Number.isFinite(tokenScore)) scores.push(tokenScore);
  }
  return scores;
}

interface AdviceGroup {
  text: string;
  met: boolean;
  behaviour: FeedbackBehaviour | null;
  /** One score per represented occurrence; used only for order. */
  representedScores: number[];
  questionNumbers: number[];
  occurrences: number;
  missed: number;
  key: string;
  label: string;
  sortScore: number;
  taxonomyIndex: number;
}

interface InternalFeedbackPoint {
  point: AssessmentReportFeedbackPoint;
  /** Ordering only; never leaves this module. */
  sortScore: number;
  taxonomyIndex: number;
}

function firstBehaviour(occurrences: readonly FieldOccurrence[]): FeedbackBehaviour | null {
  return occurrences.find((occurrence) => occurrence.behaviour !== null)?.behaviour ?? null;
}

/**
 * One advice group per Rubric Field group, with repeated occurrences of the
 * same field across Questions collapsed and the one-sentence advice resolved
 * from the code-owned catalogue. A field short in any occurrence is a gap for
 * all of its represented (missed) occurrences, exactly as before (#406).
 */
function buildFieldAdviceGroups(
  occurrences: readonly FieldOccurrence[],
  taxonomy: ClassificationTaxonomy,
): AdviceGroup[] {
  const fieldGroups = new Map<string, { key: string; label: string; occurrences: FieldOccurrence[] }>();
  for (const occurrence of occurrences) {
    const groupKey = `${occurrence.key}\u0000${occurrence.label}`;
    const existing = fieldGroups.get(groupKey);
    if (existing) existing.occurrences.push(occurrence);
    else fieldGroups.set(groupKey, { key: occurrence.key, label: occurrence.label, occurrences: [occurrence] });
  }

  const adviceGroups: AdviceGroup[] = [];
  for (const group of fieldGroups.values()) {
    const missed = group.occurrences.filter((occurrence) => !occurrence.met);
    const met = missed.length === 0;
    const represented = met ? group.occurrences : missed;
    const questionNumbers = [
      ...new Set(represented.map((occurrence) => occurrence.questionNumber)),
    ].sort((left, right) => left - right);
    const behaviour = firstBehaviour(group.occurrences);
    const advice: PromptingAdvice = promptingAdviceForField({ key: group.key, behaviour }, taxonomy);
    adviceGroups.push({
      text: met ? advice.strength : advice.improvement,
      met,
      behaviour,
      representedScores: represented.map((occurrence) => occurrence.score),
      questionNumbers,
      occurrences: group.occurrences.length,
      missed: missed.length,
      key: group.key,
      label: group.label,
      sortScore: mean(represented.map((occurrence) => occurrence.score)),
      taxonomyIndex:
        behaviour === null
          ? taxonomy.feedbackBehaviours.length
          : taxonomy.feedbackBehaviours.indexOf(behaviour),
    });
  }
  return adviceGroups;
}

/** Token Efficiency keeps its dimension-level point, threshold and behaviour. */
function buildTokenAdviceGroup(
  tokenScores: readonly number[],
  taxonomy: ClassificationTaxonomy,
): AdviceGroup | null {
  if (tokenScores.length === 0) return null;
  const score = mean(tokenScores);
  const met = score >= TOKEN_EFFICIENCY_STRENGTH_THRESHOLD;
  const advice = TOKEN_EFFICIENCY_PROMPTING_ADVICE;
  const behaviour = taxonomy.tokenEfficiencyBehaviour as FeedbackBehaviour;
  return {
    text: met ? advice.strength : advice.improvement,
    met,
    behaviour,
    representedScores: [score],
    questionNumbers: [],
    occurrences: 1,
    missed: met ? 0 : 1,
    key: "token_efficiency",
    label: "Token efficiency",
    sortScore: score,
    taxonomyIndex: taxonomy.feedbackBehaviours.indexOf(taxonomy.tokenEfficiencyBehaviour),
  };
}

/**
 * Orders field groups before they are merged so a merged advice item keeps its
 * contributing behaviours in the same best-first / worst-first order as before.
 */
function sortAdviceGroups(groups: readonly AdviceGroup[], side: "strength" | "gap"): AdviceGroup[] {
  return [...groups].sort((left, right) => {
    if (left.sortScore !== right.sortScore) {
      return side === "strength"
        ? right.sortScore - left.sortScore
        : left.sortScore - right.sortScore;
    }
    if (left.taxonomyIndex !== right.taxonomyIndex) {
      return left.taxonomyIndex - right.taxonomyIndex;
    }
    const labelOrder = left.label.localeCompare(right.label);
    if (labelOrder !== 0) return labelOrder;
    return left.key.localeCompare(right.key);
  });
}

/**
 * Groups and de-duplicates field groups by the advice they render: repeated
 * occurrences of one field across Questions and different fields sharing one
 * advice yield one item. Every contributing field's behaviour is retained for
 * Next steps and every represented occurrence for coverage/order.
 */
function mergeAdviceGroups(
  groups: readonly AdviceGroup[],
  side: "strength" | "gap",
): InternalFeedbackPoint[] {
  interface Accumulator {
    text: string;
    behaviour: FeedbackBehaviour | null;
    behaviours: FeedbackBehaviour[];
    keys: Set<string>;
    representedScores: number[];
    questionNumbers: Set<number>;
    occurrences: number;
    missed: number;
    taxonomyIndex: number;
  }
  const byAdvice = new Map<string, Accumulator>();
  for (const group of sortAdviceGroups(groups, side)) {
    const existing = byAdvice.get(group.text);
    const accumulator =
      existing ??
      {
        text: group.text,
        behaviour: null,
        behaviours: [],
        keys: new Set<string>(),
        representedScores: [],
        questionNumbers: new Set<number>(),
        occurrences: 0,
        missed: 0,
        taxonomyIndex: group.taxonomyIndex,
      };
    if (group.behaviour !== null) {
      accumulator.behaviour = accumulator.behaviour ?? group.behaviour;
      accumulator.behaviours.push(group.behaviour);
    }
    accumulator.keys.add(group.key);
    accumulator.representedScores.push(...group.representedScores);
    for (const questionNumber of group.questionNumbers) {
      accumulator.questionNumbers.add(questionNumber);
    }
    accumulator.occurrences += group.occurrences;
    accumulator.missed += group.missed;
    accumulator.taxonomyIndex = Math.min(accumulator.taxonomyIndex, group.taxonomyIndex);
    byAdvice.set(group.text, accumulator);
  }

  return [...byAdvice.values()].map((accumulator) => ({
    point: {
      text: accumulator.text,
      met: side === "strength",
      behaviour: accumulator.behaviour,
      behaviours: accumulator.behaviours,
      keys: [...accumulator.keys],
      questionNumbers: [...accumulator.questionNumbers].sort((left, right) => left - right),
      occurrences: accumulator.occurrences,
      missed: accumulator.missed,
    },
    sortScore: mean(accumulator.representedScores),
    taxonomyIndex: accumulator.taxonomyIndex,
  }));
}

function sortFeedbackPoints(
  internal: readonly InternalFeedbackPoint[],
  side: "strength" | "gap",
): AssessmentReportFeedbackPoint[] {
  return [...internal]
    .sort((left, right) => {
      // Worst shortfall first for gaps; best result first for strengths. Ties use
      // the fixed taxonomy order, then the advice text, so ordering is
      // deterministic without exposing a per-field score or any field wording.
      if (left.sortScore !== right.sortScore) {
        return side === "strength"
          ? right.sortScore - left.sortScore
          : left.sortScore - right.sortScore;
      }
      if (left.taxonomyIndex !== right.taxonomyIndex) {
        return left.taxonomyIndex - right.taxonomyIndex;
      }
      return left.point.text.localeCompare(right.point.text);
    })
    .map((entry) => entry.point);
}

function buildFeedbackCoverage(args: {
  questions: readonly AssessmentAttemptQuestionResult[];
  state: AssessmentReportState;
  zeroQuestionCount: number;
  questionCounts: QuestionCoverageCounts;
  collected: CollectedFieldOutcomes;
}): AssessmentReportCoverage {
  const { questions, state, zeroQuestionCount, questionCounts, collected } = args;
  const fieldsWithOutcomes = collected.occurrences.length;
  const fieldsWithCommentary = collected.occurrences.filter(
    (occurrence) => occurrence.overview !== null,
  ).length;
  const fieldsUnclassified = collected.occurrences.filter(
    (occurrence) => occurrence.behaviour === null,
  ).length;
  return {
    questionsTotal: questions.length,
    questionsScored: questionCounts.questionsScored,
    questionsCountedAsZero: state === "completed" ? zeroQuestionCount : 0,
    questionsUnanswered: questionCounts.questionsUnanswered,
    questionsFailed: questionCounts.questionsFailed,
    questionsUnscored: questionCounts.questionsUnscored,
    questionsPendingScoring: questionCounts.questionsPendingScoring,
    questionsWithoutFieldOutcomes: collected.questionsWithoutFieldOutcomes,
    fieldsWithOutcomes,
    fieldsWithoutOutcomes: collected.fieldsWithoutOutcomes,
    fieldsNotElicited: collected.fieldsNotElicited,
    fieldsWithCommentary,
    fieldsWithoutCommentary: fieldsWithOutcomes - fieldsWithCommentary,
    fieldsUnclassified,
    complete:
      questionCounts.questionsScored === questions.length &&
      questionCounts.questionsUnanswered === 0 &&
      questionCounts.questionsFailed === 0 &&
      questionCounts.questionsUnscored === 0 &&
      questionCounts.questionsPendingScoring === 0 &&
      collected.questionsWithoutFieldOutcomes === 0 &&
      collected.fieldsWithoutOutcomes === 0 &&
      collected.fieldsNotElicited === 0,
  };
}

/** The report's two subjects: the employee Attempt and the admin Preview Run. */
export type AssessmentReportSubject = "Attempt" | "Preview Run";

function subjectArticle(subject: AssessmentReportSubject): string {
  return subject === "Attempt" ? "an" : "a";
}

/**
 * The empty-feedback copy in plain feedback language (#406). Shared by the
 * Attempt model and the Preview Run presentation so the two only ever differ by
 * their subject word. It is shown only on a weighted or mixed Attempt with no
 * scored field outcomes; a completed answer-key-only report uses the answer-key
 * layout and carries no empty-feedback/no-info note.
 */
export function feedbackEmptyNote(subject: AssessmentReportSubject): string {
  return `This ${subject} has no scored field outcomes, so there is no feedback.`;
}

/** The "no strengths" copy; `complete` picks the honest wording. */
export function strengthsEmptyNote(subject: AssessmentReportSubject, complete: boolean): string {
  return complete
    ? `No strength was recorded in this ${subject}.`
    : `No strength was recorded in the available feedback for this ${subject}.`;
}

/** The "no gaps" copy; `complete` picks the honest wording. */
export function gapsEmptyNote(subject: AssessmentReportSubject, complete: boolean): string {
  return complete
    ? `No gap was recorded in this ${subject}.`
    : `No gap was recorded in the available feedback for this ${subject}.`;
}

/** The Next steps empty heading. */
export function coursesEmptyTitle(subject: AssessmentReportSubject): string {
  return `No recommended next steps for this ${subject}.`;
}

/** The Next steps empty explanation; gaps that map to no course differ from no gaps. */
export function coursesEmptyNote(subject: AssessmentReportSubject, gapsExist: boolean): string {
  return gapsExist
    ? "Gaps were recorded, but none maps to a course in the catalogue."
    : `Recommendations appear here when ${subjectArticle(subject)} ${subject} identifies a gap that a course can help close.`;
}

/**
 * The employee-safe note explaining partial feedback coverage. Used by the model
 * for an Attempt and by the preview presentation for a Preview Run, so the
 * subject wording comes from one place and is never rewritten after the fact.
 */
export function feedbackCoverageNote(
  coverage: AssessmentReportCoverage,
  subject: AssessmentReportSubject,
  answerKeyQuestionCount = 0,
): string | null {
  const parts: string[] = [];
  // Missing stored commentary is no longer a coverage caveat (#406): the
  // advice is code-owned and derived from the scored field outcomes alone.
  if (coverage.fieldsWithoutOutcomes > 0) {
    const count = coverage.fieldsWithoutOutcomes;
    parts.push(
      count === 1
        ? `One field result has no stored outcome and is not included in the feedback for this ${subject}.`
        : `${count} field results have no stored outcome and are not included in the feedback for this ${subject}.`,
    );
  }
  if (coverage.fieldsNotElicited > 0) {
    const count = coverage.fieldsNotElicited;
    parts.push(
      count === 1
        ? `One field result had no occasion to be assessed and is not included in the feedback for this ${subject}.`
        : `${count} field results had no occasion to be assessed and are not included in the feedback for this ${subject}.`,
    );
  }
  if (coverage.questionsWithoutFieldOutcomes > 0) {
    const count = coverage.questionsWithoutFieldOutcomes;
    parts.push(
      count === 1
        ? `One scored Question recorded no field outcomes and is not covered by the feedback for this ${subject}.`
        : `${count} scored Questions recorded no field outcomes and are not covered by the feedback for this ${subject}.`,
    );
  }
  // A mixed Attempt that also holds answer-key Questions is explicit that those
  // Questions record no field outcomes by design (#404), so their absence is
  // never read as missing feedback.
  if (parts.length > 0 && answerKeyQuestionCount > 0) {
    parts.push(
      answerKeyQuestionCount === 1
        ? `Its one answer-key Question (Multiple choice or Ordering) is scored against its answer key and records no field outcomes.`
        : `Its ${answerKeyQuestionCount} answer-key Questions (Multiple choice and Ordering) are scored against their answer keys and record no field outcomes.`,
    );
  }
  return parts.length === 0 ? null : parts.join(" ");
}

// ---------------------------------------------------------------------------
// Recommended courses
// ---------------------------------------------------------------------------

/**
 * Answer-key-only Next steps: the three Foundational AI Skills courses in
 * catalogue order. The category is the first Learning category (the "AI
 * foundation"); the catalogue and its order remain data in the taxonomy.
 */
function answerKeyFoundationCourses(taxonomy: ClassificationTaxonomy): AssessmentReportCourse[] {
  return coursesInCategory(defaultAssessmentType(taxonomy), taxonomy)
    .slice(0, 3)
    .map((entry) => ({
      slug: entry.slug,
      name: entry.name,
      category: entry.category as CourseCategory,
      lengthMinutes: entry.lengthMinutes,
      behaviour: entry.behaviour,
      href: courseLibraryHref(entry.slug),
    }));
}

function recommendCourses(args: {
  /** The recorded field-level gaps before advice de-duplication, worst first. */
  gapGroups: readonly AdviceGroup[];
  questions: readonly AssessmentAttemptQuestionResult[];
  composition: AssessmentReportComposition;
  taxonomy: ClassificationTaxonomy;
  activeDimensions: ActiveDimensions;
}): AssessmentReportCourse[] {
  const chosen: CourseCatalogueEntry[] = [];
  const add = (entry: CourseCatalogueEntry | undefined) => {
    if (!entry || chosen.length >= 3) return;
    if (chosen.some((existing) => existing.slug === entry.slug)) return;
    chosen.push(entry);
  };
  const matching = (behaviour: FeedbackBehaviour) => coursesForBehaviour(behaviour, args.taxonomy);

  // First pass: one course per recorded gap group, worst gap first, so three
  // gaps spread across three behaviours rather than three courses for the first
  // gap. Unclassified fields are real gaps but contribute no course. Next steps
  // reads the pre-advice-merge groups so advice de-duplication can never reorder
  // or drop a behaviour (#406).
  const gapBehaviours = args.gapGroups
    .map((gap) => gap.behaviour)
    .filter((behaviour): behaviour is FeedbackBehaviour => behaviour !== null);
  for (const behaviour of gapBehaviours) {
    if (chosen.length >= 3) break;
    const next = matching(behaviour).find((entry) => !chosen.some((picked) => picked.slug === entry.slug));
    add(next);
  }
  // Second pass: fill remaining slots from the same gap behaviours.
  for (const behaviour of gapBehaviours) {
    if (chosen.length >= 3) break;
    for (const entry of matching(behaviour)) {
      add(entry);
      if (chosen.length >= 3) break;
    }
  }
  // An answer-key Question (Multiple choice or Ordering) below full marks in a
  // mixed Attempt maps to the catalogue's own answer-key concept course; the
  // field-level feedback deliberately records no invented field point for it.
  // The course is only offered when the answer-key dimension is active — an
  // answer-key-only Attempt takes `answerKeyFoundationCourses` instead and has
  // no mixed-Answer-key row (#403/#404).
  const answerKeyQuestionCount = args.questions.filter((question) =>
    isAnswerKeyQuestionType(question.type),
  ).length;
  const answerKeyAllowed =
    args.activeDimensions === null
      ? answerKeyQuestionCount > 0
      : args.activeDimensions.has("multiple_choice") || args.activeDimensions.has("ordering");
  const answerKeyBelowFull =
    answerKeyQuestionCount > 0 &&
    args.questions.some(
      (question) => isAnswerKeyQuestionType(question.type) && (question.value ?? 0) < 100,
    );
  const answerKey = answerKeyCourse(args.taxonomy);
  if (chosen.length < 3 && answerKeyBelowFull && answerKeyAllowed) add(answerKey);
  const tokenCourse = args.taxonomy.courses.find(
    (entry) =>
      entry.slug === args.taxonomy.behaviourCourseSlugs[args.taxonomy.tokenEfficiencyBehaviour]?.[0],
  );

  // A zero-weight dimension contributes no related course: never offer the
  // Token Efficiency or answer-key concept course when that dimension is inactive.
  const tokenAllowed = dimensionIsActive(args.activeDimensions, "token_efficiency");
  return chosen
    .filter((entry) => tokenAllowed || entry.slug !== tokenCourse?.slug)
    .filter((entry) => answerKeyAllowed || entry.slug !== answerKey?.slug)
    .map((entry) => ({
      slug: entry.slug,
      name: entry.name,
      category: entry.category as CourseCategory,
      lengthMinutes: entry.lengthMinutes,
      behaviour: entry.behaviour,
      href: courseLibraryHref(entry.slug),
    }));
}

// ---------------------------------------------------------------------------
// The computation
// ---------------------------------------------------------------------------

export interface ComputeEmployeeAssessmentReportOptions {
  /**
   * The clock, accepted so preview/test callers can pass the same options they
   * use elsewhere; the derived report is a pure function of the stored Attempt
   * facts (completion date included), so nothing here depends on wall time.
   */
  now?: string;
  /** Resolved taxonomy (behaviours, types, courses and mapping); defaults to the canonical one. */
  taxonomy?: ClassificationTaxonomy;
  /** Resolved catalogue entries; defaults to the taxonomy's courses. */
  courses?: readonly CourseCatalogueEntry[];
}

function attemptTotalFor(input: AssessmentAttemptResultInput): number {
  const policy = input.attempt.attemptPolicy;
  const attemptNumber = input.attempt.attemptNumber;
  if (policy.unlimitedAttempts) return Math.max(attemptNumber, input.attemptScores.length);
  return Math.max(policy.maxAttempts, attemptNumber);
}

function resolveAttemptState(input: AssessmentAttemptResultInput): AssessmentReportState {
  const state = input.result.resultState;
  if (state === "in_progress") return "incomplete";
  return state === "scoring" ? "scoring" : "completed";
}

function resolveFinalScoreText(args: {
  state: AssessmentReportState;
  finalScore: number | null;
  context: AssessmentFinalScoreContext;
  viewedAttemptNumber: number;
}): string {
  if (args.finalScore === null) {
    if (args.state === "scoring") return "Final Score pending";
    if (args.state === "incomplete") return "Final Score not yet available";
    return "Final Score not available";
  }
  let text = `Final Score ${formatScore(args.finalScore)}`;
  if (
    args.context.sourceAttemptNumber !== null &&
    args.context.sourceAttemptNumber !== args.viewedAttemptNumber
  ) {
    text += ` (from Attempt ${args.context.sourceAttemptNumber})`;
  }
  return text;
}

/**
 * Adds the per-dimension peer average to the canonical Attempt dimensions and
 * drops any dimension whose weight is 0 (zero-weight dimensions are removed
 * from the report entirely). The dimension scores and weights come from
 * `input.result.dimensions`; this only averages the cohort's own canonical
 * dimension scores for display.
 */
function buildReportDimensions(args: {
  input: AssessmentAttemptResultInput;
  comparison: AssessmentReportComparison | null;
}): AssessmentReportDimension[] {
  const { input, comparison } = args;
  const peerAverage = (
    key: AssessmentAttemptResultDimension["key"],
  ): number | null => {
    if (!comparison?.averageAvailable) return null;
    const values = input.cohort
      .filter((entry) => entry.employeeId !== input.attempt.employeeId && entry.attemptId !== input.attempt.id)
      .map((entry) => {
        const scores = entry.dimensionScores;
        if (!scores) return null;
        const value =
          key === "multiple_choice"
            ? scores.multipleChoice
            : key === "ordering"
              ? scores.ordering
              : key === "output"
                ? scores.output
                : key === "prompt"
                  ? scores.prompt
                  : scores.token_efficiency;
        return typeof value === "number" && Number.isFinite(value) ? value : null;
      })
      .filter((value): value is number => value !== null);
    return values.length >= COMPARISON_AVERAGE_MIN_ATTEMPTS ? roundOneDecimal(mean(values)) : null;
  };
  return input.result.dimensions
    .filter((dimension) => dimension.weight > 0)
    .map((dimension) => ({
      ...dimension,
      peerAverage: peerAverage(dimension.key),
    }));
}

/**
 * Derives the Assessment report for one Attempt from the canonical read-model
 * input. The only side-effect-free source of every figure on the employee
 * report; #346's preview report calls this same function with an in-memory input
 * (no stored Attempt).
 */
export function computeEmployeeAssessmentReport(
  input: AssessmentAttemptResultInput,
  options: ComputeEmployeeAssessmentReportOptions = {},
): AssessmentReportModel {
  const result = input.result;
  const composition: AssessmentReportComposition = result.composition;
  const makeup = result.makeup;
  const state = resolveAttemptState(input);
  const attemptNumber = input.attempt.attemptNumber;
  const attemptTotal = attemptTotalFor(input);
  const attemptLabel = `Attempt ${attemptNumber} of ${attemptTotal}`;
  const aggregation = input.finalScoreContext.aggregation ?? input.attempt.attemptPolicy.attemptAggregation;
  const aggregationLabel = AGGREGATION_CONTEXT_LABELS[aggregation];
  const attemptScore = state === "completed" ? result.score : null;
  const completedAt = input.completedAt ?? input.attempt.submittedAt ?? null;
  const completionLabel =
    state === "incomplete"
      ? "In progress"
      : state === "scoring"
        ? completedAt
          ? `Submitted ${formatReportDate(completedAt) ?? ""} · result pending`.replace(/\s+·/, " ·")
          : "Result pending"
        : completedAt
          ? `Completed ${formatReportDate(completedAt) ?? ""}`.trimEnd()
          : "Completed";
  const identityLine = `${input.assessmentName} · ${attemptLabel} · ${completionLabel}`;
  const finalScoreText = resolveFinalScoreText({
    state,
    finalScore: input.finalScore,
    context: input.finalScoreContext,
    viewedAttemptNumber: attemptNumber,
  });
  const contextParts = [attemptLabel];
  if (state === "incomplete") contextParts.push("in progress");
  contextParts.push(aggregationLabel, finalScoreText);
  const contextLine = contextParts.join(" · ");

  const questionsFinished = result.questionsDone;
  const questionsScored = result.questionsScored;
  const zeroFlag = state === "completed" ? result.zeroFlag : false;
  const zeroQuestionCount = state === "completed" ? result.zeroQuestionCount : 0;
  const unscoredZeroCount = state === "completed" ? result.unscoredZeroQuestionCount : 0;

  // Every completed Attempt gets its learner label, including answer-key-only
  // (Multiple choice and/or Ordering) Attempts; pending/incomplete reports show none.
  const hasQuestions = result.questions.length > 0;
  const learnerLabel = attemptScore !== null && hasQuestions ? learnerLabelFor(attemptScore) : null;
  const labelAvailable = attemptScore !== null && hasQuestions;

  const comparison = state === "completed" ? buildComparison(attemptScore, input) : null;
  const dimensions = state === "completed" ? buildReportDimensions({ input, comparison }) : [];
  // A zero-weight dimension is removed entirely: its breakdown row is filtered
  // out of `dimensions` and its field/token contributions and courses are
  // filtered out of the rollup. An answer-key-only Attempt has no canonical dimension rows and
  // takes the foundation Next steps instead of the gap-based courses.
  const activeDimensions: ActiveDimensions =
    state === "completed" && input.result.dimensions.length > 0
      ? new Set(dimensions.map((dimension) => dimension.key))
      : null;
  const weightingLine = dimensions.length > 0
    ? dimensions.map((dimension) => `${dimension.label} ${dimension.weight}%`).join(" · ")
    : null;

  const taxonomy: ClassificationTaxonomy = options.taxonomy ?? {
    ...CLASSIFICATION_TAXONOMY,
    ...(options.courses === undefined ? {} : { courses: options.courses }),
  };
  const questions = result.questions;
  const questionCounts = countQuestionCoverage(questions);
  const collected = collectFieldOutcomes(questions, activeDimensions, taxonomy);
  const coverage = buildFeedbackCoverage({
    questions,
    state,
    zeroQuestionCount,
    questionCounts,
    collected,
  });
  const adviceGroups: AdviceGroup[] = [];
  if (state === "completed") {
    adviceGroups.push(...buildFieldAdviceGroups(collected.occurrences, taxonomy));
    const tokenGroup = buildTokenAdviceGroup(
      collectTokenScores(questions, activeDimensions),
      taxonomy,
    );
    if (tokenGroup !== null) adviceGroups.push(tokenGroup);
  }
  const strengths = sortFeedbackPoints(
    mergeAdviceGroups(adviceGroups.filter((group) => group.met), "strength"),
    "strength",
  );
  const gapGroups = sortAdviceGroups(adviceGroups.filter((group) => !group.met), "gap");
  const gaps = sortFeedbackPoints(mergeAdviceGroups(gapGroups, "gap"), "gap");
  const hasFeedback = strengths.length + gaps.length > 0;

  let feedbackEmpty: string | null = null;
  if (state === "completed" && !hasFeedback) {
    feedbackEmpty = feedbackEmptyNote("Attempt");
  }
  // Coverage is explained even when no feedback could be computed, so an all
  // not-elicited or all outcome-less Attempt does not get a silent gap.
  const answerKeyQuestionCount = result.questions.filter((question) =>
    isAnswerKeyQuestionType(question.type),
  ).length;
  const feedbackCoverage =
    state === "completed" ? feedbackCoverageNote(coverage, "Attempt", answerKeyQuestionCount) : null;

  const answerKeyOnly = makeup === "answer-key";
  const courses =
    state !== "completed"
      ? []
      : answerKeyOnly
        ? answerKeyFoundationCourses(taxonomy)
        : recommendCourses({ gapGroups, questions, composition, taxonomy, activeDimensions });

  const zeroNote =
    state === "completed" && unscoredZeroCount > 0
      ? `Includes ${unscoredZeroCount} ${plural(unscoredZeroCount, "Question")} that counted as 0 in this Attempt's result. The Session keeps its own state (No score / Assessment failed / Scoring in progress); the result simply includes the 0.`
      : null;
  const feedbackNote =
    state === "completed" && unscoredZeroCount > 0 && questionsScored > 0
      ? questionsScored === 1
        ? "Feedback is based on the Question that was scored."
        : `Feedback is based on the ${questionsScored} Questions that were scored.`
      : null;
  const strengthsEmpty =
    state === "completed" && hasFeedback && strengths.length === 0
      ? strengthsEmptyNote("Attempt", coverage.complete)
      : null;
  const gapsEmpty =
    state === "completed" && hasFeedback && gaps.length === 0
      ? gapsEmptyNote("Attempt", coverage.complete)
      : null;
  const coursesEmpty =
    state === "completed" && courses.length === 0 ? coursesEmptyTitle("Attempt") : null;
  const coursesEmptyExplanation =
    state === "completed" && courses.length === 0 ? coursesEmptyNote("Attempt", gaps.length > 0) : null;
  // The answer-key-only report is a different format: it shows the score, the
  // learner label and the foundation Next steps only. None of the Dossier C
  // no-info / feedback / zero notes are part of it (the Next steps fallback is
  // kept only for a catalogue that has no foundation courses).
  const notes: AssessmentReportNotes =
    state === "completed" && answerKeyOnly
      ? {
          zero: null,
          feedback: null,
          feedbackCoverage: null,
          feedbackEmpty: null,
          strengthsEmpty: null,
          gapsEmpty: null,
          coursesEmpty,
          coursesEmptyNote: coursesEmptyExplanation,
        }
      : {
          zero: zeroNote,
          feedback: feedbackNote,
          feedbackCoverage,
          feedbackEmpty,
          strengthsEmpty,
          gapsEmpty,
          coursesEmpty,
          coursesEmptyNote: coursesEmptyExplanation,
        };

  const sourceAttemptNumber = input.finalScoreContext.sourceAttemptNumber;
  const attempts: AssessmentReportAttemptLink[] = [...input.attemptScores]
    .sort((left, right) => left.attemptNumber - right.attemptNumber)
    .map((entry) => {
      const isFinalSource =
        sourceAttemptNumber !== null && sourceAttemptNumber !== undefined && entry.attemptNumber === sourceAttemptNumber;
      return {
        attemptNumber: entry.attemptNumber,
        attemptId: entry.attemptId,
        score: entry.score,
        completedAt: entry.submittedAt ?? null,
        reportHref:
          entry.reportHref ?? `/employee/assessments/${input.assessmentId}/result?attempt=${entry.attemptNumber}`,
        isFinalSource,
        flag: isFinalSource ? AGGREGATION_ATTEMPT_FLAGS[aggregation] : null,
      };
    });
  const returnTab = state === "completed" ? "completed" : state === "scoring" ? "scoring" : "outstanding";

  return {
    assessmentId: input.assessmentId,
    assessmentName: input.assessmentName,
    description: input.description,
    attemptNumber,
    attemptTotal,
    attemptLabel,
    attemptPolicy: input.attempt.attemptPolicy,
    aggregation,
    aggregationLabel,
    state,
    makeup,
    composition,
    questionsTotal: composition.total,
    questionsFinished,
    questionsScored,
    completedAt,
    completionLabel,
    identityLine,
    contextLine,
    finalScore: input.finalScore,
    finalScoreContext: input.finalScoreContext,
    attemptScore,
    zeroFlag,
    zeroQuestionCount,
    learnerLabel,
    labelAvailable,
    dimensions,
    attempts,
    weightingLine,
    strengths,
    gaps,
    courses,
    comparison,
    coverage,
    notes,
    actions: {
      backToHomeHref: "/employee",
      returnToAssessmentsHref: `/employee/assessments?tab=${returnTab}`,
      viewAttemptsHref: input.viewAttemptsHref,
      continueAssessmentHref: `/employee/assessments/${input.assessmentId}`,
    },
    reportHref: input.reportHref,
    courseLibraryHref: input.courseLibraryHref,
  };
}
