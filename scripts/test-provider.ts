/**
 * Provider adapter contract test (offline).
 *
 * Starts a local OpenAI-compatible stub on an ephemeral 127.0.0.1 port and
 * proves the contract the session engine depends on:
 * - streaming is normalised into ordered token/tool/done events with usage;
 * - 429s are retried with backoff and logged; timeouts and 5xx exhaust retries;
 * - the tool loop appends tool messages and stops at the step cap;
 * - fixture mode records a live run and replays the identical event sequence;
 * - fixture bundles load from disk and drive PFE_PROVIDER_MODE=fixture.
 *
 * Never touches the public network. Run with: npx tsx scripts/test-provider.ts
 */

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { LogFields } from "../src/lib/logging";
import { createLogger } from "../src/lib/logging";
import {
  ProviderConfigError,
  createFixtureProvider,
  createOpenAiCompatibleProvider,
  createProviderFromConfig,
  loadFixtureBundle,
  ProviderCatalogError,
  parseProviderCatalog,
  recordProvider,
  requestKey,
  resetProviderCatalogCache,
  resolveDefaultModelConnection,
} from "../src/lib/provider";
import { runHarnessAgent } from "../src/lib/harness";
import { buildJudgeRequest, hydrateJudgeRequest, sanitizeJudgeRequest } from "../src/lib/judge";
import { HARNESS_LIMIT_DEFAULTS } from "../src/lib/types";
import type {
  OpenAiCompatibleOptions,
  Provider,
  ProviderEvent,
  ProviderRequest,
} from "../src/lib/provider";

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Narrows an event list to one variant without repeating type predicates everywhere. */
function ofType<T extends ProviderEvent["type"]>(
  events: ProviderEvent[],
  type: T,
): Array<Extract<ProviderEvent, { type: T }>> {
  return events.filter((event): event is Extract<ProviderEvent, { type: T }> => event.type === type);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

async function collect(provider: Provider, request: ProviderRequest): Promise<ProviderEvent[]> {
  const events: ProviderEvent[] = [];
  for await (const event of provider.stream(request)) events.push(event);
  return events;
}

function chunk(delta: Record<string, unknown>, finishReason: string | null = null): Record<string, unknown> {
  return { model: "stub-model", choices: [{ index: 0, delta, finish_reason: finishReason }] };
}

function usageChunk(input: number, output: number): Record<string, unknown> {
  return {
    model: "stub-model",
    choices: [],
    usage: { prompt_tokens: input, completion_tokens: output, total_tokens: input + output },
  };
}

function writeSse(response: http.ServerResponse, chunks: Record<string, unknown>[]): void {
  response.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  for (const entry of chunks) response.write(`data: ${JSON.stringify(entry)}\n\n`);
  response.write("data: [DONE]\n\n");
  response.end();
}

interface StubRequest {
  path: string;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
}

type StubHandler = (request: StubRequest, response: http.ServerResponse) => void | Promise<void>;

interface StubServer {
  baseUrl: string;
  requests: StubRequest[];
  setHandler(handler: StubHandler): void;
  reset(): void;
  close(): Promise<void>;
}

async function startStubServer(): Promise<StubServer> {
  const requests: StubRequest[] = [];
  let handler: StubHandler = (_request, response) => {
    response.writeHead(500, { "content-type": "text/plain" });
    response.end("no stub handler installed");
  };

  const server = http.createServer((request, response) => {
    let raw = "";
    request.setEncoding("utf8");
    request.on("data", (entry: string | Buffer) => {
      raw += typeof entry === "string" ? entry : entry.toString("utf8");
    });
    request.on("end", () => {
      let body: Record<string, unknown> = {};
      try {
        const parsed: unknown = JSON.parse(raw);
        if (isRecord(parsed)) body = parsed;
      } catch {
        // leave the body empty; the test asserts on it where it matters
      }
      const recorded: StubRequest = {
        path: request.url ?? "",
        headers: request.headers,
        body,
      };
      requests.push(recorded);
      void (async () => {
        try {
          await handler(recorded, response);
        } catch (error) {
          if (!response.headersSent) response.writeHead(500, { "content-type": "text/plain" });
          if (!response.writableEnded) {
            response.end(error instanceof Error ? error.message : String(error));
          }
        }
      })();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Stub server did not bind an ephemeral TCP port.");
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    setHandler(next) {
      handler = next;
    },
    reset() {
      requests.length = 0;
    },
    close() {
      return new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    },
  };
}

function providerAt(stub: StubServer, overrides: Partial<OpenAiCompatibleOptions> = {}): Provider {
  return createOpenAiCompatibleProvider({
    baseUrl: stub.baseUrl,
    apiKey: "test-key",
    model: "test-model",
    retryDelayMs: 1,
    sleep: async () => undefined,
    ...overrides,
  });
}

function makeRequest(overrides: Partial<ProviderRequest> = {}): ProviderRequest {
  return {
    systemPrompt: "You are the provider contract harness.",
    messages: [{ role: "user", content: "Hello" }],
    ...overrides,
  };
}

function withEnv<T>(vars: Record<string, string | undefined>, run: () => T): T {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetProviderCatalogCache();
  }
}

async function withEnvAsync<T>(vars: Record<string, string | undefined>, run: () => Promise<T>): Promise<T> {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetProviderCatalogCache();
  }
}

/** A minimal SSE reply so a catalog-resolved Provider has something to consume. */
function respondWithText(response: http.ServerResponse, text: string, model: string): void {
  response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  response.write(`data: ${JSON.stringify({ model, choices: [{ index: 0, delta: { role: "assistant", content: text } }] })}\n\n`);
  response.write(`data: ${JSON.stringify({ model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
  response.write(`data: ${JSON.stringify(usageChunk(9, 4))}\n\n`);
  response.write("data: [DONE]\n\n");
  response.end();
}

async function testStreaming(stub: StubServer): Promise<void> {
  console.log("streaming");
  stub.reset();
  stub.setHandler((_request, response) => {
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.write(": keep-alive\n\n");
    response.write(`data: ${JSON.stringify(chunk({ role: "assistant", content: "Hello" }))}\n\n`);
    response.write(`data: ${JSON.stringify(chunk({ content: " world" }))}\n\n`);
    response.write(`data: ${JSON.stringify(chunk({}, "stop"))}\n\n`);
    response.write(`data: ${JSON.stringify(usageChunk(11, 7))}\n\n`);
    response.write("data: [DONE]\n\n");
    response.end();
  });

  const events = await collect(providerAt(stub), makeRequest());
  const tokens = ofType(events, "token");
  const done = ofType(events, "done")[0];

  assert(
    tokens.length === 2 && tokens[0].text === "Hello" && tokens[1].text === " world",
    "token deltas are relayed in order",
  );
  assert(ofType(events, "done").length === 1, "exactly one done event is emitted");
  assert(!events.some((event) => event.type === "error"), "no error event on a successful stream");
  assert(
    done !== undefined && done.usage.input === 11 && done.usage.output === 7 && done.usage.total === 18,
    "usage maps to the internal { input, output, total } shape",
  );
  assert(done !== undefined && done.model === "stub-model", "done records the provider's reported model");
  assert(done !== undefined && done.steps === 1, "a no-tools request completes in one step");
  assert(done !== undefined && done.finishReason === "stop", "the finish reason is preserved");
  assert(done !== undefined && done.output === "Hello world", "done.output joins the streamed text");

  const sent = stub.requests[0];
  const messages = asArray(sent?.body.messages);
  const firstMessage = messages[0];
  assert(sent !== undefined && sent.path === "/chat/completions", "the adapter posts to /chat/completions");
  assert(sent !== undefined && sent.body.stream === true, "the request asks for a stream");
  assert(
    sent !== undefined &&
      isRecord(sent.body.stream_options) &&
      sent.body.stream_options.include_usage === true,
    "stream_options asks for usage on the final chunk",
  );
  assert(sent !== undefined && sent.headers.authorization === "Bearer test-key", "the bearer key is sent");
  assert(
    isRecord(firstMessage) && firstMessage.role === "system" && firstMessage.content === makeRequest().systemPrompt,
    "the system prompt is prepended to the messages",
  );
}

async function testReasoningEffort(stub: StubServer): Promise<void> {
  console.log("reasoning effort");
  stub.reset();
  stub.setHandler((_request, response) => {
    writeSse(response, [chunk({ content: "brief" }, "stop"), usageChunk(4, 2)]);
  });

  // Request-level effort wins over the adapter default.
  await collect(providerAt(stub, { reasoningEffort: "medium" }), makeRequest({ reasoningEffort: "low" }));
  assert(
    stub.requests[0]?.body.reasoning_effort === "low",
    "the request's reasoning effort is sent to the provider",
  );

  // A request that omits it falls back to the adapter's configured default. This
  // is what keeps a Harness Profile without a per-Question override usable.
  stub.reset();
  await collect(providerAt(stub, { reasoningEffort: "low" }), makeRequest());
  assert(
    stub.requests[0]?.body.reasoning_effort === "low",
    "the adapter's default reasoning effort is sent when the request omits it",
  );

  // No effort configured and none requested leaves the field out, so a provider
  // that rejects unknown sampling fields never sees it.
  stub.reset();
  await collect(providerAt(stub), makeRequest());
  assert(
    stub.requests[0] !== undefined && stub.requests[0].body.reasoning_effort === undefined,
    "reasoning_effort is omitted when neither the request nor the adapter sets it",
  );
}

async function testRateLimitRetry(stub: StubServer): Promise<void> {
  console.log("rate limit retry");
  stub.reset();
  const retryDelays: number[] = [];
  let calls = 0;
  stub.setHandler((_request, response) => {
    calls += 1;
    if (calls === 1) {
      response.writeHead(429, { "content-type": "application/json", "retry-after": "2" });
      response.end(JSON.stringify({ error: { message: "slow down" } }));
      return;
    }
    writeSse(response, [chunk({ content: "after retry" }, "stop"), usageChunk(3, 2)]);
  });

  const logs: LogFields[] = [];
  const logger = createLogger(
    { component: "provider-contract-test" },
    {
      level: "debug",
      write: (record) => {
        logs.push(record);
      },
    },
  );

  const events = await collect(
    providerAt(stub, {
      logger,
      sleep: async (ms: number) => {
        retryDelays.push(ms);
      },
    }),
    makeRequest(),
  );
  assert(ofType(events, "done").length === 1, "the request completes after a 429");
  assert(stub.requests.length === 2, "the rate-limited request is retried exactly once");
  assert(
    logs.some(
      (line) =>
        line.level === "warn" && typeof line.msg === "string" && line.msg.includes("retry"),
    ),
    "the retry is observable in the structured log",
  );
  assert(
    logs.some((line) => line.code === "rate_limited"),
    "the log records the rate-limit code",
  );
  assert(
    retryDelays.length === 1 && retryDelays[0] >= 2_000,
    "a numeric Retry-After seconds header is honoured as the retry delay floor",
  );
}

async function testTimeout(stub: StubServer): Promise<void> {
  console.log("timeout");
  stub.reset();
  stub.setHandler((_request, response) => {
    const timer = setTimeout(() => {
      if (response.writableEnded) return;
      writeSse(response, [chunk({ content: "too late" }, "stop")]);
    }, 600);
    response.on("close", () => clearTimeout(timer));
  });

  const events = await collect(providerAt(stub, { timeoutMs: 100, maxRetries: 0 }), makeRequest());
  const errors = ofType(events, "error");
  assert(
    errors.length === 1 && errors[0].code === "timeout",
    "a request that exceeds timeoutMs fails with code timeout",
  );
  assert(errors[0] !== undefined && errors[0].retryable === true, "the timeout is marked retryable");
  assert(!events.some((event) => event.type === "done"), "a timed-out request emits no done event");
  assert(stub.requests.length === 1, "maxRetries: 0 does not retry the timeout");

  stub.reset();
  const retryEvents = await collect(
    providerAt(stub, { timeoutMs: 100, maxRetries: 1 }),
    makeRequest(),
  );
  const retryErrors = ofType(retryEvents, "error");
  assert(
    retryErrors.length === 1 && retryErrors[0].code === "timeout",
    "an exhausted timeout still ends with one timeout error",
  );
  assert(stub.requests.length === 2, "a timeout uses the normal retry path once");
}

async function testExternalCancellation(stub: StubServer): Promise<void> {
  console.log("external cancellation (examinee Stop)");
  stub.reset();
  stub.setHandler((_request, response) => {
    response.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    response.write(`data: ${JSON.stringify(chunk({ content: "partial" }))}\n\n`);
    // Keep the stream open: the Stop arrives while the model is still replying.
    response.on("close", () => undefined);
  });
  const controller = new AbortController();
  const events: ProviderEvent[] = [];
  const iterator = providerAt(stub, { timeoutMs: 30_000, maxRetries: 2 })
    .stream({ ...makeRequest(), signal: controller.signal })
    [Symbol.asyncIterator]();
  const first = await iterator.next();
  assert(first.value?.type === "token", "the run streamed a partial reply before the Stop");
  controller.abort();
  for (;;) {
    const next = await iterator.next();
    if (next.done) break;
    events.push(next.value);
  }
  const cancelled = ofType(events, "error");
  assert(
    cancelled.length === 1 && cancelled[0].code === "cancelled",
    "a Stop yields exactly one cancelled error",
  );
  assert(cancelled[0]?.retryable === false, "the cancelled error is not retryable");
  assert(!events.some((event) => event.type === "done"), "a cancelled run emits no done event");
  assert(stub.requests.length === 1, "a cancelled run makes one provider request and is never retried");
}

async function testHttpFailure(stub: StubServer): Promise<void> {
  console.log("http failure");
  stub.reset();
  stub.setHandler((_request, response) => {
    response.writeHead(500, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: { message: "boom" } }));
  });

  const logs: LogFields[] = [];
  const logger = createLogger(
    { component: "provider-contract-test" },
    {
      level: "debug",
      write: (record) => {
        logs.push(record);
      },
    },
  );

  const events = await collect(providerAt(stub, { maxRetries: 2, logger }), makeRequest());
  const errors = ofType(events, "error");
  assert(errors.length === 1, "a persistent 5xx yields exactly one terminal error");
  assert(errors[0] !== undefined && errors[0].code === "http_error", "a 5xx maps to http_error");
  assert(errors[0] !== undefined && errors[0].retryable === true, "the exhausted 5xx error is retryable");
  assert(stub.requests.length === 3, "the request is attempted maxRetries + 1 times");
  assert(
    logs.filter((line) => line.msg === "provider request retry").length === 2,
    "each retry is logged",
  );
  assert(!events.some((event) => event.type === "done"), "a failed request emits no done event");
}

async function testNetworkFailure(stub: StubServer): Promise<void> {
  console.log("network failure");
  let attempts = 0;
  const provider = providerAt(stub, {
    maxRetries: 1,
    fetchImpl: async () => {
      attempts += 1;
      throw new TypeError("socket hang up");
    },
  });
  const events = await collect(provider, makeRequest());
  const errors = ofType(events, "error");
  assert(errors.length === 1 && errors[0].code === "network", "a fetch rejection maps to network");
  assert(errors[0] !== undefined && errors[0].retryable === true, "the network error is retryable");
  assert(attempts === 2, "a network error is retried before giving up");
}

async function testInvalidResponse(stub: StubServer): Promise<void> {
  console.log("invalid response");
  stub.reset();
  stub.setHandler((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end("this is not json");
  });
  const events = await collect(providerAt(stub, { maxRetries: 0 }), makeRequest());
  const errors = ofType(events, "error");
  assert(
    errors.length === 1 && errors[0].code === "invalid_response",
    "malformed JSON yields invalid_response",
  );
  assert(errors[0] !== undefined && errors[0].retryable === false, "invalid responses are not retried");
}

async function testToolLoop(stub: StubServer): Promise<void> {
  console.log("tool loop");
  stub.reset();
  const executorCalls: Array<{ id: string; name: string; arguments: string }> = [];

  stub.setHandler((_request, response) => {
    if (stub.requests.length === 1) {
      writeSse(response, [
        chunk({
          role: "assistant",
          content: "Let me look that up.",
          tool_calls: [
            {
              index: 0,
              id: "call_1",
              type: "function",
              function: { name: "lookup", arguments: '{"q":' },
            },
          ],
        }),
        chunk({ tool_calls: [{ index: 0, function: { arguments: '"cats"}' } }] }),
        chunk({}, "tool_calls"),
        usageChunk(5, 2),
      ]);
      return;
    }
    writeSse(response, [chunk({ content: "The answer is 42." }, "stop"), usageChunk(3, 2)]);
  });

  const executeTool = async (call: {
    id: string;
    name: string;
    arguments: string;
  }): Promise<string> => {
    executorCalls.push(call);
    const parsed: unknown = JSON.parse(call.arguments);
    assert(isRecord(parsed) && parsed.q === "cats", "the executor receives parsed arguments");
    return '{"answer":42}';
  };

  const tools = [
    {
      name: "lookup",
      description: "Look up a fact",
      parameters: { type: "object", properties: { q: { type: "string" } } },
    },
  ];
  const events = await collect(
    providerAt(stub, { executeTool }),
    makeRequest({ tools, maxSteps: 4 }),
  );

  const starts = ofType(events, "tool_call_start");
  const ends = ofType(events, "tool_call_end");
  const results = ofType(events, "tool_result");
  const done = ofType(events, "done")[0];

  assert(
    starts.length === 1 && starts[0].id === "call_1" && starts[0].name === "lookup",
    "a streamed tool call starts once with its id and name",
  );
  assert(
    ends.length === 1 && ends[0].arguments === '{"q":"cats"}',
    "tool-call arguments are accumulated across deltas before tool_call_end",
  );
  assert(
    results.length === 1 && results[0].ok === true && results[0].result === '{"answer":42}',
    "the executor result becomes an ok tool_result event",
  );
  assert(
    executorCalls.length === 1 && executorCalls[0].name === "lookup" && executorCalls[0].id === "call_1",
    "the executor is called sequentially with the parsed call",
  );
  assert(done !== undefined && done.steps === 2, "the tool loop runs a second model step");
  assert(
    done !== undefined && done.usage.input === 8 && done.usage.output === 4 && done.usage.total === 12,
    "usage is accumulated across tool-loop steps",
  );

  const order = events.map((event) => event.type);
  const startIndex = order.indexOf("tool_call_start");
  const endIndex = order.indexOf("tool_call_end");
  const resultIndex = order.indexOf("tool_result");
  const tokenIndex = order.lastIndexOf("token");
  const doneIndex = order.indexOf("done");
  assert(
    startIndex < endIndex && endIndex < resultIndex && resultIndex < tokenIndex && tokenIndex < doneIndex,
    "tool events are ordered start -> end -> result -> final text -> done",
  );

  const secondMessages = asArray(stub.requests[1]?.body.messages);
  assert(
    secondMessages.some(
      (message) => isRecord(message) && message.role === "tool" && message.tool_call_id === "call_1",
    ),
    "the second request contains the tool-role message for the call",
  );
  assert(
    secondMessages.some(
      (message) => isRecord(message) && message.role === "assistant" && Array.isArray(message.tool_calls),
    ),
    "the assistant tool-call message is appended to the conversation",
  );

  const toolBody = asArray(stub.requests[0]?.body.tools);
  const mappedTool = toolBody[0];
  const mappedFunction =
    isRecord(mappedTool) && isRecord(mappedTool.function) ? mappedTool.function : null;
  assert(
    isRecord(mappedTool) &&
      mappedTool.type === "function" &&
      mappedFunction !== null &&
      mappedFunction.name === "lookup" &&
      isRecord(mappedFunction.parameters),
    "tools are mapped to the OpenAI function shape",
  );
}

async function testStepLimit(stub: StubServer): Promise<void> {
  console.log("tool step limit");
  stub.reset();
  let executorCalls = 0;
  const executeTool = async (): Promise<string> => {
    executorCalls += 1;
    return "ok";
  };

  stub.setHandler((_request, response) => {
    writeSse(response, [
      chunk(
        {
          tool_calls: [
            {
              index: 0,
              id: "call_x",
              type: "function",
              function: { name: "loop", arguments: "{}" },
            },
          ],
        },
        "tool_calls",
      ),
      usageChunk(1, 1),
    ]);
  });

  const tools = [{ name: "loop", description: "Loop forever", parameters: { type: "object" } }];
  const events = await collect(
    providerAt(stub, { executeTool }),
    makeRequest({ tools, maxSteps: 2 }),
  );
  const errors = ofType(events, "error");
  assert(
    errors.length === 1 && errors[0].code === "step_limit",
    "the tool loop stops with step_limit",
  );
  assert(errors[0] !== undefined && errors[0].retryable === false, "step_limit is not retryable");
  assert(stub.requests.length === 2, "the model is called exactly maxSteps times");
  assert(!events.some((event) => event.type === "done"), "the step limit yields no done event");
  assert(executorCalls === 1, "the final allowed step is not executed once the cap is reached");

  const before = stub.requests.length;
  const cappedEvents = await collect(
    providerAt(stub, { executeTool }),
    makeRequest({ tools, maxSteps: 99 }),
  );
  assert(
    ofType(cappedEvents, "error")[0]?.code === "step_limit",
    "a request beyond the hard cap still stops deterministically",
  );
  assert(stub.requests.length - before === 16, "maxSteps is clamped to the hard cap of 16");
}

async function testFixtureMode(stub: StubServer): Promise<void> {
  console.log("fixture record and replay");
  stub.reset();
  stub.setHandler((_request, response) => {
    writeSse(response, [chunk({ content: "recorded answer" }, "stop"), usageChunk(2, 1)]);
  });

  const request = makeRequest({
    messages: [{ role: "user", content: "Record this exchange" }],
  });
  const recorder = recordProvider(providerAt(stub));
  const liveEvents = await collect(recorder.provider, request);
  const bundle = recorder.bundle();

  assert(
    bundle.version === 1 && bundle.exchanges.length === 1,
    "the recorder captures one exchange",
  );
  assert(bundle.exchanges[0].key === requestKey(request), "the exchange is keyed by requestKey");

  const replay = createFixtureProvider(bundle);
  const replayEvents = await collect(replay, request);
  assert(
    JSON.stringify(replayEvents) === JSON.stringify(liveEvents),
    "replay yields the identical event sequence",
  );
  assert(
    requestKey(structuredClone(request)) === requestKey(request),
    "the request key is stable for the same request",
  );
  const reordered: ProviderRequest = {
    messages: request.messages,
    systemPrompt: request.systemPrompt,
  };
  assert(
    requestKey(reordered) === requestKey(request),
    "the request key ignores property order and absent optional settings",
  );

  const missingRequest = makeRequest({
    messages: [{ role: "user", content: "A different exchange" }],
  });
  const missingEvents = await collect(replay, missingRequest);
  const missingError = ofType(missingEvents, "error")[0];
  assert(
    missingEvents.length === 1 && missingError?.code === "fixture_missing",
    "an unknown request yields one fixture_missing error",
  );
  assert(
    missingError !== undefined && missingError.message.includes(requestKey(missingRequest)),
    "the fixture_missing message names the request key",
  );

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pfe-provider-fixtures-"));
  try {
    fs.writeFileSync(path.join(dir, "b.json"), JSON.stringify(bundle));
    fs.writeFileSync(path.join(dir, "a.json"), JSON.stringify(bundle));
    const loaded = loadFixtureBundle(dir);
    assert(
      loaded.version === 1 && loaded.exchanges.length === 2,
      "loadFixtureBundle merges sorted *.json bundles",
    );
    const loadedEvents = await collect(createFixtureProvider(loaded), request);
    assert(
      JSON.stringify(loadedEvents) === JSON.stringify(liveEvents),
      "a loaded bundle replays the recorded events",
    );

    let missingDirError: unknown = null;
    try {
      loadFixtureBundle(path.join(dir, "does-not-exist"));
    } catch (error) {
      missingDirError = error;
    }
    assert(
      missingDirError instanceof Error && missingDirError.message.includes("could not be read"),
      "a missing fixture directory throws a clear error",
    );

    const fromConfig = withEnv(
      { PFE_PROVIDER_MODE: "fixture", PROVIDER_FIXTURES_DIR: dir },
      () => createProviderFromConfig(),
    );
    const configuredEvents = await collect(fromConfig, request);
    assert(
      JSON.stringify(configuredEvents) === JSON.stringify(liveEvents),
      "PFE_PROVIDER_MODE=fixture selects the replay provider",
    );

    let configError: unknown = null;
    try {
      withEnv({ PFE_PROVIDER_MODE: "fixture", PROVIDER_FIXTURES_DIR: path.join(dir, "nope") }, () =>
        createProviderFromConfig(),
      );
    } catch (error) {
      configError = error;
    }
    assert(
      configError instanceof ProviderConfigError,
      "fixture mode without a usable bundle raises ProviderConfigError",
    );

    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), "pfe-empty-fixtures-"));
    try {
      let emptyError: unknown = null;
      try {
        withEnv({ PFE_PROVIDER_MODE: "fixture", PROVIDER_FIXTURES_DIR: emptyDir }, () =>
          createProviderFromConfig(),
        );
      } catch (error) {
        emptyError = error;
      }
      assert(
        emptyError instanceof ProviderConfigError,
        "fixture mode rejects an empty fixture directory",
      );
    } finally {
      fs.rmSync(emptyDir, { recursive: true, force: true });
    }

    let modeError: unknown = null;
    try {
      withEnv({ PFE_PROVIDER_MODE: "fixtures" }, () => createProviderFromConfig());
    } catch (error) {
      modeError = error;
    }
    assert(
      modeError instanceof ProviderConfigError,
      "a mistyped PFE_PROVIDER_MODE is rejected instead of silently going live",
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  console.log("provider adapter contract test (local stub, no network)\n");
  const stub = await startStubServer();
  try {
    await testStreaming(stub);
    await testReasoningEffort(stub);
    await testRateLimitRetry(stub);
    await testTimeout(stub);
    await testExternalCancellation(stub);
    await testHttpFailure(stub);
    await testNetworkFailure(stub);
    await testInvalidResponse(stub);
    await testToolLoop(stub);
    await testStepLimit(stub);
    await testFixtureMode(stub);
    await testCatalogProviderResolution(stub);
  } finally {
    await stub.close();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(`\n✗ ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
  process.exit(1);
});

/**
 * The catalog is the single source of truth for which Provider serves a Model.
 * A second OpenAI-compatible Provider is added by data alone (ADR-0030), and the
 * Agent, judge and fixture paths all resolve it through one function.
 */
async function testCatalogProviderResolution(stub: StubServer): Promise<void> {
  console.log("provider/model catalog resolution");
  const catalog = parseProviderCatalog({
    providers: [
      {
        id: "openrouter",
        kind: "openai-compatible",
        baseUrl: stub.baseUrl,
        apiKeyEnv: "OPENROUTER_API_KEY",
        extraHeaders: { "HTTP-Referer": "https://pilot.example.com", "X-Title": "Prompting Fluency" },
      },
    ],
    models: [
      {
        id: "or-deepseek",
        providerId: "openrouter",
        providerModelId: "deepseek/deepseek-chat-v3",
        capabilities: { vision: false, tools: true, reasoning: true },
        contextWindow: 64_000,
        pricing: { currency: "USD", inputPerToken: 0.0000005, outputPerToken: 0.0000015 },
      },
    ],
  });
  const env = { ...process.env, OPENROUTER_API_KEY: "sk-or-stub-key" };
  stub.reset();
  stub.setHandler((_request, response) => respondWithText(response, "from openrouter", "stub-model"));
  const provider = createProviderFromConfig({ modelId: "or-deepseek", catalog, env });
  const events = await collect(provider, makeRequest({ model: "deepseek/deepseek-chat-v3" }));
  const request = stub.requests[0];
  assert(ofType(events, "done").length === 1, "a catalog-resolved Provider streams a normal response");
  assert(request.body.model === "deepseek/deepseek-chat-v3", "the adapter sends the Provider's wire model id");
  assert(
    request.headers.authorization === "Bearer sk-or-stub-key",
    "the adapter authenticates with the second Provider's own credential",
  );
  assert(
    request.headers["http-referer"] === "https://pilot.example.com",
    "the adapter sends the Provider's attribution headers",
  );

  console.log("catalog resolution on the Agent path");
  stub.reset();
  stub.setHandler((_request, response) => respondWithText(response, "agent reply", "vendor/model-x"));
  const overlay = JSON.stringify({
    providers: [
      {
        id: "openrouter",
        kind: "openai-compatible",
        baseUrl: stub.baseUrl,
        apiKeyEnv: "OPENROUTER_API_KEY",
        extraHeaders: { "X-Title": "Prompting Fluency" },
      },
    ],
    models: [
      {
        id: "alias-model",
        providerId: "openrouter",
        providerModelId: "vendor/model-x",
        capabilities: { vision: true, tools: true, reasoning: true },
        contextWindow: 64_000,
        pricing: { currency: "USD", inputPerToken: 0.0000005, outputPerToken: 0.0000015 },
      },
    ],
  });
  const agent = await withEnvAsync(
    {
      PROVIDER_CATALOG_JSON: overlay,
      LLM_MODEL: "alias-model",
      APPROVED_AGENT_MODELS: "alias-model",
      OPENROUTER_API_KEY: "sk-or-stub-key",
      PFE_PROVIDER_MODE: "live",
    },
    () =>
      runHarnessAgent({
        harness: {
          version: 1,
          systemPrompt: null,
          templateVariables: [],
          model: { id: "alias-model", temperature: 0, reasoningEffort: "low" },
          skills: [],
          limits: { ...HARNESS_LIMIT_DEFAULTS, maxSessionTokens: 100 },
        },
        examineePrompt: "Say hello.",
        testCaseInput: "Hello.",
      }),
  );
  const agentRequest = stub.requests[0];
  assert(
    agentRequest.body.model === "vendor/model-x",
    "the Agent Under Test sends the catalog Model's wire id, not the catalog id",
  );
  assert(
    agentRequest.headers["x-title"] === "Prompting Fluency",
    "the Agent path sends the catalog Provider's headers",
  );
  assert(agent.agentOutput === "agent reply", "the Agent Under Test consumes the resolved Provider's reply");

  console.log("catalog resolution on the judge path");
  const judgeRequest = withEnv(
    {
      PROVIDER_CATALOG_JSON: overlay,
      LLM_MODEL: "alias-model",
      APPROVED_AGENT_MODELS: "alias-model",
      OPENROUTER_API_KEY: "sk-or-stub-key",
    },
    () =>
      buildJudgeRequest({
        questionKey: "judge-path",
        prompt: "The examinee prompt",
        testCase: { id: "case", label: "Case", input: "Input" },
        agentOutputs: [{ run: 0, agentOutput: "Output" }],
        outputFields: [],
        promptFields: [],
      }),
  );
  assert(judgeRequest.llm.model === "vendor/model-x", "the judge sends the resolved wire model id");
  assert(judgeRequest.llm.baseUrl === stub.baseUrl, "the judge calls the resolved Provider base URL");
  assert(judgeRequest.llm.modelId === "alias-model", "the queued judge request names the catalog Model, not a secret");
  assert(
    judgeRequest.llm.headers?.["X-Title"] === "Prompting Fluency",
    "the judge path carries the Provider's headers",
  );
  assert(
    judgeRequest.llm.apiKey === "sk-or-stub-key",
    "the judge request carries the resolved credential before sanitising",
  );
  const queued = sanitizeJudgeRequest(judgeRequest);
  assert(queued.llm.apiKey === "", "a queued judge request never carries the credential");
  assert(queued.llm.modelId === "alias-model", "the queued judge request keeps the catalog Model id for rehydration");
  const rehydrated = withEnv(
    {
      PROVIDER_CATALOG_JSON: overlay,
      LLM_MODEL: "alias-model",
      APPROVED_AGENT_MODELS: "alias-model",
      OPENROUTER_API_KEY: "sk-or-stub-key",
    },
    () => hydrateJudgeRequest(queued),
  );
  assert(rehydrated.llm.apiKey === "sk-or-stub-key", "the worker rehydrates the credential of the resolved Provider");
  assert(rehydrated.llm.baseUrl === stub.baseUrl, "rehydration restores the resolved base URL");
  assert(rehydrated.llm.model === "vendor/model-x", "rehydration restores the resolved wire model id");

  let removedModelError: unknown = null;
  try {
    withEnv(
      {
        PROVIDER_CATALOG_JSON: overlay,
        LLM_MODEL: "alias-model",
        APPROVED_AGENT_MODELS: "alias-model",
        OPENROUTER_API_KEY: "sk-or-stub-key",
      },
      () =>
        hydrateJudgeRequest({
          ...queued,
          llm: { ...queued.llm, modelId: "removed-model" },
        }),
    );
  } catch (error) {
    removedModelError = error;
  }
  assert(
    removedModelError instanceof ProviderCatalogError,
    "the worker fails closed when a queued catalog Model no longer exists",
  );

  console.log("catalog resolution on the fixture-generator path");
  const generatorConnection = withEnv(
    {
      PROVIDER_CATALOG_JSON: overlay,
      LLM_MODEL: "alias-model",
      APPROVED_AGENT_MODELS: "alias-model",
      OPENROUTER_API_KEY: "sk-or-stub-key",
    },
    () => resolveDefaultModelConnection(),
  );
  assert(
    generatorConnection.model.id === "alias-model" &&
      generatorConnection.providerModelId === "vendor/model-x" &&
      generatorConnection.baseUrl === stub.baseUrl,
    "the fixture generator resolves the same catalog Model to the same Provider connection",
  );

  console.log("unknown catalog Model");
  let unknownError: unknown = null;
  try {
    createProviderFromConfig({ modelId: "missing-model", catalog, env });
  } catch (error) {
    unknownError = error;
  }
  assert(
    unknownError !== null && String((unknownError as Error).message).includes("missing-model"),
    "the adapter factory refuses a Model the catalog does not declare",
  );

  console.log("fixture mode on the Agent path");
  const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "pfe-harness-fixture-"));
  try {
    const fixtureRequest: ProviderRequest = {
      systemPrompt: "Say hello.",
      messages: [{ role: "user", content: "Hello." }],
      model: "deepseek-flash",
      temperature: 0,
      maxTokens: 100,
    };
    const fixtureEvents: ProviderEvent[] = [
      { type: "token", text: "fixture reply" },
      {
        type: "done",
        output: "fixture reply",
        usage: { input: 3, output: 2, total: 5 },
        model: "deepseek-flash",
        steps: 1,
        finishReason: "stop",
      },
    ];
    fs.writeFileSync(
      path.join(fixtureDir, "harness.json"),
      JSON.stringify({ version: 1, exchanges: [{ key: requestKey(fixtureRequest), request: fixtureRequest, events: fixtureEvents }] }),
    );
    const fixtureResult = await withEnvAsync(
      { PFE_PROVIDER_MODE: "fixture", PROVIDER_FIXTURES_DIR: fixtureDir },
      () =>
        runHarnessAgent({
          harness: {
            version: 1,
            systemPrompt: null,
            templateVariables: [],
            model: { id: "deepseek-flash", temperature: 0, reasoningEffort: "low" },
            skills: [],
            limits: { ...HARNESS_LIMIT_DEFAULTS, maxSessionTokens: 1000 },
          },
          examineePrompt: "Say hello.",
          testCaseInput: "Hello.",
          // The internal completion allowance is the smaller of the provider cap
          // and the Session's remaining tokens (ADR-0043), so the recorded
          // request's maxTokens is pinned by giving the run a 100-token Session.
          sessionTokenLimit: 100,
        }),
    );
    assert(
      fixtureResult.agentOutput === "fixture reply",
      "the Agent harness still replays fixture mode offline and spends no tokens",
    );
  } finally {
    fs.rmSync(fixtureDir, { recursive: true, force: true });
  }
}
