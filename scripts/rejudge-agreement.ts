/**
 * Re-judge / agreement tooling for the Conversation instrument (ADR-0036, #62).
 *
 * Runs the protocol v3 judge over stored Conversation Attempts (or the committed
 * replay fixture), with a repeat pass, and reports per-field judge self-agreement.
 * It also emits the two-rater worksheet for the human κ study.
 *
 * The instrument ships labelled **not calibrated**: this script produces the
 * evidence a study needs; it does not and cannot set the label. The study itself
 * runs on the first real pilot's Attempts, is not a CI gate, and its starting bar
 * is per-field Cohen's κ ≥ 0.6 between two independent raters (see
 * `src/lib/calibration.ts`).
 *
 * Usage:
 *   npm run calibration:agreement -- [--live] [--passes 2] [--out data/calibration]
 *   npm run calibration:agreement -- --kappa data/calibration/rater-worksheet.csv
 *
 * - default: offline replay of the committed protocol v3 fixture (no key/network).
 * - `--live`: re-judge stored scored Conversation Attempts using the real
 *   judge-only Python worker; needs DATABASE_URL, the demo Organization and a
 *   provider key or fixture replay.
 * - `--kappa <csv>`: computes per-field Cohen's κ from a filled worksheet and
 *   prints the documented keep/rewrite/drop decision.
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/lib/db/client";
import { attempts, artifacts, questions, sessions } from "../src/lib/db/schema";
import {
  CONVERSATION_JUDGE_PROTOCOL_VERSION,
  buildConversationJudgeRequest,
  runConversationJudgeWorker,
  type ConversationJudgeRequest,
} from "../src/lib/judge";
import { prepareConversationJudgePayload } from "../src/lib/judge/conversation-payload";
import {
  agreementCsv,
  calibrationDecision,
  cohensKappa,
  fieldAgreementAcrossPasses,
  KAPPA_THRESHOLD,
  worksheetCsv,
  type AgreementVerdict,
  type RaterWorksheetRow,
} from "../src/lib/calibration";
import { loadConversationAssessmentFixtures } from "../src/lib/fixtures";
import { getQuestionAtConfigurationVersion } from "../src/lib/repository";
import { getSessionEvidence } from "../src/lib/engine";
import { getDemoOrganization } from "../src/lib/tenancy";

interface Args {
  live: boolean;
  passes: number;
  outDir: string;
  kappaFile: string | null;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { live: false, passes: 2, outDir: path.join("data", "calibration"), kappaFile: null };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--live") args.live = true;
    else if (argument === "--passes") args.passes = Math.max(1, Math.min(3, Number(argv[++index] ?? 2)));
    else if (argument === "--out") args.outDir = argv[++index] ?? args.outDir;
    else if (argument === "--kappa") args.kappaFile = argv[++index] ?? null;
  }
  return args;
}

// ---------------------------------------------------------------------------
// Offline replay: the committed fixture, a loopback OpenAI-compatible stub
// ---------------------------------------------------------------------------

function startStubServer(content: string): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = http.createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          model: "calibration-stub",
          choices: [{ index: 0, message: { role: "assistant", content } }],
          usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
        }),
      );
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

async function offlineAgreement(args: Args): Promise<{ agreements: ReturnType<typeof fieldAgreementAcrossPasses>; rows: RaterWorksheetRow[] }> {
  const fixture = loadConversationAssessmentFixtures().find((entry) => entry.payload !== undefined && entry.response !== undefined);
  if (!fixture?.payload || !fixture.response) {
    throw new Error("No committed Conversation assessment fixture with a payload and response.");
  }
  const payload = fixture.payload as unknown as Omit<ConversationJudgeRequest, "protocolVersion" | "llm" | "passes">;
  const stub = await startStubServer(JSON.stringify({ fields: fixture.response.fields }));
  try {
    const request = buildConversationJudgeRequest({
      ...payload,
      passes: args.passes,
      llm: { baseUrl: stub.baseUrl, apiKey: "calibration-stub-key", model: "calibration-stub" },
    });
    const run = await runConversationJudgeWorker(request);
    // The worker runs the passes and reports each field's agreement directly.
    const agreements = request.configuration.fields
      .map((field) => {
        const verdict = run.response.fields?.[field.key];
        if (!verdict) return null;
        return {
          fieldKey: field.key,
          finalValue: verdict.value,
          finalElicited: verdict.elicited,
          agreement: verdict.agreement ?? 1,
          passes: args.passes,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
    const rows: RaterWorksheetRow[] = request.configuration.fields.map((field) => {
      const verdict = run.response.fields?.[field.key];
      return {
        attemptId: 0,
        employeeName: "committed fixture",
        questionKey: request.questionKey,
        fieldKey: field.key,
        fieldLabel: field.label,
        dimension: field.dimension,
        kind: field.kind,
        judgeValue: verdict ? String(verdict.value) : "",
        judgeElicited: verdict?.elicited === true,
        rater1: "",
        rater2: "",
        kappa: null,
        decision: null,
      };
    });
    return { agreements, rows };
  } finally {
    await stub.close();
  }
}

// ---------------------------------------------------------------------------
// Live re-judge over stored scored Conversation Attempts
// ---------------------------------------------------------------------------

async function liveAgreement(args: Args): Promise<{ agreements: ReturnType<typeof fieldAgreementAcrossPasses>; rows: RaterWorksheetRow[] }> {
  const organization = await getDemoOrganization();
  const db = getDb();
  const attemptRows = await db
    .select({
      attemptId: attempts.id,
      sessionId: attempts.sessionId,
      questionKey: questions.key,
      questionId: questions.id,
      employeeId: attempts.employeeId,
      resultJson: attempts.resultJson,
    })
    .from(attempts)
    .innerJoin(questions, eq(questions.id, attempts.questionId))
    .where(
      and(
        eq(attempts.organizationId, organization.id),
        eq(questions.type, "conversation"),
        eq(attempts.status, "scored"),
      ),
    )
    .orderBy(attempts.id);
  if (attemptRows.length === 0) {
    throw new Error("No scored Conversation Attempts are stored; collect pilot data first (the instrument is not backfilled).");
  }
  const allAgreements: ReturnType<typeof fieldAgreementAcrossPasses> = [];
  const rows: RaterWorksheetRow[] = [];
  for (const attemptRow of attemptRows) {
    if (attemptRow.sessionId === null) continue;
    const sessionRow = await db
      .select()
      .from(sessions)
      .where(and(eq(sessions.organizationId, organization.id), eq(sessions.id, attemptRow.sessionId)))
      .limit(1);
    const session = sessionRow[0];
    if (!session) continue;
    const question =
      session.configurationVersion === null
        ? null
        : await getQuestionAtConfigurationVersion(organization.id, attemptRow.questionKey, session.configurationVersion);
    if (!question) continue;
    const evidenceRows = await db
      .select({ id: artifacts.id, kind: artifacts.kind, filename: artifacts.filename, mimeType: artifacts.mimeType, extractedText: artifacts.extractedText })
      .from(artifacts)
      .where(and(eq(artifacts.organizationId, organization.id), eq(artifacts.sessionId, attemptRow.sessionId)));
    const fieldResults = JSON.parse(attemptRow.resultJson ?? "{}") as {
      promptFieldResults?: Array<{ key: string; value: number | boolean | null; elicited?: boolean }>;
      fieldResults?: Array<{ key: string; value: number | boolean | null; elicited?: boolean }>;
    };
    // The stored judgement is the first recorded pass; the live judge is the
    // second. The worksheet records the judge value, never a human label.
    const storedPasses: Record<string, AgreementVerdict> = {};
    for (const field of [...(fieldResults.promptFieldResults ?? []), ...(fieldResults.fieldResults ?? [])]) {
      if (field.value === null || field.elicited === undefined) continue;
      storedPasses[field.key] = { value: field.value, elicited: field.elicited };
    }
    const payload = prepareConversationJudgePayload({
      question,
      turns: [],
      activePathTurnIds: [],
      submission: { text: "", artifactIds: [] },
      artifacts: evidenceRows.map((artifact) => ({
        id: artifact.id,
        kind: artifact.kind,
        turnId: null,
        filename: artifact.filename,
        mimeType: artifact.mimeType,
      })),
      attachmentTexts: Object.fromEntries(
        evidenceRows.filter((row) => row.extractedText).map((row) => [row.id, row.extractedText as string]),
      ),
      startedAt: session.startedAt,
      endedAt: sessionRow[0].endedAt ?? session.startedAt,
    });
    if (!payload) continue;
    // A stored Attempt's transcript is in its frozen evidence; the CLI live mode
    // re-judges the same pinned instrument. The `northwind` fixture drives the
    // offline path, so a live run rebuilds the Active Path from the projection.
    const evidence = await getSessionEvidence(organization.id, attemptRow.sessionId);
    const livePayload = prepareConversationJudgePayload({
      question,
      turns: evidence.conversation?.turns.map((turn, index) => ({
        id: turn.turnId,
        examineeInput: turn.examineeInput,
        agentOutput: turn.agentOutput,
        tokensTotal: turn.tokens?.total ?? 0,
        agentDurationMs: turn.latencyMs,
      })) ?? [],
      activePathTurnIds: evidence.conversation?.activePathTurnIds ?? [],
      submission: {
        text: evidence.conversation?.submission?.text ?? "",
        artifactIds: evidence.conversation?.submission?.artifactIds ?? [],
      },
      artifacts: evidence.artifacts.map((artifact) => ({
        id: artifact.id,
        kind: artifact.kind,
        turnId: artifact.turnId,
        filename: artifact.filename,
        mimeType: artifact.mimeType,
      })),
      attachmentTexts: {},
      startedAt: session.startedAt,
      endedAt: sessionRow[0].endedAt ?? session.startedAt,
    });
    if (!livePayload) continue;
    const request = buildConversationJudgeRequest({ ...livePayload, passes: args.passes });
    const run = await runConversationJudgeWorker(request);
    const livePass: Record<string, AgreementVerdict> = {};
    for (const [key, verdict] of Object.entries(run.response.fields ?? {})) {
      livePass[key] = { value: verdict.value, elicited: verdict.elicited };
    }
    const agreements = fieldAgreementAcrossPasses([storedPasses, livePass]);
    allAgreements.push(...agreements);
    for (const field of question.fields) {
      const stored = storedPasses[field.key];
      rows.push({
        attemptId: attemptRow.attemptId,
        employeeName: null,
        questionKey: question.key,
        fieldKey: field.key,
        fieldLabel: field.label,
        dimension: field.dimension,
        kind: field.kind,
        judgeValue: stored ? String(stored.value) : "",
        judgeElicited: stored?.elicited === true,
        rater1: "",
        rater2: "",
        kappa: null,
        decision: null,
      });
    }
  }
  return { agreements: allAgreements, rows };
}

// ---------------------------------------------------------------------------
// κ from a filled worksheet
// ---------------------------------------------------------------------------

function kappaFromWorksheet(file: string): void {
  const text = fs.readFileSync(file, "utf8").trim();
  const [headerLine, ...lines] = text.split(/\r?\n/);
  const header = headerLine.split(",").map((cell) => cell.replace(/^"|"$/g, ""));
  const indexOf = (name: string): number => header.indexOf(name);
  const attemptIndex = indexOf("attemptId");
  const fieldIndex = indexOf("fieldKey");
  const rater1Index = indexOf("rater1");
  const rater2Index = indexOf("rater2");
  if (fieldIndex < 0 || rater1Index < 0 || rater2Index < 0) {
    throw new Error("The worksheet needs fieldKey, rater1 and rater2 columns.");
  }
  const byField = new Map<string, { a: number[]; b: number[] }>();
  for (const line of lines) {
    if (line.trim() === "") continue;
    const cells = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g)?.map((cell) => cell.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"')) ?? [];
    const fieldKey = cells[fieldIndex];
    const rater1 = Number(cells[rater1Index]);
    const rater2 = Number(cells[rater2Index]);
    if (!fieldKey || !Number.isFinite(rater1) || !Number.isFinite(rater2)) continue;
    const entry = byField.get(fieldKey) ?? { a: [], b: [] };
    entry.a.push(rater1);
    entry.b.push(rater2);
    byField.set(fieldKey, entry);
  }
  if (byField.size === 0) {
    console.log("No filled rater rows found; fill rater1/rater2 (0 absent, 1 present) first.");
    return;
  }
  console.log("field\tkappa\tdecision\trows");
  for (const [fieldKey, labels] of [...byField.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const kappa = cohensKappa(labels.a, labels.b);
    console.log(`${fieldKey}\t${kappa ?? "n/a"}\t${calibrationDecision(kappa)}\t${labels.a.length}`);
  }
  void attemptIndex;
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.kappaFile) {
    kappaFromWorksheet(args.kappaFile);
    return;
  }
  const result = args.live ? await liveAgreement(args) : await offlineAgreement(args);
  const outDir = path.resolve(args.outDir);
  fs.mkdirSync(outDir, { recursive: true });
  const agreementFile = path.join(outDir, "judge-agreement.csv");
  const worksheetFile = path.join(outDir, "rater-worksheet.csv");
  fs.writeFileSync(agreementFile, agreementCsv(result.agreements), "utf8");
  fs.writeFileSync(worksheetFile, worksheetCsv(result.rows), "utf8");
  console.log(`Conversation judge self-agreement (protocol v${CONVERSATION_JUDGE_PROTOCOL_VERSION}, ${args.passes} passes)`);
  console.log(`mode: ${args.live ? "live stored Attempts" : "offline committed fixture"}`);
  console.log("field\tagreement\tfinal\telicited");
  for (const entry of result.agreements) {
    console.log(`${entry.fieldKey}\t${entry.agreement}\t${entry.finalValue}\t${entry.finalElicited}`);
  }
  console.log(`\nWrote ${agreementFile}`);
  console.log(`Wrote ${worksheetFile} (rater1/rater2 blank: fill them independently, then run --kappa <file>).`);
  console.log(
    `Starting bar: per-field Cohen's κ ≥ ${KAPPA_THRESHOLD}; below it rewrite or drop the field. The instrument stays "not calibrated" until a study record says otherwise.`,
  );
  await closeDb();
}

main()
  .catch(async (error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    await closeDb().catch(() => undefined);
    process.exit(1);
  });
