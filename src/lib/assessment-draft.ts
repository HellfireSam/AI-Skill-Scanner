/**
 * The pure Assessment authoring draft (#355).
 *
 * Owns the Assessment record ↔ draft mapping, the PATCH payload, the form
 * validators (including the required time limit) and the unsaved-draft preview
 * gate. The gate delegates to the shared `assessment-preview-gate.ts` rule, so
 * the builder and the preview page cannot disagree about a blocker or its wording.
 *
 * No React, database, environment or Node built-in import lives here; the
 * Assessment builder is a shell over this module.
 */

import {
  evaluateAssessmentPreviewGate,
  PREVIEW_MISSING_QUESTION_REASON,
  type AssessmentPreviewGate,
} from "./assessment-preview-gate";
import {
  assessmentPublishBlocker,
  hasWeightedQuestions,
  isValidAssessmentTimeLimit,
  validateAssessmentDueDate,
  validateAssessmentWeights,
} from "./assessment-rules";
import { stableStringify } from "./canonical";
import { isAssessmentType, type AssessmentType } from "./classification-taxonomy";
import {
  MAX_ASSESSMENT_TIME_LIMIT_SECONDS,
  MIN_ASSESSMENT_TIME_LIMIT_SECONDS,
  type AssessmentDraftUpdate,
  type AssessmentRecord,
  type AttemptPolicy,
  type DimensionWeights,
  type QuestionType,
} from "./types";

// ---------------------------------------------------------------------------
// Time limit and due date authoring (spec §3, §9)
// ---------------------------------------------------------------------------

export const ASSESSMENT_TIME_LIMIT_MIN_MINUTES = MIN_ASSESSMENT_TIME_LIMIT_SECONDS / 60;
export const ASSESSMENT_TIME_LIMIT_MAX_MINUTES = MAX_ASSESSMENT_TIME_LIMIT_SECONDS / 60;

/** The form value (whole minutes) for a stored Assessment time limit in seconds. */
export function assessmentTimeLimitMinutesFromSeconds(seconds: number): string {
  return String(Math.round(seconds / 60));
}

/** The PATCH value (whole seconds) for the form's minutes, or NaN when unusable. */
export function assessmentTimeLimitSeconds(minutes: string): number {
  const trimmed = minutes.trim();
  if (trimmed === "") return Number.NaN;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return Number.NaN;
  return Math.round(value * 60);
}

/**
 * The required Assessment time limit: present and a whole number of minutes
 * inside 5–180. There is no "No limit" option. The save path, the publish gate
 * and the field's own message share this check.
 */
