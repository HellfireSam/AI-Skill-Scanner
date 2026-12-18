/**
 * Database-backed question configuration test (ticket #27, Phase 3).
 *
 * Proves against real Postgres and the offline seed:
 *
 * - the seeded developer material is migrated into configuration **version 1**
 *   with the seed actor, and the runtime resolves the same harness, Test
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
import { GET as workbenchGetRoute, PUT as workbenchPutRoute } from "../src/app/api/admin/questions/[key]/configuration/route";
import { GET as exportConfigurationRoute } from "../src/app/api/admin/questions/[key]/configuration/export/route";
import { GET as exportAssessmentConfigRoute } from "../src/app/api/admin/assessments/[id]/configuration/export/route";
import { POST as importAssessmentConfigRoute } from "../src/app/api/admin/assessments/import/route";
import { POST as createQuestionRoute } from "../src/app/api/questions/route";
import { POST as createAssessmentQuestionRoute } from "../src/app/api/admin/assessments/[id]/questions/route";
import { PATCH as patchQuestionRoute } from "../src/app/api/questions/[key]/route";
import { createAssessment, getAssessment, updateAssessmentDraft } from "../src/lib/assessment-repository";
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
import { FIXED_CONVERSATION_KEYS, fixedConversationFields } from "../src/lib/conversation-fixed-rubrics";
import { DEFAULT_ORDERING_ITEM_COUNT } from "../src/lib/ordering";
import {
  defaultPromptFields,
  defaultWeights,
  limitsFormState,
  referencePromptFromConfiguration,
} from "../src/lib/question-config";
import { importedConfigurationValues } from "../src/lib/question-draft";
import { attachmentResponse } from "../src/lib/download-response";
import { buildQuestionConfigAssets } from "../src/lib/question-config-assets";
import {
  ASSESSMENT_CONFIG_FILE_FORMAT,
  ASSESSMENT_CONFIG_FILE_MAX_BYTES,
  assessmentConfigFileName,
  buildAssessmentConfigFile,
  parseAssessmentConfigFile,
  serialiseAssessmentConfigFile,
} from "../src/lib/assessment-config-file";
import { getObjectStorage } from "../src/lib/storage";
import {
  QUESTION_CONFIG_FILE_FORMAT,
  QUESTION_CONFIG_FILE_LEGACY_FORMAT,
  QUESTION_CONFIG_FILE_MAX_BYTES,
  buildQuestionConfigFile,
  exportConfigUnavailableReason,
  parseQuestionConfigFile,
  questionConfigFileName,
  serialiseQuestionConfigFile,
} from "../src/lib/question-config-file";
import { sha256Bytes } from "../src/lib/hash";
import { checkReadiness, materialGate } from "../src/lib/readiness";
import {
  createQuestion,
  getLatestValidation,
  getQuestionByKey,
  getQuestionAssetsByIds,
  insertFunction,
  listEmployees,
  listFunctions,
  listQuestionConfigurations,
  updateQuestion,
} from "../src/lib/repository";
import { DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
import { getDb } from "../src/lib/db/client";
import { attempts, organizations, questionConfigurations } from "../src/lib/db/schema";
import type {
  QuestionConfigurationDocument,
  QuestionConfigurationSnapshot,
  QuestionInstrumentShell,
  QuestionRecord,
} from "../src/lib/types";
import { DEFAULT_CAPABILITIES, type RubricField } from "../src/lib/types";
import { desc, eq } from "drizzle-orm";
import { case as testCase, suite, assert, equal, database } from "../tests/harness/index";

suite("configuration", () => {


const BASE = "http://127.0.0.1:3100";

function request(method: "GET" | "PUT" | "POST" | "PATCH", path: string, cookie: string | null, body?: unknown): Request {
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
    unlimitedAttempts: question.unlimitedAttempts,
    attemptAggregation: question.attemptAggregation,
    fields: question.fields,
    ...(question.type === "multiple_choice" || question.type === "ordering"
      ? {
          options: question.options.map((option) => ({
            label: option.label,
            text: option.text,
            isCorrect: option.isCorrect,
          })),
        }
      : {}),
    rationale: question.rationale ?? "",
    allowCopy: question.allowCopy,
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

/** Builds a v2 configuration file for a saved version, embedding its Assets (#426). */
async function buildConfigFileFor(
  organizationId: number,
  question: QuestionRecord,
  latest: NonNullable<Awaited<ReturnType<typeof configurationHistory>>[number]>,
  questionId: number = question.id,
) {
  const assets = await buildQuestionConfigAssets(organizationId, questionId, latest.snapshot);
  return buildQuestionConfigFile({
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
    assets,
  });
}

async function testSeedMigration(organizationId: number): Promise<void> {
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
  assert(versions.length === 1 && versions[0].actorName === "Initial setup", "version 1 records the migration actor");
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
  // #281/#284: the fixed five Conversation rubrics plus the seeded demo's one
  // authored Deliverable row; the Deliverable dimension has no platform default.
  equal(conversation.fields.length, 6, "the seeded Conversation Question carries the fixed five plus one Deliverable row");
  equal(
    conversation.fields.filter((field) => field.dimension === "prompt").map((field) => field.key),
    [...FIXED_CONVERSATION_KEYS],
    "the default instrument enables exactly the five fixed Conversation rubrics",
  );
  equal(
    conversation.fields.filter((field) => field.dimension === "output").map((field) => field.key),
    ["del_delivers_response"],
    "the seeded demo authors one Deliverable field for the frozen legacy Question",
  );
  assert(
    conversation.fields.every((field) => !("elicitation" in field) && !("sourceRef" in field)),
    "the seeded instrument never authors the retired Applies-to or source-reference fields (#387)",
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
  const pilotAuthoredOutput = conversationInstrumentFromCatalogue(pilotAuthored).fields.filter(
    (field) => field.dimension === "output",
  );
  const pilotTemplateKeys = [...FIXED_CONVERSATION_KEYS, ...pilotAuthoredOutput.map((field) => field.key)];
  equal(
    pilot.fields.map((field) => field.key),
    pilotTemplateKeys,
    "the seeded pilot Conversation keeps its authored Deliverable rows under the fixed prompt rubrics",
  );
  assert(
    pilot.fields.every((field) => !("sourceRef" in field)) &&
      pilotAuthored.fields.every((field) => !("sourceRef" in field)),
    "the seeded pilot and its authored revision store no retired source reference (#387)",
  );
  assert(
    pilotAuthored.templateDeclared,
    "the authored revision declares its template the current way (#166)",
  );
  equal(
    pilot.fields.length,
    FIXED_CONVERSATION_KEYS.length + pilotAuthoredOutput.length,
    "the pilot carries the fixed five plus its authored Deliverable template rows",
  );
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
  const bankAuthoredOutput = conversationInstrumentFromCatalogue(bankAuthored).fields.filter(
    (field) => field.dimension === "output",
  );
  equal(
    bankConversation.fields.map((field) => field.key),
    [...FIXED_CONVERSATION_KEYS, ...bankAuthoredOutput.map((field) => field.key)],
    "a seeded full-bank Conversation keeps its authored Deliverable rows under the fixed prompt rubrics",
  );
  equal(
    bankConversation.fields.length,
    FIXED_CONVERSATION_KEYS.length + bankAuthoredOutput.length,
    "the Meridian bank Question carries the fixed five plus its five authored Deliverable rows",
  );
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
  const flagOff = await workbenchGetRoute(
    request("GET", `/api/admin/questions/${question.key}/configuration`, cookie),
    { params: Promise.resolve({ key: question.key }) },
  );
  process.env.OPERATOR_CONSOLE_ENABLED = "true";
  assert(
    flagOff.status === 200,
    "the operator flag no longer gates Question authoring: an Admin reads the workbench with the flag off (#395)",
  );
}

async function testConfigurationFileContract(organizationId: number, admin: AuthIdentity): Promise<void> {
  const actor = { userId: admin.userId, name: admin.name };
  const question = await reload(organizationId, "sales-northwind-client-brief");
  const [latest] = await configurationHistory(organizationId, question.id);
  if (!latest) throw new Error("The seeded Conversation needs a configuration version.");
  const taskScopeFallback = deriveTaskScope(
    question.statement,
    latest.snapshot.configuration?.materials ?? [],
    question.materialAssets,
  );
  const build = () => buildConfigFileFor(organizationId, question, latest);
  const text = serialiseQuestionConfigFile(await build());
  equal(serialiseQuestionConfigFile(await build()), text, "the same saved version exports byte-identically");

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
    ["actor", "assets", "createdAt", "format", "hashes", "questionKey", "questionType", "snapshot", "version"],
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
  // #291: the committed seed stores its Materials as legacy inline text items, so
  // the first import converts them on save (exactly one legitimate version).
  // Importing the resulting snapshot again must be a no-op: every authored value
  // round-trips.
  const hadLegacyTextMaterials = question.materials.some((item) => item.kind === "text");
  assert(
    reimported.configurationVersion !== null &&
      reimported.materials.every((item) => item.kind === "file") &&
      (hadLegacyTextMaterials
        ? reimported.configurationVersion === (question.configurationVersion ?? 0) + 1
        : reimported.configurationVersion === question.configurationVersion),
    hadLegacyTextMaterials
      ? "the first import converts the legacy text Materials into file Assets in exactly one new version"
      : "the first import appends no version: every authored value round-trips",
  );
  const [latestReimport] = await configurationHistory(organizationId, reimported.id);
  if (!latestReimport) throw new Error("The re-imported Question has no configuration version.");
  const secondReimport = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: {
      functionId: question.functionId,
      title: question.title,
      type: latestReimport.snapshot.shell.type,
      statement: latestReimport.snapshot.shell.statement,
      desiredAnswer: question.desiredAnswer,
      timeLimitSeconds: latestReimport.snapshot.shell.timeLimitSeconds,
      nRuns: latestReimport.snapshot.shell.nRuns,
      dimensionWeights: latestReimport.snapshot.shell.dimensionWeights,
      capabilities: latestReimport.snapshot.shell.capabilities,
      maxAttempts: latestReimport.snapshot.shell.maxAttempts,
      unlimitedAttempts: latestReimport.snapshot.shell.unlimitedAttempts === true,
      attemptAggregation: latestReimport.snapshot.shell.attemptAggregation,
      fields: latestReimport.snapshot.shell.fields,
      options: latestReimport.snapshot.shell.options.map((option) => ({
        label: option.label,
        text: option.text,
        isCorrect: option.isCorrect,
      })),
      archived: question.archived,
    },
    configuration: latestReimport.snapshot.configuration,
  });
  assert(
    secondReimport.configurationVersion === reimported.configurationVersion &&
      secondReimport.configHash === reimported.configHash,
    "importing the current exported file and saving it unchanged appends no version: every authored value round-trips",
  );

  // The editor mapping is the file→draft seam: every value the file carries must
  // arrive in the draft unchanged (the server-side round trip above proves the
  // save path agrees). This is the acceptance's editor round trip (#209).
  const mapped = importedConfigurationValues(parsed.file.snapshot, {
    taskScopeFallback,
  });
  equal(mapped.statement, latest.snapshot.shell.statement, "the imported statement reaches the editor");
  assert(
    !Object.prototype.hasOwnProperty.call(mapped, "timeMinutes"),
    "the retired Question time limit is not surfaced for authoring in the editor draft (#341)",
  );
  equal(
    latest.snapshot.shell.timeLimitSeconds,
    question.timeLimitSeconds,
    "the stored Question time limit stays readable in the configuration snapshot (#341)",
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
    storedConfiguration.harness.model.reasoningEffort ?? "low",
    "the stored reasoning effort round-trips through import, defaulting a missing value to low (#364)",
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
  refuse({ ...file, format: "pfe-question-config/3" }, /format version is not supported/, "a wrong format version is refused");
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
    /larger than the 10 MB configuration-file limit/,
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
      jobTitle: "Consultant",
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
  assert(
    flagOff.status === 200,
    "the operator flag no longer gates config export: an Admin exports with the flag off (#395)",
  );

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
  assert(
    answerKeyFile.ok && !("materials" in answerKeyFile.file.snapshot),
    "an answer-key Question exports no Materials (#421)",
  );
}

/**
 * Strict Question ownership at the creation API (#394): every Question lives in
 * exactly one owning Assessment. The API refuses an ownerless request, treats a
 * missing or cross-tenant owner as 404 ASSESSMENT_NOT_FOUND, and a successful
 * create records the owner and appends the Question to the ordered membership.
 */
async function testQuestionCreationOwnership(organizationId: number, admin: AuthIdentity): Promise<void> {
  const cookie = (await createSessionCookie(admin)).header;
  const baseBody = {
    functionId: null,
    type: "open_ended",
    statement: "A Question created through the API must belong to an Assessment.",
    desiredAnswer: "",
    timeLimitSeconds: 60,
    nRuns: 1,
    dimensionWeights: defaultWeights("open_ended"),
    fields: [],
  };

  const ownerless = await createQuestionRoute(
    request("POST", "/api/questions", cookie, { ...baseBody, title: "Ownerless creation probe" }),
  );
  const ownerlessBody = (await ownerless.json()) as { error?: string };
  assert(
    ownerless.status === 422 && /Assessment|assessmentId/i.test(ownerlessBody.error ?? ""),
    `creating a Question without its owning Assessment is refused (${ownerless.status}: ${ownerlessBody.error ?? ""})`,
  );

  const unknownOwner = await createQuestionRoute(
    request("POST", "/api/questions", cookie, {
      ...baseBody,
      title: "Unknown owner creation probe",
      assessmentId: 9_999_999,
    }),
  );
  const unknownOwnerBody = (await unknownOwner.json()) as { code?: string; error?: string };
  assert(
    unknownOwner.status === 404 && unknownOwnerBody.code === "ASSESSMENT_NOT_FOUND",
    `an unknown owning Assessment is refused with 404 ASSESSMENT_NOT_FOUND (${unknownOwner.status}: ${unknownOwnerBody.error ?? ""})`,
  );

  const owner = await createAssessment(organizationId, { name: "Question ownership creation assessment" });
  const created = await createQuestionRoute(
    request("POST", "/api/questions", cookie, {
      ...baseBody,
      title: "Owned creation probe",
      assessmentId: owner.id,
    }),
  );
  const createdBody = (await created.json()) as { ok?: boolean; key?: string; error?: string };
  assert(
    created.status === 200 && createdBody.ok === true && typeof createdBody.key === "string",
    `creating a Question with its owning Assessment succeeds (${createdBody.error ?? created.status})`,
  );
  if (!createdBody.key) return;
  const question = await reload(organizationId, createdBody.key);
  equal(question.ownerAssessmentId, owner.id, "the created Question records its owning Assessment");
  const assessment = await getAssessment(organizationId, owner.id);
  assert(
    assessment?.questions.some((entry) => entry.questionId === question.id) === true,
    "creating a Question inside an Assessment appends it to the ordered membership",
  );
}

/**
 * Builder placeholder Questions (#424): Add question creates a real draft owned
 * by the Assessment with the human type title and Not-ready defaults, and its
 * create response carries the builder row summary so the Questions tab can append
 * it in place.
 */
async function testBuilderPlaceholderQuestions(
  organizationId: number,
  admin: AuthIdentity,
): Promise<void> {
  const cookie = (await createSessionCookie(admin)).header;
  const owner = await createAssessment(organizationId, { name: "Placeholder questions assessment" });
  const create = (type: "multiple_choice" | "open_ended") =>
    createAssessmentQuestionRoute(
      request("POST", `/api/admin/assessments/${owner.id}/questions`, cookie, { mode: "new", type }),
      { params: Promise.resolve({ id: String(owner.id) }) },
    );

  const mcResponse = await create("multiple_choice");
  const mcBody = await body<{
    ok?: boolean;
    key?: string;
    error?: string;
    question?: {
      id: number;
      key: string;
      title: string;
      type: string;
      ready: boolean;
      readyReason: string;
      materialValid: boolean;
      materialReason: string;
    };
  }>(mcResponse);
  assert(
    mcResponse.status === 200 && mcBody.ok === true && typeof mcBody.key === "string",
    `Add question creates a Multiple choice placeholder (${mcBody.error ?? mcResponse.status})`,
  );
  if (typeof mcBody.key !== "string") return;
  const mcQuestion = await reload(organizationId, mcBody.key);
  equal(mcQuestion.title, "New Multiple choice question", "the placeholder title uses the human Question type label");
  equal(mcQuestion.type, "multiple_choice", "the placeholder keeps the chosen Question type");
  equal(mcQuestion.ownerAssessmentId, owner.id, "the placeholder is owned by the Assessment");
  equal(mcQuestion.options.length, 4, "the Multiple choice placeholder starts with its A–D default options");
  assert(
    mcQuestion.options.every((option) => option.isCorrect === false),
    "the Multiple choice placeholder marks no answer correct, so it stays Not ready",
  );
  equal(
    checkReadiness(mcQuestion, null).status,
    "not_ready",
    "the Multiple choice placeholder is persisted Not ready",
  );
  equal(mcBody.question?.id, mcQuestion.id, "the create response returns the new Question id for local append");
  equal(mcBody.question?.title, "New Multiple choice question", "the create response returns the builder row title");
  equal(mcBody.question?.type, "multiple_choice", "the create response returns the builder row type");
  equal(mcBody.question?.ready, false, "the create response reports the placeholder Not ready");

  const openResponse = await create("open_ended");
  const openBody = await body<{
    ok?: boolean;
    key?: string;
    error?: string;
    question?: { title: string; ready: boolean };
  }>(openResponse);
  assert(
    openResponse.status === 200 && openBody.ok === true && typeof openBody.key === "string",
    `Add question creates a Single prompt placeholder (${openBody.error ?? openResponse.status})`,
  );
  if (typeof openBody.key !== "string") return;
  const openQuestion = await reload(organizationId, openBody.key);
  equal(openQuestion.title, "New Single prompt question", "the Single prompt placeholder uses its human type label");
  assert(
    openQuestion.configuration !== null,
    "the Single prompt placeholder carries the default configuration so its Config View opens",
  );
  equal(openBody.question?.ready, false, "the Single prompt placeholder reports Not ready");

  const assessment = await getAssessment(organizationId, owner.id);
  const memberIds = assessment?.questions.map((entry) => entry.questionId) ?? [];
  equal(memberIds.length, 2, "both placeholders join the Assessment's ordered membership as they are added");
  equal(memberIds[0], mcQuestion.id, "the first placeholder is appended first");
  equal(memberIds[1], openQuestion.id, "the second placeholder is appended after it");
  equal(assessment?.name, "Placeholder questions assessment", "the owning Assessment is unchanged by adding placeholders");
}

