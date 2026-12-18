/**
 * Unit tests for the Scoring-tab authoring logic: the Dimension weight
 * allocation ruler and the global 4D rubric-field library, the Agent-tab
 * identifier chip preview (#159), plus the pure navigation behind the shared
 * section switcher (#139) that the rubric groups are read with.
 *
 * Run with: npm run test:scoring-editor
 */

import {
  customFieldFromLibrary,
  displayWidths,
  formatWeight,
  mergeLibraryFields,
  moveWeightBoundary,
  nudgeWeightBoundary,
  parseDimensionWeight,
  setDimensionWeight,
  weightAllocation,
  weightTotal,
} from "../src/lib/scoring-editor";
import {
  nextSectionId,
  retiredSectionFallbackHash,
  sectionAnnouncement,
  sectionFromHash,
} from "../src/lib/section-switcher";
import {
  TEMPLATE_VARIABLE_NOTHING_TO_INSERT,
  conversationTemplateContract,
  conversationTemplateError,
  conversationTemplateVariables,
  templateVariablePreview,
} from "../src/lib/conversation-template";
import {
  alwaysOnGuardrailPolicy,
  configSectionsFor,
  initialConfigSection,
  limitsFormState,
  limitsResetFormState,
  limitsSavePayload,
  taskRelevanceScopeError,
  replayLogEditTargets,
} from "../src/lib/question-config";
import { CONFIG_COPY } from "../src/components/config/config-copy";
import { rubricGroupLabel } from "../src/components/config/scoring/labels";
import { criteriaTemplateFor } from "../src/components/config/scoring/criteria-template";
import { insertTemplateVariableIntoTextarea } from "../src/components/config/template-caret";
import { SCORING_COPY } from "../src/components/config/scoring/scoring-copy";
import { FIELD_KINDS, SCORING_TYPES, scoringRuleHint } from "../src/lib/scoring-rules";
import { defaultQuestionConfiguration, normaliseQuestionConfiguration } from "../src/lib/question-configuration";
import {
  GOAL_EXCEEDS_SESSION_LIMIT,
  resolveTokenGoals,
  tokenGoalViolationOf,
} from "../src/lib/session-limits";
import {
  DEFAULT_HARNESS_TEMPERATURE,
  HARNESS_LIMIT_DEFAULTS,
  type Dimension,
  type DimensionWeights,
} from "../src/lib/types";
import { loadDefaultConversationRubricCatalogue } from "../src/lib/developer-material";
import { case as testCase, suite, assert, equal } from "../tests/harness/index";

