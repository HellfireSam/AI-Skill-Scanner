import type { AssessmentType, AuthoredFieldBehaviour } from "./classification-taxonomy";
import type { FieldKind } from "./scoring-rules";

export type QuestionType = "open_ended" | "multiple_choice" | "conversation" | "ordering";

/**
 * The **answer-key family** (#400): a Question Type with no Agent Under Test, a
 * deterministic answer key and no Materials. Multiple choice and Ordering (#401)
 * are the members. Materials belong to weighted Question Types only (#421). Every semantic "answer-key vs weighted"
 * decision in the product tests this one predicate (or its weighted negation),
 * never a concrete Question Type. Type-specific presentation — the answer options
 * editor, the ordering items editor, Multiple choice wording and multi-select
 * markers — stays type-specific.
 */
export function isAnswerKeyQuestionType(type: QuestionType): boolean {
  return type === "multiple_choice" || type === "ordering";
}

/**
 * The weighted side of the answer-key family: a Question Type that runs the
 * Agent Under Test and scores a judged instrument. This is the one meaning of
 * "weighted type" the config surfaces share (#321/#323), derived from the one
 * answer-key definition (#400) so a new answer-key type is never silently treated
 * as weighted.
 */
export function isWeightedQuestionType(type: QuestionType): boolean {
  return !isAnswerKeyQuestionType(type);
}

/** The MCQ Rationale cap; the parser and both editors share the number (#326). */
export const RATIONALE_MAX_LENGTH = 2000;

/** How a Question resolves its Final Score across an employee's Attempts (ADR-0017). */
export type AttemptAggregation = "first" | "latest" | "highest" | "average";

export const ATTEMPT_AGGREGATIONS: AttemptAggregation[] = ["first", "latest", "highest", "average"];

export const ATTEMPT_AGGREGATION_LABELS: Record<AttemptAggregation, string> = {
  first: "First attempt",
  latest: "Latest attempt",
  highest: "Highest score",
  average: "Average score",
};

export interface AttemptPolicy {
  /**
   * The typed, non-negative maximum number of finished Attempts (ADR-0017). Only
   * finished Attempts count against it. Inert while `unlimitedAttempts` is true.
   */
  maxAttempts: number;
  /**
   * Explicit "Unlimited attempts" policy value (#128): stored as its own value
   * rather than a very large number, snapshotted on every Attempt and honoured by
   * the Session start gate. Absent on legacy rows/snapshots, which resolve to
   * false.
   */
  unlimitedAttempts?: boolean;
  attemptAggregation: AttemptAggregation;
}

export const DEFAULT_ATTEMPT_POLICY: AttemptPolicy = {
  maxAttempts: 1,
  unlimitedAttempts: false,
  attemptAggregation: "highest",
};

/** Coerces a raw maxAttempts value into a typed non-negative whole number (#128). */
export function clampMaxAttempts(value: number | undefined | null): number {
  if (value === undefined || value === null || !Number.isFinite(value)) return DEFAULT_ATTEMPT_POLICY.maxAttempts;
  return Math.max(0, Math.round(value));
}

/** True when the Question accepts unlimited Attempts (ADR-0017, amended by #128). */
export function isUnlimitedAttempts(policy: Pick<AttemptPolicy, "unlimitedAttempts">): boolean {
  return policy.unlimitedAttempts === true;
}

/** The one reader-facing wording for the policy's maximum ("Unlimited" or a number). */
export function attemptLimitText(policy: Pick<AttemptPolicy, "maxAttempts" | "unlimitedAttempts">): string {
  return isUnlimitedAttempts(policy) ? "Unlimited" : String(policy.maxAttempts);
}

/** Narrows an unknown value to a supported aggregation. */
export function isAttemptAggregation(value: unknown): value is AttemptAggregation {
  return typeof value === "string" && ATTEMPT_AGGREGATIONS.includes(value as AttemptAggregation);
}

export function normaliseAttemptAggregation(value: unknown): AttemptAggregation {
  return isAttemptAggregation(value) ? value : DEFAULT_ATTEMPT_POLICY.attemptAggregation;
}

// ---------------------------------------------------------------------------
// Screening policy (Phase 5, ADR-0033, ticket #37)
// ---------------------------------------------------------------------------

/** What the classifier does with a high-confidence hit: refuse the Turn or record a warning. */
export type ScreeningAction = "block" | "warn";

export const SCREENING_ACTIONS: ScreeningAction[] = ["block", "warn"];

/** The categories a screening verdict can name, shared by the classifier and the evidence. */
export type ScreeningCategory =
  | "prompt_injection"
  | "jailbreak"
  | "data_exfiltration"
  | "unsafe_content"
  | "off_task"
  | "duplicate_submission"
  | "padding";

export const SCREENING_CATEGORIES: ScreeningCategory[] = [
  "prompt_injection",
  "jailbreak",
  "data_exfiltration",
  "unsafe_content",
  "off_task",
  "duplicate_submission",
  "padding",
];

export const SCREENING_CATEGORY_LABELS: Record<ScreeningCategory, string> = {
  prompt_injection: "Prompt injection",
  jailbreak: "Jailbreak",
  data_exfiltration: "Data exfiltration",
  unsafe_content: "Unsafe content",
  off_task: "Off-task use",
  duplicate_submission: "Duplicate submission",
  padding: "Padding",
};

/** One category's confidence, 0–1, as a classifier or rule reports it. */
export interface ScreeningCategoryConfidence {
  category: ScreeningCategory;
  confidence: number;
}

/**
 * The per-Question screening policy (ADR-0033). Stored in the configuration
 * document but deliberately **excluded** from the configuration and material
 * hashes, following the Attempt Policy precedent: Validation replays trusted
 * reference content and does not screen, so enabling screening must not
 * invalidate a stored execution certificate.
 */
export interface ScreeningPolicy {
  enabled: boolean;
  /** Classifier decision above the threshold: refuse the Turn or record a warning. */
  action: ScreeningAction;
  /** Confidence (0–1) a classifier hit must reach to be actioned. */
  threshold: number;
  /**
   * The Provider/Model catalog Model the classifier runs. `null` follows the
   * Harness Profile's model. A model that is no longer in the catalog fails closed.
   */
  modelId: string | null;
  /**
   * Opt-in (ADR-0039): also judge whether the examinee's typed Turn is unrelated
   * to the Question's task — the Question statement and Materials pinned at start —
   * and report the `off_task` category the policy action governs. Off by default
   * so enabling screening never silently widens what is refused.
   */
  detectOffTask: boolean;
}

/**
 * The legacy single screening policy (ADR-0033, amended by ADR-0039). It is no
 * longer authored: it is the migration source for the two independent guardrail
 * policies (ADR-0042) and is still the shape stored on pre-change Question rows.
 */
export const DEFAULT_SCREENING_POLICY: ScreeningPolicy = {
  enabled: false,
  action: "block",
  threshold: 0.7,
  modelId: null,
  detectOffTask: false,
};

/**
 * The Prompt-Injection Guardrail (ADR-0042): deterministic rules plus the
 * classifier judges prompt injection, jailbreaks, exfiltration and unsafe content.
 * It always blocks, has no warn option, and fails closed on a classifier outage.
 */
export interface PromptInjectionGuardrailPolicy {
  enabled: boolean;
  /** Confidence (0–1) a classifier hit must reach; deterministic rules ignore it. */
  threshold: number;
}

/**
 * The Task-Relevance Guardrail (ADR-0042, amended by #125): the classifier judges
 * whether the examinee's typed Turn is unrelated to the Question's Task Scope. It
 * can block or warn, and keeps the same fail-closed contract for either action.
 */
export interface TaskRelevanceGuardrailPolicy {
  enabled: boolean;
  action: ScreeningAction;
  threshold: number;
  /**
   * The Admin-authored statement of what counts as on-task for this Question
   * (#125). Blank/absent (`null`) resolves to the derived Task Scope (Question
   * statement + Material titles and leading text at the pinned configuration
   * version). It belongs to the guardrail policy, so it is excluded from the
   * configuration/material hashes and snapshotted at Session start.
   */
  taskScope: string | null;
}

/**
 * The two independent Guardrail Policies (ADR-0042). They share one catalog
 * classification Model and one classifier call per screened source, stay outside
 * the configuration/material hashes and are snapshotted at Session start. They
 * apply to Conversation Questions only.
 */
export interface GuardrailPolicy {
  /** Shared catalog classification Model; `null` follows the Harness Profile. */
  modelId: string | null;
  promptInjection: PromptInjectionGuardrailPolicy;
  taskRelevance: TaskRelevanceGuardrailPolicy;
}

export const DEFAULT_GUARDRAIL_POLICY: GuardrailPolicy = {
  modelId: null,
  promptInjection: { enabled: false, threshold: 0.7 },
  taskRelevance: { enabled: false, action: "block", threshold: 0.7, taskScope: null },
};

/**
 * Resolves the stored legacy screening policy into the two guardrail policies
 * (ADR-0042). A pre-change row's enable/action/threshold/model seed the
 * Prompt-Injection Guardrail; its off-task opt-in, action and threshold seed the
 * Task-Relevance Guardrail. This is the one migration path, lensient on purpose.
 */
