/**
 * Materials, Question Assets and Session configuration pinning (ADR-0028, ticket #34).
 *
 * The G7 file-pipeline gate for this batch, proving offline against real Postgres:
 *
 * - the configuration contract: ordered Material Items with their Disclosure
 *   channels (download is always on and no longer authored since #181),
 *   per-type normalisation, validation and hash participation (order, text,
 *   disclosure and file content hashes);
 * - the seeded Conversation migrates to one text item whose rendered
 *   `{{materials}}` is byte-identical to the pre-migration string;
 * - the admin Material upload route: authentication, CSRF, Admin role, the
 *   deployment flag, validation, malware scanning (fail closed), extraction
 *   (including the needs-OCR rejection), content-addressed storage and the
 *   immutable Question Asset row;
 * - short-lived signed downloads with a resource-type discriminator (an Artifact
 *   signature cannot verify for an Asset with the same id) and the clean-scan rule;
 * - the workbench save workflow: file items, missing-asset rejection, Ready
 *   invalidation with the material hashes in the reason, and rollback;
 * - Session configuration pinning: Turns after an edit still run the pinned
 *   Materials, and the Session report prints the version, hashes and items seen;
 * - the problem-screen derivation and the deployment flag defaults.
 *
 * No provider key, network, Python, Docker or token spend is needed. The database
 * is reset with `DROP SCHEMA public CASCADE`, so the target must end in `_test`.
 *
 * Run with: npm run test:materials
 */
import fs from "node:fs";
import path from "node:path";
import { closeDb, getDb } from "../src/lib/db/client";
import { closeQueueClient } from "../src/lib/queue/client";
import { POST as materialUploadRoute } from "../src/app/api/admin/questions/[key]/materials/assets/route";
import { GET as assetDownloadRoute } from "../src/app/api/question-assets/[id]/download/route";
import { PUT as configurationRoute } from "../src/app/api/admin/questions/[key]/configuration/route";
import { GET as exportConfigurationRoute } from "../src/app/api/admin/questions/[key]/configuration/export/route";
import { POST as rollbackRoute } from "../src/app/api/admin/questions/[key]/configuration/rollback/route";
import { createArtifactDownloadUrl } from "../src/lib/artifact-url";
import {
  authenticateUser,
  createEmployeeAccount,
  exchangeInvite,
  type AuthIdentity,
} from "../src/lib/auth/identity";
import { createSessionCookie } from "../src/lib/auth/session";
import {
  buildConfigurationWorkbench,
  rollbackQuestionConfiguration,
  saveQuestionConfiguration,
} from "../src/lib/configuration-service";
import { examineeMaterials } from "../src/lib/examinee-view";
import {
  finishSession,
  getSession,
  getSessionReport,
  startSession,
  submitTurn,
} from "../src/lib/engine";
import type { ConversationAgentRunner } from "../src/lib/engine/ports";
import { defaultConversationAgentRunner } from "../src/lib/engine/defaults";
import {
  DEFAULT_MATERIAL_DISCLOSURE,
  agentMaterialBlock,
  agentMaterialText,
  conversationTemplateValues,
  firstMaterialTitleError,
  materialIdentifierContext,
  materialTemplateValues,
  materialTitleError,
  titledMaterialValue,
} from "../src/lib/material-items";
import { inAgentContextImageMaterials } from "../src/lib/material-images";
import {
  conversationTemplateContract,
  conversationTemplateError,
  conversationTemplateVariables,
  deriveTemplateVariables,
  materialVariable,
  renderConversationSystemPrompt,
} from "../src/lib/conversation-template";
import { isFileCapabilitiesEnabled } from "../src/lib/feature-flags";
import {
  buildDeveloperMaterial,
  defaultQuestionConfiguration,
  normaliseMaterialItems,
  upgradeLegacyMaterials,
  type PersistedQuestionConfiguration,
} from "../src/lib/question-configuration";
import { parseQuestionBody } from "../src/lib/question-input";
import { parseQuestionConfigFile } from "../src/lib/question-config-file";
import { checkReadiness } from "../src/lib/readiness";
import type { Provider, ProviderRequest } from "../src/lib/provider";
import {
  createQuestion,
  findQuestionAssetByHash,
  findQuestionAssetByHashAndFilename,
  getLatestValidation,
  getQuestionAsset,
  getQuestionByKey,
  listFunctions,
  updateQuestion,
} from "../src/lib/repository";
import { DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
import { DEFAULT_WEIGHTS, type MaterialItem, type QuestionConfigurationDocument, type QuestionRecord } from "../src/lib/types";
import { sha256Bytes } from "../src/lib/hash";
import { resetProviderCatalogCache } from "../src/lib/provider/catalog";
import { questionAssets, questionConfigurations } from "../src/lib/db/schema";
import { eq } from "drizzle-orm";
import { createQuestionAssetDownloadUrl } from "../src/lib/artifact-url";
import { suite, assert, equal, database, withEnv, withEnvAsync } from "../tests/harness/index";

suite("materials", async () => {


const BASE = "http://127.0.0.1:3100";
const EVIL_ORIGIN = "https://evil.example";
const FIXTURES = path.join(process.cwd(), "data", "extraction-fixtures");
// A real 1x1 PNG (signature + IHDR/IDAT/IEND) and a JPEG start-of-image marker.
const PNG_1X1 = new Uint8Array(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  ),
);
const JPEG_MINIMAL = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01]);

async function body<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

function getRequest(cookie: string | null, url: string, origin: string | null = null): Request {
  const headers: Record<string, string> = {};
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  const target = url.startsWith("http") ? url : `${BASE}${url}`;
  return new Request(target, { method: "GET", headers });
}

function fixtureBytes(name: string): Uint8Array {
  return new Uint8Array(fs.readFileSync(path.join(FIXTURES, name)));
}

/** A multipart upload request as the browser would send it. */
function uploadRequest(cookie: string | null, key: string, filename: string, mimeType: string, bytes: Uint8Array, origin = BASE): Request {
  const form = new FormData();
  const copy = new Uint8Array(bytes);
  form.append("file", new File([copy.buffer], filename, { type: mimeType }));
  const headers: Record<string, string> = { origin };
  if (cookie) headers.cookie = cookie;
  return new Request(`${BASE}/api/admin/questions/${key}/materials/assets`, {
    method: "POST",
    headers,
    body: form,
  });
}

async function uploadMaterial(
  cookie: string,
  key: string,
  filename: string,
  mimeType: string,
  bytes: Uint8Array,
): Promise<Response> {
  return materialUploadRoute(uploadRequest(cookie, key, filename, mimeType, bytes), {
    params: Promise.resolve({ key }),
  });
}

function textItem(id: string, text: string, overrides: Partial<MaterialItem> = {}): MaterialItem {
  return {
    id,
    kind: "text",
    title: `Material ${id}`,
    text,
    disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE },
    ...overrides,
  };
}

/** A shell from a record, as the workbench route parses it. */
function workbenchShell(question: QuestionRecord): Record<string, unknown> {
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
    archived: question.archived,
  };
}

/** The shell with a changed first Rubric Field description (Assessment criteria). */
function shellWithFields(shell: Record<string, unknown>, description: string): Record<string, unknown> {
  const fields = Array.isArray(shell.fields) ? (shell.fields as Record<string, unknown>[]) : [];
  return {
    ...shell,
    fields: fields.map((field, index) => (index === 0 ? { ...field, description } : field)),
  };
}

function configurationOf(question: QuestionRecord): QuestionConfigurationDocument {
  if (!question.configuration) throw new Error(`Question ${question.key} has no configuration.`);
  return structuredClone(question.configuration);
}

async function reload(organizationId: number, key: string): Promise<QuestionRecord> {
  const question = await getQuestionByKey(organizationId, key);
  if (!question) throw new Error(`Question ${key} disappeared.`);
  return question;
}

async function putConfiguration(
  cookie: string,
  key: string,
  shell: Record<string, unknown>,
  configuration: QuestionConfigurationDocument,
): Promise<{ status: number; payload: { ok?: boolean; code?: string; error?: string; question?: { configurationVersion: number } } }> {
  const request = new Request(`${BASE}/api/admin/questions/${key}/configuration`, {
    method: "PUT",
    headers: { cookie, origin: BASE, "content-type": "application/json" },
    body: JSON.stringify({ question: shell, configuration }),
  });
  const response = await configurationRoute(request, { params: Promise.resolve({ key }) });
  return { status: response.status, payload: await body(response) };
}

