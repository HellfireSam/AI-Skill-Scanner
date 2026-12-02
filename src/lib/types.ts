export type QuestionType = "open_ended" | "multiple_choice";

export type Dimension =
  | "output"
  | "prompt"
  | "token_efficiency"
  | "time_spent"
  | "execution_time";

export const DIMENSIONS: Dimension[] = [
  "output",
  "prompt",
  "token_efficiency",
  "time_spent",
  "execution_time",
];

export const DIMENSION_LABELS: Record<Dimension, string> = {
  output: "Output Scoring",
  prompt: "Prompt Scoring",
  token_efficiency: "Token Efficiency",
  time_spent: "Time Spent",
  execution_time: "Execution Time",
};

export const DIMENSION_SHORT: Record<Dimension, string> = {
  output: "Output",
  prompt: "Prompt",
  token_efficiency: "Tokens",
  time_spent: "Write time",
  execution_time: "Exec time",
};

export type FieldKind = "count_at_least" | "count_at_most" | "boolean";
export type FieldDimension = "output" | "prompt";

export const FIELD_KIND_LABELS: Record<FieldKind, string> = {
  count_at_least: "Count, higher is better",
  count_at_most: "Count, lower is better",
  boolean: "Yes / no",
};

export interface DimensionWeights {
  output: number;
  prompt: number;
  token_efficiency: number;
  time_spent: number;
  execution_time: number;
}

export const DEFAULT_WEIGHTS: Record<QuestionType, DimensionWeights> = {
  open_ended: {
    output: 35,
    prompt: 25,
    token_efficiency: 15,
    time_spent: 15,
    execution_time: 10,
  },
  multiple_choice: {
    output: 80,
    prompt: 0,
    token_efficiency: 0,
    time_spent: 20,
    execution_time: 0,
  },
};

export interface RubricField {
  key: string;
  label: string;
  description: string;
  kind: FieldKind;
  target: number;
  weight: number;
  dimension: FieldDimension;
  sortOrder: number;
}

export interface McOption {
  id: number;
  label: string;
  text: string;
  isCorrect: boolean;
  sortOrder: number;
}

export interface QuestionRecord {
  id: number;
  key: string;
  functionId: number;
  functionSlug: string;
  functionName: string;
  title: string;
  type: QuestionType;
  statement: string;
  desiredAnswer: string;
  timeLimitSeconds: number;
  nRuns: number;
  dimensionWeights: DimensionWeights;
  configHash: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  fields: RubricField[];
  options: McOption[];
}

/** A developer-owned Test Case: the material an examinee's prompt is run against. */
export interface DeveloperTestCase {
  id: string;
  label: string;
  input: string;
  goldenAnswer: string;
}

/** Developer-owned manifest: what the Judging Pipeline can score and its budgets. */
export interface QuestionManifest {
  key: string;
  version: number;
  supportedFields: string[];
  tokenBudget: number;
  executionBudgetMs: number;
  agent: { name: string; description: string };
  testCases: DeveloperTestCase[];
  /** Conversation only: path to golden-script.json. */
  goldenScript?: string;
}

/** The Harness Profile: how the Agent Under Test is configured and limited. */
export interface HarnessModel {
  id: string;
  temperature: number;
  topP?: number;
  maxTokens: number;
  reasoningEffort?: string;
}

export interface HarnessLimits {
  maxTurns: number;
  maxTokensPerTurn: number;
  maxSessionTokens: number;
  maxFileBytes: number;
  maxSteps: number;
}

export interface HarnessProfile {
  version: number;
  /** `null` for Open-Ended Prompt: the examinee's prompt stays in the system role. */
  systemPrompt: string | null;
  templateVariables: string[];
  model: HarnessModel;
  skills: string[];
  limits: HarnessLimits;
}

/** Loaded developer-owned material for one Question Key. */
export interface DeveloperMaterial {
  manifest: QuestionManifest;
  harness: HarnessProfile;
  /** Hash of the Harness Profile; folded into the question config hash. */
  harnessHash: string;
  /** Hash of the judging material: manifest, judge.py, cases and shared helpers. */
  materialHash: string;
  dir: string;
  judgePath: string;
}

