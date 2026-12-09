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
import { GET as exportConfigurationRoute } from "../src/app/api/admin/questions/[key]/configuration/export/route";
import { POST as rollbackRoute } from "../src/app/api/admin/questions/[key]/configuration/rollback/route";
import {
  authenticateUser,
  createEmployeeAccount,
  exchangeInvite,
  type AuthIdentity,
} from "../src/lib/auth/identity";
import { createSessionCookie } from "../src/lib/auth/session";
import {
  conversationTemplateContract,
  conversationTemplateError,
  conversationTemplateVariables,
  deriveTemplateVariables,
  insertTemplateVariable,
  renderConversationSystemPrompt,
  templateVariableSnippet,
} from "../src/lib/conversation-template";
import {
  canonicalConfigurationDocument,
  computeConfigurationHash,
  defaultQuestionConfiguration,
  deriveTaskScope,
  normaliseQuestionConfiguration,
  referenceConversationToScript,
} from "../src/lib/question-configuration";
import {
  defaultEnabledInstrumentFields,
  loadDefaultConversationRubricCatalogue,
  loadQuestionRubricCatalogue,
} from "../src/lib/developer-material";
import { validateWeights } from "../src/lib/scoring";
import { resolveTokenGoals } from "../src/lib/session-limits";
import {
  buildConfigurationWorkbench,
  configurationHistory,
  rollbackQuestionConfiguration,
  saveQuestionConfiguration,
  ConfigurationSaveError,
  type ConfigurationShellInput,
} from "../src/lib/configuration-service";
import {
  conversationInstrumentCatalogue,
  conversationInstrumentDefaults,
  conversationInstrumentFromCatalogue,
} from "../src/lib/conversation-instrument";
import { defaultPromptFields, defaultWeights, limitsFormState } from "../src/lib/question-config";
import { importedConfigurationValues } from "../src/components/config/imported-configuration";
import { attachmentResponse } from "../src/lib/download-response";
import {
  QUESTION_CONFIG_FILE_FORMAT,
  QUESTION_CONFIG_FILE_MAX_BYTES,
  buildQuestionConfigFile,
  exportConfigUnavailableReason,
  parseQuestionConfigFile,
  questionConfigFileName,
  serialiseQuestionConfigFile,
} from "../src/lib/question-config-file";
import { checkReadiness } from "../src/lib/readiness";
import {
  createQuestion,
  getLatestValidation,
  getQuestionByKey,
  insertFunction,
  listEmployees,
  listFunctions,
  listQuestionConfigurations,
  updateQuestion,
} from "../src/lib/repository";
import { seedDemoData, DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
import { getDb } from "../src/lib/db/client";
import { attempts, organizations, questionConfigurations } from "../src/lib/db/schema";
import type {
  QuestionConfigurationDocument,
  QuestionConfigurationSnapshot,
  QuestionInstrumentShell,
  QuestionRecord,
} from "../src/lib/types";
import { DEFAULT_CAPABILITIES } from "../src/lib/types";
import { desc, eq } from "drizzle-orm";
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
    conversation.material?.goldenScript?.turns.length === 3,
    "the Reference Conversation migrates into a derived replay script",
  );
  assert(
    conversation.material?.goldenScript?.expectations.requiredToolCalls.length === 0 &&
      conversation.material?.goldenScript?.expectations.noGuardrailBlock === true,
    "the Reference Conversation expectations are derived, never hand-edited",
  );
  assert(
    !("submission" in (conversation.material?.goldenScript?.expectations ?? {})),
    "the retired authored submission is not derived into the replay script (#145)",
  );
  assert(
    conversation.material?.goldenScript?.turns.every((turn) => !("label" in turn)) === true,
    "the derived replay carries no authored Turn label (#198)",
  );
  // A stored document from before #145 still carries `referenceConversation.submission`.
  // It must parse (ignoring the field), and the field must stay outside the
  // fingerprint so a legacy document and a new one normalise identically.
  const legacyConversation = configurationOf(conversation) as QuestionConfigurationDocument;
  if (!legacyConversation.referenceConversation) throw new Error("The seeded Reference Conversation disappeared.");
  const legacyDocument = {
    ...legacyConversation,
    referenceConversation: {
      ...legacyConversation.referenceConversation,
      // The retired field, present only in a legacy stored document.
      submission: "An authored reference submission the legacy document carried.",
    },
  } as unknown as QuestionConfigurationDocument;
  const normalisedLegacy = normaliseQuestionConfiguration(legacyDocument, { type: "conversation" });
  assert(normalisedLegacy.ok, "a legacy configuration document that still carries the submission parses");
  assert(
    normalisedLegacy.ok &&
      normalisedLegacy.value !== null &&
      !("submission" in (normalisedLegacy.value.referenceConversation ?? {})),
    "the retired submission is tolerated and ignored, never retained",
  );
  equal(
    canonicalConfigurationDocument(legacyDocument),
    canonicalConfigurationDocument(legacyConversation),
    "the retired submission is outside the configuration fingerprint",
  );
  // #198: a legacy stored document can still carry the retired per-Turn `label`.
  // It parses (the label is tolerated and dropped) and stays outside the
  // fingerprint, so a legacy document normalises and hashes as a label-free one.
  const legacyLabelDocument = {
    ...legacyConversation,
    referenceConversation: {
      ...legacyConversation.referenceConversation,
      turns: legacyConversation.referenceConversation.turns.map((turn, index) =>
        index === 0 ? { ...turn, label: "Legacy Turn label" } : turn,
      ),
    },
  } as unknown as QuestionConfigurationDocument;
  const normalisedLegacyLabel = normaliseQuestionConfiguration(legacyLabelDocument, { type: "conversation" });
  assert(normalisedLegacyLabel.ok, "a legacy configuration document that still carries a per-Turn label parses");
  assert(
    normalisedLegacyLabel.ok &&
      normalisedLegacyLabel.value !== null &&
      normalisedLegacyLabel.value.referenceConversation?.turns.every((turn) => !("label" in turn)) === true,
    "the retired per-Turn label is tolerated and dropped, never retained",
  );
  equal(
    canonicalConfigurationDocument(legacyLabelDocument),
    canonicalConfigurationDocument(legacyConversation),
    "the retired per-Turn label is outside the configuration fingerprint",
  );
  // The Conversation instrument (ADR-0036, #59; #164): the template fields are
  // migrated as data with their provenance and the three-dimension weights
  // (ADR-0041); the eight opt-in fields are not part of the template.
  equal(conversation.fields.length, 13, "the seeded Conversation Question carries the 13 template fields");
  equal(
    conversation.fields.filter((field) => field.dimension === "prompt").length,
    8,
    "the default instrument enables 8 prompt fields",
  );
  equal(
    conversation.fields.filter((field) => field.dimension === "output").length,
    5,
    "the default instrument enables 5 output fields",
  );
  assert(
    conversation.fields.every((field) => field.elicitation === undefined),
    "the seeded instrument never authors the retired Applies-to declaration",
  );
  assert(
    conversation.fields.every((field) => typeof field.sourceRef === "string" && field.sourceRef !== ""),
    "every enabled default field records its provenance",
  );
  assert(
    conversation.fields.every((field) => !/4d-indicators@|(^|\+)(case-specific|self-designed)(\+|$)/.test(field.sourceRef ?? "")),
    "the seeded instrument stores its provenance in plain words (#166)",
  );
  equal(
    conversation.fields[0].sourceRef,
    "Anthropic's 4D Framework · Delegation #9",
    "the seeded instrument's provenance reads in words",
  );
  equal(
    JSON.stringify(conversation.dimensionWeights),
    JSON.stringify({ output: 45, prompt: 45, token_efficiency: 10 }),
    "the seeded Conversation Question carries the 45/45/10 default weights",
  );
  // #165: a seeded Conversation Question keeps the instrument its own seed
  // revision authored and stays Ready; the constant template is the default only
  // for a Question without an authored revision.
  const pilot = await reload(organizationId, "operations-fix-prioritisation-evidence");
  const pilotAuthored = loadQuestionRubricCatalogue(pilot.key);
  if (!pilotAuthored) throw new Error("The pilot Conversation's authored revision is required for the seed.");
  const pilotTemplateKeys = conversationInstrumentFromCatalogue(pilotAuthored).fields.map((field) => field.key);
  equal(
    pilot.fields.map((field) => field.key),
    pilotTemplateKeys,
    "the seeded pilot Conversation keeps its authored instrument, not the constant default",
  );
  equal(
    pilot.fields.map((field) => field.sourceRef),
    conversationInstrumentFromCatalogue(pilotAuthored).fields.map((field) => field.sourceRef),
    "the seeded pilot stores its authored plain-word provenance verbatim (#166)",
  );
  assert(
    pilotAuthored.fields.every((field) => !/4d-indicators@|(^|\+)(case-specific|self-designed)(\+|$)/.test(field.sourceRef ?? "")),
    "the retained Question's authored revision stores plain-word provenance (#166)",
  );
  assert(
    pilotAuthored.templateDeclared,
    "the authored revision declares its template the current way (#166)",
  );
  equal(pilot.fields.length, 14, "the pilot's authored revision carries 14 template fields");
  const pilotReady = checkReadiness(pilot, await getLatestValidation(organizationId, pilot.id));
  assert(pilotReady.status === "ready", `the seeded pilot Conversation stays Ready (got: ${pilotReady.reason})`);
  // The workbench read model (the Admin API GET) still shows that Question's own
  // stored instrument, not the constant default (#165).
  const pilotWorkbench = await buildConfigurationWorkbench(organizationId, pilot.key);
  equal(
    pilotWorkbench?.question.fields.map((field) => field.key),
    pilotTemplateKeys,
    "the seeded pilot Conversation's Scoring tab read model shows its own stored instrument",
  );

  const bankConversation = await reload(organizationId, "finance-meridian-renewal-negotiation");
  const bankAuthored = loadQuestionRubricCatalogue(bankConversation.key);
  if (!bankAuthored) throw new Error("The Meridian Conversation's authored revision is required for the seed.");
  equal(
    bankConversation.fields.map((field) => field.key),
    conversationInstrumentFromCatalogue(bankAuthored).fields.map((field) => field.key),
    "a seeded full-bank Conversation keeps its authored instrument",
  );
  equal(bankConversation.fields.length, 15, "the Meridian authored revision carries 15 template fields");
  const bankReady = checkReadiness(
    bankConversation,
    await getLatestValidation(organizationId, bankConversation.id),
  );
  assert(
    bankReady.status === "ready",
    `the seeded full-bank Conversation stays Ready (got: ${bankReady.reason})`,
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

async function testConfigurationFileContract(organizationId: number, admin: AuthIdentity): Promise<void> {
  console.log("exported configuration file contract and round trip (#208/#209)");
  const actor = { userId: admin.userId, name: admin.name };
  const question = await reload(organizationId, "sales-northwind-client-brief");
  const [latest] = await configurationHistory(organizationId, question.id);
  if (!latest) throw new Error("The seeded Conversation needs a configuration version.");
  const taskScopeFallback = deriveTaskScope(
    question.statement,
    latest.snapshot.configuration?.materials ?? [],
    question.materialAssets,
  );
  const build = () =>
    buildQuestionConfigFile({
      questionKey: question.key,
      questionType: question.type,
      version: latest.version,
      createdAt: latest.createdAt,
      actor: { userId: latest.actorUserId, name: latest.actorName },
      hashes: {
        configHash: latest.configHash,
        harnessHash: latest.harnessHash,
        materialHash: latest.materialHash,
      },
      snapshot: latest.snapshot,
    });
  const text = serialiseQuestionConfigFile(build());
  equal(serialiseQuestionConfigFile(build()), text, "the same saved version exports byte-identically");

  const parsed = parseQuestionConfigFile(text, {
    questionKey: question.key,
    questionType: question.type,
  });
  assert(parsed.ok, "an exported file re-imports cleanly");
  if (!parsed.ok) return;
  equal(parsed.file.format, QUESTION_CONFIG_FILE_FORMAT, "the file declares its format version");
  equal(parsed.file.questionKey, question.key, "the file names its Question");
  equal(parsed.file.questionType, question.type, "the file declares the fixed Question type");
  equal(parsed.file.version, latest.version, "the file carries the saved version number");
  equal(parsed.file.createdAt, latest.createdAt, "the file carries the saved-at time");
  equal(parsed.file.actor, { userId: latest.actorUserId, name: latest.actorName }, "the file carries its actor");
  equal(
    parsed.file.hashes,
    {
      configHash: latest.configHash,
      harnessHash: latest.harnessHash,
      materialHash: latest.materialHash,
    },
    "the file carries the three fingerprints",
  );
  equal(parsed.file.snapshot, latest.snapshot, "the file carries the immutable snapshot unchanged");
  equal(
    Object.keys(parsed.file).sort(),
    ["actor", "createdAt", "format", "hashes", "questionKey", "questionType", "snapshot", "version"],
    "the file declares only its contract fields",
  );
  equal(
    questionConfigFileName(question.key, latest.version),
    `${question.key}-config-v${latest.version}.json`,
    "the download filename is <key>-config-v<version>.json",
  );

  // The round trip through the real save contract: every authored value the file
  // carries is one the save path would write back unchanged.
  const snapshot = parsed.file.snapshot;
  const reimported = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: {
      functionId: question.functionId,
      title: question.title,
      type: snapshot.shell.type,
      statement: snapshot.shell.statement,
      desiredAnswer: question.desiredAnswer,
      timeLimitSeconds: snapshot.shell.timeLimitSeconds,
      nRuns: snapshot.shell.nRuns,
      dimensionWeights: snapshot.shell.dimensionWeights,
      capabilities: snapshot.shell.capabilities,
      maxAttempts: snapshot.shell.maxAttempts,
      unlimitedAttempts: snapshot.shell.unlimitedAttempts === true,
      attemptAggregation: snapshot.shell.attemptAggregation,
      fields: snapshot.shell.fields,
      options: snapshot.shell.options.map((option) => ({
        label: option.label,
        text: option.text,
        isCorrect: option.isCorrect,
      })),
      archived: question.archived,
    },
    configuration: snapshot.configuration,
  });
  assert(
    reimported.configurationVersion === question.configurationVersion &&
      reimported.configHash === question.configHash,
    "importing an exported file and saving it unchanged appends no version: every authored value round-trips",
  );

  // The editor mapping is the file→draft seam: every value the file carries must
  // arrive in the draft unchanged (the server-side round trip above proves the
  // save path agrees). This is the acceptance's editor round trip (#209).
  const mapped = importedConfigurationValues(parsed.file.snapshot, {
    taskScopeFallback,
  });
  equal(mapped.statement, latest.snapshot.shell.statement, "the imported statement reaches the editor");
  equal(
    mapped.timeMinutes,
    String(latest.snapshot.shell.timeLimitSeconds / 60),
    "the imported time limit reaches the editor",
  );
  equal(mapped.weights, latest.snapshot.shell.dimensionWeights, "the imported weights reach the editor");
  equal(mapped.capabilities, latest.snapshot.shell.capabilities, "the imported capabilities reach the editor");
  equal(mapped.maxAttempts, String(latest.snapshot.shell.maxAttempts), "the imported attempt maximum reaches the editor");
  equal(
    mapped.unlimitedAttempts,
    latest.snapshot.shell.unlimitedAttempts === true,
    "the imported Unlimited attempts value reaches the editor",
  );
  equal(mapped.attemptAggregation, latest.snapshot.shell.attemptAggregation, "the imported aggregation reaches the editor");
  equal(mapped.fields.length, latest.snapshot.shell.fields.length, "every imported rubric field reaches the editor");
  equal(
    mapped.fields.map((field) => [field.key, field.label, field.kind, field.target, field.weight]),
    latest.snapshot.shell.fields.map((field) => [field.key, field.label, field.kind, field.target, field.weight]),
    "the imported rubric field values match the file",
  );
  equal(
    mapped.options.map((option) => [option.label, option.text, option.isCorrect]),
    latest.snapshot.shell.options.map((option) => [option.label, option.text, option.isCorrect]),
    "the imported answer options match the file",
  );
  const storedConfiguration = latest.snapshot.configuration;
  if (storedConfiguration === null || mapped.agent === null) throw new Error("The Conversation needs an agent configuration.");
  equal(mapped.agent.modelId, storedConfiguration.harness.model.id, "the imported model reaches the editor");
  equal(
    mapped.agent.temperature,
    String(storedConfiguration.harness.model.temperature),
    "the imported Temperature reaches the editor",
  );
  equal(
    mapped.agent.topP,
    storedConfiguration.harness.model.topP === undefined ? "" : String(storedConfiguration.harness.model.topP),
    "the stored Top-p round-trips through import",
  );
  equal(
    mapped.agent.reasoningEffort,
    storedConfiguration.harness.model.reasoningEffort ?? "",
    "the stored reasoning effort round-trips through import",
  );
  equal(mapped.agent.systemPrompt, storedConfiguration.harness.systemPrompt ?? "", "the imported system prompt reaches the editor");
  equal(mapped.agent.agentName, storedConfiguration.agent.name, "the imported agent name reaches the editor");
  equal(
    mapped.agent.agentDescription,
    storedConfiguration.agent.description,
    "the imported agent description reaches the editor",
  );
  equal(
    mapped.agent.limits,
    limitsFormState(storedConfiguration.harness.limits),
    "the imported Limits form state matches the stored limits",
  );
  equal(
    mapped.agent.goalTouched,
    storedConfiguration.harness.limits.goalSessionTokens !== undefined,
    "an imported recorded Target token usage counts as authored",
  );
  equal(
    mapped.agent.guardrailModelId,
    storedConfiguration.guardrails.modelId ?? null,
    "the stored classification Model round-trips through import",
  );
  equal(
    mapped.agent.promptInjectionThreshold,
    String(storedConfiguration.guardrails.promptInjection.threshold),
    "the imported prompt-injection threshold reaches the editor",
  );
  equal(
    mapped.agent.taskRelevanceThreshold,
    String(storedConfiguration.guardrails.taskRelevance.threshold),
    "the imported relevance threshold reaches the editor",
  );
  equal(
    mapped.agent.taskRelevanceScope,
    storedConfiguration.guardrails.taskRelevance.taskScope?.trim() || taskScopeFallback,
    "the imported task-relevance statement (or the derived fallback) reaches the editor",
  );
  equal(mapped.agent.materials, storedConfiguration.materials, "the imported Materials match the file");
  equal(mapped.agent.testCases, storedConfiguration.testCases, "the imported Test Cases match the file");
  equal(
    mapped.agent.referenceTurns,
    (storedConfiguration.referenceConversation?.turns ?? []).map((turn) => ({ input: turn.input })),
    "the imported Reference conversation turns match the file",
  );

  const refuse = (candidate: unknown, pattern: RegExp, message: string, byteLength?: number): void => {
    const result = parseQuestionConfigFile(typeof candidate === "string" ? candidate : JSON.stringify(candidate), {
      questionKey: question.key,
      questionType: question.type,
      ...(byteLength === undefined ? {} : { byteLength }),
    });
    assert(!result.ok && pattern.test(result.error), message);
  };
  const file = JSON.parse(text) as Record<string, unknown>;
  refuse("this is not json", /not valid JSON/, "a non-JSON file is refused as unreadable JSON");
  refuse([], /not a PFE question configuration/, "a JSON array is refused as not a configuration file");
  refuse({ ...file, format: "pfe-question-config/2" }, /format version is not supported/, "a wrong format version is refused");
  refuse({ ...file, questionKey: "another-question" }, /belongs to Question "another-question"/, "a file from another Question is refused");
  refuse(
    { ...file, questionType: "open_ended" },
    /a Question's type is fixed at creation/,
    "a file of a different Question type is refused",
  );
  refuse({ ...file, version: 0 }, /valid configuration version/, "a missing version is refused");
  refuse({ ...file, actor: null }, /name the actor/, "a missing actor is refused");
  refuse({ ...file, hashes: {} }, /configuration fingerprints/, "missing fingerprints are refused");
  refuse(
    { ...file, snapshot: { ...(file.snapshot as Record<string, unknown>), shell: "nope" } },
    /question shell is not valid/,
    "a malformed question shell is refused",
  );
  refuse(
    { ...file, snapshot: { ...(file.snapshot as Record<string, unknown>), configuration: { harness: {} } } },
    /configuration document is not valid/,
    "a malformed configuration document is refused",
  );
  refuse(
    text,
    /larger than the 1 MB configuration-file limit/,
    "a file over the size limit is refused before parsing",
    QUESTION_CONFIG_FILE_MAX_BYTES + 1,
  );
  const withConfiguration = (configuration: unknown) => ({
    ...file,
    snapshot: {
      ...(file.snapshot as Record<string, unknown>),
      configuration,
    },
  });
  const validConfiguration = (storedConfiguration ??
    (file.snapshot as { configuration: unknown }).configuration) as unknown as Record<string, unknown>;
  refuse(
    withConfiguration({ ...validConfiguration, guardrails: {} }),
    /configuration document is not valid/,
    "a malformed guardrail policy is refused instead of crashing the editor",
  );
  refuse(
    withConfiguration({ ...validConfiguration, testCases: [1] }),
    /configuration document is not valid/,
    "a malformed Test Case is refused instead of crashing the editor",
  );
  refuse(
    withConfiguration({ ...validConfiguration, referenceConversation: { turns: "x" } }),
    /configuration document is not valid/,
    "a malformed Reference conversation is refused instead of crashing the editor",
  );
  refuse(
    withConfiguration({ ...validConfiguration, materials: [{}] }),
    /configuration document is not valid/,
    "a malformed Material Item is refused instead of crashing the editor",
  );

  equal(
    exportConfigUnavailableReason(null),
    "Save an instrument change once so the Question has a configuration version to export.",
    "Export config states why it is disabled when there is no saved version",
  );
  equal(exportConfigUnavailableReason(1), null, "Export config is available once a version exists");

  // The shared attachment convention sanitises the filename and sets nosniff.
  const hostile = attachmentResponse({
    body: "{}",
    filename: 'we"ird\nkey-café-config-v1.json',
    contentType: "application/json; charset=utf-8",
  });
  const disposition = hostile.headers.get("content-disposition") ?? "";
  assert(disposition.startsWith('attachment; filename="'), "a hostile filename is written as a quoted attachment name");
  assert(!/[\r\n]/.test(disposition), "a newline in the Question key cannot break the Content-Disposition header");
  assert(!disposition.includes('we"ird'), "a quote in the Question key cannot break the quoted filename");
  assert(disposition.includes("filename*=UTF-8''"), "the UTF-8 filename is percent-encoded");
  equal(
    hostile.headers.get("x-content-type-options"),
    "nosniff",
    "a JSON download carries the anti-sniffing header",
  );
  const cjk = attachmentResponse({
    body: "{}",
    filename: questionConfigFileName("問題-質問", 2),
    contentType: "application/json; charset=utf-8",
  });
  const cjkDisposition = cjk.headers.get("content-disposition") ?? "";
  assert(/^[\x20-\x7e]+$/.test(cjkDisposition), "a non-Latin-1 Question key still yields a valid latin-1 header value");
  assert(
    cjkDisposition.includes("filename*=UTF-8''%E5%95%8F%E9%A1%8C"),
    "the non-Latin-1 key is carried percent-encoded in filename*",
  );
}

