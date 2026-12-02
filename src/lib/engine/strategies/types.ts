/**
 * QuestionStrategy contract.
 *
 * The engine owns the lifecycle (Sessions, Turns, Events, Attempts, judging
 * dispatch); a strategy owns the per-Question-Type turn handling and finalize
 * behaviour. Selection is by Question Type through the registry.
 */

import type { DeveloperMaterial, QuestionRecord, QuestionType } from "../../types";
import type { AgentRunner } from "../ports";
import type {
  AgentRunEvidence,
  SessionSnapshot,
  StrategyOutcome,
  SubmitTurnInput,
  TurnSnapshot,
} from "../types";

export interface StrategyStartContext {
  question: QuestionRecord;
  material: DeveloperMaterial | null;
}

export interface StrategyStartResult {
  harnessVersion: number | null;
  modelId: string | null;
}

export interface StrategyTurnContext {
  question: QuestionRecord;
  material: DeveloperMaterial | null;
  session: SessionSnapshot;
  turns: TurnSnapshot[];
  input: SubmitTurnInput;
  now: string;
  timeSpentMs: number;
  agentRunner: AgentRunner;
}

export interface StrategyTurnResult {
  examineeInput: string | null;
  selectedOptionIds: number[] | null;
  /** Open-Ended only: the recorded Agent Under Test evidence for each run. */
  runs?: AgentRunEvidence[];
}

export interface StrategyFinalizeContext {
  question: QuestionRecord;
  material: DeveloperMaterial | null;
  session: SessionSnapshot;
  turns: TurnSnapshot[];
  now: string;
}

export interface QuestionStrategy {
  readonly type: QuestionType;
  /** Maximum Turns a Session may record; guardrails and the engine enforce it. */
  readonly maxTurns: number;
  start(context: StrategyStartContext): Promise<StrategyStartResult>;
  handleUserTurn(context: StrategyTurnContext): Promise<StrategyTurnResult>;
  finalize(context: StrategyFinalizeContext): Promise<StrategyOutcome>;
}
