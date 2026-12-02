/**
 * Multiple Choice Selection scoring, owned by the Session Engine.
 *
 * The legacy scoring math moved here rather than being rewritten: single-select
 * 100/0, multi-select negative marking floored at zero, and the Time Spent
 * dimension. `scripts/parity/legacy-scoring.ts` keeps an independent frozen copy
 * for the G2 oracle so parity stays a real comparison.
 */

import { bandOf, clamp, dimensionEntry, round, timeSpentScore, weightedTotalFrom } from "../scoring";
import type { DimensionScore, EvaluationResult, McOption, QuestionRecord } from "../types";

/** The engine owns Session origin and attempt timestamps, so the scorer does not set them. */
export type ScoredMultipleChoice = Omit<EvaluationResult, "preview" | "evaluatedAt">;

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
): ScoredMultipleChoice {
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
  };
}