export function assessmentTimeLimitError(minutes: string): string | null {
  const trimmed = minutes.trim();
  const min = ASSESSMENT_TIME_LIMIT_MIN_MINUTES;
  const max = ASSESSMENT_TIME_LIMIT_MAX_MINUTES;
  if (trimmed === "") return `Add a time limit between ${min} and ${max} minutes.`;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    return `The time limit must be a whole number of minutes between ${min} and ${max}.`;
  }
  if (value < min || value > max || !isValidAssessmentTimeLimit(Math.round(value * 60))) {
    return `The time limit must be between ${min} and ${max} minutes.`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Draft shape and mapping
// ---------------------------------------------------------------------------

export interface AssessmentDraft {
  name: string;
  description: string;
  /** The required Assessment type from the Learning categories (#393). */
  type: AssessmentType;
  weights: DimensionWeights;
  attemptPolicy: AttemptPolicy;
  /** The required time limit in whole minutes (5–180); default 30. */
  timeLimitMinutes: string;
  /** The optional display-only due date (`YYYY-MM-DD`, empty when unset). */
  dueDate: string;
  questionIds: number[];
  /** The explicit named Examinee audience; no Function membership is stored (#393). */
  examineeIds: number[];
}

/** The record → draft mapping the builder loads and reloads after a save. */
export function assessmentDraftFromRecord(assessment: AssessmentRecord): AssessmentDraft {
  return {
    name: assessment.name,
    description: assessment.description,
    type: assessment.type,
    weights: { ...assessment.weights },
    attemptPolicy: { ...assessment.attemptPolicy },
    timeLimitMinutes: assessmentTimeLimitMinutesFromSeconds(assessment.timeLimitSeconds),
    dueDate: assessment.dueDate ?? "",
    questionIds: assessment.questions.map((question) => question.questionId),
    examineeIds: [...assessment.examineeIds],
  };
}

/** The one signature used to tell whether the builder has unsaved edits. */
export function assessmentDraftSignature(draft: AssessmentDraft): string {
  return stableStringify(draft);
}

// ---------------------------------------------------------------------------
// Validators, PATCH payload and selectors
// ---------------------------------------------------------------------------

export interface AssessmentDraftPatch {
  name: string;
  description: string;
  type: AssessmentType;
  weights: DimensionWeights;
  attemptPolicy: AttemptPolicy;
  timeLimitSeconds: number;
  dueDate: string | null;
  questionIds: number[];
  examineeIds: number[];
}

export type AssessmentDraftSaveResult =
  | { ok: true; payload: AssessmentDraftPatch }
  | { ok: false; error: string };

/**
 * Validates the draft and builds the one PATCH body. The time-limit check runs
 * first, then the shared due-date rule, matching the builder's field order.
 */
export function assessmentDraftSavePayload(draft: AssessmentDraft): AssessmentDraftSaveResult {
  const timeLimitError = assessmentTimeLimitError(draft.timeLimitMinutes);
  if (timeLimitError !== null) return { ok: false, error: timeLimitError };
  const dueDate = validateAssessmentDueDate(draft.dueDate);
  if (!dueDate.ok) return { ok: false, error: dueDate.error };
  return {
    ok: true,
    payload: {
      name: draft.name,
      description: draft.description,
      type: draft.type,
      weights: draft.weights,
      attemptPolicy: draft.attemptPolicy,
      timeLimitSeconds: assessmentTimeLimitSeconds(draft.timeLimitMinutes),
      dueDate: dueDate.value,
      questionIds: draft.questionIds,
      examineeIds: draft.examineeIds,
    },
  };
}

export interface AssessmentDraftQuestionOption {
  id: number;
  key: string;
  title: string;
  type: QuestionType;
  ready: boolean;
  materialValid: boolean;
  materialReason: string;
}

/** The Scoring section's weight form validator (the shared Assessment rule). */
export function assessmentDraftWeightsValidation(weights: DimensionWeights): {
  ok: boolean;
  error?: string;
} {
  return validateAssessmentWeights(weights);
}

/** The shared publish gate, fed from the current draft's selected Questions. */
export function assessmentDraftPublishBlocker(
  draft: Pick<AssessmentDraft, "weights" | "timeLimitMinutes" | "questionIds">,
  questionOptions: readonly AssessmentDraftQuestionOption[],
): string | null {
  const selected = draft.questionIds
    .map((id) => questionOptions.find((question) => question.id === id))
    .filter((question): question is AssessmentDraftQuestionOption => question !== undefined);
  const timeLimitSeconds = assessmentTimeLimitSeconds(draft.timeLimitMinutes);
  return assessmentPublishBlocker({
    questions: selected.map((question) => ({ title: question.title, ready: question.ready })),
    weights: draft.weights,
    hasWeightedQuestions: hasWeightedQuestions(selected),
    // A missing/unusable time limit is passed as 0 so the shared gate reports the
    // 5–180 minute range; the field itself carries the focused validation copy.
    timeLimitSeconds: Number.isNaN(timeLimitSeconds) ? 0 : timeLimitSeconds,
  });
}

export interface AssessmentDraftEmployeeOption {
  id: number;
  functionId: number;
}

/**
 * The delivered audience length for the current draft: the explicit named
 * Examinees (#393). Function/Department bulk selection is only an editor
 * convenience that adds explicit ids; no Function membership is stored or counted.
 */
export function assessmentDraftExamineeCount(
  draft: Pick<AssessmentDraft, "examineeIds">,
  employeeOptions: readonly AssessmentDraftEmployeeOption[],
): number {
  const directory = new Set(employeeOptions.map((employee) => employee.id));
  return new Set(draft.examineeIds.filter((id) => directory.has(id))).size;
}

// ---------------------------------------------------------------------------
// Draft preview gate
// ---------------------------------------------------------------------------

export type AssessmentPreviewGateState = Pick<AssessmentPreviewGate, "ok" | "reason" | "source">;

/**
 * The active preview gate: a published Assessment uses the server's published
 * gate; a Draft evaluates its current unsaved Question selection through the
 * shared preview-gate rule. Missing Questions use the shared missing reason.
 */
export function assessmentDraftPreviewGate(args: {
  draft: Pick<AssessmentDraft, "questionIds">;
  questionOptions: readonly AssessmentDraftQuestionOption[];
  previewGate: AssessmentPreviewGateState;
}): AssessmentPreviewGateState {
  if (args.previewGate.source === "published") {
    return { ok: args.previewGate.ok, reason: args.previewGate.reason, source: "published" };
  }
  const questions = args.draft.questionIds.map((questionId, index) => {
    const option = args.questionOptions.find((entry) => entry.id === questionId);
    if (!option) {
      return {
        questionId,
        questionKey: "",
        title: "",
        type: "open_ended" as const,
        sortOrder: index,
        materialValid: false,
        materialReason: PREVIEW_MISSING_QUESTION_REASON,
      };
    }
    return {
      questionId: option.id,
      questionKey: option.key,
      title: option.title,
      type: option.type,
      sortOrder: index,
      materialValid: option.materialValid,
      materialReason: option.materialReason,
    };
  });
  const gate = evaluateAssessmentPreviewGate({
    source: "draft",
    versionId: null,
    versionNumber: null,
    questions,
  });
  return { ok: gate.ok, reason: gate.reason, source: "draft" };
}

// ---------------------------------------------------------------------------
// Builder PATCH payload parsing (the admin route's defensive seam)
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIdArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((entry) => Number.isInteger(entry) && (entry as number) > 0);
}

