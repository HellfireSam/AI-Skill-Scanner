/**
 * Unit tests for the Rubric Field display words (#121): the Scoring type
 * wording and the source-reference plain-text mapping.
 *
 * Run with: npm run test:rubric-display
 */

import {
  SCORING_TYPE_LABELS,
  SCORING_TYPES,
  normaliseFieldTarget,
  normaliseSourceRef,
  scoringTypeSummary,
  sourceRefText,
} from "../src/lib/rubric-display";

let passed = 0;
let failed = 0;

function equal(actual: unknown, expected: unknown, message: string): void {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
  }
}

// ---------------------------------------------------------------------------
console.log("Scoring type wording");
equal(SCORING_TYPE_LABELS.boolean, "Yes / No", "boolean reads Yes / No");
equal(SCORING_TYPE_LABELS.count_at_least, "Count at least", "count_at_least reads Count at least");
equal(SCORING_TYPE_LABELS.count_at_most, "Count at most", "count_at_most reads Count at most");
equal(
  SCORING_TYPES.map((entry) => entry.value),
  ["boolean", "count_at_least", "count_at_most"],
  "the select offers Yes / No first, then the two count types",
);
equal(scoringTypeSummary("boolean", 1), "Yes / No", "a Yes/No row summary never shows a target");
equal(scoringTypeSummary("count_at_least", 3), "Count ≥ 3", "Count at least reads with ≥ and its target");
equal(scoringTypeSummary("count_at_most", 0), "Count ≤ 0", "Count at most reads with ≤ and its target");
equal(normaliseFieldTarget("boolean", 7), 1, "a Yes/No target is normalised to 1");
equal(normaliseFieldTarget("count_at_least", 7), 7, "a count target is preserved");
equal(normaliseFieldTarget("count_at_most", 0), 0, "a zero count target is preserved");

// ---------------------------------------------------------------------------
console.log("4D source references at every group boundary");
equal(sourceRefText("4d-indicators@2025#1"), "Anthropic's 4D Framework · Description #1", "indicator 1 is Description");
equal(sourceRefText("4d-indicators@2025#8"), "Anthropic's 4D Framework · Description #8", "indicator 8 is the last Description");
equal(sourceRefText("4d-indicators@2025#9"), "Anthropic's 4D Framework · Delegation #9", "indicator 9 is the first Delegation");
equal(sourceRefText("4d-indicators@2025#15"), "Anthropic's 4D Framework · Delegation #15", "indicator 15 is the last Delegation");
equal(sourceRefText("4d-indicators@2025#16"), "Anthropic's 4D Framework · Discernment #16", "indicator 16 is the first Discernment");
equal(sourceRefText("4d-indicators@2025#20"), "Anthropic's 4D Framework · Discernment #20", "indicator 20 is the last Discernment");
equal(sourceRefText("4d-indicators@2025#21"), "Anthropic's 4D Framework · Diligence #21", "indicator 21 is the first Diligence");
equal(sourceRefText("4d-indicators@2025#24"), "Anthropic's 4D Framework · Diligence #24", "indicator 24 is the last Diligence");

console.log("named source references and combinations");
equal(sourceRefText("case-specific"), "This case's brief", "case-specific reads This case's brief");
equal(sourceRefText("self-designed"), "Self-designed", "self-designed reads Self-designed");
equal(
  sourceRefText("self-designed+4d-indicators@2025#9"),
  "Self-designed + Anthropic's 4D Framework · Delegation #9",
  "a self-designed + 4D reference joins with +",
);
equal(
  sourceRefText("case-specific+4d-indicators@2025#11"),
  "This case's brief + Anthropic's 4D Framework · Delegation #11",
  "a case-specific + 4D reference joins with +",
);
equal(
  sourceRefText("4d-indicators@2025#13,#17"),
  "Anthropic's 4D Framework · Delegation #13 + Anthropic's 4D Framework · Discernment #17",
  "several cited indicators map individually and join with +",
);
equal(
  sourceRefText("`4d-indicators@2025#23`"),
  "Anthropic's 4D Framework · Diligence #23",
  "a backtick-wrapped reference reads in words",
);
equal(sourceRefText(""), "", "a blank reference stays blank");
equal(sourceRefText(null), "", "an absent reference stays blank");

console.log("plain-word storage is the current form (#166)");
equal(
  sourceRefText("Anthropic's 4D Framework · Delegation #9"),
  "Anthropic's 4D Framework · Delegation #9",
  "a stored plain-word reference reads as itself",
);
equal(sourceRefText("This case's brief"), "This case's brief", "a stored case-brief reference reads as itself");
equal(sourceRefText("Self-designed"), "Self-designed", "a stored self-designed reference reads as itself");
equal(
  sourceRefText("Self-designed + Anthropic's 4D Framework · Delegation #13"),
  "Self-designed + Anthropic's 4D Framework · Delegation #13",
  "a stored joined combination reads as itself",
);
equal(
  sourceRefText("Anthropic's 4D Framework · Discernment #16 + Anthropic's 4D Framework · Diligence #23"),
  "Anthropic's 4D Framework · Discernment #16 + Anthropic's 4D Framework · Diligence #23",
  "a stored multi-indicator combination reads as itself",
);
equal(
  sourceRefText("anthropic's 4d framework · delegation #13"),
  "Anthropic's 4D Framework · Delegation #13",
  "the stored wording is read canonically",
);

console.log("migrating a legacy value into the stored plain-word form (#166)");
equal(
  normaliseSourceRef("self-designed+4d-indicators@2025#13"),
  "Self-designed + Anthropic's 4D Framework · Delegation #13",
  "the stored form migrates a legacy combination to joined plain words",
);
equal(
  normaliseSourceRef("`4d-indicators@2025#23`"),
  "Anthropic's 4D Framework · Diligence #23",
  "the stored form migrates a backticked legacy reference",
);
equal(
  normaliseSourceRef("Anthropic's 4D Framework · Delegation #9"),
  "Anthropic's 4D Framework · Delegation #9",
  "the stored form leaves an already-plain reference unchanged",
);
equal(normaliseSourceRef(""), null, "a blank reference stores as null");
equal(normaliseSourceRef(null), null, "an absent reference stores as null");

console.log("unknown references fall back to raw text");
equal(sourceRefText("4d-indicators@2025#99"), "4d-indicators@2025#99", "an out-of-range indicator stays raw");
equal(sourceRefText("legacy-catalogue#2"), "legacy-catalogue#2", "an unrecognised reference stays raw");
equal(
  sourceRefText("case-specific+legacy-catalogue#2"),
  "This case's brief + legacy-catalogue#2",
  "an unknown half of a combination stays raw while the known half reads in words",
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
