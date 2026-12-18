/**
 * Persistence port integration test.
 *
 * Proves against a real Postgres database that:
 * - `npm run seed` rebuilds the demo dataset offline from the committed fixtures;
 * - the seed is repeatable and scoped to the demo Organization;
 * - every repository read and write is Organization-scoped, so one tenant cannot
 *   see or write another tenant's records;
 * - the admin surfaces' data (dashboard, question log, readiness) resolves from
 *   the seeded Postgres dataset;
 * - no SQLite runtime or local database file remains.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test` (TEST_DATABASE_URL, or DATABASE_URL with `_test`
 * appended). Never point this at a development or production database.
 *
 * Run with: npm run test:persistence
 */
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { buildDashboard } from "../src/lib/analytics";
import { closeDb, getDb, getPool } from "../src/lib/db/client";
import { loadFixtures } from "../src/lib/fixtures";
import {
  assessmentAttempts,
  assessmentExaminees,
  assessmentQuestions,
  assessmentVersions,
  assessments as assessmentsTable,
  attempts,
  events,
  functions,
  organizations,
  sessions,
  users,
  validations,
} from "../src/lib/db/schema";
import {
  buildAssessmentAttemptResultInput,
  buildEmployeeAssessmentsList,
  buildEmployeeHomeData,
} from "../src/lib/assessment-attempt-reads";
import { buildEmployeeDashboard } from "../src/lib/employee-home";
import { learnerLabelForScore } from "../src/lib/learner-labels";
import { computeEmployeeAssessmentReport } from "../src/lib/employee-assessment-report";
import {
  countAttempts,
  createQuestion,
  deleteQuestion,
  getLatestValidation,
  getQuestionByKey,
  insertAttempt,
  listDepartments,
  listEmployees,
  listFunctions,
  listAttemptFacts,
  listQuestionSummaries,
  listQuestions,
  updateQuestion,
} from "../src/lib/repository";
import { checkReadiness } from "../src/lib/readiness";
import {
  AuthIdentityError,
  createEmployeeAccount,
  exchangeInvite,
  listEmployeeAccountStatuses,
} from "../src/lib/auth/identity";
import { getSessionEvents, getSessionReport, verifyEventChain } from "../src/lib/engine";
import { seedDemoData } from "../src/lib/seed";
import { DEMO_ORGANIZATION_SLUG } from "../src/lib/tenancy";
import { CONVERSATION_JUDGE_PROTOCOL_VERSION } from "../src/lib/judge";
import { defaultWeights } from "../src/lib/question-config";
import { defaultPromptFields } from "../src/lib/question-config";
import type { RubricField } from "../src/lib/types";
import { scanLegacy } from "./guard-legacy";
import { PILOT_SEED_QUESTION_KEYS, SEED_QUESTIONS, seedQuestionsForProfile } from "../src/lib/legacy-seed-content";
import { MCQ_BANK_CATEGORY_GROUPS, MCQ_BANK_QUESTIONS } from "../src/lib/mcq-bank-content";
import { SEED_COUNTS, SEED_DEMO_BREAKDOWN } from "./legacy-seed-counts";
import type { AssessmentVersionSnapshot } from "../src/lib/types";
import { suite, assert, equal, database } from "../tests/harness/index";

