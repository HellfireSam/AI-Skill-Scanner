/**
 * QuestionStrategy registry.
 *
 * The engine owns the lifecycle (events, projections, Turns, Attempts); a
 * strategy owns the per-Question-Type turn handling and finalize behaviour.
 * Selection is by Question Type — there is no type switch in the engine or in a
 * shared evaluate function.
 *
 * This ticket lands the Multiple Choice Selection strategy (synchronous,
 * deterministic answer-key scoring). Open-Ended Prompt moves onto the engine in
 * #12; until then `getStrategy` reports it as not yet supported.
 */

import { scoreMultipleChoice } from "../evaluation";
import { decodeSelectedOptionIds } from "./attempts";
import type { EvaluationResult, QuestionRecord, QuestionType } from "../types";
import {
  SessionEngineError,
  type SessionSnapshot,
  type SubmitTurnInput,
  type TurnSnapshot,
} from "./types";

export interface StrategyStartResult {
  harnessVersion: number | null;
  modelId: string | null;
}

export interface StrategyTurnContext {
  question: QuestionRecord;
  session: SessionSnapshot;
  turns: TurnSnapshot[];
  input: SubmitTurnInput;
  now: string;
  timeSpentMs: number;
}

export interface StrategyTurnResult {
  examineeInput: string | null;
  selectedOptionIds: number[] | null;
}

export interface StrategyFinalizeContext {
  question: QuestionRecord;
  session: SessionSnapshot;
  turns: TurnSnapshot[];
  now: string;
}

export interface QuestionStrategy {
  readonly type: QuestionType;
  /** Maximum Turns a Session may record; guardrails and the engine enforce it. */
  readonly maxTurns: number;
  start(question: QuestionRecord): Promise<StrategyStartResult>;
  handleUserTurn(context: StrategyTurnContext): Promise<StrategyTurnResult>;
  finalize(context: StrategyFinalizeContext): Promise<EvaluationResult>;
}

const multipleChoiceStrategy: QuestionStrategy = {
  type: "multiple_choice",
  maxTurns: 1,
  async start() {
    // Multiple Choice has no Agent Under Test and no Harness Profile.
    return { harnessVersion: null, modelId: null };
  },
  async handleUserTurn({ question, input }) {
    const raw = input.selectedOptionIds;
    if (!Array.isArray(raw)) {
      throw new SessionEngineError("INVALID_INPUT", "selectedOptionIds is required.");
    }
    // An empty selection is a legitimate recorded answer (for example a timer
    // auto-submit): it scores zero through the legacy negative-marking rule,
    // exactly as the legacy evaluate path did.
    const selected = [...new Set(raw)];
    if (!selected.every((id) => Number.isInteger(id))) {
      throw new SessionEngineError("INVALID_INPUT", "Answer option ids must be integers.");
    }
    const known = new Set(question.options.map((option) => option.id));
    if (!selected.every((id) => known.has(id))) {
      throw new SessionEngineError("INVALID_INPUT", "The selection contains an option that is not part of this Question.");
    }
    return { examineeInput: null, selectedOptionIds: selected };
  },
  async finalize({ question, session, turns, now }) {
    const turn = turns[0];
    if (!turn) throw new SessionEngineError("INVALID_INPUT", "Submit an answer before finishing.");
    const selected = decodeSelectedOptionIds(turn.selectedOptions);
    const base = scoreMultipleChoice(question, selected, turn.timeSpentMs ?? 0);
    // The legacy scorer hard-coded `preview: true`; the Session origin is the
    // real discriminator now (ADR-0014).
    const result: EvaluationResult = {
      ...base,
      preview: session.origin === "preview",
      evaluatedAt: now,
    };
    return result;
  },
};

const STRATEGIES: Partial<Record<QuestionType, QuestionStrategy>> = {
  multiple_choice: multipleChoiceStrategy,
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