/**
 * Ordering authoring (#401): creation inside an Assessment, the default empty item
 * set, save/version/reload of the authored item order (the answer key), Rationale,
 * no Materials (#421), export and import round-trip, and Ready.
 */
async function testOrderingAuthoring(organizationId: number, admin: AuthIdentity): Promise<void> {
  const cookie = (await createSessionCookie(admin)).header;
  const owner = await createAssessment(organizationId, { name: "Ordering authoring assessment" });

  const created = await createAssessmentQuestionRoute(
    request("POST", `/api/admin/assessments/${owner.id}/questions`, cookie, {
      mode: "new",
      type: "ordering",
    }),
    { params: Promise.resolve({ id: String(owner.id) }) },
  );
  const createdBody = await body<{ ok?: boolean; key?: string; error?: string }>(created);
  assert(
    created.status === 200 && createdBody.ok === true && typeof createdBody.key === "string",
    `an Ordering Question is created inside its owning Assessment (${createdBody.error ?? created.status})`,
  );
  if (typeof createdBody.key !== "string") return;
  const key = createdBody.key;
  let question = await reload(organizationId, key);
  equal(question.type, "ordering", "the created Question is persisted with type ordering");
  equal(question.ownerAssessmentId, owner.id, "the Ordering Question is owned by the Assessment");
  equal(question.options.length, DEFAULT_ORDERING_ITEM_COUNT, "creation starts with the default set of empty items");
  assert(
    question.options.every((option) => option.text === "" && option.isCorrect === false),
    "the default items are empty and carry no correctness flag",
  );
  equal(question.configuration, null, "Ordering has no agent configuration document");
  equal(question.configurationVersion, 1, "creation records configuration version 1");
  equal(
    checkReadiness(question, null).status,
    "not_ready",
    "the empty default items keep the Question Not ready",
  );
  equal(
    checkReadiness(question, null).reason,
    "Ordering item 1 is empty — add its text or remove the item.",
    "the Not-ready reason names the first empty item",
  );

  const timelineMaterial = {
    id: "material-1",
    kind: "text",
    title: "Timeline",
    text: "Alert, then declaration, then rollback.",
    disclosure: { shownToExaminee: true, inAgentContext: false, downloadable: false, forwardable: false },
  };
  const shell = {
    functionId: null,
    title: "Ordering round-trip probe",
    type: "ordering",
    statement: "Arrange the steps in the order they happened.",
    desiredAnswer: "",
    timeLimitSeconds: 600,
    nRuns: 1,
    dimensionWeights: defaultWeights("ordering"),
    capabilities: { ...DEFAULT_CAPABILITIES, branching: true },
    maxAttempts: 1,
    unlimitedAttempts: false,
    attemptAggregation: "highest",
    fields: [],
    options: ["Alert raised", "Incident declared", "Rollback completed"].map((text, index) => ({
      label: String(index + 1),
      text,
      isCorrect: false,
    })),
    rationale: "Alert then declaration then rollback.",
    allowCopy: { problemStatement: true, expectedOutput: true, materials: true },
    archived: false,
  };
  const save = async (payload: Record<string, unknown>): Promise<Response> =>
    workbenchPutRoute(
      request("PUT", `/api/admin/questions/${key}/configuration`, cookie, payload),
      { params: Promise.resolve({ key }) },
    );
  const savedResponse = await save({ question: shell, configuration: null, materials: [timelineMaterial] });
  const savedBody = await body<{ ok?: boolean; error?: string }>(savedResponse);
  assert(savedResponse.status === 200 && savedBody.ok === true, `an Ordering save succeeds (${savedBody.error ?? savedResponse.status})`);
  question = await reload(organizationId, key);
  equal(
    question.options.map((option) => option.text).join("|"),
    "Alert raised|Incident declared|Rollback completed",
    "the authored top-to-bottom order round-trips as the answer key",
  );
  assert(
    [...question.options]
      .sort((left, right) => left.id - right.id)
      .map((option) => option.text)
      .join("|") !== "Alert raised|Incident declared|Rollback completed",
    "stored Ordering option ids never sort into the authored answer-key order (#402)",
  );
  equal(question.rationale, "Alert then declaration then rollback.", "the Rationale round-trips");
  equal(question.materials.length, 0, "legacy Materials sent with an Ordering save are normalised away (#421)");
  equal(question.configurationVersion, 2, "the instrument save appends configuration version 2");
  equal(checkReadiness(question, null).status, "ready", "a complete Ordering key is Ready with no Validation");
  equal(checkReadiness(question, null).reason, "Ready — deterministic answer key.", "the Ready reason is the deterministic key");

  // A pure reorder is an instrument edit: it appends a version and changes the key.
  const reorderedShell = {
    ...shell,
    options: [shell.options[2], shell.options[0], shell.options[1]],
  };
  const reorderedResponse = await save({ question: reorderedShell, configuration: null, materials: [timelineMaterial] });
  assert(reorderedResponse.status === 200, "a same-items reorder saves");
  question = await reload(organizationId, key);
  equal(
    question.options.map((option) => option.text).join("|"),
    "Rollback completed|Alert raised|Incident declared",
    "the reordered items are the new answer key",
  );
  assert(
    [...question.options]
      .sort((left, right) => left.id - right.id)
      .map((option) => option.text)
      .join("|") !== "Rollback completed|Alert raised|Incident declared",
    "a reorder reassigns Ordering option ids independently of the new answer key (#402)",
  );
  equal(question.configurationVersion, 3, "a reorder appends configuration version 3");

  // Reload: the workbench read model returns items, Rationale and Materials.
  const workbench = await workbenchGetRoute(
    request("GET", `/api/admin/questions/${key}/configuration`, cookie),
    { params: Promise.resolve({ key }) },
  );
  const workbenchBody = await body<{
    question: { options: { text: string }[]; rationale: string; materials: { title: string }[] };
    readiness: { status: string };
  }>(workbench);
  equal(
    workbenchBody.question.options.map((option) => option.text).join("|"),
    "Rollback completed|Alert raised|Incident declared",
    "the workbench reloads the reordered answer key",
  );
  equal(workbenchBody.question.rationale, "Alert then declaration then rollback.", "the workbench reloads the Rationale");
  equal(workbenchBody.question.materials.length, 0, "the workbench read model carries no Materials for Ordering (#421)");
  equal(workbenchBody.readiness.status, "ready", "the workbench reads Ready");

  // Export and import: the Ordering file round-trips and is refused by another type.
  const exported = await exportConfigurationRoute(
    request("GET", `/api/admin/questions/${key}/configuration/export`, cookie),
    { params: Promise.resolve({ key }) },
  );
  const exportedText = await exported.text();
  const parsedFile = parseQuestionConfigFile(exportedText, { questionType: "ordering" });
  assert(parsedFile.ok, "the exported Ordering file parses as an Ordering configuration");
  assert(!parseQuestionConfigFile(exportedText, { questionType: "multiple_choice" }).ok, "a Multiple choice Question refuses the Ordering file");
  if (parsedFile.ok) {
    equal(parsedFile.file.questionType, "ordering", "the exported file declares ordering");
    equal(
      parsedFile.file.snapshot.shell.options.map((option) => option.text).join("|"),
      "Rollback completed|Alert raised|Incident declared",
      "the exported snapshot carries the item order",
    );
    equal(parsedFile.file.snapshot.shell.rationale, "Alert then declaration then rollback.", "the exported snapshot carries the Rationale");
    assert(!("materials" in parsedFile.file.snapshot), "the exported Ordering snapshot carries no Materials (#421)");
  }

  const importer = await createAssessment(organizationId, { name: "Ordering import assessment" });
  const imported = await createAssessmentQuestionRoute(
    request("POST", `/api/admin/assessments/${importer.id}/questions`, cookie, {
      mode: "import",
      text: exportedText,
      byteLength: exportedText.length,
    }),
    { params: Promise.resolve({ id: String(importer.id) }) },
  );
  const importedBody = await body<{ ok?: boolean; key?: string; error?: string }>(imported);
  assert(
    imported.status === 200 && importedBody.ok === true && typeof importedBody.key === "string",
    `an Ordering configuration imports into a new owned Question (${importedBody.error ?? imported.status})`,
  );
  if (typeof importedBody.key === "string") {
    const importedQuestion = await reload(organizationId, importedBody.key);
    equal(importedQuestion.type, "ordering", "the imported Question is Ordering");
    equal(importedQuestion.ownerAssessmentId, importer.id, "the imported Question is owned by the importing Assessment");
    equal(
      importedQuestion.options.map((option) => option.text).join("|"),
      "Rollback completed|Alert raised|Incident declared",
      "the imported answer key keeps the authored order",
    );
    equal(importedQuestion.rationale, "Alert then declaration then rollback.", "the imported Rationale round-trips");
    equal(importedQuestion.materials.length, 0, "the imported Ordering Question carries no Materials (#421)");
    equal(checkReadiness(importedQuestion, null).status, "ready", "the imported Ordering Question is Ready");
  }
}

/**
 * Allow copying settings (#389): the three per-Question controls save through
 * the workbench PUT, are returned by the workbench GET, survive export and import,
 * and append a configuration version because they are instrument inputs.
 */
async function testAllowCopyRoundTrip(organizationId: number, admin: AuthIdentity): Promise<void> {
  const cookie = (await createSessionCookie(admin)).header;
  const owner = await createAssessment(organizationId, { name: "Allow copying round-trip assessment" });
  const createdResponse = await createQuestionRoute(
    request("POST", "/api/questions", cookie, {
      title: "Allow copying round-trip question",
      assessmentId: owner.id,
      functionId: null,
      type: "multiple_choice",
      statement: "Which option is correct?",
      desiredAnswer: "Option A is correct.",
      dimensionWeights: defaultWeights("multiple_choice"),
      options: [
        { label: "A", text: "Correct", isCorrect: true },
        { label: "B", text: "Incorrect", isCorrect: false },
      ],
      rationale: "The answer key marks A.",
    }),
  );
  const createdBody = (await createdResponse.json()) as { ok?: boolean; key?: string; error?: string };
  assert(
    createdResponse.status === 200 && createdBody.ok === true && typeof createdBody.key === "string",
    `the copy-controls Question is created (${createdBody.error ?? createdResponse.status})`,
  );
  if (!createdBody.key) return;
  const key = createdBody.key;
  const before = await reload(organizationId, key);
  equal(before.allowCopy, { problemStatement: true, expectedOutput: true, materials: true }, "copy controls default on");
  const versionBefore = before.configurationVersion ?? 0;

  const saveResponse = await workbenchPutRoute(
    request("PUT", `/api/admin/questions/${key}/configuration`, cookie, {
      question: {
        ...shellOf(before),
        allowCopy: { problemStatement: false, expectedOutput: false, materials: false },
      },
      configuration: null,
      materials: [],
    }),
    { params: Promise.resolve({ key }) },
  );
  const saveBody = (await saveResponse.json()) as {
    ok?: boolean;
    error?: string;
    question?: { allowCopy?: unknown; configurationVersion?: number | null };
  };
  assert(
    saveResponse.status === 200 && saveBody.ok === true,
    `the Allow copying save succeeds (${saveBody.error ?? saveResponse.status})`,
  );
  equal(
    saveBody.question?.allowCopy,
    { problemStatement: false, expectedOutput: false, materials: false },
    "the save response returns the authored Allow copying settings",
  );
  assert(
    (saveBody.question?.configurationVersion ?? 0) > versionBefore,
    "changing Allow copying appends a configuration version",
  );

  const getResponse = await workbenchGetRoute(
    new Request(`${BASE}/api/admin/questions/${key}/configuration`, { headers: { cookie } }),
    { params: Promise.resolve({ key }) },
  );
  const getBody = (await getResponse.json()) as {
    question?: { allowCopy?: unknown };
  };
  equal(
    getBody.question?.allowCopy,
    { problemStatement: false, expectedOutput: false, materials: false },
    "the workbench GET reloads the saved Allow copying settings",
  );

  const exportResponse = await exportConfigurationRoute(
    new Request(`${BASE}/api/admin/questions/${key}/configuration/export`, { headers: { cookie } }),
    { params: Promise.resolve({ key }) },
  );
  const exportedText = await exportResponse.text();
  const parsed = parseQuestionConfigFile(exportedText, { questionKey: key, questionType: "multiple_choice" });
  assert(parsed.ok, `the exported copy-controls file parses (${parsed.ok ? "ok" : parsed.error})`);
  if (!parsed.ok) return;
  equal(
    parsed.file.snapshot.shell.allowCopy,
    { problemStatement: false, expectedOutput: false, materials: false },
    "the export carries the Allow copying settings",
  );

  const importOwner = await createAssessment(organizationId, { name: "Allow copying import assessment" });
  const importedResponse = await createQuestionRoute(
    request("POST", "/api/questions", cookie, {
      title: "Imported allow-copy question",
      assessmentId: importOwner.id,
      functionId: null,
      type: "multiple_choice",
      statement: parsed.file.snapshot.shell.statement,
      desiredAnswer: before.desiredAnswer,
      dimensionWeights: parsed.file.snapshot.shell.dimensionWeights,
      options: parsed.file.snapshot.shell.options,
      importedFile: parsed.file,
    }),
  );
  const importedBody = (await importedResponse.json()) as { ok?: boolean; key?: string; error?: string };
  assert(
    importedResponse.status === 200 && importedBody.ok === true && typeof importedBody.key === "string",
    `the exported copy-controls file imports (${importedBody.error ?? importedResponse.status})`,
  );
  if (!importedBody.key) return;
  const imported = await reload(organizationId, importedBody.key);
  equal(
    imported.allowCopy,
    { problemStatement: false, expectedOutput: false, materials: false },
    "the imported Question keeps the Allow copying settings from the file",
  );

  const patchResponse = await patchQuestionRoute(
    request("PATCH", `/api/questions/${key}`, cookie, {
      allowCopy: { problemStatement: true, expectedOutput: true, materials: true },
    }),
    { params: Promise.resolve({ key }) },
  );
  assert(patchResponse.status === 200, `the PATCH carrying Allow copying succeeds (${patchResponse.status})`);
  const patched = await reload(organizationId, key);
  equal(
    patched.allowCopy,
    { problemStatement: true, expectedOutput: true, materials: true },
    "a PATCH carrying Allow copying updates the stored settings",
  );
}

