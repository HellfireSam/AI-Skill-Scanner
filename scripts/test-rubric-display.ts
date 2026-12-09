/**
 * Unit tests for the Rubric Field display words (#121), the Session report's
 * redesigned field evidence (#180) and its single-track peer comparison.
 *
 * The presentation helpers are pure, and the shipping report components are
 * rendered through `react-dom/server` so the historical-degradation contract is
 * proven without a database, browser or network: a stored field without the
 * protocol-v4 commentary shows only the evidence it stored, while a live field
 * renders Instructions → Scoring Criteria → counted evidence → Feedback.
 *
 * Run with: npm run test:rubric-display
 */

import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SCORING_TYPE_LABELS,
  SCORING_TYPES,
  fieldScoringRule,
  normaliseFieldTarget,
  normaliseSourceRef,
  relatedCourses,
  sourceRefText,
} from "../src/lib/rubric-display";
import { scoringRuleHint } from "../src/lib/scoring-rules";
import { peerTrackFor } from "../src/lib/peer-comparison";
import { RubricFieldEditor } from "../src/components/config/RubricFieldEditor";
import { WeightsSection } from "../src/components/config/scoring/WeightsSection";
import { RubricSection } from "../src/components/config/scoring/RubricSection";
import {
  ReportFieldBreakdown,
  REPORT_BREAKDOWN_SUBTITLE,
  reportBreakdownTitle,
  reportDimensionName,
  type ReportFieldBreakdownVariant,
} from "../src/components/report/ReportFieldEvidence";
import { PeerComparisonTrack } from "../src/components/report/PeerComparisonTrack";
import { ReportScorePlate } from "../src/components/report/ReportScoreSection";
import { validationScorePresentation } from "../src/lib/validation-report";
import type { FieldResult, ValidationDimensionRollup } from "../src/lib/types";

/**
 * The scripts' tsconfig keeps Next's `jsx: preserve`; the shipping `.tsx`
 * components therefore compile with the classic runtime and read `React` from
 * the global scope when rendered here. The app itself uses the automatic
 * runtime, so this shim lives only in the offline test. The dedicated render
 * tsconfig (`scripts/tsconfig.test-render.json`) and its `test:*` scripts are
 * outside this ticket's allowed writes, and this suite must keep running under
 * `npm run test:rubric-display`, so the shim is the smallest honest seam.
 */
(globalThis as unknown as { React: typeof React }).React = React;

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
// The three current rules read as one set, each label naming what its Target
// Value means (#205); Count at most keeps its historical wording for replay.
equal(SCORING_TYPE_LABELS.boolean, "Yes / No", "boolean reads Yes / No");
equal(SCORING_TYPE_LABELS.count_at_least, "Full at target", "count_at_least reads Full at target");
equal(SCORING_TYPE_LABELS.count_at_most, "Count at most", "the retired count_at_most keeps its historical wording");
equal(SCORING_TYPE_LABELS.zero_at_target, "Zero at target", "zero_at_target reads Zero at target");
equal(
  SCORING_TYPES.map((entry) => entry.value),
  ["boolean", "count_at_least", "zero_at_target"],
  "the select offers only the three current rules (#207)",
);
equal(
  SCORING_TYPES.map((entry) => entry.label),
  ["Yes / No", "Full at target", "Zero at target"],
  "the current rules read as one set",
);

// Each rule carries the one-line hint the editor shows for it (#205).
equal(scoringRuleHint("boolean"), "A Yes / No field needs no Target Value", "Yes / No says it needs no target");
equal(scoringRuleHint("count_at_least"), "The score rises to full at the Target Value", "Full at target states the rise");
equal(
  scoringRuleHint("count_at_most"),
  "Full marks up to the Target Value; the score falls above it",
  "Count at most states the historical tolerance direction",
);
equal(scoringRuleHint("zero_at_target"), "The score falls to zero at the Target Value", "Zero at target states the fall");

