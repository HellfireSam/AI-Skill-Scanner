/**
 * Assessment delivery integration test (#334): the attempt-time half of T-R1-242.
 *
 * Proves against a real Postgres database that:
 * - a Session started under a published Assessment pins the frozen version and
 *   runs with that version's weights and Attempt policy, not the Question's
 *   mutable legacy columns;
 * - the Attempt stores the effective weights/policy snapshot and the Assessment
 *   link; a later draft edit never changes a delivered or historical Attempt;
 * - the Assessment's Attempt policy gates new Sessions while a direct Question
 *   Session keeps its own policy;
 * - a Question may belong to more than one Assessment: each Attempt's
 *   assessmentVersionId is the source of truth for its weights;
 * - existing Sessions/Attempts without an Assessment link behave exactly as before.
 *
 * Run with: npm run test:assessment-delivery
 */
import { eq } from "drizzle-orm";
import {
  createAssessment,
  getLatestAssessmentVersion,
  listAssessments,
  publishAssessment,
  updateAssessmentDraft,
} from "../src/lib/assessment-repository";
import {
  assessmentContextsForQuestions,
  questionDeliveryFunctionLabel,
} from "../src/lib/assessment-delivery";
import { closeDb, getDb } from "../src/lib/db/client";
import * as schema from "../src/lib/db/schema";
import { checkReadiness } from "../src/lib/readiness";
import { createQuestion, getLatestValidations, listEmployees, listQuestions, updateQuestion } from "../src/lib/repository";
import { finishSession, startSession, submitTurn } from "../src/lib/engine";
import { SessionEngineError } from "../src/lib/engine/types";
import type { AgentRunner, JudgeDispatcher } from "../src/lib/engine/ports";
import type { QuestionRecord } from "../src/lib/types";
import { suite, assert, equal, database } from "../tests/harness/index";

const actor = { userId: null, name: "delivery-test" };

/** A deterministic open-ended agent run; no provider or judge is needed here. */
const fakeAgentRunner: AgentRunner = async () => ({
  agentOutput: "A normal answer with evidence.",
  tokens: { input: 10, output: 10, total: 20 },
  agentDurationMs: 1,
  model: "deepseek-flash",
});

/** The finish enqueue seam, stubbed so the Attempt row is created without a worker. */
const stubJudgeDispatcher = {
  enqueue: async () => undefined,
} as unknown as JudgeDispatcher;

async function sessionRow(sessionId: number) {
  const [row] = await getDb().select().from(schema.sessions).where(eq(schema.sessions.id, sessionId));
  return row;
}

async function attemptRow(sessionId: number) {
  const [row] = await getDb().select().from(schema.attempts).where(eq(schema.attempts.sessionId, sessionId));
  return row;
}

function snapshotWeights(rubricSnapshot: string | null): unknown {
  return JSON.parse(rubricSnapshot ?? "{}").dimensionWeights;
}

async function expectEngineError(
  run: () => Promise<unknown>,
  code: string,
  message: string,
): Promise<SessionEngineError | null> {
  try {
    await run();
    assert(false, `${message} (expected ${code}, the call succeeded)`);
    return null;
  } catch (error) {
    if (error instanceof SessionEngineError && error.code === code) {
      assert(true, message);
      return error;
    }
    assert(false, `${message} (expected ${code}, got ${String((error as Error)?.message ?? error)})`);
    return null;
  }
}

