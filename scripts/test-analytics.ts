/**
 * Pilot dashboard analytics (ticket #23).
 *
 * Proves, against real Postgres with the offline seed:
 *
 * - the dashboard groups by Function with attempt counts and the derived
 *   per-employee Final Scores / Proficiency Bands for scored Questions;
 * - the four instrumented Conversation Attempts are scored and land across the
 *   three bands, while the eight pre-instrument Conversation Attempts are counted
 *   as awaiting assessment and never enter score distributions, bands or
 *   dimension averages (no backfill);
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
import { runMigrations } from "../src/lib/db/migrate";
import { finishSession, startSession, submitTurn } from "../src/lib/engine";
import type { ConversationAgentRunner } from "../src/lib/engine";
import { buildDashboard } from "../src/lib/analytics";
import { seedDemoData } from "../src/lib/seed";
import { getQuestionByKey, listEmployees } from "../src/lib/repository";
import { resetTestDatabase } from "./test-helpers";
import { SEED_QUESTIONS } from "../src/lib/seed-content";

/**
 * The committed demo seed: 58 scored Phase 3 Attempts, the four instrumented
 * Conversation Attempts scored through the protocol v3 path (#62), and the 20
 * question-bank demo Attempts (4 Questions × 5). The eight pre-instrument
 * Conversation Attempts stay unscored (no backfill).
 */
const SEEDED_SCORED_ATTEMPTS = 102;
const SEEDED_AWAITING_ATTEMPTS = 8;
const SEEDED_TOTAL_ATTEMPTS = SEEDED_SCORED_ATTEMPTS + SEEDED_AWAITING_ATTEMPTS;
/**
 * The four scored Conversation Attempts under the three-dimension model
 * (ADR-0041): retiring Time Spent and Execution Time lowers one fixture from
 * Proficient to Developing without changing any field judgement.
 */
const SEEDED_CONVERSATION_BANDS = { Developing: 2, Proficient: 0, Advanced: 2 };
const SEEDED_CONVERSATION_SCORED = 4;
const SEEDED_CONVERSATION_TOTAL = SEEDED_CONVERSATION_SCORED + SEEDED_AWAITING_ATTEMPTS;
/** Sales scores 20 Open-Ended Attempts, the four scored Conversations, the Kestrel and pipeline demo Attempts. */
const SEEDED_SALES_SCORED_ATTEMPTS = 20 + SEEDED_CONVERSATION_SCORED + 5 + 5;
/** Operations has the Harbor, forecast-audit and depot-schedule demo Attempts (5 each). */
const SEEDED_OPERATIONS_SCORED_ATTEMPTS = 15;

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

function equal(actual: unknown, expected: unknown, message: string): void {
  assert(JSON.stringify(actual) === JSON.stringify(expected), message);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    console.error(`    expected: ${JSON.stringify(expected)}`);
    console.error(`    actual:   ${JSON.stringify(actual)}`);
  }
}

/** Scripted clock; the engine never sleeps. */
function makeClock(startIso: string) {
  let current = new Date(startIso).getTime();
  return {
    clock: (): string => new Date(current).toISOString(),
    advance(ms: number): void {
      current += ms;
    },
  };
}

function fakeRunner(reply: (turnIndex: number) => string): ConversationAgentRunner {
  return async ({ turnIndex }) => ({
    agentOutput: reply(turnIndex),
    tokens: { input: 10, output: 20, total: 30 },
    agentDurationMs: 120,
    model: "deepseek-flash",
  });
}

function bandsOf(rows: { finalScore: number | null }[]): Record<string, number> {
  const bands: Record<string, number> = { Developing: 0, Proficient: 0, Advanced: 0 };
  for (const row of rows) {
    if (row.finalScore === null) continue;
    if (row.finalScore >= 80) bands.Advanced += 1;
    else if (row.finalScore >= 60) bands.Proficient += 1;
    else bands.Developing += 1;
  }
  return bands;
}

