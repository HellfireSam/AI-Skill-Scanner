/**
 * Unit tests for admin question input parsing: multi-select answer keys,
 * question-type conversion and validation rules.
 * Run with: npm run test:questions
 */

import { DEFAULT_QUESTION_TIME_LIMIT_SECONDS, parseQuestionBody } from "../src/lib/question-input";
import {
  ASSESSMENT_TIME_LIMIT_MAX_MINUTES,
  ASSESSMENT_TIME_LIMIT_MIN_MINUTES,
  assessmentTimeLimitError,
  assessmentTimeLimitMinutesFromSeconds,
  assessmentTimeLimitSeconds,
} from "../src/lib/assessment-draft";
import { computeConfigurationHash, defaultQuestionConfiguration } from "../src/lib/question-configuration";
import {
  buildQuestionConfigFile,
  parseQuestionConfigFile,
  serialiseQuestionConfigFile,
} from "../src/lib/question-config-file";
import {
  DEFAULT_CAPABILITIES,
  type DimensionWeights,
  type McOption,
  type QuestionInstrumentShell,
  type QuestionRecord,
  type RubricField,
} from "../src/lib/types";
import { suite, assert } from "../tests/harness/index";
import { equal } from "../tests/harness/index";

suite("questions", async () => {


const openWeights: DimensionWeights = {
  output: 50,
  prompt: 35,
  token_efficiency: 15,
};
const mcWeights: DimensionWeights = { output: 100, prompt: 0, token_efficiency: 0 };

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
  allowCopy: { problemStatement: true, expectedOutput: true, materials: true },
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

const conversationWeights: DimensionWeights = {
  output: 45,
  prompt: 45,
  token_efficiency: 10,
};

const conversationRecord: QuestionRecord = {
  ...openRecord,
  key: "conversation-question",
  title: "Conversation question",
  type: "conversation",
  timeLimitSeconds: 900,
  dimensionWeights: conversationWeights,
  fields: [],
  capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true },
};

console.log("conversation instrument authoring (ADR-0036, #59; editable Prompting #390)");
const conversationBody = {
  type: "conversation",
  fields: [
    {
      key: "conv_prompt_clarity",
      label: "Clarifies the goal before asking for work",
      description: "The examinee states the goal first.",
      kind: "boolean",
      target: 1,
      weight: 1,
      dimension: "prompt",
      guidance: "Point at the goal sentence.",
      behaviour: "Audience and purpose",
    },
    {
      label: "Delivers the requested structure",
      kind: "count_at_least",
      target: 3,
      dimension: "output",
      behaviour: "Prompt structure",
    },
  ],
};
const conversationFields = parseQuestionBody(conversationBody, conversationRecord);
assert(conversationFields.ok, "a Conversation rubric parses with Prompting customisation on");
if (conversationFields.ok) {
  // #390: with the default flag on, Prompting rows are edited like Deliverable
  // rows: the authored title, description, guidance and Behaviour tag survive,
  // and a new field gets a stable generated key.
  assert(
    conversationFields.value.fields.length === 2,
    "the authored Prompting row and the authored Deliverable row are kept",
  );
  assert(
    conversationFields.value.fields[0].key === "conv_prompt_clarity" &&
      conversationFields.value.fields[0].label === "Clarifies the goal before asking for work",
    "an authored Prompting title and its stable key round-trip",
  );
  assert(
    conversationFields.value.fields[0].guidance === "Point at the goal sentence.",
    "the Prompting question-specific guidance round-trips",
  );
  assert(
    conversationFields.value.fields[0].behaviour === "Audience and purpose",
    "an authored Behaviour tag is preserved on a Prompting field (#390)",
  );
  assert(
    !conversationFields.value.fields.some((field) => "sourceRef" in field),
    "a supplied source reference is tolerated and ignored (#387)",
  );
  assert(
    conversationFields.value.fields[1].behaviour === "Prompt structure",
    "an authored Behaviour tag is preserved on a Deliverable field (#385)",
  );
  assert(
    !("elicitation" in conversationFields.value.fields[0]),
    "a supplied Applies-to value is tolerated but never parsed into the field",
  );
}

// The deployment kill switch returns the old locked five: submitted Prompting
// rows reduce to the default five, preserving only their guidance (#390).
process.env.PROMPTING_CUSTOMISATION_ENABLED = "off";
const lockedConversation = parseQuestionBody(conversationBody, conversationRecord);
delete process.env.PROMPTING_CUSTOMISATION_ENABLED;
assert(lockedConversation.ok, "a Conversation rubric parses with Prompting customisation off");
if (lockedConversation.ok) {
  assert(
    lockedConversation.value.fields.length === 6,
    "the five fixed Conversation fields plus the authored Deliverable field are kept when locked",
  );
  assert(
    lockedConversation.value.fields.slice(0, 5).every((field) => field.dimension === "prompt"),
    "the five fixed prompt fields lead the instrument when locked",
  );
  assert(
    lockedConversation.value.fields[0].key === "conv_prompt_clarity" &&
      lockedConversation.value.fields[0].label === "Prompt Clarity",
    "the fixed title and key win over the submitted prompt row when locked",
  );
  assert(
    lockedConversation.value.fields[0].guidance === "Point at the goal sentence.",
    "the locked five keep the authored question-specific guidance",
  );
  assert(
    lockedConversation.value.fields[0].behaviour === null,
    "the fixed five carry no authored Behaviour tag when locked",
  );
}

console.log("Deliverable Behaviour tag authoring (#385)");
const taggedOutput = parseQuestionBody(
  {
    type: "open_ended",
    fields: [
      {
        label: "Tagged output",
        description: "The output meets the case brief.",
        kind: "boolean",
        target: 1,
        weight: 1,
        dimension: "output",
        behaviour: "Evidence discipline",
      },
    ],
  },
  openRecord,
);
assert(
  taggedOutput.ok && taggedOutput.value.fields[0].behaviour === "Evidence discipline",
  "an authored Behaviour tag on a Single prompt Deliverable field parses",
);
const invalidBehaviour = parseQuestionBody(
  {
    type: "open_ended",
    fields: [
      {
        label: "Bad tag",
        description: "The output meets the case brief.",
        kind: "boolean",
        target: 1,
        weight: 1,
        dimension: "output",
        behaviour: "Question-specific correction",
      },
    ],
  },
  openRecord,
);
assert(
  !invalidBehaviour.ok && invalidBehaviour.error.includes("behaviour"),
  "an unsupported Behaviour tag is refused",
);
const promptBehaviour = parseQuestionBody(
  {
    type: "open_ended",
    fields: [
      {
        label: "Prompt side",
        description: "The prompt names the audience.",
        kind: "boolean",
        target: 1,
        weight: 1,
        dimension: "prompt",
        behaviour: "Evidence discipline",
      },
    ],
  },
  openRecord,
);
assert(
  promptBehaviour.ok && promptBehaviour.value.fields[0]?.behaviour === "Evidence discipline",
  "a Behaviour tag on a Prompting field is accepted (#390)",
);

const behaviourShell = (behaviour?: string): QuestionInstrumentShell => ({
  type: "open_ended",
  statement: "Write the output for this question.",
  timeLimitSeconds: 600,
  nRuns: 1,
  dimensionWeights: openWeights,
  capabilities: { ...DEFAULT_CAPABILITIES },
  maxAttempts: 1,
  attemptAggregation: "highest",
  fields: [
    {
      key: "del_output",
      label: "Output",
      description: "The output meets the brief.",
      kind: "boolean",
      target: 1,
      weight: 1,
      dimension: "output",
      guidance: null,
      sortOrder: 0,
      ...(behaviour === undefined ? {} : { behaviour: behaviour as RubricField["behaviour"] }),
    },
  ],
  options: [],
});
const untaggedHash = computeConfigurationHash(behaviourShell(), "open_ended", null);
assert(
  computeConfigurationHash(behaviourShell("Evidence discipline"), "open_ended", null) !== untaggedHash,
  "the authored Behaviour tag enters the configuration fingerprint",
);
assert(
  computeConfigurationHash(behaviourShell("Unclassified"), "open_ended", null) !== untaggedHash,
  "an authored Unclassified tag differs from an untagged field in the fingerprint",
);

const exportedConfiguration = defaultQuestionConfiguration({ type: "open_ended", defaultModel: "deepseek-flash" });
if (!exportedConfiguration) throw new Error("An Open-Ended configuration default is missing.");
const configFile = buildQuestionConfigFile({
  questionKey: "tagged-output",
  version: 1,
  createdAt: "2026-12-15T09:00:00.000Z",
  actor: { userId: null, name: "Admin" },
  hashes: { configHash: "config", harnessHash: "harness", materialHash: "material" },
  questionType: "open_ended",
  snapshot: { shell: behaviourShell("Evidence discipline"), configuration: exportedConfiguration },
});
const parsedConfigFile = parseQuestionConfigFile(serialiseQuestionConfigFile(configFile), {
  questionKey: "tagged-output",
  questionType: "open_ended",
});
assert(
  parsedConfigFile.ok && parsedConfigFile.file.snapshot.shell.fields[0]?.behaviour === "Evidence discipline",
  "the exported and imported configuration file preserves the authored Behaviour tag",
);
const invalidConfigFile = JSON.parse(serialiseQuestionConfigFile(configFile)) as {
  snapshot: { shell: { fields: Array<{ behaviour?: string }> } };
};
invalidConfigFile.snapshot.shell.fields[0].behaviour = "Not a platform behaviour";
const parsedInvalidFile = parseQuestionConfigFile(JSON.stringify(invalidConfigFile), {
  questionKey: "tagged-output",
  questionType: "open_ended",
});
assert(!parsedInvalidFile.ok, "an imported configuration file with an unsupported Behaviour tag is refused");
const legacyElicitation = parseQuestionBody(
  {
    type: "conversation",
    fields: [{ label: "Legacy", kind: "boolean", target: 1, dimension: "prompt", elicitation: "sometimes" }],
    dimensionWeights: conversationWeights,
  },
  conversationRecord,
);
assert(
  legacyElicitation.ok && !("elicitation" in legacyElicitation.value.fields[0]),
  "an old Applies-to value, even an unknown one, is tolerated and ignored (#164)",
);
const badConversationWeights = parseQuestionBody(
  { type: "conversation", dimensionWeights: { output: 45, prompt: 45, token_efficiency: 9 } },
  conversationRecord,
);
assert(!badConversationWeights.ok, "Conversation weights that do not total 100 are rejected on save");
const badConversationDimension = parseQuestionBody(
  {
    type: "conversation",
    dimensionWeights: conversationWeights,
    fields: [{ label: "Bad dimension", kind: "boolean", target: 1, dimension: "token_efficiency" }],
  },
  conversationRecord,
);
assert(!badConversationDimension.ok, "a Conversation field in a non-judged dimension is rejected on save");
const zeroAtTarget = parseQuestionBody(
  {
    type: "conversation",
    dimensionWeights: conversationWeights,
    fields: [
      { key: "del_defects", label: "States invented figures", description: "Count invented figures.", kind: "zero_at_target", target: 4, dimension: "output" },
    ],
  },
  conversationRecord,
);
assert(zeroAtTarget.ok, "a Zero at target rubric field parses on save");
assert(
  zeroAtTarget.ok &&
    zeroAtTarget.value.fields.some((field) => field.key === "del_defects" && field.kind === "zero_at_target" && field.target === 4),
  "the Zero at target rule and its Target Value survive parsing on a Deliverable field",
);
const zeroTargetRefused = parseQuestionBody(
  {
    type: "conversation",
    dimensionWeights: conversationWeights,
    fields: [
      { key: "del_defects", label: "States invented figures", description: "Count invented figures.", kind: "zero_at_target", target: 0, dimension: "output" },
    ],
  },
  conversationRecord,
);
assert(!zeroTargetRefused.ok, "a Zero at target field with a Target Value of 0 is refused on save");
assert(
  !zeroTargetRefused.ok && zeroTargetRefused.error.includes("at least 1"),
  "the refusal names the rule's Target Value floor",
);
const retiredMostField: RubricField = {
  key: "unsupported_claims",
  label: "Unsupported claims",
  description: "Count unsupported claims.",
  kind: "count_at_most",
  target: 0,
  weight: 1,
  dimension: "output",
  sortOrder: 0,
};
const retiredMost = parseQuestionBody(
  {
    type: "open_ended",
    dimensionWeights: openWeights,
    fields: [{ ...retiredMostField }],
  },
  { ...openRecord, fields: [retiredMostField] },
);
assert(
  retiredMost.ok && retiredMost.value.fields[0].kind === "count_at_most" && retiredMost.value.fields[0].target === 0,
  "a stored Count at most field with a zero target still parses (#203/#207 retention)",
);

// #207: a stored Count at most field still saves unchanged, but a new field can
// never be authored with the retired rule.
const legacyMostField: RubricField = {
  key: "legacy_unsupported_claims",
  label: "Unsupported claims",
  description: "Count unsupported claims.",
  kind: "count_at_most",
  target: 0,
  weight: 1,
  dimension: "output",
  sortOrder: 0,
};
const legacyMostRecord: QuestionRecord = { ...conversationRecord, fields: [legacyMostField] };
const resavedLegacy = parseQuestionBody(
  {
    type: "conversation",
    fields: [{ ...legacyMostField }],
  },
  legacyMostRecord,
);
assert(resavedLegacy.ok, "a stored Count at most field still saves on the Question that owns it");
const authoredRetired = parseQuestionBody(
  {
    type: "conversation",
    fields: [{ key: "brand_new_defects", label: "Brand new defects", description: "x", kind: "count_at_most", target: 0, dimension: "output" }],
  },
  conversationRecord,
);
assert(!authoredRetired.ok, "a new field cannot be authored with the retired Count at most rule");
assert(
  !authoredRetired.ok && authoredRetired.error.includes("retired from authoring"),
  "the refusal states that the rule is retired from authoring",
);
const migratedExisting = parseQuestionBody(
  {
    type: "conversation",
    fields: [{ ...legacyMostField, kind: "zero_at_target", target: 4 }],
  },
  legacyMostRecord,
);
assert(migratedExisting.ok, "a stored retired field may be edited onto a current rule");

const openField = parseQuestionBody(
  {
    type: "open_ended",
    dimensionWeights: openWeights,
    fields: [{ label: "Open", kind: "boolean", target: 1, dimension: "prompt" }],
  },
  openRecord,
);
assert(
  openField.ok && !("elicitation" in openField.value.fields[0]),
  "Open-Ended fields never carry the retired Applies-to value (#164)",
);

console.log("default-library copies save as independent fields (#182)");
const audience = (sourceRef?: string) => ({
  label: "Defines the audience for the deliverable",
  description: "The examinee names who will read or use the deliverable.",
  kind: "boolean" as const,
  target: 1,
  weight: 1,
  dimension: "prompt" as const,
  ...(sourceRef ? { sourceRef } : {}),
});
const libraryCopies = parseQuestionBody(
  { type: "open_ended", fields: [audience("Anthropic's 4D Framework · Description #1"), audience()] },
  openRecord,
);
assert(libraryCopies.ok, "two copies of the same default field are accepted");
if (libraryCopies.ok) {
  assert(libraryCopies.value.fields.length === 2, "both default-library copies are kept");
  assert(
    libraryCopies.value.fields[0].key !== libraryCopies.value.fields[1].key,
    "each + mints its own field key, so re-adding a default never collides",
  );
  assert(
    libraryCopies.value.fields[0].label === libraryCopies.value.fields[1].label,
    "the independent copies keep the default's title",
  );
  assert(
    !libraryCopies.value.fields.some((field) => "sourceRef" in field),
    "the retired source reference is never stored on a copy (#387)",
  );
}

console.log("capability saves always allow branching (#181)");
const branchingOff = parseQuestionBody(
  {
    type: "conversation",
    capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: false },
  },
  conversationRecord,
);
assert(
  branchingOff.ok && branchingOff.value.capabilities.branching === true,
  "a Conversation save cannot switch branching off: editing and retrying earlier messages is always available",
);
const defaultedCapabilities = parseQuestionBody(
  { title: "Defaults", functionId: 3, type: "open_ended", statement: "A sufficiently long problem statement." },
);
assert(
  defaultedCapabilities.ok && defaultedCapabilities.value.capabilities.branching === true,
  "the default Capabilities keep branching available",
);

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