equal(normaliseFieldTarget("boolean", 7), 1, "a Yes/No target is normalised to 1");
equal(normaliseFieldTarget("count_at_least", 7), 7, "a count target is preserved");
equal(normaliseFieldTarget("count_at_most", 0), 0, "a zero count target is preserved");
equal(normaliseFieldTarget("zero_at_target", 4), 4, "a Zero at target value is preserved");
equal(fieldScoringRule("zero_at_target", 4), "Zero at target · target 4", "the report line spells out the new rule");

// The editor rejects a Target Value of 0 for Zero at target: the input's floor is
// the rule's, and an invalid stored pair is flagged.
const editorField = {
  label: "Invented figures",
  description: "Count invented figures.",
  kind: "zero_at_target" as const,
  target: 4,
  weight: 1,
  dimension: "output" as const,
};
const editorHtml = renderedHtml(
  createElement(RubricFieldEditor, { field: editorField, onChange: () => undefined }),
);
assert(editorHtml.includes('min="1"'), "the Zero at target input forbids a Target Value below 1");
for (const label of ["Yes / No", "Full at target", "Zero at target"]) {
  assert(editorHtml.includes(`>${label}<`), `the Scoring rule select offers ${label}`);
}
// Every rule's one-line meaning is shown at once (#222), so an author can compare
// Yes / No, Full at target and Zero at target without changing the selection.
assert(
  editorHtml.includes("The score falls to zero at the Target Value"),
  "the Zero at target editor shows the score falling to zero at the target",
);
assert(
  editorHtml.includes("The score rises to full at the Target Value") &&
    editorHtml.includes("A Yes / No field needs no Target Value"),
  "the editor's rule hint lists every rule's meaning at once (#222)",
);
const fullAtTargetHtml = renderedHtml(
  createElement(RubricFieldEditor, {
    field: { ...editorField, kind: "count_at_least" as const, target: 3 },
    onChange: () => undefined,
  }),
);
assert(
  fullAtTargetHtml.includes("The score rises to full at the Target Value"),
  "the Full at target editor shows the score rising to full at the target",
);
const yesNoHtml = renderedHtml(
  createElement(RubricFieldEditor, {
    field: { ...editorField, kind: "boolean" as const, target: 1 },
    onChange: () => undefined,
  }),
);
assert(
  yesNoHtml.includes("A Yes / No field needs no Target Value"),
  "the Yes / No editor says the field needs no Target Value",
);
const invalidEditorHtml = renderedHtml(
  createElement(RubricFieldEditor, { field: { ...editorField, target: 0 }, onChange: () => undefined }),
);
assert(invalidEditorHtml.includes('aria-invalid="true"'), "a zero Target Value on Zero at target is flagged invalid");
assert(
  invalidEditorHtml.includes("A Zero at target field needs a Target Value of at least 1."),
  "the invalid Target Value carries its reason",
);
assert(
  invalidEditorHtml.includes("aria-describedby="),
  "the invalid Target Value is described by its reason",
);

// The Scoring tab's collapsed rows render the canonical labels: the current
// "Full at target" and a stored field's historical "Count at most" (#205/#207).
const rubricSectionText = renderedText(
  createElement(RubricSection, {
    type: "conversation",
    fields: [
      { label: "Facts found", description: "Count facts.", kind: "count_at_least", target: 3, weight: 1, dimension: "output", sourceRef: "" },
      { label: "Legacy defects", description: "Count defects.", kind: "count_at_most", target: 0, weight: 1, dimension: "output", sourceRef: "" },
    ],
    updateField: () => undefined,
    removeField: () => undefined,
    addField: () => undefined,
    libraryFields: [],
    onAddLibraryFields: () => undefined,
    goalTokens: 50_000,
    sessionTokenLimit: 100_000,
    onGoalChange: () => undefined,
  }),
);
assert(rubricSectionText.includes("Full at target"), "the collapsed rubric row reads Full at target");
assert(rubricSectionText.includes("Count at most"), "a stored retired row keeps its historical wording");

