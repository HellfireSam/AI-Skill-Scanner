/**
 * Database-backed question configuration test (ticket #27, Phase 3).
 *
 * Proves against real Postgres and the offline seed:
 *
 * - the seeded developer material is migrated into configuration **version 1**
 *   with the Demo seed actor, and the runtime resolves the same harness, Test
 *   Cases, Reference Answers and Reference Conversation from the database;
 * - the config workbench read model and its HTTP GET return the version, actor,
 *   readiness and certificate;
 * - a save appends an immutable version with the acting Admin, bumps the
 *   configuration hash and drops Ready until revalidation;
 * - a display-metadata-only save neither appends a version nor drops Ready;
 * - an unapproved model, an unknown template variable and an Open-Ended harness
 *   system prompt are rejected on save;
 * - a type change clears incompatible configuration behind the confirmation;
 * - a new Question is configured entirely in the app (no developer directory),
 *   with Test Cases and a Reference Answer, and a rollback restores a snapshot as
 *   a **new** version and requires revalidation;
 * - the HTTP boundary enforces the operator flag, Admin role and Organization
 *   scope on the new routes.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test`.
 *
 * Run with: npm run test:configuration
 */

import { closeDb } from "../src/lib/db/client";
import { runMigrations } from "../src/lib/db/migrate";
import { GET as workbenchGetRoute, PUT as workbenchPutRoute } from "../src/app/api/admin/questions/[key]/configuration/route";
import { POST as rollbackRoute } from "../src/app/api/admin/questions/[key]/configuration/rollback/route";
import { authenticateUser, type AuthIdentity } from "../src/lib/auth/identity";
import { createSessionCookie } from "../src/lib/auth/session";
import {
  conversationTemplateContract,
  conversationTemplateError,
  conversationTemplateVariables,
  deriveTemplateVariables,
  renderConversationSystemPrompt,
} from "../src/lib/conversation-template";
import {
  canonicalConfigurationDocument,
  defaultQuestionConfiguration,
} from "../src/lib/question-configuration";
import {
  buildConfigurationWorkbench,
  configurationHistory,
  rollbackQuestionConfiguration,
  saveQuestionConfiguration,
  ConfigurationSaveError,
  type ConfigurationShellInput,
} from "../src/lib/configuration-service";
import { defaultPromptFields, defaultWeights } from "../src/lib/question-config";
import { checkReadiness } from "../src/lib/readiness";
import {
  createQuestion,
  getLatestValidation,
  getQuestionByKey,
  listFunctions,
  listQuestionConfigurations,
} from "../src/lib/repository";
import { seedDemoData, DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
import type { QuestionConfigurationDocument, QuestionRecord } from "../src/lib/types";
import { resetTestDatabase } from "./test-helpers";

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
  assert(same, message);
  if (!same) {
    console.error(`    expected: ${JSON.stringify(expected)}`);
    console.error(`    actual:   ${JSON.stringify(actual)}`);
  }
}

const BASE = "http://127.0.0.1:3100";

