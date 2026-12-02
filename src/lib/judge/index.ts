/**
 * Judging helpers used by the Session Engine's asynchronous path and the queue
 * handler, plus the legacy synchronous validation route until #14 moves it.
 *
 * Queued requests never carry the provider credential (see
 * `sanitizeJudgeRequest`/`hydrateJudgeRequest`); the worker rehydrates it from
 * its own environment.
 */

import { getLlmConfig } from "../env";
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
  const config: JudgeLlmConfig = {
    baseUrl: env.baseUrl,
    apiKey: env.apiKey,
    model: env.model,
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
  return { ...request, llm: { ...request.llm, apiKey: getLlmConfig().apiKey } };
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
