/**
 * QuestionStrategy contract.
 *
 * The engine owns the lifecycle (Sessions, Turns, Events, Attempts, judging
 * dispatch); a strategy owns the per-Question-Type turn handling and finalize
 * behaviour. Selection by Question Type through the registry.
 */

import type { DeveloperMaterial, QuestionRecord, QuestionType } from "../../types";
import type { AgentRunner, ConversationAgentRunner } from "../ports";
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
  /** Every Turn in the Session, including displaced branches (ascending seq). */
  turns: TurnSnapshot[];
  /** The history the new Turn hangs under: root-to-parent chain, empty for Turn 1. */
  activePath: TurnSnapshot[];
  input: SubmitTurnInput;
  now: string;
  timeSpentMs: number;
  agentRunner: AgentRunner;
  conversationRunner: ConversationAgentRunner;
}

export interface StrategyTurnResult {
  examineeInput: string | null;
  selectedOptionIds: number[] | null;
  /** Recorded Agent Under Test evidence (Open-Ended runs, or one Conversation Turn). */
  runs?: AgentRunEvidence[];
}

export interface StrategyFinalizeContext {
  question: QuestionRecord;
  material: DeveloperMaterial | null;
  session: SessionSnapshot;
  turns: TurnSnapshot[];
  /** Root-to-active-leaf chain: the path that gets assessed. */
  activePath: TurnSnapshot[];
  now: string;
}

export interface QuestionStrategy {
  readonly type: QuestionType;
  /**
   * Maximum Turns this Question allows for a Session. Conversation uses the
   * operator-configured Harness Profile limit; the other types are single-Turn.
   */
  maxTurns(context: { question: QuestionRecord; material: DeveloperMaterial | null }): number;
  start(context: StrategyStartContext): Promise<StrategyStartResult>;
  handleUserTurn(context: StrategyTurnContext): Promise<StrategyTurnResult>;
  finalize(context: StrategyFinalizeContext): Promise<StrategyOutcome>;
}