function testMaterialContract(): void {
  console.log("Material Item contract");
  const items = normaliseMaterialItems(
    [
      { id: "b", kind: "text", title: "Second", text: "Second body" },
      { id: "a", kind: "file", title: "File", assetId: 7, disclosure: { shownToExaminee: true, downloadable: true, forwardable: true, inAgentContext: false } },
    ],
    "conversation",
  );
  equal(items.map((item) => item.id), ["b", "a"], "Material Items keep the authored order");
  equal(items[0]?.disclosure, DEFAULT_MATERIAL_DISCLOSURE, "an omitted Disclosure gets the visible/in-context default");
  equal(items[1]?.disclosure.downloadable, true, "a file item can be downloadable without being in the Agent context");
  equal(normaliseMaterialItems(items, "conversation").length, 2, "normalising an already-normal list is a no-op");
  // #389: Allow download is authored per item and defaults off; a saved false is
  // preserved and an omitted flag resolves off.
  const downloadOff = normaliseMaterialItems(
    [{ id: "legacy", kind: "text", title: "Notes", text: "Body", disclosure: { shownToExaminee: true, downloadable: false, forwardable: false, inAgentContext: true } }],
    "conversation",
  );
  equal(downloadOff[0]?.disclosure.downloadable, false, "a saved Material Item keeps Allow download off (#389)");
  equal(
    normaliseMaterialItems([{ id: "omitted", kind: "text", title: "No flag", text: "Body", disclosure: { shownToExaminee: true, inAgentContext: true } }], "conversation")[0]?.disclosure.downloadable,
    false,
    "an omitted Allow download flag resolves off (#389)",
  );
  // #399: Forwardable is an independent permission, default off; a historical
  // snapshot without it resolves from Allow download (the old rule).
  equal(
    DEFAULT_MATERIAL_DISCLOSURE.downloadable === false && DEFAULT_MATERIAL_DISCLOSURE.forwardable === false,
    true,
    "new Material Items default Allow download and Forwardable both off (#399)",
  );
  const normaliseOneDisclosure = (disclosure: Record<string, unknown> | undefined) =>
    normaliseMaterialItems(
      [{ id: "x", kind: "file", title: "File", assetId: 7, disclosure }],
      "conversation",
    )[0]?.disclosure;
  equal(
    normaliseOneDisclosure({ shownToExaminee: true, downloadable: true, inAgentContext: true })?.forwardable,
    true,
    "a historical Material without Forwardable resolves it from Allow download on (#399)",
  );
  equal(
    normaliseOneDisclosure({ shownToExaminee: true, downloadable: false, inAgentContext: true })?.forwardable,
    false,
    "a historical Material without Forwardable resolves it from Allow download off (#399)",
  );
  equal(
    normaliseOneDisclosure({ shownToExaminee: true, downloadable: true, forwardable: false, inAgentContext: true })?.forwardable,
    false,
    "Forwardable off is honoured even when Allow download is on (#399)",
  );
  equal(
    normaliseOneDisclosure({ shownToExaminee: true, downloadable: false, forwardable: true, inAgentContext: true })?.forwardable,
    true,
    "Forwardable on is honoured even when Allow download is off (#399)",
  );
  const legacyForwardable = upgradeLegacyMaterials(
    {
      harness: {
        version: 1,
        systemPrompt: "Use {{materials}}",
        templateVariables: ["materials"],
        model: { id: "deepseek-flash", temperature: 0 },
        skills: [],
        limits: {
          maxSessionTokens: 1000,
          maxFileBytes: 1000,
          maxSteps: 2,
          maxOutputChars: 1000,
          maxTurnInputChars: 1000,
          maxSubmissionChars: 1000,
          maxFilesPerSubmission: 1,
          maxFilesPerTurn: 1,
        },
      },
      agent: { name: "Agent", description: "" },
      materials: [
        {
          id: "historical",
          kind: "text",
          title: "Historical",
          text: "Body",
          disclosure: { shownToExaminee: true, downloadable: true, inAgentContext: true },
        },
      ],
      testCases: [],
      referenceConversation: null,
    } as unknown as PersistedQuestionConfiguration,
    "conversation",
  );
  equal(
    legacyForwardable.materials[0]?.disclosure.forwardable,
    true,
    "reading a historical snapshot resolves Forwardable from Allow download without rewriting the record (#399)",
  );
  equal(normaliseMaterialItems(undefined, "open_ended"), [], "an Open-Ended document without Materials resolves to an empty list");
  equal(normaliseMaterialItems(undefined, "conversation"), [], "a missing Materials value resolves to an empty list");

  const invalid: [unknown, string][] = [
    [[{ kind: "text", title: "No body" }], "a text item needs a body"],
    [[{ id: "x", kind: "file", title: "No asset" }], "a file item needs an asset"],
    [[{ id: "x", kind: "text", title: "A", text: "1" }, { id: "x", kind: "text", title: "B", text: "2" }], "Material Item ids are unique"],
    [[{ id: "x", kind: "other", title: "A", text: "1" }], "the kind is text or file"],
  ];
  for (const [raw, label] of invalid) {
    let threw = false;
    try {
      normaliseMaterialItems(raw, "conversation");
    } catch {
      threw = true;
    }
    assert(threw, `rejects invalid Materials: ${label}`);
  }
  equal(
    normaliseMaterialItems([{ id: "x", kind: "text", title: "A", text: "1" }], "open_ended").length,
    1,
    "a Single prompt document can carry Materials (#321)",
  );
  // #421 / ADR-0082: answer-key Question Types carry no Materials; any legacy
  // items normalise away to an empty list.
  for (const answerKeyType of ["multiple_choice", "ordering"] as const) {
    equal(
      normaliseMaterialItems(
        [{ id: "x", kind: "text", title: "Legacy", text: "Body", disclosure: { shownToExaminee: true, downloadable: true, forwardable: true, inAgentContext: true } }],
        answerKeyType,
      ).length,
      0,
      `${answerKeyType} carries no Materials (#421)`,
    );
  }

  console.log("Rendered {{materials}}");
  const assets = [
    {
      id: 7,
      organizationId: 1,
      questionId: 1,
      storageKey: "org/1/question-assets/abc",
      filename: "brief.txt",
      mimeType: "text/plain",
      sizeBytes: 10,
      contentHash: "abc",
      scanStatus: "clean" as const,
      extractedText: "Extracted file body",
      extraction: null,
      createdByUserId: null,
      createdByName: null,
      createdAt: "2026-03-01T09:00:00.000Z",
    },
  ];
  const mixed = [textItem("1", "Text body"), { ...textItem("2", ""), kind: "file" as const, assetId: 7, text: undefined }];
  equal(
    agentMaterialText([items[0]!, { ...items[1]!, disclosure: { ...items[1]!.disclosure, inAgentContext: true } }], assets),
    `Second body\n\n--- File: brief.txt (text/plain) ---\nExtracted file body`,
    "the Agent context is exactly the in-context items, text first and files with a filename header",
  );
  equal(
    agentMaterialText(mixed.filter((item) => item.disclosure.inAgentContext), []),
    "Text body",
    "an unresolvable file item contributes nothing rather than inventing text",
  );

  console.log("Material title identifiers and per-item values (#215)");
  const threeItems: MaterialItem[] = [
    textItem("one", "First body", { title: "Vendor policy" }),
    {
      ...textItem("two", "Second body", { title: "Renewal offer" }),
      disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE, inAgentContext: false },
    },
    textItem("three", "Third body", { title: "Account notes" }),
  ];
  const identifierContext = materialIdentifierContext(threeItems);
  equal(
    identifierContext.available,
    ["Vendor policy", "Account notes"],
    "available identifiers are the in-context Material titles, in authored order",
  );
  equal(
    identifierContext.known,
    ["Vendor policy", "Renewal offer", "Account notes"],
    "every Material title is known, so an out-of-context title can be reported as unavailable",
  );
  equal(
    identifierContext.availableAliases,
    ["material_1", "material_3"],
    "the hidden legacy aliases follow authored position and skip out-of-context items",
  );
  equal(
    identifierContext.available,
    ["Vendor policy", "Account notes"],
    "the exposed identifiers are titles, never the aliases",
  );
  equal(
    conversationTemplateVariables(identifierContext),
    ["problemStatement", "materials", "Vendor policy", "Account notes"],
    "the chips offer the reserved variables and the Material titles, never the hidden aliases",
  );
  equal(materialVariable(2), "material_2", "the hidden alias is derived from its 1-based authored position");

  const threeValues = materialTemplateValues(threeItems);
  equal(
    threeValues.materials,
    agentMaterialText(threeItems),
    "the template values' materials are byte-identical to the rendered Agent context",
  );
  equal(
    threeValues.byTitle,
    {
      "Vendor policy": "--- Vendor policy ---\nFirst body",
      "Account notes": "--- Account notes ---\nThird body",
    },
    "each title identifier resolves to a title header plus that item's content",
  );
  equal(
    threeValues.byLegacyAlias,
    {
      material_1: "First body",
      material_3: "Third body",
    },
    "the hidden legacy alias keeps the pre-#215 untitled contribution",
  );
  equal(
    titledMaterialValue("Vendor policy", "First body"),
    "--- Vendor policy ---\nFirst body",
    "a titled value is the title header above the item's contribution",
  );
  equal(
    renderConversationSystemPrompt(
      "A: {{Vendor policy}}\nB: {{materials}}\nC: {{material_3}}",
      conversationTemplateValues("Context", threeItems),
    ),
    "A: --- Vendor policy ---\nFirst body\nB: First body\n\nThird body\nC: Third body",
    "a title identifier resolves titled, the hidden alias keeps the old contribution, and {{materials}} is byte-identical",
  );
  equal(
    agentMaterialBlock(threeItems[0]!, []),
    "First body",
    "one item's contribution is the block the combined variable joins",
  );

  console.log("Conversation template contract with title identifiers (#40, #215)");
  equal(
    conversationTemplateContract("Use {{problemStatement}} and {{materials}}").unknown,
    [],
    "the reserved template variables validate",
  );
  equal(
    conversationTemplateContract("Use {{questionContext}} and {{materials}}").unknown,
    [],
    "the legacy questionContext alias still validates a saved prompt (#322)",
  );
  equal(
    conversationTemplateContract("Use {{ Vendor policy }}", identifierContext).unknown,
    [],
    "a title token tolerates surrounding whitespace",
  );
  equal(
    conversationTemplateContract("Use {{Vendor policy}}", identifierContext).unknown,
    [],
    "an available title reference validates",
  );
  const outOfContextTitle = conversationTemplateContract("Use {{Renewal offer}}", identifierContext);
  equal(
    outOfContextTitle.unavailableMaterials,
    ["Renewal offer"],
    "a known title outside the Agent's context is an unavailable material, not an unknown variable",
  );
  assert(
    (conversationTemplateError(outOfContextTitle) ?? "").includes(
      "Available: {{Vendor policy}}, {{Account notes}}.",
    ),
    "an unavailable title lists the identifiers the author can use",
  );
  const legacyContract = conversationTemplateContract("Use {{material_1}}", identifierContext);
  equal(legacyContract.unknown, [], "a saved legacy alias still validates");
  equal(
    legacyContract.availableMaterials,
    ["Vendor policy", "Account notes"],
    "a legacy alias is never listed as available",
  );
  equal(
    conversationTemplateContract("Use {{material_2}}", identifierContext).unavailableMaterials,
    ["material_2"],
    "an out-of-context legacy alias is refused as an unavailable material",
  );
  assert(
    (conversationTemplateError(conversationTemplateContract("Use {{material_1}}")) ?? "").includes(
      "no Material Item is disclosed in the Agent's context",
    ),
    "a material reference with no in-context item says so explicitly",
  );
  equal(
    conversationTemplateError(conversationTemplateContract("Use {{nope}}")),
    "Unknown template variable {{nope}}. Supported: {{problemStatement}}, {{materials}}.",
    "a name that is neither reserved, a title nor an alias is an unknown variable",
  );
  equal(
    conversationTemplateError(conversationTemplateContract("Use {{nope}}", identifierContext)),
    "Unknown template variable {{nope}}. Supported: {{problemStatement}}, {{materials}}, {{Vendor policy}}, {{Account notes}}.",
    "an unknown variable lists the reserved variables and the available titles",
  );
  equal(
    renderConversationSystemPrompt("{{unknown}}", {}),
    "{{unknown}}",
    "the renderer leaves an unsupported placeholder untouched",
  );
  const legacyValues = conversationTemplateValues("The problem.", threeItems);
  equal(legacyValues.problemStatement, "The problem.", "the problemStatement value is the Question statement (#322)");
  equal(legacyValues.questionContext, "The problem.", "the legacy questionContext alias resolves to the same statement (#322)");
  equal(
    renderConversationSystemPrompt("You work on {{problemStatement}}", legacyValues),
    "You work on The problem.",
    "a new problemStatement prompt renders (#322)",
  );
  equal(
    deriveTemplateVariables("{{problemStatement}} {{materials}} {{questionContext}} {{Vendor policy}}"),
    ["problemStatement", "materials", "questionContext", "Vendor policy"],
    "derived variables keep first-seen order without duplicates, including titled identifiers",
  );

  console.log("Material title validation (#215)");
  equal(
    materialTitleError([textItem("a", "x", { title: "" })], 0),
    "Material Item 1 needs a title so its identifier can be inserted.",
    "a blank title is refused",
  );
  equal(
    materialTitleError([textItem("a", "x", { title: "A {brace}" })], 0),
    'Material Item 1\'s title cannot contain "{" or "}" because the title is a template identifier.',
    "a brace-containing title is refused",
  );
  equal(
    materialTitleError([textItem("a", "x", { title: "materials" })], 0),
    'Material Item 1\'s title "materials" is reserved for a built-in template variable; choose a different title.',
    "a reserved-variable title is refused",
  );
  equal(
    materialTitleError([textItem("a", "x", { title: "material_1" })], 0),
    'Material Item 1\'s title "material_1" is reserved for a built-in template variable; choose a different title.',
    "a legacy-alias-shaped title is refused",
  );
  equal(
    materialTitleError([textItem("a", "x", { title: "problemStatement" })], 0),
    'Material Item 1\'s title "problemStatement" is reserved for a built-in template variable; choose a different title.',
    "the problemStatement identifier is reserved (#322)",
  );
  equal(
    materialTitleError([textItem("a", "x", { title: "questionContext" })], 0),
    'Material Item 1\'s title "questionContext" is reserved for a built-in template variable; choose a different title.',
    "the legacy questionContext alias stays reserved (#322)",
  );
  const duplicateTitles = [textItem("a", "x", { title: "Notes" }), textItem("b", "y", { title: "Notes" })];
  equal(
    materialTitleError(duplicateTitles, 0),
    'Material Item 1 and Material Item 2 share the title "Notes"; Material titles must be unique because each is a template identifier.',
    "a duplicate title is refused",
  );
  equal(materialTitleError([textItem("a", "x", { title: "Notes" })], 0), null, "a unique, brace-free, non-reserved title is usable");
  equal(
    materialTitleError([textItem("a", "x", { title: "Materials" })], 0),
    null,
    "the historical legacy title \"Materials\" is usable; only the lowercase runtime variable is reserved",
  );
  equal(
    firstMaterialTitleError(duplicateTitles),
    'Material Item 1 and Material Item 2 share the title "Notes"; Material titles must be unique because each is a template identifier.',
    "save and Ready read the first title error with the editor's words",
  );

  console.log("Legacy Materials upgrade and the single source of truth");
  // The fixture is a pre-change persisted snapshot: it still carries the retired
  // authored token fields (ADR-0043), which the defensive read path tolerates.
  const legacy = upgradeLegacyMaterials(
    {
      harness: {
        version: 1,
        systemPrompt: "Use the notes: {{materials}}",
        templateVariables: ["materials"],
        model: { id: "deepseek-flash", temperature: 0, maxTokens: 100, reasoningEffort: "low" },
        skills: [],
        limits: {
          maxTurns: 2,
          maxTokensPerTurn: 100,
          maxSessionTokens: 1000,
          maxFileBytes: 1000,
          maxSteps: 2,
          maxOutputChars: 1000,
          maxTurnInputChars: 1000,
          maxSubmissionChars: 1000,
          maxFilesPerSubmission: 1,
          maxFilesPerTurn: 1,
        },
      },
      agent: { name: "Agent", description: "" },
      budgets: { tokenBudget: 1000, executionBudgetMs: 1000 },
      // A pre-ADR-0028 snapshot really carried a string here; the upgrade helper
      // is the defensive read path for it.
      materials: "Legacy account notes" as unknown as MaterialItem[],
      testCases: [],
      referenceConversation: null,
    } as unknown as PersistedQuestionConfiguration,
    "conversation",
  );
  equal(
    legacy.materials.map((item) => (item.kind === "text" ? item.text : null)),
    ["Legacy account notes"],
    "a pre-ADR-0028 snapshot's Materials string upgrades to one text item on read",
  );
  equal(
    upgradeLegacyMaterials({ ...legacy, materials: [] }, "conversation").materials,
    [],
    "an already-upgraded document is left alone",
  );
  const shellWithMaterials = parseQuestionBody({
    type: "open_ended",
    title: "A valid title",
    functionId: 1,
    statement: "A sufficiently long problem statement.",
    materials: "duplicate storage",
    desiredAnswer: "",
    timeLimitSeconds: 600,
    nRuns: 1,
    fields: [],
  });
  assert(
    shellWithMaterials.ok === false && shellWithMaterials.error.includes("configuration document"),
    "the question shell contract rejects a duplicate Materials value",
  );
}