/**
 * Parse the builder's draft payload defensively. Only the documented fields are
 * read; a wrong type is an error rather than a silent coercion. An older payload
 * that still carries the retired `reportGranularity` is tolerated and ignored:
 * the field is never parsed, validated or stored again (T-20261214-003).
 */
export function parseDraftUpdate(body: Record<string, unknown>): AssessmentDraftUpdate | { error: string } {
  const update: AssessmentDraftUpdate = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string") return { error: "The Assessment name must be text." };
    update.name = body.name;
  }
  if (body.description !== undefined) {
    if (typeof body.description !== "string") return { error: "The description must be text." };
    update.description = body.description;
  }
  if (body.type !== undefined) {
    if (!isAssessmentType(body.type)) {
      return { error: "The Assessment type must be one of the Learning categories." };
    }
    update.type = body.type;
  }
  if (body.weights !== undefined) {
    if (!isRecord(body.weights)) return { error: "The scoring weights are malformed." };
    update.weights = body.weights as Partial<DimensionWeights>;
  }
  if (body.attemptPolicy !== undefined) {
    if (!isRecord(body.attemptPolicy)) return { error: "The Attempt policy is malformed." };
    update.attemptPolicy = body.attemptPolicy as Partial<AttemptPolicy>;
  }
  if (body.timeLimitSeconds !== undefined) {
    if (typeof body.timeLimitSeconds !== "number" || !Number.isFinite(body.timeLimitSeconds)) {
      return { error: "The time limit must be a whole number of seconds." };
    }
    update.timeLimitSeconds = body.timeLimitSeconds;
  }
  if (body.dueDate !== undefined) {
    if (body.dueDate !== null && typeof body.dueDate !== "string") {
      return { error: "The due date must be a date in YYYY-MM-DD form, or empty." };
    }
    update.dueDate = body.dueDate;
  }
  if (body.questionIds !== undefined) {
    if (!isIdArray(body.questionIds)) return { error: "The Question list is malformed." };
    update.questionIds = body.questionIds;
  }
  if (body.examineeIds !== undefined) {
    if (!isIdArray(body.examineeIds)) return { error: "The Examinee list is malformed." };
    update.examineeIds = body.examineeIds;
  }
  return update;
}
