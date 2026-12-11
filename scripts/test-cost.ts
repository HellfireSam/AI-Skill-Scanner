/**
 * Usage and cost: immutable Cost Snapshots, denormalised totals, the read-only
 * cost report and its aggregation (ADR-0034, ticket #38).
 *
 * Offline and deterministic against real Postgres: no provider key, network or
 * token spend. The Agent Under Test and the judge are injected, so the suite
 * exercises the real engine write path and the real report query.
 *
 * Proves:
 * - the cost snapshot: catalog pricing, provider-reported cost precedence,
 *   unpriced Models and a price change not rewriting stored history;
 * - the aggregation: totals and breakdowns by Question, Function, employee and
 *   day, split by activity, with Preview Sessions excluded;
 * - the engine: per-Turn and per-Attempt token/cost totals, screening token
 *   attribution, provider-reported cost, judge usage landing on the Attempt and
 *   a projection rebuild restoring the cost columns;
 * - the read API and the read-only, no-caps stance.
 *
 * Run with: npm run test:cost
 */

import { closeDb } from "../src/lib/db/client";
import { closeQueueClient } from "../src/lib/queue/client";
import { runMigrations } from "../src/lib/db/migrate";
import {
  applyJudgeOutcome,
  finishSession,
  getSession,
  getSessionProjectionSnapshot,
  rebuildSessionProjections,
  startSession,
  submitTurn,
} from "../src/lib/engine";
import type { AgentRunner, ConversationAgentRunner, JudgeDispatcher } from "../src/lib/engine";
import {
  USAGE_ACTIVITIES,
  USAGE_ACTIVITY_LABELS,
  aggregateCostReport,
  computeCostSnapshot,
  judgeUsageModelId,
  sumUsageTotals,
  type UsageRecordFact,
} from "../src/lib/cost";
import { buildCostReport, formatCost } from "../src/lib/cost-report";
import { countAttemptsForEmployee, getQuestionByKey, listEmployees, listUsageRecords, updateQuestion } from "../src/lib/repository";
import { resetProviderCatalogCache, resolveProviderCatalog } from "../src/lib/provider/catalog";
import { runHarnessAgent } from "../src/lib/harness";
import type { Provider } from "../src/lib/provider";
import { saveQuestionConfiguration } from "../src/lib/configuration-service";
import type { ScreeningClassifier } from "../src/lib/screening";
import { authenticateUser } from "../src/lib/auth/identity";
import { createSessionCookie } from "../src/lib/auth/session";
import { GET as costRoute } from "../src/app/api/admin/cost/route";
import { seedDemoData, DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
import type { HarnessProfile, QuestionRecord } from "../src/lib/types";
import { rebaselineCertificate, resetTestDatabase, withEnvAsync } from "./test-helpers";

const CONVERSATION_KEY = "sales-northwind-client-brief";
const OPEN_ENDED_KEY = "finance-vendor-invoice-audit";
const BASE = "http://127.0.0.1:3100";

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
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  assert(same, message);
  if (!same) {
    console.error(`    expected: ${JSON.stringify(expected)}`);
    console.error(`    actual:   ${JSON.stringify(actual)}`);
  }
}

function near(actual: number, expected: number, tolerance: number, message: string): void {
  assert(Math.abs(actual - expected) <= tolerance, `${message} (actual ${actual}, expected ${expected}±${tolerance})`);
}

/** A deterministic Agent Under Test with optional provider-reported cost. */
function conversationRunner(
  tokens = { input: 400, output: 160, total: 560 },
  providerCost?: { amount: number; currency: string } | null,
): ConversationAgentRunner {
  return async () => ({
    agentOutput: "A concise renewal brief with the top risks and next steps.",
    tokens,
    agentDurationMs: 20,
    model: "deepseek-flash",
    ...(providerCost !== undefined ? { providerCost } : {}),
  });
}

/** An allowing classifier that spends a fixed number of screening tokens. */
function screeningClassifier(tokens = { input: 120, output: 18, total: 138 }): ScreeningClassifier {
  return {
    async classify() {
      return { categories: [], tokens, durationMs: 11, modelId: "deepseek-flash" };
    },
  };
}