async function testSeedMigration(organizationId: number): Promise<void> {
  console.log("Seeded Conversation migrates to Material Items");
  const question = await reload(organizationId, "sales-northwind-client-brief");
  assert(question.materials.length === 1, "the seeded Conversation has one Material Item");
  const item = question.materials[0];
  assert(item?.kind === "text" && (item.text ?? "").length > 0, "the item is a text block with the authored body");
  assert(
    item?.disclosure.shownToExaminee === true &&
      item?.disclosure.inAgentContext === true &&
      item?.disclosure.downloadable === false &&
      item?.disclosure.forwardable === false,
    "the migrated item is visible, in the Agent context, and Download and Forwardable are both off by default (#389/#399)",
  );
  const validation = await getLatestValidation(organizationId, question.id);
  equal(
    question.material?.materialHash,
    validation?.materialHash,
    "the seeded certificate still matches the material hash (Ready survives the representation change)",
  );
  equal(
    question.material?.manifest.testCases.find((testCase) => testCase.id === "live-case")?.input,
    item?.text,
    "the Agent receives the same text the single migrated string carried (byte-identical)",
  );
  const readiness = checkReadiness(question, validation);
  assert(readiness.status === "ready", `the seeded Conversation stays Ready (${readiness.reason})`);
}

async function testUploadAndDownload(
  organizationId: number,
  admin: AuthIdentity,
  adminCookie: string,
): Promise<{ assetId: number; contentHash: string; imageAssetId: number }> {
  console.log("Material upload route");
  const key = "sales-northwind-client-brief";
  const anonymous = await materialUploadRoute(uploadRequest(null, key, "notes.txt", "text/plain", fixtureBytes("sample.txt")), {
    params: Promise.resolve({ key }),
  });
  assert(anonymous.status === 401, "the Material upload requires an authenticated session");
  const functions = await listFunctions(organizationId);
  const employeeEmail = `materials-employee-${Date.now()}@example.com`;
  const employee = await createEmployeeAccount(
    {
      organizationId,
      createdByUserId: admin.userId,
      name: "Materials Employee",
      email: employeeEmail,
      functionId: functions[0]?.id ?? 0,
      jobTitle: "Consultant",
    },
    BASE,
    72,
  );
  const exchanged = await exchangeInvite(employee.inviteToken, "employee-password-1");
  if (!exchanged.ok) throw new Error(`Could not exchange the invite: ${exchanged.code}`);
  const employeeIdentity = await authenticateUser(employeeEmail, "employee-password-1");
  if (!employeeIdentity) throw new Error("the employee could not sign in");
  const employeeCookie = (await createSessionCookie(employeeIdentity as AuthIdentity)).header;
  const forbidden = await materialUploadRoute(
    uploadRequest(employeeCookie, key, "notes.txt", "text/plain", fixtureBytes("sample.txt")),
    { params: Promise.resolve({ key }) },
  );
  assert(forbidden.status === 403, "an employee role cannot upload Material files");
  const crossSite = await materialUploadRoute(
    uploadRequest(adminCookie, key, "notes.txt", "text/plain", fixtureBytes("sample.txt"), EVIL_ORIGIN),
    { params: Promise.resolve({ key }) },
  );
  assert(crossSite.status === 403, "the Material upload refuses a cross-site request (CSRF)");

  const uploaded = await uploadMaterial(adminCookie, key, "notes.txt", "text/plain", fixtureBytes("sample.txt"));
  const uploadedBody = await body<{
    ok: boolean;
    asset: {
      id: number;
      filename: string;
      mimeType: string;
      contentHash: string;
      sizeBytes: number;
      scanStatus: string;
      extractedText: string;
      extraction: { extractor: string; characterCount: number } | null;
    };
    downloadUrl: string;
  }>(uploaded);
  assert(uploaded.status === 201 && uploadedBody.ok, "an Admin uploads a Material file");
  assert(uploadedBody.asset.filename === "notes.txt", "the Asset keeps the original filename");
  assert(uploadedBody.asset.mimeType === "text/plain", "the Asset records the validated MIME type");
  assert(/^[a-f0-9]{64}$/.test(uploadedBody.asset.contentHash), "the Asset is content-addressed by SHA-256");
  assert(uploadedBody.asset.scanStatus === "clean", "the Asset records a clean scan status");
  assert(
    uploadedBody.asset.extraction?.extractor === "utf8-passthrough" &&
      (uploadedBody.asset.extractedText ?? "").includes("A plain text document"),
    "the Asset stores the extracted text and its extractor provenance",
  );
  assert(uploadedBody.downloadUrl.includes("/api/question-assets/"), "the response carries a signed Asset download URL");
  const storedAsset = await getQuestionAsset(organizationId, uploadedBody.asset.id);
  assert(storedAsset?.scanStatus === "clean", "the immutable Asset row is readable Organization-scoped");
  const byHash = await findQuestionAssetByHash(organizationId, storedAsset?.questionId ?? 0, uploadedBody.asset.contentHash);
  equal(byHash?.id, uploadedBody.asset.id, "the content-addressed lookup finds the stored Asset");

  const duplicate = await uploadMaterial(adminCookie, key, "notes.txt", "text/plain", fixtureBytes("sample.txt"));
  const duplicateBody = await body<{ asset: { id: number } }>(duplicate);
  equal(duplicateBody.asset.id, uploadedBody.asset.id, "an identical upload reuses the immutable Asset");

  // #407: the same bytes under a new file name are a separate immutable Asset,
  // sharing the content-addressed storage object; the same name + bytes stays
  // idempotent.
  const repeated = await uploadMaterial(adminCookie, key, "notes-copy.txt", "text/plain", fixtureBytes("sample.txt"));
  const repeatedBody = await body<{
    ok: boolean;
    asset: { id: number; filename: string; contentHash: string; storageKey: string };
  }>(repeated);
  assert(
    repeated.status === 201 && repeatedBody.ok && repeatedBody.asset.id !== uploadedBody.asset.id,
    "the same bytes under a new file name record a separate immutable Asset",
  );
  equal(repeatedBody.asset.filename, "notes-copy.txt", "the new Asset carries the new file name");
  equal(repeatedBody.asset.contentHash, uploadedBody.asset.contentHash, "the same bytes share a content hash");
  assert(
    repeatedBody.asset.storageKey.includes(uploadedBody.asset.contentHash),
    "the same bytes share the content-addressed storage key",
  );
  const byFilename = await findQuestionAssetByHashAndFilename(
    organizationId,
    storedAsset?.questionId ?? 0,
    uploadedBody.asset.contentHash,
    "notes-copy.txt",
  );
  equal(byFilename?.id, repeatedBody.asset.id, "the content + file name lookup finds the named Asset");
  const earliestByHash = await findQuestionAssetByHash(
    organizationId,
    storedAsset?.questionId ?? 0,
    uploadedBody.asset.contentHash,
  );
  equal(
    earliestByHash?.id,
    uploadedBody.asset.id,
    "the content-only lookup deterministically returns the earliest-recorded Asset",
  );
  const repeatedAgain = await uploadMaterial(adminCookie, key, "notes-copy.txt", "text/plain", fixtureBytes("sample.txt"));
  const repeatedAgainBody = await body<{ asset: { id: number } }>(repeatedAgain);
  equal(repeatedAgainBody.asset.id, repeatedBody.asset.id, "the same file name and bytes stay idempotent");

  const blocked = await uploadMaterial(
    adminCookie,
    key,
    "eicar.txt",
    "text/plain",
    new TextEncoder().encode("harmless preamble X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"),
  );
  const blockedBody = await body<{ ok: boolean; code: string }>(blocked);
  assert(blocked.status === 422 && blockedBody.code === "MATERIAL_SCAN_BLOCKED", "an infected file is refused before it is recorded");

  const scannerError = await uploadMaterial(adminCookie, key, "scanner-error.txt", "text/plain", fixtureBytes("sample.txt"));
  const scannerErrorBody = await body<{ code: string }>(scannerError);
  assert(
    scannerError.status === 422 && scannerErrorBody.code === "MATERIAL_SCAN_FAILED",
    "an unavailable scanner fails closed instead of storing the file",
  );

  const scanned = await uploadMaterial(adminCookie, key, "scanned.pdf", "application/pdf", fixtureBytes("scanned.pdf"));
  const scannedBody = await body<{ ok: boolean; code: string; error: string }>(scanned);
  assert(
    scanned.status === 422 && scannedBody.code === "MATERIAL_NEEDS_OCR" && scannedBody.error.includes("needs OCR"),
    "an image-only PDF is refused as needing OCR, not silently stored empty",
  );

  console.log("Image Question Assets (#43)");
  const image = await uploadMaterial(adminCookie, key, "chart.png", "image/png", PNG_1X1);
  const imageBody = await body<{
    ok: boolean;
    asset: {
      id: number;
      filename: string;
      mimeType: string;
      extractedText: string | null;
      extraction: unknown;
      scanStatus: string;
      contentHash: string;
      sizeBytes: number;
    };
    downloadUrl: string;
  }>(image);
  assert(image.status === 201 && imageBody.ok === true, "an Admin uploads a PNG image Material Item");
  assert(imageBody.asset.mimeType === "image/png", "the image Asset records the validated MIME type");
  assert(imageBody.asset.sizeBytes === PNG_1X1.byteLength, "the image Asset records its exact byte size");
  assert(imageBody.asset.scanStatus === "clean", "the image Asset is scanned before it is recorded");
  assert(imageBody.asset.extractedText === null, "an image Asset stores no extracted text");
  assert(imageBody.asset.extraction === null, "an image Asset records that extraction was not performed");
  assert(imageBody.downloadUrl.includes("/api/question-assets/"), "the upload returns a signed Asset link");
  const storedImage = await getQuestionAsset(organizationId, imageBody.asset.id);
  equal(storedImage?.contentHash, imageBody.asset.contentHash, "the image Asset is immutable and content-addressed");

  const jpeg = await uploadMaterial(adminCookie, key, "photo.jpg", "image/jpeg", JPEG_MINIMAL);
  const jpegBody = await body<{ ok: boolean; asset: { mimeType: string } }>(jpeg);
  assert(jpeg.status === 201 && jpegBody.asset.mimeType === "image/jpeg", "a JPEG image Material Item is accepted");

  console.log("Image upload refusals (#43)");
  const extensionMismatch = await uploadMaterial(adminCookie, key, "photo.jpg", "image/png", PNG_1X1);
  equal(extensionMismatch.status, 422, "an image whose extension and declared MIME disagree is refused");
  const magicMismatch = await uploadMaterial(adminCookie, key, "photo.png", "image/png", JPEG_MINIMAL);
  const magicBody = await body<{ code: string; error: string }>(magicMismatch);
  assert(
    magicMismatch.status === 422 && magicBody.code === "MATERIAL_TYPE_REJECTED" && magicBody.error.includes("valid PNG"),
    "an image whose magic bytes disagree with its declared type is refused",
  );
  const declaredMismatch = await uploadMaterial(adminCookie, key, "photo.png", "text/plain", PNG_1X1);
  equal(declaredMismatch.status, 422, "an image declared as a document is refused");
  const unsupportedImage = await uploadMaterial(adminCookie, key, "photo.gif", "image/gif", PNG_1X1);
  equal(unsupportedImage.status, 422, "an unsupported image type is refused");
  // Distinct bytes: the earlier successful upload shares PNG_1X1's content hash.
  const unscanableBytes = new Uint8Array([...PNG_1X1, 0x00]);
  const unscanableImage = await uploadMaterial(adminCookie, key, "scanner-error.png", "image/png", unscanableBytes);
  const unscanableImageBody = await body<{ code: string }>(unscanableImage);
  assert(
    unscanableImage.status === 422 && unscanableImageBody.code === "MATERIAL_SCAN_FAILED",
    "an image that cannot be scanned fails closed before it is recorded",
  );
  const imageQuestion = await reload(organizationId, key);
  equal(
    await findQuestionAssetByHash(organizationId, imageQuestion.id, sha256Bytes(unscanableBytes)),
    null,
    "no image Asset row is recorded when the scan does not complete",
  );
  const oversizedBytes = new Uint8Array((imageQuestion.material?.harness.limits.maxFileBytes ?? 5_242_880) + 1);
  oversizedBytes.set(PNG_1X1.subarray(0, 8));
  const oversizedImage = await uploadMaterial(adminCookie, key, "huge.png", "image/png", oversizedBytes);
  const oversizedBody = await body<{ code: string }>(oversizedImage);
  assert(
    oversizedImage.status === 422 && oversizedBody.code === "MATERIAL_TOO_LARGE",
    "an image over the Harness size cap is refused",
  );

  const unsupported = await uploadMaterial(adminCookie, key, "notes.xyz", "application/x-unknown", fixtureBytes("sample.txt"));
  assert(unsupported.status === 422, "an unsupported Material type is refused");

  const disabled = await withEnvAsync({ FILE_CAPABILITIES_ENABLED: "false" }, () =>
    uploadMaterial(adminCookie, key, "feature-flag.txt", "text/plain", fixtureBytes("sample.txt")),
  );
  const disabledBody = await body<{ code: string }>(disabled);
  assert(
    disabled.status === 422 && disabledBody.code === "FILE_CAPABILITIES_DISABLED",
    "the FILE_CAPABILITIES_ENABLED flag gates uploads",
  );

  console.log("Signed Asset downloads");
  const assetUrl = uploadedBody.downloadUrl;
  const download = await assetDownloadRoute(getRequest(null, assetUrl), {
    params: Promise.resolve({ id: String(uploadedBody.asset.id) }),
  });
  const downloaded = new Uint8Array(await download.arrayBuffer());
  assert(download.status === 200, "a signed Asset link streams the original file");
  equal(Array.from(downloaded), Array.from(fixtureBytes("sample.txt")), "the download returns the exact uploaded bytes");
  assert(
    download.headers.get("content-disposition")?.includes("notes.txt") === true,
    "the download names the original filename",
  );
  assert(
    download.headers.get("x-content-type-options") === "nosniff",
    "the download sets anti-sniffing headers",
  );

  const tampered = assetUrl.replace(/sig=([a-f0-9]{6})/, (_match, prefix: string) => `sig=${prefix === "000000" ? "111111" : "000000"}`);
  const badSignature = await assetDownloadRoute(getRequest(null, tampered), {
    params: Promise.resolve({ id: String(uploadedBody.asset.id) }),
  });
  assert(badSignature.status === 403, "a tampered Asset signature is refused");

  const artifactStyleUrl = createArtifactDownloadUrl(uploadedBody.asset.id, organizationId).url;
  const discriminator = await assetDownloadRoute(getRequest(null, artifactStyleUrl), {
    params: Promise.resolve({ id: String(uploadedBody.asset.id) }),
  });
  const discriminatorBody = await body<{ code: string }>(discriminator);
  assert(
    discriminator.status === 403 && discriminatorBody.code === "BAD_SIGNATURE",
    "an Artifact signature cannot verify for a Question Asset with the same numeric id",
  );

  // The clean-scan rule is enforced by the download route even if a non-clean row
  // somehow exists: insert one directly and prove it is never served.
  const [infectedRow] = await getDb()
    .insert(questionAssets)
    .values({
      organizationId,
      questionId: storedAsset?.questionId ?? 0,
      storageKey: "org/1/question-assets/infected",
      filename: "infected.txt",
      mimeType: "text/plain",
      sizeBytes: 1,
      contentHash: "infected-hash",
      scanStatus: "infected",
      extractedText: null,
      extractionJson: null,
      createdByUserId: null,
      createdByName: "test",
      createdAt: new Date().toISOString(),
    })
    .returning({ id: questionAssets.id });
  const blockedUrl = createQuestionAssetDownloadUrl(infectedRow.id, organizationId).url;
  const blockedDownload = await assetDownloadRoute(getRequest(null, blockedUrl), {
    params: Promise.resolve({ id: String(infectedRow.id) }),
  });
  assert(blockedDownload.status === 403, "a non-clean Asset is never served, even with a valid link");

  return {
    assetId: uploadedBody.asset.id,
    contentHash: uploadedBody.asset.contentHash,
    imageAssetId: imageBody.asset.id,
  };
}

