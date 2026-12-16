/**
 * Employee Assessment report computation (#344; settled decisions 7–15, 21–22,
 * spec §4–§5 and the T-20261214-002 worked examples).
 *
 * Pure unit coverage, no database/browser: the report derives from the canonical
 * `AssessmentAttemptResultInput` read-model shape. It reproduces the T-002
 * worked examples from the same arithmetic as the ticket notes:
 *
 * - mixed 74.4 (MCQ 66.7 · SP 81.4 · Conversation 75.0);
 * - mixed with one Question counted 0 → 49.4;
 * - MCQ-only → 66.7 (no dimensions, no learner label);
 * - weighted-only → 78.2 (Deliverable 76.8 · Prompting 77.5 · Token 88.2);
 * - weighted-only with one counted 0 → 40.7.
 *
 * And covers the settled behaviours: pending judge → `scoring`, in-progress →
 * `incomplete`, comparison thresholds (average ≥3, percentile ≥20, honest
 * fallback, self excluded, strict-lower percentile), learner label only with a
 * weighted Question, the six-behaviour rollup + courses ≤3 with Course Library
 * anchors, the 0-rule wording, the context line with Final Score + source
 * Attempt, and the report actions (no Retake).
 *
 * Run with: npm run test:employee-assessment-report
 */

import {
  BEHAVIOUR_STRENGTH_THRESHOLD,
  COMPARISON_AVERAGE_MIN_ATTEMPTS,
  COMPARISON_PERCENTILE_MIN_ATTEMPTS,
  AGGREGATION_ATTEMPT_FLAGS,
  AGGREGATION_CONTEXT_LABELS,
  computeEmployeeAssessmentReport,
  learnerLabelForScore,
  parseAttemptParameter,
  percentileRank,
  type AssessmentReportModel,
} from "../src/lib/employee-assessment-report";
import { computeAttemptResult } from "../src/lib/assessment-attempt-result";
import { COURSE_CATALOGUE, courseLibraryHref } from "../src/lib/course-catalogue";
import type {
  AssessmentAttemptResultInput,
  AssessmentAttemptSessionFact,
  AssessmentCohortScore,
  AssessmentFinalScoreContext,
  AssessmentQuestionSummary,
  AssessmentVersionSnapshot,
  AttemptAggregation,
  AttemptPolicy,
  DimensionWeights,
  QuestionType,
} from "../src/lib/types";
import { assert, close, equal, suite } from "../tests/harness/index";

const ASSESSMENT_ID = 7;
const EMPLOYEE_ID = 5;
const BASE = "2026-12-14T10:00:00.000Z";
const WEIGHTS_45_45_10: DimensionWeights = { output: 45, prompt: 45, token_efficiency: 10 };
const DEFAULT_ATTEMPT_POLICY: AttemptPolicy = {
  maxAttempts: 1,
  unlimitedAttempts: false,
  attemptAggregation: "highest",
};

interface QuestionSeed {
  id: number;
  key: string;
  title: string;
  type: QuestionType;
  outcomeStatus?: "scored" | "scoring" | "failed" | "unscored" | null;
  weightedTotal?: number | null;
  outputScore?: number | null;
  promptScore?: number | null;
  tokenScore?: number | null;
  resultJson?: string | null;
  sessionStatus?: AssessmentAttemptSessionFact["status"];
  judgeStatus?: AssessmentAttemptSessionFact["judgeStatus"];
}

function summaryOf(seed: QuestionSeed, sortOrder: number): AssessmentQuestionSummary {
  return {
    questionId: seed.id,
    key: seed.key,
    title: seed.title,
    type: seed.type,
    sortOrder,
    functionSlug: "business",
    functionName: "Business",
  };
}

function factOf(seed: QuestionSeed, index: number): AssessmentAttemptSessionFact | null {
  if (seed.outcomeStatus === null) return null;
  const outcomeStatus = seed.outcomeStatus ?? "scored";
  return {
    sessionId: 1000 + index,
    questionId: seed.id,
    status: seed.sessionStatus ?? "finished",
    startedAt: BASE,
    endedAt: BASE,
    judgeStatus: seed.judgeStatus ?? (outcomeStatus === "scoring" ? "pending" : outcomeStatus === "failed" ? "failed" : "completed"),
    judgeError: outcomeStatus === "failed" ? "judge failed" : null,
    outcome:
      outcomeStatus === null
        ? null
        : {
            id: 2000 + index,
            status: outcomeStatus,
            weightedTotal: seed.weightedTotal ?? null,
            outputScore: seed.outputScore ?? null,
            promptScore: seed.promptScore ?? null,
            tokenScore: seed.tokenScore ?? null,
            resultJson: seed.resultJson ?? null,
            scoredAt: outcomeStatus === "scored" ? BASE : null,
            error: outcomeStatus === "failed" ? "judge failed" : null,
          },
  };
}

const SP_RESULT_JSON = JSON.stringify({
  fieldResults: [
    { key: "unsupported_claims", label: "Unsupported claims", dimension: "output", score: 100 },
    { key: "evidence_gaps", label: "Missing evidence quotes", dimension: "output", score: 100 },
  ],
  promptFieldResults: [
    { key: "prompt_role", label: "Role", dimension: "prompt", score: 100 },
    { key: "prompt_task", label: "Task", dimension: "prompt", score: 100 },
    { key: "prompt_context", label: "Context", dimension: "prompt", score: 100 },
    { key: "prompt_output_format", label: "Output Format", dimension: "prompt", score: 100 },
  ],
  dimensions: [
    { dimension: "token_efficiency", label: "Token Efficiency", score: 83.3, weight: 10, applicable: true, basis: "" },
  ],
});

const CONV_RESULT_JSON = JSON.stringify({
  fieldResults: [
    { key: "del_delivers_response", label: "Delivers the requested response", dimension: "output", score: 0 },
  ],
  promptFieldResults: [
    { key: "conv_prompt_clarity", label: "Prompt Clarity", dimension: "prompt", score: 100 },
    { key: "conv_context_sufficiency", label: "Context Sufficiency", dimension: "prompt", score: 100 },
    { key: "conv_instruction_structure", label: "Instruction Structure", dimension: "prompt", score: 100 },
    { key: "conv_output_validation", label: "AI Output Validation", dimension: "prompt", score: 100 },
    { key: "conv_audience_defined", label: "Audience Defined", dimension: "prompt", score: 0 },
  ],
  dimensions: [
    { dimension: "token_efficiency", label: "Token Efficiency", score: 93.0, weight: 10, applicable: true, basis: "" },
  ],
});

function mcqSeed(overrides: Partial<QuestionSeed> = {}): QuestionSeed {
  return {
    id: 1,
    key: "mcq",
    title: "Answer-key question",
    type: "multiple_choice",
    outcomeStatus: "scored",
    weightedTotal: 66.7,
    outputScore: 66.7,
    ...overrides,
  };
}

function singlePromptSeed(overrides: Partial<QuestionSeed> = {}): QuestionSeed {
  return {
    id: 2,
    key: "single",
    title: "Prompt question",
    type: "open_ended",
    outcomeStatus: "scored",
    weightedTotal: 81.4,
    outputScore: 87.5,
    promptScore: 74.9,
    tokenScore: 83.3,
    resultJson: SP_RESULT_JSON,
    ...overrides,
  };
}

function conversationSeed(overrides: Partial<QuestionSeed> = {}): QuestionSeed {
  return {
    id: 3,
    key: "conversation",
    title: "Conversation question",
    type: "conversation",
    outcomeStatus: "scored",
    weightedTotal: 75.0,
    outputScore: 66.0,
    promptScore: 80.0,
    tokenScore: 93.0,
    resultJson: CONV_RESULT_JSON,
    ...overrides,
  };
}

