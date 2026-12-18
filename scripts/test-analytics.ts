/**
 * Pilot dashboard analytics (ticket #23).
 *
 * Proves, against real Postgres with the offline seed:
 *
 * - the dashboard groups by Function with attempt counts and the derived
 *   per-employee Final Scores for scored Questions;
 * - every Conversation Attempt is instrumented and scored (the Northwind cohort,
 *   the pilot Conversation, Meeting notes and the IT workbook Conversations);
 *   the clean reseed (#394) leaves no pre-instrument awaiting-assessment Attempts;
 * - Preview Sessions are excluded from every analytic, including per-Question
 *   token usage;
 * - admins see usage (recorded Agent Under Test tokens) and attempt counts per
 *   Question, including Questions with no Attempts;
 * - the seeded demo populates all of it offline with no provider key.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test`.
 *
 * Run with: npm run test:analytics
 */
import { closeDb } from "../src/lib/db/client";
import { closeQueueClient } from "../src/lib/queue/client";
import { finishSession, startSession, submitTurn } from "../src/lib/engine";
import type { ConversationAgentRunner } from "../src/lib/engine";
import { buildDashboard } from "../src/lib/analytics";
import { getQuestionByKey, listEmployees } from "../src/lib/repository";
import { SEED_QUESTIONS } from "../src/lib/legacy-seed-content";
import { suite, assert, equal, database, makeClock } from "../tests/harness/index";
import { SEED_COUNTS, SEED_DEMO_BREAKDOWN } from "./legacy-seed-counts";