const withRationale = parseQuestionBody({
  title: "With rationale",
  functionId: 3,
  type: "multiple_choice",
  statement: "Choose the best option from the list below.",
  timeLimitSeconds: 180,
  dimensionWeights: mcWeights,
  options: options([0]),
  rationale: "  Because A is the only complete answer.  ",
});
assert(withRationale.ok && withRationale.value.rationale === "Because A is the only complete answer.", "an MCQ rationale is trimmed and parsed (#326)");

const blankRationale = parseQuestionBody({
  title: "Blank rationale",
  functionId: 3,
  type: "multiple_choice",
  statement: "Choose the best option from the list below.",
  timeLimitSeconds: 180,
  dimensionWeights: mcWeights,
  options: options([0]),
  rationale: "   ",
});
assert(blankRationale.ok && blankRationale.value.rationale === "", "a whitespace-only rationale stores as none (#326)");

const longRationale = parseQuestionBody({
  title: "Long rationale",
  functionId: 3,
  type: "multiple_choice",
  statement: "Choose the best option from the list below.",
  timeLimitSeconds: 180,
  dimensionWeights: mcWeights,
  options: options([0]),
  rationale: "x".repeat(2001),
});
assert(!longRationale.ok, "an oversized rationale is refused (#326)");

const openRationale = parseQuestionBody({
  title: "Open with rationale",
  functionId: 3,
  type: "open_ended",
  statement: "Explain the trade-off you would make here.",
  timeLimitSeconds: 600,
  dimensionWeights: openWeights,
  fields: [],
  rationale: "should be ignored",
});
assert(openRationale.ok && openRationale.value.rationale === "", "only Multiple choice stores a rationale (#326)");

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