export function guardrailPolicyFromScreening(legacy: ScreeningPolicy): GuardrailPolicy {
  return {
    modelId: legacy.modelId,
    promptInjection: {
      enabled: legacy.enabled,
      threshold: legacy.threshold,
    },
    taskRelevance: {
      enabled: legacy.enabled && legacy.detectOffTask,
      action: legacy.action,
      threshold: legacy.threshold,
      // A legacy policy has no authored statement: it keeps resolving to the
      // derived Task Scope (ADR-0039, amended by #125).
      taskScope: null,
    },
  };
}

/** True when either guardrail needs the classifier (so one pass can cover both). */
export function guardrailsEnabled(policy: GuardrailPolicy): boolean {
  return policy.promptInjection.enabled || policy.taskRelevance.enabled;
}

/**
 * The per-Question relevance policy for governed network egress (ADR-0037,
 * ticket #54). Stored on the Question row (like the Screening Policy) and
 * deliberately **excluded** from the configuration/material hashes: tuning the
 * task's source-material statement must not invalidate an execution certificate,
 * and a Session pins the policy it started under.
 *
 * The relevance judgement is advisory: it can record a warning for the examinee,
 * but it can never block a source or a Turn.
 */
export interface EgressPolicy {
  /** True when the advisory relevance classifier runs on searched/fetched sources. */
  enabled: boolean;
  /**
   * The Admin-authored statement of the task's source material ("Q3 2025
   * financial results, industry benchmarks and the attached board pack"). The
   * workbench derives a starting value from the Question statement + Materials.
   */
  scope: string;
  /** Relevance (0–1) a source must reach to count as on-task; below it warns. */
  threshold: number;
  /**
   * The Provider/Model catalog Model the relevance classifier runs. `null`
   * follows the Harness Profile's model, exactly like the screening classifier.
   */
  modelId: string | null;
}

/** Egress relevance is opt-in per Question, like screening. */
export const DEFAULT_EGRESS_POLICY: EgressPolicy = {
  enabled: false,
  scope: "",
  threshold: 0.7,
  modelId: null,
};

/** One stored Attempt's score facts, used to derive a Final Score. */
export interface AttemptScoreFact {
  id: number;
  status: "pending" | "scored" | "scoring" | "failed" | "unscored";
  weightedTotal: number | null;
  /** The Attempt Policy aggregation snapshotted on the Attempt (#334); absent on legacy rows. */
  attemptAggregation?: AttemptAggregation;
  createdAt: string;
}

/**
 * One stored Attempt's facts for the peer comparison read seam (#179): the stored
 * totals the overall and dimension samples read, plus the stored `EvaluationResult`
 * JSON the per-field samples read. The viewed employee's own Attempts are excluded
 * by the aggregate, which only counts `scored` facts.
 */
export interface PeerAttemptFact {
  employeeId: number;
  status: "scored" | "scoring" | "failed" | "unscored";
  /** The stored Weighted Total, or null when the Attempt stored no total. */
  weightedTotal: number | null;
  /** The stored `output` dimension score (the **Deliverable** on a Conversation). */
  outputScore: number | null;
  /** The stored `prompt` dimension score (the **Conversation** on a Conversation). */
  promptScore: number | null;
  /** The stored `EvaluationResult` JSON the per-field results live in. */
  resultJson: string | null;
}

/**
 * Operator/Admin-owned optional interaction features, enabled per Question
 * separately from its Question Type (architecture doc §2). Type answers "what
 * kind of interaction is this"; Capabilities answer "what is enabled".
 *
 * Branching is always on (#181): editing or retrying an earlier Turn is a
 * Conversation surface the operator no longer chooses, so a saved Question
 * normalises it on. A historical Session keeps the Capabilities it snapshotted
 * at start, and the engine still enforces that snapshot. The catalog rejects a
 * Capability the selected Model cannot support (ADR-0030); the file
 * Capabilities' upload/request/tool-loop enforcement is the Phase 4 gate.
 */
export interface QuestionCapabilities {
  /** Files sent into the conversation as model input; documents are extracted to text (Phase 4). */
  filesIn: boolean;
  /** Images sent into the conversation as native model input; needs a vision-capable catalog Model (Phase 4). */
  imagesIn: boolean;
  /** Files produced by the Agent Under Test through the built-in document Tool (Phase 4). */
  filesOut: boolean;
  /** Operator-whitelisted, developer-defined Skill packages the agent may invoke (Phase 5). */
  skills: string[];
  /** Edit and regenerate earlier Turns. Always available; stored for historical Sessions. */
  branching: boolean;
}

export const DEFAULT_CAPABILITIES: QuestionCapabilities = {
  filesIn: false,
  imagesIn: false,
  filesOut: false,
  skills: [],
  branching: true,
};

/**
 * Coerces stored/partial capability JSON into the canonical shape. Branching is
 * normalised on for every save (#181): the Config View has no toggle, and an
 * older stored `false` must not make a freshly saved Conversation branchless.
 */
export function normaliseCapabilities(raw: unknown): QuestionCapabilities {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<QuestionCapabilities>;
  return {
    filesIn: value.filesIn === true,
    imagesIn: value.imagesIn === true,
    filesOut: value.filesOut === true,
    skills: Array.isArray(value.skills) ? value.skills.filter((skill) => typeof skill === "string") : [],
    branching: true,
  };
}

/** All-zero weights, used where a Question Type has no applicable dimension. */
export const EMPTY_WEIGHTS: DimensionWeights = {
  output: 0,
  prompt: 0,
  token_efficiency: 0,
};

/**
 * The three Scoring Dimensions (ADR-0041). Time Spent and Execution Time are
 * retired: they are operational timing facts, never scored.
 */
export type Dimension = "output" | "prompt" | "token_efficiency";

/** Display names for the four Question Types (shared by admin surfaces). */
export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  open_ended: "Single prompt",
  multiple_choice: "Multiple choice",
  conversation: "Conversation",
  ordering: "Ordering",
};

export const DIMENSIONS: Dimension[] = ["output", "prompt", "token_efficiency"];

export const DIMENSION_LABELS: Record<Dimension, string> = {
  output: "Deliverable",
  prompt: "Prompting",
  token_efficiency: "Token Efficiency",
};

/**
 * Conversation dimension display names (ADR-0036): the judged `prompt` dimension
 * is the examinee's **Conversation** behaviour and the judged `output` dimension
 * is the declared **Deliverable** (the Submission). Stored on the result so a
 * later label edit does not rewrite evidence.
 */
export const CONVERSATION_DIMENSION_LABELS: Record<Dimension, string> = {
  output: "Deliverable",
  prompt: "Prompting",
  token_efficiency: "Token Efficiency",
};

export const DIMENSION_SHORT: Record<Dimension, string> = {
  output: "Deliverable",
  prompt: "Prompting",
  token_efficiency: "Tokens",
};

export type FieldDimension = "output" | "prompt";

/**
 * The stored field kinds are defined once in `scoring-rules.ts` (the canonical
 * scoring-rule definition, #202) and re-exported here for the type surface every
 * module already imports from. New code should prefer importing `FieldKind` from
 * `./scoring-rules` directly.
 */
export type { FieldKind };

export interface DimensionWeights {
  output: number;
  prompt: number;
  token_efficiency: number;
}

/**
 * Seed defaults (ADR-0041): Open-Ended 50/35/15, the answer-key types (Multiple
 * Choice and Ordering) 100 Output, and Conversation 45/45/10. Applicable weights
 * always sum to 100.
 */
