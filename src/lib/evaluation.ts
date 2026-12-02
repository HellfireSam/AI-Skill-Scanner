import { getLatestValidation } from "./repository";
import { runPipeline } from "./pipeline-runner";
import { checkReadiness } from "./readiness";
import {
  aggregateFields,
  bandOf,
  clamp,
  dimensionEntry,
  executionTimeScore,
  fieldResultsFor,
  round,
  timeSpentScore,
  tokenEfficiencyScore,
  weightedTotalFrom,
} from "./scoring";
import type {
  DimensionScore,
  EvaluationResult,
  FieldResult,
  McOption,
  PipelineManifestEntry,
  PipelineResponse,
  QuestionRecord,
} from "./types";

export class EvaluationError extends Error {
  readonly code: "NOT_READY" | "INVALID_INPUT" | "PIPELINE_FAILED";
  constructor(message: string, code: EvaluationError["code"]) {
    super(message);
    this.name = "EvaluationError";
    this.code = code;
  }
}

export interface EvaluateInput {
  question: QuestionRecord;
  prompt?: string | null;
  selectedOptionIds?: number[] | null;
  timeSpentMs: number;
}

function clampTime(question: QuestionRecord, timeSpentMs: number): number {
  const max = question.timeLimitSeconds * 1000;
  return Math.round(clamp(Number.isFinite(timeSpentMs) ? timeSpentMs : 0, 0, max));
}

export async function evaluateQuestion(
  organizationId: number,
  input: EvaluateInput,
): Promise<EvaluationResult> {
  const { question } = input;
  const validation = await getLatestValidation(organizationId, question.id);
  const readiness = checkReadiness(question, validation);
  if (readiness.status !== "ready") {
    throw new EvaluationError(readiness.reason, "NOT_READY");
  }
  const timeSpentMs = clampTime(question, input.timeSpentMs);

  if (question.type === "multiple_choice") {
    return scoreMultipleChoice(question, input.selectedOptionIds ?? [], timeSpentMs);
  }

  const prompt = (input.prompt ?? "").trim();
  if (prompt.length < 10) {
    throw new EvaluationError("Write a prompt of at least 10 characters before submitting.", "INVALID_INPUT");
  }
  const entry = readiness.pipeline;
  if (!entry) {
    throw new EvaluationError("Pipeline is not available.", "NOT_READY");
  }
  const testCase = entry.manifest.testCases[0];
  try {
    const { response } = await runPipeline({
      entry,
      prompt,
      runs: question.nRuns,
      testCase: { id: testCase.id, label: testCase.label, input: testCase.input },
      outputFields: question.fields.filter((field) => field.dimension === "output"),
      promptFields: question.fields.filter((field) => field.dimension === "prompt"),
    });
    return scoreOpenEnded({ question, entry, prompt, response, timeSpentMs });
  } catch (error) {
    if (error instanceof EvaluationError) throw error;
    throw new EvaluationError((error as Error).message, "PIPELINE_FAILED");
  }
}

export function mcCorrectnessScore(options: McOption[], selectedOptionIds: number[]): { score: number; basis: string } {
  const correct = new Set(options.filter((option) => option.isCorrect).map((option) => option.id));
  const selected = new Set(selectedOptionIds.filter((id) => options.some((option) => option.id === id)));
  if (correct.size === 1) {
    const selectedCorrect = [...selected].filter((id) => correct.has(id)).length;
    const score = selected.size === 1 && selectedCorrect === 1 ? 100 : 0;
    return {
      score,
      basis:
        score === 100
          ? "Selected the correct option."
          : selected.size === 0
            ? "No option selected."
            : "Selected the wrong option.",
    };
  }
  const totalCorrect = correct.size;
  const totalWrong = Math.max(options.length - totalCorrect, 1);
  const selectedCorrect = [...selected].filter((id) => correct.has(id)).length;
  const selectedWrong = [...selected].filter((id) => !correct.has(id)).length;
  const raw = selectedCorrect / totalCorrect - selectedWrong / totalWrong;
  const score = round(clamp(raw, 0, 1) * 100);
  return {
    score,
    basis: `Answer key: ${selectedCorrect}/${totalCorrect} correct selected, ${selectedWrong} incorrect selected (negative marking).`,
  };
}

export function scoreMultipleChoice(
  question: QuestionRecord,
  selectedOptionIds: number[],
  timeSpentMs: number,
): EvaluationResult {
  const options = question.options;
  const correctOptionIds = options.filter((option) => option.isCorrect).map((option) => option.id);
  const correctness = mcCorrectnessScore(options, selectedOptionIds);
  const time = timeSpentScore(timeSpentMs, question.timeLimitSeconds);
  const dimensions: DimensionScore[] = [
    dimensionEntry("output", question.dimensionWeights.output, correctness.score, correctness.basis),
    dimensionEntry("time_spent", question.dimensionWeights.time_spent, time.score, time.basis),
  ];
  const weightedTotal = weightedTotalFrom(dimensions);
  return {
    questionKey: question.key,
    questionTitle: question.title,
    type: question.type,
    prompt: null,
    agentOutput: null,
    model: null,
    tokens: null,
    agentDurationMs: null,
    judgeDurationMs: null,
    timeSpentMs,
    timeLimitSeconds: question.timeLimitSeconds,
    dimensions,
    weightedTotal,
    band: bandOf(weightedTotal),
    fieldResults: [],
    promptFieldResults: [],
    mc: {
      options,
      selectedOptionIds: [...new Set(selectedOptionIds)],
      correctOptionIds,
      correct: correctness.score === 100,
    },
    warnings: [],
    preview: true,
    evaluatedAt: new Date().toISOString(),
  };
}

export function scoreOpenEnded(args: {
  question: QuestionRecord;
  entry?: PipelineManifestEntry;
  prompt: string;
  response: PipelineResponse;
  timeSpentMs: number;
}): EvaluationResult {
  const { question, entry, prompt, response, timeSpentMs } = args;
  if (!entry) {
    throw new EvaluationError("Pipeline is not available.", "NOT_READY");
  }
  const warnings: string[] = [...(response.warnings ?? [])];
  const outputFields = question.fields.filter((field) => field.dimension === "output");
  const promptFields = question.fields.filter((field) => field.dimension === "prompt");
  const fieldResults = fieldResultsFor(outputFields, response.outputValues, warnings);
  const promptFieldResults = fieldResultsFor(promptFields, response.promptValues, warnings);
  const outputAgg = aggregateFields(fieldResults, "output");
  const promptAgg = aggregateFields(promptFieldResults, "prompt");
  const token = tokenEfficiencyScore(response.tokens ?? null, entry.manifest.tokenBudget);
  const time = timeSpentScore(timeSpentMs, question.timeLimitSeconds);
  const execution = executionTimeScore(response.agentDurationMs ?? null, entry.manifest.executionBudgetMs);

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
    preview: true,
    evaluatedAt: new Date().toISOString(),
  };
}

export function allFieldsFullMarks(fields: FieldResult[]): boolean {
  return fields.every((field) => field.score === 100);
}
