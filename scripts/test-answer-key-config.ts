/**
 * Answer-key Question config surfaces and files carry no Materials (#421, ADR-0082).
 *
 * Pure unit coverage, no database/browser:
 * - an answer-key draft loads and saves Problem statement and Expected output but
 *   never Materials, even when a legacy record still carries them;
 * - a legacy configuration file with answer-key top-level Materials imports without
 *   retaining them, and export never emits them;
 * - a legacy snapshot read model / preparation step ignores Materials;
 * - answer-key readiness ignores Materials;
 * - the examinee Material derivation returns none for answer-key Question Types;
 * - weighted Question Types keep their Materials authoring, snapshot and export.
 */
import {
  applyImportedConfiguration,
  importedConfigurationValues,
  questionDraftFromQuestion,
  questionDraftSavePayload,
  type NewQuestionDraftDefaults,
} from "../src/lib/question-draft";
import {
  buildQuestionConfigFile,
  parseQuestionConfigFile,
  serialiseQuestionConfigFile,
} from "../src/lib/question-config-file";
import { examineeMaterials } from "../src/lib/examinee-view";
import { checkReadiness } from "../src/lib/readiness";
import {
  DEFAULT_CAPABILITIES,
  DEFAULT_WEIGHTS,
  type MaterialItem,
  type McOption,
  type QuestionConfigurationSnapshot,
  type QuestionRecord,
  type QuestionType,
} from "../src/lib/types";
import { normaliseMaterialItems } from "../src/lib/question-configuration";
import { assert, equal, suite } from "../tests/harness/index";

const APPROVED_MODELS = ["test-model"];
const ANSWER_KEY_TYPES: QuestionType[] = ["multiple_choice", "ordering"];

const legacyMaterial: MaterialItem = {
  id: "legacy-note",
  kind: "text",
  title: "Legacy reading",
  text: "LEGACY_ANSWER_KEY_MATERIAL_MARKER",
  disclosure: { shownToExaminee: true, downloadable: true, forwardable: true, inAgentContext: true },
};

function defaults(): NewQuestionDraftDefaults {
  return {
    defaultOpenWeights: { output: 50, prompt: 35, token_efficiency: 15 },
    defaultMcWeights: { output: 100, prompt: 0, token_efficiency: 0 },
    defaultConversationWeights: { output: 45, prompt: 45, token_efficiency: 10 },
    defaultPromptFields: [],
  };
}

function answerKeyRecord(type: QuestionType): QuestionRecord {
  const options: McOption[] =
    type === "ordering"
      ? [
          { id: 1, label: "1", text: "First step", isCorrect: false, sortOrder: 0 },
          { id: 2, label: "2", text: "Second step", isCorrect: false, sortOrder: 1 },
        ]
      : [
          { id: 1, label: "A", text: "One", isCorrect: true, sortOrder: 0 },
          { id: 2, label: "B", text: "Two", isCorrect: false, sortOrder: 1 },
        ];
  return {
    id: 1,
    key: `${type}-question`,
    functionId: null,
    functionSlug: null,
    functionName: null,
    title: `${type} question`,
    type,
    statement: "A statement long enough to parse.",
    // A legacy record still carrying Materials: every surface below ignores them.
    materials: [
      { ...legacyMaterial, id: "legacy-a", title: "Same label" },
      { ...legacyMaterial, id: "legacy-b", title: "Same label" },
    ],
    materialAssets: [],
    desiredAnswer: "Expected output is still authored here.",
    timeLimitSeconds: 600,
    nRuns: 1,
    dimensionWeights: { ...DEFAULT_WEIGHTS[type] },
    capabilities: { ...DEFAULT_CAPABILITIES },
    maxAttempts: 1,
    attemptAggregation: "highest",
    configHash: "hash",
    archived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    fields: [],
    options,
    configuration: null,
    configurationVersion: 1,
    material: null,
    allowCopy: { problemStatement: true, expectedOutput: true, materials: true },
  };
}

function shellOf(record: QuestionRecord): QuestionConfigurationSnapshot["shell"] {
  return {
    type: record.type,
    statement: record.statement,
    timeLimitSeconds: record.timeLimitSeconds,
    nRuns: record.nRuns,
    dimensionWeights: record.dimensionWeights,
    capabilities: record.capabilities,
    maxAttempts: record.maxAttempts,
    attemptAggregation: record.attemptAggregation,
    fields: record.fields,
    options: record.options,
    rationale: record.rationale,
    allowCopy: record.allowCopy,
  };
}

