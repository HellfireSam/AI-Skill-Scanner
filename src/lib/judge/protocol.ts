/**
 * Judge worker protocol version 2 (judge-only).
 *
 * The engine executes the Agent Under Test, records its output(s), and sends
 * this request to `workers/judge/main.py`. The worker returns judged values and
 * evidence; it never runs the agent and never builds the examinee's system
 * prompt. The shapes are the contract in docs/pipeline-contract.md.
 */

import type { FieldKind, FieldJudgement, TokenUsage } from "../types";

export const JUDGE_PROTOCOL_VERSION = 2;

/** A rubric field as the judge sees it (no dimension or sort order needed). */
export interface JudgeFieldSpec {
  key: string;
  label: string;
  description: string;
  kind: FieldKind;
  target: number;
}

export interface JudgeAgentOutput {
  /** Repeat Count run index, 0-based. */
  run: number;
  agentOutput: string;
  tokens?: TokenUsage;
  agentDurationMs?: number;
  model?: string;
}

export interface JudgeLlmConfig {
  baseUrl: string;
  apiKey: string;
  /** The wire model id the Provider expects. */
  model: string;
  /**
   * The catalog Model id the judge was resolved from (ADR-0030). The worker
   * ignores it; the web/worker process uses it to rehydrate a queued request's
   * Provider credential from the right `apiKeyEnv` without persisting a secret.
   */
  modelId?: string;
  /** Extra Provider headers (e.g. OpenRouter attribution); never a secret. */
  headers?: Record<string, string>;
  reasoningEffort: string;
  cacheEnabled: boolean;
  cacheDir: string;
  maxCalls: number;
  timeoutMs: number;
}

export interface JudgeWorkerRequest {
  protocolVersion: typeof JUDGE_PROTOCOL_VERSION;
  questionKey: string;
  /** Examinee prompt; Open-Ended only. Empty for Conversation judging later. */
  prompt: string;
  testCase: { id: string; label: string; input: string };
  agentOutputs: JudgeAgentOutput[];
  outputFields: Array<JudgeFieldSpec & { weight: number }>;
  promptFields: Array<JudgeFieldSpec & { weight: number }>;
  llm: JudgeLlmConfig;
}

export interface JudgeJudgementEntry {
  run: number;
  outputValues: Record<string, FieldJudgement>;
  promptValues: Record<string, FieldJudgement>;
  judgeTokens: TokenUsage;
  judgeDurationMs?: number;
}

export interface JudgeWorkerResponse {
  protocolVersion: typeof JUDGE_PROTOCOL_VERSION;
  ok: boolean;
  error?: string;
  judged?: JudgeJudgementEntry[];
  warnings?: string[];
}

export class JudgeProtocolValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JudgeProtocolValidationError";
  }
}


/**
 * Validates that the worker returned one judged entry per requested output and
 * that every requested field came back. Missing judgements must never silently
 * inflate a score (they are excluded from aggregates, which renormalises
 * weights upward) — the caller decides whether to warn or fail the job.
 */
export function validateJudgeResponse(
  request: JudgeWorkerRequest,
  response: JudgeWorkerResponse,
): string[] {
  if (response.protocolVersion !== JUDGE_PROTOCOL_VERSION) {
    throw new JudgeProtocolValidationError(
      `Unsupported judge protocol version: ${String(response.protocolVersion)}.`,
    );
  }
  if (!response.ok) {
    throw new JudgeProtocolValidationError(response.error ?? "The judge worker reported an error.");
  }
  if (!Array.isArray(response.judged)) {
    throw new JudgeProtocolValidationError("The judge worker returned no judged entries.");
  }
  if (response.judged.length !== request.agentOutputs.length) {
    throw new JudgeProtocolValidationError(
      `Expected ${request.agentOutputs.length} judged entries, received ${response.judged.length}.`,
    );
  }
  const seenRuns = new Set<number>();
  const warnings = [...new Set(response.warnings ?? [])];
  for (const entry of response.judged) {
    if (!request.agentOutputs.some((output) => output.run === entry.run)) {
      throw new JudgeProtocolValidationError(`The judge returned an unknown run index ${entry.run}.`);
    }
    if (seenRuns.has(entry.run)) {
      throw new JudgeProtocolValidationError(`The judge returned run ${entry.run} more than once.`);
    }
    seenRuns.add(entry.run);
    const addWarning = (message: string): void => {
      if (!warnings.includes(message)) warnings.push(message);
    };
    for (const field of request.outputFields) {
      if (!(field.key in (entry.outputValues ?? {}))) {
        addWarning(`run ${entry.run}: judge did not return output field ${field.key}`);
      }
    }
    for (const field of request.promptFields) {
      if (!(field.key in (entry.promptValues ?? {}))) {
        addWarning(`run ${entry.run}: judge did not return prompt field ${field.key}`);
      }
    }
  }
  return warnings;
}
