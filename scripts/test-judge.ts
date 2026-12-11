/**
 * Judge worker and queue contract test (offline).
 *
 * Part A exercises the **real Python worker** over protocol version 2 against a
 * local OpenAI-compatible stub: request/response shape, one judged entry per
 * agent output, per-run judge tokens and duration, field coverage and reportable
 * failures. No public network, no provider key.
 *
 * Part B runs the judge queue against real Postgres and proves the operational
 * contract: enqueue -> consume, idempotent singleton keys, retry with backoff,
 * dead-letter visibility with the payload intact, replay from recorded evidence,
 * and that the configured hard timeout exists. No live model call is involved.
 *
 * Run with: npm run test:judge
 */

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../src/lib/db/schema";
import { PgBoss } from "pg-boss";
import { closeDb, getPool } from "../src/lib/db/client";
import { runJudgeWorker, JudgeWorkerError } from "../src/lib/judge/worker";
import type { JudgeWorkerRequest, JudgeWorkerResponse } from "../src/lib/judge/protocol";
import { createQueueClient } from "../src/lib/queue";
import {
  JUDGE_DEAD_LETTER_QUEUE,
  JUDGE_JOB,
  ensureJudgeQueue,
  findJudgeJob,
  registerJudgeHandler,
  replayJudgeJob,
  sendJudgeJob,
  sendJudgeJobInTransaction,
  syncJudgeQueueSettings,
  type JudgeJobData,
  type JudgeRunner,
} from "../src/lib/queue/judge";
import { createLogger } from "../src/lib/logging";
import { loadDeveloperMaterial } from "../src/lib/developer-material";
import { runOpenEndedTurn } from "../src/lib/open-ended-runner";
import { renderHarnessSystemPrompt, runHarnessAgent } from "../src/lib/harness";
import type { Provider, ProviderEvent, ProviderRequest } from "../src/lib/provider";
import type { QuestionRecord, RubricField } from "../src/lib/types";
import { resolveTestDatabaseUrl } from "./test-helpers";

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor<T>(check: () => Promise<T | null>, timeoutMs: number, intervalMs = 200): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value !== null) return value;
    await sleep(intervalMs);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Part A: protocol v2 against the real Python worker
// ---------------------------------------------------------------------------

interface StubServer {
  baseUrl: string;
  requests: Array<{ authorization: string | undefined; body: Record<string, unknown> }>;
  setContent(content: string | null): void;
  /** Scripts the next replies; `null` serves the default valid judgement. */
  setQueue(contents: Array<string | null>): void;
  close(): Promise<void>;
}

