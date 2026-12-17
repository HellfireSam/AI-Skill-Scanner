/**
 * The exported Assessment configuration file contract (#427, ADR-0084).
 *
 * One module owns the `pfe-assessment-config/1` file that Export config on the
 * Assessment builder produces and Import config on the Assessments list validates
 * against. It is a pure, self-contained snapshot of the Assessment's saved draft
 * settings and its ordered Questions, each carrying the full saved Question
 * configuration snapshot and the same embedded `assets` shape as a
 * `pfe-question-config/2` file. Named Examinees are never part of the file.
 *
 * Client-safe on purpose: the Assessments list and the builder import this module
 * in the browser, so it depends on no database, environment or server module.
 * The nested Question entries are validated by the shared Question file parser,
 * so v1 and v2 Question snapshots stay importable under one contract.
 */

import {
  defaultAssessmentType,
  isAssessmentType,
  type AssessmentType,
} from "./classification-taxonomy";
import {
  DEFAULT_ASSESSMENT_ATTEMPT_POLICY,
  DEFAULT_ASSESSMENT_WEIGHTS,
  validateAssessmentAttemptPolicy,
  validateAssessmentDueDate,
  validateAssessmentTimeLimit,
} from "./assessment-rules";
import {
  QUESTION_CONFIG_FILE_MAX_BYTES,
  parseQuestionConfigFile,
  type QuestionConfigFile,
  type QuestionConfigFileAsset,
} from "./question-config-file";
import type { AttemptPolicy, DimensionWeights } from "./types";

/** The Assessment config file format id; a mismatch is refused, never guessed. */
export const ASSESSMENT_CONFIG_FILE_FORMAT = "pfe-assessment-config/1";

/** The largest Assessment config file Import config accepts (checked before parsing). */
export const ASSESSMENT_CONFIG_FILE_MAX_BYTES = 25 * 1024 * 1024;

/** The saved Assessment settings carried by the file (never Examinees). */
export interface AssessmentConfigFileSettings {
  name: string;
  type: AssessmentType;
  description: string;
  /** The display-only due date (`YYYY-MM-DD`), or null when none is set. */
  dueDate: string | null;
  weights: DimensionWeights;
  attemptPolicy: AttemptPolicy;
  timeLimitSeconds: number;
}

/**
 * One ordered Question entry. It is a complete Question configuration file
 * (`pfe-question-config/2`, or a legacy v1 entry) plus the Question's display
 * metadata, which never enters a configuration snapshot.
 */
export interface AssessmentConfigFileQuestion extends QuestionConfigFile {
  title: string;
  desiredAnswer: string;
}

/** The provenance every exported Assessment configuration file carries. */
export interface AssessmentConfigFileProvenance {
  exportedAt: string;
  actor: { userId: number | null; name: string };
}

export interface AssessmentConfigFile extends AssessmentConfigFileProvenance {
  format: typeof ASSESSMENT_CONFIG_FILE_FORMAT;
  assessment: AssessmentConfigFileSettings;
  /** The Assessment's Questions in delivery order. */
  questions: AssessmentConfigFileQuestion[];
}

export interface BuildAssessmentConfigFileInput extends AssessmentConfigFileProvenance {
  assessment: AssessmentConfigFileSettings;
  questions: readonly AssessmentConfigFileQuestion[];
}

/** The downloadable filename for one Assessment. */
export function assessmentConfigFileName(name: string): string {
  const base = name
    .trim()
    // Drop path components and characters that are unsafe in a filename, then
    // collapse whitespace and trim leading/trailing dots/spaces.
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^\.+|[. ]+$/g, "")
    .slice(0, 80)
    .trim();
  return `${base === "" ? "assessment" : base}-assessment-config.json`;
}

/** Composes the file from the saved Assessment state; never reads the editor. */
export function buildAssessmentConfigFile(
  input: BuildAssessmentConfigFileInput,
): AssessmentConfigFile {
  return {
    format: ASSESSMENT_CONFIG_FILE_FORMAT,
    exportedAt: input.exportedAt,
    actor: { userId: input.actor.userId, name: input.actor.name },
    assessment: {
      name: input.assessment.name,
      type: input.assessment.type,
      description: input.assessment.description,
      dueDate: input.assessment.dueDate,
      weights: { ...input.assessment.weights },
      attemptPolicy: { ...input.assessment.attemptPolicy },
      timeLimitSeconds: input.assessment.timeLimitSeconds,
    },
    questions: input.questions.map((question) => ({
      questionKey: question.questionKey,
      questionType: question.questionType,
      title: question.title,
      desiredAnswer: question.desiredAnswer,
      version: question.version,
      createdAt: question.createdAt,
      actor: { userId: question.actor.userId, name: question.actor.name },
      hashes: {
        configHash: question.hashes.configHash,
        harnessHash: question.hashes.harnessHash,
        materialHash: question.hashes.materialHash,
      },
      format: question.format,
      snapshot: question.snapshot,
      assets: question.assets.map((asset) => ({ ...asset })),
    })),
  };
}