suite("scoring-editor", () => {

  const THREE: Dimension[] = ["output", "prompt", "token_efficiency"];
  const MC: Dimension[] = ["output"];
  const conversation: DimensionWeights = { output: 45, prompt: 45, token_efficiency: 10 };

  // ---------------------------------------------------------------------------

  // Shared pure fixtures used by more than one case.
  const legacyStored = { ...HARNESS_LIMIT_DEFAULTS, maxSessionTokens: 64_000 };
  const legacyForm = limitsFormState(legacyStored);
  const authoredStored = { ...HARNESS_LIMIT_DEFAULTS, maxSessionTokens: 64_000, goalSessionTokens: 32_000 };
  const authoredForm = limitsFormState(authoredStored);
  const materialContext = {
    available: ["Vendor policy"],
    known: ["Vendor policy", "Hidden notes"],
    availableAliases: ["material_1"],
  };
  const freshConversation = defaultQuestionConfiguration({
    type: "conversation",
    defaultModel: "deepseek-flash",
  });

  testCase("weight totals and display widths", () => {
    equal(weightTotal(conversation, THREE), 100, "three-dimension total is 100");
    equal(weightTotal(conversation, MC), 45, "only applicable dimensions contribute");
    equal(weightTotal({ output: 0, prompt: 0, token_efficiency: 0 }, THREE), 0, "all-zero total is zero");

    equal(displayWidths(conversation, THREE), [45, 45, 10], "a 100 total maps straight to widths");
    equal(
      displayWidths({ output: 40, prompt: 40, token_efficiency: 20 }, THREE),
      [40, 40, 20],
      "widths follow stored values",
    );
    const legacyWidths = displayWidths({ ...conversation, output: 50, prompt: 50 }, THREE);
    assert(Math.abs(legacyWidths.reduce((sum, value) => sum + value, 0) - 100) < 0.001, "a non-100 stored total is normalised for display");
    const zeroWidths = displayWidths({ output: 0, prompt: 0, token_efficiency: 0 }, THREE);
    assert(zeroWidths.every((width) => Math.abs(width - 100 / 3) < 0.001), "an all-zero total renders equal shares");
    equal(displayWidths(conversation, []), [], "no applicable dimensions renders no widths");

    // ---------------------------------------------------------------------------
  });

  testCase("moving a boundary", () => {
    const moved = moveWeightBoundary(conversation, THREE, 0, 55);
    equal(moved.output, 55, "moving the first boundary sets the left dimension");
    equal(moved.prompt, 35, "the right neighbour gives up exactly the traded weight");
    equal(weightTotal(moved, THREE), 100, "paired trading preserves the applicable total");
    equal(moved.token_efficiency, 10, "distant dimensions are untouched");

    const clampedLeft = moveWeightBoundary(conversation, THREE, 0, -50);
    equal([clampedLeft.output, clampedLeft.prompt], [0, 90], "the boundary cannot go below zero");
    const clampedRight = moveWeightBoundary(conversation, THREE, 0, 500);
    equal([clampedRight.output, clampedRight.prompt], [90, 0], "the boundary cannot pass the pair sum");
    const rounded = moveWeightBoundary(conversation, THREE, 0, 37.6);
    equal([rounded.output, rounded.prompt], [38, 52], "moves step in whole percentages");
    equal(weightTotal(rounded, THREE), 100, "rounding preserves the total");

    const lastBoundary = moveWeightBoundary(conversation, THREE, 1, 40);
    equal([lastBoundary.prompt, lastBoundary.token_efficiency], [40, 15], "the final boundary trades the last pair");
    equal(weightTotal(lastBoundary, THREE), 100, "the final pair also preserves the total");

    const zeroSide = moveWeightBoundary({ ...conversation, prompt: 0, token_efficiency: 10 }, THREE, 1, 7);
    equal([zeroSide.prompt, zeroSide.token_efficiency], [7, 3], "a boundary beside a zero dimension still trades with its pair");
    equal(zeroSide.output, 45, "trading beside a zero dimension leaves the other dimensions alone");
    const noMove = moveWeightBoundary(conversation, THREE, 3, 10);
    equal(noMove, conversation, "an out-of-range boundary is a no-op");

    // ---------------------------------------------------------------------------
  });

  testCase("typed dimension weights (#182)", () => {
    equal(parseDimensionWeight("45"), 45, "a typed whole percentage is kept");
    equal(parseDimensionWeight(""), 0, "a blank box is zero, never NaN");
    equal(parseDimensionWeight("abc"), 0, "a non-number is zero");
    equal(parseDimensionWeight("-5"), 0, "a typed weight cannot go below zero");
    equal(parseDimensionWeight("150"), 100, "a typed weight cannot exceed 100");
    equal(parseDimensionWeight("37.6"), 38, "typed weights are whole percentages");
    const typed = setDimensionWeight(conversation, "output", "50");
    equal(typed, { output: 50, prompt: 45, token_efficiency: 10 }, "typing one box leaves the other Dimensions untouched");
    equal(
      weightTotal(typed, THREE),
      105,
      "an unfunded split stays in the draft; the save seam refuses it with the sum message",
    );
    equal(conversation.output, 45, "typing a weight does not mutate the stored draft");
    const typedBack = setDimensionWeight(typed, "output", "45");
    equal(typedBack, conversation, "typing the weight back restores a fundable 100 split");

    // ---------------------------------------------------------------------------
  });

  testCase("ruler interactivity follows the total (#221)", () => {
    const funded = weightAllocation(conversation, THREE);
    equal(funded.total, 100, "a funded split reports its total");
    equal(funded.balanced, true, "exactly 100 enables the allocation ruler");
    const overFunded = weightAllocation({ ...conversation, output: 46 }, THREE);
    equal(overFunded.total, 101, "an over-funded split reports the inflated total");
    equal(overFunded.balanced, false, "a total above 100 disables the allocation ruler");
    const underFunded = weightAllocation({ output: 40, prompt: 40, token_efficiency: 10 }, THREE);
    equal(underFunded.total, 90, "an under-funded split reports the reduced total");
    equal(underFunded.balanced, false, "a total below 100 disables the allocation ruler");
    equal(
      weightAllocation({ output: 33.5, prompt: 33.5, token_efficiency: 33 }, THREE).balanced,
      true,
      "a legacy decimal split that totals 100 still enables the ruler",
    );
    equal(weightAllocation({ output: 100, prompt: 0, token_efficiency: 0 }, MC).balanced, true, "a one-dimension Multiple Choice split reads 100");
    equal(weightAllocation({ output: 0, prompt: 0, token_efficiency: 0 }, THREE).balanced, false, "an all-zero split disables the ruler");
  });

  testCase("keyboard nudges and formatting", () => {
    equal(nudgeWeightBoundary(conversation, THREE, 0, 1).output, 46, "a nudge moves the boundary one point");
    equal(nudgeWeightBoundary(conversation, THREE, 0, 5).output, 50, "a shifted nudge moves five points");
    equal(nudgeWeightBoundary(conversation, THREE, 0, -100).output, 0, "a nudge clamps at zero");
    equal(nudgeWeightBoundary(conversation, THREE, 0, 1).prompt, 44, "a nudge trades with the pair partner");
    equal(formatWeight(45), "45", "whole percentages format without a decimal");
    equal(formatWeight(12.5), "12.5", "legacy decimal weights keep one decimal");
    equal(formatWeight(12.5001), "12.5", "formatting is stable for floating point noise");
    equal(formatWeight(Number.NaN), "0", "a non-number formats as zero");

    // ---------------------------------------------------------------------------
  });

  testCase("the seed catalogue still declares the 21 documented fields (#165)", () => {
    type CatalogueRow = {
      label: string;
      description: string;
      dimension: "output" | "prompt";
      template?: boolean;
    };
    const conversationCatalogue = loadDefaultConversationRubricCatalogue();
    const catalogueFields = conversationCatalogue.fields as unknown as CatalogueRow[];
    equal(catalogueFields.length, 5, "the fixed Conversation catalogue totals five documented fields");
    equal(catalogueFields.filter((field) => field.template === true).length, 5, "the five fixed rubrics are the constant template");
    equal(catalogueFields.filter((field) => field.dimension === "output").length, 0, "the template declares no Deliverable fields");
    assert(
      catalogueFields.every((field) => field.description.trim() !== ""),
      "every default carries its description",
    );
    assert(
      catalogueFields.every((field) => !("sourceRef" in field) && !("elicitation" in field)),
      "no default carries the retired source reference or Applies-to declaration (#387)",
    );
  });

  testCase("every + adds an independent custom field (#182)", () => {
    const defaultField = {
      key: "conv_audience",
      label: "Defines the audience for the deliverable",
      description: "The examinee names who will read or use the deliverable.",
      kind: "boolean" as const,
      target: 1,
      weight: 1,
      dimension: "prompt" as const,
      sourceRef: "Anthropic's 4D Framework · Description #1",
    };
    const customCopy = customFieldFromLibrary(defaultField);
    assert(!("key" in customCopy), "the copy carries no catalogue key, so the save seam mints a fresh one per add");
    equal(customCopy.label, defaultField.label, "the copy keeps the default's title");
    equal(customCopy.description, defaultField.description, "the copy keeps the default's instruction");
    equal(customCopy.kind, defaultField.kind, "the copy keeps the default's Scoring rule");
    equal(customCopy.target, defaultField.target, "the copy keeps the default's target");
    equal(customCopy.dimension, defaultField.dimension, "the copy keeps the default's dimension");
    equal(customCopy.sourceRef, defaultField.sourceRef, "the copy keeps the plain-word provenance");
    equal(defaultField.key, "conv_audience", "copying does not mutate the library entry");
    assert(customFieldFromLibrary(defaultField) !== defaultField, "each + copies the entry rather than sharing the object");
  });

  testCase("appending default fields keeps every copy (no duplicate guard)", () => {
    const current = [
      { key: "conv_audience", label: "Defines the audience" },
      { label: "New blank field" },
    ];
    const incoming = [
      { key: "conv_audience", label: "Defines the audience" },
      { key: "conv_example", label: "Provides an example" },
      { label: "Defines the audience for the deliverable" },
    ];
    const merged = mergeLibraryFields(current, incoming);
    equal(
      merged.fields.map((field) => field.key ?? ""),
      ["conv_audience", "", "conv_audience", "conv_example", ""],
      "every incoming field is appended, including a re-added key and a keyless copy",
    );
    equal(current.length, 2, "appending does not mutate the current list");
    const reAdded = mergeLibraryFields(current, [{ key: "conv_audience", label: "Defines the audience" }]);
    equal(reAdded.fields.length, current.length + 1, "re-adding a default adds a second independent field");
  });

  testCase("section switcher navigation (shared primitive)", () => {
    const SECTIONS = ["deliverable", "conversation"];
    equal(nextSectionId(SECTIONS, "deliverable", "ArrowRight"), "conversation", "Right moves to the next section");
    equal(nextSectionId(SECTIONS, "conversation", "ArrowRight"), "deliverable", "Right wraps from the last section");
    equal(nextSectionId(SECTIONS, "deliverable", "ArrowLeft"), "conversation", "Left wraps from the first section");
    equal(nextSectionId(SECTIONS, "conversation", "ArrowLeft"), "deliverable", "Left moves to the previous section");
    equal(nextSectionId(SECTIONS, "conversation", "Home"), "deliverable", "Home jumps to the first section");
    equal(nextSectionId(SECTIONS, "deliverable", "End"), "conversation", "End jumps to the last section");
    equal(nextSectionId(SECTIONS, "deliverable", "Tab"), null, "an unrelated key moves nowhere");
    equal(nextSectionId(SECTIONS, "missing", "ArrowRight"), null, "a stale active section moves nowhere");
    equal(nextSectionId([], "deliverable", "ArrowRight"), null, "an empty tab set moves nowhere");

    equal(sectionFromHash("#scoring"), "scoring", "a plain hash names its section");
    equal(sectionFromHash("#report-scoring", "report-"), "scoring", "a namespaced hash is unwrapped for the alias");
    equal(sectionFromHash("#evidence-scoring", ["report-", "evidence-"]), "scoring", "the retired namespaced hash still resolves");
    equal(sectionFromHash("#scoring", "report-"), "scoring", "a plain hash still works beside an alias prefix");
    equal(sectionFromHash("#"), null, "an empty hash names no section");
    equal(sectionFromHash(""), null, "a missing hash names no section");
  });

  testCase("retired Session-report section deep links (#178)", () => {
    const REPORT_SECTIONS = ["scoring", "transcript", "deliverable", "session"];
    const REPORT_RETIRED = ["overview"];
    const REPORT_ALIASES = ["report-", "evidence-"];
    equal(
      sectionFromHash("#overview", REPORT_ALIASES),
      "overview",
      "the retired overview name still resolves before the section set is consulted",
    );
    equal(
      retiredSectionFallbackHash("#overview", REPORT_SECTIONS, REPORT_RETIRED, REPORT_ALIASES),
      "#scoring",
      "a retired #overview deep link falls back to the first rendered section",
    );
    equal(
      retiredSectionFallbackHash("#report-overview", REPORT_SECTIONS, REPORT_RETIRED, REPORT_ALIASES),
      "#scoring",
      "a namespaced retired overview link falls back too",
    );
    equal(
      retiredSectionFallbackHash("#evidence-overview", REPORT_SECTIONS, REPORT_RETIRED, REPORT_ALIASES),
      "#scoring",
      "the older evidence-prefixed overview link falls back too",
    );
    equal(
      retiredSectionFallbackHash("#scoring", REPORT_SECTIONS, REPORT_RETIRED, REPORT_ALIASES),
      null,
      "a live section deep link is left untouched",
    );
    equal(
      retiredSectionFallbackHash("#report-scoring", REPORT_SECTIONS, REPORT_RETIRED, REPORT_ALIASES),
      null,
      "a live namespaced deep link is left untouched",
    );
    equal(
      retiredSectionFallbackHash("#evidence-scoring", REPORT_SECTIONS, REPORT_RETIRED, REPORT_ALIASES),
      null,
      "an accepted retired alias for a live section is left untouched",
    );
    equal(
      retiredSectionFallbackHash("#typo", REPORT_SECTIONS, REPORT_RETIRED, REPORT_ALIASES),
      null,
      "an unknown hash is not rewritten: only a retired section falls back",
    );
    equal(
      retiredSectionFallbackHash("#overview", ["transcript", "deliverable", "session"], REPORT_RETIRED, REPORT_ALIASES),
      "#transcript",
      "a record with no score falls back to its first available section",
    );
    equal(
      retiredSectionFallbackHash("#overview", [], REPORT_RETIRED, REPORT_ALIASES),
      null,
      "with no rendered sections there is nowhere to fall back",
    );
    equal(
      retiredSectionFallbackHash("#", REPORT_SECTIONS, REPORT_RETIRED, REPORT_ALIASES),
      null,
      "a missing hash is not rewritten",
    );
    equal(
      retiredSectionFallbackHash("", REPORT_SECTIONS, REPORT_RETIRED, REPORT_ALIASES),
      null,
      "an empty hash is not rewritten",
    );

    equal(
      sectionAnnouncement(1, 3, "Transcript"),
      "Section 2 of 3: Transcript",
      "the change is announced with its position and label",
    );
    equal(
      sectionAnnouncement(0, 1, rubricGroupLabel("conversation", "output", 5)),
      "Section 1 of 1: Deliverable (5)",
      "the count in a tab label is announced too",
    );
  });

  testCase("rubric group tabs carry their live field counts (#210)", () => {
    equal(rubricGroupLabel("conversation", "output", 5), "Deliverable (5)", "a Conversation's Deliverable tab shows its count in parentheses");
    equal(rubricGroupLabel("conversation", "prompt", 8), "Prompting (8)", "a Conversation's Prompting tab shows its count in parentheses");
    equal(rubricGroupLabel("open_ended", "output", 3), "Deliverable (3)", "an Open-Ended Prompt's Deliverable tab shows its count in parentheses");
    equal(rubricGroupLabel("open_ended", "prompt", 6), "Prompting (6)", "an Open-Ended Prompt's Prompting tab shows its count in parentheses");

    // ---------------------------------------------------------------------------
  });

  testCase("Limits form state keeps keys the form does not render (#142)", () => {
    const storedLimits = limitsFormState({ ...HARNESS_LIMIT_DEFAULTS, maxSessionTokens: 5_000, goalSessionTokens: 2_500 });
    equal(storedLimits.maxSessionTokens, 5_000, "the stored Session token limit is kept");
    equal(storedLimits.goalSessionTokens, 2_500, "an authored Goal token usage survives the form round trip");
    const legacyLimits = limitsFormState(null);
    equal(legacyLimits.goalSessionTokens, undefined, "a legacy profile does not invent a goal");
    equal(
      legacyLimits.maxSessionTokens,
      HARNESS_LIMIT_DEFAULTS.maxSessionTokens,
      "the defaults fill a missing profile",
    );

    // ---------------------------------------------------------------------------
  });

  testCase("the two token numbers restore and a no-op save invents no goal (#144)", () => {
    equal(
      resolveTokenGoals(legacyForm).goalSessionTokens,
      64_000,
      "a Question with no recorded goal shows its Session token limit as the goal, never a blank field",
    );
    const legacyPayload = limitsSavePayload(legacyForm, legacyStored);
    assert(
      !("goalSessionTokens" in legacyPayload),
      "a Question with no recorded goal does not gain one on a no-op save",
    );
    equal(
      legacyPayload,
      legacyStored,
      "the no-op Limits payload is byte-identical to the stored document, so no version is appended",
    );
    equal(tokenGoalViolationOf(legacyPayload), null, "an absent goal resolves to the limit and can never violate it");

    equal(
      resolveTokenGoals(authoredForm).goalSessionTokens,
      32_000,
      "an authored goal restores from the saved configuration",
    );
    equal(authoredForm.maxSessionTokens, 64_000, "the Session token limit beside it restores independently");
    const authoredPayload = limitsSavePayload(authoredForm, authoredStored);
    equal(
      authoredPayload,
      authoredStored,
      "an unchanged authored pair round-trips byte-identically, so the goal stays recorded",
    );

    const editedGoalPayload = limitsSavePayload({ ...legacyForm, goalSessionTokens: 50_000 }, legacyStored);
    equal(editedGoalPayload.goalSessionTokens, 50_000, "editing the goal away from the resolved default records it");
    equal(tokenGoalViolationOf(editedGoalPayload), null, "a goal under the Session token limit is accepted");

    const followLimitPayload = limitsSavePayload(
      limitsFormState({ ...legacyStored, maxSessionTokens: 80_000 }),
      legacyStored,
    );
    assert(
      !("goalSessionTokens" in followLimitPayload),
      "with no recorded goal the goal follows the Session token limit and is not written back as explicit",
    );
    equal(followLimitPayload.maxSessionTokens, 80_000, "the edited Session token limit is included");
    equal(tokenGoalViolationOf(followLimitPayload), null, "an omitted goal can never violate the limit");

    const equalToDefaultPayload = limitsSavePayload(
      limitsFormState({ ...legacyStored, goalSessionTokens: 64_000 }),
      legacyStored,
    );
    assert(
      !("goalSessionTokens" in equalToDefaultPayload),
      "an untouched field showing the resolved default is not an authored goal, so it stays absent",
    );
    equal(equalToDefaultPayload, legacyStored, "that save is still byte-identical, so it appends no version");

    const touchedDefaultPayload = limitsSavePayload(
      { ...legacyForm, goalSessionTokens: 64_000 },
      legacyStored,
      true,
    );
    equal(
      touchedDefaultPayload.goalSessionTokens,
      64_000,
      "an explicit edit that happens to equal the resolved default is still an authored instrument input",
    );
    equal(
      limitsSavePayload({ ...legacyForm, goalSessionTokens: 64_000 }, legacyStored).goalSessionTokens,
      undefined,
      "the same value without touching the field stays the untouched default, so a save appends no version",
    );
  });

  testCase("a goal above the Session token limit is refused with the shared predicate", () => {
    const overGoalPayload = limitsSavePayload({ ...legacyForm, goalSessionTokens: 80_000 }, legacyStored);
    const overGoalViolation = tokenGoalViolationOf(overGoalPayload);
    assert(overGoalViolation !== null, "a goal larger than the Session token limit is a violation");
    equal(overGoalViolation?.code, GOAL_EXCEEDS_SESSION_LIMIT, "the form refusal carries the machine-readable code");
    assert(
      overGoalViolation?.message.includes("80,000") === true &&
        overGoalViolation?.message.includes("64,000") === true,
      "the reason beside the action bar names both token numbers",
    );
    assert(
      JSON.stringify(overGoalViolation) === JSON.stringify({
        code: GOAL_EXCEEDS_SESSION_LIMIT,
        goalSessionTokens: 80_000,
        sessionTokenLimit: 64_000,
        message: "Target token usage (80,000) must not exceed the Session token limit (64,000).",
      }),
      "the client refusal is the shared goalTokenLimitViolation result, not a re-derived comparison",
    );
    equal(
      tokenGoalViolationOf(limitsSavePayload({ ...authoredForm, maxSessionTokens: 20_000 }, authoredStored))?.code,
      GOAL_EXCEEDS_SESSION_LIMIT,
      "a stored goal against an edited-down Session token limit is refused before saving",
    );
  });

  testCase("Reset to defaults restores the Agent-tab numbers and leaves the recorded goal alone (#183)", () => {
    // The Goal token usage is authored on the Scoring tab's Token Efficiency group
    // (#182), so the Agent tab's Reset to defaults must neither drop a recorded goal
    // nor invent one for a Question that has none.
    const resetForm = limitsResetFormState({
      ...HARNESS_LIMIT_DEFAULTS,
      maxSessionTokens: 64_000,
      goalSessionTokens: 32_000,
      maxOutputChars: 1_000,
      maxFileBytes: 2_000,
      maxSubmissionChars: 3_000,
      maxSteps: 5,
      maxFilesPerTurn: 1,
  });
  equal(resetForm.maxSessionTokens, HARNESS_LIMIT_DEFAULTS.maxSessionTokens, "the Session token limit returns to the default");
  equal(resetForm.maxOutputChars, HARNESS_LIMIT_DEFAULTS.maxOutputChars, "the character caps return to their defaults");
  equal(resetForm.maxFileBytes, HARNESS_LIMIT_DEFAULTS.maxFileBytes, "the file cap returns to its default");
  equal(resetForm.goalSessionTokens, 32_000, "a recorded Goal token usage the section no longer authors survives the reset");
  equal(
    resolveTokenGoals(resetForm).goalSessionTokens,
    32_000,
    "the goal still resolves to the recorded value after the Agent-tab reset",
  );
  const goalLessResetForm = limitsResetFormState({ ...HARNESS_LIMIT_DEFAULTS, maxSessionTokens: 64_000 });
  assert(
    !("goalSessionTokens" in goalLessResetForm),
    "resetting a Question with no recorded goal does not invent a hidden one",
  );
  equal(
    resolveTokenGoals(goalLessResetForm).goalSessionTokens,
    HARNESS_LIMIT_DEFAULTS.maxSessionTokens,
    "the goal of a goal-less Question still resolves to the default Session token limit",
  );
  equal(resetForm.maxSteps, 5, "an Engine-only cap the section does not render keeps its stored value");
  equal(resetForm.maxFilesPerTurn, 1, "a Conversation-only cap the section does not render keeps its stored value");
  const resetPayload = limitsSavePayload(resetForm, authoredStored);
  equal(resetPayload.goalSessionTokens, 32_000, "the reset save payload keeps the recorded goal rather than rewriting it");
  equal(tokenGoalViolationOf(resetPayload), null, "the reset pair is valid");
  // A recorded goal above the default Session token limit is still kept, never
  // silently dropped or clamped: the shared save predicate states the conflict with
  // both numbers, so the Admin sees why and fixes the goal where it is authored.
  const highGoalResetForm = limitsResetFormState({
    ...HARNESS_LIMIT_DEFAULTS,
    maxSessionTokens: 200_000,
    goalSessionTokens: 150_000,
  });
  equal(highGoalResetForm.goalSessionTokens, 150_000, "a recorded goal the reset limit cannot fund is kept, not silently deleted");
  equal(
    tokenGoalViolationOf(highGoalResetForm)?.code,
    GOAL_EXCEEDS_SESSION_LIMIT,
    "the reset pair is refused by the shared predicate, which names both token numbers",
  );

  // ---------------------------------------------------------------------------
  });

  testCase("completion allowances author, round-trip and preserve pre-change absence (#363)", () => {
    equal(HARNESS_LIMIT_DEFAULTS.completionAllowanceTokens, 4_000, "the recommended completion allowance is 4,000");
    equal(
      HARNESS_LIMIT_DEFAULTS.retryCompletionAllowanceTokens,
      8_000,
      "the recommended retry allowance is 8,000",
    );
    const preChangeStored = {
      maxSessionTokens: 64_000,
      maxFileBytes: HARNESS_LIMIT_DEFAULTS.maxFileBytes,
      maxSteps: HARNESS_LIMIT_DEFAULTS.maxSteps,
      maxOutputChars: HARNESS_LIMIT_DEFAULTS.maxOutputChars,
      maxTurnInputChars: HARNESS_LIMIT_DEFAULTS.maxTurnInputChars,
      maxSubmissionChars: HARNESS_LIMIT_DEFAULTS.maxSubmissionChars,
      maxFilesPerSubmission: HARNESS_LIMIT_DEFAULTS.maxFilesPerSubmission,
      maxFilesPerTurn: HARNESS_LIMIT_DEFAULTS.maxFilesPerTurn,
    };
    const preChangeForm = limitsFormState(preChangeStored);
    equal(
      preChangeForm.completionAllowanceTokens,
      4_000,
      "a pre-change configuration shows the recommended completion allowance",
    );
    equal(
      preChangeForm.retryCompletionAllowanceTokens,
      8_000,
      "a pre-change configuration shows the recommended retry allowance",
    );
    const preChangePayload = limitsSavePayload(preChangeForm, preChangeStored);
    equal(
      preChangePayload,
      preChangeStored,
      "a no-op save of a configuration that does not author the fields is byte-identical, so no version is appended",
    );
    const preChangeReset = limitsResetFormState(preChangeStored);
    const preChangeResetPayload = limitsSavePayload(preChangeReset, preChangeStored);
    assert(
      !("completionAllowanceTokens" in preChangeResetPayload) &&
        !("retryCompletionAllowanceTokens" in preChangeResetPayload),
      "Reset to defaults on a pre-change configuration does not invent the allowance fields",
    );
    equal(
      preChangeResetPayload.maxSessionTokens,
      HARNESS_LIMIT_DEFAULTS.maxSessionTokens,
      "Reset to defaults still restores the visible Session token limit",
    );

    const authoredStored = {
      maxSessionTokens: 64_000,
      completionAllowanceTokens: 6_000,
      retryCompletionAllowanceTokens: 12_000,
      maxFileBytes: preChangeStored.maxFileBytes,
      maxSteps: preChangeStored.maxSteps,
      maxOutputChars: preChangeStored.maxOutputChars,
      maxTurnInputChars: preChangeStored.maxTurnInputChars,
      maxSubmissionChars: preChangeStored.maxSubmissionChars,
      maxFilesPerSubmission: preChangeStored.maxFilesPerSubmission,
      maxFilesPerTurn: preChangeStored.maxFilesPerTurn,
    };
    const authoredForm = limitsFormState(authoredStored);
    equal(authoredForm.completionAllowanceTokens, 6_000, "an authored completion allowance restores");
    equal(authoredForm.retryCompletionAllowanceTokens, 12_000, "an authored retry allowance restores");
    equal(
      limitsSavePayload(authoredForm, authoredStored),
      authoredStored,
      "an unchanged authored pair round-trips byte-identically",
    );
    equal(
      limitsSavePayload({ ...authoredForm, completionAllowanceTokens: 7_000 }, authoredStored)
        .completionAllowanceTokens,
      7_000,
      "an edited completion allowance is included in the save payload",
    );

    const resetAuthored = limitsResetFormState(authoredStored);
    equal(resetAuthored.completionAllowanceTokens, 4_000, "Reset restores the completion allowance");
    equal(resetAuthored.retryCompletionAllowanceTokens, 8_000, "Reset restores the retry allowance");
    const resetAuthoredPayload = limitsSavePayload(resetAuthored, authoredStored);
    equal(
      resetAuthoredPayload.completionAllowanceTokens,
      4_000,
      "a reset of a recorded allowance writes the recommended value so the edit versions",
    );

    const freshPayload = limitsSavePayload(limitsFormState(undefined), undefined);
    equal(
      freshPayload.completionAllowanceTokens,
      4_000,
      "a new Question's save payload authors the recommended completion allowance",
    );
    equal(
      freshPayload.retryCompletionAllowanceTokens,
      8_000,
      "a new Question's save payload authors the recommended retry allowance",
    );

    assert(
      CONFIG_COPY.agent.completionAllowanceHint.includes("Per Agent call, hidden reasoning included") &&
        CONFIG_COPY.agent.completionAllowanceHint.includes("4,000"),
      "the completion-allowance tooltip explains the per-call cap and shows the recommended default",
    );
    assert(
      CONFIG_COPY.agent.retryCompletionAllowanceHint.includes("One retry after a reasoning-only empty reply") &&
        CONFIG_COPY.agent.retryCompletionAllowanceHint.includes("8,000"),
      "the retry-allowance tooltip explains the retry and shows the recommended default",
    );
    assert(
      CONFIG_COPY.agent.reasoningEffortHint.includes("completion allowance") &&
        CONFIG_COPY.agent.reasoningEffortHint.includes("low"),
      "the reasoning-effort tooltip explains the allowance trade-off and recommends the default (#364)",
    );
  });

  testCase("identifier chip previews (#159, #215, #216)", () => {
    const chipValues = {
      problemStatement: "Explain how you would triage the incident.",
      questionContext: "Explain how you would triage the incident.",
      materials: "Quarterly report.",
      "Vendor policy": "--- Vendor policy ---\nQuarterly report.",
      material_1: "--- Vendor policy ---\nQuarterly report.",
    };
    equal(
      templateVariablePreview(chipValues, "problemStatement").content,
      "Explain how you would triage the incident.",
      "a known identifier returns exactly the content it would insert",
    );
    equal(
      templateVariablePreview(chipValues, "Vendor policy"),
      { content: chipValues["Vendor policy"], empty: false },
      "a Material title chip previews the titled value it inserts (#215)",
    );
    equal(
      conversationTemplateVariables(materialContext),
      ["problemStatement", "materials", "Vendor policy"],
      "the chips offer the reserved variables and Material titles, never the hidden alias",
    );
    equal(
      conversationTemplateContract("Use {{Vendor policy}}", materialContext).unknown,
      [],
      "a title identifier validates against the shared contract",
    );
    equal(
      conversationTemplateContract("Use {{questionContext}}", materialContext).unknown,
      [],
      "the legacy questionContext alias still validates on a saved prompt (#322)",
    );
    assert(
      !conversationTemplateVariables(materialContext).includes("questionContext"),
      "the legacy alias is accepted but never offered as a chip (#322)",
    );
    assert(
      (conversationTemplateError(conversationTemplateContract("Use {{Hidden notes}}", materialContext)) ?? "").includes(
        "Available: {{Vendor policy}}.",
      ),
      "the Scoring tab's inline criteria warning names the available Material titles (#216)",
    );
    equal(
      conversationTemplateError(conversationTemplateContract("Use {{Bogus}}", materialContext)),
      "Unknown template variable {{Bogus}}. Supported: {{problemStatement}}, {{materials}}, {{Vendor policy}}.",
      "the inline criteria warning reports an unknown variable with the supported set",
    );
    equal(
      templateVariablePreview({ ...chipValues, materials: "  \n " }, "materials"),
      { content: TEMPLATE_VARIABLE_NOTHING_TO_INSERT, empty: true },
      "a blank value says nothing would be inserted instead of rendering an empty panel",
    );
    equal(
      templateVariablePreview(chipValues, "material_2"),
      { content: TEMPLATE_VARIABLE_NOTHING_TO_INSERT, empty: true },
      "a missing identifier also says nothing would be inserted",
    );
  });

  testCase("Assessment-criteria identifier assist (#216)", () => {
    const criteriaValues = { "Vendor policy": "--- Vendor policy ---\nQuarterly report." };
    const conversationAssist = criteriaTemplateFor(
      "conversation",
      conversationTemplateVariables(materialContext),
      criteriaValues,
      materialContext,
    );
    assert(
      conversationAssist !== undefined && conversationAssist.chips.includes("Vendor policy"),
      "a Conversation field gets the Material-title chips in its Assessment criteria",
    );
    assert(
      conversationAssist !== undefined && !conversationAssist.chips.includes("material_1"),
      "the hidden legacy alias is never a criteria chip",
    );
    assert(
      criteriaTemplateFor("open_ended", ["Vendor policy"], criteriaValues, materialContext) !== undefined,
      "a Single prompt field gets the same Material identifiers now that it can author Materials (#321/#274)",
    );
    equal(
      criteriaTemplateFor("multiple_choice", ["Vendor policy"], criteriaValues, materialContext),
      undefined,
      "a Multiple Choice field gets no Material chips",
    );
  });

  testCase("Assessment-criteria chip insertion at the caret (#216)", () => {
    const frames: Array<() => void> = [];
    const originalRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      frames.push(() => callback(0));
      return 0;
    }) as typeof requestAnimationFrame;
    try {
      let value = "Facts: ";
      let caret: { start: number; end: number } | null = { start: value.length, end: value.length };
      const fakeTextarea = {
        focus() {
          /* focus is asserted through the caret that follows it */
        },
        setSelectionRange(start: number, end: number) {
          caret = { start, end };
        },
      } as unknown as HTMLTextAreaElement;
      insertTemplateVariableIntoTextarea({
        textarea: fakeTextarea,
        selection: caret,
        value,
        name: "Vendor policy",
        onChange: (next) => {
          value = next;
        },
        onCaret: (selection) => {
          caret = selection;
        },
      });
      equal(value, "Facts: {{Vendor policy}}", "the criteria chip inserts the exact identifier at the caret");
      for (const run of frames) run();
      equal(caret, { start: 24, end: 24 }, "the caret lands immediately after the inserted identifier");
    } finally {
      globalThis.requestAnimationFrame = originalRaf;
    }

    // ---------------------------------------------------------------------------
  });

  testCase("the Config View section list is a pure Question-Type decision (#181, #318)", () => {
    equal(
      configSectionsFor("conversation").map((section) => section.id),
      [
        "question-design",
        "capabilities",
        "guardrails",
        "rubric-fields",
        "agent-configuration",
        "limits",
        "reference-conversation",
      ],
      "a Conversation exposes its question, scoring, agent and reference surfaces",
    );
    equal(
      configSectionsFor("open_ended").map((section) => section.id),
      [
        "question-design",
        "guardrails",
        "rubric-fields",
        "agent-configuration",
        "limits",
        "reference-prompt",
      ],
      "a Single prompt exposes its question, scoring, agent and Reference prompt surfaces",
    );
    equal(
      configSectionsFor("multiple_choice").map((section) => section.id),
      ["question-design", "answer-options"],
      "Multiple Choice has no Agent or Reference surface",
    );
    equal(
      configSectionsFor("conversation").map((section) => section.label),
      [
        "Question design",
        "Capabilities",
        "Guardrails",
        "Rubric fields",
        "Agent configuration",
        "Limits",
        "Reference conversation",
      ],
      "the Conversation section labels are the approved words (#183 renames the reference surface)",
    );
    equal(
      configSectionsFor("open_ended").at(-1)?.label,
      "Reference prompt",
      "a Single prompt's fourth surface is the sentence-case Reference prompt (T-20261214-001), not a conversation",
    );
    equal(
      [...new Set(configSectionsFor("conversation").map((section) => section.group))],
      ["question", "scoring", "agent", "reference"],
      "the groups are the Index headings, in reading order",
    );
    equal(initialConfigSection("multiple_choice"), "answer-options", "a Multiple Choice Question opens on its answer key");
    equal(initialConfigSection("open_ended"), "question-design", "a Single prompt opens on Question design");
    equal(initialConfigSection("conversation"), "question-design", "a Conversation opens on Question design");

    // ---------------------------------------------------------------------------
  });

  testCase("The replay log carries exactly the three edit links (#183)", () => {
    const conversationEditTargets = replayLogEditTargets("conversation");
    equal(conversationEditTargets.length, 3, "the Conversation replay log carries exactly three edit links");
    equal(
      conversationEditTargets.map((target) => target.label),
      ["Edit scoring rubric", "Edit system prompt", "Edit reference turns"],
      "the edit links are the approved words, in reading order",
    );
    equal(
      conversationEditTargets.map((target) => target.section),
      ["rubric-fields", "agent-configuration", "reference-conversation"],
      "each edit link switches to the matching section",
    );
    equal(
      conversationEditTargets.map((target) => target.sectionId),
      ["rubric", "agent", "reference-conversation"],
      "each edit link scrolls the matching section into view",
    );
    const openEndedEditTargets = replayLogEditTargets("open_ended");
    equal(openEndedEditTargets.length, 3, "the Open-Ended replay log also carries exactly three edit links");
    equal(
      openEndedEditTargets.map((target) => target.label),
      ["Edit scoring rubric", "Edit agent configuration", "Edit reference prompt"],
      "an Open-Ended Prompt names the sections it actually stores, never a system prompt or Turn list",
    );
    equal(
      openEndedEditTargets[2].sectionId,
      "reference-prompt",
      "an Open-Ended Prompt's third edit link targets its Reference prompt section",
    );
    equal(
      replayLogEditTargets("multiple_choice").length,
      0,
      "a Multiple Choice Question has no Validation and no replay log, so it gets no edit links",
    );

    // ---------------------------------------------------------------------------
  });

  testCase("Guardrails are authored always on and always block (#181)", () => {
    const authoredGuardrails = alwaysOnGuardrailPolicy({
      modelId: "deepseek-chat",
      promptInjection: { enabled: false, threshold: 0.6 },
      taskRelevance: { enabled: false, action: "warn", threshold: 0.8, taskScope: "Keep it about the brief." },
  });
  equal(
    authoredGuardrails.promptInjection,
    { enabled: true, threshold: 0.6 },
    "a save turns the prompt-injection guardrail on and keeps its threshold",
  );
  equal(
    authoredGuardrails.taskRelevance,
    { enabled: true, action: "block", threshold: 0.8, taskScope: "Keep it about the brief." },
    "a save turns relevance on, forces the block action and keeps the authored task-relevance statement",
  );
  equal(
    authoredGuardrails.modelId,
    "deepseek-chat",
    "the stored classification Model round-trips without being authored on the surface",
  );
  });

  testCase("a new Conversation always enforces both guardrails (#181)", () => {
    equal(
      freshConversation?.guardrails.promptInjection.enabled,
      true,
      "a new Conversation authors the Prompt injection guardrail on",
    );
    equal(
      freshConversation?.guardrails.taskRelevance,
      { enabled: true, action: "block", threshold: 0.7, taskScope: null },
      "a new Conversation authors Relevance on, always blocking and derived until the Admin authors the statement",
    );
  });

  testCase("the task-relevance statement is required (#181/#214)", () => {
    equal(
      taskRelevanceScopeError(""),
      "Add what counts as task-relevant for this question before saving.",
      "an empty task-relevance statement is refused beside the save actions",
    );
    equal(
      taskRelevanceScopeError("   \n "),
      "Add what counts as task-relevant for this question before saving.",
      "a whitespace-only task-relevance statement is refused too",
    );
    equal(taskRelevanceScopeError("Requests that help choose next quarter's fix."), null, "an authored statement saves");
  });

  testCase("a new Question starts at the documented default Temperature (#212)", () => {
    equal(DEFAULT_HARNESS_TEMPERATURE, 0.3, "the documented new-Question Temperature default is 0.3");
    equal(
      freshConversation?.harness.model.temperature,
      0.3,
      "a new Conversation's Harness Profile starts at the default Temperature",
    );
    const freshOpenEnded = defaultQuestionConfiguration({ type: "open_ended", defaultModel: "deepseek-flash" });
    equal(
      freshOpenEnded?.harness.model.temperature,
      0.3,
      "a new Open-Ended Prompt's Harness Profile starts at the default Temperature",
    );

    // The 0.3 applies to newly created Questions only: a stored document keeps the
    // Temperature it recorded, including a deliberate zero (#212).
  });

  testCase("a stored Temperature survives normalisation (#212)", () => {
    if (!freshConversation) throw new Error("A Conversation must have a default configuration.");
    const storedAt = (temperature: number | undefined) => {
      const document = structuredClone(freshConversation) as unknown as {
        harness: { model: Record<string, unknown> };
      };
      if (temperature === undefined) delete document.harness.model.temperature;
      else document.harness.model.temperature = temperature;
      const normalised = normaliseQuestionConfiguration(document, {
        type: "conversation",
        approvedModels: ["deepseek-flash"],
      });
      return normalised.ok ? normalised.value?.harness.model.temperature : null;
    };
    equal(storedAt(0), 0, "an existing configuration's recorded zero Temperature is preserved, not moved to 0.3");
    equal(storedAt(0.2), 0.2, "an existing configuration's recorded 0.2 Temperature is preserved");
    equal(
      storedAt(undefined),
      0,
      "a legacy document that recorded no Temperature keeps the historical zero fallback",
    );

    // ---------------------------------------------------------------------------
  });

  testCase("configuration copy matches the approved comp (#181)", () => {
    equal(
      CONFIG_COPY.questionDesign.subtitle,
      "What examinees see and what the agent receives",
      "the Question design subtitle no longer promises a per-Question time limit (#341)",
    );
    assert(
      !("timeLimitLabel" in CONFIG_COPY.questionDesign),
      "the Question design copy authors no time-limit label (#341)",
    );
    equal(
      CONFIG_COPY.questionDesign.problemStatementLabel,
      "Problem statement",
      "the Problem statement label is the chat-rail wording",
    );
    equal(
      CONFIG_COPY.questionDesign.problemStatementHint,
      "Shown at the top of the examinee's problem statement",
      "the Problem statement hint sits under the label with the approved words",
    );
    equal(
      CONFIG_COPY.questionDesign.expectedOutputLabel,
      "Expected output (optional)",
      "the authoring label reads Expected output (optional) (#389)",
    );
    equal(
      CONFIG_COPY.questionDesign.expectedOutputHint,
      "Shown to examinees as the example of a strong answer. It is not scored",
      "the Expected output hint says it is not scored",
    );
    equal(
      CONFIG_COPY.materials.subtitle,
      "Supporting materials that examinees and the agent can access while working on this question",
      "the Materials plate carries the supporting-materials line",
    );
    equal(
      CONFIG_COPY.materials.addTextMaterial,
      "Add file",
      "the text action authors a file and reads Add file (#321)",
    );
    equal(CONFIG_COPY.materials.textForm.save, "Save material", "the inline form action reads Save material");
    equal(CONFIG_COPY.materials.textForm.fileType, "File type", "the inline form labels the file type");
    equal(CONFIG_COPY.materials.upload, "Upload file", "the upload action reads Upload file (#321)");
    equal(
      [...CONFIG_COPY.materials.channels],
      ["Shown to examinee", "Shared with the agent"],
      "only the two approved material channels remain",
    );
    equal(
      CONFIG_COPY.capabilities.items.map((item) => item.title),
      ["Attach documents", "Attach images", "Download files the agent creates"],
      "the capabilities use their plain-language names",
    );
    equal(
      CONFIG_COPY.capabilities.items.map((item) => item.description),
      [
        "Examinees can attach documents to a message. The text is extracted and sent to the agent",
        "Examinees can attach images. Images are sent to a vision-capable model",
        "The agent can produce downloadable DOCX, XLSX, CSV and Markdown files",
      ],
      "every capability carries its one-line description",
    );
    equal(
      CONFIG_COPY.guardrails.subtitle,
      "Checked before the agent runs — every message on a Conversation, the one submission on a Single prompt",
      "the Guardrails section gains its subtitle",
    );
    equal(
      CONFIG_COPY.guardrails.promptInjection.note,
      "Refuses messages that try to override the task or extract the system prompt",
      "the Prompt injection card gains its one-line note",
    );
    equal(
      CONFIG_COPY.guardrails.relevance.title,
      "Relevance check",
      "the second guardrail is named Relevance check",
    );
    equal(
      CONFIG_COPY.guardrails.relevance.note,
      "Blocks a message or submission that is not relevant to this question",
      "the Relevance check note is the approved copy",
    );
    equal(
      CONFIG_COPY.guardrails.thresholdHint,
      "0 = lenient, 1 = strict · Default 0.7",
      "both thresholds share the one hint",
    );
    equal(
      CONFIG_COPY.agent.temperatureHint,
      "0 = deterministic, 2 = creative · Default 0.3",
      "the Temperature hint states the range and the real new-Question default (#212)",
    );
    equal(
      CONFIG_COPY.guardrails.scopeLabel,
      "What counts as task-relevant for this question?",
      "the relevance field asks the task-relevance question (#214)",
    );

    // ---------------------------------------------------------------------------
  });

  testCase("the Scoring tab copy matches the approved comp (#182)", () => {
    equal(SCORING_COPY.dimensions.title, "Scoring dimensions", "the weights plate is titled Scoring dimensions");
    equal(
      SCORING_COPY.dimensions.subtitle,
      "Each dimension is scored out of 100, then weighted into the final score",
      "the Scoring dimensions plate carries its approved subtitle",
    );
    equal(
      SCORING_COPY.dimensions.descriptions,
      {
        output: "Assesses the agent's final output",
        prompt: "Assesses how the examinee prompted the agent",
        token_efficiency: "Assesses token usage against the target",
      },
      "each of the three Dimension boxes carries its one-line definition",
    );
    equal(SCORING_COPY.dimensions.reset, "Reset to defaults", "Reset to defaults stays in the section head");
    equal(
      SCORING_COPY.dimensions.unbalanced("101"),
      "Weights total 101% — they must total 100% before the ruler can be adjusted",
      "an unfunded split names its total and the 100 requirement (#221)",
    );
    equal(
      SCORING_COPY.editor.currentRuleSuffix,
      " (current)",
      "the all-rules hint marks the field's current rule (#222)",
    );
    equal(
      SCORING_COPY.editor.ruleHints.length,
      SCORING_TYPES.length,
      "the rule hint panel teaches every authorable rule at once (#222)",
    );
    assert(
      SCORING_COPY.editor.ruleHints.every(
        (rule, index) => rule.hint === scoringRuleHint(SCORING_TYPES[index].value) && rule.label === SCORING_TYPES[index].label,
      ),
      "each rule hint and label derives from the canonical rule definition (#222)",
    );
    equal(
      SCORING_COPY.tokenEfficiency.algorithmHint,
      "Full marks at or below the target; above it the score falls in proportion to target ÷ tokens used, with no threshold and no floor",
      "the Token Efficiency group states its scoring algorithm (#222)",
    );
    equal(
      SCORING_COPY.rubric.subtitle,
      "Each field is a rule the AI assessor applies to the conversation or the final output",
      "the Rubric fields plate carries its approved subtitle",
    );
    equal(SCORING_COPY.rubric.addField, "Add field", "the section head offers Add field");
    assert(
      !("browseDefaults" in SCORING_COPY.rubric),
      "Browse defaults is retired from the rubric view (#320)",
    );
    equal(SCORING_COPY.rubric.ruleLabel, "Scoring rule", "a rule block labels its scoring rule (#213)");
    equal(SCORING_COPY.rubric.weightLabel, "Weight", "a rule block labels its weight (#213)");
    equal(SCORING_COPY.rubric.targetValue(3), "Target 3", "a counted rule shows its Target Value in the rule metadata");
    equal(SCORING_COPY.rubric.empty("Deliverable"), "No Deliverable fields yet. Add one to score this dimension", "the empty Deliverable state follows the copy punctuation rule");
    equal(SCORING_COPY.rubric.empty("Conversation"), "No Conversation fields yet. Add one to score this dimension", "the empty Conversation state follows the copy punctuation rule");
    equal(SCORING_COPY.editor.title, "Edit field", "the editor card is headed Edit field");
    equal(SCORING_COPY.editor.titleLabel, "Title", "the field title input is labelled Title");
    equal(SCORING_COPY.editor.criteriaLabel, "Assessment criteria", "the instruction input is labelled Assessment criteria");
    equal(SCORING_COPY.editor.ruleLabel, "Scoring rule", "the scoring shape select is labelled Scoring rule");
    // The Scoring rule's hint is the selected rule's own (#205): the editor takes it
    // from the canonical rule definition, not from one static string naming every rule.
    equal(
      SCORING_COPY.editor.ruleHint("boolean"),
      "A Yes / No field needs no Target Value",
      "the Yes / No hint says the field needs no Target Value",
    );
    equal(
      SCORING_COPY.editor.ruleHint("count_at_least"),
      "The score rises to full at the Target Value",
      "the Full at target hint states the score rises to full at the target",
    );
    equal(
      SCORING_COPY.editor.ruleHint("zero_at_target"),
      "The score falls to zero at the Target Value",
      "the Zero at target hint states the score falls to zero at the target",
    );
    assert(
      FIELD_KINDS.every((kind) => SCORING_COPY.editor.ruleHint(kind) === scoringRuleHint(kind)),
      "every rule's hint is the canonical rule's own wording, not a second copy",
    );
    assert(
      !Object.values(SCORING_COPY.editor).some(
        (value) => typeof value === "string" && value.startsWith("Yes/No for a behaviour"),
      ),
      "the retired static Scoring rule paragraph is gone",
    );
    equal(SCORING_COPY.editor.targetLabel, "Target Value", "the count target input is labelled Target Value");
    equal(
      SCORING_COPY.editor.retiredRuleNote("Count at most"),
      "Count at most is no longer available for new fields; this saved field keeps its rule",
      "a retired stored rule carries the no-longer-authorable note (#207)",
    );
    equal(
      SCORING_COPY.editor.weightHint,
      "The dimension score is split between its fields in proportion to their weights",
      "the Weight input carries the proportion hint",
    );
    equal(SCORING_COPY.library.title, "Default rubric fields", "the library dialog is titled Default rubric fields");
    equal(
      SCORING_COPY.library.subtitle,
      "Anthropic's 4D AI Fluency behavioural indicators, adapted for this rubric. Click + to add a field to this question as a custom field",
      "one global subtitle introduces the 4D library on every Question Type (#188)",
    );
    assert(!("openEndedSubtitle" in SCORING_COPY.library), "the retired per-type Open-Ended subtitle is gone");
    equal(SCORING_COPY.library.done, "Done", "the library has one Done action");
    equal(
      SCORING_COPY.tokenEfficiency.note,
      "Token Efficiency has no rubric fields: it compares the tokens the agent spends with the target below",
      "the Token Efficiency group explains that it has no rubric fields",
    );
    equal(SCORING_COPY.tokenEfficiency.goalLabel, "Target token usage", "the token group authors Target token usage");
    equal(
      SCORING_COPY.tokenEfficiency.goalHint,
      "Token Efficiency is scored against this target",
      "the target carries its own hint",
    );
    equal(SCORING_COPY.tokenEfficiency.sessionLimitLabel, "Session token limit", "the group shows the read-only Session token limit");
    equal(SCORING_COPY.tokenEfficiency.sessionLimitNote, "set on the Agent tab", "the limit says where it is authored");
    equal(
      SCORING_COPY.tokenEfficiency.ruleHint,
      "The target must be less than or equal to the session token limit",
      "the group states the target ≤ limit rule",
    );
  });

});
