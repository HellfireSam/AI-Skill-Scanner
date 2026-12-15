/**
 * The one Assessment preview gate (material-valid, not Ready) — client-safe (#355).
 *
 * Pure and dependency-free: no database, environment, Node built-in or Attempt-core
 * import. Both the server preview loader and the authoring draft's unsaved-draft
 * gate delegate here, so the builder and the preview page cannot disagree about a
 * blocker or its wording.
 */

import type { QuestionType } from "./types";

// ---------------------------------------------------------------------------
// The one preview gate (material-valid, not Ready)
// ---------------------------------------------------------------------------

export interface AssessmentPreviewQuestionState {
  questionId: number;
  questionKey: string;
  title: string;
  type: QuestionType;
  sortOrder: number;
  /** `previewMaterialValid(question)` — Ready never gates an admin preview. */
  materialValid: boolean;
  materialReason: string;
}

export interface AssessmentPreviewBlocker {
  questionId: number;
  questionKey: string;
  title: string;
  reason: string;
}

export interface AssessmentPreviewGate {
  ok: boolean;
  /** The first blocker's reason, word for word; empty when the gate is open. */
  reason: string;
  source: "published" | "draft";
  versionId: number | null;
  versionNumber: number | null;
  questions: AssessmentPreviewQuestionState[];
  blockers: AssessmentPreviewBlocker[];
}

export const PREVIEW_NO_QUESTIONS_REASON =
  "Add at least one Question before previewing this Assessment.";
export const PREVIEW_MISSING_QUESTION_REASON = "This Question no longer exists.";

/**
 * The Assessment preview opens when every included Question is material-valid
 * (the same `previewMaterialValid` rule the Question log, Session register and
 * Examinee preview page use). Ready gates employees only. A Draft previews
 * before publish; a published Assessment walks the latest published version.
 */
export function evaluateAssessmentPreviewGate(args: {
  source: "published" | "draft";
  versionId: number | null;
  versionNumber: number | null;
  questions: readonly AssessmentPreviewQuestionState[];
}): AssessmentPreviewGate {
  const blockers: AssessmentPreviewBlocker[] = [];
  for (const question of args.questions) {
    if (!question.materialValid) {
      blockers.push({
        questionId: question.questionId,
        questionKey: question.questionKey,
        title: question.title,
        reason: question.materialReason,
      });
    }
  }
  if (args.questions.length === 0) {
    return {
      ok: false,
      reason: PREVIEW_NO_QUESTIONS_REASON,
      source: args.source,
      versionId: args.versionId,
      versionNumber: args.versionNumber,
      questions: [],
      blockers: [],
    };
  }
  return {
    ok: blockers.length === 0,
    reason: blockers[0]?.reason ?? "",
    source: args.source,
    versionId: args.versionId,
    versionNumber: args.versionNumber,
    questions: [...args.questions],
    blockers,
  };
}