async function testConfigurationFileClone(organizationId: number, admin: AuthIdentity): Promise<void> {
  const cookie = (await createSessionCookie(admin)).header;
  const source = await reload(organizationId, "finance-gross-margin-bridge-workbook");
  const [latest] = await configurationHistory(organizationId, source.id);
  if (!latest) throw new Error("The source Conversation needs a saved configuration version.");
  const file = await buildConfigFileFor(organizationId, source, latest);
  const parsed = parseQuestionConfigFile(serialiseQuestionConfigFile(file), { questionType: source.type });
  assert(parsed.ok, "the source exports as a valid configuration file");
  if (!parsed.ok) return;
  const snapshot = parsed.file.snapshot;
  const sourceConfiguration = snapshot.configuration;
  if (!sourceConfiguration) throw new Error("The source Conversation needs a configuration document.");
  const sourceFileAssetIds = sourceConfiguration.materials
    .filter((item) => item.kind === "file")
    .map((item) => item.assetId as number);
  assert(sourceFileAssetIds.length > 0, "the source Conversation carries file Materials to clone");

  const importAssessment = await createAssessment(organizationId, { name: "Imported configuration assessment" });
  const response = await createQuestionRoute(
    request("POST", "/api/questions", cookie, {
      title: "Imported margin bridge clone",
      assessmentId: importAssessment.id,
      functionId: null,
      type: source.type,
      statement: snapshot.shell.statement,
      desiredAnswer: "",
      dimensionWeights: snapshot.shell.dimensionWeights,
      capabilities: snapshot.shell.capabilities,
      nRuns: snapshot.shell.nRuns,
      maxAttempts: snapshot.shell.maxAttempts,
      unlimitedAttempts: snapshot.shell.unlimitedAttempts === true,
      attemptAggregation: snapshot.shell.attemptAggregation,
      fields: snapshot.shell.fields,
      options: snapshot.shell.options,
      importedFile: parsed.file,
    }),
  );
  const body = (await response.json()) as { ok?: boolean; key?: string; error?: string };
  assert(
    response.status === 200 && body.ok === true && typeof body.key === "string",
    `the imported file creates a new Question (${body.error ?? response.status})`,
  );
  if (!body.key) return;
  const created = await reload(organizationId, body.key);
  equal(created.ownerAssessmentId, importAssessment.id, "the imported Question is owned by its Assessment");
  equal(created.configurationVersion, 1, "the imported Question starts at configuration version 1");
  assert(created.configuration?.referenceConversation !== null, "the imported Reference Conversation is preserved");
  equal(
    created.configuration?.referenceConversation?.turns.length,
    sourceConfiguration.referenceConversation?.turns.length,
    "the imported Reference Conversation turns match",
  );
  equal(
    created.configuration?.harness.systemPrompt,
    sourceConfiguration.harness.systemPrompt,
    "the imported agent system prompt is preserved",
  );
  equal(created.configuration?.harness.model.id, sourceConfiguration.harness.model.id, "the imported model is preserved");
  equal(created.configuration?.fileCreation, sourceConfiguration.fileCreation, "the imported file-creation policy is preserved");
  equal(created.fields.length, snapshot.shell.fields.length, "the imported rubric fields are preserved");
  equal(
    created.fields.map((field) => field.key),
    snapshot.shell.fields.map((field) => field.key),
    "the imported rubric field keys are preserved",
  );
  equal(created.fields.map((field) => field.guidance ?? null), snapshot.shell.fields.map((field) => field.guidance ?? null), "the imported rubric guidance is preserved");
  equal(created.configuration?.materials.length, sourceConfiguration.materials.length, "all imported Materials are kept");
  const clonedAssetIds = (created.configuration?.materials ?? [])
    .filter((item) => item.kind === "file")
    .map((item) => item.assetId as number);
  assert(
    clonedAssetIds.length === sourceFileAssetIds.length && clonedAssetIds.every((id) => !sourceFileAssetIds.includes(id)),
    "the cloned file Materials get new Asset rows, not dangling source ids",
  );
  assert(
    clonedAssetIds.every((id) => created.materialAssets.some((asset) => asset.id === id)),
    "the cloned file Assets belong to the new Question",
  );

  // #399: Forwardable is an independent instrument input that round-trips through
  // save, workbench read, PATCH, export and import; a historical export without it
  // resolves from Allow download.
  const actor = { userId: null, name: "operator" };
  const forwardableConfig = configurationOf(created);
  const firstMaterial = forwardableConfig.materials[0];
  if (!firstMaterial) throw new Error("the imported Conversation has no Material to edit.");
  equal(
    firstMaterial.disclosure.forwardable,
    true,
    "the imported Material carries its explicit Forwardable permission (#399)",
  );
  forwardableConfig.materials[0] = {
    ...firstMaterial,
    // Allow download stays on; Forwardable is turned off independently.
    disclosure: { ...firstMaterial.disclosure, downloadable: true, forwardable: false },
  };
  const beforeForwardable = await reload(organizationId, created.key);
  const savedForwardable = await saveQuestionConfiguration(
    organizationId,
    created.key,
    actor,
    { shell: shellOf(beforeForwardable), configuration: forwardableConfig },
  );
  assert(
    (savedForwardable.configurationVersion ?? 0) > (beforeForwardable.configurationVersion ?? 0),
    "changing Forwardable appends a configuration version (#399)",
  );
  assert(
    savedForwardable.configHash !== beforeForwardable.configHash &&
      savedForwardable.material?.materialHash !== beforeForwardable.material?.materialHash,
    "changing Forwardable enters the configuration and material fingerprints (#399)",
  );
  equal(
    savedForwardable.materials[0]?.disclosure.forwardable,
    false,
    "a saved Forwardable off is stored independently of Allow download on (#399)",
  );
  const forwardableWorkbench = await buildConfigurationWorkbench(organizationId, created.key);
  equal(
    forwardableWorkbench?.question.materials[0]?.disclosure.forwardable,
    false,
    "the workbench read returns the saved Forwardable permission (#399)",
  );

  const patchForwardableResponse = await patchQuestionRoute(
    request("PATCH", `/api/questions/${created.key}`, cookie, {
      title: "Imported margin bridge clone (patched)",
    }),
    { params: Promise.resolve({ key: created.key }) },
  );
  assert(
    patchForwardableResponse.status === 200,
    `the PATCH of a Question with Materials succeeds (${patchForwardableResponse.status})`,
  );
  const patchedForwardable = await reload(organizationId, created.key);
  assert(
    patchedForwardable.configurationVersion === savedForwardable.configurationVersion &&
      patchedForwardable.materials[0]?.disclosure.forwardable === false &&
      patchedForwardable.materials[0]?.disclosure.downloadable === true,
    "a PATCH preserves the stored Forwardable and Allow download permissions (#399)",
  );

  const [forwardableLatest] = await configurationHistory(organizationId, created.id);
  if (!forwardableLatest) throw new Error("the forwardable Question has no version to export");
  const forwardableExportText = serialiseQuestionConfigFile(
    await buildConfigFileFor(organizationId, patchedForwardable, forwardableLatest),
  );
  const forwardableParsed = parseQuestionConfigFile(forwardableExportText, {
    questionKey: patchedForwardable.key,
    questionType: "conversation",
  });
  assert(forwardableParsed.ok, `the exported Forwardable file parses (${forwardableParsed.ok ? "ok" : forwardableParsed.error})`);
  if (!forwardableParsed.ok) return;
  equal(
    forwardableParsed.file.snapshot.configuration?.materials[0]?.disclosure.forwardable,
    false,
    "the export carries the explicit Forwardable permission (#399)",
  );
  const importForwardableAssessment = await createAssessment(organizationId, {
    name: "Forwardable import assessment",
  });
  const importForwardableSnapshot = forwardableParsed.file.snapshot;
  const importForwardableResponse = await createQuestionRoute(
    request("POST", "/api/questions", cookie, {
      title: "Imported forwardable configuration",
      assessmentId: importForwardableAssessment.id,
      functionId: null,
      type: importForwardableSnapshot.shell.type,
      statement: importForwardableSnapshot.shell.statement,
      desiredAnswer: "",
      dimensionWeights: importForwardableSnapshot.shell.dimensionWeights,
      capabilities: importForwardableSnapshot.shell.capabilities,
      nRuns: importForwardableSnapshot.shell.nRuns,
      maxAttempts: importForwardableSnapshot.shell.maxAttempts,
      unlimitedAttempts: importForwardableSnapshot.shell.unlimitedAttempts === true,
      attemptAggregation: importForwardableSnapshot.shell.attemptAggregation,
      fields: importForwardableSnapshot.shell.fields,
      options: importForwardableSnapshot.shell.options,
      importedFile: forwardableParsed.file,
    }),
  );
  const importForwardableBody = (await importForwardableResponse.json()) as {
    ok?: boolean;
    key?: string;
    error?: string;
  };
  assert(
    importForwardableResponse.status === 200 &&
      importForwardableBody.ok === true &&
      typeof importForwardableBody.key === "string",
    `the Forwardable export imports (${importForwardableBody.error ?? importForwardableResponse.status})`,
  );
  if (!importForwardableBody.key) return;
  const importedForwardable = await reload(organizationId, importForwardableBody.key);
  equal(
    importedForwardable.materials[0]?.disclosure.forwardable,
    false,
    "export/import round-trips Forwardable (#399)",
  );

  // A historical export without Forwardable resolves it from Allow download and
  // is not rejected or rewritten before the import resolves it.
  const historicalFile = structuredClone(forwardableParsed.file);
  const historicalSnapshotConfig = historicalFile.snapshot.configuration;
  if (!historicalSnapshotConfig) throw new Error("the export has no configuration document");
  historicalSnapshotConfig.materials = historicalSnapshotConfig.materials.map((item) => {
    const legacyDisclosure = { ...item.disclosure };
    delete legacyDisclosure.forwardable;
    return { ...item, disclosure: legacyDisclosure };
  });
  const historicalParsed = parseQuestionConfigFile(serialiseQuestionConfigFile(historicalFile), {
    questionKey: patchedForwardable.key,
    questionType: "conversation",
  });
  assert(historicalParsed.ok, "a historical export without Forwardable still parses (#399)");
  if (!historicalParsed.ok) return;
  assert(
    !("forwardable" in (historicalParsed.file.snapshot.configuration?.materials[0]?.disclosure ?? {})),
    "parsing a historical export does not rewrite its Disclosure (#399)",
  );
  const historicalImportAssessment = await createAssessment(organizationId, {
    name: "Historical Forwardable import assessment",
  });
  const historicalImportResponse = await createQuestionRoute(
    request("POST", "/api/questions", cookie, {
      title: "Imported historical configuration",
      assessmentId: historicalImportAssessment.id,
      functionId: null,
      type: historicalParsed.file.snapshot.shell.type,
      statement: historicalParsed.file.snapshot.shell.statement,
      desiredAnswer: "",
      dimensionWeights: historicalParsed.file.snapshot.shell.dimensionWeights,
      capabilities: historicalParsed.file.snapshot.shell.capabilities,
      nRuns: historicalParsed.file.snapshot.shell.nRuns,
      maxAttempts: historicalParsed.file.snapshot.shell.maxAttempts,
      unlimitedAttempts: historicalParsed.file.snapshot.shell.unlimitedAttempts === true,
      attemptAggregation: historicalParsed.file.snapshot.shell.attemptAggregation,
      fields: historicalParsed.file.snapshot.shell.fields,
      options: historicalParsed.file.snapshot.shell.options,
      importedFile: historicalParsed.file,
    }),
  );
  const historicalImportBody = (await historicalImportResponse.json()) as {
    ok?: boolean;
    key?: string;
    error?: string;
  };
  assert(
    historicalImportResponse.status === 200 &&
      historicalImportBody.ok === true &&
      typeof historicalImportBody.key === "string",
    `the historical export imports with Forwardable resolved from Allow download (${historicalImportBody.error ?? historicalImportResponse.status})`,
  );
  if (!historicalImportBody.key) return;
  const importedHistorical = await reload(organizationId, historicalImportBody.key);
  assert(
    importedHistorical.materials[0]?.disclosure.downloadable === true &&
      importedHistorical.materials[0]?.disclosure.forwardable === true,
    "an imported historical Material resolves Forwardable from Allow download on (#399)",
  );
  assert(
    importedHistorical.materials.at(-1)?.disclosure.downloadable === false &&
      importedHistorical.materials.at(-1)?.disclosure.forwardable === false,
    "an imported historical Material resolves Forwardable from Allow download off (#399)",
  );
}

