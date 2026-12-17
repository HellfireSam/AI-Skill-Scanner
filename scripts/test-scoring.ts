/**
 * Deterministic unit tests for the shared scoring engine.
 * Run with: npm run test:scoring
 */

import fs from "node:fs";
import path from "node:path";
import {
  AUTHORABLE_FIELD_KINDS,
  FIELD_KINDS,
  fieldFullMarksText,
  fullMarksFieldValue,
  shortOfFullMarksFieldValue,
  fieldMeasurementText,
  fieldTargetError,
  isAuthorableFieldKind,
  isFieldKind,
  SCORING_RULES,
  SCORING_TYPE_LABELS,
  SCORING_TYPES,
} from "../src/lib/scoring-rules";
import {
  aggregateFields,
  applicableDimensions,
  conversationInstrumentError,
  currentDimensions,
  displayWeightedTotal,
  fieldMeetsTarget,
  fieldResultsFor,
  fieldScore,
  referenceScoreOf,
  tokenEfficiencyScore,
  tokenEfficiencyTarget,
  validateWeights,
  weightedTotalFrom,
  dimensionEntry,
} from "../src/lib/scoring";
import {
  assessmentEffectiveWeights,
  dimensionWeightsEqual,
  legacyEffectiveWeights,
  parseEffectiveWeightsJson,
  questionFallbackEffectiveWeights,
  VALIDATION_WEIGHTS_NO_OWNER_REASON,
  validationWeightsLabel,
  validationWeightsSourceLabel,
  validationWeightsStale,
} from "../src/lib/validation-weights";
import { mcCorrectnessScore } from "../src/lib/engine/multiple-choice-scoring";
import { AUTHORED_FIELD_BEHAVIOURS } from "../src/lib/classification-taxonomy";
import { scoreOpenEndedAttempt } from "../src/lib/engine/open-ended-scoring";
import { scoreConversationAttempt } from "../src/lib/engine/conversation-scoring";
import { explainField, explainReportScore, explainScore } from "../src/lib/score-explanation";
import {
  DEFAULT_WEIGHTS,
  type QuestionRecord,
  type Dimension,
  type DimensionScore,
  type EvaluationResult,
  type FieldResult,
  type RubricField,
} from "../src/lib/types";
import { suite, assert, equal } from "../tests/harness/index";

