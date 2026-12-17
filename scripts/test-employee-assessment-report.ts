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
 * - MCQ-only → 66.7 (no dimensions, learner label Practicing, foundation Next steps);
 * - weighted-only → 78.2 (Deliverable 76.8 · Prompting 77.5 · Token 88.2);
 * - weighted-only with one counted 0 → 40.7.
 *
 * And covers the settled behaviours: pending judge → `scoring`, in-progress →
 * `incomplete`, comparison thresholds (average and percentile from ≥1 peer
 * Attempt, honest no-peers-yet fallback, self excluded, strict-lower percentile), learner label
 * on every completed Attempt (including answer-key-only / Ordering), foundation Next steps for
 * answer-key-only, general prompting advice from Rubric Field outcomes, explicit
 * behaviour/course mapping and courses ≤3 with Course Library anchors, feedback
 * coverage and legacy fallbacks, the 0-rule wording, the context line with Final
 * Score + source Attempt, and the report actions (no Retake).
 *
 * Run with: npm run test:employee-assessment-report
 */

import fs from "node:fs";
import path from "node:path";

import {
  TOKEN_EFFICIENCY_STRENGTH_THRESHOLD,
  COMPARISON_AVERAGE_MIN_ATTEMPTS,
  COMPARISON_PERCENTILE_MIN_ATTEMPTS,
  AGGREGATION_ATTEMPT_FLAGS,
  AGGREGATION_CONTEXT_LABELS,
  computeEmployeeAssessmentReport,
  employeeAssessmentReportView,
  learnerLabelForScore,
  parseAttemptParameter,
  percentileRank,
  type AssessmentReportModel,
} from "../src/lib/employee-assessment-report";
import { computeAttemptResult } from "../src/lib/assessment-attempt-result";
import { CLASSIFICATION_TAXONOMY, COURSE_CATALOGUE, courseLibraryHref } from "../src/lib/classification-taxonomy";
import { FEEDBACK_BEHAVIOURS, FIELD_BEHAVIOUR_BY_KEY } from "../src/lib/classification-taxonomy";
import {
  BEHAVIOUR_PROMPTING_ADVICE,
  FIELD_PROMPTING_ADVICE,
  GENERAL_PROMPTING_ADVICE,
  TOKEN_EFFICIENCY_PROMPTING_ADVICE,
} from "../src/lib/prompting-advice";
import {
  DEMO_FALLBACK_DELIVERABLE,
  FIXED_CONVERSATION_RUBRICS,
} from "../src/lib/conversation-fixed-rubrics";
import { defaultPromptFields } from "../src/lib/question-config";
import { SEED_QUESTIONS } from "../src/lib/seed-content";
import type {
  AssessmentAttemptResultInput,
  AssessmentAttemptSessionFact,
  AssessmentCohortDimensionScores,
  AssessmentCohortScore,
  AssessmentFinalScoreContext,
  AssessmentQuestionSummary,
  AssessmentVersionSnapshot,
  AttemptAggregation,
  AttemptPolicy,
  DimensionWeights,
  QuestionType,
} from "../src/lib/types";
import { isWeightedQuestionType } from "../src/lib/types";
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