async function testSaveWorkflowAndReadiness(
  organizationId: number,
  adminCookie: string,
  assetId: number,
): Promise<void> {
  console.log("Workbench Materials editing and Ready invalidation");
  const key = "sales-northwind-client-brief";
  const question = await reload(organizationId, key);
  const workbench = await buildConfigurationWorkbench(organizationId, key);
  assert(workbench?.question.fileCapabilitiesEnabled === true, "the workbench exposes the file-capabilities flag state");
  const originalItem = question.materials[0];
  if (!originalItem) throw new Error("the seeded Conversation has no Material Item");
  const baseConfiguration = configurationOf(question);
  const shell = workbenchShell(question);
  const originalMaterialHash = question.material?.materialHash ?? "";

  const textAndFile: MaterialItem[] = [
    textItem("material-1", originalItem.text ?? "", { title: "Account notes" }),
    {
      id: "material-2",
      kind: "file",
      title: "Brief",
      assetId,
      // Allow download is per item and defaults off (#389).
      disclosure: { shownToExaminee: true, downloadable: false, forwardable: false, inAgentContext: true },
    },
  ];
  const first = await putConfiguration(adminCookie, key, shell, { ...baseConfiguration, materials: textAndFile });
  assert(first.status === 200 && first.payload.ok === true, "the workbench saves text and file Material Items");
  const saved = await reload(organizationId, key);
  equal(
    saved.materials.map((item) => item.kind),
    ["file", "file"],
    "the saved Material Items are stored in order, with the legacy text item converted to a file (#291)",
  );
  assert(
    saved.materials.every((item) => item.disclosure.downloadable === false),
    "the saved configuration keeps Allow download off when authored off (#389)",
  );
  assert(
    saved.materialAssets.some((asset) => asset.id === assetId),
    "the resolved Question carries the immutable Asset the file item references",
  );
  assert(saved.material?.materialHash !== originalMaterialHash, "adding a file item changes the material hash");
  const validation = await getLatestValidation(organizationId, saved.id);
  const readiness = checkReadiness(saved, validation);
  assert(
    readiness.status === "not_ready" && readiness.reason.includes("material changed"),
    `the Ready reason names the material change (${readiness.reason})`,
  );
  assert(
    !readiness.reason.includes(originalMaterialHash.slice(0, 8)) && !readiness.reason.includes("certificate "),
    `the Ready reason prints no material hash or certificate digest (#167) (${readiness.reason})`,
  );

  // Reordering the same items changes the hash (order is authored and significant).
  const reordered = await putConfiguration(adminCookie, key, shell, {
    ...baseConfiguration,
    materials: [textAndFile[1], textAndFile[0]],
  });
  assert(reordered.status === 200, "the workbench saves a reordered Material list");
  const afterReorder = await reload(organizationId, key);
  assert(
    afterReorder.material?.materialHash !== saved.material?.materialHash,
    "reordering Material Items drops Ready by changing the material hash",
  );

  // Toggling a Disclosure channel changes the hash too.
  const hidden = await putConfiguration(adminCookie, key, shell, {
    ...baseConfiguration,
    materials: [{ ...afterReorder.materials[1]!, disclosure: { ...afterReorder.materials[1]!.disclosure, shownToExaminee: false } }, afterReorder.materials[0]!],
  });
  assert(hidden.status === 200, "the workbench saves a Disclosure change");
  const afterDisclosure = await reload(organizationId, key);
  assert(
    afterDisclosure.material?.materialHash !== afterReorder.material?.materialHash,
    "a Disclosure change drops Ready by changing the material hash",
  );

  // #399: Forwardable is an instrument input on its own — changing it appends a
  // version, enters the fingerprint and drops Ready, independent of Allow download.
  const beforeForwardable = await reload(organizationId, key);
  const forwardableSaved = await putConfiguration(adminCookie, key, shell, {
    ...baseConfiguration,
    materials: [
      {
        ...afterDisclosure.materials[0]!,
        disclosure: { ...afterDisclosure.materials[0]!.disclosure, forwardable: true },
      },
      afterDisclosure.materials[1]!,
    ],
  });
  assert(forwardableSaved.status === 200, "the workbench saves a Forwardable change");
  const afterForwardable = await reload(organizationId, key);
  equal(
    afterForwardable.materials[0]?.disclosure.forwardable,
    true,
    "the saved Material Item keeps Forwardable on (#399)",
  );
  equal(
    afterForwardable.materials[0]?.disclosure.downloadable,
    false,
    "Forwardable on is stored independently of Allow download off (#399)",
  );
  assert(
    (afterForwardable.configurationVersion ?? 0) > (beforeForwardable.configurationVersion ?? 0),
    "changing Forwardable appends a configuration version (#399)",
  );
  assert(
    afterForwardable.material?.materialHash !== beforeForwardable.material?.materialHash,
    "changing Forwardable enters the material fingerprint (#399)",
  );
  assert(
    checkReadiness(afterForwardable, await getLatestValidation(organizationId, afterForwardable.id)).status ===
      "not_ready",
    "changing Forwardable drops Ready (#399)",
  );
  const workbenchAfterForwardable = await buildConfigurationWorkbench(organizationId, key);
  equal(
    workbenchAfterForwardable?.question.materials[0]?.disclosure.forwardable,
    true,
    "the workbench read returns the Forwardable permission (#399)",
  );

  const missing = await putConfiguration(adminCookie, key, shell, {
    ...baseConfiguration,
    materials: [
      {
        id: "missing-asset",
        kind: "file",
        title: "Missing",
        assetId: 999_999,
        disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE },
      },
    ],
  });
  assert(
    missing.status === 422 && (missing.payload.error ?? "").includes("not found"),
    "a file item referencing an Asset of another Question is rejected",
  );

  const disabledSave = await withEnvAsync({ FILE_CAPABILITIES_ENABLED: "false" }, () =>
    putConfiguration(adminCookie, key, shell, { ...baseConfiguration, materials: textAndFile }),
  );
  assert(
    disabledSave.status === 422 && (disabledSave.payload.error ?? "").includes("FILE_CAPABILITIES_ENABLED"),
    "the deployment flag gates file Material saves",
  );

  // Rollback restores an earlier version's Materials as a new version. Version 1
  // is the clean-seeded instrumented version (#394): it carries the current
  // rubric fields (which the scored demo Attempts were judged under, so they
  // cannot be dropped) and the single seeded text Material.
  const rollbackTarget = (await reload(organizationId, key)).configurationVersion ?? 2;
  const rollbackRequest = new Request(`${BASE}/api/admin/questions/${key}/configuration/rollback`, {
    method: "POST",
    headers: { cookie: adminCookie, origin: BASE, "content-type": "application/json" },
    // Roll back to the instrumented seeded version: its single text Material must come back.
    body: JSON.stringify({ version: 1 }),
  });
  const rollbackResponse = await rollbackRoute(rollbackRequest, { params: Promise.resolve({ key }) });
  const rollbackBody = (await rollbackResponse.json().catch(() => ({}))) as { ok?: boolean };
  assert(rollbackResponse.status === 200 && rollbackBody.ok === true, "a previous version with its Materials can be rolled back to");
  const rolledBack = await reload(organizationId, key);
  equal(rolledBack.materials.length, 1, "the rollback restores the earlier Material list");
  assert(rolledBack.materials[0]?.kind === "text", "the restored item is the seeded text Material");
  assert(rolledBack.configurationVersion === rollbackTarget + 1, "rollback appends a new version, not rewrite history");
}

