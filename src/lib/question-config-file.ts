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
  type QuestionAssetExtraction,
  type QuestionConfigurationSnapshot,
  type QuestionType,
} from "./types";

/** The current file format id; a mismatch is refused rather than guessed at. */
export const QUESTION_CONFIG_FILE_FORMAT = "pfe-question-config/2";

/** The legacy format id, still importable while its Asset ids resolve (#426). */
export const QUESTION_CONFIG_FILE_LEGACY_FORMAT = "pfe-question-config/1";

/** The largest file Import config accepts (checked before parsing). */
export const QUESTION_CONFIG_FILE_MAX_BYTES = 10 * 1024 * 1024;

/** One embedded Question Asset carried by a v2 file (ADR-0084). */
export interface QuestionConfigFileAsset {
  /** The source Question's Asset id, which the snapshot's references name. */
  assetId: number;
  /** SHA-256 hex of the decoded bytes (the content address). */
  contentHash: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  /** The immutable bytes, standard base64. */
  base64: string;
  /** Extraction metadata preserved when the source Asset carried it. */
  extractedText?: string | null;
  extraction?: QuestionAssetExtraction | null;
}

/** The provenance every exported configuration file carries. */
export interface QuestionConfigFileProvenance {
  questionKey: string;
  version: number;
  createdAt: string;
  actor: { userId: number | null; name: string };
  hashes: { configHash: string; harnessHash: string; materialHash: string };
}

/** One exported Question configuration file (v2 with embedded Assets, or a legacy v1). */
export interface QuestionConfigFile extends QuestionConfigFileProvenance {
  format: typeof QUESTION_CONFIG_FILE_FORMAT | typeof QUESTION_CONFIG_FILE_LEGACY_FORMAT;
  questionType: QuestionType;
  snapshot: QuestionConfigurationSnapshot;
  /** Embedded Asset bytes; always empty for a v1 file and for an answer-key file. */
  assets: QuestionConfigFileAsset[];
}

export interface BuildQuestionConfigFileInput extends QuestionConfigFileProvenance {
  questionType: QuestionType;
  snapshot: QuestionConfigurationSnapshot;
  /** Every Asset the snapshot references; omitted only when it references none. */
  assets?: readonly QuestionConfigFileAsset[];
}

/** The downloadable filename for one saved version. */
export function questionConfigFileName(questionKey: string, version: number): string {
  return `${questionKey}-config-v${version}.json`;
}

