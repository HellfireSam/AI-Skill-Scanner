/**
 * Frozen Multiple Choice Selection parity cases.
 *
 * The G2 oracle freezes the Open-Ended end-to-end scoring path. Multiple Choice
 * is synchronous and deterministic, so its parity is frozen separately here: the
 * answer-key edge cases (single/multi select, negative marking, empty selection,
 * time-limit endpoints) are captured from the legacy scoring path before the
 * engine depends on it, and the Session Engine must reproduce them byte-for-byte.
 *
 * Rules: no database, network, provider key or Python; deterministic output.
 */

import { scoreMultipleChoice } from "./legacy-scoring";
import { defaultWeights } from "../../src/lib/question-config";
import type { DimensionWeights, McOption, QuestionRecord } from "../../src/lib/types";

export interface MultipleChoiceCaseOption {
  label: string;
  text: string;
  isCorrect: boolean;
}

export interface MultipleChoiceParityCase {
  id: string;
  covers: string;
  question: {
    title: string;
    statement: string;
    timeLimitSeconds: number;
    dimensionWeights: DimensionWeights;
    options: MultipleChoiceCaseOption[];
  };
  selectedOptionLabels: string[];
  timeSpentMs: number;
  expected: {
    dimensions: {
      dimension: string;
      label: string;
      score: number | null;
      weight: number;
      applicable: boolean;
      basis: string;
    }[];
    weightedTotal: number | null;
    correct: boolean;
    correctOptionLabels: string[];
    selectedOptionLabels: string[];
  };
}

export interface MultipleChoiceCaseFile {
  version: number;
  description: string;
  cases: MultipleChoiceParityCase[];
}

const SINGLE_OPTIONS: MultipleChoiceCaseOption[] = [
  { label: "A", text: "First option", isCorrect: false },
  { label: "B", text: "Second option", isCorrect: true },
  { label: "C", text: "Third option", isCorrect: false },
  { label: "D", text: "Fourth option", isCorrect: false },
];

const MULTI_OPTIONS: MultipleChoiceCaseOption[] = [
  { label: "A", text: "Correct one", isCorrect: true },
  { label: "B", text: "Correct two", isCorrect: true },
  { label: "C", text: "Wrong one", isCorrect: false },
  { label: "D", text: "Wrong two", isCorrect: false },
];

function asOptions(options: MultipleChoiceCaseOption[]): McOption[] {
  return options.map((option, index) => ({ id: index + 1, sortOrder: index, ...option }));
}

function buildQuestion(
  options: MultipleChoiceCaseOption[],
  timeLimitSeconds: number,
): QuestionRecord {
  return {
    id: 1,
    key: "parity-multiple-choice",
    functionId: 1,
    functionSlug: "it",
    functionName: "IT",
    title: "Multiple Choice parity case",
    type: "multiple_choice",
    statement: "Choose the correct answer.",
    materials: [],
    materialAssets: [],
    desiredAnswer: "",
    timeLimitSeconds,
    nRuns: 1,
    dimensionWeights: defaultWeights("multiple_choice"),
    capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: false },
    maxAttempts: 1,
    attemptAggregation: "highest",
    configHash: "parity-multiple-choice",
    archived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    fields: [],
    options: asOptions(options),
    configuration: null,
    configurationVersion: null,
    allowCopy: { problemStatement: true, expectedOutput: true, materials: true },
    material: null,
  };
}

function caseFrom(
  id: string,
  covers: string,
  options: MultipleChoiceCaseOption[],
  selectedOptionLabels: string[],
  timeSpentMs: number,
  timeLimitSeconds: number,
): MultipleChoiceParityCase {
  const question = buildQuestion(options, timeLimitSeconds);
  const selectedOptionIds = question.options
    .filter((option) => selectedOptionLabels.includes(option.label))
    .map((option) => option.id);
  const result = scoreMultipleChoice(question, selectedOptionIds, timeSpentMs);
  return {
    id,
    covers,
    question: {
      title: question.title,
      statement: question.statement,
      timeLimitSeconds,
      dimensionWeights: question.dimensionWeights,
      options,
    },
    selectedOptionLabels,
    timeSpentMs,
    expected: {
      dimensions: result.dimensions.map((dimension) => ({
        dimension: dimension.dimension,
        label: dimension.label,
        score: dimension.score,
        weight: dimension.weight,
        applicable: dimension.applicable,
        basis: dimension.basis,
      })),
      weightedTotal: result.weightedTotal,
      correct: result.mc?.correct ?? false,
      correctOptionLabels: options.filter((option) => option.isCorrect).map((option) => option.label),
      selectedOptionLabels: question.options
        .filter((option) => selectedOptionIds.includes(option.id))
        .map((option) => option.label),
    },
  };
}

export function buildMultipleChoiceCases(): MultipleChoiceCaseFile {
  return {
    version: 1,
    description:
      "Frozen Multiple Choice Selection scoring cases captured from the legacy scoreMultipleChoice path, replayed by the Session Engine in test:engine.",
    cases: [
      caseFrom("single-correct", "single-select correct answer", SINGLE_OPTIONS, ["B"], 54_000, 180),
      caseFrom("single-wrong", "single-select wrong answer", SINGLE_OPTIONS, ["C"], 96_000, 180),
      caseFrom("single-extra", "single-select with an extra selection scores 0", SINGLE_OPTIONS, ["B", "C"], 40_000, 180),
      caseFrom("multi-all", "multi-select all correct", MULTI_OPTIONS, ["A", "B"], 30_000, 120),
      caseFrom("multi-partial", "multi-select partial credit", MULTI_OPTIONS, ["A"], 60_000, 120),
      caseFrom("multi-negative", "multi-select negative marking cancels a correct pick", MULTI_OPTIONS, ["A", "C"], 90_000, 120),
      caseFrom("multi-everything", "selecting every option is penalised to zero", MULTI_OPTIONS, ["A", "B", "C", "D"], 45_000, 120),
      caseFrom("empty-selection", "an empty selection (timer auto-submit) scores zero", MULTI_OPTIONS, [], 120_000, 120),
      caseFrom("time-half", "half the time limit earns full Time Spent marks", SINGLE_OPTIONS, ["B"], 90_000, 180),
      caseFrom("time-limit", "using the whole time limit scores zero Time Spent", SINGLE_OPTIONS, ["B"], 180_000, 180),
    ],
  };
}

export function serializeMultipleChoiceCases(file: MultipleChoiceCaseFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}
