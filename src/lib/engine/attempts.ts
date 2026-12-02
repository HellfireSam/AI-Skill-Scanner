/**
 * Attempt projection values built from a finalized Session.
 *
 * Kept out of the lifecycle facade so the engine owns *when* an Attempt is
 * created while this module owns *what an Attempt stores*: the frozen rubric
 * snapshot, the answer-key selection and the eight stored score columns.
 */

import type { attempts } from "../db/schema";
import type { Dimension, EvaluationResult, QuestionRecord } from "../types";
import type { SessionSnapshot } from "./types";
import { SessionEngineError } from "./types";

/** Multiple Choice selections are stored as a JSON array of option ids. */
export function decodeSelectedOptionIds(selectedOptions: string | null): number[] {
  if (!selectedOptions) return [];
  try {
    const parsed = JSON.parse(selectedOptions) as unknown;
    return Array.isArray(parsed) ? parsed.filter((value): value is number => typeof value === "number") : [];
  } catch {
    return [];
  }
}

export function encodeSelectedOptionIds(ids: number[]): string {
  return JSON.stringify([...new Set(ids)]);
}

function dimensionScore(result: EvaluationResult, dimension: Dimension): number | null {
  return result.dimensions.find((entry) => entry.dimension === dimension)?.score ?? null;
}

/** The complete Attempt row for a finished examinee Session. */
export function attemptInsertValues(args: {
  question: QuestionRecord;
  session: SessionSnapshot;
  result: EvaluationResult;
  now: string;
}): typeof attempts.$inferInsert {
  const { question, session, result, now } = args;
  if (session.employeeId === null) {
    throw new SessionEngineError("INVALID_INPUT", "A Preview Session cannot create an Attempt.");
  }
  const answerKey = question.options.filter((option) => option.isCorrect).map((option) => option.id);
  return {
    organizationId: session.organizationId,
    questionId: question.id,
    employeeId: session.employeeId,
    sessionId: session.id,
    status: "scored",
    scoredAt: now,
    promptText: result.prompt,
    selectedOptions: result.mc ? encodeSelectedOptionIds(result.mc.selectedOptionIds) : null,
    agentOutput: result.agentOutput,
    resultJson: JSON.stringify(result),
    rubricSnapshot: JSON.stringify({
      configHash: question.configHash,
      dimensionWeights: question.dimensionWeights,
      answerKey,
      questionType: question.type,
    }),
    weightedTotal: result.weightedTotal ?? 0,
    outputScore: dimensionScore(result, "output"),
    promptScore: dimensionScore(result, "prompt"),
    tokenScore: dimensionScore(result, "token_efficiency"),
    timeScore: dimensionScore(result, "time_spent"),
    executionScore: dimensionScore(result, "execution_time"),
    createdAt: now,
  };
}
