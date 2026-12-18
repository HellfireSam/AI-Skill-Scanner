/**
 * The pure per-Question configuration contract (ADR-0026, ticket #27 Phase 3) —
 * the client-safe half (#355).
 *
 * This module owns the shape, defaults, validation and canonical forms of the
 * database-backed configuration document. It has no database, filesystem,
 * environment, operator-console, cost or Node built-in dependency: the approved
 * Models and the default Model are supplied explicitly by the caller. The
 * server-facing facade (`question-configuration.ts`) supplies the environment
 * defaults and keeps fingerprint/SHA-256 computation.
 *
 * The Judging Pipeline and all scoring constants stay out of the document: they
 * are developer-owned code, never data entered through a web form.
 */

import {
  conversationTemplateContract,
  conversationTemplateError,
  normaliseProblemStatementReferences,
  conversationTemplateVariables,
  type MaterialIdentifierContext,
} from "./conversation-template";
import {
  DEFAULT_MATERIAL_DISCLOSURE,
  firstMaterialTitleError,
  materialIdentifierContext,
  materialItemsFromLegacyText,
  resolveMaterialForwardable,
  resolveMaterialItems,
} from "./material-items";
import {
  canonicalReferenceAttachments,
  normaliseReferenceAttachments,
} from "./reference-attachments";
import { alwaysOnGuardrailPolicy } from "./question-config";
import { goalTokenLimitViolation, resolveSessionTokenLimit } from "./session-limits";
import {
  HARNESS_LIMIT_DEFAULTS,
  DEFAULT_HARNESS_TEMPERATURE,
  DEFAULT_REASONING_EFFORT,
  DEFAULT_GUARDRAIL_POLICY,
  DEFAULT_SCREENING_POLICY,
  DEFAULT_EGRESS_POLICY,
  DEFAULT_FILE_CREATION,
  FILE_CREATION_FORMATS,
  REASONING_EFFORTS,
  guardrailPolicyFromScreening,
  isReasoningEffort,
  SCREENING_ACTIONS,
  type ConfigurationReferenceConversation,
  type ConfigurationTestCase,
  type EgressPolicy,
  type FileCreationFormat,
  type FileCreationPolicy,
  type GuardrailPolicy,
  type HarnessLimits,
  type HarnessModel,
  type HarnessProfile,
  type MaterialDisclosure,
  type MaterialItem,
  type QuestionAssetRecord,
  type QuestionConfigurationDocument,
  type QuestionType,
  type ScreeningAction,
  type ScreeningPolicy,
  isAnswerKeyQuestionType,
  isWeightedQuestionType,
} from "./types";

export type ConfigurationResult =
  | { ok: true; value: QuestionConfigurationDocument | null }
  | { ok: false; error: string };

/** Approved Models and the default Model are explicit: the client never reads env. */
export interface ConfigurationContractContext {
  type: QuestionType;
  approvedModels: string[];
}

export interface QuestionConfigurationDefaultsContext {
  type: QuestionType;
  defaultModel: string;
}

// Only sampling is authored on the model; the completion allowances are authored
// under limits (ticket #363). A low starting reasoning effort keeps a new
// Question's first Validation from spending the completion allowance on hidden
// thinking, and a new Question starts at the documented default Temperature (#212).
const DEFAULT_HARNESS_MODEL = { temperature: DEFAULT_HARNESS_TEMPERATURE, reasoningEffort: DEFAULT_REASONING_EFFORT };

function defaultHarness(type: QuestionType, modelId: string): HarnessProfile {
  const model: HarnessModel = {
    id: modelId,
    temperature: DEFAULT_HARNESS_MODEL.temperature,
    reasoningEffort: DEFAULT_HARNESS_MODEL.reasoningEffort,
  };
  const limits: HarnessLimits = {
    maxSessionTokens: HARNESS_LIMIT_DEFAULTS.maxSessionTokens,
    // A new Question authors the recommended completion allowances (ticket #363);
    // a stored configuration that predates them keeps resolving the same defaults
    // without being re-versioned.
    completionAllowanceTokens: HARNESS_LIMIT_DEFAULTS.completionAllowanceTokens,
    retryCompletionAllowanceTokens: HARNESS_LIMIT_DEFAULTS.retryCompletionAllowanceTokens,
    // A new Question records no Goal token usage of its own (ADR-0044): the
    // resolution seam scores against the Session token limit until the admin
    // deliberately authors a target, so "Reset to defaults" keeps the goal at the
    // limit without storing a second number (#144).
    maxFileBytes: HARNESS_LIMIT_DEFAULTS.maxFileBytes,
    maxSteps: HARNESS_LIMIT_DEFAULTS.maxSteps,
    maxOutputChars: HARNESS_LIMIT_DEFAULTS.maxOutputChars,
    maxTurnInputChars: HARNESS_LIMIT_DEFAULTS.maxTurnInputChars,
    maxSubmissionChars: HARNESS_LIMIT_DEFAULTS.maxSubmissionChars,
    maxFilesPerSubmission: HARNESS_LIMIT_DEFAULTS.maxFilesPerSubmission,
    maxFilesPerTurn: HARNESS_LIMIT_DEFAULTS.maxFilesPerTurn,
  };
  return {
    version: 1,
    // A Conversation needs a system prompt; Open-Ended leaves it null so the
    // examinee's prompt stays in the system role (score parity).
    systemPrompt: type === "conversation" ? "You are a helpful assistant working on the task the user brings." : null,
    templateVariables: type === "conversation" ? conversationTemplateVariables() : [],
    model,
    skills: [],
    limits,
  };
}

/**
 * A new Conversation Question's Guardrails (#181): both are always enforced and
 * the relevance guardrail always blocks. The task-relevance statement stays absent
 * (`null`) so it resolves to the derived Task Scope until the Admin authors one in
 * the workbench. Open-Ended Prompt documents carry no guardrails.
 */
