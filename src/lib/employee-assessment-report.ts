/**
 * The employee **Assessment report** computation (#344; settled decisions 7–15,
 * 21–22, spec §4).
 *
 * Pure: it takes the canonical `AssessmentAttemptResultInput` assembled by
 * `buildAssessmentAttemptResultInput` (or, for the admin preview report in #346,
 * an in-memory equivalent with no stored Attempt) and derives every figure the
 * report renders. Nothing is read from Postgres and nothing is written.
 *
 * The settled rules live here, once:
 *
 * - **Main result = this Attempt's own result.** Every Question in the pinned
 *   version counts equally (1/N); a Multiple choice Question contributes its
 *   answer-key share with no weighted dimension rows; a weighted Question
 *   contributes its stored Weighted Total (published weights applied by the
 *   engine). The overall figure is the backend's own `score` (equal-question@1),
 *   with a defensive derivation from the per-Question `value`s when a caller
 *   supplies only the composition.
 * - **Dimensions.** Multiple choice is one equal-weight mean across its
 *   Questions (`multiple_choice`), present only in a mixed Assessment. Each
 *   weighted dimension is the equal-weight mean across the weighted Questions
 *   (an unscored / failed / unanswered Question contributes 0, per the 0-rule),
 *   shown with its whole-percent share of the whole result. An MCQ-only
 *   Assessment has **no** dimension rows.
 * - **0-rule.** The result already counts an unscored, failed or unanswered
 *   Question as 0; the report adds no per-Question explanation. The zero flag
 *   and the aggregate note are derived from the input; a genuinely scored zero
 *   (e.g. every answer-key option wrong) still flags `zeroFlag` but is not
 *   described as "could not be scored".
 * - **Learner label.** The five T-002 bands from this Attempt's score, shown
 *   only when the version has at least one weighted Question. No rolling
 *   profile; a label can move down.
 * - **Strengths/gaps.** A mechanical rollup of the stored field outcomes
 *   (`EvaluationResult.fieldResults` / `promptFieldResults` / token score)
 *   through the fixed six-behaviour platform mapping from T-20261214-002.
 *   No authored per-Question feedback, no question titles or materials. An
 *   MCQ-only or field-outcome-free Attempt yields no invented copy.
 * - **Courses.** Up to three approved catalogue courses (`course-catalogue.ts`,
 *   never duplicated here) chosen from the gap behaviours (then an MCQ gap) and
 *   linked to their Course Library row anchors.
 * - **Assessment comparison.** Peer average at ≥3 other employees' completed
 *   submitted Attempts at the same Assessment and pinned version (self excluded,
 *   same 0-rule, Preview Runs never enter), percentile at ≥20, honest fallback
 *   below. The percentile is defined as the share of peer Attempts scoring
 *   **strictly lower** than this Attempt's score, rounded to the nearest whole
 *   percent (ties are not "higher than"); aggregate only, no individual peer
 *   data or small-cell output.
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
  ASSESSMENT_WEIGHT_LABELS,
  DEFAULT_ASSESSMENT_WEIGHTS,
} from "./assessment-rules";
import {
  COURSE_CATALOGUE,
  courseLibraryHref,
  type CourseCatalogueEntry,
  type CourseLevel,
} from "./course-catalogue";
import { formatScore } from "./format";
import type {
  AssessmentAttemptQuestionResult,
  AssessmentAttemptResultInput,
  AssessmentAttemptSessionFact,
  AssessmentFinalScoreContext,
  AttemptAggregation,
  DimensionWeights,
  EvaluationResult,
  FieldResult,
} from "./types";

// ---------------------------------------------------------------------------
// Learner labels (the five T-002 bands)
// ---------------------------------------------------------------------------

export type LearnerLabelName = "Novice" | "Explorer" | "Practitioner" | "Advanced" | "Expert";

export interface LearnerLabelBand {
  name: LearnerLabelName;
  /** The band as printed on the scale, e.g. "60–74". */
  range: string;
  /** One plain sentence about what the band means. */
  copy: string;
  /** Lowest score that earns this band (inclusive). */
  minScore: number;
}

