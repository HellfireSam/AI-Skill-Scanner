/**
 * Judging helpers used by the Session Engine's asynchronous path, the queue
 * handler and the queued Validation job.
 *
 * Queued requests never carry the provider credential (see
 * `sanitizeJudgeRequest`/`hydrateJudgeRequest`); the worker rehydrates it from
 * its own environment.
 *
 * Two judge-only protocols live here:
 * - version 2 (Open-Ended) stays on the harness Model so G2 parity and every
 *   stored Open-Ended validation are untouched;
 * - version 4 (Conversation, ADR-0036/#176) resolves a **separate** judge Model
 *   (`JUDGE_MODEL`, catalog-validated) so the agent does not grade itself, and
 *   carries the per-field commentary the Session report renders.
 */

import { getJudgeLlmTimeoutMs, getJudgeModelId, getLlmConfig } from "../env";
import { resolveModelConnection, resolveProviderCatalog } from "../provider/catalog";
import type { RubricField } from "../types";
import {
  JUDGE_PROTOCOL_VERSION,
  type JudgeAgentOutput,
  type JudgeLlmConfig,
  type JudgeWorkerRequest,
  type JudgeWorkerResponse,
} from "./protocol";
import {
  CONVERSATION_JUDGE_PROTOCOL_VERSION,
  type ConversationJudgeRequest,
  type ConversationJudgeResponse,
} from "./protocol-v4";
import type { RunJudgeWorkerOptions } from "./worker";

export type {
  JudgeAgentOutput,
  JudgeLlmConfig,
  JudgeWorkerRequest,
  JudgeWorkerResponse,
};
export type {
  ConversationFieldVerdict,
  ConversationJudgeAttachment,
  ConversationJudgeEvidence,
  ConversationJudgeFieldSpec,
  ConversationJudgeMaterial,
  ConversationJudgeRequest,
  ConversationJudgeResponse,
  ConversationJudgeTurn,
  ConversationJudgeValidationOptions,
} from "./protocol-v4";
export { JudgeWorkerError, judgeWorkerScript, resolvePython, runConversationJudgeWorker, runJudgeWorker } from "./worker";
export type { ConversationJudgeWorkerRun, JudgeWorkerRun, RunJudgeWorkerOptions } from "./worker";
export { prepareConversationJudgePayload } from "./conversation-payload";
export {
  QUESTION_SPECIFIC_GUIDANCE_HEADING,
  assessorFieldInstructions,
  fieldsWithAssessorInstructions,
} from "./field-instructions";
export type { BuildConversationJudgePayloadArgs, PinnedArtifact, PinnedSubmission, PinnedTurn, PreparedConversationJudgePayload } from "./conversation-payload";
export { JUDGE_PROTOCOL_VERSION, validateJudgeResponse } from "./protocol";
export {
  CONVERSATION_JUDGE_PROTOCOL_VERSION,
  ConversationJudgeProtocolError,
  conversationFieldSpecs,
  everyConversationFieldJudged,
  unelicitedFields,
  validateConversationJudgeResponse,
} from "./protocol-v4";

export interface BuildJudgeRequestArgs {
  questionKey: string;
  /** Examinee prompt; Open-Ended only. */
  prompt: string;
  testCase: { id: string; label: string; input: string };
  agentOutputs: JudgeAgentOutput[];
  outputFields: RubricField[];
  promptFields: RubricField[];
  /** Overrides the environment provider configuration (tests, fixtures). */
  llm?: Partial<JudgeLlmConfig>;
  /**
   * Set false when a request is persisted in a queue payload: the worker
   * rehydrates the credential from its own environment, so provider secrets are
   * never written to the database.
   */
  includeApiKey?: boolean;
}

/**
 * The provider connection a judging pass runs through. v2 keeps the harness
 * Model; v4 resolves the dedicated judge Model (falling back to the harness one
 * only when `JUDGE_MODEL` is unset). Both go through the Provider catalog.
 */
function llmConfig(
  overrides: Partial<JudgeLlmConfig> | undefined,
  calls: number,
  includeApiKey: boolean,
  modelId: string,
  minTimeoutMs = 0,
): JudgeLlmConfig {
  const env = getLlmConfig();
  const connection = resolveModelConnection(resolveProviderCatalog(), modelId);
  const config: JudgeLlmConfig = {
    baseUrl: connection.baseUrl,
    apiKey: connection.apiKey,
    model: connection.providerModelId,
    modelId: connection.model.id,
    headers: connection.extraHeaders,
    reasoningEffort: env.reasoningEffort,
    cacheEnabled: env.cacheEnabled,
    cacheDir: env.cacheDir,
    // Every judged field/pass needs its own judge calls; scale the safety budget.
    maxCalls: Math.max(4, env.maxCallsPerEvaluation) * Math.max(1, calls),
    // The Conversation assessor sizes its own completion allowance and needs a
    // longer per-call bound than the single-turn harness path (ADR-0053).
    timeoutMs: Math.max(env.timeoutMs, minTimeoutMs),
    ...overrides,
  };
  if (!includeApiKey) config.apiKey = "";
  return config;
}