async function testQuestionConfigV2EmbeddedAssets(
  organizationId: number,
  admin: AuthIdentity,
): Promise<void> {
  const cookie = (await createSessionCookie(admin)).header;
  const source = await reload(organizationId, "finance-gross-margin-bridge-workbook");
  const [latest] = await configurationHistory(organizationId, source.id);
  if (!latest) throw new Error("The source Conversation needs a saved configuration version.");
  const sourceConfiguration = latest.snapshot.configuration;
  if (!sourceConfiguration) throw new Error("The source Conversation needs a configuration document.");
  const referencedIds = [
    ...new Set([
      ...sourceConfiguration.materials
        .filter((item) => item.kind === "file" && typeof item.assetId === "number")
        .map((item) => item.assetId as number),
      ...(sourceConfiguration.referenceConversation?.turns ?? []).flatMap((turn) =>
        (turn.attachments ?? [])
          .filter((attachment) => attachment.source === "upload" && typeof attachment.assetId === "number")
          .map((attachment) => attachment.assetId as number),
      ),
      ...(sourceConfiguration.referencePromptAttachments ?? [])
        .filter((attachment) => attachment.source === "upload" && typeof attachment.assetId === "number")
        .map((attachment) => attachment.assetId as number),
    ]),
  ];
  assert(referencedIds.length > 0, "the source Conversation carries referenced file Assets to embed");

  // The export route embeds every referenced Asset with hash, filename, MIME,
  // size, base64 bytes and preserved extraction metadata.
  const exportResponse = await exportConfigurationRoute(
    request("GET", `/api/admin/questions/${source.key}/configuration/export`, cookie),
    { params: Promise.resolve({ key: source.key }) },
  );
  const exportedText = await exportResponse.text();
  assert(exportResponse.status === 200, "a weighted Question exports as a configuration file");
  const exported = parseQuestionConfigFile(exportedText, {
    questionKey: source.key,
    questionType: source.type,
  });
  assert(exported.ok, `the exported v2 file parses (${exported.ok ? "ok" : exported.error})`);
  if (!exported.ok) return;
  equal(exported.file.format, "pfe-question-config/2", "the exported file is pfe-question-config/2");
  equal(
    exported.file.assets.map((asset) => asset.assetId).sort((a, b) => a - b),
    [...referencedIds].sort((a, b) => a - b),
    "the file embeds every referenced Asset exactly once",
  );
  const sourceAssets = await getQuestionAssetsByIds(organizationId, source.id, referencedIds);
  for (const asset of exported.file.assets) {
    const record = sourceAssets.find((candidate) => candidate.id === asset.assetId);
    if (!record) throw new Error(`Asset ${asset.assetId} was not loaded from the source Question.`);
    equal(asset.filename, record.filename, "the embedded Asset carries its filename");
    equal(asset.mimeType, record.mimeType, "the embedded Asset carries its MIME type");
    equal(asset.sizeBytes, record.sizeBytes, "the embedded Asset carries its byte size");
    equal(asset.contentHash, record.contentHash, "the embedded Asset carries its content hash");
    const decoded = Uint8Array.from(Buffer.from(asset.base64, "base64"));
    equal(decoded.byteLength, record.sizeBytes, "the embedded base64 bytes decode to the declared size");
    equal(sha256Bytes(decoded), record.contentHash, "the embedded base64 bytes match the content hash");
    equal(asset.extractedText, record.extractedText, "the embedded Asset preserves its extracted text");
    equal(asset.extraction, record.extraction, "the embedded Asset preserves its extraction provenance");
  }
  const secondExport = await (await exportConfigurationRoute(
    request("GET", `/api/admin/questions/${source.key}/configuration/export`, cookie),
    { params: Promise.resolve({ key: source.key }) },
  )).text();
  equal(secondExport, exportedText, "two exports of the same v2 version are byte-identical");

  // v2 import works with no source Question: mutate the provenance key so the
  // source lookup cannot resolve, then import through POST /api/questions.
  const sourceAbsentFile = structuredClone(exported.file);
  sourceAbsentFile.questionKey = "source-question-absent-from-this-organization";
  const importAssessment = await createAssessment(organizationId, {
    name: "Embedded Asset import assessment",
  });
  const importResponse = await createQuestionRoute(
    request("POST", "/api/questions", cookie, {
      title: "Imported embedded Assets",
      assessmentId: importAssessment.id,
      functionId: null,
      type: sourceAbsentFile.snapshot.shell.type,
      statement: sourceAbsentFile.snapshot.shell.statement,
      desiredAnswer: "",
      timeLimitSeconds: sourceAbsentFile.snapshot.shell.timeLimitSeconds,
      nRuns: sourceAbsentFile.snapshot.shell.nRuns,
      dimensionWeights: sourceAbsentFile.snapshot.shell.dimensionWeights,
      capabilities: sourceAbsentFile.snapshot.shell.capabilities,
      maxAttempts: sourceAbsentFile.snapshot.shell.maxAttempts,
      unlimitedAttempts: sourceAbsentFile.snapshot.shell.unlimitedAttempts === true,
      attemptAggregation: sourceAbsentFile.snapshot.shell.attemptAggregation,
      fields: sourceAbsentFile.snapshot.shell.fields,
      options: sourceAbsentFile.snapshot.shell.options,
      importedFile: sourceAbsentFile,
    }),
  );
  const importBody = (await importResponse.json()) as { ok?: boolean; key?: string; error?: string };
  assert(
    importResponse.status === 200 && importBody.ok === true && typeof importBody.key === "string",
    `a v2 file imports without its source Question (${importBody.error ?? importResponse.status})`,
  );
  if (!importBody.key) return;
  const imported = await reload(organizationId, importBody.key);
  const importedConfiguration = imported.configuration;
  if (!importedConfiguration) throw new Error("The imported Conversation has no configuration.");
  const importedAssetIds = [
    ...new Set([
      ...importedConfiguration.materials
        .filter((item) => item.kind === "file" && typeof item.assetId === "number")
        .map((item) => item.assetId as number),
      ...(importedConfiguration.referenceConversation?.turns ?? []).flatMap((turn) =>
        (turn.attachments ?? [])
          .filter((attachment) => attachment.source === "upload" && typeof attachment.assetId === "number")
          .map((attachment) => attachment.assetId as number),
      ),
      ...(importedConfiguration.referencePromptAttachments ?? [])
        .filter((attachment) => attachment.source === "upload" && typeof attachment.assetId === "number")
        .map((attachment) => attachment.assetId as number),
    ]),
  ];
  assert(
    importedAssetIds.length === referencedIds.length &&
      importedAssetIds.every((id) => !referencedIds.includes(id)),
    "the imported Question gets its own Asset rows, never the source ids",
  );
  assert(
    importedAssetIds.every((id) => imported.materialAssets.some((asset) => asset.id === id)),
    "the imported Asset rows belong to the new Question",
  );
  for (const id of importedAssetIds) {
    const asset = imported.materialAssets.find((candidate) => candidate.id === id);
    const sourceAsset = sourceAssets.find(
      (candidate) => candidate.contentHash === asset?.contentHash && candidate.filename === asset?.filename,
    );
    assert(asset !== undefined && sourceAsset !== undefined, "the imported Asset matches a source Asset by content and name");
    equal(asset?.mimeType, sourceAsset?.mimeType, "import preserves the embedded MIME type");
    equal(asset?.sizeBytes, sourceAsset?.sizeBytes, "import preserves the embedded byte size");
    equal(asset?.extractedText, sourceAsset?.extractedText, "import preserves the embedded extracted text");
    equal(asset?.extraction, sourceAsset?.extraction, "import preserves the embedded extraction provenance");
    equal(asset?.scanStatus, "clean", "the imported Asset is recorded clean");
  }

  // Duplicate embedded content under the same content hash and filename
  // deduplicates to one new Asset row and both references remap to it.
  const duplicateFile = structuredClone(exported.file);
  const duplicateConfiguration = duplicateFile.snapshot.configuration;
  if (!duplicateConfiguration) throw new Error("The exported file has no configuration.");
  const firstMaterial = duplicateConfiguration.materials.find((item) => item.kind === "file");
  if (!firstMaterial || firstMaterial.assetId === undefined) throw new Error("The source needs a file Material.");
  const firstAsset = duplicateFile.assets.find((asset) => asset.assetId === firstMaterial.assetId);
  if (!firstAsset) throw new Error("The first file Material Asset was not embedded.");
  const duplicateSourceId = Math.max(...duplicateFile.assets.map((asset) => asset.assetId)) + 1000;
  duplicateFile.assets.push({ ...firstAsset, assetId: duplicateSourceId });
  duplicateConfiguration.materials.push({
    ...firstMaterial,
    id: "duplicate-material-item",
    title: "Duplicate content Material",
    assetId: duplicateSourceId,
  });
  duplicateFile.questionKey = "duplicate-content-source-absent";
  const duplicateAssessment = await createAssessment(organizationId, {
    name: "Duplicate embedded Asset assessment",
  });
  const duplicateResponse = await createAssessmentQuestionRoute(
    request("POST", `/api/admin/assessments/${duplicateAssessment.id}/questions`, cookie, {
      mode: "import",
      text: serialiseQuestionConfigFile(duplicateFile),
      byteLength: new TextEncoder().encode(serialiseQuestionConfigFile(duplicateFile)).byteLength,
    }),
    { params: Promise.resolve({ id: String(duplicateAssessment.id) }) },
  );
  const duplicateBody = (await duplicateResponse.json()) as { ok?: boolean; key?: string; error?: string };
  assert(
    duplicateResponse.status === 200 && duplicateBody.ok === true && typeof duplicateBody.key === "string",
    `duplicate embedded content imports through the Assessment route (${duplicateBody.error ?? duplicateResponse.status})`,
  );
  if (!duplicateBody.key) return;
  const duplicateCreated = await reload(organizationId, duplicateBody.key);
  const duplicateMaterials = (duplicateCreated.configuration?.materials ?? []).filter(
    (item) => item.kind === "file",
  );
  const originalRemapped = duplicateMaterials.find((item) => item.id === firstMaterial.id)?.assetId;
  const duplicateRemapped = duplicateMaterials.find((item) => item.id === "duplicate-material-item")?.assetId;
  equal(originalRemapped, duplicateRemapped, "duplicate identical content and filename shares one new Asset");
  equal(
    duplicateCreated.materialAssets.filter((asset) => asset.contentHash === firstAsset.contentHash).length,
    1,
    "duplicate identical content and filename records one immutable Asset row",
  );

  // The same bytes under a different file name stay a separate Asset sharing the
  // content-addressed storage object (ADR-0076).
  const renamedFile = structuredClone(exported.file);
  const renamedConfiguration = renamedFile.snapshot.configuration;
  if (!renamedConfiguration) throw new Error("The exported file has no configuration.");
  const renamedMaterial = renamedConfiguration.materials.find((item) => item.kind === "file");
  if (!renamedMaterial || renamedMaterial.assetId === undefined) throw new Error("The source needs a file Material.");
  const renamedAsset = renamedFile.assets.find((asset) => asset.assetId === renamedMaterial.assetId);
  if (!renamedAsset) throw new Error("The first file Material Asset was not embedded.");
  const renamedSourceId = Math.max(...renamedFile.assets.map((asset) => asset.assetId)) + 2000;
  const renamedExtension =
    renamedAsset.filename.lastIndexOf(".") >= 0
      ? renamedAsset.filename.slice(renamedAsset.filename.lastIndexOf("."))
      : "";
  renamedFile.assets.push({
    ...renamedAsset,
    assetId: renamedSourceId,
    filename: `renamed-copy${renamedExtension}`,
  });
  renamedConfiguration.materials.push({
    ...renamedMaterial,
    id: "renamed-material-item",
    title: "Renamed content Material",
    assetId: renamedSourceId,
  });
  renamedFile.questionKey = "renamed-content-source-absent";
  const renamedAssessment = await createAssessment(organizationId, {
    name: "Renamed embedded Asset assessment",
  });
  const renamedResponse = await createAssessmentQuestionRoute(
    request("POST", `/api/admin/assessments/${renamedAssessment.id}/questions`, cookie, {
      mode: "import",
      text: serialiseQuestionConfigFile(renamedFile),
    }),
    { params: Promise.resolve({ id: String(renamedAssessment.id) }) },
  );
  const renamedBody = (await renamedResponse.json()) as { ok?: boolean; key?: string; error?: string };
  assert(
    renamedResponse.status === 200 && renamedBody.ok === true && typeof renamedBody.key === "string",
    `same content under a new file name imports (${renamedBody.error ?? renamedResponse.status})`,
  );
  if (!renamedBody.key) return;
  const renamedCreated = await reload(organizationId, renamedBody.key);
  const renamedMaterials = (renamedCreated.configuration?.materials ?? []).filter((item) => item.kind === "file");
  const originalRenamedId = renamedMaterials.find((item) => item.id === renamedMaterial.id)?.assetId;
  const renamedCopyId = renamedMaterials.find((item) => item.id === "renamed-material-item")?.assetId;
  assert(
    originalRenamedId !== undefined && renamedCopyId !== undefined && originalRenamedId !== renamedCopyId,
    "same content under a new file name records a separate immutable Asset",
  );
  equal(
    renamedCreated.materialAssets.find((asset) => asset.id === originalRenamedId)?.contentHash,
    renamedCreated.materialAssets.find((asset) => asset.id === renamedCopyId)?.contentHash,
    "the separate Assets share the same content hash",
  );

  // Legacy v1 compatibility: a v1 file never embeds bytes; when its Asset ids
  // resolve on the source Question it imports by cloning them.
  const legacyFile = structuredClone(exported.file) as unknown as Record<string, unknown>;
  delete legacyFile.assets;
  legacyFile.format = QUESTION_CONFIG_FILE_LEGACY_FORMAT;
  const legacyText = JSON.stringify(legacyFile);
  const legacyParsed = parseQuestionConfigFile(legacyText, {
    questionKey: source.key,
    questionType: source.type,
  });
  assert(legacyParsed.ok, `the v1 compatibility file parses (${legacyParsed.ok ? "ok" : legacyParsed.error})`);
  if (legacyParsed.ok) {
    equal(legacyParsed.file.format, QUESTION_CONFIG_FILE_LEGACY_FORMAT, "the v1 file keeps its legacy format id");
    equal(legacyParsed.file.assets.length, 0, "a v1 file never carries embedded Assets");
  }
  const legacyAssessment = await createAssessment(organizationId, {
    name: "Legacy v1 import assessment",
  });
  const legacyResponse = await createAssessmentQuestionRoute(
    request("POST", `/api/admin/assessments/${legacyAssessment.id}/questions`, cookie, {
      mode: "import",
      text: legacyText,
    }),
    { params: Promise.resolve({ id: String(legacyAssessment.id) }) },
  );
  const legacyBody = (await legacyResponse.json()) as { ok?: boolean; key?: string; error?: string };
  assert(
    legacyResponse.status === 200 && legacyBody.ok === true && typeof legacyBody.key === "string",
    `a v1 file imports when its Asset ids resolve (${legacyBody.error ?? legacyResponse.status})`,
  );
  if (legacyBody.key) {
    const legacyCreated = await reload(organizationId, legacyBody.key);
    const legacyAssetIds = (legacyCreated.configuration?.materials ?? [])
      .filter((item) => item.kind === "file" && typeof item.assetId === "number")
      .map((item) => item.assetId as number);
    assert(
      legacyAssetIds.length > 0 && legacyAssetIds.every((id) => !referencedIds.includes(id)),
      "the v1 import clones the source Assets onto the new Question",
    );
  }

  // v1 with a missing source Question fails clearly.
  const legacyMissing = structuredClone(exported.file) as unknown as Record<string, unknown>;
  delete legacyMissing.assets;
  legacyMissing.format = QUESTION_CONFIG_FILE_LEGACY_FORMAT;
  legacyMissing.questionKey = "legacy-source-question-not-here";
  const legacyMissingAssessment = await createAssessment(organizationId, {
    name: "Legacy v1 missing source assessment",
  });
  const legacyMissingResponse = await createAssessmentQuestionRoute(
    request("POST", `/api/admin/assessments/${legacyMissingAssessment.id}/questions`, cookie, {
      mode: "import",
      text: JSON.stringify(legacyMissing),
    }),
    { params: Promise.resolve({ id: String(legacyMissingAssessment.id) }) },
  );
  const legacyMissingBody = (await legacyMissingResponse.json()) as { ok?: boolean; error?: string };
  assert(
    legacyMissingResponse.status === 422 &&
      typeof legacyMissingBody.error === "string" &&
      legacyMissingBody.error.includes("legacy-source-question-not-here") &&
      legacyMissingBody.error.includes("pfe-question-config/2"),
    "a v1 file whose source Assets do not resolve fails with a clear reason",
  );

  // v1 with the source Question present but a missing Asset id also fails clearly.
  const legacyBadAsset = structuredClone(legacyFile) as unknown as {
    snapshot: { configuration: { materials: Array<Record<string, unknown>> } };
  };
  const legacyMaterial = legacyBadAsset.snapshot.configuration.materials.find((item) => item.kind === "file");
  if (legacyMaterial) legacyMaterial.assetId = 999999;
  const legacyBadAssessment = await createAssessment(organizationId, {
    name: "Legacy v1 missing Asset assessment",
  });
  const legacyBadResponse = await createAssessmentQuestionRoute(
    request("POST", `/api/admin/assessments/${legacyBadAssessment.id}/questions`, cookie, {
      mode: "import",
      text: JSON.stringify(legacyBadAsset),
    }),
    { params: Promise.resolve({ id: String(legacyBadAssessment.id) }) },
  );
  const legacyBadBody = (await legacyBadResponse.json()) as { ok?: boolean; error?: string };
  assert(
    legacyBadResponse.status === 422 &&
      typeof legacyBadBody.error === "string" &&
      legacyBadBody.error.includes("999999") &&
      legacyBadBody.error.includes("not on Question"),
    "a v1 file with a missing Asset id fails naming the id and source Question",
  );

  // Malformed v2 files are refused with errors naming the offending part.
  const noAssets = structuredClone(exported.file) as unknown as Record<string, unknown>;
  delete noAssets.assets;
  const noAssetsParsed = parseQuestionConfigFile(JSON.stringify(noAssets), { questionType: source.type });
  assert(
    !noAssetsParsed.ok && /must carry an assets array/.test(noAssetsParsed.error),
    "a v2 file without assets is refused clearly",
  );
  const badBase64 = structuredClone(exported.file);
  badBase64.assets[0].base64 = "not base64!";
  const badBase64Parsed = parseQuestionConfigFile(JSON.stringify(badBase64), { questionType: source.type });
  assert(
    !badBase64Parsed.ok &&
      new RegExp(`asset 1 \\(\"`).test(badBase64Parsed.error) &&
      /base64/.test(badBase64Parsed.error),
    "a malformed embedded base64 value is refused naming the asset",
  );
  const missingEmbedded = structuredClone(exported.file);
  const sourceConfigForMissing = missingEmbedded.snapshot.configuration;
  const missingMaterial = sourceConfigForMissing?.materials.find((item) => item.kind === "file");
  if (missingMaterial && missingMaterial.assetId !== undefined) {
    missingEmbedded.assets = missingEmbedded.assets.filter((asset) => asset.assetId !== missingMaterial.assetId);
  }
  const missingEmbeddedParsed = parseQuestionConfigFile(JSON.stringify(missingEmbedded), {
    questionType: source.type,
  });
  assert(
    !missingEmbeddedParsed.ok && /references Asset id/.test(missingEmbeddedParsed.error),
    "a v2 file missing an embedded Asset for a reference is refused naming the Asset id",
  );
  const v1WithAssets = structuredClone(exported.file);
  v1WithAssets.format = QUESTION_CONFIG_FILE_LEGACY_FORMAT;
  const v1WithAssetsParsed = parseQuestionConfigFile(JSON.stringify(v1WithAssets), {
    questionType: source.type,
  });
  assert(
    !v1WithAssetsParsed.ok && /does not carry embedded assets/.test(v1WithAssetsParsed.error),
    "a v1 file carrying embedded Assets is refused",
  );
  const tampered = structuredClone(exported.file);
  tampered.questionKey = "tampered-hash-source-absent";
  const tamperedAsset = tampered.assets[0];
  const tamperedBytes = Uint8Array.from(Buffer.from(tamperedAsset.base64, "base64"));
  tamperedBytes[0] = (tamperedBytes[0] + 1) % 256;
  tamperedAsset.base64 = Buffer.from(tamperedBytes).toString("base64");
  const tamperedAssessment = await createAssessment(organizationId, {
    name: "Tampered embedded Asset assessment",
  });
  const tamperedResponse = await createAssessmentQuestionRoute(
    request("POST", `/api/admin/assessments/${tamperedAssessment.id}/questions`, cookie, {
      mode: "import",
      text: serialiseQuestionConfigFile(tampered),
    }),
    { params: Promise.resolve({ id: String(tamperedAssessment.id) }) },
  );
  const tamperedBody = (await tamperedResponse.json()) as { ok?: boolean; error?: string };
  assert(
    tamperedResponse.status === 422 &&
      typeof tamperedBody.error === "string" &&
      tamperedBody.error.includes("content hash") &&
      tamperedBody.error.includes(tamperedAsset.filename),
    "an embedded Asset whose bytes do not match its content hash is refused naming it",
  );
  equal(
    QUESTION_CONFIG_FILE_MAX_BYTES,
    10 * 1024 * 1024,
    "the Question configuration file cap is 10 MiB",
  );
  const oversizeParsed = parseQuestionConfigFile(exportedText, {
    questionKey: source.key,
    questionType: source.type,
    byteLength: QUESTION_CONFIG_FILE_MAX_BYTES + 1,
  });
  assert(
    !oversizeParsed.ok && /larger than the 10 MB configuration-file limit/.test(oversizeParsed.error),
    "an over-cap v2 file is refused before parsing with the 10 MB limit message",
  );
  const understated = parseQuestionConfigFile(
    JSON.stringify({ ...JSON.parse(exportedText), pad: "x".repeat(QUESTION_CONFIG_FILE_MAX_BYTES) }),
    { questionKey: source.key, questionType: source.type, byteLength: 1 },
  );
  assert(
    !understated.ok && /larger than the 10 MB configuration-file limit/.test(understated.error),
    "a client-understated byteLength cannot bypass the server-measured 10 MB cap",
  );

  // Answer-key files never emit or retain Materials in v2.
  const answerKey = await reload(organizationId, "it-json-incident-extraction");
  const answerKeyResponse = await exportConfigurationRoute(
    request("GET", `/api/admin/questions/${answerKey.key}/configuration/export`, cookie),
    { params: Promise.resolve({ key: answerKey.key }) },
  );
  const answerKeyText = await answerKeyResponse.text();
  const answerKeyParsed = parseQuestionConfigFile(answerKeyText, {
    questionKey: answerKey.key,
    questionType: answerKey.type,
  });
  assert(answerKeyParsed.ok, `the answer-key v2 file parses (${answerKeyParsed.ok ? "ok" : answerKeyParsed.error})`);
  if (answerKeyParsed.ok) {
    equal(answerKeyParsed.file.format, "pfe-question-config/2", "the answer-key export is v2");
    equal(answerKeyParsed.file.assets.length, 0, "an answer-key v2 file carries no embedded Assets");
    assert(!("materials" in answerKeyParsed.file.snapshot), "an answer-key v2 file carries no Materials");
  }
}


