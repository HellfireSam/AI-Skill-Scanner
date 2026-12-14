/**
 * Pure Assessment rules (T-R1-242).
 *
 * The Assessment owns the scoring weights and the Attempt policy that used to be
 * authored per Question (docs/specs/assessment-owned-scoring-and-attempt-policy.md).
 * Everything here is dependency-free so the rules are unit-testable without a
 * database: the save and publish paths call these, and the builder renders the
 * same validation.
 */

import {
  ASSESSMENT_REPORT_AREAS,
  ASSESSMENT_RESULT_RULE,
  clampMaxAttempts,
  DEFAULT_ASSESSMENT_TIME_LIMIT_SECONDS,
  DEFAULT_ATTEMPT_POLICY,
  isWeightedQuestionType,
  MAX_ASSESSMENT_TIME_LIMIT_SECONDS,
  MIN_ASSESSMENT_TIME_LIMIT_SECONDS,
  normaliseAttemptAggregation,
  type AssessmentReportArea,
  type AssessmentReportGranularity,
  type AssessmentResultRule,
  type AssessmentVersionSnapshot,
  type AttemptPolicy,
  type DimensionWeights,
  type QuestionType,
} from "./types";

/**
 * The assessment-wide default split (T-R1-242 round 3): Deliverable 45,
 * Prompting 45, Token Efficiency 10. Whole percentages that total 100.
 */
export const DEFAULT_ASSESSMENT_WEIGHTS: DimensionWeights = {
  output: 45,
  prompt: 45,
  token_efficiency: 10,
};

/** The three weighted dimensions' product labels (the T-R1-273 vocabulary). */
export const ASSESSMENT_WEIGHT_LABELS: Record<keyof DimensionWeights, string> = {
  output: "Deliverable",
  prompt: "Prompting",
  token_efficiency: "Token Efficiency",
};

/** One short line per dimension, shared by the builder plates and the Publish summary. */
export const ASSESSMENT_WEIGHT_DESCRIPTIONS: Record<keyof DimensionWeights, string> = {
  output: "Assesses the agent's final output — the Submission.",
  prompt: "Assesses how the examinee prompted the agent across the Turns.",
  token_efficiency: "Assesses token usage against the target.",
};

export const ASSESSMENT_WEIGHT_KEYS: (keyof DimensionWeights)[] = ["output", "prompt", "token_efficiency"];

export type AssessmentWeightKey = keyof DimensionWeights;

/** The Attempt policy default for a new Assessment: one attempt, highest score. */
export const DEFAULT_ASSESSMENT_ATTEMPT_POLICY: AttemptPolicy = { ...DEFAULT_ATTEMPT_POLICY };

/** True when a Question type the assessment weights apply to (both weighted types). */
export function isWeightedQuestion(type: QuestionType): boolean {
  return isWeightedQuestionType(type);
}

/** True when the Assessment has at least one Question the weights apply to. */
export function hasWeightedQuestions(questions: { type: QuestionType }[]): boolean {
  return questions.some((question) => isWeightedQuestion(question.type));
}

/** The current integer total of the split (the ruler and the Publish summary show it). */
export function assessmentWeightTotal(weights: DimensionWeights): number {
  return ASSESSMENT_WEIGHT_KEYS.reduce((sum, key) => sum + (weights[key] ?? 0), 0);
}

/**
 * Validate the assessment-wide split: each weight is a whole percentage 0–100 and
 * the three total exactly 100. Mirrors the shipped Scoring-dimensions refusal.
 */
export function validateAssessmentWeights(weights: DimensionWeights): { ok: boolean; error?: string } {
  for (const key of ASSESSMENT_WEIGHT_KEYS) {
    const value = weights[key];
    if (!Number.isInteger(value) || value < 0 || value > 100) {
      return { ok: false, error: `${ASSESSMENT_WEIGHT_LABELS[key]} must be a whole percentage between 0 and 100.` };
    }
  }
  const total = assessmentWeightTotal(weights);
  if (total !== 100) {
    return {
      ok: false,
      error: `The dimension weights must total 100 (currently ${total}).`,
    };
  }
  return { ok: true };
}

/**
 * Coerce an untrusted (form/JSON) weight value into the Domain shape: whole
 * percentages clamped to 0–100. It never silently rescales an invalid total; the
 * validator reports that separately so the author sees the refusal.
 */
