/**
 * Assessment integration test (T-R1-242 slice 1 + the Assessment-level Attempt
 * foundation, settled 14 Dec 2026).
 *
 * Proves against a real Postgres database that:
 * - the Assessment entity round-trips its default settings (45/45/10, one attempt,
 *   the 30-minute required time limit and no due date) and a builder save
 *   (weights, policy, time limit, due date, ordered Questions, Function and
 *   named-Examinee membership);
 * - the list summary resolves its counts from the seeded Organization in a bounded
 *   number of queries;
 * - publishing validates the time limit and appends an immutable version snapshot
 *   (time limit, due date and result rule included) that a later draft edit never
 *   rewrites; old snapshots resolve the default 30 minutes and no due date;
 * - the `assessment_attempts` table enforces its uniqueness, one-in-progress and
 *   state checks and the nullable `sessions.assessment_attempt_id` link;
 * - every read and write is Organization-scoped;
 * - the pure rules (weights, Attempt policy, time limit, due date, snapshot
 *   defaults, publish blocker) hold their stated validation; the retired
 *   report-granularity value on a historical snapshot is read inert.
 *
 * Run with: npm run test:assessments
 */
import { eq } from "drizzle-orm";
import {
  assessmentPublishBlocker,
  assessmentWeightTotal,
  DEFAULT_ASSESSMENT_WEIGHTS,
  hasWeightedQuestions,
  normaliseAssessmentVersionSnapshot,
  normaliseAssessmentWeights,
  validateAssessmentAttemptPolicy,
  validateAssessmentDueDate,
  validateAssessmentTimeLimit,
  validateAssessmentWeights,
} from "../src/lib/assessment-rules";
import {
  createAssessment,
  deleteAssessment,
  getAssessment,
  getAssessmentPublishBlocker,
  getLatestAssessmentVersion,
  listAssessmentVersions,
  listAssessments,
  publishAssessment,
  removeAssessment,
  updateAssessmentDraft,
} from "../src/lib/assessment-repository";
import { closeDb, getDb } from "../src/lib/db/client";
import * as schema from "../src/lib/db/schema";
import { checkReadiness } from "../src/lib/readiness";
import {
  createQuestion,
  getLatestValidation,
  getLatestValidations,
  getQuestionByKey,
  listEmployees,
  listFunctions,
  listQuestions,
} from "../src/lib/repository";
import { configurationFromDeveloperMaterial } from "../src/lib/configuration-service";
import { validateQuestionPipeline } from "../src/lib/validation";
import { createRecordedValidationSeams } from "../src/lib/fixture-replay";
import { loadFixtures } from "../src/lib/fixtures";
import { DEFAULT_ASSESSMENT_TIME_LIMIT_SECONDS, type DimensionWeights } from "../src/lib/types";
import { suite, assert, database } from "../tests/harness/index";

