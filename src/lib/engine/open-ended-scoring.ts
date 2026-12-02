/**
 * Open-Ended Prompt scoring, owned by the Session Engine.
 *
 * This is the legacy scoring math moved rather than rewritten: five Dimensions,
 * applicable weights, field scores, weight renormalisation over surviving
 * dimensions, Weighted Total and Proficiency Bands. `src/lib/evaluation.ts`
 * delegates to it so the frozen oracle, the demo seed and the engine all run the
 * same implementation.
 *
 * The same module aggregates N judged Repeat Count runs into the recorded
 * `AttemptRunResult` the scorer consumes (ADR-0012/ADR-0015).
 */

import type { JudgeJudgementEntry } from "../judge/protocol";
import { aggregateRuns, type RunAggregate } from "../repeat-count";
import {
  aggregateFields,
  bandOf,
  dimensionEntry,
  executionTimeScore,
  fieldResultsFor,
  timeSpentScore,
  tokenEfficiencyScore,
  weightedTotalFrom,
} from "../scoring";
import type {
  AttemptRunResult,
  DimensionScore,
  EvaluationResult,
  FieldJudgement,
  FieldResult,
  QuestionRecord,
} from "../types";
import type { AgentRunEvidence } from "./types";

export interface OpenEndedBudgets {
  tokenBudget: number;
  executionBudgetMs: number;
}

export interface ScoreOpenEndedInput {
  question: QuestionRecord;
  prompt: string;
  response: AttemptRunResult;
  timeSpentMs: number;
  budgets: OpenEndedBudgets;
  preview: boolean;
  /** Injected clock timestamp; defaults to now. */
  now?: string;
}

/** Scores one Open-Ended Prompt Attempt from its aggregated run evidence. */
export function scoreOpenEndedAttempt(input: ScoreOpenEndedInput): EvaluationResult {
  const { question, prompt, response, timeSpentMs, budgets, preview } = input;
  const warnings: string[] = [...(response.warnings ?? [])];
  const outputFields = question.fields.filter((field) => field.dimension === "output");
  const promptFields = question.fields.filter((field) => field.dimension === "prompt");
  const fieldResults = fieldResultsFor(outputFields, response.outputValues, warnings);
  const promptFieldResults = fieldResultsFor(promptFields, response.promptValues, warnings);
  const outputAgg = aggregateFields(fieldResults, "output");
  const promptAgg = aggregateFields(promptFieldResults, "prompt");
  const token = tokenEfficiencyScore(response.tokens ?? null, budgets.tokenBudget);
  const time = timeSpentScore(timeSpentMs, question.timeLimitSeconds);
  const execution = executionTimeScore(response.agentDurationMs ?? null, budgets.executionBudgetMs);

  const dimensions: DimensionScore[] = [
    dimensionEntry("output", question.dimensionWeights.output, outputAgg.score, outputAgg.basis),
    dimensionEntry("prompt", question.dimensionWeights.prompt, promptAgg.score, promptAgg.basis),
    dimensionEntry("token_efficiency", question.dimensionWeights.token_efficiency, token.score, token.basis),
    dimensionEntry("time_spent", question.dimensionWeights.time_spent, time.score, time.basis),
    dimensionEntry("execution_time", question.dimensionWeights.execution_time, execution.score, execution.basis),
  ];
  const weightedTotal = weightedTotalFrom(dimensions);
  return {
    questionKey: question.key,
    questionTitle: question.title,
    type: question.type,
    prompt,
    agentOutput: response.agentOutput ?? null,
    model: response.model ?? null,
    tokens: response.tokens ?? null,
    agentDurationMs: response.agentDurationMs ?? null,
    judgeDurationMs: response.judgeDurationMs ?? null,
    timeSpentMs,
    timeLimitSeconds: question.timeLimitSeconds,
    dimensions,
    weightedTotal,
    band: bandOf(weightedTotal),
    fieldResults,
    promptFieldResults,
    mc: null,
    warnings,
    preview,
    evaluatedAt: input.now ?? new Date().toISOString(),
  };
}

/**
 * Aggregates N judged Agent Under Test runs into the recorded response shape.
 * The policy is the frozen legacy `runs.py` (median/majority/closest-run),
 * implemented by `src/lib/repeat-count.ts`.
 */
export function aggregateOpenEndedJudgements(args: {
  agentRuns: AgentRunEvidence[];
  judged: JudgeJudgementEntry[];
  warnings: string[];
  judgeDurationMs: number;
}): AttemptRunResult {
  const { agentRuns, judged, warnings, judgeDurationMs } = args;
  if (agentRuns.length === 0) {
    throw new Error("Cannot aggregate an Open-Ended Turn with no Agent Under Test runs.");
  }
  const aggregateInputs: RunAggregate[] = agentRuns.map((agent) => {
    const entry = judged.find((judgement) => judgement.run === agent.run);
    return {
      agentOutput: agent.agentOutput,
      outputValues: (entry?.outputValues ?? {}) as Record<string, FieldJudgement>,
      promptValues: (entry?.promptValues ?? {}) as Record<string, FieldJudgement>,
      tokens: agent.tokens,
      agentDurationMs: agent.agentDurationMs,
      model: agent.model,
    };
  });
  const aggregated = aggregateRuns(aggregateInputs);
  return {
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
    warnings: [...warnings],
  };
}

export function allFieldsFullMarks(fields: FieldResult[]): boolean {
  return fields.every((field) => field.score === 100);
}