function orderingSeed(overrides: Partial<QuestionSeed> = {}): QuestionSeed {
  return {
    id: 4,
    key: "ordering",
    title: "Ordering question",
    type: "ordering",
    outcomeStatus: "scored",
    weightedTotal: 100,
    outputScore: 100,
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
  const hasWeighted = options.seeds.some((seed) => isWeightedQuestionType(seed.type));
  const weights = options.weights !== undefined ? options.weights : hasWeighted ? WEIGHTS_45_45_10 : null;
  const snapshot: AssessmentVersionSnapshot = {
    name: "Prompt foundations",
    description: "Worked-example Assessment.",
    type: "Foundational AI Skills",
    weights,
    attemptPolicy,
    timeLimitSeconds: 1800,
    dueDate: null,
    resultRule: "equal-question@1",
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

const FOUNDATION_COURSE_SLUGS = ["prompting-foundations", "structuring-ai-output", "defining-your-audience"];

function assertFoundationNextSteps(report: AssessmentReportModel, label: string): void {
  equal(
    report.courses.map((course) => course.slug),
    FOUNDATION_COURSE_SLUGS,
    `${label}: Next steps list the three Foundational AI Skills courses`,
  );
  assert(
    report.courses.every((course) => course.category === "Foundational AI Skills"),
    `${label}: all Next steps courses come from the AI foundation category`,
  );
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
    equal(mcq.makeup, "answer-key", "Multiple choice-only make-up");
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

    // #390: a Conversation with every Prompting field removed stores no Prompting
    // score. The dimension is unscored (not a zero), is omitted from the report,
    // and the remaining weights renormalise over Deliverable and Token Efficiency.
    const zeroPrompt = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          conversationSeed({
            weightedTotal: 83.6,
            outputScore: 80,
            promptScore: null,
            tokenScore: 100,
            resultJson: JSON.stringify({
              fieldResults: [
                { key: "del_brief", label: "Delivers the brief", dimension: "output", score: 80, elicited: true },
              ],
              promptFieldResults: [],
              dimensions: [
                { dimension: "output", label: "Deliverable", score: 80, weight: 45, applicable: true, basis: "" },
                { dimension: "prompt", label: "Prompting", score: null, weight: 45, applicable: false, basis: "No rubric fields configured." },
                { dimension: "token_efficiency", label: "Token Efficiency", score: 100, weight: 10, applicable: true, basis: "" },
              ],
            }),
          }),
        ],
        resultState: "completed",
      }),
    );
    equal(dimensionScore(zeroPrompt, "prompt"), undefined, "an unscored Prompting dimension is omitted from the report");
    equal(dimensionScore(zeroPrompt, "output"), 80, "Deliverable remains scored");
    equal(dimensionScore(zeroPrompt, "token_efficiency"), 100, "Token Efficiency remains scored");
    equal(
      `${dimensionWeight(zeroPrompt, "output")},${dimensionWeight(zeroPrompt, "token_efficiency")}`,
      "82,18",
      "the surviving dimension weights renormalise over the remaining dimensions (#390)",
    );
    equal(zeroPrompt.attemptScore, 83.6, "the Attempt score is the stored renormalised weighted total");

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
    assert(!zero.strengths.some((point) => point.text === "You named the audience in your prompts."), "a failed Session contributes no invented field point");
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

  console.log("MCQ-only: score, learner label, no dimensions and the foundation Next steps");
  {
    const mcq = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [mcqSeed()],
        resultState: "completed",
        weights: null,
      }),
    );
    equal(mcq.attemptScore, 66.7, "MCQ-only reproduces 66.7");
    equal(mcq.makeup, "answer-key", "MCQ-only make-up");
    equal(mcq.dimensions.length, 0, "MCQ-only has no dimension rows");
    equal(mcq.weightingLine, null, "MCQ-only has no weighting line");
    equal(mcq.learnerLabel?.name, "Practicing", "MCQ-only shows the learner label for 66.7");
    equal(mcq.labelAvailable, true, "the learner label is available on a completed answer-key-only Attempt");
    equal(mcq.strengths.length, 0, "MCQ-only invents no strengths");
    equal(mcq.gaps.length, 0, "MCQ-only invents no gaps");
    assertFoundationNextSteps(mcq, "MCQ-only");
    equal(mcq.courses.map((course) => course.lengthMinutes).join(","), "25,20,20", "the Next steps courses use the catalogue lengths");
    for (const course of mcq.courses) {
      equal(course.href, courseLibraryHref(course.slug), `${course.slug} links to its library anchor`);
    }
    assert(mcq.courses.every((course) => course.slug !== "choosing-the-right-prompt"), "answer-key-only does not offer the answer-key concept course");
    assert(
      Object.values(mcq.notes).every((value) => value === null),
      "the answer-key-only completed report carries no no-info notes",
    );

    const mcqWithPeers = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [mcqSeed()],
        resultState: "completed",
        weights: null,
        cohort: [
          { attemptId: 501, employeeId: 51, attemptNumber: 1, score: 50 },
          { attemptId: 502, employeeId: 52, attemptNumber: 1, score: 70 },
        ],
      }),
    );
    equal(mcqWithPeers.comparison?.averageAvailable, true, "answer-key-only shows the peer average once peers exist");
    equal(mcqWithPeers.comparison?.average, 60, "answer-key-only peer average comes from the cohort");
    equal(mcqWithPeers.comparison?.percentileAvailable, true, "answer-key-only shows the percentile once peers exist");
    equal(mcqWithPeers.comparison?.percentile, 50, "answer-key-only percentile is the strict-lower share");
    equal(
      mcqWithPeers.comparison?.percentileSentence,
      "You scored higher than 50% of employees who completed this Assessment.",
      "answer-key-only percentile sentence uses the shared wording",
    );

    const unanswered = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [mcqSeed({ outcomeStatus: null })],
        resultState: "completed",
        weights: null,
      }),
    );
    equal(unanswered.zeroQuestionCount, 1, "an unanswered answer-key Question still counts as 0 in the result");
    equal(unanswered.notes.zero, null, "the answer-key-only format shows no counted-as-zero note");

    // The format never falls back to a "no recommended next steps" note: an empty
    // foundation category leaves Next steps empty with all notes suppressed.
    const noFoundation = computeEmployeeAssessmentReport(
      buildInput({ seeds: [mcqSeed()], resultState: "completed", weights: null }),
      { taxonomy: { ...CLASSIFICATION_TAXONOMY, courses: [] } },
    );
    equal(noFoundation.courses.length, 0, "an empty foundation category leaves no foundation courses");
    assert(
      Object.values(noFoundation.notes).every((value) => value === null),
      "the answer-key-only format shows no Next steps fallback or no-info note when no foundation courses exist",
    );
  }

  console.log("Ordering and answer-key-only reports (#404)");
  {
    // Ordering-only full marks: the same one-card answer-key report format as MCQ.
    const orderingPerfect = computeEmployeeAssessmentReport(
      buildInput({ seeds: [orderingSeed()], resultState: "completed" }),
    );
    equal(orderingPerfect.makeup, "answer-key", "an Ordering-only Attempt is answer-key makeup");
    equal(orderingPerfect.composition.ordering, 1, "the report composition counts the Ordering Question");
    equal(orderingPerfect.composition.multipleChoice, 0, "Ordering is not counted as Multiple choice");
    equal(orderingPerfect.dimensions.length, 0, "an Ordering-only report shows no dimension rows");
    equal(orderingPerfect.weightingLine, null, "an Ordering-only report has no weighting line");
    equal(orderingPerfect.learnerLabel?.name, "Fluent", "an Ordering-only Attempt shows the learner label for 100");
    equal(orderingPerfect.labelAvailable, true, "the Ordering-only Attempt's label is available");
    assert(
      Object.values(orderingPerfect.notes).every((value) => value === null),
      "the Ordering-only completed report carries no no-info notes",
    );
    assertFoundationNextSteps(orderingPerfect, "Ordering-only 100");

    // Ordering-only below full marks: still the foundation Next steps, no answer-key concept course.
    const orderingBelow = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [orderingSeed({ weightedTotal: 0, outputScore: 0 })],
        resultState: "completed",
      }),
    );
    equal(orderingBelow.learnerLabel?.name, "Foundational", "an Ordering-only 0 maps to Foundational");
    equal(orderingBelow.labelAvailable, true, "an Ordering-only 0 still shows a learner label");
    assertFoundationNextSteps(orderingBelow, "Ordering-only 0");
    assert(
      !orderingBelow.courses.some((course) => course.slug === "choosing-the-right-prompt"),
      "an answer-key-only Ordering Attempt does not offer the answer-key concept course",
    );
    equal(orderingBelow.strengths.length, 0, "a below-full Ordering Attempt invents no strengths");
    equal(orderingBelow.gaps.length, 0, "a below-full Ordering Attempt invents no field gaps");

    // Mixed answer-key-only (Multiple choice + Ordering): the same answer-key report format.
    const answerKeyOnly = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [mcqSeed(), orderingSeed({ weightedTotal: 0, outputScore: 0 })],
        resultState: "completed",
        weights: null,
      }),
    );
    equal(answerKeyOnly.makeup, "answer-key", "Multiple choice plus Ordering is answer-key-only makeup");
    equal(answerKeyOnly.composition.total, 2, "the mixed answer-key-only composition totals both Questions");
    equal(answerKeyOnly.composition.multipleChoice, 1, "the mixed answer-key-only composition counts Multiple choice");
    equal(answerKeyOnly.composition.ordering, 1, "the mixed answer-key-only composition counts Ordering");
    equal(answerKeyOnly.dimensions.length, 0, "a mixed answer-key-only report shows no dimension rows");
    equal(answerKeyOnly.learnerLabel?.name, "Foundational", "a mixed answer-key-only Attempt shows the learner label for its score");
    equal(answerKeyOnly.labelAvailable, true, "a mixed answer-key-only Attempt's label is available");
    assert(
      Object.values(answerKeyOnly.notes).every((value) => value === null),
      "a mixed answer-key-only completed report carries no no-info notes",
    );
    assertFoundationNextSteps(answerKeyOnly, "Multiple choice plus Ordering");

    // Mixed weighted + Ordering: the Ordering row, weighting line and Next step are present.
    const mixedOrdering = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [orderingSeed({ weightedTotal: 0, outputScore: 0 }), singlePromptSeed()],
        resultState: "completed",
      }),
    );
    equal(mixedOrdering.makeup, "mixed", "Ordering plus a weighted Question is mixed makeup");
    equal(
      mixedOrdering.dimensions.map((dimension) => dimension.key).join(","),
      "ordering,output,prompt,token_efficiency",
      "a mixed weighted report shows the Ordering row ahead of the weighted rows",
    );
    equal(dimensionScore(mixedOrdering, "ordering"), 0, "the Ordering row carries its score");
    equal(dimensionWeight(mixedOrdering, "ordering"), 50, "the Ordering row carries its question share");
    assert(
      mixedOrdering.weightingLine?.includes("Ordering 50%") === true,
      "the weighting line names Ordering",
    );
    assert(
      mixedOrdering.learnerLabel !== null,
      "a mixed weighted Attempt keeps its learner label",
    );
    assert(
      mixedOrdering.notes.feedbackEmpty === null,
      "a mixed Attempt has feedback from its weighted Question",
    );
    equal(
      mixedOrdering.courses.map((course) => course.slug),
      ["choosing-the-right-prompt"],
      "a below-full Ordering Question in a mixed Attempt offers the answer-key concept course",
    );
    equal(
      mixedOrdering.notes.feedbackCoverage,
      null,
      "an answer-key Question and missing stored commentary alone add no coverage caveat",
    );

    // A four-type mixed Attempt (Multiple choice + Ordering + Single prompt +
    // Conversation): composition counts all four, the answer-key rows precede the
    // weighted rows, the weighting line names both answer-key Types and the
    // learner label stays available.
    const fourTypeSeeds = [
      mcqSeed({ id: 1, key: "mcq", weightedTotal: 100, outputScore: 100 }),
      orderingSeed({ id: 4, key: "ordering", weightedTotal: 0, outputScore: 0 }),
      singlePromptSeed({ id: 2, key: "single" }),
      conversationSeed({ id: 3, key: "conversation" }),
    ];
    const fourType = computeEmployeeAssessmentReport(
      buildInput({ seeds: fourTypeSeeds, resultState: "completed" }),
    );
    equal(fourType.makeup, "mixed", "a four-type Attempt is mixed makeup");
    equal(fourType.composition.total, 4, "the four-type composition counts every Question");
    equal(fourType.composition.multipleChoice, 1, "the four-type composition counts Multiple choice");
    equal(fourType.composition.ordering, 1, "the four-type composition counts Ordering");
    equal(fourType.composition.singlePrompt, 1, "the four-type composition counts Single prompt");
    equal(fourType.composition.conversation, 1, "the four-type composition counts Conversation");
    equal(
      fourType.dimensions.map((dimension) => dimension.key).join(","),
      "multiple_choice,ordering,output,prompt,token_efficiency",
      "a four-type report shows both answer-key rows and all three weighted rows",
    );
    equal(dimensionWeight(fourType, "multiple_choice"), 25, "the four-type Multiple choice row carries a 25% share");
    equal(dimensionWeight(fourType, "ordering"), 25, "the four-type Ordering row carries a 25% share");
    assert(
      fourType.weightingLine?.includes("Multiple choice 25%") === true &&
        fourType.weightingLine?.includes("Ordering 25%") === true &&
        fourType.weightingLine?.includes("Deliverable 23%") === true &&
        fourType.weightingLine?.includes("Prompting 23%") === true &&
        fourType.weightingLine?.includes("Token Efficiency 5%") === true,
      "the four-type weighting line names Multiple choice, Ordering and the weighted dimensions with the rounded weights",
    );
    assert(
      fourType.learnerLabel !== null && fourType.labelAvailable,
      "a four-type mixed Attempt keeps its learner label",
    );
    assert(fourType.strengths.length > 0 || fourType.gaps.length > 0, "the four-type report keeps field feedback");

    // Feedback coverage stays honest when a weighted Question lacks outcomes and
    // an answer-key Question is also present.
    const partialFields = JSON.stringify({
      fieldResults: [
        { key: "unsupported_claims", label: "Unsupported claims", dimension: "output", score: 100 },
        { key: "evidence_gaps", label: "Missing evidence quotes", dimension: "output" },
      ],
      promptFieldResults: [
        { key: "prompt_role", label: "Role", dimension: "prompt", score: 100 },
      ],
      dimensions: [
        { dimension: "token_efficiency", label: "Token Efficiency", score: 90, weight: 10, applicable: true, basis: "" },
      ],
    });
    const mixedCoverage = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          orderingSeed({ weightedTotal: 100, outputScore: 100 }),
          singlePromptSeed({ resultJson: partialFields }),
        ],
        resultState: "completed",
      }),
    );
    assert(
      mixedCoverage.notes.feedbackCoverage?.includes(
        "answer-key Question (Multiple choice or Ordering) is scored against its answer key and records no field outcomes",
      ) === true,
      "the coverage note explains that the answer-key Question records no field outcomes",
    );

    // An answer-key dimension that is inactive (its row weight rounds to 0) never
    // offers the answer-key concept course.
    const manyWeighted = Array.from({ length: 200 }, (_, index) =>
      singlePromptSeed({ id: 500 + index, key: `single-${index}`, title: `Single ${index}` }),
    );
    const inactiveAnswerKey = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [orderingSeed({ weightedTotal: 0, outputScore: 0 }), ...manyWeighted],
        resultState: "completed",
      }),
    );
    assert(
      !inactiveAnswerKey.dimensions.some((dimension) => dimension.key === "ordering"),
      "an answer-key row whose whole-percent weight rounds to 0 is removed",
    );
    assert(
      !inactiveAnswerKey.courses.some((course) => course.slug === "choosing-the-right-prompt"),
      "an inactive answer-key dimension never offers the answer-key concept course",
    );
  }

  console.log("Learner label bands on every completed Attempt");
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

    const none = computeEmployeeAssessmentReport({ ...base, cohort: [] });
    equal(none.comparison?.average, null, "no peer Attempts: no peer average");
    equal(none.comparison?.percentile, null, "no peer Attempts: no percentile");
    equal(none.comparison?.averageAvailable, false, "average unavailable with no peers");
    equal(none.comparison?.percentileAvailable, false, "percentile unavailable with no peers");
    equal(
      none.comparison?.fallback,
      "No peer attempts yet. The peer average and percentile appear once another employee has submitted this Assessment.",
      "honest no-peers-yet fallback",
    );
    equal(none.comparison?.peerCount, 0, "the peer count is tracked internally");

    // One peer Attempt already shows both the average and the percentile (#392):
    // a peer scoring below this Attempt gives the 100th percentile.
    const oneBelow = computeEmployeeAssessmentReport({ ...base, cohort: [peer(1, 60)] });
    equal(oneBelow.comparison?.averageAvailable, true, "average is shown from one peer Attempt (#392)");
    equal(oneBelow.comparison?.average, 60, "peer average is the one peer Attempt's score");
    equal(oneBelow.comparison?.percentileAvailable, true, "percentile is shown from one peer Attempt (#392)");
    equal(oneBelow.comparison?.percentile, 100, "one strictly-lower peer Attempt yields the 100th percentile");
    equal(
      oneBelow.comparison?.percentileSentence,
      "You scored higher than 100% of employees who completed this Assessment.",
      "the percentile sentence reads from one peer Attempt",
    );
    equal(oneBelow.comparison?.fallback, null, "no fallback once a peer Attempt exists");
    // A single peer scoring above this Attempt gives the 0th percentile.
    const oneAbove = computeEmployeeAssessmentReport({ ...base, cohort: [peer(1, 99)] });
    equal(oneAbove.comparison?.percentile, 0, "one higher peer Attempt yields the 0th percentile");

    const two = computeEmployeeAssessmentReport({ ...base, cohort: [peer(1, 60), peer(2, 70)] });
    equal(two.comparison?.average, 65, "two peer Attempts average their scores");
    equal(two.comparison?.percentile, 100, "two lower peer Attempts yield the 100th percentile");
    equal(two.comparison?.peerCount, 2, "the peer count is tracked internally");
    equal(two.comparison?.fallback, null, "both figures show with two peer Attempts");

    // Twenty peers: 10 strictly lower than 78.2, 10 higher → 50th percentile.
    const below = Array.from({ length: 10 }, (_, index) => peer(index, 50 + index));
    const above = Array.from({ length: 10 }, (_, index) => peer(100 + index, 90 + index));
    const twenty = computeEmployeeAssessmentReport({ ...base, cohort: [...below, ...above] });
    equal(twenty.comparison?.percentileAvailable, true, "percentile is shown at 20 peer Attempts");
    equal(twenty.comparison?.percentile, 50, "percentile is the share strictly lower (10 of 20 = 50%)");
    equal(twenty.comparison?.percentileSentence, "You scored higher than 50% of employees who completed this Assessment.", "percentile sentence");
    equal(twenty.comparison?.fallback, null, "no fallback when both figures show");
    equal(COMPARISON_AVERAGE_MIN_ATTEMPTS, 1, "documented average threshold is one peer Attempt (#392)");
    equal(COMPARISON_PERCENTILE_MIN_ATTEMPTS, 1, "documented percentile threshold is one peer Attempt (#392)");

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
    equal(self.comparison?.average, 65, "self-excluded cohort of 2 averages the two real peers");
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
      dimensionScores: AssessmentCohortDimensionScores,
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
        peer(1, 60, { multipleChoice: 50, ordering: null, output: 60, prompt: 60, token_efficiency: 70 }),
        peer(2, 70, { multipleChoice: 70, ordering: null, output: 70, prompt: 70, token_efficiency: 80 }),
        peer(3, 80, { multipleChoice: 90, ordering: null, output: 80, prompt: 80, token_efficiency: 90 }),
      ],
    });
    equal(three.comparison?.averageAvailable, true, "3 peer Attempts show the comparison");
    const peerScore = (key: string): number | null | undefined =>
      three.dimensions.find((dimension) => dimension.key === key)?.peerAverage;
    equal(peerScore("multiple_choice"), 70, "Multiple choice peer average is the mean of peer dimension scores");
    equal(peerScore("output"), 70, "Deliverable peer average is the mean of peer dimension scores");
    equal(peerScore("prompt"), 70, "Prompting peer average is the mean of peer dimension scores");
    equal(peerScore("token_efficiency"), 80, "Token Efficiency peer average is the mean of peer dimension scores");

    const two = computeEmployeeAssessmentReport({
      ...mixedBase,
      cohort: [
        peer(1, 60, { multipleChoice: 50, ordering: null, output: 60, prompt: 60, token_efficiency: 70 }),
        peer(2, 70, { multipleChoice: 70, ordering: null, output: 70, prompt: 70, token_efficiency: 80 }),
      ],
    });
    equal(
      two.dimensions.find((dimension) => dimension.key === "multiple_choice")?.peerAverage,
      60,
      "two peer Attempts still yield the Multiple choice dimension peer average",
    );
    equal(
      two.dimensions.find((dimension) => dimension.key === "output")?.peerAverage,
      65,
      "two peer Attempts still yield the Deliverable dimension peer average",
    );
    equal(
      two.dimensions.find((dimension) => dimension.key === "prompt")?.peerAverage,
      65,
      "two peer Attempts still yield the Prompting dimension peer average",
    );
    equal(
      two.dimensions.find((dimension) => dimension.key === "token_efficiency")?.peerAverage,
      75,
      "two peer Attempts still yield the Token Efficiency dimension peer average",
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

  console.log("General prompting advice from the code-owned catalogue");
  {
    const INSTRUCTION_OVERVIEW = "The output format was set, but the reporting sections were not specified.";
    const INSTRUCTION_TIP = "State the required output format and sections up front.";
    const conversationJson = (instructionMet: boolean, options: { overview?: string; tip?: string; output?: Record<string, unknown>; tokenScore?: number; extraOutput?: Record<string, unknown>[] } = {}) =>
      JSON.stringify({
        fieldResults: [
          options.output ?? {
            key: "del_required_facts",
            label: "States the required facts and figures",
            dimension: "output",
            score: 100,
            elicited: true,
            overview: "All required facts were stated.",
            noAction: true,
          },
          ...(options.extraOutput ?? []),
        ],
        promptFieldResults: [
          { key: "conv_prompt_clarity", label: "Prompt Clarity", dimension: "prompt", score: 100, elicited: true, overview: "The goal was stated before work began.", noAction: true },
          { key: "conv_context_sufficiency", label: "Context Sufficiency", dimension: "prompt", score: 100, elicited: true, overview: "The source material was supplied before analysis.", noAction: true },
          {
            key: "conv_instruction_structure",
            label: "Instruction Structure",
            dimension: "prompt",
            score: instructionMet ? 100 : 0,
            elicited: true,
            overview: instructionMet ? "The output format and reporting sections were specified." : (options.overview ?? INSTRUCTION_OVERVIEW),
            ...(instructionMet ? { noAction: true } : { tip: options.tip ?? INSTRUCTION_TIP }),
          },
          { key: "conv_output_validation", label: "AI Output Validation", dimension: "prompt", score: 100, elicited: true, overview: "The figures were checked against the source.", noAction: true },
          { key: "conv_audience_defined", label: "Audience Defined", dimension: "prompt", score: 100, elicited: true, overview: "The renewal committee was named.", noAction: true },
        ],
        dimensions: [{ dimension: "token_efficiency", label: "Token Efficiency", score: options.tokenScore ?? 93, weight: 10, applicable: true, basis: "" }],
      });

    // One Conversation Question with Instruction Structure short: it appears as a
    // gap with the general instruction advice; stored overview/tip are not rendered.
    const single = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          conversationSeed({
            resultJson: conversationJson(false),
            weightedTotal: 90.3,
            outputScore: 100,
            promptScore: 80,
            tokenScore: 93,
          }),
        ],
        resultState: "completed",
      }),
    );
    const gap = single.gaps.find((point) => point.keys.includes("conv_instruction_structure"));
    assert(gap !== undefined, "a short Instruction Structure field appears under What to work on");
    equal(gap?.text, "Structure your instructions in your prompts.", "the gap renders the general improvement advice");
    equal(gap?.behaviour, "Prompt structure", "the mapped behaviour still drives Next steps");
    equal(gap?.met, false, "the point is a gap");
    equal(gap?.occurrences, 1, "one scored occurrence");
    equal(gap?.missed, 1, "the field is short of full marks");
    equal(gap?.keys.join(","), "conv_instruction_structure", "the model keeps the contributing field key internally");
    assert(
      gap?.text !== INSTRUCTION_OVERVIEW && gap?.text !== INSTRUCTION_TIP && !gap?.text.includes(INSTRUCTION_TIP),
      "stored per-Question commentary is not rendered as the advice",
    );
    assert(!single.gaps.some((point) => point.text.includes("—")), "the gap copy has no em-dash");
    const singleStrengthTexts = single.strengths.map((point) => point.text);
    for (const key of [
      "conv_prompt_clarity",
      "conv_context_sufficiency",
      "conv_output_validation",
      "conv_audience_defined",
      "del_required_facts",
    ]) {
      const expected = FIELD_PROMPTING_ADVICE[key]!.strength;
      assert(singleStrengthTexts.includes(expected), `the met field ${key} shows general strength advice (${expected})`);
    }
    assert(
      !singleStrengthTexts.includes(FIELD_PROMPTING_ADVICE.conv_instruction_structure!.strength),
      "a short field is not also reported as a strength",
    );
    const token = single.strengths.find((point) => point.keys.includes("token_efficiency"));
    assert(token !== undefined, "Token Efficiency keeps its dimension-level strength point");
    equal(token?.text, "You kept your prompts concise and efficient.", "Token Efficiency uses its one-sentence general advice pair");
    equal(token?.behaviour, "Token efficiency", "Token Efficiency keeps its mapped behaviour");
    equal(token?.missed, 0, "the token strength is not a gap");
    equal(single.coverage.complete, true, "full field coverage is complete");
    equal(single.coverage.questionsScored, 1, "one scored Question");
    equal(single.coverage.fieldsWithOutcomes, 6, "six field outcomes");
    equal(single.coverage.fieldsWithCommentary, 6, "every outcome has its stored overview");
    equal(single.coverage.fieldsWithoutCommentary, 0, "no field lacks stored commentary");
    equal(single.coverage.fieldsUnclassified, 0, "the fixture's fields map to a behaviour");
    equal(single.notes.feedbackCoverage, null, "complete coverage adds no coverage note");
    assert(
      single.courses.map((course) => course.slug).join(",") === "prompting-foundations,structuring-ai-output",
      "the Instruction Structure gap recommends the Prompt structure courses",
    );

    // The employee client payload is the rendered report only: no coverage
    // diagnostics, field keys, behaviour tags, counts or scoring metadata.
    const clientView = employeeAssessmentReportView(single);
    assert(!("coverage" in clientView), "the employee client view carries no coverage diagnostics");
    for (const point of [...clientView.strengths, ...clientView.gaps]) {
      equal(Object.keys(point).sort().join(","), "text", "a client feedback point carries only the rendered advice sentence");
      assert(!point.text.includes("conv_instruction_structure"), "the client advice carries no field key");
    }
    for (const course of clientView.courses) {
      assert(!("behaviour" in course), "an employee Next steps course carries no behaviour tag");
    }
    assert(
      !JSON.stringify(clientView).includes("conv_instruction_structure") &&
        !JSON.stringify(clientView).includes("Prompt structure"),
      "the employee payload carries no field key or behaviour tag",
    );

    // Two Conversation Questions where only the second misses Instruction Structure:
    // the shortfall must not be averaged away by the five met fields.
    const multi = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          conversationSeed({
            id: 3,
            key: "conversation-1",
            title: "Conversation 1",
            resultJson: conversationJson(true),
            weightedTotal: 100,
            outputScore: 100,
            promptScore: 100,
            tokenScore: 93,
          }),
          conversationSeed({
            id: 4,
            key: "conversation-2",
            title: "Conversation 2",
            resultJson: conversationJson(false),
            weightedTotal: 90.3,
            outputScore: 100,
            promptScore: 80,
            tokenScore: 93,
          }),
        ],
        resultState: "completed",
      }),
    );
    const multiGap = multi.gaps.find((point) => point.keys.includes("conv_instruction_structure"));
    assert(multiGap !== undefined, "one short Instruction Structure in two Questions still appears as a gap");
    equal(multiGap?.text, "Structure your instructions in your prompts.", "the gap renders one general improvement sentence");
    equal(multiGap?.questionNumbers.join(","), "2", "the model keeps the missed Question number internally");
    equal(multiGap?.occurrences, 2, "the field was judged in two Questions");
    equal(multiGap?.missed, 1, "the field was missed in one Question");
    assert(!multiGap?.text.includes(INSTRUCTION_OVERVIEW), "the gap does not render the stored per-Question overview");
    assert(!multi.strengths.some((point) => point.keys.includes("conv_instruction_structure")), "the mixed field is not claimed as a strength");
    const clarity = multi.strengths.find((point) => point.keys.includes("conv_prompt_clarity"));
    assert(clarity !== undefined, "a strength met in both Questions is grouped and counted");
    equal(clarity?.text, "You stated the task clearly in your prompts.", "the repeated strength yields one advice item");
    equal(clarity?.occurrences, 2, "the strength counts both occurrences");
    equal(clarity?.missed, 0, "the strength has no missed occurrence");
    equal(clarity?.questionNumbers.join(","), "1,2", "the model keeps both Question numbers internally");
    equal(multi.notes.gapsEmpty, null, "the honest empty-gap note is suppressed when a gap exists");
    assert(multi.courses.some((course) => course.slug === "structuring-ai-output"), "the missed field still recommends its course");

    // Instruction Structure missed in both Questions: the point counts both occurrences.
    const bothMissed = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          conversationSeed({ id: 3, key: "conversation-1", title: "Conversation 1", resultJson: conversationJson(false), weightedTotal: 90.3, outputScore: 100, promptScore: 80, tokenScore: 93 }),
          conversationSeed({ id: 4, key: "conversation-2", title: "Conversation 2", resultJson: conversationJson(false), weightedTotal: 90.3, outputScore: 100, promptScore: 80, tokenScore: 93 }),
        ],
        resultState: "completed",
      }),
    );
    const both = bothMissed.gaps.find((point) => point.keys.includes("conv_instruction_structure"));
    assert(both !== undefined, "both missed occurrences are grouped into one gap");
    equal(both?.text, "Structure your instructions in your prompts.", "the repeated gap yields one advice item");
    equal(both?.occurrences, 2, "both occurrences are counted");
    equal(both?.missed, 2, "both occurrences are missed");
    equal(both?.questionNumbers.join(","), "1,2", "both missed Question numbers are kept internally");

    // A Single prompt Question's four Prompt structure fields must not mask a
    // missed Instruction Structure in the Conversation Question of a mixed Attempt.
    const mixedInstruction = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          singlePromptSeed(),
          conversationSeed({
            resultJson: conversationJson(false),
            outputScore: 100,
            promptScore: 80,
            tokenScore: 93,
            weightedTotal: 90.3,
          }),
        ],
        resultState: "completed",
      }),
    );
    const mixedGap = mixedInstruction.gaps.find((point) => point.keys.includes("conv_instruction_structure"));
    assert(mixedGap !== undefined, "a mixed Assessment still surfaces the missed Instruction Structure");
    equal(mixedGap?.text, "Structure your instructions in your prompts.", "the mixed gap renders the shared general advice");
    equal(mixedGap?.questionNumbers.join(","), "2", "the model keeps the Conversation Question number internally");
    equal(mixedGap?.occurrences, 1, "the mixed gap counts its one occurrence");
    equal(mixedGap?.missed, 1, "the mixed gap records one missed occurrence");
    assert(!mixedInstruction.strengths.some((point) => point.keys.includes("conv_instruction_structure")), "the mixed field is not claimed as a strength");
    assert(
      mixedInstruction.strengths.some((point) => point.keys.includes("prompt_output_format")),
      "the Single prompt Prompt structure fields remain strengths",
    );
    const mixedContext = mixedInstruction.strengths.find(
      (point) => point.text === "You included the context in your prompts.",
    );
    assert(mixedContext !== undefined, "different fields sharing one advice yield one item");
    equal(
      mixedContext?.keys.sort().join(","),
      "conv_context_sufficiency,prompt_context",
      "the one advice item keeps both contributing field keys internally",
    );
    equal(mixedContext?.occurrences, 2, "the shared advice item counts both contributing occurrences");
    equal(
      mixedInstruction.strengths.filter((point) => point.text === "You included the context in your prompts.").length,
      1,
      "the shared context advice is not repeated",
    );

    // A count field at 75 is short of its target: the full-marks rule, not a 75 mean, decides.
    // Missing stored commentary still yields code-owned advice from the scored outcomes.
    const thresholdReport = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          singlePromptSeed({
            tokenScore: 60,
            resultJson: JSON.stringify({
              fieldResults: [],
              promptFieldResults: [
                { key: "prompt_role", label: "Role", dimension: "prompt", score: 75, elicited: true },
                { key: "prompt_task", label: "Task", dimension: "prompt", score: 100, elicited: true },
              ],
              dimensions: [{ dimension: "token_efficiency", label: "Token Efficiency", score: 60, weight: 10, applicable: true, basis: "" }],
            }),
          }),
        ],
        resultState: "completed",
      }),
    );
    const role = thresholdReport.gaps.find((point) => point.keys.includes("prompt_role"));
    assert(role !== undefined, "a field at 75 is short of full marks and appears as a gap");
    equal(role?.text, "Assign the AI a role in your prompts.", "no stored commentary falls back to the general role advice");
    equal(role?.met, false, "the 75 field is not a strength");
    const task = thresholdReport.strengths.find((point) => point.keys.includes("prompt_task"));
    assert(task !== undefined, "a field at 100 is met in full");
    equal(task?.text, "You stated the task clearly in your prompts.", "a met field with no commentary uses the general strength advice");
    const tokenGap = thresholdReport.gaps.find((point) => point.keys.includes("token_efficiency"));
    assert(tokenGap !== undefined, "Token Efficiency keeps its dimension-level gap point");
    equal(tokenGap?.text, "Keep your prompts concise and efficient.", "Token Efficiency keeps its one-sentence general gap advice");
    equal(tokenGap?.behaviour, "Token efficiency", "Token Efficiency keeps its mapped behaviour");
    equal(tokenGap?.missed, 1, "the token gap records its shortfall");
    equal(
      thresholdReport.gaps.map((point) => point.keys[0]).join(","),
      "token_efficiency,prompt_role",
      "gaps stay worst-first by represented score",
    );
    for (const point of [...thresholdReport.strengths, ...thresholdReport.gaps]) {
      assert(!point.text.includes("Met in full") && !point.text.includes("Not met in full"), "no met / not-met status reaches the advice");
      assert(!point.text.includes("—"), "advice copy has no em-dash");
    }
    equal(thresholdReport.coverage.fieldsWithoutCommentary, 2, "both field outcomes lack stored commentary");
    equal(thresholdReport.notes.feedbackCoverage, null, "missing stored commentary is no longer a coverage caveat");
    equal(TOKEN_EFFICIENCY_STRENGTH_THRESHOLD, 75, "Token Efficiency keeps its documented dimension threshold");
  }

  console.log("Explicit field mapping, unclassified fields and Next steps");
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
    equal(gaps.strengths.length, 0, "no field was met in full");
    equal(gaps.gaps.length, 6, "all six short field occurrences are gaps");
    equal(
      gaps.gaps.map((point) => point.keys[0]).join(","),
      "prompt_role,conv_output_validation,unsupported_claims,conv_audience_defined,token_efficiency,insufficient_handled",
      "gaps are ordered by their mapped behaviour as before",
    );
    equal(gaps.gaps[0]?.behaviour, "Prompt structure", "Role maps to Prompt structure");
    equal(gaps.gaps[2]?.behaviour, "Evidence discipline", "Unsupported claims maps to Evidence discipline");
    equal(gaps.gaps[5]?.behaviour, "Handling ambiguity", "Abstains on the missing data maps to Handling ambiguity");
    for (const point of gaps.gaps) {
      assert(point.text.length > 0, "every gap renders a general advice sentence");
      assert(!point.text.includes("—"), "feedback copy has no em-dash");
      assert(!point.text.includes("Role") && !point.text.includes("Unsupported claims"), "no field label leaks into the advice");
    }
    equal(gaps.notes.strengthsEmpty, "No strength was recorded in this Attempt.", "the empty-strengths copy uses plain feedback language");
    equal(gaps.courses.length, 3, "courses are capped at three");
    equal(new Set(gaps.courses.map((course) => course.slug)).size, 3, "recommended courses are unique");
    equal(
      gaps.courses.map((course) => course.slug).join(","),
      "prompting-foundations,validating-ai-output,grounding-in-source-material",
      "the first three gap behaviours fill Next steps in order",
    );
    for (const course of gaps.courses) {
      const entry = COURSE_CATALOGUE.find((candidate) => candidate.slug === course.slug);
      assert(entry !== undefined, "recommended course comes from the approved catalogue");
      equal(course.name, entry!.name, "course name is the catalogue's name");
      equal(course.href, courseLibraryHref(course.slug), "course link is the Course Library row anchor");
    }

    // An unclassified field still appears under What to work on, but recommends no course.
    const unclassifiedReport = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          conversationSeed({
            outputScore: 0,
            promptScore: 100,
            tokenScore: 93,
            weightedTotal: 90,
            resultJson: JSON.stringify({
              fieldResults: [
                {
                  key: "del_no_pii",
                  label: "Contains no personal data",
                  dimension: "output",
                  score: 0,
                  elicited: true,
                  overview: "Personal details appeared in the summary.",
                  tip: "Keep personal data out of the deliverable.",
                },
              ],
              promptFieldResults: [
                { key: "conv_prompt_clarity", label: "Prompt Clarity", dimension: "prompt", score: 100, elicited: true, overview: "The goal was stated.", noAction: true },
                { key: "conv_context_sufficiency", label: "Context Sufficiency", dimension: "prompt", score: 100, elicited: true, overview: "Sources were supplied.", noAction: true },
                { key: "conv_instruction_structure", label: "Instruction Structure", dimension: "prompt", score: 100, elicited: true, overview: "Format and sections were specified.", noAction: true },
                { key: "conv_output_validation", label: "AI Output Validation", dimension: "prompt", score: 100, elicited: true, overview: "The figures were checked.", noAction: true },
                { key: "conv_audience_defined", label: "Audience Defined", dimension: "prompt", score: 100, elicited: true, overview: "The audience was named.", noAction: true },
              ],
              dimensions: [{ dimension: "token_efficiency", label: "Token Efficiency", score: 93, weight: 10, applicable: true, basis: "" }],
            }),
          }),
        ],
        resultState: "completed",
      }),
    );
    const privacyGap = unclassifiedReport.gaps.find((point) => point.keys.includes("del_no_pii"));
    assert(privacyGap !== undefined, "an unclassified field still appears under What to work on");
    equal(privacyGap?.behaviour, null, "the unclassified field has no behaviour/course mapping");
    equal(privacyGap?.text, "Tell the AI what to keep confidential.", "the explicit catalogue entry supplies the general advice");
    assert(
      !privacyGap?.text.includes("Personal details appeared in the summary.") &&
        !privacyGap?.text.includes("Keep personal data out of the deliverable."),
      "the stored overview and tip are not rendered",
    );
    equal(unclassifiedReport.courses.length, 0, "an unclassified-only gap recommends no course");
    equal(unclassifiedReport.notes.coursesEmpty, "No recommended next steps for this Attempt.", "the Next steps title stays honest");
    equal(
      unclassifiedReport.notes.coursesEmptyNote,
      "Gaps were recorded, but none maps to a course in the catalogue.",
      "the Next steps note distinguishes an unmapped gap from no gap",
    );
    equal(unclassifiedReport.coverage.fieldsUnclassified, 1, "the coverage counts the unclassified field");

    // Authored fields in the report: an explicit tag overrides the mapping, and
    // an authored Unclassified tag suppresses the course recommendation.
    const authored = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          conversationSeed({
            outputScore: 0,
            promptScore: 100,
            tokenScore: 93,
            weightedTotal: 90,
            resultJson: JSON.stringify({
              fieldResults: [
                { key: "del_no_pii", label: "Contains no personal data", dimension: "output", score: 0, elicited: true, behaviour: "Evidence discipline", overview: "Personal details appeared in the summary." },
                { key: "del_requested_sections", label: "Delivers the requested structure", dimension: "output", score: 0, elicited: true, behaviour: "Unclassified", overview: "Two required sections were missing." },
              ],
              promptFieldResults: [
                { key: "conv_prompt_clarity", label: "Prompt Clarity", dimension: "prompt", score: 100, elicited: true, noAction: true },
                { key: "conv_context_sufficiency", label: "Context Sufficiency", dimension: "prompt", score: 100, elicited: true, noAction: true },
                { key: "conv_instruction_structure", label: "Instruction Structure", dimension: "prompt", score: 100, elicited: true, noAction: true },
                { key: "conv_output_validation", label: "AI Output Validation", dimension: "prompt", score: 100, elicited: true, noAction: true },
                { key: "conv_audience_defined", label: "Audience Defined", dimension: "prompt", score: 100, elicited: true, noAction: true },
              ],
            }),
          }),
        ],
        resultState: "completed",
      }),
    );
    equal(authored.gaps.find((point) => point.keys.includes("del_no_pii"))?.behaviour, "Evidence discipline", "an authored behaviour tag overrides the explicit mapping");
    assert(authored.gaps.find((point) => point.keys.includes("del_requested_sections"))?.behaviour === null, "an authored Unclassified tag suppresses the mapped behaviour");
    assert(authored.courses.some((course) => course.slug === "grounding-in-source-material"), "the authored Evidence discipline tag recommends the evidence course");
    assert(!authored.courses.some((course) => course.slug === "structuring-ai-output"), "the authored Unclassified field recommends no structure course");

    // Custom or unclassified fields resolve the shared behaviour fallback, then
    // the safe general fallback; the report and Key takeaways share that helper.
    const customReport = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          conversationSeed({
            outputScore: 0,
            promptScore: 100,
            tokenScore: 93,
            weightedTotal: 90,
            resultJson: JSON.stringify({
              fieldResults: [
                { key: "custom_checks_output", label: "Custom checks", dimension: "output", score: 0, elicited: true, behaviour: "AI output validation" },
                { key: "custom_unclassified", label: "Custom other", dimension: "output", score: 0, elicited: true },
              ],
              promptFieldResults: [],
              dimensions: [{ dimension: "token_efficiency", label: "Token Efficiency", score: 93, weight: 10, applicable: true, basis: "" }],
            }),
          }),
        ],
        resultState: "completed",
      }),
    );
    const customBehaviourGap = customReport.gaps.find((point) => point.keys.includes("custom_checks_output"));
    assert(customBehaviourGap !== undefined, "a custom field with a behaviour is a gap");
    equal(customBehaviourGap?.text, BEHAVIOUR_PROMPTING_ADVICE["AI output validation"]!.improvement, "a custom field uses its behaviour-level advice");
    equal(customBehaviourGap?.behaviour, "AI output validation", "the custom field keeps its resolved behaviour for Next steps");
    const customGeneralGap = customReport.gaps.find((point) => point.keys.includes("custom_unclassified"));
    assert(customGeneralGap !== undefined, "an unclassified custom field is a gap");
    equal(customGeneralGap?.text, GENERAL_PROMPTING_ADVICE.improvement, "an unclassified custom field uses the safe general fallback");
    equal(customGeneralGap?.behaviour, null, "the safe fallback has no behaviour");
    assert(customReport.courses.some((course) => course.slug === "validating-ai-output"), "the custom behaviour still drives Next steps");

    // Two different fields sharing one advice item keep both behaviours for Next
    // steps, even when those behaviours map to different courses.
    const sharedAdviceReport = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          conversationSeed({
            outputScore: 0,
            promptScore: 100,
            tokenScore: 93,
            weightedTotal: 90,
            resultJson: JSON.stringify({
              fieldResults: [
                { key: "del_requested_sections", label: "Sections", dimension: "output", score: 0, elicited: true, behaviour: "Evidence discipline" },
                { key: "del_separate_items_no_extras", label: "Separate items", dimension: "output", score: 0, elicited: true, behaviour: "Audience and purpose" },
              ],
              promptFieldResults: [],
              dimensions: [{ dimension: "token_efficiency", label: "Token Efficiency", score: 93, weight: 10, applicable: true, basis: "" }],
            }),
          }),
        ],
        resultState: "completed",
      }),
    );
    equal(sharedAdviceReport.gaps.length, 1, "two fields sharing one advice yield one item");
    const sharedAdvice = sharedAdviceReport.gaps[0]!;
    equal(sharedAdvice.text, FIELD_PROMPTING_ADVICE.del_requested_sections!.improvement, "the shared advice sentence renders once");
    equal(sharedAdvice.keys.sort().join(","), "del_requested_sections,del_separate_items_no_extras", "both contributing field keys stay internal");
    equal(sharedAdvice.behaviours.join(","), "Evidence discipline,Audience and purpose", "both contributing behaviours are retained");
    assert(
      sharedAdviceReport.courses.some((course) => course.slug === "grounding-in-source-material") &&
        sharedAdviceReport.courses.some((course) => course.slug === "defining-your-audience"),
      "Next steps keeps a course for each behaviour behind the shared advice",
    );

    // Guard: every authored field in the bank is explicitly mapped, explicitly
    // tagged with an authored Behaviour, or explicitly Unclassified (#388/#396).
    const bankKeys = new Map<string, string | null | undefined>();
    for (const question of SEED_QUESTIONS) {
      for (const field of question.fields ?? []) bankKeys.set(field.key, undefined);
    }
    for (const field of defaultPromptFields()) {
      if (!bankKeys.has(field.key)) bankKeys.set(field.key, undefined);
    }
    for (const rubric of FIXED_CONVERSATION_RUBRICS) {
      if (!bankKeys.has(rubric.key)) bankKeys.set(rubric.key, undefined);
    }
    if (!bankKeys.has(DEMO_FALLBACK_DELIVERABLE.key)) bankKeys.set(DEMO_FALLBACK_DELIVERABLE.key, undefined);
    for (const entry of fs.readdirSync(path.join(process.cwd(), "questions"), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const rubricPath = path.join(process.cwd(), "questions", entry.name, "rubric.json");
      if (!fs.existsSync(rubricPath)) continue;
      const rubric = JSON.parse(fs.readFileSync(rubricPath, "utf8")) as {
        fields?: { key?: string; behaviour?: string | null }[];
      };
      for (const field of rubric.fields ?? []) {
        if (typeof field.key !== "string") continue;
        bankKeys.set(field.key, field.behaviour);
      }
    }
    for (const [key, authoredBehaviour] of bankKeys) {
      if (authoredBehaviour !== undefined) {
        assert(
          authoredBehaviour === null || FEEDBACK_BEHAVIOURS.includes(authoredBehaviour),
          `the authored Behaviour on bank field ${key} is a taxonomy behaviour or Unclassified`,
        );
        continue;
      }
      assert(
        Object.prototype.hasOwnProperty.call(FIELD_BEHAVIOUR_BY_KEY, key),
        `the bank field ${key} is explicitly mapped or explicitly Unclassified`,
      );
    }

    // Inventory guard (#406): every bank field key has an explicit general-advice
    // entry, so no new seeded-bank field can silently fall back to behaviour or
    // question-specific wording.
    for (const key of bankKeys.keys()) {
      assert(
        Object.prototype.hasOwnProperty.call(FIELD_PROMPTING_ADVICE, key),
        `the bank field ${key} has an explicit entry in the general prompting advice catalogue`,
      );
    }
    for (const behaviour of FEEDBACK_BEHAVIOURS) {
      assert(
        Object.prototype.hasOwnProperty.call(BEHAVIOUR_PROMPTING_ADVICE, behaviour),
        `the behaviour ${behaviour} has a general prompting advice fallback`,
      );
    }
    for (const [key, advice] of Object.entries(FIELD_PROMPTING_ADVICE)) {
      for (const [form, sentence] of [
        ["strength", advice.strength],
        ["improvement", advice.improvement],
      ] as const) {
        assert(sentence.length > 0, `${key} has a ${form} sentence`);
        assert(sentence.endsWith("."), `${key}'s ${form} sentence ends with a full stop`);
        assert(!sentence.includes(". "), `${key}'s ${form} is one sentence`);
        assert(!sentence.includes("—"), `${key}'s ${form} has no em-dash`);
        assert(!/question|rubric field|met in full|not met/i.test(sentence), `${key}'s ${form} is general transferable advice`);
      }
      assert(advice.strength !== advice.improvement, `${key} has distinct strength and improvement wording`);
    }
    assert(GENERAL_PROMPTING_ADVICE.strength.length > 0 && GENERAL_PROMPTING_ADVICE.improvement.length > 0, "the safe general fallback is present");
    equal(FEEDBACK_BEHAVIOURS.length, 6, "the platform has six feedback behaviours");
    equal(FIELD_BEHAVIOUR_BY_KEY.del_reclaimable, "Evidence discipline", "reclaimable seats are classified deliberately, not by substring");
    assert(FIELD_BEHAVIOUR_BY_KEY.del_no_pii === null, "personal-data checks are explicitly Unclassified");
  }

  console.log("Feedback coverage, legacy fallbacks and honest empty states");
  {
    // Not-elicited and missing-outcome fields are excluded from the points and explained.
    const partial = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          conversationSeed({
            outputScore: 100,
            promptScore: 100,
            tokenScore: 93,
            weightedTotal: 100,
            resultJson: JSON.stringify({
              fieldResults: [
                { key: "del_required_facts", label: "States the required facts and figures", dimension: "output", score: 100, elicited: true, overview: "All required facts were stated.", noAction: true },
              ],
              promptFieldResults: [
                { key: "conv_prompt_clarity", label: "Prompt Clarity", dimension: "prompt", score: 100, elicited: true, overview: "The goal was stated.", noAction: true },
                { key: "conv_context_sufficiency", label: "Context Sufficiency", dimension: "prompt", score: null, elicited: true },
                { key: "conv_instruction_structure", label: "Instruction Structure", dimension: "prompt", score: 0, elicited: false, elicitReason: "No occasion" },
                { key: "conv_output_validation", label: "AI Output Validation", dimension: "prompt", score: 100, elicited: true, overview: "The figures were checked.", noAction: true },
                { key: "conv_audience_defined", label: "Audience Defined", dimension: "prompt", score: 100, elicited: true, overview: "The audience was named.", noAction: true },
              ],
              dimensions: [{ dimension: "token_efficiency", label: "Token Efficiency", score: 93, weight: 10, applicable: true, basis: "" }],
            }),
          }),
        ],
        resultState: "completed",
      }),
    );
    equal(partial.coverage.fieldsWithOutcomes, 4, "four fields have stored outcomes");
    equal(partial.coverage.fieldsWithoutOutcomes, 1, "one field has no stored outcome");
    equal(partial.coverage.fieldsNotElicited, 1, "one field was not elicited");
    equal(partial.coverage.complete, false, "missing and unoccasioned fields make coverage incomplete");
    equal(partial.gaps.length, 0, "neither missing nor unoccasioned fields invent a gap");
    assert(!partial.strengths.some((point) => point.text === "You included the context in your prompts."), "a missing outcome does not become a strength");
    assert(!partial.strengths.some((point) => point.text === "You structured your instructions in your prompts."), "a not-elicited field does not become a strength");
    equal(
      partial.notes.gapsEmpty,
      "No gap was recorded in the available feedback for this Attempt.",
      "the empty-gap copy distinguishes incomplete coverage from a clean run",
    );
    assert(
      partial.notes.feedbackCoverage !== null &&
        partial.notes.feedbackCoverage.includes("One field result has no stored outcome") &&
        partial.notes.feedbackCoverage.includes("One field result had no occasion to be assessed"),
      "the coverage note names both the missing outcome and the unoccasioned field",
    );
    assert(
      partial.notes.feedbackCoverage !== null && !partial.notes.feedbackCoverage.includes("score"),
      "the coverage note contains no scoring detail",
    );
    assert(
      partial.notes.feedbackCoverage !== null &&
        !partial.notes.feedbackCoverage.includes("Rubric Field") &&
        !partial.notes.feedbackCoverage.includes("Question "),
      "the coverage note uses plain feedback language with no Rubric Field or Question wording",
    );

    // A scored Question with no stored field outcomes is counted and explained.
    const noOutcomes = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [
          conversationSeed({
            outputScore: 100,
            promptScore: 100,
            tokenScore: 0,
            weightedTotal: 100,
            resultJson: JSON.stringify({
              fieldResults: [],
              promptFieldResults: [],
              dimensions: [{ dimension: "token_efficiency", label: "Token Efficiency", score: 0, weight: 0, applicable: true, basis: "" }],
            }),
          }),
        ],
        resultState: "completed",
        weights: { output: 50, prompt: 50, token_efficiency: 0 },
      }),
    );
    equal(noOutcomes.coverage.questionsWithoutFieldOutcomes, 1, "a scored Question with no field outcomes is counted");
    equal(noOutcomes.coverage.fieldsWithOutcomes, 0, "no field outcomes were stored");
    equal(noOutcomes.notes.feedbackEmpty, "This Attempt has no scored field outcomes, so there is no feedback.", "the empty-feedback copy is honest");
    assert(
      noOutcomes.notes.feedbackCoverage !== null &&
        noOutcomes.notes.feedbackCoverage.includes("One scored Question recorded no field outcomes"),
      "an all-outcome-less Attempt still explains its coverage rather than silently showing only the empty state",
    );

    // Counted-as-zero Questions leave the honest feedback basis note and incomplete coverage;
    // missing stored commentary on the scored Question is no longer a coverage caveat.
    const mixedZero = computeEmployeeAssessmentReport(
      buildInput({
        seeds: [mcqSeed(), singlePromptSeed(), failedConversationSeed()],
        resultState: "completed",
      }),
    );
    equal(mixedZero.notes.feedback, "Feedback is based on the 2 Questions that were scored.", "the feedback basis names the scored Question count");
    equal(mixedZero.coverage.questionsScored, 2, "two Questions were scored");
    equal(mixedZero.coverage.questionsFailed, 1, "one Question failed its judge");
    equal(mixedZero.coverage.questionsCountedAsZero, 1, "one Question counted as 0");
    equal(mixedZero.coverage.complete, false, "a counted-as-zero Question makes feedback coverage incomplete");
    equal(mixedZero.notes.feedbackCoverage, null, "missing stored commentary is not reported as a coverage caveat");
    equal(
      mixedZero.notes.gapsEmpty,
      "No gap was recorded in the available feedback for this Attempt.",
      "the empty-gap copy is not a clean-run claim when a Question was not scored",
    );
    equal(mixedZero.notes.strengthsEmpty, null, "there are strengths in the scored Question");
    assert(!mixedZero.strengths.some((point) => point.text === "You named the audience in your prompts."), "the failed Conversation contributes no invented field point");
    assert(
      mixedZero.strengths.some((point) => point.text === "You specified the output format in your prompts."),
      "the scored Question's field outcomes still produce general strength advice without commentary",
    );
  }

  console.log("Zero-weight dimensions: removed row, point and course; MCQ-only kept");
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
      !zeroWeight.strengths.some((point) => point.keys.includes("token_efficiency")),
      "the weight-0 Token Efficiency strength is removed",
    );
    assert(
      !zeroWeight.gaps.some((point) => point.keys.includes("token_efficiency")),
      "the weight-0 Token Efficiency gap is removed",
    );
    equal(
      zeroWeight.gaps.map((point) => point.keys[0]).join(","),
      "prompt_role,del_no_invented_claims,conv_audience_defined",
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
      !outputZero.gaps.some((point) => point.keys.includes("del_no_invented_claims")),
      "zero-weight Deliverable field contributions are removed from the feedback",
    );
    equal(
      outputZero.gaps.map((point) => point.keys[0]).join(","),
      "prompt_role,conv_audience_defined",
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