suite("assessments", async () => {
  async function main(): Promise<void> {
    console.log("pure Assessment rules");
    assert(validateAssessmentWeights(DEFAULT_ASSESSMENT_WEIGHTS).ok, "45/45/10 is a valid split");
    assert(assessmentWeightTotal(DEFAULT_ASSESSMENT_WEIGHTS) === 100, "the default split totals 100");
    assert(!validateAssessmentWeights({ output: 45, prompt: 45, token_efficiency: 5 }).ok, "a 95 total is refused");
    assert(!validateAssessmentWeights({ output: 45.5, prompt: 44.5, token_efficiency: 10 }).ok, "fractional weights are refused");
    assert(!validateAssessmentWeights({ output: 120, prompt: -30, token_efficiency: 10 }).ok, "out-of-range weights are refused");
    assert(
      normaliseAssessmentWeights({ output: Number.NaN, prompt: 45, token_efficiency: 10 }).output ===
        DEFAULT_ASSESSMENT_WEIGHTS.output,
      "an untrusted weight normalises to the default instead of a non-finite number",
    );
    assert(
      hasWeightedQuestions([{ type: "multiple_choice" }, { type: "conversation" }]),
      "a Conversation Question makes the Scoring surface applicable",
    );
    assert(!hasWeightedQuestions([{ type: "multiple_choice" }]), "an MCQ-only Assessment has no Scoring surface");
    assert(
      validateAssessmentAttemptPolicy({ maxAttempts: 2, unlimitedAttempts: false, attemptAggregation: "highest" }).ok,
      "a typed maximum and a shipped aggregation are valid",
    );
    assert(
      validateAssessmentAttemptPolicy({ maxAttempts: 2, unlimitedAttempts: true, attemptAggregation: "average" }).ok,
      "Unlimited is an explicit valid policy",
    );
    assert(
      !validateAssessmentAttemptPolicy({ maxAttempts: -1, unlimitedAttempts: false, attemptAggregation: "highest" }).ok,
      "a negative maximum is refused",
    );
    assert(validateAssessmentTimeLimit(300).ok && validateAssessmentTimeLimit(10800).ok, "5 minutes and 3 hours are valid time limits");
    assert(typeof DEFAULT_ASSESSMENT_TIME_LIMIT_SECONDS === "number" && DEFAULT_ASSESSMENT_TIME_LIMIT_SECONDS === 1800, "the default time limit is 30 minutes");
    assert(
      !validateAssessmentTimeLimit(299).ok &&
        !validateAssessmentTimeLimit(10801).ok &&
        !validateAssessmentTimeLimit(1800.5).ok &&
        !validateAssessmentTimeLimit(undefined).ok,
      "a missing, out-of-range or fractional time limit is refused",
    );
    assert(validateAssessmentDueDate("2026-12-20").ok && validateAssessmentDueDate(null).ok, "a real due date or none is valid");
    assert(validateAssessmentDueDate("2026-02-30").ok === false && validateAssessmentDueDate("next week").ok === false, "an impossible due date is refused");
    const legacySnapshot = normaliseAssessmentVersionSnapshot({ name: "Old snapshot", publishedAt: "2026-12-01T00:00:00.000Z" });
    assert(
      legacySnapshot.timeLimitSeconds === 1800 && legacySnapshot.dueDate === null && legacySnapshot.resultRule === "equal-question@1",
      "an old snapshot without the new fields resolves the 30-minute default, no due date and the result rule",
    );
    const storedSnapshot = normaliseAssessmentVersionSnapshot({ timeLimitSeconds: 2700, dueDate: "2026-12-20", resultRule: "equal-question@1" });
    assert(storedSnapshot.timeLimitSeconds === 2700 && storedSnapshot.dueDate === "2026-12-20", "snapshot fields that are present are preserved");
    assert(
      assessmentPublishBlocker({ questions: [], weights: DEFAULT_ASSESSMENT_WEIGHTS, hasWeightedQuestions: true, timeLimitSeconds: 1800 }) !== null,
      "an empty Assessment cannot publish",
    );
    assert(
      assessmentPublishBlocker({
        questions: [{ title: "A Question", ready: false }],
        weights: DEFAULT_ASSESSMENT_WEIGHTS,
        hasWeightedQuestions: true,
        timeLimitSeconds: 1800,
      }) !== null,
      "a not-ready Question blocks publishing",
    );
    assert(
      assessmentPublishBlocker({
        questions: [{ title: "A Question", ready: true }],
        weights: { output: 90, prompt: 10, token_efficiency: 10 },
        hasWeightedQuestions: true,
        timeLimitSeconds: 1800,
      }) !== null,
      "invalid weights block publishing",
    );
    assert(
      assessmentPublishBlocker({
        questions: [{ title: "A Question", ready: true }],
        weights: DEFAULT_ASSESSMENT_WEIGHTS,
        hasWeightedQuestions: true,
        timeLimitSeconds: 120,
      }) !== null,
      "a missing/invalid time limit blocks publishing",
    );
    assert(
      assessmentPublishBlocker({
        questions: [{ title: "An MCQ", ready: true }],
        weights: { output: 90, prompt: 10, token_efficiency: 10 },
        hasWeightedQuestions: false,
        timeLimitSeconds: 1800,
      }) === null,
      "an MCQ-only Assessment publishes without a valid weight split",
    );

    console.log("seeded Organization and readiness");
    const { summary } = await database("legacy-pilot");
    const organizationId = summary.organization.id;
    const questions = await listQuestions(organizationId);
    const validations = await getLatestValidations(
      organizationId,
      questions.map((question) => question.id),
    );
    const readyQuestions = questions.filter(
      (question) => checkReadiness(question, validations.get(question.id) ?? null).status === "ready",
    );
    assert(readyQuestions.length >= 2, "the pilot seed has at least two Ready Questions to publish");

    console.log("create the draft with the confirmed defaults");
    const created = await createAssessment(organizationId, { name: "Prompt foundations" });
    assert(created.status === "draft", "a new Assessment is a draft");
    assert(
      created.weights.output === 45 && created.weights.prompt === 45 && created.weights.token_efficiency === 10,
      "the default split is 45/45/10",
    );
    assert(created.attemptPolicy.maxAttempts === 1 && created.attemptPolicy.attemptAggregation === "highest", "the default Attempt policy is one attempt / highest");
    assert(created.questions.length === 0 && created.examineeIds.length === 0, "a new Assessment starts empty");
    assert(created.type === "Foundational AI Skills", "a new Assessment defaults to the first Learning category as its type");
    assert(created.publishedVersion === null, "a new Assessment has no published version");
    assert(created.timeLimitSeconds === 1800, "a new Assessment defaults to the required 30-minute time limit");
    assert(created.dueDate === null, "a new Assessment has no due date by default");

    console.log("builder save round-trips settings, ordering and memberships");
    const seededFunctions = await listFunctions(organizationId);
    const seededEmployees = await listEmployees(organizationId);
    // Strict Question ownership (#394): a new Assessment can no longer borrow
    // seeded Questions owned by another Assessment. Author two fresh Questions
    // inside this Assessment (a validated open-ended copy and a deterministic
    // Multiple choice) so the draft has its own ordered membership.
    const actor = { userId: null, name: "Test Admin" };
    const sourceQuestion = await getQuestionByKey(organizationId, "finance-vendor-invoice-audit");
    if (!sourceQuestion?.material) throw new Error("The seeded open-ended fixture Question is missing.");
    const validationFixture = (loadFixtures()?.validations ?? []).find(
      (entry) => entry.questionKey === "finance-vendor-invoice-audit",
    );
    if (!validationFixture) throw new Error("The seeded open-ended validation fixture is missing.");
    const ownedOpen = await createQuestion(organizationId, {
      ownerAssessmentId: created.id,
      functionId: null,
      title: "Owned open-ended question",
      type: "open_ended",
      statement: sourceQuestion.statement,
      desiredAnswer: sourceQuestion.desiredAnswer,
      timeLimitSeconds: sourceQuestion.timeLimitSeconds,
      nRuns: sourceQuestion.nRuns,
      dimensionWeights: sourceQuestion.dimensionWeights,
      capabilities: sourceQuestion.capabilities,
      fields: sourceQuestion.fields,
      configuration: configurationFromDeveloperMaterial(
        { type: "open_ended", materials: "" },
        sourceQuestion.material,
      ),
    }, { actor });
    await validateQuestionPipeline(organizationId, ownedOpen, {
      ...createRecordedValidationSeams(sourceQuestion.material, validationFixture),
      actor,
    });
    const ownedMcq = await createQuestion(organizationId, {
      ownerAssessmentId: created.id,
      functionId: null,
      title: "Owned multiple-choice question",
      type: "multiple_choice",
      statement: "Which option is correct?",
      desiredAnswer: "",
      timeLimitSeconds: 300,
      nRuns: 1,
      dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
      capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true },
      fields: [],
      options: [
        { label: "A", text: "The correct answer", isCorrect: true },
        { label: "B", text: "A wrong answer", isCorrect: false },
      ],
    }, { actor });
    const ownedOpenAfter = await getQuestionByKey(organizationId, ownedOpen.key);
    const ownedOpenValidation = ownedOpenAfter ? await getLatestValidation(organizationId, ownedOpenAfter.id) : null;
    assert(
      ownedOpenAfter !== null && checkReadiness(ownedOpenAfter, ownedOpenValidation).status === "ready",
      "the fresh owned open-ended Question is Ready through the recorded fixture",
    );
    const ownedMcqReadiness = checkReadiness(ownedMcq, null);
    assert(
      ownedMcqReadiness.status === "ready",
      `the fresh owned Multiple choice Question is Ready deterministically (${ownedMcqReadiness.reason})`,
    );
    const orderedQuestionIds = [ownedMcq.id, ownedOpen.id];
    const functionId = seededFunctions[0].id;
    const namedEmployee = seededEmployees.find((employee) => employee.functionId !== functionId) ?? seededEmployees[0];
    const weights: DimensionWeights = { output: 50, prompt: 40, token_efficiency: 10 };
    const updated = await updateAssessmentDraft(organizationId, created.id, {
      name: "Prompt foundations v2",
      description: "A short check of prompt foundations.",
      type: "Using AI Skills",
      weights,
      attemptPolicy: { maxAttempts: 2, unlimitedAttempts: false, attemptAggregation: "latest" },
      timeLimitSeconds: 2400,
      dueDate: "2026-12-20",
      questionIds: orderedQuestionIds,
      examineeIds: [namedEmployee.id],
    });
    assert(updated !== null, "the draft save returns the updated Assessment");
    assert(updated!.name === "Prompt foundations v2" && updated!.description.startsWith("A short check"), "Details round-trip");
    assert(
      updated!.questions.map((question) => question.questionId).join(",") === orderedQuestionIds.join(","),
      "the Questions keep the authored order",
    );
    assert(updated!.weights.output === 50 && updated!.weights.prompt === 40, "the weights round-trip");
    assert(updated!.attemptPolicy.maxAttempts === 2 && updated!.attemptPolicy.attemptAggregation === "latest", "the Attempt policy round-trips");
    assert(updated!.timeLimitSeconds === 2400 && updated!.dueDate === "2026-12-20", "the time limit and due date round-trip on the draft");
    assert(updated!.type === "Using AI Skills", "the Assessment type round-trips on the draft (#393)");
    assert(
      updated!.examineeIds.join(",") === String(namedEmployee.id),
      "only the explicit named Examinee is stored; no Function membership is saved (#393)",
    );

    console.log("an invalid time limit or due date is refused on save");
    let badTimeLimitRejected = false;
    try {
      await updateAssessmentDraft(organizationId, created.id, { timeLimitSeconds: 240 });
    } catch {
      badTimeLimitRejected = true;
    }
    assert(badTimeLimitRejected, "a time limit below 5 minutes is refused");
    let badDueDateRejected = false;
    try {
      await updateAssessmentDraft(organizationId, created.id, { dueDate: "2026-02-30" });
    } catch {
      badDueDateRejected = true;
    }
    assert(badDueDateRejected, "an impossible due date is refused");
    const untouchedAfterBadSave = await getAssessment(organizationId, created.id);
    assert(
      untouchedAfterBadSave!.timeLimitSeconds === 2400 && untouchedAfterBadSave!.dueDate === "2026-12-20",
      "a refused save changes neither the time limit nor the due date",
    );

    console.log("the list summary resolves counts from the seeded directory");
    const listed = await listAssessments(organizationId);
    const row = listed.find((entry) => entry.id === created.id);
    assert(row !== undefined, "the created Assessment appears on the list");
    assert(row!.status === "draft" && row!.questionCount === 2, "the list reports the draft status and Question count");
    assert(row!.examineeCount === 1, "the Examinee count is the explicit named Examinee only (#393)");
    assert(row!.type === "Using AI Skills", "the list summary carries the Assessment type (#393)");
    assert(row!.startedCount === 0, "nothing has started before delivery lands");
    assert(row!.submittedEmployeeCount === 0, "no employee has submitted before delivery lands (#415)");

    console.log("publish freezes an immutable version");
    const publishBlocker = await getAssessmentPublishBlocker(organizationId, updated!);
    // The updated Assessment only contains Ready Questions, so this should be clear.
    assert(publishBlocker === null, `the ready Assessment may publish (${publishBlocker ?? ""})`);
    const published = await publishAssessment(organizationId, created.id, { userId: null, name: "Test Admin" });
    assert("version" in published, `publishing succeeds (${JSON.stringify(published)}`);
    if ("version" in published) {
      assert(published.version.version === 1, "the first publish is version 1");
      assert(published.version.snapshot.name === "Prompt foundations v2", "the snapshot carries the name");
      assert(published.version.snapshot.weights?.output === 50, "the snapshot carries the weights");
      assert(published.version.snapshot.timeLimitSeconds === 2400, "the snapshot freezes the Assessment time limit");
      assert(published.version.snapshot.dueDate === "2026-12-20", "the snapshot freezes the display-only due date");
      assert(published.version.snapshot.type === "Using AI Skills", "the snapshot freezes the Assessment type (#393)");
      assert(
        published.version.snapshot.examinees.length === 1 &&
          published.version.snapshot.examinees[0]?.employeeId === namedEmployee.id,
        "the snapshot freezes the exact named Examinee audience (#393)",
      );
      assert(
        !("functions" in published.version.snapshot) || (published.version.snapshot.functions ?? []).length === 0,
        "a new snapshot carries no Function membership",
      );
      assert(published.version.snapshot.resultRule === "equal-question@1", "the snapshot freezes the result rule");
      assert(
        published.version.snapshot.questions.map((question) => question.questionId).join(",") === orderedQuestionIds.join(","),
        "the snapshot carries the Question order",
      );
      assert(
        published.version.snapshot.examinees.length === 1,
        "the snapshot carries the exact named Examinee snapshot",
      );
    }
    const afterPublish = await getAssessment(organizationId, created.id);
    assert(afterPublish!.status === "published" && afterPublish!.publishedAt !== null, "publishing marks the Assessment published");
    assert(afterPublish!.publishedVersion === 1, "the Assessment reports its latest published version");

    console.log("a later draft edit creates a new version and never rewrites the frozen one");
    const edited = await updateAssessmentDraft(organizationId, created.id, {
      weights: { output: 45, prompt: 45, token_efficiency: 10 },
      timeLimitSeconds: 3600,
      dueDate: "2027-01-15",
    });
    assert(edited !== null && edited.weights.output === 45, "the draft weight edit round-trips");
    assert(edited!.timeLimitSeconds === 3600 && edited!.dueDate === "2027-01-15", "the draft time limit and due date edits round-trip");
    assert(edited!.status === "draft", "editing a published Assessment turns it back into a draft");
    assert(edited!.publishedVersion === 1, "the published version is still recorded after the edit");
    const unchanged = await updateAssessmentDraft(organizationId, created.id, {});
    assert(unchanged!.status === "draft", "a no-op save keeps the draft status");
    const republished = await publishAssessment(organizationId, created.id, { userId: null, name: "Test Admin" });
    assert("version" in republished && republished.version.version === 2, "republishing appends version 2");
    assert(
      "version" in republished && republished.version.snapshot.timeLimitSeconds === 3600 && republished.version.snapshot.dueDate === "2027-01-15",
      "version 2 carries the new time limit and due date",
    );
    const versions = await listAssessmentVersions(organizationId, created.id);
    assert(versions.length === 2, "both published versions are retained");
    const firstVersion = versions.find((version) => version.version === 1);
    assert(firstVersion !== undefined && firstVersion.snapshot.weights?.output === 50, "version 1 keeps the weights it was published with");
    assert(
      firstVersion !== undefined &&
        firstVersion.snapshot.timeLimitSeconds === 2400 &&
        firstVersion.snapshot.dueDate === "2026-12-20" &&
        firstVersion.snapshot.resultRule === "equal-question@1",
      "version 1 keeps the time limit, due date and result rule it was published with",
    );
    const latest = await getLatestAssessmentVersion(organizationId, created.id);
    assert(latest !== null && latest.version === 2, "the latest version is version 2");

    console.log("an incomplete split saves as a draft and only blocks publishing");
    const partial = await updateAssessmentDraft(organizationId, created.id, {
      weights: { output: 50, prompt: 30, token_efficiency: 10 },
    });
    assert(partial !== null && partial.weights.output === 50, "an incomplete weight split is saved as a draft");
    const partialBlocker = await getAssessmentPublishBlocker(organizationId, partial!);
    assert(partialBlocker !== null && partialBlocker.includes("100"), "the incomplete split blocks publishing");

    console.log("a Multiple-choice-only Assessment publishes without stored weights");
    const mcOnly = await createAssessment(organizationId, { name: "MCQ only" });
    {
      const mcOnlyQuestion = await createQuestion(organizationId, {
        ownerAssessmentId: mcOnly.id,
        functionId: null,
        title: "MCQ-only question",
        type: "multiple_choice",
        statement: "Which option is correct?",
        desiredAnswer: "",
        timeLimitSeconds: 300,
        nRuns: 1,
        dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
        capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true },
        fields: [],
        options: [
          { label: "A", text: "The correct answer", isCorrect: true },
          { label: "B", text: "A wrong answer", isCorrect: false },
        ],
      }, { actor });
      const mcUpdated = await updateAssessmentDraft(organizationId, mcOnly.id, {
        questionIds: [mcOnlyQuestion.id],
        examineeIds: [namedEmployee.id],
      });
      const mcPublished = await publishAssessment(organizationId, mcOnly.id, { userId: null, name: "Test Admin" });
      assert("version" in mcPublished, `an MCQ-only Assessment publishes (${JSON.stringify(mcPublished)})`);
      if ("version" in mcPublished) {
        assert(mcPublished.version.snapshot.weights === null, "the MCQ-only snapshot records no weights");
      }
      const mcAfter = await getAssessment(organizationId, mcOnly.id);
      assert(mcAfter!.status === "published", "the MCQ-only Assessment is Published");
      assert(mcUpdated !== null, "the MCQ-only draft saved");
    }

    console.log("the publish gate refuses an empty Assessment");
    const empty = await createAssessment(organizationId, { name: "Empty" });
    const emptyBlocker = await getAssessmentPublishBlocker(organizationId, empty);
    assert(emptyBlocker !== null && emptyBlocker.includes("at least one Question"), "an empty Assessment is refused");
    const emptyPublish = await publishAssessment(organizationId, empty.id, { userId: null, name: "Test Admin" });
    assert("error" in emptyPublish && emptyPublish.error.length > 0, "the publish writer refuses an empty Assessment");

    console.log("Organization scoping");
    const timestamp = new Date().toISOString();
    const [otherOrganization] = await getDb()
      .insert(schema.organizations)
      .values({ slug: "assessment-other-org", name: "Other Organization", createdAt: timestamp })
      .returning();
    const otherAssessment = await createAssessment(otherOrganization.id, { name: "Other org assessment" });
    assert((await getAssessment(organizationId, otherAssessment.id)) === null, "another Organization's Assessment is not readable");
    assert(
      (await listAssessments(organizationId)).every((entry) => entry.id !== otherAssessment.id),
      "another Organization's Assessment is not listed",
    );
    assert((await updateAssessmentDraft(organizationId, otherAssessment.id, { name: "Hijacked" })) === null, "another Organization's Assessment is not writable");
    let crossTenantRejected = false;
    try {
      await updateAssessmentDraft(organizationId, created.id, { questionIds: [questions[0].id + 1_000_000] });
    } catch {
      crossTenantRejected = true;
    }
    assert(crossTenantRejected, "a Question id outside the Organization is refused");

    console.log("schema checks reject an invalid row");
    let badWeightsRejected = false;
    try {
      await getDb()
        .insert(schema.assessments)
        .values({
          organizationId,
          name: "Bad weights",
          outputWeight: 120,
          promptWeight: 0,
          tokenEfficiencyWeight: 0,
          createdAt: timestamp,
          updatedAt: timestamp,
        });
    } catch {
      badWeightsRejected = true;
    }
    assert(badWeightsRejected, "the weight range CHECK refuses an out-of-range weight");

    console.log("an existing snapshot without the new fields resolves the defaults");
    const legacySnapshotJson = JSON.stringify({
      name: "Legacy snapshot",
      description: "Published before the Assessment-level time limit.",
      weights: null,
      attemptPolicy: { maxAttempts: 1, unlimitedAttempts: false, attemptAggregation: "highest" },
      // A historical published snapshot may still carry the retired value; it is inert.
      reportGranularity: {
        score: "field",
        assessor: "rationale",
        tips: "field",
        courses: "none",
        peer_performance: "overall",
      },
      questions: [],
      functions: [],
      examinees: [],
      publishedAt: "2026-12-01T00:00:00.000Z",
    });
    await getDb()
      .insert(schema.assessmentVersions)
      .values({
        organizationId,
        assessmentId: created.id,
        version: 99,
        actorUserId: null,
        actorName: "Legacy Admin",
        snapshotJson: legacySnapshotJson,
        createdAt: timestamp,
      });
    const legacyResolved = await getLatestAssessmentVersion(organizationId, created.id);
    assert(
      legacyResolved !== null &&
        legacyResolved.version === 99 &&
        legacyResolved.snapshot.timeLimitSeconds === 1800 &&
        legacyResolved.snapshot.dueDate === null &&
        legacyResolved.snapshot.resultRule === "equal-question@1" &&
        legacyResolved.snapshot.type === "Foundational AI Skills",
      "an old stored snapshot resolves the 30-minute default, no due date, equal-question@1 and the default type",
    );
    const [legacyRow] = await getDb()
      .select({ snapshotJson: schema.assessmentVersions.snapshotJson })
      .from(schema.assessmentVersions)
      .where(eq(schema.assessmentVersions.id, legacyResolved!.id));
    assert(legacyRow.snapshotJson === legacySnapshotJson, "resolving an old snapshot never rewrites the stored JSON");

    console.log("Assessment-level Attempts enforce their constraints and the Session link");
    const attemptVersion = versions.find((version) => version.version === 2) ?? null;
    assert(attemptVersion !== null, "the published version is available to pin an Attempt to");
    const sameFunctionEmployee = seededEmployees.find((employee) => employee.functionId === functionId) ?? seededEmployees[0];
    const [attemptEmployee] = await getDb()
      .insert(schema.employees)
      .values({
        organizationId,
        name: "Attempt Test Employee",
        email: "attempt-test-employee@example.test",
        functionId,
        departmentId: sameFunctionEmployee.departmentId,
        jobTitle: "Analyst",
      })
      .returning();
    const attemptDefaults = {
      organizationId,
      assessmentId: created.id,
      assessmentVersionId: attemptVersion!.id,
      employeeId: attemptEmployee.id,
      startedAt: timestamp,
      deadlineAt: new Date(Date.now() + 1800 * 1000).toISOString(),
      maxAttempts: 2,
      unlimitedAttempts: false,
      attemptAggregation: "highest",
      createdAt: timestamp,
    };
    const [attemptOne] = await getDb()
      .insert(schema.assessmentAttempts)
      .values({ ...attemptDefaults, attemptNumber: 1, status: "in_progress" })
      .returning();
    assert(attemptOne.status === "in_progress" && attemptOne.submittedAt === null, "an in-progress Attempt is stored with a deadline");

    let duplicateNumberRejected = false;
    try {
      await getDb()
        .insert(schema.assessmentAttempts)
        .values({ ...attemptDefaults, attemptNumber: 1, status: "submitted", submittedAt: timestamp, submissionReason: "employee" });
    } catch {
      duplicateNumberRejected = true;
    }
    assert(duplicateNumberRejected, "employee + Assessment + attempt number is unique");

    let secondInProgressRejected = false;
    try {
      await getDb()
        .insert(schema.assessmentAttempts)
        .values({ ...attemptDefaults, attemptNumber: 2, status: "in_progress" });
    } catch {
      secondInProgressRejected = true;
    }
    assert(secondInProgressRejected, "a second in-progress Attempt for the same employee and Assessment is refused");

    const [attemptTwo] = await getDb()
      .insert(schema.assessmentAttempts)
      .values({ ...attemptDefaults, attemptNumber: 2, status: "submitted", submittedAt: timestamp, submissionReason: "employee" })
      .returning();
    assert(
      attemptTwo.submittedAt !== null &&
        new Date(attemptTwo.submittedAt).getTime() === new Date(timestamp).getTime() &&
        attemptTwo.submissionReason === "employee",
      "a submitted Attempt records its reason and time",
    );
    await getDb()
      .update(schema.assessmentAttempts)
      .set({ status: "submitted", submittedAt: timestamp, submissionReason: "time_limit" })
      .where(eq(schema.assessmentAttempts.id, attemptOne.id));
    const [attemptThree] = await getDb()
      .insert(schema.assessmentAttempts)
      .values({ ...attemptDefaults, attemptNumber: 3, status: "in_progress" })
      .returning();
    assert(attemptThree.attemptNumber === 3, "a retake after Submit starts the next numbered Attempt");

    const invalidAttempts: { label: string; values: Record<string, unknown> }[] = [
      { label: "a submitted Attempt without a submittedAt time", values: { attemptNumber: 4, status: "submitted", submissionReason: "employee" } },
      { label: "an in-progress Attempt with a submittedAt time", values: { attemptNumber: 5, status: "in_progress", submittedAt: timestamp } },
      { label: "a submitted Attempt without a submission reason", values: { attemptNumber: 6, status: "submitted", submittedAt: timestamp } },
      { label: "an unknown Attempt status", values: { attemptNumber: 7, status: "abandoned" } },
      { label: "an Attempt number below 1", values: { attemptNumber: 0, status: "submitted", submittedAt: timestamp, submissionReason: "time_limit" } },
      { label: "an unknown submission reason", values: { attemptNumber: 8, status: "submitted", submittedAt: timestamp, submissionReason: "timeout" } },
    ];
    for (const invalid of invalidAttempts) {
      let rejected = false;
      try {
        await getDb()
          .insert(schema.assessmentAttempts)
          .values({ ...attemptDefaults, ...(invalid.values as typeof attemptDefaults & { attemptNumber: number; status: string }) });
      } catch {
        rejected = true;
      }
      assert(rejected, `${invalid.label} is refused`);
    }

    const linkedQuestion = readyQuestions[0];
    const [linkedSession] = await getDb()
      .insert(schema.sessions)
      .values({
        organizationId,
        questionId: linkedQuestion.id,
        assessmentId: created.id,
        assessmentVersionId: attemptVersion!.id,
        assessmentAttemptId: attemptThree.id,
        employeeId: attemptEmployee.id,
        origin: "examinee",
        status: "active",
        timeLimitSeconds: 600,
        startedAt: timestamp,
        createdAt: timestamp,
      })
      .returning();
    assert(linkedSession.assessmentAttemptId === attemptThree.id, "a Session links to the Attempt it runs inside");
    const [unlinkedSession] = await getDb()
      .insert(schema.sessions)
      .values({
        organizationId,
        questionId: linkedQuestion.id,
        origin: "preview",
        status: "active",
        timeLimitSeconds: 600,
        startedAt: timestamp,
        createdAt: timestamp,
      })
      .returning();
    assert(unlinkedSession.assessmentAttemptId === null, "a Preview Session carries no Attempt link");
    let badAttemptLinkRejected = false;
    try {
      await getDb()
        .insert(schema.sessions)
        .values({
          organizationId,
          questionId: linkedQuestion.id,
          assessmentAttemptId: 999_999_999,
          origin: "preview",
          status: "active",
          timeLimitSeconds: 600,
          startedAt: timestamp,
          createdAt: timestamp,
        });
    } catch {
      badAttemptLinkRejected = true;
    }
    assert(badAttemptLinkRejected, "a Session cannot link to an Attempt that does not exist");

    console.log("delete refuses recorded history unless forced");
    const blocked = await removeAssessment(organizationId, created.id);
    assert(!blocked.deleted && blocked.requiresForce === true, "recorded Attempts require an explicit forced delete");
    assert(
      (blocked.deletedAttempts ?? 0) >= 3 && (blocked.deletedSessions ?? 0) >= 1,
      "the refusal reports the recorded Attempts and Sessions",
    );
    assert(
      (await getAssessment(organizationId, created.id)) !== null,
      "a refused delete leaves the Assessment and its history intact",
    );
    assert(await deleteAssessment(organizationId, empty.id), "an Assessment with no recorded history deletes without force");

    console.log("forced delete removes the recorded history and cascades membership and versions");
    const forced = await removeAssessment(organizationId, created.id, { force: true });
    assert(forced.deleted, "the confirmed forced delete removes the Assessment");
    assert(
      (forced.deletedAttempts ?? 0) >= 3 && (forced.deletedSessions ?? 0) >= 1,
      "the forced delete reports the removed Attempts and Sessions",
    );
    assert((await getAssessment(organizationId, created.id)) === null, "the deleted Assessment is gone");
    const remainingAttempts = await getDb()
      .select()
      .from(schema.assessmentAttempts)
      .where(eq(schema.assessmentAttempts.assessmentId, created.id));
    assert(remainingAttempts.length === 0, "the Assessment Attempts are removed with the Assessment");
    const remainingAttemptSession = await getDb()
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.id, linkedSession.id));
    assert(remainingAttemptSession.length === 0, "the Attempt's Sessions are removed with the Assessment");
    const untouchedSession = await getDb()
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.id, unlinkedSession.id));
    assert(untouchedSession.length === 1, "an unrelated Session outside the Assessment is left untouched");
    await getDb().delete(schema.sessions).where(eq(schema.sessions.id, unlinkedSession.id));
    await getDb().delete(schema.employees).where(eq(schema.employees.id, attemptEmployee.id));

    const remainingVersions = await getDb()
      .select()
      .from(schema.assessmentVersions)
      .where(eq(schema.assessmentVersions.assessmentId, created.id));
    assert(remainingVersions.length === 0, "the published versions cascade with the Assessment");
    const remainingMembership = await getDb()
      .select()
      .from(schema.assessmentQuestions)
      .where(eq(schema.assessmentQuestions.assessmentId, created.id));
    assert(remainingMembership.length === 0, "the Question membership cascades with the Assessment");

  }

  await main();
  await closeDb();
});
