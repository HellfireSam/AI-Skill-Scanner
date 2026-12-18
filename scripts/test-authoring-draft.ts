/**
 * Pure authoring-draft round trips (#355).
 *
 * Fast unit coverage, no React, environment or database:
 * - Question draft: load → edit → validate → save payload, New question create
 *   payload/type change, and imported-configuration application. Validation
 *   delegates to the shared configuration contract (an unapproved Model returns
 *   the server normaliser's message).
 * - Assessment draft: record ↔ draft mapping, time-limit/due-date validation,
 *   PATCH payload, publish blocker, examinee count and the unsaved-draft preview
 *   gate delegating to the shared preview-gate rule.
 * - Client safety: a static import-graph check proves the two client-safe modules
 *   and both draft modules pull no Node built-in, env, DB, repository,
 *   operator-console, cost, React or server-facade module.
 *
 * Run with: npm run test:authoring-draft
 */

import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { suite, assert, equal } from "../tests/harness/index";
import {
  addDefaultConversationRubrics,
  applyImportedConfiguration,
  addEditableField,
  addEditableOption,
  changeQuestionDraftType,
  importedConfigurationValues,
  moveEditableField,
  questionDraftCreatePayload,
  questionDraftFromNewQuestion,
  questionDraftFromQuestion,
  questionDraftSavePayload,
  questionDraftSignature,
  questionTitleFromKey,
  resetQuestionDraftLimits,
  setQuestionDraftGoal,
  updateEditableField,
  updateEditableOption,
  removeEditableField,
  updateEditableTurn,
  addEditableTurn,
  addEditablePromptAttachment,
  removeEditablePromptAttachment,
  type NewQuestionDraftDefaults,
  type QuestionDraft,
  type QuestionDraftQuestionSource,
} from "../src/lib/question-draft";
import {
  PREVIEW_MISSING_QUESTION_REASON,
  PREVIEW_NO_QUESTIONS_REASON,
} from "../src/lib/assessment-preview-gate";
import {
  ASSESSMENT_TIME_LIMIT_MAX_MINUTES,
  ASSESSMENT_TIME_LIMIT_MIN_MINUTES,
  assessmentDraftExamineeCount,
  assessmentDraftFromRecord,
  assessmentDraftPreviewGate,
  assessmentDraftPublishBlocker,
  assessmentDraftSavePayload,
  assessmentDraftSignature,
  assessmentDraftWeightsValidation,
  assessmentTimeLimitError,
  assessmentTimeLimitMinutesFromSeconds,
  assessmentTimeLimitSeconds,
  parseDraftUpdate,
  type AssessmentDraft,
  type AssessmentDraftQuestionOption,
} from "../src/lib/assessment-draft";
import { defaultQuestionConfiguration } from "../src/lib/question-configuration-contract";
import { TASK_RELEVANCE_SCOPE_REQUIRED } from "../src/lib/question-config";
import { fixedConversationFields } from "../src/lib/conversation-fixed-rubrics";
import type {
  AssessmentRecord,
  AssessmentQuestionSummary,
  MaterialItem,
  QuestionConfigurationDocument,
  QuestionConfigurationSnapshot,
  QuestionInstrumentShell,
  RubricField,
} from "../src/lib/types";