/**
 * Request capture for the per-Material identifiers (#41): the production
 * Conversation runner renders the system prompt from the pinned Question's
 * Material Items, so `{{material_2}}` reaches the model as exactly that item's
 * block and no other item's content leaks in.
 */
async function testTemplateRequestCapture(): Promise<void> {
  console.log("Conversation request capture (#41)");
  const configuration = defaultQuestionConfiguration({ type: "conversation" });
  if (!configuration) throw new Error("A Conversation must have a default configuration.");
  configuration.materials = [
    textItem("first", "First item body that must not reach the model.", { title: "Vendor policy" }),
    textItem("second", "Second item body.", { title: "Renewal offer" }),
  ];
  configuration.harness.systemPrompt = "Context: {{Renewal offer}}";
  configuration.harness.templateVariables = deriveTemplateVariables(configuration.harness.systemPrompt);
  const material = buildDeveloperMaterial({
    questionKey: "capture-question",
    type: "conversation",
    fields: [],
    configuration,
    version: 1,
    customJudge: null,
  });
  const question: QuestionRecord = {
    id: 0,
    key: "capture-question",
    functionId: 0,
    functionSlug: "sales",
    functionName: "Sales",
    title: "Capture",
    type: "conversation",
    statement: "The question context.",
    materials: configuration.materials,
    materialAssets: [],
    desiredAnswer: "",
    timeLimitSeconds: 600,
    nRuns: 1,
    dimensionWeights: { ...DEFAULT_WEIGHTS.conversation },
    capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: false },
    maxAttempts: 1,
    attemptAggregation: "highest",
    configHash: "",
    archived: false,
    createdAt: "",
    updatedAt: "",
    fields: [],
    options: [],
    configuration,
    configurationVersion: 1,
    allowCopy: { problemStatement: true, expectedOutput: true, materials: true },
    material,
  };
  const captured: ProviderRequest[] = [];
  const provider: Provider = {
    async *stream(request) {
      captured.push(request);
      yield {
        type: "done",
        output: "Captured reply.",
        usage: { input: 1, output: 1, total: 2 },
        model: "deepseek-flash",
        steps: 1,
        finishReason: "stop",
      };
    },
  };
  await defaultConversationAgentRunner({
    question,
    material,
    messages: [{ role: "user", content: "Answer the question." }],
    turnIndex: 0,
    provider,
  });
  equal(captured.length, 1, "the Conversation Turn makes exactly one model call");
  equal(
    captured[0]?.systemPrompt,
    "Context: --- Renewal offer ---\nSecond item body.",
    "the model call receives the referenced title's header plus its block",
  );
  assert(
    !(captured[0]?.systemPrompt ?? "").includes("First item body"),
    "the other Material Item's content never reaches the model",
  );

  // #215: a saved positional prompt keeps resolving through the hidden alias, to
  // the same titled value, and the alias is never offered as an identifier.
  configuration.harness.systemPrompt = "Context: {{material_2}}";
  configuration.harness.templateVariables = deriveTemplateVariables(configuration.harness.systemPrompt);
  const legacyMaterial = buildDeveloperMaterial({
    questionKey: "capture-question",
    type: "conversation",
    fields: [],
    configuration,
    version: 2,
    customJudge: null,
  });
  captured.length = 0;
  await defaultConversationAgentRunner({
    question: { ...question, material: legacyMaterial },
    material: legacyMaterial,
    messages: [{ role: "user", content: "Answer the question." }],
    turnIndex: 0,
    provider,
  });
  equal(
    captured[0]?.systemPrompt,
    "Context: Second item body.",
    "a saved legacy {{material_N}} prompt renders exactly its pre-#215 contribution",
  );
}