function failedConversationSeed(overrides: Partial<QuestionSeed> = {}): QuestionSeed {
  return {
    id: 3,
    key: "conversation",
    title: "Conversation question",
    type: "conversation",
    outcomeStatus: "failed",
    weightedTotal: null,
    outputScore: null,
    promptScore: null,
    tokenScore: null,
    resultJson: null,
    judgeStatus: "failed",
    ...overrides,
  };
}

interface BuildInputOptions {
  seeds: QuestionSeed[];
  resultState: "completed" | "scoring" | "in_progress";
  finalScore?: number | null;
  finalScoreContext?: Partial<AssessmentFinalScoreContext>;
  attemptNumber?: number;
  maxAttempts?: number;
  unlimitedAttempts?: boolean;
  aggregation?: AttemptAggregation;
  cohort?: AssessmentCohortScore[];
  weights?: DimensionWeights | null;
  completedAt?: string | null;
  employeeId?: number;
  attemptPolicy?: AttemptPolicy;
  attemptScores?: AssessmentAttemptResultInput["attemptScores"];
  finalScoreReportHref?: string | null;
  viewAttemptsHref?: string;
}

function buildInput(options: BuildInputOptions): AssessmentAttemptResultInput {
  const attemptNumber = options.attemptNumber ?? 1;
  const attemptPolicy: AttemptPolicy =
    options.attemptPolicy ?? {
      ...DEFAULT_ATTEMPT_POLICY,
      maxAttempts: options.maxAttempts ?? 1,
      unlimitedAttempts: options.unlimitedAttempts ?? false,
      attemptAggregation: options.aggregation ?? "highest",
    };
  const submitted = options.resultState !== "in_progress";
  const summaries = options.seeds.map(summaryOf);
  const facts = factsForSeeds(options.seeds);
  const hasWeighted = options.seeds.some((seed) => seed.type !== "multiple_choice");
  const weights = options.weights !== undefined ? options.weights : hasWeighted ? WEIGHTS_45_45_10 : null;
  const snapshot: AssessmentVersionSnapshot = {
    name: "Prompt foundations",
    description: "Worked-example Assessment.",
    weights,
    attemptPolicy,
    timeLimitSeconds: 1800,
    dueDate: null,
    resultRule: "equal-question@1",
    reportGranularity: {
      score: "dimension",
      assessor: "rationale",
      tips: "none",
      courses: "overall",
      peer_performance: "overall",
    },
    questions: summaries,
    functions: [],
    examinees: [],
    publishedAt: BASE,
  };
  const result = computeAttemptResult(summaries, facts, weights, { inProgress: !submitted });
  const aggregation = options.aggregation ?? "highest";
  const finalScore =
    options.finalScore !== undefined
      ? options.finalScore
      : result.resultState === "completed"
        ? result.score
        : null;
  const context: AssessmentFinalScoreContext = {
    aggregation,
    attemptsUsed: submitted ? 1 : 0,
    scoredAttempts: finalScore !== null ? 1 : 0,
    sourceAttemptId: finalScore !== null ? 100 : null,
    sourceAttemptNumber: finalScore !== null ? attemptNumber : null,
    ...options.finalScoreContext,
  };
  return {
    assessmentId: ASSESSMENT_ID,
    assessmentName: snapshot.name,
    description: snapshot.description,
    attempt: {
      id: 100,
      organizationId: 1,
      assessmentId: ASSESSMENT_ID,
      assessmentVersionId: 1,
      employeeId: options.employeeId ?? EMPLOYEE_ID,
      attemptNumber,
      status: submitted ? "submitted" : "in_progress",
      startedAt: BASE,
      deadlineAt: "2026-12-14T10:30:00.000Z",
      submittedAt: submitted ? (options.completedAt ?? BASE) : null,
      submissionReason: submitted ? "employee" : null,
      attemptPolicy,
      createdAt: BASE,
    },
    version: { id: 1, version: 1, snapshot },
    result,
    sessions: facts,
    completedAt: submitted ? (options.completedAt ?? BASE) : null,
    finalScore,
    finalScoreContext: context,
    finalScoreReportHref: options.finalScoreReportHref ?? null,
    cohort: options.cohort ?? [],
    attemptScores: options.attemptScores ?? (submitted
      ? [
          {
            attemptNumber,
            attemptId: 100,
            score: result.resultState === "completed" ? result.score : null,
            resultState: result.resultState === "scoring" ? "scoring" : "completed",
          },
        ]
      : []),
    reportHref: `/employee/assessments/${ASSESSMENT_ID}/result?attempt=${attemptNumber}`,
    viewAttemptsHref:
      options.viewAttemptsHref ?? `/employee/assessments?expanded=${ASSESSMENT_ID}#assessment-${ASSESSMENT_ID}`,
    courseLibraryHref: "/employee/course-library",
  };
}

function dimensionScore(model: AssessmentReportModel, key: string): number | undefined {
  return model.dimensions.find((dimension) => dimension.key === key)?.score;
}

function dimensionWeight(model: AssessmentReportModel, key: string): number | undefined {
  return model.dimensions.find((dimension) => dimension.key === key)?.weight;
}

function factsForSeeds(seeds: QuestionSeed[]): AssessmentAttemptSessionFact[] {
  return seeds
    .map((seed, index) => factOf(seed, index))
    .filter((fact): fact is AssessmentAttemptSessionFact => fact !== null);
}

