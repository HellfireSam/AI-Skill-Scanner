/**
 * FROZEN legacy scoring reference — the G2 safety net.
 *
 * This file is the scoring surface as it existed before the Phase 2 cutover. The
 * Session Engine has its own copy of the Open-Ended math at
 * `src/lib/engine/open-ended-scoring.ts` and of the Multiple Choice math at
 * `src/lib/engine/multiple-choice-scoring.ts`. This module deliberately does
 * **not** import either: `scripts/parity/oracle.ts` regenerates the oracle from
 * *this* code, so "does the engine match the frozen behaviour?" stays an
 * independent comparison rather than the engine checking itself.
 *
 * It lives under `scripts/parity/` and is never imported by the application.
 * Do not refactor it to share code with the engine. The duplication is the point.
 */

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
} from "../../src/lib/scoring";
import type {
  AttemptRunResult,
  DeveloperMaterial,
  DimensionScore,
  EvaluationResult,
  FieldResult,
  McOption,
  QuestionRecord,
} from "../../src/lib/types";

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

/** Frozen Open-Ended scoring reference (deliberately not shared with the engine). */
export function scoreOpenEnded(args: {
  question: QuestionRecord;
  material?: DeveloperMaterial;
  prompt: string;
  response: AttemptRunResult;
  timeSpentMs: number;
}): EvaluationResult {
  const { question, material, prompt, response, timeSpentMs } = args;
  if (!material) {
    throw new Error("Developer material is not available.");
  }
  const warnings: string[] = [...(response.warnings ?? [])];
  const outputFields = question.fields.filter((field) => field.dimension === "output");
  const promptFields = question.fields.filter((field) => field.dimension === "prompt");
  const fieldResults = fieldResultsFor(outputFields, response.outputValues, warnings);
  const promptFieldResults = fieldResultsFor(promptFields, response.promptValues, warnings);
  const outputAgg = aggregateFields(fieldResults, "output");
  const promptAgg = aggregateFields(promptFieldResults, "prompt");
  // The frozen pre-cutover scorer's budget was the manifest token budget; the
  // single Session token limit carries the same number under ADR-0043.
  const token = tokenEfficiencyScore(response.tokens ?? null, material.harness.limits.maxSessionTokens);
  const time = timeSpentScore(timeSpentMs, question.timeLimitSeconds);
  const execution = executionTimeScore(response.agentDurationMs ?? null, material.manifest.executionBudgetMs);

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