function defaultGuardrails(type: QuestionType): GuardrailPolicy {
  if (type !== "conversation") {
    return {
      modelId: DEFAULT_GUARDRAIL_POLICY.modelId,
      promptInjection: { ...DEFAULT_GUARDRAIL_POLICY.promptInjection },
      taskRelevance: { ...DEFAULT_GUARDRAIL_POLICY.taskRelevance },
    };
  }
  // One helper authors the always-on shape, so a new Question and a workbench save
  // cannot disagree about what "always enforced" stores.
  return alwaysOnGuardrailPolicy(DEFAULT_GUARDRAIL_POLICY);
}

/** A new Question's starting configuration; never Ready until it is filled in. */
export function defaultQuestionConfiguration(
  context: QuestionConfigurationDefaultsContext,
): QuestionConfigurationDocument | null {
  if (isAnswerKeyQuestionType(context.type)) return null;
  const modelId = context.defaultModel;
  return {
    harness: defaultHarness(context.type, modelId),
    agent: {
      name: "Agent Under Test",
      description:
        context.type === "conversation"
          ? "The account-brief writing agent the examinee works with."
          : "The agent that executes the examinee's prompt.",
    },
    // Guardrails are always enforced (#181): a new Conversation authors both on,
    // while an Open-Ended Prompt (which has no enforcement point) carries the
    // neutral default.
    guardrails: defaultGuardrails(context.type),
    // Egress relevance is advisory and opt-in (#54).
    egress: { ...DEFAULT_EGRESS_POLICY },
    materials: [],
    testCases: [],
    referenceConversation: null,
    fileCreation: { ...DEFAULT_FILE_CREATION },
  };
}

// ---------------------------------------------------------------------------
// Validation / normalisation
// ---------------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveNumber(value: unknown, label: string, { integer = false } = {}): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) throw new Error(`${label} must be a positive number.`);
  if (integer && !Number.isInteger(numeric)) throw new Error(`${label} must be a whole number.`);
  return numeric;
}

function optionalNumberInRange(
  value: unknown,
  label: string,
  min: number,
  max: number,
): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric < min || numeric > max) {
    throw new Error(`${label} must be a number between ${min} and ${max}.`);
  }
  return numeric;
}

function stringValue(value: unknown, label: string, { allowEmpty = false } = {}): string {
  if (typeof value !== "string") throw new Error(`${label} must be a string.`);
  const trimmed = value.trim();
  if (!allowEmpty && trimmed === "") throw new Error(`${label} must not be empty.`);
  return value;
}

