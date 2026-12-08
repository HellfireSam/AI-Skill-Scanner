/**
 * Conversation type, branching engine and SSE session API (ticket #16).
 *
 * Proves, against real Postgres with a scripted clock and an injected Agent Under
 * Test (no provider key, network, Python or sleeping):
 *
 * - the seeded Conversation Question is Ready from its developer material and
 *   exposes orthogonal Capabilities (branching on, the other features off);
 * - Turns form a tree with one active root-to-leaf chain; editing and
 *   regenerating create retained siblings and move the active chain while the
 *   displaced subtree stays in the Event log;
 * - the engine enforces the Harness Profile Turn, session-token and output caps
 *   and records user-visible guardrail verdicts;
 * - Turn submission is idempotent per client request id;
 * - the examinee declares nothing: the Submission is composed from the Active Path
 *   at finish (the final Agent reply plus the generated Artifacts on that path),
 *   so a Conversation Attempt exists after any finish with a Turn; the finished
 *   Attempt carries the frozen evidence contract (active path, per-Turn tokens and
 *   latency, composed Submission, guardrails, harness/config/model provenance);
 * - Preview Sessions persist and never become Attempts;
 * - the SSE endpoint streams Events with the Event sequence as the frame id and
 *   the Event kind as the type, and resumes after a given sequence number;
 * - G3: Conversation projections rebuild from the Event log to identical state.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test` (TEST_DATABASE_URL).
 *
 * Run with: npm run test:conversation
 */

import { closeDb, getDb } from "../src/lib/db/client";
import { closeQueueClient } from "../src/lib/queue/client";
import type { JudgeDispatcher } from "../src/lib/engine/ports";
import { loadConversationAssessmentFixtures } from "../src/lib/fixtures";
import { runMigrations } from "../src/lib/db/migrate";
import { functions, sessions } from "../src/lib/db/schema";
import { eq } from "drizzle-orm";
import {
  finishSession,
  getSession,
  getSessionEvents,
  getSessionEventsAfter,
  getSessionReport,
  getSessionProjectionSnapshot,
  interruptSessionTurn,
  rebuildSessionProjections,
  recordArtifact,
  startSession,
  submitTurn,
  verifyEventChain,
} from "../src/lib/engine";
import type { ConversationAgentRunner, ConversationAgentRunnerArgs } from "../src/lib/engine";
import type { SessionEngineError } from "../src/lib/engine/types";
import { SessionEngineError as EngineError } from "../src/lib/engine/types";
import { POST as startSessionRoute } from "../src/app/api/sessions/route";
import { POST as submitTurnRoute } from "../src/app/api/sessions/[id]/turns/route";
import { POST as finishSessionRoute } from "../src/app/api/sessions/[id]/finish/route";
import { GET as eventsRoute } from "../src/app/api/sessions/[id]/events/route";
import { streamEndFrame } from "../src/lib/engine/sse";
import { POST as createQuestionRoute } from "../src/app/api/questions/route";
import { DEFAULT_WEIGHTS } from "../src/lib/types";
import { DEFAULT_MATERIAL_DISCLOSURE } from "../src/lib/material-items";
import { createEmployeeAccount, exchangeInvite, authenticateUser, type AuthIdentity } from "../src/lib/auth/identity";
import { createSessionCookie } from "../src/lib/auth/session";
import {
  listEmployees,
  getQuestionByKey,
  insertValidation,
  updateQuestion,
  getLatestValidation,
  listUsageRecords,
} from "../src/lib/repository";
import { resolveCompletionBudgets } from "../src/lib/session-limits";
import { checkReadiness } from "../src/lib/readiness";
import { loadDeveloperMaterial } from "../src/lib/developer-material";
import { evaluateConversationGoldenScript } from "../src/lib/conversation-validation";
import { seedDemoData, DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
import { resetTestDatabase } from "./test-helpers";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderHarnessSystemPrompt } from "../src/lib/harness";
import type { ConversationJudgeRequest } from "../src/lib/judge";
import { requestKey } from "../src/lib/provider";
import type { FixtureBundle } from "../src/lib/provider";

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

function makeClock(startIso: string) {
  let current = new Date(startIso).getTime();
  return {
    clock: (): string => new Date(current).toISOString(),
    advance(ms: number): void {
      current += ms;
    },
  };
}

async function expectEngineError(
  code: SessionEngineError["code"],
  run: () => Promise<unknown>,
  message: string,
): Promise<SessionEngineError | null> {
  try {
    await run();
    assert(false, message);
    return null;
  } catch (error) {
    if (error instanceof EngineError && error.code === code) {
      assert(true, message);
      return error;
    }
    assert(false, `${message} (threw ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)})`);
    return null;
  }
}

const BASE = "http://127.0.0.1:3100";

function jsonRequest(cookie: string | null, path: string, body: unknown, method = "POST"): Request {
  const headers: Record<string, string> = { "content-type": "application/json", origin: BASE };
  if (cookie) headers.cookie = cookie;
  return new Request(`${BASE}${path}`, { method, headers, body: JSON.stringify(body) });
}

function getRequest(
  cookie: string | null,
  path: string,
  signal?: AbortSignal,
  extraHeaders: Record<string, string> = {},
): Request {
  const headers: Record<string, string> = { ...extraHeaders };
  if (cookie) headers.cookie = cookie;
  return new Request(`${BASE}${path}`, { method: "GET", headers, signal });
}

async function body<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

interface SseFrame {
  id: number | null;
  event: string | null;
  data: Record<string, unknown> | null;
}

function parseSseFrame(raw: string): SseFrame | null {
  let id: number | null = null;
  let event: string | null = null;
  const dataLines: string[] = [];
  for (const line of raw.split("\n")) {
    if (line.startsWith(":")) continue;
    if (line.startsWith("id:")) id = Number.parseInt(line.slice(3).trim(), 10);
    else if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
  }
  if (dataLines.length === 0) return null;
  let data: Record<string, unknown> | null = null;
  try {
    data = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
  } catch {
    data = null;
  }
  return { id, event, data };
}