// #207: a stored field carrying the retired rule still opens truthfully. Its
// historical label, curve and target stay, the select shows the current value
// but never offers the rule again, and the editor says so.
equal(fieldScoringRule("count_at_most", 0), "Count at most · target 0", "a retired field keeps its historical report wording");
const retiredEditorHtml = renderedHtml(
  createElement(RubricFieldEditor, {
    field: { ...editorField, kind: "count_at_most" as const, target: 0 },
    onChange: () => undefined,
  }),
);
assert(retiredEditorHtml.includes(">Count at most<"), "the editor shows the retired rule's historical label");
assert(retiredEditorHtml.includes("disabled"), "the retired rule is not authorable again");
assert(
  retiredEditorHtml.includes("no longer available for new fields"),
  "the editor notes that the retired rule cannot be authored",
);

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

// ---------------------------------------------------------------------------
console.log("The report's scoring-rule words (#180)");
equal(fieldScoringRule("boolean", 1), "Yes / No", "a Yes/No field reads without a target");
equal(fieldScoringRule("count_at_least", 3), "Full at target · target 3", "Full at target reads with its authored target");
equal(fieldScoringRule("count_at_most", 0), "Count at most · target 0", "Count at most keeps a zero target");
equal(fieldScoringRule("count_at_least", 1), "Full at target · target 1", "a one-item target reads in words");

// ---------------------------------------------------------------------------
console.log("The Related course placeholder mapping (#180)");
equal(relatedCourses(null), [], "an absent source reference maps to no course");
equal(relatedCourses(""), [], "a blank source reference maps to no course");
equal(
  relatedCourses("Anthropic's 4D Framework · Delegation #9"),
  ["AI Fluency: Framework and foundations · Delegation"],
  "a 4D reference maps to its competency's foundation course",
);
equal(
  relatedCourses("This case's brief"),
  ["Working from the case brief"],
  "the case-brief reference maps to its own placeholder course",
);
equal(
  relatedCourses("Self-designed"),
  ["Designing your own prompting approach"],
  "the self-designed reference maps to its own placeholder course",
);
equal(
  relatedCourses("This case's brief + Anthropic's 4D Framework · Discernment #16"),
  ["Working from the case brief", "AI Fluency: Framework and foundations · Discernment"],
  "a joined reference maps each part in order",
);
equal(
  relatedCourses("Anthropic's 4D Framework · Discernment #19 + Anthropic's 4D Framework · Discernment #20"),
  ["AI Fluency: Framework and foundations · Discernment"],
  "two indicators in one competency share one course line rather than repeating it",
);
equal(
  relatedCourses("legacy-catalogue#2"),
  ["Prompting practice"],
  "an unmappable reference falls back to the one generic placeholder, never a raw tag",
);
equal(
  relatedCourses("This case's brief + legacy-catalogue#2"),
  ["Working from the case brief"],
  "a known half of a joined reference keeps its course and the unknown half adds no invented one",
);

// ---------------------------------------------------------------------------
console.log("The report's breakdown titles");
equal(reportBreakdownTitle("conversation", "output"), "Breakdown of Deliverable score", "a conversation's output dimension is the Deliverable");
equal(reportBreakdownTitle("conversation", "prompt"), "Breakdown of Conversation score", "a conversation's prompt dimension is the Conversation");
equal(reportBreakdownTitle("open_ended", "output"), "Breakdown of Deliverable score", "an open-ended output dimension is the Deliverable");
equal(reportBreakdownTitle("open_ended", "prompt"), "Breakdown of Prompt score", "an open-ended prompt dimension keeps the Prompt name");
equal(reportDimensionName("conversation", "output"), "Deliverable", "the conversation output dimension reads as Deliverable");
equal(reportDimensionName("conversation", "prompt"), "Conversation", "the conversation prompt dimension reads as Conversation");
equal(reportDimensionName("open_ended", "prompt"), "Prompt", "the open-ended prompt dimension reads as Prompt");
equal(REPORT_BREAKDOWN_SUBTITLE, "Each rubric field scores the final output submitted by the employee", "both breakdowns share the approved subtitle");