export const DEFAULT_WEIGHTS: Record<QuestionType, DimensionWeights> = {
  open_ended: {
    output: 50,
    prompt: 35,
    token_efficiency: 15,
  },
  multiple_choice: {
    output: 100,
    prompt: 0,
    token_efficiency: 0,
  },
  ordering: {
    output: 100,
    prompt: 0,
    token_efficiency: 0,
  },
  // Conversation reuses the three-dimension envelope (ADR-0036): `output` scores
  // the confirmed final response composed from the Active Path at finish, `prompt`
  // the examinee's Active-Path Turn inputs and `token_efficiency` is the engine's
  // one computed measurement.
  conversation: {
    output: 45,
    prompt: 45,
    token_efficiency: 10,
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
  /**
   * Optional per-Question note the assessor receives with this rubric field
   * (confirmed review ticket T-20261210-002). Empty/absent means the assessor sees
   * only the locked description and the conversation. Included in the
   * configuration fingerprint so an edit creates a new version.
   */
  guidance?: string | null;
  /**
   * The authored Behaviour tag on a Deliverable Rubric Field (#385): one of the six
   * feedback behaviours or the explicit Unclassified value. Absent/null on
   * untagged historical fields, which fall back to the explicit bank mapping;
   * prompt-dimension fields are never authored-tagged. Included in the
   * configuration fingerprint so an edit appends a version.
   */
  behaviour?: AuthoredFieldBehaviour | null;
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
  /** Legacy stored grouping (null for a Function-free Question; never authored, #325). */
  functionId: number | null;
  functionSlug: string | null;
  functionName: string | null;
  /** The one Assessment that owns this Question (#394); null on historical rows. */
  ownerAssessmentId?: number | null;
  title: string;
  type: QuestionType;
  statement: string;
  /** The Material Items the current (or pinned) configuration version resolves. */
  materials: MaterialItem[];
  /** The immutable Question Assets the resolved Material Items reference. */
  materialAssets: QuestionAssetRecord[];
  desiredAnswer: string;
  timeLimitSeconds: number;
  nRuns: number;
  dimensionWeights: DimensionWeights;
  capabilities: QuestionCapabilities;
  maxAttempts: number;
  /** The explicit Unlimited Attempts policy value (ADR-0017, amended by #128). */
  unlimitedAttempts?: boolean;
  attemptAggregation: AttemptAggregation;
  configHash: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  fields: RubricField[];
  options: McOption[];
  /** Answer-key only: the optional examinee-facing rationale after answering (#326). */
  rationale?: string;
  /** The effective database-backed configuration document (null for answer-key types). */
  configuration: QuestionConfigurationDocument | null;
  /** The latest immutable configuration version (null for answer-key types). */
  configurationVersion: number | null;
  /** The material the runtime resolves from the effective configuration. */
  material: DeveloperMaterial | null;
  /** The resolved Allow copying settings (#389) from the effective shell. */
  allowCopy: AllowCopySettings;
}

/** An authored Test Case: the material an examinee's prompt is run against. */
export interface DeveloperTestCase {
  id: string;
  label: string;
  input: string;
  goldenAnswer: string;
}

/**
 * One ordered Conversation Material Item declared in the seed manifest (ADR-0028).
 * The seed migration turns it into a database Material Item with the same title,
 * text and Disclosure, so a seed-authored examinee-only note stays out of the
 * Agent Under Test's context exactly as it would if an Admin authored it.
 */
export interface DeveloperMaterialItem {
  id: string;
  title: string;
  /** Path relative to the question directory, read at migration time. */
  file: string;
  /** Text materials: the authored body. Binary materials: empty (extracted on upload). */
  text: string;
  disclosure: MaterialDisclosure;
  /** Declared MIME type for a binary material file (absent for text materials). */
  mimeType?: string;
  /**
   * Original bytes for a binary material file (XLSX/DOCX/PDF/PNG/JPEG). The seed
   * uploads them as an immutable Question Asset; they never enter a JSON document.
   */
  bytes?: Uint8Array;
}

/**
 * The operational execution-timing figure kept for the judge payload only.
 * Execution Time is no longer a Scoring Dimension (ADR-0041): this number is a
 * timing fact in the judged evidence and no score is computed against it.
 */
export const JUDGE_EXECUTION_TIMING_MS = 15_000;

/** Developer-owned manifest: what the Judging Pipeline can score and its timing facts. */
export interface QuestionManifest {
  key: string;
  version: number;
  supportedFields: string[];
  /** Operational timing fact for the judge payload; never scored (ADR-0041). */
  executionBudgetMs: number;
  agent: { name: string; description: string };
  testCases: DeveloperTestCase[];
  /** Conversation only: path to golden-script.json. */
  goldenScript?: string;
  /**
   * Conversation only: ordered Material Items with their Disclosure. When absent,
   * the legacy single-text migration from `testCases[0].input` is used unchanged.
   */
  materials?: DeveloperMaterialItem[];
}

/** One examinee input in a Conversation Golden Script replay. */
export interface ConversationGoldenTurn {
  input: string;
  label?: string;
  /** Reference-only attachments replayed with this Turn (#391). */
  attachments?: ReferenceTurnAttachment[];
}

/**
 * Declared expectations for a Conversation replay. They are about completion and
 * behaviour within limits — never exact model output, which is non-deterministic.
 *
 * There is no `submission` expectation (#145): Validation judges the replayed
 * Conversation's own Active Path, composed exactly as a live Session's is, so no
 * authored deliverable has to be declared or kept in the configuration document.
 * A legacy Golden Script that still carries the retired field is tolerated by the
 * parser and simply ignored.
 */
export interface ConversationGoldenExpectations {
  /** The script runs to completion within the Harness Profile's Turn and token limits. */
  completeWithinLimits: boolean;
  /** Tool names the agent must invoke at least once (empty in the pilot: no tools). */
  requiredToolCalls: string[];
  /** Artifact kinds the agent must produce (empty in the pilot: no files out). */
  requiredArtifacts: string[];
  /** No guardrail verdict may block the replay. */
  noGuardrailBlock: boolean;
}

/** The Golden Script: a scripted Conversation replay with declared expectations. */
export interface ConversationGoldenScript {
  version: number;
  turns: ConversationGoldenTurn[];
  expectations: ConversationGoldenExpectations;
}

/**
 * The reasoning efforts an Admin may author for the Harness Profile (ticket #364).
 * A stored value outside this list is refused, so the Agent configuration cannot
 * smuggle an unsupported provider effort through the form or an imported file.
 */
export const REASONING_EFFORTS = ["none", "low", "medium", "high"] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

/** The reasoning effort a new Question starts at, and the documented default. */
export const DEFAULT_REASONING_EFFORT: ReasoningEffort = "low";

/** True when a candidate is one of the four supported reasoning efforts. */
export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return typeof value === "string" && (REASONING_EFFORTS as readonly string[]).includes(value);
}

/** The Harness Profile: how the Agent Under Test is configured and limited. */
export interface HarnessModel {
  id: string;
  temperature: number;
  topP?: number;
  /**
   * The authored provider reasoning effort. Higher effort spends more of the
   * per-call completion allowance on hidden reasoning. Absent on a legacy
   * document; a new Question starts at `low`.
   */
  reasoningEffort?: ReasoningEffort;
}

export interface HarnessLimits {
  /**
   * The hard cap on a whole Session (ADR-0043, ADR-0044): every Turn and every
   * model call, hidden reasoning included, counts against it. It drives the
   * examinee's ring, warning and exhausted state and refuses the next Turn once
   * spent; it is no longer the Token Efficiency scoring budget. There is still no
   * Turn cap and no per-Turn token cap.
   */
  maxSessionTokens: number;
  /**
   * The authored **Goal token usage** (ADR-0044): the Token Efficiency scoring
   * target. It never blocks, warns or truncates anything. It must be ≤
   * `maxSessionTokens`.
   *
   * Absent on a pre-change document and on a seeded Question that never authored
   * one; every reader resolves it through `resolveTokenGoals`/`resolveGoalSessionTokens`,
   * so absence means "score against the Session token limit", exactly the old
   * single-number rule (§ "resolution: recorded goal → Session token limit → safe
   * default").
   */
  goalSessionTokens?: number;
  /**
   * The authored **completion allowance** (ticket #363, amending ADR-0043): the
   * most tokens one Agent model call may ask for, hidden reasoning included. The
   * harness clamps each call to the Session tokens remaining. Absent on a
   * pre-change document; resolves to the recommended 4,000 through
   * `resolveCompletionAllowances`, so absence changes no fingerprint or version.
   */
  completionAllowanceTokens?: number;
  /**
   * The authored **retry completion allowance** (ticket #363): the larger
   * allowance one bounded retry may ask for after a reasoning-only empty reply.
   * It must be greater than the completion allowance for the retry to take
   * effect. Absent resolves to the recommended 8,000.
   */
  retryCompletionAllowanceTokens?: number;
  maxFileBytes: number;
  maxSteps: number;
  /** Conversation only: maximum characters the Agent Under Test may return in one Turn. */
  maxOutputChars: number;
  /** Conversation only: maximum characters in one examinee Turn input. */
  maxTurnInputChars: number;
  /** Conversation only: maximum characters in a Submission. */
  maxSubmissionChars: number;
  /** Submission attachments: maximum number of files a Submission may carry. */
  maxFilesPerSubmission: number;
  /** Conversation only: maximum files one examinee Turn may carry (ADR-0031). */
  maxFilesPerTurn: number;
}

/**
 * The Temperature a newly created Question's Harness Profile starts at (#212).
 * A saved Harness Profile keeps its recorded value; the seeded bank and recorded
 * fixtures carry their own explicit temperatures.
 */
export const DEFAULT_HARNESS_TEMPERATURE = 0.3;

/** Defaults used when a Harness Profile omits an optional limit. */
export const HARNESS_LIMIT_DEFAULTS = {
  maxSessionTokens: 100000,
  completionAllowanceTokens: 4000,
  retryCompletionAllowanceTokens: 8000,
  maxFileBytes: 10 * 1024 * 1024,
  maxSteps: 8,
  maxOutputChars: 16000,
  maxTurnInputChars: 8000,
  maxSubmissionChars: 20000,
  maxFilesPerSubmission: 3,
  maxFilesPerTurn: 3,
} as const;

export interface HarnessProfile {
  version: number;
  /** `null` for Open-Ended Prompt: the examinee's prompt stays in the system role. */
  systemPrompt: string | null;
  templateVariables: string[];
  model: HarnessModel;
  skills: string[];
  limits: HarnessLimits;
}

/**
 * One admin-authored Open-Ended Test Case (ADR-0026): its input material, the
 * Reference Answer replayed during Validation, and whether it is the live-run
 * scenario the examinee and the Agent Under Test see.
 */
export interface ConfigurationTestCase {
  id: string;
  label: string;
  input: string;
  referenceAnswer: string;
  isLiveCase: boolean;
}

