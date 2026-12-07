/**
 * Harness Profile Agent-run contract (issue: reasoning models returning no visible
 * reply during Conversation validation).
 *
 * A reasoning model can spend the whole completion budget on hidden thinking and
 * return no visible text; the request cap was `min(model.maxTokens,
 * limits.maxTokensPerTurn)`, so raising either budget alone changed nothing. This
 * suite pins the fix at the `runHarnessAgent` seam — the same function every
 * Conversation Turn and every Validation replay goes through:
 *
 * - a model-bound cap that returns only hidden reasoning is retried once at the
 *   larger Turn budget, and the visible reply is returned;
 * - a Turn-bound cap (both equal) cannot escalate and fails with a message that
 *   names both budgets;
 * - a non-`length` empty reply is not retried;
 * - a normal reply makes exactly one call at the lower budget;
 * - the declared reasoning effort travels on the request.
 *
 * It covers live Conversation Turns and the live Validation replay, which both go
 * through `runHarnessAgent`; the offline demo seed injects a recorded runner and is
 * not exercised here.
 *
 * No database, provider key, network or Python: the provider is a local stub.
 *
 * Run with: npm run test:harness
 */

import { AgentRunError, runHarnessAgent } from "../src/lib/harness";
import type { Provider, ProviderEvent, ProviderRequest, ProviderUsage } from "../src/lib/provider";
import type { HarnessProfile, TokenUsage } from "../src/lib/types";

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