console.log("Question time-limit authoring is retired (#341)");
const withoutTimeLimit = parseQuestionBody({
  title: "No time limit",
  functionId: 3,
  type: "multiple_choice",
  statement: "Choose the best option from the list below.",
  dimensionWeights: mcWeights,
  options: options([0]),
});
assert(
  withoutTimeLimit.ok && withoutTimeLimit.value.timeLimitSeconds === DEFAULT_QUESTION_TIME_LIMIT_SECONDS,
  "a new Question saves without authoring a time limit and takes the historical column default",
);
const suppliedNewTimeLimit = parseQuestionBody({
  title: "Supplied time limit",
  functionId: 3,
  type: "multiple_choice",
  statement: "Choose the best option from the list below.",
  timeLimitSeconds: 180,
  dimensionWeights: mcWeights,
  options: options([0]),
});
assert(
  suppliedNewTimeLimit.ok &&
    suppliedNewTimeLimit.value.timeLimitSeconds === DEFAULT_QUESTION_TIME_LIMIT_SECONDS,
  "a supplied time limit is ignored on a new Question rather than re-authoring one",
);
const preservedTimeLimit = parseQuestionBody(
  { type: "open_ended", timeLimitSeconds: 180 },
  conversationRecord,
);
assert(
  preservedTimeLimit.ok && preservedTimeLimit.value.timeLimitSeconds === conversationRecord.timeLimitSeconds,
  "an existing Question keeps its stored historical time limit unchanged",
);

