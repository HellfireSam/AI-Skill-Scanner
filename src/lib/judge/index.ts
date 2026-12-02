/**
 * Judging helpers used by the bridging evaluation path and the queue handler.
 *
 * The Session Engine's async judging lands with its own ticket; until then the
 * legacy Open-Ended evaluation/validation path uses these same protocol v2
 * helpers, so the worker contract is exercised by every judge call.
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
import { runJudgeWorker, type JudgeWorkerRun, type RunJudgeWorkerOptions } from "./worker";

export type { JudgeAgentOutput, JudgeLlmConfig, JudgeWorkerRequest, JudgeWorkerResponse, RunJudgeWorkerOptions };
export { JudgeWorkerError, judgeWorkerScript, resolvePython, runJudgeWorker } from "./worker";
export type { JudgeWorkerRun } from "./worker";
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
}

function llmConfig(overrides: Partial<JudgeLlmConfig> | undefined, runs: number): JudgeLlmConfig {
  const env = getLlmConfig();
  return {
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
    llm: llmConfig(args.llm, args.agentOutputs.length),
  };
}

export interface JudgeRun {
  response: JudgeWorkerResponse;
  warnings: string[];
  wallMs: number;
}

/** Judges the request through the Python worker. Throws `JudgeWorkerError` on failure. */
export async function runJudge(
  request: JudgeWorkerRequest,
  options: RunJudgeWorkerOptions = {},
): Promise<JudgeRun> {
  const run: JudgeWorkerRun = await runJudgeWorker(request, options);
  return { response: run.response, warnings: run.warnings, wallMs: run.wallMs };
}

/** Adds worker warnings to a response; shared by the bridging path. */
export function judgeWarnings(run: JudgeRun): string[] {
  return run.warnings;
}
