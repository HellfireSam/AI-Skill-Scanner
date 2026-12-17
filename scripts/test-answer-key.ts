/**
 * The answer-key family (#400).
 *
 * Pins one definition for "an answer-key Question": a Question Type with no Agent
 * Under Test, deterministic scoring and no Materials (#421, ADR-0082). The suite
 * proves two things a future answer-key Question Type depends on:
 *
 * 1. every semantic helper follows the family predicate — applicable dimensions,
 *    default configuration, config sections, Validation, Materials channels,
 *    readiness, the Assessment makeup/composition/dimension rules and the report;
 * 2. no semantic module bypasses the family by comparing a Question Type against a
 *    concrete answer-key type literal. The static scan below allowlists only
 *    type-specific presentation, type enumeration and storage-shape branches, so a
 *    new semantic "is Multiple choice?" check (and therefore a later answer-key Type
 *    silently treated as weighted) fails here.
 *
 * Pure: no database, network, Python or browser.
 *
 * Run with: npm run test:answer-key
 */

import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_CAPABILITIES,
  DEFAULT_WEIGHTS,
  QUESTION_TYPE_LABELS,
  isAnswerKeyQuestionType,
  isWeightedQuestionType,
  type EvaluationResult,
  type QuestionRecord,
  type QuestionType,
} from "../src/lib/types";
import { applicableDimensions } from "../src/lib/scoring";
import {
  CONFIG_SECTION_GROUP_LABELS,
  configSectionsFor,
  replayLogEditTargets,
} from "../src/lib/question-config";
import {
  defaultQuestionConfiguration,
  normaliseFileCreation,
  normaliseGuardrailPolicy,
  normaliseMaterialItems,
  normaliseQuestionConfiguration,
  type ConfigurationContractContext,
} from "../src/lib/question-configuration-contract";
import { parseQuestionBody } from "../src/lib/question-input";
import { checkReadiness, materialGate, previewMaterialValid } from "../src/lib/readiness";
import { explainScore } from "../src/lib/score-explanation";
import { computeAttemptResult } from "../src/lib/assessment-attempt-result";
import { buildPreviewReportInput, draftPreviewSnapshot } from "../src/lib/assessment-preview";
import {
  BUILDER_QUESTION_TYPE_OPTIONS,
  BUILDER_WEIGHTING_LEDE,
  builderFrozenWeightsText,
  builderScoringSummaryText,
  builderWeightingAppliesText,
} from "../src/lib/assessment-builder-copy";
import { QUESTION_LOG_TYPE_FACETS, questionTypeFilterLabel } from "../src/lib/question-log";
import { computeEmployeeAssessmentReport } from "../src/lib/employee-assessment-report";
import type {
  AssessmentAttemptSessionFact,
  AssessmentQuestionSummary,
  AssessmentRecord,
  AssessmentVersionSnapshot,
} from "../src/lib/types";
import { assert, equal, suite } from "../tests/harness/index";

const QUESTION_TYPES = Object.keys(QUESTION_TYPE_LABELS) as QuestionType[];

const OUTPUT_100 = { output: 100, prompt: 0, token_efficiency: 0 };

function recordFor(type: QuestionType): QuestionRecord {
  const answerKey = isAnswerKeyQuestionType(type);
  const base: QuestionRecord = {
    id: 1,
    key: `${type}-question`,
    functionId: null,
    functionSlug: null,
    functionName: null,
    title: `${type} question`,
    type,
    statement: "A statement long enough to parse.",
    materials: [],
    materialAssets: [],
    desiredAnswer: "",
    timeLimitSeconds: 600,
    nRuns: 1,
    dimensionWeights: answerKey ? { ...OUTPUT_100 } : { ...DEFAULT_WEIGHTS[type] },
    capabilities: { ...DEFAULT_CAPABILITIES },
    maxAttempts: 1,
    attemptAggregation: "highest",
    configHash: "hash",
    archived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    fields: [],
    options: answerKey
      ? [
          { id: 1, label: "A", text: "First", isCorrect: true, sortOrder: 0 },
          { id: 2, label: "B", text: "Second", isCorrect: false, sortOrder: 1 },
        ]
      : [],
    configuration: null,
    configurationVersion: null,
    material: null,
    allowCopy: { problemStatement: true, expectedOutput: true, materials: true },
  };
  return base;
}