/** Composes the file from one saved version; the body never reads the editor. */
export function buildQuestionConfigFile(input: BuildQuestionConfigFileInput): QuestionConfigFile {
  const answerKey = isAnswerKeyQuestionType(input.questionType);
  // Deterministic asset order so the same saved version always exports the same
  // bytes. An answer-key file never carries Materials or embedded Assets (#421).
  const assets = answerKey
    ? []
    : [...(input.assets ?? [])]
        .map((asset) => ({ ...asset }))
        .sort((left, right) =>
          left.contentHash < right.contentHash
            ? -1
            : left.contentHash > right.contentHash
              ? 1
              : left.filename < right.filename
                ? -1
                : left.filename > right.filename
                  ? 1
                  : left.assetId - right.assetId,
        );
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
    // the file states that explicitly as null so the contract shape is complete.
    // It never carries Materials (#421, ADR-0082); any legacy snapshot field is
    // dropped from the exported file.
    snapshot: {
      shell: input.snapshot.shell,
      configuration: input.snapshot.configuration ?? null,
    },
    assets,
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
  /**
   * An optional caller-measured byte length (the picker). It may only make the
   * check stricter: the parser always also measures the actual text, so a small
   * or crafted client value can never bypass the cap.
   */
  byteLength?: number;
  /**
   * The cap for this parse. Defaults to the standalone Question file cap; the
   * Assessment config file passes its own larger cap for nested Question entries.
   */
  maxBytes?: number;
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
  if (
    limits.completionAllowanceTokens !== undefined &&
    !isFiniteNumber(limits.completionAllowanceTokens)
  ) {
    return invalid;
  }
  if (
    limits.retryCompletionAllowanceTokens !== undefined &&
    !isFiniteNumber(limits.retryCompletionAllowanceTokens)
  ) {
    return invalid;
  }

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

const INVALID_ASSETS = "The configuration file's embedded assets are not valid.";

/** Standard base64 decode without Node or DOM globals (pure/client-safe). */
function decodeBase64Strict(value: string): Uint8Array | null {
  if (value.length === 0 || value.length % 4 !== 0) return null;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return null;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  if (padding > 0 && /[^=]/.test(value.slice(-padding))) return null;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const bytes: number[] = [];
  for (let index = 0; index < value.length; index += 4) {
    const chunk = value.slice(index, index + 4);
    const values = [0, 1, 2, 3].map((offset) => {
      const char = chunk[offset] ?? "=";
      return char === "=" ? -1 : alphabet.indexOf(char);
    });
    if (values.some((entry) => entry < -1)) return null;
    // Only the final quantum may carry padding.
    if ((values[2] === -1 || values[3] === -1) && index + 4 !== value.length) return null;
    if (values[0] === -1 || values[1] === -1) return null;
    bytes.push((values[0] << 2) | (values[1] >> 4));
    if (values[2] !== -1) {
      bytes.push(((values[1] & 0x0f) << 4) | (values[2] >> 2));
      if (values[3] !== -1) {
        bytes.push(((values[2] & 0x03) << 6) | values[3]);
      }
    }
  }
  return Uint8Array.from(bytes);
}

function extractionShapeError(value: unknown): string | null {
  if (!isRecord(value)) return INVALID_ASSETS;
  for (const name of ["extractor", "extractorVersion", "format"] as const) {
    if (typeof value[name] !== "string") return INVALID_ASSETS;
  }
  for (const name of ["pageCount", "sheetCount"] as const) {
    if (value[name] !== null && !Number.isInteger(value[name])) return INVALID_ASSETS;
  }
  for (const name of ["characterCount", "originalCharacterCount", "durationMs"] as const) {
    if (!isFiniteNumber(value[name])) return INVALID_ASSETS;
  }
  if (typeof value.truncated !== "boolean") return INVALID_ASSETS;
  if (!Array.isArray(value.warnings) || !value.warnings.every((warning) => typeof warning === "string")) {
    return INVALID_ASSETS;
  }
  return null;
}

/** One embedded Asset's shape and base64/size agreement. */
function configAssetShapeError(value: unknown, index: number): string | null {
  const label = `The configuration file's asset ${index + 1}`;
  // Name the JSON part as well as the human ordinal, so an Assessment file's
  // nested refusal names `questions[n]` and `assets[0]` (ADR-0084, #427).
  const path = ` (assets[${index}])`;
  if (!isRecord(value)) return `${label}${path} is not valid.`;
  const filename = isNonEmptyString(value.filename) ? ` ("${value.filename}")` : "";
  if (!Number.isInteger(value.assetId) || (value.assetId as number) <= 0) {
    return `${label}${filename}${path} does not declare a valid source Asset id.`;
  }
  if (typeof value.contentHash !== "string" || !/^[0-9a-f]{64}$/.test(value.contentHash)) {
    return `${label}${filename}${path} does not carry a valid SHA-256 content hash.`;
  }
  if (!isNonEmptyString(value.filename)) return `${label}${path} does not name its file.`;
  if (!isNonEmptyString(value.mimeType)) return `${label}${filename}${path} does not declare a MIME type.`;
  if (!Number.isInteger(value.sizeBytes) || (value.sizeBytes as number) <= 0) {
    return `${label}${filename}${path} does not declare a valid byte size.`;
  }
  if (typeof value.base64 !== "string" || !isNonEmptyString(value.base64)) {
    return `${label}${filename}${path} does not carry its base64 bytes.`;
  }
  const decoded = decodeBase64Strict(value.base64);
  if (decoded === null) return `${label}${filename}${path} does not carry valid base64 bytes.`;
  if (decoded.byteLength !== value.sizeBytes) {
    return `${label}${filename}${path} base64 bytes do not match its declared byte size.`;
  }
  if (value.extractedText !== undefined && value.extractedText !== null && typeof value.extractedText !== "string") {
    return `${label}${filename}${path} carries invalid extraction text.`;
  }
  if (value.extraction !== undefined && value.extraction !== null) {
    if (extractionShapeError(value.extraction) !== null) {
      return `${label}${filename}${path} carries invalid extraction provenance.`;
    }
  }
  return null;
}

/** Asset ids the validated snapshot references (file Material Items and upload attachments). */
function referencedAssetIds(rawSnapshot: Record<string, unknown>, questionType: QuestionType): number[] {
  if (isAnswerKeyQuestionType(questionType)) return [];
  const configuration = rawSnapshot.configuration;
  if (!isRecord(configuration)) return [];
  const ids = new Set<number>();
  const addUploads = (value: unknown): void => {
    if (!Array.isArray(value)) return;
    for (const attachment of value) {
      if (isRecord(attachment) && attachment.source === "upload" && Number.isInteger(attachment.assetId)) {
        ids.add(attachment.assetId as number);
      }
    }
  };
  if (Array.isArray(configuration.materials)) {
    for (const material of configuration.materials) {
      if (isRecord(material) && material.kind === "file" && Number.isInteger(material.assetId)) {
        ids.add(material.assetId as number);
      }
    }
  }
  addUploads(configuration.referencePromptAttachments);
  if (isRecord(configuration.referenceConversation) && Array.isArray(configuration.referenceConversation.turns)) {
    for (const turn of configuration.referenceConversation.turns) {
      if (isRecord(turn)) addUploads(turn.attachments);
    }
  }
  return [...ids].sort((left, right) => left - right);
}

/**
 * Parses and validates a candidate configuration file against the Question the
 * import targets. Every refusal is a readable sentence and changes nothing.
 */
export function parseQuestionConfigFile(
  text: string,
  context: ParseQuestionConfigFileContext,
): ParseQuestionConfigFileResult {
  const byteLength = Math.max(context.byteLength ?? 0, byteLengthOf(text));
  const maxBytes = context.maxBytes ?? QUESTION_CONFIG_FILE_MAX_BYTES;
  if (byteLength > maxBytes) {
    return {
      ok: false,
      error: `This file is larger than the ${maxBytes / (1024 * 1024)} MB configuration-file limit.`,
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, error: "This file is not valid JSON." };
  }
  if (!isRecord(raw)) return { ok: false, error: "This file is not a PFE question configuration." };

  if (raw.format !== QUESTION_CONFIG_FILE_FORMAT && raw.format !== QUESTION_CONFIG_FILE_LEGACY_FORMAT) {
    return {
      ok: false,
      error: `This file's format version is not supported; expected "${QUESTION_CONFIG_FILE_FORMAT}" or the legacy "${QUESTION_CONFIG_FILE_LEGACY_FORMAT}".`,
    };
  }
  const legacyFormat = raw.format === QUESTION_CONFIG_FILE_LEGACY_FORMAT;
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
  // Answer-key files never carry Materials (#421, ADR-0082): a legacy file that
  // still has a top-level `materials` field imports without retaining it. A
  // weighted file's Materials live in its configuration document, so a top-level
  // value there is not valid.
  if (raw.snapshot.materials !== undefined && !isAnswerKeyQuestionType(targetType)) {
    return { ok: false, error: INVALID_CONFIGURATION };
  }
  const answerKey = isAnswerKeyQuestionType(targetType);
  const embedded: QuestionConfigFileAsset[] = [];
  if (legacyFormat) {
    // v1 never embeds bytes (#426): a legacy import clones Assets from the source
    // Question when its ids resolve.
    if (raw.assets !== undefined) {
      return {
        ok: false,
        error: `A ${QUESTION_CONFIG_FILE_LEGACY_FORMAT} file does not carry embedded assets; export the Question as ${QUESTION_CONFIG_FILE_FORMAT}.`,
      };
    }
  } else {
    if (!Array.isArray(raw.assets)) {
      return {
        ok: false,
        error: `A ${QUESTION_CONFIG_FILE_FORMAT} file must carry an assets array.`,
      };
    }
    if (answerKey && raw.assets.length > 0) {
      return {
        ok: false,
        error: "An answer-key Question configuration carries no Materials or embedded assets.",
      };
    }
    const seenAssetIds = new Set<number>();
    for (const [index, candidate] of raw.assets.entries()) {
      const shapeError = configAssetShapeError(candidate, index);
      if (shapeError !== null) return { ok: false, error: shapeError };
      const asset = candidate as Record<string, unknown>;
      const assetId = asset.assetId as number;
      if (seenAssetIds.has(assetId)) {
        return {
          ok: false,
          error: `The configuration file carries more than one asset with Asset id ${assetId}.`,
        };
      }
      seenAssetIds.add(assetId);
      embedded.push({
        assetId,
        contentHash: asset.contentHash as string,
        filename: asset.filename as string,
        mimeType: asset.mimeType as string,
        sizeBytes: asset.sizeBytes as number,
        base64: asset.base64 as string,
        ...(asset.extractedText !== undefined
          ? { extractedText: asset.extractedText as string | null }
          : {}),
        ...(asset.extraction !== undefined
          ? { extraction: asset.extraction as QuestionAssetExtraction | null }
          : {}),
      });
    }
    // v2 carries the bytes for every referenced Asset, so the import never needs
    // the source Question; a missing or unused embedded entry is malformed.
    const referenced = referencedAssetIds(raw.snapshot as Record<string, unknown>, targetType);
    for (const assetId of referenced) {
      if (!seenAssetIds.has(assetId)) {
        return {
          ok: false,
          error: `The configuration file references Asset id ${assetId}, but its embedded assets do not include it.`,
        };
      }
    }
    for (const assetId of seenAssetIds) {
      if (!referenced.includes(assetId)) {
        return {
          ok: false,
          error: `The configuration file embeds Asset id ${assetId}, but the configuration does not reference it.`,
        };
      }
    }
  }

  return {
    ok: true,
    file: {
      format: raw.format,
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
      // Rebuild the snapshot without any legacy top-level Materials (#421).
      snapshot: {
        shell: raw.snapshot.shell as unknown as QuestionConfigurationSnapshot["shell"],
        configuration: raw.snapshot.configuration as unknown as QuestionConfigurationSnapshot["configuration"],
      },
      assets: embedded,
    },
  };
}
