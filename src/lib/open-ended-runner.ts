/**
 * Bridging Open-Ended run: N agent calls from the Harness Profile, one judge
 * worker request for the recorded outputs, then the frozen Repeat Count
 * aggregation.
 *
 * Queued Validation uses this seam: it replays every Reference Answer through the
 * harness and judge without creating a Session. The live examinee path runs
 * through the Session Engine (`src/lib/engine/`), which executes the agent runs
 * itself and queues judging.
 */

import { buildJudgeRequest, runJudgeWorker, type JudgeAgentOutput } from "./judge";
import { conversationTemplateValues } from "./material-items";
import { renderConversationSystemPrompt } from "./conversation-template";
import type { JudgeLlmConfig, JudgeWorkerRequest, JudgeWorkerRun, RunJudgeWorkerOptions } from "./judge";
import { aggregateRuns, clampRepeatCount, type RunAggregate } from "./repeat-count";
import { runHarnessAgent } from "./harness";
import { singlePromptAgentInput } from "./engine/turn-inputs";
import type { TurnInputPlan } from "./engine/turn-inputs";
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
  /** Injectable judge runner for offline validation tests. */
  judgeRunner?: (request: JudgeWorkerRequest) => Promise<JudgeWorkerRun>;
  /** Provider configuration override for the judge (tests, fixtures). */
  judgeLlm?: Partial<JudgeLlmConfig>;
  /**
   * Files In (#410): the Reference prompt's attachments resolved into text
   * blocks and native image parts. Sent alongside the Question's existing agent
   * input on every Repeat Count run; absent when there are no attachments so a
   * text-only replay stays byte-identical.
   */
  turnInputs?: Pick<TurnInputPlan, "textBlocks" | "imageParts"> | null;
}

export interface OpenEndedTurnRun {
  response: AttemptRunResult;
  wallMs: number;
  warnings: string[];
}

export async function runOpenEndedTurn(args: RunOpenEndedTurnArgs): Promise<OpenEndedTurnRun> {
  const runs = clampRepeatCount(args.question.nRuns);
  const templateValues = conversationTemplateValues(
    args.question.statement,
    args.question.materials ?? [],
    args.question.materialAssets ?? [],
  );
  const started = Date.now();
  const agentRuns: Array<JudgeAgentOutput & { tokens: TokenUsage; agentDurationMs: number; model: string }> = [];
  // Reference prompt attachments ride alongside the Question's existing agent
  // input on every Repeat Count run (#410). No attachment keeps the exact string
  // input that committed provider fixtures replay.
  const testCaseInput = singlePromptAgentInput(args.testCase.input, args.turnInputs);
  for (let run = 0; run < runs; run += 1) {
    const agent = await runHarnessAgent({
      harness: args.material.harness,
      examineePrompt: args.prompt,
      testCaseInput,
      templateVariables: templateValues,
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

  const judgeRequest = buildJudgeRequest({
    questionKey: args.question.key,
    prompt: args.prompt,
    testCase: { id: args.testCase.id, label: args.testCase.label, input: args.testCase.input },
    agentOutputs: agentRuns,
    outputFields: args.outputFields.map((field) => ({
      ...field,
      description: renderConversationSystemPrompt(field.description, templateValues),
    })),
    promptFields: args.promptFields.map((field) => ({
      ...field,
      description: renderConversationSystemPrompt(field.description, templateValues),
    })),
    llm: args.judgeLlm,
  });
  const judgeRun = args.judgeRunner
    ? await args.judgeRunner(judgeRequest)
    : await runJudgeWorker(judgeRequest, args.judgeOptions);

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

