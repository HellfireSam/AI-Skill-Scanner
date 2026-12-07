/**
 * Builder for the G2 parity oracle.
 *
 * The oracle is a deterministic, byte-stable snapshot of what the legacy scoring
 * path produces over the committed fixture bundle, plus the frozen output of the
 * legacy Repeat Count aggregation policy. It is captured before any scoring code
 * moves so the Session Engine can be held to it after the legacy path is deleted.
 *
 * Rules for this file:
 * - no database, no network, no provider key, no Python;
 * - the only inputs are the committed fixtures, the committed seed question
 *   definitions, the developer-owned pipeline manifests and the committed
 *   Repeat Count case inputs;
 * - it must stay byte-for-byte reproducible: no timestamps, no absolute paths,
 *   no environment-derived values.
 */

import fs from "node:fs";
import { allFieldsFullMarks, scoreOpenEnded } from "./legacy-scoring";
import { loadFixtures } from "../../src/lib/fixtures";
import { defaultWeights } from "../../src/lib/question-config";
import { loadDeveloperMaterial } from "../../src/lib/developer-material";
import { fieldResultsFor } from "../../src/lib/scoring";
import { SEED_FUNCTIONS, SEED_QUESTIONS, type SeedQuestion } from "../../src/lib/seed-content";
import type {
  DimensionScore,
  FieldJudgement,
  FieldResult,
  AttemptRunResult,
  ProficiencyBand,
  QuestionRecord,
  QuestionType,
  RubricField,
  TokenUsage,
} from "../../src/lib/types";
import { aggregateRuns, type LegacyRun } from "./legacy-runs";
import { CASES_RELATIVE_PATH, repoPath } from "./paths";

const EXPECTED_ATTEMPT_FIXTURES = 17;
const EXPECTED_VALIDATION_FIXTURES = 4;
const EXPECTED_SCORING_EDGE_CASES = 2;

export interface RepeatCountCase {
  id: string;
  covers: string;
  runs: LegacyRun[];
}

export interface RepeatCountCaseFile {
  version: number;
  description: string;
  cases: RepeatCountCase[];
}

export interface AttemptOracle {
  questionKey: string;
  type: QuestionType;
  variantId: string;
  label: string;
  timeSpentMs: number;
  model: string | null;
  tokens: TokenUsage | null;
  agentDurationMs: number | null;
  warnings: string[];
  dimensions: DimensionScore[];
  weightedTotal: number | null;
  band: ProficiencyBand | null;
  fieldResults: FieldResult[];
  promptFieldResults: FieldResult[];
}

export interface ValidationCaseOracle {
  testCaseId: string;
  label: string;
  passed: boolean;
  warnings: string[];
  fields: FieldResult[];
  promptFields: FieldResult[];
  tokens: TokenUsage | null;
  error: string | null;
}

export interface ValidationOracle {
  questionKey: string;
  passed: boolean;
  cases: ValidationCaseOracle[];
}

export interface ScoringEdgeOracle {
  id: string;
  description: string;
  warnings: string[];
  dimensions: DimensionScore[];
  weightedTotal: number | null;
  band: ProficiencyBand | null;
  fieldResults: FieldResult[];
  promptFieldResults: FieldResult[];
}

