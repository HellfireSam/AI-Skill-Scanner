/**
 * Type-specific answer-key validity (#401).
 *
 * The answer-key vs weighted decision belongs to `isAnswerKeyQuestionType`; this
 * module owns only the shape check each answer-key Question Type applies once the
 * family branch has been taken:
 *
 * - Multiple choice needs at least two options and at least one marked correct;
 * - Ordering's top-to-bottom authored items are its key, so it needs at least two
 *   distinct non-empty items and reports the shared specific reason otherwise.
 *
 * The two rules are deliberately type-specific authoring/Ready shapes, not a
 * semantic answer-key versus weighted decision. Keep the family check in
 * `checkReadiness` and call this helper only inside that branch.
 */

import { orderingItemsReadinessError } from "./ordering";
import type { QuestionRecord } from "./types";

/** The Not-ready reason for an answer-key Question's own key shape, or null. */
export function answerKeyReadinessError(
  question: Pick<QuestionRecord, "type" | "options">,
): string | null {
  if (question.type === "ordering") {
    return orderingItemsReadinessError(question.options);
  }
  const correctOptions = question.options.filter((option) => option.isCorrect);
  if (correctOptions.length === 0) {
    return "Answer key incomplete — mark at least one correct option.";
  }
  if (question.options.length < 2) {
    return "At least two answer options are required.";
  }
  return null;
}