function resultFor(type: QuestionType): EvaluationResult {
  return {
    questionKey: `${type}-question`,
    questionTitle: "Question",
    type,
    prompt: null,
    agentOutput: null,
    model: null,
    tokens: null,
    agentDurationMs: null,
    judgeDurationMs: null,
    timeSpentMs: 0,
    timeLimitSeconds: 0,
    dimensions: [
      {
        dimension: "output",
        label: "Deliverable",
        score: 100,
        weight: 100,
        applicable: true,
        basis: "basis",
      },
    ],
    weightedTotal: 100,
    fieldResults: [],
    promptFieldResults: [],
    mc: null,
    warnings: [],
    preview: false,
    evaluatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function questionSummary(id: number, type: QuestionType): AssessmentQuestionSummary {
  return {
    questionId: id,
    key: `${type}-${id}`,
    title: `Question ${id}`,
    type,
    sortOrder: id - 1,
    functionSlug: "business",
    functionName: "Business",
  };
}

function scoredFact(questionId: number, total: number, dimensions: Partial<Record<string, number>> = {}): AssessmentAttemptSessionFact {
  return {
    sessionId: questionId,
    questionId,
    status: "finished",
    startedAt: "2026-01-01T00:00:00.000Z",
    endedAt: "2026-01-01T00:05:00.000Z",
    judgeStatus: "completed",
    judgeError: null,
    outcome: {
      id: questionId,
      status: "scored",
      weightedTotal: total,
      outputScore: dimensions.output ?? total,
      promptScore: dimensions.prompt ?? null,
      tokenScore: dimensions.token_efficiency ?? null,
      resultJson: null,
      scoredAt: "2026-01-01T00:05:00.000Z",
      error: null,
    },
  };
}

/**
 * The one static-scan allowlist: files that may compare a Question Type against
 * a concrete answer-key type literal, and why. Every entry is type-specific
 * presentation, type enumeration, storage shape, type-specific answer-key
 * validity shape or the answer-key definition itself — never a semantic
 * answer-key/weighted decision.
 */
const CONCRETE_TYPE_ALLOWLIST: ReadonlyArray<{ file: string; max: number; reason: string }> = [
  { file: "src/lib/types.ts", max: 1, reason: "the one answer-key family definition" },
  { file: "src/lib/question-config-file.ts", max: 2, reason: "the accepted-exports type enumeration" },
  { file: "src/lib/question-input.ts", max: 4, reason: "type enumeration, the Multiple choice options payload and the Ordering items payload" },
  { file: "src/lib/question-log.ts", max: 0, reason: "facets are an array literal, not a comparison" },
  { file: "src/lib/question-draft.ts", max: 5, reason: "per-type default weights, the Multiple choice options payload and the Ordering items round-trip" },
  { file: "src/lib/question-config.ts", max: 6, reason: "per-type sections, initial section and lede presentation" },
  { file: "src/lib/chat-view-model.ts", max: 2, reason: "answer-key subline presentation" },
  { file: "src/lib/score-explanation.ts", max: 4, reason: "answer-key full-marks wording per answer-key Type" },
  { file: "src/lib/assessment-attempt-result.ts", max: 5, reason: "per-Type composition counts, dimension-key values and per-Type dimension rows (the family decides makeup and weighted split)" },
  { file: "src/lib/employee-assessment-report.ts", max: 2, reason: "dimension-key mapping for peer averages, not a Question Type decision" },
  { file: "src/lib/engine/attempts.ts", max: 2, reason: "the stored answer-key snapshot and answer-channel shape (set vs ordered)" },
  { file: "src/lib/seed.ts", max: 2, reason: "the seed's answer-pattern selection (Multiple choice selection vs Ordering ordered arrangement)" },
  { file: "src/lib/repository.ts", max: 3, reason: "storage shape: Ordering snapshot ids are ranked by item text and option rows are inserted in a key-independent order so ids never encode the answer key" },
  { file: "src/lib/answer-key-readiness.ts", max: 1, reason: "type-specific answer-key validity shape (Multiple choice options vs Ordering items), called only inside the answer-key family branch" },
  { file: "src/app/api/admin/assessments/[id]/questions/route.ts", max: 2, reason: "Multiple choice and Ordering default shells" },
  { file: "src/components/session-runner/SingleTurnSurface.tsx", max: 4, reason: "Multiple choice and Ordering answer UI and subline presentation" },
  { file: "src/components/session-runner/types.ts", max: 1, reason: "the Ordering take-payload scramble" },
  { file: "src/components/ui.tsx", max: 1, reason: "the TypeMark multi-select presentation" },
];

const ANSWER_KEY_COMPARISON = /(?:===|!==)\s*"(?:multiple_choice|ordering)"|"(?:multiple_choice|ordering)"\s*(?:===|!==)/;

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

suite("answer-key", async () => {
  const types = QUESTION_TYPES;
  assert(
    types.some((type) => isAnswerKeyQuestionType(type)),
    "the family has at least one member (Multiple choice today)",
  );
  assert(
    types.some((type) => !isAnswerKeyQuestionType(type)),
    "the weighted side has at least one member",
  );

  console.log("the family is one definition with a derived weighted negation");
  for (const type of types) {
    equal(
      isWeightedQuestionType(type),
      !isAnswerKeyQuestionType(type),
      `${type}: weighted is the negation of answer-key`,
    );
  }

  console.log("every semantic helper follows the family");
  for (const type of types) {
    const answerKey = isAnswerKeyQuestionType(type);
    const dimensions = applicableDimensions(type);
    equal(
      dimensions.length === 1 && dimensions[0] === "output",
      answerKey,
      `${type}: only an answer-key type scores output alone`,
    );
    equal(
      defaultQuestionConfiguration({ type, defaultModel: "test-model" }) === null,
      answerKey,
      `${type}: only an answer-key type has no configuration document`,
    );

    const sectionIds = configSectionsFor(type).map((section) => section.id);
    const agentSections = ["guardrails", "rubric-fields", "agent-configuration", "limits"];
    equal(
      agentSections.every((id) => sectionIds.includes(id as never)),
      !answerKey,
      `${type}: guardrails, rubric, agent and limits belong to weighted types only`,
    );
    assert(
      CONFIG_SECTION_GROUP_LABELS.question.length > 0,
      "the section group vocabulary is available",
    );
    equal(
      replayLogEditTargets(type).length === 0,
      answerKey,
      `${type}: an answer-key Question has no Validation replay log`,
    );

    const materials = normaliseMaterialItems(
      [
        {
          id: "m1",
          kind: "text",
          title: "Brief",
          text: "Body",
          disclosure: { shownToExaminee: true, inAgentContext: true, downloadable: false, forwardable: false },
        },
      ],
      type,
    );
    equal(
      materials.length === 0,
      answerKey,
      `${type}: only a weighted type carries Materials`,
    );
    if (!answerKey) {
      equal(
        materials[0]?.disclosure.inAgentContext,
        true,
        `${type}: a weighted type keeps the authored agent channel`,
      );
    }

    const context: ConfigurationContractContext = { type, approvedModels: ["test-model"] };
    const defaults = defaultQuestionConfiguration({ type, defaultModel: "test-model" });
    if (answerKey) {
      const parsed = normaliseQuestionConfiguration({ anything: true }, context);
      equal(parsed.ok, true, `${type}: an answer-key configuration normalises`);
      if (parsed.ok) equal(parsed.value, null, `${type}: an answer-key configuration is always null`);
    } else {
      const parsed = normaliseQuestionConfiguration(defaults, context);
      equal(parsed.ok, true, `${type}: a default weighted configuration normalises`);
      if (parsed.ok) assert(parsed.value !== null, `${type}: a weighted configuration keeps its document`);
    }

    const guardrailEnabled = {
      promptInjection: { enabled: true, threshold: 0.7 },
      taskRelevance: { enabled: false, action: "block", threshold: 0.7, taskScope: null },
    };
    let guardrailRefused = false;
    try {
      normaliseGuardrailPolicy(guardrailEnabled, type);
    } catch {
      guardrailRefused = true;
    }
    equal(guardrailRefused, answerKey, `${type}: only an answer-key type refuses guardrail authoring`);

    const fileCreation = normaliseFileCreation({ enabled: true, formats: ["md"] }, type);
    equal(
      fileCreation.enabled,
      !answerKey,
      `${type}: only a weighted type can enable Files in the deliverable`,
    );

    const record = recordFor(type);
    const gate = materialGate(record);
    equal(gate.ok, false, `${type}: no Question passes the material gate without a configuration`);
    equal(gate.material, null, `${type}: the gate exposes no material here`);
    if (answerKey) {
      assert(
        gate.reason.includes("deterministically"),
        `${type}: an answer-key Question has no material gate because it is deterministic`,
      );
      equal(
        checkReadiness(record, null).status,
        "ready",
        `${type}: an answer-key Question can be Ready without Validation`,
      );
      equal(
        previewMaterialValid(record).ok,
        true,
        `${type}: an answer-key Question's preview validity is its structural answer-key readiness`,
      );
    } else {
      assert(
        gate.reason.includes("No Question configuration found"),
        `${type}: a weighted Question's material gate names the missing configuration`,
      );
      equal(
        checkReadiness(record, null).status,
        "not_ready",
        `${type}: a weighted Question cannot be Ready without configuration`,
      );
      equal(
        previewMaterialValid(record).ok,
        false,
        `${type}: a weighted Question's preview validity is its material validity`,
      );
    }

    const body = {
      type,
      title: "Answer key question",
      statement: "A statement long enough to parse.",
      ...(type === "multiple_choice"
        ? {
            options: [
              { label: "A", text: "First", isCorrect: true },
              { label: "B", text: "Second", isCorrect: false },
            ],
          }
        : {}),
      fields: [
        {
          key: "deliverable_field",
          label: "Deliverable field",
          description: "Count it.",
          kind: "boolean",
          target: 1,
          weight: 1,
          dimension: "output",
        },
      ],
    };
    const parsed = parseQuestionBody(body);
    assert(parsed.ok, `${type}: the shared parser accepts a minimal question body`);
    if (parsed.ok) {
      equal(parsed.value.fields.length === 0, answerKey, `${type}: only a weighted type keeps rubric fields`);
    }

    const judged = explainScore(resultFor(type)).fullMarks.includes("judged field");
    equal(judged, !answerKey, `${type}: only a weighted type explains judged fields`);
  }

  console.log("the Assessment makeup, composition and dimension rules follow the family");
  for (const type of types) {
    const answerKey = isAnswerKeyQuestionType(type);
    const only = computeAttemptResult(
      [questionSummary(1, type)],
      [scoredFact(1, 100, { output: 100 })],
      { output: 45, prompt: 45, token_efficiency: 10 },
    );
    equal(only.makeup, answerKey ? "answer-key" : "weighted", `${type}: the makeup follows the answer-key family`);
    equal(
      only.dimensions.length === 0,
      answerKey,
      `${type}: only a mixed or weighted Attempt has dimension rows`,
    );
    // Ordering is counted separately from Multiple choice in the cohort dimension
    // scores (#403), and each answer-key Type has its own dimension key.
    equal(
      only.dimensionScores.multipleChoice !== null,
      type === "multiple_choice",
      `${type}: the Multiple choice dimension score belongs to Multiple choice only`,
    );
    equal(
      only.dimensionScores.ordering !== null,
      type === "ordering",
      `${type}: the Ordering dimension score belongs to Ordering only`,
    );
    equal(
      only.dimensionScores.output !== null,
      !answerKey,
      `${type}: only a weighted type has a Deliverable dimension score`,
    );

    const partner: QuestionType = answerKey ? "open_ended" : "multiple_choice";
    const mixed = computeAttemptResult(
      [questionSummary(1, type), questionSummary(2, partner)],
      [scoredFact(1, 100, { output: 100 }), scoredFact(2, 80, { output: 80, prompt: 80, token_efficiency: 80 })],
      { output: 45, prompt: 45, token_efficiency: 10 },
    );
    equal(mixed.makeup, "mixed", `${type}: an Attempt with a weighted Question is mixed`);
    const mixedRows = mixed.dimensions.map((dimension) => dimension.key);
    assert(
      mixedRows.includes("output"),
      `${type}: a mixed Attempt shows the weighted dimension rows`,
    );
    const answerKeyRow = type === "ordering" ? "ordering" : "multiple_choice";
    assert(
      mixedRows.includes(answerKeyRow),
      `${type}: a mixed Attempt shows its answer-key row`,
    );
    if (type === "ordering") {
      assert(!mixedRows.includes("multiple_choice"), "Ordering does not borrow the Multiple choice row");
    }
    if (type === "multiple_choice") {
      assert(!mixedRows.includes("ordering"), "Multiple choice does not borrow the Ordering row");
    }
  }

  console.log("the report derives its answer-key semantics from the family");
  for (const type of types) {
    const answerKey = isAnswerKeyQuestionType(type);
    const question = questionSummary(1, type);
    const snapshot: AssessmentVersionSnapshot = {
      name: "Family report",
      description: "Answer-key family report pin.",
      type: "Foundational AI Skills",
      weights: answerKey ? null : { output: 45, prompt: 45, token_efficiency: 10 },
      attemptPolicy: { maxAttempts: 1, unlimitedAttempts: false, attemptAggregation: "highest" },
      timeLimitSeconds: 1800,
      dueDate: null,
      resultRule: "equal-question@1",
      questions: [question],
      examinees: [],
      publishedAt: "2026-01-01T00:00:00.000Z",
    };
    const built = buildPreviewReportInput({
      organizationId: 1,
      assessmentId: 1,
      version: null,
      snapshot,
      sessions: [
        {
          id: 10,
          questionId: 1,
          status: "finished",
          startedAt: "2026-01-01T00:00:00.000Z",
          endedAt: "2026-01-01T00:05:00.000Z",
          judgeStatus: "completed",
          judgeError: null,
          resultJson: JSON.stringify(resultFor(type)),
        },
      ],
      now: "2026-01-01T00:10:00.000Z",
    });
    const report = computeEmployeeAssessmentReport(built.input);
    equal(
      report.labelAvailable,
      true,
      `${type}: every completed Attempt offers its learner label`,
    );
    equal(
      report.learnerLabel?.name,
      "Fluent",
      `${type}: the completed report maps the 100 score to its learner label`,
    );
    equal(
      report.dimensions.length === 0,
      answerKey,
      `${type}: an answer-key-only report shows no dimension rows`,
    );
    if (answerKey) {
      equal(
        report.courses.map((course) => course.slug).join(","),
        "prompting-foundations,structuring-ai-output,defining-your-audience",
        `${type}: the answer-key-only report lists the three Foundational AI Skills courses`,
      );
      equal(
        report.notes.feedbackEmpty,
        null,
        `${type}: the answer-key-only report carries no empty-feedback no-info note`,
      );
    } else {
      assert(
        report.notes.feedbackEmpty !== null && report.notes.feedbackEmpty.includes("no scored field outcomes"),
        `${type}: the weighted report keeps its honest empty-feedback note`,
      );
    }
  }

  console.log("the Assessment builder names Multiple choice and Ordering as answer-key, non-weighted (#404)");
  {
    const weights = { output: 45, prompt: 45, token_efficiency: 10 };
    equal(
      BUILDER_QUESTION_TYPE_OPTIONS.map((option) => option.value).join(","),
      "open_ended,multiple_choice,conversation,ordering",
      "the type picker offers all four Question Types",
    );
    equal(
      BUILDER_QUESTION_TYPE_OPTIONS.find((option) => option.value === "ordering")?.label,
      "Ordering",
      "the type picker labels Ordering",
    );
    assert(
      BUILDER_WEIGHTING_LEDE.includes("Multiple choice and Ordering Questions are scored by their answer keys and take no weight"),
      "the weighting lede says both answer-key Types take no weight",
    );
    assert(
      builderWeightingAppliesText(2).includes(
        "Multiple choice and Ordering Questions are scored by their answer keys and take no weight",
      ),
      "the weighting explainer says both answer-key Types take no weight",
    );
    equal(
      builderWeightingAppliesText(1),
      "Applies to 1 weighted Question. Multiple choice and Ordering Questions are scored by their answer keys and take no weight.",
      "the weighting explainer keeps its singular wording",
    );
    equal(
      builderScoringSummaryText(0, weights),
      "No weighted Questions — answer-key-only",
      "an answer-key-only Assessment summary uses answer-key-only wording",
    );
    equal(
      builderScoringSummaryText(2, weights),
      "Deliverable 45% · Prompting 45% · Token Efficiency 10%",
      "a weighted Assessment summary keeps the three weights",
    );
    equal(
      builderFrozenWeightsText(0),
      "none: answer-key-only, scored by the answer keys",
      "the publish freeze list uses answer-key-only wording",
    );
    equal(
      builderFrozenWeightsText(2),
      "Deliverable / Prompting / Token Efficiency",
      "the publish freeze list keeps the weighted wording",
    );
    for (const copy of [
      BUILDER_WEIGHTING_LEDE,
      builderWeightingAppliesText(0),
      builderScoringSummaryText(0, weights),
      builderFrozenWeightsText(0),
    ]) {
      assert(!copy.includes("Multiple choice only"), "the builder copy never says Multiple choice only");
      assert(!copy.includes("Multiple choice-only"), "the builder copy never says Multiple choice-only");
    }
    assert(QUESTION_LOG_TYPE_FACETS.includes("ordering"), "the admin Question list facets include Ordering");
    equal(questionTypeFilterLabel("ordering"), "Ordering", "the admin Type facet and labels read Ordering");
  }

  console.log("a Draft preview's published snapshot follows the family");
  {
    const answerKeyOnly: AssessmentRecord = {
      id: 1,
      organizationId: 1,
      name: "Answer-key only",
      description: "",
      status: "draft",
      type: "Foundational AI Skills",
      weights: { output: 45, prompt: 45, token_efficiency: 10 },
      attemptPolicy: { maxAttempts: 1, unlimitedAttempts: false, attemptAggregation: "highest" },
      timeLimitSeconds: 1800,
      dueDate: null,
      questions: [questionSummary(1, "multiple_choice")],
      examineeIds: [],
      publishedVersion: null,
      publishedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    equal(
      draftPreviewSnapshot(answerKeyOnly).weights,
      null,
      "an answer-key-only Draft previews with no frozen weights",
    );
    const mixed: AssessmentRecord = {
      ...answerKeyOnly,
      questions: [questionSummary(1, "multiple_choice"), questionSummary(2, "open_ended")],
    };
    assert(
      draftPreviewSnapshot(mixed).weights !== null,
      "a Draft with a weighted Question previews with its frozen weights",
    );
  }

  console.log("no semantic module bypasses the family with a concrete answer-key type");
  {
    const root = path.join(process.cwd(), "src");
    const files = sourceFiles(root);
    const violations: string[] = [];
    const seen = new Map<string, number>();
    for (const file of files) {
      const relative = path.relative(process.cwd(), file).split(path.sep).join("/");
      const lines = fs.readFileSync(file, "utf8").split("\n");
      // `turn.kind === "multiple_choice"` is the seed's local fixture answer shape,
      // not a Question Type comparison; it shares the literal but is not counted.
      const hits = lines.filter(
        (line) => ANSWER_KEY_COMPARISON.test(line) && !/\bturn\.kind\s*===/.test(line),
      ).length;
      if (hits === 0) continue;
      seen.set(relative, hits);
      const allowed = CONCRETE_TYPE_ALLOWLIST.find((entry) => entry.file === relative);
      if (!allowed) {
        violations.push(`${relative}: ${hits} concrete answer-key type comparison(s); use the family helpers`);
        continue;
      }
      if (hits > allowed.max) {
        violations.push(
          `${relative}: ${hits} concrete answer-key type comparison(s), allowlist permits ${allowed.max} (${allowed.reason})`,
        );
      }
    }
    equal(violations, [], "every answer-key type comparison is allowlisted type-specific presentation/storage");
    // An allowlist entry with no matching source is stale (the file moved or the
    // check disappeared), so the allowlist cannot silently grow stale.
    for (const entry of CONCRETE_TYPE_ALLOWLIST) {
      if (entry.max === 0) continue;
      assert(seen.has(entry.file), `the allowlist entry for ${entry.file} still has a matching comparison`);
    }
    assert(
      (seen.get("src/lib/types.ts") ?? 0) === 1,
      "the answer-key family definition is the one comparison in types.ts",
    );
  }
});
