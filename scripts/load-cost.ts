/**
 * Repeatable fixture-mode load and cost run (ADR-0034, ticket #38).
 *
 * Run manually — **not** a CI gate:
 *
 *   PFE_PROVIDER_MODE=fixture npm run load:cost -- --assessments 10 --turns 3
 *
 * What it does against the database in `DATABASE_URL` (the seeded demo):
 * 1. runs N finished Conversation assessments through the real Session Engine
 *    with a deterministic in-process Agent Under Test (fixture mode, no network
 *    and no token spend), so the recorded-shape tokens and the cost pipeline are
 *    exercised end to end;
 * 2. probes the pg-boss **queue producer** path by enqueueing and immediately
 *    deleting one `judge.run` job, so the producer is exercised without leaving a
 *    job for the worker to consume;
 * 3. reads the cost report and compares throughput and cost per assessment
 *    against the documented targets in `docs/deployment.md`.
 *
 * The run writes Sessions/Attempts/usage rows to the target database. Re-seed
 * (`npm run seed`) if you want a clean demo afterwards. Throughput here is the
 * single-process engine ceiling in fixture mode, not a live-provider benchmark.
 */

import { closeDb } from "../src/lib/db/client";
import { runMigrations } from "../src/lib/db/migrate";
import {
  finishSession,
  startSession,
  submitTurn,
  updateSubmission,
} from "../src/lib/engine";
import type { ConversationAgentRunner } from "../src/lib/engine";
import { buildCostReport, formatCost } from "../src/lib/cost-report";
import { getQuestionByKey, listEmployees } from "../src/lib/repository";
import { closeQueueClient, getQueueClient } from "../src/lib/queue/client";
import { JUDGE_JOB, ensureJudgeQueue } from "../src/lib/queue/judge";
import { loadEnv } from "../src/lib/env";
import { seedDemoData } from "../src/lib/seed";

/**
 * The documented targets (docs/deployment.md). Fixture-mode shape targets, not a
 * live-provider price promise: they keep the run comparable across changes.
 */
const TARGET_ASSESSMENTS_PER_MINUTE = 20;
const TARGET_COST_PER_ASSESSMENT_USD = 0.01;

interface Options {
  assessments: number;
  turns: number;
}

function parseArgs(argv: string[]): Options {
  const options: Options = { assessments: 10, turns: 3 };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === "--assessments" && next !== undefined) {
      options.assessments = Math.max(1, Number(next) || 10);
      index += 1;
    } else if (arg === "--turns" && next !== undefined) {
      options.turns = Math.min(20, Math.max(1, Number(next) || 3));
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      console.log("Usage: PFE_PROVIDER_MODE=fixture npm run load:cost -- [--assessments N] [--turns N]");
      process.exit(0);
    }
  }
  return options;
}

/** A deterministic Agent Under Test: no provider call, stable recorded-shape usage. */
function fixtureRunner(turnIndex: number): ConversationAgentRunner {
  return async () => ({
    agentOutput: `Fixture load reply ${turnIndex}: the renewal risk register is under review.`,
    tokens: { input: 300, output: 120, total: 420 },
    agentDurationMs: 1,
    model: "deepseek-flash",
  });
}