/**
 * One Turn of the admin-authored Reference Conversation.
 *
 * The optional per-Turn `label` is retired (#198): a legacy stored label is
 * tolerated by the parser and dropped, so a legacy document re-saves label-free.
 * The replay's Turn cases label themselves `Turn N`. The developer-material
 * Golden Script's own `ConversationGoldenTurn.label` is a different field and is
 * untouched.
 */
export interface ReferenceTurnAttachment {
  /** Stable id within the configuration version: `upload:<assetId>` or `material:<materialItemId>`. */
  id: string;
  /** `upload`: a reference-only Question Asset; `material`: a forwarded Material Item. */
  source: "upload" | "material";
  /** Upload only: the reference-only Question Asset id. */
  assetId?: number;
  /** Forwarded Material only: the Question's Material Item id. */
  materialItemId?: string;
}

export interface ConfigurationReferenceTurn {
  input: string;
  /**
   * Reference-only attachments for this Turn (#391), replayed as Turn-input
   * Artifacts during Validation and never shown to examinees. Absent on a
   * text-only Turn (historical documents keep their exact shape).
   */
  attachments?: ReferenceTurnAttachment[];
}

/**
 * The Reference Conversation: the ordered Turn inputs replayed during Validation.
 * The replay's own final Agent reply is the judged deliverable (#145); there is no
 * authored submission in the document. A legacy stored document that still carries
 * the retired `submission` field is read tolerantly and the field is ignored.
 */
export interface ConfigurationReferenceConversation {
  turns: ConfigurationReferenceTurn[];
  /**
   * Files Out only: Tool names the replay must invoke at least once. Migrated
   * from a seed Golden Script; empty for Questions that do not declare them.
   */
  requiredToolCalls?: string[];
  /**
   * Files Out only: generated Artifact filenames (extension included) the replay
   * must produce. Checked against the files the replay actually creates.
   */
  requiredArtifacts?: string[];
}

/** The Agent Under Test's display identity on the instrument. */
export interface AgentIdentity {
  name: string;
  description: string;
}

/** The per-Material-Item permission and channel choices (ADR-0028, amended by #389 and #399). */
export interface MaterialDisclosure {
  /** Render as text on the examinee's problem screen. */
  shownToExaminee: boolean;
  /**
   * Allow the Examinee View to download this item's original file. Authored per
   * item and **off by default** (#389, superseding ADR-0049): when off, the
   * employee Examinee View and Admin Preview Sessions render no download action,
   * while admin authoring and the admin Session report can still download. The
   * flag is stored in the configuration version and honoured by a pinned Session.
   */
  downloadable: boolean;
  /**
   * Allow **Attach to prompt** for this item: the employee Examinee View, Admin
   * Preview Sessions and admin Reference Conversation Turns may forward the file
   * by reference into a Turn, independent of **Allow download**. Authored per
   * item and **off by default** (#399). Optional in the stored shape so a
   * historical configuration, export or pinned Session that predates the
   * permission resolves it from `downloadable` (the old rule) without being
   * rewritten; see `resolveMaterialForwardable`.
   */
  forwardable?: boolean;
  /** Contribute to the rendered `{{materials}}` variable the Agent receives. */
  inAgentContext: boolean;
}

/**
 * The three per-Question **Allow copying** settings (#389): whether the employee
 * Examinee View and Admin Preview Sessions let the examinee select and copy the
 * Problem statement, the Expected output and the Materials text. Each defaults
 * **on** and lives in the configuration version (the instrument shell) so it
 * round-trips through save, export/import and the fingerprint. Client-side
 * blocking is deterrence, not a guarantee against screenshots or developer tools.
 */
export interface AllowCopySettings {
  problemStatement: boolean;
  expectedOutput: boolean;
  materials: boolean;
}

export const DEFAULT_ALLOW_COPY: AllowCopySettings = {
  problemStatement: true,
  expectedOutput: true,
  materials: true,
};

/** The resolved Allow copying settings for a shell (historical snapshots default on). */
export function resolveAllowCopy(source: { allowCopy?: Partial<AllowCopySettings> | null } | null | undefined): AllowCopySettings {
  return {
    problemStatement: source?.allowCopy?.problemStatement !== false,
    expectedOutput: source?.allowCopy?.expectedOutput !== false,
    materials: source?.allowCopy?.materials !== false,
  };
}

/**
 * One unit of a Conversation's Materials (ADR-0028): a text block or an uploaded
 * Question Asset, with its own Disclosure. The id is stable within a
 * configuration version so it can key the editor and participate in hashes.
 */
export interface MaterialItem {
  id: string;
  kind: "text" | "file";
  title: string;
  /** `kind: "text"`: the authored text body. */
  text?: string;
  /** `kind: "file"`: the immutable Question Asset this item references. */
  assetId?: number;
  disclosure: MaterialDisclosure;
}

/** One Material Item as a read model renders it (problem screen, Session read). */
export interface MaterialView {
  id: string;
  title: string;
  kind: "text" | "file";
  text?: string;
  filename?: string;
  mimeType?: string;
  sizeBytes?: number;
  /**
   * A short-lived signed URL for an image Material Item the operator flagged
   * shown-to-examinee (ticket #43). Displaying an image requires reading its
   * bytes, so a shown image gets a capability URL even when it is not offered as
   * a download; the download affordance is still governed by `downloadable`.
   */
  previewUrl?: string;
  /** A short-lived signed URL, present only when the item is flagged downloadable. */
  downloadUrl?: string;
  /**
   * Whether the file Material is eligible to be attached to the prompt by
   * reference: the item is a clean file Material flagged Forwardable (#399). The
   * runner still requires Files In (and Images In for an image) so this field
   * never grants a capability on its own.
   */
  forwardable?: boolean;
  /**
   * A file item's extracted text, carried only when it is Markdown or plain text
   * so the Conversation rail can render it as sanitised Markdown (#211). The
   * Agent's context and the judge payload keep reading the Asset directly, so
   * this presentation field never changes what the model receives.
   */
  extractedText?: string;
}

/** Extraction provenance stored with a Question Asset (ADR-0029). */
export interface QuestionAssetExtraction {
  extractor: string;
  extractorVersion: string;
  format: string;
  pageCount: number | null;
  sheetCount: number | null;
  characterCount: number;
  originalCharacterCount: number;
  truncated: boolean;
  warnings: string[];
  durationMs: number;
}

/**
 * An immutable, content-addressed file owned by a Question's configuration
 * (ADR-0028). Assets are never edited: a replacement is a new asset, so old
 * configuration versions, rollbacks and Session evidence stay truthful.
 */
export interface QuestionAssetRecord {
  id: number;
  organizationId: number;
  questionId: number;
  storageKey: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentHash: string;
  scanStatus: "clean" | "infected" | "error";
  extractedText: string | null;
  extraction: QuestionAssetExtraction | null;
  createdByUserId: number | null;
  createdByName: string | null;
  createdAt: string;
}

/**
 * The database-backed per-Question instrument configuration (ADR-0026).
 *
 * This document is what the operator console edits and what every immutable
 * configuration version snapshots. The Judging Pipeline and scoring constants
 * stay out of it: they are developer-owned code, never data entered in a browser.
 */
/** The formats the agent may create as part of the deliverable (#324). */
export type FileCreationFormat = "csv" | "txt" | "md" | "xlsx";
export const FILE_CREATION_FORMATS: FileCreationFormat[] = ["csv", "txt", "md", "xlsx"];
export const FILE_CREATION_FORMAT_LABELS: Record<FileCreationFormat, string> = {
  csv: "CSV",
  txt: "TXT",
  md: "MD",
  xlsx: "XLSX",
};

/** The "Files in the deliverable" capability (#324). Default off, no formats. */
export interface FileCreationPolicy {
  enabled: boolean;
  /** A non-empty subset while enabled; anything else is refused on save. */
  formats: FileCreationFormat[];
}

export const DEFAULT_FILE_CREATION: FileCreationPolicy = { enabled: false, formats: [] };

export interface QuestionConfigurationDocument {
  harness: HarnessProfile;
  agent: AgentIdentity;
  /**
   * Conversation only: the two independent, fail-closed guardrail policies
   * (ADR-0042). Excluded from the configuration and material hashes, so tuning
   * them never invalidates a stored Validation.
   */
  guardrails: GuardrailPolicy;
  /**
   * Conversation only: the advisory relevance policy for networked Tools
   * (ADR-0037, #54). Excluded from the configuration and material hashes, like
   * the Screening Policy; pinned on the Session at start.
   */
  egress: EgressPolicy;
  /**
   * Conversation only: the ordered Material Items shown to the examinee and/or
   * supplied to the Agent Under Test (ADR-0028). Open-Ended and Multiple Choice
   * resolve to an empty list.
   */
  materials: MaterialItem[];
  /**
   * Open-Ended only (ticket T-20261214-001): the one Reference prompt Validation
   * inserts and the judge scores the agent response against. Absent on legacy
   * documents, which keep reading their live/first Test Case's Reference Answer.
   */
  referencePrompt?: string;
  /**
   * Open-Ended only (#410): reference-only attachments replayed with the
   * Reference prompt during Validation (reference uploads and forwarded
   * Materials). They enter the configuration fingerprint/material hash and never
   * appear in the examinee Materials list or Examinee View. Absent on a
   * text-only Reference prompt so historical documents keep their exact shape.
   */
  referencePromptAttachments?: ReferenceTurnAttachment[];
  /**
   * Open-Ended only: the replay scenarios. With `referencePrompt` this is the one
   * derived internal case; a legacy document keeps its authored case list.
   */
  testCases: ConfigurationTestCase[];
  /** Conversation only: the ordered replay that gates Ready. */
  referenceConversation: ConfigurationReferenceConversation | null;
  /** Both weighted types: may the agent create deliverable files, and which formats (#324). Absent on legacy documents and Multiple choice. */
  fileCreation?: FileCreationPolicy;
}