/** The five settled bands, lowest first. A label can move down. */
export const LEARNER_LABEL_BANDS: readonly LearnerLabelBand[] = [
  { name: "Novice", range: "0–39", copy: "Early steps: Learning to move beyond basic, single-line prompts.", minScore: 0 },
  { name: "Explorer", range: "40–59", copy: "Solid drafts: Produces usable work with clear constraints and guardrails.", minScore: 40 },
  { name: "Practitioner", range: "60–74", copy: "Reliable results: Uses context and iteration to refine outputs.", minScore: 60 },
  { name: "Advanced", range: "75–89", copy: "High precision: Actively audits AI logic, bias, and accuracy.", minScore: 75 },
  { name: "Expert", range: "90–100", copy: "Full mastery: Designs scalable, verified workflows across tasks.", minScore: 90 },
];

/** The T-002 band for a 0–100 score (Novice <40 · Explorers 40–59.9 · … · Expert ≥90). */
export function learnerLabelForScore(score: number): LearnerLabelBand {
  const clamped = Math.max(0, Math.min(100, score));
  let band = LEARNER_LABEL_BANDS[0];
  for (const entry of LEARNER_LABEL_BANDS) {
    if (clamped >= entry.minScore) band = entry;
  }
  return band;
}

export interface AssessmentReportLearnerLabel {
  name: LearnerLabelName;
  /** The human "3 of 5" chip. */
  level: string;
  /** 1-based position on the five-band scale. */
  levelNumber: number;
  /** Points still needed for the next band (one decimal), null at Expert. */
  pointsToNext: number | null;
  nextLabel: LearnerLabelName | null;
  /** "to reach Advanced", or null at Expert. */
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
export type AssessmentReportMakeup = "mcq" | "weighted" | "mixed";

export interface AssessmentReportComposition {
  total: number;
  multipleChoice: number;
  singlePrompt: number;
  conversation: number;
}

export interface AssessmentReportDimension {
  key: "multiple_choice" | "output" | "prompt" | "token_efficiency";
  label: string;
  /** Equal-weight mean of the Questions in this dimension, one decimal (0–100). */
  score: number;
  /** Share of the whole result as a whole percent. */
  weight: number;
  /**
   * Peer average for this dimension (one decimal), shown beside the bar once
   * the cohort has at least 3 peer Attempts; null otherwise.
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

export type AssessmentBehaviour =
  | "Prompt structure"
  | "AI output validation"
  | "Evidence discipline"
  | "Audience and purpose"
  | "Token efficiency"
  | "Handling ambiguity";

export interface AssessmentReportFeedbackPoint {
  behaviour: AssessmentBehaviour;
  /** The behaviour's mean stored field score (one decimal). */
  score: number;
  lead: string;
  detail: string;
}

export interface AssessmentReportCourse {
  slug: string;
  name: string;
  level: CourseLevel;
  lengthMinutes: number;
  behaviour: string;
  /** The Course Library row anchor: `/employee/course-library#<slug>`. */
  href: string;
}

export interface AssessmentReportComparison {
  /** Peer Attempts in the cohort (always ≥0). UI only prints it when available. */
  peerCount: number;
  /** Mean of peer Attempt scores, one decimal; null below the ≥3 threshold. */
  average: number | null;
  averageAvailable: boolean;
  /** Share of peer Attempts scoring strictly lower, whole percent; null below ≥20. */
  percentile: number | null;
  percentileAvailable: boolean;
  percentileSentence: string | null;
  /** The honest below-threshold fallback, or null when every figure is shown. */
  fallback: string | null;
}

export interface AssessmentReportNotes {
  /** Aggregate counted-as-zero note (never per-Question). */
  zero: string | null;
  /** The quiet uncalibrated-Conversation note when a Conversation was scored. */
  conversation: string | null;
  breakdownUnavailable: string | null;
  labelUnavailable: string | null;
  /** "Feedback is based on the N Questions that were scored." when some counted 0. */
  feedback: string | null;
  /** Honest empty-feedback copy (MCQ-only / no stored field outcomes). */
  feedbackEmpty: string | null;
  /** Honest copy when stored outcomes exist but none reached the strength threshold. */
  strengthsEmpty: string | null;
  /** Honest copy when stored outcomes exist but none fell below the strength threshold. */
  gapsEmpty: string | null;
  coursesEmpty: string | null;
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
  /** "Multiple choice 33% · Deliverable 30% · …", null for MCQ-only / pending states. */
  weightingLine: string | null;
  strengths: AssessmentReportFeedbackPoint[];
  gaps: AssessmentReportFeedbackPoint[];
  courses: AssessmentReportCourse[];
  comparison: AssessmentReportComparison | null;
  notes: AssessmentReportNotes;
  actions: AssessmentReportActions;
  reportHref: string;
  courseLibraryHref: string;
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
  copy: "One or more Questions are still being scored. Your overall result, learner label, feedback and courses appear here when they land — usually within 20–60 seconds. This Attempt is already submitted; its Final Score is pending.",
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

/** Multiple choice only: the honest "no judging step" panel, never a fake wait. */
export const MCQ_NOT_APPLICABLE_COPY = {
  helper: "Not applicable to an answer-key Assessment",
  title: "Multiple choice has no judging step",
  copy: "Multiple choice Questions are scored against the answer key at finish. There is no judge, so an Assessment of Multiple choice Questions only never waits in Scoring and a Question cannot be counted as unscorable. If submitting errors, no Attempt is recorded at all.",
  help: "There is nothing to wait for on this Assessment; the answer-key result is final.",
};

// ---------------------------------------------------------------------------
// Comparison and behaviour thresholds (documented and tested)
// ---------------------------------------------------------------------------

/** Show the peer average once at least this many peer Attempts exist. */
export const COMPARISON_AVERAGE_MIN_ATTEMPTS = 3;
/** Show the percentile once at least this many peer Attempts exist. */
export const COMPARISON_PERCENTILE_MIN_ATTEMPTS = 20;

/** A behaviour whose mean stored field score is at or above this is a strength. */
export const BEHAVIOUR_STRENGTH_THRESHOLD = 75;

/** The six behaviours in the fixed taxonomy order (deterministic tie-break). */
export const ASSESSMENT_BEHAVIOURS: readonly AssessmentBehaviour[] = [
  "Prompt structure",
  "AI output validation",
  "Evidence discipline",
  "Audience and purpose",
  "Token efficiency",
  "Handling ambiguity",
];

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

const BEHAVIOUR_COPY: Record<
  AssessmentBehaviour,
  { strength: { lead: string; detail: string }; gap: { lead: string; detail: string } }
> = {
  "Prompt structure": {
    strength: { lead: "Prompt structure", detail: "Role, task and context were clear in your prompts." },
    gap: {
      lead: "Refine your prompting structures",
      detail: "Specify the exact output format and the sections the response must contain.",
    },
  },
  "AI output validation": {
    strength: {
      lead: "Validating AI output",
      detail: "You made the model check its own claims and say what it could not trace.",
    },
    gap: {
      lead: "Validate AI-generated outputs",
      detail: "Ask the model to verify against sources and say what it cannot trace.",
    },
  },
  "Evidence discipline": {
    strength: {
      lead: "Evidence discipline",
      detail: "Your figures were accurate and traceable to the source material.",
    },
    gap: {
      lead: "Ground every claim in the source material",
      detail:
        "Separate what the sources establish from what you inferred, and avoid claims the materials do not support.",
    },
  },
  "Audience and purpose": {
    strength: {
      lead: "Audience and purpose",
      detail: "You defined who the output is for so the model could tailor it.",
    },
    gap: { lead: "Define your audience", detail: "Say who the output is for so the model can tailor it." },
  },
  "Token efficiency": {
    strength: { lead: "Token efficiency", detail: "You stayed at or under the token target." },
    gap: {
      lead: "Be more efficient with token usage",
      detail: "Stay at or under the token target for each Question.",
    },
  },
  "Handling ambiguity": {
    strength: {
      lead: "Handling ambiguity",
      detail: "You handled missing information and trade-offs explicitly.",
    },
    gap: {
      lead: "Handle missing information and trade-offs explicitly",
      detail: "State assumptions and trade-offs, and say what to do when the data is insufficient.",
    },
  },
};

/**
 * The fixed platform mapping from a stored field's identity to a T-002
 * behaviour (see T-20261214-002 notes: "General feedback taxonomy"). The mapping
 * reads only the stored field key/label/dimension; a field outside the mapping
 * contributes nothing rather than inventing a behaviour.
 */
const FIELD_BEHAVIOUR_BY_KEY: Record<string, AssessmentBehaviour> = {
  conv_prompt_clarity: "Prompt structure",
  conv_context_sufficiency: "Prompt structure",
  conv_instruction_structure: "Prompt structure",
  conv_output_validation: "AI output validation",
  conv_audience_defined: "Audience and purpose",
  prompt_role: "Prompt structure",
  prompt_task: "Prompt structure",
  prompt_context: "Prompt structure",
  prompt_output_format: "Prompt structure",
  prompt_precedence: "Prompt structure",
  prompt_abstention: "Handling ambiguity",
  prompt_boundaries: "Handling ambiguity",
  prompt_evidence_rule: "Evidence discipline",
  del_no_invented_claims: "Evidence discipline",
  del_fact_vs_inference: "Evidence discipline",
};

function behaviourForField(field: Pick<FieldResult, "key" | "label" | "dimension">): AssessmentBehaviour | null {
  const explicit = FIELD_BEHAVIOUR_BY_KEY[field.key];
  if (explicit) return explicit;
  const text = `${field.key} ${field.label}`.toLowerCase();
  if (/audience|stakeholder|\bpurpose\b/.test(text)) return "Audience and purpose";
  if (/token/.test(text)) return "Token efficiency";
  if (/validat|verif|challeng|recheck|re-check/.test(text)) return "AI output validation";
  if (/insuffici|abstain|ambig|missing|unknown|trade.?off|boundar|assumption/.test(text)) {
    return "Handling ambiguity";
  }
  if (/evidence|ground|quote|citation|source|invent|unsupported|false.?positive|accurate|figures?\b|claim|\bfact/.test(text)) {
    return "Evidence discipline";
  }
  if (/format|malformed|structure|instruction|\brole\b|\btask\b|context|clarity/.test(text)) {
    return "Prompt structure";
  }
  if (field.dimension === "prompt") return "Prompt structure";
  return null;
}

/**
 * The behaviour tags in `COURSE_CATALOGUE` that build each taxonomy behaviour.
 * The catalogue's own `behaviour` strings are the one mapping target.
 */
const BEHAVIOUR_COURSE_TAGS: Record<AssessmentBehaviour, readonly string[]> = {
  "Prompt structure": ["Prompt structure"],
  "AI output validation": ["AI output validation", "Validation / ambiguity"],
  "Evidence discipline": ["Evidence discipline"],
  "Audience and purpose": ["Audience and purpose"],
  "Token efficiency": ["Token efficiency"],
  "Handling ambiguity": ["Ambiguity / materials", "Validation / ambiguity"],
};

/** The catalogue behaviour tag that maps Multiple choice performance to a course. */
const MCQ_COURSE_BEHAVIOUR = "MCQ concept knowledge";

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

function isQuestionFactsDone(question: AssessmentAttemptQuestionResult): boolean {
  const status = question.session?.status;
  return status === "finished" || status === "expired";
}

function scoredOutcome(
  question: AssessmentAttemptQuestionResult,
): NonNullable<AssessmentAttemptSessionFact["outcome"]> | null {
  const outcome = question.session?.outcome;
  if (!outcome || outcome.status !== "scored") return null;
  return outcome;
}

/** True when the Question has a scored Session (Multiple choice included). */
function isQuestionScored(question: AssessmentAttemptQuestionResult): boolean {
  const outcome = scoredOutcome(question);
  return outcome !== null && outcome.weightedTotal !== null;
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
  let fallback: string | null = null;
  if (!averageAvailable) {
    fallback =
      "Not enough completions yet. The peer average appears once at least 3 employees have submitted this version, and the percentile once at least 20 have.";
  } else if (!percentileAvailable) {
    fallback = "Not enough completions yet to rank you. The percentile appears once at least 20 employees have submitted this version.";
  }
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

interface BehaviourScore {
  behaviour: AssessmentBehaviour;
  score: number;
}

function rollupBehaviours(questions: readonly AssessmentAttemptQuestionResult[]): BehaviourScore[] {
  const totals = new Map<AssessmentBehaviour, { sum: number; count: number }>();
  const add = (behaviour: AssessmentBehaviour, score: number) => {
    if (!Number.isFinite(score)) return;
    const current = totals.get(behaviour) ?? { sum: 0, count: 0 };
    current.sum += score;
    current.count += 1;
    totals.set(behaviour, current);
  };

  for (const question of questions) {
    // Multiple choice records its answer-key share and no field outcomes.
    if (question.type === "multiple_choice") continue;
    const outcome = scoredOutcome(question);
    // Unscored / failed / unanswered Questions contribute no field outcomes;
    // the 0-rule counts them 0 in the result, not as invented behaviour gaps.
    if (!outcome) continue;
    const parsed = parseStoredResult(outcome.resultJson);
    if (parsed) {
      for (const field of [...(parsed.fieldResults ?? []), ...(parsed.promptFieldResults ?? [])]) {
        if (field.elicited === false) continue;
        if (typeof field.score !== "number" || !Number.isFinite(field.score)) continue;
        const behaviour = behaviourForField(field);
        if (behaviour) add(behaviour, field.score);
      }
    }
    let tokenScore = outcome.tokenScore;
    if (tokenScore === null || tokenScore === undefined) {
      const tokenDimension = parsed?.dimensions?.find((dimension) => dimension.dimension === "token_efficiency");
      tokenScore = tokenDimension?.score ?? null;
    }
    if (typeof tokenScore === "number" && Number.isFinite(tokenScore)) add("Token efficiency", tokenScore);
  }

  return ASSESSMENT_BEHAVIOURS.flatMap((behaviour) => {
    const entry = totals.get(behaviour);
    if (!entry || entry.count === 0) return [];
    return [{ behaviour, score: roundOneDecimal(entry.sum / entry.count) }];
  });
}

function feedbackPoints(
  scores: readonly BehaviourScore[],
  kind: "strength" | "gap",
): AssessmentReportFeedbackPoint[] {
  const copy = (behaviour: AssessmentBehaviour) => BEHAVIOUR_COPY[behaviour][kind];
  return scores.map((entry) => ({
    behaviour: entry.behaviour,
    score: entry.score,
    lead: copy(entry.behaviour).lead,
    detail: copy(entry.behaviour).detail,
  }));
}

// ---------------------------------------------------------------------------
// Recommended courses
// ---------------------------------------------------------------------------

function recommendCourses(args: {
  gaps: readonly AssessmentReportFeedbackPoint[];
  questions: readonly AssessmentAttemptQuestionResult[];
  composition: AssessmentReportComposition;
  catalogue: readonly CourseCatalogueEntry[];
}): AssessmentReportCourse[] {
  const chosen: CourseCatalogueEntry[] = [];
  const add = (entry: CourseCatalogueEntry | undefined) => {
    if (!entry || chosen.length >= 3) return;
    if (chosen.some((existing) => existing.slug === entry.slug)) return;
    chosen.push(entry);
  };
  const matching = (behaviour: AssessmentBehaviour) => {
    const tags = BEHAVIOUR_COURSE_TAGS[behaviour];
    return args.catalogue.filter((entry) => tags.includes(entry.behaviour));
  };

  // First pass: one course per gap, worst gap first, so three gaps spread across
  // three behaviours rather than three courses for the first gap.
  const gapBehaviours = args.gaps.map((gap) => gap.behaviour);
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
  // Multiple choice below full marks maps to the catalogue's own MCQ course; the
  // six-behaviour rollup deliberately records no invented feedback for it.
  const mcqBelowFull =
    args.composition.multipleChoice > 0 &&
    args.questions.some((question) => question.type === "multiple_choice" && (question.value ?? 0) < 100);
  if (chosen.length < 3 && mcqBelowFull) {
    add(args.catalogue.find((entry) => entry.behaviour === MCQ_COURSE_BEHAVIOUR));
  }

  return chosen.map((entry) => ({
    slug: entry.slug,
    name: entry.name,
    level: entry.level,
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
  /** Resolved catalogue entries; defaults to the one approved catalogue. */
  courses?: readonly CourseCatalogueEntry[];
}

function makeupFor(composition: AssessmentReportComposition): AssessmentReportMakeup {
  const weighted = composition.singlePrompt + composition.conversation;
  if (composition.multipleChoice > 0 && weighted > 0) return "mixed";
  return composition.multipleChoice > 0 ? "mcq" : "weighted";
}

function attemptTotalFor(input: AssessmentAttemptResultInput): number {
  const policy = input.attempt.attemptPolicy;
  const attemptNumber = input.attempt.attemptNumber;
  if (policy.unlimitedAttempts) return Math.max(attemptNumber, input.attemptScores.length);
  return Math.max(policy.maxAttempts, attemptNumber);
}

function resolveAttemptScore(input: AssessmentAttemptResultInput): number | null {
  if (input.resultState !== "completed") return null;
  if (typeof input.score === "number" && Number.isFinite(input.score)) return roundOneDecimal(input.score);
  const total = input.questions.length;
  if (total === 0) return 0;
  return roundOneDecimal(mean(input.questions.map((question) => question.value ?? 0)));
}

function resolveAttemptState(input: AssessmentAttemptResultInput): AssessmentReportState {
  if (input.resultState === "in_progress") return "incomplete";
  return input.resultState === "scoring" ? "scoring" : "completed";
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

function buildDimensions(args: {
  input: AssessmentAttemptResultInput;
  makeup: AssessmentReportMakeup;
  weights: DimensionWeights;
  comparison: AssessmentReportComparison | null;
}): AssessmentReportDimension[] {
  const { input } = args;
  if (args.makeup === "mcq") return [];
  const questions = input.questions;
  const total = questions.length;
  if (total === 0) return [];
  const mcqQuestions = questions.filter((question) => question.type === "multiple_choice");
  const weightedQuestions = questions.filter((question) => question.type !== "multiple_choice");
  // Peer averages exist only when the cohort has enough peer Attempts; each
  // peer dimension is read from the same-version peer Attempts' dimension scores.
  const peerAverage = (
    key: "multiple_choice" | "output" | "prompt" | "token_efficiency",
  ): number | null => {
    if (!args.comparison?.averageAvailable) return null;
    const values = input.cohort
      .filter((entry) => entry.employeeId !== input.attempt.employeeId && entry.attemptId !== input.attempt.id)
      .map((entry) => {
        const scores = entry.dimensionScores;
        if (!scores) return null;
        const value =
          key === "multiple_choice"
            ? scores.multipleChoice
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
  const dimensions: AssessmentReportDimension[] = [];
  if (mcqQuestions.length > 0) {
    const mcqScore = mean(mcqQuestions.map((question) => question.value ?? 0));
    dimensions.push({
      key: "multiple_choice",
      label: "Multiple choice",
      score: roundOneDecimal(mcqScore),
      weight: Math.round((mcqQuestions.length / total) * 100),
      peerAverage: peerAverage("multiple_choice"),
    });
  }
  const weightedShare = weightedQuestions.length / total;
  const keys: (keyof DimensionWeights)[] = ["output", "prompt", "token_efficiency"];
  for (const key of keys) {
    // Every weighted Question counts equally in the displayed dimension mean;
    // an unscored / failed / unanswered Question contributes 0 (same 0-rule).
    const perQuestion = weightedQuestions.map((question) => {
      const outcome = scoredOutcome(question);
      if (!outcome) return 0;
      const score =
        key === "output" ? outcome.outputScore : key === "prompt" ? outcome.promptScore : outcome.tokenScore;
      return typeof score === "number" && Number.isFinite(score) ? score : 0;
    });
    dimensions.push({
      key,
      label: ASSESSMENT_WEIGHT_LABELS[key],
      score: roundOneDecimal(mean(perQuestion)),
      weight: Math.round(weightedShare * (args.weights[key] ?? 0)),
      peerAverage: peerAverage(key),
    });
  }
  return dimensions;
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
  const composition: AssessmentReportComposition = {
    total: input.questions.length > 0 ? input.questions.length : input.composition.total,
    multipleChoice:
      input.questions.length > 0
        ? input.questions.filter((question) => question.type === "multiple_choice").length
        : input.composition.multipleChoice,
    singlePrompt:
      input.questions.length > 0
        ? input.questions.filter((question) => question.type === "open_ended").length
        : input.composition.singlePrompt,
    conversation:
      input.questions.length > 0
        ? input.questions.filter((question) => question.type === "conversation").length
        : input.composition.conversation,
  };
  const makeup = makeupFor(composition);
  const state = resolveAttemptState(input);
  const attemptNumber = input.attempt.attemptNumber;
  const attemptTotal = attemptTotalFor(input);
  const attemptLabel = `Attempt ${attemptNumber} of ${attemptTotal}`;
  const aggregation = input.finalScoreContext.aggregation ?? input.attempt.attemptPolicy.attemptAggregation;
  const aggregationLabel = AGGREGATION_CONTEXT_LABELS[aggregation];
  const attemptScore = state === "completed" ? resolveAttemptScore(input) : null;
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

  const questionsFinished = input.questions.filter(isQuestionFactsDone).length;
  const questionsScored = input.questions.filter(isQuestionScored).length;
  const zeroIds = new Set<number>([
    ...input.countedAsZeroQuestionIds,
    ...input.questions.filter((question) => question.countedAsZero).map((question) => question.questionId),
  ]);
  const zeroFlag = state === "completed" && (input.zeroFlag || zeroIds.size > 0);
  const zeroQuestionCount = state === "completed" ? zeroIds.size : 0;
  const unscoredZeroCount =
    state === "completed"
      ? input.questions.filter((question) => zeroIds.has(question.questionId) && !isQuestionScored(question)).length
      : 0;

  // Learner label only when the pinned version has ≥1 weighted Question.
  const hasWeightedQuestions = composition.singlePrompt + composition.conversation > 0;
  const learnerLabel = state === "completed" && hasWeightedQuestions && attemptScore !== null
    ? learnerLabelFor(attemptScore)
    : null;
  const labelAvailable = hasWeightedQuestions;
  const labelUnavailable = !hasWeightedQuestions && state === "completed"
    ? "A learner label is shown only when the Assessment has at least one weighted Question. This Multiple choice-only Assessment shows a score and no label; the label is not a qualification."
    : null;

  const comparison = state === "completed" ? buildComparison(attemptScore, input) : null;
  const weights = input.version.snapshot.weights ?? DEFAULT_ASSESSMENT_WEIGHTS;
  const dimensions = state === "completed" ? buildDimensions({ input, makeup, weights, comparison }) : [];
  const weightingLine = dimensions.length > 0
    ? dimensions.map((dimension) => `${dimension.label} ${dimension.weight}%`).join(" · ")
    : null;
  const breakdownUnavailable = state === "completed" && dimensions.length === 0
    ? "The score is the answer-key share across all Questions. There are no weighted dimension rows for this Assessment, so no dimension breakdown is shown."
    : null;

  const behaviourScores = state === "completed" ? rollupBehaviours(input.questions) : [];
  const strengthScores = behaviourScores
    .filter((entry) => entry.score >= BEHAVIOUR_STRENGTH_THRESHOLD)
    .sort((left, right) => right.score - left.score || ASSESSMENT_BEHAVIOURS.indexOf(left.behaviour) - ASSESSMENT_BEHAVIOURS.indexOf(right.behaviour));
  const gapScores = behaviourScores
    .filter((entry) => entry.score < BEHAVIOUR_STRENGTH_THRESHOLD)
    .sort((left, right) => left.score - right.score || ASSESSMENT_BEHAVIOURS.indexOf(left.behaviour) - ASSESSMENT_BEHAVIOURS.indexOf(right.behaviour));
  const strengths = state === "completed" ? feedbackPoints(strengthScores, "strength") : [];
  const gaps = state === "completed" ? feedbackPoints(gapScores, "gap") : [];

  let feedbackEmpty: string | null = null;
  if (state === "completed" && behaviourScores.length === 0) {
    feedbackEmpty =
      composition.multipleChoice === composition.total && composition.total > 0
        ? "Multiple choice Questions are scored against the answer key and do not record rubric field outcomes, so there is no behaviour feedback for this Attempt."
        : "This Attempt has no stored field outcomes, so there is no behaviour feedback.";
  }

  const catalogue = options.courses ?? COURSE_CATALOGUE;
  const courses = state === "completed"
    ? recommendCourses({ gaps, questions: input.questions, composition, catalogue })
    : [];

  const zeroNote =
    state === "completed" && unscoredZeroCount > 0
      ? `Includes ${unscoredZeroCount} ${plural(unscoredZeroCount, "Question")} that counted as 0 in this Attempt's result. The Session keeps its own state (No score / Assessment failed / Scoring in progress); the result simply includes the 0.`
      : null;
  const scoredConversation = input.questions.some(
    (question) => question.type === "conversation" && isQuestionScored(question),
  );
  const conversationNote =
    state === "completed" && scoredConversation
      ? "Conversation scoring is evidence-based and not calibrated yet; it is included in this result."
      : null;
  const feedbackNote =
    state === "completed" && unscoredZeroCount > 0 && questionsScored > 0
      ? questionsScored === 1
        ? "Feedback is based on the Question that was scored."
        : `Feedback is based on the ${questionsScored} Questions that were scored.`
      : null;
  const strengthsEmpty =
    state === "completed" && behaviourScores.length > 0 && strengths.length === 0
      ? "No behaviour reached the strength threshold in this Attempt."
      : null;
  const gapsEmpty =
    state === "completed" && behaviourScores.length > 0 && gaps.length === 0
      ? "No behaviour fell below the strength threshold in this Attempt."
      : null;
  const coursesEmpty =
    state === "completed" && courses.length === 0 ? "No recommended courses for this Attempt." : null;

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
    notes: {
      zero: zeroNote,
      conversation: conversationNote,
      breakdownUnavailable,
      labelUnavailable,
      feedback: feedbackNote,
      feedbackEmpty,
      strengthsEmpty,
      gapsEmpty,
      coursesEmpty,
    },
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
