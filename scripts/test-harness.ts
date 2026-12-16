/**
 * Harness Profile Agent-run contract (ADR-0043, superseding ADR-0038's two-budget
 * design).
 *
 * A reasoning model can spend the whole completion allowance on hidden thinking
 * and return no visible text. The provider completion cap is now an internal
 * detail derived from the one Session token limit: the smaller of the internal
 * allowance and what the Session has left, with one bounded retry at a larger
 * allowance. This suite pins that at the `runHarnessAgent` seam — the same
 * function every Conversation Turn and every Validation replay goes through:
 *
 * - a reasoning-only empty reply is retried once at the bounded retry allowance;
 * - the internal cap never promises more than the Session has left, and there is
 *   no retry headroom when the remaining budget is the binding cap;
 * - the failure message names the completion allowance and the one Session limit;
 * - a non-`length` empty reply is not retried;
 * - a normal reply makes exactly one call at the internal allowance;
 * - the declared reasoning effort travels on the request;
 * - without a recorded spend the internal allowance stands alone.
 *
 * No database, provider key, network or Python: the provider is a local stub.
 *
 * Run with: npm run test:harness
 */

import { assert, suite } from "../tests/harness/index";
import { AgentRunError, runHarnessAgent } from "../src/lib/harness";
import type { Provider, ProviderEvent, ProviderRequest, ProviderUsage } from "../src/lib/provider";
import { PROVIDER_COMPLETION_ALLOWANCE, PROVIDER_RETRY_ALLOWANCE } from "../src/lib/session-limits";
import type { HarnessProfile, TokenUsage } from "../src/lib/types";

function harness(overrides: { sessionTokenLimit?: number; reasoningEffort?: string } = {}): HarnessProfile {
  return {
    version: 1,
    systemPrompt: "You are helping with the case. Materials: {{materials}}",
    templateVariables: ["materials"],
    model: {
      id: "stub-model",
      temperature: 0.2,
      ...(overrides.reasoningEffort !== undefined ? { reasoningEffort: overrides.reasoningEffort } : {}),
    },
    skills: [],
    limits: {
      maxSessionTokens: overrides.sessionTokenLimit ?? 40_000,
      maxFileBytes: 1024,
      maxSteps: 4,
      maxOutputChars: 4000,
      maxTurnInputChars: 2000,
      maxSubmissionChars: 4000,
      maxFilesPerSubmission: 1,
      maxFilesPerTurn: 1,
    },
  };
}

interface StubCall {
  request: ProviderRequest;
}

/**
 * A provider whose scripted replies are returned in order. Every call's request is
 * recorded so the suite can assert which completion cap was sent.
 */
function stubProvider(script: ProviderEvent[][]): { provider: Provider; calls: StubCall[] } {
  const calls: StubCall[] = [];
  let index = 0;
  const provider: Provider = {
    async *stream(request: ProviderRequest): AsyncIterable<ProviderEvent> {
      calls.push({ request });
      const events = script[index] ?? script[script.length - 1] ?? [];
      index += 1;
      for (const event of events) yield event;
    },
  };
  return { provider, calls };
}

function done(output: string, finishReason: string | null, usage: TokenUsage): ProviderEvent {
  const providerUsage: ProviderUsage = usage;
  return { type: "done", output, usage: providerUsage, model: "stub-model", steps: 1, finishReason };
}

const hiddenReasoning = (budget: number): ProviderEvent[] => [
  done("", "length", { input: 4000, output: budget, total: 4000 + budget }),
];

const visibleReply = (text: string): ProviderEvent[] => [
  { type: "token", text },
  done(text, "stop", { input: 4000, output: 120, total: 4120 }),
];