async function testAssessmentConfigFileContractAndRoundTrip(
  organizationId: number,
  admin: AuthIdentity,
): Promise<void> {
  const cookie = (await createSessionCookie(admin)).header;
  const actor = { userId: admin.userId, name: admin.name };
  const defaultSettings = {
    name: "Empty assessment config",
    type: "Foundational AI Skills" as const,
    description: "",
    dueDate: null,
    weights: { output: 45, prompt: 45, token_efficiency: 10 },
    attemptPolicy: { maxAttempts: 1, unlimitedAttempts: false, attemptAggregation: "highest" as const },
    timeLimitSeconds: 1800,
  };

  // Pure Assessment config file contract (#427).
  equal(ASSESSMENT_CONFIG_FILE_MAX_BYTES, 25 * 1024 * 1024, "the Assessment configuration file cap is 25 MiB");
  equal(
    assessmentConfigFileName("Q3 customer insight"),
    "Q3 customer insight-assessment-config.json",
    "the download filename is <name>-assessment-config.json",
  );
  const sanitisedName = assessmentConfigFileName('A/B: "C"');
  assert(
    !sanitisedName.includes("/") &&
      !sanitisedName.includes(":") &&
      !sanitisedName.includes('"') &&
      sanitisedName.endsWith("-assessment-config.json"),
    "an unsafe Assessment name is sanitised for the download filename",
  );
  const emptyFile = buildAssessmentConfigFile({
    exportedAt: "2026-12-17T09:00:00.000Z",
    actor,
    assessment: defaultSettings,
    questions: [],
  });
  equal(emptyFile.format, ASSESSMENT_CONFIG_FILE_FORMAT, "the built file declares pfe-assessment-config/1");
  const emptyText = serialiseAssessmentConfigFile(emptyFile);
  const emptyParsed = parseAssessmentConfigFile(emptyText);
  assert(emptyParsed.ok, `an Assessment file with no Questions parses cleanly (${emptyParsed.ok ? "ok" : emptyParsed.error})`);
  if (emptyParsed.ok) {
    equal(emptyParsed.file.assessment, defaultSettings, "the Assessment settings round-trip unchanged");
    equal(emptyParsed.file.questions.length, 0, "the Questions array round-trips unchanged");
  }
  const notJson = parseAssessmentConfigFile("{ this is not json");
  assert(!notJson.ok && notJson.error === "This file is not valid JSON.", "malformed JSON is refused clearly");
  const wrongFormat = structuredClone(emptyFile) as unknown as Record<string, unknown>;
  wrongFormat.format = "pfe-assessment-config/2";
  const wrongFormatParsed = parseAssessmentConfigFile(JSON.stringify(wrongFormat));
  assert(
    !wrongFormatParsed.ok && /format version is not supported/.test(wrongFormatParsed.error),
    "an unsupported Assessment file format is refused clearly",
  );
  const missingQuestions = structuredClone(emptyFile) as unknown as Record<string, unknown>;
  delete missingQuestions.questions;
  const missingQuestionsParsed = parseAssessmentConfigFile(JSON.stringify(missingQuestions));
  assert(
    !missingQuestionsParsed.ok && /must carry a questions array/.test(missingQuestionsParsed.error),
    "an Assessment file without Questions is refused naming the part",
  );
  const missingName = structuredClone(emptyFile);
  (missingName.assessment as unknown as Record<string, unknown>).name = " ";
  const missingNameParsed = parseAssessmentConfigFile(JSON.stringify(missingName));
  assert(
    !missingNameParsed.ok && /assessment\.name/.test(missingNameParsed.error),
    "a missing Assessment name is refused naming assessment.name",
  );
  const badWeight = structuredClone(emptyFile);
  badWeight.assessment.weights.output = 101;
  const badWeightParsed = parseAssessmentConfigFile(JSON.stringify(badWeight));
  assert(
    !badWeightParsed.ok && /assessment\.weights\.output/.test(badWeightParsed.error),
    "an invalid weight is refused naming assessment.weights.output",
  );
  const badLimit = structuredClone(emptyFile);
  badLimit.assessment.timeLimitSeconds = 60;
  const badLimitParsed = parseAssessmentConfigFile(JSON.stringify(badLimit));
  assert(
    !badLimitParsed.ok && /assessment\.timeLimitSeconds/.test(badLimitParsed.error),
    "an invalid time limit is refused naming assessment.timeLimitSeconds",
  );
  const badPolicy = structuredClone(emptyFile);
  badPolicy.assessment.attemptPolicy.attemptAggregation =
    "median" as unknown as typeof badPolicy.assessment.attemptPolicy.attemptAggregation;
  const badPolicyParsed = parseAssessmentConfigFile(JSON.stringify(badPolicy));
  assert(
    !badPolicyParsed.ok && /assessment\.attemptPolicy\.attemptAggregation/.test(badPolicyParsed.error),
    "an invalid Attempt policy is refused naming its field",
  );
  const badDueDate = structuredClone(emptyFile);
  badDueDate.assessment.dueDate = "2026-02-30";
  const badDueDateParsed = parseAssessmentConfigFile(JSON.stringify(badDueDate));
  assert(
    !badDueDateParsed.ok && /assessment\.dueDate/.test(badDueDateParsed.error),
    "an invalid due date is refused naming assessment.dueDate",
  );
  const oversizeParsed = parseAssessmentConfigFile(emptyText, {
    byteLength: ASSESSMENT_CONFIG_FILE_MAX_BYTES + 1,
  });
  assert(
    !oversizeParsed.ok && /larger than the 25 MB assessment configuration-file limit/.test(oversizeParsed.error),
    "an over-cap Assessment file is refused before parsing",
  );

  // Build an Assessment with saved settings, ordered Questions (one weighted with
  // embedded file/image/reference assets, one answer-key) and a named Examinee.
  const employees = await listEmployees(organizationId);
  if (employees.length === 0) throw new Error("The seeded Organization needs at least one Employee.");
  const source = await createAssessment(organizationId, {
    name: "Assessment config source",
    description: "Full round-trip settings.",
    type: "Using AI Skills",
    timeLimitSeconds: 5400,
    dueDate: "2026-12-31",
  });
  const configured = await updateAssessmentDraft(organizationId, source.id, {
    weights: { output: 50, prompt: 40, token_efficiency: 10 },
    attemptPolicy: { maxAttempts: 3, unlimitedAttempts: false, attemptAggregation: "average" },
    examineeIds: [employees[0]!.id],
  });
  assert(configured?.examineeIds.length === 1, "the source Assessment carries one named Examinee");

  const exportQuestionText = async (key: string): Promise<string> => {
    const response = await exportConfigurationRoute(
      request("GET", `/api/admin/questions/${key}/configuration/export`, cookie),
      { params: Promise.resolve({ key }) },
    );
    assert(response.status === 200, `the seeded Question "${key}" exports a configuration file`);
    return response.text();
  };
  const addQuestionFromText = async (assessmentId: number, text: string): Promise<string> => {
    const response = await createAssessmentQuestionRoute(
      request("POST", `/api/admin/assessments/${assessmentId}/questions`, cookie, {
        mode: "import",
        text,
      }),
      { params: Promise.resolve({ id: String(assessmentId) }) },
    );
    const body = (await response.json()) as { ok?: boolean; key?: string; error?: string };
    assert(
      response.status === 200 && body.ok === true && typeof body.key === "string",
      `the seeded Question config imports into the source Assessment (${body.error ?? response.status})`,
    );
    return body.key!;
  };
  const weightedKey = await addQuestionFromText(
    source.id,
    await exportQuestionText("finance-gross-margin-bridge-workbook"),
  );
  const answerKeyKey = await addQuestionFromText(
    source.id,
    await exportQuestionText("it-json-incident-extraction"),
  );
  const sourceWeighted = await reload(organizationId, weightedKey);
  const sourceAnswerKey = await reload(organizationId, answerKeyKey);
  assert(
    sourceAnswerKey.configuration === null && sourceWeighted.configuration !== null,
    "the source Assessment carries one answer-key and one weighted Question",
  );
  // Reverse the creation order so the ordered Questions assertion proves the
  // file carries the saved order, not creation order.
  const reordered = await updateAssessmentDraft(organizationId, source.id, {
    questionIds: [sourceAnswerKey.id, sourceWeighted.id],
  });
  assert(
    reordered?.questions.map((question) => question.key).join(",") === `${answerKeyKey},${weightedKey}`,
    "the source Assessment saves its Question order",
  );

  // Export from the saved state through the route.
  const exportResponse = await exportAssessmentConfigRoute(
    request("GET", `/api/admin/assessments/${source.id}/configuration/export`, cookie),
    { params: Promise.resolve({ id: String(source.id) }) },
  );
  const exportedText = await exportResponse.text();
  equal(exportResponse.status, 200, "the Assessment export route returns the configuration file");
  assert(
    (exportResponse.headers.get("content-disposition") ?? "").includes(
      `filename*=UTF-8''${encodeURIComponent("Assessment config source-assessment-config.json")}`,
    ),
    "the export response carries the sanitised Assessment filename",
  );
  const secondExportResponse = await exportAssessmentConfigRoute(
    request("GET", `/api/admin/assessments/${source.id}/configuration/export`, cookie),
    { params: Promise.resolve({ id: String(source.id) }) },
  );
  equal(
    await secondExportResponse.text(),
    exportedText,
    "two exports of the same saved Assessment state are byte-identical",
  );
  const parsed = parseAssessmentConfigFile(exportedText);
  assert(parsed.ok, `the exported Assessment file parses (${parsed.ok ? "ok" : parsed.error})`);
  if (!parsed.ok) return;
  equal(parsed.file.format, ASSESSMENT_CONFIG_FILE_FORMAT, "the exported file is pfe-assessment-config/1");
  const oversizedQuestionFile = structuredClone(parsed.file) as unknown as {
    questions: Record<string, unknown>[];
  };
  oversizedQuestionFile.questions[0]!.pad = "x".repeat(10 * 1024 * 1024 + 1);
  const oversizedQuestionParsed = parseAssessmentConfigFile(JSON.stringify(oversizedQuestionFile));
  assert(
    !oversizedQuestionParsed.ok &&
      /questions\[0\]/.test(oversizedQuestionParsed.error) &&
      /10 MB/.test(oversizedQuestionParsed.error),
    "a nested Question entry over the 10 MiB Question cap is refused naming the Question part",
  );
  equal(parsed.file.assessment.name, "Assessment config source", "the file carries the Assessment name");
  equal(parsed.file.assessment.type, "Using AI Skills", "the file carries the Assessment type");
  equal(parsed.file.assessment.description, "Full round-trip settings.", "the file carries the description");
  equal(parsed.file.assessment.dueDate, "2026-12-31", "the file carries the due date");
  equal(
    parsed.file.assessment.weights,
    { output: 50, prompt: 40, token_efficiency: 10 },
    "the file carries the scoring weights",
  );
  equal(
    parsed.file.assessment.attemptPolicy,
    { maxAttempts: 3, unlimitedAttempts: false, attemptAggregation: "average" },
    "the file carries the Attempt policy",
  );
  equal(parsed.file.assessment.timeLimitSeconds, 5400, "the file carries the time limit");
  equal(
    parsed.file.questions.map((question) => question.questionKey).join(","),
    `${answerKeyKey},${weightedKey}`,
    "the file carries the Questions in saved delivery order",
  );
  for (const entry of parsed.file.questions) {
    const question = await reload(organizationId, entry.questionKey);
    const [latest] = await configurationHistory(organizationId, question.id);
    if (!latest) throw new Error(`The exported Question "${entry.questionKey}" has no saved version.`);
    equal(entry.questionType, question.type, "the Question entry carries its fixed type");
    equal(entry.title, question.title, "the Question entry carries its display title");
    equal(entry.desiredAnswer, question.desiredAnswer, "the Question entry carries its Expected output");
    equal(entry.version, latest.version, "the Question entry carries its saved version number");
    equal(entry.snapshot, latest.snapshot, "the Question entry carries its full configuration snapshot");
    equal(entry.hashes.configHash, latest.configHash, "the Question entry carries its fingerprints");
  }
  const exportedAnswerKey = parsed.file.questions[0]!;
  const exportedWeighted = parsed.file.questions[1]!;
  equal(exportedAnswerKey.assets.length, 0, "an answer-key Question entry carries no embedded Assets");
  assert(
    exportedAnswerKey.snapshot.configuration === null &&
      (exportedAnswerKey.snapshot as unknown as Record<string, unknown>)["materials"] === undefined,
    "an answer-key Question entry carries no configuration document or Materials",
  );
  const weightedConfiguration = exportedWeighted.snapshot.configuration;
  if (!weightedConfiguration) throw new Error("The exported weighted Question needs its configuration.");
  const referencedAssetIds = [
    ...new Set([
      ...weightedConfiguration.materials
        .filter((item) => item.kind === "file" && typeof item.assetId === "number")
        .map((item) => item.assetId as number),
      ...(weightedConfiguration.referenceConversation?.turns ?? []).flatMap((turn) =>
        (turn.attachments ?? [])
          .filter((attachment) => attachment.source === "upload" && typeof attachment.assetId === "number")
          .map((attachment) => attachment.assetId as number),
      ),
      ...(weightedConfiguration.referencePromptAttachments ?? [])
        .filter((attachment) => attachment.source === "upload" && typeof attachment.assetId === "number")
        .map((attachment) => attachment.assetId as number),
    ]),
  ];
  assert(
    referencedAssetIds.length > 0 &&
      exportedWeighted.assets.map((asset) => asset.assetId).sort((a, b) => a - b).join(",") ===
        [...referencedAssetIds].sort((a, b) => a - b).join(","),
    "the weighted Question entry embeds every referenced Asset exactly once",
  );
  for (const asset of exportedWeighted.assets) {
    const record = sourceWeighted.materialAssets.find((candidate) => candidate.id === asset.assetId);
    assert(record !== undefined, "the embedded Asset belongs to the source Question");
    equal(asset.contentHash, record!.contentHash, "the embedded Asset carries its content hash");
    equal(asset.filename, record!.filename, "the embedded Asset carries its filename");
    equal(asset.mimeType, record!.mimeType, "the embedded Asset carries its MIME type");
    equal(asset.sizeBytes, record!.sizeBytes, "the embedded Asset carries its byte size");
    const bytes = Uint8Array.from(Buffer.from(asset.base64, "base64"));
    equal(sha256Bytes(bytes), record!.contentHash, "the embedded base64 bytes match the content hash");
  }

  // Import through the list route: a new draft Assessment + fresh Question keys,
  // Assets recreated without the source deployment, no Examinees, source intact.
  const importFile = structuredClone(parsed.file);
  importFile.assessment.name = "Assessment config imported copy";
  for (const entry of importFile.questions) {
    entry.questionKey = `source-absent-${entry.questionKey}`;
  }
  const importText = serialiseAssessmentConfigFile(importFile);
  const importResponse = await importAssessmentConfigRoute(
    request("POST", "/api/admin/assessments/import", cookie, {
      text: importText,
      byteLength: new TextEncoder().encode(importText).byteLength,
    }),
  );
  const importBody = (await importResponse.json()) as {
    ok?: boolean;
    assessmentId?: number;
    questionKeys?: string[];
    error?: string;
  };
  assert(
    importResponse.status === 200 &&
      importBody.ok === true &&
      typeof importBody.assessmentId === "number" &&
      Array.isArray(importBody.questionKeys),
    `the Assessment config imports from the list route (${importBody.error ?? importResponse.status})`,
  );
  if (typeof importBody.assessmentId !== "number") return;
  assert(importBody.assessmentId !== source.id, "import creates a new Assessment, never the source");
  const imported = await getAssessment(organizationId, importBody.assessmentId);
  if (!imported) throw new Error("The imported Assessment disappeared.");
  equal(imported.status, "draft", "the imported Assessment starts as a Draft");
  equal(imported.name, "Assessment config imported copy", "the imported Assessment keeps the file name");
  equal(imported.type, "Using AI Skills", "the imported Assessment keeps the file type");
  equal(imported.description, "Full round-trip settings.", "the imported Assessment keeps the description");
  equal(imported.dueDate, "2026-12-31", "the imported Assessment keeps the due date");
  equal(imported.weights, { output: 50, prompt: 40, token_efficiency: 10 }, "the imported Assessment keeps its weights");
  equal(
    imported.attemptPolicy,
    { maxAttempts: 3, unlimitedAttempts: false, attemptAggregation: "average" },
    "the imported Assessment keeps its Attempt policy",
  );
  equal(imported.timeLimitSeconds, 5400, "the imported Assessment keeps its time limit");
  equal(imported.examineeIds.length, 0, "named Examinees are not in the file and are not imported");
  equal(
    imported.questions.map((question) => question.type).join(","),
    `${exportedAnswerKey.questionType},${exportedWeighted.questionType}`,
    "the imported Assessment keeps the Question order and types",
  );
  const [importedAnswerKeyKey, importedWeightedKey] = imported.questions.map((question) => question.key);
  assert(
    importedAnswerKeyKey !== answerKeyKey &&
      importedWeightedKey !== weightedKey &&
      importedAnswerKeyKey !== importedWeightedKey &&
      imported.questions.every((question) => question.key !== weightedKey && question.key !== answerKeyKey),
    "the imported Questions get fresh keys",
  );
  const importedWeighted = await reload(organizationId, importedWeightedKey!);
  equal(importedWeighted.title, sourceWeighted.title, "the imported Question keeps its title");
  equal(
    importedWeighted.desiredAnswer,
    sourceWeighted.desiredAnswer,
    "the imported Question keeps its Expected output",
  );
  const assetIdentity = (assets: { contentHash: string; filename: string }[]): string =>
    assets
      .map((asset) => `${asset.contentHash}\u0000${asset.filename}`)
      .sort()
      .join("|");
  equal(
    assetIdentity(importedWeighted.materialAssets),
    assetIdentity(sourceWeighted.materialAssets),
    "the imported Question recreates the same content-addressed Assets",
  );
  assert(
    importedWeighted.materialAssets.every(
      (asset) => !sourceWeighted.materialAssets.some((sourceAsset) => sourceAsset.id === asset.id),
    ),
    "the imported Question owns new Asset rows, never the source Asset ids",
  );
  const storage = getObjectStorage();
  for (const asset of importedWeighted.materialAssets) {
    const object = await storage.getObject(asset.storageKey);
    assert(object !== null, "the imported Asset bytes are available without the source deployment");
    assert(
      object !== null && sha256Bytes(object.body) === asset.contentHash,
      "the imported Asset's stored bytes match its content hash",
    );
  }
  const importedConfiguration = importedWeighted.configuration;
  if (!importedConfiguration) throw new Error("The imported weighted Question has no configuration.");
  const importedReferencedIds = [
    ...new Set([
      ...importedConfiguration.materials
        .filter((item) => item.kind === "file" && typeof item.assetId === "number")
        .map((item) => item.assetId as number),
      ...(importedConfiguration.referenceConversation?.turns ?? []).flatMap((turn) =>
        (turn.attachments ?? [])
          .filter((attachment) => attachment.source === "upload" && typeof attachment.assetId === "number")
          .map((attachment) => attachment.assetId as number),
      ),
      ...(importedConfiguration.referencePromptAttachments ?? [])
        .filter((attachment) => attachment.source === "upload" && typeof attachment.assetId === "number")
        .map((attachment) => attachment.assetId as number),
    ]),
  ];
  assert(
    importedReferencedIds.length > 0 &&
      importedReferencedIds.every((id) => importedWeighted.materialAssets.some((asset) => asset.id === id)),
    "every imported Material and reference upload is remapped to the new Question's Assets",
  );
  const sourceStill = await getAssessment(organizationId, source.id);
  assert(
    sourceStill !== null &&
      sourceStill.name === "Assessment config source" &&
      sourceStill.examineeIds.length === 1 &&
      sourceStill.questions.map((question) => question.key).join(",") === `${answerKeyKey},${weightedKey}`,
    "import never overwrites or changes the existing Assessment",
  );

  // Asset deduplication inside an imported Question: duplicate content under the
  // same hash and filename shares one new immutable Asset row (ADR-0076).
  const dedupFile = structuredClone(parsed.file);
  dedupFile.assessment.name = "Assessment config dedup copy";
  const dedupWeighted = dedupFile.questions[1]!;
  const dedupConfiguration = dedupWeighted.snapshot.configuration;
  if (!dedupConfiguration) throw new Error("The dedup fixture needs a weighted Question configuration.");
  const dedupMaterial = dedupConfiguration.materials.find((item) => item.kind === "file");
  if (!dedupMaterial || dedupMaterial.assetId === undefined) throw new Error("The source needs a file Material.");
  const dedupAsset = dedupWeighted.assets.find((asset) => asset.assetId === dedupMaterial.assetId);
  if (!dedupAsset) throw new Error("The first file Material Asset was not embedded.");
  const duplicateSourceId = Math.max(...dedupWeighted.assets.map((asset) => asset.assetId)) + 5000;
  dedupWeighted.assets.push({ ...dedupAsset, assetId: duplicateSourceId });
  dedupConfiguration.materials.push({
    ...dedupMaterial,
    id: "duplicate-material-item",
    title: "Duplicate content Material",
    assetId: duplicateSourceId,
  });
  const dedupResponse = await importAssessmentConfigRoute(
    request("POST", "/api/admin/assessments/import", cookie, {
      text: serialiseAssessmentConfigFile(dedupFile),
    }),
  );
  const dedupBody = (await dedupResponse.json()) as {
    ok?: boolean;
    assessmentId?: number;
    questionKeys?: string[];
    error?: string;
  };
  assert(
    dedupResponse.status === 200 &&
      dedupBody.ok === true &&
      typeof dedupBody.questionKeys?.[1] === "string",
    `duplicate embedded content imports through the Assessment file (${dedupBody.error ?? dedupResponse.status})`,
  );
  if (typeof dedupBody.questionKeys?.[1] !== "string") return;
  const dedupCreated = await reload(organizationId, dedupBody.questionKeys[1]);
  const dedupMaterials = (dedupCreated.configuration?.materials ?? []).filter((item) => item.kind === "file");
  equal(
    dedupMaterials.find((item) => item.id === dedupMaterial.id)?.assetId,
    dedupMaterials.find((item) => item.id === "duplicate-material-item")?.assetId,
    "duplicate identical content and filename shares one new Asset",
  );
  equal(
    dedupCreated.materialAssets.filter((asset) => asset.contentHash === dedupAsset.contentHash).length,
    1,
    "duplicate identical content and filename records one immutable Asset row",
  );

  // Legacy v1 Question entries remain importable inside an Assessment file when
  // their Asset ids resolve on the source Question named by the entry.
  const seededExportResponse = await exportConfigurationRoute(
    request("GET", "/api/admin/questions/finance-gross-margin-bridge-workbook/configuration/export", cookie),
    { params: Promise.resolve({ key: "finance-gross-margin-bridge-workbook" }) },
  );
  const seededParsed = parseQuestionConfigFile(await seededExportResponse.text(), {
    questionKey: "finance-gross-margin-bridge-workbook",
    questionType: "conversation",
  });
  assert(seededParsed.ok, "the seeded Conversation exports its v2 Question file");
  if (!seededParsed.ok) return;
  const legacyQuestion = {
    ...seededParsed.file,
    format: QUESTION_CONFIG_FILE_LEGACY_FORMAT,
    title: "Legacy imported Conversation",
    desiredAnswer: "",
  } as Record<string, unknown>;
  delete legacyQuestion.assets;
  const legacyAssessmentFile = {
    format: ASSESSMENT_CONFIG_FILE_FORMAT,
    exportedAt: "2026-12-17T09:00:00.000Z",
    actor,
    assessment: defaultSettings,
    questions: [legacyQuestion],
  };
  const legacyResponse = await importAssessmentConfigRoute(
    request("POST", "/api/admin/assessments/import", cookie, {
      text: JSON.stringify(legacyAssessmentFile),
    }),
  );
  const legacyBody = (await legacyResponse.json()) as {
    ok?: boolean;
    assessmentId?: number;
    questionKeys?: string[];
    error?: string;
  };
  assert(
    legacyResponse.status === 200 &&
      legacyBody.ok === true &&
      typeof legacyBody.questionKeys?.[0] === "string",
    `a legacy v1 Question entry imports inside an Assessment file (${legacyBody.error ?? legacyResponse.status})`,
  );
  if (typeof legacyBody.questionKeys?.[0] !== "string") return;
  const legacyCreated = await reload(organizationId, legacyBody.questionKeys[0]);
  assert(
    legacyCreated.key !== "finance-gross-margin-bridge-workbook" &&
      legacyCreated.materialAssets.length === seededParsed.file.assets.length,
    "the legacy Question entry gets a fresh key and clones the resolved Assets",
  );
  equal(
    assetIdentity(legacyCreated.materialAssets),
    assetIdentity(seededParsed.file.assets),
    "the legacy entry clones the source Question's Assets",
  );

  // Malformed, unsupported and over-cap imports fail through the route naming
  // the offending part, and access rules match the other admin config routes.
  const malformedResponse = await importAssessmentConfigRoute(
    request("POST", "/api/admin/assessments/import", cookie, { text: "{ not json" }),
  );
  const malformedBody = (await malformedResponse.json()) as { error?: string };
  assert(
    malformedResponse.status === 422 && malformedBody.error === "This file is not valid JSON.",
    "a malformed Assessment import fails 422 with a clear message",
  );
  const unsupportedResponse = await importAssessmentConfigRoute(
    request("POST", "/api/admin/assessments/import", cookie, {
      text: JSON.stringify({ ...emptyFile, format: "pfe-assessment-config/9" }),
    }),
  );
  const unsupportedBody = (await unsupportedResponse.json()) as { error?: string };
  assert(
    unsupportedResponse.status === 422 && /format version is not supported/.test(unsupportedBody.error ?? ""),
    "an unsupported Assessment import fails 422 with a clear message",
  );
  const overCapResponse = await importAssessmentConfigRoute(
    request("POST", "/api/admin/assessments/import", cookie, {
      text: importText,
      byteLength: ASSESSMENT_CONFIG_FILE_MAX_BYTES + 1,
    }),
  );
  const overCapBody = (await overCapResponse.json()) as { error?: string };
  assert(
    overCapResponse.status === 422 && /25 MB assessment configuration-file limit/.test(overCapBody.error ?? ""),
    "an over-cap Assessment import fails 422 before parsing",
  );
  const badQuestionFile = structuredClone(parsed.file) as unknown as {
    questions: { snapshot: { shell: Record<string, unknown> } }[];
  };
  badQuestionFile.questions[1]!.snapshot.shell.statement = 42;
  const badQuestionResponse = await importAssessmentConfigRoute(
    request("POST", "/api/admin/assessments/import", cookie, {
      text: JSON.stringify(badQuestionFile),
    }),
  );
  const badQuestionBody = (await badQuestionResponse.json()) as { error?: string };
  assert(
    badQuestionResponse.status === 422 && /questions\[1\]/.test(badQuestionBody.error ?? ""),
    "a malformed nested Question is refused naming questions[1]",
  );
  const badAssetFile = structuredClone(parsed.file) as unknown as {
    questions: { assets: { base64: string }[] }[];
  };
  badAssetFile.questions[1]!.assets[0]!.base64 = "not base64!";
  const badAssetResponse = await importAssessmentConfigRoute(
    request("POST", "/api/admin/assessments/import", cookie, {
      text: JSON.stringify(badAssetFile),
    }),
  );
  const badAssetBody = (await badAssetResponse.json()) as { error?: string };
  assert(
    badAssetResponse.status === 422 &&
      /questions\[1\]/.test(badAssetBody.error ?? "") &&
      /assets\[0\]/.test(badAssetBody.error ?? "") &&
      /base64/.test(badAssetBody.error ?? ""),
    "a malformed nested Asset is refused naming questions[1] and assets[0]",
  );
  const anonymousExport = await exportAssessmentConfigRoute(
    request("GET", `/api/admin/assessments/${source.id}/configuration/export`, null),
    { params: Promise.resolve({ id: String(source.id) }) },
  );
  equal(anonymousExport.status, 401, "an unauthenticated Assessment export is refused");
  const anonymousImport = await importAssessmentConfigRoute(
    request("POST", "/api/admin/assessments/import", null, { text: importText }),
  );
  equal(anonymousImport.status, 401, "an unauthenticated Assessment import is refused");
  const crossOrigin = new Request("http://127.0.0.1:3100/api/admin/assessments/import", {
    method: "POST",
    headers: {
      origin: "https://evil.example",
      cookie,
      "content-type": "application/json",
    },
    body: JSON.stringify({ text: importText }),
  });
  const crossOriginImport = await importAssessmentConfigRoute(crossOrigin);
  equal(crossOriginImport.status, 403, "a cross-origin Assessment import is refused");
  const missingExport = await exportAssessmentConfigRoute(
    request("GET", "/api/admin/assessments/999999/configuration/export", cookie),
    { params: Promise.resolve({ id: "999999" }) },
  );
  equal(missingExport.status, 404, "a missing Assessment export is 404");
}