/** The instrument shell fields an immutable version snapshots with the document. */
export interface QuestionInstrumentShell {
  type: QuestionType;
  statement: string;
  timeLimitSeconds: number;
  nRuns: number;
  dimensionWeights: DimensionWeights;
  capabilities: QuestionCapabilities;
  maxAttempts: number;
  /** The explicit Unlimited Attempts policy value (ADR-0017, amended by #128). */
  unlimitedAttempts?: boolean;
  attemptAggregation: AttemptAggregation;
  fields: RubricField[];
  options: McOption[];
  /** Answer-key only: the optional examinee-facing rationale (#326). */
  rationale?: string;
  /**
   * The three Allow copying settings (#389). Absent on historical snapshots,
   * which resolve all three on; a new save always writes the resolved shape.
   */
  allowCopy?: AllowCopySettings;
}

/** One immutable configuration version's full snapshot. */
export interface QuestionConfigurationSnapshot {
  shell: QuestionInstrumentShell;
  /** Null for an answer-key Question: Multiple Choice has no agent document. */
  configuration: QuestionConfigurationDocument | null;
}

/** A resolved effective configuration: the version, its actor and its hashes. */
export interface EffectiveQuestionConfiguration {
  version: number;
  actorName: string;
  actorUserId: number | null;
  createdAt: string;
  snapshot: QuestionConfigurationSnapshot;
  configHash: string;
  harnessHash: string;
  materialHash: string;
  modelId: string;
}