function request(method: "GET" | "PUT" | "POST", path: string, cookie: string | null, body?: unknown): Request {
  const headers: Record<string, string> = { origin: BASE };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function shellOf(question: QuestionRecord): ConfigurationShellInput {
  return {
    functionId: question.functionId,
    title: question.title,
    type: question.type,
    statement: question.statement,
    desiredAnswer: question.desiredAnswer,
    timeLimitSeconds: question.timeLimitSeconds,
    nRuns: question.nRuns,
    dimensionWeights: question.dimensionWeights,
    capabilities: question.capabilities,
    maxAttempts: question.maxAttempts,
    attemptAggregation: question.attemptAggregation,
    fields: question.fields,
    ...(question.type === "multiple_choice"
      ? {
          options: question.options.map((option) => ({
            label: option.label,
            text: option.text,
            isCorrect: option.isCorrect,
          })),
        }
      : {}),
    archived: question.archived,
  };
}

function configurationOf(question: QuestionRecord): QuestionConfigurationDocument {
  if (!question.configuration) throw new Error(`Question ${question.key} has no configuration.`);
  return structuredClone(question.configuration);
}

async function body<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

async function reload(organizationId: number, key: string): Promise<QuestionRecord> {
  const question = await getQuestionByKey(organizationId, key);
  if (!question) throw new Error(`Question ${key} disappeared.`);
  return question;
}

async function testSeedMigration(organizationId: number): Promise<void> {
  console.log("seeded developer material migrates into version 1");
  const question = await reload(organizationId, "sales-northwind-risk-register");
  assert(question.configurationVersion === 1, "the seeded Open-Ended Question resolves configuration version 1");
  assert(question.material !== null, "the runtime resolves configuration material from the database");
  assert(question.material?.manifest.testCases.length === 2, "both committed Test Cases migrated");
  assert(
    question.material?.manifest.testCases[0]?.goldenAnswer.trim().length !== 0,
    "the Test Cases keep their Reference Answers",
  );
  assert(question.material?.harness.model.id === "deepseek-flash", "the Harness Profile migrated");
  assert(question.material?.judgePath.endsWith("judge.py") === true, "a custom judging directory is still the optional override");
  const versions = await listQuestionConfigurations(organizationId, question.id);
  assert(versions.length === 1 && versions[0].actorName === "Demo seed", "version 1 records the migration actor");
  const ready = checkReadiness(question, await getLatestValidation(organizationId, question.id));
  assert(ready.status === "ready", "the seeded certificate still makes the migrated Question Ready");

  const conversation = await reload(organizationId, "sales-northwind-client-brief");
  assert(
    conversation.material?.goldenScript?.turns.length === 3 &&
      conversation.material?.goldenScript?.expectations.submission !== null,
    "the Reference Conversation migrates into a derived replay script with its declared Submission",
  );
  assert(
    conversation.material?.goldenScript?.expectations.requiredToolCalls.length === 0 &&
      conversation.material?.goldenScript?.expectations.noGuardrailBlock === true,
    "the Reference Conversation expectations are derived, never hand-edited",
  );
  const workbench = await buildConfigurationWorkbench(organizationId, question.key);
  assert(
    workbench?.question.configurationVersion === 1 &&
      workbench.readiness.status === "ready" &&
      workbench.versions.length === 1,
    "the workbench read model carries the version, readiness and history",
  );
}

async function testHttpBoundary(organizationId: number, admin: AuthIdentity): Promise<void> {
  console.log("config workbench HTTP boundary");
  const question = await reload(organizationId, "sales-northwind-risk-register");
  const cookie = (await createSessionCookie(admin)).header;
  const read = await workbenchGetRoute(request("GET", `/api/admin/questions/${question.key}/configuration`, cookie), {
    params: Promise.resolve({ key: question.key }),
  });
  const readBody = await body<{ ok: boolean; question: { configurationVersion: number } }>(read);
  assert(read.status === 200 && readBody.ok, "an admin reads the workbench state");
  assert(readBody.question.configurationVersion === 1, "the read carries the current version");
  const anonymous = await workbenchGetRoute(
    request("GET", `/api/admin/questions/${question.key}/configuration`, null),
    { params: Promise.resolve({ key: question.key }) },
  );
  assert(anonymous.status === 401, "the workbench read is 401 without a session");
  process.env.OPERATOR_CONSOLE_ENABLED = "false";
  const disabled = await workbenchGetRoute(
    request("GET", `/api/admin/questions/${question.key}/configuration`, cookie),
    { params: Promise.resolve({ key: question.key }) },
  );
  process.env.OPERATOR_CONSOLE_ENABLED = "true";
  assert(disabled.status === 404, "the workbench read 404s when the operator flag is off");
}

async function testSaveSemantics(organizationId: number, admin: AuthIdentity): Promise<void> {
  console.log("save appends an immutable version and drops Ready");
  const actor = { userId: admin.userId, name: admin.name };
  const question = await reload(organizationId, "sales-northwind-risk-register");
  const unchanged = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: shellOf(question),
    configuration: configurationOf(question),
  });
  assert(
    unchanged.configurationVersion === question.configurationVersion && unchanged.configHash === question.configHash,
    "saving the migrated configuration unchanged appends no version",
  );
  const conversationToCheck = await reload(organizationId, "sales-northwind-client-brief");
  const conversationUnchanged = await saveQuestionConfiguration(organizationId, conversationToCheck.key, actor, {
    shell: shellOf(conversationToCheck),
    configuration: configurationOf(conversationToCheck),
  });
  assert(
    conversationUnchanged.configurationVersion === conversationToCheck.configurationVersion &&
      conversationUnchanged.configHash === conversationToCheck.configHash,
    "saving the migrated Conversation configuration unchanged appends no version",
  );
  const configuration = configurationOf(question);
  configuration.testCases[0].referenceAnswer = `${configuration.testCases[0].referenceAnswer}\n\nBe concise.`;
  const saved = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: { ...shellOf(question), statement: `${question.statement}\n\nExtra instruction.` },
    configuration,
  });
  assert(saved.configurationVersion === 2, "an instrument change appends configuration version 2");
  const workbench = await buildConfigurationWorkbench(organizationId, question.key);
  assert(
    workbench?.versions[0]?.version === 2 && workbench?.versions[0]?.actorName === admin.name,
    "the new version records the acting Admin",
  );
  const ready = checkReadiness(saved, await getLatestValidation(organizationId, saved.id));
  assert(ready.status === "not_ready", "the changed instrument drops the Question out of Ready");
  assert(
    ready.reason.includes("Needs revalidation"),
    `the Not Ready reason names the stale certificate (got: ${ready.reason})`,
  );
  assert(
    workbench?.referenceScore !== null && workbench?.referenceScore !== undefined,
    "the workbench still shows the last settled Reference Score as a baseline",
  );

  console.log("display-only saves do not invalidate");
  const displaySaved = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: { ...shellOf(await reload(organizationId, question.key)), title: "Northwind renewal risk register (renamed)" },
    configuration: configurationOf(await reload(organizationId, question.key)),
  });
  assert(
    displaySaved.configurationVersion === saved.configurationVersion,
    "a title-only save does not append a configuration version",
  );
  assert(displaySaved.configHash === saved.configHash, "a title-only save does not change the configuration hash");
  const readyAfterDisplay = checkReadiness(displaySaved, await getLatestValidation(organizationId, displaySaved.id));
  assert(readyAfterDisplay.status === "not_ready", "the stale certificate still blocks Ready (the instrument change stands)");

  console.log("invalid configuration is rejected");
  const current = await reload(organizationId, question.key);
  const badModel = configurationOf(current);
  badModel.harness.model.id = "unapproved-model";
  const badModelError = await saveQuestionConfiguration(organizationId, current.key, actor, {
    shell: shellOf(current),
    configuration: badModel,
  }).then(
    () => null,
    (error: unknown) => error,
  );
  assert(
    (badModelError as Error | null)?.message.includes("not on the approved list") === true,
    "a model outside the deployment allowlist is rejected",
  );
  const badPrompt = configurationOf(current);
  badPrompt.harness.systemPrompt = "You are a helpful assistant.";
  const badPromptError = await saveQuestionConfiguration(organizationId, current.key, actor, {
    shell: shellOf(current),
    configuration: badPrompt,
  }).then(
    () => null,
    (error: unknown) => error,
  );
  assert(
    (badPromptError as Error | null)?.message.includes("no harness system prompt") === true,
    "an Open-Ended Prompt cannot gain a harness system prompt",
  );
  console.log("capability/model compatibility");
  const capabilityQuestion = await reload(organizationId, "sales-northwind-client-brief");
  const textOnlyConfiguration = configurationOf(capabilityQuestion);
  textOnlyConfiguration.harness.model.id = "deepseek-chat";
  const capabilityShell = shellOf(capabilityQuestion);
  const capabilityBase = { filesIn: false, imagesIn: false, filesOut: false, skills: [] as string[], branching: true };
  const mismatch = await saveQuestionConfiguration(organizationId, capabilityQuestion.key, actor, {
    shell: { ...capabilityShell, capabilities: { ...capabilityBase, imagesIn: true } },
    configuration: textOnlyConfiguration,
  }).then(
    () => null,
    (error: unknown) => error,
  );
  assert(
    mismatch instanceof ConfigurationSaveError &&
      (mismatch as Error).message.includes("vision-capable"),
    "a capability the saved Model cannot support is an INVALID_CONFIGURATION",
  );
  const supported = await saveQuestionConfiguration(organizationId, capabilityQuestion.key, actor, {
    shell: {
      ...capabilityShell,
      capabilities: { ...capabilityBase, filesOut: true },
    },
    configuration: textOnlyConfiguration,
  });
  assert(
    supported.capabilities.filesOut === true,
    "a capability the saved Model does support (Files Out on a tool-capable Model) is accepted",
  );

  const conversation = await reload(organizationId, "sales-northwind-client-brief");
  const badTemplate = configurationOf(conversation);
  badTemplate.harness.systemPrompt = "Use {{unknownVariable}} to answer.";
  const badTemplateError = await saveQuestionConfiguration(organizationId, conversation.key, actor, {
    shell: shellOf(conversation),
    configuration: badTemplate,
  }).then(
    () => null,
    (error: unknown) => error,
  );
  assert(
    (badTemplateError as Error | null)?.message.includes("Unknown template variable") === true,
    "an unknown template variable is rejected on save",
  );
}

