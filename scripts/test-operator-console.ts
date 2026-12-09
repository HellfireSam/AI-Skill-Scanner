/**
 * Operator console read model test (ticket #27, Phases 1–3).
 *
 * Proves, against real Postgres with the offline seed:
 *
 * - the deployment flag is off unless explicitly set, and is read server-side;
 * - the Platform record reports every operational setting and renders secrets
 *   only as configured/not configured — no value is ever present;
 * - the configuration register has one row per Question with effective model,
 *   budgets, Test Case count, readiness, certificate state and the Reference
 *   Score when a settled certificate exists;
 * - the register filters by Function and readiness;
 * - the register is Organization-scoped: a second tenant's Question never appears.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test`.
 *
 * Run with: npm run test:operator-console
 */

import { count, eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/lib/db/client";
import { runMigrations } from "../src/lib/db/migrate";
import { functions, organizations, questions } from "../src/lib/db/schema";
import { buildConfigurationRegister } from "../src/lib/configuration-register";
import { buildPlatformRecord } from "../src/lib/platform-record";
import { resetProviderCatalogCache } from "../src/lib/provider/catalog";
import { isOperatorConsoleEnabled } from "../src/lib/operator-console";
import { createQuestion, getQuestionByKey } from "../src/lib/repository";
import { defaultWeights } from "../src/lib/question-config";
import { seedDemoData } from "../src/lib/seed";
import { resetTestDatabase } from "./test-helpers";
import { SEED_QUESTIONS } from "../src/lib/seed-content";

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

function testPlatformRecord(): void {
  console.log("deployment flag");
  // Warm the .env.local loader first: the workspace sets the flag there, and this
  // test proves the unset default after that one-time load.
  isOperatorConsoleEnabled();
  withEnv({ OPERATOR_CONSOLE_ENABLED: undefined }, () => {
    assert(isOperatorConsoleEnabled() === false, "the operator console is off when the flag is unset");
  });
  withEnv({ OPERATOR_CONSOLE_ENABLED: "false" }, () => {
    assert(isOperatorConsoleEnabled() === false, "the operator console is off when the flag is false");
  });
  withEnv({ OPERATOR_CONSOLE_ENABLED: "true" }, () => {
    assert(isOperatorConsoleEnabled() === true, "the operator console is on when the flag is true");
  });

  console.log("Platform record");
  const secrets = {
    LLM_API_KEY: "sk-platform-record-secret-value",
    AUTH_SECRET: "auth-platform-record-secret-value",
    S3_SECRET_ACCESS_KEY: "s3-platform-record-secret-value",
  };
  const catalogOverlay = {
    providers: [
      {
        id: "pilot",
        kind: "openai-compatible",
        baseUrl: "https://ai.example.com/v1",
        apiKeyEnv: "LLM_API_KEY",
        extraHeaders: { "X-Title": "AI Skill Scanner" },
      },
    ],
    models: [
      {
        id: "approved-default-model",
        providerId: "pilot",
        providerModelId: "vendor/default-model",
        capabilities: { vision: true, tools: true, reasoning: true },
        contextWindow: 128000,
        pricing: { currency: "USD", inputPerToken: 0.0000003, outputPerToken: 0.0000012 },
      },
      {
        id: "approved-model-a",
        providerId: "pilot",
        providerModelId: "vendor/model-a",
        capabilities: { vision: false, tools: true, reasoning: true },
        contextWindow: 64000,
        pricing: { currency: "USD", inputPerToken: 0.0000004, outputPerToken: 0.0000016 },
      },
      {
        id: "approved-model-b",
        providerId: "pilot",
        providerModelId: "vendor/model-b",
        capabilities: { vision: true, tools: false, reasoning: false },
        contextWindow: 32000,
        pricing: { currency: "USD", inputPerToken: 0.0000002, outputPerToken: 0.0000008 },
      },
    ],
  };
  const record = withEnv(
    {
      ...secrets,
      PROVIDER_CATALOG_JSON: JSON.stringify(catalogOverlay),
      LLM_MODEL: "approved-default-model",
      APPROVED_AGENT_MODELS: "approved-model-a,approved-model-b",
      PFE_PROVIDER_MODE: "fixture",
      JUDGE_RETRY_LIMIT: "7",
      JUDGE_RETRY_DELAY_SECONDS: "9",
      JUDGE_TIMEOUT_SECONDS: "300",
      RATE_LIMIT_MUTATIONS_PER_MINUTE: "42",
      RATE_LIMIT_WINDOW_SECONDS: "30",
      MALWARE_SCANNER: "deterministic",
      OBJECT_STORAGE: "memory",
      OPERATOR_CONSOLE_ENABLED: "true",
    },
    () => buildPlatformRecord(),
  );
  assert(record.provider.defaultAgentModel === "approved-default-model", "prints the default agent model");
  assert(
    record.provider.approvedAgentModels.includes("approved-model-a") &&
      record.provider.approvedAgentModels.includes("approved-model-b") &&
      record.provider.approvedAgentModels.includes("approved-default-model"),
    "the approved model list includes deployment models and the always-available default",
  );
  assert(record.provider.mode === "fixture", "distinguishes fixture replay from a live provider");
  assert(
    record.queue.retryLimit === 7 && record.queue.retryDelaySeconds === 9 && record.queue.timeoutSeconds === 300,
    "prints the queue retries and timeouts",
  );
  assert(
    record.http.rateLimitMutationsPerMinute === 42 && record.http.rateLimitWindowSeconds === 30,
    "prints the rate-limit window",
  );
  assert(record.console.enabled === true && record.console.flagName === "OPERATOR_CONSOLE_ENABLED", "exposes the flag state");
  const pilotProvider = record.catalog.providers.find((provider) => provider.id === "pilot");
  assert(
    pilotProvider?.baseUrl === "https://ai.example.com/v1" && pilotProvider?.kind === "openai-compatible",
    "prints the declared Provider read-only",
  );
  assert(
    pilotProvider?.apiKeyEnv === "LLM_API_KEY" && pilotProvider.credentialConfigured === true,
    "reports the Provider credential as configured by its environment-variable name",
  );
  assert(
    pilotProvider?.extraHeaderNames.includes("X-Title") === true,
    "reports attribution header names only",
  );
  assert(
    record.catalog.models.length === 5 &&
      record.catalog.models.some((model) => model.id === "approved-default-model" && model.capabilities.vision === true),
    "prints every declared Model with its capabilities",
  );
  assert(
    record.catalog.models.find((model) => model.id === "approved-model-b")?.capabilities.tools === false,
    "prints a Model's declared capability limits truthfully",
  );
  assert(
    record.catalog.models.find((model) => model.id === "approved-default-model")?.pricing.inputPerToken === 0.0000003,
    "prints each Model's declared per-token price",
  );
  const serialized = JSON.stringify(record);
  for (const [name, value] of Object.entries(secrets)) {
    assert(!serialized.includes(value), `never contains the ${name} value`);
    const status = record.secrets.find((secret) => secret.name === name);
    assert(status?.configured === true, `reports ${name} as configured`);
  }
}

async function testRegister(): Promise<void> {
  console.log("configuration register from the offline seed");
  const summary = await seedDemoData({ profile: "full" });
  const organizationId = summary.organization.id;
  const register = await buildConfigurationRegister(organizationId);
  assert(register.rows.length === SEED_QUESTIONS.length, "the register has one row per seeded Question");
  const byKey = new Map(register.rows.map((row) => [row.key, row]));
  const riskRegister = byKey.get("sales-northwind-risk-register");
  assert(riskRegister?.agent.model === "deepseek-flash", "an Open-Ended row prints its effective model");
  assert(
    riskRegister?.budgets.sessionTokenLimit !== null && riskRegister?.testCases.count === 2,
    "an Open-Ended row prints its Session token limit and Test Case count",
  );
  assert(riskRegister?.testCases.referenceAnswerCount === 2, "the row counts the Reference Answers present");
  assert(riskRegister?.readiness.status === "ready", "a settled passing certificate leaves the row Ready");
  assert(riskRegister?.certificate.status === "passed", "the row prints the certificate state");
  assert(riskRegister?.certificate.referenceScore !== null, "the row prints the Reference Score");
  assert(
    riskRegister?.configuration.version === 1 && riskRegister.configuration.actor === "Initial setup",
    "the seeded Question shows its immutable configuration version and actor",
  );
  const mc = byKey.get("it-json-incident-extraction");
  assert(mc?.agent.model === null && mc.readiness.status === "ready", "the Multiple Choice row has no agent and is Ready by answer key");
  assert(
    mc?.configuration.version === 1 && mc.configuration.actor === "Initial setup",
    "the Multiple Choice row versions its answer key too, with the migration actor",
  );
  const conversation = byKey.get("sales-northwind-client-brief");
  assert(
    conversation?.testCases.count === 0 &&
      conversation?.referenceConversation?.turnCount === 3 &&
      conversation?.testCases.liveLabel === "Reference Conversation",
    "the Conversation row counts the Reference Conversation Turns, not Test Cases",
  );
  const operations = byKey.get("operations-supplier-escalation-summary");
  assert(operations?.readiness.status === "not_ready", "an unconfigured Question is Not Ready in the register");

  console.log("register filters");
  const businessOnly = await buildConfigurationRegister(organizationId, { functionSlug: "business" });
  const seededBusinessQuestions = SEED_QUESTIONS.filter((question) => question.functionSlug === "business").length;
  assert(
    businessOnly.rows.length === seededBusinessQuestions &&
      businessOnly.rows.every((row) => row.functionSlug === "business"),
    "the register filters by Function (Business)",
  );
  const itOnly = await buildConfigurationRegister(organizationId, { functionSlug: "it" });
  const seededItQuestions = SEED_QUESTIONS.filter((question) => question.functionSlug === "it").length;
  assert(
    itOnly.rows.length === seededItQuestions && itOnly.rows.every((row) => row.functionSlug === "it"),
    "the register filters by Function (IT)",
  );
  assert(
    businessOnly.rows.length + itOnly.rows.length === register.rows.length,
    "every seeded Question belongs to exactly one of the two Functions",
  );
  const notReady = await buildConfigurationRegister(organizationId, { readiness: "not_ready" });
  assert(
    notReady.rows.length > 0 && notReady.rows.every((row) => row.readiness.status === "not_ready"),
    "the register filters by readiness",
  );
  assert(
    notReady.counts.ready === 0 && notReady.counts.notReady === notReady.rows.length,
    "the filtered register's counts describe the filtered rows",
  );

  console.log("register Organization scope");
  const [otherOrg] = await getDb()
    .insert(organizations)
    .values({ slug: "register-other-org", name: "Register Other Org", createdAt: new Date().toISOString() })
    .returning();
  const [otherFunction] = await getDb()
    .insert(functions)
    .values({ organizationId: otherOrg.id, slug: "other", name: "Other", sortOrder: 1 })
    .returning();
  await createQuestion(otherOrg.id, {
    key: "register-other-question",
    functionId: otherFunction.id,
    title: "Another tenant's Question",
    type: "multiple_choice",
    statement: "Pick one.",
    desiredAnswer: "A.",
    timeLimitSeconds: 60,
    nRuns: 1,
    dimensionWeights: defaultWeights("multiple_choice"),
    fields: [],
    options: [
      { label: "A", text: "One", isCorrect: true },
      { label: "B", text: "Two", isCorrect: false },
    ],
  });
  const otherRegister = await buildConfigurationRegister(otherOrg.id);
  assert(
    otherRegister.rows.length === 1 && otherRegister.rows[0].key === "register-other-question",
    "another tenant sees only its own Question",
  );
  assert(
    !otherRegister.rows.some((row) => row.key === "sales-northwind-risk-register"),
    "the demo Organization's Questions never leak into another tenant's register",
  );
  const stillFive = await buildConfigurationRegister(organizationId);
  assert(
      stillFive.rows.length === SEED_QUESTIONS.length,
      "the demo Organization's register is unchanged by the other tenant's Question",
    );
  const [questionCount] = await getDb().select({ value: count() }).from(questions);
  assert(
    Number(questionCount?.value) === SEED_QUESTIONS.length + 1,
    "the fixture creates exactly one other-tenant Question",
  );
  const [ownQuestionCount] = await getDb()
    .select({ value: count() })
    .from(questions)
    .where(eq(questions.organizationId, organizationId));
  assert(
      Number(ownQuestionCount?.value) === SEED_QUESTIONS.length,
      "the demo Organization still owns exactly its seeded Questions",
    );
  assert(
    (await getQuestionByKey(otherOrg.id, "register-other-question")) !== null,
    "the other tenant's Question is readable in its own Organization",
  );
  assert(
    (await getQuestionByKey(organizationId, "register-other-question")) === null,
    "the other tenant's Question is invisible in the demo Organization",
  );
}

async function main(): Promise<void> {
  console.log("Operator console read model test (ticket #27, Phases 1-3)\n");
  testPlatformRecord();
  const { databaseName } = await resetTestDatabase();
  console.log(`\nTest database "${databaseName}"`);
  await runMigrations();
  await testRegister();
  await closeDb();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch(async (error) => {
  console.error(error);
  await closeDb().catch(() => undefined);
  process.exitCode = 1;
});
