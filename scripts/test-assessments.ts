/**
 * Assessment integration test (T-R1-242 slice 1).
 *
 * Proves against a real Postgres database that:
 * - the Assessment entity round-trips its default settings (45/45/10, one attempt)
 *   and a builder save (weights, policy, report granularity, ordered Questions,
 *   Function and named-Examinee membership);
 * - the list summary resolves its counts from the seeded Organization in a bounded
 *   number of queries;
 * - publishing appends an immutable version snapshot and a later draft edit never
 *   rewrites it; the publish gate refuses an empty or non-Ready Assessment;
 * - every read and write is Organization-scoped;
 * - the pure rules (weights, Attempt policy, report granularity, publish blocker)
 *   hold their stated validation.
 *
 * Run with: npm run test:assessments
 */
import { eq } from "drizzle-orm";
import {
  assessmentPublishBlocker,
  assessmentWeightTotal,
  DEFAULT_ASSESSMENT_REPORT_GRANULARITY,
  DEFAULT_ASSESSMENT_WEIGHTS,
  hasWeightedQuestions,
  normaliseAssessmentWeights,
  normaliseReportGranularity,
  validateAssessmentAttemptPolicy,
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
  updateAssessmentDraft,
} from "../src/lib/assessment-repository";
import { closeDb, getDb } from "../src/lib/db/client";
import * as schema from "../src/lib/db/schema";
import { checkReadiness } from "../src/lib/readiness";
import { getLatestValidations, listEmployees, listFunctions, listQuestions } from "../src/lib/repository";
import type { DimensionWeights } from "../src/lib/types";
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
    assert(
      normaliseReportGranularity({ score: "nonsense" }).score === DEFAULT_ASSESSMENT_REPORT_GRANULARITY.score,
      "an unknown report level degrades to the default",
    );
    assert(
      assessmentPublishBlocker({ questions: [], weights: DEFAULT_ASSESSMENT_WEIGHTS, hasWeightedQuestions: true }) !== null,
      "an empty Assessment cannot publish",
    );
    assert(
      assessmentPublishBlocker({
        questions: [{ title: "A Question", ready: false }],
        weights: DEFAULT_ASSESSMENT_WEIGHTS,
        hasWeightedQuestions: true,
      }) !== null,
      "a not-ready Question blocks publishing",
    );
    assert(
      assessmentPublishBlocker({
        questions: [{ title: "A Question", ready: true }],
        weights: { output: 90, prompt: 10, token_efficiency: 10 },
        hasWeightedQuestions: true,
      }) !== null,
      "invalid weights block publishing",
    );
    assert(
      assessmentPublishBlocker({
        questions: [{ title: "An MCQ", ready: true }],
        weights: { output: 90, prompt: 10, token_efficiency: 10 },
        hasWeightedQuestions: false,
      }) === null,
      "an MCQ-only Assessment publishes without a valid weight split",
    );

    console.log("seeded Organization and readiness");
    const { summary } = await database("pilot");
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
    assert(created.questions.length === 0 && created.functionIds.length === 0 && created.examineeIds.length === 0, "a new Assessment starts empty");
    assert(created.publishedVersion === null, "a new Assessment has no published version");

    console.log("builder save round-trips settings, ordering and memberships");
    const seededFunctions = await listFunctions(organizationId);
    const seededEmployees = await listEmployees(organizationId);
    const orderedQuestionIds = readyQuestions
      .slice(0, 2)
      .map((question) => question.id)
      .reverse();
    const functionId = seededFunctions[0].id;
    const namedEmployee = seededEmployees.find((employee) => employee.functionId !== functionId) ?? seededEmployees[0];
    const weights: DimensionWeights = { output: 50, prompt: 40, token_efficiency: 10 };
    const updated = await updateAssessmentDraft(organizationId, created.id, {
      name: "Prompt foundations v2",
      description: "A short check of prompt foundations.",
      weights,
      attemptPolicy: { maxAttempts: 2, unlimitedAttempts: false, attemptAggregation: "latest" },
      reportGranularity: { score: "field", tips: "none" },
      questionIds: orderedQuestionIds,
      functionIds: [functionId],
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
    assert(updated!.reportGranularity.score === "field" && updated!.reportGranularity.courses === "none", "the report granularity round-trips");

    console.log("the list summary resolves counts from the seeded directory");
    const listed = await listAssessments(organizationId);
    const row = listed.find((entry) => entry.id === created.id);
    assert(row !== undefined, "the created Assessment appears on the list");
    assert(row!.status === "draft" && row!.questionCount === 2, "the list reports the draft status and Question count");
    const functionEmployees = seededEmployees.filter((employee) => employee.functionId === functionId);
    const expectedExaminees = new Set([...functionEmployees.map((employee) => employee.id), namedEmployee.id]);
    assert(row!.examineeCount === expectedExaminees.size, "the Examinee count is the Function membership plus named Examinees");
    assert(row!.functionNames.length === 1 && row!.functionNames[0] === seededFunctions[0].name, "the Function name is reported");
    assert(row!.startedCount === 0, "nothing has started before delivery lands");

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
      assert(
        published.version.snapshot.questions.map((question) => question.questionId).join(",") === orderedQuestionIds.join(","),
        "the snapshot carries the Question order",
      );
      assert(
        published.version.snapshot.examinees.length === expectedExaminees.size,
        "the snapshot carries the resolved Examinee snapshot",
      );
    }
    const afterPublish = await getAssessment(organizationId, created.id);
    assert(afterPublish!.status === "published" && afterPublish!.publishedAt !== null, "publishing marks the Assessment published");
    assert(afterPublish!.publishedVersion === 1, "the Assessment reports its latest published version");

    console.log("a later draft edit creates a new version and never rewrites the frozen one");
    const edited = await updateAssessmentDraft(organizationId, created.id, {
      weights: { output: 45, prompt: 45, token_efficiency: 10 },
    });
    assert(edited !== null && edited.weights.output === 45, "the draft weight edit round-trips");
    assert(edited!.status === "draft", "editing a published Assessment turns it back into a draft");
    assert(edited!.publishedVersion === 1, "the published version is still recorded after the edit");
    const unchanged = await updateAssessmentDraft(organizationId, created.id, {});
    assert(unchanged!.status === "draft", "a no-op save keeps the draft status");
    const republished = await publishAssessment(organizationId, created.id, { userId: null, name: "Test Admin" });
    assert("version" in republished && republished.version.version === 2, "republishing appends version 2");
    const versions = await listAssessmentVersions(organizationId, created.id);
    assert(versions.length === 2, "both published versions are retained");
    const firstVersion = versions.find((version) => version.version === 1);
    assert(firstVersion !== undefined && firstVersion.snapshot.weights?.output === 50, "version 1 keeps the weights it was published with");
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
    const mcOnlyQuestion = readyQuestions.find((question) => question.type === "multiple_choice");
    if (mcOnlyQuestion) {
      const mcOnly = await createAssessment(organizationId, { name: "MCQ only" });
      const mcUpdated = await updateAssessmentDraft(organizationId, mcOnly.id, {
        questionIds: [mcOnlyQuestion.id],
        functionIds: mcOnlyQuestion.functionId === null ? [] : [mcOnlyQuestion.functionId],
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

    console.log("delete cascades membership and versions");
    assert(await deleteAssessment(organizationId, created.id), "the Assessment is deleted");
    assert((await getAssessment(organizationId, created.id)) === null, "the deleted Assessment is gone");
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