function normaliseHarness(
  raw: unknown,
  type: QuestionType,
  approvedModels: string[],
  materialContext: MaterialIdentifierContext,
  /**
   * A pre-change document carried a separate scoring "Token budget"; it is the
   * only honest source when the stored Harness Profile predates the one Session
   * token limit (ADR-0043). Never a silent NaN cap.
   */
  legacyTokenBudget: unknown = undefined,
): HarnessProfile {
  if (!isPlainObject(raw)) throw new Error("Harness Profile is required.");
  const modelRaw = raw.model;
  if (!isPlainObject(modelRaw)) throw new Error("Harness Profile model is required.");
  const modelId = stringValue(modelRaw.id, "Model id").trim();
  if (!approvedModels.includes(modelId)) {
    throw new Error(`Model "${modelId}" is not on the approved list (${approvedModels.join(", ")}).`);
  }
  // `model.maxTokens` and `limits.maxTokensPerTurn`/`maxTurns` are retired
  // authored fields (ADR-0043): stored documents that still carry them keep
  // parsing and are normalised away rather than silently mis-scoping the run.
  const model: HarnessModel = {
    id: modelId,
    // A stored document keeps its recorded Temperature; only a document that never
    // recorded one falls back to the historical zero, so a no-op save cannot
    // silently move an existing configuration's sampling to the new-Question
    // default (#212).
    temperature: optionalNumberInRange(modelRaw.temperature, "Temperature", 0, 2) ?? 0,
  };
  const topP = optionalNumberInRange(modelRaw.topP, "Top-p", 0, 1);
  if (topP !== undefined) model.topP = topP;
  if (modelRaw.reasoningEffort !== undefined && modelRaw.reasoningEffort !== null) {
    const effort = stringValue(modelRaw.reasoningEffort, "Reasoning effort").trim();
    if (!isReasoningEffort(effort)) {
      throw new Error(`Reasoning effort must be one of ${REASONING_EFFORTS.join(", ")}.`);
    }
    model.reasoningEffort = effort;
  }

  const limitsRaw = isPlainObject(raw.limits) ? raw.limits : {};
  const limit = (name: keyof HarnessLimits, fallback: number): number =>
    positiveNumber(limitsRaw[name] ?? fallback, `Limits · ${name}`, { integer: true });
  const maxSessionTokens = resolveSessionTokenLimit(
    limitsRaw.maxSessionTokens,
    legacyTokenBudget,
    HARNESS_LIMIT_DEFAULTS.maxSessionTokens,
  );
  // The Goal token usage (ADR-0044) is authored beside the Session token limit.
  // It is absent on a legacy document and on a seeded Question that never
  // authored one, so absence is preserved rather than silently written back: the
  // resolution seam then scores against the Session limit, exactly as before, and
  // a no-op save does not invent a configuration version.
  let goalSessionTokens: number | undefined;
  if (limitsRaw.goalSessionTokens !== undefined && limitsRaw.goalSessionTokens !== null) {
    goalSessionTokens = positiveNumber(limitsRaw.goalSessionTokens, "Limits · goalSessionTokens", { integer: true });
    const violation = goalTokenLimitViolation(goalSessionTokens, maxSessionTokens);
    if (violation !== null) throw new Error(violation.message);
  }
  // The completion allowances (ticket #363) are authored beside the Session limit.
  // Absence is preserved for the same reason: a pre-change document resolves the
  // recommended defaults without gaining a fingerprint or a configuration version.
  let completionAllowanceTokens: number | undefined;
  let retryCompletionAllowanceTokens: number | undefined;
  if (limitsRaw.completionAllowanceTokens !== undefined && limitsRaw.completionAllowanceTokens !== null) {
    completionAllowanceTokens = positiveNumber(
      limitsRaw.completionAllowanceTokens,
      "Limits · completionAllowanceTokens",
      { integer: true },
    );
  }
  if (
    limitsRaw.retryCompletionAllowanceTokens !== undefined &&
    limitsRaw.retryCompletionAllowanceTokens !== null
  ) {
    retryCompletionAllowanceTokens = positiveNumber(
      limitsRaw.retryCompletionAllowanceTokens,
      "Limits · retryCompletionAllowanceTokens",
      { integer: true },
    );
  }
  const limits: HarnessLimits = {
    maxSessionTokens,
    // A goal that exceeds the Session token limit is an unreachable target: the
    // save and the Ready check refuse it with the same machine-readable reason.
    ...(goalSessionTokens !== undefined ? { goalSessionTokens } : {}),
    ...(completionAllowanceTokens !== undefined ? { completionAllowanceTokens } : {}),
    ...(retryCompletionAllowanceTokens !== undefined ? { retryCompletionAllowanceTokens } : {}),
    maxFileBytes: limit("maxFileBytes", HARNESS_LIMIT_DEFAULTS.maxFileBytes),
    maxSteps: limit("maxSteps", HARNESS_LIMIT_DEFAULTS.maxSteps),
    maxOutputChars: limit("maxOutputChars", HARNESS_LIMIT_DEFAULTS.maxOutputChars),
    maxTurnInputChars: limit("maxTurnInputChars", HARNESS_LIMIT_DEFAULTS.maxTurnInputChars),
    maxSubmissionChars: limit("maxSubmissionChars", HARNESS_LIMIT_DEFAULTS.maxSubmissionChars),
    maxFilesPerSubmission: limit("maxFilesPerSubmission", HARNESS_LIMIT_DEFAULTS.maxFilesPerSubmission),
    maxFilesPerTurn: limit("maxFilesPerTurn", HARNESS_LIMIT_DEFAULTS.maxFilesPerTurn),
  };

  // The system prompt is optional on BOTH weighted Question types (#323). Absent,
  // empty or whitespace-only stores as no system prompt: the agent runs with its
  // own default behaviour and no empty system message is sent.
  let systemPrompt: string | null = null;
  if (raw.systemPrompt !== undefined && raw.systemPrompt !== null) {
    const text = stringValue(raw.systemPrompt, "System prompt", { allowEmpty: true });
    if (text.trim() !== "") systemPrompt = normaliseProblemStatementReferences(text);
  }
  // One derived contract feeds save validation, Ready and runtime rendering. The
  // Material identifier context comes from the same document's items (#40–#41,
  // #215), so a title reference is validated against the list the author can see,
  // and a legacy `{{material_N}}` / `{{questionContext}}` alias still validates
  // while never being offered.
  let templateVariables: string[] = [];
  if (systemPrompt !== null) {
    const templateContract = conversationTemplateContract(systemPrompt, materialContext);
    const templateError = conversationTemplateError(templateContract);
    if (templateError !== null) throw new Error(templateError);
    templateVariables = templateContract.used;
  }
  return {
    version: 1,
    systemPrompt,
    templateVariables,
    model,
    skills: normaliseSkills(raw.skills, type),
    limits,
  };
}

function normaliseSkills(raw: unknown, type: QuestionType): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.some((skill) => typeof skill !== "string")) {
    throw new Error("Harness skills must be an array of strings.");
  }
  if (type !== "conversation" && raw.length > 0) {
    throw new Error("Skills apply to Conversation Questions only.");
  }
  return (raw as string[]).map((skill) => skill.trim()).filter((skill) => skill.length > 0);
}

function normaliseTestCases(raw: unknown): ConfigurationTestCase[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error("Test Cases must be an array.");
  const ids = new Set<string>();
  const labels = new Set<string>();
  const cases = raw.map((entry, index) => {
    if (!isPlainObject(entry)) throw new Error(`Test Case ${index + 1} must be an object.`);
    const label = stringValue(entry.label, `Test Case ${index + 1} label`).trim();
    const id = (entry.id === undefined ? "" : stringValue(entry.id, `Test Case ${index + 1} id`)).trim() ||
      label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) ||
      `test-case-${index + 1}`;
    if (ids.has(id)) throw new Error(`Test Case ids must be unique ("${id}" is repeated).`);
    if (labels.has(label)) throw new Error(`Test Case labels must be unique ("${label}" is repeated).`);
    ids.add(id);
    labels.add(label);
    if (typeof entry.input !== "string" || entry.input.trim() === "") {
      throw new Error(`Test Case "${label}" needs input material.`);
    }
    const referenceAnswer = entry.referenceAnswer === undefined ? "" : String(entry.referenceAnswer);
    return {
      id,
      label,
      input: String(entry.input),
      referenceAnswer,
      isLiveCase: entry.isLiveCase === true,
    };
  });
  if (cases.length > 0 && !cases.some((testCase) => testCase.isLiveCase)) cases[0].isLiveCase = true;
  const live = cases.filter((testCase) => testCase.isLiveCase);
  if (live.length > 1) throw new Error("Exactly one Test Case can be the live-run case.");
  return cases;
}

