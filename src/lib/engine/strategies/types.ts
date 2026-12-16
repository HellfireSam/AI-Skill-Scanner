/**
 * QuestionStrategy contract.
 *
 * The engine owns the lifecycle (Sessions, Turns, Events, Attempts, judging
 * dispatch); a strategy owns the per-Question-Type turn handling and finalize
 * behaviour. Selection by Question Type through the registry.
 */

import type { ProviderContentPart, ProviderMessageContent, ProviderTool, ToolExecutor } from "../../provider/types";
import type { DeveloperMaterial, QuestionRecord, QuestionType } from "../../types";
import type { AgentRunner, ConversationAgentRunner } from "../ports";
import type { TurnInputPlan } from "../turn-inputs";
import type {
  AgentRunEvidence,
  SessionArtifactState,
  RecordedToolCall,
  SessionSnapshot,
  StrategyOutcome,
  SubmitTurnInput,
  TurnInputEvidence,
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
  /** Built-in Tools offered for this Turn (Files Out); absent when not enabled. */
  tools?: ProviderTool[];
  executeTool?: ToolExecutor;
  /** Tool-loop step cap from the Harness Profile. */
  maxSteps?: number;
  /** Files In / Images In: the resolved inputs for this Turn (ADR-0031). */
  turnInputs?: TurnInputPlan;
  /**
   * Completed Turns' recorded file inputs rebuilt as provider content, keyed by
   * Turn id. The provider is stateless, so a document attached or Material
   * forwarded on an earlier Turn is re-sent in the chat history (ADR-0031).
   */
  historyInputContents?: ReadonlyMap<number, ProviderMessageContent>;
  /** In-Agent-context image Materials as native parts (ticket #44). */
  materialImages?: ProviderContentPart[];
  /** Cancels the pending model run for the examinee's Stop control (#108). */
  signal?: AbortSignal;
}

export interface StrategyTurnResult {
  examineeInput: string | null;
  selectedOptionIds: number[] | null;
  /** Recorded Agent Under Test evidence (Open-Ended runs, or one Conversation Turn). */
  runs?: AgentRunEvidence[];
  /** Tool calls the Turn's Agent run recorded, in call order. */
  toolCalls?: RecordedToolCall[];
  /** Model calls the Tool loop used (null when no Tool was offered). */
  steps?: number;
  /** File inputs the Agent received for this Turn (ADR-0031). */
  inputs?: TurnInputEvidence[];
}

export interface StrategyFinalizeContext {
  question: QuestionRecord;
  material: DeveloperMaterial | null;
  session: SessionSnapshot;
  turns: TurnSnapshot[];
  /** Root-to-active-leaf chain: the path that gets assessed. */
  activePath: TurnSnapshot[];
  /** The Session's Artifacts, so a deliverable can include Agent-created files (#324). */
  artifacts?: SessionArtifactState[];
  now: string;
}

export interface QuestionStrategy {
  readonly type: QuestionType;
  /**
   * A Conversation has no Turn cap (ADR-0043): it runs until its Session token
   * limit is spent. The other Question Types are inherently single-Turn, a
   * property of the type rather than an authored limit.
   */
  start(context: StrategyStartContext): Promise<StrategyStartResult>;
  handleUserTurn(context: StrategyTurnContext): Promise<StrategyTurnResult>;
  finalize(context: StrategyFinalizeContext): Promise<StrategyOutcome>;
}