/**
 * Regression: the retained Conversation's prompt uses only `{{materials}}`, so the
 * committed provider fixtures the offline acceptance stack replays must stay
 * byte-identical to the seeded Question's rendered prompt (#41). The G5 journey
 * was retargeted to the pilot Conversation (#170), so its recorded exchanges are
 * the fixture this regression checks; the seeded Question still renders the same
 * live case and system prompt the bundle was recorded against.
 */
async function testSeededFixtureRegression(organizationId: number): Promise<void> {
  console.log("Seeded Conversation fixture regression (#41)");
  const question = await reload(organizationId, "operations-fix-prioritisation-evidence");
  const material = question.material;
  if (!material?.harness.systemPrompt) throw new Error("the seeded Conversation has no system prompt");
  equal(
    agentMaterialText(question.materials, question.materialAssets),
    material.manifest.testCases[0]?.input ?? "",
    "the pinned Material Items render byte-identically to the resolved live case",
  );
  const bundle = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "data", "provider-fixtures", "acceptance.json"), "utf8"),
  ) as { exchanges: { request: { systemPrompt: string } }[] };
  equal(
    inAgentContextImageMaterials(question.materials, question.materialAssets).length,
    0,
    "the seeded Conversation has no in-context image Materials, so no native parts are added",
  );
  const rendered = renderConversationSystemPrompt(
    material.harness.systemPrompt,
    conversationTemplateValues(question.statement, question.materials, question.materialAssets),
  );
  assert(
    bundle.exchanges.some((exchange) => exchange.request.systemPrompt === rendered),
    "the seeded Conversation's committed provider fixtures are unchanged by the template contract",
  );
}

/**
 * Save and Ready semantics for Material-title identifiers (#215) and for the
 * Assessment criteria that may reference them (#216): a title is the identifier,
 * a save accepts only in-context titles (plus the hidden legacy alias), the
 * criteria use the same contract, and a later title or Disclosure change refuses
 * the save/Ready with the same words.
 */
async function testMaterialReferences(organizationId: number): Promise<void> {
  console.log("System-prompt and Assessment-criteria Material references (#41, #215, #216)");
  const key = "sales-northwind-client-brief";
  const actor = { userId: null, name: "template-test" };
  const question = await reload(organizationId, key);
  const shell = workbenchShell(question) as never;
  const base = configurationOf(question);
  const materials: MaterialItem[] = [
    textItem("material-1", "Notes one", { title: "Vendor policy" }),
    textItem("material-2", "Notes two", { title: "Renewal offer" }),
  ];
  const save = (configuration: QuestionConfigurationDocument, shellOverride: unknown = shell) =>
    saveQuestionConfiguration(organizationId, key, actor, {
      shell: shellOverride as never,
      configuration,
    });
  const saveError = async (configuration: QuestionConfigurationDocument, shellOverride: unknown = shell) => {
    try {
      await save(configuration, shellOverride);
      return "";
    } catch (error) {
      return (error as Error).message;
    }
  };
  const withPrompt = (systemPrompt: string, materialItems: MaterialItem[] = materials) => ({
    ...base,
    harness: { ...base.harness, systemPrompt },
    materials: materialItems,
  });

  const accepted = await save(withPrompt("Use {{Renewal offer}} then {{materials}}."));
  equal(
    accepted.configuration?.harness.templateVariables,
    ["Renewal offer", "materials"],
    "a save accepts an in-context Material title and derives the template variables",
  );

  const legacyAccepted = await save(withPrompt("Use {{material_2}}."));
  equal(
    legacyAccepted.configuration?.harness.templateVariables,
    ["material_2"],
    "a saved legacy {{material_N}} alias still validates and derives",
  );

  const outOfRange = await saveError(withPrompt("Use {{material_3}}."));
  assert(
    outOfRange.includes("{{material_3}}") &&
      outOfRange.includes("Available: {{Vendor policy}}, {{Renewal offer}}."),
    "an out-of-range alias is refused with the available title identifiers",
  );

  const hidden = [
    materials[0]!,
    { ...materials[1]!, disclosure: { ...materials[1]!.disclosure, inAgentContext: false } },
  ];
  const unavailable = await saveError(withPrompt("Use {{Renewal offer}}.", hidden));
  assert(
    unavailable.includes("{{Renewal offer}}") && unavailable.includes("Available: {{Vendor policy}}."),
    "a title outside the Agent's context is refused as unavailable with the available titles",
  );

  const unknownVariable = await saveError(withPrompt("Use {{nope}}."));
  assert(
    unknownVariable.includes("Unknown template variable"),
    "an unknown non-material variable is still refused",
  );

  // The Material title is an identifier (#215): the save path enforces the same
  // rules the Materials editor shows inline.
  const invalidTitleCases: [string, string][] = [
    ["", "needs a title"],
    ["Vendor {policy}", "cannot contain"],
    ["materials", "reserved for a built-in template variable"],
    ["material_1", "reserved for a built-in template variable"],
    ["Renewal offer", "must be unique"],
  ];
  for (const [title, expected] of invalidTitleCases) {
    const changed = [{ ...materials[0]!, title }, materials[1]!];
    const message = await saveError(withPrompt("Use {{Renewal offer}}.", changed));
    assert(message.includes(expected), `save refuses an invalid Material title (${title || "blank"}): ${message}`);
  }

  // Assessment criteria use the same template contract (#216): a valid reference
  // saves, and the stored criteria keep the authored identifier text.
  const criteriaDescription = "The Submission must use the facts in {{Renewal offer}}.";
  const savedCriteria = await save(
    withPrompt("Use {{Vendor policy}}.", materials),
    shellWithFields(shell as unknown as Record<string, unknown>, criteriaDescription),
  );
  equal(
    savedCriteria.fields[0]?.description,
    criteriaDescription,
    "the stored Assessment criteria keep the authored identifier text",
  );

  // A later title rename re-validates the criteria on the next save, listing the
  // titles the author can use now.
  const renamedMaterials = [materials[0]!, { ...materials[1]!, title: "Renewal terms" }];
  const renameError = await saveError(
    withPrompt("Use {{Vendor policy}}.", renamedMaterials),
    shellWithFields(shell as unknown as Record<string, unknown>, criteriaDescription),
  );
  assert(
    renameError.includes("Assessment criteria for Rubric field") &&
      renameError.includes("{{Renewal terms}}"),
    `a title rename invalidates a stored criteria reference with the available titles (${renameError})`,
  );

  // Ready runs the same checks from the stored configuration: a criteria reference
  // that no longer resolves keeps the Question Not Ready, and an unusable title
  // does too.
  const saved = await reload(organizationId, key);
  const hiddenCriteriaQuestion: QuestionRecord = {
    ...saved,
    materials: hidden,
    fields: saved.fields.map((field, index) =>
      index === 0 ? { ...field, description: criteriaDescription } : field,
    ),
  };
  const criteriaReadiness = checkReadiness(hiddenCriteriaQuestion, null);
  assert(
    criteriaReadiness.status === "not_ready" &&
      criteriaReadiness.reason.includes("Assessment criteria") &&
      criteriaReadiness.reason.includes("not available"),
    `the Ready gate refuses an unresolvable criteria reference (${criteriaReadiness.reason})`,
  );
  const duplicateTitleQuestion: QuestionRecord = {
    ...saved,
    materials: [
      { ...materials[0]!, title: "Notes" },
      { ...materials[1]!, title: "Notes" },
    ],
  };
  const titleReadiness = checkReadiness(duplicateTitleQuestion, null);
  assert(
    titleReadiness.status === "not_ready" && titleReadiness.reason.includes("share the title"),
    `the Ready gate refuses an unusable Material title (${titleReadiness.reason})`,
  );

  // Leave the shared seeded Question as the later suites expect it.
  await save(base, shell);
}