suite("employee-assessment-report", async () => {
  console.log("canonical Attempt result module: composition, weights, 0-rule and cohort parity");
  {
    const mixedSeeds = [mcqSeed(), singlePromptSeed(), conversationSeed()];
    const mixed = computeAttemptResult(
      mixedSeeds.map(summaryOf),
      factsForSeeds(mixedSeeds),
      WEIGHTS_45_45_10,
    );
    equal(mixed.resultState, "completed", "the mixed Attempt is completed");
    equal(mixed.score, 74.4, "the module computes the equal-question@1 score once (74.4)");
    equal(mixed.makeup, "mixed", "the module owns the Multiple choice/weighted split");
    equal(mixed.composition.multipleChoice, 1, "composition counts the Multiple choice Question");
    equal(mixed.composition.singlePrompt, 1, "composition counts the Single prompt Question");
    equal(mixed.composition.conversation, 1, "composition counts the Conversation Question");
    equal(
      mixed.questions.map((question) => question.value).join(","),
      "66.7,81.4,75",
      "each Question's contribution comes from the result model",
    );
    equal(mixed.questions.every((question) => question.countedAsZero === false), true, "no Question is counted as zero");
    equal(mixed.zeroFlag, false, "no counted-as-zero Question leaves the zero flag clear");
    equal(mixed.zeroQuestionCount, 0, "no Question counted as zero");
    equal(
      mixed.dimensions.map((dimension) => `${dimension.key}:${dimension.score}:${dimension.weight}`).join("|"),
      "multiple_choice:66.7:33|output:76.8:30|prompt:77.5:30|token_efficiency:88.2:7",
      "the module owns every dimension score and weight",
    );
    equal(mixed.dimensionScores.multipleChoice, 66.7, "the cohort Multiple choice score uses the same computation");
    equal(mixed.dimensionScores.output, 76.8, "the cohort Deliverable score uses the same computation");
    equal(mixed.dimensionScores.prompt, 77.5, "the cohort Prompting score uses the same computation");
    equal(mixed.dimensionScores.token_efficiency, 88.2, "the cohort Token Efficiency score uses the same computation");

    const weighted = computeAttemptResult(
      [summaryOf(singlePromptSeed(), 0), summaryOf(conversationSeed(), 1)],
      factsForSeeds([singlePromptSeed(), conversationSeed()]),
      WEIGHTS_45_45_10,
    );
    equal(weighted.makeup, "weighted", "weighted-only make-up");
    equal(weighted.score, 78.2, "the module derives the weighted-only score from the equal-weight Question values");
    equal(weighted.dimensionScores.multipleChoice, null, "weighted-only has no Multiple choice dimension score");
    equal(
      weighted.dimensions.map((dimension) => `${dimension.key}:${dimension.score}:${dimension.weight}`).join("|"),
      "output:76.8:45|prompt:77.5:45|token_efficiency:88.2:10",
      "weighted-only dimensions carry the published weights",
    );

    const mcq = computeAttemptResult(
      [summaryOf(mcqSeed(), 0)],
      factsForSeeds([mcqSeed()]),
      null,
    );
    equal(mcq.makeup, "mcq", "Multiple choice-only make-up");
    equal(mcq.dimensions.length, 0, "an MCQ-only Attempt has no display dimension rows");
    equal(mcq.dimensionScores.multipleChoice, 66.7, "MCQ-only still exposes the cohort Multiple choice score");
    equal(mcq.dimensionScores.output, null, "MCQ-only has no Deliverable cohort score");

    const zeroSeeds = [mcqSeed(), singlePromptSeed(), failedConversationSeed()];
    const zero = computeAttemptResult(
      zeroSeeds.map(summaryOf),
      factsForSeeds(zeroSeeds),
      WEIGHTS_45_45_10,
    );
    equal(zero.score, 49.4, "the failed Question counts 0 in the score (49.4)");
    equal(zero.zeroFlag, true, "the 0-rule sets the zero flag");
    equal(zero.zeroQuestionCount, 1, "one Question counted as zero");
    equal(zero.unscoredZeroQuestionCount, 1, "the failed Question is the unscored zero");
    equal(zero.countedAsZeroQuestionIds.join(","), "3", "the failed Question is named as counted zero");
    equal(zero.questions[2]?.countedAsZero, true, "the per-question model marks the failed Question counted-as-zero");
    equal(zero.questions[2]?.value, 0, "the failed Question contributes 0");
    equal(zero.dimensionScores.output, 43.8, "the 0-rule flows into the Deliverable cohort score");
    equal(zero.dimensionScores.prompt, 37.5, "the 0-rule flows into the Prompting cohort score");
    equal(zero.dimensionScores.token_efficiency, 41.7, "the 0-rule flows into the Token Efficiency cohort score");
    equal(
      zero.dimensions.map((dimension) => `${dimension.key}:${dimension.score}`).join("|"),
      "multiple_choice:66.7|output:43.8|prompt:37.5|token_efficiency:41.7",
      "the viewed Attempt's dimensions use the same 0-rule",
    );

    const scoredZeroSeeds = [mcqSeed({ weightedTotal: 0, outputScore: 0 })];
    const scoredZero = computeAttemptResult(
      scoredZeroSeeds.map(summaryOf),
      factsForSeeds(scoredZeroSeeds),
      null,
    );
    equal(scoredZero.zeroFlag, true, "a genuinely scored zero still sets the zero flag");
    equal(scoredZero.zeroQuestionCount, 1, "the scored zero is counted as zero");
    equal(scoredZero.unscoredZeroQuestionCount, 0, "a scored zero is not an unscored zero");

    // Cohort parity: the viewed Attempt's dimensions and each peer's cohort
    // dimensions come from this same module, so their 0-rule and weights cannot
    // diverge.
    const peerSeeds = [
      mcqSeed({ weightedTotal: 50 }),
      singlePromptSeed({ weightedTotal: 60, outputScore: 60, promptScore: 60, tokenScore: 60 }),
      conversationSeed({ weightedTotal: 80, outputScore: 80, promptScore: 80, tokenScore: 80 }),
    ];
    const peerResult = computeAttemptResult(
      peerSeeds.map(summaryOf),
      factsForSeeds(peerSeeds),
      WEIGHTS_45_45_10,
    );
    equal(peerResult.score, 63.3, "the peer Attempt score comes from the same module");
    const cohort: AssessmentCohortScore[] = [peerResult, peerResult, peerResult].map((result, index) => ({
      attemptId: 900 + index,
      employeeId: 90 + index,
      attemptNumber: 1,
      score: result.score as number,
      dimensionScores: result.dimensionScores,
    }));
    const parity = computeEmployeeAssessmentReport(
      buildInput({
        seeds: mixedSeeds,
        resultState: "completed",
        maxAttempts: 3,
        cohort,
      }),
    );
    equal(dimensionScore(parity, "multiple_choice"), mixed.dimensionScores.multipleChoice ?? undefined, "viewed Multiple choice matches its canonical result");
    equal(dimensionScore(parity, "output"), mixed.dimensionScores.output ?? undefined, "viewed Deliverable matches its canonical result");
    equal(dimensionScore(parity, "prompt"), mixed.dimensionScores.prompt ?? undefined, "viewed Prompting matches its canonical result");
    equal(dimensionScore(parity, "token_efficiency"), mixed.dimensionScores.token_efficiency ?? undefined, "viewed Token Efficiency matches its canonical result");
    equal(
      parity.dimensions.map((dimension) => dimension.peerAverage).join(","),
      "50,70,70,70",
      "every cohort peer average comes from the peers' canonical dimension scores",
    );

    // The report renders the canonical result; it never re-derives the score,
    // zero counts or dimension arithmetic from the raw Question outcomes.
    const canonicalInput = buildInput({
      seeds: mixedSeeds,
      resultState: "completed",
      maxAttempts: 3,
    });
    const tamperedResult = {
      ...canonicalInput.result,
      score: 61.1,
      zeroFlag: true,
      zeroQuestionCount: 2,
      unscoredZeroQuestionCount: 2,
      dimensions: canonicalInput.result.dimensions.map((dimension) =>
        dimension.key === "output" ? { ...dimension, score: 11.1, weight: 99 } : dimension,
      ),
    };
    const tampered = computeEmployeeAssessmentReport({ ...canonicalInput, result: tamperedResult });
    equal(tampered.attemptScore, 61.1, "the report renders the canonical score without re-deriving it");
    equal(dimensionScore(tampered, "output"), 11.1, "the report renders the canonical dimension score");
    equal(dimensionWeight(tampered, "output"), 99, "the report renders the canonical dimension weight");
    equal(tampered.zeroQuestionCount, 2, "the report renders the canonical zero-question count");
    equal(tampered.zeroFlag, true, "the report renders the canonical zero flag");
    assert(
      tampered.notes.zero !== null && tampered.notes.zero.includes("2 Questions that counted as 0"),
      "the zero note uses the canonical unscored-zero count",
    );
  }

  console.log("T-002 worked examples: arithmetic");
  {
    // Mixed: MCQ 66.7 + Single prompt 81.4 + Conversation 75.0 → 74.4.
    const mixed = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [mcqSeed(), singlePromptSeed(), conversationSeed()],
        resultState: "completed",
        maxAttempts: 2,
      }),
    );
    equal(mixed.attemptScore, 74.4, "mixed overall reproduces 74.4");
    equal(mixed.state, "completed", "mixed is completed");
    equal(mixed.makeup, "mixed", "mixed make-up");
    equal((mixed.dimensions).map((d) => d.key), ["multiple_choice", "output", "prompt", "token_efficiency"], "mixed shows the answer key and the three weighted dimensions");
    equal(dimensionScore(mixed, "multiple_choice"), 66.7, "Multiple choice dimension is the answer-key share (66.7)");
    equal(dimensionScore(mixed, "output"), 76.8, "Deliverable is the equal-weight mean of weighted Questions (76.8)");
    equal(dimensionScore(mixed, "prompt"), 77.5, "Prompting is the equal-weight mean of weighted Questions (77.5)");
    equal(dimensionScore(mixed, "token_efficiency"), 88.2, "Token Efficiency is the equal-weight mean of weighted Questions (88.2)");
    equal(dimensionWeight(mixed, "multiple_choice"), 33, "Multiple choice carries 33% of the mixed result");
    equal(dimensionWeight(mixed, "output"), 30, "Deliverable carries 30% of the mixed result");
    equal(dimensionWeight(mixed, "prompt"), 30, "Prompting carries 30% of the mixed result");
    equal(dimensionWeight(mixed, "token_efficiency"), 7, "Token Efficiency carries 7% of the mixed result");
    equal(mixed.weightingLine, "Multiple choice 33% · Deliverable 30% · Prompting 30% · Token Efficiency 7%", "mixed weighting line");
    equal(mixed.learnerLabel?.name, "Practicing", "74.4 is Practicing");
    equal(mixed.learnerLabel?.level, "3 of 4", "Practicing is level 3 of 4");
    close(mixed.learnerLabel?.pointsToNext, 10.6, "10.6 points to reach Fluent", 0.05);
    equal(mixed.learnerLabel?.nextLabel, "Fluent", "next band is Fluent");
    equal(mixed.learnerLabel?.nextLabelText, "to reach Fluent", "next-label wording names Fluent");
    assert(
      !("conversation" in mixed.notes),
      "the uncalibrated-Conversation caveat is removed from the report notes",
    );

    // Weighted-only: Single prompt 81.4 + Conversation 75.0 → 78.2.
    const weighted = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [singlePromptSeed(), conversationSeed()],
        resultState: "completed",
        maxAttempts: 3,
      }),
    );
    equal(weighted.attemptScore, 78.2, "weighted-only overall reproduces 78.2");
    equal(weighted.dimensions.length, 3, "weighted-only shows the three weighted dimensions and no answer-key row");
    equal(dimensionScore(weighted, "output"), 76.8, "weighted-only Deliverable 76.8");
    equal(dimensionScore(weighted, "prompt"), 77.5, "weighted-only Prompting 77.5");
    equal(dimensionScore(weighted, "token_efficiency"), 88.2, "weighted-only Token Efficiency 88.2");
    equal(dimensionWeight(weighted, "output"), 45, "weighted-only Deliverable weight 45%");
    equal(dimensionWeight(weighted, "prompt"), 45, "weighted-only Prompting weight 45%");
    equal(dimensionWeight(weighted, "token_efficiency"), 10, "weighted-only Token Efficiency weight 10%");
    equal(weighted.weightingLine, "Deliverable 45% · Prompting 45% · Token Efficiency 10%", "weighted-only weighting line");
    equal(weighted.learnerLabel?.name, "Practicing", "78.2 is Practicing");
    equal(weighted.learnerLabel?.level, "3 of 4", "Practicing is level 3 of 4");
    close(weighted.learnerLabel?.pointsToNext, 6.8, "6.8 points to reach Fluent", 0.05);
    equal(weighted.learnerLabel?.nextLabel, "Fluent", "next band is Fluent");
    equal(weighted.makeup, "weighted", "weighted-only make-up");
  }

  console.log("T-002 worked examples: the 0-rule");
  {
    // Mixed zero: MCQ 66.7 + Single prompt 81.4 + failed Conversation 0 → 49.4.
    const zero = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [mcqSeed(), singlePromptSeed(), failedConversationSeed()],
        resultState: "completed",
      }),
    );
    equal(zero.attemptScore, 49.4, "mixed zero reproduces 49.4");
    equal(zero.zeroFlag, true, "the zero flag is set");
    equal(zero.zeroQuestionCount, 1, "one Question counted as 0");
    equal(dimensionScore(zero, "output"), 43.8, "zero Deliverable mean includes the failed Question at 0 (43.8)");
    equal(dimensionScore(zero, "prompt"), 37.5, "zero Prompting mean includes the failed Question at 0 (37.5)");
    equal(dimensionScore(zero, "token_efficiency"), 41.7, "zero Token Efficiency mean includes the failed Question at 0 (41.7)");
    equal(zero.learnerLabel?.name, "Emerging", "49.4 is Emerging");
    assert(zero.notes.zero !== null && zero.notes.zero.includes("1 Question that counted as 0"), "aggregate counted-as-zero note");
    assert(!zero.notes.zero!.includes("Conversation question") && !zero.notes.zero!.includes("Prompt question"), "no per-Question explanation in the report");
    equal(zero.notes.feedback, "Feedback is based on the 2 Questions that were scored.", "feedback note names the scored Question count");
    assert(!zero.strengths.some((point) => point.behaviour === "Audience and purpose"), "a failed Session contributes no invented behaviour gap");
    // Courses never leak a question title/material.
    for (const course of zero.courses) {
      assert(course.href.startsWith("/employee/course-library#"), "course link targets the Course Library anchor");
    }

    // Weighted-only zero: Single prompt 81.4 + failed Conversation 0 → 40.7.
    const weightedZero = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [singlePromptSeed(), failedConversationSeed()],
        resultState: "completed",
      }),
    );
    equal(weightedZero.attemptScore, 40.7, "weighted-only zero reproduces 40.7");
    equal(weightedZero.learnerLabel?.name, "Emerging", "40.7 is Emerging");
    equal(weightedZero.notes.feedback, "Feedback is based on the Question that was scored.", "singular feedback note");

    // A genuinely scored 0 (all answer-key options wrong) is not described as unscorable.
    const scoredZero = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [mcqSeed({ weightedTotal: 0, outputScore: 0 })],
        resultState: "completed",
      }),
    );
    equal(scoredZero.zeroFlag, true, "a scored zero sets the zero flag");
    equal(scoredZero.notes.zero, null, "a scored zero is not described as 'could not be scored'");
  }

  console.log("MCQ-only: score, no dimensions, no label, no invented feedback");
  {
    const mcq = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [mcqSeed()],
        resultState: "completed",
        weights: null,
      }),
    );
    equal(mcq.attemptScore, 66.7, "MCQ-only reproduces 66.7");
    equal(mcq.makeup, "mcq", "MCQ-only make-up");
    equal(mcq.dimensions.length, 0, "MCQ-only has no dimension rows");
    equal(mcq.weightingLine, null, "MCQ-only has no weighting line");
    equal(mcq.learnerLabel, null, "MCQ-only gets no learner label");
    equal(mcq.labelAvailable, false, "the learner label is not available without a weighted Question");
    assert(mcq.notes.labelUnavailable !== null, "the honest no-label explanation is present");
    equal(
      mcq.notes.breakdownUnavailable,
      "The score is the answer-key share across all Questions. There are no weighted dimension rows for this Assessment, so no dimension breakdown is shown.",
      "the MCQ-only breakdown note is present",
    );
    equal(mcq.strengths.length, 0, "MCQ-only invents no strengths");
    equal(mcq.gaps.length, 0, "MCQ-only invents no gaps");
    assert(mcq.notes.feedbackEmpty !== null && mcq.notes.feedbackEmpty.includes("Multiple choice"), "the empty-feedback copy is honest about answer-key Questions");
    equal(mcq.courses.map((course) => course.slug), ["choosing-the-right-prompt"], "a below-full MCQ maps to the catalogue's MCQ course");
    equal(mcq.courses[0]?.href, courseLibraryHref("choosing-the-right-prompt"), "MCQ course links to its library anchor");
  }

  console.log("Learner label bands and only-when-weighted");
  {
    // Four T-005 bands: Foundational [0, 40), Emerging [40, 65), Practicing [65, 85), Fluent [85, 100].
    equal(learnerLabelForScore(0).name, "Foundational", "0 is Foundational");
    equal(learnerLabelForScore(39.9).name, "Foundational", "39.9 is Foundational");
    equal(learnerLabelForScore(40).name, "Emerging", "40 is Emerging");
    equal(learnerLabelForScore(64.9).name, "Emerging", "64.9 is Emerging");
    equal(learnerLabelForScore(65).name, "Practicing", "65 is Practicing");
    equal(learnerLabelForScore(84.9).name, "Practicing", "84.9 is Practicing");
    equal(learnerLabelForScore(85).name, "Fluent", "85 is Fluent");
    equal(learnerLabelForScore(100).name, "Fluent", "100 is Fluent");
    equal(learnerLabelForScore(0).range, "0–39.9", "Foundational range");
    equal(learnerLabelForScore(40).range, "40–64.9", "Emerging range");
    equal(learnerLabelForScore(65).range, "65–84.9", "Practicing range");
    equal(learnerLabelForScore(85).range, "85–100", "Fluent range");

    const weighted = computeEmployeeAssessmentReport(
      buildInput({ seeds: [singlePromptSeed(), conversationSeed()], resultState: "completed" }),
    );
    equal(weighted.labelAvailable, true, "a weighted version has a learner label");
    equal(weighted.learnerLabel?.name, "Practicing", "weighted label is computed from this Attempt");
    equal(weighted.learnerLabel?.level, "3 of 4", "Practicing is the third of four bands");
    equal(weighted.learnerLabel?.nextLabel, "Fluent", "Practicing's next band is Fluent");
    equal(weighted.learnerLabel?.pointsToNext, 6.8, "points to next band");

    const fluent = computeEmployeeAssessmentReport(
      buildInput({ seeds: [singlePromptSeed({ weightedTotal: 95 })], resultState: "completed" }),
    );
    equal(fluent.learnerLabel?.name, "Fluent", "95 is Fluent");
    equal(fluent.learnerLabel?.level, "4 of 4", "Fluent is the top band");
    equal(fluent.learnerLabel?.pointsToNext, null, "Fluent has no next band");
    equal(fluent.learnerLabel?.nextLabelText, null, "Fluent has no next-label text");
  }

  console.log("States: scoring (pending judge) and incomplete (in progress)");
  {
    const scoring = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          singlePromptSeed(),
          conversationSeed({
            outcomeStatus: "scoring",
            weightedTotal: null,
            outputScore: null,
            promptScore: null,
            tokenScore: null,
            resultJson: null,
            judgeStatus: "pending",
          }),
        ],
        resultState: "scoring",
      }),
    );
    equal(scoring.state, "scoring", "a pending judge yields scoring");
    equal(scoring.attemptScore, null, "scoring fabricates no figure");
    equal(scoring.dimensions.length, 0, "scoring has no dimension figures");
    equal(scoring.learnerLabel, null, "scoring has no learner label");
    equal(scoring.comparison, null, "scoring has no comparison");
    equal(scoring.questionsScored, 1, "scoring reports how many Questions are scored");
    assert(scoring.contextLine.includes("Final Score pending"), "scoring context line says Final Score pending");
    assert(scoring.identityLine.includes("result pending"), "scoring identity line says result pending");
    equal(scoring.actions.returnToAssessmentsHref, "/employee/assessments?tab=scoring", "scoring returns to the scoring tab");

    const incomplete = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          singlePromptSeed(),
          conversationSeed({ outcomeStatus: null }),
        ],
        resultState: "in_progress",
        finalScore: null,
      }),
    );
    equal(incomplete.state, "incomplete", "an in-progress Attempt yields incomplete");
    equal(incomplete.attemptScore, null, "incomplete fabricates no completed score");
    equal(incomplete.dimensions.length, 0, "incomplete fabricates no dimensions");
    equal(incomplete.learnerLabel, null, "incomplete has no learner label");
    equal(incomplete.questionsFinished, 1, "incomplete counts finished Questions");
    assert(incomplete.contextLine.includes("in progress"), "incomplete context line says in progress");
    assert(incomplete.contextLine.includes("Final Score not yet available"), "incomplete context line has no fabricated Final Score");
    equal(incomplete.actions.continueAssessmentHref, `/employee/assessments/${ASSESSMENT_ID}`, "Continue assessment returns to the Attempt entry route");
    equal(incomplete.actions.returnToAssessmentsHref, "/employee/assessments?tab=outstanding", "an in-progress report returns to the outstanding tab");

    // An in-progress second Attempt still shows the Final Score from an earlier
    // finished Attempt, labelled with its source Attempt.
    const resuming = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [singlePromptSeed(), conversationSeed({ outcomeStatus: null })],
        resultState: "in_progress",
        attemptNumber: 2,
        maxAttempts: 3,
        finalScore: 78.2,
        finalScoreContext: { attemptsUsed: 1, scoredAttempts: 1, sourceAttemptId: 100, sourceAttemptNumber: 1 },
      }),
    );
    equal(resuming.contextLine, "Attempt 2 of 3 · in progress · highest score · Final Score 78.2 (from Attempt 1)", "incomplete context keeps the Final Score and its source");
  }

  console.log("Assessment comparison thresholds, self exclusion and strict-lower percentile");
  {
    const base = buildInput({
      seeds: [singlePromptSeed(), conversationSeed()],
      resultState: "completed",
      maxAttempts: 3,
    });
    const peer = (index: number, score: number): AssessmentCohortScore => ({
      attemptId: 500 + index,
      employeeId: 50 + index,
      attemptNumber: 1,
      score,
    });

    const two = computeEmployeeAssessmentReport({ ...base, cohort: [peer(1, 60), peer(2, 70)] });
    equal(two.comparison?.average, null, "below 3 peer Attempts: no peer average");
    equal(two.comparison?.percentile, null, "below 3 peer Attempts: no percentile");
    equal(two.comparison?.averageAvailable, false, "average unavailable below 3");
    equal(two.comparison?.percentileAvailable, false, "percentile unavailable below 20");
    equal(two.comparison?.fallback, "Not enough completions yet. The peer average appears once at least 3 employees have submitted this version, and the percentile once at least 20 have.", "honest fallback below 3 peer Attempts");
    equal(two.comparison?.peerCount, 2, "the peer count is tracked internally");

    const three = computeEmployeeAssessmentReport({ ...base, cohort: [peer(1, 60), peer(2, 70), peer(3, 80)] });
    equal(three.comparison?.averageAvailable, true, "average is shown at 3 peer Attempts");
    equal(three.comparison?.average, 70, "peer average is the mean of the cohort");
    equal(three.comparison?.percentileAvailable, false, "percentile still unavailable at 3 peer Attempts");
    equal(three.comparison?.percentile, null, "no percentile below 20");
    equal(three.comparison?.percentileSentence, null, "no percentile sentence below 20");
    equal(three.comparison?.fallback, "Not enough completions yet to rank you. The percentile appears once at least 20 employees have submitted this version.", "honest percentile fallback between 3 and 19");

    const nineteen = computeEmployeeAssessmentReport({
      ...base,
      cohort: Array.from({ length: COMPARISON_PERCENTILE_MIN_ATTEMPTS - 1 }, (_, index) => peer(index, index % 2 === 0 ? 50 : 99)),
    });
    equal(nineteen.comparison?.percentile, null, "19 peer Attempts still has no percentile");

    // 20 peers: 10 strictly lower than 78.2, 10 higher → 50th percentile.
    const below = Array.from({ length: 10 }, (_, index) => peer(index, 50 + index));
    const above = Array.from({ length: 10 }, (_, index) => peer(100 + index, 90 + index));
    const twenty = computeEmployeeAssessmentReport({ ...base, cohort: [...below, ...above] });
    equal(twenty.comparison?.percentileAvailable, true, "percentile is shown at 20 peer Attempts");
    equal(twenty.comparison?.percentile, 50, "percentile is the share strictly lower (10 of 20 = 50%)");
    equal(twenty.comparison?.percentileSentence, "You scored higher than 50% of employees who completed this Assessment.", "percentile sentence");
    equal(twenty.comparison?.fallback, null, "no fallback when both figures show");
    equal(COMPARISON_AVERAGE_MIN_ATTEMPTS, 3, "documented average threshold");
    equal(COMPARISON_PERCENTILE_MIN_ATTEMPTS, 20, "documented percentile threshold");

    // Ties are not "higher than": a cohort of identical scores is 0%.
    equal(percentileRank(78.2, Array.from({ length: 20 }, () => 78.2)), 0, "ties are excluded from the strict-lower percentile");
    equal(percentileRank(78.2, [78.2, 50, 100, 78.2]), 25, "only strictly lower peers count");

    // Self exclusion: the viewed employee's own Attempt never enters the cohort.
    const self = computeEmployeeAssessmentReport({
      ...base,
      cohort: [
        { attemptId: base.attempt.id, employeeId: base.attempt.employeeId, attemptNumber: 1, score: 100 },
        peer(1, 60),
        peer(2, 70),
      ],
    });
    equal(self.comparison?.peerCount, 2, "the viewed employee's own Attempt is excluded from the cohort");
    equal(self.comparison?.average, null, "self-excluded cohort of 2 has no average");
  }

  console.log("Attempts selector: submitted Attempts, Final Score source and return tab");
  {
    equal(AGGREGATION_CONTEXT_LABELS.highest, "highest score", "context label reads 'highest score'");
    equal(AGGREGATION_CONTEXT_LABELS.average, "average score", "context label reads 'average score'");
    equal(AGGREGATION_ATTEMPT_FLAGS.first, "First attempt", "first aggregation flags the source Attempt");
    equal(AGGREGATION_ATTEMPT_FLAGS.latest, "Latest attempt", "latest aggregation flags the source Attempt");
    equal(AGGREGATION_ATTEMPT_FLAGS.highest, "Highest score", "highest aggregation flags the source Attempt");
    equal(AGGREGATION_ATTEMPT_FLAGS.average, null, "average aggregation has no single source flag");

    const attemptsReport = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [singlePromptSeed(), conversationSeed()],
        resultState: "completed",
        attemptNumber: 1,
        maxAttempts: 3,
        finalScore: 78,
        finalScoreContext: {
          aggregation: "highest",
          attemptsUsed: 2,
          scoredAttempts: 2,
          sourceAttemptId: 101,
          sourceAttemptNumber: 2,
        },
        attemptScores: [
          {
            attemptNumber: 2,
            attemptId: 101,
            score: 78,
            resultState: "completed",
            submittedAt: "2026-12-14T10:00:00.000Z",
            reportHref: `/employee/assessments/${ASSESSMENT_ID}/result?attempt=2`,
          },
          {
            attemptNumber: 1,
            attemptId: 100,
            score: 58.2,
            resultState: "completed",
            submittedAt: "2026-12-05T10:00:00.000Z",
          },
          {
            attemptNumber: 3,
            attemptId: 102,
            score: null,
            resultState: "scoring",
            submittedAt: "2026-12-15T10:00:00.000Z",
          },
        ],
      }),
    );
    equal(
      attemptsReport.attempts.map((entry) => entry.attemptNumber),
      [1, 2, 3],
      "submitted Attempts are listed oldest first",
    );
    equal(attemptsReport.attempts[0]?.attemptId, 100, "an Attempt keeps its id");
    equal(attemptsReport.attempts[0]?.score, 58.2, "an Attempt keeps its own score");
    equal(attemptsReport.attempts[0]?.completedAt, "2026-12-05T10:00:00.000Z", "an Attempt keeps its submission time");
    equal(
      attemptsReport.attempts[0]?.reportHref,
      `/employee/assessments/${ASSESSMENT_ID}/result?attempt=1`,
      "a missing reportHref falls back to the per-Attempt route",
    );
    equal(
      attemptsReport.attempts[1]?.reportHref,
      `/employee/assessments/${ASSESSMENT_ID}/result?attempt=2`,
      "an explicit reportHref is carried through",
    );
    equal(attemptsReport.attempts[1]?.isFinalSource, true, "the Final Score source Attempt is marked");
    equal(attemptsReport.attempts[1]?.flag, "Highest score", "the Final Score source carries its aggregation flag");
    equal(attemptsReport.attempts[0]?.isFinalSource, false, "an earlier Attempt is not the Final Score source");
    equal(attemptsReport.attempts[0]?.flag, null, "only the Final Score source carries the flag");
    equal(attemptsReport.attempts[2]?.score, null, "a pending Attempt has no fabricated score");
    equal(attemptsReport.actions.returnToAssessmentsHref, "/employee/assessments?tab=completed", "a completed report returns to the completed tab");
    assert(
      !("retakeHref" in attemptsReport.actions) && !("retake" in attemptsReport.actions),
      "the report still offers no Retake action",
    );
  }

  console.log("Per-dimension peer averages");
  {
    const mixedBase = buildInput({
      seeds: [mcqSeed(), singlePromptSeed(), conversationSeed()],
      resultState: "completed",
      maxAttempts: 3,
    });
    const peer = (
      index: number,
      score: number,
      dimensionScores: {
        multipleChoice: number | null;
        output: number | null;
        prompt: number | null;
        token_efficiency: number | null;
      },
    ): AssessmentCohortScore => ({
      attemptId: 600 + index,
      employeeId: 60 + index,
      attemptNumber: 1,
      score,
      dimensionScores,
    });
    const three = computeEmployeeAssessmentReport({
      ...mixedBase,
      cohort: [
        peer(1, 60, { multipleChoice: 50, output: 60, prompt: 60, token_efficiency: 70 }),
        peer(2, 70, { multipleChoice: 70, output: 70, prompt: 70, token_efficiency: 80 }),
        peer(3, 80, { multipleChoice: 90, output: 80, prompt: 80, token_efficiency: 90 }),
      ],
    });
    equal(three.comparison?.averageAvailable, true, "3 peer Attempts unlock the comparison");
    const peerScore = (key: string): number | null | undefined =>
      three.dimensions.find((dimension) => dimension.key === key)?.peerAverage;
    equal(peerScore("multiple_choice"), 70, "Multiple choice peer average is the mean of peer dimension scores");
    equal(peerScore("output"), 70, "Deliverable peer average is the mean of peer dimension scores");
    equal(peerScore("prompt"), 70, "Prompting peer average is the mean of peer dimension scores");
    equal(peerScore("token_efficiency"), 80, "Token Efficiency peer average is the mean of peer dimension scores");

    const two = computeEmployeeAssessmentReport({
      ...mixedBase,
      cohort: [
        peer(1, 60, { multipleChoice: 50, output: 60, prompt: 60, token_efficiency: 70 }),
        peer(2, 70, { multipleChoice: 70, output: 70, prompt: 70, token_efficiency: 80 }),
      ],
    });
    assert(
      two.dimensions.every((dimension) => dimension.peerAverage === null),
      "below 3 peer Attempts every dimension peer average is null",
    );

    // Older cohort callers without dimensionScores still yield a peer-average
    // comparison for the overall score but no per-dimension peer figures.
    const noDimensionScores = computeEmployeeAssessmentReport({
      ...mixedBase,
      cohort: [
        { attemptId: 701, employeeId: 71, attemptNumber: 1, score: 60 },
        { attemptId: 702, employeeId: 72, attemptNumber: 1, score: 70 },
        { attemptId: 703, employeeId: 73, attemptNumber: 1, score: 80 },
      ],
    });
    equal(noDimensionScores.comparison?.averageAvailable, true, "overall comparison still uses the peer count");
    assert(
      noDimensionScores.dimensions.every((dimension) => dimension.peerAverage === null),
      "missing peer dimension scores yield no per-dimension peer average",
    );
  }

  console.log("Six-behaviour rollup and courses ≤3 with Course Library anchors");
  {
    const allGaps = JSON.stringify({
      fieldResults: [
        { key: "unsupported_claims", label: "Unsupported claims", dimension: "output", score: 0 },
        { key: "insufficient_handled", label: "Abstains on the missing data", dimension: "output", score: 0 },
      ],
      promptFieldResults: [
        { key: "prompt_role", label: "Role", dimension: "prompt", score: 0 },
        { key: "conv_output_validation", label: "AI Output Validation", dimension: "prompt", score: 0 },
        { key: "conv_audience_defined", label: "Audience Defined", dimension: "prompt", score: 0 },
      ],
      dimensions: [{ dimension: "token_efficiency", label: "Token Efficiency", score: 0, weight: 10, applicable: true, basis: "" }],
    });
    const gaps = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          conversationSeed({
            outputScore: 0,
            promptScore: 0,
            tokenScore: 0,
            weightedTotal: 0,
            resultJson: allGaps,
          }),
        ],
        resultState: "completed",
      }),
    );
    equal(gaps.strengths.length, 0, "all behaviour means at 0 are gaps");
    equal(gaps.gaps.length, 6, "all six behaviours with stored outcomes are gaps");
    const gapCopy = new Map(gaps.gaps.map((point) => [point.behaviour, point]));
    for (const point of gaps.gaps) {
      assert(point.score < BEHAVIOUR_STRENGTH_THRESHOLD, "gap score is below the documented threshold");
      assert(point.lead.length > 0 && point.detail.length > 0, "gap has fixed platform copy");
      assert(!point.lead.includes("Conversation question") && !point.detail.includes("Conversation question"), "no question-specific title in feedback");
      assert(!point.lead.includes("—") && !point.detail.includes("—"), "feedback copy has no em-dash");
    }
    equal(
      gapCopy.get("Prompt structure")?.lead,
      "Refine your prompting structures",
      "approved Prompt structure gap lead",
    );
    equal(
      gapCopy.get("Prompt structure")?.detail,
      "by stating the exact output format and the sections each response must contain.",
      "approved Prompt structure gap detail",
    );
    equal(
      gapCopy.get("Evidence discipline")?.lead,
      "Ground every claim in the source material",
      "approved Evidence discipline gap lead",
    );
    equal(
      gapCopy.get("Evidence discipline")?.detail,
      "by separating what the sources establish from what you inferred.",
      "approved Evidence discipline gap detail",
    );
    equal(gapCopy.get("Audience and purpose")?.lead, "Define your audience", "approved Audience gap lead");
    equal(
      gapCopy.get("Audience and purpose")?.detail,
      "so the model can tailor each response to them.",
      "approved Audience gap detail",
    );
    equal(
      gapCopy.get("Token efficiency")?.lead,
      "Keep each question within its token target",
      "approved Token efficiency gap lead",
    );
    equal(gapCopy.get("Token efficiency")?.detail, "to use fewer tokens.", "approved Token efficiency gap detail");
    equal(gaps.courses.length, 3, "courses are capped at three");
    equal(new Set(gaps.courses.map((course) => course.slug)).size, 3, "recommended courses are unique");
    for (const course of gaps.courses) {
      const entry = COURSE_CATALOGUE.find((candidate) => candidate.slug === course.slug);
      assert(entry !== undefined, "recommended course comes from the approved catalogue");
      equal(course.name, entry!.name, "course name is the catalogue's name");
      equal(course.href, courseLibraryHref(course.slug), "course link is the Course Library row anchor");
    }

    // Strength threshold: a behaviour mean at 75 is a strength; below is a gap.
    const atThreshold = JSON.stringify({
      promptFieldResults: [
        { key: "prompt_role", label: "Role", dimension: "prompt", score: 75 },
      ],
    });
    const strong = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [singlePromptSeed({ resultJson: atThreshold })],
        resultState: "completed",
      }),
    );
    const strongStructure = strong.strengths.find((point) => point.behaviour === "Prompt structure");
    assert(strongStructure !== undefined && strongStructure.score === 75, "a mean at 75 is a strength");
    equal(strongStructure?.lead, "You structured your prompts", "approved Prompt structure strength lead");
    equal(
      strongStructure?.detail,
      "with a clear role, task and context.",
      "approved Prompt structure strength detail",
    );
    assert(!strong.gaps.some((point) => point.behaviour === "Prompt structure"), "a strength is not also a gap");
    assert(
      strong.strengths.every((point) => !point.lead.includes("—") && !point.detail.includes("—")),
      "strength copy has no em-dash",
    );
    equal(BEHAVIOUR_STRENGTH_THRESHOLD, 75, "documented behaviour strength threshold");

    // MCQ-only with a perfect score recommends no course and invents nothing.
    const perfectMcq = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [mcqSeed({ weightedTotal: 100, outputScore: 100 })],
        resultState: "completed",
        weights: null,
      }),
    );
    equal(perfectMcq.courses.length, 0, "a perfect MCQ-only Attempt recommends no course");
    equal(
      perfectMcq.notes.coursesEmpty,
      "No recommended next steps for this Attempt.",
      "honest empty Next-steps fallback title",
    );
    equal(
      perfectMcq.notes.coursesEmptyNote,
      "Recommendations appear here when an Attempt identifies a gap that a course can help close.",
      "honest empty Next-steps explanatory note",
    );
  }

  console.log("Zero-weight dimensions: removed row, gap and course; MCQ-only kept");
  {
    // Demonstration state: Deliverable 50 / Prompting 50 / Token Efficiency 0.
    const weights: DimensionWeights = { output: 50, prompt: 50, token_efficiency: 0 };
    const zeroWeightResultJson = JSON.stringify({
      fieldResults: [
        { key: "del_no_invented_claims", label: "No invented claims", dimension: "output", score: 0 },
      ],
      promptFieldResults: [
        { key: "prompt_role", label: "Role", dimension: "prompt", score: 0 },
        { key: "conv_audience_defined", label: "Audience Defined", dimension: "prompt", score: 0 },
      ],
      dimensions: [
        { dimension: "token_efficiency", label: "Token Efficiency", score: 0, weight: 0, applicable: true, basis: "" },
      ],
    });
    const zeroWeight = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          singlePromptSeed({
            weightedTotal: 70,
            outputScore: 70,
            promptScore: 70,
            tokenScore: 0,
            resultJson: zeroWeightResultJson,
          }),
        ],
        resultState: "completed",
        weights,
      }),
    );
    equal(
      zeroWeight.dimensions.map((dimension) => dimension.key).join(","),
      "output,prompt",
      "the weight-0 Token Efficiency breakdown row is removed",
    );
    equal(dimensionWeight(zeroWeight, "output"), 50, "Deliverable keeps its 50% weight");
    equal(dimensionWeight(zeroWeight, "prompt"), 50, "Prompting keeps its 50% weight");
    assert(
      zeroWeight.dimensions.every((dimension) => dimension.weight > 0),
      "every rendered dimension has a non-zero weight",
    );
    equal(
      zeroWeight.dimensions.reduce((sum, dimension) => sum + dimension.weight, 0),
      100,
      "the rendered weights still total 100",
    );
    equal(
      zeroWeight.weightingLine,
      "Deliverable 50% · Prompting 50%",
      "the weighting line omits the weight-0 dimension",
    );
    assert(
      !zeroWeight.strengths.some((point) => point.behaviour === "Token efficiency"),
      "the weight-0 Token Efficiency strength is removed",
    );
    assert(
      !zeroWeight.gaps.some((point) => point.behaviour === "Token efficiency"),
      "the weight-0 Token Efficiency gap is removed",
    );
    equal(
      zeroWeight.gaps.map((point) => point.behaviour).join("|"),
      "Prompt structure|Evidence discipline|Audience and purpose",
      "the remaining gaps come only from active dimensions",
    );
    assert(
      !zeroWeight.courses.some((course) => course.slug === "token-efficiency"),
      "no Token Efficiency course is recommended",
    );
    equal(
      zeroWeight.courses.map((course) => course.slug).join(","),
      "prompting-foundations,grounding-in-source-material,defining-your-audience",
      "Next steps fill from the active gaps and include Defining Your Audience",
    );
    equal(zeroWeight.courses.length, 3, "Next steps are capped at three courses");
    for (const course of zeroWeight.courses) {
      const entry = COURSE_CATALOGUE.find((candidate) => candidate.slug === course.slug);
      assert(entry !== undefined, "Next steps course comes from the approved catalogue");
      equal(course.category, entry!.category, "Next steps meta uses the catalogue category");
      equal(course.lengthMinutes, entry!.lengthMinutes, "Next steps meta uses the catalogue length");
    }

    // A zero-weight Deliverable contributes no output field outcomes either.
    const outputZero = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          singlePromptSeed({
            weightedTotal: 70,
            outputScore: 70,
            promptScore: 70,
            tokenScore: 0,
            resultJson: zeroWeightResultJson,
          }),
        ],
        resultState: "completed",
        weights: { output: 0, prompt: 100, token_efficiency: 0 },
      }),
    );
    equal(
      outputZero.dimensions.map((dimension) => dimension.key).join(","),
      "prompt",
      "only the non-zero Prompting dimension row renders",
    );
    assert(
      !outputZero.gaps.some((point) => point.behaviour === "Evidence discipline"),
      "zero-weight Deliverable field contributions are removed from the rollup",
    );
    equal(
      outputZero.gaps.map((point) => point.behaviour).join("|"),
      "Prompt structure|Audience and purpose",
      "only active prompt field contributions remain",
    );
  }

  console.log("Context line, Final Score source, actions and route parameter");
  {
    const earlierView = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [singlePromptSeed(), conversationSeed()],
        resultState: "completed",
        attemptNumber: 1,
        maxAttempts: 2,
        finalScore: 78,
        finalScoreContext: { aggregation: "highest", attemptsUsed: 2, scoredAttempts: 2, sourceAttemptId: 101, sourceAttemptNumber: 2 },
      }),
    );
    equal(
      earlierView.contextLine,
      "Attempt 1 of 2 · highest score · Final Score 78 (from Attempt 2)",
      "viewing an earlier Attempt states the Final Score with its source Attempt",
    );
    equal(
      earlierView.identityLine,
      "Prompt foundations · Attempt 1 of 2 · Completed 14 December 2026",
      "identity line names the Assessment, Attempt and completion date",
    );
    equal(earlierView.completedAt, BASE, "completion date is the stored submission time");
    equal(earlierView.actions.backToHomeHref, "/employee", "Back to home");
    equal(earlierView.actions.returnToAssessmentsHref, "/employee/assessments?tab=completed", "Return to Assessments opens the completed tab");
    equal(earlierView.actions.viewAttemptsHref, `/employee/assessments?expanded=${ASSESSMENT_ID}#assessment-${ASSESSMENT_ID}`, "View Attempts uses the contract target");
    equal(earlierView.actions.continueAssessmentHref, `/employee/assessments/${ASSESSMENT_ID}`, "Continue assessment returns to the entry route");
    assert(!("retakeHref" in earlierView.actions) && !("retake" in earlierView.actions), "the report offers no Retake action");
    assert(!JSON.stringify(earlierView).toLowerCase().includes("demo"), "no client-facing demo wording in the report model");

    const sourceView = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [singlePromptSeed(), conversationSeed()],
        resultState: "completed",
        attemptNumber: 2,
        maxAttempts: 2,
        finalScore: 78,
        finalScoreContext: { aggregation: "highest", attemptsUsed: 2, scoredAttempts: 2, sourceAttemptId: 100, sourceAttemptNumber: 2 },
      }),
    );
    equal(
      sourceView.contextLine,
      "Attempt 2 of 2 · highest score · Final Score 78",
      "viewing the Final Score source itself adds no '(from Attempt)' suffix",
    );

    const aggregate = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [singlePromptSeed(), conversationSeed()],
        resultState: "completed",
        attemptNumber: 2,
        maxAttempts: 3,
        finalScore: 70,
        finalScoreContext: { aggregation: "average", attemptsUsed: 2, scoredAttempts: 2, sourceAttemptId: null, sourceAttemptNumber: null },
      }),
    );
    equal(aggregate.contextLine, "Attempt 2 of 3 · average score · Final Score 70", "average aggregation context line");
    equal(aggregate.aggregationLabel, "average score", "aggregation wording");

    const unlimited = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [mcqSeed()],
        resultState: "completed",
        weights: null,
        attemptNumber: 2,
        unlimitedAttempts: true,
        attemptScores: [
          { attemptNumber: 1, attemptId: 99, score: 60, resultState: "completed" },
          { attemptNumber: 2, attemptId: 100, score: 66.7, resultState: "completed" },
        ],
      }),
    );
    equal(unlimited.attemptTotal, 2, "an Unlimited policy uses the Attempt history for M");
    equal(unlimited.attemptLabel, "Attempt 2 of 2", "unlimited Attempt label");

    equal(parseAttemptParameter(undefined).valid, true, "missing attempt is valid");
    equal(parseAttemptParameter(undefined), { valid: true, attemptNumber: null }, "missing attempt opens the latest Attempt");
    equal(parseAttemptParameter("2"), { valid: true, attemptNumber: 2 }, "attempt=2 opens Attempt 2");
    equal(parseAttemptParameter(["3", "4"]), { valid: true, attemptNumber: 3 }, "repeated attempt takes the first value");
    for (const invalid of ["0", "-1", "abc", "1.5", " 2"]) {
      equal(parseAttemptParameter(invalid).valid, false, `attempt=${JSON.stringify(invalid)} is invalid`);
    }

    // Empty composition is honest: no figures, no label, no invented feedback.
    const empty = computeEmployeeAssessmentReport(
      buildInput({ seeds: [], resultState: "completed", weights: null }),
    );
    equal(empty.attemptScore, 0, "an empty Assessment's result is 0");
    equal(empty.dimensions.length, 0, "an empty Assessment has no dimensions");
    equal(empty.learnerLabel, null, "an empty Assessment has no label");
  }
});