export function normaliseAssessmentWeights(raw: Partial<DimensionWeights> | null | undefined): DimensionWeights {
  const clamp = (value: unknown, fallback: number): number => {
    const numeric = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(numeric)) return fallback;
    return Math.min(100, Math.max(0, Math.round(numeric)));
  };
  return {
    output: clamp(raw?.output, DEFAULT_ASSESSMENT_WEIGHTS.output),
    prompt: clamp(raw?.prompt, DEFAULT_ASSESSMENT_WEIGHTS.prompt),
    token_efficiency: clamp(raw?.token_efficiency, DEFAULT_ASSESSMENT_WEIGHTS.token_efficiency),
  };
}

/** The DimensionWeights envelope from the three stored Assessment columns. */
export function assessmentWeightsFromColumns(row: {
  outputWeight: number;
  promptWeight: number;
  tokenEfficiencyWeight: number;
}): DimensionWeights {
  return {
    output: row.outputWeight,
    prompt: row.promptWeight,
    token_efficiency: row.tokenEfficiencyWeight,
  };
}

/** Coerce an untrusted Attempt policy into the Domain shape. */
export function normaliseAssessmentAttemptPolicy(
  raw: Partial<AttemptPolicy> | null | undefined,
): AttemptPolicy {
  return {
    maxAttempts: clampMaxAttempts(raw?.maxAttempts),
    unlimitedAttempts: raw?.unlimitedAttempts === true,
    attemptAggregation: normaliseAttemptAggregation(raw?.attemptAggregation),
  };
}