function shellFor(question: QuestionRecord) {
  return {
    functionId: question.functionId,
    title: question.title,
    type: question.type,
    statement: question.statement,
    desiredAnswer: question.desiredAnswer,
    timeLimitSeconds: question.timeLimitSeconds,
    nRuns: question.nRuns,
    dimensionWeights: question.dimensionWeights,
    capabilities: question.capabilities,
    maxAttempts: question.maxAttempts,
    attemptAggregation: question.attemptAggregation,
    fields: question.fields,
    options: question.options,
    archived: question.archived,
  };
}

function fact(overrides: Partial<UsageRecordFact>): UsageRecordFact {
  return {
    sessionId: 1,
    questionId: 1,
    questionKey: "q",
    questionTitle: "Question",
    functionSlug: "business",
    functionName: "Business",
    employeeId: 1,
    employeeName: "Employee One",
    turnId: 1,
    attemptId: 1,
    activity: "agent",
    modelId: "deepseek-flash",
    tokensInput: 100,
    tokensOutput: 50,
    tokensTotal: 150,
    costAmount: 0.0001,
    costCurrency: "USD",
    costSource: "pricing",
    durationMs: 10,
    createdAt: "2026-04-01T10:00:00.000Z",
    origin: "examinee",
    ...overrides,
  };
}

