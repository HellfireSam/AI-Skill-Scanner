/**
 * Supplied seed-pack integration test.
 *
 * Proves the shipped `pilot` and `full` profiles against real Postgres:
 * - `npm run seed` creates exactly the four supplied Assessments and nine
 *   Questions (five Multiple choice + one Ordering in AI Foundations Check, the
 *   Reusable Prompting Practice, Finance April Revenue Review and Meeting Notes
 *   to Action Items Conversations);
 * - the old demo catalogue is gone from both profiles;
 * - `npm run seed:full` adds exactly the 134-question MCQ bank as the three
 *   category Assessments and nothing else, with no bank Attempt history;
 * - every supplied Question is Ready and every supplied Assessment is published
 *   to its intended audience;
 * - Attempt history is the 66 AI Foundations Check Attempts plus five Attempts
 *   for each Conversation Assessment (81 Assessment Attempts, 411 Sessions).
 *
 * Run with: npm run test:supplied-seed
 */
import { eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/lib/db/client";
import {
  assessmentAttempts,
  assessmentExaminees,
  assessmentQuestions,
  assessments as assessmentsTable,
  attempts,
} from "../src/lib/db/schema";
import { getQuestionByKey, listQuestions } from "../src/lib/repository";
import { MCQ_BANK_CATEGORY_GROUPS, MCQ_BANK_QUESTIONS } from "../src/lib/mcq-bank-content";
import { SEED_COUNTS } from "../src/lib/seed-counts";
import { PILOT_SEED_QUESTION_KEYS } from "../src/lib/seed-content";
import { suite, assert, equal, database } from "../tests/harness/index";

const SUPPLIED_ASSESSMENTS = [
  "AI Foundations Check",
  "Reusable Prompting Practice",
  "Finance April Revenue Review",
  "Meeting Notes to Action Items",
] as const;

const SUPPLIED_MEMBERSHIP: Record<(typeof SUPPLIED_ASSESSMENTS)[number], string[]> = {
  "AI Foundations Check": [
    "ai-reviewer-capacity",
    "repeated-prompt-variation",
    "clear-instruction-writing",
    "policy-chatbot-features",
    "agent-memory-strategy",
    "fact-based-article-workflow",
  ],
  "Reusable Prompting Practice": ["operations-weekly-status-reusable-prompt"],
  "Finance April Revenue Review": ["finance-april-revenue-review"],
  "Meeting Notes to Action Items": ["meeting-notes-to-action-list"],
};

const REMOVED_OLD_KEYS = [
  "it-json-incident-extraction",
  "it-incident-response-order",
  "finance-vendor-invoice-audit",
  "operations-fix-prioritisation-evidence",
  "sales-northwind-risk-register",
  "sales-northwind-client-brief",
  "operations-customer-fix-priority",
];

suite("supplied-seed", async () => {
  await main();
}, { timeoutMs: 300_000 });

async function assertProfile(profile: "pilot" | "full"): Promise<void> {
  const { summary } = await database(profile);
  const counts = SEED_COUNTS[profile];
  const organizationId = summary.organization.id;
  console.log(`\n${profile} profile`);

  equal(summary.profile, profile, "the summary reports the shipped profile");
  equal(summary.questions, counts.questions, `${profile}: the seed creates ${counts.questions} Questions`);
  equal(summary.attempts, counts.attempts, `${profile}: the seed replays ${counts.attempts} Sessions`);
  equal(summary.assessmentAttempts, counts.assessmentAttempts, `${profile}: the seed creates ${counts.assessmentAttempts} Assessment Attempts`);
  equal(summary.validations, counts.validations, `${profile}: the seed creates ${counts.validations} Validation certificates`);
  assert(summary.readiness.every((entry) => entry.state.status === "ready"), `${profile}: every seeded Question is Ready`);
  equal(summary.readiness.length, counts.readyQuestions, `${profile}: readiness covers every seeded Question`);

  const db = getDb();
  const questions = await listQuestions(organizationId);
  const questionByKey = new Map(questions.map((question) => [question.key, question] as const));
  equal(questions.length, counts.questions, `${profile}: Postgres holds every expected Question`);
  for (const key of PILOT_SEED_QUESTION_KEYS) {
    assert(questionByKey.has(key), `${profile}: supplied Question ${key} is seeded`);
  }
  for (const key of REMOVED_OLD_KEYS) {
    assert(!questionByKey.has(key), `${profile}: retired demo Question ${key} is not seeded`);
  }
  const bankKeySet = new Set(MCQ_BANK_QUESTIONS.map((question) => question.key));
  const seededBankKeys = questions.filter((question) => bankKeySet.has(question.key)).map((question) => question.key);
  if (profile === "pilot") {
    equal(seededBankKeys.length, 0, "pilot: no MCQ-bank Question is seeded");
  } else {
    equal(seededBankKeys.length, 134, "full: all 134 MCQ-bank Questions are seeded");
    assert(
      questions.length === PILOT_SEED_QUESTION_KEYS.length + 134,
      "full: the catalogue is exactly the nine supplied Questions plus the 134 bank Questions",
    );
  }
  for (const key of [
    "finance-april-revenue-review",
    "operations-weekly-status-reusable-prompt",
    "meeting-notes-to-action-list",
  ]) {
    const conversation = await getQuestionByKey(organizationId, key);
    assert(conversation?.configuration !== null && conversation?.configuration !== undefined, `${profile}: ${key} carries its authored configuration`);
    assert((conversation?.materials.length ?? 0) > 0, `${profile}: ${key} carries its file Materials`);
  }

  const assessmentRows = await db
    .select()
    .from(assessmentsTable)
    .where(eq(assessmentsTable.organizationId, organizationId));
  const expectedNames = [
    ...SUPPLIED_ASSESSMENTS,
    ...(profile === "full" ? MCQ_BANK_CATEGORY_GROUPS.map((group) => group.assessmentName) : []),
  ];
  equal(assessmentRows.map((row) => row.name).sort(), [...expectedNames].sort(), `${profile}: exactly the expected Assessments exist`);
  assert(assessmentRows.every((row) => row.status === "published"), `${profile}: every seeded Assessment is published`);
  assert(assessmentRows.every((row) => row.maxAttempts === 1), `${profile}: every seeded Assessment allows one Attempt`);

  const membershipRows = await db.select().from(assessmentQuestions);
  const keyByQuestionId = new Map(questions.map((question) => [question.id, question.key] as const));
  const membershipByAssessment = new Map<number, string[]>();
  for (const row of membershipRows) {
    const key = keyByQuestionId.get(row.questionId);
    if (!key) continue;
    const list = membershipByAssessment.get(row.assessmentId) ?? [];
    list.push(key);
    membershipByAssessment.set(row.assessmentId, list);
  }
  for (const name of SUPPLIED_ASSESSMENTS) {
    const row = assessmentRows.find((candidate) => candidate.name === name);
    if (!row) throw new Error(`${profile}: missing supplied Assessment ${name}`);
    equal(
      (membershipByAssessment.get(row.id) ?? []).slice().sort(),
      SUPPLIED_MEMBERSHIP[name].slice().sort(),
      `${profile}: ${name} owns its supplied Questions`,
    );
    const examinees = await db.select().from(assessmentExaminees).where(eq(assessmentExaminees.assessmentId, row.id));
    equal(examinees.length, 66, `${profile}: ${name} is delivered to all 66 Employees`);
  }
  if (profile === "full") {
    for (const group of MCQ_BANK_CATEGORY_GROUPS) {
      const row = assessmentRows.find((candidate) => candidate.name === group.assessmentName);
      if (!row) throw new Error(`full: missing bank Assessment ${group.assessmentName}`);
      equal(
        (membershipByAssessment.get(row.id) ?? []).length,
        group.questionKeys.length,
        `full: ${group.assessmentName} owns its ${group.questionKeys.length} bank Questions`,
      );
      equal(row.assessmentType, group.assessmentName, `full: ${group.assessmentName} uses its Learning-category type`);
    }
  }

  // Attempt history: AI Foundations Check 66 Attempts, each Conversation 5, bank 0.
  const attemptRows = await db
    .select()
    .from(assessmentAttempts)
    .where(eq(assessmentAttempts.organizationId, organizationId));
  equal(attemptRows.length, counts.assessmentAttempts, `${profile}: Assessment Attempt rows match the canonical count`);
  const attemptsByAssessment = new Map<number, number>();
  for (const row of attemptRows) {
    attemptsByAssessment.set(row.assessmentId, (attemptsByAssessment.get(row.assessmentId) ?? 0) + 1);
  }
  for (const name of SUPPLIED_ASSESSMENTS) {
    const row = assessmentRows.find((candidate) => candidate.name === name);
    if (!row) continue;
    const expected = name === "AI Foundations Check" ? 66 : 5;
    equal(attemptsByAssessment.get(row.id) ?? 0, expected, `${profile}: ${name} carries its seeded Attempt history`);
  }
  if (profile === "full") {
    const bankIds = new Set(MCQ_BANK_QUESTIONS.map((question) => questionByKey.get(question.key)?.id).filter((id): id is number => id !== undefined));
    const sessionRows = await db.select().from(attempts).where(eq(attempts.organizationId, organizationId));
    assert(
      sessionRows.every((row) => !bankIds.has(row.questionId)),
      "full: the MCQ bank carries no seeded Session history",
    );
    for (const group of MCQ_BANK_CATEGORY_GROUPS) {
      const row = assessmentRows.find((candidate) => candidate.name === group.assessmentName);
      if (!row) continue;
      assert((attemptsByAssessment.get(row.id) ?? 0) === 0, `full: ${group.assessmentName} carries no seeded Attempt history`);
    }
  }
}

async function main(): Promise<void> {
  await assertProfile("pilot");
  await assertProfile("full");
  await closeDb();
}
