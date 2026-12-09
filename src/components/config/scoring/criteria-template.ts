import type { MaterialIdentifierContext } from "@/lib/conversation-template";
import type { QuestionType } from "@/lib/types";
import type { CriteriaTemplateAssist } from "./types";

/**
 * The Assessment-criteria identifier assist one Question Type receives (#216).
 *
 * Only a Conversation has Materials, so only a Conversation's Rubric Fields offer
 * the title chips and the reference warning; an Open-Ended Prompt or Multiple
 * Choice field gets no assist at all. Pure so the suite can pin the guard without
 * a browser.
 */
export function criteriaTemplateFor(
  type: QuestionType,
  chips: readonly string[],
  values: Readonly<Record<string, string>>,
  context: MaterialIdentifierContext,
): CriteriaTemplateAssist | undefined {
  if (type !== "conversation") return undefined;
  return { chips: [...chips], values: { ...values }, context };
}