/** Validate the Attempt policy: a typed maximum (or Unlimited) and one of the four aggregations. */
export function validateAssessmentAttemptPolicy(policy: AttemptPolicy): { ok: boolean; error?: string } {
  if (!policy.unlimitedAttempts) {
    if (!Number.isInteger(policy.maxAttempts) || policy.maxAttempts < 0) {
      return { ok: false, error: "Maximum attempts must be a whole number of 0 or more, or Unlimited attempts." };
    }
  }
  if (!["first", "latest", "highest", "average"].includes(policy.attemptAggregation)) {
    return { ok: false, error: "The final-score aggregation must be First, Latest, Highest or Average." };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Report granularity
// ---------------------------------------------------------------------------

export interface AssessmentReportLevel {
  id: string;
  label: string;
}

/**
 * The report level options per area, in product order. The builder radio groups
 * and the normaliser share this one definition.
 */
export const ASSESSMENT_REPORT_LEVELS: Record<AssessmentReportArea, AssessmentReportLevel[]> = {
  score: [
    { id: "overall", label: "Overall score" },
    { id: "dimension", label: "Scores by dimension" },
    { id: "field", label: "Scores by rubric field" },
  ],
  assessor: [
    { id: "rationale", label: "Rationale" },
    { id: "criteria", label: "Scoring criteria" },
    { id: "instructions", label: "Assessor instructions" },
  ],
  tips: [
    { id: "none", label: "No tips" },
    { id: "overall", label: "Overall tip" },
    { id: "dimension", label: "Tips per dimension" },
    { id: "field", label: "Tips per field" },
  ],
  courses: [
    { id: "none", label: "No courses" },
    { id: "field", label: "Course per rubric field" },
    { id: "overall", label: "One overall course" },
  ],
  peer_performance: [
    { id: "none", label: "No comparison" },
    { id: "overall", label: "Overall" },
    { id: "dimension", label: "Per dimension" },
    { id: "field", label: "Per field" },
  ],
};

/** The product default in the confirmed proposal: the Question-level report. */
export const DEFAULT_ASSESSMENT_REPORT_GRANULARITY: AssessmentReportGranularity = {
  score: "dimension",
  assessor: "rationale",
  tips: "field",
  courses: "none",
  peer_performance: "overall",
};

/** Coerce a stored/JSON report-granularity value to the Domain shape. */
export function normaliseReportGranularity(raw: unknown): AssessmentReportGranularity {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const result = { ...DEFAULT_ASSESSMENT_REPORT_GRANULARITY };
  for (const area of ASSESSMENT_REPORT_AREAS) {
    const value = source[area];
    const levels = ASSESSMENT_REPORT_LEVELS[area];
    if (typeof value === "string" && levels.some((level) => level.id === value)) {
      result[area] = value;
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Assessment time limit, due date and the frozen snapshot defaults
// ---------------------------------------------------------------------------

/** True when the value is a whole number of seconds inside the accepted 5–180 minute range. */
export function isValidAssessmentTimeLimit(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MIN_ASSESSMENT_TIME_LIMIT_SECONDS &&
    value <= MAX_ASSESSMENT_TIME_LIMIT_SECONDS
  );
}

/**
 * Validate the required Assessment time limit: present, a whole number of seconds
 * between 5 minutes (300 s) and 3 hours (10800 s). There is no "No limit" option.
 */
export function validateAssessmentTimeLimit(value: unknown): { ok: boolean; error?: string } {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
    return {
      ok: false,
      error: "The Assessment needs a time limit in whole seconds between 5 minutes and 3 hours.",
    };
  }
  if (!isValidAssessmentTimeLimit(value)) {
    return {
      ok: false,
      error: `The Assessment time limit must be between 5 and 180 minutes (${MIN_ASSESSMENT_TIME_LIMIT_SECONDS}–${MAX_ASSESSMENT_TIME_LIMIT_SECONDS} seconds).`,
    };
  }
  return { ok: true };
}

/** Coerce an untrusted value to the accepted range, falling back to the 30-minute default. */
export function normaliseAssessmentTimeLimit(raw: unknown): number {
  const numeric = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(numeric)) return DEFAULT_ASSESSMENT_TIME_LIMIT_SECONDS;
  return Math.min(MAX_ASSESSMENT_TIME_LIMIT_SECONDS, Math.max(MIN_ASSESSMENT_TIME_LIMIT_SECONDS, Math.round(numeric)));
}

function isRealCalendarDate(value: string): boolean {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * Coerce a stored/snapshot due date to `YYYY-MM-DD` or null. The due date is
 * display-only; an unparseable value resolves to no due date rather than guessing.
 */
export function normaliseAssessmentDueDate(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (value === "") return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && isRealCalendarDate(value) ? value : null;
}

/** Validate an authored due date: empty/null or a real `YYYY-MM-DD` calendar date. */
export function validateAssessmentDueDate(
  value: unknown,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value !== "string") {
    return { ok: false, error: "The due date must be a date in YYYY-MM-DD form, or empty." };
  }
  const trimmed = value.trim();
  if (trimmed === "") return { ok: true, value: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed) || !isRealCalendarDate(trimmed)) {
    return { ok: false, error: "The due date must be a real date in YYYY-MM-DD form." };
  }
  return { ok: true, value: trimmed };
}

/**
 * Resolve a stored published snapshot to the current shape. Snapshots published
 * before the Assessment-level time limit and due date carry neither field: they
 * resolve the 30-minute default, no due date and `equal-question@1`, and nothing
 * historical is rewritten.
 */
export function normaliseAssessmentVersionSnapshot(raw: unknown): AssessmentVersionSnapshot {
  const snapshot = (raw && typeof raw === "object" ? raw : {}) as Partial<AssessmentVersionSnapshot>;
  const timeLimitSeconds = isValidAssessmentTimeLimit(snapshot.timeLimitSeconds)
    ? snapshot.timeLimitSeconds
    : DEFAULT_ASSESSMENT_TIME_LIMIT_SECONDS;
  const resultRule: AssessmentResultRule = ASSESSMENT_RESULT_RULE;
  return {
    ...(snapshot as AssessmentVersionSnapshot),
    timeLimitSeconds,
    dueDate: normaliseAssessmentDueDate(snapshot.dueDate),
    resultRule,
  };
}

// ---------------------------------------------------------------------------
// Publish readiness
// ---------------------------------------------------------------------------

export interface AssessmentPublishInput {
  /** The Questions in delivery order, with whether each is Ready. */
  questions: { title: string; ready: boolean }[];
  weights: DimensionWeights;
  /** True when at least one weighted Question is present. */
  hasWeightedQuestions: boolean;
  /** The required Assessment-level time limit in seconds (300–10800). */
  timeLimitSeconds: number;
}

/**
 * The one Publish gate shared by the button, the API and the Publish summary.
 * Returns the first blocking reason or null when the Assessment may publish.
 */
export function assessmentPublishBlocker(input: AssessmentPublishInput): string | null {
  if (input.questions.length === 0) return "Add at least one Question before publishing.";
  const notReady = input.questions.filter((question) => !question.ready);
  if (notReady.length > 0) {
    return notReady.length === 1
      ? `1 Question is not ready: ${notReady[0].title}.`
      : `${notReady.length} Questions are not ready.`;
  }
  if (input.hasWeightedQuestions) {
    const validation = validateAssessmentWeights(input.weights);
    if (!validation.ok) return validation.error ?? "The scoring weights are invalid.";
  }
  const timeLimit = validateAssessmentTimeLimit(input.timeLimitSeconds);
  if (!timeLimit.ok) return timeLimit.error ?? "The Assessment time limit is invalid.";
  return null;
}