async function testConfigurationFileExportRoute(organizationId: number, admin: AuthIdentity): Promise<void> {
  console.log("config export route (#208)");
  const question = await reload(organizationId, "sales-northwind-client-brief");
  const cookie = (await createSessionCookie(admin)).header;
  const invoke = async (sessionCookie: string | null, key: string): Promise<Response> =>
    exportConfigurationRoute(request("GET", `/api/admin/questions/${key}/configuration/export`, sessionCookie), {
      params: Promise.resolve({ key }),
    });

  const response = await invoke(cookie, question.key);
  assert(response.status === 200, "an admin downloads the saved configuration version");
  equal(
    response.headers.get("content-type"),
    "application/json; charset=utf-8",
    "the download carries a JSON content type",
  );
  equal(response.headers.get("x-content-type-options"), "nosniff", "the download carries nosniff");
  const savedVersion = question.configurationVersion;
  if (savedVersion === null) throw new Error("The exported Question must have a saved configuration version.");
  const disposition = response.headers.get("content-disposition") ?? "";
  assert(
    disposition.includes(`filename="${questionConfigFileName(question.key, savedVersion)}"`),
    "the attachment filename is <key>-config-v<version>.json",
  );
  const bodyText = await response.text();
  const parsed = parseQuestionConfigFile(bodyText, {
    questionKey: question.key,
    questionType: question.type,
  });
  assert(parsed.ok, "the downloaded body is the versioned configuration file");
  if (parsed.ok) {
    equal(parsed.file.version, question.configurationVersion, "the export carries the current saved version");
    equal(parsed.file.hashes.configHash, question.configHash, "the export carries the saved config hash");
  }
  const second = await (await invoke(cookie, question.key)).text();
  equal(second, bodyText, "two exports of the same version are byte-identical");

  const anonymous = await invoke(null, question.key);
  assert(anonymous.status === 401, "the export is 401 without a session");

  const functions = await listFunctions(organizationId);
  const account = await createEmployeeAccount(
    {
      organizationId,
      createdByUserId: admin.userId,
      name: "Configuration File Employee",
      email: "config.file.employee@hk.pwc.com",
      functionId: functions[0].id,
    },
    BASE,
    72,
  );
  const exchanged = await exchangeInvite(account.inviteToken, "employee-password-1");
  if (!exchanged.ok) throw new Error(`Could not exchange the employee invite: ${exchanged.code}`);
  const employeeCookie = (await createSessionCookie(exchanged.identity)).header;
  const nonAdmin = await invoke(employeeCookie, question.key);
  assert(nonAdmin.status === 403, "the export is refused for a non-Admin");

  process.env.OPERATOR_CONSOLE_ENABLED = "false";
  const flagOff = await invoke(cookie, question.key);
  process.env.OPERATOR_CONSOLE_ENABLED = "true";
  assert(flagOff.status === 404, "the operator flag is checked before the Admin role: flag off is a 404");

  const unknown = await invoke(cookie, "not-a-question-in-this-organization");
  assert(unknown.status === 404, "a key outside the Organization is a 404");
  // A Multiple Choice Question also has a saved version (its configuration
  // document is null), so its answer key and options export too; the no-version
  // branch is defensive and its disabled state is covered by the contract test.
  const multipleChoice = await reload(organizationId, "it-json-incident-extraction");
  const answerKey = await invoke(cookie, multipleChoice.key);
  const answerKeyText = await answerKey.text();
  const answerKeyFile = parseQuestionConfigFile(answerKeyText, {
    questionKey: multipleChoice.key,
    questionType: multipleChoice.type,
  });
  assert(answerKey.status === 200, "an answer-key Question exports a configuration file");
  assert(
    answerKeyFile.ok,
    `the answer-key file parses (${answerKeyFile.ok ? "ok" : answerKeyFile.error})`,
  );
  assert(
    answerKeyFile.ok && answerKeyFile.file.snapshot.configuration === null,
    "an answer-key Question exports its versioned shell with a null configuration document",
  );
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

  console.log("the saved shape normalises the always-on authoring rules (#181)");
  const conversationShape = await reload(organizationId, "sales-northwind-client-brief");
  const authoringConfiguration = configurationOf(conversationShape);
  const storedMaterial = authoringConfiguration.materials[0];
  if (!storedMaterial) throw new Error("The seeded Conversation has no Material Item to normalise.");
  authoringConfiguration.materials = [
    { ...storedMaterial, disclosure: { ...storedMaterial.disclosure, downloadable: false } },
  ];
  const normalised = await saveQuestionConfiguration(organizationId, conversationShape.key, actor, {
    shell: {
      ...shellOf(conversationShape),
      capabilities: { ...conversationShape.capabilities, branching: false },
    },
    configuration: authoringConfiguration,
  });
  assert(
    normalised.capabilities.branching === true,
    "a Conversation save normalises branching on: editing and retrying earlier messages is always available (#181)",
  );
  assert(
    normalised.configuration?.materials[0]?.disclosure.downloadable === true,
    "a saved Material Item always allows download: download is no longer a stored per-item choice (#181)",
  );
  assert(
    normalised.configurationVersion === conversationShape.configurationVersion,
    "normalising the two channels back to their stored values appends no configuration version",
  );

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
      dimensionWeights: { output: 0, prompt: 0, token_efficiency: 0 },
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
      configuration: { harness: { model: { id: "unapproved-model" } }, agent: {} },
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
  console.log("the detailed field editor and default library round-trip through the HTTP save");
  // A fresh Conversation Question: the Scoring tab's detailed edit (every authoring
  // column) plus one field selected from the documented default library goes
  // through the same HTTP seam the workbench uses, then reads back exactly.
  const libraryFunctions = await listFunctions(organizationId);
  const libraryQuestion = await createQuestion(
    organizationId,
    {
      functionId: libraryFunctions[0].id,
      title: "Library round-trip instrument",
      type: "conversation",
      statement: "This Question proves the detailed field editor and default-library save path end to end.",
      desiredAnswer: "",
      timeLimitSeconds: 600,
      nRuns: 1,
      dimensionWeights: defaultWeights("conversation"),
      fields: [],
      capabilities: { ...DEFAULT_CAPABILITIES, branching: true },
      configuration: defaultQuestionConfiguration({ type: "conversation" }) ?? undefined,
    },
    { actor },
  );
  const catalogue = conversationInstrumentCatalogue();
  assert(
    catalogue.instrumentVersion === "conversation-default@0.2" && catalogue.fields.length === 21,
    "the constant catalogue still ships all 21 documented fields for authoring, though Browse defaults now offers the 15-field global 4D library (#165, #188)",
  );
  const libraryField = catalogue.fields.find(
    (field) => field.template === false && field.dimension === "prompt",
  );
  assert(libraryField !== undefined, "the constant catalogue offers an opt-in field for the default library");
  const baseShell = shellOf(libraryQuestion);
  const editedDetailedFields = baseShell.fields.map((field, index) =>
    index === 0
      ? {
          ...field,
          label: "Clarifies the goal and the intended use",
          description: "The examinee states the goal and what the output will be used for before asking for work.",
          kind: "count_at_least" as const,
          target: 2,
          weight: 1.5,
          dimension: "output" as const,
          sourceRef: "self-designed+4d-indicators@2025#9",
        }
      : field,
  );
  const libraryRoundTripFields = libraryField
    ? [
        ...editedDetailedFields,
        {
          key: libraryField.key,
          label: libraryField.label,
          description: libraryField.description,
          kind: libraryField.kind,
          target: libraryField.target,
          weight: libraryField.weight,
          dimension: libraryField.dimension,
          sourceRef: libraryField.sourceRef,
          sortOrder: editedDetailedFields.length,
        },
      ]
    : editedDetailedFields;
  const roundTripSave = await workbenchPutRoute(
    request("PUT", `/api/admin/questions/${libraryQuestion.key}/configuration`, cookie, {
      question: { ...baseShell, fields: libraryRoundTripFields },
      configuration: configurationOf(libraryQuestion),
    }),
    { params: Promise.resolve({ key: libraryQuestion.key }) },
  );
  assert(roundTripSave.status === 200, "the HTTP save of a detailed edit plus a library field succeeds");
  const reread = await reload(organizationId, libraryQuestion.key);
  const edited = reread.fields.find((field) => field.key === baseShell.fields[0].key);
  assert(edited !== undefined, "the edited field survives the round-trip");
  if (edited) {
    equal(edited.label, "Clarifies the goal and the intended use", "the label round-trips");
    assert(
      edited.description.startsWith("The examinee states the goal and what the output"),
      "the judge instruction round-trips",
    );
    equal(edited.kind, "count_at_least", "the Kind round-trips");
    equal(edited.target, 2, "the target round-trips");
    equal(edited.weight, 1.5, "the field weight round-trips");
    equal(edited.dimension, "output", "the Dimension round-trips");
    equal(edited.elicitation, undefined, "the retired Applies-to declaration is never stored by a save");
    equal(edited.sourceRef, "self-designed+4d-indicators@2025#9", "the source reference round-trips");
  }
  if (libraryField) {
    const added = reread.fields.find((field) => field.key === libraryField.key);
    assert(added !== undefined, "the documented library field is appended to scoring");
    if (added) {
      equal(added.label, libraryField.label, "the library label is the catalogue's wording");
      equal(added.description, libraryField.description, "the library judge instruction is the catalogue's wording");
      equal(added.kind, libraryField.kind, "the library Kind is preserved");
      equal(added.target, libraryField.target, "the library target is preserved");
      equal(added.weight, libraryField.weight, "the library weight is preserved");
      equal(added.dimension, libraryField.dimension, "the library Dimension is preserved");
      equal(added.elicitation, undefined, "a library field stores no retired Applies-to declaration");
      equal(added.sourceRef, libraryField.sourceRef, "the library source reference is preserved");
    }
  }
  assert(
    reread.fields.length === libraryQuestion.fields.length + 1,
    "the round-trip adds exactly the selected documented field",
  );

  // The library-added field is an ordinary Rubric Field afterwards: a later
  // detailed edit to it must round-trip too.
  if (libraryField) {
    const editedLibraryFields = libraryRoundTripFields.map((field) =>
      field.key === libraryField.key
        ? {
            ...field,
            label: "Withholds unnecessary sensitive material",
            target: 5,
            weight: 2.5,
            sourceRef: "self-edited",
          }
        : field,
    );
    const libraryEditSave = await workbenchPutRoute(
      request("PUT", `/api/admin/questions/${libraryQuestion.key}/configuration`, cookie, {
        question: { ...baseShell, fields: editedLibraryFields },
        configuration: configurationOf(libraryQuestion),
      }),
      { params: Promise.resolve({ key: libraryQuestion.key }) },
    );
    assert(libraryEditSave.status === 200, "the later detailed edit of the library field saves");
    const rereadEdited = await reload(organizationId, libraryQuestion.key);
    const editedLibraryField = rereadEdited.fields.find((field) => field.key === libraryField.key);
    assert(editedLibraryField !== undefined, "the edited library field survives the round-trip");
    if (editedLibraryField) {
      equal(editedLibraryField.label, "Withholds unnecessary sensitive material", "the library field label edit round-trips");
      equal(editedLibraryField.target, 5, "the library field target edit round-trips");
      equal(editedLibraryField.weight, 2.5, "the library field weight edit round-trips");
      equal(editedLibraryField.sourceRef, "self-edited", "the library field provenance edit round-trips");
      equal(editedLibraryField.elicitation, undefined, "the later edit stores no retired declaration");
    }
  }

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
 * The Conversation instrument authoring contract (ADR-0036, #59; #164; #165): the
 * constant data-only default catalogue, its explicit template declaration, the
 * template fields' persistence into the configuration version/hash/snapshot, and
 * rollback.
 */
async function testConversationInstrument(organizationId: number, admin: AuthIdentity): Promise<void> {
  console.log("conversation instrument authoring (ADR-0036, #59)");
  const catalogue = loadDefaultConversationRubricCatalogue();
  equal(catalogue.fields.length, 21, "the default catalogue ships 21 fields as data");
  equal(catalogue.instrumentVersion, "conversation-default@0.2", "the catalogue carries its instrument version");
  assert(catalogue.templateDeclared, "the default catalogue declares its template explicitly (#164)");
  equal(
    catalogue.fields.filter((field) => field.template).length,
    13,
    "the catalogue declares 13 fields in the documented template",
  );
  equal(
    catalogue.fields.filter((field) => !field.template).length,
    8,
    "the 8 opt-in fields are outside the template",
  );
  const enabled = defaultEnabledInstrumentFields(catalogue);
  equal(enabled.length, 13, "the enabled default is the 13 template fields");
  equal(enabled.filter((field) => field.dimension === "prompt").length, 8, "8 prompt fields are in the template");
  equal(enabled.filter((field) => field.dimension === "output").length, 5, "5 output fields are in the template");
  assert(
    enabled.every((field) => field.elicitation === undefined),
    "a catalogue field carries no retired Applies-to declaration",
  );
  // #165: the default is the one constant template for every Question key.
  equal(
    conversationInstrumentDefaults().fields.map((field) => field.key),
    enabled.map((field) => field.key),
    "the default instrument is the constant catalogue's template, whatever the Question key",
  );
  const check = validateWeights("conversation", {
    output: 45,
    prompt: 45,
    token_efficiency: 10,
  });
  assert(check.ok, "the default 45/45/10 weights sum to 100");
  assert(
    !validateWeights("conversation", { output: 45, prompt: 45, token_efficiency: 9 }).ok,
    "Conversation weights that do not sum to 100 are refused",
  );

  const functions = await listFunctions(organizationId);
  const created = await createQuestion(
    organizationId,
    {
      title: "Conversation instrument authoring",
      functionId: functions[0].id,
      type: "conversation",
      statement: "This Question exists to prove the instrument's authoring contract end to end.",
      desiredAnswer: "",
      timeLimitSeconds: 600,
      nRuns: 1,
      dimensionWeights: defaultWeights("conversation"),
      fields: [],
      capabilities: { ...DEFAULT_CAPABILITIES, branching: true },
      configuration: defaultQuestionConfiguration({ type: "conversation" }) ?? undefined,
    },
    { actor: { userId: admin.userId, name: admin.name } },
  );
  equal(created.fields.length, 13, "a new Conversation Question starts from the enabled default instrument");
  equal(created.configurationVersion, 1, "the instrument is part of configuration version 1");
  equal(created.dimensionWeights.output, 45, "the default output weight is 45");
  equal(created.dimensionWeights.token_efficiency, 10, "the default Token Efficiency weight is 10");
  assert(
    created.fields.every((field) => field.elicitation === undefined && field.sourceRef !== null),
    "the seeded template fields carry provenance and no retired declaration",
  );
  assert(
    created.fields.every((field) => !/4d-indicators@|(^|\+)(case-specific|self-designed)(\+|$)/.test(field.sourceRef ?? "")),
    "a new Conversation Question stores its provenance in plain words (#166)",
  );

  // Reword + re-provenance one field: an instrument change appends a version and
  // changes the fingerprint.
  const shell = shellOf(created);
  const editedFields = created.fields.map((field, index) =>
    index === 0
      ? { ...field, label: "Clarifies the goal first", sourceRef: "self-designed" }
      : field,
  );
  const saved = await saveQuestionConfiguration(
    organizationId,
    created.key,
    { userId: admin.userId, name: admin.name },
    { shell: { ...shell, fields: editedFields }, configuration: configurationOf(created) },
  );
  equal(saved.configurationVersion, 2, "an instrument change appends a configuration version");
  assert(saved.configHash !== created.configHash, "the configuration hash covers the field edit");
  equal(saved.fields[0].elicitation, undefined, "the retired declaration is never stored on a save");
  equal(saved.fields[0].sourceRef, "self-designed", "the source reference persists");
  const versions = await listQuestionConfigurations(organizationId, created.id);
  equal(
    versions[0].snapshot.shell.fields[0].elicitation,
    undefined,
    "the immutable configuration snapshot authors no retired declaration",
  );
  assert(
    versions[0].snapshot.shell.fields[0].sourceRef === "self-designed",
    "the snapshot preserves the field's provenance",
  );

  // Field keys are immutable once an Attempt has been scored under them (ADR-0036).
  const employees = await listEmployees(organizationId);
  const scoredRuntime = created;
  const [scoredAttempt] = await getDb()
    .insert(attempts)
    .values({
      organizationId,
      questionId: created.id,
      employeeId: employees[0].id,
      status: "scored",
      rubricSnapshot: JSON.stringify({
        fields: [
          ...created.fields,
          {
            key: "del_extra",
            label: "Extra deliverable field",
            description: "A field only this later version carries.",
            kind: "boolean",
            target: 1,
            weight: 1,
            dimension: "output",
            sourceRef: "case-specific",
            sortOrder: created.fields.length,
          },
        ],
      }),
      maxAttempts: 1,
      attemptAggregation: "highest",
      createdAt: new Date().toISOString(),
    })
    .returning({ id: attempts.id });
  const withoutAField = {
    ...shell,
    fields: editedFields.slice(1),
  };
  let immutabilityError = "";
  try {
    await saveQuestionConfiguration(
      organizationId,
      created.key,
      { userId: admin.userId, name: admin.name },
      { shell: withoutAField, configuration: configurationOf(scoredRuntime) },
    );
  } catch (error) {
    immutabilityError = (error as Error).message;
  }
  assert(
    immutabilityError.includes("cannot be removed or renamed") &&
      immutabilityError.includes(editedFields[0].key),
    "a save that drops a key a stored Attempt was scored under is refused with a clear error",
  );
  let rollbackImmutabilityError = "";
  try {
    await rollbackQuestionConfiguration(organizationId, created.id, 1, {
      userId: admin.userId,
      name: admin.name,
    });
  } catch (error) {
    rollbackImmutabilityError = (error as Error).message;
  }
  assert(
    rollbackImmutabilityError.includes("predates Field key") &&
      rollbackImmutabilityError.includes("del_extra"),
    "a rollback that would drop a scored key is refused with a clear error",
  );
  await getDb().delete(attempts).where(eq(attempts.id, scoredAttempt.id));

  // A legacy field with null/absent instrument columns hashes exactly as it did
  // before the columns existed, so an Open-Ended certificate is not invalidated.
  const legacyShell = {
    ...shellOf(created),
    type: "open_ended" as const,
    options: [],
    fields: [
      {
        key: "legacy_field",
        label: "Legacy",
        description: "A field authored before the instrument columns existed.",
        kind: "boolean" as const,
        target: 1,
        weight: 1,
        dimension: "output" as const,
        sortOrder: 0,
      },
    ],
  };
  const withNulls = {
    ...legacyShell,
    fields: legacyShell.fields.map((field) => ({ ...field, elicitation: null, sourceRef: null })),
  } as unknown as QuestionInstrumentShell;
  const legacyShellForHash = legacyShell as unknown as QuestionInstrumentShell;
  equal(
    computeConfigurationHash(legacyShellForHash, "open_ended", null),
    computeConfigurationHash(withNulls, "open_ended", null),
    "legacy null instrument columns leave the configuration hash unchanged",
  );
  assert(
    computeConfigurationHash({ ...shellOf(created), options: [], fields: editedFields } as unknown as QuestionInstrumentShell, "conversation", configurationOf(created)) !==
      computeConfigurationHash({ ...shellOf(created), options: [], fields: created.fields } as unknown as QuestionInstrumentShell, "conversation", configurationOf(created)),
    "changing a Conversation instrument field changes the hash",
  );

  // A historical snapshot that still carries the retired Applies-to declaration
  // (#164) loads and renders: the value stays verbatim in stored history, but the
  // resolved copy and the live Question never expose it.
  const latestSnapshotRows = await getDb()
    .select()
    .from(questionConfigurations)
    .where(eq(questionConfigurations.questionId, created.id))
    .orderBy(desc(questionConfigurations.version))
    .limit(1);
  const storedSnapshot = JSON.parse(latestSnapshotRows[0].snapshotJson) as QuestionConfigurationSnapshot;
  await getDb()
    .update(questionConfigurations)
    .set({
      snapshotJson: JSON.stringify({
        ...storedSnapshot,
        shell: {
          ...storedSnapshot.shell,
          fields: storedSnapshot.shell.fields.map((field) => ({ ...field, elicitation: "conditional" })),
        },
      }),
    })
    .where(eq(questionConfigurations.id, latestSnapshotRows[0].id));
  const legacyHistory = await listQuestionConfigurations(organizationId, created.id);
  const legacyField = legacyHistory[0].snapshot.shell.fields[0];
  assert(
    legacyField !== undefined &&
      legacyField.label === "Clarifies the goal first" &&
      !("elicitation" in legacyField),
    "a historical snapshot that carries the retired Applies-to value still loads and renders without it",
  );
  const legacyQuestion = await getQuestionByKey(organizationId, created.key);
  assert(
    legacyQuestion !== null &&
      legacyQuestion.fields.length === 13 &&
      legacyQuestion.fields.every((field) => !("elicitation" in field)),
    "the live Question never reads the retired value from historical history",
  );

  // Rollback restores the instrument from a snapshot as a new version.
  const rolled = await rollbackQuestionConfiguration(organizationId, created.id, 1, {
    userId: admin.userId,
    name: admin.name,
  });
  equal(rolled.configurationVersion, 3, "rollback appends a new version");
  equal(rolled.fields[0].elicitation, undefined, "rollback restores the instrument without the retired declaration");
  equal(rolled.fields[0].label, created.fields[0].label, "rollback restores the field's wording");
}

/**
 * The Conversation default is one constant template (#165): no authoring path may
 * resolve a per-Question `questions/<key>/rubric.json` as a default. A fresh
 * Organization lets the test create a Question whose key collides with a seeded
 * authored revision, through the same `createQuestion` write path the Admin API
 * uses (POST /api/questions), and prove it receives the constant template.
 */
async function testConstantConversationDefault(): Promise<void> {
  console.log("constant Conversation default for a colliding Question key (#165)");
  const authoredKey = "finance-meridian-renewal-negotiation";
  const authored = loadQuestionRubricCatalogue(authoredKey);
  if (!authored) throw new Error(`The ${authoredKey} seed revision is required for the collision test.`);
  const authoredInstrument = conversationInstrumentFromCatalogue(authored);
  equal(authoredInstrument.fields.length, 15, "the colliding key has a committed 15-field seed-authored revision");
  const constant = conversationInstrumentDefaults();
  equal(constant.fields.length, 13, "the constant default template has 13 fields");

  const slug = "constant-default-collision";
  const [organization] = await getDb()
    .insert(organizations)
    .values({ slug, name: "Constant default collision", createdAt: new Date().toISOString() })
    .returning({ id: organizations.id });
  const functionId = await insertFunction(organization.id, "operations", "Operations", 1);
  const collided = await createQuestion(
    organization.id,
    {
      key: authoredKey,
      functionId,
      title: "A new Question whose key collides with a seeded revision",
      type: "conversation",
      statement: "The constant default template must apply whatever the Question key.",
      desiredAnswer: "",
      timeLimitSeconds: 600,
      nRuns: 1,
      dimensionWeights: defaultWeights("conversation"),
      fields: [],
      capabilities: { ...DEFAULT_CAPABILITIES, branching: true },
      configuration: defaultQuestionConfiguration({ type: "conversation" }) ?? undefined,
    },
    { actor: { userId: null, name: "Admin API" } },
  );
  equal(collided.key, authoredKey, "the new Question's key is the one with a committed seed revision on disk");
  equal(collided.fields.length, 13, "a colliding Question key still receives the constant 13-field template");
  equal(
    collided.fields.map((field) => field.key),
    constant.fields.map((field) => field.key),
    "the colliding Question's instrument is field-for-field the constant template",
  );
  assert(
    !collided.fields.some((field) => field.key === "conv_sensitive_data"),
    "the authored revision's extra field is not applied as a default",
  );
  equal(
    collided.dimensionWeights,
    { output: 45, prompt: 45, token_efficiency: 10 },
    "the colliding Question keeps the constant template's dimension weights",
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
  const titleContext = {
    available: ["Vendor policy", "Renewal offer"],
    known: ["Vendor policy", "Renewal offer", "Out of context"],
    availableAliases: ["material_1", "material_2"],
  };
  equal(
    conversationTemplateVariables(titleContext),
    ["questionContext", "materials", "Vendor policy", "Renewal offer"],
    "the chips offer the reserved variables and the Material titles, never the hidden aliases (#215)",
  );
  equal(
    conversationTemplateContract("Ref {{Vendor policy}}", titleContext).unknown,
    [],
    "an in-context Material title validates",
  );
  equal(
    conversationTemplateContract("Ref {{material_1}}", titleContext).unknown,
    [],
    "a saved legacy alias of an in-context item still validates",
  );
  const unavailable = conversationTemplateContract("Ref {{Out of context}}", titleContext);
  equal(
    unavailable.unavailableMaterials,
    ["Out of context"],
    "a known title outside the Agent's context is an unavailable material",
  );
  assert(
    (conversationTemplateError(unavailable) ?? "").includes(
      "Available: {{Vendor policy}}, {{Renewal offer}}.",
    ),
    "an unavailable Material reference lists the title identifiers the author can use",
  );
  equal(
    conversationTemplateError(conversationTemplateContract("Ref {{Nope}}", titleContext)),
    "Unknown template variable {{Nope}}. Supported: {{questionContext}}, {{materials}}, {{Vendor policy}}, {{Renewal offer}}.",
    "an unknown variable lists the reserved variables and the available titles",
  );
  assert(
    !conversationTemplateVariables(titleContext).includes("material_1"),
    "the hidden legacy alias is never offered or listed as available",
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

  // Chip insertion at the caret (#109): no browser involved — the workbench calls
  // this pure seam with the textarea's last known selection.
  console.log("Template-variable insertion (#109)");
  equal(templateVariableSnippet("material_2"), "{{material_2}}", "a chip inserts the exact {{name}} snippet");
  equal(
    insertTemplateVariable("Lead with {{materials}}.", "material_1", { start: 10, end: 10 }),
    { text: "Lead with {{material_1}}{{materials}}.", caret: 24 },
    "a caret mid-text inserts at the caret and leaves the rest intact",
  );
  equal(
    insertTemplateVariable("Summarise {{materials}}.", "questionContext", { start: 10, end: 23 }),
    { text: "Summarise {{questionContext}}.", caret: 29 },
    "a selection is replaced by the snippet",
  );
  equal(
    insertTemplateVariable("Summary: ", "materials", null),
    { text: "Summary: {{materials}}", caret: 22 },
    "a click before the field was ever focused appends at the end",
  );
  equal(
    insertTemplateVariable("", "materials", { start: 0, end: 0 }),
    { text: "{{materials}}", caret: 13 },
    "an empty prompt receives the snippet at position zero",
  );
  equal(
    insertTemplateVariable("abcdef", "materials", { start: 8, end: 12 }),
    { text: "abcdef{{materials}}", caret: 19 },
    "a stale out-of-bounds selection clamps to the text end",
  );
  equal(
    insertTemplateVariable("abcdef", "materials", { start: 4, end: 1 }),
    { text: "a{{materials}}ef", caret: 14 },
    "a reversed selection replaces the intended range in order",
  );
  equal(
    insertTemplateVariable("Use ", "material_1", { start: 4, end: 4 }).text,
    "Use {{material_1}}",
    "the inserted snippet has clean boundaries against the surrounding text",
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

async function testReferenceConversationAuthoring(organizationId: number, admin: AuthIdentity): Promise<void> {
  console.log("Reference Conversation authoring: Turn order is a real edit (#130)");
  const actor = { userId: admin.userId, name: admin.name };
  const before = await reload(organizationId, "sales-northwind-client-brief");
  const configuration = configurationOf(before);
  const reference = configuration.referenceConversation;
  if (!reference || reference.turns.length < 2) throw new Error("The seeded Reference Conversation needs two Turns.");
  const originalInputs = reference.turns.map((turn) => turn.input);
  // Move the first Turn to the end: the saved order is what the replay executes.
  const reordered = [...reference.turns.slice(1), reference.turns[0]];
  configuration.referenceConversation = { ...reference, turns: reordered };
  const saved = await saveQuestionConfiguration(organizationId, before.key, actor, {
    shell: shellOf(before),
    configuration,
  });
  assert(
    saved.configurationVersion === (before.configurationVersion ?? 0) + 1,
    "reordering the Reference Conversation appends a configuration version",
  );
  assert(saved.configHash !== before.configHash, "reordering the Reference Conversation changes the configuration hash");
  const reloaded = await reload(organizationId, before.key);
  equal(
    reloaded.configuration?.referenceConversation?.turns.map((turn) => turn.input),
    [...originalInputs.slice(1), originalInputs[0]],
    "the saved Turn order persists",
  );
  equal(
    reloaded.material?.goldenScript?.turns.map((turn) => turn.input),
    [...originalInputs.slice(1), originalInputs[0]],
    "the derived replay and its expectations follow the saved Turn order",
  );
  assert(
    reloaded.configuration?.referenceConversation?.turns.every((turn) => !("label" in turn)) === true,
    "a new save stores no per-Turn label (#198)",
  );
  assert(
    reloaded.material?.goldenScript?.turns.every((turn) => !("label" in turn)) === true,
    "the derived replay carries no authored Turn label, so Validation cases fall back to Turn N (#198)",
  );
  const derivedReplay = referenceConversationToScript(reloaded.configuration?.referenceConversation ?? null, 1);
  equal(
    derivedReplay?.turns.map((turn) => turn.input),
    [...originalInputs.slice(1), originalInputs[0]],
    "the derived replay follows the saved Turn inputs",
  );
  // A legacy stored label injected into the save payload is tolerated by the
  // parser and dropped, so the stored document re-saves label-free without a new
  // configuration version (the label is outside the fingerprint).
  const labelled = {
    ...configuration,
    referenceConversation: configuration.referenceConversation
      ? {
          ...configuration.referenceConversation,
          turns: configuration.referenceConversation.turns.map((turn, index) =>
            index === 0 ? { ...turn, label: "Legacy Turn label" } : turn,
          ),
        }
      : null,
  } as unknown as QuestionConfigurationDocument;
  const savedLabelled = await saveQuestionConfiguration(organizationId, before.key, actor, {
    shell: shellOf(reloaded),
    configuration: labelled,
  });
  equal(savedLabelled.configHash, saved.configHash, "the retired Turn label is outside the fingerprint");
  equal(
    savedLabelled.configurationVersion,
    saved.configurationVersion,
    "re-saving a legacy Turn label appends no configuration version",
  );
  const reloadedLabelled = await reload(organizationId, before.key);
  assert(
    reloadedLabelled.configuration?.referenceConversation?.turns.every((turn) => !("label" in turn)) === true,
    "a legacy stored Turn label is dropped on re-save",
  );
  const ready = checkReadiness(saved, await getLatestValidation(organizationId, saved.id));
  equal(ready.status, "not_ready", "a Turn reorder drops the Question out of Ready for revalidation");
}

/**
 * The Goal token usage (ADR-0044): an authored instrument input beside the
 * Session token limit. It participates in the hash and versioning, refuses a
 * target above the cap with the shared machine-readable reason, and keeps a
 * Question that records none behaviourally identical to before.
 */
async function testTokenGoals(organizationId: number, admin: AuthIdentity): Promise<void> {
  console.log("the Goal token usage is an authored instrument input (ADR-0044)");
  const actor = { userId: admin.userId, name: admin.name };
  const cookie = (await createSessionCookie(admin)).header;
  const question = await reload(organizationId, "operations-forecast-handover-audit");
  const limits = question.configuration?.harness.limits;
  if (!limits) throw new Error("The seeded Open-Ended Question has no harness limits.");
  const limit = limits.maxSessionTokens;
  equal(limits.goalSessionTokens, undefined, "the seeded Question records no goal of its own");
  equal(
    resolveTokenGoals(limits),
    { sessionTokenLimit: limit, goalSessionTokens: limit, goalRecorded: false },
    "a Question with no recorded goal resolves its goal to the Session token limit, exactly as before",
  );

  const goal = Math.max(1, Math.floor(limit / 2));
  const withGoal = configurationOf(question);
  withGoal.harness.limits.goalSessionTokens = goal;
  const saved = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: shellOf(question),
    configuration: withGoal,
  });
  assert(
    saved.configurationVersion === (question.configurationVersion ?? 0) + 1,
    "authoring a goal appends a configuration version",
  );
  assert(saved.configHash !== question.configHash, "the goal participates in the configuration hash");
  assert(
    saved.material?.harnessHash !== question.material?.harnessHash,
    "the goal participates in the harness hash, so Ready drops",
  );
  equal(saved.configuration?.harness.limits.goalSessionTokens, goal, "the goal round-trips through the stored configuration");
  const ready = checkReadiness(saved, await getLatestValidation(organizationId, saved.id));
  equal(ready.status, "not_ready", "a goal edit drops the Question out of Ready");
  assert(ready.reason.includes("Needs revalidation"), `the Not Ready reason is the existing one (got: ${ready.reason})`);

  const settled = await reload(organizationId, question.key);
  const repeat = await saveQuestionConfiguration(organizationId, settled.key, actor, {
    shell: shellOf(settled),
    configuration: configurationOf(settled),
  });
  assert(
    repeat.configurationVersion === settled.configurationVersion && repeat.configHash === settled.configHash,
    "saving the same goal again appends no version",
  );

  console.log("an explicit goal equal to the Session token limit is still an instrument input (#144)");
  const beforeAtLimit = await reload(organizationId, question.key);
  const atLimitConfiguration = configurationOf(beforeAtLimit);
  atLimitConfiguration.harness.limits.goalSessionTokens = atLimitConfiguration.harness.limits.maxSessionTokens;
  const atLimitSaved = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: shellOf(beforeAtLimit),
    configuration: atLimitConfiguration,
  });
  assert(
    atLimitSaved.configurationVersion === (beforeAtLimit.configurationVersion ?? 0) + 1,
    "authoring an explicit goal equal to the cap appends a configuration version",
  );
  assert(
    atLimitSaved.configHash !== beforeAtLimit.configHash,
    "an explicit goal equal to the cap changes the configuration hash (absence and presence differ)",
  );
  equal(
    atLimitSaved.configuration?.harness.limits.goalSessionTokens,
    atLimitConfiguration.harness.limits.maxSessionTokens,
    "the explicit goal equal to the cap round-trips through the stored configuration",
  );
  const atLimitReady = checkReadiness(atLimitSaved, await getLatestValidation(organizationId, atLimitSaved.id));
  equal(atLimitReady.status, "not_ready", "an explicit goal equal to the cap drops the Question out of Ready");

  console.log("an unreachable goal is refused on save and the Ready gate");
  const unreachable = configurationOf(await reload(organizationId, question.key));
  unreachable.harness.limits.goalSessionTokens = limit + 1;
  const serviceError = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: shellOf(await reload(organizationId, question.key)),
    configuration: unreachable,
  }).then(
    () => null,
    (error: unknown) => error,
  );
  assert(
    serviceError instanceof ConfigurationSaveError && serviceError.code === "INVALID_CONFIGURATION",
    "a goal larger than the Session token limit is an INVALID_CONFIGURATION",
  );
  assert(
    (serviceError as Error | null)?.message.includes("must not exceed") === true,
    "the refusal names the goal/limit relationship, not a generic failure",
  );
  const current = await reload(organizationId, question.key);
  const badConfiguration = configurationOf(current);
  badConfiguration.harness.limits.goalSessionTokens = limit + 1;
  const badResponse = await workbenchPutRoute(
    request("PUT", `/api/admin/questions/${current.key}/configuration`, cookie, {
      question: shellOf(current),
      configuration: badConfiguration,
    }),
    { params: Promise.resolve({ key: current.key }) },
  );
  const badBody = await body<{ ok: boolean; code: string; error: string }>(badResponse);
  assert(
    badResponse.status === 422 &&
      badBody.code === "INVALID_INPUT" &&
      badBody.error.includes("must not exceed") &&
      /target token usage/i.test(badBody.error),
    `the API refuses an unreachable goal with the machine-readable reason (got ${badResponse.status} ${badBody.code}: ${badBody.error})`,
  );
  const afterRefusal = await reload(organizationId, question.key);
  equal(afterRefusal.configurationVersion, current.configurationVersion, "a refused save stores nothing");
  equal(
    afterRefusal.configuration?.harness.limits.goalSessionTokens,
    current.configuration?.harness.limits.goalSessionTokens,
    "a refused save leaves the stored goal untouched",
  );

  console.log("the Ready check refuses a stored unreachable goal even if a direct write bypassed the save");
  const storedLimits = afterRefusal.configuration?.harness.limits;
  if (!storedLimits) throw new Error("The stored harness limits are missing.");
  const bypassed = await updateQuestion(
    organizationId,
    afterRefusal.key,
    {
      configuration: {
        ...configurationOf(afterRefusal),
        harness: {
          ...configurationOf(afterRefusal).harness,
          limits: { ...storedLimits, goalSessionTokens: limit + 1 },
        },
      },
    },
    { actor },
  );
  const readyGate = checkReadiness(bypassed, await getLatestValidation(organizationId, bypassed.id));
  equal(readyGate.status, "not_ready", "a stored goal larger than the Session token limit keeps the Question Not Ready");
  assert(
    readyGate.reason.includes("must not exceed") && /target token usage/i.test(readyGate.reason),
    `the Ready reason is the shared goal/limit refusal (got: ${readyGate.reason})`,
  );
}

async function main(): Promise<void> {
  console.log("Database-backed question configuration test (ticket #27, Phase 3)\n");
  process.env.OPERATOR_CONSOLE_ENABLED = "true";
  testTemplateContract();
  const { databaseName } = await resetTestDatabase();
  console.log(`Test database "${databaseName}"\n`);
  await runMigrations();
  const summary = await seedDemoData({ profile: "full" });
  const organizationId = summary.organization.id;
  const admin = (await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD)) as AuthIdentity;
  await testSeedMigration(organizationId);
  await testHttpBoundary(organizationId, admin);
  await testConfigurationFileContract(organizationId, admin);
  await testConfigurationFileExportRoute(organizationId, admin);
  await testSaveSemantics(organizationId, admin);
  await testTokenGoals(organizationId, admin);
  await testTypeChangeAndNewQuestion(organizationId, admin);
  await testConversationInstrument(organizationId, admin);
  await testConstantConversationDefault();
  await testReferenceConversationAuthoring(organizationId, admin);
  await closeDb();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch(async (error) => {
  console.error(`\n✗ ${error instanceof Error ? (error.stack ?? error.message) : error}`);
  await closeDb().catch(() => undefined);
  process.exit(1);
});