function booleanValue(value: unknown, label: string, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "boolean") throw new Error(`${label} must be true or false.`);
  return value;
}

/**
 * Validates a Material Item's Disclosure. **Allow download** is an authored
 * per-item choice defaulting **off** (#389, superseding ADR-0049), and
 * **Forwardable** is an independent authored choice defaulting **off** (#399).
 * A historical snapshot without `forwardable` resolves it from `downloadable`
 * (the old rule), so a pinned Session and a re-saved no-op keep the behaviour
 * they started with.
 */
function normaliseDisclosure(raw: unknown, label: string): MaterialDisclosure {
  if (raw === undefined || raw === null) return { ...DEFAULT_MATERIAL_DISCLOSURE };
  if (!isPlainObject(raw)) throw new Error(`${label} must be an object with its Disclosure flags.`);
  const shownToExaminee = booleanValue(
    raw.shownToExaminee,
    `${label} shown-to-examinee`,
    DEFAULT_MATERIAL_DISCLOSURE.shownToExaminee,
  );
  const downloadable = booleanValue(
    raw.downloadable,
    `${label} allow-download`,
    DEFAULT_MATERIAL_DISCLOSURE.downloadable,
  );
  // Absent forwardable predates the permission (#399): resolve it from Allow
  // download rather than rewriting the historical record.
  const forwardable =
    raw.forwardable === undefined || raw.forwardable === null
      ? resolveMaterialForwardable({ downloadable })
      : booleanValue(raw.forwardable, `${label} forwardable`, DEFAULT_MATERIAL_DISCLOSURE.forwardable === true);
  return {
    shownToExaminee,
    downloadable,
    forwardable,
    inAgentContext: booleanValue(
      raw.inAgentContext,
      `${label} in-agent-context`,
      DEFAULT_MATERIAL_DISCLOSURE.inAgentContext,
    ),
  };
}

/**
 * Validates the per-Question screening policy (ADR-0033). The policy lives in the
 * configuration document but never in its fingerprint: Validation replays trusted
 * reference content, so enabling or tuning screening must not invalidate a stored
 * certificate (the Attempt Policy precedent). It applies to Conversation only; an
 * Open-Ended or Multiple Choice document resolves to the default policy and
 * rejects an attempt to enable screening where it has no enforcement point.
 */
export function normaliseScreeningPolicy(raw: unknown, type: QuestionType): ScreeningPolicy {
  if (type !== "conversation") {
    if (isPlainObject(raw) && raw.enabled === true) {
      throw new Error("Screening applies to Conversation Questions only.");
    }
    return { ...DEFAULT_SCREENING_POLICY };
  }
  if (raw === undefined || raw === null) return { ...DEFAULT_SCREENING_POLICY };
  if (!isPlainObject(raw)) throw new Error("Screening policy must be an object.");
  const enabled = booleanValue(raw.enabled, "Screening enabled", DEFAULT_SCREENING_POLICY.enabled);
  const action = raw.action === undefined || raw.action === null ? DEFAULT_SCREENING_POLICY.action : raw.action;
  if (typeof action !== "string" || !SCREENING_ACTIONS.includes(action as ScreeningPolicy["action"])) {
    throw new Error(`Screening action must be one of ${SCREENING_ACTIONS.join(", ")}.`);
  }
  const threshold =
    optionalNumberInRange(raw.threshold, "Screening threshold", 0, 1) ?? DEFAULT_SCREENING_POLICY.threshold;
  if (threshold <= 0) throw new Error("Screening threshold must be greater than 0.");
  let modelId: string | null = null;
  if (raw.modelId !== undefined && raw.modelId !== null) {
    if (typeof raw.modelId !== "string") throw new Error("Screening Model id must be a string.");
    modelId = raw.modelId.trim() === "" ? null : raw.modelId.trim();
  }
  // Off-task detection is an explicit opt-in (ADR-0039): a stored policy that
  // predates it resolves to off, so an upgrade never widens what is refused.
  const detectOffTask = booleanValue(
    raw.detectOffTask,
    "Screening off-task detection",
    DEFAULT_SCREENING_POLICY.detectOffTask,
  );
  return { enabled, action: action as ScreeningPolicy["action"], threshold, modelId, detectOffTask };
}

/**
 * Validates the two independent guardrail policies (ADR-0042). A pre-change
 * document that only carries the legacy screening policy resolves through the one
 * migration path; a Question with no policy resolves to both guardrails off.
 */