/** Serialises deterministically: two-space JSON with a trailing newline. */
export function serialiseAssessmentConfigFile(file: AssessmentConfigFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

const INVALID_QUESTION = "This Assessment configuration file carries an invalid Question.";

export type ParseAssessmentConfigFileResult =
  | { ok: true; file: AssessmentConfigFile }
  | { ok: false; error: string };

export interface ParseAssessmentConfigFileContext {
  /** The picker's measured byte length; it can only make the cap stricter. */
  byteLength?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function byteLengthOf(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function weightsError(raw: unknown): { ok: true; value: DimensionWeights } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: { ...DEFAULT_ASSESSMENT_WEIGHTS } };
  }
  if (!isRecord(raw)) return { ok: false, error: "assessment.weights must be an object." };
  const keys = ["output", "prompt", "token_efficiency"] as const;
  const value = { ...DEFAULT_ASSESSMENT_WEIGHTS };
  for (const key of keys) {
    const candidate = raw[key];
    if (candidate === undefined) continue;
    if (!Number.isInteger(candidate) || (candidate as number) < 0 || (candidate as number) > 100) {
      return {
        ok: false,
        error: `assessment.weights.${key} must be a whole percentage between 0 and 100.`,
      };
    }
    value[key] = candidate as number;
  }
  return { ok: true, value };
}

function attemptPolicyError(
  raw: unknown,
): { ok: true; value: AttemptPolicy } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: { ...DEFAULT_ASSESSMENT_ATTEMPT_POLICY } };
  }
  if (!isRecord(raw)) return { ok: false, error: "assessment.attemptPolicy must be an object." };
  const maxAttempts = raw.maxAttempts;
  if (maxAttempts !== undefined && (!Number.isInteger(maxAttempts) || (maxAttempts as number) < 0)) {
    return {
      ok: false,
      error: "assessment.attemptPolicy.maxAttempts must be a whole number of 0 or more.",
    };
  }
  const unlimitedAttempts = raw.unlimitedAttempts;
  if (unlimitedAttempts !== undefined && typeof unlimitedAttempts !== "boolean") {
    return { ok: false, error: "assessment.attemptPolicy.unlimitedAttempts must be true or false." };
  }
  const attemptAggregation = raw.attemptAggregation;
  if (
    attemptAggregation !== undefined &&
    !["first", "latest", "highest", "average"].includes(attemptAggregation as string)
  ) {
    return {
      ok: false,
      error: "assessment.attemptPolicy.attemptAggregation must be First, Latest, Highest or Average.",
    };
  }
  const policy: AttemptPolicy = {
    maxAttempts:
      maxAttempts === undefined
        ? DEFAULT_ASSESSMENT_ATTEMPT_POLICY.maxAttempts
        : (maxAttempts as number),
    unlimitedAttempts: unlimitedAttempts === true,
    attemptAggregation:
      (attemptAggregation as AttemptPolicy["attemptAggregation"] | undefined) ??
      DEFAULT_ASSESSMENT_ATTEMPT_POLICY.attemptAggregation,
  };
  const validation = validateAssessmentAttemptPolicy(policy);
  if (!validation.ok) return { ok: false, error: validation.error ?? "assessment.attemptPolicy is invalid." };
  return { ok: true, value: policy };
}

function settingsError(
  raw: unknown,
): { ok: true; value: AssessmentConfigFileSettings } | { ok: false; error: string } {
  if (!isRecord(raw)) return { ok: false, error: "This Assessment configuration file does not carry its Assessment settings." };
  const name = raw.name;
  if (typeof name !== "string" || name.trim() === "") {
    return { ok: false, error: "assessment.name is required." };
  }
  const type = raw.type;
  if (type !== undefined && !isAssessmentType(type)) {
    return {
      ok: false,
      error: "assessment.type must be one of the Learning categories.",
    };
  }
  const description = raw.description;
  if (description !== undefined && typeof description !== "string") {
    return { ok: false, error: "assessment.description must be text." };
  }
  const dueDateRaw = raw.dueDate === undefined ? null : raw.dueDate;
  const dueDate = validateAssessmentDueDate(dueDateRaw);
  if (!dueDate.ok) return { ok: false, error: `assessment.dueDate: ${dueDate.error}` };
  const timeLimitSeconds =
    raw.timeLimitSeconds === undefined ? 1800 : raw.timeLimitSeconds;
  const timeLimit = validateAssessmentTimeLimit(timeLimitSeconds);
  if (!timeLimit.ok) return { ok: false, error: `assessment.timeLimitSeconds: ${timeLimit.error ?? "invalid."}` };
  const weights = weightsError(raw.weights);
  if (!weights.ok) return weights;
  const policy = attemptPolicyError(raw.attemptPolicy);
  if (!policy.ok) return policy;
  return {
    ok: true,
    value: {
      name: name.trim(),
      type: type === undefined ? defaultAssessmentType() : (type as AssessmentType),
      description: description === undefined ? "" : (description as string),
      dueDate: dueDate.value,
      weights: weights.value,
      attemptPolicy: policy.value,
      timeLimitSeconds: timeLimitSeconds as number,
    },
  };
}