suite("analytics", async () => {

/**
 * The committed demo seed counts come from the canonical `src/lib/seed-counts.ts`
 * module: the full bank is 161 scored Attempts (131 Business, 30 IT) plus 8
 * pre-instrument Conversation Attempts kept unscored (no backfill), 169 in total.
 * The pilot Conversation's five scored demo Attempts are part of both profiles.
 */
const SEEDED_SCORED_ATTEMPTS = SEED_COUNTS.full.scoredAttempts;
const SEEDED_AWAITING_ATTEMPTS = SEED_COUNTS.full.awaitingAttempts;
const SEEDED_TOTAL_ATTEMPTS = SEED_COUNTS.full.attempts;
const SEEDED_CONVERSATION_SCORED = SEED_DEMO_BREAKDOWN.demoConversationScored;
const SEEDED_CONVERSATION_TOTAL = SEEDED_CONVERSATION_SCORED + SEEDED_AWAITING_ATTEMPTS;
const SEEDED_BUSINESS_SCORED_ATTEMPTS = SEED_DEMO_BREAKDOWN.businessScored;
const SEEDED_IT_SCORED_ATTEMPTS = SEED_DEMO_BREAKDOWN.itScored;


/** Scripted clock; the engine never sleeps. */
function fakeRunner(reply: (turnIndex: number) => string): ConversationAgentRunner {
  return async ({ turnIndex }) => ({
    agentOutput: reply(turnIndex),
    tokens: { input: 10, output: 20, total: 30 },
    agentDurationMs: 120,
    model: "deepseek-flash",
  });
}

async function main(): Promise<void> {
  console.log("Pilot dashboard analytics test");
  const { databaseName, summary: pilot } = await database("legacy-pilot");
  console.log(`Test database "${databaseName}"\n`);

  console.log("The default pilot profile (#168)");
  // Five pilot Questions (#396/#405): 20 IT Multiple Choice, 20 IT Ordering,
  // 41 Business Open-Ended, the pilot Conversation's 5 and Meeting notes' 5
  // scored demo Attempts.
  equal(pilot.profile, "legacy-pilot", "the legacy summary reports the profile it seeded");
  equal(pilot.attempts, SEED_COUNTS.pilot.attempts, `the pilot seed produces ${SEED_COUNTS.pilot.attempts} scored Attempts offline (20 + 20 + 41 + 5 + 5)`);
  const pilotDashboard = await buildDashboard(pilot.organization.id, null);
  equal(pilotDashboard.kpis.attempts, SEED_COUNTS.pilot.scoredAttempts, `the pilot dashboard analyses the ${SEED_COUNTS.pilot.scoredAttempts} scored Attempts`);
  equal(pilotDashboard.kpis.awaitingAssessment, 0, "the pilot dashboard has no awaiting-assessment Attempts");
  equal(pilotDashboard.functions.length, 2, "the pilot dashboard groups the two seeded Functions");
  const pilotFunctionAttempts = Object.fromEntries(
    pilotDashboard.functions.map((fn) => [fn.slug, fn.attempts]),
  );
  equal(
    pilotFunctionAttempts,
    { business: 51, it: 40 },
    "the pilot Attempts group into the IT answer-key and Business Open-Ended and Conversation Functions",
  );
  equal(
    pilotDashboard.histogram.reduce((sum, bin) => sum + bin.total, 0),
    91,
    "the pilot score histogram contains only the 91 scored Attempts",
  );
  equal(
    pilotDashboard.questionUsage.map((row) => `${row.questionKey}:${row.attempts}`).sort(),
    [
      "finance-vendor-invoice-audit:41",
      "it-incident-response-order:20",
      "it-json-incident-extraction:20",
      "meeting-notes-to-action-list:5",
      "operations-fix-prioritisation-evidence:5",
    ],
    "the pilot per-Question usage covers exactly the five pilot Questions",
  );
  equal(
    pilotDashboard.finalScores.filter((row) => row.finalScore !== null).length,
    91,
    "the pilot dashboard derives one scored Final Score per scored Attempt",
  );
  equal(
    pilotDashboard.dimensionAverages.find((row) => row.dimension === "output")?.byFunction.business !== null,
    true,
    "the pilot Open-Ended Attempts carry an Output dimension average",
  );
  equal(
    pilotDashboard.dimensionAverages.find((row) => row.dimension === "prompt")?.byFunction.business !== null,
    true,
    "the pilot Open-Ended Attempts carry a Prompt dimension average",
  );
  const pilotConversationQuestion = await getQuestionByKey(
    pilot.organization.id,
    "operations-fix-prioritisation-evidence",
  );
  if (!pilotConversationQuestion) throw new Error("The pilot Conversation Question is missing from the seed.");
  // #169: the pilot Conversation carries five scored demo Attempts, so the demo's
  // scored Conversation surfaces have real data. They are engine-produced Sessions
  // replayed from the committed scored-Attempt fixture, not projection rows.
  const pilotConversationFinals = pilotDashboard.finalScores.filter(
    (row) => row.questionKey === pilotConversationQuestion.key,
  );
  equal(
    pilotConversationFinals.length,
    SEED_DEMO_BREAKDOWN.pilotConversationScored,
    "the pilot Conversation carries its five scored demo Attempts",
  );
  equal(
    pilotConversationFinals.filter((row) => row.finalScore !== null).length,
    5,
    "every pilot Conversation demo Attempt carries a scored Final Score",
  );
  equal(
    pilotDashboard.questionUsage.find((row) => row.questionKey === pilotConversationQuestion.key)?.scoredAttempts,
    SEED_DEMO_BREAKDOWN.pilotConversationScored,
    "the pilot Conversation Question reports its five scored Attempts",
  );

  console.log("The full-bank profile (#168)");
  const summary = (await database("legacy")).summary;
  const organizationId = summary.organization.id;

  const conversationQuestion = await getQuestionByKey(organizationId, "sales-northwind-client-brief");
  if (!conversationQuestion) throw new Error("The seeded Conversation Question is missing.");

  console.log("Seeded offline demo data");
  equal(
    summary.attempts,
    SEEDED_TOTAL_ATTEMPTS,
    `the seed produces ${SEEDED_TOTAL_ATTEMPTS} Attempts offline (${SEEDED_SCORED_ATTEMPTS} scored + ${SEEDED_AWAITING_ATTEMPTS} awaiting assessment)`,
  );

  console.log("\nFunction-grouped measurement");
  const dashboard = await buildDashboard(organizationId, null);
  equal(dashboard.kpis.attempts, SEEDED_SCORED_ATTEMPTS, `the dashboard analyses the ${SEEDED_SCORED_ATTEMPTS} scored Attempts`);
  equal(
    dashboard.kpis.awaitingAssessment,
    SEEDED_AWAITING_ATTEMPTS,
    `the dashboard counts the ${SEEDED_AWAITING_ATTEMPTS} pre-instrument Conversation Attempts awaiting assessment`,
  );
  equal(dashboard.functions.length, 2, "the dashboard groups the seeded programme into Business and IT");
  const business = dashboard.functions.find((fn) => fn.slug === "business");
  const it = dashboard.functions.find((fn) => fn.slug === "it");
  equal(
    business?.attempts,
    SEEDED_BUSINESS_SCORED_ATTEMPTS,
    "Business scores the folded Sales, Finance and Operations Attempts",
  );
  equal(
    business?.awaitingAttempts,
    0,
    "Business has no awaiting-assessment Attempts in the clean reseed",
  );
  equal(it?.attempts, SEEDED_IT_SCORED_ATTEMPTS, "IT scores its Multiple Choice and file-work Conversation Attempts");
  equal(it?.awaitingAttempts, 0, "IT has no awaiting-assessment Attempts");
  equal(
    dashboard.functions.filter((fn) => fn.awaitingAttempts > 0).map((fn) => fn.slug),
    [],
    "no Function carries awaiting-assessment counts",
  );
  const histogramTotal = dashboard.histogram.reduce((sum, bin) => sum + bin.total, 0);
  equal(histogramTotal, SEEDED_SCORED_ATTEMPTS, "the score histogram contains only the scored Attempts");
  for (const row of dashboard.dimensionAverages) {
    const counted = Object.values(row.byFunction).filter((value) => value !== null).length;
    assert(counted > 0, `dimension ${row.dimension} has an average over scored Attempts`);
  }

  console.log("\nFinal Scores");
  const conversationFinalScores = dashboard.finalScores.filter(
    (row) => row.questionKey === conversationQuestion.key,
  );
  equal(
    conversationFinalScores.length,
    SEEDED_CONVERSATION_TOTAL,
    "the dashboard derives one Final Score row per finished Conversation Attempt",
  );
  const scoredConversationFinals = conversationFinalScores.filter((row) => row.finalScore !== null);
  equal(
    scoredConversationFinals.length,
    SEEDED_CONVERSATION_SCORED,
    "the instrumented Conversation Attempts carry a Final Score",
  );
  assert(
    scoredConversationFinals.every(
      (row) => (row.finalScore ?? -1) >= 0 && (row.finalScore ?? 101) <= 100 && row.scoredAttemptCount === 1,
    ),
    "every scored Conversation Final Score is within 0–100 and backed by one scored Attempt",
  );
  equal(
    conversationFinalScores.filter((row) => row.finalScore === null && row.scoredAttemptCount === 0).length,
    SEEDED_AWAITING_ATTEMPTS,
    "no pre-instrument Conversation Attempt remains unscored in the clean reseed",
  );
  const scoredFinalScores = dashboard.finalScores.filter((row) => row.finalScore !== null);
  equal(
    scoredFinalScores.length,
    SEEDED_SCORED_ATTEMPTS,
    `${SEEDED_SCORED_ATTEMPTS} scored Final Score rows back the scored Questions`,
  );
  assert(
    scoredFinalScores.every((row) => row.finalScore !== null && row.finalScore >= 0 && row.finalScore <= 100),
    "every scored Final Score is within 0–100",
  );
  assert(
    dashboard.functions.every((fn) => fn.avgFinalScore === null || (fn.avgFinalScore >= 0 && fn.avgFinalScore <= 100)),
    "the Function Final Score averages are either absent or within 0–100",
  );
  const businessScoredFinals = dashboard.finalScores.filter(
    (row) => row.functionSlug === "business" && row.finalScore !== null,
  );
  equal(
    businessScoredFinals.length,
    SEEDED_BUSINESS_SCORED_ATTEMPTS,
    "Business derives its scored Final Scores from the folded Open-Ended and Conversation Attempts",
  );

  console.log("\nPer-Question usage");
  equal(
    dashboard.questionUsage.length,
    SEED_QUESTIONS.length,
    "the Question record covers every seeded Question (including not-ready ones)",
  );
  const conversationUsage = dashboard.questionUsage.find((row) => row.questionKey === conversationQuestion.key);
  equal(conversationUsage?.type, "conversation", "the Conversation Question is typed in the Question record");
  equal(
    conversationUsage?.scoredAttempts,
    SEEDED_CONVERSATION_SCORED,
    "the Conversation Question reports its five instrumented scored Attempts",
  );
  equal(conversationUsage?.awaitingAttempts, 0, "the Conversation Question has no pre-instrument Attempts left unscored");
  equal(
    conversationUsage?.attempts,
    SEEDED_CONVERSATION_TOTAL,
    "the Conversation Question's Attempt count covers scored and no-score Attempts",
  );
  assert((conversationUsage?.tokens ?? 0) > 0, "the Conversation Question reports recorded Agent Under Test token usage");
  assert(
    conversationUsage?.avgFinalScore !== null && (conversationUsage?.avgFinalScore ?? -1) >= 0,
    "the scored Conversation Attempts produce an average Final Score",
  );
  const financeUsage = dashboard.questionUsage.find((row) => row.questionKey === "finance-vendor-invoice-audit");
  assert((financeUsage?.tokens ?? 0) > 0, "the Repeat Count Open-Ended Question reports recorded token usage");
  const mcUsage = dashboard.questionUsage.find((row) => row.questionKey === "it-json-incident-extraction");
  equal(mcUsage?.scoredAttempts, 20, "the Multiple Choice Question reports its 20 scored Attempts");
  equal(mcUsage?.awaitingAttempts, 0, "the Multiple Choice Question has nothing awaiting assessment");
  equal(mcUsage?.tokens, 0, "the Multiple Choice Question records no Agent Under Test tokens");
  const orderingUsage = dashboard.questionUsage.find((row) => row.questionKey === "it-incident-response-order");
  equal(orderingUsage?.type, "ordering", "the Ordering Question is typed in the Question record");
  equal(orderingUsage?.scoredAttempts, SEED_DEMO_BREAKDOWN.orderingScored, "the Ordering Question reports its 20 scored Attempts");
  equal(orderingUsage?.awaitingAttempts, 0, "the Ordering Question has nothing awaiting assessment");
  equal(orderingUsage?.tokens, 0, "the Ordering Question records no Agent Under Test tokens");
  equal(
    orderingUsage?.avgFinalScore,
    (SEED_DEMO_BREAKDOWN.orderingCorrect * 100 + SEED_DEMO_BREAKDOWN.orderingIncorrect * 0) /
      SEED_DEMO_BREAKDOWN.orderingScored,
    "the Ordering Question's 10 correct and 10 incorrect demo Attempts average 50",
  );
  const operationsUsage = dashboard.questionUsage.find((row) => row.questionKey === "operations-supplier-escalation-summary");
  assert(operationsUsage !== undefined, "a Question with no Attempts still appears in the record");
  equal(operationsUsage?.attempts, 0, "the not-ready Question reports zero Attempts");

  console.log("\nFunction filter");
  const businessDashboard = await buildDashboard(organizationId, "business");
  equal(businessDashboard.kpis.attempts, SEEDED_BUSINESS_SCORED_ATTEMPTS, "the Business filter narrows scored Attempts");
  equal(
    businessDashboard.kpis.awaitingAssessment,
    SEEDED_AWAITING_ATTEMPTS,
    "the Business filter keeps the awaiting-assessment Attempts",
  );
  equal(
    businessDashboard.questionUsage.length,
    SEED_QUESTIONS.filter((question) => question.functionSlug === "business").length,
    "the Business filter narrows the Question record",
  );
  equal(businessDashboard.questionUsage[0]?.functionSlug, "business", "the filtered Question row stays in Business");
  const itDashboard = await buildDashboard(organizationId, "it");
  equal(itDashboard.kpis.attempts, SEEDED_IT_SCORED_ATTEMPTS, "the IT filter narrows scored Attempts");
  equal(
    itDashboard.questionUsage.length,
    SEED_QUESTIONS.filter((question) => question.functionSlug === "it").length,
    "the IT filter narrows the Question record",
  );

  console.log("\nPreview Sessions are excluded from every analytic");
  const beforePreview = await buildDashboard(organizationId, null);
  const clock = makeClock("2026-03-01T09:00:00.000Z");
  const previewRunner = fakeRunner((turnIndex) => `Preview reply ${turnIndex + 1}.`);
  const preview = await startSession(
    organizationId,
    { questionKey: conversationQuestion.key, origin: "preview" },
    { clock: clock.clock, conversationAgentRunner: previewRunner },
  );
  clock.advance(1_000);
  await submitTurn(
    organizationId,
    preview.id,
    { examineeInput: "Preview the brief.", clientRequestId: "analytics-preview-1" },
    { clock: clock.clock, conversationAgentRunner: previewRunner },
  );
  clock.advance(1_000);
  const finishedPreview = await finishSession(organizationId, preview.id, { clock: clock.clock });
  assert(finishedPreview.status === "finished" && finishedPreview.attempt === null, "the Preview Session finishes without an Attempt");
  const afterPreview = await buildDashboard(organizationId, null);
  equal(afterPreview.kpis.attempts, beforePreview.kpis.attempts, "a Preview Session adds no scored Attempt");
  equal(afterPreview.kpis.awaitingAssessment, beforePreview.kpis.awaitingAssessment, "a Preview Session adds no awaiting-assessment Attempt");
  equal(afterPreview.finalScores.length, beforePreview.finalScores.length, "a Preview Session adds no Final Score row");
  equal(afterPreview.histogram, beforePreview.histogram, "a Preview Session never enters the score histogram");
  equal(afterPreview.questionUsage, beforePreview.questionUsage, "a Preview Session never enters per-Question usage or token counts");

  console.log("\nUsage counts abandoned examinee work but never previews");
  const businessEmployees = (await listEmployees(organizationId)).filter(
    (employee) => employee.functionSlug === "business",
  );
  const beforeAbandon = await buildDashboard(organizationId, null);
  const abandonClock = makeClock("2026-03-02T09:00:00.000Z");
  // An abandoned Session has zero Turns (#143); a Turn refused after it spent its
  // model call still leaves recorded spend, which must reach per-Question usage.
  const abandonRunner: ConversationAgentRunner = async () => ({
    agentOutput: "An over-budget reply.",
    tokens: { input: 60_000, output: 10_000, total: 70_000 },
    agentDurationMs: 120,
    model: "deepseek-flash",
  });
  const abandoned = await startSession(
    organizationId,
    { questionKey: conversationQuestion.key, origin: "examinee", employeeId: businessEmployees[0].id },
    { clock: abandonClock.clock, conversationAgentRunner: abandonRunner },
  );
  abandonClock.advance(1_000);
  let abandonRefused = false;
  try {
    await submitTurn(
      organizationId,
      abandoned.id,
      { examineeInput: "This work will be abandoned.", clientRequestId: "analytics-abandon-1" },
      { clock: abandonClock.clock, conversationAgentRunner: abandonRunner },
    );
  } catch (error) {
    abandonRefused = (error as { code?: string }).code === "GUARDRAIL_BLOCKED";
  }
  assert(abandonRefused, "the over-budget Turn is refused after spending its model call");
  abandonClock.advance(conversationQuestion.timeLimitSeconds * 1_000 + 1_000);
  const abandonedState = await finishSession(organizationId, abandoned.id, { clock: abandonClock.clock });
  assert(abandonedState.status === "abandoned", "an expired zero-Turn Conversation is abandoned");
  assert(abandonedState.turns.length === 0, "the refused Turn never became a Turn");
  const afterAbandon = await buildDashboard(organizationId, null);
  const usageOf = (data: typeof beforeAbandon): number =>
    data.questionUsage.find((row) => row.questionKey === conversationQuestion.key)?.tokens ?? 0;
  equal(
    usageOf(afterAbandon) - usageOf(beforeAbandon),
    0,
    "an abandoned zero-Turn Session records no Turn tokens in per-Question usage",
  );
  equal(afterAbandon.kpis.attempts, beforeAbandon.kpis.attempts, "abandoned work adds no Attempt to the counts");
  equal(afterAbandon.kpis.awaitingAssessment, beforeAbandon.kpis.awaitingAssessment, "abandoned work adds no awaiting-assessment Attempt");

  console.log("\nDashboard data is internally consistent");
  const countedFinals = dashboard.finalScores.length;
  assert(
    countedFinals === SEEDED_TOTAL_ATTEMPTS,
    "the dashboard derives a Final Score row for every finished Attempt (scored and unscored)",
  );
  assert(
    dashboard.questionUsage.reduce((sum, row) => sum + row.attempts, 0) === SEEDED_TOTAL_ATTEMPTS,
    "the Question record accounts for every finished Attempt exactly once",
  );
  assert(
    dashboard.questionUsage.reduce((sum, row) => sum + row.scoredAttempts, 0) === SEEDED_SCORED_ATTEMPTS,
    "the Question record's scored counts sum to the analysed Attempts",
  );
  assert(
    dashboard.questionUsage.reduce((sum, row) => sum + row.awaitingAttempts, 0) === SEEDED_AWAITING_ATTEMPTS,
    "the Question record's awaiting counts sum to the Attempts with no score",
  );
}

await main();
});
