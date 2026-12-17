/**
 * The Attempt result computation (#357).
 *
 * One module computes an Attempt's result from its pinned Questions and Session
 * facts: per-question contribution, the 0-rule and zero flags, the
 * equal-question@1 score, the display dimensions with their weights, the cohort
 * dimension scores, the per-question result model and the Final Score aggregate
 * context.
 *
 * The Attempt core, the employee Assessment report, the Assessment report in
 * preview mode and the Assessment comparison cohort all consume this result.
 * Nothing here reads Postgres or the clock; the stored read loader and the
 * preview builder pass the same pinned Questions, Session facts and weights.
 */

import {
  ASSESSMENT_WEIGHT_LABELS,
  DEFAULT_ASSESSMENT_WEIGHTS,
} from "./assessment-rules";
import { resolveFinalScore } from "./attempt-policy";
import { isAnswerKeyQuestionType, isWeightedQuestionType } from "./types";
import type {
  AssessmentAttemptMakeup,
  AssessmentAttemptQuestionResult,
  AssessmentAttemptRecord,
  AssessmentAttemptResultComposition,
  AssessmentAttemptResultDimension,
  AssessmentAttemptResultModel,
  AssessmentAttemptSessionFact,
  AssessmentCohortDimensionScores,
  AssessmentFinalScoreContext,
  AssessmentQuestionSummary,
  AttemptAggregation,
  AttemptScoreFact,
  DimensionWeights,
} from "./types";

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * The Session fact chosen for one Question in an Attempt: a live Session wins;
 * otherwise the last finished or expired Session; otherwise none.
 */
export function selectAttemptSession<Row extends { questionId: number; status: string }>(
  sessionsForAttempt: readonly Row[],
  questionId: number,
): Row | null {
  const matching = sessionsForAttempt.filter((session) => session.questionId === questionId);
  const active = matching.filter((session) => session.status === "active");
  if (active.length > 0) return active[active.length - 1] ?? null;
  const done = matching.filter((session) => session.status === "finished" || session.status === "expired");
  return done.length > 0 ? done[done.length - 1] ?? null : null;
}

/** A finished or time-limit-expired Session is done for its Question. */
export function isAttemptSessionDone(fact: AssessmentAttemptSessionFact): boolean {
  return fact.status === "finished" || fact.status === "expired";
}

function isPendingJudge(fact: AssessmentAttemptSessionFact): boolean {
  return fact.outcome?.status === "scoring" || (fact.outcome === null && fact.judgeStatus === "pending");
}

function isScoredOutcome(
  fact: AssessmentAttemptSessionFact | null,
): fact is AssessmentAttemptSessionFact & {
  outcome: NonNullable<AssessmentAttemptSessionFact["outcome"]> & { weightedTotal: number };
} {
  return (
    fact !== null &&
    fact.outcome !== null &&
    fact.outcome.status === "scored" &&
    fact.outcome.weightedTotal !== null
  );
}

function compositionFor(questions: readonly AssessmentQuestionSummary[]): AssessmentAttemptResultComposition {
  return {
    total: questions.length,
    multipleChoice: questions.filter((question) => question.type === "multiple_choice").length,
    ordering: questions.filter((question) => question.type === "ordering").length,
    singlePrompt: questions.filter((question) => question.type === "open_ended").length,
    conversation: questions.filter((question) => question.type === "conversation").length,
  };
}

/**
 * The Attempt makeup is decided by the answer-key family, never by a concrete
 * Question Type (#403): a version with no weighted Question is `answer-key`
 * (Multiple choice and/or Ordering), one with no answer-key Question is
 * `weighted`, and one with both is `mixed`.
 */
function makeupFor(
  composition: AssessmentAttemptResultComposition,
  answerKeyQuestionCount: number,
): AssessmentAttemptMakeup {
  const weighted = composition.singlePrompt + composition.conversation;
  if (answerKeyQuestionCount > 0 && weighted > 0) return "mixed";
  return answerKeyQuestionCount > 0 ? "answer-key" : "weighted";
}