console.log("Allow copying controls (#389)");
const copyControls = parseQuestionBody({
  title: "Copy controls",
  functionId: 3,
  type: "multiple_choice",
  statement: "Choose the best option from the list below.",
  dimensionWeights: mcWeights,
  options: options([0]),
  allowCopy: { problemStatement: false, expectedOutput: true, materials: false },
});
assert(copyControls.ok, "allowCopy parses with the shell");
if (copyControls.ok) {
  equal(
    copyControls.value.allowCopy,
    { problemStatement: false, expectedOutput: true, materials: false },
    "the three allow-copy settings round-trip",
  );
}
const defaultCopy = parseQuestionBody({
  title: "Default copy controls",
  functionId: 3,
  type: "multiple_choice",
  statement: "Choose the best option from the list below.",
  dimensionWeights: mcWeights,
  options: options([0]),
});
assert(defaultCopy.ok, "a payload without allowCopy parses");
if (defaultCopy.ok) {
  equal(
    defaultCopy.value.allowCopy,
    { problemStatement: true, expectedOutput: true, materials: true },
    "historical payloads resolve all three copy channels on",
  );
}
const badCopy = parseQuestionBody({
  title: "Bad copy controls",
  functionId: 3,
  type: "multiple_choice",
  statement: "Choose the best option from the list below.",
  dimensionWeights: mcWeights,
  options: options([0]),
  allowCopy: { problemStatement: "no", expectedOutput: true, materials: true },
});
assert(!badCopy.ok && badCopy.error.includes("allowCopy.problemStatement"), "a non-Boolean copy setting is refused");