export function normaliseGuardrailPolicy(raw: unknown, type: QuestionType): GuardrailPolicy {
  if (!isWeightedQuestionType(type)) {
    const anyEnabled =
      isPlainObject(raw) &&
      (isPlainObject(raw.promptInjection) && raw.promptInjection.enabled === true ||
        isPlainObject(raw.taskRelevance) && raw.taskRelevance.enabled === true);
    if (anyEnabled) throw new Error("Guardrails do not apply to answer-key Questions.");
    return {
      ...DEFAULT_GUARDRAIL_POLICY,
      promptInjection: { ...DEFAULT_GUARDRAIL_POLICY.promptInjection },
      taskRelevance: { ...DEFAULT_GUARDRAIL_POLICY.taskRelevance },
    };
  }
  if (raw === undefined || raw === null) {
    return {
      ...DEFAULT_GUARDRAIL_POLICY,
      promptInjection: { ...DEFAULT_GUARDRAIL_POLICY.promptInjection },
      taskRelevance: { ...DEFAULT_GUARDRAIL_POLICY.taskRelevance },
    };
  }
  if (!isPlainObject(raw)) throw new Error("Guardrail policy must be an object.");
  // The legacy single policy remains the migration source (ADR-0042).
  if (!isPlainObject(raw.promptInjection) && !isPlainObject(raw.taskRelevance)) {
    return guardrailPolicyFromScreening(normaliseScreeningPolicy(raw, type));
  }
  const promptRaw = isPlainObject(raw.promptInjection) ? raw.promptInjection : {};
  const taskRaw = isPlainObject(raw.taskRelevance) ? raw.taskRelevance : {};
  const threshold = (value: unknown, label: string): number => {
    const resolved = optionalNumberInRange(value, label, 0, 1) ?? DEFAULT_GUARDRAIL_POLICY.promptInjection.threshold;
    if (resolved <= 0) throw new Error(`${label} must be greater than 0.`);
    return resolved;
  };
  let modelId: string | null = null;
  if (raw.modelId !== undefined && raw.modelId !== null) {
    if (typeof raw.modelId !== "string") throw new Error("Guardrail Model id must be a string.");
    modelId = raw.modelId.trim() === "" ? null : raw.modelId.trim();
  }
  const action = taskRaw.action === undefined || taskRaw.action === null ? "block" : taskRaw.action;
  if (typeof action !== "string" || !SCREENING_ACTIONS.includes(action as ScreeningAction)) {
    throw new Error(`Task-Relevance action must be one of ${SCREENING_ACTIONS.join(", ")}.`);
  }
  // The authored on-task statement (#125) is a guardrail-policy setting, not an
  // instrument input: blank/absent stores `null` so the classifier falls back to
  // the derived Task Scope, and it never enters the configuration/material hashes.
  let taskScope: string | null = null;
  if (taskRaw.taskScope !== undefined && taskRaw.taskScope !== null) {
    taskScope = stringValue(taskRaw.taskScope, "Task-Relevance on-task statement", { allowEmpty: true }).trim();
    if (taskScope === "") taskScope = null;
  }
  return {
    modelId,
    promptInjection: {
      enabled: booleanValue(promptRaw.enabled, "Prompt-Injection Guardrail enabled", false),
      threshold: threshold(promptRaw.threshold, "Prompt-Injection Guardrail threshold"),
    },
    taskRelevance: {
      enabled: booleanValue(taskRaw.enabled, "Task-Relevance Guardrail enabled", false),
      action: action as ScreeningAction,
      threshold: threshold(taskRaw.threshold, "Task-Relevance Guardrail threshold"),
      taskScope,
    },
  };
}

/**
 * Validates the per-Question egress relevance policy (ADR-0037, ticket #54). Like
 * the Screening Policy it lives in the configuration document but never in its
 * fingerprint: tuning the task's source-material statement must not invalidate a
 * stored certificate. It applies to Conversation only, where networked Tools can
 * run; an Open-Ended or Multiple Choice document resolves to the default policy.
 */
export function normaliseEgressPolicy(raw: unknown, type: QuestionType): EgressPolicy {
  if (type !== "conversation") {
    if (isPlainObject(raw) && raw.enabled === true) {
      throw new Error("Egress relevance applies to Conversation Questions only.");
    }
    return { ...DEFAULT_EGRESS_POLICY };
  }
  if (raw === undefined || raw === null) return { ...DEFAULT_EGRESS_POLICY };
  if (!isPlainObject(raw)) throw new Error("Egress policy must be an object.");
  const enabled = booleanValue(raw.enabled, "Egress relevance enabled", DEFAULT_EGRESS_POLICY.enabled);
  const scope = stringValue(raw.scope ?? "", "Egress relevance scope", { allowEmpty: true }).trim();
  const threshold =
    optionalNumberInRange(raw.threshold, "Egress relevance threshold", 0, 1) ??
    DEFAULT_EGRESS_POLICY.threshold;
  if (threshold <= 0) throw new Error("Egress relevance threshold must be greater than 0.");
  let modelId: string | null = null;
  if (raw.modelId !== undefined && raw.modelId !== null) {
    if (typeof raw.modelId !== "string") throw new Error("Egress relevance Model id must be a string.");
    modelId = raw.modelId.trim() === "" ? null : raw.modelId.trim();
  }
  return { enabled, scope, threshold, modelId };
}

/**
 * Derives the statement of what a Question is about: the Question statement plus
 * the titles and leading text of every Material Item. It seeds the egress
 * relevance scope (#54), which the Admin may edit, and is the pinned task context
 * of off-task screening (ADR-0039), which is always derived and never authored
 * separately so the refusal cannot depend on an editable value.
 */
export function deriveTaskScope(
  statement: string,
  materials: readonly MaterialItem[],
  assets: readonly QuestionAssetRecord[] = [],
): string {
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const parts: string[] = [];
  const trimmedStatement = statement.trim();
  if (trimmedStatement !== "") parts.push(trimmedStatement);
  const materialNotes: string[] = [];
  for (const item of materials) {
    if (item.kind === "text") {
      const excerpt = (item.text ?? "").replace(/\s+/g, " ").trim().slice(0, 240);
      materialNotes.push(excerpt === "" ? item.title : `${item.title}: ${excerpt}`);
      continue;
    }
    const asset = item.assetId !== undefined ? byId.get(item.assetId) : undefined;
    const excerpt = (asset?.extractedText ?? "").replace(/\s+/g, " ").trim().slice(0, 240);
    materialNotes.push(excerpt === "" ? item.title : `${item.title}: ${excerpt}`);
  }
  if (materialNotes.length > 0) parts.push(`Source material: ${materialNotes.join("; ")}`);
  return parts.join("\n");
}

/**
 * Validates the ordered Material Items (ADR-0028, amended by #421).
 *
 * Only a **weighted** Question (Conversation or Single prompt) carries Materials;
 * an **answer-key** Question (Multiple choice or Ordering) has no Materials, so
 * any legacy value normalises away to an empty list (#421, ADR-0082).
 */
