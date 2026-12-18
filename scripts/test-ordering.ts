/**
 * Ordering Question Type — authoring, readiness, presentation and scoring
 * (#401, #402, #404).
 *
 * Pure unit coverage, no database/browser:
 * - type acceptance and creation defaults (a new Ordering Question has a default
 *   set of empty items, no rubric fields, no configuration document);
 * - saveable-but-not-Ready item lists and the specific Not-ready reasons (fewer
 *   than two items, an empty item, duplicate item text), plus a Ready key;
 * - the workbench sections (Question design + Ordering items only), the authored
 *   top-to-bottom order as the answer key, and Rationale round-trip (no Materials,
 *   #421);
 * - configuration-file export/import round-trip and type mismatch refusal;
 * - the existing three Question Types keep their authoring shape;
 * - the stable server-side scramble (never the key order, positions 1..N only),
 *   the exact-order scorer, the Ordering score-explanation wording and the
 *   rendered Answer-key plate and Type mark (#402, #404).
 *
 * Run with: npm run test:ordering
 */

import {
  CONFIG_SECTION_GROUP_LABELS,
  configSectionsFor,
  initialConfigSection,
  replayLogEditTargets,
} from "../src/lib/question-config";
import { parseQuestionBody } from "../src/lib/question-input";
import {
  checkReadiness,
  previewMaterialValid,
} from "../src/lib/readiness";
import {
  DEFAULT_ORDERING_ITEM_COUNT,
  orderingAnswerKeyIds,
  orderingItemsReadinessError,
  orderingOptionIds,
  orderingPresentationItems,
  sameOrderingOrder,
} from "../src/lib/ordering";
import { SEED_QUESTIONS } from "../src/lib/seed-content";
import { orderingCorrectness, scoreOrdering } from "../src/lib/engine/ordering-scoring";
import { explainScore } from "../src/lib/score-explanation";
import {
  addEditableOrderingItem,
  applyImportedConfiguration,
  changeQuestionDraftType,
  importedConfigurationValues,
  moveEditableOrderingItem,
  questionDraftFromNewQuestion,
  questionDraftFromQuestion,
  questionDraftSavePayload,
  removeEditableOrderingItem,
  updateEditableOrderingItem,
  type NewQuestionDraftDefaults,
  type QuestionDraft,
} from "../src/lib/question-draft";
import {
  buildQuestionConfigFile,
  parseQuestionConfigFile,
  serialiseQuestionConfigFile,
} from "../src/lib/question-config-file";
import {
  DEFAULT_CAPABILITIES,
  DEFAULT_WEIGHTS,
  isAnswerKeyQuestionType,
  isWeightedQuestionType,
  type McOption,
  type QuestionConfigurationSnapshot,
  type QuestionRecord,
} from "../src/lib/types";
import { createElement } from "react";
import { OrderingAnswer } from "../src/components/EvaluationResultView";
import { OrderingAnswerList } from "../src/components/examinee/OrderingAnswerList";
import { TypeMark } from "../src/components/ui";
import { assert, equal, renderToStaticMarkup, suite } from "../tests/harness/index";

const APPROVED_MODELS = ["test-model"];

function orderingRecord(options: Array<{ id: number; text: string }>, rationale = ""): QuestionRecord {
  return {
    id: 7,
    key: "ordering-question",
    functionId: null,
    functionSlug: null,
    functionName: null,
    title: "Ordering question",
    type: "ordering",
    statement: "Put the steps in the correct order.",
    materials: [],
    materialAssets: [],
    desiredAnswer: "",
    timeLimitSeconds: 600,
    nRuns: 1,
    dimensionWeights: { ...DEFAULT_WEIGHTS.ordering },
    capabilities: { ...DEFAULT_CAPABILITIES },
    maxAttempts: 1,
    attemptAggregation: "highest",
    configHash: "hash",
    archived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    fields: [],
    options: options.map(
      (option, index): McOption => ({
        id: option.id,
        label: String(index + 1),
        text: option.text,
        isCorrect: false,
        sortOrder: index,
      }),
    ),
    rationale,
    configuration: null,
    configurationVersion: null,
    material: null,
    allowCopy: { problemStatement: true, expectedOutput: true, materials: true },
  };
}

const draftingDefaults: NewQuestionDraftDefaults = {
  defaultOpenWeights: { output: 50, prompt: 35, token_efficiency: 15 },
  defaultMcWeights: { output: 100, prompt: 0, token_efficiency: 0 },
  defaultConversationWeights: { output: 45, prompt: 45, token_efficiency: 10 },
  defaultPromptFields: [
    {
      label: "Context",
      description: "The prompt supplies the background.",
      kind: "boolean",
      target: 1,
      weight: 1,
      dimension: "prompt",
    },
  ],
};

