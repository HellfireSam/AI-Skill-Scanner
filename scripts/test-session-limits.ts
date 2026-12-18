/**
 * The one token seam contract (ADR-0043, amended by ADR-0044): the two authored
 * token numbers — the Session token limit and the Goal token usage — their
 * resolution, the goal/limit refusal, token accounting and the examinee status
 * derivation.
 *
 * The Harness Profile authors two token numbers. This suite pins the pure seam
 * that config, enforcement, scoring, evidence and the examinee view all read, so
 * they cannot disagree about the cap, the scoring goal, what was spent, or when
 * to warn. The cap's enforcement is unchanged by the goal.
 *
 * No database, provider key, network or Python.
 *
 * Run with: npm run test:session-limits
 */

import { defaultQuestionConfiguration, normaliseQuestionConfiguration } from "../src/lib/question-configuration";
import {
  DEFAULT_COMPLETION_ALLOWANCE_TOKENS,
  DEFAULT_RETRY_COMPLETION_ALLOWANCE_TOKENS,
  DEFAULT_SESSION_TOKEN_LIMIT,
  GOAL_EXCEEDS_SESSION_LIMIT,
  addTokenUsage,
  goalTokenLimitViolation,
  resolveCompletionAllowances,
  resolveCompletionBudgets,
  resolveGoalSessionTokens,
  resolveTokenGoals,
  resolveSessionTokenLimit,
  sessionTokenUsage,
  tokenGoalViolationOf,
} from "../src/lib/session-limits";
import { suite, assert, equal } from "../tests/harness/index";