async function testSaveSemantics(organizationId: number, admin: AuthIdentity): Promise<void> {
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
  // The first save of the seeded Conversation also converts its legacy inline
  // Materials, so normalise once before asserting that an unchanged save is a
  // no-op. In the full suite an earlier case has already done this; standalone
  // case selection has not.
  const pendingNormalisation = await reload(organizationId, "sales-northwind-client-brief");
  await saveQuestionConfiguration(organizationId, pendingNormalisation.key, actor, {
    shell: shellOf(pendingNormalisation),
    configuration: configurationOf(pendingNormalisation),
  });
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
    { ...storedMaterial, disclosure: { ...storedMaterial.disclosure, downloadable: false, forwardable: false } },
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
    normalised.configuration?.materials[0]?.disclosure.downloadable === false,
    "a saved Material Item keeps Allow download off by default (#389)",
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
  console.log("the optional system prompt on a Single prompt (#323) and its Materials (#321)");
  const openPrompt = configurationOf(current);
  openPrompt.materials = [
    {
      id: "notes",
      title: "Notes",
      kind: "text",
      text: "Supplier notes.",
      disclosure: { shownToExaminee: true, inAgentContext: true, downloadable: true, forwardable: true },
    },
  ];
  openPrompt.harness.systemPrompt = "You are a helpful assistant for {{problemStatement}}. Use {{Notes}}.";
  const withPrompt = await saveQuestionConfiguration(organizationId, current.key, actor, {
    shell: shellOf(current),
    configuration: openPrompt,
  });
  assert(
    withPrompt.configuration?.harness.systemPrompt === "You are a helpful assistant for {{problemStatement}}. Use {{Notes}}.",
    "an Open-Ended Prompt may author an optional system prompt and resolve its identifiers (#323)",
  );
  assert(
    withPrompt.configuration?.harness.templateVariables.join(",") === "problemStatement,Notes",
    "the Single prompt's system-prompt identifiers are derived like a Conversation's",
  );
  assert(
    withPrompt.configuration?.materials.length === 1 && withPrompt.configuration?.materials[0]?.title === "Notes",
    "a Single prompt may author Materials (#321)",
  );
  const blankPrompt = configurationOf(withPrompt);
  blankPrompt.harness.systemPrompt = "   ";
  const blankPromptSaved = await saveQuestionConfiguration(organizationId, current.key, actor, {
    shell: shellOf(withPrompt),
    configuration: blankPrompt,
  });
  assert(
    blankPromptSaved.configuration?.harness.systemPrompt === null,
    "a whitespace-only system prompt stores as none: the agent sends no empty system message (#323)",
  );
  const legacyPrompt = configurationOf(blankPromptSaved);
  legacyPrompt.harness.systemPrompt = "Use {{questionContext}} and {{Notes}}.";
  const normalisedIdentifier = await saveQuestionConfiguration(organizationId, current.key, actor, {
    shell: shellOf(blankPromptSaved),
    configuration: legacyPrompt,
  });
  assert(
    normalisedIdentifier.configuration?.harness.systemPrompt === "Use {{problemStatement}} and {{Notes}}.",
    "a save normalises the legacy questionContext identifier to problemStatement (#322)",
  );
  assert(
    normalisedIdentifier.configuration?.harness.templateVariables.join(",") === "problemStatement,Notes",
    "the normalised identifier is what the configuration records",
  );
  const legacyCriteria = shellOf(blankPromptSaved);
  legacyCriteria.fields = legacyCriteria.fields.map((field) => ({
    ...field,
    description: "Use {{questionContext}} in the answer.",
  }));
  const normalisedCriteria = await saveQuestionConfiguration(organizationId, current.key, actor, {
    shell: legacyCriteria,
    configuration: configurationOf(normalisedIdentifier),
  });
  assert(
    normalisedCriteria.fields[0]?.description === "Use {{problemStatement}} in the answer.",
    "Assessment criteria normalise the legacy identifier on save (#322)",
  );

  const badPrompt = configurationOf(normalisedCriteria);
  badPrompt.harness.systemPrompt = "Use {{unknownVariable}} to answer.";
  const badPromptError = await saveQuestionConfiguration(organizationId, current.key, actor, {
    shell: shellOf(blankPromptSaved),
    configuration: badPrompt,
  }).then(
    () => null,
    (error: unknown) => error,
  );
  assert(
    (badPromptError as Error | null)?.message.includes("Unknown template variable") === true,
    "an unknown variable in the Single prompt system prompt is rejected like a Conversation's",
  );
  console.log("Files in the deliverable (#324)");
  const filesConfiguration = configurationOf(normalisedCriteria);
  filesConfiguration.fileCreation = { enabled: true, formats: ["csv", "md"] };
  const withFiles = await saveQuestionConfiguration(organizationId, current.key, actor, {
    shell: shellOf(normalisedCriteria),
    configuration: filesConfiguration,
  });
  equal(
    withFiles.configuration?.fileCreation,
    { enabled: true, formats: ["csv", "md"] },
    "the file-creation capability and its formats round-trip through a configuration version",
  );
  const unknownFormat = configurationOf(withFiles);
  unknownFormat.fileCreation = { enabled: true, formats: ["exe" as never] };
  const unknownFormatError = await saveQuestionConfiguration(organizationId, current.key, actor, {
    shell: shellOf(withFiles),
    configuration: unknownFormat,
  }).then(
    () => null,
    (error: unknown) => error,
  );
  assert(
    (unknownFormatError as Error | null)?.message.includes("csv, txt, md, xlsx") === true,
    "a format outside CSV/TXT/MD/XLSX is refused with the allowed list",
  );
  const emptyFormats = configurationOf(withFiles);
  emptyFormats.fileCreation = { enabled: true, formats: [] };
  const emptyFormatsError = await saveQuestionConfiguration(organizationId, current.key, actor, {
    shell: shellOf(withFiles),
    configuration: emptyFormats,
  }).then(
    () => null,
    (error: unknown) => error,
  );
  assert(
    (emptyFormatsError as Error | null)?.message.includes("at least one format") === true,
    "an enabled capability needs at least one format",
  );
  const offWithFormats = configurationOf(withFiles);
  offWithFormats.fileCreation = { enabled: false, formats: ["csv"] };
  const offSaved = await saveQuestionConfiguration(organizationId, current.key, actor, {
    shell: shellOf(withFiles),
    configuration: offWithFormats,
  });
  equal(
    offSaved.configuration?.fileCreation,
    { enabled: false, formats: [] },
    "turning the capability off stores no formats",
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

  console.log("the Conversation system prompt is optional at Ready (#323)");
  const withoutPrompt = configurationOf(conversation);
  withoutPrompt.harness.systemPrompt = null;
  const savedWithoutPrompt = await saveQuestionConfiguration(organizationId, conversation.key, actor, {
    shell: shellOf(conversation),
    configuration: withoutPrompt,
  });
  assert(
    savedWithoutPrompt.configuration?.harness.systemPrompt === null,
    "a Conversation may store no system prompt",
  );
  const gate = materialGate(savedWithoutPrompt);
  assert(
    !gate.reason.includes("system prompt"),
    "Ready no longer refuses a Conversation for having no system prompt",
  );
}

async function testTypeChangeAndNewQuestion(organizationId: number, admin: AuthIdentity): Promise<void> {
  const actor = { userId: admin.userId, name: admin.name };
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
  console.log("the detailed field editor round-trips through the HTTP save");
  // A fresh Conversation Question. With Prompting customisation on (the default,
  // #390) every Prompting row round-trips like a Deliverable row: title,
  // criteria, scoring rule, target, weight, guidance and Behaviour tag. The
  // deployment kill switch's locked five are exercised separately below.
  const libraryFunctions = await listFunctions(organizationId);
  const libraryQuestion = await createQuestion(
    organizationId,
    {
      functionId: libraryFunctions[0].id,
      title: "Library round-trip instrument",
      type: "conversation",
      statement: "This Question proves the detailed field editor and save path end to end.",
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
    catalogue.instrumentVersion === "conversation-default@0.4" &&
      catalogue.fields.map((field) => field.key).join(",") === FIXED_CONVERSATION_KEYS.join(","),
    "the constant catalogue is exactly the five fixed Conversation rubrics (#281)",
  );
  const baseShell = shellOf(libraryQuestion);
  const guidance = "The case notes name the sponsor; point at them when the risk matters.";
  const deliverableDraft: RubricField = {
    key: "del_custom_brief",
    label: "Delivers a custom brief",
    description: "The submission delivers the brief the task asked for, in the required form.",
    kind: "count_at_least",
    target: 2,
    weight: 1.5,
    dimension: "output",
    guidance: null,
    behaviour: "Evidence discipline",
    sortOrder: FIXED_CONVERSATION_KEYS.length,
  };
  // The submitted Prompting rows deliberately carry full edits: the save path
  // must persist them as authored (the keys stay stable).
  const submittedFields: RubricField[] = [
    ...fixedConversationFields().map((field, index) => ({
      ...field,
      label: index === 0 ? "Clarifies the goal and the intended use" : field.label,
      kind: index === 0 ? ("count_at_least" as const) : field.kind,
      target: index === 0 ? 2 : field.target,
      weight: index === 0 ? 1.5 : field.weight,
      dimension: field.dimension,
      guidance: index === 0 ? guidance : null,
    })),
    deliverableDraft,
  ];
  const roundTripSave = await workbenchPutRoute(
    request("PUT", `/api/admin/questions/${libraryQuestion.key}/configuration`, cookie, {
      question: { ...baseShell, fields: submittedFields },
      configuration: configurationOf(libraryQuestion),
    }),
    { params: Promise.resolve({ key: libraryQuestion.key }) },
  );
  const roundTripBody = await body<{ ok?: boolean; error?: string }>(roundTripSave);
  assert(
    roundTripSave.status === 200 && roundTripBody.ok === true,
    `the HTTP save of edited Prompting rows plus a custom Deliverable succeeds (${roundTripBody.error ?? ""})`,
  );
  const reread = await reload(organizationId, libraryQuestion.key);
  equal(
    reread.fields.filter((field) => field.dimension === "prompt").map((field) => field.key),
    [...FIXED_CONVERSATION_KEYS],
    "the saved instrument carries exactly the five fixed Conversation rubrics",
  );
  const editedPrompt = reread.fields.find((field) => field.key === fixedConversationFields()[0].key);
  assert(editedPrompt !== undefined, "the submitted Prompting rubric keeps its stable key");
  if (editedPrompt) {
    equal(editedPrompt.label, "Clarifies the goal and the intended use", "a Prompting title is editable and round-trips (#390)");
    equal(editedPrompt.kind, "count_at_least", "a Prompting Scoring rule is editable and round-trips (#390)");
    equal(editedPrompt.target, 2, "a Prompting Target Value is editable and round-trips (#390)");
    equal(editedPrompt.weight, 1.5, "a Prompting Weight is editable and round-trips (#390)");
    equal(editedPrompt.dimension, "prompt", "the edited row stays in the Prompting dimension");
    assert(!("sourceRef" in editedPrompt), "a Prompting rubric stores no retired source reference (#387)");
    equal(editedPrompt.guidance, guidance, "the per-Question guidance round-trips on the Prompting rubric");
    assert(!("elicitation" in editedPrompt), "the retired Applies-to declaration is never stored by a save");
  }
  const deliverable = reread.fields.find((field) => field.key === deliverableDraft.key);
  assert(deliverable !== undefined, "the authored Deliverable field is appended to scoring");
  if (deliverable) {
    equal(deliverable.label, deliverableDraft.label, "the Deliverable label round-trips");
    equal(deliverable.description, deliverableDraft.description, "the Deliverable assessment criteria round-trip");
    equal(deliverable.kind, "count_at_least", "the Deliverable Kind round-trips");
    equal(deliverable.target, 2, "the Deliverable target round-trips");
    equal(deliverable.weight, 1.5, "the Deliverable field weight round-trips");
    equal(deliverable.dimension, "output", "the Deliverable Dimension round-trips");
    assert(!("sourceRef" in deliverable), "the Deliverable stores no retired source reference (#387)");
    equal(deliverable.behaviour, "Evidence discipline", "the Deliverable Behaviour tag round-trips");
    assert(!("elicitation" in deliverable), "the Deliverable stores no retired Applies-to declaration");
  }
  equal(
    reread.fields.length,
    FIXED_CONVERSATION_KEYS.length + 1,
    "the round-trip keeps the five Prompting keys plus the authored Deliverable row",
  );

  // A later detailed edit to the Deliverable row must round-trip too.
  const editedDeliverableFields = submittedFields.map((field) =>
    field.key === deliverableDraft.key
      ? {
          ...field,
          label: "Delivers the owned brief",
          target: 5,
          weight: 2.5,
          sourceRef: "Self-designed",
          behaviour: "Audience and purpose" as const,
        }
      : field,
  );
  const deliverableEditSave = await workbenchPutRoute(
    request("PUT", `/api/admin/questions/${libraryQuestion.key}/configuration`, cookie, {
      question: { ...baseShell, fields: editedDeliverableFields },
      configuration: configurationOf(libraryQuestion),
    }),
    { params: Promise.resolve({ key: libraryQuestion.key }) },
  );
  assert(deliverableEditSave.status === 200, "the later detailed edit of the Deliverable field saves");
  const rereadEdited = await reload(organizationId, libraryQuestion.key);
  const editedDeliverable = rereadEdited.fields.find((field) => field.key === deliverableDraft.key);
  assert(editedDeliverable !== undefined, "the edited Deliverable field survives the round-trip");
  if (editedDeliverable) {
    equal(editedDeliverable.label, "Delivers the owned brief", "the Deliverable label edit round-trips");
    equal(editedDeliverable.target, 5, "the Deliverable target edit round-trips");
    equal(editedDeliverable.weight, 2.5, "the Deliverable weight edit round-trips");
    assert(!("sourceRef" in editedDeliverable), "the later edit stores no retired source reference (#387)");
    equal(editedDeliverable.behaviour, "Audience and purpose", "the Deliverable Behaviour edit round-trips");
    assert(!("elicitation" in editedDeliverable), "the later edit stores no retired declaration");
  }

  // A Behaviour-only edit is a real instrument change: it appends a version and
  // changes the fingerprint the validation certificate is bound to.
  const tagOnlyFields = editedDeliverableFields.map((field) =>
    field.key === deliverableDraft.key ? { ...field, behaviour: "Unclassified" as const } : field,
  );
  const tagOnlySave = await workbenchPutRoute(
    request("PUT", `/api/admin/questions/${libraryQuestion.key}/configuration`, cookie, {
      question: { ...baseShell, fields: tagOnlyFields },
      configuration: configurationOf(rereadEdited),
    }),
    { params: Promise.resolve({ key: libraryQuestion.key }) },
  );
  assert(tagOnlySave.status === 200, "a Behaviour-only edit of the Deliverable field saves");
  const rereadTagOnly = await reload(organizationId, libraryQuestion.key);
  equal(
    rereadTagOnly.configurationVersion,
    (rereadEdited.configurationVersion ?? 0) + 1,
    "a Behaviour-only edit appends a configuration version",
  );
  assert(
    rereadTagOnly.configHash !== rereadEdited.configHash,
    "a Behaviour-only edit changes the configuration fingerprint",
  );
  equal(
    rereadTagOnly.fields.find((field) => field.key === deliverableDraft.key)?.behaviour,
    "Unclassified",
    "the Behaviour-only edit round-trips Unclassified as an explicit value",
  );

  // The deployment kill switch (#390): when off, submitted Prompting rows are
  // reduced to the locked default five, preserving guidance; the authored
  // Deliverable rows remain editable. Historical snapshots stay readable.
  process.env.PROMPTING_CUSTOMISATION_ENABLED = "off";
  try {
    const lockedSave = await workbenchPutRoute(
      request("PUT", `/api/admin/questions/${libraryQuestion.key}/configuration`, cookie, {
        question: { ...baseShell, fields: submittedFields },
        configuration: configurationOf(rereadTagOnly),
      }),
      { params: Promise.resolve({ key: libraryQuestion.key }) },
    );
    const lockedBody = await body<{ ok?: boolean; error?: string }>(lockedSave);
    assert(lockedSave.status === 200 && lockedBody.ok === true, "a save with the Prompting kill switch off succeeds");
  } finally {
    delete process.env.PROMPTING_CUSTOMISATION_ENABLED;
  }
  const rereadLocked = await reload(organizationId, libraryQuestion.key);
  equal(
    rereadLocked.fields.filter((field) => field.dimension === "prompt").map((field) => field.key),
    [...FIXED_CONVERSATION_KEYS],
    "the kill switch reduces submitted Prompting rows to the locked default five",
  );
  const lockedFirst = rereadLocked.fields.find((field) => field.key === fixedConversationFields()[0].key);
  if (lockedFirst) {
    equal(lockedFirst.label, fixedConversationFields()[0].label, "the locked five restore their default title");
    equal(lockedFirst.kind, "boolean", "the locked five restore their default rule");
    equal(lockedFirst.target, 1, "the locked five restore their default target");
    equal(lockedFirst.weight, 1, "the locked five restore their default weight");
    equal(lockedFirst.guidance, guidance, "the locked five preserve the authored guidance");
  }
  equal(
    rereadLocked.fields.find((field) => field.key === deliverableDraft.key)?.label,
    deliverableDraft.label,
    "the Deliverable rows remain authored with the kill switch off",
  );
  // Historical snapshots stay readable when customisation is off.
  process.env.PROMPTING_CUSTOMISATION_ENABLED = "off";
  try {
    const history = await listQuestionConfigurations(organizationId, libraryQuestion.id);
    assert(
      history.some((version) => version.snapshot.shell.fields.some((field) => field.label === "Clarifies the goal and the intended use")),
      "a historical custom-Prompting snapshot stays readable with the kill switch off",
    );
  } finally {
    delete process.env.PROMPTING_CUSTOMISATION_ENABLED;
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
  const catalogue = loadDefaultConversationRubricCatalogue();
  equal(catalogue.fields.length, 5, "the default catalogue ships exactly the five fixed Conversation rubrics");
  equal(catalogue.instrumentVersion, "conversation-default@0.4", "the catalogue carries its instrument version");
  assert(catalogue.templateDeclared, "the default catalogue declares its template explicitly (#164)");
  equal(
    catalogue.fields.filter((field) => field.template).map((field) => field.key),
    [...FIXED_CONVERSATION_KEYS],
    "the catalogue's template is exactly the fixed five Conversation rubrics",
  );
  equal(
    catalogue.fields.filter((field) => !field.template).length,
    0,
    "the catalogue offers no opt-in Deliverable fields — the Deliverable dimension is per-Question (#284)",
  );
  const enabled = defaultEnabledInstrumentFields(catalogue);
  equal(enabled.length, 5, "the enabled default is the fixed five template fields");
  equal(enabled.filter((field) => field.dimension === "prompt").length, 5, "all five template fields are Conversation rubrics");
  equal(enabled.filter((field) => field.dimension === "output").length, 0, "the template authors no Deliverable field");
  assert(
    enabled.every((field) => !("elicitation" in field) && !("sourceRef" in field)),
    "a catalogue field carries no retired Applies-to or source-reference field (#387)",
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
  equal(created.fields.length, 5, "a new Conversation Question starts from the fixed five Conversation rubrics");
  equal(created.configurationVersion, 1, "the instrument is part of configuration version 1");
  equal(created.dimensionWeights.output, 45, "the default output weight is 45");
  equal(created.dimensionWeights.token_efficiency, 10, "the default Token Efficiency weight is 10");
  assert(
    created.fields.every((field) => !("elicitation" in field) && !("sourceRef" in field)),
    "the seeded template fields carry no retired declaration or source reference (#387)",
  );

  // Reword + re-provenance one field: an instrument change appends a version and
  // changes the fingerprint.
  const shell = shellOf(created);
  const editedFields = created.fields.map((field, index) =>
    index === 0 ? { ...field, label: "Clarifies the goal first" } : field,
  );
  const saved = await saveQuestionConfiguration(
    organizationId,
    created.key,
    { userId: admin.userId, name: admin.name },
    { shell: { ...shell, fields: editedFields }, configuration: configurationOf(created) },
  );
  equal(saved.configurationVersion, 2, "an instrument change appends a configuration version");
  assert(saved.configHash !== created.configHash, "the configuration hash covers the field edit");
  assert(!("elicitation" in saved.fields[0]), "the retired declaration is never stored on a save");
  assert(!("sourceRef" in saved.fields[0]), "the retired source reference is never stored on a save");
  const versions = await listQuestionConfigurations(organizationId, created.id);
  assert(
    !("elicitation" in versions[0].snapshot.shell.fields[0]) &&
      !("sourceRef" in versions[0].snapshot.shell.fields[0]),
    "the immutable configuration snapshot authors no retired fields (#387)",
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
  // (#164) loads and is not rewritten: the value stays verbatim in stored
  // history, and the live Question never reads it (#387).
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
      (legacyField as unknown as Record<string, unknown>).elicitation === "conditional",
    "a historical snapshot that carries the retired Applies-to value still loads and is never rewritten",
  );
  const legacyQuestion = await getQuestionByKey(organizationId, created.key);
  assert(
    legacyQuestion !== null && legacyQuestion.fields.length === 5,
    "the live Question loads from historical history without reading the retired value",
  );

  // Rollback restores the instrument from a snapshot as a new version.
  const rolled = await rollbackQuestionConfiguration(organizationId, created.id, 1, {
    userId: admin.userId,
    name: admin.name,
  });
  equal(rolled.configurationVersion, 3, "rollback appends a new version");
  assert(!("elicitation" in rolled.fields[0]) && !("sourceRef" in rolled.fields[0]), "rollback restores the instrument without the retired fields (#387)");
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
  const authoredKey = "finance-meridian-renewal-negotiation";
  const authored = loadQuestionRubricCatalogue(authoredKey);
  if (!authored) throw new Error(`The ${authoredKey} seed revision is required for the collision test.`);
  const authoredInstrument = conversationInstrumentFromCatalogue(authored);
  assert(
    authoredInstrument.fields.length > 0 &&
      authoredInstrument.fields.every((field) => field.dimension === "output"),
    "the colliding key has a committed seed-authored Deliverable revision (prompt rows are the fixed five, not per-Question)",
  );
  const constant = conversationInstrumentDefaults();
  equal(constant.fields.length, 5, "the constant default template is the fixed five Conversation rubrics");

  const slug = "constant-default-collision";
  const [organization] = await getDb()
    .insert(organizations)
    .values({ slug, name: "Constant default collision", createdAt: new Date().toISOString() })
    .returning({ id: organizations.id });
  const functionId = await insertFunction(organization.id, "operations", "Operations", 1);
  const collisionAssessment = await createAssessment(organization.id, { name: "Collision owner assessment" });
  const collided = await createQuestion(
    organization.id,
    {
      key: authoredKey,
      ownerAssessmentId: collisionAssessment.id,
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
  equal(collided.fields.length, 5, "a colliding Question key still receives the constant five-rubric template");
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
  equal(
    conversationTemplateVariables(),
    ["problemStatement", "materials"],
    "the reserved variables are the runtime-supplied set",
  );
  const valid = conversationTemplateContract("Use {{problemStatement}} then {{materials}}.");
  equal(valid.used, ["problemStatement", "materials"], "the contract derives the used variables in first-seen order");
  equal(conversationTemplateError(valid), null, "a reserved variable validates");
  const unknown = conversationTemplateContract("Use {{problemStatement}} and {{mystery}}.");
  equal(unknown.unknown, ["mystery"], "an unknown variable is the only refusal");
  equal(
    conversationTemplateError(unknown),
    "Unknown template variable {{mystery}}. Supported: {{problemStatement}}, {{materials}}.",
    "the refusal lists the supported variables",
  );
  const titleContext = {
    available: ["Vendor policy", "Renewal offer"],
    known: ["Vendor policy", "Renewal offer", "Out of context"],
    availableAliases: ["material_1", "material_2"],
  };
  equal(
    conversationTemplateVariables(titleContext),
    ["problemStatement", "materials", "Vendor policy", "Renewal offer"],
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
    "Unknown template variable {{Nope}}. Supported: {{problemStatement}}, {{materials}}, {{Vendor policy}}, {{Renewal offer}}.",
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
    deriveTemplateVariables("{{problemStatement}} {{materials}} {{problemStatement}}"),
    ["problemStatement", "materials"],
    "derived variables are unique and keep first-seen order",
  );
  equal(
    conversationTemplateContract("Use {{questionContext}} then {{materials}}.").unknown,
    [],
    "the legacy questionContext alias still validates a saved prompt (#322)",
  );
  assert(
    !conversationTemplateVariables(titleContext).includes("questionContext"),
    "the legacy alias is accepted but never offered (#322)",
  );
}

function testTemplateVariableInsertion(): void {
  // Chip insertion at the caret (#109): no browser involved — the workbench calls
  // this pure seam with the textarea's last known selection.
  equal(templateVariableSnippet("material_2"), "{{material_2}}", "a chip inserts the exact {{name}} snippet");
  equal(
    insertTemplateVariable("Lead with {{materials}}.", "material_1", { start: 10, end: 10 }),
    { text: "Lead with {{material_1}}{{materials}}.", caret: 24 },
    "a caret mid-text inserts at the caret and leaves the rest intact",
  );
  equal(
    insertTemplateVariable("Summarise {{materials}}.", "problemStatement", { start: 10, end: 23 }),
    { text: "Summarise {{problemStatement}}.", caret: 30 },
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
    ["materials", "problemStatement"],
    "the derived variable list is part of the configuration fingerprint",
  );
}


async function testReferenceConversationAuthoring(organizationId: number, admin: AuthIdentity): Promise<void> {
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
  const actor = { userId: admin.userId, name: admin.name };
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
}

/**
 * Authored completion allowances and reasoning effort (tickets #363/#364): a
 * pre-change document keeps absence on a no-op save; authored values are
 * instrument inputs that version, drop Ready, round-trip and refuse invalid
 * values; an unsupported reasoning effort is refused.
 */
async function testAuthoredCompletionAllowancesAndReasoningEffort(
  organizationId: number,
  admin: AuthIdentity,
): Promise<void> {
  const actor = { userId: admin.userId, name: admin.name };
  const question = await reload(organizationId, "operations-forecast-handover-audit");
  equal(
    question.configuration?.harness.limits.completionAllowanceTokens,
    undefined,
    "the seeded Question authors no completion allowance of its own",
  );
  equal(
    question.configuration?.harness.limits.retryCompletionAllowanceTokens,
    undefined,
    "the seeded Question authors no retry allowance of its own",
  );

  const unchanged = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: shellOf(question),
    configuration: configurationOf(question),
  });
  assert(
    unchanged.configurationVersion === question.configurationVersion && unchanged.configHash === question.configHash,
    "a no-op save of a configuration that does not author the allowances appends no version",
  );
  equal(
    unchanged.configuration?.harness.limits.completionAllowanceTokens,
    undefined,
    "the no-op save does not invent a completion allowance",
  );

  const authored = configurationOf(await reload(organizationId, question.key));
  authored.harness.limits.completionAllowanceTokens = 6_000;
  authored.harness.limits.retryCompletionAllowanceTokens = 12_000;
  authored.harness.model.reasoningEffort = "high";
  const saved = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: shellOf(await reload(organizationId, question.key)),
    configuration: authored,
  });
  assert(
    saved.configurationVersion === (question.configurationVersion ?? 0) + 1,
    "authoring the completion allowances and reasoning effort appends a configuration version",
  );
  assert(saved.configHash !== question.configHash, "the authored allowances and reasoning effort enter the configuration hash");
  assert(saved.material?.harnessHash !== question.material?.harnessHash, "they enter the harness hash, so Ready drops");
  equal(saved.configuration?.harness.limits.completionAllowanceTokens, 6_000, "the completion allowance round-trips");
  equal(saved.configuration?.harness.limits.retryCompletionAllowanceTokens, 12_000, "the retry allowance round-trips");
  equal(saved.configuration?.harness.model.reasoningEffort, "high", "the reasoning effort round-trips");

  const settled = await reload(organizationId, question.key);
  const repeat = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: shellOf(settled),
    configuration: configurationOf(settled),
  });
  assert(
    repeat.configurationVersion === settled.configurationVersion && repeat.configHash === settled.configHash,
    "saving the same authored allowances and reasoning effort again appends no version",
  );

  const invalidAllowance = configurationOf(await reload(organizationId, question.key));
  invalidAllowance.harness.limits.completionAllowanceTokens = 0;
  const allowanceError = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: shellOf(await reload(organizationId, question.key)),
    configuration: invalidAllowance,
  }).then(
    () => null,
    (caught: unknown) => caught,
  );
  assert(
    allowanceError instanceof ConfigurationSaveError && allowanceError.code === "INVALID_CONFIGURATION",
    "a zero completion allowance is refused on save",
  );
  assert(
    allowanceError instanceof ConfigurationSaveError &&
      allowanceError.message.includes("completionAllowanceTokens"),
    "the refusal names the invalid allowance field",
  );

  const invalidEffort = configurationOf(await reload(organizationId, question.key));
  (invalidEffort.harness.model as { reasoningEffort?: string }).reasoningEffort = "extreme";
  const effortError = await saveQuestionConfiguration(organizationId, question.key, actor, {
    shell: shellOf(await reload(organizationId, question.key)),
    configuration: invalidEffort,
  }).then(
    () => null,
    (caught: unknown) => caught,
  );
  assert(
    effortError instanceof ConfigurationSaveError && effortError.code === "INVALID_CONFIGURATION",
    "an unsupported reasoning effort is refused on save",
  );
  assert(
    effortError instanceof ConfigurationSaveError && effortError.message.includes("none, low, medium, high"),
    "the reasoning-effort refusal lists the supported values",
  );
  const afterRefusals = await reload(organizationId, question.key);
  assert(
    afterRefusals.configurationVersion === settled.configurationVersion,
    "a refused save appends no configuration version",
  );
}