/**
 * One dimension's per-Question value under the 0-rule.
 *
 * A Question that was not answered or not scored counts 0. A scored Question
 * whose pinned instrument configures no field for a dimension (for example a
 * Conversation with every Prompting field removed, #390) stores no score for
 * that dimension: it returns `null` so the dimension is unscored rather than
 * counted as a zero, and the remaining dimensions carry the weighted total.
 */
function dimensionValue(
  fact: AssessmentAttemptSessionFact | null,
  key: AssessmentAttemptResultDimension["key"],
): number | null {
  if (fact === null || !isAttemptSessionDone(fact) || isPendingJudge(fact)) return 0;
  const outcome = fact.outcome;
  if (outcome === null || outcome.status !== "scored") return 0;
  // Both answer-key Types score through their stored weighted total (their
  // deterministic answer-key score out of 100).
  if (key === "multiple_choice" || key === "ordering") {
    return typeof outcome.weightedTotal === "number" && Number.isFinite(outcome.weightedTotal)
      ? outcome.weightedTotal
      : 0;
  }
  const score =
    key === "output"
      ? outcome.outputScore
      : key === "prompt"
        ? outcome.promptScore
        : outcome.tokenScore;
  if (typeof score === "number" && Number.isFinite(score)) return score;
  // A null scalar means the dimension may be unscored (no fields configured in
  // the pinned instrument, #390) rather than a zero. The stored result's own
  // dimension entry decides: a numeric score is used; a null score or an absent
  // entry leaves the dimension unscored.
  if (outcome.resultJson) {
    try {
      const parsed = JSON.parse(outcome.resultJson) as {
        dimensions?: Array<{ dimension?: string; score?: number | null }>;
      };
      const entry = parsed.dimensions?.find((dimension) => dimension.dimension === key);
      if (entry !== undefined && typeof entry.score === "number" && Number.isFinite(entry.score)) {
        return entry.score;
      }
    } catch {
      // A malformed historical result contributes no score for the dimension.
    }
  }
  return null;
}

/** The mean of the dimension values that carry a score; null when none does. */
function meanScored(values: readonly (number | null)[]): number | null {
  const scored = values.filter((value): value is number => value !== null);
  if (scored.length === 0) return null;
  return roundOneDecimal(mean(scored));
}