suite("scoring", async () => {


function close(actual: number | null, expected: number, tolerance = 0.05): boolean {
  return actual !== null && Math.abs(actual - expected) <= tolerance;
}

function equalWeights(actual: unknown, expected: unknown, message: string): void {
  assert(JSON.stringify(actual) === JSON.stringify(expected), message);
}

function field(overrides: Partial<RubricField>): RubricField {
  return {
    key: "risks_identified",
    label: "Risks identified",
    description: "Count risks",
    kind: "count_at_least",
    target: 10,
    weight: 1,
    dimension: "output",
    sortOrder: 0,
    ...overrides,
  };
}

console.log("fieldScore");
assert(fieldScore(field({}), 10) === 100, "count_at_least at target scores 100");
assert(fieldScore(field({}), 5) === 50, "count_at_least at half target scores 50");
assert(fieldScore(field({}), 20) === 100, "count_at_least above target is capped at 100");
assert(fieldScore(field({ kind: "count_at_most", target: 0 }), 0) === 100, "count_at_most with no excess scores 100");
assert(fieldScore(field({ kind: "count_at_most", target: 0 }), 1) === 75, "first excess occurrence costs 25");
assert(fieldScore(field({ kind: "count_at_most", target: 0 }), 4) === 0, "four excess occurrences floor at 0");
assert(fieldScore(field({ kind: "count_at_most", target: 1 }), 2) === 75, "count_at_most tolerance is respected");
assert(fieldScore(field({ kind: "boolean" }), true) === 100, "boolean true scores 100");
assert(fieldScore(field({ kind: "boolean" }), false) === 0, "boolean false scores 0");
assert(fieldScore(field({}), null) === 0, "missing value scores 0");

console.log("aggregateFields");
const outputFields = [field({ key: "a", weight: 3 }), field({ key: "b", weight: 1, kind: "boolean" })];
const fieldResults = fieldResultsFor(outputFields, {
  a: { value: 5, evidence: "five" },
  b: { value: true, evidence: "yes" },
}, []);
const aggregate = aggregateFields(fieldResults, "output");
assert(close(aggregate.score, (50 * 3 + 100 * 1) / 4), "aggregateFields uses field weights");

const missing = fieldResultsFor([field({ key: "z" })], {}, []);
assert(missing[0]?.value === null && missing[0]?.score === null, "missing judgement is reported, not invented");

console.log("referenceScoreOf uses resolved dimension weights (#428)");
const referenceOutputFields = fieldResultsFor(
  [
    field({ key: "out_a", weight: 3 }),
    field({ key: "out_b", weight: 1, kind: "boolean", target: 1 }),
  ],
  {
    out_a: { value: 5, evidence: "five" },
    out_b: { value: true, evidence: "yes" },
  },
  [],
);
const referencePromptFields = fieldResultsFor(
  [field({ key: "p", weight: 1, dimension: "prompt", kind: "boolean", target: 1 })],
  { p: { value: false, evidence: "no" } },
  [],
);
// Deliverable aggregates to (50*3 + 100*1)/4 = 62.5; Prompting is 0. The
// assessment split then combines the two dimension scores.
assert(
  close(referenceScoreOf(referenceOutputFields, referencePromptFields, { output: 60, prompt: 40, token_efficiency: 0 }), 37.5),
  "the Reference Score combines dimension scores by the resolved dimension weights",
);
assert(
  close(referenceScoreOf(referenceOutputFields, referencePromptFields, { output: 40, prompt: 60, token_efficiency: 0 }), 25),
  "a different resolved split moves the Reference Score",
);
assert(
  close(referenceScoreOf(referenceOutputFields, referencePromptFields), 50),
  "without resolved weights the historical per-field weighting is unchanged",
);
assert(
  close(referenceScoreOf(referenceOutputFields, referencePromptFields, { output: 50, prompt: 50, token_efficiency: 0 }), 31.3),
  "per-field weights still aggregate inside each dimension (62.5, not the 75 field average)",
);
assert(
  close(referenceScoreOf(referenceOutputFields, referencePromptFields, { output: 50, prompt: 50, token_efficiency: 100 }), 31.3),
  "Token Efficiency stays outside the Reference Score and does not change it",
);
assert(
  referenceScoreOf(referenceOutputFields, [], { output: 0, prompt: 100, token_efficiency: 0 }) === null,
  "a judged dimension with zero resolved weight yields an unknown Reference Score, never the legacy average",
);
assert(
  close(referenceScoreOf(referenceOutputFields, [], { output: 100, prompt: 0, token_efficiency: 0 }), 62.5),
  "a zero-weight dimension is excluded and the judged positive-weight dimension stands alone",
);

console.log("validation effective-weight helpers (#428)");
const parsedEffective = parseEffectiveWeightsJson(
  JSON.stringify(
    assessmentEffectiveWeights(7, { output: 60, prompt: 30, token_efficiency: 10 }, "2026-12-17T00:00:00.000Z"),
  ),
);
assert(
  parsedEffective !== null &&
    parsedEffective.source === "assessment" &&
    parsedEffective.assessmentId === 7 &&
    dimensionWeightsEqual(parsedEffective.weights, { output: 60, prompt: 30, token_efficiency: 10 }),
  "stored effective weights parse with their source and assessment id",
);
assert(parseEffectiveWeightsJson("not-json") === null, "a malformed effective-weights payload reads as unknown");
assert(parseEffectiveWeightsJson(null) === null, "a missing effective-weights payload reads as unknown");
assert(
  legacyEffectiveWeights('{"output":50,"prompt":35,"token_efficiency":15}')?.legacy === true &&
    legacyEffectiveWeights('{"output":50,"prompt":35,"token_efficiency":15}')?.source === "question",
  "a legacy record reads with the Question's recorded weights, marked legacy",
);
assert(legacyEffectiveWeights(null) === null, "a legacy record with no recorded weights reads as unknown");
const staleFallback = questionFallbackEffectiveWeights(
  { output: 50, prompt: 35, token_efficiency: 15 },
  VALIDATION_WEIGHTS_NO_OWNER_REASON,
  "2026-12-17T00:00:00.000Z",
);
assert(validationWeightsStale(staleFallback, { output: 45, prompt: 45, token_efficiency: 10 }), "different current Assessment weights are stale");
assert(!validationWeightsStale(staleFallback, { output: 50, prompt: 35, token_efficiency: 15 }), "matching Assessment weights are not stale");
assert(!validationWeightsStale(staleFallback, null), "an unknown current Assessment split never claims stale");
assert(
  validationWeightsLabel({ output: 60, prompt: 30, token_efficiency: 10 }) ===
    "Deliverable 60% · Prompting 30% · Token Efficiency 10%",
  "the weight summary names the three dimensions in product labels",
);
assert(
  validationWeightsSourceLabel(parsedEffective!) === "Owning Assessment" &&
    validationWeightsSourceLabel(staleFallback) === "Question weights (fallback)",
  "the source label distinguishes the Assessment from the explicit fallback",
);

console.log("tokenEfficiencyScore");
assert(close(tokenEfficiencyScore({ input: 300, output: 200, total: 500 }, 1000).score, 100), "under budget scores 100");
assert(close(tokenEfficiencyScore({ input: 1000, output: 1000, total: 2000 }, 1000).score, 50), "double budget scores 50");
assert(tokenEfficiencyScore(null, 1000).score === null, "missing token usage is not scored");

console.log("tokenEfficiencyScore against the Goal token usage (ADR-0044)");
const authoredGoal = tokenEfficiencyTarget({ goalSessionTokens: 1_000, sessionTokenLimit: 4_000, goalRecorded: true });
const fallbackGoal = tokenEfficiencyTarget({ goalSessionTokens: 4_000, sessionTokenLimit: 4_000, goalRecorded: false });
const goalResult = (total: number) =>
  tokenEfficiencyScore({ input: 0, output: 0, total }, 1_000, authoredGoal);
assert(close(goalResult(500).score, 100), "under the goal scores full marks");
assert(close(goalResult(1_000).score, 100), "at the goal scores full marks");
assert(close(goalResult(2_000).score, 50), "double the goal scores 50");
assert(close(goalResult(10_000).score, 10), "ten times the goal scores 10: no threshold and no floor");
assert(goalResult(500).basis === "500 of 1,000 goal tokens (50% used)", "the stored basis reads X of Y goal tokens (Z% used)");
assert(
  goalResult(2_000).basis === "2,000 of 1,000 goal tokens (200% used)",
  "an over-goal basis still names the goal and the percentage used",
);
assert(
  tokenEfficiencyScore({ input: 0, output: 0, total: 500 }, 4_000, fallbackGoal).basis ===
    "500 of 4,000 Session tokens (13% used)",
  "a Question whose goal resolves to its cap keeps the historic basis wording, so committed fixtures stay byte-identical",
);
assert(
  tokenEfficiencyScore({ input: 0, output: 0, total: 500 }, 4_000).basis === "500 of 4,000 Session tokens (13% used)",
  "no target keeps the pre-ADR-0044 wording exactly",
);
assert(tokenEfficiencyScore(null, 1_000, authoredGoal).score === null, "no token usage is still not scored against a goal");

console.log("the Open-Ended scoring path uses the goal target (ADR-0044)");
const openEndedQuestion = {
  key: "goal-scored",
  title: "Goal-scored",
  type: "open_ended" as const,
  fields: [],
  dimensionWeights: { output: 50, prompt: 35, token_efficiency: 15 },
  timeLimitSeconds: 600,
} as unknown as import("../src/lib/types").QuestionRecord;
const goalScored = scoreOpenEndedAttempt({
  question: openEndedQuestion,
  prompt: "A prompt",
  response: { protocolVersion: 2, ok: true, tokens: { input: 1_000, output: 1_000, total: 2_000 } },
  timeSpentMs: 0,
  tokenBudget: 1_000,
  tokenTarget: authoredGoal,
  preview: true,
  now: "2026-03-01T09:00:00.000Z",
});
const goalTokenScore = goalScored.dimensions.find((dimension) => dimension.dimension === "token_efficiency");
assert(close(goalTokenScore?.score ?? null, 50), "2,000 tokens against a 1,000 goal scores 50, not 100 against the cap");
assert(
  goalTokenScore?.basis === "2,000 of 1,000 goal tokens (200% used)",
  "the stored Open-Ended basis names the goal",
);
const legacyScored = scoreOpenEndedAttempt({
  question: openEndedQuestion,
  prompt: "A prompt",
  response: { protocolVersion: 2, ok: true, tokens: { input: 1_000, output: 1_000, total: 2_000 } },
  timeSpentMs: 0,
  tokenBudget: 4_000,
  preview: true,
  now: "2026-03-01T09:00:00.000Z",
});
assert(
  legacyScored.dimensions.find((dimension) => dimension.dimension === "token_efficiency")?.basis ===
    "2,000 of 4,000 Session tokens (50% used)",
  "a caller without a target keeps the historic Session-limit wording (parity oracle)",
);

console.log("weightedTotalFrom");
const dimensions = [
  dimensionEntry("output", 50, 80, "x"),
  dimensionEntry("prompt", 35, 100, "x"),
  dimensionEntry("token_efficiency", 15, 100, "x"),
];
assert(close(weightedTotalFrom(dimensions), 90), "weighted total across the three dimensions");
const mcDimensions = [dimensionEntry("output", 100, 0, "x")];
assert(close(weightedTotalFrom(mcDimensions), 0), "multiple choice weighted total uses only its applicable dimension");
assert(
  weightedTotalFrom([dimensionEntry("output", 100, null, "x")]) === null,
  "no applicable scored dimension yields null total",
);

function fieldResult(overrides: Partial<FieldResult>): FieldResult {
  return {
    key: "risks_identified",
    label: "Risks identified",
    description: "Count the risks in the notes.",
    dimension: "output",
    kind: "count_at_least",
    target: 10,
    weight: 1,
    value: 4,
    evidence: "four risks are named",
    score: 40,
    ...overrides,
  };
}

function evaluationResult(overrides: Partial<EvaluationResult>): EvaluationResult {
  return {
    questionKey: "question",
    questionTitle: "Question",
    type: "open_ended",
    prompt: "prompt",
    agentOutput: null,
    model: "deepseek-flash",
    tokens: { input: 100, output: 100, total: 200 },
    agentDurationMs: 20_000,
    judgeDurationMs: 500,
    timeSpentMs: 60_000,
    timeLimitSeconds: 600,
    dimensions: [
      dimensionEntry("output", 50, 40, "5 fields"),
      dimensionEntry("prompt", 35, 80, "7 fields"),
      dimensionEntry("token_efficiency", 15, 100, "200 of 10,000 tokens"),
    ],
    weightedTotal: 63,
    fieldResults: [],
    promptFieldResults: [],
    mc: null,
    warnings: [],
    preview: false,
    evaluatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

console.log("explainField");
const fieldCases: Array<[string, FieldResult, string, string, string, string]> = [
  [
    "count_at_least below target",
    fieldResult({ kind: "count_at_least", target: 10, value: 4, score: 40 }),
    "partial",
    "4 of 10 required",
    "Full marks: 10 or more.",
    "40%",
  ],
  [
    "count_at_least at target",
    fieldResult({ kind: "count_at_least", target: 5, value: 5, score: 100 }),
    "full",
    "5 of 5 required",
    "Full marks: 5 or more.",
    "100%",
  ],
  [
    "count_at_most within limit",
    fieldResult({ kind: "count_at_most", target: 0, value: 0, score: 100 }),
    "full",
    "0 found (limit 0)",
    "Full marks: none found.",
    "100%",
  ],
  [
    "count_at_most over limit",
    fieldResult({ kind: "count_at_most", target: 0, value: 2, score: 50 }),
    "partial",
    "2 found (limit 0)",
    "Full marks: none found.",
    "50%",
  ],
  [
    "boolean present",
    fieldResult({ kind: "boolean", target: 1, value: true, score: 100 }),
    "full",
    "Present",
    "Full marks: the behaviour is present.",
    "100%",
  ],
  [
    "boolean absent",
    fieldResult({ kind: "boolean", target: 1, value: false, score: 0 }),
    "missed",
    "Absent",
    "Full marks: the behaviour is present.",
    "0%",
  ],
  [
    "not elicited",
    fieldResult({ elicited: false, score: null, evidence: "No occasion" }),
    "not_elicited",
    "Not elicited",
    "Excluded from the score; the task gave no occasion.",
    "—",
  ],
  [
    "no judgement recorded",
    fieldResult({ value: null, score: null }),
    "not_scored",
    "No judgement recorded",
    "Full marks: 10 or more.",
    "—",
  ],
];
for (const [label, result, state, measurement, fullMarks, scoreLabel] of fieldCases) {
  const explanation = explainField(result);
  assert(explanation.state === state, `explainField ${label}: state is ${state}`);
  assert(explanation.measurement === measurement, `explainField ${label}: measurement reads "${measurement}"`);
  assert(explanation.fullMarks === fullMarks, `explainField ${label}: full-marks rule reads "${fullMarks}"`);
  assert(explanation.scoreLabel === scoreLabel, `explainField ${label}: score reads ${scoreLabel}`);
}
assert(
  explainField(fieldResult({ kind: "count_at_least", target: 3, value: 1, score: 33.33333333333333 })).scoreLabel === "33.3%",
  "explainField formats a raw field score instead of printing its float",
);
const zeroTargetField = explainField(fieldResult({ kind: "count_at_least", target: 0, value: 1, score: 100 }));
assert(zeroTargetField.state === "full", "a zero-target count field is full marks at one");
assert(
  zeroTargetField.fullMarks === "Full marks: at least one.",
  "a zero-target count field states its effective target, not 'any count'",
);
assert(
  explainField(fieldResult({ kind: "count_at_least", target: 0, value: 0, score: 0 })).state === "missed",
  "a zero-target count field scores zero at zero, so it is not full marks",
);

console.log("explainScore");
const partial = explainScore(evaluationResult({}));
assert(partial.total !== null && close(partial.total, 63), "explainScore keeps the stored weighted total");
assert(partial.dimensions.length === 3, "explainScore explains every dimension that applies");
const deliverable = partial.dimensions.find((entry) => entry.dimension === "output");
assert(deliverable?.weightShare === 50, "the weight share is the configured 50%");
assert(deliverable !== undefined && close(deliverable.pointsEarned, 20), "points earned are score x weight share");
assert(deliverable !== undefined && close(deliverable.pointsAvailable, 30), "points available are the remainder of the weight");
assert(
  close(partial.earned + partial.available, 100),
  "earned plus available points account for the whole scale",
);
const advanced = explainScore(evaluationResult({
  weightedTotal: 100,
  dimensions: [
    dimensionEntry("output", 50, 100, "x"),
    dimensionEntry("prompt", 35, 100, "x"),
    dimensionEntry("token_efficiency", 15, 100, "x"),
  ],
}));
assert(close(advanced.total ?? 0, 100), "a full-marks-plus result keeps its total");
assert(close(advanced.earned, 100), "the earned points of the worked example reproduce its total");
const excluded = explainScore(evaluationResult({
  weightedTotal: 0,
  dimensions: [
    dimensionEntry("output", 50, null, "No rubric fields configured."),
    dimensionEntry("token_efficiency", 50, 0, "Used the whole limit"),
  ],
}));
assert(excluded.dimensions.length === 1, "a dimension with no score is excluded from the contribution table");
assert(close(excluded.dimensions[0]?.weightShare ?? 0, 100), "excluded weight is redistributed across the applicable dimensions");
assert(excluded.fullMarks.includes("100"), "the explanation states that full marks is 100");

console.log("explainScore states the Goal token usage (ADR-0044)");
const goalExplained = explainScore(evaluationResult({
  weightedTotal: 70,
  dimensions: [
    dimensionEntry("output", 50, 80, "4 fields"),
    dimensionEntry("prompt", 35, 80, "3 fields"),
    dimensionEntry("token_efficiency", 15, 50, "500 of 1,000 goal tokens (50% used)"),
  ],
}), { tokenGoal: 1_000 });
const tokenExplanation = goalExplained.dimensions.find((entry) => entry.dimension === "token_efficiency");
assert(
  tokenExplanation?.fullMarks === "Use at most 1,000 target tokens.",
  "the Token Efficiency full-marks line states the target",
);
assert(
  goalExplained.fullMarks.includes("1,000 target tokens"),
  "the overall full-marks sentence states the target",
);
const noGoalExplained = explainScore(evaluationResult({
  dimensions: [
    dimensionEntry("output", 50, 80, "4 fields"),
    dimensionEntry("prompt", 35, 80, "3 fields"),
    dimensionEntry("token_efficiency", 15, 50, "500 of 4,000 Session tokens (13% used)"),
  ],
}));
assert(
  noGoalExplained.dimensions.find((entry) => entry.dimension === "token_efficiency")?.fullMarks ===
    "Stay inside the Session token limit.",
  "without a goal the explanation keeps the historic Session-limit wording",
);
const renormalised = explainScore(evaluationResult({
  weightedTotal: 88.2,
  dimensions: [
    dimensionEntry("output", 50, 80, "x"),
    dimensionEntry("prompt", 35, 100, "x"),
    dimensionEntry("token_efficiency", 15, null, "No token usage reported."),
  ],
}));
assert(
  close(renormalised.earned, renormalised.total ?? 0),
  "the earned points reproduce the stored total when a dimension is excluded",
);
assert(
  close(renormalised.dimensions.reduce((sum, entry) => sum + entry.weightShare, 0), 100),
  "the weight shares of the applicable dimensions sum to 100 when another dimension is excluded",
);
assert(
  close(renormalised.earned + renormalised.available, 100),
  "earned plus available still account for the whole scale after renormalisation",
);

console.log("explainReportScore builds the report's three-column table (#178)");
// The stored dimension scores and weights are the only source: 31.3 of 45 is
// 14.1 points, 10 of 45 is 4.5, 100 of 10 is 10, and the three reproduce the
// stored 28.6 total.
function reportFields(count: number, dimension: "output" | "prompt"): FieldResult[] {
  return Array.from({ length: count }, (_entry, index) =>
    fieldResult({ key: `${dimension}_${index}`, dimension, weight: 1, value: 1, score: 100 }),
  );
}
const reportResult = evaluationResult({
  type: "conversation",
  tokens: { input: 200, output: 160, total: 360 },
  dimensions: [
    { ...dimensionEntry("output", 45, 31.3, "8 fields"), label: "Deliverable" },
    { ...dimensionEntry("prompt", 45, 10, "10 fields"), label: "Conversation" },
    dimensionEntry("token_efficiency", 10, 100, "360 of 20,000 goal tokens (2% used)"),
  ],
  fieldResults: reportFields(8, "output"),
  promptFieldResults: reportFields(10, "prompt"),
  weightedTotal: 28.6,
});
const reportScore = explainReportScore(reportResult, { tokenGoal: 20_000 });
assert(reportScore.rows.length === 3, "the table has one row per applicable scored dimension");
equal(
  reportScore.rows.map((row) => row.label),
  ["Deliverable", "Conversation", "Token Efficiency"],
  "each row carries the stored dimension label",
);
equal(
  reportScore.rows.map((row) => row.detail),
  ["8 fields", "10 fields", "360 of 20,000 target tokens"],
  "the dimension cell's faint sub-line is the field count or the target-token basis",
);
equal(
  reportScore.rows.map((row) => row.weightLabel),
  ["45%", "45%", "10%"],
  "the Weight column prints the dimension's applied weight share",
);
equal(
  reportScore.rows.map((row) => row.weightedLabel),
  ["14.1", "4.5", "10"],
  "the Weighted Score column prints the contribution (31.3/45 = 14.1 etc.)",
);
equal(
  reportScore.rows.map((row) => row.weightedOutOfLabel),
  ["45", "45", "10"],
  "the Weighted Score column shows the contribution out of the dimension weight",
);
assert(reportScore.totalLabel === "28.6", "the hero is the stored weighted total");
assert(reportScore.totalWeightLabel === "100%", "the totals row carries the whole applied weight");
assert(reportScore.totalOutOfLabel === "100", "the totals row shows the total out of 100");
assert(
  close(reportScore.rows.reduce((sum, row) => sum + row.points, 0), 28.6),
  "the unrounded weighted contributions reproduce the stored total",
);
const noGoalReport = explainReportScore(reportResult);
equal(
  noGoalReport.rows[2]?.detail,
  "360 of 20,000 goal tokens (2% used)",
  "without a pinned goal the Token Efficiency sub-line keeps the stored basis",
);

const excludedReport = explainReportScore(evaluationResult({
  weightedTotal: 80,
  dimensions: [
    dimensionEntry("output", 50, 80, "4 fields"),
    dimensionEntry("prompt", 35, 80, "3 fields"),
    dimensionEntry("token_efficiency", 15, null, "No token usage reported."),
  ],
  fieldResults: reportFields(4, "output"),
  promptFieldResults: reportFields(3, "prompt"),
  tokens: null,
}));
assert(excludedReport.rows.length === 2, "an unscored dimension stays out of the contribution table");
equal(
  excludedReport.rows.map((row) => row.weightLabel),
  ["58.8%", "41.2%"],
  "the remaining dimensions' shares are renormalised so the table still totals 100%",
);
assert(excludedReport.totalWeightLabel === "100%", "the renormalised table still totals 100%");

// A not-elicited (or unjudged) field never produced the dimension score, so the
// sub-line counts only the fields the aggregate used.
const partlyScored = explainReportScore(evaluationResult({
  dimensions: [dimensionEntry("output", 100, 50, "1 field")],
  fieldResults: [
    fieldResult({ key: "scored", score: 50 }),
    fieldResult({ key: "not-elicited", elicited: false, score: null }),
  ],
}));
equal(
  partlyScored.rows[0]?.detail,
  "1 field",
  "the field count covers only the fields that produced the dimension score",
);

const mcTable = explainReportScore(evaluationResult({
  type: "multiple_choice",
  weightedTotal: 100,
  dimensions: [dimensionEntry("output", 100, 100, "Selected the correct option.")],
  tokens: null,
}));
equal(
  mcTable.rows.map((row) => row.detail),
  ["Selected the correct option."],
  "a fieldless Multiple Choice dimension falls back to its stored basis",
);

console.log("legacy five-dimension results");
const retired = (dimension: string, weight: number): DimensionScore => ({
  dimension: dimension as Dimension,
  label: dimension === "time_spent" ? "Time Spent" : "Execution Time",
  score: 100,
  weight,
  applicable: true,
  basis: "retired",
});
const legacyResult = evaluationResult({
  weightedTotal: 70,
  dimensions: [...dimensions, retired("time_spent", 15), retired("execution_time", 10)],
});
assert(currentDimensions(legacyResult.dimensions).length === 3, "retired time dimensions are filtered from display");
assert(
  close(displayWeightedTotal(legacyResult), 90),
  "a legacy total is renormalised over the three current dimensions",
);
assert(
  close(explainScore(legacyResult).earned, 90),
  "a legacy score explanation matches the derived three-dimension total",
);

console.log("seeded defaults");
for (const type of ["open_ended", "multiple_choice", "conversation", "ordering"] as const) {
  const applicable = applicableDimensions(type);
  const sum = applicable.reduce((total, dimension) => total + DEFAULT_WEIGHTS[type][dimension], 0);
  assert(close(sum, 100), `${type} seeded defaults sum to 100 over applicable dimensions`);
  assert(validateWeights(type, DEFAULT_WEIGHTS[type]).ok, `${type} seeded defaults are valid`);
}
equalWeights(DEFAULT_WEIGHTS.open_ended, { output: 50, prompt: 35, token_efficiency: 15 }, "open-ended defaults are 50/35/15");
equalWeights(DEFAULT_WEIGHTS.multiple_choice, { output: 100, prompt: 0, token_efficiency: 0 }, "multiple choice defaults are 100 Output");
equalWeights(DEFAULT_WEIGHTS.conversation, { output: 45, prompt: 45, token_efficiency: 10 }, "conversation defaults are 45/45/10");
equalWeights(DEFAULT_WEIGHTS.ordering, { output: 100, prompt: 0, token_efficiency: 0 }, "ordering defaults are 100 Output");
assert(applicableDimensions("multiple_choice").join(",") === "output", "Multiple Choice applies Only Output Scoring");
assert(applicableDimensions("ordering").join(",") === "output", "Ordering applies Only Output Scoring");
assert(
  applicableDimensions("open_ended").join(",") === "output,prompt,token_efficiency",
  "Open-Ended applies all three dimensions",
);

console.log("validateWeights");
assert(validateWeights("open_ended", DEFAULT_WEIGHTS.open_ended).ok, "default open-ended weights are valid");
assert(
  !validateWeights("open_ended", { output: 50, prompt: 35, token_efficiency: 14 }).ok,
  "weights that do not sum to 100 are rejected",
);
assert(validateWeights("multiple_choice", DEFAULT_WEIGHTS.multiple_choice).ok, "default multiple-choice weights are valid");
assert(
  !validateWeights("multiple_choice", { output: 99, prompt: 0, token_efficiency: 0 }).ok,
  "Multiple Choice weights must total 100",
);

console.log("conversation instrument (ADR-0036, #59; ADR-0041)");
assert(
  applicableDimensions("conversation").length === 3,
  "Conversation applies to the three-dimension envelope",
);
assert(
  validateWeights("conversation", DEFAULT_WEIGHTS.conversation).ok,
  "the Conversation default weights are valid",
);
assert(
  !validateWeights("conversation", { output: 45, prompt: 45, token_efficiency: 9 }).ok,
  "Conversation weights must total 100",
);
const conversationField = field({
  key: "conv_goal_before_work",
  dimension: "prompt",
});
assert(
  conversationInstrumentError([conversationField], DEFAULT_WEIGHTS.conversation) === null,
  "a well-formed Conversation instrument passes the authoring contract",
);
assert(
  conversationInstrumentError(
    // A historical field object that still carries the retired Applies-to value at
    // runtime is just a field: the value neither authorises nor blocks it (#164).
    [Object.assign({}, conversationField, { elicitation: "conditional" }) as typeof conversationField],
    DEFAULT_WEIGHTS.conversation,
  ) === null,
  "the retired Applies-to value no longer appears in the authoring contract",
);
assert(
  conversationInstrumentError(
    [conversationField, { ...conversationField }],
    DEFAULT_WEIGHTS.conversation,
  ) !== null,
  "duplicate field keys are refused",
);
assert(
  conversationInstrumentError(
    [{ ...conversationField, key: "  " }],
    DEFAULT_WEIGHTS.conversation,
  ) !== null,
  "an empty field key is refused",
);
assert(
  conversationInstrumentError(
    [conversationField],
    { output: 45, prompt: 45, token_efficiency: 9 },
  ) !== null,
  "invalid dimension weights are refused",
);

console.log("Conversation with every Prompting field removed (#390)");
const zeroPromptFields = [
  field({ key: "del_brief", label: "Delivers the brief", kind: "boolean", target: 1, dimension: "output" }),
];
assert(
  conversationInstrumentError(zeroPromptFields, DEFAULT_WEIGHTS.conversation) === null,
  "a Conversation with zero Prompting fields and one Deliverable field passes the authoring contract",
);
const zeroPromptQuestion = {
  key: "zero-prompt",
  title: "Zero Prompting",
  fields: zeroPromptFields,
  dimensionWeights: DEFAULT_WEIGHTS.conversation,
  timeLimitSeconds: 600,
} as unknown as QuestionRecord;
const zeroPromptResult = scoreConversationAttempt({
  question: zeroPromptQuestion,
  session: { startedAt: "2026-01-01T00:00:00.000Z", modelId: "deepseek-flash", origin: "examinee" },
  turns: [{ id: 1, tokensTotal: 100, agentDurationMs: null }],
  verdicts: {
    del_brief: { value: true, elicited: true, evidence: "The brief is present.", overview: "Delivered." },
  },
  timeSpentMs: 1000,
  tokenBudget: 1000,
  now: "2026-01-01T00:01:00.000Z",
});
const zeroPromptDimension = zeroPromptResult.dimensions.find((entry) => entry.dimension === "prompt");
equal(
  zeroPromptDimension?.score,
  null,
  "the Prompting dimension is unscored when no Prompting fields are configured",
);
equal(
  zeroPromptDimension?.applicable,
  false,
  "an unscored Prompting dimension is not applicable to the weighted total",
);
equal(
  zeroPromptResult.weightedTotal,
  100,
  "the weighted total renormalises over Deliverable and Token Efficiency",
);
equal(
  zeroPromptResult.promptFieldResults.length,
  0,
  "no Prompting field results are invented for an empty Prompting instrument",
);

console.log("mcCorrectnessScore");
const options = [
  { id: 1, label: "A", text: "", isCorrect: false, sortOrder: 0 },
  { id: 2, label: "B", text: "", isCorrect: true, sortOrder: 1 },
  { id: 3, label: "C", text: "", isCorrect: false, sortOrder: 2 },
  { id: 4, label: "D", text: "", isCorrect: false, sortOrder: 3 },
];
assert(mcCorrectnessScore(options, [2]).score === 100, "single-select correct answer scores 100");
assert(mcCorrectnessScore(options, [3]).score === 0, "single-select wrong answer scores 0");
assert(mcCorrectnessScore(options, [2, 3]).score === 0, "single-select with extra selection scores 0");

const multi = [
  { id: 1, label: "A", text: "", isCorrect: true, sortOrder: 0 },
  { id: 2, label: "B", text: "", isCorrect: true, sortOrder: 1 },
  { id: 3, label: "C", text: "", isCorrect: false, sortOrder: 2 },
  { id: 4, label: "D", text: "", isCorrect: false, sortOrder: 3 },
];
assert(mcCorrectnessScore(multi, [1, 2]).score === 100, "multi-select all correct scores 100");
assert(close(mcCorrectnessScore(multi, [1]).score, 50), "multi-select partial scores partial credit");
assert(mcCorrectnessScore(multi, [1, 3]).score === 0, "multi-select negative marking cancels a correct pick");
assert(mcCorrectnessScore(multi, [1, 2, 3, 4]).score === 0, "selecting everything is penalised to zero");

console.log("zero_at_target rule (#203, ADR-0054)");
const zeroField = (target: number): RubricField => ({
  key: "defects",
  label: "Defects found",
  description: "Count distinct defects.",
  kind: "zero_at_target",
  target,
  weight: 1,
  dimension: "output",
  sortOrder: 0,
});
equal(fieldScore(zeroField(4), 0), 100, "zero occurrences score full marks");
equal(fieldScore(zeroField(4), 1), 75, "one occurrence costs a quarter of the target");
equal(fieldScore(zeroField(4), 2), 50, "two occurrences score half");
equal(fieldScore(zeroField(4), 3), 25, "three occurrences score a quarter");
equal(fieldScore(zeroField(4), 4), 0, "the target scores zero");
equal(fieldScore(zeroField(4), 9), 0, "values above the target floor at zero");
assert(Math.abs(fieldScore(zeroField(3), 1) - 100 * (1 - 1 / 3)) < 1e-9, "a non-square target keeps the linear curve");
assert(fieldMeetsTarget(zeroField(4), 0), "zero finds is the full-marks outcome");
assert(!fieldMeetsTarget(zeroField(4), 1), "a found defect is not full marks");
assert(fieldTargetError("zero_at_target", 4) === null, "a Zero at target field accepts a Target Value of 4");
assert(fieldTargetError("zero_at_target", 0) !== null, "a Zero at target field rejects a Target Value of 0");
assert(fieldTargetError("zero_at_target", -1) !== null, "a Zero at target field rejects a negative Target Value");
assert(
  conversationInstrumentError([zeroField(4)], { output: 100, prompt: 0, token_efficiency: 0 }) === null,
  "Ready accepts a well-formed Zero at target instrument",
);
assert(
  conversationInstrumentError([zeroField(0)], { output: 100, prompt: 0, token_efficiency: 0 }) !== null,
  "Ready refuses a Zero at target field with a zero Target Value",
);
// The retired rule keeps its curve and its zero target: the migration is safe
// because Count at most at target 0 and Zero at target at target 4 score the same.
const retiredMost = field({ kind: "count_at_most", target: 0 });
for (const value of [0, 1, 2, 3, 4, 5, 6, 7, 8]) {
  equal(
    fieldScore(zeroField(4), value),
    fieldScore(retiredMost, value),
    `Count at most at target 0 and Zero at target at 4 agree at ${value}`,
  );
}
assert(
  conversationInstrumentError([retiredMost], { output: 100, prompt: 0, token_efficiency: 0 }) === null,
  "a stored Count at most field still passes Ready",
);
const zeroExplanation = explainField({
  key: "defects",
  label: "Defects found",
  description: "Count distinct defects.",
  dimension: "output",
  kind: "zero_at_target",
  target: 4,
  weight: 1,
  value: 2,
  evidence: "Two defects.",
  score: 50,
  elicited: true,
});
equal(zeroExplanation.measurement, "2 found; zero at 4", "the report measures a Zero at target field in plain words");
equal(zeroExplanation.fullMarks, "Full marks: none found.", "the report states full marks as none found");

console.log("canonical scoring rules (#202)");
// One canonical definition owns the kinds, their labels and their validity: every
// consumer derives from it, and a consumer that goes back to hand-maintaining a
// list is caught here.
assert(FIELD_KINDS.length === Object.keys(SCORING_RULES).length, "every canonical rule is enumerated once");
assert(FIELD_KINDS.every((kind) => SCORING_RULES[kind].kind === kind), "each rule declares its own kind");
assert(FIELD_KINDS.every((kind) => isFieldKind(kind)), "each canonical kind validates");
assert(!isFieldKind("not_a_rule"), "an unknown kind is refused");
assert(
  AUTHORABLE_FIELD_KINDS.every((kind) => isAuthorableFieldKind(kind)),
  "every authorable kind validates for authoring",
);
assert(
  SCORING_TYPES.every(
    (option, index) =>
      option.value === AUTHORABLE_FIELD_KINDS[index] && option.label === SCORING_RULES[option.value].label,
  ),
  "the Scoring tab's options derive from the canonical rules",
);
assert(
  FIELD_KINDS.every((kind) => SCORING_TYPE_LABELS[kind] === SCORING_RULES[kind].label),
  "the label map derives from the canonical rules",
);
// #207: the retired rule stays readable and scorable forever but is never
// offered for authoring again; removing it must fail these assertions.
assert(!isAuthorableFieldKind("count_at_most"), "Count at most is retired from authoring");
assert(
  !AUTHORABLE_FIELD_KINDS.includes("count_at_most") &&
    !SCORING_TYPES.some((option) => option.value === "count_at_most"),
  "the Scoring tab no longer offers the retired rule",
);
assert(isFieldKind("count_at_most"), "a stored Count at most field is still a valid kind");
assert(SCORING_RULES.count_at_most.retired, "the canonical rule records its retired status");
assert(fieldTargetError("boolean", 999) === null, "a Yes/No field has no authored target to validate");
assert(fieldTargetError("count_at_least", -1) !== null, "a negative Target Value is refused");
assert(fieldTargetError("count_at_least", 0) === null, "a counted rule may currently author zero tolerance");
assert(
  fieldFullMarksText("boolean", 1) === "Full marks: the behaviour is present." &&
    fieldFullMarksText("count_at_least", 3) === "Full marks: 3 or more." &&
    fieldFullMarksText("count_at_most", 0) === "Full marks: none found.",
  "the report's full-marks sentence derives from the rule",
);
assert(
  fieldMeasurementText("boolean", 1, true) === "Present" &&
    fieldMeasurementText("count_at_least", 3, 2) === "2 of 3 required" &&
    fieldMeasurementText("count_at_most", 0, 1) === "1 found (limit 0)",
  "the report's measurement sentence derives from the rule",
);

// A consumer that hand-maintains its own kind list, labels or validity list
// fails this scan: the files below must derive from the canonical module.
const derivedConsumers = [
  "src/lib/types.ts",
  "src/lib/question-input.ts",
  "src/lib/question-config.ts",
  "src/lib/developer-material.ts",
  "src/lib/rubric-display.ts",
  "src/lib/score-explanation.ts",
  "src/lib/scoring.ts",
];
for (const relative of derivedConsumers) {
  const source = fs.readFileSync(path.join(process.cwd(), relative), "utf8");
  assert(
    source.includes('from "./scoring-rules"'),
    `${relative} derives its scoring rules from the canonical module`,
  );
  assert(
    !/"count_at_least"|"count_at_most"/.test(source),
    `${relative} does not hand-maintain a kind list`,
  );
}

// A consumer that re-implements a rule's label rather than deriving it also
// fails: the label strings may appear only in the canonical definition.
for (const kind of FIELD_KINDS) {
  const label = SCORING_RULES[kind].label;
  for (const relative of derivedConsumers) {
    const source = fs.readFileSync(path.join(process.cwd(), relative), "utf8");
    assert(
      !source.includes(`"${label}"`),
      `${relative} does not hand-maintain the "${label}" label`,
    );
  }
}

// The database check is the one intentional duplicate: SQL cannot be derived from
// TypeScript, so adding a rule needs a migration. This fails when they drift, and
// it reads the applied migration as well as the schema declaration.
const schemaSource = fs.readFileSync(path.join(process.cwd(), "src/lib/db/schema.ts"), "utf8");
const kindCheck = schemaSource.match(/rubric_fields_kind_check"\s*,\s*sql`([^`]+)`/);
assert(kindCheck !== null, "the database kind constraint is declared");
const migrationFiles = fs
  .readdirSync(path.join(process.cwd(), "drizzle"))
  .filter((name) => name.endsWith(".sql"))
  .sort();
const appliedKindConstraint = migrationFiles
  .map((name) => fs.readFileSync(path.join(process.cwd(), "drizzle", name), "utf8"))
  .filter((sql) => sql.includes("rubric_fields_kind_check"))
  .pop();
assert(appliedKindConstraint !== undefined, "a migration carries the database kind constraint");
for (const kind of FIELD_KINDS) {
  assert(
    (kindCheck?.[1] ?? "").includes(kind),
    `the database kind constraint carries the canonical "${kind}" value (a migration is needed when this fails)`,
  );
  assert(
    (appliedKindConstraint ?? "").includes(kind),
    `the applied migration carries the canonical "${kind}" value`,
  );
}

// The authored Behaviour values are taxonomy data, not a database check (#388):
// adding a behaviour must be a data change with no hand-written allowed-value
// migration. The schema declares no check and the migration history drops the
// retired hard-coded constraint.
assert(
  !schemaSource.includes("rubric_fields_behaviour_check"),
  "the database does not hard-code the taxonomy's behaviour values in a check (#388)",
);
const behaviourConstraintMigrations = migrationFiles
  .map((name) => fs.readFileSync(path.join(process.cwd(), "drizzle", name), "utf8"))
  .filter((sql) => sql.includes("rubric_fields_behaviour_check"));
assert(
  behaviourConstraintMigrations.some((sql) => sql.includes('DROP CONSTRAINT "rubric_fields_behaviour_check"')),
  "the retired hard-coded behaviour check is dropped by a migration (#388)",
);
for (const behaviour of AUTHORED_FIELD_BEHAVIOURS) {
  assert(
    typeof behaviour === "string" && behaviour.length > 0,
    "the canonical authored Behaviour values remain taxonomy data",
  );
}

// The canonical full-marks and short-of-full-marks values agree with the curve for
// every rule: the judge seams and the offline parity tests use them.
for (const kind of FIELD_KINDS) {
  const target = kind === "boolean" ? 1 : kind === "zero_at_target" || kind === "count_at_most" ? 4 : 3;
  assert(
    fieldMeetsTarget({ kind, target }, fullMarksFieldValue(kind, target)),
    `the canonical full-marks value scores full marks for ${kind}`,
  );
  assert(
    !fieldMeetsTarget({ kind, target }, shortOfFullMarksFieldValue(kind, target)),
    `the canonical short-of-full-marks value misses full marks for ${kind}`,
  );
}
});