/** Removes queued provider credentials; the worker rehydrates them at execution. */
export function sanitizeJudgeRequest<T extends { llm: JudgeLlmConfig }>(request: T): T {
  return { ...request, llm: { ...request.llm, apiKey: "" } };
}

/** Fills a queued request's provider credential from this process's environment. */
export function hydrateJudgeRequest<T extends { llm: JudgeLlmConfig }>(request: T): T {
  if (request.llm.apiKey) return request;
  // The queued payload names the catalog Model (never a secret), so the worker
  // rehydrates the credential of the Provider that actually serves it. A
  // hand-built request that predates the catalog keeps its own connection fields
  // and only gains the deployment default credential.
  const catalog = resolveProviderCatalog();
  let connection: ReturnType<typeof resolveModelConnection> | null = null;
  if (request.llm.modelId !== undefined) {
    // A request built by this code names the catalog Model: if that Model has
    // been removed from the catalog, fail closed rather than judging with a stale
    // base URL or the wrong Provider's credential.
    connection = resolveModelConnection(catalog, request.llm.modelId);
  } else {
    // A hand-built legacy request has only a wire model id; keep its connection
    // fields and give it the deployment default credential.
    try {
      connection = resolveModelConnection(catalog, request.llm.model);
    } catch {
      connection = null;
    }
  }
  return {
    ...request,
    llm: {
      ...request.llm,
      ...(connection
        ? {
            baseUrl: connection.baseUrl,
            model: connection.providerModelId,
            modelId: connection.model.id,
            headers: { ...(request.llm.headers ?? {}), ...connection.extraHeaders },
          }
        : {}),
      apiKey: connection?.apiKey ?? getLlmConfig().apiKey,
    },
  };
}

export function buildJudgeRequest(args: BuildJudgeRequestArgs): JudgeWorkerRequest {
  if (args.agentOutputs.length === 0) {
    throw new Error("At least one agent output is required to judge a Turn.");
  }
  return {
    protocolVersion: JUDGE_PROTOCOL_VERSION,
    questionKey: args.questionKey,
    prompt: args.prompt,
    testCase: args.testCase,
    agentOutputs: args.agentOutputs,
    outputFields: args.outputFields
      .filter((field) => field.dimension === "output")
      .map((field) => ({
        key: field.key,
        label: field.label,
        description: field.description,
        kind: field.kind,
        target: field.target,
        weight: field.weight,
      })),
    promptFields: args.promptFields
      .filter((field) => field.dimension === "prompt")
      .map((field) => ({
        key: field.key,
        label: field.label,
        description: field.description,
        kind: field.kind,
        target: field.target,
        weight: field.weight,
      })),
    // v2 remains on the harness Model (ADR-0036): the stored Open-Ended
    // certificates and G2 parity must not move when a judge Model is added.
    llm: llmConfig(args.llm, args.agentOutputs.length, args.includeApiKey !== false, getLlmConfig().model),
  };
}

/**
 * What the engine/validation assembles from the pinned evidence: everything the
 * v4 worker judges. The builder only adds the protocol version and the judge
 * Model's connection, so the same prepared payload can be recorded as a fixture.
 */
export interface BuildConversationJudgeRequestArgs {
  questionKey: string;
  configuration: ConversationJudgeRequest["configuration"];
  activePath: ConversationJudgeRequest["activePath"];
  submission: ConversationJudgeRequest["submission"];
  branchCounts: ConversationJudgeRequest["branchCounts"];
  evidence: ConversationJudgeRequest["evidence"];
  /** Judge passes: 1 (default) or more; agreement is reported when > 1. */
  passes?: number;
  /** Overrides the environment provider configuration (tests, fixtures). */
  llm?: Partial<JudgeLlmConfig>;
  includeApiKey?: boolean;
}

export function buildConversationJudgeRequest(
  args: BuildConversationJudgeRequestArgs,
): ConversationJudgeRequest {
  if (args.activePath.length === 0) {
    throw new Error("A Conversation judge request needs at least one Active-Path Turn.");
  }
  if (args.configuration.fields.length === 0) {
    throw new Error("A Conversation judge request needs at least one rubric field.");
  }
  const passes = Math.max(1, Math.min(3, Math.round(args.passes ?? 1)));
  return {
    protocolVersion: CONVERSATION_JUDGE_PROTOCOL_VERSION,
    questionKey: args.questionKey,
    configuration: args.configuration,
    activePath: args.activePath,
    submission: args.submission,
    branchCounts: args.branchCounts,
    evidence: args.evidence,
    passes,
    // The separate judge Model (ADR-0036): the agent never grades itself.
    llm: llmConfig(
      args.llm,
      args.configuration.fields.length * passes,
      args.includeApiKey !== false,
      getJudgeModelId(),
      getJudgeLlmTimeoutMs(),
    ),
  };
}

export type { ConversationJudgeProtocolVersion } from "./protocol-v4";