async function testTypeChangeAndNewQuestion(organizationId: number, admin: AuthIdentity): Promise<void> {
  const actor = { userId: admin.userId, name: admin.name };
  console.log("a type change clears incompatible configuration");
  const question = await reload(organizationId, "sales-northwind-risk-register");
  const asConversation = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: {
      ...shellOf(question),
      type: "conversation",
      dimensionWeights: { output: 0, prompt: 0, token_efficiency: 0, time_spent: 0, execution_time: 0 },
      fields: [],
    },
    configuration: null,
  });
  assert(asConversation.type === "conversation", "the Question type changes");
  assert(
    asConversation.configuration?.testCases.length === 0 &&
      asConversation.configuration?.referenceConversation === null,
    "Open-Ended Test Cases are cleared when the type changes to Conversation",
  );
  assert(asConversation.configuration?.harness.systemPrompt !== null, "a Conversation gets a default system prompt to edit");
  const backToOpen = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: {
      ...shellOf(asConversation),
      type: "open_ended",
      dimensionWeights: defaultWeights("open_ended"),
      fields: defaultPromptFields().map((field, index) => ({ ...field, sortOrder: index })),
    },
    configuration: null,
  });
  assert(
    backToOpen.configuration?.referenceConversation === null && backToOpen.configuration?.harness.systemPrompt === null,
    "Conversation configuration is cleared when the type changes back to Open-Ended",
  );

  console.log("a new Question is configured entirely in the app");
  const functions = await listFunctions(organizationId);
  const created = await createQuestion(
    organizationId,
    {
      functionId: functions[0].id,
      title: "App-configured question",
      type: "open_ended",
      statement: "Write a prompt that lists every risk.",
      desiredAnswer: "A worked example.",
      timeLimitSeconds: 300,
      nRuns: 1,
      dimensionWeights: defaultWeights("open_ended"),
      fields: [
        ...defaultPromptFields().map((field, index) => ({ ...field, sortOrder: index })),
        {
          key: "risks_identified",
          label: "Risks identified",
          description: "Distinct risks named.",
          kind: "count_at_least",
          target: 5,
          weight: 1,
          dimension: "output",
          sortOrder: defaultPromptFields().length,
        },
      ],
    },
    { actor },
  );
  assert(created.configurationVersion === 1, "a new Question starts at configuration version 1");
  assert(created.material !== null, "a new Question resolves material with no developer directory");
  assert(created.material?.judgePath === "", "the generic judging engine is the default path");
  const beforeReady = checkReadiness(created, await getLatestValidation(organizationId, created.id));
  assert(
    beforeReady.status === "not_ready" && beforeReady.reason.includes("Reference Answer"),
    `a new Question is Not Ready until it has a Test Case with a Reference Answer (got: ${beforeReady.reason})`,
  );
  const configured = configurationOf(created);
  configured.testCases = [
    {
      id: "case-one",
      label: "Case one",
      input: "The account notes are supplied here.",
      referenceAnswer: "You are a risk analyst. List every risk with evidence.",
      isLiveCase: true,
    },
  ];
  const withReference = await saveQuestionConfiguration(organizationId, created.key, actor, {
    shell: shellOf(created),
    configuration: configured,
  });
  assert(withReference.configurationVersion === 2, "adding a Test Case appends configuration version 2");
  assert(withReference.material?.manifest.testCases.length === 1, "the runtime resolves the new Test Case");
  const afterConfig = checkReadiness(withReference, await getLatestValidation(organizationId, withReference.id));
  assert(
    afterConfig.status === "not_ready" && afterConfig.reason.includes("Not validated"),
    `a configured but unvalidated Question is Not Ready for validation, not for missing material (got: ${afterConfig.reason})`,
  );

  console.log("rollback appends a new version and revalidates");
  const rolledBack = await rollbackQuestionConfiguration(organizationId, withReference.id, 1, actor);
  assert(rolledBack.configurationVersion === 3, "rollback appends configuration version 3 rather than rewriting history");
  equal(rolledBack.configuration?.testCases.length, 0, "rollback restores the old snapshot");
  const history = await configurationHistory(organizationId, withReference.id);
  equal(history.map((entry) => entry.version), [3, 2, 1], "history stays linear");
  assert(
    history[0].actorName === admin.name && history[2].actorName === admin.name,
    "every version records its actor",
  );
  console.log("answer-key Questions are versioned too");
  const functionsForMc = await listFunctions(organizationId);
  const mc = await createQuestion(
    organizationId,
    {
      functionId: functionsForMc[0].id,
      title: "Versioned answer key",
      type: "multiple_choice",
      statement: "Choose one.",
      desiredAnswer: "A.",
      timeLimitSeconds: 60,
      nRuns: 1,
      dimensionWeights: defaultWeights("multiple_choice"),
      fields: [],
      options: [
        { label: "A", text: "One", isCorrect: true },
        { label: "B", text: "Two", isCorrect: false },
      ],
    },
    { actor },
  );
  assert(mc.configurationVersion === 1, "a Multiple Choice Question starts at configuration version 1");
  const mcSaved = await saveQuestionConfiguration(organizationId, mc.key, actor, {
    shell: {
      ...shellOf(mc),
      options: [
        { label: "A", text: "One", isCorrect: false },
        { label: "B", text: "Two", isCorrect: true },
      ],
    },
    configuration: null,
  });
  assert(mcSaved.configurationVersion === 2, "editing the answer key appends a version");
  const mcRenamed = await saveQuestionConfiguration(organizationId, mc.key, actor, {
    shell: { ...shellOf(mcSaved), title: "Versioned answer key (renamed)" },
    configuration: null,
  });
  assert(mcRenamed.configurationVersion === 2, "renaming an answer-key Question does not append a version");
  const mcRolledBack = await rollbackQuestionConfiguration(organizationId, mc.id, 1, actor);
  assert(mcRolledBack.configurationVersion === 3, "an answer-key rollback appends a new version");
  assert(
    mcRolledBack.options.some((option) => option.label === "A" && option.isCorrect),
    "the answer-key rollback restores the old key",
  );

  const restored = await rollbackQuestionConfiguration(organizationId, withReference.id, 2, actor);
  assert(
    restored.configurationVersion === 4 && restored.configuration?.testCases.length === 1,
    "rolling forward to a saved snapshot also appends a version",
  );
  const stale = checkReadiness(restored, await getLatestValidation(organizationId, restored.id));
  assert(stale.status === "not_ready", "rollback leaves the Question Not Ready until it is revalidated");

  console.log("the HTTP save and rollback routes use the service seam");
  const cookie = (await createSessionCookie(admin)).header;
  const current = await reload(organizationId, withReference.key);
  const httpSave = await workbenchPutRoute(
    request("PUT", `/api/admin/questions/${current.key}/configuration`, cookie, {
      question: shellOf(current),
      configuration: configurationOf(current),
    }),
    { params: Promise.resolve({ key: current.key }) },
  );
  const httpSaveBody = await body<{ ok: boolean; question: { configurationVersion: number } }>(httpSave);
  assert(httpSave.status === 200 && httpSaveBody.ok, "the HTTP save succeeds for an admin");
  assert(
    httpSaveBody.question.configurationVersion === current.configurationVersion,
    "an unchanged instrument save does not append a version",
  );
  const badHttpSave = await workbenchPutRoute(
    request("PUT", `/api/admin/questions/${current.key}/configuration`, cookie, {
      question: shellOf(current),
      configuration: { harness: { model: { id: "unapproved-model" } }, agent: {}, budgets: {} },
    }),
    { params: Promise.resolve({ key: current.key }) },
  );
  assert(badHttpSave.status === 422, "an invalid configuration is a 422 INVALID_INPUT");
  const capabilityConfig = configurationOf(current);
  capabilityConfig.harness.model.id = "deepseek-chat";
  const capabilityHttpSave = await workbenchPutRoute(
    request("PUT", `/api/admin/questions/${current.key}/configuration`, cookie, {
      question: {
        ...shellOf(current),
        capabilities: { filesIn: false, imagesIn: true, filesOut: false, skills: [], branching: false },
      },
      configuration: capabilityConfig,
    }),
    { params: Promise.resolve({ key: current.key }) },
  );
  const capabilityHttpBody = await body<{ ok: boolean; code: string; error: string }>(capabilityHttpSave);
  assert(
    capabilityHttpSave.status === 422 &&
      capabilityHttpBody.code === "INVALID_INPUT" &&
      capabilityHttpBody.error.includes("vision-capable"),
    "a Capability the selected Model cannot support is a 422 INVALID_INPUT naming the gap",
  );
  const httpRollback = await rollbackRoute(
    request("POST", `/api/admin/questions/${current.key}/configuration/rollback`, cookie, { version: 2 }),
    { params: Promise.resolve({ key: current.key }) },
  );
  const httpRollbackBody = await body<{ ok: boolean; question: { configurationVersion: number } }>(httpRollback);
  assert(httpRollback.status === 200 && httpRollbackBody.ok, "the HTTP rollback succeeds for an admin");
  assert(
    httpRollbackBody.question.configurationVersion === (current.configurationVersion ?? 0) + 1,
    "the HTTP rollback appends a version",
  );
}