console.log("Assessment time-limit authoring (#341)");
assert(
  ASSESSMENT_TIME_LIMIT_MIN_MINUTES === 5 && ASSESSMENT_TIME_LIMIT_MAX_MINUTES === 180,
  "the Assessment time limit is authored in minutes between 5 and 180",
);
assert(
  assessmentTimeLimitMinutesFromSeconds(1800) === "30" && assessmentTimeLimitMinutesFromSeconds(2400) === "40",
  "stored Assessment seconds load as whole minutes",
);
assert(
  assessmentTimeLimitSeconds("45") === 2700 &&
    Number.isNaN(assessmentTimeLimitSeconds("")) &&
    Number.isNaN(assessmentTimeLimitSeconds("nope")),
  "minutes convert to the whole seconds the PATCH contract carries",
);
assert(
  assessmentTimeLimitError("30") === null &&
    assessmentTimeLimitError("5") === null &&
    assessmentTimeLimitError("180") === null,
  "a whole-minute time limit inside 5–180 is valid",
);
assert(
  assessmentTimeLimitError("") !== null && assessmentTimeLimitError("  ") !== null,
  "a missing time limit is refused",
);
assert(
  assessmentTimeLimitError("4") !== null &&
    assessmentTimeLimitError("181") !== null &&
    assessmentTimeLimitError("30.5") !== null &&
    assessmentTimeLimitError("abc") !== null,
  "an out-of-range, fractional or non-numeric time limit is refused",
);
});
