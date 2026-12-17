/**
 * Single-turn Session presentation (#422).
 *
 * The single-turn surface has two layouts, chosen by the Question's family:
 *
 * - an **answer-key Question** (Multiple choice or Ordering) renders the simple
 *   single-column surface: the statement above the options/ordering in one card,
 *   with no case-file rail, Materials viewer, Expected output or Brief/Materials
 *   header controls;
 * - a **weighted Single prompt** keeps the resizable workspace (rail, Materials
 *   and Expected output).
 *
 * The layout belongs to the presentation seam, not to a concrete Question Type,
 * so a future answer-key Question Type inherits the simple surface from the one
 * family predicate.
 */

import { isAnswerKeyQuestionType, type QuestionType } from "../types";

/** How a single-turn Question lays out its answer surface. */
export type SingleTurnLayout = "simple" | "workspace";

export interface SingleTurnPresentation {
  layout: SingleTurnLayout;
  /** Whether the session header offers the Brief and Materials workspace controls. */
  showWorkspaceControls: boolean;
}

/** The single-turn surface presentation for one Question Type. */
export function singleTurnPresentation(type: QuestionType): SingleTurnPresentation {
  const answerKey = isAnswerKeyQuestionType(type);
  return {
    layout: answerKey ? "simple" : "workspace",
    showWorkspaceControls: !answerKey,
  };
}
