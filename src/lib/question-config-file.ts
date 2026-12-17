/**
 * The exported Question configuration file contract (#208/#209).
 *
 * One module owns the versioned file that Export config produces and Import
 * config validates against; nothing else may define the shape. The file is a
 * pure, immutable snapshot of one saved configuration version — the instrument
 * shell plus the configuration document — wrapped in provenance the importer and
 * a reviewer can read: the Question key and type, the version, when it was saved,
 * who saved it and the three fingerprints.
 *
 * Display metadata does not enter a versioned snapshot, so the file does not carry
 * the title, Function or Expected output: importing a file never rewrites them.
 * File Material Items reference immutable Question Assets by id, which is why the
 * file is deliberately same-Question only (a cross-Question import is a clone).
 *
 * Client-safe on purpose: the workbench imports `parseQuestionConfigFile` in the
 * browser, so this module depends on no database, environment or server module.
 * Save-time semantic validation stays with the server contract; this module only
 * refuses a file that cannot be that contract's snapshot.
 */

import { isAuthoredFieldBehaviour } from "./classification-taxonomy";
import {
  isAnswerKeyQuestionType,
  QUESTION_TYPE_LABELS,
  type QuestionConfigurationSnapshot,
  type QuestionType,
} from "./types";

/** The file's format id; a mismatch is refused rather than guessed at. */
export const QUESTION_CONFIG_FILE_FORMAT = "pfe-question-config/1";

/** The largest file Import config accepts (checked before parsing). */
export const QUESTION_CONFIG_FILE_MAX_BYTES = 1024 * 1024;

/** The provenance every exported configuration file carries. */
export interface QuestionConfigFileProvenance {
  questionKey: string;
  version: number;
  createdAt: string;
  actor: { userId: number | null; name: string };
  hashes: { configHash: string; harnessHash: string; materialHash: string };
}

/** One exported Question configuration file (`pfe-question-config/1`). */
export interface QuestionConfigFile extends QuestionConfigFileProvenance {
  format: typeof QUESTION_CONFIG_FILE_FORMAT;
  questionType: QuestionType;
  snapshot: QuestionConfigurationSnapshot;
}

export interface BuildQuestionConfigFileInput extends QuestionConfigFileProvenance {
  questionType: QuestionType;
  snapshot: QuestionConfigurationSnapshot;
}

/** The downloadable filename for one saved version. */
export function questionConfigFileName(questionKey: string, version: number): string {
  return `${questionKey}-config-v${version}.json`;
}

/** Composes the file from one saved version; the body never reads the editor. */
export function buildQuestionConfigFile(input: BuildQuestionConfigFileInput): QuestionConfigFile {
  return {
    format: QUESTION_CONFIG_FILE_FORMAT,
    questionKey: input.questionKey,
    questionType: input.questionType,
    version: input.version,
    createdAt: input.createdAt,
    actor: { userId: input.actor.userId, name: input.actor.name },
    hashes: {
      configHash: input.hashes.configHash,
      harnessHash: input.hashes.harnessHash,
      materialHash: input.hashes.materialHash,
    },
    // An answer-key Question's stored snapshot omits its configuration document;
    // the file states that explicitly as null so the contract shape is complete,
    // and carries the examinee-only Materials the version froze (#265).
    snapshot: {
      shell: input.snapshot.shell,
      configuration: input.snapshot.configuration ?? null,
      ...(input.snapshot.materials !== undefined ? { materials: input.snapshot.materials } : {}),
    },
  };
}

/**
 * Serialises deterministically: the same saved version always produces the same
 * bytes, so two Admins exporting it get byte-identical files.
 */