async function testExplicitGoalAtLimit(organizationId: number, admin: AuthIdentity): Promise<void> {
  const actor = { userId: admin.userId, name: admin.name };
  const question = await reload(organizationId, "operations-forecast-handover-audit");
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
}

async function testUnreachableGoal(organizationId: number, admin: AuthIdentity): Promise<void> {
  const actor = { userId: admin.userId, name: admin.name };
  const cookie = (await createSessionCookie(admin)).header;
  const question = await reload(organizationId, "operations-forecast-handover-audit");
  const limit = question.configuration?.harness.limits.maxSessionTokens;
  if (limit === undefined) throw new Error("The seeded Open-Ended Question has no harness limits.");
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
}

async function testReadyRefusesStoredUnreachableGoal(organizationId: number, admin: AuthIdentity): Promise<void> {
  const actor = { userId: admin.userId, name: admin.name };
  const afterRefusal = await reload(organizationId, "operations-forecast-handover-audit");
  const limit = afterRefusal.configuration?.harness.limits.maxSessionTokens;
  if (limit === undefined) throw new Error("The seeded Open-Ended Question has no harness limits.");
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

/**
 * The one-reference-prompt contract (ticket T-20261214-001, ADR-0064): a Single
 * prompt stores one canonical `referencePrompt`, derives one internal replay case,
 * keeps legacy Test Case documents readable, and hashes the authored prompt.
 */
function testReferencePromptContract(): void {
  const base = defaultQuestionConfiguration({ type: "open_ended" });
  if (!base) throw new Error("An Open-Ended default configuration is required.");

  const authored = normaliseQuestionConfiguration(
    { ...base, referencePrompt: "  You are a meticulous financial auditor.  " },
    { type: "open_ended" },
  );
  assert(authored.ok, "a Reference prompt normalises cleanly");
  if (!authored.ok || authored.value === null) return;
  equal(authored.value.referencePrompt, "  You are a meticulous financial auditor.  ", "the authored prompt is stored verbatim");
  equal(authored.value.testCases.length, 1, "the contract derives exactly one internal replay case");
  equal(
    authored.value.testCases[0],
    {
      id: "reference-prompt",
      label: "Reference prompt",
      input: "",
      referenceAnswer: "You are a meticulous financial auditor.",
      isLiveCase: true,
    },
    "the derived case carries the trimmed prompt and no per-case input",
  );
  equal(
    referencePromptFromConfiguration(authored.value),
    "  You are a meticulous financial auditor.  ",
    "the editor reads the canonical prompt",
  );

  const legacyCases = [
    { id: "case-a", label: "Case A", input: "Input A", referenceAnswer: "Answer A", isLiveCase: true },
    { id: "case-b", label: "Case B", input: "Input B", referenceAnswer: "Answer B", isLiveCase: false },
  ];
  const legacy = normaliseQuestionConfiguration({ ...base, testCases: legacyCases }, { type: "open_ended" });
  assert(legacy.ok, "a legacy multi-case document still normalises");
  if (!legacy.ok || legacy.value === null) return;
  assert(legacy.value.referencePrompt === undefined, "a legacy document gains no Reference prompt until re-saved");
  equal(legacy.value.testCases, legacyCases, "a legacy document keeps its authored Test Cases untouched");
  equal(
    referencePromptFromConfiguration(legacy.value),
    "Answer A",
    "the editor shows the legacy live Reference Answer",
  );

  const blank = normaliseQuestionConfiguration({ ...base, referencePrompt: "   " }, { type: "open_ended" });
  assert(blank.ok, "a blank Reference prompt normalises as an empty draft");
  if (blank.ok && blank.value !== null) {
    equal(blank.value.testCases.length, 0, "a blank Reference prompt derives no replay case");
  }

  const bad = normaliseQuestionConfiguration({ ...base, referencePrompt: 42 }, { type: "open_ended" });
  assert(
    !bad.ok && bad.error === "Reference prompt must be text.",
    "a non-string Reference prompt is refused with a readable reason",
  );

  // Reference prompt attachments (#410): reference-only uploads and forwarded
  // Materials normalise, enter the fingerprint only when present, and round-trip
  // through the configuration file contract.
  const fileMaterial = {
    id: "brief",
    kind: "file" as const,
    title: "Brief",
    assetId: 7,
    disclosure: {
      shownToExaminee: true,
      downloadable: false,
      forwardable: true,
      inAgentContext: true,
    },
  };
  const withAttachments = normaliseQuestionConfiguration(
    {
      ...base,
      materials: [fileMaterial],
      referencePrompt: "Use the attached brief.",
      referencePromptAttachments: [
        { id: "upload:12", source: "upload", assetId: 12 },
        { id: "material:brief", source: "material", materialItemId: "brief" },
      ],
    },
    { type: "open_ended" },
  );
  assert(withAttachments.ok && withAttachments.value !== null, "Reference prompt attachments normalise cleanly");
  if (withAttachments.ok && withAttachments.value !== null) {
    equal(
      withAttachments.value.referencePromptAttachments?.map((attachment) => attachment.id).join(","),
      "upload:12,material:brief",
      "the Reference prompt attachment ids derive from their sources in order",
    );
    equal(
      withAttachments.value.referencePromptAttachments?.map((attachment) => attachment.source).join(","),
      "upload,material",
      "the Reference prompt keeps both attachment sources",
    );
    const explicitEmpty = normaliseQuestionConfiguration(
      { ...base, referencePrompt: "Use the brief.", referencePromptAttachments: [] },
      { type: "open_ended" },
    );
    assert(
      explicitEmpty.ok &&
        explicitEmpty.value !== null &&
        explicitEmpty.value.referencePromptAttachments === undefined,
      "an empty Reference prompt attachment list is omitted from the document",
    );
    const missingMaterial = normaliseQuestionConfiguration(
      {
        ...base,
        referencePromptAttachments: [{ id: "material:absent", source: "material", materialItemId: "absent" }],
      },
      { type: "open_ended" },
    );
    assert(
      !missingMaterial.ok && missingMaterial.error.includes("which is not on this Question"),
      "a Reference prompt attachment must name a Material Item on this Question",
    );
    const badSource = normaliseQuestionConfiguration(
      { ...base, referencePromptAttachments: [{ source: "url" }] },
      { type: "open_ended" },
    );
    assert(
      !badSource.ok && badSource.error.includes("Reference prompt attachment 1 source must be upload or material."),
      "a malformed Reference prompt attachment is refused with a readable reason",
    );
  }

  const shell = {
    type: "open_ended" as const,
    statement: "A statement",
    timeLimitSeconds: 600,
    nRuns: 1,
    dimensionWeights: { output: 45, prompt: 45, token_efficiency: 10 },
    capabilities: { ...DEFAULT_CAPABILITIES },
    maxAttempts: 2,
    unlimitedAttempts: false,
    attemptAggregation: "highest" as const,
    fields: [],
    options: [],
  };
  const legacyHash = computeConfigurationHash(shell, "open_ended", legacy.value);
  const promptHash = computeConfigurationHash(shell, "open_ended", authored.value);
  assert(legacyHash !== promptHash, "the authored Reference prompt participates in the configuration fingerprint");
  if (withAttachments.ok && withAttachments.value !== null) {
    const withAttachmentHash = computeConfigurationHash(shell, "open_ended", withAttachments.value);
    assert(
      withAttachmentHash !== promptHash,
      "Reference prompt attachments participate in the configuration fingerprint",
    );
    assert(
      computeConfigurationHash(
        shell,
        "open_ended",
        { ...authored.value, referencePromptAttachments: [] },
      ) === promptHash,
      "an empty Reference prompt attachment list leaves the fingerprint unchanged",
    );
    const embeddedAssets = [7, 12].map((assetId) => ({
      assetId,
      contentHash: "a".repeat(64),
      filename: `asset-${assetId}.txt`,
      mimeType: "text/plain",
      sizeBytes: 3,
      base64: "YWJj",
      extractedText: "abc",
      extraction: null,
    }));
    const parsedWithAttachments = parseQuestionConfigFile(
      JSON.stringify({
        format: QUESTION_CONFIG_FILE_FORMAT,
        questionKey: "finance-vendor-invoice-audit",
        questionType: "open_ended",
        version: 1,
        createdAt: "2026-12-14T09:00:00.000Z",
        actor: { userId: 1, name: "Admin" },
        hashes: { configHash: withAttachmentHash, harnessHash: "h", materialHash: "m" },
        snapshot: { shell, configuration: withAttachments.value },
        assets: embeddedAssets,
      }),
      { questionKey: "finance-vendor-invoice-audit", questionType: "open_ended" },
    );
    assert(
      parsedWithAttachments.ok,
      `an exported file carrying Reference prompt attachments parses cleanly (${parsedWithAttachments.ok ? "ok" : parsedWithAttachments.error})`,
    );
    if (parsedWithAttachments.ok) {
      equal(
        parsedWithAttachments.file.snapshot.configuration?.referencePromptAttachments?.length,
        2,
        "the file keeps the Reference prompt attachments",
      );
    }
    const malformedFile = parseQuestionConfigFile(
      JSON.stringify({
        format: QUESTION_CONFIG_FILE_FORMAT,
        questionKey: "finance-vendor-invoice-audit",
        questionType: "open_ended",
        version: 1,
        createdAt: "2026-12-14T09:00:00.000Z",
        actor: { userId: 1, name: "Admin" },
        hashes: { configHash: withAttachmentHash, harnessHash: "h", materialHash: "m" },
        snapshot: {
          shell,
          configuration: { ...withAttachments.value, referencePromptAttachments: "not-an-array" },
        },
        assets: embeddedAssets,
      }),
      { questionKey: "finance-vendor-invoice-audit", questionType: "open_ended" },
    );
    assert(!malformedFile.ok, "a malformed Reference prompt attachment list is refused by the file contract");
  }

  const parsed = parseQuestionConfigFile(
    JSON.stringify({
      format: QUESTION_CONFIG_FILE_FORMAT,
      questionKey: "finance-vendor-invoice-audit",
      questionType: "open_ended",
      version: 1,
      createdAt: "2026-12-14T09:00:00.000Z",
      actor: { userId: 1, name: "Admin" },
      hashes: { configHash: legacyHash, harnessHash: "h", materialHash: "m" },
      snapshot: { shell, configuration: authored.value },
      assets: [],
    }),
    { questionKey: "finance-vendor-invoice-audit", questionType: "open_ended" },
  );
  assert(parsed.ok, "an exported file carrying referencePrompt re-imports cleanly");
  if (parsed.ok && parsed.file.snapshot.configuration) {
    equal(
      parsed.file.snapshot.configuration.referencePrompt,
      "  You are a meticulous financial auditor.  ",
      "the file keeps the authored Reference prompt",
    );
    equal(parsed.file.snapshot.configuration.testCases.length, 1, "the file keeps the derived single case");
  }
}

let shared: { organizationId: number; admin: AuthIdentity } | null = null;

async function setup(): Promise<{ organizationId: number; admin: AuthIdentity }> {
  if (shared === null) {
    const { databaseName, summary } = await database("legacy");
    console.log(`Test database "${databaseName}"\n`);
    const admin = (await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD)) as AuthIdentity;
    shared = { organizationId: summary.organization.id, admin };
  }
  return shared;
}

