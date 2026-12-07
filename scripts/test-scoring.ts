/**
 * Deterministic unit tests for the shared scoring engine.
 * Run with: npm run test:scoring
 */

import {
  aggregateFields,
  applicableDimensions,
  bandOf,
  conversationInstrumentError,
  executionTimeScore,
  fieldResultsFor,
  fieldScore,
  timeSpentScore,
  tokenEfficiencyScore,
  validateWeights,
  weightedTotalFrom,
  dimensionEntry,
} from "../src/lib/scoring";
import { mcCorrectnessScore } from "../src/lib/engine/multiple-choice-scoring";
import { explainField, explainScore } from "../src/lib/score-explanation";
import { DEFAULT_WEIGHTS, type EvaluationResult, type FieldResult, type RubricField } from "../src/lib/types";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

function close(actual: number | null, expected: number, tolerance = 0.05): boolean {
  return actual !== null && Math.abs(actual - expected) <= tolerance;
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

console.log("timeSpentScore");
assert(close(timeSpentScore(0, 600).score, 100), "instant submission scores 100");
assert(close(timeSpentScore(300_000, 600).score, 100), "half the limit scores 100");
assert(close(timeSpentScore(450_000, 600).score, 50), "three quarters of the limit scores 50");
assert(close(timeSpentScore(600_000, 600).score, 0), "using the whole limit scores 0");

console.log("tokenEfficiencyScore");
assert(close(tokenEfficiencyScore({ input: 300, output: 200, total: 500 }, 1000).score, 100), "under budget scores 100");
assert(close(tokenEfficiencyScore({ input: 1000, output: 1000, total: 2000 }, 1000).score, 50), "double budget scores 50");
assert(tokenEfficiencyScore(null, 1000).score === null, "missing token usage is not scored");

console.log("executionTimeScore");
assert(close(executionTimeScore(20_000, 40_000).score, 100), "half the execution budget scores 100");
assert(close(executionTimeScore(30_000, 40_000).score, 50), "three quarters of the execution budget scores 50");
assert(executionTimeScore(null, 40_000).score === null, "missing execution time is not scored");

console.log("weightedTotalFrom");
const dimensions = [
  dimensionEntry("output", 35, 80, "x"),
  dimensionEntry("prompt", 25, 100, "x"),
  dimensionEntry("token_efficiency", 15, 100, "x"),
  dimensionEntry("time_spent", 15, 50, "x"),
  dimensionEntry("execution_time", 10, 100, "x"),
];
assert(close(weightedTotalFrom(dimensions), 85.5), "weighted total across all five dimensions");
const mcDimensions = [dimensionEntry("output", 80, 0, "x"), dimensionEntry("time_spent", 20, 100, "x")];
assert(close(weightedTotalFrom(mcDimensions), 20), "multiple choice weighted total uses only applicable dimensions");
assert(
  weightedTotalFrom([dimensionEntry("output", 100, null, "x")]) === null,
  "no applicable scored dimension yields null total",
);

console.log("bandOf");
assert(bandOf(59.9) === "Developing", "below 60 is Developing");
assert(bandOf(60) === "Proficient", "60 is Proficient");
assert(bandOf(79.9) === "Proficient", "below 80 is Proficient");
assert(bandOf(80) === "Advanced", "80 is Advanced");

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
      dimensionEntry("output", 35, 28.3, "5 fields"),
      dimensionEntry("prompt", 35, 28.6, "7 fields"),
      dimensionEntry("token_efficiency", 10, 100, "200 of 10,000 tokens"),
      dimensionEntry("time_spent", 10, 100, "1m 00s of a 10m 00s limit"),
      dimensionEntry("execution_time", 10, 100, "20s of a 40s budget"),
    ],
    weightedTotal: 49.9,
    band: "Developing",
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
assert(partial.total !== null && close(partial.total, 49.9), "explainScore keeps the stored weighted total");
assert(partial.band === "Developing", "explainScore keeps the stored band");
assert(partial.dimensions.length === 5, "explainScore explains every dimension that applies");
const deliverable = partial.dimensions.find((entry) => entry.dimension === "output");
assert(deliverable?.weightShare === 35, "the weight share is the configured 35%");
assert(deliverable !== undefined && close(deliverable.pointsEarned, 9.9), "points earned are score x weight share");
assert(deliverable !== undefined && close(deliverable.pointsAvailable, 25.1), "points available are the remainder of the weight");
assert(
  close(partial.earned + partial.available, 100),
  "earned plus available points account for the whole scale",
);
assert(
  partial.nextBand?.band === "Proficient" && close(partial.nextBand.pointsNeeded, 10.1),
  "the next band names the points still needed",
);
const advanced = explainScore(evaluationResult({
  weightedTotal: 85.5,
  band: "Advanced",
  dimensions: [
    dimensionEntry("output", 35, 80, "x"),
    dimensionEntry("prompt", 25, 100, "x"),
    dimensionEntry("token_efficiency", 15, 100, "x"),
    dimensionEntry("time_spent", 15, 50, "x"),
    dimensionEntry("execution_time", 10, 100, "x"),
  ],
}));
assert(close(advanced.total ?? 0, 85.5), "a full-marks-plus result keeps its total");
assert(close(advanced.earned, 85.5), "the earned points of the worked example reproduce its total");
assert(advanced.nextBand === null, "Advanced is the highest band, so no next-band gap is given");
const excluded = explainScore(evaluationResult({
  weightedTotal: 0,
  band: "Developing",
  dimensions: [
    dimensionEntry("output", 100, null, "No rubric fields configured."),
    dimensionEntry("time_spent", 100, 0, "Used the whole limit"),
  ],
}));
assert(excluded.dimensions.length === 1, "a dimension with no score is excluded from the contribution table");
assert(close(excluded.dimensions[0]?.weightShare ?? 0, 100), "excluded weight is redistributed across the applicable dimensions");
assert(excluded.nextBand?.band === "Proficient" && close(excluded.nextBand.pointsNeeded, 60), "a zero total needs the whole next band");
assert(excluded.fullMarks.includes("100"), "the explanation states that full marks is 100");
const renormalised = explainScore(evaluationResult({
  weightedTotal: 83.9,
  band: "Advanced",
  dimensions: [
    dimensionEntry("output", 35, 80, "x"),
    dimensionEntry("prompt", 25, 100, "x"),
    dimensionEntry("token_efficiency", 15, 100, "x"),
    dimensionEntry("time_spent", 15, 50, "x"),
    dimensionEntry("execution_time", 10, null, "No execution timing reported."),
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

console.log("validateWeights");
assert(validateWeights("open_ended", { output: 35, prompt: 25, token_efficiency: 15, time_spent: 15, execution_time: 10 }).ok, "default open-ended weights are valid");
assert(!validateWeights("open_ended", { output: 35, prompt: 25, token_efficiency: 15, time_spent: 15, execution_time: 9 }).ok, "weights that do not sum to 100 are rejected");
assert(validateWeights("multiple_choice", { output: 80, prompt: 0, token_efficiency: 0, time_spent: 20, execution_time: 0 }).ok, "default multiple-choice weights are valid");

console.log("conversation instrument (ADR-0036, #59)");
assert(
  applicableDimensions("conversation").length === 5,
  "Conversation applies to the five-dimension envelope",
);
assert(
  validateWeights("conversation", DEFAULT_WEIGHTS.conversation).ok,
  "the Conversation default weights are valid",
);
assert(
  !validateWeights("conversation", { output: 35, prompt: 35, token_efficiency: 10, time_spent: 0, execution_time: 10 }).ok,
  "Conversation weights must total 100",
);
const conversationField = field({
  key: "conv_goal_before_work",
  dimension: "prompt",
  elicitation: "required",
  sourceRef: "4d-indicators@2025#9",
});
assert(
  conversationInstrumentError([conversationField], DEFAULT_WEIGHTS.conversation) === null,
  "a well-formed Conversation instrument passes the authoring contract",
);
assert(
  conversationInstrumentError(
    [{ ...conversationField, elicitation: undefined }],
    DEFAULT_WEIGHTS.conversation,
  ) !== null,
  "a Conversation field without elicitation is refused",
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
    { output: 35, prompt: 35, token_efficiency: 10, time_spent: 0, execution_time: 10 },
  ) !== null,
  "invalid dimension weights are refused",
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

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
