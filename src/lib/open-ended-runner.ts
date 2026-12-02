/**
 * Bridging Open-Ended run: N agent calls from the Harness Profile, one judge
 * worker request for the recorded outputs, then the frozen Repeat Count
 * aggregation.
 *
 * This is the seam the legacy single-turn evaluation/validation path uses while
 * the Session Engine is being built. The engine ticket replaces it with Session
 * Turns and queued judging; the protocol and aggregation semantics are the same.
 */

import { buildJudgeRequest, runJudge, type JudgeAgentOutput, type JudgeRun } from "./judge";
import type { JudgeLlmConfig, RunJudgeWorkerOptions } from "./judge";
import { aggregateRuns, type RunAggregate } from "./repeat-count";
import { runHarnessAgent } from "./harness";
import type { Provider } from "./provider";
import type {
  AttemptRunResult,
  DeveloperMaterial,
  DeveloperTestCase,
  FieldJudgement,
  QuestionRecord,
  RubricField,
  TokenUsage,
} from "./types";

export interface RunOpenEndedTurnArgs {
  question: QuestionRecord;
  material: DeveloperMaterial;
  /** The examinee's prompt (system role for Open-Ended parity). */
  prompt: string;
  testCase: DeveloperTestCase;
  outputFields: RubricField[];
  promptFields: RubricField[];
  /** Injectable for contract tests. */
  provider?: Provider;
  judgeOptions?: RunJudgeWorkerOptions;
  /** Provider configuration override for the judge (tests, fixtures). */
  judgeLlm?: Partial<JudgeLlmConfig>;
}

export interface OpenEndedTurnRun {
  response: AttemptRunResult;
  wallMs: number;
  warnings: string[];
}

function clampRuns(value: number): number {
  return Math.max(1, Math.min(Math.trunc(value) || 1, 5));
}

export async function runOpenEndedTurn(args: RunOpenEndedTurnArgs): Promise<OpenEndedTurnRun> {
  const runs = clampRuns(args.question.nRuns);
  const started = Date.now();
  const agentRuns: Array<JudgeAgentOutput & { tokens: TokenUsage; agentDurationMs: number; model: string }> = [];
  for (let run = 0; run < runs; run += 1) {
    const agent = await runHarnessAgent({
      harness: args.material.harness,
      examineePrompt: args.prompt,
      testCaseInput: args.testCase.input,
      provider: args.provider,
    });
    agentRuns.push({
      run,
      agentOutput: agent.agentOutput,
      tokens: agent.tokens,
      agentDurationMs: agent.agentDurationMs,
      model: agent.model,
    });
  }

  const judgeRun: JudgeRun = await runJudge(
    buildJudgeRequest({
      questionKey: args.question.key,
      prompt: args.prompt,
      testCase: { id: args.testCase.id, label: args.testCase.label, input: args.testCase.input },
      agentOutputs: agentRuns,
      outputFields: args.outputFields,
      promptFields: args.promptFields,
      llm: args.judgeLlm,
    }),
    args.judgeOptions,
  );

  const entries = judgeRun.response.judged ?? [];
  const aggregateInputs: RunAggregate[] = agentRuns.map((agent) => {
    const judged = entries.find((entry) => entry.run === agent.run);
    return {
      agentOutput: agent.agentOutput,
      outputValues: (judged?.outputValues ?? {}) as Record<string, FieldJudgement>,
      promptValues: (judged?.promptValues ?? {}) as Record<string, FieldJudgement>,
      tokens: agent.tokens,
      agentDurationMs: agent.agentDurationMs,
      model: agent.model,
    };
  });
  const aggregated = aggregateRuns(aggregateInputs);
  const judgeDurationMs = entries.reduce((total, entry) => total + (entry.judgeDurationMs ?? 0), 0);

  const response: AttemptRunResult = {
    protocolVersion: 2,
    ok: true,
    agentOutput: typeof aggregated.agentOutput === "string" ? aggregated.agentOutput : "",
    outputValues: aggregated.outputValues as Record<string, FieldJudgement> | undefined,
    promptValues: aggregated.promptValues as Record<string, FieldJudgement> | undefined,
    tokens: {
      input: aggregated.tokens?.input ?? 0,
      output: aggregated.tokens?.output ?? 0,
      total: aggregated.tokens?.total ?? 0,
    },
    agentDurationMs: aggregated.agentDurationMs ?? 0,
    judgeDurationMs,
    model: typeof aggregated.model === "string" ? aggregated.model : undefined,
    warnings: judgeRun.warnings,
  };
  return { response, wallMs: Date.now() - started, warnings: judgeRun.warnings };
}

