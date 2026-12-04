/**
 * Unit tests for admin question input parsing: multi-select answer keys,
 * question-type conversion and validation rules.
 * Run with: npm run test:questions
 */

import { parseQuestionBody } from "../src/lib/question-input";
import type { DimensionWeights, McOption, QuestionRecord, RubricField } from "../src/lib/types";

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

const openWeights: DimensionWeights = {
  output: 35,
  prompt: 25,
  token_efficiency: 15,
  time_spent: 15,
  execution_time: 10,
};
const mcWeights: DimensionWeights = { output: 80, prompt: 0, token_efficiency: 0, time_spent: 20, execution_time: 0 };

const outputField: RubricField = {
  key: "risks_identified",
  label: "Risks identified",
  description: "Count risks",
  kind: "count_at_least",
  target: 10,
  weight: 1,
  dimension: "output",
  sortOrder: 0,
};

const options = (correct: number[]): { label: string; text: string; isCorrect: boolean }[] =>
  ["A", "B", "C", "D"].map((label, index) => ({ label, text: `Option ${label}`, isCorrect: correct.includes(index) }));

const mcRecord: QuestionRecord = {
  id: 1,
  key: "mc-question",
  functionId: 1,
  functionSlug: "it",
  functionName: "IT",
  title: "MC question",
  type: "multiple_choice",
  statement: "Pick the correct options from the list below.",
  materials: [],
  materialAssets: [],
  desiredAnswer: "A and C are correct.",
  timeLimitSeconds: 180,
  nRuns: 1,
  dimensionWeights: mcWeights,
  capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: false },
  maxAttempts: 1,
  attemptAggregation: "highest",
  configHash: "hash",
  archived: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  fields: [],
  options: options([0, 2]).map(
    (option, index): McOption => ({ id: index + 1, label: option.label, text: option.text, isCorrect: option.isCorrect, sortOrder: index }),
  ),
  configuration: null,
  configurationVersion: null,
  material: null,
};

const openRecord: QuestionRecord = {
  ...mcRecord,
  key: "open-question",
  title: "Open question",
  type: "open_ended",
  timeLimitSeconds: 600,
  dimensionWeights: openWeights,
  fields: [outputField],
  options: [],
};

console.log("multiple choice authoring");
const multi = parseQuestionBody({
  title: "Multi select",
  functionId: 3,
  type: "multiple_choice",
  statement: "Select all options that apply to this question.",
  timeLimitSeconds: 180,
  dimensionWeights: mcWeights,
  options: options([0, 2]),
});
assert(multi.ok, "multi-select question parses");
if (multi.ok) {
  assert(multi.value.options?.filter((option) => option.isCorrect).length === 2, "both correct options are preserved");
  assert(multi.value.fields.length === 0, "multiple choice questions have no rubric fields");
}

const noCorrect = parseQuestionBody({
  title: "No correct",
  functionId: 3,
  type: "multiple_choice",
  statement: "Select all options that apply to this question.",
  timeLimitSeconds: 180,
  dimensionWeights: mcWeights,
  options: options([]),
});
assert(!noCorrect.ok, "an answer key with no correct option is rejected");

const oneCorrect = parseQuestionBody({
  title: "Single select",
  functionId: 3,
  type: "multiple_choice",
  statement: "Choose the best option from the list below.",
  timeLimitSeconds: 180,
  dimensionWeights: mcWeights,
  options: options([1]),
});
assert(oneCorrect.ok, "single-select question parses");

console.log("question type conversion");
const toMc = parseQuestionBody(
  { type: "multiple_choice", dimensionWeights: mcWeights, options: options([0, 1]) },
  openRecord,
);
assert(toMc.ok, "open-ended → multiple choice conversion parses");
if (toMc.ok) {
  assert(toMc.value.type === "multiple_choice", "converted type is multiple_choice");
  assert(toMc.value.fields.length === 0, "conversion clears open-ended rubric fields for scoring");
  assert((toMc.value.options ?? []).filter((option) => option.isCorrect).length === 2, "conversion keeps the new answer key");
}

const toOpen = parseQuestionBody(
  { type: "open_ended", dimensionWeights: openWeights, fields: [{ label: "New metric", kind: "count_at_least", target: 3, weight: 1, dimension: "output" }] },
  mcRecord,
);
assert(toOpen.ok, "multiple choice → open-ended conversion parses");
if (toOpen.ok) {
  assert(toOpen.value.type === "open_ended", "converted type is open_ended");
  assert(toOpen.value.fields.length === 1, "conversion keeps the supplied rubric fields");
  assert(toOpen.value.options === undefined, "open-ended questions carry no answer options");
}

console.log("guards");
const badType = parseQuestionBody({ type: "essay", title: "Nope", functionId: 1, statement: "This should be rejected." });
assert(!badType.ok, "unknown question types are rejected");
const badWeights = parseQuestionBody(
  { title: "Bad weights", functionId: 1, type: "open_ended", statement: "This should be rejected.", dimensionWeights: { output: 10 } },
);
assert(!badWeights.ok, "weights that do not sum to 100 are rejected on conversion");
const badRuns = parseQuestionBody({ title: "Runs", functionId: 1, type: "multiple_choice", statement: "Test the runs clamp ok.", nRuns: 99, dimensionWeights: mcWeights, options: options([0]) }, mcRecord);
assert(badRuns.ok && badRuns.value.nRuns === 5, "repeat count is clamped to 5");

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
