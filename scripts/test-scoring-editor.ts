/**
 * Unit tests for the Scoring-tab authoring logic: the Dimension weight
 * allocation ruler and the documented instrument library.
 *
 * Run with: npm run test:scoring-editor
 */

import {
  displayWidths,
  formatWeight,
  fourDGroupOf,
  groupInstrumentFields,
  mergeLibraryFields,
  moveWeightBoundary,
  nudgeWeightBoundary,
  normaliseWeightTotal,
  weightTotal,
} from "../src/lib/scoring-editor";
import type { Dimension, DimensionWeights } from "../src/lib/types";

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

function equal(actual: unknown, expected: unknown, message: string): void {
  assert(
    JSON.stringify(actual) === JSON.stringify(expected),
    `${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`,
  );
}

const FIVE: Dimension[] = ["output", "prompt", "token_efficiency", "time_spent", "execution_time"];
const MC: Dimension[] = ["output", "time_spent"];
const conversation: DimensionWeights = { output: 35, prompt: 35, token_efficiency: 10, time_spent: 10, execution_time: 10 };

// ---------------------------------------------------------------------------
console.log("weight totals and display widths");
equal(weightTotal(conversation, FIVE), 100, "five-dimension total is 100");
equal(weightTotal({ ...conversation }, MC), 45, "only applicable dimensions contribute");
equal(weightTotal({ output: 0, prompt: 0, token_efficiency: 0, time_spent: 0, execution_time: 0 }, FIVE), 0, "all-zero total is zero");

equal(displayWidths(conversation, FIVE), [35, 35, 10, 10, 10], "a 100 total maps straight to widths");
equal(
  displayWidths({ output: 40, prompt: 30, token_efficiency: 10, time_spent: 10, execution_time: 10 }, FIVE),
  [40, 30, 10, 10, 10],
  "widths follow stored values",
);
const legacyWidths = displayWidths({ ...conversation, output: 50, prompt: 50 }, FIVE);
assert(Math.abs(legacyWidths.reduce((sum, value) => sum + value, 0) - 100) < 0.001, "a non-100 stored total is normalised for display");
const zeroWidths = displayWidths({ output: 0, prompt: 0, token_efficiency: 0, time_spent: 0, execution_time: 0 }, FIVE);
assert(zeroWidths.every((width) => Math.abs(width - 20) < 0.001), "an all-zero total renders equal shares");
equal(displayWidths(conversation, []), [], "no applicable dimensions renders no widths");

// ---------------------------------------------------------------------------
console.log("moving a boundary");
const moved = moveWeightBoundary(conversation, FIVE, 0, 45);
equal(moved.output, 45, "moving the first boundary sets the left dimension");
equal(moved.prompt, 25, "the right neighbour gives up exactly the traded weight");
equal(weightTotal(moved, FIVE), 100, "paired trading preserves the applicable total");
equal(
  [moved.token_efficiency, moved.time_spent, moved.execution_time],
  [10, 10, 10],
  "distant dimensions are untouched",
);

const clampedLeft = moveWeightBoundary(conversation, FIVE, 0, -50);
equal([clampedLeft.output, clampedLeft.prompt], [0, 70], "the boundary cannot go below zero");
const clampedRight = moveWeightBoundary(conversation, FIVE, 0, 500);
equal([clampedRight.output, clampedRight.prompt], [70, 0], "the boundary cannot pass the pair sum");
const rounded = moveWeightBoundary(conversation, FIVE, 0, 37.6);
equal([rounded.output, rounded.prompt], [38, 32], "moves step in whole percentages");
equal(weightTotal(rounded, FIVE), 100, "rounding preserves the total");

const lastBoundary = moveWeightBoundary(conversation, FIVE, 3, 4);
equal([lastBoundary.time_spent, lastBoundary.execution_time], [4, 16], "the final boundary trades the last pair");
equal(weightTotal(lastBoundary, FIVE), 100, "the final pair also preserves the total");

const zeroSide = moveWeightBoundary({ ...conversation, token_efficiency: 0, time_spent: 10 }, FIVE, 2, 7);
equal([zeroSide.token_efficiency, zeroSide.time_spent], [7, 3], "a boundary beside a zero dimension still trades with its pair");
equal(zeroSide.prompt, 35, "trading beside a zero dimension leaves the other dimensions alone");
const noMove = moveWeightBoundary(conversation, FIVE, 4, 10);
equal(noMove, conversation, "an out-of-range boundary is a no-op");

// ---------------------------------------------------------------------------
console.log("normalising an invalid stored total");
const balanced = normaliseWeightTotal({ ...conversation, output: 40, prompt: 40 }, FIVE);
equal(weightTotal(balanced, FIVE), 100, "a non-100 envelope is rescaled to 100");
equal(balanced.output, balanced.prompt, "equal shares stay equal when the total is rescaled");
const legacyTotal = normaliseWeightTotal(
  { output: 50, prompt: 50, token_efficiency: 0, time_spent: 0, execution_time: 0 },
  FIVE,
);
equal(weightTotal(legacyTotal, FIVE), 100, "a partial envelope balances across every applicable Dimension");
equal(legacyTotal.time_spent, 0, "a zero-weight Dimension stays at zero");
const zeroEnvelope = normaliseWeightTotal(
  { output: 0, prompt: 0, token_efficiency: 0, time_spent: 0, execution_time: 0 },
  FIVE,
);
equal(weightTotal(zeroEnvelope, FIVE), 100, "an all-zero envelope balances to equal shares");
equal(normaliseWeightTotal(conversation, []), conversation, "no applicable Dimensions leaves the weights alone");

