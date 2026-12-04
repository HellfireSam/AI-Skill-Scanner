/**
 * Judging helpers used by the Session Engine's asynchronous path, the queue
 * handler and the queued Validation job.
 *
 * Queued requests never carry the provider credential (see
 * `sanitizeJudgeRequest`/`hydrateJudgeRequest`); the worker rehydrates it from
 * its own environment.
 */

import { getLlmConfig } from "../env";
import { resolveModelConnection, resolveProviderCatalog } from "../provider/catalog";
import type { RubricField } from "../types";
import {
  JUDGE_PROTOCOL_VERSION,
  type JudgeAgentOutput,
  type JudgeLlmConfig,
  type JudgeWorkerRequest,
  type JudgeWorkerResponse,
} from "./protocol";
import type { RunJudgeWorkerOptions } from "./worker";

export type { JudgeAgentOutput, JudgeLlmConfig, JudgeWorkerRequest, JudgeWorkerResponse };
export { JudgeWorkerError, judgeWorkerScript, resolvePython, runJudgeWorker } from "./worker";
export type { JudgeWorkerRun, RunJudgeWorkerOptions } from "./worker";
export { JUDGE_PROTOCOL_VERSION, validateJudgeResponse } from "./protocol";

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

function llmConfig(
  overrides: Partial<JudgeLlmConfig> | undefined,
  runs: number,
  includeApiKey: boolean,
): JudgeLlmConfig {
  const env = getLlmConfig();
  // The judge resolves its Model through the same catalog as the Agent Under
  // Test (ADR-0030): one function decides which Provider serves a Model and what
  // credential and headers it needs.
  const connection = resolveModelConnection(resolveProviderCatalog(), env.model);
  const config: JudgeLlmConfig = {
    baseUrl: connection.baseUrl,
    apiKey: connection.apiKey,
    model: connection.providerModelId,
    modelId: connection.model.id,
    headers: connection.extraHeaders,
    reasoningEffort: env.reasoningEffort,
    cacheEnabled: env.cacheEnabled,
    cacheDir: env.cacheDir,
    // Every output needs its own judge calls; scale the safety budget.
    maxCalls: Math.max(4, env.maxCallsPerEvaluation) * Math.max(1, runs),
    timeoutMs: env.timeoutMs,
    ...overrides,
  };
  if (!includeApiKey) config.apiKey = "";
  return config;
}

/** Removes queued provider credentials; the worker rehydrates them at execution. */
export function sanitizeJudgeRequest(request: JudgeWorkerRequest): JudgeWorkerRequest {
  return { ...request, llm: { ...request.llm, apiKey: "" } };
}

/** Fills a queued request's provider credential from this process's environment. */
export function hydrateJudgeRequest(request: JudgeWorkerRequest): JudgeWorkerRequest {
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
    llm: llmConfig(args.llm, args.agentOutputs.length, args.includeApiKey !== false),
  };
}
