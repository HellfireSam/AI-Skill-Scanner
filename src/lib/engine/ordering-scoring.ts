/**
 * Ordering scoring, owned by the Session Engine (#402).
 *
 * The settled rule is exact order only: the submitted arrangement must match the
 * authored answer key (the top-to-bottom item order) exactly for 100; any other
 * arrangement — including an empty submission — scores 0. There is no agent, no
 * judge and no partial credit. Output Scoring is the only applicable dimension
 * (answer-key family, ADR-0074).
 */

import { orderingAnswerKeyIds } from "../ordering";
import { dimensionEntry, weightedTotalFrom } from "../scoring";
import type { EvaluationResult, QuestionRecord } from "../types";

/** The engine owns Session origin and attempt timestamps, so the scorer does not set them. */
export type ScoredOrdering = Omit<EvaluationResult, "preview" | "evaluatedAt">;

/** True only when the submitted sequence is exactly the answer-key sequence. */
export function orderingCorrectness(question: QuestionRecord, submittedOrder: number[]): boolean {
  const correctOrder = orderingAnswerKeyIds(question.options);
  return (
    submittedOrder.length === correctOrder.length &&
    submittedOrder.every((id, index) => id === correctOrder[index])
  );
}

/** The deterministic Ordering score: exact sequence match 100, anything else 0. */
export function scoreOrdering(
  question: QuestionRecord,
  submittedOrder: number[],
  timeSpentMs: number,
): ScoredOrdering {
  const items = question.options.map((option) => ({ id: option.id, text: option.text }));
  const correctOrder = orderingAnswerKeyIds(question.options);
  const correct = orderingCorrectness(question, submittedOrder);
  const score = correct ? 100 : 0;
  const basis = correct
    ? "Exact order match — every item is in the correct position."
    : submittedOrder.length === 0
      ? "No arrangement submitted — an empty answer scores 0."
      : "The submitted order does not match the answer key — every item must be in the correct position.";
  const dimensions = [dimensionEntry("output", question.dimensionWeights.output, score, basis)];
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
    fieldResults: [],
    promptFieldResults: [],
    mc: null,
    ordering: {
      items,
      submittedOrder: [...submittedOrder],
      correctOrder,
      correct,
      ...(question.rationale ? { rationale: question.rationale } : {}),
    },
    warnings: [],
  };
}