// ---------------------------------------------------------------------------
/** A stored Rubric Field result; the commentary is optional, as it is on the record. */
function fieldResult(overrides: Partial<FieldResult> = {}): FieldResult {
  return {
    key: "risk_count",
    label: "Counts every material risk in the brief",
    description: "Count each material risk the brief names.\n\nUse the brief's own numbering.",
    dimension: "output",
    kind: "count_at_least",
    target: 3,
    weight: 60,
    value: 2,
    evidence: "Two risks were counted: R-1 and R-2.",
    score: 66.7,
    elicited: true,
    ...overrides,
  };
}

/** The rendered text of a shipping component, with React's SSR comments removed. */
function renderedText(element: React.ReactElement): string {
  return renderToStaticMarkup(element)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function renderedHtml(element: React.ReactElement): string {
  return renderToStaticMarkup(element);
}

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

function breakdown(
  fields: FieldResult[],
  options: {
    peerTrack?: ReturnType<typeof peerTrackFor>;
    dimensionScore?: number | null;
    fieldAids?: Record<string, { peerTrack: ReturnType<typeof peerTrackFor>; sourceRef: string | null }>;
    fieldSourceRefs?: Record<string, string>;
    variant?: ReportFieldBreakdownVariant;
  } = {},
) {
  return createElement(ReportFieldBreakdown, {
    title: "Breakdown of Deliverable score",
    dimensionName: "Deliverable",
    subtitle: REPORT_BREAKDOWN_SUBTITLE,
    fields,
    dimensionScore: options.dimensionScore ?? 66.7,
    peerTrack: options.peerTrack ?? null,
    fieldAids:
      options.fieldAids ??
      Object.fromEntries(
        Object.entries(options.fieldSourceRefs ?? {}).map(([key, sourceRef]) => [
          key,
          { peerTrack: null, sourceRef },
        ]),
      ),
    variant: options.variant ?? "report",
  });
}

console.log("A collapsed field row keeps the title, overview, rule and percentage only (#180)");
const collapsed = renderedText(
  breakdown([fieldResult({ overview: "Two of the three material risks were counted" })]),
);
assert(collapsed.includes("Counts every material risk in the brief"), "the row keeps the field title");
assert(collapsed.includes("Two of the three material risks were counted"), "the row keeps the judge's one-line overview");
assert(collapsed.includes("Full at target · target 3"), "the scoring rule sits in the row, relabelled");
assert(collapsed.includes("66.7%"), "the field percentage is shown");
for (const removed of ["Full marks", "Partial", "Missed", "Not elicited", "Not scored", "weight", "2 of 3 required"]) {
  assert(!collapsed.includes(removed), `the row renders no retried state, measurement or weight line: "${removed}"`);
}

console.log("A stored historical field shows only the content it stored (#180)");
const historical = fieldResult();
const historicalHtml = renderedHtml(breakdown([historical], { fieldSourceRefs: { [historical.key]: "This case's brief" } }));
const historicalText = renderedText(breakdown([historical], { fieldSourceRefs: { [historical.key]: "This case's brief" } }));
assert(historicalText.includes("Instructions given to the assessor"), "the stored field description opens the nested disclosure");
assert(historicalText.includes("Count each material risk the brief names."), "the stored description renders as markdown text");
assert(historicalText.includes("Two risks were counted: R-1 and R-2."), "the stored flat evidence is shown");
assert(historicalText.includes("Related course: Working from the case brief (coming soon)"), "the placeholder course maps from the stored source reference");
assert(!historicalText.includes("Scoring Criteria"), "no criteria heading is invented for a historical field");
assert(!historicalText.includes("Prompting tips:"), "no tip is invented for a historical field");
assert(!historicalText.includes("No action needed"), "no full-marks line is invented for a historical field");
assert(
  !historicalText.includes("peer attempt"),
  "no peer comparison is drawn when the seam carries no sample, even for a stored field",
);
const historicalWithPeers = renderedText(
  breakdown([historical], {
    fieldAids: {
      [historical.key]: { peerTrack: peerTrackFor(66.7, { average: 61, count: 24 }), sourceRef: "This case's brief" },
    },
  }),
);
assert(
  historicalWithPeers.includes("Peer average 61%"),
  "a historical field is compared only from a real seam sample, never an invented average",
);
assert(
  historicalWithPeers.includes("Peer comparison") && historicalWithPeers.includes("24 peer attempts"),
  "the real peer track renders beside the stored-only evidence",
);
assert(!historicalHtml.includes("report-field-overview"), "the collapsed row has no invented overview line");

console.log("A live field renders Instructions → Scoring Criteria → evidence → Feedback (#180)");
const live = fieldResult({
  overview: "Two of the three material risks were counted",
  criteria: "The brief names three material risks; the reply names two of them.",
  evidenceItems: [
    {
      item: "R-1 — supplier concentration",
      description: "Named first with its mitigation.",
      quote: "R-1 supplier concentration is the largest exposure.",
    },
  ],
  tip: "Name the third material risk as well.",
});
const liveText = renderedText(
  breakdown([live], { fieldSourceRefs: { [live.key]: "This case's brief" } }),
);
const instructionsAt = liveText.indexOf("Instructions given to the assessor");
const criteriaAt = liveText.indexOf("Scoring Criteria");
const evidenceAt = liveText.indexOf("What the assessor counted");
const feedbackAt = liveText.indexOf("Feedback");
assert(
  instructionsAt >= 0 && criteriaAt > instructionsAt && evidenceAt > criteriaAt && feedbackAt > evidenceAt,
  "the expanded order is Instructions → Scoring Criteria → counted evidence → Feedback",
);
assert(liveText.includes("Full at target · target 3"), "the collapsed summary still carries the scoring rule");
assert(liveText.includes("The brief names three material risks; the reply names two of them."), "the answer-specific criteria renders");
assert(liveText.includes("# Item Description"), "the counted evidence is a # / Item / Description table");
assert(liveText.includes("R-1 — supplier concentration"), "each counted item names its row");
assert(liveText.includes("R-1 supplier concentration is the largest exposure."), "the item's verbatim quote renders");
assert(liveText.includes("Two risks were counted: R-1 and R-2."), "the stored evidence note stays as the table's hint");
assert(liveText.includes("Prompting tips:"), "Feedback labels the tip as prompting guidance (#193)");
assert(liveText.includes("Name the third material risk as well."), "the tip text renders");
assert(liveText.includes("Related course:"), "Feedback ends with one Related course line");

console.log("A recorded-shape stored tip keeps rendering as prompting guidance (#193)");
const recordedShapeTip = renderedText(
  breakdown([fieldResult({ tip: "State the goal and target audience at the start of the session." })]),
);
assert(
  recordedShapeTip.includes("Prompting tips:") &&
    recordedShapeTip.includes("State the goal and target audience at the start of the session."),
  "a stored historical tip renders under the prompting-guidance label without a re-record",
);
assert(
  !recordedShapeTip.includes("Scoring Criteria"),
  "the recorded-shape tip does not invent the surrounding v4 commentary",
);

console.log("The full-marks feedback line and a Yes/No field (#180)");
const fullMarksText = renderedText(
  breakdown([
    fieldResult({
      score: 100,
      value: 3,
      overview: "All three material risks were counted",
      criteria: "The brief names three material risks and the reply names all three.",
      evidenceItems: [{ item: "R-1", description: "Named.", quote: "R-1 supplier concentration." }],
      noAction: true,
    }),
  ]),
);
assert(fullMarksText.includes("No action needed: you met this field in full."), "a fully met field reads the no-action line");
assert(!fullMarksText.includes("Prompting tips:"), "a fully met field does not also print a tip");

const yesNoText = renderedText(
  breakdown([
    fieldResult({
      key: "two_bay",
      label: "Fits the real two-bay capacity",
      kind: "boolean",
      target: 1,
      value: false,
      score: 0,
      evidence: "Three bays were used and Bay 2 was double-booked.",
      quote: "Bay 2: J-04 08:00–12:00, J-08 09:00–15:00.",
      overview: "The plan did not fit the real two-bay capacity",
      criteria: "The plan uses a third bay, which the brief forbids.",
      tip: "Calculate the real two-bay capacity before drafting.",
      evidenceItems: [{ item: "Third bay", description: "A Bay 3 row appears.", quote: "new Bay 3 used for J-09." }],
    }),
  ]),
);
assert(yesNoText.includes("What the assessor found"), "a Yes/No field names what the assessor found");
assert(yesNoText.includes("Three bays were used and Bay 2 was double-booked."), "a Yes/No field shows one description");
assert(yesNoText.includes("Bay 2: J-04 08:00–12:00, J-08 09:00–15:00."), "the stored quote renders with the description");
assert(!yesNoText.includes("What the assessor counted"), "a Yes/No field never claims a counted table");

console.log("The single-track peer comparison renders at every level (#180)");
/** A view the tests know exists; the formatter's null cases are asserted separately. */
function requiredTrack(view: ReturnType<typeof peerTrackFor>): NonNullable<ReturnType<typeof peerTrackFor>> {
  if (view === null) throw new Error("expected a peer track");
  return view;
}
const comparisonTrack = requiredTrack(peerTrackFor(66.7, { average: 61, count: 24 }));
const comparisonText = renderedText(
  createElement(PeerComparisonTrack, { label: "Peer comparison", view: comparisonTrack }),
);
assert(comparisonText.includes("Peer comparison"), "the track names itself");
assert(comparisonText.includes("24 peer attempts"), "the track prints the peer count");
assert(comparisonText.includes("Peer average 61%"), "the dashed marker is labelled with the peer average");
assert(comparisonText.includes("You 66.7%"), "the track prints the viewed score");
assert(comparisonText.includes("+5.7 points above peer average"), "the signed delta line renders");

const thinTrack = requiredTrack(peerTrackFor(28.6, { average: 52.4, count: 2 }));
const thinText = renderedText(createElement(PeerComparisonTrack, { label: "Peer comparison", view: thinTrack }));
assert(thinText.includes("Not enough peer attempts yet"), "a thin sample prints the explicit below-threshold state");
assert(thinText.includes("2 peer attempts"), "the thin sample still prints its count");
assert(!thinText.includes("Peer average"), "a thin sample never prints an average");

const overallText = renderedText(
  createElement(PeerComparisonTrack, { label: "Overall peer comparison", view: comparisonTrack, variant: "overall" }),
);
assert(overallText.includes("Overall peer comparison"), "the same single track serves the Score hero");

console.log("The breakdown head carries its title, shared subtitle, percentage and field count (#180)");
const sectionText = renderedText(
  breakdown([historical], {
    peerTrack: comparisonTrack,
    dimensionScore: 31.3,
    fieldAids: { [historical.key]: { peerTrack: comparisonTrack, sourceRef: "This case's brief" } },
  }),
);
assert(sectionText.includes("Breakdown of Deliverable score"), "the breakdown uses the approved title");
assert(sectionText.includes(REPORT_BREAKDOWN_SUBTITLE), "the breakdown prints the shared subtitle");
assert(sectionText.includes("31.3%"), "the breakdown head prints the dimension percentage");
assert(sectionText.includes("1 field"), "the breakdown head prints the field count");
assert(sectionText.includes("Peer comparison — Deliverable"), "the breakdown head carries the dimension peer track");
assert(sectionText.includes("You 66.7%"), "the field row carries its own peer track when the seam has a sample");


// ---------------------------------------------------------------------------
console.log("The replay log's Scoring section mirrors the report's Score plate (#192)");
/** A stored certificate roll-up: every figure the dialog presents comes from here. */
const certificateRollup: ValidationDimensionRollup[] = [
  {
    dimension: "output",
    label: "Deliverable",
    measurement: "3 fields · weights sum to 3",
    score: 66.7,
    weight: 45,
    earned: 30,
    available: 45,
    fullMarksRequires: "All 3 fields at full marks.",
  },
  {
    dimension: "prompt",
    label: "Conversation",
    measurement: "2 fields · weights sum to 2",
    score: 80,
    weight: 45,
    earned: 36,
    available: 45,
    fullMarksRequires: "All 2 fields at full marks.",
  },
  {
    dimension: "token_efficiency",
    label: "Token Efficiency",
    measurement: "360 of 20,000 goal tokens (2% used)",
    score: 100,
    weight: 10,
    earned: 10,
    available: 10,
    fullMarksRequires: "Use at most 20,000 goal tokens across the replay.",
  },
];
const certificateFields = [
  fieldResult({ key: "del_required_facts", label: "States every required fact" }),
  fieldResult({ key: "del_next_steps", label: "Names the next steps", dimension: "output" }),
  fieldResult({ key: "del_brevity", label: "Keeps the brief short", dimension: "output" }),
];
const certificatePromptFields = [
  fieldResult({ key: "conv_goal_before_work", label: "States the goal first", dimension: "prompt" }),
  fieldResult({ key: "conv_constraints", label: "Gives explicit constraints", dimension: "prompt" }),
];
const scorePresentation = validationScorePresentation(certificateRollup, 76, {
  output: certificateFields,
  prompt: certificatePromptFields,
});
assert(scorePresentation !== null, "a stored roll-up and weighted total produce a Score presentation");
if (scorePresentation) {
  equal(scorePresentation.rows.length, 3, "the Score plate prints one row per scored dimension");
  equal(scorePresentation.rows[0]?.weightLabel, "45%", "the Weight cell is the stored weight share");
  equal(
    scorePresentation.rows[0]?.weightedLabel,
    "30.0",
    "the Weighted Score cell is the report's normalised contribution from the stored score and weight",
  );
  equal(scorePresentation.rows[0]?.weightedOutOfLabel, "45", "the weighted cell keeps its denominator");
  equal(scorePresentation.rows[0]?.detail, "3 fields", "the row's faint line is the report's field count");
  equal(scorePresentation.totalLabel, "76", "the hero total is the stored weighted total");
  equal(scorePresentation.totalWeightLabel, "100%", "the totals row prints the summed weight share");
  equal(scorePresentation.totalOutOfLabel, "100", "the totals row's weighted score is out of 100");
}
equal(
  validationScorePresentation([], 76, { output: certificateFields, prompt: certificatePromptFields }),
  null,
  "a certificate that stored no roll-up explains the gap instead of inventing a Score",
);
equal(
  validationScorePresentation(certificateRollup, null, {
    output: certificateFields,
    prompt: certificatePromptFields,
  }),
  null,
  "a certificate that stored no weighted total never invents one",
);
const scorePlateText = scorePresentation
  ? renderedText(createElement(ReportScorePlate, { presentation: scorePresentation }))
  : "";
assert(scorePlateText.includes("Score"), "the Score plate keeps the report's heading");
assert(scorePlateText.includes("76") && scorePlateText.includes("/ 100"), "the stored total is the hero");
assert(
  scorePlateText.includes("Dimension") &&
    scorePlateText.includes("Weight") &&
    scorePlateText.includes("Weighted Score"),
  "the table carries the report's three column headers",
);
assert(scorePlateText.includes("Total"), "the table closes with its totals row");

console.log("The replay Score rows reconcile with the stored total when a dimension is unscored (#192)");
// A failed Validation can store a scored Token Efficiency dimension with no
// Deliverable/Conversation judgement. The report renormalises the applied weight;
// the replay must do the same or the rows contradict the hero total.
const partialRollup: ValidationDimensionRollup[] = [
  {
    dimension: "output",
    label: "Deliverable",
    measurement: "No rubric fields configured.",
    score: null,
    weight: 45,
    earned: null,
    available: 45,
    fullMarksRequires: "No fields configured for this dimension.",
  },
  {
    dimension: "prompt",
    label: "Conversation",
    measurement: "No rubric fields configured.",
    score: null,
    weight: 45,
    earned: null,
    available: 45,
    fullMarksRequires: "No fields configured for this dimension.",
  },
  {
    dimension: "token_efficiency",
    label: "Token Efficiency",
    measurement: "1,000 of 20,000 goal tokens (5% used)",
    score: 100,
    weight: 10,
    earned: 10,
    available: 10,
    fullMarksRequires: "Use at most 20,000 goal tokens across the replay.",
  },
];
const partialPresentation = validationScorePresentation(partialRollup, 100);
assert(partialPresentation !== null, "a roll-up with one scored dimension still produces a Score plate");
if (partialPresentation) {
  equal(partialPresentation.rows.length, 1, "only the scored dimension is printed");
  equal(partialPresentation.rows[0]?.weightLabel, "100%", "the weight share is renormalised over scored dimensions");
  equal(partialPresentation.rows[0]?.weightedLabel, "100", "the weighted contribution renormalises with the share");
  equal(partialPresentation.totalLabel, "100", "the hero stays the stored weighted total");
}

console.log("The replay log's field breakdown omits the report-only aids (#192)");
const replayLive = fieldResult({
  overview: "Two of the three material risks were counted",
  criteria: "The brief names three material risks; the reply names two of them.",
  evidenceItems: [
    { item: "R-1 — supplier concentration", description: "Named first with its mitigation." },
  ],
  tip: "State every required fact in the brief.",
  noAction: false,
});
const replayFixed = { ...replayLive, noAction: true, tip: undefined };
const replayText = renderedText(
  breakdown([replayLive, replayFixed], {
    variant: "replay",
    peerTrack: comparisonTrack,
    fieldAids: { [replayLive.key]: { peerTrack: comparisonTrack, sourceRef: "This case's brief" } },
  }),
);
const replayInstructionsAt = replayText.indexOf("Instructions given to the assessor");
const replayCriteriaAt = replayText.indexOf("Scoring Criteria");
const replayEvidenceAt = replayText.indexOf("What the assessor counted");
assert(
  replayInstructionsAt >= 0 && replayCriteriaAt > replayInstructionsAt && replayEvidenceAt > replayCriteriaAt,
  "the replay variant keeps the approved Instructions → Scoring Criteria → evidence order",
);
assert(replayText.includes("Full at target · target 3"), "the collapsed row keeps the scoring rule");
assert(replayText.includes("Two of the three material risks were counted"), "the stored overview renders");
assert(replayText.includes("Breakdown of Deliverable score"), "the breakdown keeps the report's title");
assert(replayText.includes(REPORT_BREAKDOWN_SUBTITLE), "the breakdown keeps the report's shared subtitle");
assert(!replayText.includes("Feedback"), "the replay variant renders no Feedback block");
assert(
  !replayText.includes("State every required fact in the brief."),
  "a stored tip is never rendered in the replay log",
);
assert(!replayText.includes("No action needed"), "no full-marks line is rendered in the replay log");
assert(!replayText.includes("Related course"), "no Related course line is rendered in the replay log");
assert(!replayText.includes("Peer comparison"), "no peer comparison is rendered in the replay log");

// ---------------------------------------------------------------------------
console.log("the weight ruler is inert until the split totals 100 (#221)");
const unbalancedRuler = renderedHtml(
  createElement(WeightsSection, {
    type: "conversation",
    applicable: ["output", "prompt", "token_efficiency"],
    weights: { output: 46, prompt: 45, token_efficiency: 10 },
    setWeights: () => undefined,
    onResetWeights: () => undefined,
  }),
);
assert(unbalancedRuler.includes("Weights total 101%"), "an unfunded split names its total");
assert(unbalancedRuler.includes("weight-ruler is-unbalanced"), "an unfunded split greys the ruler");
assert(!unbalancedRuler.includes('role="slider"'), "an unfunded split leaves no interactive drag boundary");
const fundedRuler = renderedHtml(
  createElement(WeightsSection, {
    type: "conversation",
    applicable: ["output", "prompt", "token_efficiency"],
    weights: { output: 45, prompt: 45, token_efficiency: 10 },
    setWeights: () => undefined,
    onResetWeights: () => undefined,
  }),
);
assert(fundedRuler.includes('role="slider"'), "a funded split restores the interactive drag boundaries");

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