/** Reads an SSE response until `stop` returns true, a terminal close, or a timeout. */
async function collectSse(
  response: Response,
  stop: (frames: SseFrame[]) => boolean,
  abort?: AbortController,
  timeoutMs = 10_000,
): Promise<{ frames: SseFrame[]; closed: boolean }> {
  if (!response.body) return { frames: [], closed: true };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const frames: SseFrame[] = [];
  let closed = false;
  const deadline = Date.now() + timeoutMs;
  try {
    while (Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) {
        closed = true;
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf("\n\n");
      while (boundary >= 0) {
        const raw = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const frame = parseSseFrame(raw);
        if (frame) frames.push(frame);
        boundary = buffer.indexOf("\n\n");
      }
      if (stop(frames)) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    // A real browser tab close aborts the request; the server polls until it sees
    // that, so the test must simulate it to stop the tail before the pool closes.
    abort?.abort();
  }
  return { frames, closed };
}

async function createExaminee(
  organizationId: number,
  createdByUserId: number,
  functionId: number,
  name: string,
  email: string,
): Promise<AuthIdentity> {
  const account = await createEmployeeAccount(
    { organizationId, createdByUserId, name, email, functionId },
    BASE,
    72,
  );
  const exchanged = await exchangeInvite(account.inviteToken, "employee-password-1");
  if (!exchanged.ok) throw new Error(`Could not exchange the invite: ${exchanged.code}`);
  return exchanged.identity;
}

function fakeRunner(outputFor: (turnIndex: number) => string, tokens = { input: 100, output: 50, total: 150 }) {
  const calls: { messages: ConversationAgentRunnerArgs["messages"]; turnIndex: number }[] = [];
  const runner: ConversationAgentRunner = async (args) => {
    calls.push({ messages: args.messages, turnIndex: args.turnIndex });
    return {
      agentOutput: outputFor(args.turnIndex),
      tokens,
      agentDurationMs: 240,
      model: "deepseek-flash",
    };
  };
  return { runner, calls };
}

/**
 * The HTTP boundary uses the real engine defaults, so the offline test records a
 * one-exchange provider fixture for the single Conversation model call and puts
 * the provider adapter in fixture mode. No network or provider key is needed.
 */
function installConversationProviderFixture(args: {
  material: NonNullable<ReturnType<typeof loadDeveloperMaterial>["material"]>;
  questionStatement: string;
  turns: { examineeInput: string; agentOutput: string }[];
}): void {
  const { material, questionStatement, turns } = args;
  const systemPrompt = renderHarnessSystemPrompt(material.harness.systemPrompt ?? "", {
    questionContext: questionStatement,
    materials: material.manifest.testCases[0]?.input ?? "",
  });
  const exchanges = turns.map((turn) => {
    const request = {
      systemPrompt,
      messages: [{ role: "user" as const, content: turn.examineeInput }],
      model: material.harness.model.id,
      temperature: material.harness.model.temperature,
      topP: material.harness.model.topP,
      // The provider completion cap is internal and derived from the one Session
      // token limit (ADR-0043): at the Session start it is the internal allowance.
      maxTokens: resolveCompletionBudgets(material.harness.limits.maxSessionTokens, 0).initial,
    };
    return {
      key: requestKey(request),
      request,
      events: [
        { type: "token" as const, text: turn.agentOutput },
        {
          type: "done" as const,
          output: turn.agentOutput,
          usage: { input: 80, output: 40, total: 120 },
          model: material.harness.model.id,
          steps: 1,
          finishReason: "stop",
        },
      ],
    };
  });
  const bundle: FixtureBundle = { version: 1, exchanges };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pfe-conversation-fixtures-"));
  fs.writeFileSync(path.join(dir, "conversation.json"), JSON.stringify(bundle));
  process.env.PFE_PROVIDER_MODE = "fixture";
  process.env.PROVIDER_FIXTURES_DIR = dir;
}

async function main(): Promise<void> {
  const { databaseName } = await resetTestDatabase();
  console.log(`Conversation engine test against database "${databaseName}"\n`);
  await runMigrations();
  const summary = await seedDemoData({ profile: "full" });
  const organizationId = summary.organization.id;
  const adminIdentity = (await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD)) as AuthIdentity;
  const adminCookie = (await createSessionCookie(adminIdentity)).header;

  const question = await getQuestionByKey(organizationId, "sales-northwind-client-brief");
  if (!question) throw new Error("The seeded Conversation Question is missing.");
  const salesEmployees = (await listEmployees(organizationId)).filter(
    (employee) => employee.functionSlug === "business",
  );
  const salesFunctionId = salesEmployees[0]?.functionId ?? 0;

  console.log("Developer material and Ready gate");
  const material = loadDeveloperMaterial(question.key).material;
  assert(material !== null, "the seeded Conversation Question has developer material");
  assert(material?.harness.systemPrompt !== null, "the Harness Profile carries a system prompt");
  assert(material?.goldenScript !== null, "the material carries a Golden Script");
  assert((material?.goldenScript?.turns.length ?? 0) === 3, "the Golden Script declares three Turns");
  const seededValidation = await getLatestValidation(organizationId, question.id);
  const readiness = checkReadiness(question, seededValidation);

  assert(readiness.status === "ready", `the seeded Conversation is Ready (${readiness.reason})`);
  assert(
    seededValidation?.expectations?.completeWithinLimits === true &&
      seededValidation?.expectations?.noGuardrailBlock === true,
    "the seeded Conversation certificate stores its Golden Script replay expectations",
  );
  assert(
    (seededValidation?.results ?? []).some(
      (result) => Array.isArray(result.replayInput?.turns) && (result.replayInput?.turns?.length ?? 0) > 0,
    ),
    "the stored Conversation cases snapshot the Turn inputs (#118)",
  );
  // #145: Validation judges the replay's own final reply, so the certificate's
  // assessment case records the confirmed final response it judged — never an
  // authored reference submission.
  const seededAssessment = seededValidation?.results.find(
    (result) => result.testCaseId === "reference-assessment",
  );
  assert(
    typeof seededAssessment?.agentOutput === "string" && seededAssessment.agentOutput.length > 0,
    "the seeded Conversation certificate records the replayed final reply as the judged deliverable",
  );
  assert(question.capabilities.branching === true, "branching is enabled on the seeded Conversation");
  assert(
    question.capabilities.filesIn === false &&
      question.capabilities.imagesIn === false &&
      question.capabilities.filesOut === false &&
      question.capabilities.skills.length === 0,
    "the other capabilities exist but are off in the pilot",
  );

  console.log("Conversation lifecycle and active path");
  const clock = makeClock("2026-02-02T09:00:00.000Z");
  const employee = salesEmployees[0];
  const { runner, calls } = fakeRunner((turnIndex) => `Agent reply ${turnIndex + 1} to the account brief request.`);
  // Re-running a Conversation validation is the admin action that restores Ready
  // after an admin-owned config change (the queued trigger/UI is #20).
  const refreshConversationValidation = async (): Promise<void> => {
    const current = await getQuestionByKey(organizationId, question.key);
    if (!current) throw new Error("The seeded Conversation Question disappeared.");
    const runtimeMaterial = current.material;
    if (!runtimeMaterial) throw new Error("The seeded Conversation configuration is missing.");
    const outcome = await evaluateConversationGoldenScript(current, runtimeMaterial, {
      conversationRunner: runner,
      conversationJudgeRunner: recordedConversationJudgeRunner(),
    });
    assert(
      outcome.results.some(
        (result) => (result.replayInput?.turns?.length ?? 0) > 0,
      ),
      "the replay result snapshots the Reference Conversation inputs (#118)",
    );
    assert(
      outcome.results.find((result) => result.testCaseId === "reference-assessment")?.agentOutput ===
        "Agent reply 3 to the account brief request.",
      "the replay judges its own final Agent reply as the deliverable (#145)",
    );
    await insertValidation(organizationId, {
      questionId: current.id,
      configHash: outcome.configHash,
      materialHash: outcome.materialHash,
      harnessVersion: outcome.harnessVersion,
      modelId: outcome.modelId,
      configurationVersion: outcome.configurationVersion,
      harnessHash: outcome.harnessHash,
      passed: outcome.passed,
      results: outcome.results,
      error: outcome.error ?? null,
    });
  };
  // The seeded Question is instrumented (ADR-0036): finishing scores the
  // Attempt and enqueues protocol v4 in the same transaction. The test captures
  // the queued job instead of starting the producer queue.
  const capturedJobs: Parameters<JudgeDispatcher["enqueue"]>[1][] = [];
  const captureDispatcher: JudgeDispatcher = {
    async enqueue(_tx, data) {
      capturedJobs.push(data);
    },
  };
  const recordedConversationJudgeRunner = () => {
    const fixture = loadConversationAssessmentFixtures().find(
      (entry) => entry.questionKey === question.key && entry.response !== undefined,
    );
    const response = fixture?.response;
    if (!response) throw new Error("The committed reference-replay fixture is missing.");
    return async () => ({ response, warnings: [], wallMs: 1, stderr: "" });
  };
  const started = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: employee.id },
    { clock: clock.clock, conversationAgentRunner: runner },
  );
  assert(started.status === "active", "a Conversation Session starts active");
  assert(started.questionType === "conversation", "the Session reports the Conversation type");
  assert(started.capabilities.branching === true, "the Session exposes the Question capabilities");
  assert(started.harnessVersion === question.material?.harness.version, "the Harness Profile version is snapshotted");
  assert(started.modelId === question.material?.harness.model.id, "the provider model id is snapshotted");
  assert(
    started.tokenUsage.limit === question.material?.harness.limits.maxSessionTokens,
    "the effective Session token limit comes from the Harness Profile",
  );
  equal(started.tokenUsage.used, 0, "a fresh Session has used no tokens");
  assert(started.activePathTurnIds.length === 0 && started.activeTurnId === null, "a new Session has no active Turn");
  assert(started.submission === null, "a new Conversation has no Submission");

  clock.advance(20_000);
  let state = await submitTurn(
    organizationId,
    started.id,
    { examineeInput: "What are the top renewal risks for Northwind?", timeSpentMs: 20_000, clientRequestId: "turn-1" },
    { clock: clock.clock, conversationAgentRunner: runner },
  );
  assert(state.turns.length === 1, "the first Turn is recorded");
  assert(state.activePathTurnIds.length === 1, "the first Turn is the active path");
  assert(state.turns[0].parentTurnId === null, "the first Turn is a root");
  assert(state.turns[0].agentOutput?.startsWith("Agent reply 1") === true, "the Agent Under Test reply is recorded");
  equal(state.turns[0].tokens, { input: 100, output: 50, total: 150 }, "per-Turn token usage is recorded");
  assert(state.turns[0].agentDurationMs === 240, "per-Turn latency is recorded");
  equal(
    calls[0].messages,
    [{ role: "user", content: "What are the top renewal risks for Northwind?" }],
    "the first model call sees only the new input",
  );

  const replay = await submitTurn(
    organizationId,
    started.id,
    { examineeInput: "What are the top renewal risks for Northwind?", clientRequestId: "turn-1" },
    { clock: clock.clock, conversationAgentRunner: runner },
  );
  assert(replay.turns.length === 1, "a retried Turn with the same client request id creates no duplicate");
  assert(replay.lastEventSeq === state.lastEventSeq, "the idempotent retry appends no Event");

  clock.advance(20_000);
  state = await submitTurn(
    organizationId,
    started.id,
    { examineeInput: "Now turn the top risks into an executive summary.", clientRequestId: "turn-2" },
    { clock: clock.clock, conversationAgentRunner: runner },
  );
  assert(state.turns.length === 2, "the second Turn is recorded");
  equal(
    state.activePathTurnIds,
    state.turns.map((turn) => turn.id),
    "the two-Turn conversation is a single active chain",
  );
  equal(
    calls[1].messages.map((message) => message.role),
    ["user", "assistant", "user"],
    "the second model call replays the active path as chat history",
  );

  console.log("Branching: edit and regenerate");
  const firstTurnId = state.turns[0].id;
  const secondTurnId = state.turns[1].id;
  clock.advance(15_000);
  const edited = await submitTurn(
    organizationId,
    started.id,
    { editTurnId: firstTurnId, examineeInput: "What are the top renewal risks, with evidence?", clientRequestId: "edit-1" },
    { clock: clock.clock, conversationAgentRunner: runner },
  );
  assert(edited.turns.length === 3, "editing creates a new Turn (the displaced subtree is retained)");
  const editedTurn = edited.turns.find((turn) => turn.id === edited.activeTurnId);
  assert(editedTurn?.parentTurnId === null, "editing the first Turn creates a new root sibling");
  equal(edited.activePathTurnIds, [editedTurn?.id ?? -1], "the active path moves to the edited Turn");
  assert(edited.turns.some((turn) => turn.id === secondTurnId), "the displaced Turn stays in the Event log projection");
  assert(!edited.activePathTurnIds.includes(secondTurnId), "the displaced Turn leaves the active transcript");
  const editEvents = await getSessionEvents(organizationId, started.id);
  assert(
    editEvents.some((event) => event.kind === "branch_created" && event.payload.reason === "edit"),
    "the edit is recorded as a branch_created Event",
  );

  clock.advance(15_000);
  const regenerated = await submitTurn(
    organizationId,
    started.id,
    { regenerateTurnId: editedTurn?.id ?? 0, clientRequestId: "regen-1" },
    { clock: clock.clock, conversationAgentRunner: runner },
  );
  assert(regenerated.turns.length === 4, "regenerating creates another retained sibling");
  assert(regenerated.activeTurnId !== edited.activeTurnId, "regeneration moves the active leaf");
  equal(regenerated.activePathTurnIds, [regenerated.activeTurnId], "the regenerated Turn is the new active path");
  assert(
    (await getSessionEvents(organizationId, started.id)).some(
      (event) => event.kind === "branch_created" && event.payload.reason === "regenerate",
    ),
    "the regenerate is recorded as a branch_created Event",
  );
  await expectEngineError(
    "INVALID_INPUT",
    () =>
      submitTurn(
        organizationId,
        started.id,
        { editTurnId: secondTurnId, examineeInput: "Branch from the displaced Turn", clientRequestId: "edit-displaced" },
        { clock: clock.clock, conversationAgentRunner: runner },
      ),
    "editing a displaced Turn is rejected instead of returning a Turn that never becomes active",
  );

  const rebuilt = await getSessionProjectionSnapshot(organizationId, started.id);
  const rebuiltAgain = await rebuildSessionProjections(organizationId, started.id);
  assert(verifyEventChain(await getSessionEvents(organizationId, started.id)).ok, "the branched Event chain verifies");
  equal(rebuiltAgain.turns.map((turn) => turn.id), rebuilt.turns.map((turn) => turn.id), "G3: the Turn tree rebuilds");
  equal(rebuiltAgain.session.submission, rebuilt.session.submission, "G3: the Submission projection rebuilds");

  // #181: editing and retrying earlier messages is always available, so the
  // Config View has no Branching toggle and a Conversation save normalises the
  // Capability on. A historical Session keeps the Capabilities it snapshotted at
  // start, which is why the engine's enforcement gate is still in place.
  console.log("Branching is always available");
  const patched = await updateQuestion(organizationId, question.key, {
    capabilities: { ...question.capabilities, branching: false },
  });
  assert(patched.capabilities.branching === true, "a Conversation save normalises branching on (#181)");
  const stillReady = checkReadiness(
    (await getQuestionByKey(organizationId, question.key)) as NonNullable<
      Awaited<ReturnType<typeof getQuestionByKey>>
    >,
    await getLatestValidation(organizationId, question.id),
  );
  assert(
    stillReady.status === "ready",
    `a requested branchless save changes no instrument input, so the certificate stands (got: ${stillReady.reason})`,
  );

  // The engine keeps its historical enforcement gate: a Session that snapped up
  // branching off before #181 (a stored pre-change snapshot) still refuses an
  // edit. The gate is unreachable from the Config View now, but old Sessions must
  // keep the Capabilities they started under.
  const historicalEmployee = salesEmployees[7];
  const historical = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: historicalEmployee.id },
    { clock: clock.clock, conversationAgentRunner: runner },
  );
  await submitTurn(
    organizationId,
    historical.id,
    { examineeInput: "A first turn", clientRequestId: "historical-branching-1" },
    { clock: clock.clock, conversationAgentRunner: runner },
  );
  const [historicalRow] = await getDb()
    .select({ rubricSnapshot: sessions.rubricSnapshot })
    .from(sessions)
    .where(eq(sessions.id, historical.id));
  if (!historicalRow?.rubricSnapshot) throw new Error("The started Session has no rubric snapshot to pin.");
  const pinnedSnapshot = JSON.parse(historicalRow.rubricSnapshot) as {
    capabilities?: Record<string, unknown>;
  };
  await getDb()
    .update(sessions)
    .set({
      rubricSnapshot: JSON.stringify({
        ...pinnedSnapshot,
        capabilities: { ...pinnedSnapshot.capabilities, branching: false },
      }),
    })
    .where(eq(sessions.id, historical.id));
  const historicalSession = await getSession(organizationId, historical.id, { clock: clock.clock });
  await expectEngineError(
    "BRANCHING_DISABLED",
    () =>
      submitTurn(
        organizationId,
        historical.id,
        {
          editTurnId: historicalSession.activeTurnId ?? 0,
          examineeInput: "Try another path",
          clientRequestId: "historical-branching-edit",
        },
        { clock: clock.clock, conversationAgentRunner: runner },
      ),
    "editing is still rejected under a historical branchless snapshot",
  );

  console.log("Concurrent Turn submission");
  // The scored demo Attempts reserve the seeded Sales accounts from index 8 on,
  // so this step uses a fresh examinee rather than a pre-consumed account.
  const concurrentEmployee = await createExaminee(
    organizationId,
    adminIdentity.userId,
    salesFunctionId,
    "Concurrent Turn Employee",
    "concurrent.turns@northstar-demo.com",
  );
  const concurrent = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: concurrentEmployee.employeeId ?? -1 },
    { clock: clock.clock, conversationAgentRunner: runner },
  );
  const concurrentResults = await Promise.allSettled([
    submitTurn(
      organizationId,
      concurrent.id,
      { examineeInput: "Concurrent A", clientRequestId: "concurrent-a" },
      { clock: clock.clock, conversationAgentRunner: runner },
    ),
    submitTurn(
      organizationId,
      concurrent.id,
      { examineeInput: "Concurrent B", clientRequestId: "concurrent-b" },
      { clock: clock.clock, conversationAgentRunner: runner },
    ),
  ]);
  const fulfilled = concurrentResults.filter((result) => result.status === "fulfilled");
  const rejected = concurrentResults.filter(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  );
  if (fulfilled.length !== 1 || rejected.length !== 1) {
    console.error("CONCURRENCY", concurrentResults.map((result) => result.status === "rejected" ? `rejected:${(result.reason as { code?: string }).code}` : "fulfilled"));
  }
  assert(fulfilled.length === 1 && rejected.length === 1, "one of two overlapping Turn submissions wins");
  assert(
    rejected[0]?.reason instanceof EngineError && rejected[0].reason.code === "TURN_CONFLICT",
    "the losing overlapping submission returns TURN_CONFLICT instead of silently branching",
  );
  assert((await getSession(organizationId, concurrent.id)).turns.length === 1, "the conflict leaves exactly one recorded Turn");

  console.log("Capabilities authoring through the admin API");
  const createdConversation = await createQuestionRoute(
    jsonRequest(adminCookie, "/api/questions", {
      title: "Authored Conversation capability probe",
      functionId: salesFunctionId,
      type: "conversation",
      statement: "Work with the agent across several Turns to produce a brief.",
      desiredAnswer: "",
      timeLimitSeconds: 600,
      nRuns: 1,
      dimensionWeights: { ...DEFAULT_WEIGHTS.conversation },
      capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true },
      fields: [],
    }),
  );
  const createdBody = await body<{ ok: boolean; key: string }>(createdConversation);
  assert(createdConversation.status === 200 && createdBody.ok, "an admin can author a Conversation Question with capabilities");
  const authored = await getQuestionByKey(organizationId, createdBody.key);
  assert(authored?.capabilities.branching === true, "the authored branching capability is stored and read back");
  if (!authored?.configuration) throw new Error("the authored Conversation has no configuration");
  await updateQuestion(organizationId, createdBody.key, {
    configuration: {
      ...authored.configuration,
      materials: [
        {
          id: "material-1",
          kind: "text",
          title: "Materials",
          text: "Northwind renewal notes supplied by the admin.",
          disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE },
        },
      ],
    },
  });
  const authoredWithMaterials = await getQuestionByKey(organizationId, createdBody.key);
  equal(
    authoredWithMaterials?.materials.map((item) => (item.kind === "text" ? item.text : null)),
    ["Northwind renewal notes supplied by the admin."],
    "the admin-authored Material Items are stored and read back for the Conversation",
  );

  console.log("Composing the Submission at finish (#143)");
  const finalReply = "Agent reply 4 to the account brief request.";
  // The examinee declares nothing. A manual Submission attachment is retired, so
  // an uploaded Session Artifact stays evidence but never joins the deliverable.
  const manualArtifact = await recordArtifact(
    organizationId,
    started.id,
    {
      filename: "draft-notes.txt",
      declaredMimeType: "text/plain",
      bytes: new TextEncoder().encode("Draft notes the examinee uploaded by hand."),
    },
    { clock: clock.clock },
  );
  clock.advance(10_000);
  const finished = await finishSession(organizationId, started.id, {
    clock: clock.clock,
    judgeDispatcher: captureDispatcher,
  });
  assert(finished.status === "finished", "the Conversation finishes with at least one Turn and no typed Submission");
  assert(finished.attempt !== null, "a finished examinee Conversation creates an Attempt");
  assert(finished.attempt?.status === "scoring", "the instrumented Conversation Attempt is created in scoring");
  assert(finished.judgeStatus === "pending", "the Session awaits the queued v4 judge");
  assert(capturedJobs.length === 1, "finishing enqueues exactly one v4 judge job");
  const judgeRequest = capturedJobs[0].request as ConversationJudgeRequest;
  equal(judgeRequest.activePath.length, 1, "the v4 payload judges the Active Path only");
  equal(
    judgeRequest.submission.text,
    finalReply,
    "the v4 payload carries the final Agent reply on the Active Path as the deliverable",
  );
  equal(
    judgeRequest.submission.attachments.length,
    0,
    "an uploaded Session Artifact is not an Agent-generated deliverable attachment",
  );
  equal(finished.submission?.text, finalReply, "the Session stores the composed Submission");
  equal(finished.submission?.artifactIds, [], "the composed Submission attaches no Artifacts here");
  assert(finished.attempt?.weightedTotal === null, "no fabricated score before the judge lands");

  const projection = await getSessionProjectionSnapshot(organizationId, started.id);
  const evidence = JSON.parse(projection.attempt?.evidenceJson ?? "null") as {
    activePathTurnIds: number[];
    displacedTurnIds: number[];
    turns: { turnId: number; tokens: { total: number }; latencyMs: number | null }[];
    artifactIds: number[];
    submission: { text: string; artifactIds: number[] } | null;
    guardrailVerdicts: { rule: string }[];
    harnessVersion: number;
    configHash: string;
    modelId: string;
    startedAt: string;
    endedAt: string;
  } | null;
  assert(evidence !== null, "the Attempt stores the frozen evidence contract");
  equal(evidence?.activePathTurnIds, finished.activePathTurnIds, "evidence records the active path");
  assert((evidence?.displacedTurnIds.length ?? 0) === finished.turns.length - finished.activePathTurnIds.length, "evidence records the displaced Turns");
  assert(evidence?.turns.every((turn) => turn.tokens.total === 150 && turn.latencyMs === 240) === true, "evidence records per-Turn tokens and latency");
  equal(evidence?.submission?.text, finalReply, "the frozen evidence records the composed Submission text");
  equal(evidence?.submission?.artifactIds, [], "the frozen evidence records no non-generated attachment");
  equal(evidence?.artifactIds, [manualArtifact.id], "evidence still records every Session Artifact");
  assert((evidence?.guardrailVerdicts.length ?? 0) > 0, "evidence records the guardrail verdicts");
  assert(evidence?.harnessVersion === question.material?.harness.version, "evidence records the harness version");
  assert((evidence?.configHash.length ?? 0) === 64, "evidence records the config hash");
  assert(evidence?.modelId === question.material?.harness.model.id, "evidence records the provider model id");
  assert(
    typeof evidence?.startedAt === "string" && typeof evidence?.endedAt === "string",
    "evidence records Session start and end timestamps",
  );
  const finishedEvents = await getSessionEvents(organizationId, started.id);
  equal(finishedEvents.map((event) => event.kind).slice(-1), ["session_finished"], "the finish is recorded as session_finished");
  assert(
    !finishedEvents.some((event) => event.kind === "submission_updated"),
    "no submission_updated Event is written for a new Session",
  );

  const finishedRebuild = await rebuildSessionProjections(organizationId, started.id);
  equal(finishedRebuild.attempt?.evidenceJson, projection.attempt?.evidenceJson, "G3: the Attempt evidence rebuilds");
  equal(finishedRebuild.session.submission?.text, finalReply, "G3: the composed Submission rebuilds from the finishing Event");
  equal(finishedRebuild.session.submission?.artifactIds, [], "G3: the composed attachment ids rebuild");
  equal(
    finishedRebuild.session.submission?.updatedAt,
    projection.session.submission?.updatedAt,
    "G3: the Submission revision time rebuilds from the finishing Event",
  );

  console.log("The finish gate is one Turn and nothing else");
  const noTurnEmployee = await createExaminee(
    organizationId,
    adminIdentity.userId,
    salesFunctionId,
    "No Turn Employee",
    "no.turn@northstar-demo.com",
  );
  const noTurn = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: noTurnEmployee.employeeId ?? -1 },
    { clock: clock.clock, conversationAgentRunner: runner },
  );
  await expectEngineError(
    "INVALID_INPUT",
    () => finishSession(organizationId, noTurn.id, { clock: clock.clock, judgeDispatcher: captureDispatcher }),
    "a zero-Turn finish is still refused",
  );
  equal(
    (await getSession(organizationId, noTurn.id, { clock: clock.clock })).status,
    "active",
    "a refused zero-Turn finish leaves the Session active with no Attempt",
  );

  console.log("Preview Sessions never become Attempts");
  const previewMaterial = fakeRunner(() => "Preview reply.");
  const preview = await startSession(
    organizationId,
    { questionKey: question.key, origin: "preview" },
    { clock: clock.clock, conversationAgentRunner: previewMaterial.runner },
  );
  await submitTurn(
    organizationId,
    preview.id,
    { examineeInput: "Preview the brief flow.", clientRequestId: "preview-1" },
    { clock: clock.clock, conversationAgentRunner: previewMaterial.runner },
  );
  const previewFinished = await finishSession(organizationId, preview.id, {
    clock: clock.clock,
    judgeDispatcher: captureDispatcher,
  });
  assert(previewFinished.status === "finished", "the Preview Session finishes");
  assert(previewFinished.origin === "preview", "the Preview origin is persisted");
  assert(previewFinished.attempt === null, "a Preview Session never becomes an Attempt");
  assert((await getSessionProjectionSnapshot(organizationId, preview.id)).attempt === null, "no Attempt row exists for the Preview");
  equal(previewFinished.submission?.text, "Preview reply.", "the Preview composes the same Submission from its final reply");
  equal(
    (await getSessionReport(organizationId, preview.id)).conversation?.submission?.text,
    "Preview reply.",
    "the derived Preview evidence records the composed final reply",
  );

  console.log("Guardrail caps");
  // A Conversation has no Turn cap (ADR-0043): it accepts as many Turns as the
  // examinee needs while the Session token limit allows, and never emits the
  // single-Turn `turn_cap` verdict.
  const capEmployee = salesEmployees[1];
  const capRunner = fakeRunner((turnIndex) => `Cap reply ${turnIndex + 1}.`);
  const uncapped = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: capEmployee.id },
    { clock: clock.clock, conversationAgentRunner: capRunner.runner },
  );
  for (let index = 0; index < 25; index += 1) {
    clock.advance(1_000);
    await submitTurn(
      organizationId,
      uncapped.id,
      { examineeInput: `Turn ${index + 1}`, clientRequestId: `cap-${index}` },
      { clock: clock.clock, conversationAgentRunner: capRunner.runner },
    );
  }
  const uncappedState = await getSession(organizationId, uncapped.id, { clock: clock.clock });
  equal(uncappedState.turns.length, 25, "a Conversation accepts more Turns than the old default cap of 20");
  equal(uncappedState.status, "active", "the Session stays active after 25 Turns");
  equal(uncappedState.tokenUsage.status, "ok", "25 small Turns stay inside the Session token limit");
  assert(
    !(await getSessionEvents(organizationId, uncapped.id)).some(
      (event) => event.kind === "guardrail_verdict" && event.payload.rule === "turn_cap",
    ),
    "no Turn cap is enforced for a Conversation",
  );

  const tokenEmployee = salesEmployees[2];
  // Derive the synthetic per-turn usage from the Question's configured limit so
  // the test keeps crossing 80% and then exactly the limit when the harness is tuned.
  const sessionTokenLimit = material?.harness.limits.maxSessionTokens ?? 12_000;
  const tokenPerTurn = Math.ceil(sessionTokenLimit * 0.45);
  const tokenRunner = fakeRunner((turnIndex) => `Token reply ${turnIndex + 1}.`, {
    input: tokenPerTurn - 1_000,
    output: 1_000,
    total: tokenPerTurn,
  });
  const tokenSession = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: tokenEmployee.id },
    { clock: clock.clock, conversationAgentRunner: tokenRunner.runner },
  );
  for (let index = 0; index < 2; index += 1) {
    clock.advance(1_000);
    await submitTurn(
      organizationId,
      tokenSession.id,
      { examineeInput: `Token turn ${index + 1}`, clientRequestId: `token-${index}` },
      { clock: clock.clock, conversationAgentRunner: tokenRunner.runner },
    );
  }
  const tokenWarned = (await getSessionEvents(organizationId, tokenSession.id)).some(
    (event) =>
      event.kind === "guardrail_verdict" &&
      event.payload.rule === "session_token_cap" &&
      event.payload.outcome === "warn",
  );
  assert(tokenWarned, "crossing 80% of the Session token limit records a warning verdict");
  // A final Turn that fits exactly spends the limit; the next Turn is refused.
  const remainingTokens = sessionTokenLimit - tokenPerTurn * 2;
  const fillRunner = fakeRunner(() => "The final reply.", {
    input: Math.max(1, remainingTokens - 1_000),
    output: Math.min(1_000, remainingTokens),
    total: remainingTokens,
  });
  clock.advance(1_000);
  await submitTurn(
    organizationId,
    tokenSession.id,
    { examineeInput: "Token turn 3", clientRequestId: "token-2" },
    { clock: clock.clock, conversationAgentRunner: fillRunner.runner },
  );
  const atLimitState = await getSession(organizationId, tokenSession.id, { clock: clock.clock });
  equal(atLimitState.tokenUsage.used, sessionTokenLimit, "the final Turn spends the Session token limit exactly");
  equal(atLimitState.tokenUsage.status, "exhausted", "the Session reports the exhausted state");
  const exhaustedError = await expectEngineError(
    "GUARDRAIL_BLOCKED",
    () =>
      submitTurn(
        organizationId,
        tokenSession.id,
        { examineeInput: "One Turn too many", clientRequestId: "token-3" },
        { clock: clock.clock, conversationAgentRunner: tokenRunner.runner },
      ),
    "the exhausted Session token limit refuses the next Turn",
  );
  assert(exhaustedError?.details.rule === "session_token_cap", "the block verdict is the Session token limit");
  const exhaustedEvents = await getSessionEvents(organizationId, tokenSession.id);
  assert(
    exhaustedEvents.some(
      (event) =>
        event.kind === "guardrail_verdict" &&
        event.payload.rule === "session_token_cap" &&
        event.payload.outcome === "block" &&
        String(event.payload.reason).includes("Finish the Session and submit what you have"),
    ),
    "the refusal is recorded and tells the examinee to finish and submit what they have",
  );
  const exhaustedState = await getSession(organizationId, tokenSession.id, { clock: clock.clock });
  equal(exhaustedState.status, "active", "the limit leaves the Session resumable, not finished");
  equal(exhaustedState.refusedAttempts.length, 1, "the refused Turn is retained as evidence, not as a Turn");
  equal(exhaustedState.refusedAttempts[0]?.verdicts[0]?.rule, "session_token_cap", "the refused attempt names the limit");
  // Finishing is never blocked by the Session token limit: the examinee submits
  // the conversation they have.
  clock.advance(1_000);
  const finishedAtLimit = await finishSession(organizationId, tokenSession.id, { clock: clock.clock });
  equal(finishedAtLimit.status, "finished", "the examinee can finish and submit what they have at the limit");

  // A Turn whose own model spend would carry the Session past the limit is
  // refused after the call, but the spend it made is still recorded (ADR-0043).
  const overflowEmployee = await createExaminee(
    organizationId,
    adminIdentity.userId,
    salesFunctionId,
    "Overflow Employee",
    "overflow.spend@northstar-demo.com",
  );
  const overflowRunner = fakeRunner(() => "An expensive reply.", {
    input: 60_000,
    output: 10_000,
    total: 70_000,
  });
  const overflowSession = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: overflowEmployee.employeeId ?? -1 },
    { clock: clock.clock, conversationAgentRunner: overflowRunner.runner },
  );
  clock.advance(1_000);
  const overflowError = await expectEngineError(
    "GUARDRAIL_BLOCKED",
    () =>
      submitTurn(
        organizationId,
        overflowSession.id,
        { examineeInput: "Spend everything.", clientRequestId: "overflow-1" },
        { clock: clock.clock, conversationAgentRunner: overflowRunner.runner },
      ),
    "a Turn that would pass the Session limit is refused",
  );
  assert(overflowError?.details.rule === "session_token_cap", "the overflow refusal names the Session limit");
  const overflowState = await getSession(organizationId, overflowSession.id, { clock: clock.clock });
  equal(overflowState.turns.length, 0, "the overflow Turn never enters the transcript");
  equal(overflowState.refusedAttempts.length, 1, "the overflow Turn is retained as a refused attempt");
  const overflowUsage = (await listUsageRecords(organizationId)).filter(
    (row) => row.sessionId === overflowSession.id && row.activity === "agent",
  );
  equal(overflowUsage.length, 1, "the refused overflow Turn still records its model spend");
  equal(overflowUsage[0]?.tokensTotal, 70_000, "the recorded spend is the tokens the refused Turn used");

  const outputEmployee = salesEmployees[3];
  const outputRunner = fakeRunner(() => "x".repeat((material?.harness.limits.maxOutputChars ?? 6000) + 1));
  const outputSession = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: outputEmployee.id },
    { clock: clock.clock, conversationAgentRunner: outputRunner.runner },
  );
  clock.advance(1_000);
  const outputCapError = await expectEngineError(
    "GUARDRAIL_BLOCKED",
    () =>
      submitTurn(
        organizationId,
        outputSession.id,
        { examineeInput: "Give me everything.", clientRequestId: "output-1" },
        { clock: clock.clock, conversationAgentRunner: outputRunner.runner },
      ),
    "an oversized agent reply is blocked by the output cap",
  );
  assert(outputCapError?.details.rule === "output_cap", "the block verdict is the output cap");
  assert(
    (await getSessionEvents(organizationId, outputSession.id)).some(
      (event) =>
        event.kind === "guardrail_verdict" &&
        event.payload.rule === "output_cap" &&
        event.payload.outcome === "block",
    ),
    "the output-cap block is recorded as a guardrail verdict",
  );
  const outputState = await getSession(organizationId, outputSession.id, { clock: clock.clock });
  assert(outputState.turns.length === 0, "the blocked reply never enters the transcript");
  equal(outputState.refusedAttempts.length, 1, "the post-call output cap records one refused attempt");
  equal(outputState.refusedAttempts[0]?.input, "Give me everything.", "the post-call refusal keeps the input verbatim");
  equal(outputState.refusedAttempts[0]?.verdicts[0]?.rule, "output_cap", "the post-call refusal names the output cap");
  equal(outputState.attempt, null, "the refused post-call Turn consumes no Attempt");
  const outputUsage = (await listUsageRecords(organizationId)).filter(
    (row) => row.sessionId === outputSession.id && row.activity === "agent",
  );
  equal(outputUsage.length, 1, "the refused output-cap Turn still records the model spend it made");

  console.log("Stop interrupts the running Turn (#108)");
  const stopEmployee = await createExaminee(
    organizationId,
    adminIdentity.userId,
    salesFunctionId,
    "Stop Reply Employee",
    "stop.reply@northstar-demo.com",
  );
  let stopStarted!: () => void;
  const stopStartedPromise = new Promise<void>((resolve) => {
    stopStarted = resolve;
  });
  const stoppableRunner: ConversationAgentRunner = async (args) => {
    stopStarted();
    await new Promise<never>((_resolve, reject) => {
      if (args.signal?.aborted) reject(new Error("aborted"));
      args.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
    throw new Error("unreachable");
  };
  const stopClock = makeClock("2026-02-04T09:00:00.000Z");
  const stoppable = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: stopEmployee.employeeId ?? -1 },
    { clock: stopClock.clock, conversationAgentRunner: stoppableRunner },
  );
  const pendingTurn = submitTurn(
    organizationId,
    stoppable.id,
    { examineeInput: "Summarise everything in one reply.", clientRequestId: "stop-turn-1" },
    { clock: stopClock.clock, conversationAgentRunner: stoppableRunner },
  );
  await stopStartedPromise;
  stopClock.advance(2_000);
  assert(await interruptSessionTurn(organizationId, stoppable.id), "the running Turn is stopped");
  await expectEngineError(
    "TURN_INTERRUPTED",
    () => pendingTurn,
    "the interrupted Turn request settles as TURN_INTERRUPTED",
  );
  const stopEvents = await getSessionEvents(organizationId, stoppable.id);
  const interruptedEvent = stopEvents.find((event) => event.kind === "turn_interrupted");
  assert(interruptedEvent !== undefined, "the interruption is recorded as one turn_interrupted Event");
  equal(interruptedEvent?.payload.input, "Summarise everything in one reply.", "the interrupted attempt keeps the input verbatim");
  equal(interruptedEvent?.payload.reason, "examinee_stopped", "the interrupted attempt records the examinee stop");
  equal(interruptedEvent?.payload.elapsedMs, 2_000, "the interrupted attempt records how long it ran");
  equal(
    stopEvents.filter((event) => event.kind === "turn_interrupted").length,
    1,
    "an interruption is recorded exactly once",
  );
  const stoppedState = await getSession(organizationId, stoppable.id, { clock: stopClock.clock });
  equal(stoppedState.status, "active", "an interrupted Turn leaves the Session active");
  equal(stoppedState.turns.length, 0, "an interrupted Turn is not recorded as a Turn");
  equal(stoppedState.interruptedAttempts.length, 1, "the Session read model returns the interrupted attempt");
  equal(stoppedState.interruptedAttempts[0]?.input, "Summarise everything in one reply.", "the read model keeps the input verbatim");
  equal(stoppedState.attempt, null, "an interrupted Turn consumes no Attempt");
  await expectEngineError(
    "TURN_INTERRUPTED",
    () =>
      submitTurn(
        organizationId,
        stoppable.id,
        { examineeInput: "Summarise everything in one reply.", clientRequestId: "stop-turn-1" },
        { clock: stopClock.clock, conversationAgentRunner: fakeRunner(() => "Should not run.").runner },
      ),
    "a retried interrupted request settles as interrupted",
  );
  equal(
    (await getSessionEvents(organizationId, stoppable.id)).filter((event) => event.kind === "turn_interrupted").length,
    1,
    "a retried interrupted request records no duplicate interruption",
  );
  stopClock.advance(1_000);
  const recovered = await submitTurn(
    organizationId,
    stoppable.id,
    { examineeInput: "Try again, briefly.", clientRequestId: "stop-turn-2" },
    { clock: stopClock.clock, conversationAgentRunner: fakeRunner(() => "Recovered reply.").runner },
  );
  equal(recovered.turns.length, 1, "the Session is resumable and the next Turn can be sent");
  assert(!(await interruptSessionTurn(organizationId, stoppable.id)), "a Stop with no running Turn is a no-op");
  const finishedAfterStop = await finishSession(organizationId, stoppable.id, {
    clock: stopClock.clock,
    judgeDispatcher: captureDispatcher,
  });
  equal(finishedAfterStop.status, "finished", "an interrupted attempt does not block finishing and submitting");

  console.log("Expiry semantics (#143)");
  const expiryEmployee = salesEmployees[4];
  const expiryClock = makeClock("2026-02-03T09:00:00.000Z");
  const expiryRunner = fakeRunner(() => "Expiry reply.");
  const expired = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: expiryEmployee.id },
    { clock: expiryClock.clock, conversationAgentRunner: expiryRunner.runner },
  );
  await submitTurn(
    organizationId,
    expired.id,
    { examineeInput: "Start the brief.", clientRequestId: "expiry-1" },
    { clock: expiryClock.clock, conversationAgentRunner: expiryRunner.runner },
  );
  expiryClock.advance(question.timeLimitSeconds * 1000 + 1);
  const expiredState = await getSession(organizationId, expired.id, {
    clock: expiryClock.clock,
    judgeDispatcher: captureDispatcher,
  });
  assert(expiredState.status === "expired", "a Conversation past its time limit expires");
  assert(
    expiredState.attempt?.status === "scoring",
    "an expired Conversation with at least one Turn creates a judged Attempt with the composed Submission",
  );
  equal(expiredState.submission?.text, "Expiry reply.", "the expired Session stores the composed Submission");
  equal(
    (await getSessionReport(organizationId, expired.id, { clock: expiryClock.clock })).conversation?.submission?.text,
    "Expiry reply.",
    "the expired Attempt's frozen evidence records the composed Submission",
  );
  assert(
    !(await getSessionEvents(organizationId, expired.id)).some(
      (event) => event.payload.reason === "time_limit_no_submission",
    ),
    "the retired time_limit_no_submission abandon reason is never written",
  );

  const abandonedEmployee = salesEmployees[5];
  const abandoned = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: abandonedEmployee.id },
    { clock: expiryClock.clock, conversationAgentRunner: expiryRunner.runner },
  );
  expiryClock.advance(question.timeLimitSeconds * 1000 + 1);
  const abandonedState = await getSession(organizationId, abandoned.id, { clock: expiryClock.clock });
  assert(abandonedState.status === "abandoned", "an expired Conversation with zero Turns stays Abandoned");
  assert(abandonedState.attempt === null, "a zero-Turn expiry creates no Attempt");
  assert(abandonedState.submission === null, "a zero-Turn expiry stores no Submission");
  const abandonedEvents = await getSessionEvents(organizationId, abandoned.id);
  equal(
    abandonedEvents.filter((event) => event.kind === "session_expired").map((event) => event.payload.reason),
    ["time_limit"],
    "the zero-Turn expiry records the time_limit reason",
  );

  console.log("HTTP session API and SSE");
  installConversationProviderFixture({
    material: material!,
    questionStatement: question.statement,
    turns: [
      { examineeInput: "HTTP turn one.", agentOutput: "HTTP reply 1." },
      { examineeInput: "HTTP edited turn.", agentOutput: "HTTP edited reply." },
    ],
  });
  const httpEmployee = await createExaminee(
    organizationId,
    adminIdentity.userId,
    salesFunctionId,
    "Conversation HTTP Examinee",
    "conversation-http@northstar-demo.com",
  );
  const httpCookie = (await createSessionCookie(httpEmployee)).header;
  const clockHttp = makeClock("2026-02-04T09:00:00.000Z");
  const httpRunner = fakeRunner((turnIndex) => `HTTP reply ${turnIndex + 1}.`);

  const startResponse = await startSessionRoute(
    jsonRequest(httpCookie, "/api/sessions", { questionKey: question.key }),
  );
  const startBody = await body<{ ok: boolean; session: { id: number } }>(startResponse);
  assert(startResponse.status === 201 && startBody.ok, "HTTP: an employee starts a Conversation Session");
  const httpSessionId = startBody.session.id;

  const unauthEvents = await eventsRoute(getRequest(null, `/api/sessions/${httpSessionId}/events`), {
    params: Promise.resolve({ id: String(httpSessionId) }),
  });
  assert(unauthEvents.status === 401, "HTTP: the SSE endpoint rejects an unauthenticated request");

  const turnResponse = await submitTurnRoute(
    jsonRequest(httpCookie, `/api/sessions/${httpSessionId}/turns`, {
      examineeInput: "HTTP turn one.",
      clientRequestId: "http-turn-1",
    }),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  const turnBody = await body<{ ok: boolean; session: { turns: { id: number }[]; lastEventSeq: number } }>(turnResponse);
  if (!(turnResponse.status === 200 && turnBody.ok)) {
    console.error(`    HTTP turn failed: ${turnResponse.status} ${JSON.stringify(turnBody)}`);
  }
  assert(turnResponse.status === 200 && turnBody.ok, "HTTP: a Turn submits through the session API");
  assert(turnBody.session.turns.length === 1, "HTTP: the Turn is recorded");

  const retryResponse = await submitTurnRoute(
    jsonRequest(httpCookie, `/api/sessions/${httpSessionId}/turns`, {
      examineeInput: "HTTP turn one.",
      clientRequestId: "http-turn-1",
    }),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  const retryBody = await body<{ session: { turns: unknown[]; lastEventSeq: number } }>(retryResponse);
  assert(
    retryBody.session.turns.length === 1 && retryBody.session.lastEventSeq === turnBody.session.lastEventSeq,
    "HTTP: a retried Turn is idempotent per client request id",
  );

  const firstAbort = new AbortController();
  const firstStream = await eventsRoute(
    getRequest(httpCookie, `/api/sessions/${httpSessionId}/events?after=0`, firstAbort.signal),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  assert(firstStream.headers.get("content-type")?.startsWith("text/event-stream") === true, "HTTP: the events route returns SSE");
  const firstRead = await collectSse(firstStream, (frames) => frames.some((frame) => frame.event === "usage"), firstAbort);
  assert(firstRead.frames.length > 0, "HTTP: the SSE stream delivers Events");
  const ids = firstRead.frames.map((frame) => frame.id ?? -1);
  assert(
    ids.every((id, index) => index === 0 || id > ids[index - 1]),
    "HTTP: SSE frame ids are the strictly increasing Event sequence numbers",
  );
  equal(firstRead.frames[0].event, "session_started", "HTTP: the first SSE frame is session_started");
  assert(
    firstRead.frames.some((frame) => frame.event === "user_prompt") &&
      firstRead.frames.some((frame) => frame.event === "model_response") &&
      firstRead.frames.some((frame) => frame.event === "usage"),
    "HTTP: SSE frames use the Event kind as the frame type",
  );
  const lastSeen = ids[ids.length - 1];

  const branchResponse = await submitTurnRoute(
    jsonRequest(httpCookie, `/api/sessions/${httpSessionId}/turns`, {
      editTurnId: turnBody.session.turns[0]?.id ?? 0,
      examineeInput: "HTTP edited turn.",
      clientRequestId: "http-edit-1",
    }),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  const branchBody = await body<{
    ok: boolean;
    session: { turns: { id: number; parentTurnId: number | null }[]; activePathTurnIds: number[] };
  }>(branchResponse);
  assert(branchResponse.status === 200 && branchBody.ok, "HTTP: editing an earlier Turn appends a branch");
  assert(branchBody.session.turns.length === 2, "HTTP: the displaced Turn is retained");
  const httpEditedTurn = branchBody.session.turns.find((turn) => turn.id === branchBody.session.activePathTurnIds[0]);
  assert(httpEditedTurn?.parentTurnId === null, "HTTP: the edited Turn is a sibling root");
  assert(branchBody.session.activePathTurnIds.length === 1, "HTTP: the active path moves to the edited Turn");
  const regenerateResponse = await submitTurnRoute(
    jsonRequest(httpCookie, `/api/sessions/${httpSessionId}/turns`, {
      regenerateTurnId: httpEditedTurn?.id ?? 0,
      clientRequestId: "http-regen-1",
    }),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  const regenerateBody = await body<{ ok: boolean; session: { turns: unknown[]; activePathTurnIds: number[] } }>(
    regenerateResponse,
  );
  assert(regenerateResponse.status === 200 && regenerateBody.ok, "HTTP: regenerating a Turn appends a retained sibling");
  assert(regenerateBody.session.turns.length === 3, "HTTP: both branches are retained in the transcript");

  // The Submission write route is gone (#143): the finish composes the Submission,
  // so the resumed-stream checks below use the branch Events instead.
  const httpEventsBeforeFinish = await getSessionEvents(organizationId, httpSessionId);
  assert(
    !httpEventsBeforeFinish.some((event) => event.kind === "submission_updated"),
    "HTTP: no submission_updated Event is written for a new Session",
  );
  const resumeAbort = new AbortController();
  const resumeStream = await eventsRoute(
    getRequest(httpCookie, `/api/sessions/${httpSessionId}/events?after=${lastSeen}`, resumeAbort.signal),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  const resumed = await collectSse(
    resumeStream,
    (frames) => frames.some((frame) => frame.event === "branch_created"),
    resumeAbort,
  );
  assert(resumed.frames.length > 0, "HTTP: a resumed SSE stream delivers new Events");
  equal(resumed.frames[0].id, lastSeen + 1, "HTTP: reconnect after a sequence number resumes exactly where it left off");
  assert(
    resumed.frames.every((frame) => (frame.id ?? 0) > lastSeen),
    "HTTP: the resumed stream never repeats already-seen Events",
  );
  const headerStream = await eventsRoute(
    getRequest(httpCookie, `/api/sessions/${httpSessionId}/events`, undefined, { "last-event-id": String(lastSeen) }),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  const headerRead = await collectSse(headerStream, (frames) => frames.some((frame) => frame.event === "branch_created"));
  equal(headerRead.frames[0].id, lastSeen + 1, "HTTP: Last-Event-ID resumes after the header's sequence number");

  // ADR-0020 addendum: the header wins over a stale query parameter, so a
  // browser's own reconnect can never be dragged back to an old sequence.
  const precedenceAbort = new AbortController();
  const precedenceStream = await eventsRoute(
    getRequest(httpCookie, `/api/sessions/${httpSessionId}/events?after=0`, precedenceAbort.signal, {
      "last-event-id": String(lastSeen),
    }),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  const precedenceRead = await collectSse(
    precedenceStream,
    (frames) => frames.some((frame) => frame.event === "branch_created"),
    precedenceAbort,
  );
  equal(
    precedenceRead.frames[0].id,
    lastSeen + 1,
    "HTTP: Last-Event-ID takes precedence over a stale after query parameter",
  );

  const finishResponse = await finishSessionRoute(
    jsonRequest(httpCookie, `/api/sessions/${httpSessionId}/finish`, {}),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  const finishBody = await body<{ ok: boolean; session: { status: string; attempt: { status: string } | null } }>(
    finishResponse,
  );
  assert(finishResponse.status === 200 && finishBody.ok, "HTTP: the finish route closes the Conversation without a typed Submission");
  assert(finishBody.session.attempt?.status === "scoring", "HTTP: the finished instrumented Attempt is scoring");
  const httpFinishedState = await getSession(organizationId, httpSessionId);
  equal(httpFinishedState.submission?.text, "HTTP edited reply.", "HTTP: the finish composes the final Active-Path reply");
  equal(httpFinishedState.submission?.artifactIds, [], "HTTP: the composed Submission attaches no Artifacts here");

  const terminalAbort = new AbortController();
  const terminalStream = await eventsRoute(
    getRequest(httpCookie, `/api/sessions/${httpSessionId}/events?after=0`, terminalAbort.signal),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  // Read to the end rather than stopping at the terminal frame: a terminal
  // Session must close the stream so a client knows no more Events are coming.
  const terminalRead = await collectSse(terminalStream, () => false, terminalAbort);
  assert(terminalRead.frames.some((frame) => frame.event === "session_finished"), "HTTP: the terminal Event is streamed");
  assert(terminalRead.closed, "HTTP: the SSE stream closes once the Session is terminal");
  const terminalSentinel = terminalRead.frames.at(-1);
  assert(
    terminalSentinel?.event === "stream_end" && terminalSentinel.data?.reason === "terminal",
    "HTTP: a terminal stream ends with a stream_end sentinel carrying the terminal reason",
  );
  // The planned 55-second rotation uses the same sentinel shape (ADR-0020): a
  // live chat resumes silently instead of reporting a dropped connection.
  const rotationSentinel = new TextDecoder().decode(streamEndFrame("rotation", 42));
  assert(
    rotationSentinel.includes("event: stream_end") &&
      rotationSentinel.includes('"reason":"rotation"') &&
      rotationSentinel.includes('"lastSeq":42'),
    "the rotation sentinel names the planned close and the last sequence number",
  );

  console.log("Conversation Ready gate and admin preview allowance");
  const gateQuestion = await getQuestionByKey(organizationId, question.key);
  if (!gateQuestion) throw new Error("The seeded Conversation Question disappeared.");
  await updateQuestion(organizationId, question.key, {
    statement: `${gateQuestion.statement}\n\n(Updated configuration probe.)`,
  });
  const changedQuestion = await getQuestionByKey(organizationId, question.key);
  const changedReadiness = checkReadiness(
    changedQuestion as NonNullable<Awaited<ReturnType<typeof getQuestionByKey>>>,
    await getLatestValidation(organizationId, question.id),
  );
  assert(changedReadiness.status === "not_ready", "a configuration change drops the Conversation out of Ready");
  assert(
    /configuration (version )?changed|configured material changed/i.test(changedReadiness.reason),
    "the Not Ready reason names the configuration change",
  );
  const readyEmployee = await createExaminee(
    organizationId,
    adminIdentity.userId,
    salesFunctionId,
    "Ready Gate Employee",
    "ready.gate@northstar-demo.com",
  );
  await expectEngineError(
    "NOT_READY",
    () =>
      startSession(
        organizationId,
        { questionKey: question.key, origin: "examinee", employeeId: readyEmployee.employeeId ?? -1 },
        { clock: clock.clock, conversationAgentRunner: runner },
      ),
    "an employee cannot take a not-ready Conversation",
  );
  const previewOfNotReady = await startSession(
    organizationId,
    { questionKey: question.key, origin: "preview" },
    { clock: clock.clock, conversationAgentRunner: runner },
  );
  assert(previewOfNotReady.status === "active" && previewOfNotReady.origin === "preview", "an admin can still preview a not-ready Conversation");
  await updateQuestion(organizationId, question.key, { statement: gateQuestion.statement });
  await refreshConversationValidation();
  const restoredReadiness = checkReadiness(
    (await getQuestionByKey(organizationId, question.key)) as NonNullable<Awaited<ReturnType<typeof getQuestionByKey>>>,
    await getLatestValidation(organizationId, question.id),
  );
  assert(restoredReadiness.status === "ready", "a passing replay restores Ready");
  const employeeAfterReady = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: readyEmployee.employeeId ?? -1 },
    { clock: clock.clock, conversationAgentRunner: runner },
  );
  assert(employeeAfterReady.status === "active", "an employee can take the Conversation once Ready");

  console.log("HTTP authorization");
  const otherFunction = salesEmployees[6];
  assert(otherFunction.functionId === salesFunctionId, "the sales employees share a Function");
  const crossRead = await eventsRoute(getRequest(adminCookie, `/api/sessions/${httpSessionId}/events`), {
    params: Promise.resolve({ id: String(httpSessionId) }),
  });
  assert(crossRead.status === 200, "HTTP: an admin may read the Organization's Conversation events");

  const finishedHttpState = await getSession(organizationId, httpSessionId);
  assert(finishedHttpState.lastEventSeq > 0, "the Session read exposes the last Event sequence");
  equal(
    (await getSessionEventsAfter(organizationId, httpSessionId, finishedHttpState.lastEventSeq)).length,
    0,
    "events after the last sequence number are empty",
  );
  assert((await getSessionEvents(organizationId, started.id)).length > 0, "the completed Conversation keeps its Event log");

  const foreignFunctionId = await createFunction(organizationId, "tenant-isolation");
  const foreignEmployee = await createExaminee(
    organizationId,
    adminIdentity.userId,
    foreignFunctionId,
    "Foreign Function Examinee",
    "conversation-foreign@northstar-demo.com",
  );
  const foreignCookie = (await createSessionCookie(foreignEmployee)).header;
  const foreignTurn = await submitTurnRoute(
    jsonRequest(foreignCookie, `/api/sessions/${httpSessionId}/turns`, { examineeInput: "Not mine." }),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  assert(foreignTurn.status === 403, "HTTP: a colleague cannot act on another employee's Conversation");

  // Cancelled SSE readers stop their server-side poll loop within one poll
  // interval; let them finish before the pool closes so no late query recreates it.
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  // The HTTP finish route uses the producer-side queue client for the same-
  // transaction enqueue; drain it so the process can exit.
  await closeQueueClient();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

async function createFunction(organizationId: number, slug: string): Promise<number> {
  const [row] = await getDb()
    .insert(functions)
    .values({ organizationId, slug, name: slug, sortOrder: 9 })
    .returning({ id: functions.id });
  return row.id;
}

main()
  .catch((error) => {
    console.error(`\n✗ ${error instanceof Error ? error.stack ?? error.message : error}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
