/** Strategy registry: selection by Question Type, never a type switch in the engine. */

import type { QuestionType } from "../../types";
import { SessionEngineError } from "../types";
import { conversationStrategy } from "./conversation";
import { multipleChoiceStrategy } from "./multiple-choice";
import { openEndedStrategy } from "./open-ended";
import { orderingStrategy } from "./ordering";
import type { QuestionStrategy } from "./types";

const STRATEGIES: Partial<Record<QuestionType, QuestionStrategy>> = {
  multiple_choice: multipleChoiceStrategy,
  open_ended: openEndedStrategy,
  conversation: conversationStrategy,
  ordering: orderingStrategy,
};

export function getStrategy(type: QuestionType): QuestionStrategy {
  const strategy = STRATEGIES[type];
  if (!strategy) {
    throw new SessionEngineError(
      "UNSUPPORTED_QUESTION_TYPE",
      `The ${type} Question Type does not run on the Session Engine yet.`,
      { type },
    );
  }
  return strategy;
}

export type {
  QuestionStrategy,
  StrategyFinalizeContext,
  StrategyStartContext,
  StrategyStartResult,
  StrategyTurnContext,
  StrategyTurnResult,
} from "./types";