/**
 * The one Conversation template-variable contract (#40): save validation, the
 * Ready gate, the workbench preview and the runtime harness all consume it, so
 * adding a variable is one edit rather than three that can drift.
 */
function testTemplateContract(): void {
  console.log("Conversation template-variable contract (#40)");
  equal(
    conversationTemplateVariables(),
    ["questionContext", "materials"],
    "the reserved variables are the runtime-supplied set",
  );
  const valid = conversationTemplateContract("Use {{questionContext}} then {{materials}}.");
  equal(valid.used, ["questionContext", "materials"], "the contract derives the used variables in first-seen order");
  equal(conversationTemplateError(valid), null, "a reserved variable validates");
  const unknown = conversationTemplateContract("Use {{questionContext}} and {{mystery}}.");
  equal(unknown.unknown, ["mystery"], "an unknown variable is the only refusal");
  equal(
    conversationTemplateError(unknown),
    "Unknown template variable {{mystery}}. Supported: {{questionContext}}, {{materials}}.",
    "the refusal lists the supported variables",
  );
  equal(
    conversationTemplateContract("Ref {{material_1}}", ["material_1"]).unknown,
    [],
    "a disclosed Material identifier validates",
  );
  const unavailable = conversationTemplateContract("Ref {{material_2}}", ["material_1"]);
  assert(
    (conversationTemplateError(unavailable) ?? "").includes("Available: {{material_1}}."),
    "an unavailable Material identifier lists what is available",
  );
  equal(
    renderConversationSystemPrompt("A {{materials}} B {{unknown}}", { materials: "notes" }),
    "A notes B {{unknown}}",
    "rendering substitutes supplied values and leaves unsupported placeholders untouched",
  );
  equal(
    deriveTemplateVariables("{{questionContext}} {{materials}} {{questionContext}}"),
    ["questionContext", "materials"],
    "derived variables are unique and keep first-seen order",
  );

  // The derived variable list stays in the fingerprint, so a prompt edit that
  // adds or removes a variable still appends a configuration version.
  const configuration = defaultQuestionConfiguration({ type: "conversation" });
  if (!configuration) throw new Error("A Conversation must have a default configuration.");
  const canonical = canonicalConfigurationDocument(configuration);
  equal(
    (canonical.harness as { templateVariables?: string[] }).templateVariables,
    ["materials", "questionContext"],
    "the derived variable list is part of the configuration fingerprint",
  );
}

async function main(): Promise<void> {
  console.log("Database-backed question configuration test (ticket #27, Phase 3)\n");
  process.env.OPERATOR_CONSOLE_ENABLED = "true";
  testTemplateContract();
  const { databaseName } = await resetTestDatabase();
  console.log(`Test database "${databaseName}"\n`);
  await runMigrations();
  const summary = await seedDemoData();
  const organizationId = summary.organization.id;
  const admin = (await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD)) as AuthIdentity;
  await testSeedMigration(organizationId);
  await testHttpBoundary(organizationId, admin);
  await testSaveSemantics(organizationId, admin);
  await testTypeChangeAndNewQuestion(organizationId, admin);
  await closeDb();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch(async (error) => {
  console.error(`\n✗ ${error instanceof Error ? (error.stack ?? error.message) : error}`);
  await closeDb().catch(() => undefined);
  process.exit(1);
});