function withShared(
  run: (shared: { organizationId: number; admin: AuthIdentity }) => Promise<void>,
): () => Promise<void> {
  return async () => {
    await run(await setup());
  };
}

process.env.OPERATOR_CONSOLE_ENABLED = "true";

testCase("Conversation template-variable contract (#40)", testTemplateContract);
testCase("Template-variable insertion (#109)", testTemplateVariableInsertion);
testCase("one Reference prompt contract (T-20261214-001)", testReferencePromptContract);
testCase(
  "seeded developer material migrates into version 1",
  withShared(({ organizationId }) => testSeedMigration(organizationId)),
);
testCase(
  "config workbench HTTP boundary",
  withShared(({ organizationId, admin }) => testHttpBoundary(organizationId, admin)),
);
testCase(
  "exported configuration file contract and round trip (#208/#209)",
  withShared(({ organizationId, admin }) => testConfigurationFileContract(organizationId, admin)),
);
testCase(
  "config export route (#208)",
  withShared(({ organizationId, admin }) => testConfigurationFileExportRoute(organizationId, admin)),
);
testCase(
  "Question creation requires its owning Assessment (#394)",
  withShared(({ organizationId, admin }) => testQuestionCreationOwnership(organizationId, admin)),
);
testCase(
  "Assessment builder placeholder Questions (#424)",
  withShared(({ organizationId, admin }) => testBuilderPlaceholderQuestions(organizationId, admin)),
);
testCase(
  "Ordering authoring: creation, item order as answer key, Rationale, no Materials and export/import (#401, #421)",
  withShared(({ organizationId, admin }) => testOrderingAuthoring(organizationId, admin)),
);
testCase(
  "Allow copying settings round-trip through save, patch, workbench, export and import (#389)",
  withShared(({ organizationId, admin }) => testAllowCopyRoundTrip(organizationId, admin)),
);
testCase(
  "config import clones the full Question configuration (#319)",
  withShared(({ organizationId, admin }) => testConfigurationFileClone(organizationId, admin)),
);
testCase(
  "Question config v2 embeds Assets, imports without the source, deduplicates and keeps v1 compatible (#426)",
  withShared(({ organizationId, admin }) => testQuestionConfigV2EmbeddedAssets(organizationId, admin)),
);
testCase(
  "Assessment config file exports and imports saved settings, ordered Questions and embedded Assets (#427)",
  withShared(({ organizationId, admin }) => testAssessmentConfigFileContractAndRoundTrip(organizationId, admin)),
);
testCase(
  "save appends an immutable version and drops Ready",
  withShared(({ organizationId, admin }) => testSaveSemantics(organizationId, admin)),
);
testCase(
  "the Goal token usage is an authored instrument input (ADR-0044)",
  withShared(({ organizationId, admin }) => testTokenGoals(organizationId, admin)),
);
testCase(
  "completion allowances and reasoning effort are authored instrument inputs (#363, #364)",
  withShared(({ organizationId, admin }) =>
    testAuthoredCompletionAllowancesAndReasoningEffort(organizationId, admin),
  ),
);
testCase(
  "an explicit goal equal to the Session token limit is still an instrument input (#144)",
  withShared(({ organizationId, admin }) => testExplicitGoalAtLimit(organizationId, admin)),
);
testCase(
  "an unreachable goal is refused on save and the Ready gate",
  withShared(({ organizationId, admin }) => testUnreachableGoal(organizationId, admin)),
);
testCase(
  "the Ready check refuses a stored unreachable goal even if a direct write bypassed the save",
  withShared(({ organizationId, admin }) => testReadyRefusesStoredUnreachableGoal(organizationId, admin)),
);
testCase(
  "a type change clears incompatible configuration",
  withShared(({ organizationId, admin }) => testTypeChangeAndNewQuestion(organizationId, admin)),
);
testCase(
  "conversation instrument authoring (ADR-0036, #59)",
  withShared(({ organizationId, admin }) => testConversationInstrument(organizationId, admin)),
);
testCase(
  "constant Conversation default for a colliding Question key (#165)",
  withShared(() => testConstantConversationDefault()),
);
testCase(
  "Reference Conversation authoring: Turn order is a real edit (#130)",
  withShared(({ organizationId, admin }) => testReferenceConversationAuthoring(organizationId, admin)),
);
});