suite("persistence", async () => {

/**
 * Proves the seeded history is Assessment-level Attempts (#347) for one profile:
 * every delivered Assessment carries finished, submitted Attempts pinned to its
 * published version and policy snapshot; every Attempt's Questions are its
 * pinned snapshot's Sessions in order, linked through `sessions.assessment_attempt_id`;
 * the per-Question `attempts` rows stay Session records; a seeded finished Attempt
 * renders real report inputs (label, dimensions, strengths/gaps, courses, 0-rule
 * and the same-version cohort); and the seeded review employees see their history
 * through the canonical read models.
 */
async function assertSeededAssessmentAttempts(args: {
  organizationId: number;
  profile: "pilot" | "full";
}): Promise<void> {
  const { organizationId, profile } = args;
  const counts = SEED_COUNTS[profile];
  const expectedAssessmentAttempts =
    profile === "pilot"
      ? SEED_DEMO_BREAKDOWN.pilotPromptFoundationsAttempts +
        SEED_DEMO_BREAKDOWN.pilotVendorSpendAttempts +
        SEED_DEMO_BREAKDOWN.incidentResponseAttempts +
        SEED_DEMO_BREAKDOWN.orderingAttempts +
        SEED_DEMO_BREAKDOWN.pilotMeetingNotesAttempts
      : SEED_DEMO_BREAKDOWN.fullPromptFoundationsAttempts +
        SEED_DEMO_BREAKDOWN.fullVendorSpendAttempts +
        SEED_DEMO_BREAKDOWN.incidentResponseAttempts +
        SEED_DEMO_BREAKDOWN.orderingAttempts +
        SEED_DEMO_BREAKDOWN.fullMeetingNotesAttempts;
  equal(counts.assessmentAttempts, expectedAssessmentAttempts, `${profile}: the canonical Assessment Attempt count sums its Assessments`);
  const expectedLinkedSessions =
    profile === "pilot"
      ? SEED_DEMO_BREAKDOWN.pilotPromptFoundationsAttempts +
        SEED_DEMO_BREAKDOWN.pilotVendorSpendAttempts +
        SEED_DEMO_BREAKDOWN.incidentResponseAttempts +
        SEED_DEMO_BREAKDOWN.orderingAttempts +
        SEED_DEMO_BREAKDOWN.pilotMeetingNotesAttempts
      : SEED_DEMO_BREAKDOWN.fullPromptFoundationsAttempts * 3 +
        SEED_DEMO_BREAKDOWN.fullVendorSpendAttempts * 9 +
        SEED_DEMO_BREAKDOWN.incidentResponseAttempts * 4 +
        SEED_DEMO_BREAKDOWN.orderingAttempts +
        SEED_DEMO_BREAKDOWN.fullMeetingNotesAttempts;
  const expectedLegacySessions = 0;
  equal(expectedLinkedSessions + expectedLegacySessions, counts.attempts, `${profile}: every Session record is an Attempt Session; no direct Sessions remain`);

  const db = getDb();
  const assessmentRows = await db.select().from(assessmentsTable).where(eq(assessmentsTable.organizationId, organizationId));
  assert(assessmentRows.length === counts.assessments, `${profile}: the seed authors its ${counts.assessments} Assessments`);
  const existingAssessmentNames = [
    "Prompt foundations",
    "Vendor spend audit",
    "Incident response essentials",
    "Ordering essentials",
    "Meeting notes to action list",
    "Q3 customer insight",
  ];
  const bankAssessmentNames = MCQ_BANK_CATEGORY_GROUPS.map((group) => group.assessmentName);
  equal(
    assessmentRows.filter((row) => row.status === "published").map((row) => row.name).sort(),
    [...existingAssessmentNames.filter((name) => name !== "Q3 customer insight"), ...(profile === "full" ? bankAssessmentNames : [])].sort(),
    `${profile}: the existing published Assessments stay published and Q3 customer insight stays a draft`,
  );

  const allQuestionRows = await listQuestions(organizationId);
  const questionKeyById = new Map(allQuestionRows.map((question) => [question.id, question.key] as const));
  const membershipRows = await db.select().from(assessmentQuestions);
  const membershipByAssessment = new Map<number, string[]>();
  for (const row of membershipRows) {
    const key = questionKeyById.get(row.questionId);
    if (!key) continue;
    const list = membershipByAssessment.get(row.assessmentId) ?? [];
    list.push(key);
    membershipByAssessment.set(row.assessmentId, list);
  }
  const expectedExistingMembership: Record<string, string[]> =
    profile === "pilot"
      ? {
          "Prompt foundations": ["operations-fix-prioritisation-evidence"],
          "Vendor spend audit": ["finance-vendor-invoice-audit"],
          "Incident response essentials": ["it-json-incident-extraction"],
          "Ordering essentials": ["it-incident-response-order"],
          "Meeting notes to action list": ["meeting-notes-to-action-list"],
          "Q3 customer insight": [],
        }
      : {
          "Prompt foundations": [
            "sales-northwind-risk-register",
            "finance-vendor-invoice-audit",
            "operations-forecast-handover-audit",
          ],
          "Vendor spend audit": [
            "sales-northwind-client-brief",
            "finance-meridian-renewal-negotiation",
            "operations-harbor-supplier-replan",
            "sales-kestrel-save-plan",
            "finance-gross-margin-bridge-workbook",
            "sales-pipeline-commit-model-workbook",
            "operations-depot-maintenance-schedule",
            "operations-customer-fix-priority",
            "operations-fix-prioritisation-evidence",
          ],
          "Incident response essentials": [
            "it-json-incident-extraction",
            "it-prompt-reconciliation-techniques",
            "it-aurora-incident-postmortem",
            "it-saas-licence-rationalisation-workbook",
          ],
          "Ordering essentials": ["it-incident-response-order"],
          "Meeting notes to action list": ["meeting-notes-to-action-list"],
          "Q3 customer insight": [
            "sales-invented-figures-controls",
            "operations-supplier-escalation-summary",
            "finance-lease-classification-prompt",
          ],
        };
  for (const name of existingAssessmentNames) {
    const row = assessmentRows.find((entry) => entry.name === name);
    if (!row) throw new Error(`${profile}: the existing Assessment "${name}" is missing.`);
    equal(
      (membershipByAssessment.get(row.id) ?? []).slice().sort(),
      expectedExistingMembership[name]!.slice().sort(),
      `${profile}: the existing Assessment "${name}" keeps its exact Questions`,
    );
  }

  const bankRows = assessmentRows.filter((row) => (bankAssessmentNames as string[]).includes(row.name));
  const bankQuestionIds = new Set<number>();
  const bankAssessmentIds = new Set<number>();
  if (profile === "pilot") {
    assert(bankRows.length === 0, "pilot: no MCQ-bank Assessment is seeded");
    assert(
      allQuestionRows.every((question) => !MCQ_BANK_QUESTIONS.some((bank) => bank.key === question.key)),
      "pilot: no MCQ-bank Question is seeded",
    );
  } else {
    equal(bankRows.length, 3, "full: the three MCQ-bank Assessments are seeded");
    const bankKeySet = new Set(MCQ_BANK_QUESTIONS.map((question) => question.key));
    const bankQuestions = allQuestionRows.filter((question) => bankKeySet.has(question.key));
    equal(bankQuestions.length, 134, "full: all 134 MCQ-bank Questions are seeded");
    const bankContentByKey = new Map(MCQ_BANK_QUESTIONS.map((question) => [question.key, question] as const));
    assert(
      bankQuestions.every((question) => {
        const content = bankContentByKey.get(question.key);
        if (!content) return false;
        const correctLabels = question.options
          .filter((option) => option.isCorrect)
          .map((option) => option.label)
          .sort()
          .join(",");
        const expectedLabels = content.options
          .filter((option) => option.isCorrect)
          .map((option) => option.label)
          .sort()
          .join(",");
        return (
          question.type === "multiple_choice" &&
          question.ownerAssessmentId !== null &&
          question.fields.length === 0 &&
          question.desiredAnswer === "" &&
          (question.rationale ?? "") === content.rationale &&
          question.title === content.title &&
          question.statement === content.statement &&
          question.timeLimitSeconds === content.timeLimitSeconds &&
          question.options.length === 4 &&
          question.options.every((option) => option.text.trim() !== "") &&
          correctLabels === expectedLabels &&
          checkReadiness(question, null).status === "ready"
        );
      }),
      "full: every MCQ-bank Question is Ready with the mapped key, title, statement, options, correct pair and rationale",
    );
    const examineeRows = await db.select().from(assessmentExaminees);
    for (const group of MCQ_BANK_CATEGORY_GROUPS) {
      const assessment = bankRows.find((row) => row.name === group.assessmentName);
      if (!assessment) throw new Error(`full: the bank Assessment "${group.assessmentName}" is missing.`);
      bankAssessmentIds.add(assessment.id);
      assert(assessment.status === "published", `full: "${group.assessmentName}" is published`);
      equal(assessment.assessmentType, group.assessmentName, `full: "${group.assessmentName}" uses its Learning category as Assessment type`);
      equal(assessment.timeLimitSeconds, group.timeLimitSeconds, `full: "${group.assessmentName}" sums its Questions' Est. time`);
      equal(assessment.maxAttempts, 1, `full: "${group.assessmentName}" allows one Attempt`);
      const owned = bankQuestions.filter((question) => question.ownerAssessmentId === assessment.id);
      equal(owned.length, group.questionKeys.length, `full: "${group.assessmentName}" owns its ${group.questionKeys.length} bank Questions`);
      equal(
        owned.map((question) => question.key).sort(),
        group.questionKeys.slice().sort(),
        `full: "${group.assessmentName}" owns exactly its Learning-category Questions`,
      );
      equal(
        examineeRows.filter((row) => row.assessmentId === assessment.id).length,
        counts.employees,
        `full: "${group.assessmentName}" is delivered to every seeded Employee`,
      );
    }
    for (const question of bankQuestions) bankQuestionIds.add(question.id);
  }

  const attemptRows = await db.select().from(assessmentAttempts).where(eq(assessmentAttempts.organizationId, organizationId));
  equal(attemptRows.length, counts.assessmentAttempts, `${profile}: the seed writes ${counts.assessmentAttempts} Assessment-level Attempts`);
  const versionRows = await db.select().from(assessmentVersions).where(eq(assessmentVersions.organizationId, organizationId));
  const versionById = new Map(versionRows.map((row) => [row.id, row]));
  const snapshotByVersion = new Map<number, AssessmentVersionSnapshot>();
  for (const row of attemptRows) {
    const version = versionById.get(row.assessmentVersionId);
    assert(version !== undefined && version.assessmentId === row.assessmentId, `${profile}: an Attempt pins its Assessment's published version`);
    if (!version) continue;
    let snapshot = snapshotByVersion.get(version.id);
    if (!snapshot) {
      snapshot = JSON.parse(version.snapshotJson) as AssessmentVersionSnapshot;
      snapshotByVersion.set(version.id, snapshot);
    }
    equal(version.version, 1, `${profile}: the seeded Attempt pins the first published version`);
    equal(row.attemptNumber, 1, `${profile}: the seeded employee takes one Attempt per Assessment`);
    assert(row.status === "submitted" && row.submissionReason === "employee" && row.submittedAt !== null, `${profile}: every seeded Attempt is submitted by the employee`);
    assert(
      snapshot.examinees.some((examinee) => examinee.employeeId === row.employeeId),
      `${profile}: the Attempt's employee is in the pinned Examinee snapshot`,
    );
    equal(
      Date.parse(row.deadlineAt) - Date.parse(row.startedAt),
      snapshot.timeLimitSeconds * 1000,
      `${profile}: the deadline is the pinned version's time limit from Start`,
    );
    assert(
      Date.parse(row.submittedAt!) >= Date.parse(row.startedAt) && Date.parse(row.submittedAt!) < Date.parse(row.deadlineAt),
      `${profile}: the employee submits before the deadline`,
    );
    equal(row.maxAttempts, snapshot.attemptPolicy.maxAttempts, `${profile}: the Attempt snapshots the pinned max attempts`);
    equal(row.unlimitedAttempts, snapshot.attemptPolicy.unlimitedAttempts === true, `${profile}: the Attempt snapshots the pinned Unlimited policy`);
    equal(row.attemptAggregation, snapshot.attemptPolicy.attemptAggregation, `${profile}: the Attempt snapshots the pinned aggregation`);
  }

  const sessionRows = await db.select().from(sessions).where(eq(sessions.organizationId, organizationId));
  equal(sessionRows.length, counts.attempts, `${profile}: the seed writes its ${counts.attempts} Session records`);
  const linked = sessionRows.filter((row) => row.assessmentAttemptId !== null);
  const direct = sessionRows.filter((row) => row.assessmentAttemptId === null);
  equal(linked.length, expectedLinkedSessions, `${profile}: the delivered Assessments carry ${expectedLinkedSessions} linked Sessions`);
  equal(direct.length, expectedLegacySessions, `${profile}: ${expectedLegacySessions} fixture Sessions stay direct Session records`);
  assert(
    linked.every((row) => row.origin === "examinee" && row.status === "finished"),
    `${profile}: every Assessment Session is a finished examinee Session`,
  );
  const linkedByAttempt = new Map<number, typeof sessionRows>();
  for (const row of linked) {
    const list = linkedByAttempt.get(row.assessmentAttemptId!) ?? [];
    list.push(row);
    linkedByAttempt.set(row.assessmentAttemptId!, list);
  }
  for (const row of attemptRows) {
    const snapshot = snapshotByVersion.get(row.assessmentVersionId);
    if (!snapshot) throw new Error("The Attempt's snapshot was not resolved.");
    const expectedQuestionIds = snapshot.questions.map((question) => question.questionId);
    const sessionsForAttempt = (linkedByAttempt.get(row.id) ?? [])
      .slice()
      .sort((left, right) => left.id - right.id);
    equal(sessionsForAttempt.length, expectedQuestionIds.length, `${profile}: the Attempt has one Session per pinned Question`);
    equal(
      sessionsForAttempt.map((session) => session.questionId),
      expectedQuestionIds,
      `${profile}: the Sessions run in the pinned version's Question order`,
    );
    for (const session of sessionsForAttempt) {
      equal(session.assessmentId, row.assessmentId, `${profile}: the Session links its Attempt's Assessment`);
      equal(session.assessmentVersionId, row.assessmentVersionId, `${profile}: the Session pins its Attempt's version`);
      equal(session.employeeId, row.employeeId, `${profile}: the Session belongs to the Attempt's employee`);
      assert(
        session.timeLimitSeconds > 0 && session.timeLimitSeconds <= snapshot.timeLimitSeconds,
        `${profile}: the Session's limit is the remaining Attempt seconds at Start`,
      );
    }
  }

  // The per-Question `attempts` rows remain Session records (one per Session),
  // never Assessment-level Attempts: they are a different table and a different count.
  const legacyAttemptRows = await db.select().from(attempts).where(eq(attempts.organizationId, organizationId));
  equal(legacyAttemptRows.length, counts.attempts, `${profile}: the engine still writes one per-Question Session record per Session`);
  assert(
    legacyAttemptRows.every((row) => row.sessionId !== null),
    `${profile}: every per-Question Session record links its Session`,
  );
  if (profile === "full") {
    assert(
      sessionRows.every((row) => !bankQuestionIds.has(row.questionId)),
      "full: the MCQ bank has no seeded Session history",
    );
    assert(
      legacyAttemptRows.every((row) => !bankQuestionIds.has(row.questionId)),
      "full: the MCQ bank has no seeded per-Question Session records",
    );
    assert(
      attemptRows.every((row) => !bankAssessmentIds.has(row.assessmentId)),
      "full: the MCQ bank Assessments carry no seeded Attempt history",
    );
  }
  if (profile === "full") {
    assert(
      attemptRows.length !== legacyAttemptRows.length,
      "full: the Assessment-level Attempt count is not the per-Question Session-row count",
    );
  } else {
    equal(
      attemptRows.length,
      legacyAttemptRows.length,
      "pilot: every Attempt carries one Question, so the two counts coincide while staying different tables",
    );
  }

  assert(
    direct.length === 0,
    `${profile}: the clean reseed creates no direct Session records (#394/#395)`,
  );

  console.log("seeded employees see their Attempt history through the real read models");
  const seededEmployees = await listEmployees(organizationId);
  const amara = seededEmployees.find((employee) => employee.email === "amara.okafor@hk.pwc.com");
  const keiko = seededEmployees.find((employee) => employee.email === "keiko.duarte@hk.pwc.com");
  const ben = seededEmployees.find((employee) => employee.email === "ben.rossi@hk.pwc.com");
  const bruno = seededEmployees.find((employee) => employee.email === "bruno.mbeki@hk.pwc.com");
  if (!amara || !keiko || !ben || !bruno) throw new Error("The seeded review/case employees are missing.");
  const nowIso = new Date().toISOString();

  const amaraList = await buildEmployeeAssessmentsList({ organizationId, employeeId: amara.id, now: nowIso });
  const amaraPrompt = amaraList.find((row) => row.name === "Prompt foundations");
  const amaraVendor = amaraList.find((row) => row.name === "Vendor spend audit");
  assert(amaraPrompt !== undefined && amaraVendor !== undefined, `${profile}: Amara is delivered both Business Assessments`);
  assert(
    amaraList.some((row) => row.name === "Meeting notes to action list"),
    `${profile}: Amara is delivered the Meeting notes to action list Assessment (#396)`,
  );
  if (profile === "pilot") {
    assert(
      amaraPrompt!.state === "not_started" && amaraPrompt!.questionsTotal === 1 && amaraPrompt!.attemptsUsed === 0 && amaraPrompt!.canStart,
      "pilot: Amara's Prompt foundations (one Question) is not started and startable",
    );
    assert(
      amaraVendor!.state === "completed" && amaraVendor!.questionsTotal === 1 && amaraVendor!.attemptsUsed === 1,
      "pilot: Amara's Vendor spend audit (one Question) is completed with one Attempt used",
    );
    equal(amaraVendor!.finalScore, 100, "pilot: Amara's Vendor spend audit Final Score derives from her scored Single prompt Session");
    equal(amaraVendor!.attempts.length, 1, "pilot: Amara's completed row expands into her one Attempt");
    equal(amaraVendor!.attempts[0]!.score, 100, "pilot: the Attempt row carries its own derived score");
  } else {
    assert(
      amaraPrompt!.state === "completed" && amaraPrompt!.questionsTotal === 3 && amaraPrompt!.attemptsUsed === 1 && amaraPrompt!.remainingAttempts === 1,
      "full: Amara's Prompt foundations (three Single prompt Questions) is completed with one of two Attempts used",
    );
    assert(
      amaraVendor!.state === "not_started" && amaraVendor!.questionsTotal === 9 && amaraVendor!.attemptsUsed === 0,
      "full: Amara's Vendor spend audit (nine Questions) is not started",
    );
    assert(typeof amaraPrompt!.finalScore === "number", "full: Amara's completed Attempt resolves a Final Score");
  }
  const amaraHome = await buildEmployeeHomeData({ organizationId, employeeId: amara.id, now: nowIso });
  const amaraCompleted = profile === "pilot" ? "Vendor spend audit" : "Prompt foundations";
  const amaraOutstanding = profile === "pilot" ? "Prompt foundations" : "Vendor spend audit";
  assert(
    amaraHome.completed.some((row) => row.name === amaraCompleted) &&
      amaraHome.outstanding.some((row) => row.name === amaraOutstanding),
    `${profile}: Amara's home lists the completed Assessment and the outstanding Assessment`,
  );
  assert(
    amaraHome.nextWork?.kind === "start_attempt" && amaraHome.nextWork.assessmentName === amaraOutstanding,
    `${profile}: Amara's next work starts her outstanding Assessment`,
  );
  // The real Employee dashboard backend (#397): Amara's aggregate, cohort
  // percentiles, Assessment journey, type breakdown and honest takeaways.
  const amaraDashboard = await buildEmployeeDashboard(organizationId, amara.id);
  assert(amaraDashboard.fluency.score !== null, `${profile}: Amara's dashboard derives a real AI fluency score`);
  equal(
    amaraDashboard.fluency.score,
    Math.round(amaraDashboard.fluency.score! * 10) / 10,
    `${profile}: Amara's aggregate is rounded to one decimal place`,
  );
  equal(
    amaraDashboard.fluency.label?.name,
    learnerLabelForScore(amaraDashboard.fluency.score!).name,
    `${profile}: Amara's aggregate Learner label uses the shared four-band thresholds`,
  );
  equal(
    amaraDashboard.learning.assessmentsDelivered,
    profile === "pilot" ? 3 : 6,
    `${profile}: Amara is delivered the three existing Assessments${profile === "full" ? " plus the three MCQ-bank Assessments" : ""}`,
  );
  equal(
    amaraDashboard.learning.assessmentsCompleted,
    1,
    `${profile}: Amara has one completed Assessment`,
  );
  for (const key of ["department", "function", "organization"] as const) {
    const cohort = amaraDashboard.fluency.percentiles[key];
    assert(
      cohort.peerCount > 0 && cohort.percentile !== null && cohort.percentile >= 0 && cohort.percentile <= 100,
      `${profile}: Amara's ${key} percentile is derived against ${cohort.peerCount} peers with a completed Assessment`,
    );
  }
  assert(
    amaraDashboard.breakdown.types.length > 0 &&
      amaraDashboard.breakdown.target === 80 &&
      amaraDashboard.breakdown.types.every((entry) => entry.peerAverage !== null),
    `${profile}: Amara's score breakdown shows only completed types with real peer averages against the 80 target`,
  );
  if (profile === "pilot") {
    equal(amaraDashboard.fluency.score, 100, "pilot: Amara's fluency is the unweighted mean of her one completed Assessment (100)");
    equal(amaraDashboard.fluency.label?.name, "Fluent", "pilot: aggregate 100 sits in the Fluent band");
    equal(amaraDashboard.fluency.movement, null, "pilot: one completed Assessment means no previous-completion movement");
    equal(
      amaraDashboard.learning.byType.map((entry) => `${entry.type}:${entry.completed}/${entry.delivered}`),
      ["Foundational AI Skills:0/1", "Using AI Skills:1/2", "Building AI Skills:0/0"],
      "pilot: Amara's Assessment journey by type is real completed of delivered",
    );
    equal(
      amaraDashboard.breakdown.types.map((entry) => entry.type),
      ["Using AI Skills"],
      "pilot: only the completed Assessment type appears in the breakdown",
    );
    equal(
      amaraDashboard.takeaways.strengths.map((item) => item.text),
      ["You asked the AI to find the real issues.", "You told the AI to avoid false positives."],
      "pilot: scored field outcomes with no stored commentary still produce general strength advice",
    );
    equal(
      amaraDashboard.takeaways.improvements.length,
      0,
      "pilot: the full-marks open-ended fixture records no improvement",
    );
    equal(
      amaraDashboard.takeaways.sourceAssessmentName,
      "Vendor spend audit",
      "pilot: Key takeaways name the feedback-bearing Assessment",
    );
  } else {
    equal(
      amaraDashboard.fluency.score,
      amaraPrompt!.finalScore,
      "full: Amara's fluency is the Final Score of her one completed Assessment (Prompt foundations)",
    );
    equal(amaraDashboard.fluency.movement, null, "full: one completed Assessment means no previous-completion movement");
    equal(
      amaraDashboard.learning.byType.map((entry) => `${entry.type}:${entry.completed}/${entry.delivered}`),
      ["Foundational AI Skills:1/2", "Using AI Skills:0/3", "Building AI Skills:0/1"],
      "full: Amara's Assessment journey by type includes the three published MCQ-bank Assessments",
    );
    equal(
      amaraDashboard.breakdown.types.map((entry) => entry.type),
      ["Foundational AI Skills"],
      "full: only the completed Assessment type appears in the breakdown",
    );
  }

  const keikoList = await buildEmployeeAssessmentsList({ organizationId, employeeId: keiko.id, now: nowIso });
  const keikoIncident = keikoList.find((row) => row.name === "Incident response essentials");
  assert(
    keikoIncident !== undefined &&
      keikoIncident.state === "completed" &&
      keikoIncident.questionsTotal === (profile === "pilot" ? 1 : 4) &&
      keikoIncident.attemptsUsed === 1 &&
      typeof keikoIncident.finalScore === "number",
    `${profile}: Keiko's Incident response essentials is completed with a derived Final Score`,
  );
  const keikoOrdering = keikoList.find((row) => row.name === "Ordering essentials");
  assert(
    keikoOrdering !== undefined &&
      keikoOrdering.state === "completed" &&
      keikoOrdering.questionsTotal === 1 &&
      keikoOrdering.attemptsUsed === 1 &&
      keikoOrdering.finalScore === 100,
    `${profile}: Keiko's Ordering essentials is completed at 100 from the correct seeded arrangement`,
  );
  const keikoHome = await buildEmployeeHomeData({ organizationId, employeeId: keiko.id, now: nowIso });
  equal(
    keikoHome.outstanding.map((row) => row.name).sort(),
    profile === "pilot" ? [] : ["Building AI Skills", "Foundational AI Skills", "Using AI Skills"],
    `${profile}: Keiko's outstanding work is ${profile === "pilot" ? "empty" : "the three published MCQ-bank Assessments"}`,
  );
  assert(
    keikoHome.completed.some((row) => row.name === "Incident response essentials") &&
      keikoHome.completed.some((row) => row.name === "Ordering essentials"),
    `${profile}: Keiko's home shows the completed Incident response and Ordering essentials`,
  );
  const keikoDashboard = await buildEmployeeDashboard(organizationId, keiko.id);
  assert(
    keikoDashboard.fluency.score !== null &&
      keikoDashboard.fluency.label !== null &&
      keikoDashboard.fluency.percentiles.organization.peerCount > 0,
    `${profile}: Keiko's dashboard derives a score, label and peer cohort including her answer-key and mixed Assessments`,
  );
  equal(
    keikoDashboard.learning.assessmentsCompleted,
    2,
    `${profile}: Keiko has two completed Assessments (Incident response and Ordering essentials)`,
  );
  equal(
    keikoDashboard.learning.assessmentsDelivered,
    profile === "pilot" ? 2 : 5,
    `${profile}: Keiko is delivered the two existing Assessments${profile === "full" ? " plus the three MCQ-bank Assessments" : ""}`,
  );
  equal(
    keikoDashboard.breakdown.types.map((entry) => entry.type),
    ["Foundational AI Skills"],
    `${profile}: the Incident response and Ordering essentials contribute to the one score breakdown type`,
  );

  const weightedRow = profile === "pilot" ? amaraVendor! : amaraPrompt!;
  const weightedInput = await buildAssessmentAttemptResultInput({
    organizationId,
    assessmentId: weightedRow.assessmentId,
    employeeId: amara.id,
    attemptNumber: 1,
    now: nowIso,
  });
  if (!weightedInput) throw new Error(`${profile}: Amara's finished Attempt input is missing.`);
  equal(weightedInput.result.resultState, "completed", `${profile}: the seeded Attempt result derives as completed`);
  assert(typeof weightedInput.result.score === "number" && weightedInput.result.score >= 0 && weightedInput.result.score <= 100, `${profile}: the Attempt derives a real score`);
  equal(weightedInput.finalScore, weightedInput.result.score, `${profile}: the single finished Attempt is the Final Score`);
  equal(weightedInput.finalScoreContext.attemptsUsed, 1, `${profile}: the Final Score counts one finished Attempt`);
  equal(weightedInput.result.questions.length, weightedRow.questionsTotal, `${profile}: the result input covers every pinned Question`);
  assert(weightedInput.cohort.length > 0, `${profile}: the same-version peer cohort is populated from the other seeded Attempts`);
  const weightedReport = computeEmployeeAssessmentReport(weightedInput);
  equal(weightedReport.state, "completed", `${profile}: the report renders a completed Attempt`);
  equal(weightedReport.attemptScore, weightedInput.result.score, `${profile}: the report's main result is this Attempt's own result`);
  assert(weightedReport.learnerLabel !== null && weightedReport.labelAvailable, `${profile}: the weighted Attempt carries a learner label`);
  equal(weightedReport.dimensions.length, 3, `${profile}: the weighted Attempt carries its three dimension rows`);
  assert(
    weightedReport.contextLine.includes("Final Score") && weightedReport.contextLine.includes("Attempt 1 of"),
    `${profile}: the report context line carries the Attempt and the Final Score`,
  );

  // A weaker fixture rotation carries real strengths, gaps and recommended courses.
  const benList = await buildEmployeeAssessmentsList({ organizationId, employeeId: ben.id, now: nowIso });
  const benRow = benList.find((row) => row.state === "completed" && row.questionsTotal > 1) ?? benList.find((row) => row.state === "completed");
  if (!benRow) throw new Error(`${profile}: Ben Rossi has no completed seeded Assessment.`);
  const benInput = await buildAssessmentAttemptResultInput({
    organizationId,
    assessmentId: benRow.assessmentId,
    employeeId: ben.id,
    attemptNumber: 1,
    now: nowIso,
  });
  if (!benInput) throw new Error(`${profile}: Ben Rossi's result input is missing.`);
  const benReport = computeEmployeeAssessmentReport(benInput);
  assert(benReport.strengths.length > 0 || benReport.gaps.length > 0, `${profile}: the mechanical rollup yields real strengths/gaps`);
  assert(
    benReport.gaps.length > 0 && benReport.courses.length > 0 && benReport.courses.length <= 3,
    `${profile}: a weaker Attempt recommends up to three catalogue courses`,
  );
  assert(
    benReport.courses.every((course) => course.href.startsWith("/employee/course-library#")),
    `${profile}: each recommended course links to its Course Library row`,
  );

  // A wrong Multiple choice answer is a genuinely scored 0: the Attempt's score is
  // 0 under the 0-rule, its Session keeps its own scored outcome, and the MCQ-only
  // report shows the Foundational label, the foundation Next steps and no
  // no-info notes or invented behaviour feedback.
  const brunoList = await buildEmployeeAssessmentsList({ organizationId, employeeId: bruno.id, now: nowIso });
  const brunoIncident = brunoList.find((row) => row.name === "Incident response essentials");
  if (!brunoIncident) throw new Error(`${profile}: Bruno Mbeki has no Incident response essentials row.`);
  const brunoInput = await buildAssessmentAttemptResultInput({
    organizationId,
    assessmentId: brunoIncident.assessmentId,
    employeeId: bruno.id,
    attemptNumber: 1,
    now: nowIso,
  });
  if (!brunoInput) throw new Error(`${profile}: Bruno Mbeki's result input is missing.`);
  const brunoReport = computeEmployeeAssessmentReport(brunoInput);
  if (profile === "pilot") {
    // The pilot Incident response essentials is MCQ-only: a wrong answer is a
    // genuinely scored 0 that shows the Foundational label and the foundation
    // Next steps, with no no-info notes or invented behaviour feedback.
    equal(brunoInput.result.score, 0, "pilot: a wrong Multiple choice Attempt derives a 0");
    equal(brunoInput.result.zeroFlag, true, "pilot: the 0-rule flags the counted-as-zero Question");
    equal(brunoInput.result.countedAsZeroQuestionIds.length, 1, "pilot: the wrong Question is counted as zero");
    equal(brunoReport.zeroQuestionCount, 1, "pilot: the report counts the zero Question without per-Question explanation");
    equal(brunoReport.learnerLabel?.name, "Foundational", "pilot: an MCQ-only 0 maps to the Foundational learner label");
    equal(brunoReport.labelAvailable, true, "pilot: the MCQ-only label is available");
    equal(brunoReport.dimensions.length, 0, "pilot: an MCQ-only Attempt has no dimension rows");
    equal(brunoReport.gaps.length, 0, "pilot: the MCQ-only 0 invents no behaviour gap");
    equal(brunoReport.notes.zero, null, "pilot: the answer-key report carries no counted-as-zero note");
    equal(
      brunoReport.courses.map((course) => course.slug).join(","),
      "prompting-foundations,structuring-ai-output,defining-your-audience",
      "pilot: the MCQ-only report lists the three Foundational AI Skills courses",
    );
  } else {
    // The full Incident response essentials mixes two Multiple choice Questions
    // with two Conversations: the wrong MCQ still counts as 0 for its Question,
    // while the weighted Questions contribute their dimensions and label.
    assert(
      brunoInput.result.zeroFlag === true && brunoInput.result.countedAsZeroQuestionIds.length === 2,
      "full: both wrong Multiple choice Questions are counted as zero inside the mixed Attempt",
    );
    assert(
      brunoInput.result.score !== null && brunoInput.result.score > 0 && brunoInput.result.score < 100,
      "full: the mixed Attempt's score combines the zero Question with the weighted Questions",
    );
    equal(brunoReport.zeroQuestionCount, 2, "full: the report counts the two zero Questions without per-Question explanation");
    assert(brunoReport.learnerLabel !== null && brunoReport.labelAvailable, "full: the mixed weighted Attempt carries a learner label");
    equal(brunoReport.dimensions.length, 4, "full: the mixed Attempt carries its Multiple choice row plus the three weighted dimensions");
  }

  // The seeded Ordering demo history covers both outcomes: Keiko submits the key
  // order (100) and Bruno submits a wrong arrangement (0), and the wrong one is an
  // honest answer-key-only 0 that uses the same report format as MCQ: the
  // Foundational label, the foundation Next steps and no no-info notes.
  const brunoOrderingList = await buildEmployeeAssessmentsList({ organizationId, employeeId: bruno.id, now: nowIso });
  const brunoOrdering = brunoOrderingList.find((row) => row.name === "Ordering essentials");
  assert(
    brunoOrdering !== undefined &&
      brunoOrdering.state === "completed" &&
      brunoOrdering.questionsTotal === 1 &&
      brunoOrdering.attemptsUsed === 1 &&
      brunoOrdering.finalScore === 0,
    `${profile}: Bruno's Ordering essentials is completed at 0 from the wrong seeded arrangement`,
  );
  const brunoOrderingInput = await buildAssessmentAttemptResultInput({
    organizationId,
    assessmentId: brunoOrdering!.assessmentId,
    employeeId: bruno.id,
    attemptNumber: 1,
    now: nowIso,
  });
  if (!brunoOrderingInput) throw new Error(`${profile}: Bruno Mbeki's Ordering result input is missing.`);
  const brunoOrderingReport = computeEmployeeAssessmentReport(brunoOrderingInput);
  equal(brunoOrderingInput.result.makeup, "answer-key", `${profile}: the Ordering essentials Attempt is answer-key makeup`);
  equal(brunoOrderingInput.result.composition.ordering, 1, `${profile}: the Ordering result counts its one Ordering Question`);
  equal(brunoOrderingInput.result.score, 0, `${profile}: the wrong Ordering arrangement derives a 0`);
  equal(brunoOrderingInput.result.zeroFlag, true, `${profile}: the 0-rule flags the wrong Ordering Question`);
  equal(brunoOrderingReport.dimensions.length, 0, `${profile}: an Ordering-only Attempt has no dimension rows`);
  equal(brunoOrderingReport.learnerLabel?.name, "Foundational", `${profile}: an Ordering-only 0 maps to the Foundational learner label`);
  equal(brunoOrderingReport.labelAvailable, true, `${profile}: an Ordering-only Attempt's label is available`);
  assert(
    Object.values(brunoOrderingReport.notes).every((value) => value === null),
    `${profile}: the Ordering-only completed report carries no no-info notes`,
  );
  equal(
    brunoOrderingReport.courses.map((course) => course.slug).join(","),
    "prompting-foundations,structuring-ai-output,defining-your-audience",
    `${profile}: the Ordering-only report lists the three Foundational AI Skills courses`,
  );
}


function testFields(): RubricField[] {
  return defaultPromptFields().map((field, index) => ({ ...field, sortOrder: index }));
}

async function main(): Promise<void> {
  console.log("database preparation (seeded template clone + one real reseed)");
  const { databaseName, summary: pilot } = await database("legacy-pilot");
  console.log(`Persistence port test against database "${databaseName}"\n`);

  console.log("offline demo seed: the default pilot profile (#168)");
  // The default seed is the pilot bank: exactly one Question per Question Type,
  // each Ready, with its Validation certificate and its demo Attempts. The
  // Sessions and Attempts are the same engine-produced rows the full profile
  // creates, just scoped to the pilot Question set.
  assert(pilot.profile === "legacy-pilot", "the legacy pilot summary reports the profile it seeded");
  assert(pilot.organization.slug === DEMO_ORGANIZATION_SLUG, "the pilot seed creates the demo Organization");
  assert(pilot.functions === 2, "the pilot seed creates the 2 Functions (Business and IT)");
  assert(pilot.departments === 5, "the pilot seed creates the 5 Departments under those Functions");
  assert(pilot.employees === 66, "the pilot seed creates all 66 Employees");
  const pilotDepartments = await listDepartments(pilot.organization.id);
  equal(
    pilotDepartments.map((department) => department.name),
    ["Finance", "Operations", "Sales", "IT Service Desk", "IT Infrastructure"],
    "the Departments are Business: Finance / Operations / Sales and IT: IT Service Desk / IT Infrastructure",
  );
  const pilotEmployees = await listEmployees(pilot.organization.id);
  const departmentFunctions = new Map(pilotDepartments.map((department) => [department.id, department.functionId]));
  assert(
    pilotEmployees.every(
      (employee) =>
        employee.departmentId !== null &&
        employee.departmentName !== "" &&
        departmentFunctions.get(employee.departmentId) === employee.functionId,
    ),
    "every seeded Employee belongs to a Department of their own Function",
  );
  assert(
    new Set(pilotEmployees.map((employee) => employee.departmentId)).size === pilotDepartments.length,
    "the seeded Employees are spread across every Department",
  );
  assert(pilot.questions === 5, "the pilot seed creates exactly five Questions (#396 adds Meeting notes, #405 adds Ordering)");
  const pilotSeeds = seedQuestionsForProfile("pilot");
  assert(
    pilotSeeds.length === 5 && new Set(pilotSeeds.map((seed) => seed.type)).size === 4,
    "the pilot profile definition carries five Questions covering all four Question Types",
  );
  const pilotKeySet = new Set<string>(PILOT_SEED_QUESTION_KEYS);
  const pilotQuestions = await listQuestions(pilot.organization.id);
  assert(
    pilotQuestions.length === 5 && pilotQuestions.every((question) => pilotKeySet.has(question.key)),
    "the pilot bank is exactly the five pilot Question keys",
  );
  const pilotTypes = new Map<string, string[]>();
  for (const question of pilotQuestions) {
    pilotTypes.set(question.type, [...(pilotTypes.get(question.type) ?? []), question.key]);
  }
  assert(
    pilotTypes.size === 4 &&
      pilotTypes.get("multiple_choice")?.length === 1 &&
      pilotTypes.get("ordering")?.length === 1 &&
      pilotTypes.get("open_ended")?.length === 1 &&
      pilotTypes.get("conversation")?.length === 2,
    "the pilot bank carries one Multiple choice, one Ordering, one Open-Ended and two Conversation Questions",
  );
  assert(
    pilotQuestions.find((question) => question.type === "multiple_choice")?.key === "it-json-incident-extraction" &&
      pilotQuestions.find((question) => question.type === "ordering")?.key === "it-incident-response-order" &&
      pilotQuestions.find((question) => question.type === "open_ended")?.key === "finance-vendor-invoice-audit" &&
      pilotQuestions.filter((question) => question.type === "conversation").map((question) => question.key).sort().join(",") ===
        "meeting-notes-to-action-list,operations-fix-prioritisation-evidence",
    "the pilot bank is the retained Multiple Choice, Ordering, Open-Ended and two Conversation Questions",
  );
  assert(pilot.readiness.length === 5, "the pilot seed reports readiness for all five pilot Questions");
  assert(
    pilot.readiness.every((entry) => entry.state.status === "ready"),
    "every pilot Question is Ready (answer keys, Open-Ended certificate, Conversation certificates)",
  );
  assert(
    pilot.validations === 3,
    "the pilot seed stores three Validation certificates (one Open-Ended and two Conversation Questions)",
  );
  // All 91 pilot Session records are Assessment-level Attempts: Prompt foundations
  // (5 conversation cohort), Vendor spend audit (41 Business outside the cohort),
  // Incident response essentials (20 IT), Ordering essentials (20 IT) and Meeting
  // notes to action list (5 cohort).
  assert(
    pilot.attempts === 91,
    "the pilot seed replays 91 offline Attempts (all Assessment-level Sessions)",
  );
  equal(
    pilot.assessmentAttempts,
    SEED_COUNTS.pilot.assessmentAttempts,
    `the pilot seed writes its ${SEED_COUNTS.pilot.assessmentAttempts} Assessment-level Attempts`,
  );
  const pilotAttempts = await getDb()
    .select()
    .from(attempts)
    .where(eq(attempts.organizationId, pilot.organization.id));
  assert(
    pilotAttempts.length === 91 && pilotAttempts.every((row) => row.status === "scored"),
    "every pilot demo Attempt is scored and none is awaiting assessment",
  );
  const pilotQuestionsByKey = new Map(pilotQuestions.map((question) => [question.key, question.id]));
  assert(
    pilotAttempts.filter((row) => row.questionId === pilotQuestionsByKey.get("it-json-incident-extraction")).length === 20,
    "the Multiple Choice pilot Question carries its 20 demo Attempts",
  );
  const pilotOrderingAttempts = pilotAttempts.filter(
    (row) => row.questionId === pilotQuestionsByKey.get("it-incident-response-order"),
  );
  assert(
    pilotOrderingAttempts.length === 20,
    "the Ordering pilot Question carries its 20 demo Attempts",
  );
  assert(
    pilotOrderingAttempts.filter((row) => row.weightedTotal === 100).length === SEED_DEMO_BREAKDOWN.orderingCorrect &&
      pilotOrderingAttempts.filter((row) => row.weightedTotal === 0).length === SEED_DEMO_BREAKDOWN.orderingIncorrect,
    "the Ordering pilot demo history carries both correct (100) and incorrect (0) arrangements",
  );
  assert(
    pilotAttempts.filter((row) => row.questionId === pilotQuestionsByKey.get("finance-vendor-invoice-audit")).length === 41,
    "the Open-Ended pilot Question carries its 41 non-cohort demo Attempts",
  );
  assert(
    pilotAttempts.filter((row) => row.questionId === pilotQuestionsByKey.get("meeting-notes-to-action-list")).length === 5,
    "the Meeting notes pilot Question carries its own five cohort Attempts (#396)",
  );
  // #169: the default (pilot) seed carries scored demo Conversation Attempts, so
  // the demo's Session report, transcript and judging-evidence surfaces still
  // have a scored Conversation to show.
  const pilotConversationId = pilotQuestionsByKey.get("operations-fix-prioritisation-evidence");
  const pilotConversationAttempts = pilotAttempts.filter((row) => row.questionId === pilotConversationId);
  assert(
    pilotConversationAttempts.length === 5,
    "the pilot Conversation Question carries its five scored demo Attempts",
  );
  assert(
    pilotConversationAttempts.every(
      (row) =>
        row.status === "scored" &&
        row.sessionId !== null &&
        row.weightedTotal !== null &&
        row.resultJson !== null &&
        row.scoredAt !== null,
    ),
    "every pilot Conversation demo Attempt is a finished, scored Session with a Weighted Total",
  );
  // The default seed's Session report carries the instrument's per-field evidence,
  // not just a score: the demo's scored Conversation surfaces render from it.
  const pilotConversationRow = pilotConversationAttempts[0];
  if (!pilotConversationRow?.sessionId) throw new Error("The pilot Conversation Attempt has no Session.");
  const pilotConversationReport = await getSessionReport(pilot.organization.id, pilotConversationRow.sessionId);
  const pilotPromptFields = pilotConversationReport.result?.promptFieldResults ?? [];
  const pilotOutputFields = pilotConversationReport.result?.fieldResults ?? [];
  assert(
    pilotConversationReport.attempt?.status === "scored" &&
      typeof pilotConversationReport.attempt?.weightedTotal === "number",
    "the pilot Conversation Session report opens a scored Attempt with a Weighted Total",
  );
  assert(
    pilotPromptFields.length === 5 && pilotOutputFields.length === 5,
    "the pilot Conversation Session report carries the fixed five Conversation rubrics plus its five Deliverable fields",
  );
  assert(
    pilotPromptFields.every((field) => {
      const quote = field.quote ?? "";
      const turn = pilotConversationReport.conversation?.turns.find((entry) => entry.turnId === field.turnId);
      return field.turnId !== undefined && quote.length > 0 && (turn?.examineeInput ?? "").includes(quote);
    }) &&
      pilotPromptFields.every((field) => (field.evidence ?? "").length > 0) &&
      pilotOutputFields.every((field) => (field.evidence ?? "").length > 0),
    "every pilot Conversation field carries real evidence (prompt fields verbatim on their Turn)",
  );
  // The Attempt is a real finished Session the engine wrote: its hash-chained
  // Event log covers start, the five Turns and the finish, so the score is read
  // from engine evidence rather than from a projection row written directly.
  const pilotConversationEvents = await getSessionEvents(
    pilot.organization.id,
    pilotConversationRow.sessionId,
  );
  assert(
    pilotConversationEvents.filter((event) => event.kind === "user_prompt").length === 5,
    "the pilot Conversation Session's Event log records its five Turns",
  );
  assert(
    pilotConversationEvents.some((event) => event.kind === "session_started") &&
      pilotConversationEvents.some((event) => event.kind === "session_finished") &&
      verifyEventChain(pilotConversationEvents).ok,
    "the pilot Conversation Attempt is an engine-produced finished Session with a valid hash chain",
  );
  const pilotDashboard = await buildDashboard(pilot.organization.id, null);
  assert(pilotDashboard.kpis.attempts === 91, "the pilot dashboard analyses the 91 scored Attempts");
  assert(pilotDashboard.kpis.awaitingAssessment === 0, "the pilot dashboard has no awaiting-assessment Attempts");
  assert(
    pilotDashboard.questionUsage.length === 5,
    "the pilot dashboard's Question record covers exactly the five pilot Questions",
  );
  assert(
    pilotDashboard.finalScores.filter(
      (row) => row.questionKey === "operations-fix-prioritisation-evidence" && row.finalScore !== null,
    ).length === 5,
    "the pilot dashboard derives a scored Final Score for each pilot Conversation Attempt",
  );

  await assertSeededAssessmentAttempts({ organizationId: pilot.organization.id, profile: "pilot" });

  console.log("offline demo seed: the full-bank profile (#168)");
  const summary = (await database("legacy")).summary;
  assert(summary.profile === "legacy", "the legacy full-bank summary reports its profile");
  assert(summary.organization.slug === DEMO_ORGANIZATION_SLUG, "the seed creates the demo Organization");
  assert(summary.functions === 2, "the seed creates 2 Functions (Business and IT)");
  assert(summary.departments === 5, "the seed creates the 5 Departments under those Functions");
  assert(summary.employees === 66, "the seed creates 66 Employees");
  assert(summary.questions === SEED_QUESTIONS.length, `the seed creates ${SEED_QUESTIONS.length} Questions`);

  console.log("retired time score columns (ADR-0041)");
  const attemptColumns = await getPool().query<{ column_name: string }>(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'attempts'",
  );
  const attemptColumnNames = attemptColumns.rows.map((row) => row.column_name);
  assert(
    !attemptColumnNames.includes("time_score") && !attemptColumnNames.includes("execution_score"),
    "the attempts table has no time_score or execution_score column",
  );
  const attemptFacts = await listAttemptFacts(summary.organization.id);
  assert(
    attemptFacts.length > 0 &&
      !("timeScore" in attemptFacts[0]) &&
      !("executionScore" in attemptFacts[0]),
    "the Attempt read model carries no retired dimension scores",
  );
  // Clean reseed (#394/#396/#405): every Session record is an Assessment-level
  // Attempt. 46 Business x 3 Prompt foundations + 5 cohort x 9 Vendor spend +
  // 20 IT x 4 Incident response + 20 IT x 1 Ordering essentials + 5 cohort x 1
  // Meeting notes = 288 scored Sessions.
  const expectedAttempts = 288;
  const expectedScoredAttempts = 288;
  assert(
    summary.attempts === expectedAttempts,
    `the seed replays ${expectedAttempts} offline Attempts (all scored, no direct Sessions)`,
  );
  equal(
    summary.assessmentAttempts,
    SEED_COUNTS.full.assessmentAttempts,
    `the full seed writes its ${SEED_COUNTS.full.assessmentAttempts} Assessment-level Attempts`,
  );
  // The seed's actual rule: an Open-Ended Question is validated when the
  // committed bundle carries its Validation fixture; a Conversation Question is
  // validated when its Reference Conversation replay exists. The original demo
  // Conversation Question is validated twice (before and after the instrument).
  const fixtureBundle = loadFixtures();
  if (!fixtureBundle) throw new Error("The committed fixture bundle is required for the demo seed.");
  const validatedOpenEndedKeys = SEED_QUESTIONS.filter(
    (seed) =>
      seed.type === "open_ended" &&
      fixtureBundle.validations.some((validation) => validation.questionKey === seed.key),
  ).map((seed) => seed.key);
  const conversationKeys = SEED_QUESTIONS.filter((seed) => seed.type === "conversation").map((seed) => seed.key);
  const expectedValidationKeys = [...validatedOpenEndedKeys, ...conversationKeys];
  const expectedValidations = expectedValidationKeys.length;
  assert(
    summary.validations === expectedValidations,
    `the seed stores ${expectedValidations} Validation records (${expectedValidationKeys.join(", ")})`,
  );
  assert(
    summary.readiness.find((entry) => entry.key === "it-json-incident-extraction")?.state.status === "ready",
    "the Multiple Choice Question is Ready from its answer key",
  );
  assert(
    summary.readiness.find((entry) => entry.key === "it-incident-response-order")?.state.status === "ready",
    "the Ordering Question is Ready from its authored item order",
  );
  assert(
    summary.readiness.find((entry) => entry.key === "sales-northwind-risk-register")?.state.status === "ready",
    "the validated Open-Ended Question is Ready",
  );
  assert(
    summary.readiness.find((entry) => entry.key === "finance-meridian-renewal-negotiation")?.state.status === "ready",
    "the seeded Meridian Conversation Question is Ready from its offline Replay certificate",
  );

  console.log("the seeded Conversation Question carries its authored Materials and Disclosure");
  const meridian = await getQuestionByKey(summary.organization.id, "finance-meridian-renewal-negotiation");
  const meridianMaterials = meridian?.configuration?.materials ?? [];
  assert(meridianMaterials.length === 5, "the Meridian Questions migrates all five Material Items");
  assert(
    meridianMaterials.filter((item) => item.disclosure.inAgentContext).length === 4,
    "the CFO internal note is examinee-only and stays out of the agent context",
  );
  assert(
    meridianMaterials[4]?.id === "material-5" && meridianMaterials[4]?.disclosure.shownToExaminee === true,
    "the internal note is still shown to the examinee",
  );
  assert(
    (meridian?.fields.length ?? 0) === 10,
    "the Question resolves the fixed five Conversation rubrics plus its five authored Deliverable fields",
  );
  assert(
    summary.readiness.find((entry) => entry.key === "operations-supplier-escalation-summary")?.state.status ===
      "not_ready",
    "the Open-Ended Question without developer material is Not Ready",
  );
  assert(
    summary.readiness.find((entry) => entry.key === "meeting-notes-to-action-list")?.state.status === "ready",
    "the Meeting notes Question is Ready from its offline Reference Conversation replay (#396)",
  );
  const meetingNotes = await getQuestionByKey(summary.organization.id, "meeting-notes-to-action-list");
  const meetingNotesGuardrails = meetingNotes?.configuration?.guardrails;
  assert(
    meetingNotesGuardrails?.promptInjection.enabled === true &&
      meetingNotesGuardrails.promptInjection.threshold === 0.7 &&
      meetingNotesGuardrails.taskRelevance.enabled === true &&
      meetingNotesGuardrails.taskRelevance.threshold === 0.7 &&
      meetingNotesGuardrails.taskRelevance.taskScope ===
        "Turning the Project Harbour weekly check-in meeting notes into an action list for the team email, including reusable instructions for future meetings.",
    "the Meeting notes seed preserves the old config's content guardrails and task scope (#396)",
  );
  assert(
    meetingNotes?.statement.startsWith("**From: Mandy Ho**") === true &&
      meetingNotes.statement.includes("**Subject: Action items from our 16 Dec check-in**") &&
      meetingNotes.timeLimitSeconds === 600,
    "the Meeting notes Question carries the v31 statement and time limit (#396)",
  );
  const meetingNotesMaterial = meetingNotes?.materials.find((item) => item.id === "meeting-notes");
  assert(
    meetingNotesMaterial?.title === "Meeting notes" &&
      meetingNotesMaterial.kind === "file" &&
      meetingNotesMaterial.disclosure.shownToExaminee === true &&
      meetingNotesMaterial.disclosure.downloadable === false &&
      meetingNotesMaterial.disclosure.forwardable === true &&
      meetingNotesMaterial.disclosure.inAgentContext === true &&
      meetingNotes?.materialAssets.some(
        (asset) => asset.id === meetingNotesMaterial.assetId && asset.filename === "m1-meeting-notes.md",
      ) === true,
    "the Meeting notes Material is the v31 file, Forwardable on with Allow download off, shown and shared with the agent (#399)",
  );
  const meetingNotesTurnOne = meetingNotes?.configuration?.referenceConversation?.turns[0];
  assert(
    meetingNotesTurnOne?.input.startsWith("Turn the attached meeting notes into an action list") === true &&
      meetingNotesTurnOne.attachments?.some(
        (attachment) => attachment.source === "material" && attachment.materialItemId === "meeting-notes",
      ) === true &&
      meetingNotes?.capabilities.filesIn === true,
    "the v31 Meeting notes Reference Turn 1 carries the Material as an attachment with Files In on",
  );
  const meetingNotesDeliverables = (meetingNotes?.fields ?? []).filter((field) => field.dimension === "output");
  assert(
    meetingNotesDeliverables.length === 6 &&
      meetingNotesDeliverables.every((field) => field.behaviour !== null) &&
      meetingNotesDeliverables.find((field) => field.key === "del_english_only")?.label ===
        "Contains only English characters" &&
      meetingNotesDeliverables.find((field) => field.key === "del_structure_and_dates")?.target === 6,
    "the Meeting notes rubric carries the v31 six Deliverable rows with their Behaviour tags",
  );
  assert(
    (meetingNotes?.fields ?? []).every((field) => !("sourceRef" in field)) &&
      (meetingNotes?.fields.find((field) => field.key === "conv_prompt_clarity")?.guidance ?? "").includes(
        "GUIDANCE: PROMPT CLARITY",
      ),
    "the v31 Meeting notes rubric drops the retired source reference and keeps the authored guidance",
  );

  console.log("demo evidence is produced through the Session Engine");
  const db = getDb();
  const sessionRows = await db.select().from(sessions).where(eq(sessions.organizationId, summary.organization.id));
  assert(sessionRows.length === expectedAttempts, "the seed creates one Session per demo Attempt");
  assert(
    sessionRows.every((row) => row.origin === "examinee" && row.status === "finished"),
    "every demo Session is a finished examinee Session",
  );
  const attemptRows = await db.select().from(attempts).where(eq(attempts.organizationId, summary.organization.id));
  assert(attemptRows.length === expectedAttempts, "the seed creates one Attempt projection per demo Attempt");
  const conversationQuestion = await getQuestionByKey(summary.organization.id, "sales-northwind-client-brief");
  if (!conversationQuestion) throw new Error("The seeded Conversation Question is missing.");
  const scoredAttempts = attemptRows.filter((row) => row.status === "scored");
  const unscoredAttempts = attemptRows.filter((row) => row.status === "unscored");
  assert(scoredAttempts.length === expectedScoredAttempts, `the seed creates ${expectedScoredAttempts} scored Attempts`);
  assert(
    scoredAttempts.every((row) => row.sessionId !== null && row.resultJson !== null && row.scoredAt !== null),
    "every scored demo Attempt is scored and linked to its Session",
  );
  assert(unscoredAttempts.length === 0, "the clean reseed creates no unscored pre-instrument Conversation Attempts (#394)");
  const scoredConversationAttempts = attemptRows.filter((row) => row.questionId === conversationQuestion.id && row.status === "scored");
  assert(
    scoredConversationAttempts.length === 5,
    "the seed creates 5 scored Northwind Conversation Attempts through the protocol v4 path",
  );
  assert(
    scoredConversationAttempts.every((row) => {
      const result = JSON.parse(row.resultJson ?? "null") as {
        type?: string;
        judge?: { protocolVersion?: number };
        promptFieldResults?: { turnId?: number }[];
      } | null;
      return (
        result?.type === "conversation" &&
        result.judge?.protocolVersion === CONVERSATION_JUDGE_PROTOCOL_VERSION &&
        (result.promptFieldResults ?? []).some((field) => field.turnId !== undefined)
      );
    }),
    "every scored Conversation Attempt stores a v4 result with Turn-anchored field evidence",
  );
  // #169: the pilot Conversation's demo Attempts are real finished Sessions too,
  // replayed through the same protocol v4 path from its committed scored-Attempt
  // fixture — never projection rows written directly.
  const pilotConversationQuestion = await getQuestionByKey(
    summary.organization.id,
    "operations-fix-prioritisation-evidence",
  );
  if (!pilotConversationQuestion) throw new Error("The seeded pilot Conversation Question is missing.");
  const pilotScoredConversations = attemptRows.filter(
    (row) => row.questionId === pilotConversationQuestion.id && row.status === "scored",
  );
  assert(
    pilotScoredConversations.length === 5,
    "the full-bank seed seeds the pilot Conversation's five scored Attempts through the engine path",
  );
  assert(
    pilotScoredConversations.every((row) => {
      const result = JSON.parse(row.resultJson ?? "null") as {
        type?: string;
        judge?: { protocolVersion?: number };
        promptFieldResults?: { turnId?: number; quote?: string }[];
        fieldResults?: { evidence?: string }[];
      } | null;
      return (
        result?.type === "conversation" &&
        result.judge?.protocolVersion === CONVERSATION_JUDGE_PROTOCOL_VERSION &&
        (result.promptFieldResults ?? []).length === 5 &&
        (result.fieldResults ?? []).length === 5 &&
        (result.promptFieldResults ?? []).every(
          (field) => field.turnId !== undefined && (field.quote ?? "").length > 0,
        )
      );
    }),
    "each pilot Conversation Attempt stores its five Conversation and five Deliverable field verdicts with evidence",
  );
  const eventRows = await db.select().from(events).where(eq(events.organizationId, summary.organization.id));
  assert(eventRows.length > expectedAttempts * 3, "every demo Session has a multi-event, hash-chained log");
  const sampleEvents = await getSessionEvents(summary.organization.id, sessionRows[0].id);
  assert(verifyEventChain(sampleEvents).ok, "a seeded Session's Event chain verifies");
  assert(
    sampleEvents.some((event) => event.kind === "session_started") &&
      sampleEvents.some((event) => event.kind === "session_finished"),
    "the seeded Event log covers start and finish",
  );
  const validationRows = await db
    .select()
    .from(validations)
    .where(eq(validations.organizationId, summary.organization.id));
  assert(validationRows.length === expectedValidations, "the seed stores one Validation run per certificate");
  const validationQuestions = await listQuestions(summary.organization.id);
  const questionKeyById = new Map(validationQuestions.map((question) => [question.id, question.key]));
  const storedValidationCounts = new Map<string, number>();
  for (const row of validationRows) {
    const key = questionKeyById.get(row.questionId);
    if (!key) throw new Error(`A Validation points at an unknown Question id ${row.questionId}.`);
    storedValidationCounts.set(key, (storedValidationCounts.get(key) ?? 0) + 1);
  }
  const expectedValidationCounts = new Map(expectedValidationKeys.map((key) => [key, 1]));
  assert(
    [...expectedValidationCounts.entries()].every(
      ([key, count]) => storedValidationCounts.get(key) === count,
    ) && storedValidationCounts.size === expectedValidationCounts.size,
    "the stored Validation key set matches the seed's committed-fixture rule",
  );
  assert(
    validationRows.every(
      (row) => row.status === "passed" && row.harnessVersion !== null && row.modelId !== null,
    ),
    "every seeded Validation is a settled run with harness and model provenance",
  );

  await assertSeededAssessmentAttempts({ organizationId: summary.organization.id, profile: "full" });

  console.log("repeatable, scoped seed");
  const reseeded = await seedDemoData({ profile: "legacy" });
  assert(reseeded.attempts === expectedAttempts, "re-running the seed does not duplicate Attempts");
  assert(
    reseeded.assessmentAttempts === SEED_COUNTS.full.assessmentAttempts,
    "re-running the seed does not duplicate Assessment-level Attempts",
  );
  const assessmentAttemptsAfterReseed = await db
    .select()
    .from(assessmentAttempts)
    .where(eq(assessmentAttempts.organizationId, summary.organization.id));
  assert(
    assessmentAttemptsAfterReseed.length === SEED_COUNTS.full.assessmentAttempts,
    "the reseeded database keeps exactly the canonical Assessment Attempt rows",
  );
  const questions = await listQuestions(summary.organization.id);
  assert(questions.length === SEED_QUESTIONS.length, "re-running the seed is idempotent");
  const seededEmployees = await listEmployees(summary.organization.id);
  assert(seededEmployees.length === 66, "re-running the seed leaves 66 Employees");
  assert(
    seededEmployees.every((employee) => employee.jobTitle.trim() !== ""),
    "every seeded Employee carries an authored job title (#234)",
  );
  assert(
    new Set(seededEmployees.map((employee) => employee.jobTitle)).size > 1,
    "the seeded job titles vary like a real team (#234)",
  );

  console.log("admin surfaces from Postgres");
  const dashboard = await buildDashboard(summary.organization.id, null);
  assert(
    dashboard.kpis.attempts === expectedScoredAttempts,
    `the dashboard analyses all ${expectedScoredAttempts} seeded scored Attempts`,
  );
  assert(dashboard.kpis.awaitingAssessment === 0, "the clean reseed has no awaiting-assessment Attempts");
  assert(
      dashboard.questionUsage.length === SEED_QUESTIONS.length,
      "the dashboard's Question record covers every seeded Question",
    );
  assert(dashboard.functions.length === 2, "the dashboard groups by the 2 Functions");
  assert(dashboard.filteredFunction === null, "no Function filter is applied by default");
  const business = await buildDashboard(summary.organization.id, "business");
  assert(business.kpis.attempts === 188, "the Business filter narrows the dashboard to 188 scored Sessions");
  assert(business.kpis.awaitingAssessment === 0, "the Business filter has no awaiting-assessment Attempts");
  const itDashboard = await buildDashboard(summary.organization.id, "it");
  assert(itDashboard.kpis.attempts === 100, "the IT filter narrows the dashboard to 100 scored Sessions");
  assert(itDashboard.kpis.awaitingAssessment === 0, "the IT filter has no awaiting-assessment Attempts");
  const summaries = await listQuestionSummaries(summary.organization.id);
  const it = summaries.find((entry) => entry.key === "it-json-incident-extraction");
  assert(it?.attempts === 20 && it.correctCount === 1, "the Question log summary counts Attempts and the answer key");
  const readyQuestion = questions.find((entry) => entry.key === "sales-northwind-risk-register");
  assert(
    readyQuestion !== undefined &&
      checkReadiness(readyQuestion, await getLatestValidation(summary.organization.id, readyQuestion.id)).status ===
        "ready",
    "readiness for the seeded Question resolves from the stored Validation",
  );
  assert(
    (await countAttempts(summary.organization.id, readyQuestion?.id ?? -1)) === 46,
    "attempt counts are read per scoped Question",
  );

  console.log("employee job title and department (#234)");
  const invitationFunction = (await listFunctions(summary.organization.id))[0];
  const invitationDepartments = (await listDepartments(summary.organization.id)).filter(
    (department) => department.functionId === invitationFunction?.id,
  );
  const fallbackDepartment = invitationDepartments[0];
  const explicitDepartment = invitationDepartments[invitationDepartments.length - 1];
  if (!invitationFunction || !fallbackDepartment || !explicitDepartment) {
    throw new Error("the seed needs a Function with Departments and a user to invite from.");
  }
  const [adminUser] = await getDb().select().from(users).limit(1);
  if (!adminUser) throw new Error("the seed needs a Function and a user to invite from.");
  const invited = await createEmployeeAccount(
    {
      organizationId: summary.organization.id,
      createdByUserId: adminUser.id,
      name: "Job Title Probe",
      email: `job.title.${Date.now()}@example.test`,
      functionId: invitationFunction.id,
      jobTitle: "Principal Consultant",
    },
    "http://127.0.0.1:3100",
    72,
  );
  const redeemed = await exchangeInvite(invited.inviteToken, "employee-password-1");
  assert(redeemed.ok, "the invited Employee can redeem the one-time invite");
  if (redeemed.ok) {
    equal(redeemed.identity.jobTitle, "Principal Consultant", "the identity carries the authored job title");
    equal(redeemed.identity.functionName, invitationFunction.name, "the identity carries the Function");
    equal(
      redeemed.identity.departmentName,
      fallbackDepartment.name,
      "the identity carries the Function's first Department when none is named",
    );
  }
  const createdInviteEmployee = (await listEmployees(summary.organization.id)).find(
    (employee) => employee.id === invited.employeeId,
  );
  equal(createdInviteEmployee?.jobTitle, "Principal Consultant", "the Employee row stores the job title");
  equal(createdInviteEmployee?.departmentName, fallbackDepartment.name, "the Employee row stores the Department");

  const explicit = await createEmployeeAccount(
    {
      organizationId: summary.organization.id,
      createdByUserId: adminUser.id,
      name: "Explicit Department Probe",
      email: `explicit.department.${Date.now()}@example.test`,
      functionId: invitationFunction.id,
      departmentId: explicitDepartment.id,
      jobTitle: "Manager",
    },
    "http://127.0.0.1:3100",
    72,
  );
  const explicitRedeemed = await exchangeInvite(explicit.inviteToken, "employee-password-1");
  if (explicitRedeemed.ok) {
    equal(
      explicitRedeemed.identity.departmentName,
      explicitDepartment.name,
      "an explicitly named Department within the Function is honoured",
    );
  }
  const foreignFunction = (await listFunctions(summary.organization.id))[1];
  const foreignDepartment = (await listDepartments(summary.organization.id)).find(
    (department) => department.functionId === foreignFunction?.id,
  );
  let crossFunctionDepartmentRefused = false;
  try {
    await createEmployeeAccount(
      {
        organizationId: summary.organization.id,
        createdByUserId: adminUser.id,
        name: "Cross Department Probe",
        email: `cross.department.${Date.now()}@example.test`,
        functionId: invitationFunction.id,
        departmentId: foreignDepartment?.id,
        jobTitle: "Manager",
      },
      "http://127.0.0.1:3100",
      72,
    );
  } catch (error) {
    crossFunctionDepartmentRefused =
      error instanceof AuthIdentityError && error.code === "DEPARTMENT_NOT_FOUND";
  }
  assert(
    crossFunctionDepartmentRefused,
    "a Department from another Function is refused when creating an Employee account",
  );
  let jobTitleRequired = false;
  try {
    await createEmployeeAccount(
      {
        organizationId: summary.organization.id,
        createdByUserId: adminUser.id,
        name: "No Title Probe",
        email: `no.title.${Date.now()}@example.test`,
        functionId: invitationFunction.id,
      },
      "http://127.0.0.1:3100",
      72,
    );
  } catch (error) {
    jobTitleRequired = error instanceof AuthIdentityError && error.code === "INVALID_INPUT";
  }
  assert(jobTitleRequired, "creating an Employee account without a job title is refused");

  console.log("inviting an existing Employee and reissuing a pending link (#339)");
  const accountStatusesBefore = await listEmployeeAccountStatuses(summary.organization.id);
  const unonboarded = (await listEmployees(summary.organization.id)).find(
    (employee) => !accountStatusesBefore.has(employee.id),
  );
  if (!unonboarded) throw new Error("the seed needs an Employee without a login account to invite.");
  const existingInvite = await createEmployeeAccount(
    {
      organizationId: summary.organization.id,
      createdByUserId: adminUser.id,
      employeeId: unonboarded.id,
    },
    "http://127.0.0.1:3100",
    72,
  );
  assert(
    existingInvite.employeeId === unonboarded.id && existingInvite.reissued === false,
    "an existing seeded Employee with no login gets a first invite",
  );
  assert(
    (await listEmployeeAccountStatuses(summary.organization.id)).get(unonboarded.id)?.invited === true,
    "the existing Employee's pending account status is listed",
  );
  const reissuedInvite = await createEmployeeAccount(
    {
      organizationId: summary.organization.id,
      createdByUserId: adminUser.id,
      employeeId: unonboarded.id,
    },
    "http://127.0.0.1:3100",
    72,
  );
  assert(
    reissuedInvite.reissued === true && reissuedInvite.inviteToken !== existingInvite.inviteToken,
    "reissuing a pending invite issues a fresh token",
  );
  const staleRedeem = await exchangeInvite(existingInvite.inviteToken, "employee-password-1");
  assert(!staleRedeem.ok && staleRedeem.code === "USED_INVITE", "the previous pending link no longer redeems");
  const freshRedeem = await exchangeInvite(reissuedInvite.inviteToken, "employee-password-1");
  assert(
    freshRedeem.ok && freshRedeem.identity.employeeId === unonboarded.id,
    "the reissued link redeems for the Employee",
  );
  assert(
    (await listEmployeeAccountStatuses(summary.organization.id)).get(unonboarded.id)?.invited === false,
    "the account status becomes active after the invite is redeemed",
  );
  let activeInviteRefused = false;
  try {
    await createEmployeeAccount(
      { organizationId: summary.organization.id, createdByUserId: adminUser.id, employeeId: unonboarded.id },
      "http://127.0.0.1:3100",
      72,
    );
  } catch (error) {
    activeInviteRefused = error instanceof AuthIdentityError && error.code === "ACCOUNT_EXISTS";
  }
  assert(activeInviteRefused, "an active Employee cannot be invited again");

  console.log("Organization scoping");
  const [otherOrganization] = await getDb()
    .insert(organizations)
    .values({ slug: "other-org", name: "Other Organization", createdAt: new Date().toISOString() })
    .returning();
  const [otherFunction] = await getDb()
    .insert(functions)
    .values({ organizationId: otherOrganization.id, slug: "other-function", name: "Other Function", sortOrder: 1 })
    .returning({ id: functions.id });
  const otherQuestion = await createQuestion(otherOrganization.id, {
    key: "other-org-question",
    functionId: otherFunction.id,
    title: "Other Organization Question",
    type: "open_ended",
    statement: "A question that belongs to another Organization.",
    desiredAnswer: "",
    timeLimitSeconds: 600,
    nRuns: 1,
    dimensionWeights: defaultWeights("open_ended"),
    fields: testFields(),
  });
  assert(otherQuestion.key === "other-org-question", "a Question can be created for another Organization");
  assert(
    (await getQuestionByKey(summary.organization.id, "other-org-question")) === null,
    "a Question from another Organization is not found",
  );
  assert(
    (await getQuestionByKey(otherOrganization.id, "sales-northwind-risk-register")) === null,
    "the demo Organization's Questions are not visible to another Organization",
  );
  assert(
    (await listFunctions(otherOrganization.id)).length === 1,
    "lists are scoped to the caller's Organization",
  );
  assert(
    (await listQuestions(summary.organization.id)).length === SEED_QUESTIONS.length,
    "another Organization's Question does not leak into the demo Organization's list",
  );
  assert(
    (await listQuestions(otherOrganization.id)).length === 1,
    "the other Organization sees only its own Question",
  );
  let crossTenantAttemptRejected = false;
  try {
    await insertAttempt(summary.organization.id, {
      questionId: otherQuestion.id,
      employeeId: 1,
      promptText: "cross-tenant",
      selectedOptions: null,
      agentOutput: null,
      result: {},
      rubricSnapshot: {},
      weightedTotal: 0,
      outputScore: null,
      promptScore: null,
      tokenScore: null,
    });
  } catch {
    crossTenantAttemptRejected = true;
  }
  assert(crossTenantAttemptRejected, "an Attempt cannot be written against another Organization's Question");

  console.log("question writes");
  const demoFunctions = await listFunctions(summary.organization.id);
  const created = await createQuestion(summary.organization.id, {
    key: "persistence-write-probe",
    functionId: demoFunctions[0].id,
    title: "Persistence write probe",
    type: "multiple_choice",
    statement: "A probe Question for the repository write path.",
    desiredAnswer: "",
    timeLimitSeconds: 120,
    nRuns: 1,
    dimensionWeights: defaultWeights("multiple_choice"),
    fields: [],
    options: [
      { label: "A", text: "First", isCorrect: true },
      { label: "B", text: "Second", isCorrect: false },
    ],
  });
  assert(created.configHash.length === 64, "creating a Question stores a config hash");
  const renamed = await updateQuestion(summary.organization.id, created.key, { title: "Persistence write probe v2" });
  assert(renamed.title === "Persistence write probe v2", "updating a Question persists the change");
  assert(renamed.configHash === created.configHash, "a display-metadata edit does not change the configuration hash");
  const updated = await updateQuestion(summary.organization.id, created.key, {
    statement: "An instrument change to the write probe.",
  });
  assert(updated.configHash !== created.configHash, "an instrument change refreshes the config hash");
  const deleted = await deleteQuestion(summary.organization.id, created.key);
  assert(deleted.deleted, "a Question without Attempts can be deleted");
  assert((await getQuestionByKey(summary.organization.id, created.key)) === null, "the deleted Question is gone");

  console.log("no legacy runtime remains");
  assert(!fs.existsSync(path.join(process.cwd(), "src", "lib", "db.ts")), "the legacy SQLite module is deleted");
  // Reuse the G6 guard instead of duplicating its scan rules here.
  const sqliteViolations = scanLegacy(process.cwd()).filter((violation) => violation.label === "SQLite persistence");
  assert(
    sqliteViolations.length === 0,
    `no runtime source references node:sqlite (${sqliteViolations.map((violation) => violation.file).join(", ") || "none"})`,
  );

}

await main();
}, { timeoutMs: 300_000 });