export interface ParityOracle {
  version: number;
  description: string;
  sources: {
    fixtures: string;
    repeatCountCases: string;
    legacyScoring: string[];
  };
  coverage: {
    attemptFixtures: number;
    validationFixtures: number;
    scoringEdgeCases: number;
    repeatCountCases: number;
  };
  attempts: AttemptOracle[];
  validations: ValidationOracle[];
  scoringEdges: ScoringEdgeOracle[];
  repeatCount: {
    source: string;
    cases: { id: string; covers: string; expected: LegacyRun }[];
  };
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function readJson<T>(relativePath: string): T {
  const full = repoPath(relativePath);
  if (!fs.existsSync(full)) throw new Error(`Missing committed input: ${relativePath}`);
  return JSON.parse(fs.readFileSync(full, "utf8")) as T;
}

export function readRepeatCountCases(): RepeatCountCaseFile {
  const file = readJson<RepeatCountCaseFile>(CASES_RELATIVE_PATH);
  if (!Array.isArray(file.cases) || file.cases.length === 0) {
    throw new Error(`${CASES_RELATIVE_PATH} must contain repeat count cases.`);
  }
  const ids = new Set<string>();
  for (const item of file.cases) {
    if (ids.has(item.id)) throw new Error(`Duplicate repeat count case id "${item.id}".`);
    ids.add(item.id);
    if (!Array.isArray(item.runs) || item.runs.length === 0) {
      throw new Error(`Repeat count case "${item.id}" has no runs.`);
    }
  }
  return file;
}

function seedQuestion(questionKey: string): SeedQuestion {
  const seed = SEED_QUESTIONS.find((question) => question.key === questionKey);
  if (!seed) throw new Error(`No seed question definition for key "${questionKey}".`);
  return seed;
}

/** Rebuild the seeded question record in memory; scoring must not need a database. */
export function seedQuestionRecord(seed: SeedQuestion): QuestionRecord {
  const functionIndex = SEED_FUNCTIONS.findIndex((fn) => fn.slug === seed.functionSlug);
  if (functionIndex < 0) throw new Error(`Unknown seed function "${seed.functionSlug}".`);
  const fields: RubricField[] = seed.fields.map((field, index) => ({ ...field, sortOrder: index }));
  return {
    id: SEED_QUESTIONS.indexOf(seed) + 1,
    key: seed.key,
    functionId: functionIndex + 1,
    functionSlug: seed.functionSlug,
    functionName: SEED_FUNCTIONS[functionIndex].name,
    title: seed.title,
    type: seed.type,
    statement: seed.statement,
    materials: [],
    materialAssets: [],
    desiredAnswer: seed.desiredAnswer,
    timeLimitSeconds: seed.timeLimitSeconds,
    capabilities: seed.capabilities ?? { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: false },
    maxAttempts: 1,
    attemptAggregation: "highest",
    nRuns: seed.nRuns ?? 1,
    dimensionWeights: seed.dimensionWeights ?? defaultWeights(seed.type),
    configHash: "",
    archived: false,
    createdAt: "",
    updatedAt: "",
    fields,
    options: [],
    configuration: null,
    configurationVersion: null,
    material: null,
  };
}

function loadFixtureBundle() {
  const fixtures = loadFixtures();
  if (!fixtures) throw new Error("Missing data/fixtures/fixtures.json — the parity oracle needs the committed fixture bundle.");
  return fixtures;
}

function materialFor(questionKey: string) {
  const { material, error } = loadDeveloperMaterial(questionKey);
  if (!material) throw new Error(`Developer material unavailable for "${questionKey}": ${error ?? "not found"}.`);
  return material;
}

export function buildAttemptOracle(): AttemptOracle[] {
  const fixtures = loadFixtureBundle();
  const ordered = [...fixtures.attempts].sort((a, b) =>
    a.questionKey === b.questionKey
      ? compareText(a.variantId, b.variantId)
      : compareText(a.questionKey, b.questionKey),
  );

  return ordered.map((fixture) => {
    const seed = seedQuestion(fixture.questionKey);
    const material = materialFor(seed.key);
    if (!material.manifest.testCases.some((testCase) => testCase.id === fixture.testCaseId)) {
      throw new Error(
        `Attempt fixture ${seed.key}/${fixture.variantId} references unknown test case "${fixture.testCaseId}".`,
      );
    }
    const question = seedQuestionRecord(seed);
    const result = scoreOpenEnded({
      question,
      material,
      prompt: fixture.prompt,
      response: fixture.response,
      timeSpentMs: fixture.baseTimeSpentMs,
    });
    return {
      questionKey: fixture.questionKey,
      type: result.type,
      variantId: fixture.variantId,
      label: fixture.label,
      timeSpentMs: result.timeSpentMs,
      model: result.model,
      tokens: result.tokens,
      agentDurationMs: result.agentDurationMs,
      warnings: result.warnings,
      dimensions: result.dimensions,
      weightedTotal: result.weightedTotal,
      band: result.band,
      fieldResults: result.fieldResults,
      promptFieldResults: result.promptFieldResults,
    };
  });
}

function judgementsFrom(fields: FieldResult[]): Record<string, FieldJudgement> {
  const values: Record<string, FieldJudgement> = {};
  for (const field of fields) {
    if (field.value === null) continue;
    values[field.key] = { value: field.value, evidence: field.evidence };
  }
  return values;
}

function assertFieldsMatch(actual: FieldResult[], stored: FieldResult[], context: string): void {
  const actualJson = JSON.stringify(actual);
  const storedJson = JSON.stringify(stored);
  if (actualJson !== storedJson) {
    throw new Error(
      `Legacy scoring does not reproduce the committed validation fixture (${context}). ` +
        "The fixture predates the current scoring code or question configuration; regenerate the fixture bundle before capturing the oracle.",
    );
  }
}

export function buildValidationOracle(): ValidationOracle[] {
  const fixtures = loadFixtureBundle();
  const ordered = [...fixtures.validations].sort((a, b) => compareText(a.questionKey, b.questionKey));

  return ordered.map((fixture) => {
    const seed = seedQuestion(fixture.questionKey);
    const question = seedQuestionRecord(seed);
    const material = materialFor(seed.key);
    const expectedIds = material.manifest.testCases.map((testCase) => testCase.id);
    const actualIds = fixture.results.map((result) => result.testCaseId);
    if (JSON.stringify(expectedIds) !== JSON.stringify(actualIds)) {
      throw new Error(
        `Validation fixture for "${seed.key}" does not match the manifest test cases. ` +
          `Expected [${expectedIds.join(", ")}], found [${actualIds.join(", ")}].`,
      );
    }

    const outputFields = question.fields.filter((field) => field.dimension === "output");
    const promptFields = question.fields.filter((field) => field.dimension === "prompt");
    const cases: ValidationCaseOracle[] = fixture.results.map((result) => {
      const context = `${seed.key}/${result.testCaseId}`;
      const warnings: string[] = [];
      const fields = fieldResultsFor(outputFields, judgementsFrom(result.fields), warnings);
      const promptFieldResults = fieldResultsFor(promptFields, judgementsFrom(result.promptFields), warnings);
      const passed = allFieldsFullMarks(fields) && allFieldsFullMarks(promptFieldResults);
      assertFieldsMatch(fields, result.fields, `${context} output fields`);
      assertFieldsMatch(promptFieldResults, result.promptFields, `${context} prompt fields`);
      if (result.passed !== passed) {
        throw new Error(`Legacy scoring says ${context} ${passed ? "passes" : "fails"} but the fixture says ${result.passed}.`);
      }
      return {
        testCaseId: result.testCaseId,
        label: result.label,
        passed,
        warnings,
        fields,
        promptFields: promptFieldResults,
        tokens: result.tokens,
        error: result.error,
      };
    });
    const passed = cases.every((testCase) => testCase.passed);
    if (passed !== fixture.passed) {
      throw new Error(`Validation fixture for "${seed.key}" stores passed=${fixture.passed} but its cases say ${passed}.`);
    }
    return { questionKey: fixture.questionKey, passed, cases };
  });
}

export function buildRepeatCountOracle(cases: RepeatCountCase[]): ParityOracle["repeatCount"] {
  return {
    source:
      "frozen legacy aggregate_runs at scripts/parity/legacy-runs-policy.py, captured by scripts/parity/generate.ts and implemented by src/lib/repeat-count.ts",
    cases: cases.map((item) => ({
      id: item.id,
      covers: item.covers,
      expected: aggregateRuns(item.runs),
    })),
  };
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Two deterministic edge cases built from a committed Attempt fixture. The
 * fixture bundle's own responses all return every judgement, so without these
 * the oracle would record `warnings: []` everywhere and never exercise the
 * warning text or order that the legacy path produces when a judgement is
 * missing or the pipeline reports warnings.
 */
export function buildScoringEdgeOracle(): ScoringEdgeOracle[] {
  const fixtures = loadFixtureBundle();
  const base = fixtures.attempts.find(
    (fixture) => fixture.questionKey === "sales-northwind-risk-register" && fixture.variantId === "sales-decent",
  );
  if (!base) throw new Error("The scoring edge cases need the sales-decent Attempt fixture.");
  const seed = seedQuestion(base.questionKey);
  const question = seedQuestionRecord(seed);
  const material = materialFor(seed.key);

  const build = (id: string, description: string, mutate: (response: AttemptRunResult) => void): ScoringEdgeOracle => {
    const response = cloneJson(base.response);
    mutate(response);
    const result = scoreOpenEnded({
      question,
      material,
      prompt: base.prompt,
      response,
      timeSpentMs: base.baseTimeSpentMs,
    });
    return {
      id,
      description,
      warnings: result.warnings,
      dimensions: result.dimensions,
      weightedTotal: result.weightedTotal,
      band: result.band,
      fieldResults: result.fieldResults,
      promptFieldResults: result.promptFieldResults,
    };
  };

  return [
    build(
      "missing-output-judgement",
      "A judge omits one output rubric field: the field scores null, a warning is recorded, and the output aggregate renormalises over the surviving fields.",
      (response) => {
        if (response.outputValues) delete response.outputValues.risks_identified;
      },
    ),
    build(
      "response-warnings-and-missing-prompt-judgement",
      "The pipeline reports warnings and omits one prompt rubric field: response warnings come first, then the missing-judgement warning, in field order.",
      (response) => {
        response.warnings = ["Judge returned a malformed evidence quote.", "Second deterministic warning."];
        if (response.promptValues) delete response.promptValues.prompt_role;
      },
    ),
  ];
}

export function buildOracle(): ParityOracle {
  const attempts = buildAttemptOracle();
  const validations = buildValidationOracle();
  const scoringEdges = buildScoringEdgeOracle();
  const caseFile = readRepeatCountCases();
  const repeatCount = buildRepeatCountOracle(caseFile.cases);

  if (attempts.length !== EXPECTED_ATTEMPT_FIXTURES) {
    throw new Error(
      `Expected ${EXPECTED_ATTEMPT_FIXTURES} attempt fixtures, found ${attempts.length}. ` +
        "Update the oracle deliberately if the committed fixture set changed.",
    );
  }
  if (validations.length !== EXPECTED_VALIDATION_FIXTURES) {
    throw new Error(
      `Expected ${EXPECTED_VALIDATION_FIXTURES} validation fixtures, found ${validations.length}. ` +
        "Update the oracle deliberately if the committed fixture set changed.",
    );
  }
  if (scoringEdges.length !== EXPECTED_SCORING_EDGE_CASES || scoringEdges.some((edge) => edge.warnings.length === 0)) {
    throw new Error("The scoring edge cases must exercise non-empty warnings for every case.");
  }

  return {
    version: 1,
    description:
      "G2 parity oracle: legacy Dimension Scores, Weighted Totals, Proficiency Bands, field values and order, warnings, validation outcomes, explicit missing-judgement/report-warning cases and Repeat Count aggregation over the committed fixture bundle. Generated from the legacy scoring path; never edit by hand.",
    sources: {
      fixtures: "data/fixtures/fixtures.json",
      repeatCountCases: CASES_RELATIVE_PATH,
      legacyScoring: ["src/lib/scoring.ts", "scripts/parity/legacy-scoring.ts", "scripts/parity/legacy-runs-policy.py"],
    },
    coverage: {
      attemptFixtures: attempts.length,
      validationFixtures: validations.length,
      scoringEdgeCases: scoringEdges.length,
      repeatCountCases: repeatCount.cases.length,
    },
    attempts,
    validations,
    scoringEdges,
    repeatCount,
  };
}

export function serializeOracle(oracle: ParityOracle): string {
  return `${JSON.stringify(oracle, null, 2)}\n`;
}