console.log("keyboard nudges and formatting");
equal(nudgeWeightBoundary(conversation, FIVE, 0, 1).output, 36, "a nudge moves the boundary one point");
equal(nudgeWeightBoundary(conversation, FIVE, 0, 5).output, 40, "a shifted nudge moves five points");
equal(nudgeWeightBoundary(conversation, FIVE, 0, -100).output, 0, "a nudge clamps at zero");
equal(nudgeWeightBoundary(conversation, FIVE, 0, 1).prompt, 34, "a nudge trades with the pair partner");
equal(formatWeight(35), "35", "whole percentages format without a decimal");
equal(formatWeight(12.5), "12.5", "legacy decimal weights keep one decimal");
equal(formatWeight(12.5001), "12.5", "formatting is stable for floating point noise");
equal(formatWeight(Number.NaN), "0", "a non-number formats as zero");

// ---------------------------------------------------------------------------
console.log("4D grouping from pinned source references");
equal(fourDGroupOf("4d-indicators@2025#1"), "Description", "indicator 1 is Description");
equal(fourDGroupOf("4d-indicators@2025#8"), "Description", "indicator 8 is Description");
equal(fourDGroupOf("4d-indicators@2025#9"), "Delegation", "indicator 9 is Delegation");
equal(fourDGroupOf("4d-indicators@2025#15"), "Delegation", "indicator 15 is Delegation");
equal(fourDGroupOf("4d-indicators@2025#16"), "Discernment", "indicator 16 is Discernment");
equal(fourDGroupOf("4d-indicators@2025#20"), "Discernment", "indicator 20 is Discernment");
equal(fourDGroupOf("4d-indicators@2025#21"), "Diligence", "indicator 21 is Diligence");
equal(fourDGroupOf("4d-indicators@2025#23"), "Diligence", "indicator 23 is Diligence");
equal(fourDGroupOf("self-designed+4d-indicators@2025#13,#17"), "Delegation", "a multi-indicator reference groups by its first");
equal(fourDGroupOf("case-specific"), "Case-specific", "a case-specific field has no 4D group");
equal(fourDGroupOf(null), "Case-specific", "a field without provenance has no 4D group");
equal(fourDGroupOf("4d-indicators@2025#99"), "Case-specific", "an unknown indicator falls back to case-specific");

// ---------------------------------------------------------------------------
console.log("grouping a documented catalogue");
const catalogue = [
  { key: "conv_goal_before_work", dimension: "prompt" as const, sourceRef: "4d-indicators@2025#9" },
  { key: "conv_audience", dimension: "prompt" as const, sourceRef: "4d-indicators@2025#1" },
  { key: "conv_questions_reasoning", dimension: "prompt" as const, sourceRef: "4d-indicators@2025#17" },
  { key: "conv_sensitive_data", dimension: "prompt" as const, sourceRef: "4d-indicators@2025#21" },
  { key: "del_required_facts", dimension: "output" as const, sourceRef: "case-specific" },
];
const groups = groupInstrumentFields(catalogue, "conversation");
equal(
  groups.map((group) => group.key),
  ["Description", "Delegation", "Discernment", "Diligence", "Case-specific"],
  "conversation groups render in 4D order with case-specific last",
);
equal(groups[0].fields.map((field) => field.key), ["conv_audience"], "Description holds indicator 1–8 fields");
equal(groups[4].fields.map((field) => field.key), ["del_required_facts"], "case-specific holds Deliverable checks");
const openGroups = groupInstrumentFields([{ key: "prompt_context", dimension: "prompt" as const, sourceRef: null }], "open_ended");
equal(openGroups.length, 1, "open-ended offers one library group");
equal(openGroups[0].key, "Prompt elements", "open-ended group is labelled Prompt elements");
equal(groupInstrumentFields([], "conversation"), [], "an empty catalogue renders no groups");

// ---------------------------------------------------------------------------
console.log("merging library fields into the current rubric");
const current = [
  { key: "conv_audience", label: "Defines the audience" },
  { label: "New blank field" },
];
const incoming = [
  { key: "conv_audience", label: "Defines the audience" },
  { key: "conv_example", label: "Provides an example" },
  { key: "conv_sequence", label: "Sequences the request" },
];
const merged = mergeLibraryFields(current, incoming);
equal(merged.added, ["conv_example", "conv_sequence"], "new catalogue keys are appended in order");
equal(merged.skipped, ["conv_audience"], "a key already in scoring is skipped");
equal(merged.fields.map((field) => field.key ?? ""), ["conv_audience", "", "conv_example", "conv_sequence"], "existing fields lead the merged list");
equal(current.length, 2, "merge does not mutate the current list");
const unchanged = mergeLibraryFields(current, [{ key: "conv_audience", label: "Defines the audience" }]);
equal(unchanged.added, [], "re-adding an included field adds nothing");

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