export function serialiseQuestionConfigFile(file: QuestionConfigFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

/**
 * The reason Export config is disabled, or `null` when it can run. Kept beside the
 * contract so the disabled state and the route agree on what "no saved version"
 * means (#208).
 */
export function exportConfigUnavailableReason(configurationVersion: number | null): string | null {
  if (configurationVersion !== null) return null;
  return "Save an instrument change once so the Question has a configuration version to export.";
}

const INVALID_SHELL = "The configuration file's question shell is not valid.";
const INVALID_CONFIGURATION = "The configuration file's configuration document is not valid.";
const MISSING_FINGERPRINTS = "This file does not carry its configuration fingerprints.";

export type ParseQuestionConfigFileResult =
  | { ok: true; file: QuestionConfigFile }
  | { ok: false; error: string };

export interface ParseQuestionConfigFileContext {
  /**
   * The Question the import is running inside; the file must name it. Omitted on
   * the New question page, where the file starts a *new* Question and the source
   * key is provenance only.
   */
  questionKey?: string;
  /** The Question's fixed type. Omitted on New question, where the file declares it. */
  questionType?: QuestionType;
  /** The file's byte length already measured by the caller (the picker). */
  byteLength?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function byteLengthOf(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function isQuestionType(value: unknown): value is QuestionType {
  return (
    value === "open_ended" ||
    value === "multiple_choice" ||
    value === "conversation" ||
    value === "ordering"
  );
}

/** The saved shell's required shape; the server re-validates semantics on Save. */
function shellShapeError(shell: unknown, questionType: QuestionType): string | null {
  const invalid = INVALID_SHELL;
  if (!isRecord(shell)) return invalid;
  if (shell.type !== questionType) return invalid;
  if (typeof shell.statement !== "string") return invalid;
  if (!isFiniteNumber(shell.timeLimitSeconds)) return invalid;
  if (!isFiniteNumber(shell.nRuns)) return invalid;
  if (!isRecord(shell.dimensionWeights)) return invalid;
  if (!isRecord(shell.capabilities)) return invalid;
  if (!isFiniteNumber(shell.maxAttempts)) return invalid;
  if (typeof shell.attemptAggregation !== "string") return invalid;
  if (!Array.isArray(shell.fields)) return invalid;
  if (!Array.isArray(shell.options)) return invalid;
  // The optional Allow copying settings (#389): historical files omit them and
  // resolve all three on; a present value must carry its three Booleans.
  if (shell.allowCopy !== undefined && shell.allowCopy !== null) {
    if (!isRecord(shell.allowCopy)) return invalid;
    for (const key of ["problemStatement", "expectedOutput", "materials"] as const) {
      const value = shell.allowCopy[key];
      if (value !== undefined && typeof value !== "boolean") return invalid;
    }
  }
  for (const field of shell.fields) {
    if (!isRecord(field)) return invalid;
    if (typeof field.label !== "string" || typeof field.description !== "string") return invalid;
    if (typeof field.kind !== "string" || typeof field.dimension !== "string") return invalid;
    if (!isFiniteNumber(field.weight)) return invalid;
    // The optional authored Behaviour tag (#385/#390) may sit on any field and
    // must be one of the taxonomy's behaviours or the explicit Unclassified value.
    if (field.behaviour !== undefined && field.behaviour !== null) {
      if (typeof field.behaviour !== "string" || !isAuthoredFieldBehaviour(field.behaviour)) return invalid;
    }
  }
  for (const option of shell.options) {
    if (!isRecord(option)) return invalid;
    if (typeof option.label !== "string" || typeof option.text !== "string") return invalid;
    if (typeof option.isCorrect !== "boolean") return invalid;
  }
  return null;
}

/** A score in [0, 1], as the stored confidence thresholds are. */
function isUnitNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

/** One reference attachment list (#391/#410): upload Asset id or Material Item id. */
function referenceAttachmentsShapeError(value: unknown): string | null {
  if (!Array.isArray(value)) return INVALID_CONFIGURATION;
  for (const attachment of value) {
    if (!isRecord(attachment)) return INVALID_CONFIGURATION;
    if (attachment.source !== "upload" && attachment.source !== "material") return INVALID_CONFIGURATION;
    if (attachment.id !== undefined && !isNonEmptyString(attachment.id)) return INVALID_CONFIGURATION;
    if (attachment.source === "upload") {
      if (!Number.isInteger(attachment.assetId) || (attachment.assetId as number) <= 0) return INVALID_CONFIGURATION;
    } else if (!isNonEmptyString(attachment.materialItemId)) {
      return INVALID_CONFIGURATION;
    }
  }
  return null;
}

/** A saved Test Case: the fields the Validation replay reads. */
function testCaseShapeError(value: unknown): string | null {
  if (!isRecord(value)) return INVALID_CONFIGURATION;
  if (typeof value.id !== "string" || typeof value.label !== "string") return INVALID_CONFIGURATION;
  if (typeof value.input !== "string" || typeof value.referenceAnswer !== "string") return INVALID_CONFIGURATION;
  if (typeof value.isLiveCase !== "boolean") return INVALID_CONFIGURATION;
  return null;
}

/** A saved Material Item: Disclosure flags plus its text or Asset reference. */
function materialShapeError(value: unknown): string | null {
  if (!isRecord(value)) return INVALID_CONFIGURATION;
  if (!isNonEmptyString(value.id) || !isNonEmptyString(value.title)) return INVALID_CONFIGURATION;
  if (value.kind !== "text" && value.kind !== "file") return INVALID_CONFIGURATION;
  if (value.kind === "text" && typeof value.text !== "string") return INVALID_CONFIGURATION;
  if (value.kind === "file" && !Number.isInteger(value.assetId)) return INVALID_CONFIGURATION;
  const disclosure = value.disclosure;
  if (!isRecord(disclosure)) return INVALID_CONFIGURATION;
  for (const channel of ["shownToExaminee", "inAgentContext", "downloadable"] as const) {
    if (typeof disclosure[channel] !== "boolean") return INVALID_CONFIGURATION;
  }
  // Forwardable (#399): a newer file carries the Boolean; a historical export
  // that predates the permission omits it and resolves from Allow download on
  // import and read, so absence is accepted rather than rewritten.
  if (disclosure.forwardable !== undefined && typeof disclosure.forwardable !== "boolean") {
    return INVALID_CONFIGURATION;
  }
  return null;
}

/**
 * An answer-key Question's frozen Materials sit at the snapshot top level (#265);
 * a weighted Question carries its items inside the configuration document. The
 * file carries whichever shape the saved version recorded, and a file that puts
 * them in the wrong place is refused.
 */
function answerKeyMaterialsShapeError(materials: unknown, questionType: QuestionType): string | null {
  if (materials === undefined) return null;
  if (!isAnswerKeyQuestionType(questionType)) return INVALID_CONFIGURATION;
  if (!Array.isArray(materials)) return INVALID_CONFIGURATION;
  for (const material of materials) {
    if (materialShapeError(material) !== null) return INVALID_CONFIGURATION;
  }
  return null;
}

/**
 * The saved configuration document's required shape (null for answer keys). The
 * checks cover every value the editor loader reads, so a malformed file is refused
 * with a readable reason instead of loading a draft that throws (#209).
 */
function configurationShapeError(configuration: unknown, questionType: QuestionType): string | null {
  if (isAnswerKeyQuestionType(questionType)) {
    return configuration === null ? null : INVALID_CONFIGURATION;
  }
  const invalid = INVALID_CONFIGURATION;
  if (!isRecord(configuration)) return invalid;

  const harness = configuration.harness;
  if (!isRecord(harness)) return invalid;
  const model = harness.model;
  if (!isRecord(model) || !isNonEmptyString(model.id) || !isFiniteNumber(model.temperature)) return invalid;
  if (model.topP !== undefined && !isUnitNumber(model.topP)) return invalid;
  if (harness.systemPrompt !== null && typeof harness.systemPrompt !== "string") return invalid;
  if (!Array.isArray(harness.templateVariables)) return invalid;
  if (!harness.templateVariables.every((name) => typeof name === "string")) return invalid;
  const limits = harness.limits;
  if (!isRecord(limits)) return invalid;
  for (const name of [
    "maxSessionTokens",
    "maxFileBytes",
    "maxSteps",
    "maxOutputChars",
    "maxTurnInputChars",
    "maxSubmissionChars",
    "maxFilesPerSubmission",
    "maxFilesPerTurn",
  ] as const) {
    if (!isFiniteNumber(limits[name])) return invalid;
  }
  if (limits.goalSessionTokens !== undefined && !isFiniteNumber(limits.goalSessionTokens)) return invalid;

  const agent = configuration.agent;
  if (!isRecord(agent) || !isNonEmptyString(agent.name) || typeof agent.description !== "string") return invalid;

  if (!Array.isArray(configuration.materials)) return invalid;
  for (const material of configuration.materials) {
    if (materialShapeError(material) !== null) return invalid;
  }
  // The one-reference-prompt contract (ticket T-20261214-001): optional, but it
  // must be text when present, and it replaces the authored Test Case list.
  if (configuration.referencePrompt !== undefined && typeof configuration.referencePrompt !== "string") {
    return invalid;
  }
  // Reference prompt attachments (#410): optional on a text-only Reference
  // prompt; each entry is an upload Asset id or a forwarded Material Item id.
  if (
    configuration.referencePromptAttachments !== undefined &&
    configuration.referencePromptAttachments !== null &&
    referenceAttachmentsShapeError(configuration.referencePromptAttachments) !== null
  ) {
    return invalid;
  }
  if (!Array.isArray(configuration.testCases)) return invalid;
  for (const testCase of configuration.testCases) {
    if (testCaseShapeError(testCase) !== null) return invalid;
  }
  if (configuration.referenceConversation !== null) {
    const reference = configuration.referenceConversation;
    if (!isRecord(reference) || !Array.isArray(reference.turns)) return invalid;
    if (!reference.turns.every((turn) => isRecord(turn) && typeof turn.input === "string")) return invalid;
    // Reference-only Turn attachments (#391): optional on a text-only Turn; when
    // present each is an upload referencing a Question Asset id or a forwarded
    // Material Item id. The save/import path checks capabilities and ownership.
    for (const turn of reference.turns as Record<string, unknown>[]) {
      if (turn.attachments === undefined || turn.attachments === null) continue;
      if (referenceAttachmentsShapeError(turn.attachments) !== null) return invalid;
    }
  }

  const guardrails = configuration.guardrails;
  if (!isRecord(guardrails)) return invalid;
  if (guardrails.modelId !== null && !isNonEmptyString(guardrails.modelId)) return invalid;
  const promptInjection = guardrails.promptInjection;
  if (!isRecord(promptInjection) || !isUnitNumber(promptInjection.threshold)) return invalid;
  const taskRelevance = guardrails.taskRelevance;
  if (!isRecord(taskRelevance) || !isUnitNumber(taskRelevance.threshold)) return invalid;
  if (taskRelevance.taskScope !== null && typeof taskRelevance.taskScope !== "string") return invalid;
  if (taskRelevance.action !== undefined && typeof taskRelevance.action !== "string") return invalid;

  const egress = configuration.egress;
  if (!isRecord(egress)) return invalid;
  if (typeof egress.enabled !== "boolean" || typeof egress.scope !== "string") return invalid;
  if (!isUnitNumber(egress.threshold)) return invalid;
  if (egress.modelId !== null && !isNonEmptyString(egress.modelId)) return invalid;
  return null;
}

/**
 * Parses and validates a candidate configuration file against the Question the
 * import targets. Every refusal is a readable sentence and changes nothing.
 */
export function parseQuestionConfigFile(
  text: string,
  context: ParseQuestionConfigFileContext,
): ParseQuestionConfigFileResult {
  const byteLength = context.byteLength ?? byteLengthOf(text);
  if (byteLength > QUESTION_CONFIG_FILE_MAX_BYTES) {
    return {
      ok: false,
      error: `This file is larger than the ${QUESTION_CONFIG_FILE_MAX_BYTES / (1024 * 1024)} MB configuration-file limit.`,
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, error: "This file is not valid JSON." };
  }
  if (!isRecord(raw)) return { ok: false, error: "This file is not a PFE question configuration." };

  if (raw.format !== QUESTION_CONFIG_FILE_FORMAT) {
    return {
      ok: false,
      error: `This file's format version is not supported; expected "${QUESTION_CONFIG_FILE_FORMAT}".`,
    };
  }
  if (!isNonEmptyString(raw.questionKey)) {
    return { ok: false, error: "This file does not name the Question it belongs to." };
  }
  if (context.questionKey !== undefined && raw.questionKey !== context.questionKey) {
    return {
      ok: false,
      error: `This file belongs to Question "${raw.questionKey}", not "${context.questionKey}".`,
    };
  }
  if (!isQuestionType(raw.questionType)) {
    return { ok: false, error: "This file does not declare a valid Question type." };
  }
  if (context.questionType !== undefined && raw.questionType !== context.questionType) {
    return {
      ok: false,
      error: `This file is a ${QUESTION_TYPE_LABELS[raw.questionType]} configuration, but "${context.questionKey}" is a ${QUESTION_TYPE_LABELS[context.questionType]} Question; a Question's type is fixed at creation.`,
    };
  }
  // On New question the file declares the type the new Question will have.
  const targetType: QuestionType = context.questionType ?? raw.questionType;
  if (!Number.isInteger(raw.version) || (raw.version as number) <= 0) {
    return { ok: false, error: "This file does not declare a valid configuration version." };
  }
  if (!isNonEmptyString(raw.createdAt) || Number.isNaN(Date.parse(raw.createdAt))) {
    return { ok: false, error: "This file does not declare when its configuration was saved." };
  }
  if (!isRecord(raw.actor) || !isNonEmptyString(raw.actor.name)) {
    return { ok: false, error: "This file does not name the actor who saved its configuration." };
  }
  if (raw.actor.userId !== null && !(Number.isInteger(raw.actor.userId) && (raw.actor.userId as number) > 0)) {
    return { ok: false, error: "This file's actor is not valid." };
  }
  if (!isRecord(raw.hashes)) {
    return { ok: false, error: MISSING_FINGERPRINTS };
  }
  // An answer-key Question has no harness or material document, so its saved
  // version records those two hashes as empty strings; the config hash is always
  // present. The file carries the recorded values truthfully.
  if (!isNonEmptyString(raw.hashes.configHash)) {
    return { ok: false, error: MISSING_FINGERPRINTS };
  }
  for (const hash of ["harnessHash", "materialHash"] as const) {
    if (typeof raw.hashes[hash] !== "string") {
      return { ok: false, error: MISSING_FINGERPRINTS };
    }
  }
  if (!isRecord(raw.snapshot)) {
    return { ok: false, error: "This file does not carry a configuration snapshot." };
  }
  const shellError = shellShapeError(raw.snapshot.shell, targetType);
  if (shellError !== null) return { ok: false, error: shellError };
  const configurationError = configurationShapeError(raw.snapshot.configuration, targetType);
  if (configurationError !== null) return { ok: false, error: configurationError };
  const materialsError = answerKeyMaterialsShapeError(raw.snapshot.materials, targetType);
  if (materialsError !== null) return { ok: false, error: materialsError };

  return {
    ok: true,
    file: {
      format: QUESTION_CONFIG_FILE_FORMAT,
      questionKey: raw.questionKey,
      questionType: raw.questionType,
      version: raw.version as number,
      createdAt: raw.createdAt,
      actor: { userId: raw.actor.userId as number | null, name: raw.actor.name },
      hashes: {
        configHash: raw.hashes.configHash as string,
        harnessHash: raw.hashes.harnessHash as string,
        materialHash: raw.hashes.materialHash as string,
      },
      snapshot: raw.snapshot as unknown as QuestionConfigurationSnapshot,
    },
  };
}
