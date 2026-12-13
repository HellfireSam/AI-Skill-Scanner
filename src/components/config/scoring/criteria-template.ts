import type { MaterialIdentifierContext } from "@/lib/conversation-template";
import { isWeightedQuestionType } from "@/lib/types";
import type { QuestionType } from "@/lib/types";
import type { CriteriaTemplateAssist } from "./types";

/**
 * The Assessment-criteria identifier assist one Question Type receives (#216).
 *
 * Both weighted types have Materials (#321) and template-bearing criteria, so
 * both weighted types get the identifiers and the reference warning; Multiple
 * Choice has no rubric prose and gets no assist at all. Pure so the suite can pin
 * the guard without a browser.
 */
export function criteriaTemplateFor(
  type: QuestionType,
  chips: readonly string[],
  values: Readonly<Record<string, string>>,
  context: MaterialIdentifierContext,
): CriteriaTemplateAssist | undefined {
  if (!isWeightedQuestionType(type)) return undefined;
  return { chips: [...chips], values: { ...values }, context };
}
