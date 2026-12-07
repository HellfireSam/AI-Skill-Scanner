/**
 * The one token seam contract (ADR-0043): effective Session limit resolution,
 * token accounting and the examinee status derivation.
 *
 * The Harness Profile authors exactly one token number. This suite pins the pure
 * seam that config, enforcement, scoring, evidence and the examinee view all read,
 * so they cannot disagree about the limit, what was spent, or when to warn.
 *
 * No database, provider key, network or Python.
 *
 * Run with: npm run test:session-limits
 */

import { normaliseQuestionConfiguration } from "../src/lib/question-configuration";
import {
  DEFAULT_SESSION_TOKEN_LIMIT,
  PROVIDER_COMPLETION_ALLOWANCE,
  PROVIDER_RETRY_ALLOWANCE,
  addTokenUsage,
  resolveCompletionBudgets,
  resolveSessionTokenLimit,
  sessionTokenUsage,
} from "../src/lib/session-limits";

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
  if (same) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}\n    expected: ${JSON.stringify(expected)}\n    actual:   ${JSON.stringify(actual)}`);
  }
}

function main(): void {
  console.log("The effective Session token limit resolves through one seam");
  {
    equal(resolveSessionTokenLimit(64_000), 64_000, "an authored limit is used as-is");
    equal(
      resolveSessionTokenLimit(undefined, 2_500),
      2_500,
      "a legacy scoring token budget is the fallback when no Session limit was authored",
    );
    equal(resolveSessionTokenLimit(), DEFAULT_SESSION_TOKEN_LIMIT, "an unconfigured document gets the safe default");
    equal(
      resolveSessionTokenLimit(Number.NaN, Number.POSITIVE_INFINITY, -1, 0, "12000"),
      12_000,
      "invalid and non-positive candidates are skipped, never a silent NaN cap",
    );
    equal(resolveSessionTokenLimit(12_345.6), 12_346, "a fractional value is rounded to a whole token count");
  }

  console.log("\nToken accounting sums recorded usage");
  {
    equal(
      addTokenUsage({ input: 10, output: 5, total: 15 }, { input: 30, output: 20, total: 50 }),
      { input: 40, output: 25, total: 65 },
      "two recorded usages sum component-wise",
    );
    equal(
      addTokenUsage({ input: 0, output: 0, total: 0 }, null),
      { input: 0, output: 0, total: 0 },
      "a missing usage adds nothing",
    );
  }

  console.log("\nThe examinee status derives from the one limit");
  {
    equal(
      sessionTokenUsage(0, 10_000),
      { used: 0, limit: 10_000, remaining: 10_000, ratio: 0, status: "ok" },
      "a fresh Session is ok",
    );
    equal(sessionTokenUsage(7_999, 10_000).status, "ok", "below 80% is ok");
    equal(sessionTokenUsage(8_000, 10_000).status, "warning", "80% is the announced warning state");
    equal(sessionTokenUsage(9_999, 10_000).status, "warning", "99% is still warning");
    equal(
      sessionTokenUsage(10_000, 10_000),
      { used: 10_000, limit: 10_000, remaining: 0, ratio: 1, status: "exhausted" },
      "the limit is exhausted",
    );
    equal(sessionTokenUsage(12_000, 10_000).status, "exhausted", "an over-limit Session stays exhausted");
    equal(
      sessionTokenUsage(500, null),
      { used: 500, limit: null, remaining: null, ratio: 0, status: "ok" },
      "a Question with no Harness Profile has no limit and is never exhausted",
    );
    equal(sessionTokenUsage(-5, 10_000).used, 0, "negative usage is clamped to zero");
  }

  console.log("\nThe provider completion cap is internal and derived from the limit");
  {
    equal(
      resolveCompletionBudgets(64_000, 0),
      { initial: PROVIDER_COMPLETION_ALLOWANCE, retry: PROVIDER_RETRY_ALLOWANCE },
      "a large limit funds the internal allowance and its bounded retry",
    );
    equal(
      resolveCompletionBudgets(6_000, 0),
      { initial: PROVIDER_COMPLETION_ALLOWANCE, retry: 6_000 },
      "the retry is bounded by the Session tokens that remain",
    );
    equal(
      resolveCompletionBudgets(3_000, 0),
      { initial: 3_000, retry: null },
      "one call never promises more tokens than the Session has left, and there is no retry headroom",
    );
    equal(
      resolveCompletionBudgets(10_000, 9_500),
      { initial: 500, retry: null },
      "a nearly spent Session can only ask for what remains",
    );
    equal(
      resolveCompletionBudgets(10_000, 10_000),
      { initial: 1, retry: null },
      "an exhausted Session still asks for a legal positive cap",
    );
    equal(
      resolveCompletionBudgets(null, 0),
      { initial: PROVIDER_COMPLETION_ALLOWANCE, retry: PROVIDER_RETRY_ALLOWANCE },
      "an omitted limit falls back to the internal allowance",
    );
  }

  console.log("\nA stored pre-change configuration normalises to the one Session token limit");
  {
    const legacy = {
      harness: {
        version: 1,
        systemPrompt: "Use {{materials}}.",
        templateVariables: ["materials"],
        // Retired authored fields a pre-change document really carried.
        model: { id: "deepseek-flash", temperature: 0.2, maxTokens: 1_200, reasoningEffort: "low" },
        skills: [],
        limits: {
          maxTurns: 8,
          maxTokensPerTurn: 1_200,
          maxSessionTokens: 64_000,
          maxFileBytes: 1_000,
          maxSteps: 4,
          maxOutputChars: 4_000,
          maxTurnInputChars: 2_000,
          maxSubmissionChars: 4_000,
          maxFilesPerSubmission: 1,
          maxFilesPerTurn: 1,
        },
      },
      agent: { name: "Agent", description: "" },
      budgets: { tokenBudget: 10_000, executionBudgetMs: 15_000 },
      screening: { enabled: false, action: "block", threshold: 0.7, modelId: null, detectOffTask: false },
      egress: { enabled: false, scope: "", threshold: 0.7, modelId: null },
      materials: [],
      testCases: [],
      referenceConversation: { turns: [{ input: "Hello" }], submission: "Done." },
    };
    const normalised = normaliseQuestionConfiguration(legacy, {
      type: "conversation",
      approvedModels: ["deepseek-flash"],
    });
    assert(normalised.ok, "a pre-change stored configuration keeps parsing");
    if (normalised.ok && normalised.value) {
      const harness = normalised.value.harness;
      equal(harness.limits.maxSessionTokens, 64_000, "the stored Session limit is preserved");
      assert(
        !("maxTokens" in harness.model) && !("maxTokensPerTurn" in harness.limits) && !("maxTurns" in harness.limits),
        "the retired authored fields are normalised away",
      );
      assert(!("tokenBudget" in normalised.value.budgets), "no separate token budget survives");
    }
    const legacyWithoutLimit = {
      ...legacy,
      harness: {
        ...legacy.harness,
        // An Open-Ended harness has no system prompt and no Reference Conversation.
        systemPrompt: null,
        templateVariables: [],
        limits: { ...legacy.harness.limits, maxSessionTokens: undefined },
      },
      testCases: [{ id: "case-1", label: "Case 1", input: "Input", referenceAnswer: "Answer", isLiveCase: true }],
      referenceConversation: null,
    };
    const fromBudget = normaliseQuestionConfiguration(legacyWithoutLimit, {
      type: "open_ended",
      approvedModels: ["deepseek-flash"],
    });
    assert(fromBudget.ok, "a pre-change document with no Session limit still parses");
    if (fromBudget.ok && fromBudget.value) {
      equal(
        fromBudget.value.harness.limits.maxSessionTokens,
        10_000,
        "the legacy scoring token budget is the fallback Session limit",
      );
    }
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main();