function parseQuestions(
  raw: unknown,
): { ok: true; value: AssessmentConfigFileQuestion[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "This Assessment configuration file must carry a questions array." };
  }
  const questions: AssessmentConfigFileQuestion[] = [];
  for (const [index, entry] of raw.entries()) {
    const prefix = `questions[${index}]`;
    if (!isRecord(entry)) {
      return { ok: false, error: `${prefix}: ${INVALID_QUESTION}` };
    }
    const title = entry.title;
    if (title !== undefined && (typeof title !== "string" || title.trim() === "")) {
      return { ok: false, error: `${prefix}.title must be a non-empty string.` };
    }
    const desiredAnswer = entry.desiredAnswer;
    if (desiredAnswer !== undefined && typeof desiredAnswer !== "string") {
      return { ok: false, error: `${prefix}.desiredAnswer must be text.` };
    }
    // Reuse the one Question file contract for each nested entry, so a v1 or v2
    // Question snapshot validates, embeds and imports exactly as it does alone.
    const parsed = parseQuestionConfigFile(JSON.stringify(entry), {
      maxBytes: ASSESSMENT_CONFIG_FILE_MAX_BYTES,
    });
    if (!parsed.ok) return { ok: false, error: `${prefix}: ${parsed.error}` };
    questions.push({
      ...parsed.file,
      title: title === undefined ? "" : (title as string),
      desiredAnswer: desiredAnswer === undefined ? "" : (desiredAnswer as string),
    });
  }
  return { ok: true, value: questions };
}

/**
 * Parses and validates a candidate Assessment configuration file. Every refusal
 * is a readable sentence naming the offending part and changes nothing.
 */
export function parseAssessmentConfigFile(
  text: string,
  context: ParseAssessmentConfigFileContext = {},
): ParseAssessmentConfigFileResult {
  const byteLength = Math.max(context.byteLength ?? 0, byteLengthOf(text));
  if (byteLength > ASSESSMENT_CONFIG_FILE_MAX_BYTES) {
    return {
      ok: false,
      error: `This file is larger than the ${ASSESSMENT_CONFIG_FILE_MAX_BYTES / (1024 * 1024)} MB assessment configuration-file limit.`,
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, error: "This file is not valid JSON." };
  }
  if (!isRecord(raw)) {
    return { ok: false, error: "This file is not a PFE assessment configuration." };
  }
  if (raw.format !== ASSESSMENT_CONFIG_FILE_FORMAT) {
    return {
      ok: false,
      error: `This file's format version is not supported; expected "${ASSESSMENT_CONFIG_FILE_FORMAT}".`,
    };
  }
  let exportedAt = "";
  if (raw.exportedAt !== undefined) {
    if (typeof raw.exportedAt !== "string" || Number.isNaN(Date.parse(raw.exportedAt))) {
      return { ok: false, error: "This file does not declare when the Assessment was exported." };
    }
    exportedAt = raw.exportedAt;
  }
  let actor: { userId: number | null; name: string } = { userId: null, name: "Admin" };
  if (raw.actor !== undefined) {
    if (!isRecord(raw.actor) || typeof raw.actor.name !== "string" || raw.actor.name.trim() === "") {
      return { ok: false, error: "This file does not name the actor who exported the Assessment." };
    }
    if (
      raw.actor.userId !== null &&
      raw.actor.userId !== undefined &&
      !(Number.isInteger(raw.actor.userId) && (raw.actor.userId as number) > 0)
    ) {
      return { ok: false, error: "This file's exporting actor is not valid." };
    }
    actor = {
      userId: raw.actor.userId === undefined ? null : (raw.actor.userId as number | null),
      name: raw.actor.name,
    };
  }
  const settings = settingsError(raw.assessment);
  if (!settings.ok) return settings;
  const questions = parseQuestions(raw.questions);
  if (!questions.ok) return questions;
  return {
    ok: true,
    file: {
      format: ASSESSMENT_CONFIG_FILE_FORMAT,
      exportedAt,
      actor,
      assessment: settings.value,
      questions: questions.value,
    },
  };
}

/** Exposed for tests/tools that need to know whether a single Asset fits a Question file. */
export const ASSESSMENT_CONFIG_FILE_QUESTION_MAX_BYTES = QUESTION_CONFIG_FILE_MAX_BYTES;
