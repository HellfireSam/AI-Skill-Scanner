/**
 * Injectable engine seams.
 *
 * The engine owns lifecycle, Events and scoring, but two things are external and
 * must be scriptable in tests: the Agent Under Test (provider adapter) and the
 * judge dispatch (pg-boss). Production uses the defaults; the G2 replay harness
 * injects recorded agents and captures judge jobs so it needs no network, key or
 * Python.
 */

import type { AgentRunResult } from "../harness";
import type { EgressConfig } from "../egress/config";
import type { EgressFixtureStore } from "../egress/fixtures";
import type { EgressSearchProvider, EgressTransport, HostResolver } from "../egress/types";
import type { ConversationMessage, Provider, ProviderContentPart, ProviderTool, ToolExecutor } from "../provider";
import type { MalwareScanner } from "../scanner/types";
import type { ObjectStorage } from "../storage/types";
import type { ExtractionPort } from "../extraction/types";
import type { JudgeJobData } from "../queue/judge";
import type { RelevanceClassifier, ScreeningClassifier } from "../screening";
import type { DeveloperMaterial, DeveloperTestCase, QuestionRecord } from "../types";
import type { Executor } from "./db";
import type { Clock } from "./types";
import type { TurnInputPlan } from "./turn-inputs";

export interface AgentRunnerArgs {
  question: QuestionRecord;
  material: DeveloperMaterial;
  /** The examinee's prompt (system role for Open-Ended parity). */
  prompt: string;
  testCase: DeveloperTestCase;
  /** Zero-based Repeat Count run index. */
  run: number;
  /** The Session's one token limit and what it has spent so far (ADR-0043). */
  sessionTokenLimit: number;
  sessionTokensUsed: number;
  /** Built-in Tools offered to this run (Files in the deliverable, #324). */
  tools?: ProviderTool[];
  executeTool?: ToolExecutor;
  /** Tool-loop step cap from the Harness Profile. */
  maxSteps?: number;
  /**
   * Single prompt only (#409): forwarded Materials resolved for this Turn, sent
   * alongside the Question's existing agent input and separate from the
   * examinee's prompt text. Absent when the Turn carries no file input, so the
   * no-input request stays byte-identical.
   */
  turnInputs?: Pick<TurnInputPlan, "textBlocks" | "imageParts">;
}

export type AgentRunner = (args: AgentRunnerArgs) => Promise<AgentRunResult>;

export interface ConversationAgentRunnerArgs {
  question: QuestionRecord;
  material: DeveloperMaterial;
  /**
   * The active-path history the model sees, ending with the examinee's new input:
   * `user`/`assistant` pairs built from completed Turns.
   */
  messages: ConversationMessage[];
  /** Zero-based Turn index within the Session (including displaced Turns). */
  turnIndex: number;
  /**
   * The Session's one token limit and what it has really spent so far (ADR-0043).
   * The harness derives its internal provider completion cap from the remaining
   * budget, so a record-only caller that omits them keeps the old allowance shape.
   */
  sessionTokenLimit?: number;
  sessionTokensUsed?: number;
  /**
   * Injectable provider so the offline acceptance-fixture contract can drive the
   * production Conversation runner against recorded exchanges. Production leaves
   * it unset and the adapter is created from configuration.
   */
  provider?: Provider;
  /** Built-in Tools offered to the model for this Turn (Files Out). */
  tools?: ProviderTool[];
  executeTool?: ToolExecutor;
  maxSteps?: number;
  /**
   * In-Agent-context image Materials as native provider parts (ticket #44). The
   * provider is stateless, so the engine rebuilds them from the pinned
   * configuration on every Turn; an image-free Question passes none.
   */
  materialImages?: ProviderContentPart[];
  /** Cancels the pending model run for the examinee's Stop control (#108). */
  signal?: AbortSignal;
}

/**
 * The Conversation Agent Under Test: a stateful multi-Turn call rather than the
 * single-prompt Open-Ended run. Injectable so tests need no provider key.
 */
export type ConversationAgentRunner = (args: ConversationAgentRunnerArgs) => Promise<AgentRunResult>;

/** Enqueues a judge job inside the caller's transaction (same-transaction handoff). */
export interface JudgeDispatcher {
  /**
   * Optional pre-warm (e.g. start the queue client) so the enqueue itself stays
   * short and does not hold the Session transaction during queue startup.
   */
  warm?(): Promise<void>;
  enqueue(tx: Executor, data: JudgeJobData): Promise<void>;
}

/**
 * Injectable governed-egress seams (ADR-0037). Production resolves the
 * deployment config and the live transport; tests inject a fake transport, a
 * resolver and an in-memory fixture store so every egress test stays offline.
 */
export interface EngineEgressSeams {
  config?: EgressConfig;
  transport?: EgressTransport;
  resolver?: HostResolver;
  fixtures?: EgressFixtureStore;
  searchProvider?: EgressSearchProvider;
}

export interface EngineOptions {
  /** Injected clock so expiry, timestamps and durations are deterministic in tests. */
  clock?: Clock;
  /** Overrides the provider-backed Agent Under Test (tests, G2 replay). */
  agentRunner?: AgentRunner;
  /** Overrides the provider-backed Conversation Agent Under Test (tests). */
  conversationAgentRunner?: ConversationAgentRunner;
  /** Overrides the pg-boss judge enqueue (tests, G2 replay). */
  judgeDispatcher?: JudgeDispatcher;
  /** Overrides the object storage adapter (tests, offline demo). */
  objectStorage?: ObjectStorage;
  /** Overrides the malware scanner (tests, offline demo). */
  malwareScanner?: MalwareScanner;
  /** Overrides the document extraction port for Turn-input documents (tests). */
  extraction?: ExtractionPort;
  /** Overrides the governed egress seams for networked Skills (tests, fixture replay). */
  egress?: EngineEgressSeams;
  /**
   * Overrides the LLM screening classifier (ADR-0033). Production leaves it unset
   * and the deployment seam resolves the configured catalog Model; the offline
   * suites inject a deterministic classifier so no network or token is spent.
   */
  screeningClassifier?: ScreeningClassifier;
  /**
   * Overrides the advisory egress relevance classifier (#54). Production resolves
   * the configured catalog Model (fixture-mode gets the deterministic stand-in);
   * the offline suites inject one so no token is spent.
   */
  relevanceClassifier?: RelevanceClassifier;
}