export function normaliseMaterialItems(raw: unknown, type: QuestionType): MaterialItem[] {
  if (isAnswerKeyQuestionType(type)) return [];
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error("Materials must be an ordered array of Material Items.");
  const ids = new Set<string>();
  return raw.map((entry, index) => {
    const label = `Material Item ${index + 1}`;
    if (!isPlainObject(entry)) throw new Error(`${label} must be an object.`);
    const id = (typeof entry.id === "string" ? entry.id : "").trim() || `material-${index + 1}`;
    if (ids.has(id)) throw new Error(`Material Item ids must be unique ("${id}" is repeated).`);
    ids.add(id);
    // A title is a template identifier (#215): a blank one is refused later by
    // the shared `firstMaterialTitleError` so the save, Ready and the Materials
    // editor use the same words.
    if (typeof entry.title !== "string") throw new Error(`${label} title must be a string.`);
    const title = entry.title.trim();
    if (entry.kind !== "text" && entry.kind !== "file") {
      throw new Error(`${label} kind must be "text" or "file".`);
    }
    const disclosure: MaterialDisclosure = normaliseDisclosure(entry.disclosure, label);
    if (entry.kind === "text") {
      const text = typeof entry.text === "string" ? entry.text : "";
      if (text.trim() === "") throw new Error(`${label} (text) needs a text body.`);
      // Keep the authored body byte-for-byte (including surrounding whitespace):
      // a migrated Question must render exactly what it rendered before ADR-0028.
      return { id, kind: "text" as const, title, text, disclosure };
    }
    const assetId = Number(entry.assetId);
    if (!Number.isInteger(assetId) || assetId <= 0) {
      throw new Error(`${label} (file) needs a Question Asset id.`);
    }
    return { id, kind: "file" as const, title, assetId, disclosure };
  });
}

/**
 * A configuration document as it may sit in an older immutable snapshot: a
 * pre-ADR-0028 snapshot carries a Materials string, and a pre-ADR-0033 snapshot
 * has no screening policy. The upgrade helper is the defensive read path.
 */
export type PersistedQuestionConfiguration = Omit<
  QuestionConfigurationDocument,
  "guardrails" | "egress" | "materials"
> & {
  materials: MaterialItem[] | string;
  /** The two guardrail policies (ADR-0042). */
  guardrails?: GuardrailPolicy;
  /** The retired single screening policy (ADR-0033); the migration source. */
  screening?: ScreeningPolicy;
  egress?: EgressPolicy;
};

/**
 * Converts a pre-ADR-0028 configuration snapshot's single Materials string into a
 * Material Item list and backfills a missing screening policy. Used by the
 * migration and as a defensive upgrade for old snapshots read back during rollout.
 */
export function upgradeLegacyMaterials(
  configuration: PersistedQuestionConfiguration,
  type: QuestionType,
): QuestionConfigurationDocument {
  const { screening: legacyScreening, ...document } = configuration;
  const guardrails =
    configuration.guardrails ??
    (legacyScreening ? guardrailPolicyFromScreening(legacyScreening) : { ...DEFAULT_GUARDRAIL_POLICY });
  const egress = configuration.egress ?? { ...DEFAULT_EGRESS_POLICY };
  if (!isWeightedQuestionType(type)) {
    return {
      ...document,
      guardrails: { ...DEFAULT_GUARDRAIL_POLICY },
      egress: { ...DEFAULT_EGRESS_POLICY },
      materials: [],
      fileCreation: { ...DEFAULT_FILE_CREATION },
    };
  }
  const legacy = configuration.materials;
  const materials = Array.isArray(legacy)
    ? resolveMaterialItems(legacy)
    : materialItemsFromLegacyText(typeof legacy === "string" ? legacy : "");
  // A Single prompt has no guardrail enforcement point yet (#270), so its stored
  // policies stay neutral; Materials are real on both weighted types (#321).
  if (type === "open_ended") {
    return {
      ...document,
      guardrails: { ...DEFAULT_GUARDRAIL_POLICY },
      egress: { ...DEFAULT_EGRESS_POLICY },
      materials,
      fileCreation: configuration.fileCreation ?? { ...DEFAULT_FILE_CREATION },
    };
  }
  return {
    ...document,
    guardrails,
    egress,
    materials,
    fileCreation: configuration.fileCreation ?? { ...DEFAULT_FILE_CREATION },
  };
}

function normaliseReferenceConversation(
  raw: unknown,
  materials: readonly MaterialItem[],
): ConfigurationReferenceConversation | null {
  if (raw === undefined || raw === null) return null;
  if (!isPlainObject(raw)) throw new Error("Reference Conversation must be an object.");
  if (!Array.isArray(raw.turns) || raw.turns.length === 0) {
    throw new Error("Reference Conversation needs at least one Turn input.");
  }
  const turns = raw.turns.map((turn, index) => {
    if (!isPlainObject(turn)) throw new Error(`Reference Conversation Turn ${index + 1} must be an object.`);
    const input = stringValue(turn.input, `Reference Conversation Turn ${index + 1} input`);
    // The optional per-Turn `label` is retired (#198). A legacy stored document
    // that still carries one parses cleanly: the value is tolerated and dropped
    // here, so the normalised document, the canonical fingerprint and the next
    // save are all label-free.
    // Reference-only attachments (#391) keep their stable ids and are validated
    // structurally here; capability/Asset checks run on the save/import path.
    const attachments = normaliseReferenceAttachments(
      turn.attachments,
      materials,
      `Reference Conversation Turn ${index + 1}`,
    );
    return { input, ...(attachments.length > 0 ? { attachments } : {}) };
  });
  // The retired `submission` field (#145) is tolerated and ignored: a legacy stored
  // document that still carries the authored reference submission parses cleanly
  // and normalises to the same document as one that does not, so it never throws
  // and the retired value never leaks into the fingerprint.
  const stringList = (value: unknown, label: string): string[] | undefined => {
    if (value === undefined || value === null) return undefined;
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string" || entry.trim() === "")) {
      throw new Error(`Reference Conversation ${label} must be an array of non-empty strings.`);
    }
    return value.map((entry) => (entry as string).trim());
  };
  const requiredToolCalls = stringList(raw.requiredToolCalls, "required Tool calls");
  const requiredArtifacts = stringList(raw.requiredArtifacts, "required Artifacts");
  return {
    turns,
    ...(requiredToolCalls && requiredToolCalls.length > 0 ? { requiredToolCalls } : {}),
    ...(requiredArtifacts && requiredArtifacts.length > 0 ? { requiredArtifacts } : {}),
  };
}