function harness(overrides: { modelMaxTokens: number; turnMaxTokens: number; reasoningEffort?: string }): HarnessProfile {
  return {
    version: 1,
    systemPrompt: "You are helping with the case. Materials: {{materials}}",
    templateVariables: ["materials"],
    model: {
      id: "stub-model",
      temperature: 0.2,
      maxTokens: overrides.modelMaxTokens,
      ...(overrides.reasoningEffort !== undefined ? { reasoningEffort: overrides.reasoningEffort } : {}),
    },
    skills: [],
    limits: {
      maxTurns: 6,
      maxTokensPerTurn: overrides.turnMaxTokens,
      maxSessionTokens: 40_000,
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
 * recorded so the suite can assert which completion budget was sent.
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
  console.log("Reasoning-only reply under a model-bound cap is retried at the Turn budget");
  {
    const { provider, calls } = stubProvider([hiddenReasoning(1200), visibleReply("Here is the brief.")]);
    const result = await runHarnessAgent({
      harness: harness({ modelMaxTokens: 1200, turnMaxTokens: 4000, reasoningEffort: "low" }),
      examineePrompt: "",
      testCaseInput: "Frame the decision.",
      templateVariables: { materials: "Working documents." },
      provider,
    });
    assert(result.agentOutput === "Here is the brief.", "the retry's visible reply is returned");
    assert(calls.length === 2, "the run makes two model calls");
    assert(
      calls[0]?.request.maxTokens === 1200 && calls[1]?.request.maxTokens === 4000,
      "the first call uses the model cap and the retry uses the Turn budget",
    );
    assert(calls[0]?.request.reasoningEffort === "low", "the declared reasoning effort is sent");
    assert(result.tokens.total === 4120, "the returned usage is the answered attempt's usage");
  }

  console.log("\nA Turn-bound cap cannot escalate and reports both budgets");
  {
    const { provider, calls } = stubProvider([hiddenReasoning(4000)]);
    let error: AgentRunError | null = null;
    try {
      await runHarnessAgent({
        harness: harness({ modelMaxTokens: 4000, turnMaxTokens: 4000, reasoningEffort: "low" }),
        examineePrompt: "",
        testCaseInput: "Frame the decision.",
        templateVariables: { materials: "Working documents." },
        provider,
      });
    } catch (caught) {
      error = caught as AgentRunError;
    }
    assert(calls.length === 1, "no retry is attempted when the Turn budget already bounds the cap");
    assert(error?.code === "invalid_response", "the run fails as an invalid response");
    assert(
      (error?.message ?? "").includes("Max output tokens (4,000)") &&
        (error?.message ?? "").includes("Tokens per Turn (4,000)"),
      "the message names both budgets",
    );
    assert(
      (error?.message ?? "").includes("raise both budgets or lower the reasoning effort"),
      "the message says how to fix it",
    );
  }

  console.log("\nThe retried-budget clause and diagnosis survive a second empty attempt");
  {
    const { provider, calls } = stubProvider([hiddenReasoning(1200), hiddenReasoning(4000)]);
    let message = "";
    try {
      await runHarnessAgent({
        harness: harness({ modelMaxTokens: 1200, turnMaxTokens: 4000, reasoningEffort: "low" }),
        examineePrompt: "",
        testCaseInput: "Frame the decision.",
        templateVariables: { materials: "Working documents." },
        provider,
      });
    } catch (caught) {
      message = (caught as Error).message;
    }
    assert(calls.length === 2, "two model calls are made, then the run stops");
    assert(
      message.includes("a retry with the 4,000-token Turn budget also produced no visible text"),
      "the message says the retry also failed",
    );
    assert(message.includes("raise both budgets"), "the fix advice is kept after the retry");
  }
  {
    const { provider, calls } = stubProvider([hiddenReasoning(1200), [done("", "stop", { input: 10, output: 0, total: 10 })]]);
    let message = "";
    try {
      await runHarnessAgent({
        harness: harness({ modelMaxTokens: 1200, turnMaxTokens: 4000, reasoningEffort: "low" }),
        examineePrompt: "",
        testCaseInput: "Frame the decision.",
        templateVariables: { materials: "Working documents." },
        provider,
      });
    } catch (caught) {
      message = (caught as Error).message;
    }
    assert(
      message.includes("raise both budgets"),
      "the budget diagnosis is kept when the retry returns an empty non-length reply",
    );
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
        harness: harness({ modelMaxTokens: 1200, turnMaxTokens: 4000 }),
        examineePrompt: "",
        testCaseInput: "Frame the decision.",
        templateVariables: { materials: "Working documents." },
        provider,
      });
    } catch (caught) {
      message = (caught as Error).message;
    }
    assert(calls.length === 1, "a Tool-loop reply is never retried");
    assert(message.includes("cut off after a Tool call"), "the message points at the Tool truncation, not a hidden-reasoning budget");
  }

  console.log("\nWithout a declared reasoning effort the copy does not claim hidden reasoning");
  {
    const { provider } = stubProvider([hiddenReasoning(4000)]);
    let message = "";
    try {
      await runHarnessAgent({
        harness: harness({ modelMaxTokens: 4000, turnMaxTokens: 4000 }),
        examineePrompt: "",
        testCaseInput: "Frame the decision.",
        templateVariables: { materials: "Working documents." },
        provider,
      });
    } catch (caught) {
      message = (caught as Error).message;
    }
    assert(
      message.includes("the 4,000-token output budget was exhausted") && !message.includes("hidden reasoning consumed"),
      "the message does not assert hidden reasoning when none was declared",
    );
  }

  console.log("\nAn empty non-length reply is not retried");
  {
    const { provider, calls } = stubProvider([[done("", "stop", { input: 10, output: 0, total: 10 })]]);
    let message = "";
    try {
      await runHarnessAgent({
        harness: harness({ modelMaxTokens: 1200, turnMaxTokens: 4000 }),
        examineePrompt: "",
        testCaseInput: "Frame the decision.",
        templateVariables: { materials: "Working documents." },
        provider,
      });
    } catch (caught) {
      message = (caught as Error).message;
    }
    assert(calls.length === 1, "an empty `stop` reply is not retried");
    assert(message === "The Agent Under Test returned an empty response.", "the generic empty-response message is used");
  }

  console.log("\nA normal reply is one call at the lower budget");
  {
    const { provider, calls } = stubProvider([visibleReply("Done.")]);
    const result = await runHarnessAgent({
      harness: harness({ modelMaxTokens: 5000, turnMaxTokens: 2000 }),
      examineePrompt: "",
      testCaseInput: "Frame the decision.",
      templateVariables: { materials: "Working documents." },
      provider,
    });
    assert(result.agentOutput === "Done.", "the visible reply is returned");
    assert(calls.length === 1, "a successful reply makes one model call");
    assert(calls[0]?.request.maxTokens === 2000, "the request uses the smaller Turn budget");
  }

  console.log("\nAn Open-Ended run keeps the examinee prompt in the system role");
  {
    const { provider, calls } = stubProvider([visibleReply("Done.")]);
    await runHarnessAgent({
      harness: { ...harness({ modelMaxTokens: 4000, turnMaxTokens: 4000 }), systemPrompt: null },
      examineePrompt: "You are an auditor. Report every defect.",
      testCaseInput: "Handover pack.",
      provider,
    });
    assert(
      calls[0]?.request.systemPrompt === "You are an auditor. Report every defect.",
      "the examinee prompt is the system message for Open-Ended",
    );
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