suite("authoring-draft", async () => {
  const approvedModels = ["deepseek-flash", "deepseek-reasoner"];
  const fallbackModel = "deepseek-flash";

  console.log("Question draft: load → edit → validate → save payload");
  const renewalMaterial: MaterialItem = {
    id: "renewal-notes",
    kind: "text",
    title: "Renewal notes",
    text: "Northwind's renewal context for the brief.",
    disclosure: { shownToExaminee: true, inAgentContext: true, downloadable: false, forwardable: false },
  };
  const extraMaterial: MaterialItem = {
    id: "pricing-notes",
    kind: "text",
    title: "Pricing notes",
    text: "The pricing context for the renewal.",
    disclosure: { shownToExaminee: true, inAgentContext: true, downloadable: true, forwardable: true },
  };
  const baseConfig = defaultQuestionConfiguration({
    type: "conversation",
    defaultModel: fallbackModel,
  });
  if (!baseConfig) throw new Error("A Conversation configuration default is missing.");
  const conversationConfig: QuestionConfigurationDocument = {
    ...baseConfig,
    harness: {
      ...baseConfig.harness,
      systemPrompt: "Use {{materials}} to write the renewal brief.",
    },
    fileCreation: { enabled: true, formats: ["md"] },
    materials: [renewalMaterial],
    referenceConversation: { turns: [{ input: "First reference turn" }] },
  };
  const conversationField: RubricField = {
    key: "deliverable_quality",
    label: "Deliverable quality",
    description: "How complete is the brief?",
    kind: "count_at_least",
    target: 3,
    weight: 1,
    dimension: "output",
    guidance: "Check the renewal risks.",
    behaviour: "Evidence discipline",
    sortOrder: 0,
  };
  const questionSource: QuestionDraftQuestionSource = {
    title: "Renewal brief",
    type: "conversation",
    functionId: null,
    statement: "Write a renewal brief for Northwind using the Materials.",
    materials: [renewalMaterial],
    materialAssets: [],
    materialAssetUrls: {},
    taskScope: "Write a renewal brief for Northwind using the Materials.",
    desiredAnswer: "",
    nRuns: 1,
    dimensionWeights: { output: 60, prompt: 30, token_efficiency: 10 },
    capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true },
    maxAttempts: 3,
    unlimitedAttempts: false,
    attemptAggregation: "highest",
    fields: [conversationField],
    options: [],
    rationale: "",
    configuration: conversationConfig,
  };

  let questionDraft = questionDraftFromQuestion(questionSource, { approvedModels });
  equal(questionDraft.type, "conversation", "load keeps the Question type");
  equal(questionDraft.title, "Renewal brief", "load keeps the shell title");
  equal(questionDraft.modelId, fallbackModel, "load keeps the configured Model");
  equal(questionDraft.systemPrompt, "Use {{materials}} to write the renewal brief.", "load keeps the system prompt");
  equal(questionDraft.fields.length, 1, "load maps the rubric fields");
  equal(questionDraft.fields[0].key, "deliverable_quality", "load carries the field key");
  equal(
    questionDraft.fields[0].behaviour,
    "Evidence discipline",
    "load carries the authored Deliverable Behaviour tag",
  );
  equal(
    questionDraft.taskRelevanceScope,
    "Write a renewal brief for Northwind using the Materials.",
    "a blank stored relevance statement falls back to the derived Task Scope",
  );
  equal(questionDraft.referenceTurns[0]?.input, "First reference turn", "load maps the reference turns");
  equal(questionDraft.reasoningEffort, "low", "load shows the documented reasoning-effort default (#364)");
  equal(questionDraft.limits.completionAllowanceTokens, 4_000, "load shows the recommended completion allowance (#363)");
  equal(
    questionDraft.limits.retryCompletionAllowanceTokens,
    8_000,
    "load shows the recommended retry allowance (#363)",
  );
  equal(questionDraft.materialItems.length, 1, "load maps the Material Items");
  equal(questionDraft.materialItems[0]?.title, "Renewal notes", "load keeps the Material title");
  equal(
    questionDraft.materialItems[0]?.disclosure.downloadable,
    false,
    "load preserves the stored Allow download permission (off) (#389)",
  );
  equal(
    questionDraft.materialItems[0]?.disclosure.forwardable,
    false,
    "load preserves the stored Forwardable permission (off) (#399)",
  );
  const initialQuestionSignature = questionDraftSignature(questionDraft);

  // Edit: field, reference turn, goal and a display field through the pure helpers.
  questionDraft = updateEditableField(questionDraft, 0, { label: "Brief quality", target: 4 });
  questionDraft = addEditableField(questionDraft, "prompt");
  questionDraft = addEditableTurn(questionDraft);
  questionDraft = updateEditableTurn(questionDraft, 1, { input: "Second reference turn" });
  questionDraft = moveEditableField(questionDraft, 1, 0);
  questionDraft = setQuestionDraftGoal(questionDraft, "40000");
  questionDraft = {
    ...questionDraft,
    title: "Renewal brief (edited)",
    taskRelevanceScope: "Use only the renewal Materials.",
    systemPrompt: "Use {{materials}} to write the renewal brief. Keep it short.",
    materialItems: [...questionDraft.materialItems, extraMaterial],
  };
  assert(
    questionDraftSignature(questionDraft) !== initialQuestionSignature,
    "an edit changes the authored signature",
  );

  // Validate: the shared task-scope rule, goal rule and configuration normaliser
  // are the one source of truth; an unapproved Model returns the normaliser's text.
  const saveContext = {
    approvedModels,
    taskScope: questionSource.taskScope,
    storedConfiguration: conversationConfig,
    archived: false,
  };
  const scopeDraft: QuestionDraft = { ...questionDraft, taskRelevanceScope: "" };
  const scopeResult = questionDraftSavePayload(scopeDraft, saveContext);
  assert(!scopeResult.ok, "a blank Task-Relevance statement is refused");
  if (!scopeResult.ok) {
    equal(scopeResult.error, TASK_RELEVANCE_SCOPE_REQUIRED, "the refusal is the shared scope message");
  }

  const goalDraft: QuestionDraft = {
    ...questionDraft,
    limits: { ...questionDraft.limits, maxSessionTokens: 1_000 },
    goalTouched: true,
  };
  const unreachableDraft: QuestionDraft = {
    ...goalDraft,
    limits: { ...goalDraft.limits, goalSessionTokens: 5_000 },
  };
  const goalResult = questionDraftSavePayload(unreachableDraft, saveContext);
  assert(!goalResult.ok, "a goal above the Session token limit is refused");
  if (!goalResult.ok) {
    assert(
      goalResult.error.includes("Target token usage") && goalResult.error.includes("Session token limit"),
      "the refusal is the shared goal/limit message",
    );
  }

  const badModelDraft: QuestionDraft = { ...questionDraft, modelId: "unapproved-model" };
  const badModelResult = questionDraftSavePayload(badModelDraft, saveContext);
  assert(!badModelResult.ok, "an unapproved Model is refused by the shared normaliser");
  if (!badModelResult.ok) {
    assert(
      badModelResult.error.includes('Model "unapproved-model" is not on the approved list'),
      "the refusal is the server normaliser's own message",
    );
  }

  const saveResult = questionDraftSavePayload(questionDraft, saveContext);
  assert(saveResult.ok, "the edited draft builds one save payload");
  if (saveResult.ok) {
    const { question, configuration } = saveResult.payload;
    equal(question.title, "Renewal brief (edited)", "the save payload carries the edited title");
    equal(question.type, "conversation", "the save payload keeps the Question type");
    equal(question.archived, false, "the save payload preserves the archived flag");
    const fields = question.fields as Array<Record<string, unknown>>;
    equal(fields[0]?.label, "New prompt element", "the moved prompt field leads the shell fields");
    equal(fields[1]?.label, "Brief quality", "the edited field label is saved");
    const savedFields = fields as Array<{
      target: number;
      guidance: string | null;
      behaviour?: string;
      label?: string;
    }>;
    assert(savedFields.every((field) => field.target > 0), "every saved field carries a normalised target");
    assert(
      fields.every((field) => !("sourceRef" in field)),
      "the retired source reference never enters the save payload (#387)",
    );
    equal(
      savedFields.find((field) => field.label === "Brief quality")?.behaviour,
      "Evidence discipline",
      "the authored Deliverable Behaviour tag is saved on the shell field",
    );
    assert(
      savedFields.find((field) => field.label === "New prompt element")?.behaviour === undefined,
      "a prompt-dimension field never saves a Behaviour tag",
    );
    assert(configuration !== null, "the Conversation save payload carries its configuration document");
    if (configuration !== null) {
      equal(
        configuration.harness.systemPrompt,
        "Use {{materials}} to write the renewal brief. Keep it short.",
        "the normalised configuration keeps the edited system prompt",
      );
      assert(
        configuration.harness.templateVariables.includes("materials"),
        "the normalised configuration derives the template variables",
      );
      equal(
        configuration.guardrails.taskRelevance.taskScope,
        "Use only the renewal Materials.",
        "an authored relevance statement different from the derived scope is saved",
      );
      equal(
        configuration.referenceConversation?.turns.map((turn) => turn.input).join(" | "),
        "First reference turn | Second reference turn",
        "the reference conversation is saved in edited order",
      );
      equal(configuration.harness.limits.goalSessionTokens, 40_000, "the touched goal is saved");
      equal(configuration.fileCreation?.enabled, true, "the file-creation capability is saved");
      equal(configuration.fileCreation?.formats.join(","), "md", "the authored formats are saved");
      equal(configuration.materials.length, 2, "the save payload carries every edited Material Item");
      equal(configuration.materials[0]?.title, "Renewal notes", "the loaded Material is saved");
      equal(configuration.materials[0]?.disclosure.downloadable, false, "the saved Material keeps Allow download off (#389)");
      equal(configuration.materials[0]?.disclosure.forwardable, false, "the saved Material keeps Forwardable off (#399)");
      equal(configuration.materials[1]?.title, "Pricing notes", "the added Material is saved");
      assert(
        configuration.materials[1]?.disclosure.downloadable === true &&
          configuration.materials[1]?.disclosure.forwardable === true,
        "the save payload round-trips the second Material's independent permissions (#399)",
      );
    }
    assert(!("materials" in saveResult.payload), "a weighted Question keeps Materials inside the document, not beside the shell");
  }

  const equalScopeDraft: QuestionDraft = { ...questionDraft, taskRelevanceScope: questionSource.taskScope };
  const equalScopeResult = questionDraftSavePayload(equalScopeDraft, saveContext);
  assert(equalScopeResult.ok, "a relevance statement equal to the derived scope still saves");
  if (equalScopeResult.ok && equalScopeResult.payload.configuration !== null) {
    equal(
      equalScopeResult.payload.configuration.guardrails.taskRelevance.taskScope,
      null,
      "a relevance statement equal to the derived scope saves as null",
    );
  }

  const resetDraft = resetQuestionDraftLimits(questionDraft);
  equal(resetDraft.limits.maxSessionTokens, questionDraft.limits.maxSessionTokens, "reset preserves the Session token limit");
  equal(resetDraft.limits.goalSessionTokens, 40_000, "reset preserves the authored goal");
  equal(resetDraft.goalTouched, true, "reset preserves the goal-touched flag");
  equal(
    resetDraft.limits.completionAllowanceTokens,
    4_000,
    "reset restores the recommended completion allowance (#363)",
  );
  equal(
    resetDraft.limits.retryCompletionAllowanceTokens,
    8_000,
    "reset restores the recommended retry allowance (#363)",
  );

  console.log("Question draft: authored allowances and reasoning effort (#363/#364)");
  {
    const authoredDraft: QuestionDraft = {
      ...questionDraftFromQuestion(
        {
          ...questionSource,
          configuration: {
            ...conversationConfig,
            harness: {
              ...conversationConfig.harness,
              model: { ...conversationConfig.harness.model, reasoningEffort: "high" },
              limits: {
                ...conversationConfig.harness.limits,
                completionAllowanceTokens: 6_000,
                retryCompletionAllowanceTokens: 12_000,
              },
            },
          },
        },
        { approvedModels },
      ),
    };
    equal(authoredDraft.reasoningEffort, "high", "a stored reasoning effort displays");
    equal(authoredDraft.limits.completionAllowanceTokens, 6_000, "a stored completion allowance displays");
    equal(authoredDraft.limits.retryCompletionAllowanceTokens, 12_000, "a stored retry allowance displays");

    const authoredResult = questionDraftSavePayload(authoredDraft, saveContext);
    assert(authoredResult.ok, "authored allowances and reasoning effort build a save payload");
    if (authoredResult.ok && authoredResult.payload.configuration !== null) {
      equal(
        authoredResult.payload.configuration.harness.model.reasoningEffort,
        "high",
        "the chosen reasoning effort round-trips through the save payload (#364)",
      );
      equal(
        authoredResult.payload.configuration.harness.limits.completionAllowanceTokens,
        6_000,
        "the completion allowance round-trips through the save payload (#363)",
      );
      equal(
        authoredResult.payload.configuration.harness.limits.retryCompletionAllowanceTokens,
        12_000,
        "the retry allowance round-trips through the save payload (#363)",
      );
    }

    const editedDraft: QuestionDraft = {
      ...authoredDraft,
      reasoningEffort: "medium",
      limits: {
        ...authoredDraft.limits,
        completionAllowanceTokens: 5_000,
        retryCompletionAllowanceTokens: 9_000,
      },
    };
    const editedResult = questionDraftSavePayload(editedDraft, saveContext);
    assert(editedResult.ok, "edited allowances and reasoning effort save");
    if (editedResult.ok && editedResult.payload.configuration !== null) {
      equal(
        editedResult.payload.configuration.harness.model.reasoningEffort,
        "medium",
        "the edited reasoning effort is saved (#364)",
      );
      equal(
        editedResult.payload.configuration.harness.limits.completionAllowanceTokens,
        5_000,
        "the edited completion allowance is saved (#363)",
      );
    }

    for (const [label, draft] of [
      [
        "a zero completion allowance",
        { ...authoredDraft, limits: { ...authoredDraft.limits, completionAllowanceTokens: 0 } },
      ],
      [
        "a fractional retry allowance",
        { ...authoredDraft, limits: { ...authoredDraft.limits, retryCompletionAllowanceTokens: 1_000.5 } },
      ],
    ] as const) {
      const refused = questionDraftSavePayload(draft, saveContext);
      assert(!refused.ok, `${label} is refused with a clear message`);
      if (!refused.ok) {
        assert(
          refused.error.includes("completionAllowanceTokens") || refused.error.includes("retryCompletionAllowanceTokens"),
          `the refusal names the invalid allowance field (got: ${refused.error})`,
        );
      }
    }

    const badEffort = questionDraftSavePayload({ ...authoredDraft, reasoningEffort: "extreme" }, saveContext);
    assert(!badEffort.ok, "an unsupported reasoning effort is refused");
    if (!badEffort.ok) {
      assert(
        badEffort.error.includes("none, low, medium, high"),
        `the reasoning-effort refusal lists the supported values (got: ${badEffort.error})`,
      );
    }

    // A pre-change configuration that never authored the fields keeps them absent
    // on a no-op save, so no configuration version is appended.
    const preChangeConfig: QuestionConfigurationDocument = {
      ...conversationConfig,
      harness: {
        ...conversationConfig.harness,
        model: { id: fallbackModel, temperature: 0.3 },
        limits: {
          maxSessionTokens: 64_000,
          maxFileBytes: conversationConfig.harness.limits.maxFileBytes,
          maxSteps: conversationConfig.harness.limits.maxSteps,
          maxOutputChars: conversationConfig.harness.limits.maxOutputChars,
          maxTurnInputChars: conversationConfig.harness.limits.maxTurnInputChars,
          maxSubmissionChars: conversationConfig.harness.limits.maxSubmissionChars,
          maxFilesPerSubmission: conversationConfig.harness.limits.maxFilesPerSubmission,
          maxFilesPerTurn: conversationConfig.harness.limits.maxFilesPerTurn,
        },
      },
    };
    const preChangeDraft = questionDraftFromQuestion(
      { ...questionSource, configuration: preChangeConfig },
      { approvedModels },
    );
    const noopResult = questionDraftSavePayload(preChangeDraft, {
      ...saveContext,
      storedConfiguration: preChangeConfig,
    });
    assert(noopResult.ok, "a pre-change configuration saves without inventing the fields");
    if (noopResult.ok && noopResult.payload.configuration !== null) {
      assert(
        !("completionAllowanceTokens" in noopResult.payload.configuration.harness.limits) &&
          !("retryCompletionAllowanceTokens" in noopResult.payload.configuration.harness.limits),
        "a no-op save of a pre-change configuration does not author the allowances (#363)",
      );
      assert(
        !("reasoningEffort" in noopResult.payload.configuration.harness.model),
        "a no-op save of a pre-change configuration does not invent a reasoning effort (#364)",
      );
    }
  }

  console.log("Question draft: imported configuration and New question");
  const importedConfig: QuestionConfigurationDocument = {
    ...baseConfig,
    harness: {
      ...baseConfig.harness,
      systemPrompt: "Imported system prompt.",
      model: { id: "deepseek-reasoner", temperature: 0.4, reasoningEffort: "high" },
      limits: {
        ...baseConfig.harness.limits,
        maxSessionTokens: 50_000,
        goalSessionTokens: 30_000,
        completionAllowanceTokens: 6_000,
        retryCompletionAllowanceTokens: 12_000,
      },
    },
    fileCreation: { enabled: true, formats: ["csv", "xlsx"] },
    materials: [extraMaterial],
  };
  const importedShell: QuestionInstrumentShell = {
    type: "open_ended",
    statement: "Imported statement for the new Question.",
    timeLimitSeconds: 600,
    nRuns: 2,
    dimensionWeights: { output: 50, prompt: 35, token_efficiency: 15 },
    capabilities: { filesIn: true, imagesIn: false, filesOut: false, skills: [], branching: true },
    maxAttempts: 4,
    unlimitedAttempts: true,
    attemptAggregation: "latest",
    fields: [
      {
        key: "imported_field",
        label: "Imported field",
        description: "Imported description",
        kind: "count_at_least",
        target: 2,
        weight: 1,
        dimension: "output",
        guidance: null,
        behaviour: "Audience and purpose",
        sortOrder: 0,
      },
    ],
    options: [],
  };
  const importedSnapshot: QuestionConfigurationSnapshot = {
    shell: importedShell,
    configuration: importedConfig,
  };
  const importedValues = importedConfigurationValues(importedSnapshot, {
    taskScopeFallback: importedShell.statement,
  });
  equal(importedValues.statement, importedShell.statement, "the imported shell statement maps");
  equal(importedValues.agent?.systemPrompt, "Imported system prompt.", "the imported agent prompt maps");
  equal(importedValues.agent?.goalTouched, true, "an imported recorded goal counts as touched");

  const importedWorkbenchDraft = applyImportedConfiguration(questionDraft, importedSnapshot, {
    taskScopeFallback: importedShell.statement,
  });
  equal(importedWorkbenchDraft.type, "conversation", "workbench import keeps the fixed Question type");
  equal(importedWorkbenchDraft.title, "Renewal brief (edited)", "workbench import keeps display metadata");
  equal(importedWorkbenchDraft.statement, importedShell.statement, "workbench import seeds the statement");
  equal(
    importedWorkbenchDraft.nRuns,
    "2",
    "workbench import seeds nRuns",
  );
  equal(importedWorkbenchDraft.modelId, "deepseek-reasoner", "workbench import seeds the Model");
  equal(importedWorkbenchDraft.weights.output, 50, "workbench import seeds the weights");
  equal(importedWorkbenchDraft.capabilities.filesIn, true, "workbench import seeds the capabilities");
  equal(importedWorkbenchDraft.fields[0]?.key, "imported_field", "workbench import seeds the fields");
  equal(
    importedWorkbenchDraft.fields[0]?.behaviour,
    "Audience and purpose",
    "workbench import seeds the authored Behaviour tag",
  );
  equal(
    importedValues.fields[0]?.behaviour,
    "Audience and purpose",
    "imported configuration values carry the Behaviour tag",
  );
  equal(importedWorkbenchDraft.materialItems.length, 1, "workbench import seeds Materials from the snapshot");
  equal(importedWorkbenchDraft.materialItems[0]?.title, "Pricing notes", "workbench import seeds the imported Material");
  equal(importedWorkbenchDraft.goalTouched, true, "workbench import seeds the goal-touched flag");
  equal(importedWorkbenchDraft.limits.goalSessionTokens, 30_000, "workbench import seeds the goal");
  equal(importedWorkbenchDraft.reasoningEffort, "high", "workbench import seeds the reasoning effort (#364)");
  equal(
    importedWorkbenchDraft.limits.completionAllowanceTokens,
    6_000,
    "workbench import seeds the completion allowance (#363)",
  );
  equal(
    importedWorkbenchDraft.limits.retryCompletionAllowanceTokens,
    12_000,
    "workbench import seeds the retry allowance (#363)",
  );
  equal(
    importedValues.agent?.reasoningEffort,
    "high",
    "the imported configuration maps the reasoning effort (#364)",
  );
  equal(
    importedValues.agent?.limits.completionAllowanceTokens,
    6_000,
    "the imported configuration maps the completion allowance (#363)",
  );

  console.log("Conversation Prompting customisation (#390)");
  {
    const fixedDefaults = fixedConversationFields();
    let promptDraft = questionDraftFromQuestion(questionSource, { approvedModels });
    equal(
      promptDraft.fields.filter((field) => field.dimension === "prompt").length,
      0,
      "a loaded Conversation may start with zero Prompting fields",
    );
    promptDraft = addDefaultConversationRubrics(promptDraft);
    equal(
      promptDraft.fields.filter((field) => field.dimension === "prompt").map((field) => field.key),
      fixedDefaults.map((field) => field.key),
      "Add default rubrics adds the five default Prompting rubrics in order",
    );
    equal(
      promptDraft.fields.filter((field) => field.dimension === "prompt").length,
      5,
      "the added defaults are five Prompting rows",
    );
    promptDraft = updateEditableField(promptDraft, 0, {
      label: "Edited clarity",
      description: "Edited criteria.",
      kind: "count_at_least",
      target: 2,
      weight: 2,
      guidance: "Point at the goal.",
      behaviour: "Audience and purpose",
    });
    equal(
      promptDraft.fields[0]?.key,
      fixedDefaults[0]?.key,
      "editing a default keeps its stable key",
    );
    const beforeSecondAdd = questionDraftSignature(promptDraft);
    promptDraft = addDefaultConversationRubrics(promptDraft);
    equal(
      questionDraftSignature(promptDraft),
      beforeSecondAdd,
      "Add default rubrics is a no-op when all five exist and never overwrites an edit",
    );
    const removed = removeEditableField(promptDraft, 1);
    equal(
      removed.fields.filter((field) => field.dimension === "prompt").length,
      4,
      "a Prompting row can be removed",
    );
    const restored = addDefaultConversationRubrics(removed);
    equal(
      restored.fields.filter((field) => field.dimension === "prompt").map((field) => field.key),
      [
        fixedDefaults[0]?.key,
        fixedDefaults[2]?.key,
        fixedDefaults[3]?.key,
        fixedDefaults[4]?.key,
        fixedDefaults[1]?.key,
      ],
      "Add default rubrics restores only the missing default without reordering existing rows",
    );
    equal(
      restored.fields.find((field) => field.key === fixedDefaults[0]?.key)?.label,
      "Edited clarity",
      "restoring a missing default leaves the edited row untouched",
    );
    const reordered = moveEditableField(restored, 2, 0);
    equal(
      reordered.fields.filter((field) => field.dimension === "prompt").map((field) => field.key),
      [fixedDefaults[3]?.key, fixedDefaults[0]?.key, fixedDefaults[2]?.key, fixedDefaults[4]?.key, fixedDefaults[1]?.key],
      "Prompting rows reorder like Deliverable rows",
    );
    const added = addEditableField(reordered, "prompt");
    const submitted = {
      ...added,
      fields: added.fields.map((field, index) =>
        index === added.fields.length - 1
          ? { ...field, label: "New Prompting criterion", behaviour: "Evidence discipline" }
          : field,
      ),
    };
    const saved = questionDraftSavePayload(submitted, {
      approvedModels,
      taskScope: questionSource.taskScope,
      storedConfiguration: questionSource.configuration,
      archived: false,
    });
    assert(saved.ok, "the edited Prompting instrument builds a save payload");
    if (saved.ok) {
      const payloadFields = saved.payload.question.fields as Array<Record<string, unknown>>;
      const addedRow = payloadFields.find((field) => field.label === "New Prompting criterion");
      assert(
        addedRow !== undefined && addedRow.dimension === "prompt" && addedRow.behaviour === "Evidence discipline",
        "a new Prompting row and its Behaviour tag save on the shell",
      );
      assert(
        payloadFields.every((field) => !("sourceRef" in field)),
        "no Prompting row saves the retired source reference",
      );
    }
  }

  console.log("Single prompt Reference prompt attachments and Forwardable authoring (#408/#410)");
  {
    const promptFileMaterial: MaterialItem = {
      id: "pricing-notes",
      kind: "file",
      title: "Pricing notes",
      assetId: 7,
      disclosure: { shownToExaminee: true, inAgentContext: true, downloadable: false, forwardable: true },
    };
    const singlePromptConfig: QuestionConfigurationDocument = {
      ...(defaultQuestionConfiguration({ type: "open_ended", defaultModel: fallbackModel }) ?? baseConfig),
      referencePrompt: "Summarise the brief.",
      materials: [promptFileMaterial],
      referencePromptAttachments: [
        { id: "upload:21", source: "upload", assetId: 21 },
        { id: "material:pricing-notes", source: "material", materialItemId: "pricing-notes" },
      ],
    };
    const singlePromptSource: QuestionDraftQuestionSource = {
      ...questionSource,
      type: "open_ended",
      configuration: singlePromptConfig,
      materials: [promptFileMaterial],
      fields: [conversationField],
    };
    let singlePromptDraft = questionDraftFromQuestion(singlePromptSource, { approvedModels });
    equal(singlePromptDraft.type, "open_ended", "the Single prompt draft loads its type");
    equal(
      singlePromptDraft.referencePromptAttachments.map((attachment) => attachment.id).join(","),
      "upload:21,material:pricing-notes",
      "the draft loads the stored Reference prompt attachments in order",
    );
    equal(
      singlePromptDraft.materialItems[0]?.disclosure.forwardable,
      true,
      "the draft loads a Single prompt Material's Forwardable permission (#408)",
    );
    const beforeAttachmentEdit = questionDraftSignature(singlePromptDraft);
    singlePromptDraft = addEditablePromptAttachment(singlePromptDraft, {
      id: "upload:22",
      source: "upload",
      assetId: 22,
    });
    assert(
      questionDraftSignature(singlePromptDraft) !== beforeAttachmentEdit,
      "adding a Reference prompt attachment dirties the draft signature",
    );
    singlePromptDraft = removeEditablePromptAttachment(singlePromptDraft, "upload:22");
    const savedPrompt = questionDraftSavePayload(singlePromptDraft, {
      approvedModels,
      taskScope: singlePromptSource.taskScope,
      storedConfiguration: singlePromptSource.configuration,
      archived: false,
    });
    assert(savedPrompt.ok, `a Single prompt draft with Reference prompt attachments builds a save payload (${savedPrompt.ok ? "" : savedPrompt.error})`);
    if (savedPrompt.ok && savedPrompt.payload.configuration !== null) {
      equal(
        savedPrompt.payload.configuration.referencePromptAttachments?.map((attachment) => attachment.id).join(","),
        "upload:21,material:pricing-notes",
        "the save payload carries the Reference prompt attachments",
      );
      equal(
        savedPrompt.payload.configuration.materials[0]?.disclosure.forwardable,
        true,
        "the save payload carries the Single prompt Material's Forwardable permission (#408)",
      );
    }
    const promptOnlyDraft = questionDraftFromQuestion(
      {
        ...singlePromptSource,
        configuration: {
          ...singlePromptConfig,
          referencePromptAttachments: undefined,
        },
      },
      { approvedModels },
    );
    const promptOnlySave = questionDraftSavePayload(promptOnlyDraft, {
      approvedModels,
      taskScope: singlePromptSource.taskScope,
      storedConfiguration: singlePromptConfig,
      archived: false,
    });
    assert(promptOnlySave.ok, "a text-only Reference prompt draft saves");
    if (promptOnlySave.ok && promptOnlySave.payload.configuration !== null) {
      assert(
        promptOnlySave.payload.configuration.referencePromptAttachments === undefined,
        "a text-only Reference prompt omits the attachments field",
      );
    }
  }

  const defaults: NewQuestionDraftDefaults = {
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
      {
        label: "Risks identified",
        description: "Count the risks.",
        kind: "count_at_least",
        target: 3,
        weight: 1,
        dimension: "output",
      },
    ],
  };
  let newDraft = questionDraftFromNewQuestion(defaults);
  equal(newDraft.type, "open_ended", "a new Question starts as Single prompt");
  equal(newDraft.fields.length, 2, "a new Single prompt starts from the default prompt fields");
  equal(newDraft.options.length, 4, "a new Question starts with four answer options");
  newDraft = {
    ...newDraft,
    title: "New renewal question",
    statement: "A new statement long enough for Create.",
    desiredAnswer: "Expected output",
  };
  newDraft = addEditableField(newDraft, "output");
  const newCreate = questionDraftCreatePayload(newDraft);
  equal(newCreate.title, "New renewal question", "the Create payload carries the title");
  equal(newCreate.functionId, null, "the Create payload is Function-free");
  equal(newCreate.type, "open_ended", "the Create payload carries the type");
  equal((newCreate.fields as unknown[]).length, 3, "the Create payload carries the added field");
  assert(newCreate.options === undefined, "a Single prompt Create payload sends no options");
  equal(newCreate.nRuns, 1, "the Create payload carries runs");

  newDraft = changeQuestionDraftType(newDraft, "multiple_choice", defaults);
  equal(newDraft.type, "multiple_choice", "the type change updates the type");
  equal(newDraft.fields.length, 0, "Multiple Choice Selection resets the rubric fields");
  equal(newDraft.weights.output, 100, "Multiple Choice Selection gets its default weights");
  newDraft = updateEditableOption(newDraft, 0, { text: "Option A text" });
  newDraft = addEditableOption(newDraft);
  newDraft = { ...newDraft, maxAttempts: "2", limits: newDraft.limits, rationale: " Because." };
  const mcCreate = questionDraftCreatePayload(newDraft);
  const mcOptions = mcCreate.options as { label: string; text: string; isCorrect: boolean }[];
  assert(mcOptions.length === 5, "the Create payload carries every answer option");
  equal(mcOptions[0].text, "Option A text", "the edited option text is saved");
  equal(mcOptions[4].label, "E", "added options are auto-lettered");
  equal(mcCreate.rationale, "Because.", "the Multiple Choice Selection rationale is trimmed and saved");
  equal(mcCreate.maxAttempts, 2, "the Attempt policy maximum is clamped and saved");
  const mcDraftWithMaterial: QuestionDraft = {
    ...newDraft,
    materialItems: [renewalMaterial],
  };
  const mcSaveResult = questionDraftSavePayload(mcDraftWithMaterial, {
    approvedModels,
    taskScope: "",
    storedConfiguration: null,
    archived: false,
  });
  assert(mcSaveResult.ok, "a Multiple Choice Selection draft builds its save payload");
  if (mcSaveResult.ok) {
    equal(mcSaveResult.payload.configuration, null, "a Multiple Choice Selection payload has no configuration document");
    assert(
      !("materials" in mcSaveResult.payload),
      "a Multiple Choice Selection payload carries no Materials even if the draft holds legacy items (#421)",
    );
  }

  const importedNewDraft = applyImportedConfiguration(newDraft, importedSnapshot, {
    taskScopeFallback: importedShell.statement,
    applyType: true,
    applyRationale: true,
    preserveOptionsOnEmpty: true,
  });
  equal(importedNewDraft.type, "open_ended", "New question import adopts the file's type");
  equal(importedNewDraft.options.length, 5, "New question import keeps its answer options when the file has none");
  equal(importedNewDraft.materialItems[0]?.title, "Pricing notes", "New question import seeds Materials");
  equal(importedNewDraft.statement, importedShell.statement, "New question import seeds the statement");
  equal(questionTitleFromKey("finance-vendor-invoice-audit"), "Finance vendor invoice audit", "an imported file derives a readable title");

  console.log("Assessment draft: record ↔ draft → validate → PATCH payload");
  const questionSummaries: AssessmentQuestionSummary[] = [
    {
      questionId: 11,
      key: "open-question",
      title: "Open question",
      type: "open_ended",
      sortOrder: 0,
      functionSlug: "business",
      functionName: "Business",
    },
    {
      questionId: 12,
      key: "mc-question",
      title: "Multiple Choice Selection question",
      type: "multiple_choice",
      sortOrder: 1,
      functionSlug: "business",
      functionName: "Business",
    },
  ];
  const record: AssessmentRecord = {
    id: 7,
    organizationId: 1,
    name: "Vendor audit",
    description: "Audit vendor invoices.",
    status: "draft",
    type: "Foundational AI Skills",
    weights: { output: 45, prompt: 45, token_efficiency: 10 },
    attemptPolicy: { maxAttempts: 2, unlimitedAttempts: false, attemptAggregation: "highest" },
    timeLimitSeconds: 1800,
    dueDate: null,
    questions: questionSummaries,
    examineeIds: [20],
    publishedVersion: null,
    publishedAt: null,
    createdAt: "2026-12-15T09:00:00.000Z",
    updatedAt: "2026-12-15T09:00:00.000Z",
  };
  const assessmentDraft = assessmentDraftFromRecord(record);
  equal(assessmentDraft.name, "Vendor audit", "record name loads into the draft");
  equal(assessmentDraft.timeLimitMinutes, "30", "stored seconds load as whole minutes");
  equal(assessmentDraft.dueDate, "", "a null due date loads as empty");
  equal(assessmentDraft.questionIds.join(","), "11,12", "record Questions load in order");
  equal(assessmentDraft.type, "Foundational AI Skills", "record Assessment type loads (#393)");
  equal(assessmentDraft.examineeIds.join(","), "20", "record named Examinees load");
  const initialAssessmentSignature = assessmentDraftSignature(assessmentDraft);

  let editedAssessment: AssessmentDraft = {
    ...assessmentDraft,
    name: "Vendor audit (edited)",
    type: "Using AI Skills",
    timeLimitMinutes: "45",
    dueDate: "2026-12-31",
    questionIds: [12, 11],
    examineeIds: [20, 21],
  };
  assert(
    assessmentDraftSignature(editedAssessment) !== initialAssessmentSignature,
    "an Assessment edit changes the draft signature",
  );
  const assessmentSaved = assessmentDraftSavePayload(editedAssessment);
  assert(assessmentSaved.ok, "a valid Assessment draft builds its PATCH payload");
  if (assessmentSaved.ok) {
    equal(assessmentSaved.payload.name, "Vendor audit (edited)", "PATCH carries the edited name");
    equal(assessmentSaved.payload.type, "Using AI Skills", "PATCH carries the edited Assessment type (#393)");
    equal(assessmentSaved.payload.timeLimitSeconds, 2700, "PATCH converts minutes to whole seconds");
    equal(assessmentSaved.payload.dueDate, "2026-12-31", "PATCH carries the due date");
    equal(assessmentSaved.payload.questionIds.join(","), "12,11", "PATCH carries the reordered Questions");
    equal(assessmentSaved.payload.examineeIds.join(","), "20,21", "PATCH carries the explicit named Examinees");
    assert(
      !("functionIds" in assessmentSaved.payload),
      "no Function membership is persisted on the Assessment (#393)",
    );
    // The retired report-granularity field is tolerated on an older payload and
    // never parsed into the update (T-20261214-003).
    const olderPayload = parseDraftUpdate({
      ...assessmentSaved.payload,
      reportGranularity: { level: "field", scopes: ["Assessment"] },
    });
    assert(!("error" in olderPayload), "an older payload carrying report-granularity is tolerated");
    if (!("error" in olderPayload)) {
      assert(!("reportGranularity" in olderPayload), "the retired report-granularity value is ignored");
      equal(olderPayload.name, "Vendor audit (edited)", "the documented fields still parse beside the retired value");
    }
    const malformedPayload = parseDraftUpdate({ ...assessmentSaved.payload, timeLimitSeconds: "soon" });
    assert("error" in malformedPayload, "a malformed documented field is still refused");
    const badType = parseDraftUpdate({ ...assessmentSaved.payload, type: "Advanced" });
    assert("error" in badType, "an Assessment type outside the taxonomy is refused");
    const legacyFunctionMembership = parseDraftUpdate({ ...assessmentSaved.payload, functionIds: [3] });
    assert(
      !("error" in legacyFunctionMembership) && !("functionIds" in legacyFunctionMembership),
      "a retired Function membership on an older payload is tolerated and ignored",
    );
  }

  const timeLimitCases: Array<[string, string | null]> = [
    ["44", null],
    ["5", null],
    ["180", null],
    ["", "Add a time limit"],
    ["4", "The time limit must be between"],
    ["181", "The time limit must be between"],
    ["30.5", "whole number"],
    ["abc", "whole number"],
  ];
  for (const [minutes, expected] of timeLimitCases) {
    if (expected === null) {
      equal(assessmentTimeLimitError(minutes), null, `${minutes || "blank"} minutes is a valid time limit`);
    } else {
      assert(
        assessmentTimeLimitError(minutes)?.includes(expected) === true,
        `${JSON.stringify(minutes)} is refused with the time-limit message`,
      );
    }
  }
  equal(ASSESSMENT_TIME_LIMIT_MIN_MINUTES, 5, "the time-limit minimum is 5 minutes");
  equal(ASSESSMENT_TIME_LIMIT_MAX_MINUTES, 180, "the time-limit maximum is 180 minutes");
  equal(assessmentTimeLimitMinutesFromSeconds(2400), "40", "seconds convert to whole minutes");
  equal(assessmentTimeLimitSeconds("45"), 2700, "minutes convert to whole seconds");
  assert(Number.isNaN(assessmentTimeLimitSeconds("")), "a blank time limit is NaN for the PATCH contract");
  const invalidTimeLimit = assessmentDraftSavePayload({ ...editedAssessment, timeLimitMinutes: "4" });
  assert(!invalidTimeLimit.ok, "an invalid time limit blocks the PATCH payload");
  if (!invalidTimeLimit.ok) assert(invalidTimeLimit.error.includes("between 5 and 180"), "the limit refusal is shown");
  const invalidDueDate = assessmentDraftSavePayload({ ...editedAssessment, dueDate: "2026-13-40" });
  assert(!invalidDueDate.ok, "an invalid due date blocks the PATCH payload");

  console.log("Assessment draft: publish blocker, examinee count and preview gate");
  const options: AssessmentDraftQuestionOption[] = [
    { id: 11, key: "open-question", title: "Open question", type: "open_ended", ready: true, materialValid: true, materialReason: "" },
    { id: 12, key: "mc-question", title: "Multiple Choice Selection question", type: "multiple_choice", ready: true, materialValid: true, materialReason: "" },
  ];
  const validDraft: AssessmentDraft = {
    ...editedAssessment,
    questionIds: [11, 12],
    weights: { output: 45, prompt: 45, token_efficiency: 10 },
    timeLimitMinutes: "45",
  };
  equal(assessmentDraftWeightsValidation(validDraft.weights).ok, true, "the weight form validator accepts a 100 total");
  assert(
    assessmentDraftWeightsValidation({ output: 50, prompt: 50, token_efficiency: 10 }).error?.includes("total 100") === true,
    "the weight form validator refuses a non-100 total",
  );
  equal(assessmentDraftPublishBlocker(validDraft, options), null, "a ready, weighted, valid Assessment can publish");
  equal(
    assessmentDraftPublishBlocker({ ...validDraft, questionIds: [] }, options),
    "Add at least one Question before publishing.",
    "the publish blocker uses the shared no-Questions reason",
  );
  const notReadyOptions = options.map((option) => (option.id === 12 ? { ...option, ready: false } : option));
  equal(
    assessmentDraftPublishBlocker(validDraft, notReadyOptions),
    "1 Question is not ready: Multiple Choice Selection question.",
    "the publish blocker uses the shared readiness reason",
  );
  const badWeights = assessmentDraftPublishBlocker(
    { ...validDraft, weights: { output: 50, prompt: 50, token_efficiency: 10 } },
    options,
  );
  assert(badWeights?.includes("total 100") === true, "the publish blocker uses the shared weight rule");

  equal(
    assessmentDraftExamineeCount(
      { examineeIds: [20, 21, 21, 99] },
      [{ id: 20, functionId: 3 }, { id: 21, functionId: 4 }, { id: 22, functionId: 3 }],
    ),
    2,
    "the examinee count is the explicit named Examinees only, deduplicated and directory-checked (#393)",
  );

  const publishedGate = { ok: false, reason: "Published blocker", source: "published" as const };
  equal(
    assessmentDraftPreviewGate({ draft: validDraft, questionOptions: options, previewGate: publishedGate }),
    publishedGate,
    "a published Assessment uses the published preview gate as supplied",
  );
  const draftGate = (questionIds: number[], questionOptions: AssessmentDraftQuestionOption[]) =>
    assessmentDraftPreviewGate({
      draft: { ...validDraft, questionIds },
      questionOptions,
      previewGate: { ok: false, reason: "", source: "draft" },
    });
  equal(
    draftGate([], options),
    { ok: false, reason: PREVIEW_NO_QUESTIONS_REASON, source: "draft" },
    "an empty draft preview uses the shared no-Questions reason",
  );
  equal(
    draftGate([99], options),
    { ok: false, reason: PREVIEW_MISSING_QUESTION_REASON, source: "draft" },
    "a draft preview with a missing Question uses the shared missing-Question reason",
  );
  const invalidMaterialOptions = options.map((option) =>
    option.id === 11 ? { ...option, materialValid: false, materialReason: "The open question has no Materials." } : option,
  );
  equal(
    draftGate([11, 12], invalidMaterialOptions),
    { ok: false, reason: "The open question has no Materials.", source: "draft" },
    "a draft preview takes the first material-valid blocker reason",
  );
  equal(
    draftGate([11, 12], options),
    { ok: true, reason: "", source: "draft" },
    "a draft preview opens when every selected Question is material-valid",
  );

  console.log("Client safety: static import graph");
  const root = process.cwd();
  const roots = [
    "src/lib/question-configuration-contract.ts",
    "src/lib/assessment-preview-gate.ts",
    "src/lib/question-draft.ts",
    "src/lib/assessment-draft.ts",
    "src/lib/canonical.ts",
  ];
  const nodeBuiltins = new Set([
    "assert",
    "buffer",
    "child_process",
    "cluster",
    "crypto",
    "dgram",
    "dns",
    "events",
    "fs",
    "http",
    "https",
    "module",
    "net",
    "os",
    "path",
    "process",
    "querystring",
    "readline",
    "stream",
    "timers",
    "tls",
    "url",
    "util",
    "v8",
    "vm",
    "worker_threads",
    "zlib",
  ]);
  const forbiddenResolved = [
    "src/lib/env.ts",
    "src/lib/operator-console.ts",
    "src/lib/cost.ts",
    "src/lib/hash.ts",
    "src/lib/question-configuration.ts",
    "src/lib/assessment-preview.ts",
    "src/lib/assessment-attempts.ts",
    "src/lib/repository.ts",
  ];
  const forbiddenBare = new Set(["react", "react-dom", "next"]);
  const readImports = (file: string): string[] => {
    const source = fs.readFileSync(file, "utf8");
    const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const specifiers: string[] = [];
    parsed.forEachChild((node) => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        specifiers.push(node.moduleSpecifier.text);
      }
    });
    return specifiers;
  };
  const resolveImport = (from: string, specifier: string): string | null => {
    let base: string;
    if (specifier.startsWith("@/")) base = path.join(root, "src", specifier.slice(2));
    else if (specifier.startsWith(".")) base = path.resolve(path.dirname(from), specifier);
    else return null;
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    }
    return base;
  };
  const violations: string[] = [];
  const visited = new Set<string>();
  const queue = roots.map((entry) => path.join(root, entry));
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (visited.has(file)) continue;
    visited.add(file);
    if (!fs.existsSync(file)) {
      violations.push(`${path.relative(root, file)}: module not found`);
      continue;
    }
    for (const specifier of readImports(file)) {
      if (specifier.startsWith("node:") || nodeBuiltins.has(specifier)) {
        violations.push(`${path.relative(root, file)} imports Node built-in ${specifier}`);
        continue;
      }
      if (forbiddenBare.has(specifier)) {
        violations.push(`${path.relative(root, file)} imports ${specifier}`);
        continue;
      }
      const resolved = resolveImport(file, specifier);
      if (resolved === null) {
        violations.push(`${path.relative(root, file)} imports external package ${specifier}`);
        continue;
      }
      const relative = path.relative(root, resolved).split(path.sep).join("/");
      if (
        forbiddenResolved.includes(relative) ||
        relative.startsWith("src/lib/db/") ||
        relative.startsWith("src/app/")
      ) {
        violations.push(`${path.relative(root, file)} imports forbidden module ${relative}`);
        continue;
      }
      if (!fs.existsSync(resolved)) {
        violations.push(`${path.relative(root, file)} imports missing module ${specifier}`);
        continue;
      }
      queue.push(resolved);
    }
  }
  equal(violations, [], "the client-safe contract/gate and both draft modules pull no server-only module");
  assert(visited.size > roots.length, "the client-safety check traversed the imported module graph");
});
