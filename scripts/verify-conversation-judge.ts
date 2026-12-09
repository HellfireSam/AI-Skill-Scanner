/**
 * Live verification for the Conversation assessor (ADR-0053, ticket #204).
 *
 * A Conversation Attempt is only scored after the judge returns a reply that
 * satisfies the v4 live contract. This command re-runs the **real** judge-only
 * Python worker over a stored Conversation Attempt's pinned payload, several
 * times, so the operator can see the pass rate, the field coverage and how often
 * the worker had to retry or repair the model's reply — instead of learning about
 * an assessor inconsistency from an occasional **Assessment failed** record.
 *
 * It is deliberately **not** a CI gate: it costs provider tokens and needs a
 * seeded database. Run it after changing the assessor prompt, the allowances or
 * the repair logic, and whenever a live pilot shows failures.
 *
 * Usage:
 *   npm run judge:verify-conversation -- [--question <key>] [--attempt <id>] [--runs 5] [--passes 1]
 *
 * With no selector it measures two instruments: the stored Conversation with the
 * most configured fields (the hardest reply for a reasoning model) and the pilot
 * instrument (`operations-fix-prioritisation-evidence`, 14 fields). Pass
 * `--question`/`--attempt` to measure one specific Attempt instead.
 *
 * Requires DATABASE_URL (a seeded demo Organization with a stored Conversation
 * Attempt) and a provider key, exactly like `npm run calibration:agreement -- --live`.
 * The response cache is bypassed so every run is a true live call.
 */

import { and, eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/lib/db/client";
import { attempts, artifacts, questions, sessions } from "../src/lib/db/schema";
import { getSessionReport } from "../src/lib/engine";
import { buildConversationJudgeRequest, runConversationJudgeWorker } from "../src/lib/judge";
import { prepareConversationJudgePayload } from "../src/lib/judge/conversation-payload";
import { getQuestionAtConfigurationVersion } from "../src/lib/repository";
import { getDemoOrganization } from "../src/lib/tenancy";

interface Args {
  questionKey: string | null;
  attemptId: number | null;
  runs: number;
  passes: number;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { questionKey: null, attemptId: null, runs: 5, passes: 1 };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--question") args.questionKey = argv[++index] ?? null;
    else if (value === "--attempt") args.attemptId = Number(argv[++index] ?? "0") || null;
    else if (value === "--runs") args.runs = Math.max(1, Math.min(50, Number(argv[++index] ?? "5")));
    else if (value === "--passes") args.passes = Math.max(1, Math.min(3, Number(argv[++index] ?? "1")));
    else throw new Error(`Unknown argument "${value}". Use --question, --attempt, --runs and/or --passes.`);
  }
  return args;
}

interface AttemptTarget {
  attemptId: number;
  sessionId: number;
  questionKey: string;
  fieldCount: number;
  configurationVersion: number | null;
  startedAt: string;
  endedAt: string;
}

/** The pilot Conversation instrument the demo always seeds (14 fields). */
const PILOT_QUESTION_KEY = "operations-fix-prioritisation-evidence";

/**
 * Picks the Attempts to verify: the explicit attempt/question, else the stored
 * Conversation with the most fields (the reply that is hardest for a reasoning
 * model to finish within one allowance) plus the pilot instrument.
 */
async function pickTargets(organizationId: number, args: Args): Promise<AttemptTarget[]> {
  const db = getDb();
  const rows = await db
    .select({
      attemptId: attempts.id,
      sessionId: attempts.sessionId,
      questionKey: questions.key,
      configurationVersion: sessions.configurationVersion,
      startedAt: sessions.startedAt,
      endedAt: sessions.endedAt,
      status: attempts.status,
    })
    .from(attempts)
    .innerJoin(questions, eq(questions.id, attempts.questionId))
    .innerJoin(sessions, eq(sessions.id, attempts.sessionId))
    .where(and(eq(attempts.organizationId, organizationId), eq(questions.type, "conversation"), eq(attempts.status, "scored")))
    .orderBy(attempts.id);
  if (rows.length === 0) {
    throw new Error("No scored Conversation Attempt is stored; run `npm run seed` (or seed:full) first.");
  }
  const fieldCount = new Map<string, number>();
  for (const [key, version] of rows.map((row) => [row.questionKey, row.configurationVersion] as const)) {
    if (fieldCount.has(key) || version === null) continue;
    const question = await getQuestionAtConfigurationVersion(organizationId, key, version);
    fieldCount.set(key, question?.fields.length ?? 0);
  }
  const chosenRows = args.attemptId
    ? rows.filter((row) => row.attemptId === args.attemptId)
    : args.questionKey
      ? rows.filter((row) => row.questionKey === args.questionKey)
      : (() => {
          const hardest = [...rows].sort(
            (a, b) => (fieldCount.get(b.questionKey) ?? 0) - (fieldCount.get(a.questionKey) ?? 0),
          )[0];
          const pilot = rows.find((row) => row.questionKey === PILOT_QUESTION_KEY);
          return pilot && pilot.attemptId !== hardest?.attemptId ? [hardest, pilot] : [hardest];
        })();
  const targets: AttemptTarget[] = [];
  for (const chosen of chosenRows) {
    if (chosen.sessionId === null) continue;
    targets.push({
      attemptId: chosen.attemptId,
      sessionId: chosen.sessionId,
      questionKey: chosen.questionKey,
      fieldCount: fieldCount.get(chosen.questionKey) ?? 0,
      configurationVersion: chosen.configurationVersion,
      startedAt: chosen.startedAt,
      endedAt: chosen.endedAt ?? chosen.startedAt,
    });
  }
  if (targets.length === 0) throw new Error("No stored Conversation Attempt matches the requested question/attempt.");
  return targets;
}