function startStubServer(): Promise<StubServer> {
  const requests: StubServer["requests"] = [];
  let overrideContent: string | null = null;
  let queue: Array<string | null> = [];

  const server = http.createServer((request, response) => {
    let raw = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string | Buffer) => {
      raw += typeof chunk === "string" ? chunk : chunk.toString("utf8");
    });
    request.on("end", () => {
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        // empty body is fine; the test asserts where it matters
      }
      requests.push({ authorization: request.headers.authorization, body });
      const queued = queue.length > 0 ? queue.shift() : undefined;
      const content = queued === undefined ? (overrideContent ?? stubJudgeContent(body)) : (queued ?? stubJudgeContent(body));
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          model: "stub-model",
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
        requests,
        setContent(content: string | null) {
          overrideContent = content;
        },
        setQueue(contents: Array<string | null>) {
          queue = [...contents];
        },
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

/** Build a valid judge JSON response for the rubric fields in the request. */
function stubJudgeContent(body: Record<string, unknown>): string {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const user = messages
    .map((message) => (typeof message === "object" && message !== null ? String((message as { content?: unknown }).content ?? "") : ""))
    .join("\n");
  const marker = user.includes("PROMPT ELEMENTS") ? "PROMPT ELEMENTS (JSON array):" : "RUBRIC FIELDS (JSON array):";
  const start = user.indexOf(marker);
  const end = user.indexOf("\n\n", start + marker.length);
  const rawFields = start >= 0 ? user.slice(start + marker.length, end < 0 ? undefined : end) : "[]";
  let fields: Array<{ key?: string; kind?: string; target?: number }> = [];
  try {
    fields = JSON.parse(rawFields) as typeof fields;
  } catch {
    fields = [];
  }
  const judged: Record<string, { value: number | boolean; evidence: string }> = {};
  for (const field of fields) {
    if (typeof field.key !== "string") continue;
    judged[field.key] = {
      value: field.kind === "boolean" ? true : Number(field.target ?? 1),
      evidence: "stub evidence",
    };
  }
  return JSON.stringify({ fields: judged });
}

function judgeRequest(baseUrl: string, overrides: Partial<JudgeWorkerRequest> = {}): JudgeWorkerRequest {
  return {
    protocolVersion: 2,
    questionKey: "sales-northwind-risk-register",
    prompt: "You are a customer-success risk analyst. Identify every risk with evidence.",
    testCase: { id: "northwind", label: "Northwind notes", input: "CRM account notes for Northwind." },
    agentOutputs: [
      {
        run: 0,
        agentOutput: 'RISK: Renewal at risk | SEVERITY: High | EVIDENCE: "contract is not registered"',
        tokens: { input: 100, output: 50, total: 150 },
        agentDurationMs: 1200,
        model: "deepseek-flash",
      },
      {
        run: 1,
        agentOutput: 'RISK: Renewal at risk | SEVERITY: High | EVIDENCE: "contract is not registered"',
        tokens: { input: 100, output: 50, total: 150 },
        agentDurationMs: 1300,
        model: "deepseek-flash",
      },
    ],
    outputFields: [
      {
        key: "risks_identified",
        label: "Risks identified",
        description: "Distinct risks named.",
        kind: "count_at_least",
        target: 10,
        weight: 1,
      },
    ],
    promptFields: [
      {
        key: "prompt_context",
        label: "Context",
        description: "Names the context.",
        kind: "boolean",
        target: 1,
        weight: 1,
      },
    ],
    llm: {
      baseUrl,
      apiKey: "stub-key",
      model: "stub-model",
      reasoningEffort: "low",
      cacheEnabled: false,
      cacheDir: path.join(os.tmpdir(), "pfe-judge-contract-cache"),
      maxCalls: 4,
      timeoutMs: 15000,
    },
    ...overrides,
  };
}

async function partA(): Promise<void> {
  console.log("protocol v2 against the real Python worker (local OpenAI-compatible stub)");
  const stub = await startStubServer();
  try {
    const run = await runJudgeWorker(judgeRequest(stub.baseUrl));
    const response = run.response;
    assert(response.protocolVersion === 2, "the worker answers protocol version 2");
    assert(response.ok === true, "the worker reports ok");
    assert((response.judged ?? []).length === 2, "one judged entry is returned per agent output");
    const first = response.judged?.[0];
    assert(first?.run === 0 && response.judged?.[1]?.run === 1, "judged entries carry the run indices");
    assert(
      first?.outputValues?.risks_identified?.value === 10,
      "output field values are normalised from the judge response",
    );
    assert(typeof first?.outputValues?.risks_identified?.evidence === "string", "output evidence is returned");
    assert(first?.promptValues?.prompt_context?.value === true, "prompt fields are judged as booleans");
    assert((first?.judgeTokens?.total ?? 0) > 0, "per-run judge token usage is returned");
    assert((first?.judgeDurationMs ?? 0) > 0, "per-run judge duration is returned");
    assert(run.warnings.length === 0, "a complete judgement produces no warnings");
    assert(stub.requests.length >= 4, "the worker made one output and one prompt judge call per run");
    assert(
      stub.requests.every((request) => request.authorization === "Bearer stub-key"),
      "the worker authenticates with the provider config from the request",
    );
    assert(run.wallMs > 0, "the client reports wall time");

    // ADR-0053 adds the transient retry to v2 as well; the allowance bump stays
    // at the parity-frozen +2,500 tokens.
    stub.setQueue([""]);
    const beforeRetry = stub.requests.length;
    const retryBase = judgeRequest(stub.baseUrl);
    const v2Retried = await runJudgeWorker({
      ...retryBase,
      llm: { ...retryBase.llm, maxCalls: 12 },
    });
    assert(v2Retried.response.ok === true, "an empty v2 reply is retried and judged");
    assert(
      stub.requests.length - beforeRetry === 5,
      "the empty v2 output call is retried; the remaining calls are unchanged",
    );
    assert(
      Number(stub.requests[beforeRetry + 1]?.body.max_tokens) === 7_500,
      "the v2 retry keeps the original +2,500-token allowance",
    );

    const generic = await runJudgeWorker(judgeRequest(stub.baseUrl, { questionKey: "missing-question" }));
    assert(generic.response.ok === true, "no custom Judging Pipeline falls back to the shared generic engine");
    assert(
      (generic.response.judged ?? []).length === 2,
      "the generic engine returns one judged entry per recorded agent output",
    );
    assert(
      generic.response.judged?.[0]?.outputValues?.risks_identified?.value === 10,
      "the generic engine judges the configured Rubric Fields without a per-Question pipeline",
    );

    const legacyProtocol = await runJudgeWorker(
      judgeRequest(stub.baseUrl, { protocolVersion: 1 as unknown as 2 }),
    ).then(
      () => null,
      (error: unknown) => error,
    );
    assert(legacyProtocol instanceof JudgeWorkerError, "protocol version 1 is rejected");
    assert((legacyProtocol as JudgeWorkerError).code === "reported", "the protocol mismatch is a reportable failure");

    stub.setContent("this is not JSON");
    const malformed = await runJudgeWorker(judgeRequest(stub.baseUrl, { agentOutputs: [judgeRequest(stub.baseUrl).agentOutputs[0]] })).then(
      () => null,
      (error: unknown) => error,
    );
    assert(malformed instanceof JudgeWorkerError, "unusable judge JSON becomes a reportable worker error");
    assert((malformed as JudgeWorkerError).code === "reported", "the malformed judgement is classified as reported");

    const slowScript = path.join(os.tmpdir(), `pfe-slow-judge-${process.pid}.py`);
    fs.writeFileSync(slowScript, "import time\ntime.sleep(10)\n", "utf8");
    try {
      const timedOut = await runJudgeWorker(judgeRequest(stub.baseUrl), {
        script: slowScript,
        timeoutMs: 500,
      }).then(
        () => null,
        (error: unknown) => error,
      );
      assert(timedOut instanceof JudgeWorkerError, "a worker that exceeds the timeout is killed");
      assert((timedOut as JudgeWorkerError).code === "timeout", "the failure is classified as a timeout");
    } finally {
      fs.rmSync(slowScript, { force: true });
    }
    stub.setContent(
      JSON.stringify({
        fields: {
          risks_identified: { value: 10, evidence: "stub" },
          prompt_context: { value: true, evidence: "stub" },
        },
      }),
    );
    const partial = await runJudgeWorker(
      judgeRequest(stub.baseUrl, {
        outputFields: [
          ...judgeRequest(stub.baseUrl).outputFields,
          {
            key: "unsupported_claims",
            label: "Unsupported claims",
            description: "Claims without support.",
            kind: "count_at_most",
            target: 0,
            weight: 1,
          },
        ],
      }),
    );
    const gapWarnings = partial.warnings.filter((warning) => warning.includes("unsupported_claims"));
    assert(gapWarnings.length === 2, "a missing requested field is warned about once per judged run");
    assert(
      gapWarnings.filter((warning) => warning.includes("run 0")).length === 1,
      "each run's missing-field warning is reported exactly once (no duplicate from the client)",
    );

    console.log("bridging path: TS agent execution + Python judging + Repeat Count aggregation");
    stub.setContent(null);
    const { material } = loadDeveloperMaterial("sales-northwind-risk-register");
    assert(material !== null, "developer material loads from questions/<key>/");
    if (material) {
      const fields: RubricField[] = [
        {
          key: "risks_identified",
          label: "Risks identified",
          description: "Distinct risks.",
          kind: "count_at_least",
          target: 10,
          weight: 1,
          dimension: "output",
          sortOrder: 0,
        },
        {
          key: "prompt_context",
          label: "Context",
          description: "Names the context.",
          kind: "boolean",
          target: 1,
          weight: 1,
          dimension: "prompt",
          sortOrder: 1,
        },
      ];
      const question = { key: "sales-northwind-risk-register", nRuns: 2 } as unknown as QuestionRecord;
      const run = await runOpenEndedTurn({
        question,
        material,
        prompt: "You are a customer-success risk analyst. Identify every risk with evidence.",
        testCase: material.manifest.testCases[0],
        outputFields: [fields[0]],
        promptFields: [fields[1]],
        provider: scriptedProvider(["Run zero output", "Run one output"]),
        judgeLlm: {
          baseUrl: stub.baseUrl,
          apiKey: "stub-key",
          model: "stub-model",
          reasoningEffort: "low",
          cacheEnabled: false,
          cacheDir: path.join(os.tmpdir(), "pfe-judge-bridge-cache"),
          maxCalls: 8,
          timeoutMs: 15000,
        },
      });
      assert(run.response.protocolVersion === 2, "the bridging path emits a protocol v2 result");
      assert(run.response.outputValues?.risks_identified?.value === 10, "the judged output values survive aggregation");
      assert(run.response.promptValues?.prompt_context?.value === true, "the judged prompt values survive aggregation");
      assert(run.response.tokens?.total === 30, "Repeat Count sums the agent tokens across runs");
      assert((run.response.judgeDurationMs ?? 0) > 0, "the bridging result records judge duration");
      assert(run.response.agentOutput === "Run zero output" || run.response.agentOutput === "Run one output", "the aggregated output comes from a judged run");

      console.log("harness system-prompt template");
      assert(
        renderHarnessSystemPrompt("You are {{role}} for {{company}}.", { role: "a risk analyst" }) ===
          "You are a risk analyst for {{company}}.",
        "harness templates substitute known placeholders and leave unknown ones intact",
      );
      const captured: ProviderRequest[] = [];
      const templated = await runHarnessAgent({
        harness: { ...material.harness, systemPrompt: "You are {{questionContext}}." },
        examineePrompt: "this must not become the system prompt",
        testCaseInput: "notes",
        templateVariables: { questionContext: "a customer-success risk analyst" },
        provider: capturingProvider(captured, "agent output"),
      });
      assert(
        captured[0]?.systemPrompt === "You are a customer-success risk analyst.",
        "a non-null Harness Profile system prompt is rendered and used for the agent",
      );
      assert(templated.agentOutput === "agent output", "the templated harness run returns the agent output");
    }
  } finally {
    await stub.close();
  }
}

function capturingProvider(sink: ProviderRequest[], output: string): Provider {
  return {
    async *stream(request: ProviderRequest): AsyncIterable<ProviderEvent> {
      sink.push(request);
      yield { type: "token", text: output };
      yield {
        type: "done",
        output,
        usage: { input: 1, output: 1, total: 2 },
        model: "stub-model",
        steps: 1,
        finishReason: "stop",
      };
    },
  };
}

function scriptedProvider(outputs: string[]): Provider {
  let call = 0;
  return {
    async *stream(): AsyncIterable<ProviderEvent> {
      const output = outputs[Math.min(call, outputs.length - 1)] ?? "";
      call += 1;
      yield { type: "token", text: output };
      yield {
        type: "done",
        output,
        usage: { input: 10, output: 5, total: 15 },
        model: "stub-model",
        steps: 1,
        finishReason: "stop",
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Part B: queue, retries, dead letter and replay against Postgres
// ---------------------------------------------------------------------------

function fakeResponse(request: JudgeWorkerRequest): JudgeWorkerResponse {
  return {
    protocolVersion: 2,
    ok: true,
    judged: request.agentOutputs.map((output) => ({
      run: output.run,
      outputValues: { risks_identified: { value: 10, evidence: "stub" } },
      promptValues: { prompt_context: { value: true, evidence: "stub" } },
      judgeTokens: { input: 1, output: 1, total: 2 },
      judgeDurationMs: 1,
    })),
    warnings: [],
  };
}

function jobData(source: string, mode: string, sessionId = 1, turnId = 1, baseUrl = "http://127.0.0.1:1"): JudgeJobData {
  const data: JudgeJobData = {
    request: judgeRequest(baseUrl),
    metadata: {
      questionKey: "sales-northwind-risk-register",
      sessionId,
      turnId,
      run: 0,
      source,
    },
  };
  // The scripted runner reads the Test Case id to decide its behaviour.
  (data.request as JudgeWorkerRequest).testCase = { id: mode, label: "Scripted", input: "scripted material" };
  return data;
}

async function partB(): Promise<void> {
  console.log("\njudge queue, retries, dead letter and replay (Postgres)");
  const { databaseUrl, databaseName } = resolveTestDatabaseUrl();
  // Use the resolved test database for the queue client too: a local
  // `.env.local` DATABASE_URL of `pfe_dev` would otherwise share the running
  // worker's pgboss schema and race it for the test's jobs.
  process.env.DATABASE_URL = databaseUrl;
  console.log(`Queue test against database "${databaseName}"`);
  await getPool().query("DROP SCHEMA IF EXISTS pgboss CASCADE");

  const logger = createLogger({ component: "judge-queue-test" }, { level: "warn", write: () => undefined });
  const stub = await startStubServer();
  const boss = createQueueClient({ applicationName: "pfe-judge-queue-test" });
  boss.on("error", (error: unknown) => {
    console.error("pg-boss error", error);
    failed += 1;
  });
  await boss.start();
  await ensureJudgeQueue(boss, { retryLimit: 2, retryDelaySeconds: 1, expireInSeconds: 60 });

  const flakyAttempts = new Map<string, number>();
  const runner: JudgeRunner = async (request) => {
    const mode = (request as JudgeWorkerRequest).testCase.id;
    if (mode === "poison") throw new Error("poison judging job");
    if (mode === "retry") {
      const attempt = (flakyAttempts.get(mode) ?? 0) + 1;
      flakyAttempts.set(mode, attempt);
      if (attempt < 2) throw new Error("judge model temporarily unavailable");
    }
    return { response: fakeResponse(request as JudgeWorkerRequest), warnings: [], wallMs: 1, stderr: "" };
  };

  try {
    const queue = await boss.getQueue(JUDGE_JOB);
    assert(queue?.retryLimit === 2, "the judge queue retries failed jobs");
    assert(queue?.retryBackoff === true, "retries use exponential backoff");
    assert(queue?.deadLetter === JUDGE_DEAD_LETTER_QUEUE, "the judge queue has a dead letter queue");
    assert(queue?.expireInSeconds === 60, "the judge queue has a hard timeout");

    console.log("idempotent enqueue per Session/Turn");
    const first = await sendJudgeJob(boss, jobData("idempotency", "success", 7, 1));
    const duplicate = await sendJudgeJob(boss, jobData("idempotency", "success", 7, 1));
    assert(typeof first === "string", "the first enqueue returns a job id");
    assert(duplicate === null, "an identical queued Session/Turn job is deduplicated");
    if (first) await boss.cancel(JUDGE_JOB, first);

    console.log("consume and complete with the real Python worker");
    await registerJudgeHandler(boss, logger);
    // The payload is persisted without the provider credential; the worker
    // rehydrates it from its own environment.
    const previousApiKey = process.env.LLM_API_KEY;
    process.env.LLM_API_KEY = "stub-key";
    const realId = await sendJudgeJob(boss, jobData("real-python", "success", 1, 1, stub.baseUrl));
    const realCompleted = await waitFor(
      async () => {
        const stored = realId ? await findJudgeJob(boss, realId) : null;
        return stored?.state === "completed" ? stored : null;
      },
      30_000,
    );
    assert(realCompleted !== null, "the judge queue runs the real Python worker end to end");
    assert(
      realCompleted?.data.request.llm.apiKey === "",
      "the queued judge payload never stores the provider credential",
    );
    if (previousApiKey === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = previousApiKey;

    await boss.offWork(JUDGE_JOB);
    const startedOrder: string[] = [];
    await registerJudgeHandler(boss, logger, {
      runner: async (request) => {
        startedOrder.push("runner");
        return runner(request);
      },
      onStarted: async () => {
        startedOrder.push("started");
      },
    });
    const successId = await sendJudgeJob(boss, jobData("success", "success", 1, 2));
    const completed = await waitFor(
      async () => {
        const stored = successId ? await findJudgeJob(boss, successId) : null;
        return stored?.state === "completed" ? stored : null;
      },
      20_000,
    );
    assert(completed !== null, "the worker consumes and completes a scripted judge job");
    assert(
      startedOrder[0] === "started" && startedOrder[1] === "runner",
      "the judging_started hook fires before the judge runs",
    );

    console.log("retry with backoff until success");
    const retryId = await sendJudgeJob(boss, jobData("retry", "retry", 2, 1));
    const retried = await waitFor(
      async () => {
        const stored = retryId ? await findJudgeJob(boss, retryId) : null;
        return stored?.state === "completed" ? stored : null;
      },
      30_000,
    );
    assert(retried !== null, "a failing judge job is retried and eventually completes");
    assert(flakyAttempts.get("retry") === 2, "the job was attempted twice before succeeding");

    console.log("dead letter visibility and replay");
    const poisonId = await sendJudgeJob(boss, jobData("poison", "poison", 9, 9));
    const deadLettered = await waitFor(
      async () => {
        const jobs = await boss.findJobs<JudgeJobData>(JUDGE_DEAD_LETTER_QUEUE);
        const match = jobs.find((job) => (job.data as JudgeJobData).metadata?.source === "poison");
        return match ?? null;
      },
      60_000,
    );
    assert(deadLettered !== null, "a poison judge job is dead-lettered");
    assert(
      deadLettered?.data.request?.questionKey === "sales-northwind-risk-register",
      "the dead-lettered payload is intact and visible for replay",
    );
    const original = poisonId ? await findJudgeJob(boss, poisonId) : null;
    assert(original?.state === "failed", "the original judge job is marked failed after its retries");

    const replayRunner: JudgeRunner = async (request) => ({
      response: fakeResponse(request as JudgeWorkerRequest),
      warnings: [],
      wallMs: 1,
      stderr: "",
    });
    const replay = await replayJudgeJob(boss, {
      jobId: deadLettered?.id as string,
      runNow: true,
      runner: replayRunner,
      logger,
    });
    assert(replay.run?.response.ok === true, "a dead-lettered job can be replayed in-process from its recorded payload");
    const replaySource = await findJudgeJob(boss, deadLettered?.id as string);
    assert(replaySource !== null && replaySource.state !== "completed", "replaying does not mutate the original evidence");

    console.log("judge enqueue is atomic with the engine transaction");
    const client = await getPool().connect();
    try {
      const db = drizzle(client, { schema });
      let committedJobId: string | null = null;
      await db.transaction(async (tx) => {
        committedJobId = await sendJudgeJobInTransaction(boss, tx, jobData("tx-commit", "success", 88, 1));
      });
      assert(typeof committedJobId === "string", "a judge job can be enqueued inside the engine transaction");
      assert(
        committedJobId !== null && (await findJudgeJob(boss, committedJobId)) !== null,
        "the job is visible only after the transaction commits",
      );

      const beforeRollback = (await boss.findJobs<JudgeJobData>(JUDGE_JOB)).length;
      let rolledBackId: string | null = null;
      let rolledBack = false;
      try {
        await db.transaction(async (tx) => {
          rolledBackId = await sendJudgeJobInTransaction(boss, tx, jobData("tx-rollback", "success", 89, 1));
          throw new Error("force rollback");
        });
      } catch (error) {
        rolledBack = (error as Error).message === "force rollback";
      }
      assert(rolledBack, "the application error propagates out of the shared transaction");
      assert(
        (await boss.findJobs<JudgeJobData>(JUDGE_JOB)).length === beforeRollback,
        "a rolled-back transaction leaves no judge job behind",
      );
      assert(
        rolledBackId === null || (await findJudgeJob(boss, rolledBackId)) === null,
        "the rolled-back judge job is not visible in the queue",
      );
    } finally {
      client.release();
    }

    console.log("terminal judge failure is recorded after retries");
    await boss.offWork(JUDGE_JOB);
    const terminalFailures: string[] = [];
    await registerJudgeHandler(boss, logger, {
      runner: async () => {
        throw new Error("judge model unavailable");
      },
      onTerminalFailure: async (_metadata, error) => {
        terminalFailures.push(error.message);
      },
    });
    const terminalId = await sendJudgeJob(boss, jobData("terminal", "terminal", 77, 1));
    await waitFor(async () => (terminalFailures.length > 0 ? terminalFailures : null), 30_000);
    assert(terminalFailures.length === 1, "the terminal failure hook fires exactly once after the retries");
    assert(terminalFailures[0] === "judge model unavailable", "the terminal failure carries the judge error");
    const terminalStored = await waitFor(
      async () => {
        const stored = terminalId ? await findJudgeJob(boss, terminalId) : null;
        return stored?.state === "failed" ? stored : null;
      },
      20_000,
    );
    assert(terminalStored !== null, "the exhausted job is failed after its retries");

    console.log("an existing judge queue picks up configured settings (ADR-0053)");
    // createQueue options only apply at first creation, so a deployment that
    // raises the Conversation assessor's hard timeout must re-apply it to the
    // queue that already exists.
    await syncJudgeQueueSettings(boss, { retryLimit: 2, retryDelaySeconds: 1, expireInSeconds: 333 });
    const synced = await boss.getQueue(JUDGE_JOB);
    assert(synced?.expireInSeconds === 333, "a changed judge timeout reaches an existing queue");
    assert(synced?.retryLimit === 2, "the configured retry limit reaches an existing queue");
    await syncJudgeQueueSettings(boss, { retryLimit: 2, retryDelaySeconds: 1, expireInSeconds: 60 });
    assert(
      (await boss.getQueue(JUDGE_JOB))?.expireInSeconds === 60,
      "the judge queue timeout can be restored",
    );
  } finally {
    await boss.stop({ graceful: false });
    await stub.close();
  }
}

async function main(): Promise<void> {
  await partA();
  await partB();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