async function main(): Promise<void> {
  console.log("Pilot dashboard analytics test");
  const { databaseName } = await resetTestDatabase();
  console.log(`Test database "${databaseName}"\n`);
  await runMigrations();
  const summary = await seedDemoData();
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
  equal(dashboard.functions.length, 4, "the dashboard groups the seeded programme by Function");
  const sales = dashboard.functions.find((fn) => fn.slug === "sales");
  const finance = dashboard.functions.find((fn) => fn.slug === "finance");
  equal(
    sales?.attempts,
    SEEDED_SALES_SCORED_ATTEMPTS,
    "Sales scores its 20 Open-Ended and 4 instrumented Conversation Attempts",
  );
  equal(
    sales?.awaitingAttempts,
    SEEDED_AWAITING_ATTEMPTS,
    "Sales shows the 8 pre-instrument Conversation Attempts awaiting assessment",
  );
  equal(finance?.attempts, 23, "Finance scores its 18 Open-Ended and 5 gross-margin demo Attempts");
  equal(finance?.awaitingAttempts, 0, "Finance has no awaiting-assessment Attempts");
  const operations = dashboard.functions.find((fn) => fn.slug === "operations");
  equal(
    operations?.attempts,
    SEEDED_OPERATIONS_SCORED_ATTEMPTS,
    "Operations scores its Harbor and forecast-audit demo Attempts",
  );
  equal(
    dashboard.functions.filter((fn) => fn.awaitingAttempts > 0).map((fn) => fn.slug),
    ["sales"],
    "only the Conversation Function carries awaiting-assessment counts",
  );
  const histogramTotal = dashboard.histogram.reduce((sum, bin) => sum + bin.total, 0);
  equal(histogramTotal, SEEDED_SCORED_ATTEMPTS, "the band histogram contains only the scored Attempts");
  equal(
    dashboard.functions.reduce((sum, fn) => sum + fn.bands.Developing + fn.bands.Proficient + fn.bands.Advanced, 0),
    SEEDED_SCORED_ATTEMPTS,
    "function band counts contain only the scored Attempts",
  );
  for (const row of dashboard.dimensionAverages) {
    const counted = Object.values(row.byFunction).filter((value) => value !== null).length;
    assert(counted > 0, `dimension ${row.dimension} has an average over scored Attempts`);
  }

  console.log("\nFinal Scores and bands");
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
    "the four instrumented Conversation Attempts carry a Final Score and band",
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
    "the pre-instrument Conversation Attempts stay unscored — no fabricated score or band",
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
  const salesScoredFinals = dashboard.finalScores.filter(
    (row) => row.functionSlug === "sales" && row.finalScore !== null,
  );
  equal(
    salesScoredFinals.length,
    SEEDED_SALES_SCORED_ATTEMPTS,
    "Sales derives 24 scored Final Scores from its Open-Ended and instrumented Conversation Attempts",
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
    "the Conversation Question reports its four instrumented scored Attempts",
  );
  equal(conversationUsage?.awaitingAttempts, SEEDED_AWAITING_ATTEMPTS, "the Conversation Question keeps its pre-instrument Attempts not assessed");
  equal(
    conversationUsage?.attempts,
    SEEDED_CONVERSATION_TOTAL,
    "the Conversation Question's Attempt count covers scored and not-assessed Attempts",
  );
  assert((conversationUsage?.tokens ?? 0) > 0, "the Conversation Question reports recorded Agent Under Test token usage");
  assert(
    conversationUsage?.avgFinalScore !== null && (conversationUsage?.avgFinalScore ?? -1) >= 0,
    "the scored Conversation Attempts produce an average Final Score",
  );
  equal(
    conversationUsage?.finalScoreBands,
    SEEDED_CONVERSATION_BANDS,
    "the four scored Conversation Attempts land across all three bands",
  );
  const financeUsage = dashboard.questionUsage.find((row) => row.questionKey === "finance-vendor-invoice-audit");
  assert((financeUsage?.tokens ?? 0) > 0, "the Repeat Count Open-Ended Question reports recorded token usage");
  const mcUsage = dashboard.questionUsage.find((row) => row.questionKey === "it-json-incident-extraction");
  equal(mcUsage?.scoredAttempts, 20, "the Multiple Choice Question reports its 20 scored Attempts");
  equal(mcUsage?.awaitingAttempts, 0, "the Multiple Choice Question has nothing awaiting assessment");
  equal(mcUsage?.tokens, 0, "the Multiple Choice Question records no Agent Under Test tokens");
  const operationsUsage = dashboard.questionUsage.find((row) => row.questionKey === "operations-supplier-escalation-summary");
  assert(operationsUsage !== undefined, "a Question with no Attempts still appears in the record");
  equal(operationsUsage?.attempts, 0, "the not-ready Question reports zero Attempts");
  const scoredUsage = dashboard.questionUsage.filter((row) => row.scoredAttempts > 0);
  for (const row of scoredUsage) {
    equal(bandsOf(dashboard.finalScores.filter((final) => final.questionKey === row.questionKey)), row.finalScoreBands, `the band mix for ${row.questionKey} matches its Final Scores`);
  }

  console.log("\nFunction filter");
  const financeDashboard = await buildDashboard(organizationId, "finance");
  equal(financeDashboard.kpis.attempts, 23, "the Finance filter narrows scored Attempts");
  equal(financeDashboard.kpis.awaitingAssessment, 0, "the Finance filter has no awaiting-assessment Attempts");
  equal(
    financeDashboard.questionUsage.length,
    SEED_QUESTIONS.filter((question) => question.functionSlug === "finance").length,
    "the Finance filter narrows the Question record",
  );
  equal(financeDashboard.questionUsage[0]?.functionSlug, "finance", "the filtered Question row stays in Finance");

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
  equal(afterPreview.histogram, beforePreview.histogram, "a Preview Session never enters the band histogram");
  equal(afterPreview.questionUsage, beforePreview.questionUsage, "a Preview Session never enters per-Question usage or token counts");

  console.log("\nUsage counts abandoned examinee work but never previews");
  const salesEmployees = (await listEmployees(organizationId)).filter((employee) => employee.functionSlug === "sales");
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
    { questionKey: conversationQuestion.key, origin: "examinee", employeeId: salesEmployees[0].id },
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
    "the Question record's awaiting counts sum to the awaiting-assessment Attempts",
  );
}

main()
  .then(async () => {
    await closeDb();
    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed > 0) process.exitCode = 1;
  })
  .catch(async (error) => {
    console.error(error);
    await closeDb();
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeQueueClient().catch(() => undefined);
  });