function computeDimensions(args: {
  questions: readonly AssessmentQuestionSummary[];
  facts: readonly AssessmentAttemptSessionFact[];
  makeup: AssessmentAttemptMakeup;
  weights: DimensionWeights;
}): { dimensions: AssessmentAttemptResultDimension[]; dimensionScores: AssessmentCohortDimensionScores } {
  const { questions, facts, makeup, weights } = args;
  const total = questions.length;
  // The dimension split follows the answer-key family (#400) and counts Ordering
  // separately from Multiple choice (#403): each answer-key Type has its own
  // dimension row and cohort score, and every weighted Question takes the judged
  // weights.
  const multipleChoiceQuestions = questions.filter((question) => question.type === "multiple_choice");
  const orderingQuestions = questions.filter((question) => question.type === "ordering");
  const weightedQuestions = questions.filter((question) => isWeightedQuestionType(question.type));

  const mcValues = multipleChoiceQuestions.map((question) =>
    dimensionValue(selectAttemptSession(facts, question.questionId), "multiple_choice"),
  );
  const orderingValues = orderingQuestions.map((question) =>
    dimensionValue(selectAttemptSession(facts, question.questionId), "ordering"),
  );
  const weightedValues = (key: "output" | "prompt" | "token_efficiency"): (number | null)[] =>
    weightedQuestions.map((question) => dimensionValue(selectAttemptSession(facts, question.questionId), key));
  const mcScore =
    multipleChoiceQuestions.length === 0
      ? null
      : roundOneDecimal(mean(mcValues.filter((value): value is number => value !== null)));
  const orderingScore =
    orderingQuestions.length === 0
      ? null
      : roundOneDecimal(mean(orderingValues.filter((value): value is number => value !== null)));
  const weightedScores = {
    output: weightedQuestions.length === 0 ? null : meanScored(weightedValues("output")),
    prompt: weightedQuestions.length === 0 ? null : meanScored(weightedValues("prompt")),
    token_efficiency:
      weightedQuestions.length === 0 ? null : meanScored(weightedValues("token_efficiency")),
  };
  const dimensionScores: AssessmentCohortDimensionScores = {
    multipleChoice: mcScore,
    ordering: orderingScore,
    output: weightedScores.output,
    prompt: weightedScores.prompt,
    token_efficiency: weightedScores.token_efficiency,
  };

  // An answer-key-only Assessment shows no dimension rows; mixed and weighted
  // ones show the Multiple choice row, the Ordering row (each when present) and
  // the three weighted rows with their whole-percent share of the result.
  const dimensions: AssessmentAttemptResultDimension[] = [];
  if (makeup !== "answer-key" && total > 0) {
    if (mcScore !== null) {
      dimensions.push({
        key: "multiple_choice",
        label: "Multiple choice",
        score: mcScore,
        weight: Math.round((multipleChoiceQuestions.length / total) * 100),
      });
    }
    if (orderingScore !== null) {
      dimensions.push({
        key: "ordering",
        label: "Ordering",
        score: orderingScore,
        weight: Math.round((orderingQuestions.length / total) * 100),
      });
    }
    const weightedShare = weightedQuestions.length / total;
    // A dimension with no fields configured in any weighted Question is unscored
    // (#390): it is omitted from the display rows and the remaining dimension
    // weights renormalise over the surviving ones, matching the per-Question
    // weighted total's renormalisation.
    const survivingKeys = (["output", "prompt", "token_efficiency"] as const).filter(
      (key) => weightedScores[key] !== null,
    );
    const survivingWeightTotal = survivingKeys.reduce((sum, key) => sum + (weights[key] ?? 0), 0);
    for (const key of survivingKeys) {
      const score = weightedScores[key];
      if (score === null) continue;
      const weightShare =
        survivingWeightTotal > 0 ? (weights[key] ?? 0) / survivingWeightTotal : 0;
      dimensions.push({
        key,
        label: ASSESSMENT_WEIGHT_LABELS[key],
        score,
        weight: Math.round(weightedShare * weightShare * 100),
      });
    }
  }
  return { dimensions, dimensionScores };
}

/**
 * Computes one Attempt's canonical result from its pinned Questions, Session
 * facts and dimension weights.
 *
 * - Every Question in the snapshot counts equally (1/N); a Question with no
 *   scored Session (unanswered, unscored, failed judge) counts 0 and sets the
 *   0-rule flags; a judged Question still `scoring` keeps the Attempt in
 *   `scoring` with no fabricated figure.
 * - An in-progress Attempt (`inProgress`) is reported as `in_progress` with no
 *   score, zero flags or dimensions: an unattempted Question is not yet a zero.
 * - Display dimensions and the comparison cohort's dimension scores come from
 *   the same computation, so the 0-rule and weights cannot diverge.
 */