/**
 * The optional "Files in the deliverable" capability (#324). Both weighted types
 * may enable it; an enabled policy needs a non-empty subset of the four formats,
 * and anything else is refused with the formats the author can choose.
 */
export function normaliseFileCreation(raw: unknown, type: QuestionType): FileCreationPolicy {
  if (!isWeightedQuestionType(type)) return { ...DEFAULT_FILE_CREATION };
  if (raw === undefined || raw === null) return { ...DEFAULT_FILE_CREATION };
  if (!isPlainObject(raw)) throw new Error("Files in the deliverable must be an object.");
  const enabled = raw.enabled === true;
  const formatsRaw = raw.formats;
  let formats: FileCreationFormat[] = [];
  if (formatsRaw !== undefined && formatsRaw !== null) {
    if (!Array.isArray(formatsRaw)) throw new Error("Files in the deliverable formats must be an array.");
    for (const entry of formatsRaw) {
      if (typeof entry !== "string" || !FILE_CREATION_FORMATS.includes(entry as FileCreationFormat)) {
        throw new Error(
          `Files in the deliverable formats must be among ${FILE_CREATION_FORMATS.join(", ")}.`,
        );
      }
      const format = entry as FileCreationFormat;
      if (!formats.includes(format)) formats.push(format);
    }
  }
  if (!enabled) return { ...DEFAULT_FILE_CREATION };
  if (formats.length === 0) {
    throw new Error("Files in the deliverable needs at least one format when it is on.");
  }
  return { enabled: true, formats };
}

/**
 * Validates and normalises a raw configuration document for a Question Type.
 *
 * Field applicability is enforced here, not just in the UI: Conversation has a
 * system prompt, Materials and a Reference Conversation; Open-Ended has Test
 * Cases with Reference Answers; Multiple Choice has neither. A type change is
 * handled by the caller replacing the document with defaults.
 */