suite("ordering", async () => {
  console.log("the type is an answer-key Question and accepts the shared parser");
  {
    assert(isAnswerKeyQuestionType("ordering"), "Ordering belongs to the answer-key family");
    assert(!isWeightedQuestionType("ordering"), "Ordering is not a weighted Question Type");

    const created = parseQuestionBody({
      type: "ordering",
      title: "Order the steps",
      statement: "Arrange the steps in the order they happened.",
      fields: [
        {
          label: "Ignored field",
          kind: "boolean",
          target: 1,
          weight: 1,
          dimension: "output",
        },
      ],
    });
    assert(created.ok, "a new Ordering Question parses from type + shell fields");
    if (created.ok) {
      equal(created.value.type, "ordering", "the parsed type is ordering");
      equal(created.value.options?.length, DEFAULT_ORDERING_ITEM_COUNT, "creation starts with the default item set");
      assert(
        created.value.options?.every((item) => item.text === "" && item.isCorrect === false) === true,
        "the default items are empty and carry no correctness flag",
      );
      equal(
        created.value.options?.map((item) => item.label).join(","),
        Array.from({ length: DEFAULT_ORDERING_ITEM_COUNT }, (_, index) => String(index + 1)).join(","),
        "items are position-labelled 1..N",
      );
      equal(created.value.fields.length, 0, "an Ordering Question has no rubric fields");
      equal(created.value.dimensionWeights.output, 100, "Ordering uses the answer-key weight envelope");
    }

    const saved = parseQuestionBody(
      {
        type: "ordering",
        title: "Order the steps",
        statement: "Arrange the steps in the order they happened.",
        options: [
          { text: " Fourth step " },
          { text: "First step" },
          { text: "" },
          { text: "First step" },
        ],
        rationale: " The order follows the incident timeline. ",
      },
      orderingRecord([{ id: 1, text: "Old" }]),
    );
    assert(saved.ok, "an incomplete Ordering item list is saveable");
    if (saved.ok) {
      equal(
        saved.value.options?.map((item) => item.text).join("|"),
        "Fourth step|First step||First step",
        "items are stored in authored order and trimmed",
      );
      equal(saved.value.rationale, "The order follows the incident timeline.", "the Rationale is trimmed and stored");
      assert(saved.value.options?.every((item) => item.isCorrect === false) === true, "no item is marked correct");
    }

    const tooLongRationale = parseQuestionBody({
      type: "ordering",
      title: "Order the steps",
      statement: "Arrange the steps in the order they happened.",
      rationale: "x".repeat(2001),
    });
    assert(!tooLongRationale.ok, "the shared Rationale cap still applies to Ordering");
  }

  console.log("Ready names the specific answer-key problem, or passes with no Validation");
  {
    const reasons = (texts: string[]): string | null =>
      orderingItemsReadinessError(texts.map((text) => ({ text })));
    equal(
      reasons([]),
      "At least two ordering items are required (currently 0).",
      "zero items names the count",
    );
    equal(
      reasons(["Only one"]),
      "At least two ordering items are required (currently 1).",
      "one item names the count",
    );
    equal(
      reasons(["First", "   "]),
      "Ordering item 2 is empty — add its text or remove the item.",
      "an empty item names its position",
    );
    equal(
      reasons(["Same", " Same "]),
      "Ordering items 1 and 2 repeat the same text — every item must be distinct.",
      "duplicate item text names both positions",
    );
    equal(reasons(["First", "Second", "Third"]), null, "two or more distinct non-empty items form a usable key");

    const two = orderingRecord([
      { id: 1, text: "First" },
      { id: 2, text: "Second" },
    ]);
    equal(checkReadiness(two, null).status, "ready", "a complete Ordering key is Ready with no Validation");
    equal(
      checkReadiness(two, null).reason,
      "Ready — deterministic answer key.",
      "the Ready reason is the deterministic answer key",
    );
    equal(previewMaterialValid(two).ok, true, "a complete Ordering key passes the preview gate");

    const one = orderingRecord([{ id: 1, text: "First" }]);
    equal(checkReadiness(one, null).status, "not_ready", "one item is Not ready");
    equal(
      checkReadiness(one, null).reason,
      "At least two ordering items are required (currently 1).",
      "the Ready gate uses the shared specific reason",
    );
    equal(previewMaterialValid(one).ok, false, "an incomplete key cannot be previewed");

    const empty = orderingRecord([
      { id: 1, text: "First" },
      { id: 2, text: "" },
    ]);
    equal(
      checkReadiness(empty, null).reason,
      "Ordering item 2 is empty — add its text or remove the item.",
      "an empty item fails Ready at its position",
    );

    const duplicate = orderingRecord([
      { id: 1, text: "Repeat" },
      { id: 2, text: "Repeat" },
    ]);
    equal(
      checkReadiness(duplicate, null).reason,
      "Ordering items 1 and 2 repeat the same text — every item must be distinct.",
      "duplicate text fails Ready",
    );

    equal(
      orderingAnswerKeyIds(two.options).join(","),
      "1,2",
      "the answer key is the authored item ids in top-to-bottom order",
    );
  }

  console.log("the workbench offers Question design and Ordering items only");
  {
    const sections = configSectionsFor("ordering");
    equal(
      sections.map((section) => section.id).join(","),
      "question-design,ordering-items",
      "Ordering offers only Question design and Ordering items",
    );
    assert(
      sections.every((section) => CONFIG_SECTION_GROUP_LABELS[section.group] !== undefined),
      "each section names a real group",
    );
    const forbidden = [
      "capabilities",
      "guardrails",
      "rubric-fields",
      "agent-configuration",
      "limits",
      "reference-prompt",
      "reference-conversation",
      "answer-options",
    ];
    assert(
      sections.every((section) => !forbidden.includes(section.id)),
      "no agent, rubric, guardrail, capability, reference or Answer options surface appears",
    );
    equal(initialConfigSection("ordering"), "ordering-items", "creation opens the Ordering items section");
    equal(replayLogEditTargets("ordering").length, 0, "Ordering offers no Validation replay log");
    equal(configSectionsFor("multiple_choice").map((section) => section.id).join(","), "question-design,answer-options", "Multiple choice keeps its authoring surface");
    assert(configSectionsFor("conversation").some((section) => section.id === "reference-conversation"), "Conversation keeps its weighted surfaces");
  }

  console.log("authoring draft: items, answer-key order and Rationale round-trip, with no Materials");
  {
    const material = {
      id: "material-1",
      kind: "file" as const,
      title: "Procedure notes",
      assetId: 3,
      disclosure: { shownToExaminee: true, inAgentContext: false, downloadable: false, forwardable: false },
    };
    const source: QuestionRecord = {
      ...orderingRecord(
        [
          { id: 11, text: "Second step" },
          { id: 12, text: "First step" },
          { id: 13, text: "Third step" },
        ],
        "Ordered by the timeline.",
      ),
      materials: [material],
      materialAssets: [],
    };
    let draft = questionDraftFromQuestion(
      {
        title: source.title,
        type: source.type,
        functionId: source.functionId,
        statement: source.statement,
        materials: source.materials,
        materialAssets: source.materialAssets,
        taskScope: source.statement,
        desiredAnswer: source.desiredAnswer,
        nRuns: source.nRuns,
        dimensionWeights: source.dimensionWeights,
        capabilities: source.capabilities,
        maxAttempts: source.maxAttempts,
        attemptAggregation: source.attemptAggregation,
        fields: source.fields,
        options: source.options,
        rationale: source.rationale,
        allowCopy: source.allowCopy,
        configuration: null,
      },
      { approvedModels: APPROVED_MODELS },
    );
    equal(
      draft.orderingItems.map((item) => item.text).join("|"),
      "Second step|First step|Third step",
      "the draft loads the stored items in answer-key order",
    );
    equal(draft.options[0]?.text, "Second step", "the stored shell rows back the item list");
    equal(draft.rationale, "Ordered by the timeline.", "the draft loads the Rationale");
    equal(draft.materialItems.length, 0, "an Ordering draft carries no Materials even when legacy items are stored (#421)");
    equal(draft.orderingItems.length, 3, "all three items load");

    // Edit: the top-to-bottom order is the answer key.
    draft = updateEditableOrderingItem(draft, 2, "Third step (edited)");
    draft = moveEditableOrderingItem(draft, 2, 0);
    equal(
      draft.orderingItems.map((item) => item.text).join("|"),
      "Third step (edited)|Second step|First step",
      "a reorder changes the authored answer key",
    );
    draft = addEditableOrderingItem(draft);
    equal(draft.orderingItems.length, 4, "Add item appends an empty item row");
    draft = updateEditableOrderingItem(draft, 3, "Fourth step");
    draft = removeEditableOrderingItem(draft, 1);
    equal(
      draft.orderingItems.map((item) => item.text).join("|"),
      "Third step (edited)|First step|Fourth step",
      "Remove item removes that position",
    );

    const saved = questionDraftSavePayload(draft, {
      approvedModels: APPROVED_MODELS,
      taskScope: source.statement,
      storedConfiguration: null,
      archived: false,
    });
    assert(saved.ok, "an Ordering draft builds its save payload");
    if (saved.ok) {
      const savedOptions = saved.payload.question.options as {
        label: string;
        text: string;
        isCorrect: boolean;
      }[];
      equal(
        savedOptions.map((option) => option.text).join("|"),
        "Third step (edited)|First step|Fourth step",
        "the save payload sends items in authored answer-key order",
      );
      equal(
        savedOptions.map((option) => option.label).join(","),
        "1,2,3",
        "the save payload labels items by position",
      );
      assert(
        savedOptions.every((option) => option.isCorrect === false),
        "Ordering items carry no correctness flag",
      );
      equal(saved.payload.question.rationale, "Ordered by the timeline.", "the save payload carries the Rationale");
      equal(saved.payload.configuration, null, "Ordering has no agent document");
      assert(!("materials" in saved.payload), "an Ordering save payload carries no Materials (#421)");

      const parsed = parseQuestionBody(saved.payload.question, source);
      assert(parsed.ok, "the saved shell re-parses through the shared parser");
      if (parsed.ok) {
        equal(
          parsed.value.options?.map((item) => item.text).join("|"),
          "Third step (edited)|First step|Fourth step",
          "the saved items parse back in order",
        );
        equal(parsed.value.rationale, "Ordered by the timeline.", "the saved Rationale parses back");
        equal(parsed.value.fields.length, 0, "no rubric field can sneak into an Ordering save");
      }
    }
  }

  console.log("configuration file export/import round-trips Ordering and refuses other types");
  {
    const material = {
      id: "material-1",
      kind: "text" as const,
      title: "Timeline",
      text: "The incident timeline.",
      disclosure: { shownToExaminee: true, inAgentContext: false, downloadable: false, forwardable: false },
    };
    const snapshot: QuestionConfigurationSnapshot = {
      shell: {
        type: "ordering",
        statement: "Arrange the timeline in the order it happened.",
        timeLimitSeconds: 600,
        nRuns: 1,
        dimensionWeights: { ...DEFAULT_WEIGHTS.ordering },
        capabilities: { ...DEFAULT_CAPABILITIES },
        maxAttempts: 1,
        unlimitedAttempts: false,
        attemptAggregation: "highest",
        fields: [],
        options: ["Alert raised", "Incident declared", "Rollback completed"].map(
          (text, index): McOption => ({
            id: index + 1,
            label: String(index + 1),
            text,
            isCorrect: false,
            sortOrder: index,
          }),
        ),
        rationale: "Alert then declaration then rollback.",
        allowCopy: { problemStatement: true, expectedOutput: true, materials: true },
      },
      configuration: null,
    };
    const file = buildQuestionConfigFile({
      questionKey: "ordering-question",
      questionType: "ordering",
      version: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      actor: { userId: 1, name: "Admin" },
      hashes: { configHash: "config-hash", harnessHash: "", materialHash: "" },
      snapshot,
    });
    const text = serialiseQuestionConfigFile(file);

    const parsedOrdering = parseQuestionConfigFile(text, { questionType: "ordering" });
    assert(parsedOrdering.ok, "an Ordering configuration file loads into an Ordering Question");
    if (parsedOrdering.ok) {
      equal(parsedOrdering.file.questionType, "ordering", "the file declares ordering");
      assert(
        !("materials" in parsedOrdering.file.snapshot),
        "an exported Ordering file carries no Materials (#421)",
      );
      const imported = importedConfigurationValues(parsedOrdering.file.snapshot, { taskScopeFallback: "" });
      equal(
        imported.orderingItems.map((item) => item.text).join("|"),
        "Alert raised|Incident declared|Rollback completed",
        "the imported item order is the answer key",
      );
      equal(imported.rationale, "Alert then declaration then rollback.", "the imported Rationale is carried");
      equal(imported.agent, null, "an Ordering file carries no agent configuration");

      const target = orderingRecord([{ id: 1, text: "Old" }]);
      const draft = questionDraftFromQuestion(
        {
          title: target.title,
          type: target.type,
          functionId: target.functionId,
          statement: target.statement,
          materials: [],
          materialAssets: [],
          taskScope: target.statement,
          desiredAnswer: target.desiredAnswer,
          nRuns: target.nRuns,
          dimensionWeights: target.dimensionWeights,
          capabilities: target.capabilities,
          maxAttempts: target.maxAttempts,
          attemptAggregation: target.attemptAggregation,
          fields: target.fields,
          options: target.options,
          rationale: "",
          allowCopy: target.allowCopy,
          configuration: null,
        },
        { approvedModels: APPROVED_MODELS },
      );
      const applied = applyImportedConfiguration(draft, parsedOrdering.file.snapshot, {
        taskScopeFallback: "",
      });
      equal(
        applied.orderingItems.map((item) => item.text).join("|"),
        "Alert raised|Incident declared|Rollback completed",
        "applying the imported snapshot restores the authored item order",
      );
      equal(applied.rationale, "Alert then declaration then rollback.", "applying the imported snapshot restores the Rationale");
      equal(applied.materialItems.length, 0, "applying the imported Ordering snapshot carries no Materials (#421)");
    }

    // A legacy file that still carries answer-key Materials imports without
    // retaining them (#421, ADR-0082).
    const legacyText = JSON.stringify({
      ...file,
      snapshot: { ...file.snapshot, materials: [material] },
    });
    const parsedLegacy = parseQuestionConfigFile(legacyText, { questionType: "ordering" });
    assert(parsedLegacy.ok, "a legacy Ordering file with Materials still parses");
    if (parsedLegacy.ok) {
      assert(
        !("materials" in parsedLegacy.file.snapshot),
        "a legacy Ordering file's Materials are stripped on import",
      );
      equal(
        importedConfigurationValues(parsedLegacy.file.snapshot, { taskScopeFallback: "" }).materials.length,
        0,
        "a legacy Ordering import maps no Materials",
      );
    }

    const wrongType = parseQuestionConfigFile(text, { questionType: "multiple_choice" });
    assert(!wrongType.ok, "an Ordering file is refused by a Multiple choice Question");
    if (!wrongType.ok) {
      assert(
        wrongType.error.includes("Ordering configuration") && wrongType.error.includes("Multiple choice"),
        "the refusal names both types",
      );
    }
    const wrongTarget = parseQuestionConfigFile(text, { questionType: "conversation" });
    assert(!wrongTarget.ok, "an Ordering file is refused by a Conversation Question");

    // The existing three types keep their authoring shape: a Multiple choice file
    // still round-trips and is refused by an Ordering Question.
    const mcSnapshot: QuestionConfigurationSnapshot = {
      shell: {
        ...snapshot.shell,
        type: "multiple_choice",
        options: [
          { id: 1, label: "A", text: "Yes", isCorrect: true, sortOrder: 0 },
          { id: 2, label: "B", text: "No", isCorrect: false, sortOrder: 1 },
        ],
        rationale: "Yes is correct.",
      },
      configuration: null,
    };
    const mcText = serialiseQuestionConfigFile(
      buildQuestionConfigFile({
        questionKey: "mc-question",
        questionType: "multiple_choice",
        version: 1,
        createdAt: "2026-01-01T00:00:00.000Z",
        actor: { userId: 1, name: "Admin" },
        hashes: { configHash: "config-hash", harnessHash: "", materialHash: "" },
        snapshot: mcSnapshot,
      }),
    );
    assert(parseQuestionConfigFile(mcText, { questionType: "multiple_choice" }).ok, "a Multiple choice file still loads into Multiple choice");
    assert(!parseQuestionConfigFile(mcText, { questionType: "ordering" }).ok, "a Multiple choice file is refused by an Ordering Question");
    equal(
      importedConfigurationValues(mcSnapshot, { taskScopeFallback: "" }).options.map((option) => option.label).join(","),
      "A,B",
      "Multiple choice import mapping is unchanged",
    );
  }

  console.log("a New question can become Ordering with default empty items");
  {
    let draft: QuestionDraft = questionDraftFromNewQuestion(draftingDefaults);
    draft = changeQuestionDraftType(draft, "ordering", draftingDefaults);
    equal(draft.type, "ordering", "the type change selects ordering");
    equal(draft.weights.output, 100, "Ordering takes the answer-key weights");
    equal(draft.fields.length, 0, "Ordering resets rubric fields");
    equal(draft.orderingItems.length, DEFAULT_ORDERING_ITEM_COUNT, "Ordering starts with the default empty items");
    assert(
      draft.orderingItems.every((item) => item.text === ""),
      "the default Ordering items are empty",
    );
  }

  console.log("the examinee presentation is a stable scramble that is never the answer key (#402)");
  {
    const record = orderingRecord([
      { id: 11, text: "Alert raised" },
      { id: 12, text: "Incident declared" },
      { id: 13, text: "Rollback completed" },
    ]);
    const keyIds = orderingAnswerKeyIds(record.options);
    const presentation = orderingPresentationItems(record.key, record.options);
    equal(presentation.length, 3, "the presentation includes every item");
    equal(
      presentation.map((item) => item.label).join(","),
      "1,2,3",
      "the examinee reads positions 1..N",
    );
    assert(
      presentation.map((item) => item.id).join(",") !== keyIds.join(","),
      "the presented order is never the answer-key order",
    );
    equal(
      presentation.map((item) => item.id).sort((left, right) => left - right).join(","),
      keyIds.slice().sort((left, right) => left - right).join(","),
      "the scramble is a permutation of the same items",
    );
    equal(
      orderingPresentationItems(record.key, record.options).map((item) => item.id).join(","),
      presentation.map((item) => item.id).join(","),
      "reloading an unanswered Question or Preview shows the same order",
    );
    // The scramble seed is the Question key plus the item set, not the key
    // order: two different keys over the same four items produce the same
    // presentation order (the rotation safeguard only fires if a base shuffle
    // would itself equal the key).
    const fourItems = orderingRecord([
      { id: 11, text: "Alert raised" },
      { id: 12, text: "Incident declared" },
      { id: 13, text: "Rollback completed" },
      { id: 14, text: "Review held" },
    ]);
    const reversedFourItems = orderingRecord([
      { id: 14, text: "Review held" },
      { id: 13, text: "Rollback completed" },
      { id: 12, text: "Incident declared" },
      { id: 11, text: "Alert raised" },
    ]);
    equal(
      orderingPresentationItems(reversedFourItems.key, reversedFourItems.options)
        .map((item) => item.id)
        .join(","),
      orderingPresentationItems(fourItems.key, fourItems.options)
        .map((item) => item.id)
        .join(","),
      "the scramble depends on the item set, never on the answer-key order",
    );
    // Snapshot ids are ranked by item text: the same text carries the same id in
    // either key order, and sorting the snapshot by id never yields the key.
    const normalIds = orderingOptionIds(fourItems.options);
    const reversedIds = orderingOptionIds(reversedFourItems.options);
    const idByText = (record: QuestionRecord, ids: number[]) =>
      record.options
        .map((option, index) => `${option.text}:${ids[index]}`)
        .sort()
        .join("|");
    equal(
      idByText(reversedFourItems, reversedIds),
      idByText(fourItems, normalIds),
      "an Ordering item keeps its snapshot id across a reorder",
    );
    equal(
      normalIds.slice().sort((left, right) => left - right).join(","),
      "1,2,3,4",
      "Ordering snapshot ids are a permutation of 1..N",
    );
    assert(
      fourItems.options
        .map((option, index) => ({ id: normalIds[index]!, text: option.text }))
        .sort((left, right) => left.id - right.id)
        .map((entry) => entry.text)
        .join("|") !== fourItems.options.map((option) => option.text).join("|"),
      "sorting the stored Ordering snapshot by id never reconstructs the answer key",
    );
    assert(
      presentation.every(
        (item) => Object.keys(item).sort().join(",") === "id,label,text",
      ),
      "the browser payload carries only id, text and a position label — no sortOrder or correctness flag",
    );

    // Every key order size from two upward produces a non-key scramble, including
    // the two-item case where the only alternative is the reverse.
    for (const count of [2, 3, 4, 5, 6]) {
      const options = Array.from({ length: count }, (_, index) => ({
        id: 100 + index,
        text: `Item ${index + 1}`,
      }));
      const scrambled = orderingPresentationItems(`ordering-key-${count}`, options);
      assert(
        scrambled.map((item) => item.id).join(",") !== options.map((option) => option.id).join(","),
        `a ${count}-item scramble is never the answer-key order`,
      );
      equal(
        scrambled.map((item) => item.label).join(","),
        Array.from({ length: count }, (_, index) => String(index + 1)).join(","),
        `a ${count}-item presentation labels positions 1..N`,
      );
    }

    assert(sameOrderingOrder([11, 12, 13], [11, 12, 13]), "the same order compares equal");
    assert(!sameOrderingOrder([11, 12, 13], [13, 12, 11]), "a reordered arrangement is a changed answer");
    assert(!sameOrderingOrder([11, 12], [11, 12, 13]), "a missing item is a changed answer");
  }

  console.log("the seeded Ordering Question keeps the key out of its statement (#402/#405)");
  {
    const seeded = SEED_QUESTIONS.find((question) => question.key === "fact-based-article-workflow");
    assert(seeded !== undefined, "the pilot catalogue seeds the Ordering Question");
    equal(seeded!.type, "ordering", "the seeded Question is Ordering");
    equal(seeded!.desiredAnswer, "", "the seeded Expected output is empty so it cannot leak the key");
    equal(
      seeded!.options?.map((option) => option.label).join(","),
      "1,2,3,4,5",
      "the seeded items carry position labels, not key letters",
    );
    equal(
      seeded!.options?.every((option) => option.isCorrect === false),
      true,
      "the seeded items carry no correct/incorrect flag",
    );
    for (const option of seeded!.options ?? []) {
      assert(
        !seeded!.statement.includes(option.text),
        "the seeded statement does not list the items in answer-key order",
      );
    }
  }

  console.log("deterministic exact-order scoring and the stored Ordering result (#402)");
  {
    const record = orderingRecord(
      [
        { id: 11, text: "Alert raised" },
        { id: 12, text: "Incident declared" },
        { id: 13, text: "Rollback completed" },
      ],
      "Alert then declaration then rollback.",
    );
    const keyIds = orderingAnswerKeyIds(record.options);

    const exact = scoreOrdering(record, keyIds, 12_000);
    equal(exact.weightedTotal, 100, "an exact sequence match scores 100");
    equal(exact.dimensions.map((dimension) => dimension.dimension).join(","), "output", "Ordering scores Deliverable only");
    equal(exact.mc, null, "an Ordering result carries no Multiple choice detail");
    assert(exact.ordering !== null, "the stored result carries Ordering detail");
    if (exact.ordering) {
      equal(exact.ordering.correct, true, "the exact match is marked correct");
      equal(exact.ordering.correctOrder.join(","), "11,12,13", "the correct order is the authored answer key");
      equal(exact.ordering.submittedOrder.join(","), "11,12,13", "the submitted order is frozen");
      equal(
        exact.ordering.items.map((item) => item.text).join("|"),
        "Alert raised|Incident declared|Rollback completed",
        "the detail carries the items",
      );
      equal(exact.ordering.rationale, "Alert then declaration then rollback.", "the optional Rationale is frozen");
    }
    assert(
      exact.dimensions[0]?.basis.includes("Exact order match"),
      "the exact match carries an explanatory basis",
    );
    assert(orderingCorrectness(record, keyIds), "the exact sequence is recognised");

    const allWrong = scoreOrdering(record, [13, 12, 11], 9_000);
    equal(allWrong.weightedTotal, 0, "the reversed arrangement scores 0");
    equal(allWrong.ordering?.correct, false, "the wrong arrangement is marked incorrect");
    equal(allWrong.ordering?.submittedOrder.join(","), "13,12,11", "the submitted wrong order is frozen as submitted");

    const partial = scoreOrdering(record, [11, 13, 12], 9_000);
    equal(partial.weightedTotal, 0, "a partially correct arrangement scores 0 — exact order only");

    const empty = scoreOrdering(record, [], 0);
    equal(empty.weightedTotal, 0, "an empty submission scores 0");
    equal(empty.ordering?.correct, false, "an empty submission is not correct");
    equal(empty.ordering?.submittedOrder.length, 0, "the empty arrangement is stored");
    assert(
      empty.dimensions[0]?.basis.includes("No arrangement submitted"),
      "an empty submission has an explanatory basis",
    );

    const noRationale = orderingRecord([
      { id: 1, text: "First" },
      { id: 2, text: "Second" },
    ]);
    const noRationaleResult = scoreOrdering(noRationale, [1, 2], 1_000);
    assert(
      noRationaleResult.ordering != null && noRationaleResult.ordering.rationale === undefined,
      "no Rationale is frozen when none was authored",
    );

    const explanation = explainScore({
      ...exact,
      preview: false,
      evaluatedAt: "2026-01-01T00:00:00.000Z",
    });
    assert(
      explanation.fullMarks.includes("every item is in the correct position") &&
        explanation.fullMarks.includes("no judge is involved"),
      "the score explanation uses Ordering wording and names no judge",
    );
    assert(
      explanation.howComputed.includes("exact match") && explanation.howComputed.includes("no judge"),
      "the how-computed sentence explains exact-order scoring",
    );
    equal(
      explanation.dimensions[0]?.fullMarks,
      "Every item is in the correct position.",
      "the dimension's full-marks requirement is Ordering's exact-position rule",
    );
  }

  console.log("the Ordering result view shows the submitted sequence against the answer key and Rationale (#402)");
  {
    const record = orderingRecord(
      [
        { id: 11, text: "Alert raised" },
        { id: 12, text: "Incident declared" },
        { id: 13, text: "Rollback completed" },
      ],
      "Alert then declaration then rollback.",
    );
    const keyIds = orderingAnswerKeyIds(record.options);
    const wrong = scoreOrdering(record, [11, 13, 12], 5_000);
    assert(wrong.ordering != null, "the wrong Ordering result carries detail");
    if (wrong.ordering) {
      const html = renderToStaticMarkup(createElement(OrderingAnswer, { ordering: wrong.ordering }));
      assert(html.includes("Submitted order"), "the result view names the submitted order");
      assert(html.includes("Answer key"), "the result view names the answer key");
      assert(html.includes("Exact order match") === false, "a wrong order is not labelled an exact match");
      assert(html.includes("Order does not match"), "a wrong order is labelled honestly");
      assert(html.includes("Not in this position"), "a wrong position is marked");
      assert(html.includes("Correct position"), "a correct position in a wrong arrangement is marked");
      assert(html.includes("Alert raised") && html.includes("Incident declared") && html.includes("Rollback completed"), "the item texts render");
      assert(html.includes("Rationale") && html.includes("Alert then declaration then rollback."), "the Rationale renders");
      assert(html.includes("no judge involved"), "the answer-key copy names no judge");
    }
    const exact = scoreOrdering(record, keyIds, 5_000);
    if (exact.ordering) {
      const html = renderToStaticMarkup(createElement(OrderingAnswer, { ordering: exact.ordering }));
      assert(html.includes("Exact order match"), "an exact match is labelled an exact order match");
      assert(html.includes("Not in this position") === false, "an exact match has no wrong position");
    }
    const empty = scoreOrdering(record, [], 0);
    if (empty.ordering) {
      const html = renderToStaticMarkup(createElement(OrderingAnswer, { ordering: empty.ordering }));
      assert(html.includes("No arrangement submitted — scored 0."), "an empty submission reads as a recorded zero");
      assert(html.includes("No arrangement submitted") && html.includes("Answer key"), "the empty result still shows the answer key");
    }
    const noRationale = scoreOrdering(orderingRecord([{ id: 1, text: "First" }, { id: 2, text: "Second" }]), [1, 2], 0);
    if (noRationale.ordering) {
      const html = renderToStaticMarkup(createElement(OrderingAnswer, { ordering: noRationale.ordering }));
      assert(html.includes("Rationale") === false, "no Rationale section renders when none was authored");
    }

    const arrangementHtml = renderToStaticMarkup(
      createElement(OrderingAnswerList, {
        items: [
          { id: 13, text: "Rollback completed" },
          { id: 11, text: "Alert raised" },
          { id: 12, text: "Incident declared" },
        ],
        onMove: () => undefined,
      }),
    );
    assert(arrangementHtml.includes(">1<") && arrangementHtml.includes(">2<") && arrangementHtml.includes(">3<"), "the arrangement reads positions 1..N");
    assert(arrangementHtml.includes("Drag to reorder Item 1"), "the shared grip affordance is present on the first item");
    assert(arrangementHtml.includes("Alt / Ctrl / Cmd"), "the keyboard fallback is announced on the grip");
    assert(arrangementHtml.includes("Rollback completed") && arrangementHtml.includes("Alert raised"), "the arrangement renders the item texts in its order");
    assert(
      arrangementHtml.indexOf("Rollback completed") < arrangementHtml.indexOf("Alert raised"),
      "the rendered order follows the arrangement, not the answer key",
    );
  }

  console.log("the Ordering Type mark is the label only (#423)");
  {
    const markHtml = renderToStaticMarkup(createElement(TypeMark, { type: "ordering" }));
    assert(markHtml.includes(">Ordering<"), "the shared Type mark reads Ordering (#404)");
    assert(!markHtml.includes("arrange"), "the Type mark carries no arrangement helper");
    const mcMarkHtml = renderToStaticMarkup(createElement(TypeMark, { type: "multiple_choice" }));
    assert(mcMarkHtml.includes(">Multiple choice<"), "the Multiple choice Type mark is the label alone");
    for (const removed of ["single-select", "multi-select", "·"]) {
      assert(!mcMarkHtml.includes(removed), `the Multiple choice Type mark no longer carries ${removed}`);
    }
    for (const type of ["open_ended", "conversation"] as const) {
      const html = renderToStaticMarkup(createElement(TypeMark, { type }));
      assert(!html.includes("·"), `${type}: the Type mark carries no marker suffix`);
    }
  }
});