export function computeAttemptResult(
  questions: readonly AssessmentQuestionSummary[],
  facts: readonly AssessmentAttemptSessionFact[],
  weights: DimensionWeights | null = null,
  options: { inProgress?: boolean } = {},
): AssessmentAttemptResultModel {
  const inProgress = options.inProgress === true;
  const composition = compositionFor(questions);
  const answerKeyQuestionCount = questions.filter((question) => isAnswerKeyQuestionType(question.type)).length;
  const makeup = makeupFor(composition, answerKeyQuestionCount);
  let pending = false;
  let sum = 0;
  let done = 0;
  let scoredCount = 0;
  let unscoredZeroQuestionCount = 0;
  const countedAsZeroQuestionIds: number[] = [];
  const unansweredQuestionIds: number[] = [];
  const questionResults: AssessmentAttemptQuestionResult[] = [];

  for (const question of questions) {
    const fact = selectAttemptSession(facts, question.questionId);
    let value: number | null = null;
    let countedAsZero = false;

    if (fact === null || !isAttemptSessionDone(fact)) {
      unansweredQuestionIds.push(question.questionId);
      if (!inProgress) {
        countedAsZeroQuestionIds.push(question.questionId);
        unscoredZeroQuestionCount += 1;
        value = 0;
        countedAsZero = true;
      }
    } else {
      done += 1;
      if (isPendingJudge(fact)) {
        pending = true;
        value = null;
      } else if (isScoredOutcome(fact)) {
        value = fact.outcome.weightedTotal;
        sum += value;
        scoredCount += 1;
        if (!inProgress && value === 0) {
          countedAsZeroQuestionIds.push(question.questionId);
          countedAsZero = true;
        }
      } else if (!inProgress) {
        // No scored Session — `unscored`, `failed`, or no outcome row at all — counts 0.
        value = 0;
        countedAsZero = true;
        countedAsZeroQuestionIds.push(question.questionId);
        unscoredZeroQuestionCount += 1;
      }
    }

    questionResults.push({
      questionId: question.questionId,
      questionKey: question.key,
      title: question.title,
      type: question.type,
      sortOrder: question.sortOrder,
      session: fact,
      countedAsZero,
      value,
    });
  }

  const resultState: AssessmentAttemptResultModel["resultState"] = inProgress
    ? "in_progress"
    : pending
      ? "scoring"
      : "completed";
  const score =
    resultState === "completed"
      ? questions.length === 0
        ? 0
        : roundOneDecimal(sum / questions.length)
      : null;
  const completedDimensions =
    resultState === "completed"
      ? computeDimensions({
          questions,
          facts,
          makeup,
          weights: weights ?? DEFAULT_ASSESSMENT_WEIGHTS,
        })
      : {
          dimensions: [],
          dimensionScores: {
            multipleChoice: null,
            ordering: null,
            output: null,
            prompt: null,
            token_efficiency: null,
          },
        };

  return {
    resultState,
    score,
    zeroFlag: countedAsZeroQuestionIds.length > 0,
    zeroQuestionCount: countedAsZeroQuestionIds.length,
    unscoredZeroQuestionCount,
    countedAsZeroQuestionIds,
    unansweredQuestionIds,
    questionsDone: done,
    questionsScored: scoredCount,
    makeup,
    composition,
    questions: questionResults,
    dimensions: completedDimensions.dimensions,
    dimensionScores: completedDimensions.dimensionScores,
  };
}

/** One submitted Attempt's outcome for the Final Score aggregation. */
export interface AttemptOutcomeForAggregate {
  attempt: AssessmentAttemptRecord;
  resultState: AssessmentAttemptResultModel["resultState"];
  score: number | null;
}

/**
 * Final Score across the employee's finished Attempts under the policy. The
 * aggregation is read from the latest finished Attempt's pinned policy (falling
 * back to the current published policy before any Attempt finishes); an Attempt
 * still `scoring` is counted but never enters the score computation.
 */
export function aggregateFinalScore(
  outcomes: readonly AttemptOutcomeForAggregate[],
  fallbackAggregation: AttemptAggregation,
): { finalScore: number | null; context: AssessmentFinalScoreContext } {
  const submitted = outcomes
    .filter((entry) => entry.attempt.status === "submitted")
    .sort((left, right) => left.attempt.attemptNumber - right.attempt.attemptNumber);
  const aggregation =
    submitted[submitted.length - 1]?.attempt.attemptPolicy.attemptAggregation ?? fallbackAggregation;
  const facts: AttemptScoreFact[] = submitted.map((entry) => ({
    id: entry.attempt.id,
    status: entry.resultState === "scoring" ? "scoring" : "scored",
    weightedTotal: entry.resultState === "completed" ? entry.score : null,
    attemptAggregation: entry.attempt.attemptPolicy.attemptAggregation,
    createdAt: entry.attempt.createdAt,
  }));
  const resolved = resolveFinalScore(facts, aggregation);
  const source =
    resolved.basedOnAttemptId === null
      ? null
      : submitted.find((entry) => entry.attempt.id === resolved.basedOnAttemptId)?.attempt ?? null;
  return {
    finalScore: resolved.finalScore,
    context: {
      aggregation,
      attemptsUsed: submitted.length,
      scoredAttempts: resolved.scoredAttemptCount,
      sourceAttemptId: resolved.basedOnAttemptId,
      sourceAttemptNumber: source?.attemptNumber ?? null,
    },
  };
}