export function normaliseQuestionConfiguration(
  raw: unknown,
  context: ConfigurationContractContext,
): ConfigurationResult {
  if (isAnswerKeyQuestionType(context.type)) return { ok: true, value: null };
  try {
    if (!isPlainObject(raw)) throw new Error("Configuration is required.");
    const approvedModels = context.approvedModels;
    // Materials normalise first: the Harness Profile's system prompt references
    // their identifiers (`{{material_N}}`), so save validation checks one document
    // contract against the same items the author authored (#40–#41).
    // Both weighted types can author Materials (#321/#323); Multiple choice keeps
    // none because it has no agent and no template-bearing field.
    const materials = normaliseMaterialItems(raw.materials, context.type);
    // A Material title is the system-prompt identifier (#215): refuse an unusable
    // one here, with the same words the Materials editor shows inline.
    const titleError = firstMaterialTitleError(materials);
    if (titleError !== null) throw new Error(titleError);
    // A pre-change document carried a `budgets` block: its legacy `tokenBudget`
    // is still read as the Harness Profile fallback (ADR-0043), and the retired
    // execution budget is ignored (ADR-0041).
    const legacyBudgetsRaw = isPlainObject(raw.budgets) ? raw.budgets : {};
    const harness = normaliseHarness(
      raw.harness,
      context.type,
      approvedModels,
      materialIdentifierContext(materials),
      legacyBudgetsRaw.tokenBudget,
    );
    const fileCreation = normaliseFileCreation(raw.fileCreation, context.type);
    const guardrails = normaliseGuardrailPolicy(raw.guardrails ?? raw.screening, context.type);
    // The Single prompt's submission guardrail (#270) may author its relevance
    // scope with the same identifiers the system prompt offers; resolve them
    // before the classifier reads the scope, so save refuses an unresolvable one.
    const authoredScope = guardrails.taskRelevance.taskScope?.trim() ?? "";
    if (authoredScope !== "") {
      const scopeError = conversationTemplateError(
        conversationTemplateContract(authoredScope, materialIdentifierContext(materials)),
      );
      if (scopeError !== null) throw new Error(`Task-Relevance on-task statement: ${scopeError}`);
    }
    const agentRaw = isPlainObject(raw.agent) ? raw.agent : {};
    const agent = {
      name: stringValue(agentRaw.name ?? "Agent Under Test", "Agent name").trim(),
      description: stringValue(agentRaw.description ?? "", "Agent description", { allowEmpty: true }).trim(),
    };
    if (context.type === "conversation") {
      const referenceConversation = normaliseReferenceConversation(raw.referenceConversation, materials);
      return {
        ok: true,
        value: {
          harness,
          agent,
          guardrails,
          egress: normaliseEgressPolicy(raw.egress, context.type),
          materials,
          testCases: [],
          referenceConversation,
          fileCreation,
        },
      };
    }
    // The one-reference-prompt contract (ticket T-20261214-001): the authored
    // prompt is canonical and the internal replay case is derived from it. A
    // legacy document without it still reads its authored Test Cases untouched.
    let referencePrompt: string | undefined;
    if (raw.referencePrompt !== undefined) {
      if (typeof raw.referencePrompt !== "string") throw new Error("Reference prompt must be text.");
      referencePrompt = raw.referencePrompt;
    }
    // Reference prompt attachments (#410): reference-only, validated
    // structurally here and gated on save/Ready/replay. Absent or empty is
    // omitted so a text-only Reference prompt keeps its exact document/hash.
    const referencePromptAttachments = normaliseReferenceAttachments(
      raw.referencePromptAttachments,
      materials,
      "Reference prompt",
    );
    const testCases =
      referencePrompt === undefined
        ? normaliseTestCases(raw.testCases)
        : referencePrompt.trim() === ""
          ? []
          : [
              {
                id: "reference-prompt",
                label: "Reference prompt",
                input: "",
                referenceAnswer: referencePrompt.trim(),
                isLiveCase: true,
              },
            ];
    return {
      ok: true,
      value: {
        harness,
        agent,
        guardrails,
        egress: normaliseEgressPolicy(raw.egress, context.type),
        materials,
        ...(referencePrompt === undefined ? {} : { referencePrompt }),
        ...(referencePromptAttachments.length > 0 ? { referencePromptAttachments } : {}),
        testCases,
        referenceConversation: null,
        fileCreation,
      },
    };
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
}

export function canonicalConfigurationDocument(
  configuration: QuestionConfigurationDocument,
  assetHashes: Readonly<Record<number, string>> = {},
): Record<string, unknown> {
  return {
    harness: {
      systemPrompt: configuration.harness.systemPrompt,
      templateVariables: [...configuration.harness.templateVariables].sort(),
      model: { ...configuration.harness.model },
      skills: [...configuration.harness.skills].sort(),
      // Both authored token numbers enter the hash (ADR-0044): the Session token
      // limit and, when recorded, the Goal token usage. A document that records no
      // goal hashes exactly as it did before, so a legacy/seeded configuration is
      // not re-versioned by this change.
      limits: { ...configuration.harness.limits },
    },
    agent: { ...configuration.agent },
    // The file-creation capability enters the hash only when enabled, so a
    // configuration that never used it hashes exactly as before (#324).
    ...(configuration.fileCreation?.enabled
      ? { fileCreation: { enabled: true, formats: [...configuration.fileCreation.formats] } }
      : {}),
    // The retired execution-budget field (ADR-0041) is deliberately absent: the
    // document has no budget block, so every stored configuration hash changes
    // once and Ready is re-issued by re-seeding.
    // `screening` and `egress` are deliberately absent (ADR-0033; ADR-0037 #54):
    // they are mutable per-Question policies, not instrument inputs, and Validation
    // replays trusted reference content without them. Excluding them keeps a
    // policy change from invalidating Ready (the Attempt Policy precedent,
    // ADR-0017).
    // Materials enter the hash through the shared canonical form: content, ids,
    // titles, Disclosure and authored order (#265 extraction).
    materials: canonicalMaterialItems(configuration.materials, assetHashes),
    // The authored Reference prompt participates in the fingerprint (T-20261214-001);
    // a legacy document without it hashes exactly as before.
    ...(configuration.referencePrompt === undefined ? {} : { referencePrompt: configuration.referencePrompt }),
    // Reference prompt attachments (#410) enter the fingerprint/material hash only
    // when present, so a text-only Reference prompt hashes exactly as before.
    ...((configuration.referencePromptAttachments?.length ?? 0) > 0
      ? {
          referencePromptAttachments: canonicalReferenceAttachments(
            configuration.referencePromptAttachments,
            assetHashes,
          ),
        }
      : {}),
    testCases: configuration.testCases.map((testCase) => ({
      id: testCase.id,
      label: testCase.label,
      input: testCase.input,
      referenceAnswer: testCase.referenceAnswer,
      isLiveCase: testCase.isLiveCase,
    })),
    referenceConversation: configuration.referenceConversation
      ? {
          // The retired per-Turn `label` (#198) is outside the fingerprint, so a
          // legacy document and a label-free one normalise and hash identically.
          turns: configuration.referenceConversation.turns.map((turn) => ({
            input: turn.input,
            ...((turn.attachments?.length ?? 0) > 0
              ? { attachments: canonicalReferenceAttachments(turn.attachments, assetHashes) }
              : {}),
          })),
        }
      : null,
  };
}

/**
 * The canonical Material Items that enter a fingerprint (#265 extraction): a text
 * item by its body, a file item by its immutable Asset content hash (ADR-0028), so
 * swapping the bytes behind an id can never leave Ready stale. The authored order
 * is significant (it is the order the examinee reads and the Agent receives), so
 * reordering a Material Item changes the hash too.
 */
export function canonicalMaterialItems(
  materials: readonly MaterialItem[],
  assetHashes: Readonly<Record<number, string>> = {},
): Record<string, unknown>[] {
  return materials.map((item) => {
    const forwardable = resolveMaterialForwardable(item.disclosure);
    // Forwardable enters the fingerprint whenever it differs from Allow download
    // — the old rule's effective permission. When it equals downloadable the
    // canonical form omits it, so a historical snapshot without the field and
    // an explicit no-op save hash identically and Ready is not dropped (#399).
    const disclosure: Record<string, unknown> = {
      shownToExaminee: item.disclosure.shownToExaminee,
      downloadable: item.disclosure.downloadable,
      ...(forwardable !== item.disclosure.downloadable ? { forwardable } : {}),
      inAgentContext: item.disclosure.inAgentContext,
    };
    return {
      id: item.id,
      kind: item.kind,
      title: item.title,
      ...(item.kind === "text"
        ? { text: item.text ?? "" }
        : { assetId: item.assetId ?? null, contentHash: assetHashes[item.assetId ?? -1] ?? "" }),
      disclosure,
    };
  });
}
