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
 * - strict Question ownership (#394): a Question belongs to exactly one
 *   Assessment and sharing is refused; each Attempt's assessmentVersionId is the
 *   source of truth for its weights;
 * - existing Sessions/Attempts without an Assessment link behave exactly as before,
 *   while no new direct Sessions are created by the app (#395).
 *
 * Run with: npm run test:assessment-delivery
 */
import { eq } from "drizzle-orm";
import {
  createAssessment,
  getAssessment,
  getLatestAssessmentVersion,
  listAssessments,
  publishAssessment,
  updateAssessmentDraft,
} from "../src/lib/assessment-repository";
import {
  assessmentContextsForQuestions,
  questionDeliveryFunctionLabel,
} from "../src/lib/assessment-delivery";
import {
  buildAssessmentAttemptEntry,
  buildEmployeeAssessmentsList,
} from "../src/lib/assessment-attempt-reads";
import { getAssessmentAttemptByNumber } from "../src/lib/assessment-attempts";
import { submitAssessmentAttemptWithSessions } from "../src/lib/assessment-attempt-runtime";
import { closeDb, getDb } from "../src/lib/db/client";
import * as schema from "../src/lib/db/schema";
import { checkReadiness } from "../src/lib/readiness";
import {
  createQuestion,
  getLatestValidations,
  getQuestionByKey,
  listEmployees,
  listQuestions,
  updateQuestion,
} from "../src/lib/repository";
import { configurationFromDeveloperMaterial } from "../src/lib/configuration-service";
import { validateQuestionPipeline } from "../src/lib/validation";
import { createRecordedValidationSeams } from "../src/lib/fixture-replay";
import { loadFixtures } from "../src/lib/fixtures";
import { checkReadiness as readinessOf } from "../src/lib/readiness";
import { getLatestValidation } from "../src/lib/repository";
import { finishSession, getSessionReport, startSession, submitTurn } from "../src/lib/engine";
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

/** The finish/submit enqueue seam, collecting jobs so no worker runs them. */
function collectingDispatcher(): { dispatcher: JudgeDispatcher; jobs: unknown[] } {
  const jobs: unknown[] = [];
  return {
    jobs,
    dispatcher: {
      async enqueue(_tx, data) {
        jobs.push(data);
      },
    } as JudgeDispatcher,
  };
}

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

/**
 * Authors a fresh weighted Question inside an Assessment (#394) by copying a
 * seeded Ready open-ended fixture Question's configuration and validating it with
 * that Question's committed fixture. The copy is owned by `ownerAssessmentId`;
 * the seeded original is never shared.
 */
async function authorOwnedWeightedQuestion(
  organizationId: number,
  ownerAssessmentId: number,
  sourceKey: string,
  title: string,
): Promise<QuestionRecord> {
  const source = await getQuestionByKey(organizationId, sourceKey);
  if (!source?.material) throw new Error(`The source fixture Question ${sourceKey} is missing.`);
  const fixture = (loadFixtures()?.validations ?? []).find((entry) => entry.questionKey === sourceKey);
  if (!fixture) throw new Error(`The validation fixture for ${sourceKey} is missing.`);
  const copy = await createQuestion(
    organizationId,
    {
      ownerAssessmentId,
      functionId: source.functionId,
      title,
      type: source.type,
      statement: source.statement,
      desiredAnswer: source.desiredAnswer,
      timeLimitSeconds: source.timeLimitSeconds,
      nRuns: source.nRuns,
      dimensionWeights: source.dimensionWeights,
      capabilities: source.capabilities,
      fields: source.fields,
      configuration: configurationFromDeveloperMaterial(
        { type: source.type, materials: "" },
        source.material,
      ),
    },
    { actor },
  );
  await validateQuestionPipeline(organizationId, copy, {
    ...createRecordedValidationSeams(source.material, fixture),
    actor,
  });
  const refreshed = await getQuestionByKey(organizationId, copy.key);
  if (!refreshed) throw new Error(`The owned copy ${copy.key} disappeared.`);
  const validation = await getLatestValidation(organizationId, refreshed.id);
  if (readinessOf(refreshed, validation).status !== "ready") {
    throw new Error(`The owned copy ${copy.key} is not Ready: ${readinessOf(refreshed, validation).reason}`);
  }
  return refreshed;
}

/** Authors a fresh deterministic Multiple choice Question owned by an Assessment. */
async function authorOwnedMcq(
  organizationId: number,
  ownerAssessmentId: number,
  title: string,
): Promise<QuestionRecord> {
  return createQuestion(
    organizationId,
    {
      ownerAssessmentId,
      functionId: null,
      title,
      type: "multiple_choice",
      statement: "Pick the right answer.",
      desiredAnswer: "",
      timeLimitSeconds: 300,
      nRuns: 1,
      dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
      capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true },
      fields: [],
      options: [
        { label: "A", text: "One", isCorrect: true },
        { label: "B", text: "Two", isCorrect: false },
      ],
    },
    { actor },
  );
}

suite("assessment-delivery", async () => {
  async function main(): Promise<void> {
    const { databaseName, summary } = await database("legacy");
    console.log(`\nTest database "${databaseName}"\n`);
    const organizationId = summary.organization.id;

    // A seeded Ready weighted Question is the source instrument for our owned
    // copies; the seeded original stays owned by its own seeded Assessment (#394).
    const questions = await listQuestions(organizationId);
    const validations = await getLatestValidations(
      organizationId,
      questions.map((question) => question.id),
    );
    const employees = await listEmployees(organizationId);
    const source = questions.find((question) => {
      if (question.type !== "open_ended") return false;
      if (checkReadiness(question, validations.get(question.id) ?? null).status !== "ready") return false;
      return employees.some((employee) => employee.functionId === question.functionId);
    });
    if (!source) throw new Error("No seeded Ready open-ended Question with an Employee was found.");
    const employee = employees.find((entry) => entry.functionId === source.functionId);
    if (!employee) throw new Error("The Question's Function has no Employee.");

    // The first Assessment owns its own fresh copy (`question`) created inside it.
    const created = await createAssessment(organizationId, { name: "Delivery instrument" });
    const question: QuestionRecord = await authorOwnedWeightedQuestion(
      organizationId,
      created.id,
      source.key,
      "Delivery instrument owned question",
    );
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
    const directCollector = collectingDispatcher();
    await finishSession(organizationId, direct.id, { judgeDispatcher: directCollector.dispatcher });
    const directAttempt = await attemptRow(direct.id);
    equal(directAttempt.maxAttempts, 5, "a direct Attempt snapshots the Question's Attempt policy");
    equal(directAttempt.attemptAggregation, "highest", "a direct Attempt snapshots the Question's aggregation");
    equal(directAttempt.assessmentId, null, "a direct Attempt has no Assessment link");
    equal(directAttempt.status, "scoring", "a direct weighted Session keeps scoring at finish (#366)");
    equal(directCollector.jobs.length, 1, "a direct weighted Session keeps enqueuing its judge job at finish (#366)");

    console.log("A delivered Session runs with the published weights and policy");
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
    const deliveredCollector = collectingDispatcher();
    await finishSession(organizationId, delivered.id, { judgeDispatcher: deliveredCollector.dispatcher });
    const deliveredAttempt = await attemptRow(delivered.id);
    equal(deliveredAttempt.status, "pending", "a delivered weighted Session records a pending Session record at finish (#366)");
    equal(deliveredAttempt.resultJson, null, "no weighted score or result is stored at Attempt Question finish (#366)");
    equal(deliveredCollector.jobs.length, 0, "finishing a delivered Attempt Question enqueues no judge job (#366)");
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

    console.log("The Assessment's Attempt policy gates new Attempts");
    const firstAttempt = await getAssessmentAttemptByNumber(organizationId, created.id, employee.id, 1);
    assert(firstAttempt !== null && firstAttempt.status === "in_progress", "the delivered Session ran inside Attempt 1");
    assert(
      deliveredRow.assessmentAttemptId === firstAttempt!.id,
      "the Session links the Assessment-level Attempt it runs inside",
    );
    // On the single-Submit quiz journey an answered Question can be reopened:
    // re-answering it starts a new Session and its latest answer is the one used
    // (the earlier Session record stays readable); the re-answer path is covered
    // by the assessment-attempts suite.
    const firstSubmit = await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: created.id,
      employeeId: employee.id,
      attemptNumber: 1,
      engineOptions: { judgeDispatcher: deliveredCollector.dispatcher },
    });
    equal(firstSubmit.status, "submitted", "Submit finishes Attempt 1");
    equal(firstSubmit.submissionReason, "employee", "an explicit Submit records the employee reason");
    equal(deliveredCollector.jobs.length, 1, "Submit enqueues the delivered weighted Question's judge job (#366)");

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
    await finishSession(organizationId, second.id, { judgeDispatcher: deliveredCollector.dispatcher });
    const secondAttempt = await getAssessmentAttemptByNumber(organizationId, created.id, employee.id, 2);
    assert(secondAttempt !== null && secondAttempt.attemptNumber === 2, "a Retake starts Attempt 2");
    await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: created.id,
      employeeId: employee.id,
      attemptNumber: 2,
      engineOptions: { judgeDispatcher: deliveredCollector.dispatcher },
    });
    equal(deliveredCollector.jobs.length, 2, "each submitted Attempt enqueues its weighted judge job once (#366)");
    const limitError = await expectEngineError(
      () =>
        startSession(organizationId, {
          questionKey: question.key,
          origin: "examinee",
          employeeId: employee.id,
          assessmentId: created.id,
        }),
      "ATTEMPT_LIMIT_REACHED",
      "the Assessment's maxAttempts stops a third delivered Attempt",
    );
    assert(
      JSON.stringify(limitError?.details ?? {}).includes('"maxAttempts":2'),
      "the refusal reports the Assessment's maxAttempts, not the Question's 5",
    );

    console.log("Strict Question ownership: a Question cannot belong to more than one Assessment (#394)");
    const secondAssessment = await createAssessment(organizationId, { name: "Second instrument" });
    const otherQuestion = await authorOwnedWeightedQuestion(
      organizationId,
      secondAssessment.id,
      source.key,
      "Second instrument owned question",
    );
    await updateAssessmentDraft(organizationId, secondAssessment.id, {
      name: "Second instrument",
      weights: { output: 60, prompt: 30, token_efficiency: 10 },
      attemptPolicy: { maxAttempts: 1, unlimitedAttempts: false, attemptAggregation: "latest" },
      questionIds: [otherQuestion.id],
      examineeIds: [employee.id],
    });
    let sharingRefused = false;
    try {
      await updateAssessmentDraft(organizationId, secondAssessment.id, {
        questionIds: [otherQuestion.id, question.id],
      });
    } catch (error) {
      sharingRefused = /already belongs to another Assessment/.test((error as Error).message);
    }
    assert(sharingRefused, "adding a Question already owned by another Assessment is refused");
    const published2 = await publishAssessment(organizationId, secondAssessment.id, actor);
    if ("error" in published2) throw new Error(`second publish failed: ${published2.error}`);
    const otherSession = await startSession(organizationId, {
      questionKey: otherQuestion.key,
      origin: "examinee",
      employeeId: employee.id,
      assessmentId: secondAssessment.id,
    });
    const otherRow = await sessionRow(otherSession.id);
    equal(
      snapshotWeights(otherRow.rubricSnapshot),
      { output: 60, prompt: 30, token_efficiency: 10 },
      "the second Assessment's own Question runs with that version's weights",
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

    console.log("A Function-free Question is delivered only through its Assessment (#336)");
    // #325 makes a Question Function-free authorable; this fresh Multiple choice
    // Question is owned by its Assessment and needs no provider call.
    const functionFreeQuestion = await authorOwnedMcq(
      organizationId,
      (await createAssessment(organizationId, { name: "Function-free instrument" })).id,
      "Function-free smoke question",
    );
    const freeAssessment = await getAssessment(organizationId, functionFreeQuestion.ownerAssessmentId!);
    if (!freeAssessment) throw new Error("The Function-free Assessment disappeared.");
    equal(functionFreeQuestion.functionId, null, "the fresh Question is Function-free");
    await updateAssessmentDraft(organizationId, freeAssessment.id, {
      name: "Function-free instrument",
      weights: { output: 100, prompt: 0, token_efficiency: 0 },
      attemptPolicy: { maxAttempts: 1, unlimitedAttempts: false, attemptAggregation: "latest" },
      questionIds: [functionFreeQuestion.id],
      examineeIds: [employee.id],
    });
    const freeDraft = await getAssessment(organizationId, freeAssessment.id);
    equal(freeDraft?.questions.length, 1, "a Function-free Question stays in the Assessment draft");
    const freePublished = await publishAssessment(organizationId, freeAssessment.id, actor);
    if ("error" in freePublished) throw new Error(`Function-free publish failed: ${freePublished.error}`);
    const freeVersion = await getLatestAssessmentVersion(organizationId, freeAssessment.id);
    assert(
      freeVersion?.snapshot.questions.some((entry) => entry.questionId === functionFreeQuestion.id) === true,
      "the published version freezes the Function-free Question",
    );
    await expectEngineError(
      () =>
        startSession(organizationId, {
          questionKey: functionFreeQuestion.key,
          origin: "examinee",
          employeeId: employee.id,
        }),
      "FORBIDDEN",
      "a Function-free Question refuses a direct Session",
    );
    const freeSession = await startSession(organizationId, {
      questionKey: functionFreeQuestion.key,
      origin: "examinee",
      employeeId: employee.id,
      assessmentId: freeAssessment.id,
    });
    equal(freeSession.assessmentId, freeAssessment.id, "the Function-free Question starts through its Assessment");

    console.log("A draft membership change never rewrites the published version");
    let removalRefused = false;
    try {
      await updateAssessmentDraft(organizationId, created.id, { questionIds: [] });
    } catch (error) {
      removalRefused = /has recorded history and cannot be removed/.test((error as Error).message);
    }
    assert(removalRefused, "an owned Question with recorded history cannot be detached from its Assessment (#394)");
    const frozen = await getLatestAssessmentVersion(organizationId, created.id);
    equal(frozen?.id, version.id, "the refused removal appends no version");
    assert(
      frozen?.snapshot.questions.some((entry) => entry.questionId === question.id) === true,
      "the frozen version still contains the delivered Question",
    );

    console.log("The employee's delivered Assessments read model (#336)");
    // A scored, Answer-Key Multiple choice Attempt under the Function-free
    // Assessment: a Final Score the read model can scope by Assessment.
    // Select every correct option: 100 under single-select and multi-select alike.
    const correctOptionIds = functionFreeQuestion.options.filter((option) => option.isCorrect).map((option) => option.id);
    const wrongOption = functionFreeQuestion.options.find((option) => !option.isCorrect);
    if (correctOptionIds.length === 0 || !wrongOption) throw new Error("the probe Multiple choice Question needs both option kinds.");
    await submitTurn(
      organizationId,
      freeSession.id,
      { selectedOptionIds: correctOptionIds, timeSpentMs: 1000 },
      { agentRunner: fakeAgentRunner },
    );
    await finishSession(organizationId, freeSession.id, { judgeDispatcher: deliveredCollector.dispatcher });
    const freeAttempt = await getAssessmentAttemptByNumber(organizationId, freeAssessment.id, employee.id, 1);
    if (!freeAttempt) throw new Error("the Function-free Attempt is missing.");
    await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: freeAssessment.id,
      employeeId: employee.id,
      attemptNumber: 1,
      engineOptions: { judgeDispatcher: deliveredCollector.dispatcher },
    });

    // A second Function-free Assessment owns its own fresh Multiple choice
    // Question; each Assessment's Final Score is derived from its own Attempts only.
    const freeSecond = await createAssessment(organizationId, { name: "Function-free second instrument" });
    const secondFreeQuestion = await authorOwnedMcq(organizationId, freeSecond.id, "Second Function-free smoke question");
    await updateAssessmentDraft(organizationId, freeSecond.id, {
      name: "Function-free second instrument",
      attemptPolicy: { maxAttempts: 1, unlimitedAttempts: false, attemptAggregation: "highest" },
      questionIds: [secondFreeQuestion.id],
      examineeIds: [employee.id],
    });
    const freeSecondPublish = await publishAssessment(organizationId, freeSecond.id, actor);
    if ("error" in freeSecondPublish) throw new Error(`second Function-free publish failed: ${freeSecondPublish.error}`);
    const freeSecondSession = await startSession(organizationId, {
      questionKey: secondFreeQuestion.key,
      origin: "examinee",
      employeeId: employee.id,
      assessmentId: freeSecond.id,
    });
    await submitTurn(
      organizationId,
      freeSecondSession.id,
      { selectedOptionIds: [wrongOption.id], timeSpentMs: 1000 },
      { agentRunner: fakeAgentRunner },
    );
    await finishSession(organizationId, freeSecondSession.id, { judgeDispatcher: deliveredCollector.dispatcher });
    await submitAssessmentAttemptWithSessions({
      organizationId,
      assessmentId: freeSecond.id,
      employeeId: employee.id,
      attemptNumber: 1,
      engineOptions: { judgeDispatcher: deliveredCollector.dispatcher },
    });
    equal(deliveredCollector.jobs.length, 2, "scoring the answer-key Attempts enqueues no additional judge job (#366)");

    // Delivery by exact named Examinee audience (#393); a draft that was never
    // published and an Assessment naming a different Employee are not delivered.
    const byFunction = await createAssessment(organizationId, {
      name: "Delivered to a named Examinee",
      type: "Using AI Skills",
    });
    const byFunctionQuestion = await authorOwnedMcq(organizationId, byFunction.id, "Named-audience question");
    await updateAssessmentDraft(organizationId, byFunction.id, {
      name: "Delivered to a named Examinee",
      questionIds: [byFunctionQuestion.id],
      examineeIds: [employee.id],
    });
    const byFunctionPublish = await publishAssessment(organizationId, byFunction.id, actor);
    if ("error" in byFunctionPublish) throw new Error(`named-audience publish failed: ${byFunctionPublish.error}`);
    const neverPublished = await createAssessment(organizationId, { name: "Never published instrument" });
    const neverPublishedQuestion = await authorOwnedMcq(organizationId, neverPublished.id, "Never-published question");
    await updateAssessmentDraft(organizationId, neverPublished.id, {
      questionIds: [neverPublishedQuestion.id],
      examineeIds: [employee.id],
    });
    const otherEmployee = employees.find((entry) => entry.id !== employee.id);
    if (!otherEmployee) throw new Error("the seed needs at least two Employees.");
    const outsider = await createAssessment(organizationId, { name: "Another employee's instrument" });
    const outsiderQuestion = await authorOwnedMcq(organizationId, outsider.id, "Outsider question");
    await updateAssessmentDraft(organizationId, outsider.id, {
      questionIds: [outsiderQuestion.id],
      examineeIds: [otherEmployee.id],
    });
    const outsiderPublish = await publishAssessment(organizationId, outsider.id, actor);
    if ("error" in outsiderPublish) throw new Error(`outsider publish failed: ${outsiderPublish.error}`);

    const deliveredAssessments = await buildEmployeeAssessmentsList({
      organizationId,
      employeeId: employee.id,
    });
    const deliveredIds = new Set(deliveredAssessments.map((entry) => entry.assessmentId));
    assert(deliveredIds.has(created.id), "a published Assessment that names the employee is delivered");
    assert(deliveredIds.has(freeAssessment.id), "the Function-free Assessment is delivered");
    assert(deliveredIds.has(freeSecond.id), "the second Function-free Assessment is delivered");
    assert(deliveredIds.has(byFunction.id), "an Assessment naming the employee is delivered");
    assert(!deliveredIds.has(neverPublished.id), "an Assessment with no published version is not delivered");
    assert(!deliveredIds.has(outsider.id), "an Assessment naming another employee is not delivered");
    assert(
      deliveredAssessments.some(
        (entry) => ![created.id, freeAssessment.id, freeSecond.id, byFunction.id].includes(entry.assessmentId),
      ),
      "a seeded published Assessment reaches the employee through its named Examinee snapshot",
    );

    const firstEntry = deliveredAssessments.find((entry) => entry.assessmentId === created.id);
    if (!firstEntry) throw new Error("the first delivered Assessment is missing.");
    equal(firstEntry.name, "Delivery instrument", "the delivered Assessment carries its published name");
    equal(firstEntry.version, 1, "the delivered entry carries the published version number");
    equal(firstEntry.versionId, version.id, "the delivered entry pins the published version");
    equal(firstEntry.weights, { output: 50, prompt: 40, token_efficiency: 10 }, "the entry carries the published weights");
    equal(firstEntry.attemptPolicy.maxAttempts, 2, "the entry carries the published Attempt policy");
    equal(firstEntry.attemptPolicy.attemptAggregation, "average", "the entry carries the published aggregation");
    const firstQuestion = firstEntry.questions[0];
    equal(firstQuestion?.questionId, question.id, "the entry lists the published Question");
    equal(firstEntry.attemptsUsed, 2, "only Attempts under this Assessment count");
    equal(firstEntry.remainingAttempts, 0, "the published policy bounds the remaining Attempts");
    equal(firstEntry.finalScore, null, "an unscored Attempt contributes no Final Score");
    equal(firstEntry.finalScoreContext.aggregation, "average", "the Final Score uses the published aggregation");

    const functionEntry = deliveredAssessments.find((entry) => entry.assessmentId === byFunction.id);
    if (!functionEntry) throw new Error("the named-audience Assessment is missing.");
    equal(functionEntry.type, "Using AI Skills", "the delivered entry carries its frozen Assessment type (#393)");
    equal(functionEntry.attemptsUsed, 0, "a different Assessment starts from its own Attempt count");
    equal(functionEntry.state, "not_started", "the named-audience Assessment has no Attempt of its own");
    equal(functionEntry.liveSessionId, null, "a live Session belongs to the Assessment that owns its Attempt");
    const secondEntry = deliveredAssessments.find((entry) => entry.assessmentId === secondAssessment.id);
    if (!secondEntry) throw new Error("the live-Session Assessment is missing from delivery.");
    equal(secondEntry.liveSessionId, otherSession.id, "the live Session is visible on the Assessment that owns its Attempt");
    equal(secondEntry.resuming, true, "the owning Assessment is in progress");
    equal(secondEntry.canStart, false, "an in-progress Attempt blocks another start in that Assessment");

    const freeEntry = deliveredAssessments.find((entry) => entry.assessmentId === freeAssessment.id);
    const freeSecondEntry = deliveredAssessments.find((entry) => entry.assessmentId === freeSecond.id);
    if (!freeEntry || !freeSecondEntry) throw new Error("a Function-free Assessment is missing from delivery.");
    equal(freeEntry.weights, null, "a Multiple-choice-only Assessment carries no weights");
    equal(freeEntry.attemptsUsed, 1, "the first Function-free Assessment counts its own Attempt");
    equal(freeEntry.finalScore, 100, "a correct Answer-Key Attempt scores its Final Score");
    equal(freeSecondEntry.finalScore, 0, "the Final Score is scoped to its own Assessment");
    equal(freeSecondEntry.attemptsUsed, 1, "the second Assessment counts only its own Attempt");

    console.log("The canonical delivered Assessment entry and report Function resolve from the Assessment (#336)");
    const freeAttemptEntry = await buildAssessmentAttemptEntry({
      organizationId,
      assessmentId: freeAssessment.id,
      employeeId: employee.id,
    });
    if (!freeAttemptEntry) throw new Error("the delivered Assessment entry is missing.");
    equal(freeAttemptEntry.row.assessmentId, freeAssessment.id, "the entry carries the Assessment");
    equal(freeAttemptEntry.row.versionId, freeVersion?.id, "the entry pins the latest published version");
    equal(freeAttemptEntry.row.attemptsUsed, 1, "the entry counts this Assessment's finished Attempts");
    equal(freeAttemptEntry.row.remainingAttempts, 0, "the entry applies the published Attempt policy");
    equal(freeAttemptEntry.row.weights, null, "a Multiple-choice-only Assessment exposes no weights");
    equal(freeAttemptEntry.state?.liveSessionId ?? null, null, "the finished Session is not active");
    equal(
      await buildAssessmentAttemptEntry({
        organizationId,
        assessmentId: neverPublished.id,
        employeeId: employee.id,
      }),
      null,
      "an Assessment with no published version offers no delivered entry",
    );
    equal(
      await buildAssessmentAttemptEntry({
        organizationId,
        assessmentId: outsider.id,
        employeeId: employee.id,
      }),
      null,
      "an Assessment assigned to another employee offers no delivered entry",
    );
    await expectEngineError(
      () =>
        startSession(organizationId, {
          questionKey: functionFreeQuestion.key,
          origin: "examinee",
          employeeId: employee.id,
          assessmentId: secondAssessment.id,
        }),
      "FORBIDDEN",
      "a Question outside the pinned published version is refused by the canonical take path",
    );

    const freeReport = await getSessionReport(organizationId, freeSession.id);
    equal(
      freeReport.departmentName,
      employee.departmentName,
      "the report resolves the Examinee's Department",
    );
    const directReport = await getSessionReport(organizationId, direct.id);
    equal(
      directReport.departmentName,
      employee.departmentName,
      "a direct Session's report shows the same Examinee Department",
    );
  }

  await main();
  await closeDb();
});