async function main(): Promise<void> {
  // The Usage & cost surface is one of the pilot-hidden Settings pages (#120):
  // the read model is unchanged, so the suite only needs the visibility flag on.
  process.env.SETTINGS_PAGES_ENABLED = "true";
  const { databaseName } = await resetTestDatabase();
  console.log(`Cost test against database "${databaseName}"\n`);
  await runMigrations();
  const summary = await seedDemoData({ profile: "full" });
  const organizationId = summary.organization.id;
  const adminIdentity = await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD);
  if (!adminIdentity) throw new Error("The seeded demo admin could not authenticate.");
  const adminCookie = (await createSessionCookie(adminIdentity)).header;
  // #175: the folded Sales, Finance and Operations Questions all belong to the
  // Business Function, so one employee pool serves the Conversation and the
  // Open-Ended Question.
  const businessEmployees = (await listEmployees(organizationId)).filter(
    (employee) => employee.functionSlug === "business",
  );
  const conversation = await getQuestionByKey(organizationId, CONVERSATION_KEY);
  const openEnded = await getQuestionByKey(organizationId, OPEN_ENDED_KEY);
  if (!conversation?.material || !openEnded?.material) throw new Error("The seeded Questions are missing material.");

  console.log("Cost snapshot");
  const modelId = conversation.material.harness.model.id;
  const pricing = resolveProviderCatalog().models.find((model) => model.id === modelId)?.pricing;
  if (!pricing) throw new Error("The seeded Model has no pricing.");
  const tokens = { input: 1_000_000, output: 500_000, total: 1_500_000 };
  const priced = computeCostSnapshot({ modelId, tokens });
  equal(priced.currency, pricing.currency, "the snapshot uses the catalog currency");
  equal(priced.source, "pricing", "a priced Model records the pricing source");
  near(
    priced.amount,
    1_000_000 * pricing.inputPerToken + 500_000 * pricing.outputPerToken,
    1e-9,
    "the snapshot applies the catalog input and output prices",
  );
  const reported = computeCostSnapshot({
    modelId,
    tokens,
    providerReported: { amount: 0.0042, currency: "USD" },
  });
  equal(reported.source, "provider", "a provider-reported cost takes precedence");
  equal(reported.amount, 0.0042, "the provider-reported amount is stored verbatim");
  equal(reported.providerReported, { amount: 0.0042, currency: "USD" }, "the report keeps the provider cost detail");
  const unpriced = computeCostSnapshot({ modelId: "not-a-catalog-model", tokens });
  equal(unpriced.pricing, null, "an unknown Model has no price snapshot");
  equal(unpriced.amount, 0, "an unknown Model records a zero cost rather than failing the Session");
  near(
    sumUsageTotals([
      { tokensTotal: 100, costAmount: 0.1, costCurrency: "USD" },
      { tokensTotal: 200, costAmount: 0.2, costCurrency: "USD" },
    ]).costAmount,
    0.3,
    1e-9,
    "usage totals sum across rows",
  );

  console.log("Cost aggregation");
  const facts: UsageRecordFact[] = [
    fact({ activity: "agent", costAmount: 0.02, tokensTotal: 1_000 }),
    fact({ activity: "judge", costAmount: 0.01, tokensTotal: 500, turnId: 2 }),
    fact({ activity: "screening", costAmount: 0.001, tokensTotal: 100 }),
    fact({
      sessionId: 2,
      questionId: 2,
      questionKey: "other",
      questionTitle: "Other Question",
      functionSlug: "it",
      functionName: "IT",
      employeeId: 2,
      employeeName: "Employee Two",
      createdAt: "2026-04-02T09:00:00.000Z",
      costAmount: 0.03,
      tokensTotal: 2_000,
    }),
    fact({ sessionId: 3, origin: "preview", costAmount: 9, tokensTotal: 9_999 }),
    fact({ sessionId: 4, costCurrency: "EUR", costAmount: 1, tokensTotal: 10 }),
  ];
  const report = aggregateCostReport(facts, "USD");
  near(report.totals.cost, 0.061, 1e-9, "the report totals only same-currency examinee rows");
  equal(report.totals.tokens, 3_600, "the report totals tokens for the same rows");
  equal(report.previewRecordsExcluded, 1, "Preview usage is excluded and counted");
  equal(report.otherCurrencyRecords, 1, "another currency is excluded rather than converted");
  assert(report.notes.some((note) => /another currency/i.test(note)), "the report explains the excluded currency");
  equal(report.byQuestion.length, 2, "the report groups by Question");
  equal(report.byFunction.length, 2, "the report groups by Function");
  equal(report.byEmployee.length, 2, "the report groups by employee");
  equal(report.byDay.length, 2, "the report groups by UTC day");
  equal(report.totals.activities.agent.tokens, 3_000, "the activity split reports Agent Under Test tokens");
  equal(report.totals.activities.judge.tokens, 500, "the activity split reports judge tokens");
  equal(report.totals.activities.screening.tokens, 100, "the activity split reports screening tokens");
  equal(report.totals.activities.extraction.tokens, 0, "the extraction activity exists and is zero for local extraction");
  assert(USAGE_ACTIVITIES.includes("egress"), "the activity set includes governed network egress");
  equal(USAGE_ACTIVITY_LABELS.egress, "Network egress", "the egress activity has an operator-facing label");
  equal(report.totals.activities.egress.tokens, 0, "the egress activity exists and is zero-token");
  assert(
    report.notes.some((note) => /no budget caps/i.test(note)),
    "the report states that it is reporting-only with no caps",
  );
  assert(formatCost(0.0004, "USD").includes("$"), "costs render as currency");

  console.log("Provider cost passthrough");
  const harness: HarnessProfile = { ...conversation.material.harness, version: 1 };
  const scriptedProvider: Provider = {
    async *stream() {
      yield {
        type: "done",
        output: "Scripted reply",
        usage: { input: 10, output: 5, total: 15, cost: { amount: 0.00042, currency: "USD" } },
        model: modelId,
        steps: 1,
        finishReason: "stop",
      };
    },
  };
  const harnessRun = await runHarnessAgent({
    harness,
    examineePrompt: "system",
    testCaseInput: "input",
    provider: scriptedProvider,
  });
  equal(harnessRun.providerCost, { amount: 0.00042, currency: "USD" }, "the harness carries the provider-reported cost");

  console.log("Engine write path: conversation usage and totals");
  const employee = businessEmployees[0]!;
  const runner = conversationRunner();
  const started = await startSession(
    organizationId,
    { questionKey: CONVERSATION_KEY, origin: "examinee", employeeId: employee.id },
    { conversationAgentRunner: runner },
  );
  const turnState = await submitTurn(
    organizationId,
    started.id,
    { examineeInput: "Summarise the top renewal risks.", clientRequestId: "cost-turn-1" },
    { conversationAgentRunner: runner },
  );
  const turn = turnState.turns[0]!;
  const expectedAgentCost = computeCostSnapshot({ modelId, tokens: turn.tokens! }).amount;
  near(turn.costAmount, expectedAgentCost, 1e-9, "the Turn stores the computed cost");
  equal(turn.tokensTotal, turn.tokens!.total, "the Turn stores its token total");
  const usageRows = (await listUsageRecords(organizationId)).filter((row) => row.sessionId === started.id);
  equal(usageRows.length, 1, "one usage row is recorded for the Agent Under Test run");
  equal(usageRows[0]?.activity, "agent", "the usage row is attributed to the Agent Under Test");
  equal(usageRows[0]?.costSource, "pricing", "the usage row records the pricing source");
  equal(usageRows[0]?.turnId, turn.id, "the usage row references its Turn");
  near(usageRows[0]!.costAmount, expectedAgentCost, 1e-9, "the usage row records the Cost Snapshot");

  const finished = await finishSession(organizationId, started.id, { conversationAgentRunner: runner });
  near(finished.attempt?.costAmount ?? -1, expectedAgentCost, 1e-9, "the Attempt stores the Session's total cost");
  equal(finished.attempt?.tokensTotal, turn.tokens!.total, "the Attempt stores its token total");
  const linkedRows = (await listUsageRecords(organizationId)).filter((row) => row.sessionId === started.id);
  equal(linkedRows[0]?.attemptId, finished.attempt?.id, "finishing links the usage rows to the Attempt");

  const costReport = await buildCostReport(organizationId);
  const questionRow = costReport.byQuestion.find((row) => row.key === `question:${conversation.id}`);
  assert(questionRow !== undefined, "the report includes the Question's usage");
  assert((questionRow?.cost ?? 0) >= expectedAgentCost, "the Question row aggregates the Turn cost");
  assert(
    costReport.byEmployee.some((row) => row.key === `employee:${employee.id}`),
    "the report includes the employee",
  );
  assert(costReport.byDay.length >= 1, "the report includes a day row");

  console.log("Provider-reported cost in the engine");
  const reportedEmployee = businessEmployees[1]!;
  const reportedRunner = conversationRunner({ input: 10, output: 5, total: 15 }, { amount: 0.5, currency: "USD" });
  const reportedSession = await startSession(
    organizationId,
    { questionKey: CONVERSATION_KEY, origin: "examinee", employeeId: reportedEmployee.id },
    { conversationAgentRunner: reportedRunner },
  );
  const reportedTurn = await submitTurn(
    organizationId,
    reportedSession.id,
    { examineeInput: "Draft the brief from the notes.", clientRequestId: "cost-reported" },
    { conversationAgentRunner: reportedRunner },
  );
  near(reportedTurn.turns[0]!.costAmount, 0.5, 1e-9, "a provider-reported cost overrides the catalog price on the Turn");
  const reportedRow = (await listUsageRecords(organizationId)).find(
    (row) => row.sessionId === reportedSession.id,
  );
  equal(reportedRow?.costSource, "provider", "the usage row records the provider source");
  equal(reportedRow?.costAmount, 0.5, "the usage row keeps the provider amount");

  console.log("Price changes never rewrite stored cost");
  const storedBefore = (await listUsageRecords(organizationId)).filter((row) => row.sessionId === started.id);
  await withEnvAsync(
    {
      PROVIDER_CATALOG_JSON: JSON.stringify({
        models: [{ id: modelId, pricing: { inputPerToken: 1, outputPerToken: 2 } }],
      }),
    },
    async () => {
      resetProviderCatalogCache();
      const repriced = computeCostSnapshot({ modelId, tokens: { input: 1_000, output: 1_000, total: 2_000 } });
      equal(repriced.amount, 3_000, "a repriced catalog computes the new price");
      const storedAfter = (await listUsageRecords(organizationId)).filter((row) => row.sessionId === started.id);
      equal(
        storedAfter.map((row) => row.costAmount),
        storedBefore.map((row) => row.costAmount),
        "stored usage cost is not rewritten by a price change",
      );
    },
  );

  console.log("Screening usage attribution");
  const screeningEmployee = businessEmployees[2]!;
  const current = await getQuestionByKey(organizationId, CONVERSATION_KEY);
  if (!current?.configuration) throw new Error("The Conversation configuration is missing.");
  const configuration = structuredClone(current.configuration);
  configuration.guardrails = {
    modelId: null,
    promptInjection: { enabled: true, threshold: 0.7 },
    taskRelevance: { enabled: false, action: "block", threshold: 0.7, taskScope: null },
  };
  const classifier = screeningClassifier();
  await saveQuestionConfiguration(
    organizationId,
    CONVERSATION_KEY,
    { userId: null, name: "operator" },
    { shell: shellFor(current), configuration },
    { screeningClassifier: classifier },
  );
  // #291: that first save also converts the legacy inline text Materials, which
  // changes the material hash once; re-issue the certificate so this suite keeps
  // testing cost/screening attribution on a Ready Question.
  const afterScreeningSave = await getQuestionByKey(organizationId, CONVERSATION_KEY);
  if (!afterScreeningSave) throw new Error("The Conversation disappeared after the screening save.");
  await rebaselineCertificate(organizationId, afterScreeningSave.id);
  const sampleTokens = { input: 300, output: 120, total: 420 };
  const screeningSession = await startSession(
    organizationId,
    { questionKey: CONVERSATION_KEY, origin: "examinee", employeeId: screeningEmployee.id },
    { conversationAgentRunner: conversationRunner(sampleTokens), screeningClassifier: classifier },
  );
  const screeningTurn = await submitTurn(
    organizationId,
    screeningSession.id,
    { examineeInput: "Summarise the account notes.", clientRequestId: "cost-screening" },
    { conversationAgentRunner: conversationRunner(sampleTokens), screeningClassifier: classifier },
  );
  const screenRows = (await listUsageRecords(organizationId)).filter((row) => row.sessionId === screeningSession.id);
  const screeningRow = screenRows.find((row) => row.activity === "screening");
  assert(screeningRow !== undefined, "the screening classifier call records a usage row");
  equal(screeningRow?.tokensTotal, 138, "the screening row records the classifier tokens");
  const expectedScreeningCost = computeCostSnapshot({ modelId, tokens: { input: 120, output: 18, total: 138 } }).amount;
  const expectedAgent = computeCostSnapshot({ modelId, tokens: sampleTokens }).amount;
  near(
    screeningTurn.turns[0]!.costAmount,
    expectedAgent + expectedScreeningCost,
    1e-9,
    "the Turn total includes the screening cost",
  );
  const screenedReport = await buildCostReport(organizationId);
  assert(
    screenedReport.totals.activities.screening.tokens >= 138,
    "the report's screening activity includes the classifier tokens",
  );

  console.log("Judge usage lands on the Attempt");
  const judgeQuestion = openEnded;
  // The seed gives every Business employee an Attempt on this Question; raise the
  // test-only policy so the judge path can take one more (the policy snapshot on
  // the new Attempt keeps this test-local).
  await updateQuestion(organizationId, OPEN_ENDED_KEY, { maxAttempts: 2 });
  const freeEmployee = (
    await Promise.all(
      businessEmployees.map(async (employee) => ({
        employee,
        attempts: await countAttemptsForEmployee(organizationId, employee.id, openEnded.id),
      })),
    )
  ).find((entry) => entry.attempts < 2)?.employee;
  if (!freeEmployee) throw new Error("No Business employee has a free Attempt on the seeded Open-Ended Question.");
  const agentRunner: AgentRunner = async () => ({
    agentOutput: "Final finance result",
    tokens: { input: 80, output: 40, total: 120 },
    agentDurationMs: 15,
    model: "deepseek-flash",
  });
  const judgeDispatcher: JudgeDispatcher = {
    async enqueue() {
      // Recorded inline: the suite applies the outcome itself.
    },
  };
  const openSession = await startSession(
    organizationId,
    { questionKey: OPEN_ENDED_KEY, origin: "examinee", employeeId: freeEmployee.id },
    { agentRunner },
  );
  const openTurn = await submitTurn(
    organizationId,
    openSession.id,
    { examineeInput: "Audit the summary against the invoice lines.", clientRequestId: "cost-judge" },
    { agentRunner },
  );
  const scoring = await finishSession(organizationId, openSession.id, { agentRunner, judgeDispatcher });
  const attemptId = scoring.attempt?.id;
  assert(attemptId !== undefined, "the Open-Ended finish creates a scoring Attempt");
  const outputValues = Object.fromEntries(
    judgeQuestion.fields
      .filter((field) => field.dimension === "output")
      .map((field) => [field.key, { value: 1, evidence: "judged" }]),
  );
  const promptValues = Object.fromEntries(
    judgeQuestion.fields
      .filter((field) => field.dimension === "prompt")
      .map((field) => [field.key, { value: true, evidence: "judged" }]),
  );
  await applyJudgeOutcome(
    {
      organizationId,
      questionKey: OPEN_ENDED_KEY,
      sessionId: openSession.id,
      turnId: openTurn.turns[0]!.id,
      attemptId,
    },
    {
      response: {
        protocolVersion: 2,
        ok: true,
        judged: [
          {
            run: 0,
            outputValues,
            promptValues,
            judgeTokens: { input: 300, output: 100, total: 400 },
            judgeDurationMs: 250,
          },
        ],
        warnings: [],
      },
      warnings: [],
      wallMs: 250,
      stderr: "",
    },
  );
  const judged = await getSession(organizationId, openSession.id);
  // Repeat Count 2 means the Turn ran the Agent twice; its denormalised total
  // covers both runs while the read model's `tokens` stays the legacy first run.
  const agentTokens = openTurn.turns[0]!.tokensTotal;
  equal(judged.attempt?.tokensTotal, agentTokens + 400, "the Attempt totals include judge tokens");
  const judgeRow = (await listUsageRecords(organizationId)).find(
    (row) => row.sessionId === openSession.id && row.activity === "judge",
  );
  assert(judgeRow !== undefined, "the judge call records a usage row");
  equal(judgeRow?.attemptId, attemptId, "the judge usage row references the Attempt");
  equal(judgeRow?.modelId, judgeUsageModelId(), "the judge usage row records the resolved judge Model");
  near(
    judgeRow!.costAmount,
    computeCostSnapshot({ modelId: judgeUsageModelId(), tokens: { input: 300, output: 100, total: 400 } }).amount,
    1e-9,
    "the judge usage row records its Cost Snapshot",
  );

  console.log("Preview exclusion and the read API");
  const preview = await startSession(
    organizationId,
    { questionKey: CONVERSATION_KEY, origin: "preview" },
    { conversationAgentRunner: conversationRunner(), screeningClassifier: classifier },
  );
  await submitTurn(
    organizationId,
    preview.id,
    { examineeInput: "Preview the brief.", clientRequestId: "cost-preview" },
    { conversationAgentRunner: conversationRunner(), screeningClassifier: classifier },
  );
  const afterPreview = await buildCostReport(organizationId);
  assert(afterPreview.previewRecordsExcluded >= 1, "Preview usage is recorded but excluded from the report");
  const apiResponse = await costRoute(
    new Request(`${BASE}/api/admin/cost`, { headers: { cookie: adminCookie, origin: BASE } }),
  );
  const apiBody = (await apiResponse.json()) as { ok?: boolean; report?: { currency?: string; totals?: { cost?: number } } };
  equal(apiResponse.status, 200, "the read-only cost API responds for an admin");
  equal(apiBody.ok, true, "the cost API returns ok");
  equal(apiBody.report?.currency, afterPreview.currency, "the cost API returns the report currency");
  assert(
    (apiBody.report?.totals?.cost ?? -1) >= afterPreview.totals.cost,
    "the cost API returns the computed total",
  );

  console.log("G3: a projection rebuild restores the cost totals");
  const beforeRebuild = await getSessionProjectionSnapshot(organizationId, started.id);
  await rebuildSessionProjections(organizationId, started.id);
  const afterRebuild = await getSessionProjectionSnapshot(organizationId, started.id);
  equal(
    afterRebuild.turns[0]?.costAmount,
    beforeRebuild.turns[0]?.costAmount,
    "the Turn cost total survives a projection rebuild",
  );
  equal(
    afterRebuild.attempt?.tokensTotal,
    beforeRebuild.attempt?.tokensTotal,
    "the Attempt token total survives a projection rebuild",
  );
  equal(
    afterRebuild.attempt?.costAmount,
    beforeRebuild.attempt?.costAmount,
    "the Attempt cost total survives a projection rebuild",
  );

  console.log(`\n${passed} passed, ${failed} failed`);
  await closeQueueClient().catch(() => undefined);
  await closeDb();
  if (failed > 0) process.exit(1);
}

main().catch(async (error) => {
  console.error(error);
  await closeQueueClient().catch(() => undefined);
  await closeDb();
  process.exit(1);
});