suite("assessment-delivery", async () => {
  async function main(): Promise<void> {
    const { databaseName, summary } = await database("full");
    console.log(`\nTest database "${databaseName}"\n`);
    const organizationId = summary.organization.id;

    // A Ready weighted Question with an Employee in its Function: the reference
    // instrument for direct delivery, and a member of the Assessments below.
    const questions = await listQuestions(organizationId);
    const validations = await getLatestValidations(
      organizationId,
      questions.map((question) => question.id),
    );
    const employees = await listEmployees(organizationId);
    const candidate = questions.find((question) => {
      if (question.type === "multiple_choice") return false;
      if (checkReadiness(question, validations.get(question.id) ?? null).status !== "ready") return false;
      return employees.some((employee) => employee.functionId === question.functionId);
    });
    if (!candidate) throw new Error("No seeded Ready weighted Question with an Employee was found.");
    const question: QuestionRecord = candidate;
    const employee = employees.find((entry) => entry.functionId === question.functionId);
    if (!employee) throw new Error("The Question's Function has no Employee.");

    // A deliberately different legacy policy on the Question: the Assessment's
    // published policy must win for a delivered Session.
    await updateQuestion(organizationId, question.key, {
      maxAttempts: 5,
      unlimitedAttempts: false,
      attemptAggregation: "highest",
    });

    console.log("Direct delivery is unchanged (no Assessment link)");
    const direct = await startSession(organizationId, {
      questionKey: question.key,
      origin: "examinee",
      employeeId: employee.id,
    });
    const directRow = await sessionRow(direct.id);
    equal(directRow.assessmentId, null, "a directly-delivered Session has no Assessment link");
    equal(directRow.assessmentVersionId, null, "a directly-delivered Session pins no Assessment version");
    equal(
      snapshotWeights(directRow.rubricSnapshot),
      question.dimensionWeights,
      "a direct Session keeps the Question's own weights",
    );
    await submitTurn(
      organizationId,
      direct.id,
      { examineeInput: "Summarise the risks with evidence for each one." },
      { agentRunner: fakeAgentRunner },
    );
    await finishSession(organizationId, direct.id, { judgeDispatcher: stubJudgeDispatcher });
    const directAttempt = await attemptRow(direct.id);
    equal(directAttempt.maxAttempts, 5, "a direct Attempt snapshots the Question's Attempt policy");
    equal(directAttempt.attemptAggregation, "highest", "a direct Attempt snapshots the Question's aggregation");
    equal(directAttempt.assessmentId, null, "a direct Attempt has no Assessment link");

    console.log("A delivered Session runs with the published weights and policy");
    const created = await createAssessment(organizationId, { name: "Delivery instrument" });
    await updateAssessmentDraft(organizationId, created.id, {
      name: "Delivery instrument",
      weights: { output: 50, prompt: 40, token_efficiency: 10 },
      attemptPolicy: { maxAttempts: 2, unlimitedAttempts: false, attemptAggregation: "average" },
      questionIds: [question.id],
      examineeIds: [employee.id],
    });
    const published = await publishAssessment(organizationId, created.id, actor);
    if ("error" in published) throw new Error(`publish failed: ${published.error}`);
    const version = await getLatestAssessmentVersion(organizationId, created.id);
    if (!version) throw new Error("the published version is missing");
    equal(version.snapshot.weights, { output: 50, prompt: 40, token_efficiency: 10 }, "the version freezes the split");

    const delivered = await startSession(organizationId, {
      questionKey: question.key,
      origin: "examinee",
      employeeId: employee.id,
      assessmentId: created.id,
    });
    equal(delivered.assessmentId, created.id, "the Session links the Assessment");
    equal(delivered.assessmentVersionId, version.id, "the Session pins the published version");
    const deliveredRow = await sessionRow(delivered.id);
    equal(
      snapshotWeights(deliveredRow.rubricSnapshot),
      { output: 50, prompt: 40, token_efficiency: 10 },
      "the Session snapshot uses the published weights, not the Question's",
    );
    await submitTurn(
      organizationId,
      delivered.id,
      { examineeInput: "Summarise every risk with evidence and next steps." },
      { agentRunner: fakeAgentRunner },
    );
    await finishSession(organizationId, delivered.id, { judgeDispatcher: stubJudgeDispatcher });
    const deliveredAttempt = await attemptRow(delivered.id);
    equal(deliveredAttempt.assessmentId, created.id, "the Attempt links the Assessment");
    equal(deliveredAttempt.assessmentVersionId, version.id, "the Attempt links the published version");
    equal(deliveredAttempt.maxAttempts, 2, "the Attempt snapshots the Assessment's Attempt policy");
    equal(deliveredAttempt.attemptAggregation, "average", "the Attempt snapshots the Assessment's aggregation");
    equal(
      snapshotWeights(deliveredAttempt.rubricSnapshot),
      { output: 50, prompt: 40, token_efficiency: 10 },
      "the Attempt stores the effective weights snapshot",
    );

    console.log("A later draft edit never changes delivered Attempts");
    await updateAssessmentDraft(organizationId, created.id, { weights: { output: 100, prompt: 0, token_efficiency: 0 } });
    const afterEdit = await attemptRow(delivered.id);
    equal(
      snapshotWeights(afterEdit.rubricSnapshot),
      { output: 50, prompt: 40, token_efficiency: 10 },
      "a draft weights edit does not rewrite the stored Attempt",
    );
    equal(afterEdit.assessmentVersionId, version.id, "the Attempt still pins the published version");

    console.log("The Assessment's Attempt policy gates new Sessions");
    const second = await startSession(organizationId, {
      questionKey: question.key,
      origin: "examinee",
      employeeId: employee.id,
      assessmentId: created.id,
    });
    await submitTurn(
      organizationId,
      second.id,
      { examineeInput: "Give the risk register with evidence for the second attempt." },
      { agentRunner: fakeAgentRunner },
    );
    await finishSession(organizationId, second.id, { judgeDispatcher: stubJudgeDispatcher });
    const limitError = await expectEngineError(
      () =>
        startSession(organizationId, {
          questionKey: question.key,
          origin: "examinee",
          employeeId: employee.id,
          assessmentId: created.id,
        }),
      "ATTEMPT_LIMIT_REACHED",
      "the Assessment's maxAttempts stops a third delivered Session",
    );
    assert(
      JSON.stringify(limitError?.details ?? {}).includes('"maxAttempts":2'),
      "the refusal reports the Assessment's maxAttempts, not the Question's 5",
    );

    console.log("A Question may belong to more than one Assessment");
    const secondAssessment = await createAssessment(organizationId, { name: "Second instrument" });
    await updateAssessmentDraft(organizationId, secondAssessment.id, {
      name: "Second instrument",
      weights: { output: 60, prompt: 30, token_efficiency: 10 },
      attemptPolicy: { maxAttempts: 1, unlimitedAttempts: false, attemptAggregation: "latest" },
      questionIds: [question.id],
      examineeIds: [employee.id],
    });
    const published2 = await publishAssessment(organizationId, secondAssessment.id, actor);
    if ("error" in published2) throw new Error(`second publish failed: ${published2.error}`);
    const otherSession = await startSession(organizationId, {
      questionKey: question.key,
      origin: "examinee",
      employeeId: employee.id,
      assessmentId: secondAssessment.id,
    });
    const otherRow = await sessionRow(otherSession.id);
    equal(
      snapshotWeights(otherRow.rubricSnapshot),
      { output: 60, prompt: 30, token_efficiency: 10 },
      "the same Question under another Assessment uses that version's weights",
    );
    assert(
      otherRow.assessmentVersionId !== version.id,
      "each Assessment pins its own published version",
    );

    console.log("Function-free Questions (#325)");
    const functionFree = await createQuestion(organizationId, {
      functionId: null,
      title: "Function-free smoke question",
      type: "multiple_choice",
      statement: "Pick the right answer.",
      desiredAnswer: "",
      timeLimitSeconds: 300,
      nRuns: 1,
      dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
      fields: [],
      options: [
        { label: "A", text: "One", isCorrect: true },
        { label: "B", text: "Two", isCorrect: false },
      ],
    });
    equal(functionFree.functionId, null, "a new Question is Function-free");
    equal(questionDeliveryFunctionLabel(undefined, functionFree.functionName), "Unassigned", "an undelivered Function-free Question reads Unassigned");
    const emptyContexts = await assessmentContextsForQuestions(organizationId, [functionFree.id]);
    equal(emptyContexts.size, 0, "an Assessment-less Question resolves no delivery Function");
    // A seeded published Assessment supplies the delivery Function context.
    const publishedSummary = (await listAssessments(organizationId)).find(
      (assessment) => assessment.status === "published" && assessment.questionCount > 0,
    );
    if (publishedSummary) {
      const publishedVersion = await getLatestAssessmentVersion(organizationId, publishedSummary.id);
      const deliveredQuestionId = publishedVersion?.snapshot.questions[0]?.questionId;
      if (deliveredQuestionId !== undefined) {
        const contexts = await assessmentContextsForQuestions(organizationId, [deliveredQuestionId]);
        const resolved = contexts.get(deliveredQuestionId) ?? [];
        assert(resolved.length > 0, "a published Assessment is found as the Question's delivery context");
        const label = questionDeliveryFunctionLabel(resolved, null);
        assert(label !== "Unassigned", "the Function resolves from the Assessment's Examinee context");
      }
    }

    console.log("A draft membership change never rewrites the published version");
    await updateAssessmentDraft(organizationId, created.id, { questionIds: [] });
    const frozen = await getLatestAssessmentVersion(organizationId, created.id);
    equal(frozen?.id, version.id, "removing the Question from the draft appends no version");
    assert(
      frozen?.snapshot.questions.some((entry) => entry.questionId === question.id) === true,
      "the frozen version still contains the delivered Question",
    );
  }

  await main();
  await closeDb();
});