/** Loaded configuration material for one Question (resolved from the database). */
export interface DeveloperMaterial {
  manifest: QuestionManifest;
  harness: HarnessProfile;
  /** Hash of the Harness Profile; folded into the question config hash. */
  harnessHash: string;
  /** Hash of the configured material: the document plus any custom judging code. */
  materialHash: string;
  dir: string;
  judgePath: string;
  /** The live-run Test Case (Open-Ended) or the Reference Conversation marker. */
  liveTestCaseId: string | null;
  /** Conversation only: the Reference Conversation replayed during Validation. */
  goldenScript: ConversationGoldenScript | null;
  /** Conversation only: the two guardrail policies in force for this configuration (ADR-0042). */
  guardrails: GuardrailPolicy;
  /** Conversation only: the egress relevance policy in force for this configuration (#54). */
  egress: EgressPolicy;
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

/** A Provider-reported cost for one model call (ADR-0034). */
export interface ProviderReportedCost {
  amount: number;
  currency: string;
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

/**
 * One counted or found item behind a rubric-field judgement (ADR-0036, #176).
 *
 * The redesigned Session report reads evidence as structured rows instead of one
 * flat string, so a counted field can list each item it counted (or each
 * violation / finding) with the verbatim words that support it. It is stored
 * verbatim on the result and is never recomputed at read time.
 */
export interface FieldEvidenceItem {
  /** Short label for the item, e.g. "J-01 — brake inspection". */
  item: string;
  /** What was found and why it counts (or why it does not count). */
  description: string;
  /** Verbatim quote from the judged text that supports the item. */
  quote?: string;
  /** An optional caveat, e.g. why a found item does not reach the target. */
  note?: string;
}

/**
 * The judge's per-field commentary the redesigned Session report renders (#176).
 * It is optional everywhere because a historical Attempt stored only the flat
 * evidence string; a new live reply carries all of it.
 */
export interface FieldCommentary {
  /** A one-line summary of how the field was judged, for the collapsed report row. */
  overview?: string;
  /** The judge's explanation of the scoring criteria applied to this answer. */
  criteria?: string;
  /** The counted or found items as structured rows, replacing the flat evidence note. */
  evidenceItems?: FieldEvidenceItem[];
  /** What the examinee should do differently next time, when the field is not met in full. */
  tip?: string;
  /** Explicit "no action needed" signal, set only when the field is met in full. */
  noAction?: boolean;
}

/**
 * Copies the commentary a judge returned into a stored item (a verdict or a field
 * result). Absent values stay absent — nothing is invented — and an empty item
 * list is treated as absent so an older shape never gains an empty array.
 */
export function copyFieldCommentary(source: FieldCommentary, target: FieldCommentary): void {
  if (source.overview !== undefined) target.overview = source.overview;
  if (source.criteria !== undefined) target.criteria = source.criteria;
  if (source.evidenceItems !== undefined && source.evidenceItems.length > 0) {
    target.evidenceItems = source.evidenceItems;
  }
  if (source.tip !== undefined) target.tip = source.tip;
  if (source.noAction === true) target.noAction = true;
}

export interface FieldResult extends FieldCommentary {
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
  /**
   * Conversation instrument evidence (ADR-0036, #57): whether the task
   * occasioned the behaviour. A field that was not elicited carries no score —
   * it is excluded from its dimension aggregate rather than scored as zero.
   */
  elicited?: boolean;
  /** Why the task did not occasion the behaviour (when `elicited` is false). */
  elicitReason?: string;
  /** The Active-Path Turn the evidence is anchored to (positive prompt verdicts). */
  turnId?: number;
  /** The examinee's verbatim words that satisfy the field. */
  quote?: string;
  /** Share of judge passes that agreed on the value (when more than one ran). */
  agreement?: number;
  /**
   * The authored Behaviour tag copied from the pinned Rubric Field (#385). Absent
   * on historical results, which fall back to the explicit bank mapping.
   */
  behaviour?: AuthoredFieldBehaviour | null;
  // The v4 per-field commentary (#176) is the inherited `FieldCommentary`:
  // `overview`, `criteria`, `evidenceItems`, `tip` and `noAction`. They are
  // optional, so a result stored before protocol v4 reads back unchanged.
}

export interface DimensionScore {
  dimension: Dimension;
  label: string;
  score: number | null;
  weight: number;
  applicable: boolean;
  basis: string;
}

export interface McResultDetail {
  options: McOption[];
  selectedOptionIds: number[];
  correctOptionIds: number[];
  correct: boolean;
  /** The optional rationale frozen with the result; absent on pre-#326 results. */
  rationale?: string;
}

/** One Ordering item as a stored result freezes it (id and plain item text). */
export interface OrderingResultItem {
  id: number;
  text: string;
}

/**
 * Ordering's stored result detail (#402): the items, the submitted arrangement,
 * the answer key and whether the arrangement matched it exactly. The ordered
 * answer channel carries the sequence, never a set.
 */
export interface OrderingResultDetail {
  /** Every item in the authored answer-key order. */
  items: OrderingResultItem[];
  /** The submitted arrangement as ordered item ids; empty for an empty submission. */
  submittedOrder: number[];
  /** The answer key as ordered item ids (the authored top-to-bottom order). */
  correctOrder: number[];
  /** True only when the submitted arrangement exactly matches the answer key. */
  correct: boolean;
  /** The optional rationale frozen with the result; absent when none was authored. */
  rationale?: string;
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
  fieldResults: FieldResult[];
  promptFieldResults: FieldResult[];
  mc: McResultDetail | null;
  /**
   * Ordering only: the submitted sequence against the answer key (#402). Optional
   * so a stored result from before Ordering reads back unchanged.
   */
  ordering?: OrderingResultDetail | null;
  warnings: string[];
  preview: boolean;
  evaluatedAt: string;
  /** Conversation only: the judge identity that produced the field judgements (ADR-0036). */
  judge?: ConversationJudgeIdentity | null;
}

/**
 * What a Validation run actually replayed for one case, snapshotted into the
 * stored result (ticket #118). The live configuration can change after a
 * certificate is issued, so joining against it at read time would misrepresent
 * history; the result keeps the text the replay saw.
 */
export interface ValidationReplayInput {
  /** Open-Ended Prompt: the Test Case input material the Agent received. */
  testCaseInput?: string;
  /** Open-Ended Prompt: the Reference Answer replayed as the examinee prompt. */
  referenceAnswer?: string;
  /** Conversation: the ordered Reference Conversation Turn inputs. */
  turns?: string[];
}

/** One stored entry of a Validation's replay log (#129). */
/** The frozen evidence of one reference Turn-input Artifact (#391), mirroring a Session Turn input. */
export interface ValidationReplayInputEvidence {
  source: "upload" | "material";
  /** Null in a Validation replay: reference-only Question Assets are not Session Artifacts. */
  artifactId: number | null;
  /** The Question Asset id for an uploaded reference file or forwarded Material. */
  questionAssetId: number | null;
  /** The Material Item id for a forwarded Material; null otherwise. */
  materialItemId: string | null;
  kind: "document" | "image";
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentHash: string;
  extractedCharacterCount: number | null;
}

export interface ValidationReplayTurn {
  /** Who produced the entry: the examinee's Turn input or the Agent's reply. */
  role: "examinee" | "agent";
  /** The replay-local Turn number (1..N). */
  turn?: number;
  content: string;
  /** The Turn-input Artifact evidence a reference Turn carried (#391). */
  inputs?: ValidationReplayInputEvidence[];
}

/** Where a Validation's effective dimension weights came from (#428). */
export type ValidationWeightsSource = "assessment" | "question";

/**
 * The dimension weights a Validation actually used for its Reference Score and
 * dimension roll-up (#428). Stored on the Validation record so the certificate
 * explains itself. A legacy record stored before these columns existed reads with
 * the Question's recorded weights (`legacy: true`), never a fabricated Assessment
 * set; when no recorded weights exist it reads as unknown.
 */
export interface ValidationEffectiveWeights {
  weights: DimensionWeights;
  source: ValidationWeightsSource;
  /** The owning Assessment resolved at replay time, or null on the Question fallback. */
  assessmentId: number | null;
  /** Why this set resolved: the explicit fallback reason, or null for an Assessment. */
  reason: string | null;
  /** ISO timestamp the weights were resolved at replay time; null on a legacy read. */
  resolvedAt: string | null;
  /** True when read from a record stored before effective weights were recorded. */
  legacy?: boolean;
}

/** One dimension's stored roll-up for a Validation replay (#129). */
export interface ValidationDimensionRollup {
  dimension: Dimension;
  label: string;
  /** How the dimension was measured, in words. */
  measurement: string;
  score: number | null;
  /** The dimension's weight in the weighted total (0–100). */
  weight: number;
  earned: number | null;
  available: number;
  /** What would have scored full marks for this dimension. */
  fullMarksRequires: string;
}

export interface ValidationCaseResult {
  testCaseId: string;
  label: string;
  /** A reference Turn's input Artifacts replayed with it (#391). */
  inputs?: ValidationReplayInputEvidence[];
  /** Execution gate: the replay completed and every Rubric Field returned a judgement. */
  passed: boolean;
  agentOutput: string | null;
  fields: FieldResult[];
  promptFields: FieldResult[];
  tokens: TokenUsage | null;
  /** Exact model string the provider reported for this case (null when it failed before a call). */
  model: string | null;
  error: string | null;
  /**
   * The Reference Answer's rubric score for this Test Case, 0–100 (ADR-0025).
   * A suggestive baseline, never a pass line; null when nothing was judged.
   */
  referenceScore?: number | null;
  /**
   * Conversation only: the judge identity that produced this case's field
   * judgements (ADR-0036). Recorded with the certificate so a score is traceable
   * to the instrument that produced it.
   */
  judge?: ConversationJudgeIdentity;
  /**
   * Conversation Files Out only: filenames of the Artifacts the replay's Tool
   * calls actually generated during this Turn. Recorded so Ready is explainable
   * from the certificate; Validation never persists the bytes.
   */
  artifacts?: string[];
  /**
   * The replay input this case was run against, recorded at Validation time
   * (ticket #118). Absent on certificates issued before the field existed.
   */
  replayInput?: ValidationReplayInput;
  /**
   * The interleaved examinee/Agent replay stored with the certificate (#129), so
   * the replay-log dialog renders what actually ran and never recomputes history.
   * Absent on certificates issued before the field existed.
   */
  replayTurns?: ValidationReplayTurn[];
  /**
   * The dimension roll-up the replay produced, stored with the certificate
   * (#129). Absent on certificates issued before the field existed.
   */
  dimensionRollup?: ValidationDimensionRollup[];
  /** The weighted total from the stored dimension roll-up (#129). */
  weightedTotal?: number | null;
}

/** The stable `testCaseId` of the Reference Conversation assessment case (ADR-0036). */
export const CONVERSATION_ASSESSMENT_CASE_ID = "reference-assessment";

/**
 * The Conversation instrument's status label (ADR-0036, #60). It is a documented
 * label, not a computed state: the two-rater calibration study can advance it
 * (draft → calibrating → calibrated) only on our own Attempts, and no code path
 * in this phase may claim calibration.
 */
export const CONVERSATION_INSTRUMENT_STATUS = "draft";
export const CONVERSATION_INSTRUMENT_LABEL = "Not calibrated — evidence attached";
export const CONVERSATION_DIMENSION_NOTE =
  "The Deliverable dimension scores the confirmed final response; the Conversation dimension scores the examinee's Turn inputs on the active path.";

/** The Conversation judge identity recorded with a certificate (ADR-0036). */
export interface ConversationJudgeIdentity {
  /** The Provider/Model catalog Model id the v4 judge ran. */
  modelId: string;
  protocolVersion: number;
  passes: number;
  /** Detected provider-reported model string, when the worker reported one. */
  model?: string | null;
  /** Share of judge passes that agreed (when more than one ran). */
  agreement?: number | null;
}

export type ValidationStatus = "queued" | "running" | "passed" | "failed";

/** The inputs a Validation covers; Ready drops when any of them changes. */
export interface ValidationFingerprint {
  configHash: string;
  /** Hash of the configured material the Validation covered. */
  materialHash: string;
  /** Harness Profile version the Validation covered (ADR-0013). */
  harnessVersion: number | null;
  /** Model string the Validation ran with; Ready drops when it changes. */
  modelId: string | null;
  /** Immutable configuration version the Validation executed (ADR-0026). */
  configurationVersion?: number | null;
  /** Harness hash the Validation executed; Ready drops when it changes. */
  harnessHash?: string | null;
}

/** A settled Validation outcome: the shared shape written to the run row. */
export interface SettledValidationResult extends ValidationFingerprint {
  passed: boolean;
  results: ValidationCaseResult[];
  /** The failure reason a settled run carries to the run row (null when it passed). */
  error?: string | null;
  /** Conversation only: the derived Reference Conversation expectations the replay checked. */
  expectations?: ConversationGoldenExpectations | null;
  /** The effective dimension weights the Reference Score and roll-up used (#428). */
  effectiveWeights?: ValidationEffectiveWeights | null;
}

/** Shown while the worker owns a validation run (#217: short in-flight reason). */
export const VALIDATION_IN_PROGRESS_REASON = "Validation is in progress";

export function isValidationInFlight(status: ValidationStatus | null | undefined): boolean {
  return status === "queued" || status === "running";
}

export function isValidationSettled(status: ValidationStatus | null | undefined): boolean {
  return status === "passed" || status === "failed";
}

export interface ValidationRecord extends ValidationFingerprint {
  id: number;
  questionId: number;
  /** The Admin who triggered the run; null for legacy rows. */
  actorUserId?: number | null;
  actorName?: string | null;
  /** Lifecycle of one validation run; only `passed`/`failed` settle Ready. */
  status: ValidationStatus;
  passed: boolean;
  results: ValidationCaseResult[];
  /**
   * The effective dimension weights and their source (#428). Absent or null on a
   * legacy record with no recorded fallback weights — never a fabricated set.
   */
  effectiveWeights?: ValidationEffectiveWeights | null;
  /** The reason the run failed: a terminal worker error or the settled replay's own failure. */
  error: string | null;
  /** Conversation only: the declared Golden Script expectations this replay checked. */
  expectations: ConversationGoldenExpectations | null;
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
  /** Scored Attempts only; Conversation Attempts are counted in `awaitingAttempts`. */
  attempts: number;
  employees: number;
  assessed: number;
  avgTotal: number | null;
  /** Finished Conversation Attempts awaiting the deferred assessment framework. */
  awaitingAttempts: number;
  /** Average derived Final Score across scored employee/Question rows, if any. */
  avgFinalScore: number | null;
}

// ---------------------------------------------------------------------------
// Assessments (T-R1-242; docs/specs/assessment-owned-scoring-and-attempt-policy.md)
// ---------------------------------------------------------------------------

export type AssessmentStatus = "draft" | "published";

/**
 * The Assessment-level time limit (settled 14 Dec 2026): one clock for the whole
 * Attempt, required on authoring and frozen in every published version. The
 * default is 30 minutes; the accepted range is 5 minutes–3 hours.
 */
export const DEFAULT_ASSESSMENT_TIME_LIMIT_SECONDS = 1800;
export const MIN_ASSESSMENT_TIME_LIMIT_SECONDS = 300;
export const MAX_ASSESSMENT_TIME_LIMIT_SECONDS = 10800;

/**
 * The result rule a published snapshot freezes (spec §4): every Question counts
 * equally (1/N), MCQ takes its answer-key share and weighted Questions use their
 * published weights with equal-weight mean dimension rows.
 */
export const ASSESSMENT_RESULT_RULE = "equal-question@1" as const;
export type AssessmentResultRule = typeof ASSESSMENT_RESULT_RULE;

/** The stored Assessment-level Attempt states (spec §1). */
export type AssessmentAttemptStatus = "in_progress" | "submitted";

/** Why a finished Attempt ended: explicit Submit or the Assessment deadline. */
export type AssessmentAttemptSubmissionReason = "employee" | "time_limit";

/**
 * One stored Assessment-level Attempt (spec §1): the anchor for the Attempt
 * Policy count, the single time limit and Submit. Its Questions are Sessions
 * linked through `sessions.assessment_attempt_id`; the per-Question `attempts`
 * rows stay Session records and are not Attempts.
 */
export interface AssessmentAttemptRecord {
  id: number;
  organizationId: number;
  assessmentId: number;
  assessmentVersionId: number;
  employeeId: number;
  /** One-based attempt number per employee per Assessment (counts across versions). */
  attemptNumber: number;
  status: AssessmentAttemptStatus;
  startedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  submissionReason: AssessmentAttemptSubmissionReason | null;
  /** The Attempt Policy snapshot pinned when the Attempt started. */
  attemptPolicy: AttemptPolicy;
  createdAt: string;
}

/** One Question in an Assessment, in delivery order. */
export interface AssessmentQuestionSummary {
  questionId: number;
  key: string;
  title: string;
  type: QuestionType;
  sortOrder: number;
  functionSlug: string;
  functionName: string;
}

/** The admin-facing Assessment shape (its current draft plus the publish state). */
export interface AssessmentRecord {
  id: number;
  organizationId: number;
  name: string;
  description: string;
  status: AssessmentStatus;
  /** The required Assessment type from the taxonomy's Learning categories (#393). */
  type: AssessmentType;
  /** The assessment-wide scoring weights, in the `DimensionWeights` envelope. */
  weights: DimensionWeights;
  attemptPolicy: AttemptPolicy;
  /** The required Assessment-level time limit in seconds (default 1800, 300–10800). */
  timeLimitSeconds: number;
  /** The display-only due date (`YYYY-MM-DD`), or null when none is set. */
  dueDate: string | null;
  questions: AssessmentQuestionSummary[];
  /** The exact audience: the selected named Examinees (#393). */
  examineeIds: number[];
  /** The latest published version number, or null before the first publish. */
  publishedVersion: number | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The fields a builder save may change on the draft. */
export interface AssessmentDraftUpdate {
  name?: string;
  description?: string;
  /** The required Assessment type (#393). */
  type?: AssessmentType;
  weights?: Partial<DimensionWeights>;
  attemptPolicy?: Partial<AttemptPolicy>;
  /** The required Assessment-level time limit in seconds (300–10800). */
  timeLimitSeconds?: number;
  /** The display-only due date (`YYYY-MM-DD`), or null to clear it. */
  dueDate?: string | null;
  /** Replaces the ordered Question membership when present. */
  questionIds?: number[];
  /** Replaces the named-Examinee membership when present. */
  examineeIds?: number[];
}

/** One row on the Assessments list. */
export interface AssessmentSummary {
  id: number;
  name: string;
  description: string;
  status: AssessmentStatus;
  /** The Assessment type (Learning category) for the list's filter and grouping (#393). */
  type: AssessmentType;
  questionCount: number;
  examineeCount: number;
  /**
   * Distinct employees who have started the Assessment: an Assessment-level
   * Attempt or an examinee Session under it. Preview Runs never count.
   */
  startedCount: number;
  /** Assessment-level Attempts currently in progress (one per employee at most). */
  inProgressAttempts: number;
  /** Finished (submitted) Assessment-level Attempts, including auto-submitted ones. */
  submittedAttempts: number;
  /**
   * Distinct employees with at least one submitted Assessment-level Attempt
   * (#415). This is the honest employee count behind the list's Submission
   * column (`N of examineeCount`), unlike `submittedAttempts`, which counts
   * Attempts and can exceed one per employee. Preview Runs never count.
   */
  submittedEmployeeCount: number;
  /** Preview Runs linked to this Assessment; never counted in `startedCount`. */
  previewRunCount: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * The immutable published snapshot (T-R1-242). Publishing freezes the Questions
 * and their order, the weights, the Attempt policy, the time limit, the due
 * date, the result rule and the Examinee snapshot. A historical snapshot may
 * still carry the retired report-granularity value; nothing in the runtime reads
 * it (one fixed report granularity, T-20261214-003).
 */
export interface AssessmentVersionSnapshot {
  name: string;
  description: string;
  /** The Assessment type frozen at publish (#393). */
  type: AssessmentType;
  /** Null when the Assessment has no weighted Question (answer-key-only). */
  weights: DimensionWeights | null;
  attemptPolicy: AttemptPolicy;
  /** The frozen Assessment-level time limit in seconds; old snapshots resolve 1800. */
  timeLimitSeconds: number;
  /** The frozen display-only due date (`YYYY-MM-DD`), or null. */
  dueDate: string | null;
  /** The frozen result rule; old snapshots resolve `equal-question@1`. */
  resultRule: AssessmentResultRule;
  questions: AssessmentQuestionSummary[];
  /** Historical snapshots may carry a retired `functions` array; nothing reads it. */
  functions?: { id: number; slug: string; name: string }[];
  examinees: { employeeId: number; name: string; email: string; functionId: number; functionName: string }[];
  publishedAt: string;
}

export interface AssessmentVersionRecord {
  id: number;
  assessmentId: number;
  version: number;
  actorName: string;
  snapshot: AssessmentVersionSnapshot;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Assessment-level Attempt read models (settled 14 Dec 2026, #338)
// ---------------------------------------------------------------------------

/** The derived state of a delivered Assessment on the employee's Assessments list. */
export type EmployeeAssessmentState = "not_started" | "in_progress" | "scoring" | "completed";

/** A finished Attempt's result state: `scoring` while a judged Question is pending. */
export type AssessmentAttemptResultState = "scoring" | "completed";

export type AssessmentDueDateStatus = "none" | "upcoming" | "due_today" | "overdue";

/** One finished/in-progress Attempt on the Assessments list, with its report link. */
export interface EmployeeAssessmentAttemptSummary {
  attemptId: number;
  attemptNumber: number;
  status: AssessmentAttemptStatus;
  /** Null while the Attempt is in progress; `scoring` while a judge is pending. */
  resultState: AssessmentAttemptResultState | null;
  /** This Attempt's own result (0–100, one decimal); null while in progress or scoring. */
  score: number | null;
  startedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  submissionReason: AssessmentAttemptSubmissionReason | null;
  /** The per-Attempt Assessment report; a bare route opens the latest Attempt. */
  reportHref: string;
}

/** The Final Score and its Attempt context (always labelled with the Attempts behind it). */
export interface AssessmentFinalScoreContext {
  aggregation: AttemptAggregation;
  /** Attempts that were in progress are never counted here. */
  attemptsUsed: number;
  scoredAttempts: number;
  /** The Attempt the Final Score came from; null for `average` or no scored Attempt. */
  sourceAttemptId: number | null;
  sourceAttemptNumber: number | null;
}

/** One delivered Assessment row on `/employee/assessments`. */
export interface EmployeeAssessmentRow {
  assessmentId: number;
  name: string;
  description: string;
  versionId: number;
  version: number;
  publishedAt: string;
  dueDate: string | null;
  dueDateStatus: AssessmentDueDateStatus;
  /** Display text for the muted due date, e.g. "Due 3 days ago" when overdue. */
  dueDateLabel: string | null;
  timeLimitSeconds: number;
  attemptPolicy: AttemptPolicy;
  /** The published version's frozen weights; null for an answer-key-only Assessment. */
  weights: DimensionWeights | null;
  /** The published version's frozen Assessment type (#393). */
  type: AssessmentType;
  state: EmployeeAssessmentState;
  questionsTotal: number;
  questionsDone: number;
  /** The latest published snapshot's Questions in delivery order. */
  questions: AssessmentQuestionSummary[];
  /** The Question the employee would open next (current unfinished, or first on Start/Retake). */
  currentQuestionKey: string | null;
  /** Finished Attempts only; an in-progress Attempt never consumes an Attempt. */
  attemptsUsed: number;
  maxAttempts: number;
  unlimitedAttempts: boolean;
  /** Null when Unlimited; otherwise max(0, maxAttempts - attemptsUsed). */
  remainingAttempts: number | null;
  /** Start or resume is allowed now (policy permits and no other Attempt is in progress). */
  canStart: boolean;
  /** Completed/scoring with Attempts remaining: Retake is offered on the list only. */
  canRetake: boolean;
  /** True while an in-progress Attempt exists. */
  resuming: boolean;
  /** The in-progress Attempt when present, else the latest Attempt. */
  currentAttemptId: number | null;
  currentAttemptNumber: number | null;
  liveSessionId: number | null;
  liveQuestionKey: string | null;
  /** The Assessment's Final Score across finished Attempts; null until a scored Attempt exists. */
  finalScore: number | null;
  finalScoreContext: AssessmentFinalScoreContext;
  /** Completed-row View report, pointing at the Final Score source (or latest) Attempt. */
  finalReportHref: string | null;
  /** Latest finished Attempt's report, if any. */
  reportHref: string | null;
  attempts: EmployeeAssessmentAttemptSummary[];
  /** "View Attempts" target: the Assessments list expanded to this row. */
  viewAttemptsHref: string;
  /** The Attempt entry/journey page. */
  entryHref: string;
}

/** One Question's derived state inside an in-progress (or finished) Attempt. */
export interface AssessmentAttemptQuestionState {
  questionId: number;
  questionKey: string;
  title: string;
  type: QuestionType;
  sortOrder: number;
  state: "not_started" | "in_progress" | "finished" | "unavailable";
  /** The live Question is Ready, so a new Session can start. */
  available: boolean;
  /** The Session chosen for this Question in the Attempt (active or done), if any. */
  sessionId: number | null;
  activeSessionId: number | null;
  finishedSessionId: number | null;
  /** True when the employee can open it now (resume a live Session or start the current Question). */
  canOpen: boolean;
}

/** Read model for one Attempt's journey state (`GET /api/employee/assessments/:id/attempts/:n`). */
export interface AssessmentAttemptState {
  attemptId: number;
  attemptNumber: number;
  assessmentId: number;
  assessmentName: string;
  versionId: number;
  version: number;
  attemptPolicy: AttemptPolicy;
  timeLimitSeconds: number;
  status: AssessmentAttemptStatus;
  startedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  submissionReason: AssessmentAttemptSubmissionReason | null;
  serverNow: string;
  /** Whole seconds remaining on the one Assessment clock; 0 once the deadline passed. */
  remainingSeconds: number;
  deadlinePassed: boolean;
  questions: AssessmentAttemptQuestionState[];
  questionsTotal: number;
  questionsDone: number;
  unansweredCount: number;
  currentQuestionId: number | null;
  currentQuestionKey: string | null;
  liveSessionId: number | null;
  /** True on every Attempt: the single-Submit quiz journey. */
  quiz: boolean;
  /** True only when in progress, before the deadline and the Attempt has Questions (#420). */
  submitEligible: boolean;
  resultState: AssessmentAttemptResultState | null;
  score: number | null;
  reportHref: string;
}

export interface AssessmentAttemptEntry {
  assessmentId: number;
  assessmentName: string;
  row: EmployeeAssessmentRow;
  /** The in-progress Attempt, else the latest Attempt, else null. */
  state: AssessmentAttemptState | null;
  nextAction: "start" | "resume" | "retake" | "view_report" | null;
  /** Where the next action goes. */
  nextActionHref: string | null;
}

/** One Session linked to an Attempt, with its per-Question stored outcome (`attempts` row). */
export interface AssessmentAttemptSessionFact {
  sessionId: number;
  questionId: number;
  status: "active" | "finished" | "expired" | "abandoned";
  startedAt: string;
  endedAt: string | null;
  judgeStatus: "pending" | "completed" | "failed" | null;
  judgeError: string | null;
  outcome: {
    id: number;
    /**
     * `pending`: a finished Question inside an in-progress Assessment Attempt
     * awaiting Submit assessment (#366); it counts 0 and never holds the Attempt
     * in `scoring` (only `scoring` does).
     */
    status: "pending" | "scored" | "scoring" | "failed" | "unscored";
    weightedTotal: number | null;
    outputScore: number | null;
    promptScore: number | null;
    tokenScore: number | null;
    resultJson: string | null;
    scoredAt: string | null;
    error: string | null;
  } | null;
}

/** One Question in an Attempt's result input, with whether it counted as 0. */
export interface AssessmentAttemptQuestionResult {
  questionId: number;
  questionKey: string;
  title: string;
  type: QuestionType;
  sortOrder: number;
  session: AssessmentAttemptSessionFact | null;
  /** True when this Question contributes 0 to the Attempt result (0-rule). */
  countedAsZero: boolean;
  /** The value this Question contributes to the equal-weight mean (0–100). */
  value: number | null;
}

/**
 * One peer Attempt's dimension scores for the Assessment comparison cohort.
 * Each key is null when the pinned version has no Question of that makeup
 * (an answer-key-only version has no weighted dimensions; a weighted-only
 * version has no Multiple choice or Ordering row).
 */
export interface AssessmentCohortDimensionScores {
  multipleChoice: number | null;
  ordering: number | null;
  output: number | null;
  prompt: number | null;
  token_efficiency: number | null;
}

/** One peer Attempt's computed score for the Assessment comparison cohort. */
export interface AssessmentCohortScore {
  attemptId: number;
  employeeId: number;
  attemptNumber: number;
  score: number;
  /** Per-dimension score under the same 0-rule; optional for older callers. */
  dimensionScores?: AssessmentCohortDimensionScores;
}

/**
 * The Attempt's Question composition; also decides its display makeup (#403).
 * `answer-key` means no weighted Question (Multiple choice and/or Ordering),
 * `weighted` means no answer-key Question, and `mixed` means both families.
 */
export type AssessmentAttemptMakeup = "answer-key" | "weighted" | "mixed";

export interface AssessmentAttemptResultComposition {
  total: number;
  multipleChoice: number;
  ordering: number;
  singlePrompt: number;
  conversation: number;
}

/** One display dimension of an Attempt result with its whole-percent share. */
export interface AssessmentAttemptResultDimension {
  key: "multiple_choice" | "ordering" | "output" | "prompt" | "token_efficiency";
  label: string;
  /** Equal-weight mean of the Questions in this dimension, one decimal (0–100). */
  score: number;
  /** Share of the whole result as a whole percent. */
  weight: number;
}

/**
 * The canonical Attempt result computed once by `assessment-attempt-result.ts`
 * (#357): the equal-question@1 score, per-question contribution and 0-rule, the
 * zero flags, the display dimensions/weights and the cohort dimension scores.
 * The employee report, the preview report and the comparison cohort consume
 * this model rather than re-deriving any of it.
 */
export interface AssessmentAttemptResultModel {
  resultState: AssessmentAttemptResultState | "in_progress";
  /** This Attempt's own result (0–100, one decimal); null while in progress or scoring. */
  score: number | null;
  zeroFlag: boolean;
  /** Questions that contributed 0 under the 0-rule (including genuinely scored zeros). */
  zeroQuestionCount: number;
  /** Counted-as-zero Questions with no scored Session (unanswered, unscored or failed). */
  unscoredZeroQuestionCount: number;
  countedAsZeroQuestionIds: number[];
  unansweredQuestionIds: number[];
  /** Questions with a finished or expired Session. */
  questionsDone: number;
  /** Questions with a stored scored outcome. */
  questionsScored: number;
  makeup: AssessmentAttemptMakeup;
  composition: AssessmentAttemptResultComposition;
  /** The per-question result model, in pinned snapshot order. */
  questions: AssessmentAttemptQuestionResult[];
  /** Display dimensions; empty unless the result is completed and has weighted Questions. */
  dimensions: AssessmentAttemptResultDimension[];
  /** Raw dimension scores for the comparison cohort (null when absent or not completed). */
  dimensionScores: AssessmentCohortDimensionScores;
}

/**
 * Everything the Assessment report computation (#344) reads for one Attempt:
 * the Attempt, its pinned snapshot, the canonical `result` (#357), the Session
 * facts and the cohort input. Preview Runs never appear here.
 */
export interface AssessmentAttemptResultInput {
  assessmentId: number;
  assessmentName: string;
  description: string;
  attempt: AssessmentAttemptRecord;
  version: { id: number; version: number; snapshot: AssessmentVersionSnapshot };
  /** The canonical result computed by `assessment-attempt-result.ts` (#357). */
  result: AssessmentAttemptResultModel;
  sessions: AssessmentAttemptSessionFact[];
  completedAt: string | null;
  finalScore: number | null;
  finalScoreContext: AssessmentFinalScoreContext;
  finalScoreReportHref: string | null;
  /** Other employees' completed submitted Attempts at the same Assessment + pinned version. */
  cohort: AssessmentCohortScore[];
  attemptScores: {
    attemptNumber: number;
    attemptId: number;
    score: number | null;
    resultState: AssessmentAttemptResultState;
    /** When the Attempt finished; used by the report's Attempts selector. */
    submittedAt?: string | null;
    /** The per-Attempt Assessment report link for the Attempts selector. */
    reportHref?: string;
  }[];
  reportHref: string;
  viewAttemptsHref: string;
  courseLibraryHref: string;
}

/** The real home read model: outstanding/completed rows and the one next-work action. */
export interface EmployeeHomeData {
  outstanding: EmployeeAssessmentRow[];
  completed: EmployeeAssessmentRow[];
  /**
   * In-progress Session resume → in-progress Attempt resume → next not-started
   * Assessment. No Retake from the home; null when nothing is outstanding.
   */
  nextWork: {
    kind: "resume_session" | "resume_attempt" | "start_attempt";
    href: string;
    assessmentId: number;
    assessmentName: string;
    questionKey: string | null;
    attemptNumber: number | null;
  } | null;
  courseLibraryHref: string;
}

/** Real per-Assessment monitoring counts for the admin read models. */
export interface AssessmentMonitoringCounts {
  assessmentId: number;
  startedCount: number;
  inProgressAttempts: number;
  /** Finished (submitted) Assessment-level Attempts, including auto-submitted ones. */
  submittedAttempts: number;
  /**
   * Distinct employees with at least one submitted Assessment-level Attempt
   * (#415). The Admin Assessments list's Submission column reads this N against
   * the named Examinee count (M).
   */
  submittedEmployeeCount: number;
  previewRunCount: number;
}