async function main(): Promise<void> {
  loadEnv();
  const mode = (process.env.PFE_PROVIDER_MODE ?? "").trim().toLowerCase();
  if (mode !== "fixture") {
    console.error(
      "This run must be fixture mode so it spends no tokens: set PFE_PROVIDER_MODE=fixture (and a seeded database).",
    );
    process.exit(1);
  }
  const options = parseArgs(process.argv.slice(2));
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL must point at the seeded demo database.");
    process.exit(1);
  }

  // Apply pending migrations so a fresh compose database works out of the box.
  await runMigrations();
  const summary = await seedDemoData();
  const organizationId = summary.organization.id;
  const question = await getQuestionByKey(organizationId, "sales-northwind-client-brief");
  if (!question) throw new Error("The seeded Conversation Question is missing; run npm run seed.");
  const employees = (await listEmployees(organizationId)).filter((employee) => employee.functionSlug === "sales");
  if (employees.length === 0) throw new Error("The seeded demo has no sales employees.");
  if (options.assessments > employees.length) {
    throw new Error(
      `Only ${employees.length} sales employees are available (one Attempt each); re-seed or lower --assessments.`,
    );
  }

  console.log(
    `Fixture-mode load run: ${options.assessments} assessments x ${options.turns} Turns against "${question.key}"\n`,
  );
  // Measure the delta this run produces, not the seeded history's totals.
  const reportBefore = await buildCostReport(organizationId);
  const startedAt = Date.now();
  for (let index = 0; index < options.assessments; index += 1) {
    const employee = employees[index];
    if (!employee) throw new Error("Ran out of demo employees.");
    const session = await startSession(
      organizationId,
      { questionKey: question.key, origin: "examinee", employeeId: employee.id },
      { conversationAgentRunner: fixtureRunner(index) },
    );
    for (let turn = 0; turn < options.turns; turn += 1) {
      await submitTurn(
        organizationId,
        session.id,
        {
          examineeInput: `Assessment ${index + 1}, Turn ${turn + 1}: summarise the renewal risks and next steps.`,
          clientRequestId: `load-${session.id}-${turn}`,
        },
        { conversationAgentRunner: fixtureRunner(turn) },
      );
    }
    await updateSubmission(organizationId, session.id, {
      text: `Load run assessment ${index + 1}: the renewal is exposed by procurement registration, sponsor departure and seat decline; register the contract and agree a new sponsor.`,
    });
    await finishSession(organizationId, session.id, { conversationAgentRunner: fixtureRunner(index) });
  }
  const elapsedMs = Date.now() - startedAt;
  const assessmentsPerMinute = (options.assessments / elapsedMs) * 60_000;

  // Queue producer path: enqueue then delete one job so the run leaves nothing
  // for the worker to consume.
  const queueStarted = Date.now();
  const boss = await getQueueClient();
  await ensureJudgeQueue(boss);
  const probeId = await boss.send(
    JUDGE_JOB,
    { request: {} as never, metadata: { questionKey: "load-cost-probe", source: "load-cost" } },
    { retryLimit: 0, expireInSeconds: 60 },
  );
  if (probeId) await boss.deleteJob(JUDGE_JOB, probeId);
  const queueMs = Date.now() - queueStarted;

  const report = await buildCostReport(organizationId);
  const runTokens = report.totals.tokens - reportBefore.totals.tokens;
  const runCost = report.totals.cost - reportBefore.totals.cost;
  const perAssessment = runCost / options.assessments;
  const tokensPerAssessment = runTokens / options.assessments;
  const activityDelta = Object.fromEntries(
    Object.keys(report.totals.activities).map((activity) => [
      activity,
      {
        tokens:
          report.totals.activities[activity as keyof typeof report.totals.activities].tokens -
          reportBefore.totals.activities[activity as keyof typeof reportBefore.totals.activities].tokens,
        cost:
          report.totals.activities[activity as keyof typeof report.totals.activities].cost -
          reportBefore.totals.activities[activity as keyof typeof reportBefore.totals.activities].cost,
      },
    ]),
  );
  const costWithinTarget = perAssessment <= TARGET_COST_PER_ASSESSMENT_USD;
  const throughputWithinTarget = assessmentsPerMinute >= TARGET_ASSESSMENTS_PER_MINUTE;

  console.log(`Throughput: ${options.assessments} assessments in ${(elapsedMs / 1000).toFixed(2)} s`);
  console.log(
    `  ${assessmentsPerMinute.toFixed(1)} assessments/minute (target >= ${TARGET_ASSESSMENTS_PER_MINUTE}) — ${
      throughputWithinTarget ? "PASS" : "BELOW TARGET"
    }`,
  );
  console.log(`Queue producer: enqueue+delete probe in ${queueMs} ms (judge.run)`);
  console.log(`Usage this run: ${runTokens.toLocaleString("en-US")} tokens`);
  console.log(
    `Cost per assessment: ${formatCost(perAssessment, report.currency)} (target <= ${formatCost(
      TARGET_COST_PER_ASSESSMENT_USD,
      report.currency,
    )}) — ${costWithinTarget ? "PASS" : "BELOW TARGET"}`,
  );
  console.log(`Tokens per assessment: ${tokensPerAssessment.toFixed(0)}`);
  console.log(
    `By activity (tokens / cost): ${JSON.stringify(
      Object.fromEntries(
        Object.entries(activityDelta).map(([activity, total]) => [
          activity,
          { tokens: total.tokens, cost: formatCost(total.cost, report.currency) },
        ]),
      ),
    )}`,
  );
  console.log(
    "\nNote: fixture-mode numbers validate the pipeline and sizing shape; they are not a live-provider price benchmark.",
  );

  await closeQueueClient();
  await closeDb();
  // pg-boss keeps a background timer alive; end the manual run deterministically.
  process.exit(0);
}

main().catch(async (error) => {
  console.error(error);
  await closeQueueClient().catch(() => undefined);
  await closeDb();
  process.exit(1);
});