suite("session-limits", async () => {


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

  console.log("\nThe provider completion cap resolves from the authored allowances and the limit");
  {
    equal(DEFAULT_COMPLETION_ALLOWANCE_TOKENS, 4_000, "the recommended completion allowance is 4,000");
    equal(DEFAULT_RETRY_COMPLETION_ALLOWANCE_TOKENS, 8_000, "the recommended retry allowance is 8,000");
    equal(
      resolveCompletionAllowances({}),
      { completionAllowanceTokens: 4_000, retryCompletionAllowanceTokens: 8_000 },
      "an unauthored harness resolves to the recommended defaults",
    );
    equal(
      resolveCompletionAllowances({ completionAllowanceTokens: 6_000, retryCompletionAllowanceTokens: 12_000 }),
      { completionAllowanceTokens: 6_000, retryCompletionAllowanceTokens: 12_000 },
      "authored allowances are used as-is",
    );
    equal(
      resolveCompletionBudgets(64_000, 0),
      { initial: 4_000, retry: 8_000 },
      "a large limit funds the recommended allowance and its bounded retry",
    );
    equal(
      resolveCompletionBudgets(64_000, 0, {
        completionAllowanceTokens: 6_000,
        retryCompletionAllowanceTokens: 12_000,
      }),
      { initial: 6_000, retry: 12_000 },
      "authored allowances size the first call and its retry",
    );
    equal(
      resolveCompletionBudgets(10_000, 0, {
        completionAllowanceTokens: 6_000,
        retryCompletionAllowanceTokens: 12_000,
      }),
      { initial: 6_000, retry: 10_000 },
      "the retry is clamped to the Session tokens that remain",
    );
    equal(
      resolveCompletionBudgets(4_000 + 6_000, 0),
      { initial: 4_000, retry: 8_000 },
      "the retry is bounded by the recommended retry allowance",
    );
    equal(
      resolveCompletionBudgets(4_000 + 6_000, 0, { completionAllowanceTokens: 4_000, retryCompletionAllowanceTokens: 12_000 }),
      { initial: 4_000, retry: 10_000 },
      "the retry is bounded by the Session tokens that remain",
    );
    equal(
      resolveCompletionBudgets(4_000 + 6_000, 0, { completionAllowanceTokens: 6_000, retryCompletionAllowanceTokens: 6_000 }),
      { initial: 6_000, retry: null },
      "a retry allowance no greater than the first allowance cannot take effect",
    );
    equal(
      resolveCompletionBudgets(6_000, 0),
      { initial: 4_000, retry: 6_000 },
      "a smaller Session still funds the retry headroom it has",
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
      { initial: 4_000, retry: 8_000 },
      "an omitted limit falls back to the recommended allowances",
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
      assert(!("budgets" in normalised.value), "the retired budgets block is not stored");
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

  console.log("\nThe Goal token usage resolves through the same precedence");
  {
    equal(resolveGoalSessionTokens(8_000, 12_000), 8_000, "a recorded goal is used as-is");
    equal(resolveGoalSessionTokens(undefined, 12_000), 12_000, "a missing goal falls back to the Session token limit");
    equal(
      resolveGoalSessionTokens(undefined, undefined, DEFAULT_SESSION_TOKEN_LIMIT),
      DEFAULT_SESSION_TOKEN_LIMIT,
      "an unconfigured goal gets the safe default",
    );
    equal(
      resolveGoalSessionTokens(Number.NaN, 0, -5, "7500"),
      7_500,
      "invalid and non-positive goal candidates are skipped, never a silent NaN target",
    );
    equal(resolveGoalSessionTokens(12_345.6), 12_346, "a fractional goal is rounded to a whole token count");
  }

  console.log("\nThe resolved pair keeps the cap and the goal distinct");
  {
    equal(
      resolveTokenGoals({ maxSessionTokens: 20_000, goalSessionTokens: 15_000 }),
      { sessionTokenLimit: 20_000, goalSessionTokens: 15_000, goalRecorded: true },
      "an authored goal resolves beside its Session token limit",
    );
    equal(
      resolveTokenGoals({ maxSessionTokens: 20_000 }),
      { sessionTokenLimit: 20_000, goalSessionTokens: 20_000, goalRecorded: false },
      "a Question with no recorded goal scores against the Session limit, exactly as before",
    );
    equal(
      resolveTokenGoals({ maxSessionTokens: 20_000, goalSessionTokens: 20_000 }).goalRecorded,
      true,
      "an authored goal equal to the limit is still recorded (the basis names the goal)",
    );
    equal(
      resolveTokenGoals(null),
      {
        sessionTokenLimit: DEFAULT_SESSION_TOKEN_LIMIT,
        goalSessionTokens: DEFAULT_SESSION_TOKEN_LIMIT,
        goalRecorded: false,
      },
      "a missing harness resolves both numbers to the safe default",
    );
    const smallGoal = resolveTokenGoals({ maxSessionTokens: 20_000, goalSessionTokens: 5_000 });
    equal(smallGoal.sessionTokenLimit, 20_000, "a small goal leaves the Session token limit alone");
    equal(
      sessionTokenUsage(5_000, smallGoal.sessionTokenLimit).status,
      "ok",
      "the examinee status still measures against the cap, never the goal",
    );
    equal(
      sessionTokenUsage(20_000, smallGoal.sessionTokenLimit).status,
      "exhausted",
      "the cap is still what gets exhausted, even though the goal is far lower",
    );
  }

  console.log("\nA goal larger than the Session token limit is refused with a machine-readable reason");
  {
    const violation = goalTokenLimitViolation(12_000, 8_000);
    assert(violation !== null, "a goal larger than the cap is a violation");
    equal(violation?.code, GOAL_EXCEEDS_SESSION_LIMIT, "the refusal carries a stable machine-readable code");
    equal(violation?.goalSessionTokens, 12_000, "the refusal carries the goal");
    equal(violation?.sessionTokenLimit, 8_000, "the refusal carries the Session token limit");
    assert(
      violation?.message.includes("must not exceed") === true &&
        violation.message.includes("12,000") &&
        violation.message.includes("8,000"),
      "the refusal copy names both numbers",
    );
    assert(goalTokenLimitViolation(8_000, 8_000) === null, "a goal equal to the limit is accepted");
    assert(goalTokenLimitViolation(7_999, 8_000) === null, "a goal under the limit is accepted");
    assert(goalTokenLimitViolation(undefined, 8_000) === null, "an absent goal is never a violation");
    equal(
      tokenGoalViolationOf({ maxSessionTokens: 8_000, goalSessionTokens: 12_000 })?.code,
      GOAL_EXCEEDS_SESSION_LIMIT,
      "a stored unreachable pair is detected for the Ready check",
    );
    assert(tokenGoalViolationOf({ maxSessionTokens: 8_000 }) === null, "a stored legacy pair is never a violation");
  }

  console.log("\nA stored configuration normalises the goal honestly");
  {
    const document = (limits: Record<string, unknown>) => ({
      harness: {
        version: 1,
        systemPrompt: "Use {{materials}}.",
        templateVariables: ["materials"],
        model: { id: "deepseek-flash", temperature: 0.2 },
        skills: [],
        limits: {
          maxSessionTokens: 64_000,
          maxFileBytes: 1_000,
          maxSteps: 4,
          maxOutputChars: 4_000,
          maxTurnInputChars: 2_000,
          maxSubmissionChars: 4_000,
          maxFilesPerSubmission: 1,
          maxFilesPerTurn: 1,
          ...limits,
        },
      },
      agent: { name: "Agent", description: "" },
      egress: { enabled: false, scope: "", threshold: 0.7, modelId: null },
      materials: [],
      testCases: [],
      referenceConversation: { turns: [{ input: "Hello" }], submission: "Done." },
    });

    const withGoal = normaliseQuestionConfiguration(document({ goalSessionTokens: 32_000 }), {
      type: "conversation",
      approvedModels: ["deepseek-flash"],
    });
    assert(withGoal.ok, "a document that records a goal parses");
    if (withGoal.ok && withGoal.value) {
      equal(withGoal.value.harness.limits.goalSessionTokens, 32_000, "the recorded goal is preserved");
      equal(
        resolveTokenGoals(withGoal.value.harness.limits),
        { sessionTokenLimit: 64_000, goalSessionTokens: 32_000, goalRecorded: true },
        "the normalised pair keeps both numbers distinct",
      );
    }

    const legacyDocument = normaliseQuestionConfiguration(document({}), {
      type: "conversation",
      approvedModels: ["deepseek-flash"],
    });
    assert(legacyDocument.ok, "a document with no goal still parses");
    if (legacyDocument.ok && legacyDocument.value) {
      assert(
        !("goalSessionTokens" in legacyDocument.value.harness.limits),
        "absence is preserved, so a no-op save does not invent a goal or a version",
      );
      equal(
        resolveTokenGoals(legacyDocument.value.harness.limits),
        { sessionTokenLimit: 64_000, goalSessionTokens: 64_000, goalRecorded: false },
        "a legacy document behaves exactly as the old single-number rule",
      );
    }

    const unreachable = normaliseQuestionConfiguration(document({ goalSessionTokens: 70_000 }), {
      type: "conversation",
      approvedModels: ["deepseek-flash"],
    });
    assert(!unreachable.ok, "a goal larger than the Session limit is refused at save");
    if (!unreachable.ok) {
      assert(
        unreachable.error.includes("must not exceed") && unreachable.error.includes("70,000"),
        `the save refusal is the shared machine-readable reason (got: ${unreachable.error})`,
      );
    }

    for (const [label, value] of [
      ["zero", 0],
      ["negative", -1],
      ["fractional", 1_000.5],
    ] as const) {
      const refused = normaliseQuestionConfiguration(document({ goalSessionTokens: value }), {
        type: "conversation",
        approvedModels: ["deepseek-flash"],
      });
      assert(!refused.ok, `a ${label} goal is refused rather than rounded into the instrument`);
    }
  }

  console.log("\nCompletion allowances are authored harness limits with recommended defaults");
  {
    const document = (limits: Record<string, unknown>) => ({
      harness: {
        version: 1,
        systemPrompt: "Use {{materials}}.",
        templateVariables: ["materials"],
        model: { id: "deepseek-flash", temperature: 0.2 },
        skills: [],
        limits: {
          maxSessionTokens: 64_000,
          maxFileBytes: 1_000,
          maxSteps: 4,
          maxOutputChars: 4_000,
          maxTurnInputChars: 2_000,
          maxSubmissionChars: 4_000,
          maxFilesPerSubmission: 1,
          maxFilesPerTurn: 1,
          ...limits,
        },
      },
      agent: { name: "Agent", description: "" },
      egress: { enabled: false, scope: "", threshold: 0.7, modelId: null },
      materials: [],
      testCases: [],
      referenceConversation: { turns: [{ input: "Hello" }] },
    });

    const defaults = defaultQuestionConfiguration({ type: "conversation", defaultModel: "deepseek-flash" });
    assert(defaults !== null, "a new Question has a default configuration");
    equal(
      defaults?.harness.limits.completionAllowanceTokens,
      4_000,
      "a new Question authors the recommended completion allowance",
    );
    equal(
      defaults?.harness.limits.retryCompletionAllowanceTokens,
      8_000,
      "a new Question authors the recommended retry allowance",
    );

    const authored = normaliseQuestionConfiguration(
      document({ completionAllowanceTokens: 6_000, retryCompletionAllowanceTokens: 12_000 }),
      { type: "conversation", approvedModels: ["deepseek-flash"] },
    );
    assert(authored.ok, "a document that authors both allowances parses");
    if (authored.ok && authored.value) {
      equal(authored.value.harness.limits.completionAllowanceTokens, 6_000, "the authored completion allowance is preserved");
      equal(
        authored.value.harness.limits.retryCompletionAllowanceTokens,
        12_000,
        "the authored retry allowance is preserved",
      );
    }

    const fallback = normaliseQuestionConfiguration(document({}), {
      type: "conversation",
      approvedModels: ["deepseek-flash"],
    });
    assert(fallback.ok, "a document without the allowance fields still parses");
    if (fallback.ok && fallback.value) {
      assert(
        !("completionAllowanceTokens" in fallback.value.harness.limits) &&
          !("retryCompletionAllowanceTokens" in fallback.value.harness.limits),
        "absence is preserved, so a no-op save does not invent allowances or a version",
      );
      equal(
        resolveCompletionAllowances(fallback.value.harness.limits),
        { completionAllowanceTokens: 4_000, retryCompletionAllowanceTokens: 8_000 },
        "a configuration without the fields resolves to the recommended defaults",
      );
    }

    for (const [field, value, label] of [
      ["completionAllowanceTokens", 0, "zero completion allowance"],
      ["completionAllowanceTokens", -1, "negative completion allowance"],
      ["completionAllowanceTokens", 1_000.5, "fractional completion allowance"],
      ["retryCompletionAllowanceTokens", 0, "zero retry allowance"],
      ["retryCompletionAllowanceTokens", -1, "negative retry allowance"],
      ["retryCompletionAllowanceTokens", 1_000.5, "fractional retry allowance"],
    ] as const) {
      const refused = normaliseQuestionConfiguration(document({ [field]: value }), {
        type: "conversation",
        approvedModels: ["deepseek-flash"],
      });
      assert(!refused.ok, `a ${label} is refused`);
      if (!refused.ok) {
        assert(
          refused.error.includes(field) && refused.error.includes("must be"),
          `the refusal names the field and the rule (got: ${refused.error})`,
        );
      }
    }
  }

  console.log("\nReasoning effort is limited to none, low, medium and high");
  {
    const document = (reasoningEffort: unknown) => ({
      harness: {
        version: 1,
        systemPrompt: "Use {{materials}}.",
        templateVariables: ["materials"],
        model: { id: "deepseek-flash", temperature: 0.2, reasoningEffort },
        skills: [],
        limits: {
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
      egress: { enabled: false, scope: "", threshold: 0.7, modelId: null },
      materials: [],
      testCases: [],
      referenceConversation: { turns: [{ input: "Hello" }] },
    });
    for (const effort of ["none", "low", "medium", "high"] as const) {
      const accepted = normaliseQuestionConfiguration(document(effort), {
        type: "conversation",
        approvedModels: ["deepseek-flash"],
      });
      assert(accepted.ok, `reasoning effort "${effort}" is accepted`);
      if (accepted.ok && accepted.value) {
        equal(accepted.value.harness.model.reasoningEffort, effort, `stored reasoning effort "${effort}" is preserved`);
      }
    }
    const refused = normaliseQuestionConfiguration(document("extreme"), {
      type: "conversation",
      approvedModels: ["deepseek-flash"],
    });
    assert(!refused.ok, "an unsupported reasoning effort is refused");
    if (!refused.ok) {
      assert(
        refused.error.includes("none, low, medium, high"),
        `the refusal lists the supported efforts (got: ${refused.error})`,
      );
    }
    const fresh = defaultQuestionConfiguration({ type: "conversation", defaultModel: "deepseek-flash" });
    equal(fresh?.harness.model.reasoningEffort, "low", "a new Question keeps the documented low default");
  }

}

await main();
});
