/**
 * Assessment-level Attempt domain test (#338, settled 14 Dec 2026).
 *
 * Proves against a real Postgres database that:
 * - Start creates exactly one in-progress Attempt with a deadline and pinned
 *   policy/version; Start/Resume are idempotent; a second in-progress Attempt is refused;
 * - the Attempt Policy counts finished Attempts across versions, an in-progress
 *   Attempt never consumes one, a Retake starts the next numbered Attempt, and a
 *   republish mid-Attempt keeps the pinned version without resetting used Attempts;
 * - a Session started inside an Attempt links `sessions.assessment_attempt_id`,
 *   carries the remaining Attempt seconds as its time limit, enforces snapshot
 *   order and one Session per Question, and cannot start or finish past the deadline;
 * - Submit is explicit, idempotent and accepted at any stage (#420): live Sessions
 *   are settled before the Attempt is submitted (Turns finish into a pending
 *   Session record, zero Turns are abandoned), unanswered Questions count 0, and
 *   the deadline auto-submits;
 * - the equal-question@1 Attempt score and the Final Score per aggregation
 *   (first / latest / highest / average) resolve from stored Sessions;
 * - the list, Attempt state, entry, result-input, home and monitoring read models
 *   return the settled shapes, with Preview Runs excluded from counts and peers;
 * - the Ready gate inside an Attempt blocks a dropped-out Question while keeping
 *   the Attempt resumable and the clock running;
 * - every lifecycle call is Organization- and employee-scoped.
 *
 * Run with: npm run test:assessment-attempts
 */
import { and, eq } from "drizzle-orm";
import {
  createAssessment,
  listAssessments,
  publishAssessment,
  updateAssessmentDraft,
} from "../src/lib/assessment-repository";
import {
  aggregateFinalScore,
  computeAttemptResult,
} from "../src/lib/assessment-attempt-result";
import {
  describeAssessmentDueDate,
  getAssessmentAttemptByNumber,
  listAssessmentAttemptsForEmployee,
  startOrResumeAssessmentAttempt,
  submitAssessmentAttempt,
} from "../src/lib/assessment-attempts";
import { reconcileDueAttempts } from "../src/lib/assessment-attempt-clock";
import {
  engineAttemptScorer,
  engineSessionFinaliser,
  startOrResumeAssessmentAttemptWithSessions,
  submitAssessmentAttemptWithSessions,
} from "../src/lib/assessment-attempt-runtime";
import {
  buildAssessmentAttemptEntry,
  buildAssessmentAttemptResultInput,
  buildAssessmentAttemptState,
  buildEmployeeAssessmentsList,
  buildEmployeeHomeData,
} from "../src/lib/assessment-attempt-reads";
import { loadAssessmentMonitoringCounts } from "../src/lib/assessment-monitoring";
import { closeDb, getDb } from "../src/lib/db/client";
import * as schema from "../src/lib/db/schema";
import {
  applyJudgeOutcome,
  beginJudging,
  finishSession,
  getSession,
  getSessionEvents,
  getSessionProjectionSnapshot,
  rebuildSessionProjections,
  startSession,
  submitTurn,
} from "../src/lib/engine";
import { SessionEngineError } from "../src/lib/engine/types";
import type { AgentRunner, JudgeDispatcher } from "../src/lib/engine/ports";
import type { JudgeWorkerRequest } from "../src/lib/judge/protocol";
import type { JudgeWorkerRun } from "../src/lib/judge/worker";
import type { JudgeJobData } from "../src/lib/queue/judge";
import { fullMarksFieldValue } from "../src/lib/scoring-rules";
import {
  createQuestion,
  getLatestValidation,
  getQuestionByKey,
  insertEmployee,
  listEmployees,
  listFunctions,
  updateQuestion,
} from "../src/lib/repository";
import { configurationFromDeveloperMaterial } from "../src/lib/configuration-service";
import { validateQuestionPipeline } from "../src/lib/validation";
import { createRecordedValidationSeams } from "../src/lib/fixture-replay";
import { loadFixtures } from "../src/lib/fixtures";
import type { QuestionRecord } from "../src/lib/types";
import { assert, database, equal, suite } from "../tests/harness/index";

const actor = { userId: null, name: "attempt-test" };

/** A deterministic agent run; Multiple choice never calls it, other types stay offline. */
const fakeAgentRunner: AgentRunner = async () => ({
  agentOutput: "A normal answer with evidence.",
  tokens: { input: 10, output: 10, total: 20 },
  agentDurationMs: 1,
  model: "deepseek-flash",
});

const stubJudgeDispatcher = {
  enqueue: async () => undefined,
} as unknown as JudgeDispatcher;

const BASE_MS = Date.parse("2026-12-14T10:00:00.000Z");

function at(seconds: number): string {
  return new Date(BASE_MS + seconds * 1000).toISOString();
}

function engineOptionsWith(now: string, judgeDispatcher: JudgeDispatcher) {
  return {
    clock: () => now,
    agentRunner: fakeAgentRunner,
    judgeDispatcher,
  };
}

function engineOptions(now: string) {
  return engineOptionsWith(now, stubJudgeDispatcher);
}

/** A job collector asserting no judge job is enqueued before Submit. */
function collectingDispatcher(): { dispatcher: JudgeDispatcher; jobs: JudgeJobData[] } {
  const jobs: JudgeJobData[] = [];
  return {
    jobs,
    dispatcher: {
      async enqueue(_tx, data) {
        jobs.push(data);
      },
    } as JudgeDispatcher,
  };
}

/** A job collector and a failing dispatcher for the retry scenario. */
function failingDispatcher(): JudgeDispatcher {
  return {
    async enqueue() {
      throw new Error("queue unavailable");
    },
  } as JudgeDispatcher;
}

/** A full-marks protocol v2 judge run for an Open-Ended Single prompt job. */
function perfectOpenEndedJudgeRun(question: QuestionRecord, agentOutputs: { run: number }[]): JudgeWorkerRun {
  const outputValues: Record<string, { value: number | boolean; evidence: string }> = {};
  const promptValues: Record<string, { value: number | boolean; evidence: string }> = {};
  for (const field of question.fields) {
    const value = fullMarksFieldValue(field.kind, field.target);
    const target = { value, evidence: "recorded evidence" };
    if (field.dimension === "output") outputValues[field.key] = target;
    else promptValues[field.key] = target;
  }
  return {
    response: {
      protocolVersion: 2,
      ok: true,
      judged: agentOutputs.map((output) => ({
        run: output.run,
        outputValues,
        promptValues,
        judgeTokens: { input: 5, output: 5, total: 10 },
        judgeDurationMs: 1,
      })),
      warnings: [],
    },
    warnings: [],
    wallMs: 1,
    stderr: "",
  };
}

/** The Attempt core requires an injected Session-finaliser; these domain tests use a no-op fake. */
const fakeFinaliser = async (): Promise<void> => undefined;

type WithoutAttemptPorts<T> = Omit<T, "finalizeSession" | "scorePendingSessions">;

function startAttempt(
  args: WithoutAttemptPorts<Parameters<typeof startOrResumeAssessmentAttempt>[0]>,
): ReturnType<typeof startOrResumeAssessmentAttempt> {
  return startOrResumeAssessmentAttempt({
    ...args,
    finalizeSession: fakeFinaliser,
    scorePendingSessions: engineAttemptScorer,
  });
}

function submitAttempt(
  args: WithoutAttemptPorts<Parameters<typeof submitAssessmentAttempt>[0]>,
): ReturnType<typeof submitAssessmentAttempt> {
  return submitAssessmentAttempt({
    ...args,
    finalizeSession: fakeFinaliser,
    scorePendingSessions: engineAttemptScorer,
  });
}

async function expectEngineError(
  run: () => Promise<unknown>,
  code: string,
  label: string,
): Promise<SessionEngineError> {
  try {
    await run();
  } catch (error) {
    if (error instanceof SessionEngineError && error.code === code) return error;
    throw new Error(
      `${label}: expected ${code}, got ${error instanceof SessionEngineError ? error.code : String(error)}`,
    );
  }
  throw new Error(`${label}: expected ${code}, but the call succeeded`);
}

function correctOptionIds(question: QuestionRecord): number[] {
  return question.options.filter((option) => option.isCorrect).map((option) => option.id);
}

function wrongOptionIds(question: QuestionRecord): number[] {
  return question.options.filter((option) => !option.isCorrect).map((option) => option.id);
}

async function startAndFinishMcq(args: {
  organizationId: number;
  employeeId: number;
  assessmentId: number;
  question: QuestionRecord;
  correct: boolean;
  now: string;
  attemptNumber?: number;
}): Promise<{ sessionId: number; attemptRowId: number | null }> {
  const options = engineOptions(args.now);
  const session = await startSession(
    args.organizationId,
    {
      questionKey: args.question.key,
      origin: "examinee",
      employeeId: args.employeeId,
      assessmentId: args.assessmentId,
      ...(args.attemptNumber !== undefined ? { assessmentAttemptNumber: args.attemptNumber } : {}),
    },
    options,
  );
  await submitTurn(
    args.organizationId,
    session.id,
    {
      selectedOptionIds: args.correct ? correctOptionIds(args.question) : wrongOptionIds(args.question),
      timeSpentMs: 1000,
    },
    options,
  );
  await finishSession(args.organizationId, session.id, options);
  const [attemptRow] = await getDb()
    .select({ id: schema.attempts.id })
    .from(schema.attempts)
    .where(eq(schema.attempts.sessionId, session.id));
  return { sessionId: session.id, attemptRowId: attemptRow?.id ?? null };
}

