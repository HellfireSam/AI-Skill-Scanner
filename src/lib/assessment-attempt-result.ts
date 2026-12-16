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
  QuestionType,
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

/**
 * True when every Question in the pinned version is Multiple choice: an MCQ-only
 * Attempt runs as a quiz (free Question navigation, answers saved as you go and
 * one Submit assessment). Mixed and weighted Attempts keep the ordered journey.
 */
export function isMcqOnlyQuiz(questions: readonly { type: QuestionType }[]): boolean {
  return questions.length > 0 && questions.every((question) => question.type === "multiple_choice");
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
    singlePrompt: questions.filter((question) => question.type === "open_ended").length,
    conversation: questions.filter((question) => question.type === "conversation").length,
  };
}

function makeupFor(composition: AssessmentAttemptResultComposition): AssessmentAttemptMakeup {
  const weighted = composition.singlePrompt + composition.conversation;
  if (composition.multipleChoice > 0 && weighted > 0) return "mixed";
  return composition.multipleChoice > 0 ? "mcq" : "weighted";
}

/** One dimension's per-Question value under the 0-rule. */
function dimensionValue(
  fact: AssessmentAttemptSessionFact | null,
  key: AssessmentAttemptResultDimension["key"],
): number {
  if (fact === null || !isAttemptSessionDone(fact) || isPendingJudge(fact)) return 0;
  const outcome = fact.outcome;
  if (outcome === null || outcome.status !== "scored") return 0;
  const score =
    key === "multiple_choice"
      ? outcome.weightedTotal
      : key === "output"
        ? outcome.outputScore
        : key === "prompt"
          ? outcome.promptScore
          : outcome.tokenScore;
  return typeof score === "number" && Number.isFinite(score) ? score : 0;
}

function computeDimensions(args: {
  questions: readonly AssessmentQuestionSummary[];
  facts: readonly AssessmentAttemptSessionFact[];
  makeup: AssessmentAttemptMakeup;
  weights: DimensionWeights;
}): { dimensions: AssessmentAttemptResultDimension[]; dimensionScores: AssessmentCohortDimensionScores } {
  const { questions, facts, makeup, weights } = args;
  const total = questions.length;
  const mcqQuestions = questions.filter((question) => question.type === "multiple_choice");
  const weightedQuestions = questions.filter((question) => question.type !== "multiple_choice");

  const mcqValues = mcqQuestions.map((question) =>
    dimensionValue(selectAttemptSession(facts, question.questionId), "multiple_choice"),
  );
  const weightedValues = (key: "output" | "prompt" | "token_efficiency"): number[] =>
    weightedQuestions.map((question) => dimensionValue(selectAttemptSession(facts, question.questionId), key));
  const mcqScore = mcqQuestions.length === 0 ? null : roundOneDecimal(mean(mcqValues));
  const weightedScores = {
    output: weightedQuestions.length === 0 ? null : roundOneDecimal(mean(weightedValues("output"))),
    prompt: weightedQuestions.length === 0 ? null : roundOneDecimal(mean(weightedValues("prompt"))),
    token_efficiency:
      weightedQuestions.length === 0 ? null : roundOneDecimal(mean(weightedValues("token_efficiency"))),
  };
  const dimensionScores: AssessmentCohortDimensionScores = {
    multipleChoice: mcqScore,
    output: weightedScores.output,
    prompt: weightedScores.prompt,
    token_efficiency: weightedScores.token_efficiency,
  };

  // MCQ-only Assessments show no dimension rows; mixed and weighted ones show
  // the answer-key row (when present) and the three weighted rows with their
  // whole-percent share of the result.
  const dimensions: AssessmentAttemptResultDimension[] = [];
  if (makeup !== "mcq" && total > 0) {
    if (mcqScore !== null) {
      dimensions.push({
        key: "multiple_choice",
        label: "Multiple choice",
        score: mcqScore,
        weight: Math.round((mcqQuestions.length / total) * 100),
      });
    }
    const weightedShare = weightedQuestions.length / total;
    for (const key of ["output", "prompt", "token_efficiency"] as const) {
      const score = weightedScores[key];
      if (score === null) continue;
      dimensions.push({
        key,
        label: ASSESSMENT_WEIGHT_LABELS[key],
        score,
        weight: Math.round(weightedShare * (weights[key] ?? 0)),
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
  const makeup = makeupFor(composition);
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