/**
 * Answer-key Questions carry no Materials (#421, ADR-0082). Legacy stored
 * answer-key Materials stay in their immutable version rows but are inert on
 * every read, ignored by the engine and export, and cleared by the next save.
 */
async function testAnswerKeyMaterials(organizationId: number, adminCookie: string): Promise<void> {
  console.log("Answer-key Questions carry no Materials; legacy stored Materials are inert (#421, ADR-0082)");
  const key = `mcq-materials-${Date.now().toString(36)}`;
  const legacyMaterial: MaterialItem = {
    id: "legacy-note",
    kind: "text",
    title: "Legacy reading",
    text: "LEGACY_ANSWER_KEY_MATERIAL_MARKER",
    disclosure: { shownToExaminee: true, downloadable: true, forwardable: true, inAgentContext: true },
  };
  const created = await createQuestion(organizationId, {
    key,
    functionId: null,
    title: "Answer-key materials probe",
    type: "multiple_choice",
    statement: "Which option is right?",
    desiredAnswer: "Option A is the expected answer.",
    timeLimitSeconds: 120,
    nRuns: 1,
    dimensionWeights: { ...DEFAULT_WEIGHTS.multiple_choice },
    fields: [],
    options: [
      { label: "A", text: "One", isCorrect: true },
      { label: "B", text: "Two", isCorrect: false },
    ],
    materials: [legacyMaterial],
  });
  equal(created.materials.length, 0, "a new Multiple choice Question ignores supplied Materials (#421)");
  equal(created.configuration, null, "a Multiple choice Question keeps no configuration document");
  equal(created.desiredAnswer, "Option A is the expected answer.", "Expected output is still stored on an answer-key Question");

  // Legacy stored answer-key Materials live only in the configuration version's
  // snapshot top level; write them directly so the migration-free retention path
  // is exercised.
  const [versionOne] = await getDb()
    .select()
    .from(questionConfigurations)
    .where(eq(questionConfigurations.questionId, created.id))
    .orderBy(questionConfigurations.version)
    .limit(1);
  if (!versionOne) throw new Error("the new Multiple choice Question has no configuration version.");
  const versionOneSnapshot = JSON.parse(versionOne.snapshotJson) as Record<string, unknown>;
  assert(!("materials" in versionOneSnapshot), "the created version stores no answer-key Materials");
  await getDb()
    .update(questionConfigurations)
    .set({
      snapshotJson: JSON.stringify({ ...versionOneSnapshot, materials: [legacyMaterial] }),
    })
    .where(eq(questionConfigurations.id, versionOne.id));

  const legacy = await reload(organizationId, key);
  equal(legacy.materials.length, 0, "legacy stored answer-key Materials read as empty");
  equal(legacy.materialAssets.length, 0, "legacy answer-key Material Assets are not resolved");
  equal(legacy.configuration, null, "the Question still has no configuration document");
  equal(legacy.desiredAnswer, "Option A is the expected answer.", "Expected output still reads back");
  equal(examineeMaterials(legacy, organizationId).length, 0, "the examinee view receives no answer-key Materials");
  equal(
    checkReadiness(legacy, await getLatestValidation(organizationId, legacy.id)).status,
    "ready",
    "legacy answer-key Materials do not make a deterministic Question unready",
  );
  const legacyWorkbench = await buildConfigurationWorkbench(organizationId, key);
  if (!legacyWorkbench) throw new Error("the workbench read model is missing.");
  equal(legacyWorkbench.question.materials.length, 0, "the workbench read model hides legacy answer-key Materials");
  equal(legacyWorkbench.question.materialAssets.length, 0, "the workbench read model resolves no Material Assets");
  equal(legacyWorkbench.question.agentMaterials, "", "the workbench agent context carries no answer-key Materials");
  assert(
    !legacyWorkbench.question.taskScope.includes("LEGACY_ANSWER_KEY_MATERIAL_MARKER"),
    "the derived Task Scope ignores legacy answer-key Materials",
  );
  equal(legacyWorkbench.question.statement, "Which option is right?", "the Problem statement still reads back");
  equal(
    legacyWorkbench.question.desiredAnswer,
    "Option A is the expected answer.",
    "the workbench read model returns the Expected output",
  );

  // The engine pins its Session Materials from the Question record: an answer-key
  // Session carries none even when its pinned legacy snapshot does.
  const pinned = await startSession(organizationId, {
    questionKey: key,
    origin: "preview",
    actor: "admin",
  });
  const pinnedState = await getSession(organizationId, pinned.id);
  equal(pinnedState.materials.length, 0, "the Session payload carries no answer-key Materials");

  // Export never emits answer-key Materials, even from a legacy snapshot.
  const exported = await exportConfigurationRoute(
    new Request(`${BASE}/api/admin/questions/${key}/configuration/export`, {
      method: "GET",
      headers: { cookie: adminCookie },
    }),
    { params: Promise.resolve({ key }) },
  );
  const exportedText = await exported.text();
  equal(exported.status, 200, "an answer-key Question with legacy Materials still exports");
  assert(
    !exportedText.includes("LEGACY_ANSWER_KEY_MATERIAL_MARKER"),
    "the exported file omits legacy answer-key Materials (#421)",
  );
  const exportedFile = parseQuestionConfigFile(exportedText, { questionKey: key, questionType: "multiple_choice" });
  assert(exportedFile.ok, `the legacy-snapshot export parses (${exportedFile.ok ? "ok" : exportedFile.error})`);
  if (exportedFile.ok) {
    assert(!("materials" in exportedFile.file.snapshot), "the exported snapshot carries no answer-key Materials");
  }

  // Material authoring routes now refuse answer-key Question Types.
  const uploaded = await uploadMaterial(
    adminCookie,
    key,
    "mcq-notes.md",
    "text/markdown",
    new TextEncoder().encode("# Notes"),
  );
  equal(uploaded.status, 422, "a Multiple choice Question refuses a Material file upload (#421)");
  equal(
    (await body<{ code?: string }>(uploaded)).code,
    "MATERIALS_UNSUPPORTED",
    "the upload refusal names the unsupported answer-key Materials",
  );

  // Saving normalises legacy Materials away: a display-only save appends a
  // Materials-free version, while the old immutable row keeps its stored value.
  const shell = workbenchShell(legacy);
  const saveResponse = await configurationRoute(
    new Request(`${BASE}/api/admin/questions/${key}/configuration`, {
      method: "PUT",
      headers: { cookie: adminCookie, origin: BASE, "content-type": "application/json" },
      body: JSON.stringify({
        question: { ...shell, title: "Answer-key materials probe (renamed)", statement: "Which option is the right one?" },
        configuration: null,
        // A legacy client may still send Materials beside the shell; they are ignored.
        materials: [legacyMaterial],
      }),
    }),
    { params: Promise.resolve({ key }) },
  );
  const saveBody = await body<{ ok?: boolean; error?: string }>(saveResponse);
  assert(saveResponse.status === 200 && saveBody.ok === true, `the save succeeds (${saveBody.error ?? saveResponse.status})`);
  const saved = await reload(organizationId, key);
  equal(saved.configurationVersion, 2, "the next save appends a Materials-free configuration version");
  equal(saved.materials.length, 0, "the saved Question carries no Materials");
  equal(saved.statement, "Which option is the right one?", "Problem statement edits still save on an answer-key Question");
  const savedWorkbench = await buildConfigurationWorkbench(organizationId, key);
  if (!savedWorkbench) throw new Error("the saved workbench read model is missing.");
  equal(
    savedWorkbench.question.desiredAnswer,
    "Option A is the expected answer.",
    "Expected output survives the save and reads back",
  );

  const storedVersions = await getDb()
    .select()
    .from(questionConfigurations)
    .where(eq(questionConfigurations.questionId, created.id))
    .orderBy(questionConfigurations.version);
  const firstSnapshot = JSON.parse(storedVersions[0]?.snapshotJson ?? "{}") as { materials?: unknown[] };
  assert(
    Array.isArray(firstSnapshot.materials) && firstSnapshot.materials.length === 1,
    "the old version row retains its stored Materials untouched (non-destructive)",
  );
  const latestSnapshot = JSON.parse(storedVersions.at(-1)?.snapshotJson ?? "{}") as Record<string, unknown>;
  assert(
    !("materials" in latestSnapshot),
    "the new latest version stores no answer-key Materials",
  );
}

/**
 * Image Materials in the Agent context (#43/#44): the rendered note, the signed
 * read-model URLs, the save/Ready/start vision gate and rollback of the
 * configuration to a version that predates the image.
 */