suite("answer-key-config", async () => {
  for (const type of ANSWER_KEY_TYPES) {
    console.log(`${type}: config surfaces and files carry no Materials`);
    const record = answerKeyRecord(type);

    // Authoring draft: legacy Materials are ignored; Problem statement and
    // Expected output still author and save.
    const draft = questionDraftFromQuestion(
      {
        title: record.title,
        type: record.type,
        functionId: record.functionId,
        statement: record.statement,
        materials: record.materials,
        materialAssets: record.materialAssets,
        taskScope: record.statement,
        desiredAnswer: record.desiredAnswer,
        nRuns: record.nRuns,
        dimensionWeights: record.dimensionWeights,
        capabilities: record.capabilities,
        maxAttempts: record.maxAttempts,
        attemptAggregation: record.attemptAggregation,
        fields: record.fields,
        options: record.options,
        allowCopy: record.allowCopy,
        configuration: null,
      },
      { approvedModels: APPROVED_MODELS },
    );
    equal(draft.materialItems.length, 0, `${type}: the draft loads no Materials from a legacy record`);
    equal(draft.statement, record.statement, `${type}: the draft loads the Problem statement`);
    equal(draft.desiredAnswer, record.desiredAnswer, `${type}: the draft loads the Expected output`);

    const editedDraft = { ...draft, statement: "Edited Problem statement for the Question.", desiredAnswer: "Edited Expected output." };
    const saved = questionDraftSavePayload(editedDraft, {
      approvedModels: APPROVED_MODELS,
      taskScope: editedDraft.statement,
      storedConfiguration: null,
      archived: false,
    });
    assert(saved.ok, `${type}: the answer-key draft builds its save payload`);
    if (saved.ok) {
      equal(saved.payload.question.statement, "Edited Problem statement for the Question.", `${type}: the save payload carries the edited Problem statement`);
      equal(saved.payload.question.desiredAnswer, "Edited Expected output.", `${type}: the save payload carries the edited Expected output`);
      equal(saved.payload.configuration, null, `${type}: the payload has no agent configuration document`);
      assert(!("materials" in saved.payload), `${type}: the save payload carries no Materials`);
    }

    // Legacy stored snapshot: import values ignore top-level Materials.
    const legacySnapshot = {
      shell: { ...shellOf(record), options: record.options.map((option) => ({ ...option })) },
      configuration: null,
      materials: [legacyMaterial],
    } as unknown as QuestionConfigurationSnapshot;
    const values = importedConfigurationValues(legacySnapshot, { taskScopeFallback: record.statement });
    equal(values.materials.length, 0, `${type}: imported configuration values carry no Materials`);
    const applied = applyImportedConfiguration(draft, legacySnapshot, { taskScopeFallback: record.statement });
    equal(applied.materialItems.length, 0, `${type}: applying a legacy snapshot restores no Materials`);

    // Export never emits Materials; a legacy file with them imports without
    // retaining them.
    const built = buildQuestionConfigFile({
      questionKey: record.key,
      questionType: type,
      version: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      actor: { userId: 1, name: "Admin" },
      hashes: { configHash: "config-hash", harnessHash: "", materialHash: "" },
      snapshot: legacySnapshot,
    });
    const builtText = serialiseQuestionConfigFile(built);
    assert(!("materials" in built.snapshot), `${type}: the exported snapshot carries no Materials`);
    assert(!builtText.includes("LEGACY_ANSWER_KEY_MATERIAL_MARKER"), `${type}: the exported file omits legacy answer-key Materials`);
    const legacyFileText = JSON.stringify({
      ...built,
      snapshot: { ...built.snapshot, materials: [legacyMaterial] },
    });
    const parsedLegacy = parseQuestionConfigFile(legacyFileText, { questionType: type });
    assert(parsedLegacy.ok, `${type}: a legacy file with Materials still imports`);
    if (parsedLegacy.ok) {
      assert(!("materials" in parsedLegacy.file.snapshot), `${type}: the legacy file's Materials are stripped on import`);
      equal(
        importedConfigurationValues(parsedLegacy.file.snapshot, { taskScopeFallback: record.statement }).materials.length,
        0,
        `${type}: the legacy import maps no Materials`,
      );
    }
    // v2 answer-key files carry an empty assets array and never Materials.
    equal(built.assets.length, 0, `${type}: the exported v2 answer-key file carries no embedded Assets`);
    assert(
      !("materials" in JSON.parse(builtText)),
      `${type}: the exported v2 answer-key file carries no Materials`,
    );
    const v1LegacyText = JSON.stringify({
      ...built,
      format: "pfe-question-config/1",
      assets: undefined,
      snapshot: { ...built.snapshot, materials: [legacyMaterial] },
    });
    const parsedV1 = parseQuestionConfigFile(v1LegacyText, { questionType: type });
    assert(parsedV1.ok, `${type}: a v1 legacy file with Materials still imports`);
    if (parsedV1.ok) {
      assert(!("materials" in parsedV1.file.snapshot), `${type}: the v1 legacy Materials are stripped on import`);
      equal(parsedV1.file.assets.length, 0, `${type}: a v1 answer-key file carries no embedded Assets`);
    }
    const answerKeyWithAssets = JSON.stringify({
      ...built,
      assets: [
        {
          assetId: 1,
          contentHash: "a".repeat(64),
          filename: "legacy.txt",
          mimeType: "text/plain",
          sizeBytes: 3,
          base64: "YWJj",
        },
      ],
    });
    const parsedWithAssets = parseQuestionConfigFile(answerKeyWithAssets, { questionType: type });
    assert(
      !parsedWithAssets.ok && /answer-key Question configuration carries no Materials/.test(parsedWithAssets.error),
      `${type}: a v2 answer-key file embedding Assets is refused`,
    );

    // Normalisation, examinee view and readiness all ignore legacy Materials.
    equal(normaliseMaterialItems([legacyMaterial], type).length, 0, `${type}: Material normalisation drops legacy answer-key items`);
    equal(examineeMaterials(record, 1).length, 0, `${type}: the examinee Material derivation returns none`);
    equal(checkReadiness(record, null).status, "ready", `${type}: legacy Materials do not block Ready`);
  }

  console.log("weighted Question Types keep their Materials");
  {
    const conversation = normaliseMaterialItems(
      [legacyMaterial],
      "conversation",
    );
    equal(conversation.length, 1, "a Conversation keeps its Materials");
    equal(conversation[0]?.disclosure.inAgentContext, true, "a Conversation keeps the authored agent channel");
    const openEnded = normaliseMaterialItems([legacyMaterial], "open_ended");
    equal(openEnded.length, 1, "a Single prompt keeps its Materials");
  }
});