suite("assessment-attempts", async () => {
  async function main(): Promise<void> {
    console.log("pure Attempt result and due-date rules");
    const questions = [
      { questionId: 1, key: "q1", title: "Q1", type: "multiple_choice" as const, sortOrder: 0, functionSlug: "business", functionName: "Business" },
      { questionId: 2, key: "q2", title: "Q2", type: "multiple_choice" as const, sortOrder: 1, functionSlug: "business", functionName: "Business" },
    ];
    const resultTwo = computeAttemptResult(questions, [
      {
        sessionId: 11,
        questionId: 1,
        status: "finished",
        startedAt: at(0),
        endedAt: at(5),
        judgeStatus: null,
        judgeError: null,
        outcome: {
          id: 1,
          status: "scored",
          weightedTotal: 100,
          outputScore: 100,
          promptScore: null,
          tokenScore: null,
          resultJson: "{}",
          scoredAt: at(5),
          error: null,
        },
      },
    ]);
    equal(resultTwo.resultState, "completed", "a completed Attempt with an unanswered Question is completed");
    equal(resultTwo.score, 50, "an unanswered Question counts 0: (100 + 0) / 2 = 50");
    assert(resultTwo.zeroFlag, "the unanswered Question sets the zero flag");
    equal(resultTwo.countedAsZeroQuestionIds.join(","), "2", "the unanswered Question is the counted-as-zero one");
    const scoringResult = computeAttemptResult(questions, [
      {
        sessionId: 11,
        questionId: 1,
        status: "finished",
        startedAt: at(0),
        endedAt: at(5),
        judgeStatus: "pending",
        judgeError: null,
        outcome: {
          id: 1,
          status: "scoring",
          weightedTotal: null,
          outputScore: null,
          promptScore: null,
          tokenScore: null,
          resultJson: null,
          scoredAt: null,
          error: null,
        },
      },
    ]);
    equal(scoringResult.resultState, "scoring", "a pending judge keeps the Attempt in scoring");
    equal(scoringResult.score, null, "a scoring Attempt fabricates no figure");
    const failedResult = computeAttemptResult(questions, [
      {
        sessionId: 11,
        questionId: 1,
        status: "finished",
        startedAt: at(0),
        endedAt: at(5),
        judgeStatus: "failed",
        judgeError: "judge failed",
        outcome: {
          id: 1,
          status: "failed",
          weightedTotal: null,
          outputScore: null,
          promptScore: null,
          tokenScore: null,
          resultJson: null,
          scoredAt: null,
          error: "judge failed",
        },
      },
    ]);
    equal(failedResult.score, 0, "a failed Question folds into 0");
    const pendingResult = computeAttemptResult(questions, [
      {
        sessionId: 11,
        questionId: 1,
        status: "finished",
        startedAt: at(0),
        endedAt: at(5),
        judgeStatus: null,
        judgeError: null,
        outcome: {
          id: 1,
          status: "pending",
          weightedTotal: null,
          outputScore: null,
          promptScore: null,
          tokenScore: null,
          resultJson: null,
          scoredAt: null,
          error: null,
        },
      },
    ]);
    equal(
      pendingResult.resultState,
      "completed",
      "a pending Session record does not hold the Attempt in scoring (#366)",
    );
    equal(pendingResult.score, 0, "a pending Question counts 0 under the 0-rule (#366)");
    assert(
      pendingResult.zeroFlag && pendingResult.countedAsZeroQuestionIds.includes(1),
      "a pending Question sets the zero flag (#366)",
    );
    console.log("Ordering in the canonical Attempt result (#403)");
    {
      const orderingSummary = {
        questionId: 3,
        key: "ordering",
        title: "Ordering",
        type: "ordering" as const,
        sortOrder: 2,
        functionSlug: "business",
        functionName: "Business",
      };
      const openSummary = {
        questionId: 4,
        key: "open",
        title: "Open",
        type: "open_ended" as const,
        sortOrder: 3,
        functionSlug: "business",
        functionName: "Business",
      };
      const conversationSummary = {
        questionId: 5,
        key: "conversation",
        title: "Conversation",
        type: "conversation" as const,
        sortOrder: 4,
        functionSlug: "business",
        functionName: "Business",
      };
      const fact = (
        questionId: number,
        type: "multiple_choice" | "ordering" | "open_ended" | "conversation",
        total: number,
      ) => ({
        sessionId: 100 + questionId,
        questionId,
        status: "finished" as const,
        startedAt: at(0),
        endedAt: at(5),
        judgeStatus: null,
        judgeError: null,
        outcome: {
          id: 100 + questionId,
          status: "scored" as const,
          weightedTotal: total,
          outputScore: type === "ordering" || type === "multiple_choice" ? total : 80,
          promptScore: type === "open_ended" || type === "conversation" ? 80 : null,
          tokenScore: type === "open_ended" || type === "conversation" ? 80 : null,
          resultJson: "{}",
          scoredAt: at(5),
          error: null,
        },
      });

      const orderingOnly = computeAttemptResult(
        [orderingSummary],
        [fact(3, "ordering", 100)],
        { output: 45, prompt: 45, token_efficiency: 10 },
      );
      equal(orderingOnly.makeup, "answer-key", "an Ordering-only Attempt is answer-key makeup");
      equal(orderingOnly.composition.ordering, 1, "Ordering is counted in the composition");
      equal(orderingOnly.composition.multipleChoice, 0, "Ordering is counted separately from Multiple choice");
      equal(orderingOnly.dimensions.length, 0, "an answer-key-only Attempt shows no dimension rows");
      equal(orderingOnly.score, 100, "an Ordering-only Attempt scores its answer-key value");
      equal(orderingOnly.dimensionScores.ordering, 100, "the Ordering cohort dimension score is exposed");
      equal(orderingOnly.dimensionScores.multipleChoice, null, "Ordering does not populate the Multiple choice score");

      const answerKeyOnly = computeAttemptResult(
        [questions[0]!, orderingSummary],
        [fact(1, "multiple_choice", 0), fact(3, "ordering", 100)],
        { output: 45, prompt: 45, token_efficiency: 10 },
      );
      equal(answerKeyOnly.makeup, "answer-key", "Multiple choice plus Ordering is answer-key-only makeup");
      equal(answerKeyOnly.dimensions.length, 0, "a mixed answer-key-only Attempt still shows no dimension rows");
      equal(answerKeyOnly.dimensionScores.multipleChoice, 0, "the Multiple choice score stays separate");
      equal(answerKeyOnly.dimensionScores.ordering, 100, "the Ordering score stays separate");
      equal(answerKeyOnly.score, 50, "an answer-key-only Attempt averages its Questions equally");

      const fourType = computeAttemptResult(
        [questions[0]!, orderingSummary, openSummary, conversationSummary],
        [
          fact(1, "multiple_choice", 0),
          fact(3, "ordering", 100),
          fact(4, "open_ended", 80),
          fact(5, "conversation", 60),
        ],
        { output: 45, prompt: 45, token_efficiency: 10 },
      );
      equal(fourType.makeup, "mixed", "a four-Type Attempt is mixed");
      equal(
        JSON.stringify(fourType.composition),
        JSON.stringify({ total: 4, multipleChoice: 1, ordering: 1, singlePrompt: 1, conversation: 1 }),
        "a four-Type Attempt counts every Question Type separately",
      );
      equal(
        fourType.dimensions.map((dimension) => dimension.key).join(","),
        "multiple_choice,ordering,output,prompt,token_efficiency",
        "a mixed four-Type Attempt shows the Multiple choice, Ordering and weighted rows",
      );
      equal(fourType.dimensions.find((dimension) => dimension.key === "ordering")?.score, 100, "the Ordering row shows its score");
      equal(fourType.dimensions.find((dimension) => dimension.key === "multiple_choice")?.score, 0, "the Multiple choice row shows its score");
      equal(fourType.dimensionScores.multipleChoice, 0, "the mixed cohort Multiple choice score is the MC mean");
      equal(fourType.dimensionScores.ordering, 100, "the mixed cohort Ordering score is the Ordering mean");
      equal(fourType.dimensionScores.output, 80, "the mixed cohort Deliverable score averages the weighted Questions");
      equal(fourType.score, 60, "a four-Type Attempt averages every Question equally");

      const weightedOnly = computeAttemptResult(
        [openSummary],
        [fact(4, "open_ended", 80)],
        { output: 45, prompt: 45, token_efficiency: 10 },
      );
      equal(weightedOnly.makeup, "weighted", "a weighted-only Attempt stays weighted");
      equal(weightedOnly.dimensionScores.ordering, null, "a weighted-only Attempt has no Ordering dimension score");
      equal(
        weightedOnly.dimensions.map((dimension) => dimension.key).join(","),
        "output,prompt,token_efficiency",
        "a weighted-only Attempt shows the weighted rows only",
      );
    }

    const averageFinal = aggregateFinalScore(
      [
        {
          attempt: {
            id: 1,
            organizationId: 1,
            assessmentId: 1,
            assessmentVersionId: 1,
            employeeId: 1,
            attemptNumber: 1,
            status: "submitted",
            startedAt: at(0),
            deadlineAt: at(600),
            submittedAt: at(50),
            submissionReason: "employee",
            attemptPolicy: { maxAttempts: 3, unlimitedAttempts: false, attemptAggregation: "average" },
            createdAt: at(0),
          },
          resultState: "completed",
          score: 80,
        },
        {
          attempt: {
            id: 2,
            organizationId: 1,
            assessmentId: 1,
            assessmentVersionId: 1,
            employeeId: 1,
            attemptNumber: 2,
            status: "submitted",
            startedAt: at(100),
            deadlineAt: at(700),
            submittedAt: at(150),
            submissionReason: "employee",
            attemptPolicy: { maxAttempts: 3, unlimitedAttempts: false, attemptAggregation: "average" },
            createdAt: at(100),
          },
          resultState: "completed",
          score: 60,
        },
      ],
      "highest",
    );
    equal(averageFinal.finalScore, 70, "the average aggregation is the mean of finished Attempts");
    equal(averageFinal.context.sourceAttemptNumber, null, "an average has no source Attempt");
    equal(averageFinal.context.attemptsUsed, 2, "both finished Attempts are counted");
    const overdue = describeAssessmentDueDate("2026-12-11", "2026-12-14T10:00:00.000Z");
    equal(overdue.status, "overdue", "a past due date is overdue");
    equal(overdue.label, "Due 3 days ago", "overdue reads 'Due 3 days ago'");
    equal(describeAssessmentDueDate("2026-12-14", "2026-12-14T10:00:00.000Z").label, "Due today", "today reads 'Due today'");
    equal(describeAssessmentDueDate(null, at(0)).status, "none", "no due date renders nothing");

    console.log("seeded Organization, a fresh Employee and deterministic MCQ Questions");
    const { summary } = await database("legacy-pilot");
    const organizationId = summary.organization.id;
    const functions = await listFunctions(organizationId);
    const employees = await listEmployees(organizationId);
    if (functions.length === 0 || employees.length === 0) throw new Error("the pilot seed needs a Function and an Employee.");
    const seeded = employees[0];
    let employeeCounter = 0;
    const newEmployee = async (label: string): Promise<number> => {
      employeeCounter += 1;
      return insertEmployee(
        organizationId,
        `Attempt ${label}`,
        `attempt-${label.toLowerCase()}-${employeeCounter}@example.test`,
        seeded.functionId,
        seeded.departmentId,
        "Analyst",
      );
    };

    const employee = await newEmployee("Main");
    const makeOrderingQuestion = async (title: string): Promise<QuestionRecord> =>
      createQuestion(organizationId, {
        functionId: null,
        title,
        type: "ordering",
        statement: `Arrange the steps for ${title}.`,
        desiredAnswer: "",
        timeLimitSeconds: 600,
        nRuns: 1,
        dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
        fields: [],
        options: [
          { label: "1", text: "First step", isCorrect: false },
          { label: "2", text: "Second step", isCorrect: false },
          { label: "3", text: "Third step", isCorrect: false },
        ],
        rationale: `The answer key order for ${title}.`,
      });
    const makeQuestion = async (title: string, withSecondCorrect = false): Promise<QuestionRecord> =>
      createQuestion(organizationId, {
        functionId: null,
        title,
        type: "multiple_choice",
        statement: `Pick the right answer for ${title}.`,
        desiredAnswer: "",
        timeLimitSeconds: 600,
        nRuns: 1,
        dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
        fields: [],
        options: [
          { label: "A", text: "One", isCorrect: true },
          { label: "B", text: "Two", isCorrect: withSecondCorrect },
        ],
      });
    /**
     * Strict Question ownership (#394): each new Assessment gets its own copy of
     * the source Question. The source object is rebound to the new copy so the
     * section that follows drives and asserts the Assessment's own Questions.
     */
    const fixtureKeyBySource = new WeakMap<QuestionRecord, string>();
    const cloneForAssessment = async (
      ownerAssessmentId: number,
      source: QuestionRecord,
    ): Promise<QuestionRecord> => {
      if (source.type === "multiple_choice" || source.type === "ordering") {
        return createQuestion(organizationId, {
          ownerAssessmentId,
          functionId: source.functionId,
          title: source.title,
          type: source.type,
          statement: source.statement,
          desiredAnswer: source.desiredAnswer,
          timeLimitSeconds: source.timeLimitSeconds,
          nRuns: source.nRuns,
          dimensionWeights: source.dimensionWeights,
          capabilities: source.capabilities,
          fields: [],
          options: source.options,
          rationale: source.rationale ?? "",
        }, { actor });
      }
      const material = source.material;
      if (!material) throw new Error(`The source Question ${source.key} has no developer material to clone.`);
      const fixtureKey = fixtureKeyBySource.get(source) ?? source.key;
      const fixture = (loadFixtures()?.validations ?? []).find(
        (entry) => entry.questionKey === fixtureKey,
      );
      if (!fixture) throw new Error(`The validation fixture for ${fixtureKey} is missing.`);
      fixtureKeyBySource.set(source, fixtureKey);
      const copy = await createQuestion(organizationId, {
        ownerAssessmentId,
        functionId: source.functionId,
        title: source.title,
        type: source.type,
        statement: source.statement,
        desiredAnswer: source.desiredAnswer,
        timeLimitSeconds: source.timeLimitSeconds,
        nRuns: source.nRuns,
        dimensionWeights: source.dimensionWeights,
        capabilities: source.capabilities,
        fields: source.fields,
        configuration: configurationFromDeveloperMaterial({ type: source.type, materials: "" }, material),
      }, { actor });
      await validateQuestionPipeline(organizationId, copy, {
        ...createRecordedValidationSeams(material, fixture),
        actor,
      });
      const refreshed = await getQuestionByKey(organizationId, copy.key);
      if (!refreshed) throw new Error(`The cloned Question ${copy.key} disappeared.`);
      const validation = await getLatestValidation(organizationId, refreshed.id);
      if (validation?.passed !== true) {
        throw new Error(`The cloned Question ${copy.key} did not pass its fixture validation.`);
      }
      return refreshed;
    };

    const q1 = await makeQuestion("Attempt Q1");
    const q2 = await makeQuestion("Attempt Q2");

    const publishAssessmentWith = async (
      name: string,
      config: {
        questions: QuestionRecord[];
        employeeIds: number[];
        maxAttempts: number;
        aggregation: "first" | "latest" | "highest" | "average";
        timeLimitSeconds?: number;
        dueDate?: string | null;
      },
    ): Promise<{ assessmentId: number; versionId: number; questions: QuestionRecord[] }> => {
      const created = await createAssessment(organizationId, { name });
      const questions: QuestionRecord[] = [];
      for (const source of config.questions) {
        questions.push(await cloneForAssessment(created.id, source));
      }
      // Rebind the source objects to the Assessment's owned copies so the
      // calling section drives the Questions the snapshot actually pins.
      for (const [index, source] of config.questions.entries()) {
        Object.assign(source, questions[index]);
      }
      await updateAssessmentDraft(organizationId, created.id, {
        name,
        questionIds: questions.map((question) => question.id),
        examineeIds: config.employeeIds,
        attemptPolicy: {
          maxAttempts: config.maxAttempts,
          unlimitedAttempts: false,
          attemptAggregation: config.aggregation,
        },
        ...(config.timeLimitSeconds !== undefined ? { timeLimitSeconds: config.timeLimitSeconds } : {}),
        ...(config.dueDate !== undefined ? { dueDate: config.dueDate } : {}),
      });
      const published = await publishAssessment(organizationId, created.id, actor);
      if ("error" in published) throw new Error(`publish failed: ${published.error}`);
      return { assessmentId: created.id, versionId: published.version.id, questions };
    };

    console.log("Start, Resume, skip-enabled progression, Submit and Retake");
    const lifecycle = await publishAssessmentWith("Attempt lifecycle", {
      questions: [q1, q2],
      employeeIds: [employee],
      maxAttempts: 2,
      aggregation: "highest",
      timeLimitSeconds: 600,
    });
    const started = await startAttempt({
      organizationId,
      assessmentId: lifecycle.assessmentId,
      employeeId: employee,
      now: at(0),
    });
    assert(started.created, "Start creates the Attempt");
    equal(started.attempt.attemptNumber, 1, "the first Attempt is Attempt 1");
    equal(started.attempt.status, "in_progress", "a started Attempt is in progress");
    equal(started.attempt.deadlineAt, at(600), "the deadline is started_at + the frozen time limit");
    equal(started.attempt.attemptPolicy.maxAttempts, 2, "the Attempt pins the policy snapshot");
    const resumed = await startAttempt({
      organizationId,
      assessmentId: lifecycle.assessmentId,
      employeeId: employee,
      now: at(5),
    });
    equal(resumed.created, false, "Start/Resume returns the one in-progress Attempt");
    equal(resumed.attempt.id, started.attempt.id, "Resume reopens the same Attempt");
    equal(
      (await listAssessmentAttemptsForEmployee(organizationId, employee, lifecycle.assessmentId)).length,
      1,
      "only one in-progress Attempt exists for the employee and Assessment",
    );

    const initialState = await buildAssessmentAttemptState({
      organizationId,
      assessmentId: lifecycle.assessmentId,
      employeeId: employee,
      now: at(0),
    });
    assert(initialState !== null, "the Attempt state is readable");
    equal(initialState!.questionsTotal, 2, "the state lists the ordered Questions");
    equal(initialState!.currentQuestionKey, q1.key, "the current Question is the first in snapshot order");
    equal(initialState!.remainingSeconds, 600, "the one Assessment clock starts with the full limit");
    equal(initialState!.submitEligible, true, "Submit is eligible at any stage of an in-progress Attempt (#420)");
    equal(initialState!.unansweredCount, 2, "both Questions are initially unanswered");
    equal(initialState!.questions[0]?.canOpen, true, "the current Question can be opened");
    equal(initialState!.questions[1]?.canOpen, true, "a later Question can be opened by skipping (#420)");

    const initialResult = await buildAssessmentAttemptResultInput({
      organizationId,
      assessmentId: lifecycle.assessmentId,
      employeeId: employee,
      now: at(0),
    });
    assert(initialResult !== null, "the in-progress Attempt result input is readable");
    equal(initialResult!.result.resultState, "in_progress", "an in-progress Attempt result is in progress");
    equal(initialResult!.result.score, null, "an in-progress result fabricates no score");
    equal(initialResult!.result.zeroFlag, false, "an unattempted Question is not yet a zero");
    equal(initialResult!.result.dimensions.length, 0, "an in-progress result fabricates no dimensions");
    equal(initialResult!.result.questionsDone, 0, "no Question is done before a Session starts");

    const sessionOne = await startSession(
      organizationId,
      {
        questionKey: q1.key,
        origin: "examinee",
        employeeId: employee,
        assessmentId: lifecycle.assessmentId,
      },
      engineOptions(at(0)),
    );
    equal(sessionOne.assessmentAttemptId, started.attempt.id, "the Session links the Attempt it runs inside");
    equal(sessionOne.assessmentId, lifecycle.assessmentId, "the Session keeps its Assessment link");
    equal(sessionOne.timeLimitSeconds, 600, "the Session's time limit is the remaining Attempt seconds");
    await submitTurn(
      organizationId,
      sessionOne.id,
      { selectedOptionIds: correctOptionIds(q1), timeSpentMs: 1000 },
      engineOptions(at(10)),
    );
    await finishSession(organizationId, sessionOne.id, engineOptions(at(10)));

    const earlyState = await buildAssessmentAttemptState({
      organizationId,
      assessmentId: lifecycle.assessmentId,
      employeeId: employee,
      now: at(20),
    });
    assert(earlyState !== null, "the in-progress Attempt state is readable with an unanswered Question");
    equal(earlyState!.submitEligible, true, "Submit stays eligible while an earlier Question is unanswered (#420)");
    equal(earlyState!.unansweredCount, 1, "the unanswered Question is counted as unanswered");
    // This Attempt is Multiple choice only, so it runs as the quiz journey: an
    // answered Question can be reopened and re-answered. The latest Session is the
    // Question's answer; the earlier finished Session stays readable.
    await startAndFinishMcq({
      organizationId,
      employeeId: employee,
      assessmentId: lifecycle.assessmentId,
      question: q1,
      correct: true,
      now: at(20),
    });
    const reAnsweredState = await buildAssessmentAttemptState({
      organizationId,
      assessmentId: lifecycle.assessmentId,
      employeeId: employee,
      now: at(21),
    });
    assert(reAnsweredState !== null, "the state is readable after the re-answer");
    equal(
      reAnsweredState!.questions[0]?.state,
      "finished",
      "the re-answered Question still holds a finished answer",
    );
    equal(
      reAnsweredState!.questionsDone,
      1,
      "the re-answer leaves the Question answered and does not skip the next Question",
    );

    const sessionTwo = await startSession(
      organizationId,
      {
        questionKey: q2.key,
        origin: "examinee",
        employeeId: employee,
        assessmentId: lifecycle.assessmentId,
        assessmentAttemptNumber: 1,
      },
      engineOptions(at(20)),
    );
    equal(sessionTwo.timeLimitSeconds, 580, "the second Session carries the remaining Attempt seconds");
    await submitTurn(
      organizationId,
      sessionTwo.id,
      { selectedOptionIds: wrongOptionIds(q2), timeSpentMs: 1000 },
      engineOptions(at(30)),
    );
    await finishSession(organizationId, sessionTwo.id, engineOptions(at(30)));

    const beforeSubmit = await buildAssessmentAttemptState({
      organizationId,
      assessmentId: lifecycle.assessmentId,
      employeeId: employee,
      now: at(40),
    });
    assert(beforeSubmit !== null, "the finished Attempt state is readable");
    equal(beforeSubmit!.questionsDone, 2, "both Questions are done");
    equal(beforeSubmit!.unansweredCount, 0, "no Question is unanswered");
    equal(beforeSubmit!.submitEligible, true, "Submit is eligible after the last Question");
    equal(beforeSubmit!.remainingSeconds, 560, "the clock keeps running across the Questions");
    const submitted = await submitAttempt({
      organizationId,
      assessmentId: lifecycle.assessmentId,
      employeeId: employee,
      attemptNumber: 1,
      now: at(50),
    });
    equal(submitted.status, "submitted", "explicit Submit completes the Attempt");
    equal(submitted.submissionReason, "employee", "the Attempt records the employee reason");
    equal(submitted.submittedAt, at(50), "the Attempt records its completion time");
    const repeated = await submitAttempt({
      organizationId,
      assessmentId: lifecycle.assessmentId,
      employeeId: employee,
      attemptNumber: 1,
      now: at(60),
    });
    equal(repeated.submittedAt, at(50), "a repeat Submit is an idempotent no-op");

    const attemptOneResult = await buildAssessmentAttemptResultInput({
      organizationId,
      assessmentId: lifecycle.assessmentId,
      employeeId: employee,
      attemptNumber: 1,
      now: at(60),
    });
    assert(attemptOneResult !== null, "the report input is readable");
    equal(attemptOneResult!.result.resultState, "completed", "the Attempt result is derived on read");
    equal(attemptOneResult!.result.score, 50, "(100 + 0) / 2 = 50 with one wrong MCQ counted as 0");
    assert(attemptOneResult!.result.zeroFlag, "the wrong Question sets the zero flag");
    equal(attemptOneResult!.finalScore, 50, "the Final Score equals the only finished Attempt");
    equal(attemptOneResult!.finalScoreContext.attemptsUsed, 1, "one finished Attempt is counted");
    equal(attemptOneResult!.finalScoreContext.sourceAttemptNumber, 1, "the source Attempt is Attempt 1");
    equal(attemptOneResult!.attemptScores.length, 1, "the report input lists the finished Attempt's score");
    equal(attemptOneResult!.cohort.length, 0, "no peers exist yet");
    equal(attemptOneResult!.viewAttemptsHref, `/employee/assessments?expanded=${lifecycle.assessmentId}#assessment-${lifecycle.assessmentId}`, "View Attempts targets the expanded list");

    const retake = await startAttempt({
      organizationId,
      assessmentId: lifecycle.assessmentId,
      employeeId: employee,
      now: at(100),
    });
    assert(retake.created, "a Retake starts a new Attempt");
    equal(retake.attempt.attemptNumber, 2, "the Retake is Attempt 2");
    equal(retake.attempt.status, "in_progress", "the new Attempt is in progress");
    equal(retake.attempt.deadlineAt, at(700), "the new Attempt gets a fresh deadline");
    await startAndFinishMcq({
      organizationId,
      employeeId: employee,
      assessmentId: lifecycle.assessmentId,
      question: q1,
      correct: true,
      now: at(110),
    });
    await startAndFinishMcq({
      organizationId,
      employeeId: employee,
      assessmentId: lifecycle.assessmentId,
      question: q2,
      correct: true,
      now: at(120),
    });
    await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: lifecycle.assessmentId,
      employeeId: employee,
      attemptNumber: 2,
      now: at(130),
    });
    const afterRetake = await buildEmployeeAssessmentsList({
      organizationId,
      employeeId: employee,
      now: at(140),
    });
    const lifecycleRow = afterRetake.find((row) => row.assessmentId === lifecycle.assessmentId);
    assert(lifecycleRow !== undefined, "the Assessment row is listed");
    equal(lifecycleRow!.state, "completed", "the row is completed after two finished Attempts");
    equal(lifecycleRow!.attemptsUsed, 2, "two finished Attempts are used");
    equal(lifecycleRow!.remainingAttempts, 0, "the Attempt Policy maximum is reached");
    equal(lifecycleRow!.finalScore, 100, "Highest counts: Final Score is 100 from Attempt 2");
    equal(lifecycleRow!.finalScoreContext.sourceAttemptNumber, 2, "the Final Score names its source Attempt");
    equal(lifecycleRow!.attempts.length, 2, "both Attempts are listed");
    equal(lifecycleRow!.attempts[0]!.score, 50, "Attempt 1 keeps its own score");
    equal(lifecycleRow!.attempts[1]!.score, 100, "Attempt 2 keeps its own score");
    equal(lifecycleRow!.canRetake, false, "no Retake is offered once Attempts are exhausted");
    await expectEngineError(
      () =>
        startAttempt({
          organizationId,
          assessmentId: lifecycle.assessmentId,
          employeeId: employee,
          now: at(150),
        }),
      "ATTEMPT_LIMIT_REACHED",
      "a Retake while attempts are exhausted is refused",
    );

    console.log("the deadline auto-submits, abandons zero-Turn work and records Turn work");
    const deadlineAssessment = await publishAssessmentWith("Attempt deadline", {
      questions: [q1, q2],
      employeeIds: [employee],
      maxAttempts: 3,
      aggregation: "latest",
      timeLimitSeconds: 300,
    });
    const deadlineAttempt = await startAttempt({
      organizationId,
      assessmentId: deadlineAssessment.assessmentId,
      employeeId: employee,
      now: at(0),
    });
    const lateQ1 = await startSession(
      organizationId,
      {
        questionKey: q1.key,
        origin: "examinee",
        employeeId: employee,
        assessmentId: deadlineAssessment.assessmentId,
      },
      engineOptions(at(290)),
    );
    equal(lateQ1.timeLimitSeconds, 10, "a Session near the deadline carries only the remaining seconds");
    await submitTurn(
      organizationId,
      lateQ1.id,
      { selectedOptionIds: correctOptionIds(q1), timeSpentMs: 1000 },
      engineOptions(at(291)),
    );
    await finishSession(organizationId, lateQ1.id, engineOptions(at(291)));
    const lateQ2 = await startSession(
      organizationId,
      {
        questionKey: q2.key,
        origin: "examinee",
        employeeId: employee,
        assessmentId: deadlineAssessment.assessmentId,
      },
      engineOptions(at(295)),
    );
    equal(lateQ2.timeLimitSeconds, 5, "the second Session carries the last remaining seconds");
    await reconcileDueAttempts({
      organizationId,
      attemptIds: [deadlineAttempt.attempt.id],
      now: at(301),
      finalizeSession: engineSessionFinaliser,
      scorePendingSessions: engineAttemptScorer,
      engineOptions: engineOptions(at(301)),
    });
    const expiredAttempt = await getAssessmentAttemptByNumber(
      organizationId,
      deadlineAssessment.assessmentId,
      employee,
      1,
    );
    equal(expiredAttempt?.status, "submitted", "the expired Attempt auto-submits");
    equal(expiredAttempt?.submissionReason, "time_limit", "auto-submit records the time-limit reason");
    const [lateQ2Row] = await getDb().select().from(schema.sessions).where(eq(schema.sessions.id, lateQ2.id));
    equal(lateQ2Row.status, "abandoned", "a zero-Turn Session at expiry is abandoned");
    const [lateQ1Row] = await getDb().select().from(schema.sessions).where(eq(schema.sessions.id, lateQ1.id));
    equal(lateQ1Row.status, "finished", "the finished Session stays a finished Session");
    const [lateQ1Record] = await getDb().select().from(schema.attempts).where(eq(schema.attempts.sessionId, lateQ1.id));
    equal(lateQ1Record?.status, "scored", "deadline auto-submit scores the pending finished Question once (#366)");
    equal(lateQ1Record?.weightedTotal, 100, "the auto-submitted Multiple choice Question carries its answer-key score");
    const lateQ1EventCount = (await getSessionEvents(organizationId, lateQ1.id)).length;
    await reconcileDueAttempts({
      organizationId,
      attemptIds: [deadlineAttempt.attempt.id],
      now: at(302),
      finalizeSession: engineSessionFinaliser,
      scorePendingSessions: engineAttemptScorer,
      engineOptions: engineOptions(at(302)),
    });
    equal(
      (await getSessionEvents(organizationId, lateQ1.id)).length,
      lateQ1EventCount,
      "reconciling the auto-submitted Attempt never re-scores the Question (#366)",
    );
    const deadlineResult = await buildAssessmentAttemptResultInput({
      organizationId,
      assessmentId: deadlineAssessment.assessmentId,
      employeeId: employee,
      attemptNumber: 1,
      now: at(302),
    });
    assert(deadlineResult !== null, "the auto-submitted Attempt's report input is readable");
    equal(deadlineResult!.result.score, 50, "the unanswered Question counts 0 after auto-submit");
    equal(deadlineResult!.sessions.filter((session) => session.status === "abandoned").length, 1, "the abandoned Session is retained, not counted");

    // Attempt 2: a live Session with a Turn at the deadline becomes a judged Session
    // record and the Attempt auto-submits with `time_limit`.
    const turnAttempt = await startAttempt({
      organizationId,
      assessmentId: deadlineAssessment.assessmentId,
      employeeId: employee,
      now: at(310),
    });
    await startAndFinishMcq({
      organizationId,
      employeeId: employee,
      assessmentId: deadlineAssessment.assessmentId,
      question: q1,
      correct: true,
      now: at(320),
    });
    const liveQ2 = await startSession(
      organizationId,
      {
        questionKey: q2.key,
        origin: "examinee",
        employeeId: employee,
        assessmentId: deadlineAssessment.assessmentId,
      },
      engineOptions(at(330)),
    );
    await submitTurn(
      organizationId,
      liveQ2.id,
      { selectedOptionIds: correctOptionIds(q2), timeSpentMs: 1000 },
      engineOptions(at(340)),
    );
    const afterDeadline = await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: deadlineAssessment.assessmentId,
      employeeId: employee,
      attemptNumber: 2,
      now: at(700),
    });
    equal(afterDeadline.status, "submitted", "a Submit past the deadline still completes the Attempt");
    equal(afterDeadline.submissionReason, "time_limit", "a Submit past the deadline records time_limit");
    const [expiredWithTurn] = await getDb().select().from(schema.sessions).where(eq(schema.sessions.id, liveQ2.id));
    equal(expiredWithTurn.status, "expired", "a live Session with a Turn expires into a Session record");
    const expiredWithTurnAttempt = await getDb()
      .select()
      .from(schema.attempts)
      .where(eq(schema.attempts.sessionId, liveQ2.id));
    equal(expiredWithTurnAttempt.length, 1, "the expired Session with a Turn keeps its judged outcome");
    equal(expiredWithTurnAttempt[0]?.status, "scored", "the expired Multiple choice outcome is scored");
    const turnResult = await buildAssessmentAttemptResultInput({
      organizationId,
      assessmentId: deadlineAssessment.assessmentId,
      employeeId: employee,
      attemptNumber: 2,
      now: at(701),
    });
    equal(turnResult?.result.score, 100, "the Turn work counts in the expired Attempt's result");

    // Attempt 3: starting a Session past the deadline is refused server-side.
    const thirdAttempt = await startAttempt({
      organizationId,
      assessmentId: deadlineAssessment.assessmentId,
      employeeId: employee,
      now: at(710),
    });
    equal(thirdAttempt.attempt.attemptNumber, 3, "the deadline assessment still had Attempt 3 available");
    await expectEngineError(
      () =>
        startSession(
          organizationId,
          {
            questionKey: q1.key,
            origin: "examinee",
            employeeId: employee,
            assessmentId: deadlineAssessment.assessmentId,
          },
          engineOptions(at(1010)),
        ),
      "ATTEMPT_DEADLINE_PASSED",
      "starting a Session after the Attempt deadline is refused",
    );
    const autoSubmitted = await getAssessmentAttemptByNumber(
      organizationId,
      deadlineAssessment.assessmentId,
      employee,
      3,
    );
    equal(autoSubmitted?.submissionReason, "time_limit", "the refused late start auto-submitted the Attempt");

    console.log("Explicit early Submit settles live Sessions before marking the Attempt submitted (#420)");
    const settleEmployee = await newEmployee("Early submit");
    const settlementAssessment = await publishAssessmentWith("Early submit settlement", {
      questions: [q1, q2],
      employeeIds: [settleEmployee],
      maxAttempts: 2,
      aggregation: "highest",
      timeLimitSeconds: 600,
    });
    const settlementAttempt = await startAttempt({
      organizationId,
      assessmentId: settlementAssessment.assessmentId,
      employeeId: settleEmployee,
      now: at(0),
    });
    const liveTurnQ1 = await startSession(
      organizationId,
      {
        questionKey: q1.key,
        origin: "examinee",
        employeeId: settleEmployee,
        assessmentId: settlementAssessment.assessmentId,
      },
      engineOptions(at(5)),
    );
    await submitTurn(
      organizationId,
      liveTurnQ1.id,
      { selectedOptionIds: correctOptionIds(q1), timeSpentMs: 1000 },
      engineOptions(at(6)),
    );
    const liveZeroQ2 = await startSession(
      organizationId,
      {
        questionKey: q2.key,
        origin: "examinee",
        employeeId: settleEmployee,
        assessmentId: settlementAssessment.assessmentId,
      },
      engineOptions(at(7)),
    );
    equal(liveZeroQ2.timeLimitSeconds, 593, "the second live Session runs inside the same Attempt clock");
    const settledEarly = await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: settlementAssessment.assessmentId,
      employeeId: settleEmployee,
      attemptNumber: 1,
      now: at(10),
    });
    equal(settledEarly.status, "submitted", "an early Submit completes the Attempt before its deadline");
    equal(settledEarly.submissionReason, "employee", "an early Submit records the employee reason");
    equal(settledEarly.submittedAt, at(10), "an early Submit records its completion instant");
    const [liveTurnQ1Row] = await getDb().select().from(schema.sessions).where(eq(schema.sessions.id, liveTurnQ1.id));
    equal(liveTurnQ1Row?.status, "finished", "a live Session with Turns is finished before Submit");
    const [liveZeroQ2Row] = await getDb().select().from(schema.sessions).where(eq(schema.sessions.id, liveZeroQ2.id));
    equal(liveZeroQ2Row?.status, "abandoned", "a live zero-Turn Session is abandoned before Submit");
    const liveTurnQ1Records = await getDb().select().from(schema.attempts).where(eq(schema.attempts.sessionId, liveTurnQ1.id));
    equal(liveTurnQ1Records.length, 1, "the finished live Session creates its pending Session record");
    equal(liveTurnQ1Records[0]?.status, "scored", "the settled Session record is scored once at Submit");
    equal(liveTurnQ1Records[0]?.weightedTotal, 100, "the settled Multiple choice answer scores its key");
    const liveZeroQ2Records = await getDb().select().from(schema.attempts).where(eq(schema.attempts.sessionId, liveZeroQ2.id));
    equal(liveZeroQ2Records.length, 0, "the abandoned zero-Turn Session creates no Session record");
    const settledEarlyResult = await buildAssessmentAttemptResultInput({
      organizationId,
      assessmentId: settlementAssessment.assessmentId,
      employeeId: settleEmployee,
      attemptNumber: 1,
      now: at(11),
    });
    assert(settledEarlyResult !== null, "the early-submitted Attempt result is readable");
    equal(settledEarlyResult!.result.score, 50, "the unanswered Question counts 0 under the 0-rule");
    assert(settledEarlyResult!.result.zeroFlag, "the unanswered Question sets the zero flag");
    assert(
      settledEarlyResult!.result.countedAsZeroQuestionIds.includes(q2.id),
      "the unanswered Question is the counted-as-zero Question",
    );
    const [settlementListRow] = (await buildEmployeeAssessmentsList({
      organizationId,
      employeeId: settleEmployee,
      now: at(12),
    })).filter((row) => row.assessmentId === settlementAssessment.assessmentId);
    assert(settlementListRow !== undefined, "the early-submitted Assessment is listed");
    equal(settlementListRow!.attemptsUsed, 1, "an early Submit consumes one Attempt under the Attempt Policy");
    equal(settlementListRow!.state, "completed", "the early-submitted Assessment reads completed");
    const earlyQ1EventCount = (await getSessionEvents(organizationId, liveTurnQ1.id)).length;
    await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: settlementAssessment.assessmentId,
      employeeId: settleEmployee,
      attemptNumber: 1,
      now: at(13),
    });
    equal(
      (await getSessionEvents(organizationId, liveTurnQ1.id)).length,
      earlyQ1EventCount,
      "a repeat Submit after an early Submit never re-scores the settled Session",
    );
    const nextAfterEarly = await startAttempt({
      organizationId,
      assessmentId: settlementAssessment.assessmentId,
      employeeId: settleEmployee,
      now: at(20),
    });
    equal(nextAfterEarly.attempt.attemptNumber, 2, "the next Attempt is numbered 2 after an early Submit");
    assert(
      nextAfterEarly.attempt.id !== settlementAttempt.attempt.id,
      "an early Submit finishes the Attempt and consumes one under the Attempt Policy",
    );
    // Leave the free Attempt in progress; the following aggregation scenarios use
    // their own Assessments and employees.
    void nextAfterEarly;

    console.log("Final Score per aggregation policy");
    const aggregationScores: Record<string, number | null> = {};
    for (const aggregation of ["first", "latest", "highest", "average"] as const) {
      const aggregationAssessment = await publishAssessmentWith(`Aggregation ${aggregation}`, {
        questions: [q1, q2],
        employeeIds: [employee],
        maxAttempts: 4,
        aggregation,
        timeLimitSeconds: 600,
      });
      const results = [
        { q1: true, q2: true },
        { q1: true, q2: false },
        { q1: false, q2: false },
      ];
      for (const [index, pattern] of results.entries()) {
        const startedAttempt = await startAttempt({
          organizationId,
          assessmentId: aggregationAssessment.assessmentId,
          employeeId: employee,
          now: at(0),
        });
        equal(startedAttempt.attempt.attemptNumber, index + 1, `${aggregation}: Attempt ${index + 1} is numbered in order`);
        await startAndFinishMcq({
          organizationId,
          employeeId: employee,
          assessmentId: aggregationAssessment.assessmentId,
          question: q1,
          correct: pattern.q1,
          now: at(10),
        });
        await startAndFinishMcq({
          organizationId,
          employeeId: employee,
          assessmentId: aggregationAssessment.assessmentId,
          question: q2,
          correct: pattern.q2,
          now: at(20),
        });
        await submitAssessmentAttemptWithSessions({
          organizationId,
          assessmentId: aggregationAssessment.assessmentId,
          employeeId: employee,
          attemptNumber: index + 1,
          now: at(30),
        });
      }
      const row = (await buildEmployeeAssessmentsList({ organizationId, employeeId: employee, now: at(40) })).find(
        (entry) => entry.assessmentId === aggregationAssessment.assessmentId,
      );
      assert(row !== undefined, `${aggregation}: the Assessment row is listed`);
      aggregationScores[aggregation] = row!.finalScore;
      equal(row!.attemptsUsed, 3, `${aggregation}: three finished Attempts are used`);
      if (aggregation === "first") {
        equal(row!.finalScore, 100, "first: the first Attempt's 100 counts");
        equal(row!.finalScoreContext.sourceAttemptNumber, 1, "first: the source is Attempt 1");
      } else if (aggregation === "latest") {
        equal(row!.finalScore, 0, "latest: the latest Attempt's 0 counts");
        equal(row!.finalScoreContext.sourceAttemptNumber, 3, "latest: the source is Attempt 3");
      } else if (aggregation === "highest") {
        equal(row!.finalScore, 100, "highest: the highest Attempt's 100 counts");
        equal(row!.finalScoreContext.sourceAttemptNumber, 1, "highest: the source is Attempt 1");
      } else {
        equal(row!.finalScore, 50, "average: (100 + 50 + 0) / 3 = 50");
        equal(row!.finalScoreContext.sourceAttemptNumber, null, "average: no single source Attempt");
      }
    }
    equal(aggregationScores.first, 100, "the first aggregation is recorded");
    equal(aggregationScores.latest, 0, "the latest aggregation is recorded");

    console.log("a republish mid-Attempt keeps the pinned version and does not reset used Attempts");
    const repro = await publishAssessmentWith("Attempt republish", {
      questions: [q1],
      employeeIds: [employee],
      maxAttempts: 2,
      aggregation: "highest",
      timeLimitSeconds: 600,
    });
    const reproAttempt = await startAttempt({
      organizationId,
      assessmentId: repro.assessmentId,
      employeeId: employee,
      now: at(0),
    });
    await updateAssessmentDraft(organizationId, repro.assessmentId, {
      timeLimitSeconds: 1200,
      weights: { output: 100, prompt: 0, token_efficiency: 0 },
    });
    const reproPublished = await publishAssessment(organizationId, repro.assessmentId, actor);
    if ("error" in reproPublished) throw new Error(`republish failed: ${reproPublished.error}`);
    assert(reproPublished.version.id !== repro.versionId, "republishing appends a new version");
    const pinnedSession = await startSession(
      organizationId,
      {
        questionKey: q1.key,
        origin: "examinee",
        employeeId: employee,
        assessmentId: repro.assessmentId,
      },
      engineOptions(at(10)),
    );
    equal(pinnedSession.assessmentVersionId, repro.versionId, "the in-progress Attempt keeps its pinned version");
    equal(pinnedSession.timeLimitSeconds, 590, "the Session uses the pinned version's remaining Attempt time");
    await submitTurn(
      organizationId,
      pinnedSession.id,
      { selectedOptionIds: correctOptionIds(q1), timeSpentMs: 1000 },
      engineOptions(at(20)),
    );
    await finishSession(organizationId, pinnedSession.id, engineOptions(at(20)));
    await submitAttempt({ organizationId, assessmentId: repro.assessmentId, employeeId: employee, attemptNumber: 1, now: at(30) });
    const reproRetake = await startAttempt({
      organizationId,
      assessmentId: repro.assessmentId,
      employeeId: employee,
      now: at(40),
    });
    equal(reproRetake.attempt.attemptNumber, 2, "the republish did not reset used Attempts");
    equal(reproRetake.attempt.assessmentVersionId, reproPublished.version.id, "the retake pins the latest published version");
    equal(reproRetake.attempt.deadlineAt, at(1240), "the retake uses the republished 20-minute limit");

    console.log("the Ready gate inside an Attempt keeps the Attempt resumable and the clock running");
    const readyGate = await publishAssessmentWith("Attempt Ready gate", {
      questions: [q1, q2],
      employeeIds: [employee],
      maxAttempts: 1,
      aggregation: "highest",
      timeLimitSeconds: 600,
    });
    const readyAttempt = await startAttempt({
      organizationId,
      assessmentId: readyGate.assessmentId,
      employeeId: employee,
      now: at(0),
    });
    await startAndFinishMcq({
      organizationId,
      employeeId: employee,
      assessmentId: readyGate.assessmentId,
      question: q1,
      correct: true,
      now: at(10),
    });
    await updateQuestion(organizationId, q2.key, { archived: true });
    const blockedState = await buildAssessmentAttemptState({
      organizationId,
      assessmentId: readyGate.assessmentId,
      employeeId: employee,
      attemptNumber: 1,
      now: at(20),
    });
    equal(blockedState?.questions[1]?.state, "unavailable", "a Question that dropped out of Ready reads unavailable");
    equal(blockedState?.questions[1]?.canOpen, false, "a dropped-Ready Question cannot be opened");
    equal(blockedState?.status, "in_progress", "the Attempt stays in progress");
    await expectEngineError(
      () =>
        startSession(
          organizationId,
          {
            questionKey: q2.key,
            origin: "examinee",
            employeeId: employee,
            assessmentId: readyGate.assessmentId,
          },
          engineOptions(at(30)),
        ),
      "NOT_READY",
      "a Question that dropped out of Ready refuses a new Session",
    );
    await updateQuestion(organizationId, q2.key, { archived: false });
    const restoredSession = await startSession(
      organizationId,
      {
        questionKey: q2.key,
        origin: "examinee",
        employeeId: employee,
        assessmentId: readyGate.assessmentId,
      },
      engineOptions(at(120)),
    );
    equal(restoredSession.timeLimitSeconds, 480, "the deadline kept running while the Question was unavailable");
    await submitTurn(
      organizationId,
      restoredSession.id,
      { selectedOptionIds: correctOptionIds(q2), timeSpentMs: 1000 },
      engineOptions(at(120)),
    );
    await finishSession(organizationId, restoredSession.id, engineOptions(at(121)));
    const readyAttemptAfter = await getAssessmentAttemptByNumber(
      organizationId,
      readyGate.assessmentId,
      employee,
      1,
    );
    equal(readyAttemptAfter?.id, readyAttempt.attempt.id, "the same Attempt resumed after Ready was restored");

    console.log("employee list, entry, home, monitoring and Preview exclusion");
    const readEmployee = await newEmployee("Read");
    const readAssessment = await publishAssessmentWith("Attempt read models", {
      questions: [q1],
      employeeIds: [readEmployee],
      maxAttempts: 2,
      aggregation: "highest",
      timeLimitSeconds: 600,
      dueDate: "2026-12-11",
    });
    const initialList = await buildEmployeeAssessmentsList({
      organizationId,
      employeeId: readEmployee,
      now: at(0),
    });
    const initialRow = initialList.find((row) => row.assessmentId === readAssessment.assessmentId);
    assert(initialRow !== undefined, "a delivered Assessment is listed before any Attempt");
    equal(initialRow!.state, "not_started", "a delivered Assessment with no Attempt is not started");
    equal(initialRow!.questionsDone, 0, "no Question is done before starting");
    equal(initialRow!.dueDateStatus, "overdue", "the due date is display-only and overdue");
    equal(initialRow!.dueDateLabel, "Due 3 days ago", "the overdue row reads 'Due 3 days ago'");
    equal(initialRow!.canStart, true, "an overdue Assessment still allows Start");
    equal(initialRow!.entryHref, `/employee/assessments/${readAssessment.assessmentId}`, "the entry route is pinned");
    const initialEntry = await buildAssessmentAttemptEntry({
      organizationId,
      assessmentId: readAssessment.assessmentId,
      employeeId: readEmployee,
      now: at(0),
    });
    equal(initialEntry?.nextAction, "start", "the entry offers Start");
    equal(initialEntry?.state, null, "the entry has no Attempt state before starting");
    const initialHome = await buildEmployeeHomeData({ organizationId, employeeId: readEmployee, now: at(0) });
    equal(initialHome.outstanding.length, 1, "the home lists the outstanding Assessment");
    equal(initialHome.completed.length, 0, "the home lists no completed Assessment yet");
    equal(initialHome.nextWork?.kind, "start_attempt", "next work is the not-started Assessment");
    equal(initialHome.courseLibraryHref, "/employee/course-library", "the home links the Course Library");

    const readAttempt = await startOrResumeAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: readAssessment.assessmentId,
      employeeId: readEmployee,
      now: at(0),
      engineOptions: engineOptions(at(0)),
    });
    const liveSession = await startSession(
      organizationId,
      {
        questionKey: q1.key,
        origin: "examinee",
        employeeId: readEmployee,
        assessmentId: readAssessment.assessmentId,
      },
      engineOptions(at(5)),
    );
    const liveList = await buildEmployeeAssessmentsList({
      organizationId,
      employeeId: readEmployee,
      now: at(6),
    });
    const liveRow = liveList.find((row) => row.assessmentId === readAssessment.assessmentId);
    equal(liveRow?.state, "in_progress", "a started Attempt puts the row in progress");
    equal(liveRow?.liveSessionId, liveSession.id, "the row exposes the live Session");
    equal(liveRow?.currentAttemptId, readAttempt.attempt.id, "the row exposes the current Attempt");
    equal(liveRow?.liveQuestionKey, q1.key, "the row exposes the live Question");
    equal(liveRow?.currentQuestionKey, q1.key, "the row exposes the current Question");
    equal(liveRow?.questionsTotal, 1, "the row shows Questions done of N");
    const liveHome = await buildEmployeeHomeData({ organizationId, employeeId: readEmployee, now: at(6) });
    equal(liveHome.nextWork?.kind, "resume_session", "next work resumes the live Session");
    equal(liveHome.nextWork?.questionKey, q1.key, "next work names the live Question");
    equal(
      liveHome.nextWork?.href,
      `/employee/questions/${q1.key}?assessmentId=${readAssessment.assessmentId}&attempt=1`,
      "next work targets the Attempt-aware take route",
    );
    const liveEntry = await buildAssessmentAttemptEntry({
      organizationId,
      assessmentId: readAssessment.assessmentId,
      employeeId: readEmployee,
      now: at(6),
    });
    equal(liveEntry?.nextAction, "resume", "the entry offers Resume while an Attempt is in progress");
    equal(liveEntry?.state?.liveSessionId, liveSession.id, "the entry state carries the live Session");

    // Preview Runs never count as started work.
    const previewTimestamp = at(7);
    await getDb()
      .insert(schema.sessions)
      .values({
        organizationId,
        questionId: q1.id,
        assessmentId: readAssessment.assessmentId,
        origin: "preview",
        status: "active",
        timeLimitSeconds: 600,
        startedAt: previewTimestamp,
        createdAt: previewTimestamp,
      });
    const monitoring = await loadAssessmentMonitoringCounts(organizationId, [readAssessment.assessmentId]);
    const counts = monitoring.get(readAssessment.assessmentId);
    equal(counts?.startedCount, 1, "a Preview Run never counts in Started");
    equal(counts?.inProgressAttempts, 1, "one Attempt is in progress");
    equal(counts?.submittedAttempts, 0, "no Attempt is submitted yet");
    equal(counts?.submittedEmployeeCount, 0, "no employee has a submitted Attempt yet");
    equal(counts?.previewRunCount, 1, "the Preview Run is reported separately");
    const adminRow = (await listAssessments(organizationId)).find(
      (row) => row.id === readAssessment.assessmentId,
    );
    equal(adminRow?.startedCount, 1, "the admin list uses the real Started count");
    equal(adminRow?.inProgressAttempts, 1, "the admin list reports in-progress Attempts");
    equal(adminRow?.submittedEmployeeCount, 0, "the admin list carries the distinct submitted-employee count (#415)");
    equal(adminRow?.previewRunCount, 1, "the admin list reports Preview Runs separately");

    // Finish the read-model Assessment's live Attempt so its Question is free for the
    // cohort Assessment (one active examinee Session per Question).
    await submitTurn(
      organizationId,
      liveSession.id,
      { selectedOptionIds: correctOptionIds(q1), timeSpentMs: 1000 },
      engineOptions(at(8)),
    );
    await finishSession(organizationId, liveSession.id, engineOptions(at(8)));
    await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: readAssessment.assessmentId,
      employeeId: readEmployee,
      attemptNumber: 1,
      now: at(9),
    });
    const submittedMonitoring = await loadAssessmentMonitoringCounts(organizationId, [
      readAssessment.assessmentId,
    ]);
    const submittedCounts = submittedMonitoring.get(readAssessment.assessmentId);
    equal(submittedCounts?.submittedAttempts, 1, "one Attempt is submitted");
    equal(submittedCounts?.submittedEmployeeCount, 1, "one distinct employee has a submitted Attempt (#415)");
    const submittedAdminRow = (await listAssessments(organizationId)).find(
      (row) => row.id === readAssessment.assessmentId,
    );
    equal(submittedAdminRow?.submittedAttempts, 1, "the admin list reports the submitted Attempt count");
    equal(submittedAdminRow?.submittedEmployeeCount, 1, "the admin list reports one submitting employee");

    // A second submitted Attempt by the same employee is another Attempt, not another employee.
    await startAttempt({
      organizationId,
      assessmentId: readAssessment.assessmentId,
      employeeId: readEmployee,
      now: at(10),
    });
    await startAndFinishMcq({
      organizationId,
      employeeId: readEmployee,
      assessmentId: readAssessment.assessmentId,
      question: q1,
      correct: true,
      now: at(11),
      attemptNumber: 2,
    });
    await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: readAssessment.assessmentId,
      employeeId: readEmployee,
      attemptNumber: 2,
      now: at(12),
    });
    const twiceMonitoring = await loadAssessmentMonitoringCounts(organizationId, [
      readAssessment.assessmentId,
    ]);
    const twiceCounts = twiceMonitoring.get(readAssessment.assessmentId);
    equal(twiceCounts?.submittedAttempts, 2, "two submitted Attempts are counted as Attempts");
    equal(twiceCounts?.submittedEmployeeCount, 1, "the Submission employee count stays distinct (#415)");
    const twiceAdminRow = (await listAssessments(organizationId)).find(
      (row) => row.id === readAssessment.assessmentId,
    );
    equal(twiceAdminRow?.submittedAttempts, 2, "the admin list keeps the Attempt count separate");
    equal(twiceAdminRow?.submittedEmployeeCount, 1, "the admin list keeps the distinct employee count");

    // A peer's completed Attempt at the same version enters the cohort; self is excluded.
    const peerEmployee = await newEmployee("Peer");
    const cohortAssessment = await publishAssessmentWith("Attempt cohort", {
      questions: [q1],
      employeeIds: [readEmployee, peerEmployee],
      maxAttempts: 2,
      aggregation: "highest",
      timeLimitSeconds: 600,
    });
    await startAttempt({
      organizationId,
      assessmentId: cohortAssessment.assessmentId,
      employeeId: readEmployee,
      now: at(0),
    });
    await startAndFinishMcq({
      organizationId,
      employeeId: readEmployee,
      assessmentId: cohortAssessment.assessmentId,
      question: q1,
      correct: true,
      now: at(5),
    });
    await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: cohortAssessment.assessmentId,
      employeeId: readEmployee,
      attemptNumber: 1,
      now: at(10),
    });
    await startAttempt({
      organizationId,
      assessmentId: cohortAssessment.assessmentId,
      employeeId: peerEmployee,
      now: at(0),
    });
    await startAndFinishMcq({
      organizationId,
      employeeId: peerEmployee,
      assessmentId: cohortAssessment.assessmentId,
      question: q1,
      correct: false,
      now: at(5),
    });
    await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: cohortAssessment.assessmentId,
      employeeId: peerEmployee,
      attemptNumber: 1,
      now: at(10),
    });
    const peerInput = await buildAssessmentAttemptResultInput({
      organizationId,
      assessmentId: cohortAssessment.assessmentId,
      employeeId: readEmployee,
      attemptNumber: 1,
      now: at(20),
    });
    equal(peerInput?.cohort.length, 1, "the peer's same-version Attempt enters the cohort");
    equal(peerInput?.cohort[0]?.employeeId, peerEmployee, "the cohort excludes the viewed employee");
    equal(peerInput?.cohort[0]?.score, 0, "the cohort uses the same 0-rule");
    equal(peerInput?.result.score, 100, "the viewed canonical result carries its equal-question@1 score");
    equal(peerInput?.result.questions[0]?.value, 100, "the canonical result carries the per-question contribution");
    equal(peerInput?.result.dimensionScores.multipleChoice, 100, "the viewed dimension score comes from the result module");
    equal(
      peerInput?.cohort[0]?.dimensionScores?.multipleChoice,
      0,
      "the peer cohort dimension score uses the same result module",
    );
    equal(peerInput?.finalScore, 100, "the viewed employee's Final Score uses only their own Attempts");

    // The bare report route opens the latest Attempt; the entry offers View report after completion.
    const completedRow = (await buildEmployeeAssessmentsList({
      organizationId,
      employeeId: readEmployee,
      now: at(20),
    })).find((row) => row.assessmentId === cohortAssessment.assessmentId);
    equal(completedRow?.state, "completed", "the row is completed after Submit");
    equal(
      completedRow?.finalReportHref,
      `/employee/assessments/${cohortAssessment.assessmentId}/result?attempt=1`,
      "View report opens the per-Attempt report",
    );
    const bareBare = await buildAssessmentAttemptResultInput({
      organizationId,
      assessmentId: cohortAssessment.assessmentId,
      employeeId: readEmployee,
      now: at(20),
    });
    equal(bareBare?.attempt.attemptNumber, 1, "the bare report route opens the latest Attempt");
    equal(bareBare?.viewAttemptsHref, `/employee/assessments?expanded=${cohortAssessment.assessmentId}#assessment-${cohortAssessment.assessmentId}`, "the report links View Attempts");

    console.log("Attempt Question finish defers scoring to Submit assessment (#366)");
    const weightedQuestion = await getQuestionByKey(organizationId, "finance-vendor-invoice-audit");
    if (!weightedQuestion) throw new Error("The pilot seed needs its open-ended Single prompt Question.");
    const businessEmployee = (await listEmployees(organizationId)).find(
      (entry) => entry.functionId === weightedQuestion.functionId && entry.departmentId !== null,
    );
    if (!businessEmployee || businessEmployee.departmentId === null) {
      throw new Error("The pilot seed needs a Business Employee for the weighted Question.");
    }
    let weightedCounter = 0;
    const newWeightedEmployee = async (label: string): Promise<number> => {
      weightedCounter += 1;
      return insertEmployee(
        organizationId,
        `Attempt Weighted ${label}`,
        `attempt-weighted-${label.toLowerCase()}-${weightedCounter}@example.test`,
        businessEmployee.functionId,
        businessEmployee.departmentId,
        "Analyst",
      );
    };
    const weightedEmployee = await newWeightedEmployee("Deferred");
    const deferredAssessment = await publishAssessmentWith("Deferred scoring", {
      questions: [q1, weightedQuestion],
      employeeIds: [weightedEmployee],
      maxAttempts: 2,
      aggregation: "highest",
      timeLimitSeconds: 600,
    });
    const deferredAttempt = await startAttempt({
      organizationId,
      assessmentId: deferredAssessment.assessmentId,
      employeeId: weightedEmployee,
      now: at(0),
    });
    const finishCollector = collectingDispatcher();
    const mcqSession = await startSession(
      organizationId,
      {
        questionKey: q1.key,
        origin: "examinee",
        employeeId: weightedEmployee,
        assessmentId: deferredAssessment.assessmentId,
      },
      engineOptionsWith(at(1), finishCollector.dispatcher),
    );
    await submitTurn(
      organizationId,
      mcqSession.id,
      { selectedOptionIds: correctOptionIds(q1), timeSpentMs: 1000 },
      engineOptionsWith(at(2), finishCollector.dispatcher),
    );
    const mcqFinished = await finishSession(
      organizationId,
      mcqSession.id,
      engineOptionsWith(at(3), finishCollector.dispatcher),
    );
    equal(mcqFinished.status, "finished", "an Attempt Multiple choice Question finishes as a Session");
    equal(mcqFinished.result, null, "no score is fabricated at Attempt Question finish (#366)");
    equal(mcqFinished.judgeStatus, null, "no judge is pending at Attempt Question finish (#366)");
    equal(mcqFinished.attempt?.status, "pending", "the Session record is pending at Question finish (#366)");
    equal(mcqFinished.scoring, false, "a pending Session record is not scoring (#366)");
    equal(finishCollector.jobs.length, 0, "finishing an Attempt Multiple choice Question enqueues no judge job");
    const [mcqPendingRow] = await getDb().select().from(schema.attempts).where(eq(schema.attempts.sessionId, mcqSession.id));
    equal(mcqPendingRow?.status, "pending", "the Multiple choice Session record stores status pending");
    equal(mcqPendingRow?.resultJson, null, "the pending Session record stores no answer-key result");
    equal(mcqPendingRow?.weightedTotal, null, "the pending Session record stores no score");
    equal(
      JSON.parse(mcqPendingRow?.selectedOptions ?? "[]").join(","),
      correctOptionIds(q1).join(","),
      "the pending Session record stores the selected answer fields",
    );
    const [mcqPendingSessionRow] = await getDb().select().from(schema.sessions).where(eq(schema.sessions.id, mcqSession.id));
    equal(mcqPendingSessionRow?.resultJson, null, "the Session projection carries no result at finish");
    equal(mcqPendingSessionRow?.judgeStatus, null, "the Session projection carries no judge pending at finish");
    const mcqPendingEvents = await getSessionEvents(organizationId, mcqSession.id);
    const mcqTerminalEvent = mcqPendingEvents.at(-1);
    equal(mcqTerminalEvent?.kind, "session_finished", "the terminal Event records the Question finish");
    equal(mcqTerminalEvent?.payload.resultJson ?? null, null, "the terminal Event carries no result");
    equal(mcqTerminalEvent?.payload.judgeStatus ?? null, null, "the terminal Event carries no judge pending");
    assert(
      !mcqPendingEvents.some((event) =>
        ["judging_started", "judging_completed", "scoring_requested", "session_scored"].includes(event.kind),
      ),
      "no scoring or judging Event is recorded at Attempt Question finish",
    );
    const mcqPendingSnapshot = await getSessionProjectionSnapshot(organizationId, mcqSession.id);
    await rebuildSessionProjections(organizationId, mcqSession.id);
    equal(
      await getSessionProjectionSnapshot(organizationId, mcqSession.id),
      mcqPendingSnapshot,
      "the pending Attempt Session rebuilds byte-identically from its Event log",
    );

    const weightedPrompt = "Audit the vendor invoice pack and report every discrepancy with evidence.";
    const openSession = await startSession(
      organizationId,
      {
        questionKey: weightedQuestion.key,
        origin: "examinee",
        employeeId: weightedEmployee,
        assessmentId: deferredAssessment.assessmentId,
      },
      engineOptionsWith(at(10), finishCollector.dispatcher),
    );
    await submitTurn(
      organizationId,
      openSession.id,
      { examineeInput: weightedPrompt, timeSpentMs: 1000 },
      engineOptionsWith(at(11), finishCollector.dispatcher),
    );
    const openFinished = await finishSession(
      organizationId,
      openSession.id,
      engineOptionsWith(at(12), finishCollector.dispatcher),
    );
    equal(openFinished.status, "finished", "an Attempt Single prompt Question finishes as a Session");
    equal(openFinished.result, null, "the Single prompt Session stores no result at finish");
    equal(openFinished.judgeStatus, null, "the Single prompt Session records no judge pending at finish");
    equal(openFinished.attempt?.status, "pending", "the Single prompt Session record is pending at finish");
    equal(finishCollector.jobs.length, 0, "finishing an Attempt Single prompt Question enqueues no judge job");
    const [openPendingRow] = await getDb().select().from(schema.attempts).where(eq(schema.attempts.sessionId, openSession.id));
    equal(openPendingRow?.status, "pending", "the Single prompt Session record stores status pending");
    equal(openPendingRow?.promptText, weightedPrompt, "the pending Session record stores the prompt answer");
    equal(openPendingRow?.resultJson, null, "the pending Single prompt Session record stores no result");

    const beforeSubmitState = await buildAssessmentAttemptState({
      organizationId,
      assessmentId: deferredAssessment.assessmentId,
      employeeId: weightedEmployee,
      now: at(15),
    });
    equal(beforeSubmitState?.attemptId, deferredAttempt.attempt.id, "the state exposes this Attempt");
    equal(beforeSubmitState?.questionsDone, 2, "both Questions are done before Submit");
    equal(beforeSubmitState?.submitEligible, true, "Submit is eligible after the last Attempt Question");
    const beforeSubmitResult = await buildAssessmentAttemptResultInput({
      organizationId,
      assessmentId: deferredAssessment.assessmentId,
      employeeId: weightedEmployee,
      now: at(15),
      engineOptions: engineOptionsWith(at(15), finishCollector.dispatcher),
    });
    equal(beforeSubmitResult?.result.resultState, "in_progress", "no Attempt result exists before Submit");
    equal(finishCollector.jobs.length, 0, "reading the in-progress Attempt scores and enqueues nothing");

    const submitCollector = collectingDispatcher();
    const deferredSubmitted = await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: deferredAssessment.assessmentId,
      employeeId: weightedEmployee,
      attemptNumber: 1,
      now: at(20),
      engineOptions: engineOptionsWith(at(20), submitCollector.dispatcher),
    });
    equal(deferredSubmitted.status, "submitted", "explicit Submit completes the deferred Attempt");
    equal(submitCollector.jobs.length, 1, "Submit enqueues exactly one judge job for the weighted Question");
    const deferredJob = submitCollector.jobs[0];
    assert(deferredJob !== undefined, "the submit-time judge job is captured");
    equal(deferredJob!.metadata.sessionId, openSession.id, "the submit-time judge job is keyed by the weighted Session");
    equal(
      deferredJob!.metadata.attemptId,
      openPendingRow?.id,
      "the submit-time judge job carries the per-Question Session record id as before",
    );
    equal((deferredJob!.request as JudgeWorkerRequest).protocolVersion, 2, "the submit-time job is the existing protocol v2 request");
    equal(
      (deferredJob!.request as JudgeWorkerRequest).agentOutputs.length,
      weightedQuestion.nRuns,
      "the submit-time judge request carries every recorded Agent run",
    );
    const [mcqScoredRow] = await getDb().select().from(schema.attempts).where(eq(schema.attempts.sessionId, mcqSession.id));
    equal(mcqScoredRow?.status, "scored", "Submit scores the Multiple choice Session record synchronously");
    assert(mcqScoredRow?.resultJson !== null, "the scored Multiple choice Session record stores its result");
    equal(mcqScoredRow?.weightedTotal, 100, "the correct Multiple choice answer scores 100 at Submit");
    const [openScoringRow] = await getDb().select().from(schema.attempts).where(eq(schema.attempts.sessionId, openSession.id));
    equal(openScoringRow?.status, "scoring", "Submit moves the weighted Session record to scoring");
    equal(openScoringRow?.resultJson, null, "no weighted score is fabricated at Submit");
    const [openScoringSession] = await getDb().select().from(schema.sessions).where(eq(schema.sessions.id, openSession.id));
    equal(openScoringSession?.judgeStatus, "pending", "Submit sets the weighted Session judgeStatus pending");
    const mcqScoredEvents = await getSessionEvents(organizationId, mcqSession.id);
    assert(mcqScoredEvents.some((event) => event.kind === "session_scored"), "the Multiple choice score appends session_scored");
    const openScoringEvents = await getSessionEvents(organizationId, openSession.id);
    assert(
      openScoringEvents.some((event) => event.kind === "scoring_requested"),
      "the weighted judge dispatch appends scoring_requested",
    );
    const mcqScoredSnapshot = await getSessionProjectionSnapshot(organizationId, mcqSession.id);
    await rebuildSessionProjections(organizationId, mcqSession.id);
    equal(
      await getSessionProjectionSnapshot(organizationId, mcqSession.id),
      mcqScoredSnapshot,
      "the session_scored Multiple choice state rebuilds byte-identically from its Event log",
    );
    const openScoringSnapshot = await getSessionProjectionSnapshot(organizationId, openSession.id);
    await rebuildSessionProjections(organizationId, openSession.id);
    equal(
      await getSessionProjectionSnapshot(organizationId, openSession.id),
      openScoringSnapshot,
      "the scoring_requested weighted state rebuilds byte-identically from its Event log",
    );

    // Repeat Submit and an idempotent read reconciliation re-enqueue nothing and
    // never re-score the scored Question.
    const mcqEventCount = (await getSessionEvents(organizationId, mcqSession.id)).length;
    const openEventCount = (await getSessionEvents(organizationId, openSession.id)).length;
    await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: deferredAssessment.assessmentId,
      employeeId: weightedEmployee,
      attemptNumber: 1,
      now: at(21),
      engineOptions: engineOptionsWith(at(21), submitCollector.dispatcher),
    });
    equal(submitCollector.jobs.length, 1, "a repeat Submit enqueues no duplicate judge job");
    equal(
      (await getSessionEvents(organizationId, mcqSession.id)).length,
      mcqEventCount,
      "a repeat Submit does not re-score the Multiple choice Question",
    );
    equal(
      (await getSessionEvents(organizationId, openSession.id)).length,
      openEventCount,
      "a repeat Submit does not re-dispatch the weighted Question",
    );
    const repeatedResultRead = await buildAssessmentAttemptResultInput({
      organizationId,
      assessmentId: deferredAssessment.assessmentId,
      employeeId: weightedEmployee,
      attemptNumber: 1,
      now: at(22),
      engineOptions: engineOptionsWith(at(22), submitCollector.dispatcher),
    });
    equal(repeatedResultRead?.result.resultState, "scoring", "the submitted Attempt is scoring while the judge is pending");
    equal(repeatedResultRead?.result.score, null, "a scoring Attempt fabricates no figure");
    equal(submitCollector.jobs.length, 1, "read reconciliation does not re-enqueue a dispatched judge job");

    const openJudgeRun = perfectOpenEndedJudgeRun(
      weightedQuestion,
      (deferredJob!.request as JudgeWorkerRequest).agentOutputs,
    );
    await beginJudging(deferredJob!.metadata, engineOptionsWith(at(23), submitCollector.dispatcher));
    const openJudged = await applyJudgeOutcome(
      deferredJob!.metadata,
      openJudgeRun,
      engineOptionsWith(at(24), submitCollector.dispatcher),
    );
    equal(openJudged?.judgeStatus, "completed", "the existing applyJudgeOutcome path completes the weighted Session");
    equal(openJudged?.attempt?.status, "scored", "the weighted Session record moves to scored");
    equal(openJudged?.attempt?.weightedTotal, 100, "the weighted Question scores through the existing judge math");
    const deferredResult = await buildAssessmentAttemptResultInput({
      organizationId,
      assessmentId: deferredAssessment.assessmentId,
      employeeId: weightedEmployee,
      attemptNumber: 1,
      now: at(25),
      engineOptions: engineOptionsWith(at(25), submitCollector.dispatcher),
    });
    equal(deferredResult?.result.resultState, "completed", "the Attempt result completes once the judge lands");
    equal(deferredResult?.result.score, 100, "the Attempt result is the equal-question@1 mean of both scored Questions");
    equal(submitCollector.jobs.length, 1, "completing the judge enqueues no further jobs");
    const openJudgedSnapshot = await getSessionProjectionSnapshot(organizationId, openSession.id);
    await rebuildSessionProjections(organizationId, openSession.id);
    equal(
      await getSessionProjectionSnapshot(organizationId, openSession.id),
      openJudgedSnapshot,
      "the judged weighted Session rebuilds byte-identically from its Event log",
    );
    const mcqEventCountAfterJudge = (await getSessionEvents(organizationId, mcqSession.id)).length;
    await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: deferredAssessment.assessmentId,
      employeeId: weightedEmployee,
      attemptNumber: 1,
      now: at(26),
      engineOptions: engineOptionsWith(at(26), submitCollector.dispatcher),
    });
    equal(submitCollector.jobs.length, 1, "Submit after completion enqueues nothing");
    equal(
      (await getSessionEvents(organizationId, mcqSession.id)).length,
      mcqEventCountAfterJudge,
      "Submit after completion never re-scores the Multiple choice Question",
    );

    console.log("a failed submit-time dispatch leaves pending rows and is retried by reconciliation (#366)");
    const retryEmployee = await newWeightedEmployee("Retry");
    const retryAssessment = await publishAssessmentWith("Deferred scoring retry", {
      questions: [q1, weightedQuestion],
      employeeIds: [retryEmployee],
      maxAttempts: 1,
      aggregation: "highest",
      timeLimitSeconds: 600,
    });
    await startAttempt({
      organizationId,
      assessmentId: retryAssessment.assessmentId,
      employeeId: retryEmployee,
      now: at(100),
    });
    const retryMcqSession = await startSession(
      organizationId,
      {
        questionKey: q1.key,
        origin: "examinee",
        employeeId: retryEmployee,
        assessmentId: retryAssessment.assessmentId,
      },
      engineOptionsWith(at(101), finishCollector.dispatcher),
    );
    await submitTurn(
      organizationId,
      retryMcqSession.id,
      { selectedOptionIds: correctOptionIds(q1), timeSpentMs: 1000 },
      engineOptionsWith(at(102), finishCollector.dispatcher),
    );
    await finishSession(organizationId, retryMcqSession.id, engineOptionsWith(at(103), finishCollector.dispatcher));
    const retryOpenSession = await startSession(
      organizationId,
      {
        questionKey: weightedQuestion.key,
        origin: "examinee",
        employeeId: retryEmployee,
        assessmentId: retryAssessment.assessmentId,
      },
      engineOptionsWith(at(104), finishCollector.dispatcher),
    );
    await submitTurn(
      organizationId,
      retryOpenSession.id,
      { examineeInput: weightedPrompt, timeSpentMs: 1000 },
      engineOptionsWith(at(105), finishCollector.dispatcher),
    );
    await finishSession(organizationId, retryOpenSession.id, engineOptionsWith(at(106), finishCollector.dispatcher));
    const failedSubmit = await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: retryAssessment.assessmentId,
      employeeId: retryEmployee,
      attemptNumber: 1,
      now: at(110),
      engineOptions: engineOptionsWith(at(110), failingDispatcher()),
    });
    equal(failedSubmit.status, "submitted", "Submit still completes when the judge dispatch fails");
    const [retryMcqRow] = await getDb().select().from(schema.attempts).where(eq(schema.attempts.sessionId, retryMcqSession.id));
    equal(retryMcqRow?.status, "scored", "the Multiple choice Question is scored even when the weighted dispatch fails");
    const [retryOpenPendingRow] = await getDb().select().from(schema.attempts).where(eq(schema.attempts.sessionId, retryOpenSession.id));
    equal(retryOpenPendingRow?.status, "pending", "a failed judge dispatch leaves the weighted Session record pending");
    equal(retryOpenPendingRow?.resultJson, null, "the pending weighted Session record stores no result");
    const retryMcqEventCount = (await getSessionEvents(organizationId, retryMcqSession.id)).length;
    const retryPendingResult = await buildAssessmentAttemptResultInput({
      organizationId,
      assessmentId: retryAssessment.assessmentId,
      employeeId: retryEmployee,
      attemptNumber: 1,
      now: at(111),
      engineOptions: engineOptionsWith(at(111), submitCollector.dispatcher),
    });
    // Read reconciliation retries the pending weighted Question through the same
    // idempotent scoring port and enqueues its judge job.
    equal(submitCollector.jobs.length, 2, "read reconciliation retries the pending weighted dispatch exactly once");
    const retriedJob = submitCollector.jobs[1];
    equal(retriedJob?.metadata.sessionId, retryOpenSession.id, "the retried job belongs to the pending Session");
    equal(
      retriedJob?.metadata.attemptId,
      retryOpenPendingRow?.id,
      "the retried job carries the per-Question Session record id as before",
    );
    equal(retryPendingResult?.result.resultState, "scoring", "the retried weighted Question moves the Attempt to scoring");
    const [retryOpenScoringRow] = await getDb().select().from(schema.attempts).where(eq(schema.attempts.sessionId, retryOpenSession.id));
    equal(retryOpenScoringRow?.status, "scoring", "the retried pending Session record moves to scoring");
    equal(
      (await getSessionEvents(organizationId, retryMcqSession.id)).length,
      retryMcqEventCount,
      "read reconciliation does not re-score the already-scored Multiple choice Question",
    );
    const retryAgain = await buildAssessmentAttemptResultInput({
      organizationId,
      assessmentId: retryAssessment.assessmentId,
      employeeId: retryEmployee,
      attemptNumber: 1,
      now: at(112),
      engineOptions: engineOptionsWith(at(112), submitCollector.dispatcher),
    });
    equal(retryAgain?.result.resultState, "scoring", "the retried Attempt stays scoring while its judge is pending");
    equal(submitCollector.jobs.length, 2, "a repeated read reconciliation enqueues no duplicate judge job");

    console.log("Ordering delivery, save/reorder, deferred scoring and the answer-key Attempt result (#403)");
    {
      const orderingEmployee = await newEmployee("Ordering");
      const sourceOrdering = await makeOrderingQuestion("Attempt Ordering");
      const orderingAssessment = await publishAssessmentWith("Ordering attempt", {
        questions: [sourceOrdering],
        employeeIds: [orderingEmployee],
        maxAttempts: 2,
        aggregation: "highest",
        timeLimitSeconds: 600,
      });
      const orderingQuestion = orderingAssessment.questions[0]!;
      const answerKey = orderingQuestion.options.map((option) => option.id);
      const reordered = [answerKey[2]!, answerKey[0]!, answerKey[1]!];

      await startAttempt({
        organizationId,
        assessmentId: orderingAssessment.assessmentId,
        employeeId: orderingEmployee,
        now: at(2000),
      });
      // First saved answer: the exact key.
      const firstOrderingSession = await startSession(
        organizationId,
        {
          questionKey: orderingQuestion.key,
          origin: "examinee",
          employeeId: orderingEmployee,
          assessmentId: orderingAssessment.assessmentId,
        },
        engineOptions(at(2001)),
      );
      await submitTurn(
        organizationId,
        firstOrderingSession.id,
        { selectedOptionIds: answerKey, timeSpentMs: 1000 },
        engineOptions(at(2002)),
      );
      const firstOrderingFinished = await finishSession(
        organizationId,
        firstOrderingSession.id,
        engineOptions(at(2003)),
      );
      equal(firstOrderingFinished.result, null, "no Ordering score is fabricated at Question finish");
      equal(firstOrderingFinished.attempt?.status, "pending", "the Ordering Session record is pending at Question finish");
      // Second saved answer: the same items in a different order (a pure reorder).
      const secondOrderingSession = await startSession(
        organizationId,
        {
          questionKey: orderingQuestion.key,
          origin: "examinee",
          employeeId: orderingEmployee,
          assessmentId: orderingAssessment.assessmentId,
        },
        engineOptions(at(2004)),
      );
      await submitTurn(
        organizationId,
        secondOrderingSession.id,
        { selectedOptionIds: reordered, timeSpentMs: 1000 },
        engineOptions(at(2005)),
      );
      const secondOrderingFinished = await finishSession(
        organizationId,
        secondOrderingSession.id,
        engineOptions(at(2006)),
      );
      equal(secondOrderingFinished.result, null, "the reordered Ordering Question stores no score at finish");
      equal(secondOrderingFinished.attempt?.status, "pending", "the reordered Ordering Session record is pending at finish");
      const orderingRows = await getDb()
        .select()
        .from(schema.attempts)
        .where(eq(schema.attempts.questionId, orderingQuestion.id));
      const firstOrderingRow = orderingRows.find((row) => row.sessionId === firstOrderingSession.id);
      const secondOrderingRow = orderingRows.find((row) => row.sessionId === secondOrderingSession.id);
      equal(
        JSON.parse(firstOrderingRow?.selectedOptions ?? "[]"),
        answerKey,
        "the first Ordering answer stores the key order as submitted",
      );
      equal(
        JSON.parse(secondOrderingRow?.selectedOptions ?? "[]"),
        reordered,
        "a pure reorder is stored as a new ordered answer, not collapsed to a set",
      );
      assert(
        firstOrderingRow?.status === "pending" && secondOrderingRow?.status === "pending",
        "both Ordering Session records stay pending before Submit",
      );
      const resumedOrdering = await getSession(organizationId, secondOrderingSession.id);
      equal(
        resumedOrdering.turns[0]?.selectedOptionIds,
        reordered,
        "an answered Ordering Question reopens in the submitted order",
      );

      const orderingSubmitted = await submitAssessmentAttemptWithSessions({
        organizationId,
        assessmentId: orderingAssessment.assessmentId,
        employeeId: orderingEmployee,
        attemptNumber: 1,
        now: at(2010),
      });
      equal(orderingSubmitted.status, "submitted", "Submit completes the Ordering Attempt");
      equal(orderingSubmitted.submissionReason, "employee", "the Ordering Attempt records the employee reason");
      const orderingScoredRows = await getDb()
        .select()
        .from(schema.attempts)
        .where(eq(schema.attempts.questionId, orderingQuestion.id));
      for (const row of orderingScoredRows) {
        equal(row.status, "scored", "Submit scores the Ordering Session record synchronously");
        assert(row.resultJson !== null, "the scored Ordering Session record stores its result");
      }
      const firstScored = orderingScoredRows.find((row) => row.sessionId === firstOrderingSession.id);
      const secondScored = orderingScoredRows.find((row) => row.sessionId === secondOrderingSession.id);
      equal(firstScored?.weightedTotal, 100, "the exact saved Ordering answer scores 100 at Submit");
      equal(secondScored?.weightedTotal, 0, "the reordered saved Ordering answer scores 0 at Submit");
      equal(
        JSON.parse(secondScored?.selectedOptions ?? "[]"),
        reordered,
        "the scored reordered answer keeps its stored order",
      );
      const orderingFirstEvents = await getSessionEvents(organizationId, firstOrderingSession.id);
      assert(
        orderingFirstEvents.some((event) => event.kind === "session_scored"),
        "Submit appends session_scored for the Ordering Session",
      );
      const orderingResult = await buildAssessmentAttemptResultInput({
        organizationId,
        assessmentId: orderingAssessment.assessmentId,
        employeeId: orderingEmployee,
        attemptNumber: 1,
        now: at(2011),
      });
      assert(orderingResult !== null, "the Ordering Attempt result input is readable");
      equal(orderingResult!.result.resultState, "completed", "the Ordering Attempt result completes at Submit");
      equal(orderingResult!.result.makeup, "answer-key", "an Ordering-only Attempt is answer-key makeup");
      equal(orderingResult!.result.composition.ordering, 1, "the composition counts Ordering separately");
      equal(orderingResult!.result.composition.multipleChoice, 0, "Ordering is not counted as Multiple choice");
      equal(orderingResult!.result.dimensions.length, 0, "an answer-key-only Attempt shows no dimension rows");
      equal(orderingResult!.result.dimensionScores.ordering, 0, "the cohort Ordering score uses the latest reordered answer");
      equal(orderingResult!.result.score, 0, "the canonical result takes the latest Ordering answer (0)");
      equal(
        orderingResult!.result.questions[0]?.session?.sessionId,
        secondOrderingSession.id,
        "the canonical result picks the latest finished Ordering Session",
      );
      equal(orderingResult!.result.questions[0]?.type, "ordering", "the per-question result keeps the Ordering Type");
      assert(orderingResult!.result.zeroFlag, "a genuinely scored Ordering zero sets the zero flag");

      // Repeat Submit and read reconciliation never re-score the Ordering records.
      const firstOrderingEventCount = (await getSessionEvents(organizationId, firstOrderingSession.id)).length;
      const secondOrderingEventCount = (await getSessionEvents(organizationId, secondOrderingSession.id)).length;
      await submitAssessmentAttemptWithSessions({
        organizationId,
        assessmentId: orderingAssessment.assessmentId,
        employeeId: orderingEmployee,
        attemptNumber: 1,
        now: at(2012),
      });
      equal(
        (await getSessionEvents(organizationId, firstOrderingSession.id)).length,
        firstOrderingEventCount,
        "a repeat Submit never re-scores the first Ordering Session",
      );
      equal(
        (await getSessionEvents(organizationId, secondOrderingSession.id)).length,
        secondOrderingEventCount,
        "a repeat Submit never re-scores the reordered Ordering answer",
      );
      const reReadOrdering = await buildAssessmentAttemptResultInput({
        organizationId,
        assessmentId: orderingAssessment.assessmentId,
        employeeId: orderingEmployee,
        attemptNumber: 1,
        now: at(2013),
      });
      equal(reReadOrdering?.result.score, 0, "read reconciliation leaves the Ordering result unchanged");
      equal(
        (await getSessionEvents(organizationId, secondOrderingSession.id)).length,
        secondOrderingEventCount,
        "read reconciliation never re-scores the Ordering answer",
      );
    }

    console.log("an unanswered Ordering Question counts 0 at the deadline (#403)");
    {
      const deadlineEmployee = await newEmployee("OrderingDeadline");
      const sourceOne = await makeOrderingQuestion("Deadline Ordering One");
      const sourceTwo = await makeOrderingQuestion("Deadline Ordering Two");
      const deadlineAssessment = await publishAssessmentWith("Ordering deadline", {
        questions: [sourceOne, sourceTwo],
        employeeIds: [deadlineEmployee],
        maxAttempts: 2,
        aggregation: "highest",
        timeLimitSeconds: 300,
      });
      const firstQuestion = deadlineAssessment.questions[0]!;
      const secondQuestion = deadlineAssessment.questions[1]!;
      await startAttempt({
        organizationId,
        assessmentId: deadlineAssessment.assessmentId,
        employeeId: deadlineEmployee,
        now: at(3000),
      });
      const answeredSession = await startSession(
        organizationId,
        {
          questionKey: firstQuestion.key,
          origin: "examinee",
          employeeId: deadlineEmployee,
          assessmentId: deadlineAssessment.assessmentId,
        },
        engineOptions(at(3001)),
      );
      await submitTurn(
        organizationId,
        answeredSession.id,
        { selectedOptionIds: firstQuestion.options.map((option) => option.id), timeSpentMs: 1000 },
        engineOptions(at(3002)),
      );
      await finishSession(organizationId, answeredSession.id, engineOptions(at(3003)));
      const deadlineSubmitted = await submitAssessmentAttemptWithSessions({
        organizationId,
        assessmentId: deadlineAssessment.assessmentId,
        employeeId: deadlineEmployee,
        attemptNumber: 1,
        now: at(3400),
      });
      equal(deadlineSubmitted.status, "submitted", "a Submit past the deadline completes the Ordering Attempt");
      equal(deadlineSubmitted.submissionReason, "time_limit", "past the deadline records the time_limit reason");
      const deadlineResult = await buildAssessmentAttemptResultInput({
        organizationId,
        assessmentId: deadlineAssessment.assessmentId,
        employeeId: deadlineEmployee,
        attemptNumber: 1,
        now: at(3401),
      });
      assert(deadlineResult !== null, "the deadline Ordering Attempt result is readable");
      equal(
        deadlineResult!.result.score,
        50,
        "the answered Ordering Question scores 100 and the unanswered Ordering Question counts 0",
      );
      assert(
        deadlineResult!.result.unansweredQuestionIds.includes(secondQuestion.id),
        "the unanswered Ordering Question is reported unanswered",
      );
      assert(
        deadlineResult!.result.countedAsZeroQuestionIds.includes(secondQuestion.id),
        "the unanswered Ordering Question is counted as 0",
      );
      equal(deadlineResult!.result.composition.ordering, 2, "both Ordering Questions are in the composition");
      equal(deadlineResult!.result.makeup, "answer-key", "the deadline Ordering Attempt is answer-key makeup");
    }

    console.log("Organization and employee scoping");
    const otherEmployee = await newEmployee("Other");
    equal(
      await getAssessmentAttemptByNumber(organizationId, lifecycle.assessmentId, otherEmployee, 1),
      null,
      "an Attempt is scoped to its employee",
    );
    await expectEngineError(
      () =>
        submitAttempt({
          organizationId,
          assessmentId: lifecycle.assessmentId,
          employeeId: otherEmployee,
          attemptNumber: 1,
          now: at(0),
        }),
      "ATTEMPT_NOT_FOUND",
      "another employee cannot submit someone else's Attempt",
    );
    const [otherOrg] = await getDb()
      .insert(schema.organizations)
      .values({ slug: "attempt-other-org", name: "Attempt Other Organization", createdAt: at(0) })
      .returning();
    assert(otherOrg !== undefined, "a second Organization exists for the scoping check");
    await expectEngineError(
      () =>
        startAttempt({
          organizationId: otherOrg.id,
          assessmentId: lifecycle.assessmentId,
          employeeId: otherEmployee,
          now: at(0),
        }),
      "ASSESSMENT_NOT_FOUND",
      "another Organization's Attempt start cannot reach this Assessment",
    );
    const crossOrgAttempts = await getDb()
      .select({ id: schema.assessmentAttempts.id })
      .from(schema.assessmentAttempts)
      .where(
        and(
          eq(schema.assessmentAttempts.organizationId, otherOrg.id),
          eq(schema.assessmentAttempts.assessmentId, lifecycle.assessmentId),
        ),
      );
    equal(crossOrgAttempts.length, 0, "no cross-Organization Attempt row is written");
  }

  await main();
  await closeDb();
}, { timeoutMs: 240_000 });
