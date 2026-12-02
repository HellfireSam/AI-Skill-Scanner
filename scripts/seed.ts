import { resetDb } from "../src/lib/db";
import { loadFixtures } from "../src/lib/fixtures";
import { loadPipeline } from "../src/lib/registry";
import { checkReadiness } from "../src/lib/readiness";
import { scoreMultipleChoice, scoreOpenEnded } from "../src/lib/evaluation";
import {
  createQuestion,
  getLatestValidation,
  insertAttempt,
  insertEmployee,
  insertFunction,
  insertValidation,
  listEmployees,
  listFunctions,
  listQuestions,
} from "../src/lib/repository";
import { defaultWeights } from "../src/lib/question-config";
import {
  ANSWER_PATTERNS,
  EMPLOYEE_COUNTS,
  PROMPT_VARIANTS,
  SEED_FUNCTIONS,
  SEED_QUESTIONS,
  buildEmployees,
  deterministicJitter,
} from "../src/lib/seed-content";
import type { EvaluationResult, QuestionRecord } from "../src/lib/types";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

function dimensionScore(result: EvaluationResult, dimension: string): number | null {
  return result.dimensions.find((entry) => entry.dimension === dimension)?.score ?? null;
}

function main(): void {
  console.log("Resetting database…");
  resetDb();

  const functionIds = new Map<string, number>();
  for (const fn of SEED_FUNCTIONS) {
    functionIds.set(fn.slug, insertFunction(fn.slug, fn.name, fn.order));
  }
  console.log(`Seeded ${SEED_FUNCTIONS.length} functions.`);

  const employees = buildEmployees();
  for (const employee of employees) {
    const functionId = functionIds.get(employee.functionSlug);
    if (!functionId) throw new Error(`Unknown function ${employee.functionSlug}`);
    insertEmployee(employee.name, employee.email, functionId, employee.seniority);
  }
  console.log(`Seeded ${employees.length} employees.`);

  const created = new Map<string, QuestionRecord>();
  for (const seed of SEED_QUESTIONS) {
    const functionId = functionIds.get(seed.functionSlug);
    if (!functionId) throw new Error(`Unknown function ${seed.functionSlug}`);
    const record = createQuestion({
      key: seed.key,
      functionId,
      title: seed.title,
      type: seed.type,
      statement: seed.statement,
      desiredAnswer: seed.desiredAnswer,
      timeLimitSeconds: seed.timeLimitSeconds,
      nRuns: seed.nRuns ?? 1,
      dimensionWeights: seed.dimensionWeights ?? defaultWeights(seed.type),
      fields: seed.fields.map((field, index) => ({ ...field, sortOrder: index })),
      options: seed.options,
    });
    created.set(seed.key, record);
  }
  console.log(`Seeded ${created.size} questions.`);

  const fixtures = loadFixtures();
  if (!fixtures) {
    console.warn(
      "! No fixture bundle found at data/fixtures/fixtures.json — attempts and validations will be empty.\n" +
        "  Run `npm run fixtures:generate` (requires the model key) and then `npm run seed` again.",
    );
  }

  const now = Date.now();
  for (const seed of SEED_QUESTIONS) {
    if (seed.type !== "open_ended" || !fixtures) continue;
    const question = created.get(seed.key);
    if (!question) continue;
    const fixture = fixtures.validations.find((entry) => entry.questionKey === seed.key);
    const pipeline = loadPipeline(seed.key);
    if (!fixture || !pipeline.entry) continue;
    insertValidation({
      questionId: question.id,
      configHash: question.configHash,
      pipelineHash: pipeline.entry.hash,
      passed: fixture.passed,
      results: fixture.results,
      createdAt: new Date(now - 2 * DAY_MS).toISOString(),
    });
  }

  const allEmployees = listEmployees();
  let attemptTotal = 0;

  for (const seed of SEED_QUESTIONS) {
    const question = created.get(seed.key);
    if (!question) continue;
    const functionEmployees = allEmployees.filter((employee) => employee.function_slug === seed.functionSlug);

    if (seed.type === "multiple_choice") {
      const patterns = ANSWER_PATTERNS[seed.key] ?? [];
      if (patterns.length === 0) continue;
      const correctIds = question.options.filter((option) => option.isCorrect).map((option) => option.id);
      const wrongIds = question.options.filter((option) => !option.isCorrect).map((option) => option.id);
      functionEmployees.forEach((employee, index) => {
        const pattern = patterns[index % patterns.length];
        const selected = pattern.correct ? [correctIds[0]] : [wrongIds[index % wrongIds.length]];
        const timeSpentMs = Math.round(pattern.timeSpentMs * deterministicJitter(`${employee.id}:${seed.key}`));
        const result = scoreMultipleChoice(question, selected, timeSpentMs);
        insertAttempt({
          questionId: question.id,
          employeeId: employee.id,
          promptText: null,
          selectedOptions: selected,
          agentOutput: null,
          result,
          rubricSnapshot: {
            configHash: question.configHash,
            dimensionWeights: question.dimensionWeights,
            answerKey: correctIds,
          },
          weightedTotal: result.weightedTotal ?? 0,
          outputScore: dimensionScore(result, "output"),
          promptScore: dimensionScore(result, "prompt"),
          tokenScore: dimensionScore(result, "token_efficiency"),
          timeScore: dimensionScore(result, "time_spent"),
          executionScore: dimensionScore(result, "execution_time"),
          createdAt: new Date(now - 3 * DAY_MS - index * 13 * HOUR_MS).toISOString(),
        });
        attemptTotal += 1;
      });
      continue;
    }

    if (!fixtures) continue;
    const pipeline = loadPipeline(seed.key);
    if (!pipeline.entry) continue;
    const variants = PROMPT_VARIANTS[seed.key] ?? [];
    const questionFixtures = fixtures.attempts.filter((entry) => entry.questionKey === seed.key);
    if (questionFixtures.length === 0 || variants.length === 0) continue;

    functionEmployees.forEach((employee, index) => {
      const fixture = questionFixtures[index % questionFixtures.length];
      const jitter = deterministicJitter(`${employee.id}:${seed.key}:${fixture.variantId}`);
      const timeSpentMs = Math.round(fixture.baseTimeSpentMs * jitter);
      const result = scoreOpenEnded({
        question,
        entry: pipeline.entry ?? undefined,
        prompt: fixture.prompt,
        response: fixture.response,
        timeSpentMs,
      });
      insertAttempt({
        questionId: question.id,
        employeeId: employee.id,
        promptText: fixture.prompt,
        selectedOptions: null,
        agentOutput: fixture.response.agentOutput ?? null,
        result,
        rubricSnapshot: {
          configHash: question.configHash,
          pipelineHash: pipeline.entry?.hash,
          dimensionWeights: question.dimensionWeights,
          fields: question.fields,
        },
        weightedTotal: result.weightedTotal ?? 0,
        outputScore: dimensionScore(result, "output"),
        promptScore: dimensionScore(result, "prompt"),
        tokenScore: dimensionScore(result, "token_efficiency"),
        timeScore: dimensionScore(result, "time_spent"),
        executionScore: dimensionScore(result, "execution_time"),
        createdAt: new Date(now - 3 * DAY_MS - index * 19 * HOUR_MS).toISOString(),
      });
      attemptTotal += 1;
    });
  }

  console.log(`Seeded ${attemptTotal} attempts.`);

  console.log("\nQuestion readiness:");
  for (const question of listQuestions()) {
    const readiness = checkReadiness(question, getLatestValidation(question.id));
    const label = readiness.status === "ready" ? "READY    " : "NOT READY";
    console.log(`  ${label}  ${question.functionName.padEnd(11)} ${question.key}  — ${readiness.reason}`);
  }

  const functions = listFunctions();
  console.log(`\nDone. ${functions.length} functions, ${employees.length} employees, ${created.size} questions, ${attemptTotal} attempts.`);
  console.log(`Employees per function: ${Object.entries(EMPLOYEE_COUNTS).map(([key, value]) => `${key}:${value}`).join(", ")}`);
}

main();