async function main(): Promise<void> {
  console.log("A reasoning-only reply is retried inside the Session's remaining budget");
  {
    const { provider, calls } = stubProvider([
      hiddenReasoning(PROVIDER_COMPLETION_ALLOWANCE),
      visibleReply("Here is the brief."),
    ]);
    const result = await runHarnessAgent({
      harness: harness({ reasoningEffort: "low" }),
      examineePrompt: "",
      testCaseInput: "Frame the decision.",
      templateVariables: { materials: "Working documents." },
      sessionTokenLimit: PROVIDER_COMPLETION_ALLOWANCE + PROVIDER_RETRY_ALLOWANCE,
      sessionTokensUsed: 0,
      provider,
    });
    assert(result.agentOutput === "Here is the brief.", "the retry's visible reply is returned");
    assert(calls.length === 2, "the run makes two model calls");
    assert(
      calls[0]?.request.maxTokens === PROVIDER_COMPLETION_ALLOWANCE &&
        calls[1]?.request.maxTokens === PROVIDER_RETRY_ALLOWANCE,
      "the first call uses the internal allowance and the retry uses the bounded retry allowance",
    );
    assert(calls[0]?.request.reasoningEffort === "low", "the declared reasoning effort is sent");
    assert(result.tokens.total === 4120, "the returned usage is the answered attempt's usage");
  }

  console.log("\nThe retry is bounded by the Session tokens that remain");
  {
    const boundedRetry = PROVIDER_COMPLETION_ALLOWANCE + 5_000;
    const { provider, calls } = stubProvider([
      hiddenReasoning(PROVIDER_COMPLETION_ALLOWANCE),
      hiddenReasoning(5_000),
    ]);
    let message = "";
    try {
      await runHarnessAgent({
        harness: harness({ reasoningEffort: "low" }),
        examineePrompt: "",
        testCaseInput: "Frame the decision.",
        templateVariables: { materials: "Working documents." },
        sessionTokenLimit: boundedRetry,
        sessionTokensUsed: 0,
        provider,
      });
    } catch (caught) {
      message = (caught as Error).message;
    }
    assert(calls.length === 2, "two model calls are made, then the run stops");
    assert(
      calls[0]?.request.maxTokens === PROVIDER_COMPLETION_ALLOWANCE &&
        calls[1]?.request.maxTokens === boundedRetry,
      "the retry never asks for more than the Session has left",
    );
    assert(
      message.includes(
        `a retry with the ${boundedRetry.toLocaleString()}-token retry allowance also produced no visible text`,
      ),
      "the message says the retry also failed and names its allowance",
    );
    assert(
      message.includes(`Session token limit is ${boundedRetry.toLocaleString()}`),
      "the message names the one Session limit",
    );
    assert(message.includes("raise the Session token limit"), "the message says how to fix it");
  }

  console.log("\nA nearly spent Session can only ask for what remains");
  {
    const { provider, calls } = stubProvider([visibleReply("A short reply.")]);
    const result = await runHarnessAgent({
      harness: harness(),
      examineePrompt: "",
      testCaseInput: "Frame the decision.",
      sessionTokenLimit: 10_000,
      sessionTokensUsed: 9_500,
      provider,
    });
    assert(result.agentOutput === "A short reply.", "the reply is returned");
    assert(calls[0]?.request.maxTokens === 500, "the request asks only for the 500 tokens that remain");
  }

  console.log("\nAn exhausted completion allowance cannot escalate and names the one limit");
  {
    const { provider, calls } = stubProvider([hiddenReasoning(3000)]);
    let error: AgentRunError | null = null;
    try {
      await runHarnessAgent({
        harness: harness({ sessionTokenLimit: 3_000, reasoningEffort: "low" }),
        examineePrompt: "",
        testCaseInput: "Frame the decision.",
        templateVariables: { materials: "Working documents." },
        sessionTokenLimit: 3_000,
        sessionTokensUsed: 0,
        provider,
      });
    } catch (caught) {
      error = caught as AgentRunError;
    }
    assert(calls.length === 1, "no retry is attempted when the remaining budget already bounds the cap");
    assert(error?.code === "invalid_response", "the run fails as an invalid response");
    assert(
      (error?.message ?? "").includes("the 3,000-token completion allowance"),
      "the message names the internal completion allowance",
    );
    assert((error?.message ?? "").includes("Session token limit is 3,000"), "the message names the one Session limit");
    assert((error?.message ?? "").includes("raise the Session token limit"), "the message says how to fix it");
  }

  console.log("\nA length-capped reply with a Tool call is not retried");
  {
    const toolCut = (): ProviderEvent[] => [
      { type: "tool_call_start", id: "call-1", name: "create_document" },
      { type: "tool_call_end", id: "call-1", name: "create_document", arguments: "{}" },
      done("", "length", { input: 500, output: 4000, total: 4500 }),
    ];
    const { provider, calls } = stubProvider([toolCut()]);
    let message = "";
    try {
      await runHarnessAgent({
        harness: harness(),
        examineePrompt: "",
        testCaseInput: "Frame the decision.",
        templateVariables: { materials: "Working documents." },
        sessionTokenLimit: 40_000,
        provider,
      });
    } catch (caught) {
      message = (caught as Error).message;
    }
    assert(calls.length === 1, "a Tool-loop reply is never retried");
    assert(message.includes("cut off after a Tool call"), "the message points at the Tool truncation, not a budget");
  }

  console.log("\nWithout a declared reasoning effort the copy does not claim hidden reasoning");
  {
    const { provider } = stubProvider([hiddenReasoning(4000)]);
    let message = "";
    try {
      await runHarnessAgent({
        harness: harness({ sessionTokenLimit: 4_000 }),
        examineePrompt: "",
        testCaseInput: "Frame the decision.",
        templateVariables: { materials: "Working documents." },
        sessionTokenLimit: 4_000,
        provider,
      });
    } catch (caught) {
      message = (caught as Error).message;
    }
    assert(
      message.includes("the 4,000-token completion allowance was exhausted") &&
        !message.includes("hidden reasoning consumed"),
      "the message does not assert hidden reasoning when none was declared",
    );
  }

  console.log("\nAn empty non-length reply is not retried");
  {
    const { provider, calls } = stubProvider([[done("", "stop", { input: 10, output: 0, total: 10 })]]);
    let message = "";
    try {
      await runHarnessAgent({
        harness: harness(),
        examineePrompt: "",
        testCaseInput: "Frame the decision.",
        templateVariables: { materials: "Working documents." },
        sessionTokenLimit: 40_000,
        provider,
      });
    } catch (caught) {
      message = (caught as Error).message;
    }
    assert(calls.length === 1, "an empty `stop` reply is not retried");
    assert(message === "The Agent Under Test returned an empty response.", "the generic empty-response message is used");
  }

  console.log("\nA normal reply is one call at the internal completion allowance");
  {
    const { provider, calls } = stubProvider([visibleReply("Done.")]);
    const result = await runHarnessAgent({
      harness: harness(),
      examineePrompt: "",
      testCaseInput: "Frame the decision.",
      sessionTokenLimit: 40_000,
      sessionTokensUsed: 1_000,
      provider,
    });
    assert(result.agentOutput === "Done.", "the visible reply is returned");
    assert(calls.length === 1, "a successful reply makes one model call");
    assert(
      calls[0]?.request.maxTokens === PROVIDER_COMPLETION_ALLOWANCE,
      "the request uses the internal allowance, not an authored cap",
    );
  }

  console.log("\nA caller that records no Session budget keeps the internal allowance shape");
  {
    const { provider, calls } = stubProvider([visibleReply("Done.")]);
    await runHarnessAgent({
      harness: harness(),
      examineePrompt: "",
      testCaseInput: "Frame the decision.",
      provider,
    });
    assert(calls[0]?.request.maxTokens === PROVIDER_COMPLETION_ALLOWANCE, "the internal allowance is the fallback");
  }

  console.log("\nAn Open-Ended run keeps the examinee prompt in the system role");
  {
    const { provider, calls } = stubProvider([visibleReply("Done.")]);
    await runHarnessAgent({
      harness: { ...harness(), systemPrompt: null },
      examineePrompt: "You are an auditor. Report every defect.",
      testCaseInput: "Handover pack.",
      sessionTokenLimit: 6_000,
      provider,
    });
    assert(
      calls[0]?.request.systemPrompt === "You are an auditor. Report every defect.",
      "the examinee prompt is the system message for Open-Ended",
    );
  }

  console.log("\nAn authored system prompt moves the examinee prompt to the first user message (#323)");
  {
    const { provider, calls } = stubProvider([visibleReply("Done.")]);
    await runHarnessAgent({
      harness: {
        ...harness(),
        systemPrompt: "You are working on {{problemStatement}}.",
        templateVariables: ["problemStatement"],
      },
      examineePrompt: "Audit the vendor file.",
      testCaseInput: "Vendor pack.",
      templateVariables: { problemStatement: "a vendor audit" },
      provider,
    });
    assert(
      calls[0]?.request.systemPrompt === "You are working on a vendor audit.",
      "the authored template is the system message and its identifiers resolve",
    );
    const messages = calls[0]?.request.messages ?? [];
    assert(
      messages[0]?.role === "user" && String(messages[0]?.content).includes("Audit the vendor file."),
      "the examinee prompt becomes the first user message when the Question authors a system prompt",
    );
    assert(messages[1]?.role === "user", "the material follows as the next user message");
  }

  console.log("\nA Single prompt system prompt resolves the Question's Material values (#323)");
  {
    const { provider, calls } = stubProvider([visibleReply("Done.")]);
    await runHarnessAgent({
      harness: { ...harness(), systemPrompt: "Materials:\n{{materials}}", templateVariables: ["materials"] },
      examineePrompt: "Audit the vendor file.",
      testCaseInput: "Vendor pack.",
      templateVariables: { materials: "Q2 customer feedback export" },
      provider,
    });
    assert(
      calls[0]?.request.systemPrompt === "Materials:\nQ2 customer feedback export",
      "the resolved Material value reaches the authored system prompt, not the Test Case text",
    );
  }

  console.log("\nA Question with no system prompt sends no system message (#323)");
  {
    const { provider, calls } = stubProvider([visibleReply("Done.")]);
    await runHarnessAgent({
      harness: { ...harness(), systemPrompt: null },
      examineePrompt: "",
      testCaseInput: "Next message.",
      provider,
    });
    assert(calls[0]?.request.systemPrompt === null, "a Conversation with no authored prompt sends no system message");
    assert(
      calls[0]?.request.messages[0]?.role === "user",
      "the first message is the user content, never an empty system message",
    );
  }

}

suite("harness", main);