async function buildLiveRequest(organizationId: number, target: AttemptTarget) {
  const db = getDb();
  if (target.configurationVersion === null) throw new Error("The Session has no pinned configuration version.");
  const question = await getQuestionAtConfigurationVersion(
    organizationId,
    target.questionKey,
    target.configurationVersion,
  );
  if (!question) throw new Error("The Question at the Session's configuration version was not found.");
  const artifactRows = await db
    .select({
      id: artifacts.id,
      kind: artifacts.kind,
      turnId: artifacts.turnId,
      filename: artifacts.filename,
      mimeType: artifacts.mimeType,
      extractedText: artifacts.extractedText,
    })
    .from(artifacts)
    .where(and(eq(artifacts.organizationId, organizationId), eq(artifacts.sessionId, target.sessionId)));
  const report = await getSessionReport(organizationId, target.sessionId);
  const payload = prepareConversationJudgePayload({
    question,
    turns:
      report.conversation?.turns.map((turn) => ({
        id: turn.turnId,
        examineeInput: turn.examineeInput,
        agentOutput: turn.agentOutput,
        tokensTotal: turn.tokens?.total ?? 0,
        agentDurationMs: turn.latencyMs,
      })) ?? [],
    activePathTurnIds: report.conversation?.activePathTurnIds ?? [],
    submission: {
      text: report.conversation?.submission?.text ?? "",
      artifactIds: report.conversation?.submission?.artifactIds ?? [],
    },
    artifacts: artifactRows.map((artifact) => ({
      id: artifact.id,
      kind: artifact.kind,
      turnId: artifact.turnId,
      filename: artifact.filename,
      mimeType: artifact.mimeType,
    })),
    attachmentTexts: Object.fromEntries(
      artifactRows.filter((row) => row.extractedText).map((row) => [row.id, row.extractedText as string]),
    ),
    startedAt: target.startedAt,
    endedAt: target.endedAt,
  });
  if (!payload) throw new Error("The Conversation instrument could not be assembled from the pinned configuration.");
  return payload;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const organization = await getDemoOrganization();
  const targets = await pickTargets(organization.id, args);
  let totalPassed = 0;
  let totalRuns = 0;
  for (const target of targets) {
    console.log(
      `\nVerifying the Conversation assessor: question "${target.questionKey}", Attempt ${target.attemptId}, ` +
        `${target.fieldCount} fields, ${args.runs} run(s), ${args.passes} judge pass(es).`,
    );
    const payload = await buildLiveRequest(organization.id, target);
    let passed = 0;
    let repaired = 0;
    let retried = 0;
    for (let run = 1; run <= args.runs; run += 1) {
      // The cache is bypassed so this measures the live model, not a recorded reply.
      const request = buildConversationJudgeRequest({
        ...payload,
        passes: args.passes,
        llm: { cacheEnabled: false },
      });
      const started = Date.now();
      try {
        const result = await runConversationJudgeWorker(request);
        const judged = Object.keys(result.response.fields ?? {}).length;
        const repairs = result.response.contractRepairs ?? 0;
        const calls = result.response.judgeCalls ?? 1;
        if (repairs > 0) repaired += 1;
        if (calls > 1) retried += 1;
        const complete = judged === request.configuration.fields.length;
        if (complete) passed += 1;
        console.log(
          `  run ${run}: ${complete ? "PASS" : "INCOMPLETE"} ${judged}/${request.configuration.fields.length} fields, ` +
            `${Date.now() - started}ms, ${calls} call(s), ${repairs} repair round(s)` +
            (result.warnings.length > 0 ? `\n    warnings: ${result.warnings.join("; ")}` : ""),
        );
      } catch (error) {
        console.log(`  run ${run}: FAIL after ${Date.now() - started}ms — ${(error as Error).message}`);
      }
    }
    const rate = Math.round((passed / args.runs) * 100);
    console.log(
      `${passed}/${args.runs} run(s) returned every configured field (${rate}%); ` +
        `${repaired} run(s) needed a repair, ${retried} made more than one model call.`,
    );
    totalPassed += passed;
    totalRuns += args.runs;
  }
  if (targets.length > 1) {
    console.log(`\nAcross ${targets.length} instruments: ${totalPassed}/${totalRuns} run(s) complete.`);
  }
  if (totalPassed < totalRuns) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