export interface FieldJudgement {
  value: number | boolean;
  evidence: string;
}

export interface TokenUsage {
  input: number;
  output: number;
  total: number;
}

/** Recorded/run output for one Open-Ended Turn (the legacy pipeline response shape). */
export interface AttemptRunResult {
  protocolVersion: number;
  ok: boolean;
  error?: string;
  agentOutput?: string;
  outputValues?: Record<string, FieldJudgement>;
  promptValues?: Record<string, FieldJudgement>;
  tokens?: TokenUsage;
  agentDurationMs?: number;
  judgeDurationMs?: number;
  model?: string;
  warnings?: string[];
}

export interface FieldResult {
  key: string;
  label: string;
  description: string;
  dimension: FieldDimension;
  kind: FieldKind;
  target: number;
  weight: number;
  value: number | boolean | null;
  evidence: string;
  score: number | null;
}

export interface DimensionScore {
  dimension: Dimension;
  label: string;
  score: number | null;
  weight: number;
  applicable: boolean;
  basis: string;
}

export type ProficiencyBand = "Developing" | "Proficient" | "Advanced";

export interface McResultDetail {
  options: McOption[];
  selectedOptionIds: number[];
  correctOptionIds: number[];
  correct: boolean;
}

export interface EvaluationResult {
  questionKey: string;
  questionTitle: string;
  type: QuestionType;
  prompt: string | null;
  agentOutput: string | null;
  model: string | null;
  tokens: TokenUsage | null;
  agentDurationMs: number | null;
  judgeDurationMs: number | null;
  timeSpentMs: number;
  timeLimitSeconds: number;
  dimensions: DimensionScore[];
  weightedTotal: number | null;
  band: ProficiencyBand | null;
  fieldResults: FieldResult[];
  promptFieldResults: FieldResult[];
  mc: McResultDetail | null;
  warnings: string[];
  preview: boolean;
  evaluatedAt: string;
}

export interface ValidationCaseResult {
  testCaseId: string;
  label: string;
  passed: boolean;
  agentOutput: string | null;
  fields: FieldResult[];
  promptFields: FieldResult[];
  tokens: TokenUsage | null;
  /** Exact model string the provider reported for this case (null when it failed before a call). */
  model: string | null;
  error: string | null;
}

export type ValidationStatus = "queued" | "running" | "passed" | "failed";

/** The four inputs a Validation covers; Ready drops when any of them changes. */
export interface ValidationFingerprint {
  configHash: string;
  /** Hash of the developer material the Validation covered. */
  materialHash: string;
  /** Harness Profile version the Validation covered (ADR-0013). */
  harnessVersion: number | null;
  /** Model string the Validation ran with; Ready drops when it changes. */
  modelId: string | null;
}

/** A settled Validation outcome: the shared shape written to the run row. */
export interface SettledValidationResult extends ValidationFingerprint {
  passed: boolean;
  results: ValidationCaseResult[];
}

/** Shown while the worker owns a validation run. */
export const VALIDATION_IN_PROGRESS_REASON =
  "Validation is in progress — the worker is replaying the Golden Answer through the harness and Judging Pipeline.";

export function isValidationInFlight(status: ValidationStatus | null | undefined): boolean {
  return status === "queued" || status === "running";
}

export function isValidationSettled(status: ValidationStatus | null | undefined): boolean {
  return status === "passed" || status === "failed";
}

export interface ValidationRecord extends ValidationFingerprint {
  id: number;
  questionId: number;
  /** Lifecycle of one validation run; only `passed`/`failed` settle Ready. */
  status: ValidationStatus;
  passed: boolean;
  results: ValidationCaseResult[];
  /** Set when a queued run terminally fails before producing case results. */
  error: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface Readiness {
  status: "ready" | "not_ready";
  reason: string;
  material: DeveloperMaterial | null;
  validation: ValidationRecord | null;
}

export interface FunctionSummary {
  slug: string;
  name: string;
  attempts: number;
  employees: number;
  assessed: number;
  avgTotal: number | null;
  bands: Record<ProficiencyBand, number>;
}