async function testImageMaterialsAndVisionGate(
  organizationId: number,
  adminCookie: string,
  imageAssetId: number,
): Promise<void> {
  console.log("Image Materials in the Agent context and the vision gate (#43, #44)");
  const key = "sales-northwind-client-brief";
  const actor = { userId: null, name: "image-test" };
  const question = await reload(organizationId, key);
  const shell = workbenchShell(question) as never;
  const base = configurationOf(question);
  const previousVersion = question.configurationVersion ?? 1;
  const notes = textItem("material-1", "Authored notes.", { title: "Notes" });
  const imageItem: MaterialItem = {
    id: "image-material",
    kind: "file",
    title: "Renewal chart",
    assetId: imageAssetId,
    disclosure: { shownToExaminee: true, downloadable: true, forwardable: true, inAgentContext: true },
  };
  const saved = await saveQuestionConfiguration(organizationId, key, actor, {
    shell,
    configuration: { ...base, materials: [notes, imageItem] },
  });
  const imageMaterials = inAgentContextImageMaterials(saved.materials, saved.materialAssets);
  equal(imageMaterials.length, 1, "the saved image Material is disclosed in the Agent context");
  equal(imageMaterials[0]?.asset.id, imageAssetId, "the delivered image resolves the immutable Asset");
  const materialsText = agentMaterialText(saved.materials, saved.materialAssets);
  assert(
    materialsText.includes("--- Image: chart.png (image/png) ---"),
    "{{materials}} gains a human-readable note for the disclosed image",
  );
  assert(
    materialsText.includes("native image attachment"),
    "the note says the image is delivered natively rather than as text",
  );
  assert(
    !materialsText.includes("base64") && !materialsText.includes("iVBOR"),
    "the rendered prompt never carries the image bytes",
  );
  assert(materialsText.includes("Authored notes."), "the text Material keeps its rendering beside the image note");

  const workbench = await buildConfigurationWorkbench(organizationId, key);
  assert(
    (workbench?.question.materialAssetUrls[imageAssetId] ?? "").includes("/api/question-assets/"),
    "the workbench read model signs the image Asset for its thumbnail",
  );
  const examinee = examineeMaterials(saved, organizationId);
  const imageView = examinee.find((item) => item.id === "image-material");
  assert(
    (imageView?.previewUrl ?? "").includes("/api/question-assets/"),
    "the problem screen signs a preview URL for a shown image",
  );
  assert(
    (imageView?.downloadUrl ?? "").includes("/api/question-assets/"),
    "a downloadable image also carries a download URL",
  );
  const download = await assetDownloadRoute(getRequest(null, imageView?.downloadUrl ?? ""), {
    params: Promise.resolve({ id: String(imageAssetId) }),
  });
  const downloadedImage = new Uint8Array(await download.arrayBuffer());
  assert(
    download.status === 200 && download.headers.get("content-type") === "image/png",
    "the signed route serves the image with its own content type",
  );
  equal(Array.from(downloadedImage), Array.from(PNG_1X1), "the signed route serves the original image bytes");

  const nonVisionCatalog = {
    PROVIDER_CATALOG_JSON: JSON.stringify({ models: [{ id: "deepseek-flash", capabilities: { vision: false } }] }),
  };
  const nonVisionSave = await withEnvAsync(nonVisionCatalog, () => {
    resetProviderCatalogCache();
    return saveQuestionConfiguration(organizationId, key, actor, {
      shell,
      configuration: { ...base, materials: [notes, imageItem] },
    }).then(
      () => null,
      (error: unknown) => error,
    );
  });
  resetProviderCatalogCache();
  assert(
    ((nonVisionSave as Error | null)?.message ?? "").includes("vision-capable"),
    "save refuses an in-context image on a Model that does not declare vision",
  );

  const notReady = await withEnvAsync(nonVisionCatalog, async () => {
    resetProviderCatalogCache();
    return checkReadiness(saved, null);
  });
  resetProviderCatalogCache();
  assert(
    notReady.status === "not_ready" && notReady.reason.includes("vision-capable"),
    `Ready refuses an in-context image on a Model that does not declare vision (${notReady.reason})`,
  );

  const refusedStart = await withEnvAsync(nonVisionCatalog, () => {
    resetProviderCatalogCache();
    return startSession(organizationId, { questionKey: key, origin: "preview" }).then(
      () => null,
      (error: { code?: string; message?: string }) => error,
    );
  });
  resetProviderCatalogCache();
  assert(
    (refusedStart?.code ?? "") === "NOT_READY" && (refusedStart?.message ?? "").includes("vision-capable"),
    "a Session start refuses an in-context image on a Model that does not declare vision",
  );

  const rolledBack = await rollbackQuestionConfiguration(organizationId, question.id, previousVersion, actor);
  assert(
    rolledBack.configuration?.materials.every((item) => item.assetId !== imageAssetId) === true,
    "rollback restores the earlier Materials without the image",
  );
  const stillStored = await getQuestionAsset(organizationId, imageAssetId);
  assert(stillStored !== null, "the immutable image Asset survives the configuration rollback");
}

async function testProblemScreen(organizationId: number, key: string): Promise<void> {
  console.log("Problem-screen Material derivation");
  const question = await reload(organizationId, key);
  const visible = examineeMaterials(question, organizationId);
  assert(
    visible.length === question.materials.filter((item) => item.disclosure.shownToExaminee).length,
    "only items flagged shown-to-examinee reach the problem screen",
  );
  const text = visible.find((item) => item.kind === "text");
  assert(text?.text !== undefined && text.text.length > 0, "a text item renders its body");
  const downloadable = visible.find((item) => item.downloadUrl !== undefined);
  if (downloadable) {
    assert(downloadable.downloadUrl?.includes("/api/question-assets/") === true, "a downloadable item carries a signed link");
  }
}

async function testPinning(organizationId: number, adminCookie: string): Promise<void> {
  console.log("Session configuration pinning");
  const key = "sales-northwind-client-brief";
  const before = await reload(organizationId, key);
  const pinnedItem = before.materials.find((item) => item.kind === "text");
  if (!pinnedItem) throw new Error("the Conversation has no text Material to pin");
  const pinnedText = pinnedItem.text ?? "";
  const pinnedVersion = before.configurationVersion;

  const captured: string[] = [];
  const runner: ConversationAgentRunner = async (args) => {
    captured.push(args.material.manifest.testCases.find((testCase) => testCase.id === "live-case")?.input ?? "");
    return {
      agentOutput: "Pinned reply",
      tokens: { input: 10, output: 5, total: 15 },
      agentDurationMs: 2,
      model: "deepseek-flash",
    };
  };
  const session = await startSession(organizationId, { questionKey: key, origin: "preview" }, {
    conversationAgentRunner: runner,
  });
  await submitTurn(organizationId, session.id, { examineeInput: "First turn" }, { conversationAgentRunner: runner });
  equal(captured[0], pinnedText, "the first Turn runs the current Materials");

  // An operator edits the Materials while the Session is in flight.
  const current = await reload(organizationId, key);
  const configuration = configurationOf(current);
  await saveQuestionConfiguration(organizationId, key, { userId: null, name: "operator" }, {
    shell: workbenchShell(current) as never,
    configuration: { ...configuration, materials: [textItem("edited", "Edited while the Session was open")] },
  });
  const edited = await reload(organizationId, key);
  assert(edited.material?.materialHash !== before.material?.materialHash, "the edit created a new configuration version");
  await submitTurn(organizationId, session.id, { examineeInput: "Second turn" }, { conversationAgentRunner: runner });
  equal(captured[1], pinnedText, "the second Turn still runs the Materials the Session pinned at start");
  assert((edited.configurationVersion ?? 0) > (pinnedVersion ?? 0), "the edit is a later configuration version");
  const resumedRead = await getSession(organizationId, session.id);
  equal(
    resumedRead.materials.map((item) => (item.kind === "text" ? item.text : null)),
    [pinnedText],
    "the Session read model renders the pinned Materials, so a resumed screen cannot disagree with the Agent",
  );

  await finishSession(organizationId, session.id, {});
  const evidence = await getSessionReport(organizationId, session.id);
  equal(evidence.configurationVersion, pinnedVersion, "the evidence prints the pinned configuration version");
  equal(evidence.materialHash, before.material?.materialHash, "the evidence prints the pinned material hash");
  equal(
    evidence.materials.map((item) => (item.kind === "text" ? item.text : null)),
    [pinnedText],
    "the evidence prints the Material Items the Session saw, not the edited ones",
  );
}

function testFlagDefaults(): void {
  console.log("Deployment flag");
  withEnv({ NODE_ENV: "production", FILE_CAPABILITIES_ENABLED: undefined }, () => {
    assert(isFileCapabilitiesEnabled() === false, "file Material capabilities default off in production");
  });
  withEnv({ NODE_ENV: "test", FILE_CAPABILITIES_ENABLED: undefined }, () => {
    assert(isFileCapabilitiesEnabled() === true, "file Material capabilities default on for the demo/test stacks");
  });
  withEnv({ NODE_ENV: "production", FILE_CAPABILITIES_ENABLED: "1" }, () => {
    assert(isFileCapabilitiesEnabled() === true, "a production deployment can explicitly enable the file pipeline");
  });
}

async function main(): Promise<void> {
  console.log("Materials, Question Assets and configuration pinning (ticket #34)\n");
  process.env.OPERATOR_CONSOLE_ENABLED = "true";
  process.env.ARTIFACT_URL_SECRET = "materials-test-signing-secret";
  delete process.env.FILE_CAPABILITIES_ENABLED;
  const { databaseName, summary } = await database("legacy");
  console.log(`Test database "${databaseName}"\n`);
  const organizationId = summary.organization.id;
  const admin = (await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD)) as AuthIdentity;
  const adminCookie = (await createSessionCookie(admin)).header;

  testMaterialContract();
  testFlagDefaults();
  await testTemplateRequestCapture();
  await testSeedMigration(organizationId);
  await testSeededFixtureRegression(organizationId);
  const { assetId, imageAssetId } = await testUploadAndDownload(organizationId, admin, adminCookie);
  await testSaveWorkflowAndReadiness(organizationId, adminCookie, assetId);
  await testAnswerKeyMaterials(organizationId, adminCookie);
  await testProblemScreen(organizationId, "sales-northwind-client-brief");
  await testPinning(organizationId, adminCookie);
  await testMaterialReferences(organizationId);
  await testImageMaterialsAndVisionGate(organizationId, adminCookie, imageAssetId);

  // A Preview Conversation finish warms the producer queue client (the engine
  // starts it before the transaction); drain it or the suite's process never exits.
  await closeQueueClient().catch(() => undefined);
  await closeDb();
}

await main();
});
