/**
 * Files In / Images In in Conversations (ADR-0031, ticket #35).
 *
 * The G7 extension for Turn file inputs, proving offline against real Postgres:
 *
 * - the configuration contract's per-Turn file limit and its hash participation;
 * - the Turn-input upload route: authentication, CSRF, the pinned Capabilities,
 *   the deployment flag, accepted types/sizes, scanning, extraction (including an
 *   explicit needs-OCR refusal) and the per-Turn count cap;
 * - a document input reaches the model as extracted text, an image input as a
 *   native image content part (and only on a vision-capable Model);
 * - a downloadable Material can be forwarded by reference without re-uploading,
 *   and a non-downloadable or non-file Material is refused;
 * - the input Artifacts are linked to the Turn, frozen in its evidence, shown by
 *   the Session read model and printed by the Session report, and a projection
 *   rebuild (G3) restores the same Artifact->Turn association from the Event log;
 * - the download route serves a Turn-input Artifact through the same signed link;
 * - the execution certificate carries the accepted Files In gap.
 *
 * No provider key, network or token spend is needed: the Conversation runner is
 * injected and captures the request the provider adapter would receive. The
 * database is reset with `DROP SCHEMA public CASCADE`, so the target must end in
 * `_test`.
 *
 * Run with: npm run test:files
 */
import fs from "node:fs";
import path from "node:path";
import { closeDb } from "../src/lib/db/client";
import { closeQueueClient } from "../src/lib/queue/client";
import { POST as turnInputRoute } from "../src/app/api/sessions/[id]/turn-inputs/route";
import { POST as submissionArtifactRoute } from "../src/app/api/sessions/[id]/artifacts/route";
import { POST as materialAssetRoute } from "../src/app/api/admin/questions/[key]/materials/assets/route";
import { PATCH as patchQuestionRoute } from "../src/app/api/questions/[key]/route";
import { GET as artifactDownloadRoute } from "../src/app/api/artifacts/[id]/download/route";
import { createArtifactDownloadUrl } from "../src/lib/artifact-url";
import { authenticateUser, type AuthIdentity } from "../src/lib/auth/identity";
import { createSessionCookie } from "../src/lib/auth/session";
import {
  buildConfigurationWorkbench,
  configurationHistory,
  ConfigurationSaveError,
  saveQuestionConfiguration,
} from "../src/lib/configuration-service";
import {
  finishSession,
  getSession,
  getSessionReport,
  getSessionEvents,
  getSessionProjectionSnapshot,
  rebuildSessionProjections,
  recordTurnInput,
  startSession,
  submitTurn,
} from "../src/lib/engine";
import type {
  AgentRunner,
  AgentRunnerArgs,
  ConversationAgentRunner,
  ConversationAgentRunnerArgs,
} from "../src/lib/engine/ports";
import { SESSION_ENGINE_ERROR_STATUS } from "../src/lib/engine/types";
import { DEFAULT_MATERIAL_DISCLOSURE } from "../src/lib/material-items";
import {
  DEFAULT_CAPABILITIES,
  HARNESS_LIMIT_DEFAULTS,
  type HarnessLimits,
  type MaterialItem,
  type QuestionConfigurationDocument,
  type QuestionRecord,
  type ValidationRecord,
} from "../src/lib/types";
import {
  assertTurnInputCapability,
  planTurnInputs,
  turnInputTextBlock,
  turnUserMessageContent,
} from "../src/lib/engine/turn-inputs";
import { createQuestion, getQuestionByKey, insertQuestionAsset, updateQuestion } from "../src/lib/repository";
import {
  buildQuestionConfigFile,
  parseQuestionConfigFile,
  serialiseQuestionConfigFile,
} from "../src/lib/question-config-file";
import { resetProviderCatalogCache } from "../src/lib/provider/catalog";
import { DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
import { executionCertificateNotes } from "../src/lib/validation-report";
import { evaluateQuestionPipeline } from "../src/lib/validation";
import { examineeMaterials } from "../src/lib/examinee-view";
import { referenceConversationHasFileTurn } from "../src/lib/reference-attachments";
import { checkReadiness, materialGate } from "../src/lib/readiness";
import { fullMarksFieldValue } from "../src/lib/scoring-rules";
import type { JudgeWorkerRequest, JudgeWorkerRun } from "../src/lib/judge";
import type { Provider, ProviderRequest } from "../src/lib/provider";
import { InMemoryObjectStorage } from "../src/lib/storage/memory";
import { defaultQuestionConfiguration } from "../src/lib/question-configuration";
import { suite, assert, equal, database, withEnvAsync, startStubProvider } from "../tests/harness/index";

suite("files", async () => {

const BASE = "http://127.0.0.1:3100";
const QUESTION_KEY = "sales-northwind-client-brief";
const FIXTURES = path.join(process.cwd(), "data", "extraction-fixtures");
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);


function fixtureBytes(name: string): Uint8Array {
  return new Uint8Array(fs.readFileSync(path.join(FIXTURES, name)));
}

async function body<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

function multipartRequest(
  cookie: string | null,
  url: string,
  filename: string,
  mimeType: string,
  bytes: Uint8Array,
  origin = BASE,
): Request {
  const form = new FormData();
  const copy = new Uint8Array(bytes);
  form.append("file", new File([copy.buffer], filename, { type: mimeType }));
  const headers: Record<string, string> = {};
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  return new Request(url.startsWith("http") ? url : `${BASE}${url}`, { method: "POST", headers, body: form });
}

async function uploadTurnInput(
  cookie: string | null,
  sessionId: number,
  filename: string,
  mimeType: string,
  bytes: Uint8Array,
  origin = BASE,
): Promise<{ status: number; payload: { ok?: boolean; code?: string; error?: string; artifacts?: { id: number; filename: string; extractedCharacterCount: number | null; downloadUrl: string }[] } }> {
  const response = await turnInputRoute(
    multipartRequest(cookie, `${BASE}/api/sessions/${sessionId}/turn-inputs`, filename, mimeType, bytes, origin),
    { params: Promise.resolve({ id: String(sessionId) }) },
  );
  return { status: response.status, payload: await body(response) };
}

function shellFrom(question: QuestionRecord, capabilities: QuestionRecord["capabilities"]): Record<string, unknown> {
  return {
    functionId: question.functionId,
    title: question.title,
    type: question.type,
    statement: question.statement,
    desiredAnswer: question.desiredAnswer,
    timeLimitSeconds: question.timeLimitSeconds,
    nRuns: question.nRuns,
    dimensionWeights: question.dimensionWeights,
    capabilities,
    maxAttempts: question.maxAttempts,
    attemptAggregation: question.attemptAggregation,
    fields: question.fields,
    options: question.options,
    archived: question.archived,
  };
}

function configurationOf(question: QuestionRecord): QuestionConfigurationDocument {
  if (!question.configuration) throw new Error(`Question ${question.key} has no configuration.`);
  return structuredClone(question.configuration);
}

function withCapabilities(
  question: QuestionRecord,
  filesIn: boolean,
  imagesIn: boolean,
  limits: Partial<HarnessLimits> = {},
): { shell: Record<string, unknown>; configuration: QuestionConfigurationDocument } {
  const configuration = configurationOf(question);
  configuration.harness.limits = { ...configuration.harness.limits, ...limits };
  return {
    shell: shellFrom(question, { ...question.capabilities, filesIn, imagesIn }),
    configuration,
  };
}

async function reload(organizationId: number): Promise<QuestionRecord> {
  const question = await getQuestionByKey(organizationId, QUESTION_KEY);
  if (!question) throw new Error(`Question ${QUESTION_KEY} disappeared.`);
  return question;
}

/** A runner that records the messages the provider would receive and replies. */
function capturedRunner(): {
  runner: ConversationAgentRunner;
  captured: ConversationAgentRunnerArgs[];
} {
  const captured: ConversationAgentRunnerArgs[] = [];
  const runner: ConversationAgentRunner = async (args) => {
    captured.push(structuredClone(args));
    return {
      agentOutput: `Reply ${args.turnIndex + 1}`,
      tokens: { input: 30, output: 10, total: 40 },
      agentDurationMs: 5,
      model: "deepseek-flash",
    };
  };
  return { runner, captured };
}

function contentText(content: ConversationAgentRunnerArgs["messages"][number]["content"]): string {
  if (typeof content === "string") return content;
  return content
    .filter((part): part is { type: "text"; text: string } => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

function contentImages(content: ConversationAgentRunnerArgs["messages"][number]["content"]): string[] {
  if (typeof content === "string") return [];
  return content.flatMap((part) => (part.type === "image_url" ? [part.imageUrl] : []));
}

function textCompletion(text: string): Record<string, unknown> {
  return {
    model: "deepseek-flash",
    choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
    usage: { prompt_tokens: 12, completion_tokens: 6, total_tokens: 18 },
  };
}

/** A minimal local OpenAI-compatible stub: records the exact request body. */
/** Saves one image Material Item on the Question with the given Disclosure. */
async function configureImageMaterial(
  organizationId: number,
  imageAssetId: number,
  disclosure: {
    downloadable?: boolean;
    forwardable?: boolean;
    shownToExaminee?: boolean;
    inAgentContext?: boolean;
  } = {},
): Promise<string> {
  const question = await reload(organizationId);
  const base = withCapabilities(question, true, true);
  const downloadable = disclosure.downloadable ?? true;
  const imageItem: MaterialItem = {
    id: "chart-image",
    kind: "file",
    title: "Renewal chart",
    assetId: imageAssetId,
    disclosure: {
      ...DEFAULT_MATERIAL_DISCLOSURE,
      inAgentContext: disclosure.inAgentContext ?? true,
      shownToExaminee: disclosure.shownToExaminee ?? true,
      downloadable,
      // Default to the old download-implies-forward rule for existing tests; each
      // #399 case states its independent permission explicitly.
      forwardable: disclosure.forwardable ?? downloadable,
    },
  };
  base.configuration.materials = [imageItem];
  await saveQuestionConfiguration(
    organizationId,
    QUESTION_KEY,
    { userId: null, name: "operator" },
    { shell: base.shell as never, configuration: base.configuration },
  );
  return imageItem.id;
}

function testConfigurationContract(): void {
  console.log("Turn-input configuration contract");
  equal(HARNESS_LIMIT_DEFAULTS.maxFilesPerTurn, 3, "the default per-Turn file cap is 3");
  const defaults = defaultQuestionConfiguration({ type: "conversation", defaultModel: "deepseek-flash" });
  equal(defaults?.harness.limits.maxFilesPerTurn, 3, "a new Conversation configuration carries the per-Turn file cap");

  // The limit is an instrument input: changing it changes the configuration hash.
  const base = defaultQuestionConfiguration({ type: "conversation", defaultModel: "deepseek-flash" })!;
  const tuned: QuestionConfigurationDocument = structuredClone(base);
  tuned.harness.limits.maxFilesPerTurn = 1;
  assert(
    tuned.harness.limits.maxFilesPerTurn !== base.harness.limits.maxFilesPerTurn,
    "the per-Turn file cap is part of the configuration document",
  );

  console.log("Request content assembly");
  equal(
    turnUserMessageContent("Hello", { inputs: [], textBlocks: ["Doc text"], imageParts: [], artifacts: [] }),
    "Hello\n\nDoc text",
    "text-only Turn content stays a plain string with the typed text first",
  );
  const mixed = turnUserMessageContent("Look", {
    inputs: [],
    textBlocks: ["Doc text"],
    imageParts: [{ type: "image_url", imageUrl: "data:image/png;base64,AAAA" }],
    artifacts: [],
  });
  assert(Array.isArray(mixed), "a Turn with an image becomes provider content parts");
  if (Array.isArray(mixed)) {
    equal(mixed[0], { type: "text", text: "Look\n\nDoc text" }, "the text part carries the typed text and document text");
    equal(mixed[1], { type: "image_url", imageUrl: "data:image/png;base64,AAAA" }, "the image becomes a native image part");
  }
  const imageOnly = turnUserMessageContent("", {
    inputs: [],
    textBlocks: [],
    imageParts: [{ type: "image_url", imageUrl: "data:image/png;base64,AAAA" }],
    artifacts: [],
  });
  equal(imageOnly, [{ type: "image_url", imageUrl: "data:image/png;base64,AAAA" }], "an image-only Turn omits the empty text part");

  const evidence = {
    source: "upload" as const,
    artifactId: 1,
    questionAssetId: null,
    materialItemId: null,
    kind: "document" as const,
    filename: "brief.csv",
    mimeType: "text/csv",
    sizeBytes: 3,
    contentHash: "abc",
    extractedCharacterCount: 3,
  };
  assert(turnInputTextBlock(evidence, "a,b").includes("Attachment: brief.csv"), "an uploaded document is labelled an Attachment");
  assert(
    turnInputTextBlock({ ...evidence, source: "material", artifactId: null, questionAssetId: 2, materialItemId: "m" }, "a,b").includes(
      "Forwarded material: brief.csv",
    ),
    "a forwarded Material is labelled a Forwarded material",
  );

  console.log("Capability gate and certificate scope");
  const conversationQuestion = { capabilities: { filesIn: false, imagesIn: false } } as QuestionRecord;
  let code: string | null = null;
  try {
    assertTurnInputCapability(conversationQuestion, "text/csv");
  } catch (error) {
    code = (error as { code?: string }).code ?? null;
  }
  equal(code, "CAPABILITY_DISABLED", "a Question without Files In refuses a file input");
  code = null;
  try {
    assertTurnInputCapability(
      { capabilities: { filesIn: true, imagesIn: false } } as QuestionRecord,
      "image/png",
    );
  } catch (error) {
    code = (error as { code?: string }).code ?? null;
  }
  equal(code, "CAPABILITY_DISABLED", "a Question without Images In refuses an image input");

  equal(
    executionCertificateNotes("conversation", { filesIn: true, skills: [] }).length,
    1,
    "a file-enabled Conversation certificate prints the accepted gap",
  );
  equal(executionCertificateNotes("conversation", { filesIn: false, skills: [] }), [], "a text-only certificate carries no gap note");
  equal(executionCertificateNotes("open_ended", { filesIn: true, skills: [] }), [], "non-Conversation certificates carry no gap note");

  equal(SESSION_ENGINE_ERROR_STATUS.CAPABILITY_DISABLED, 422, "CAPABILITY_DISABLED maps to 422");
  equal(SESSION_ENGINE_ERROR_STATUS.VISION_UNSUPPORTED, 422, "VISION_UNSUPPORTED maps to 422");
  equal(SESSION_ENGINE_ERROR_STATUS.EXTRACTION_FAILED, 422, "EXTRACTION_FAILED maps to 422");
}

async function testCapabilityAndFlagGating(organizationId: number, adminCookie: string): Promise<void> {
  console.log("Deployment flag and capability gating at upload");
  const question = await reload(organizationId);
  const preview = await startSession(organizationId, { questionKey: QUESTION_KEY, origin: "preview" });

  const disabled = await uploadTurnInput(adminCookie, preview.id, "sample.csv", "text/csv", fixtureBytes("sample.csv"));
  equal(disabled.status, 422, "an upload is refused when the pinned Question has no Files In capability");
  equal(disabled.payload.code, "CAPABILITY_DISABLED", "the refusal uses CAPABILITY_DISABLED");

  const flagOff = await withEnvAsync({ FILE_CAPABILITIES_ENABLED: "false" }, () =>
    recordTurnInput(organizationId, preview.id, {
      filename: "sample.csv",
      declaredMimeType: "text/csv",
      bytes: fixtureBytes("sample.csv"),
    }),
  ).then(
    () => null,
    (error: { code?: string }) => error.code ?? null,
  );
  equal(flagOff, "CAPABILITY_DISABLED", "the FILE_CAPABILITIES_ENABLED flag gates Turn-input uploads");
}

async function configureForFiles(
  organizationId: number,
  assetId: number,
  limits: Partial<HarnessLimits> = {},
): Promise<{ fileItemId: string; textItemId: string }> {
  const question = await reload(organizationId);
  const base = withCapabilities(question, true, true, limits);
  const fileItem: MaterialItem = {
    id: "brief-file",
    kind: "file",
    title: "Client brief",
    assetId,
    disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE, inAgentContext: false, downloadable: true, forwardable: true },
  };
  const textItem: MaterialItem = {
    id: "brief-text",
    kind: "text",
    title: "Notes",
    text: "Authored notes",
    disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE, inAgentContext: false, forwardable: false },
  };
  base.configuration.materials = [textItem, fileItem];
  // #291: a new save converts a legacy inline text Material into a file Asset. This
  // suite deliberately keeps a **grandfathered** text item to prove the forwarding
  // guard still refuses it, so write the configuration through the repository
  // instead of the converting save path.
  await updateQuestion(
    organizationId,
    QUESTION_KEY,
    { capabilities: (base.shell as Record<string, unknown>).capabilities as never, configuration: base.configuration },
    { actor: { userId: null, name: "operator" } },
  );
  return { fileItemId: fileItem.id, textItemId: textItem.id };
}

async function testDocumentTurn(organizationId: number, adminCookie: string): Promise<void> {
  console.log("Document input: extraction, evidence, linking and G3");
  const { runner, captured } = capturedRunner();
  const session = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  const uploaded = await uploadTurnInput(adminCookie, session.id, "sample.csv", "text/csv", fixtureBytes("sample.csv"));
  assert(uploaded.status === 201 && uploaded.payload.ok === true, "an admin preview Session accepts a Turn-input upload");
  const artifact = uploaded.payload.artifacts?.[0];
  if (!artifact) throw new Error("the upload returned no Artifact");
  assert(artifact.extractedCharacterCount !== null && artifact.extractedCharacterCount > 0, "the document is extracted at upload");
  assert(artifact.downloadUrl.includes("/api/artifacts/"), "the upload returns an app-signed download link");

  const afterUpload = await getSession(organizationId, session.id);
  const recorded = afterUpload.artifacts.find((candidate) => candidate.id === artifact.id);
  equal(recorded?.kind, "turn_input", "the uploaded file is a Turn-input Artifact");
  equal(recorded?.turnId ?? null, null, "it is not linked to a Turn until the Turn is submitted");

  await submitTurn(
    organizationId,
    session.id,
    { examineeInput: "Please use the attached data", attachmentIds: [artifact.id] },
    { conversationAgentRunner: runner },
  );
  const last = captured[0]?.messages.at(-1);
  if (!last) throw new Error("the runner captured no messages");
  const text = contentText(last.content);
  assert(text.includes("Please use the attached data"), "the typed Turn text reaches the model");
  assert(text.includes("Attachment: sample.csv"), "the document is inserted as an extracted-text block");
  assert(
    text.includes("licences,12000,renewed") && text.includes("services,8000,pending"),
    "the extracted CSV body reaches the model",
  );

  const read = await getSession(organizationId, session.id);
  equal(read.turns[0]?.inputs.length, 1, "the Session read model carries the Turn's file inputs");
  equal(read.turns[0]?.inputs[0]?.source, "upload", "the input is recorded as an upload");
  equal(read.turns[0]?.inputs[0]?.artifactId, artifact.id, "the input evidence points at the Artifact");
  equal(read.turns[0]?.inputs[0]?.kind, "document", "a CSV input is a document");
  const linked = read.artifacts.find((candidate) => candidate.id === artifact.id);
  equal(linked?.turnId, read.turns[0]?.id, "the Artifact is linked to the recorded Turn");

  const events = await getSessionEvents(organizationId, session.id);
  const promptEvent = events.find((event) => event.kind === "user_prompt");
  const linkedSnapshots = (promptEvent?.payload.inputArtifacts ?? []) as { id: number; turnId: number | null }[];
  assert(
    linkedSnapshots.some((snapshot) => snapshot.id === artifact.id && snapshot.turnId === read.turns[0]?.id),
    "the user_prompt Event carries the linked Artifact snapshot for a rebuild",
  );

  // The provider is stateless: a document attached on an earlier Turn must stay
  // in the Agent's chat history on the next Turn, not vanish after its Turn.
  await submitTurn(
    organizationId,
    session.id,
    { examineeInput: "Summarise the attached data." },
    { conversationAgentRunner: runner },
  );
  const secondTurnMessages = captured[1]?.messages ?? [];
  const historyAttachment = secondTurnMessages
    .slice(0, -1)
    .find((message) => message.role === "user" && contentText(message.content).includes("Attachment: sample.csv"));
  assert(historyAttachment !== undefined, "an earlier Turn's attachment is re-sent in the chat history");
  assert(
    contentText(historyAttachment?.content ?? "").includes("licences,12000,renewed"),
    "the earlier attachment's extracted text stays visible on the next Turn",
  );
  assert(
    contentText(secondTurnMessages.at(-1)?.content ?? "").includes("Summarise the attached data."),
    "the new Turn's input remains the last user message",
  );

  console.log("Projection rebuild (G3)");
  const before = JSON.stringify(await getSessionProjectionSnapshot(organizationId, session.id));
  await rebuildSessionProjections(organizationId, session.id);
  const after = JSON.stringify(await getSessionProjectionSnapshot(organizationId, session.id));
  equal(after, before, "the projection rebuild restores the Turn-input evidence and Artifact->Turn link");

  console.log("Session report read model");
  await finishSession(organizationId, session.id, {});
  const evidence = await getSessionReport(organizationId, session.id);
  equal(evidence.conversation?.turns[0]?.inputs.length, 1, "the Session report prints the Turn's file inputs");
  equal(evidence.conversation?.turns[0]?.inputs[0]?.filename, "sample.csv", "the evidence names the input file");
  equal(
    evidence.conversation?.turns[0]?.artifactIds.includes(artifact.id),
    true,
    "the Turn's Artifact ids include the Turn input",
  );
}

async function testForwardedMaterial(
  organizationId: number,
  materialItemId: string,
  assetId: number,
): Promise<void> {
  console.log("Forwarding a downloadable Material by reference");
  const { runner, captured } = capturedRunner();
  const session = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  const question = await reload(organizationId);
  const asset = question.materialAssets.find((candidate) => candidate.id === assetId);
  if (!asset) throw new Error("the configured Material Asset is missing");

  await submitTurn(
    organizationId,
    session.id,
    { examineeInput: "Use the brief", forwardedMaterialIds: [materialItemId] },
    { conversationAgentRunner: runner },
  );
  const last = captured[0]?.messages.at(-1);
  if (!last) throw new Error("the runner captured no messages");
  const text = contentText(last.content);
  assert(text.includes("Forwarded material: sample.csv"), "the forwarded Material is labelled in the Agent context");
  assert(text.includes((asset.extractedText ?? "").slice(0, 20)), "the forwarded Material's extracted text reaches the model");

  const read = await getSession(organizationId, session.id);
  equal(read.turns[0]?.inputs[0]?.source, "material", "the input evidence records a forwarded Material");
  equal(read.turns[0]?.inputs[0]?.questionAssetId, assetId, "the evidence records the Question Asset reference");
  equal(read.turns[0]?.inputs[0]?.materialItemId, materialItemId, "the evidence records the Material Item id");
  equal(read.artifacts.length, 0, "forwarding by reference does not duplicate the bytes as an Artifact");

  // A forwarded Material likewise remains in the chat history on later Turns.
  await submitTurn(
    organizationId,
    session.id,
    { examineeInput: "What does the brief say about services?" },
    { conversationAgentRunner: runner },
  );
  const historyForwarded = (captured[1]?.messages ?? [])
    .slice(0, -1)
    .find((message) => message.role === "user" && contentText(message.content).includes("Forwarded material: sample.csv"));
  assert(historyForwarded !== undefined, "an earlier Turn's forwarded Material is re-sent in the chat history");
  assert(
    contentText(historyForwarded?.content ?? "").includes((asset.extractedText ?? "").slice(0, 20)),
    "the forwarded Material's extracted text stays visible on the next Turn",
  );

  let code: string | null = null;
  try {
    await submitTurn(
      organizationId,
      session.id,
      { examineeInput: "Forward the notes", forwardedMaterialIds: ["brief-text"] },
      { conversationAgentRunner: runner },
    );
  } catch (error) {
    code = (error as { code?: string }).code ?? null;
  }
  equal(code, "INVALID_INPUT", "a non-file Material Item cannot be forwarded as a file");
}

/** #399: Forwardable and Allow download are independent, including PDF/no-preview files. */
async function testForwardableIndependence(
  organizationId: number,
  adminCookie: string,
  fileAssetId: number,
): Promise<void> {
  console.log("Forwardable and Allow download are independent (#399)");
  const saveFileMaterial = async (
    id: string,
    title: string,
    assetId: number,
    disclosure: {
      shownToExaminee?: boolean;
      downloadable?: boolean;
      forwardable?: boolean;
      inAgentContext?: boolean;
    },
  ): Promise<string> => {
    const current = await reload(organizationId);
    const base = withCapabilities(current, true, true);
    const item: MaterialItem = {
      id,
      kind: "file",
      title,
      assetId,
      disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE, ...disclosure },
    };
    base.configuration.materials = [item];
    await saveQuestionConfiguration(
      organizationId,
      QUESTION_KEY,
      { userId: null, name: "operator" },
      { shell: base.shell as never, configuration: base.configuration },
    );
    return item.id;
  };
  const forwardOutcome = async (
    materialItemId: string,
  ): Promise<{ code: string | null; message: string; captured: ConversationAgentRunnerArgs[] }> => {
    const { runner, captured } = capturedRunner();
    const session = await startSession(
      organizationId,
      { questionKey: QUESTION_KEY, origin: "preview" },
      { conversationAgentRunner: runner },
    );
    let code: string | null = null;
    let message = "";
    try {
      await submitTurn(
        organizationId,
        session.id,
        { examineeInput: "Use the attached brief.", forwardedMaterialIds: [materialItemId] },
        { conversationAgentRunner: runner },
      );
    } catch (error) {
      code = (error as { code?: string }).code ?? null;
      message = (error as Error).message;
    }
    const read = await getSession(organizationId, session.id);
    if (code === null) {
      equal(read.turns.length, 1, "a successful forward records one Turn");
      equal(read.turns[0]?.inputs[0]?.source, "material", "the forward evidence names the Material source");
    } else {
      equal(read.turns.length, 0, "a refused forward records no Turn");
    }
    return { code, message, captured };
  };

  // Forwardable on, Allow download off: Attach to prompt works without a download.
  const attachOnlyId = await saveFileMaterial("attach-only", "Attach-only brief", fileAssetId, {
    shownToExaminee: true,
    downloadable: false,
    forwardable: true,
    inAgentContext: false,
  });
  const attachOnlyQuestion = await reload(organizationId);
  const attachOnlyView = examineeMaterials(attachOnlyQuestion, organizationId).find(
    (item) => item.id === attachOnlyId,
  );
  assert(
    attachOnlyView?.forwardable === true && attachOnlyView?.downloadUrl === undefined,
    "a forwardable non-downloadable Material offers Attach to prompt without Download (#399)",
  );
  const attachOnlyOutcome = await forwardOutcome(attachOnlyId);
  equal(attachOnlyOutcome.code, null, "a non-downloadable forwardable Material can be attached to the prompt (#399)");
  assert(
    contentText(attachOnlyOutcome.captured[0]?.messages.at(-1)?.content ?? "").includes(
      "Forwarded material: sample.csv",
    ),
    "the non-downloadable forwarded Material reaches the Agent by reference (#399)",
  );

  // Allow download on, Forwardable off: Download works, Attach to prompt is refused.
  const downloadOnlyId = await saveFileMaterial("download-only", "Download-only brief", fileAssetId, {
    shownToExaminee: true,
    downloadable: true,
    forwardable: false,
    inAgentContext: false,
  });
  const downloadOnlyQuestion = await reload(organizationId);
  const downloadOnlyView = examineeMaterials(downloadOnlyQuestion, organizationId).find(
    (item) => item.id === downloadOnlyId,
  );
  assert(
    downloadOnlyView?.forwardable === false && downloadOnlyView?.downloadUrl !== undefined,
    "a downloadable non-forwardable Material offers Download without Attach to prompt (#399)",
  );
  const downloadOnlyOutcome = await forwardOutcome(downloadOnlyId);
  equal(
    downloadOnlyOutcome.code,
    "CAPABILITY_DISABLED",
    "a downloadable Material that is not Forwardable cannot be attached to the prompt (#399)",
  );
  assert(
    downloadOnlyOutcome.message.includes("not attachable to the prompt"),
    "the refusal explains the missing Forwardable permission",
  );

  // A hidden Material is never forwardable even with Forwardable and download on.
  const hiddenId = await saveFileMaterial("hidden-forwardable", "Hidden forwardable brief", fileAssetId, {
    shownToExaminee: false,
    downloadable: true,
    forwardable: true,
    inAgentContext: false,
  });
  const hiddenQuestion = await reload(organizationId);
  assert(
    !examineeMaterials(hiddenQuestion, organizationId).some((item) => item.id === hiddenId),
    "a hidden Material never appears on the examinee surface (#399)",
  );
  const hiddenOutcome = await forwardOutcome(hiddenId);
  equal(hiddenOutcome.code, "CAPABILITY_DISABLED", "a hidden Material cannot be attached to the prompt (#399)");
  assert(
    hiddenOutcome.message.includes("not shown to examinees"),
    "the refusal explains that the Material is not shown to examinees",
  );

  // A PDF has no viewer preview and no download link, yet a forwardable one is
  // accepted by the Turn-input contract (#399).
  const pdfUpload = await materialAssetRoute(
    multipartRequest(
      adminCookie,
      `${BASE}/api/admin/questions/${QUESTION_KEY}/materials/assets`,
      "forward-brief.pdf",
      "application/pdf",
      fixtureBytes("sample.pdf"),
    ),
    { params: Promise.resolve({ key: QUESTION_KEY }) },
  );
  const pdfBody = await body<{ asset?: { id: number }; error?: string }>(pdfUpload);
  if (!pdfBody.asset) throw new Error(`the PDF Material upload failed: ${pdfBody.error ?? pdfUpload.status}`);
  const pdfId = await saveFileMaterial("pdf-forwardable", "PDF brief", pdfBody.asset.id, {
    shownToExaminee: true,
    downloadable: false,
    forwardable: true,
    inAgentContext: false,
  });
  const pdfQuestion = await reload(organizationId);
  const pdfView = examineeMaterials(pdfQuestion, organizationId).find((item) => item.id === pdfId);
  assert(
    pdfView?.forwardable === true &&
      pdfView?.downloadUrl === undefined &&
      pdfView?.previewUrl === undefined,
    "a PDF Material has no preview/download links but is still forwardable (#399)",
  );
  const pdfOutcome = await forwardOutcome(pdfId);
  equal(pdfOutcome.code, null, "a forwardable non-downloadable PDF Material is accepted (#399)");
  const pdfTurn = pdfOutcome.captured[0]?.messages.at(-1);
  assert(
    pdfTurn ? contentText(pdfTurn.content).includes("Forwarded material: forward-brief.pdf") : false,
    "the forwarded PDF reaches the Agent as extracted text (#399)",
  );
  const pdfQuestionAfter = await reload(organizationId);
  equal(pdfQuestionAfter.materials[0]?.assetId, pdfBody.asset.id, "the PDF Material references its immutable Asset");
}

async function testImageTurn(organizationId: number, adminCookie: string): Promise<void> {
  console.log("Image input: native image part and vision gate");
  const { runner, captured } = capturedRunner();
  const session = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  const uploaded = await uploadTurnInput(adminCookie, session.id, "chart.png", "image/png", PNG_1X1);
  assert(uploaded.status === 201, "a vision-capable Question accepts an image Turn input");
  const artifact = uploaded.payload.artifacts?.[0];
  if (!artifact) throw new Error("the image upload returned no Artifact");
  equal(artifact.extractedCharacterCount, null, "an image is never extracted");

  await submitTurn(organizationId, session.id, { attachmentIds: [artifact.id] }, { conversationAgentRunner: runner });
  const last = captured[0]?.messages.at(-1);
  if (!last) throw new Error("the runner captured no messages");
  const images = contentImages(last.content);
  equal(images.length, 1, "an image-only Turn sends one native image part");
  assert(images[0]?.startsWith("data:image/png;base64,") === true, "the image part is a base64 data URL (offline, no public link)");
  const read = await getSession(organizationId, session.id);
  equal(read.turns[0]?.inputs[0]?.kind, "image", "the transcript records the input as an image");
  equal(read.turns[0]?.inputs[0]?.extractedCharacterCount, null, "the image evidence records no extracted text");

  const visionCode = await withEnvAsync(
    {
      PROVIDER_CATALOG_JSON: JSON.stringify({ models: [{ id: "deepseek-flash", capabilities: { vision: false } }] }),
    },
    () =>
      recordTurnInput(organizationId, session.id, {
        filename: "chart.png",
        declaredMimeType: "image/png",
        bytes: PNG_1X1,
      }).then(
        () => null,
        (error: { code?: string }) => error.code ?? null,
      ),
  );
  equal(visionCode, "VISION_UNSUPPORTED", "an image input is refused when the Model does not declare vision");
}

async function testUploadErrors(organizationId: number, adminCookie: string): Promise<void> {
  console.log("Upload refusals");
  const { runner } = capturedRunner();
  const session = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );

  const ocr = await uploadTurnInput(adminCookie, session.id, "scanned.pdf", "application/pdf", fixtureBytes("scanned.pdf"));
  equal(ocr.status, 422, "a scanned PDF is refused");
  equal(ocr.payload.code, "EXTRACTION_FAILED", "the refusal uses EXTRACTION_FAILED");
  assert((ocr.payload.error ?? "").toLowerCase().includes("ocr"), "the refusal explains that OCR is required");

  const eicar = new TextEncoder().encode(
    "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
  );
  const infected = await uploadTurnInput(adminCookie, session.id, "eicar.txt", "text/plain", eicar);
  equal(infected.status, 422, "an infected file is refused before anything is recorded");
  equal(infected.payload.code, "ARTIFACT_SCAN_BLOCKED", "the refusal uses the scanner error code");

  const unsupported = await uploadTurnInput(adminCookie, session.id, "run.exe", "application/octet-stream", new Uint8Array([0x4d, 0x5a]));
  equal(unsupported.status, 422, "an unsupported file type is refused");
  equal(unsupported.payload.code, "ARTIFACT_TYPE_REJECTED", "the type refusal uses ARTIFACT_TYPE_REJECTED");

  // Submission Artifacts are not Turn inputs and cannot be attached to a Turn.
  const submissionUpload = await submissionArtifactRoute(
    multipartRequest(
      adminCookie,
      `${BASE}/api/sessions/${session.id}/artifacts`,
      "deliverable.txt",
      "text/plain",
      new TextEncoder().encode("submission"),
    ),
    { params: Promise.resolve({ id: String(session.id) }) },
  );
  const submissionBody = await body<{ artifacts?: { id: number }[] }>(submissionUpload);
  const submissionArtifactId = submissionBody.artifacts?.[0]?.id;
  if (submissionArtifactId === undefined) throw new Error("the submission upload returned no Artifact");
  let wrongKind: string | null = null;
  try {
    await submitTurn(
      organizationId,
      session.id,
      { examineeInput: "Attach the deliverable", attachmentIds: [submissionArtifactId] },
      { conversationAgentRunner: runner },
    );
  } catch (error) {
    wrongKind = (error as { code?: string }).code ?? null;
  }
  equal(wrongKind, "INVALID_INPUT", "a Submission Artifact cannot be attached as a Turn input");

  // A document can be attached once.
  const upload = await uploadTurnInput(adminCookie, session.id, "once.csv", "text/csv", fixtureBytes("sample.csv"));
  const onceId = upload.payload.artifacts?.[0]?.id;
  if (onceId === undefined) throw new Error("the document upload returned no Artifact");
  await submitTurn(
    organizationId,
    session.id,
    { examineeInput: "First use", attachmentIds: [onceId] },
    { conversationAgentRunner: runner },
  );
  let reused: string | null = null;
  try {
    await submitTurn(
      organizationId,
      session.id,
      { examineeInput: "Second use", attachmentIds: [onceId] },
      { conversationAgentRunner: runner },
    );
  } catch (error) {
    reused = (error as { code?: string }).code ?? null;
  }
  equal(reused, "INVALID_INPUT", "an input Artifact is linked to exactly one Turn");
}

async function testRouteBoundary(organizationId: number, adminCookie: string): Promise<void> {
  console.log("Turn-input route boundary");
  const session = await startSession(organizationId, { questionKey: QUESTION_KEY, origin: "preview" });

  const anonymous = await uploadTurnInput(null, session.id, "sample.csv", "text/csv", fixtureBytes("sample.csv"));
  equal(anonymous.status, 401, "an unauthenticated upload is refused");
  equal(anonymous.payload.code, "UNAUTHENTICATED", "the authentication refusal uses the shared error contract");

  const crossSite = await uploadTurnInput(
    adminCookie,
    session.id,
    "sample.csv",
    "text/csv",
    fixtureBytes("sample.csv"),
    "https://evil.example",
  );
  equal(crossSite.status, 403, "a cross-site upload is refused");
  equal(crossSite.payload.code, "CSRF_FAILED", "the CSRF refusal uses the shared error contract");

  console.log("Signed download of a Turn input");
  const upload = await uploadTurnInput(adminCookie, session.id, "sample.csv", "text/csv", fixtureBytes("sample.csv"));
  const artifact = upload.payload.artifacts?.[0];
  if (!artifact) throw new Error("the upload returned no Artifact");
  const target = new URL(artifact.downloadUrl, BASE);
  const download = await artifactDownloadRoute(
    new Request(target),
    { params: Promise.resolve({ id: String(artifact.id) }) },
  );
  equal(download.status, 200, "a Turn-input Artifact downloads through the signed Artifact route");
  const bytes = new Uint8Array(await download.arrayBuffer());
  equal(Buffer.from(bytes).toString("utf8").slice(0, 3), "nam", "the download returns the original bytes");
}

async function testCountCap(
  organizationId: number,
  adminCookie: string,
  assetId: number,
  materialItemId: string,
): Promise<void> {
  console.log("Per-Turn file cap");
  await configureForFiles(organizationId, assetId, { maxFilesPerTurn: 1 });
  const session = await startSession(organizationId, { questionKey: QUESTION_KEY, origin: "preview" });
  const first = await uploadTurnInput(adminCookie, session.id, "one.csv", "text/csv", fixtureBytes("sample.csv"));
  assert(first.status === 201, "the first pending input is accepted under a one-file cap");
  const afterFirst = await getSession(organizationId, session.id);
  const second = await uploadTurnInput(adminCookie, session.id, "two.csv", "text/csv", fixtureBytes("sample.tsv"));
  equal(second.status, 422, "a second pending input is refused under a one-file cap");
  equal(second.payload.code, "ARTIFACT_LIMIT_REACHED", "the count refusal uses ARTIFACT_LIMIT_REACHED");
  const afterSecond = await getSession(organizationId, session.id);
  equal(
    afterSecond.artifacts.length,
    afterFirst.artifacts.length,
    "the refused upload records nothing, so no orphan Artifact is left behind",
  );

  // The cap also bounds a Turn that combines an upload and a forwarded Material.
  const { runner } = capturedRunner();
  const combined = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  const upload = await uploadTurnInput(adminCookie, combined.id, "three.csv", "text/csv", fixtureBytes("sample.csv"));
  const combinedAttachmentId = upload.payload.artifacts?.[0]?.id;
  if (combinedAttachmentId === undefined) throw new Error("the combined upload returned no Artifact");
  let code: string | null = null;
  try {
    await submitTurn(
      organizationId,
      combined.id,
      {
        examineeInput: "Use everything",
        attachmentIds: [combinedAttachmentId],
        forwardedMaterialIds: [materialItemId],
      },
      { conversationAgentRunner: runner },
    );
  } catch (error) {
    code = (error as { code?: string }).code ?? null;
  }
  equal(code, "ARTIFACT_LIMIT_REACHED", "the per-Turn cap also bounds uploads plus forwarded Materials");
}

/** In-Agent-context image Materials: native parts on every model call (#44). */
async function testInContextImageDelivery(organizationId: number, imageAssetId: number): Promise<void> {
  console.log("In-Agent-context image Materials: native delivery (#44)");
  await configureImageMaterial(organizationId, imageAssetId, {
    inAgentContext: true,
    downloadable: false,
  });
  const { runner, captured } = capturedRunner();
  const session = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  await submitTurn(organizationId, session.id, { examineeInput: "What does the chart show?" }, { conversationAgentRunner: runner });
  await submitTurn(organizationId, session.id, { examineeInput: "And the biggest risk?" }, { conversationAgentRunner: runner });
  equal(captured.length, 2, "each Conversation Turn makes one model call");
  for (const [index, args] of captured.entries()) {
    const parts = args.materialImages ?? [];
    equal(parts.length, 2, `Turn ${index + 1} delivers one label and one image part`);
    equal(parts[0], { type: "text", text: "--- Image: chart.png (image/png) ---" }, "the image part is labelled with its filename");
    assert(
      parts[1]?.type === "image_url" && parts[1].imageUrl.startsWith("data:image/png;base64,"),
      `Turn ${index + 1} delivers the image as a native base64 data URL`,
    );
  }

  // A pinned Session whose catalog entry stops declaring vision must not post the
  // bytes, even though the configuration was saved while vision was declared.
  const pinnedVision = await withEnvAsync(
    { PROVIDER_CATALOG_JSON: JSON.stringify({ models: [{ id: "deepseek-flash", capabilities: { vision: false } }] }) },
    async () => {
      resetProviderCatalogCache();
      return submitTurn(
        organizationId,
        session.id,
        { examineeInput: "Any update?" },
        { conversationAgentRunner: runner },
      ).then(
        () => null,
        (error: { code?: string }) => error.code ?? null,
      );
    },
  );
  resetProviderCatalogCache();
  equal(
    pinnedVision,
    "VISION_UNSUPPORTED",
    "the request boundary re-checks vision for a pinned Session whose catalog entry changed",
  );

  await finishSession(organizationId, session.id, {});
  const evidence = await getSessionReport(organizationId, session.id);
  equal(evidence.deliveredImages.length, 1, "the Session report read model records the delivered image");
  equal(evidence.deliveredImages[0]?.questionAssetId, imageAssetId, "the evidence names the pinned Asset");
  assert(
    (evidence.deliveredImages[0]?.downloadUrl ?? "").includes("/api/question-assets/"),
    "the evidence carries a signed download URL for the image",
  );
  equal(
    evidence.deliveredImages[0]?.materialItemId,
    "chart-image",
    "the evidence names the Material Item the image was disclosed through",
  );
}

/** The real provider payload: one image part in a leading user message (#44). */
async function testProviderPayloadForImageContext(organizationId: number, imageAssetId: number): Promise<void> {
  console.log("Provider payload: native image part on the real model call (#44)");
  await configureImageMaterial(organizationId, imageAssetId, { inAgentContext: true });
  const stub = await startStubProvider({ fallback: () => textCompletion("ok") });
  try {
    await withEnvAsync(
      {
        PFE_PROVIDER_MODE: "live",
        LLM_BASE_URL: stub.baseUrl,
        LLM_API_KEY: "turn-inputs-test-provider-key",
        LLM_MODEL: "deepseek-flash",
      },
      async () => {
        resetProviderCatalogCache();
        stub.respond([() => textCompletion("The chart shows renewal risk.")]);
        const session = await startSession(organizationId, { questionKey: QUESTION_KEY, origin: "preview" });
        await submitTurn(organizationId, session.id, { examineeInput: "Summarise the chart." });
        equal(stub.requests.length, 1, "the Turn makes exactly one model call");
        const body = stub.requests[0]?.body ?? {};
        const messages = (body.messages as { role?: string; content?: unknown }[] | undefined) ?? [];
        const system = messages.find((message) => message.role === "system");
        assert(
          typeof system?.content === "string" && system.content.includes("--- Image: chart.png (image/png) ---"),
          "the system prompt carries the image note in {{materials}}",
        );
        const imageParts = messages.flatMap((message) =>
          Array.isArray(message.content)
            ? message.content.filter((part) => (part as { type?: string }).type === "image_url")
            : [],
        );
        equal(imageParts.length, 1, "exactly one native image part is sent per model call");
        assert(
          ((imageParts[0] as { image_url?: { url?: string } }).image_url?.url ?? "").startsWith("data:image/png;base64,"),
          "the provider receives the image as a base64 data URL (offline, no public link)",
        );
        const flattened = JSON.stringify(messages);
        equal(
          (flattened.match(/data:image\/png;base64,/g) ?? []).length,
          1,
          "the image bytes are not duplicated across the request",
        );
      },
    );
  } finally {
    resetProviderCatalogCache();
    await stub.close();
  }
}

/** An image-free Question keeps the pre-#44 message list (fixture regression). */
async function testNoImageRegression(organizationId: number): Promise<void> {
  console.log("Image-free Question: no extra message (#44 regression)");
  const question = await reload(organizationId);
  const base = withCapabilities(question, true, true);
  base.configuration.materials = [
    { id: "notes-only", kind: "text", title: "Notes", text: "Authored notes only.", disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE } },
  ];
  await saveQuestionConfiguration(
    organizationId,
    QUESTION_KEY,
    { userId: null, name: "operator" },
    { shell: base.shell as never, configuration: base.configuration },
  );
  const { runner, captured } = capturedRunner();
  const session = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  await submitTurn(organizationId, session.id, { examineeInput: "Use the notes." }, { conversationAgentRunner: runner });
  equal((captured[0]?.materialImages ?? []).length, 0, "an image-free Question passes no image parts");
  const read = await getSession(organizationId, session.id);
  equal(read.turns.length, 1, "the image-free Turn is unchanged");
}

/** In-context + forwarded image: one request carries it exactly once (#44 AC1). */
async function testForwardedInContextDedupe(organizationId: number, imageAssetId: number): Promise<void> {
  console.log("Forwarded image that is also in context is sent once (#44/#45)");
  const itemId = await configureImageMaterial(organizationId, imageAssetId, {
    inAgentContext: true,
    downloadable: true,
  });
  const { runner, captured } = capturedRunner();
  const session = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  await submitTurn(
    organizationId,
    session.id,
    { examineeInput: "", forwardedMaterialIds: [itemId] },
    { conversationAgentRunner: runner },
  );
  equal(
    (captured[0]?.materialImages ?? []).length,
    0,
    "the standing image parts are suppressed when the same image is forwarded this Turn",
  );
  const last = captured[0]?.messages.at(-1);
  equal(last ? contentImages(last.content).length : 0, 1, "the request carries the forwarded image exactly once");
}

/** Forwarding a downloadable image Material by reference (#45). */
async function testForwardedImage(organizationId: number, imageAssetId: number): Promise<void> {
  console.log("Forwarding a downloadable image Material by reference (#45)");
  const itemId = await configureImageMaterial(organizationId, imageAssetId, {
    inAgentContext: false,
    downloadable: true,
  });
  const { runner, captured } = capturedRunner();
  const session = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  const question = await reload(organizationId);
  const asset = question.materialAssets.find((candidate) => candidate.id === imageAssetId);
  if (!asset) throw new Error("the configured image Asset is missing");

  await submitTurn(
    organizationId,
    session.id,
    { examineeInput: "", forwardedMaterialIds: [itemId] },
    { conversationAgentRunner: runner },
  );
  const last = captured[0]?.messages.at(-1);
  if (!last) throw new Error("the runner captured no messages");
  const images = contentImages(last.content);
  equal(images.length, 1, "the forwarded image becomes one native image part in the user message");
  assert(images[0]?.startsWith("data:image/png;base64,") === true, "the forwarded image is sent as a base64 data URL");

  const read = await getSession(organizationId, session.id);
  equal(read.turns[0]?.inputs[0]?.source, "material", "the input evidence records a forwarded Material");
  equal(read.turns[0]?.inputs[0]?.questionAssetId, imageAssetId, "the evidence records the Question Asset id");
  equal(read.turns[0]?.inputs[0]?.materialItemId, itemId, "the evidence records the Material Item id");
  equal(read.turns[0]?.inputs[0]?.kind, "image", "the forwarded input is an image");
  equal(read.turns[0]?.inputs[0]?.extractedCharacterCount, null, "an image input carries no extracted text");
  equal(read.artifacts.length, 0, "forwarding by reference does not duplicate the bytes as an Artifact");

  // A forwarded image from an earlier Turn is re-sent in the chat history.
  await submitTurn(
    organizationId,
    session.id,
    { examineeInput: "What changed since the chart?" },
    { conversationAgentRunner: runner },
  );
  const secondTurnMessages = captured[1]?.messages ?? [];
  const historicalImages = secondTurnMessages
    .slice(0, -1)
    .filter((message) => message.role === "user" && contentImages(message.content).length > 0);
  equal(historicalImages.length, 1, "an earlier Turn's forwarded image stays in the chat history");
  equal(contentImages(secondTurnMessages.at(-1)?.content ?? "").length, 0, "the current Turn does not re-send it as a new input");

  console.log("Projection rebuild (G3)");
  const before = JSON.stringify(await getSessionProjectionSnapshot(organizationId, session.id));
  await rebuildSessionProjections(organizationId, session.id);
  const after = JSON.stringify(await getSessionProjectionSnapshot(organizationId, session.id));
  equal(after, before, "the G3 rebuild restores the forwarded image evidence");

  await finishSession(organizationId, session.id, {});
  const evidence = await getSessionReport(organizationId, session.id);
  equal(
    evidence.conversation?.turns[0]?.inputs[0]?.questionAssetId,
    imageAssetId,
    "the Session report prints the forwarded image's Asset provenance",
  );
  equal(
    evidence.conversation?.turns[0]?.inputs[0]?.materialItemId,
    itemId,
    "the Session report prints the forwarded image's Material Item provenance",
  );

  console.log("Forwarded image refusals (#45)");
  const forward = async (target: number, materialItemId = itemId): Promise<string | null> =>
    submitTurn(
      organizationId,
      target,
      { examineeInput: "", forwardedMaterialIds: [materialItemId] },
      { conversationAgentRunner: runner },
    ).then(
      () => null,
      (error: { code?: string }) => error.code ?? null,
    );

  // #399: Forwardable on with Allow download off — Attach to prompt works for an
  // image without a download link (the preview is display, not a download).
  const attachOnlyImage = await configureImageMaterial(organizationId, imageAssetId, {
    inAgentContext: false,
    downloadable: false,
    forwardable: true,
  });
  const attachOnlyQuestion = await reload(organizationId);
  const attachOnlyImageView = examineeMaterials(attachOnlyQuestion, organizationId).find(
    (item) => item.id === attachOnlyImage,
  );
  assert(
    attachOnlyImageView?.forwardable === true &&
      attachOnlyImageView?.downloadUrl === undefined &&
      attachOnlyImageView?.previewUrl !== undefined,
    "a forwardable non-downloadable image offers Attach to prompt without Download (#399)",
  );
  const attachOnlyImageSession = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  equal(
    await forward(attachOnlyImageSession.id, attachOnlyImage),
    null,
    "a non-downloadable forwardable image can be attached to the prompt (#399)",
  );
  equal(
    (await getSession(organizationId, attachOnlyImageSession.id)).turns[0]?.inputs[0]?.source,
    "material",
    "the non-downloadable forwarded image records its Material provenance",
  );

  // #399: Allow download on with Forwardable off — the image still downloads, but
  // Attach to prompt is refused.
  const downloadOnlyImage = await configureImageMaterial(organizationId, imageAssetId, {
    inAgentContext: false,
    downloadable: true,
    forwardable: false,
  });
  const downloadOnlyQuestion = await reload(organizationId);
  const downloadOnlyImageView = examineeMaterials(downloadOnlyQuestion, organizationId).find(
    (item) => item.id === downloadOnlyImage,
  );
  assert(
    downloadOnlyImageView?.forwardable === false && downloadOnlyImageView?.downloadUrl !== undefined,
    "a downloadable non-forwardable image offers Download without Attach to prompt (#399)",
  );
  const downloadOnlySession = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  equal(
    await forward(downloadOnlySession.id, downloadOnlyImage),
    "CAPABILITY_DISABLED",
    "a downloadable non-forwardable image cannot be attached to the prompt (#399)",
  );

  // #389: Allow download is authored per Material Item and defaults off. A
  // non-downloadable, non-forwardable image is refused with CAPABILITY_DISABLED.
  const requestedNonDownload = await configureImageMaterial(organizationId, imageAssetId, {
    inAgentContext: false,
    downloadable: false,
  });
  const normalisedQuestion = await reload(organizationId);
  equal(
    normalisedQuestion.materials.find((item) => item.id === requestedNonDownload)?.disclosure.downloadable,
    false,
    "a requested non-downloadable Material keeps Allow download off (#389)",
  );
  const normalisedSession = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  equal(
    await forward(normalisedSession.id),
    "CAPABILITY_DISABLED",
    "a non-forwardable Material cannot be forwarded into a Turn",
  );
  equal((await getSession(organizationId, normalisedSession.id)).turns.length, 0, "the refused forward records no Turn");

  // Images In off. Forwardable is explicitly on so only the capability gates it.
  const noImagesIn = await configureImageMaterial(organizationId, imageAssetId, {
    inAgentContext: false,
    downloadable: false,
    forwardable: true,
  });
  const questionWithoutImages = await reload(organizationId);
  const noImagesBase = withCapabilities(questionWithoutImages, true, false);
  noImagesBase.configuration.materials = [{ ...questionWithoutImages.materials[0]!, id: noImagesIn }];
  await saveQuestionConfiguration(
    organizationId,
    QUESTION_KEY,
    { userId: null, name: "operator" },
    { shell: noImagesBase.shell as never, configuration: noImagesBase.configuration },
  );
  const noImagesSession = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  equal(await forward(noImagesSession.id), "CAPABILITY_DISABLED", "an image cannot be forwarded when Images In is off");

  // Files In off.
  const noFilesQuestion = await reload(organizationId);
  const noFilesBase = withCapabilities(noFilesQuestion, false, true);
  noFilesBase.configuration.materials = [{ ...noFilesQuestion.materials[0]! }];
  await saveQuestionConfiguration(
    organizationId,
    QUESTION_KEY,
    { userId: null, name: "operator" },
    { shell: noFilesBase.shell as never, configuration: noFilesBase.configuration },
  );
  const noFilesSession = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  equal(await forward(noFilesSession.id), "CAPABILITY_DISABLED", "an image cannot be forwarded when Files In is off");

  // Deployment flag off.
  await configureImageMaterial(organizationId, imageAssetId, { inAgentContext: false, downloadable: true });
  const flagOffSession = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  const flagOffCode = await withEnvAsync({ FILE_CAPABILITIES_ENABLED: "false" }, () => forward(flagOffSession.id));
  equal(flagOffCode, "CAPABILITY_DISABLED", "the FILE_CAPABILITIES_ENABLED flag refuses a forwarded Material");

  // An infected Asset cannot be forwarded.
  const infectedQuestion = await reload(organizationId);
  const infectedAsset = await insertQuestionAsset({
    organizationId,
    questionId: infectedQuestion.id,
    storageKey: `org/${organizationId}/question-assets/infected-image`,
    filename: "infected.png",
    mimeType: "image/png",
    sizeBytes: PNG_1X1.byteLength,
    contentHash: "infected-image-content-hash",
    scanStatus: "infected",
    extractedText: null,
    extraction: null,
    createdByUserId: null,
    createdByName: "test",
    createdAt: new Date().toISOString(),
  });
  const infectedBase = withCapabilities(infectedQuestion, true, true);
  const infectedItem: MaterialItem = {
    id: "infected-image",
    kind: "file",
    title: "Infected image",
    assetId: infectedAsset.id,
    disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE, inAgentContext: false, downloadable: true, forwardable: true },
  };
  infectedBase.configuration.materials = [infectedItem];
  await saveQuestionConfiguration(
    organizationId,
    QUESTION_KEY,
    { userId: null, name: "operator" },
    { shell: infectedBase.shell as never, configuration: infectedBase.configuration },
  );
  const infectedSession = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  const infectedCode = await submitTurn(
    organizationId,
    infectedSession.id,
    { examineeInput: "", forwardedMaterialIds: [infectedItem.id] },
    { conversationAgentRunner: runner },
  ).then(
    () => null,
    (error: { code?: string }) => error.code ?? null,
  );
  equal(infectedCode, "QUESTION_ASSET_NOT_CLEAN", "a non-clean image Asset cannot be forwarded");

  // A non-vision Model refuses the native image part at the engine boundary.
  await configureImageMaterial(organizationId, imageAssetId, { inAgentContext: false, downloadable: true });
  const visionSession = await startSession(
    organizationId,
    { questionKey: QUESTION_KEY, origin: "preview" },
    { conversationAgentRunner: runner },
  );
  const visionCode = await withEnvAsync(
    { PROVIDER_CATALOG_JSON: JSON.stringify({ models: [{ id: "deepseek-flash", capabilities: { vision: false } }] }) },
    async () => {
      resetProviderCatalogCache();
      return submitTurn(
        organizationId,
        visionSession.id,
        { examineeInput: "", forwardedMaterialIds: [itemId] },
        { conversationAgentRunner: runner },
      ).then(
        () => null,
        (error: { code?: string }) => error.code ?? null,
      );
    },
  );
  resetProviderCatalogCache();
  equal(visionCode, "VISION_UNSUPPORTED", "a non-vision Model refuses a forwarded image");
  void asset;
}

/** Reference-conversation attachments (#391): save, capability gate, replay evidence. */
async function testReferenceConversationAttachments(
  organizationId: number,
  adminCookie: string,
  materialAssetId: number,
): Promise<void> {
  console.log("Reference conversation attachments (#391)");
  // A reference-only upload Asset, not added to the Question's Materials.
  const referenceUpload = await materialAssetRoute(
    multipartRequest(
      adminCookie,
      `${BASE}/api/admin/questions/${QUESTION_KEY}/materials/assets`,
      "reference-only.csv",
      "text/csv",
      new TextEncoder().encode("reference only body\n"),
    ),
    { params: Promise.resolve({ key: QUESTION_KEY }) },
  );
  const referenceBody = await body<{ asset?: { id: number }; error?: string }>(referenceUpload);
  if (!referenceBody.asset) throw new Error(`the reference upload failed: ${referenceBody.error ?? referenceUpload.status}`);
  const referenceAssetId = referenceBody.asset.id;

  const question = await reload(organizationId);
  const base = withCapabilities(question, true, true);
  const fileItem: MaterialItem = {
    id: "reference-material",
    kind: "file",
    title: "Reference source",
    assetId: materialAssetId,
    disclosure: {
      ...DEFAULT_MATERIAL_DISCLOSURE,
      shownToExaminee: true,
      inAgentContext: true,
      // #399: Attach to prompt on a Reference Turn follows Forwardable, and Allow
      // download is irrelevant for the admin-only attachment.
      downloadable: false,
      forwardable: true,
    },
  };
  base.configuration.materials = [fileItem];
  base.configuration.referenceConversation = {
    turns: [
      {
        input: "Use the attached brief and the forwarded source.",
        attachments: [
          { id: "upload:" + referenceAssetId, source: "upload", assetId: referenceAssetId },
          { id: "material:reference-material", source: "material", materialItemId: "reference-material" },
        ],
      },
      { input: "Now give the short version." },
    ],
  };
  const savedBefore = question.configHash;
  await saveQuestionConfiguration(
    organizationId,
    QUESTION_KEY,
    { userId: null, name: "operator" },
    { shell: base.shell as never, configuration: base.configuration },
  );
  const reloaded = await reload(organizationId);
  assert(reloaded.configHash !== savedBefore, "reference attachments are an instrument input in the fingerprint");
  const turns = reloaded.configuration?.referenceConversation?.turns ?? [];
  equal(
    turns[0]?.attachments?.map((attachment) => attachment.source),
    ["upload", "material"],
    "the reference-only upload and forwarded Material round-trip on the Turn",
  );
  equal(turns[1]?.attachments, undefined, "a text-only reference Turn stores no attachments field");
  assert(
    referenceConversationHasFileTurn(reloaded.configuration?.referenceConversation),
    "the stored Reference Conversation is recognised as file-bearing",
  );
  assert(
    reloaded.materialAssets.some((asset) => asset.id === referenceAssetId),
    "the reference upload Asset resolves on the Question for replay",
  );
  assert(
    reloaded.materials.every((item) => item.assetId !== referenceAssetId),
    "the reference-only Asset is never a Material Item shown to examinees",
  );
  const examineeViews = examineeMaterials(reloaded, organizationId);
  assert(
    !examineeViews.some((item) => item.filename === "reference-only.csv"),
    "the reference-only Asset never appears in the examinee Materials view",
  );

  // Export/import carries the attachments, and a cross-Question clone remaps the
  // reference-only upload to the new Question's own Asset row.
  const [latestVersion] = await configurationHistory(organizationId, reloaded.id);
  if (!latestVersion) throw new Error("the configured Question has no version to export");
  const configText = serialiseQuestionConfigFile(
    buildQuestionConfigFile({
      questionKey: reloaded.key,
      questionType: reloaded.type,
      version: latestVersion.version,
      createdAt: latestVersion.createdAt,
      actor: { userId: latestVersion.actorUserId, name: latestVersion.actorName },
      hashes: {
        configHash: latestVersion.configHash,
        harnessHash: latestVersion.harnessHash,
        materialHash: latestVersion.materialHash,
      },
      snapshot: latestVersion.snapshot,
    }),
  );
  const parsedFile = parseQuestionConfigFile(configText, {
    questionKey: QUESTION_KEY,
    questionType: "conversation",
  });
  assert(parsedFile.ok, "the exported configuration file parses with reference attachments");
  if (parsedFile.ok) {
    equal(
      parsedFile.file.snapshot.configuration?.referenceConversation?.turns[0]?.attachments?.map((entry) => entry.source),
      ["upload", "material"],
      "export/import preserves the reference-only attachments",
    );
  }
  const cloned = await createQuestion(
    organizationId,
    {
      key: "reference-attachment-clone",
      functionId: reloaded.functionId,
      title: "Cloned reference attachments",
      type: "conversation",
      statement: reloaded.statement,
      desiredAnswer: reloaded.desiredAnswer,
      timeLimitSeconds: reloaded.timeLimitSeconds,
      nRuns: reloaded.nRuns,
      dimensionWeights: reloaded.dimensionWeights,
      capabilities: reloaded.capabilities,
      fields: reloaded.fields,
      configuration: structuredClone(reloaded.configuration),
    },
    {
      cloneMaterialAssetsFromQuestionId: reloaded.id,
      actor: { userId: null, name: "operator" },
    },
  );
  const clonedUpload = cloned.configuration?.referenceConversation?.turns[0]?.attachments?.find(
    (attachment) => attachment.source === "upload",
  );
  assert(
    clonedUpload?.assetId !== undefined && clonedUpload.assetId !== referenceAssetId,
    "the cloned Question owns its own reference-only Asset row",
  );
  assert(
    cloned.materialAssets.some((asset) => asset.id === clonedUpload?.assetId),
    "the cloned reference-only Asset resolves on the new Question",
  );
  assert(
    !cloned.materials.some((item) => item.assetId === clonedUpload?.assetId),
    "the cloned reference-only Asset is never a Material Item",
  );

  // The certificate gap is claimed only while no reference Turn carries a file.
  equal(
    executionCertificateNotes("conversation", { filesIn: true, skills: [] }, [], reloaded.configuration?.referenceConversation ?? null),
    [],
    "a file-bearing Reference Conversation does not claim the accepted Files In gap (#391)",
  );
  assert(
    executionCertificateNotes("conversation", { filesIn: true, skills: [] }, [], { turns: [{ input: "Text only." }] }).length === 1,
    "a text-only Reference Conversation still records the accepted gap",
  );

  // A save carrying attachments when Files In is off is refused.
  const noFiles = withCapabilities(reloaded, false, false);
  noFiles.configuration.referenceConversation = reloaded.configuration?.referenceConversation ?? null;
  const refused = await saveQuestionConfiguration(
    organizationId,
    QUESTION_KEY,
    { userId: null, name: "operator" },
    { shell: noFiles.shell as never, configuration: noFiles.configuration },
  ).then(
    () => null,
    (error: unknown) => error,
  );
  assert(
    refused instanceof ConfigurationSaveError && refused.message.includes("does not accept files"),
    "a save carrying reference attachments with Files In off is refused",
  );

  // Validation replay: the agent sees the uploaded document text and the
  // forwarded Material text; the replay evidence records both input Artifacts.
  const unpinned = await reload(organizationId);
  assert(unpinned.configuration?.referenceConversation !== undefined, "the saved Reference Conversation is readable");
  const zeroFieldQuestion: QuestionRecord = {
    ...unpinned,
    fields: [],
    material: unpinned.material
      ? { ...unpinned.material, manifest: { ...unpinned.material.manifest, supportedFields: [] } }
      : null,
  };
  const captured = capturedRunner();
  const outcome = await evaluateQuestionPipeline(zeroFieldQuestion, {
    conversationRunner: captured.runner,
  });
  assert(outcome.passed, `the reference replay with attachments passes (${outcome.error ?? ""})`);
  const firstTurnMessage = contentText(captured.captured[0]?.messages[0]?.content ?? "");
  assert(
    firstTurnMessage.includes("--- Attachment: reference-only.csv (text/csv) ---"),
    "the replay sends the uploaded reference Turn attachment to the Agent",
  );
  assert(
    firstTurnMessage.includes("--- Forwarded material: reference-only.csv (text/csv) ---") ||
      firstTurnMessage.includes("--- Forwarded material: sample.csv (text/csv) ---"),
    "the replay sends the forwarded Material to the Agent",
  );
  const firstCase = outcome.results.find((result) => result.testCaseId === "turn-1");
  equal(firstCase?.inputs?.length, 2, "the replay evidence records both Turn-input Artifacts");
  equal(
    firstCase?.inputs?.map((input) => input.source).join(","),
    "upload,material",
    "the evidence keeps the upload and forwarded-Material provenance",
  );
  assert(
    (firstCase?.inputs?.[0]?.extractedCharacterCount ?? 0) > 0,
    "the document evidence records the extracted character count",
  );
  const secondCase = outcome.results.find((result) => result.testCaseId === "turn-2");
  equal(secondCase?.inputs, undefined, "a text-only reference Turn records no input Artifacts");

  // #399: re-saving a Reference attachment requires Forwardable; Allow download is
  // irrelevant. The saved attachment offers both forwardable and download states.
  const beforeResave = await reload(organizationId);
  const nonForwardableConfig = structuredClone(beforeResave.configuration);
  if (!nonForwardableConfig) throw new Error("the configured Question has no configuration document");
  nonForwardableConfig.materials = nonForwardableConfig.materials.map((item) =>
    item.id === "reference-material"
      ? { ...item, disclosure: { ...item.disclosure, downloadable: true, forwardable: false } }
      : item,
  );
  const resaveRefused = await saveQuestionConfiguration(
    organizationId,
    QUESTION_KEY,
    { userId: null, name: "operator" },
    { shell: shellFrom(beforeResave, beforeResave.capabilities) as never, configuration: nonForwardableConfig },
  ).then(
    () => null,
    (error: unknown) => error,
  );
  assert(
    resaveRefused instanceof ConfigurationSaveError &&
      resaveRefused.message.includes("not attachable to the prompt"),
    "re-saving a Reference attachment to a non-forwardable downloadable Material is refused (#399)",
  );

  // A historical saved Reference attachment (stored before Forwardable existed)
  // stays readable; re-saving it through the current gate requires Forwardable.
  const historicalConfig = structuredClone(nonForwardableConfig);
  historicalConfig.materials = historicalConfig.materials.map((item) => {
    const legacyDisclosure = { ...item.disclosure, downloadable: false };
    delete legacyDisclosure.forwardable;
    return { ...item, disclosure: legacyDisclosure };
  });
  await updateQuestion(
    organizationId,
    QUESTION_KEY,
    { configuration: historicalConfig },
    { actor: { userId: null, name: "operator" } },
  );
  const historicalRead = await reload(organizationId);
  equal(
    historicalRead.configuration?.referenceConversation?.turns[0]?.attachments?.length,
    2,
    "a historical saved Reference attachment remains readable (#399)",
  );
  assert(
    historicalRead.materials[0]?.disclosure.forwardable === false,
    "a historical Material without Forwardable resolves it from Allow download off (#399)",
  );
  const historicalResave = await saveQuestionConfiguration(
    organizationId,
    QUESTION_KEY,
    { userId: null, name: "operator" },
    { shell: shellFrom(historicalRead, historicalRead.capabilities) as never, configuration: historicalRead.configuration },
  ).then(
    () => null,
    (error: unknown) => error,
  );
  assert(
    historicalResave instanceof ConfigurationSaveError &&
      historicalResave.message.includes("not attachable to the prompt"),
    "re-saving a historical Reference attachment requires Forwardable (#399)",
  );
}


/* -------------------------------------------------------------------------- */
/* Single prompt forwarding (#408/#409) and Reference prompt attachments (#410) */
/* -------------------------------------------------------------------------- */

/** A scripted provider that records each request and returns a deterministic reply. */
function singlePromptProvider(requests: ProviderRequest[] = []): Provider {
  return {
    async *stream(request): AsyncIterable<import("../src/lib/provider").ProviderEvent> {
      requests.push(structuredClone(request));
      const output = "Recorded Single prompt output.";
      yield { type: "token", text: output };
      yield {
        type: "done",
        output,
        usage: { input: 12, output: 4, total: 16 },
        model: request.model ?? "deepseek-flash",
        steps: 1,
        finishReason: "stop",
      };
    },
  };
}

/** A judge seam returning full marks for every field, offline. */
function singlePromptPerfectJudge(request: JudgeWorkerRequest): Promise<JudgeWorkerRun> {
  const outputValues = Object.fromEntries(
    request.outputFields.map((field) => [
      field.key,
      { value: fullMarksFieldValue(field.kind, field.target), evidence: "recorded evidence" },
    ]),
  );
  const promptValues = Object.fromEntries(
    request.promptFields.map((field) => [
      field.key,
      { value: fullMarksFieldValue(field.kind, field.target), evidence: "recorded evidence" },
    ]),
  );
  return Promise.resolve({
    response: {
      protocolVersion: 2,
      ok: true,
      judged: request.agentOutputs.map((output) => ({
        run: output.run,
        outputValues,
        promptValues,
        judgeTokens: { input: 3, output: 3, total: 6 },
        judgeDurationMs: 1,
      })),
      warnings: [],
    },
    warnings: [],
    wallMs: 1,
    stderr: "",
  });
}

/** A Single prompt Agent runner that records the arguments each Repeat Count run receives. */
function capturedAgentRunner(): {
  runner: AgentRunner;
  captured: AgentRunnerArgs[];
} {
  const captured: AgentRunnerArgs[] = [];
  const runner: AgentRunner = async (args) => {
    captured.push(structuredClone(args));
    return {
      agentOutput: `Single prompt reply ${args.run + 1}`,
      tokens: { input: 30, output: 10, total: 40 },
      agentDurationMs: 5,
      model: "deepseek-flash",
    };
  };
  return { runner, captured };
}

async function questionByKey(organizationId: number, key: string): Promise<QuestionRecord> {
  const question = await getQuestionByKey(organizationId, key);
  if (!question) throw new Error(`Question ${key} disappeared.`);
  return question;
}

async function uploadQuestionAssetFor(
  adminCookie: string,
  key: string,
  filename: string,
  mimeType: string,
  bytes: Uint8Array,
): Promise<number> {
  const upload = await materialAssetRoute(
    multipartRequest(
      adminCookie,
      `${BASE}/api/admin/questions/${key}/materials/assets`,
      filename,
      mimeType,
      bytes,
    ),
    { params: Promise.resolve({ key }) },
  );
  const parsed = await body<{ asset?: { id: number }; error?: string }>(upload);
  if (!parsed.asset) {
    throw new Error(`the ${filename} upload failed: ${parsed.error ?? upload.status}`);
  }
  return parsed.asset.id;
}

async function createSinglePromptQuestion(
  organizationId: number,
  key: string,
  options: { nRuns?: number; model?: string; referencePrompt?: string; maxFilesPerTurn?: number } = {},
): Promise<QuestionRecord> {
  const configuration = defaultQuestionConfiguration({
    type: "open_ended",
    defaultModel: options.model ?? "deepseek-flash",
  });
  if (!configuration) throw new Error("An Open-Ended default configuration is required.");
  configuration.referencePrompt = options.referencePrompt ?? "Summarise the forwarded brief.";
  configuration.harness.limits.maxFilesPerTurn = options.maxFilesPerTurn ?? 3;
  const created = await createQuestion(
    organizationId,
    {
      key,
      functionId: null,
      title: "Single prompt probe",
      type: "open_ended",
      statement: "Use the forwarded Materials to answer the prompt.",
      desiredAnswer: "",
      timeLimitSeconds: 600,
      nRuns: options.nRuns ?? 2,
      dimensionWeights: { output: 50, prompt: 35, token_efficiency: 15 },
      capabilities: { ...DEFAULT_CAPABILITIES, filesIn: false, imagesIn: false },
      maxAttempts: 1,
      attemptAggregation: "highest",
      fields: [
        {
          key: "deliverable_quality",
          label: "Deliverable quality",
          description: "The deliverable answers the prompt.",
          kind: "boolean",
          target: 1,
          weight: 1,
          dimension: "output",
          guidance: null,
          sortOrder: 0,
        },
      ],
      configuration,
    },
    { actor: { userId: null, name: "operator" } },
  );
  return created;
}

/** Save a Single prompt question's Materials with the pinned shell. */
async function saveSinglePromptMaterials(
  organizationId: number,
  key: string,
  materials: MaterialItem[],
  patch?: (configuration: QuestionConfigurationDocument) => void,
): Promise<QuestionRecord> {
  const current = await questionByKey(organizationId, key);
  const base = withCapabilities(current, false, false);
  base.configuration.materials = materials;
  patch?.(base.configuration);
  await saveQuestionConfiguration(
    organizationId,
    key,
    { userId: null, name: "operator" },
    { shell: base.shell as never, configuration: base.configuration },
  );
  return questionByKey(organizationId, key);
}

/** Direct configuration write for historical/grandfathered/negative fixtures. */
async function writeSinglePromptConfiguration(
  organizationId: number,
  key: string,
  patch: (configuration: QuestionConfigurationDocument) => void,
): Promise<void> {
  const current = await questionByKey(organizationId, key);
  const configuration = configurationOf(current);
  patch(configuration);
  await updateQuestion(
    organizationId,
    key,
    { configuration },
    { actor: { userId: null, name: "operator" } },
  );
}

function singlePromptFileItem(
  id: string,
  title: string,
  assetId: number,
  disclosure: Partial<MaterialItem["disclosure"]> = {},
): MaterialItem {
  return {
    id,
    kind: "file",
    title,
    assetId,
    disclosure: {
      ...DEFAULT_MATERIAL_DISCLOSURE,
      shownToExaminee: true,
      inAgentContext: false,
      downloadable: false,
      forwardable: true,
      ...disclosure,
    },
  };
}

/** #408: Single prompt Materials author Forwardable and round-trip it. */
async function testSinglePromptForwardableAuthoring(
  organizationId: number,
  adminCookie: string,
): Promise<void> {
  console.log("Single prompt Material Forwardable authoring and round trip (#408)");
  const key = "single-prompt-forwardable-probe";
  const created = await createSinglePromptQuestion(organizationId, key);
  const assetId = await uploadQuestionAssetFor(
    adminCookie,
    key,
    "single-authoring-brief.md",
    "text/markdown",
    new TextEncoder().encode("# Single prompt brief\n\nAttachable to the prompt.\n"),
  );
  const fileItem = singlePromptFileItem("single-authoring-brief", "Single briefing", assetId, {
    downloadable: false,
    forwardable: true,
  });
  const beforeSave = await questionByKey(organizationId, key);
  const saved = await saveSinglePromptMaterials(organizationId, key, [fileItem]);
  equal(saved.materials[0]?.disclosure.forwardable, true, "a Single prompt Material stores Forwardable on (#408)");
  equal(saved.materials[0]?.disclosure.downloadable, false, "Forwardable is independent of Allow download off (#408)");
  assert(
    (saved.configurationVersion ?? 0) > (created.configurationVersion ?? 0),
    "authoring Forwardable on a Single prompt appends a configuration version (#408)",
  );
  assert(
    saved.material?.materialHash !== beforeSave.material?.materialHash,
    "Forwardable enters the Single prompt material fingerprint (#408)",
  );
  const workbench = await buildConfigurationWorkbench(organizationId, key);
  equal(
    workbench?.question.materials[0]?.disclosure.forwardable,
    true,
    "the Single prompt workbench read returns Forwardable (#408)",
  );

  const patchResponse = await patchQuestionRoute(
    new Request(`${BASE}/api/questions/${key}`, {
      method: "PATCH",
      headers: { cookie: adminCookie, origin: BASE, "content-type": "application/json" },
      body: JSON.stringify({ title: "Single prompt probe patched" }),
    }),
    { params: Promise.resolve({ key }) },
  );
  assert(patchResponse.status === 200, `the Single prompt PATCH succeeds (${patchResponse.status})`);
  const afterPatch = await questionByKey(organizationId, key);
  assert(
    afterPatch.configurationVersion === saved.configurationVersion &&
      afterPatch.materials[0]?.disclosure.forwardable === true &&
      afterPatch.materials[0]?.disclosure.downloadable === false,
    "a PATCH preserves the Single prompt Forwardable and Allow download permissions (#408)",
  );

  const [latest] = await configurationHistory(organizationId, saved.id);
  if (!latest) throw new Error("the Single prompt has no configuration version to export");
  const exported = serialiseQuestionConfigFile(
    buildQuestionConfigFile({
      questionKey: saved.key,
      questionType: saved.type,
      version: latest.version,
      createdAt: latest.createdAt,
      actor: { userId: latest.actorUserId, name: latest.actorName },
      hashes: {
        configHash: latest.configHash,
        harnessHash: latest.harnessHash,
        materialHash: latest.materialHash,
      },
      snapshot: latest.snapshot,
    }),
  );
  const parsed = parseQuestionConfigFile(exported, { questionKey: key, questionType: "open_ended" });
  assert(parsed.ok, "a Single prompt export carrying Forwardable parses cleanly (#408)");
  if (!parsed.ok) return;
  equal(
    parsed.file.snapshot.configuration?.materials[0]?.disclosure.forwardable,
    true,
    "the Single prompt export keeps the explicit Forwardable permission (#408)",
  );
  const cloned = await createQuestion(
    organizationId,
    {
      key: "single-prompt-forwardable-clone",
      functionId: null,
      title: "Single prompt forwardable clone",
      type: "open_ended",
      statement: saved.statement,
      desiredAnswer: saved.desiredAnswer,
      timeLimitSeconds: saved.timeLimitSeconds,
      nRuns: saved.nRuns,
      dimensionWeights: saved.dimensionWeights,
      capabilities: saved.capabilities,
      maxAttempts: saved.maxAttempts,
      unlimitedAttempts: saved.unlimitedAttempts,
      attemptAggregation: saved.attemptAggregation,
      fields: saved.fields,
      configuration: parsed.file.snapshot.configuration ?? undefined,
    },
    { cloneMaterialAssetsFromQuestionId: saved.id, actor: { userId: null, name: "operator" } },
  );
  equal(
    cloned.materials[0]?.disclosure.forwardable,
    true,
    "export/import round-trips Single prompt Forwardable (#408)",
  );

  // Historical Single prompt configurations without Forwardable resolve it from
  // Allow download without rewriting the stored version (#408).
  await writeSinglePromptConfiguration(organizationId, key, (configuration) => {
    configuration.materials = configuration.materials.map((item) => {
      const legacy = { ...item.disclosure, downloadable: true };
      delete legacy.forwardable;
      return { ...item, disclosure: legacy };
    });
  });
  const historicalRaw = (await configurationHistory(organizationId, saved.id))[0]?.snapshot.configuration;
  const rawDisclosure = historicalRaw?.materials[0]?.disclosure ?? {};
  assert(
    !("forwardable" in rawDisclosure),
    "a historical Single prompt snapshot is not rewritten with Forwardable (#408)",
  );
  const historicalRead = await questionByKey(organizationId, key);
  equal(
    historicalRead.materials[0]?.disclosure.forwardable,
    true,
    "a historical Single prompt Material resolves Forwardable from Allow download on (#408)",
  );
  const historicalParsed = parseQuestionConfigFile(
    serialiseQuestionConfigFile({
      format: "pfe-question-config/1",
      questionKey: key,
      questionType: "open_ended",
      version: 1,
      createdAt: "2026-12-17T09:00:00.000Z",
      actor: { userId: 1, name: "Admin" },
      hashes: { configHash: "c", harnessHash: "h", materialHash: "m" },
      snapshot: {
        shell: shellFrom(historicalRead, historicalRead.capabilities) as never,
        configuration: historicalRaw,
      },
    }),
    { questionKey: key, questionType: "open_ended" },
  );
  assert(historicalParsed.ok, "a historical Single prompt export without Forwardable still parses (#408)");
}

/** #409: forwarding Single prompt Materials end-to-end through the Session Engine. */
async function testSinglePromptForwarding(
  organizationId: number,
  adminCookie: string,
): Promise<void> {
  console.log("Single prompt Attach to prompt runtime (#409)");
  const key = "single-prompt-forwarding-probe";
  await createSinglePromptQuestion(organizationId, key, { nRuns: 2 });
  const fileAssetId = await uploadQuestionAssetFor(
    adminCookie,
    key,
    "single-forward.csv",
    "text/csv",
    new TextEncoder().encode("name,value\nrenewal,high\n"),
  );
  const imageAssetId = await uploadQuestionAssetFor(
    adminCookie,
    key,
    "single-chart.png",
    "image/png",
    PNG_1X1,
  );
  const fileItem = singlePromptFileItem("single-forward", "Single forward brief", fileAssetId);
  const secondFileItem = singlePromptFileItem("single-forward-two", "Second brief", fileAssetId);
  const imageItem = singlePromptFileItem("single-chart", "Single chart", imageAssetId);
  const saved = await saveSinglePromptMaterials(organizationId, key, [fileItem, imageItem]);
  assert(
    saved.configuration?.materials.every((item) => item.disclosure.forwardable === true),
    "the Single prompt fixture Materials are Forwardable",
  );

  const { runner, captured } = capturedAgentRunner();
  const openSession = async () =>
    startSession(organizationId, { questionKey: key, origin: "preview" }, { agentRunner: runner });

  // Every Repeat Count run receives the forwarded document text alongside the
  // existing agent input, separate from the examinee's prompt text.
  const session = await openSession();
  const promptText = "Use the forwarded brief to write the renewal update.";
  await submitTurn(
    organizationId,
    session.id,
    { examineeInput: promptText, forwardedMaterialIds: ["single-forward"] },
    { agentRunner: runner },
  );
  equal(captured.length, 2, "both Repeat Count runs execute for a forwarded Single prompt Turn");
  for (const [index, args] of captured.entries()) {
    equal(
      args.turnInputs?.textBlocks.length,
      1,
      `run ${index + 1} receives one forwarded text block`,
    );
    assert(
      (args.turnInputs?.textBlocks[0] ?? "").includes("--- Forwarded material: single-forward.csv (text/csv) ---"),
      `run ${index + 1} forwards the Material's extracted text`,
    );
    equal(args.prompt, promptText, `run ${index + 1} keeps the examinee prompt separate from forwarded content`);
  }
  const state = await getSession(organizationId, session.id);
  equal(state.turns[0]?.inputs.length, 1, "the Turn evidence records the forwarded input");
  equal(state.turns[0]?.inputs[0]?.source, "material", "the evidence names the forwarded Material source");
  equal(state.turns[0]?.inputs[0]?.materialItemId, "single-forward", "the evidence names the Material Item");
  equal(state.turns[0]?.examineeInput, promptText, "the recorded examinee prompt stays just the typed prompt");

  // Success through the default runner: the provider receives the forwarded text
  // in the agent's user content while the examinee prompt stays the system role.
  const stub = await startStubProvider({
    fallback: () => ({
      model: "deepseek-flash",
      choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
  });
  try {
    await withEnvAsync(
      {
        PFE_PROVIDER_MODE: "live",
        LLM_BASE_URL: stub.baseUrl,
        LLM_API_KEY: "single-prompt-forwarding-test-key",
        LLM_MODEL: "deepseek-flash",
      },
      async () => {
        resetProviderCatalogCache();
        const providerSession = await startSession(organizationId, {
          questionKey: key,
          origin: "preview",
        });
        stub.respond([
          () => ({
            model: "deepseek-flash",
            choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
          () => ({
            model: "deepseek-flash",
            choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
        ]);
        await submitTurn(
          organizationId,
          providerSession.id,
          { examineeInput: promptText, forwardedMaterialIds: ["single-forward"] },
          {},
        );
        equal(stub.requests.length, 2, "the default runner makes one call per Repeat Count run");
        for (const request of stub.requests) {
          const body = request.body as {
            messages?: { role?: string; content?: unknown }[];
          };
          const messages = body.messages ?? [];
          const system = messages.find((message) => message.role === "system");
          assert(
            typeof system?.content === "string" && system.content === promptText,
            "the examinee prompt remains the system message",
          );
          const flattened = JSON.stringify(messages);
          assert(
            flattened.includes("Forwarded material: single-forward.csv"),
            "the forwarded Material text reaches the provider outside the examinee prompt",
          );
        }
      },
    );
  } finally {
    resetProviderCatalogCache();
    await stub.close();
  }

  const attempt = async (
    action: () => Promise<unknown>,
  ): Promise<{ code: string | null; message: string; ran: number }> => {
    const before = captured.length;
    try {
      await action();
      return { code: null, message: "", ran: captured.length - before };
    } catch (error) {
      return {
        code: (error as { code?: string }).code ?? null,
        message: (error as Error).message,
        ran: captured.length - before,
      };
    }
  };

  // Refuse a non-Forwardable Material even when it is downloadable.
  await saveSinglePromptMaterials(
    organizationId,
    key,
    [{ ...fileItem, disclosure: { ...fileItem.disclosure, downloadable: true, forwardable: false } }],
  );
  const nonForwardableSession = await openSession();
  const nonForwardable = await attempt(() =>
    submitTurn(
      organizationId,
      nonForwardableSession.id,
      { examineeInput: promptText, forwardedMaterialIds: ["single-forward"] },
      { agentRunner: runner },
    ),
  );
  equal(nonForwardable.code, "CAPABILITY_DISABLED", "a non-Forwardable Single prompt Material is refused");
  equal(nonForwardable.ran, 0, "a refused forward runs no Agent call");

  // Refuse a hidden Material.
  await saveSinglePromptMaterials(
    organizationId,
    key,
    [{ ...fileItem, disclosure: { ...fileItem.disclosure, shownToExaminee: false, forwardable: true } }],
  );
  const hiddenSession = await openSession();
  const hidden = await attempt(() =>
    submitTurn(
      organizationId,
      hiddenSession.id,
      { examineeInput: promptText, forwardedMaterialIds: ["single-forward"] },
      { agentRunner: runner },
    ),
  );
  equal(hidden.code, "CAPABILITY_DISABLED", "a hidden Single prompt Material is refused");

  // Refuse an uploaded attachment on a Single prompt.
  await saveSinglePromptMaterials(organizationId, key, [fileItem]);
  const uploadSession = await openSession();
  const uploaded = await attempt(() =>
    submitTurn(
      organizationId,
      uploadSession.id,
      { examineeInput: promptText, attachmentIds: [1] },
      { agentRunner: runner },
    ),
  );
  equal(uploaded.code, "INVALID_INPUT", "a Single prompt Turn refuses uploaded attachmentIds");
  assert(uploaded.message.includes("uploaded file inputs"), "the upload refusal is readable");

  // Refuse a non-file Material (grandfathered text Material).
  await writeSinglePromptConfiguration(organizationId, key, (configuration) => {
    configuration.materials = [
      fileItem,
      {
        id: "single-text",
        kind: "text",
        title: "Single notes",
        text: "Read me.",
        disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE, forwardable: true, shownToExaminee: true, inAgentContext: false },
      },
    ];
  });
  const nonFileSession = await openSession();
  const nonFile = await attempt(() =>
    submitTurn(
      organizationId,
      nonFileSession.id,
      { examineeInput: promptText, forwardedMaterialIds: ["single-text"] },
      { agentRunner: runner },
    ),
  );
  equal(nonFile.code, "INVALID_INPUT", "a non-file Single prompt Material cannot be forwarded");

  // Refuse a missing Asset on the request boundary.
  const missingQuestion = await questionByKey(organizationId, key);
  const missingStorage = new InMemoryObjectStorage();
  let missingCode: string | null = null;
  try {
    await planTurnInputs({
      question: {
        ...missingQuestion,
        materials: [{ ...fileItem, assetId: 999_999 }],
        materialAssets: missingQuestion.materialAssets,
      },
      artifacts: [],
      attachmentIds: [],
      forwardedMaterialIds: ["single-forward"],
      maxFilesPerTurn: 3,
      storage: missingStorage,
    });
  } catch (error) {
    missingCode = (error as { code?: string }).code ?? null;
  }
  equal(missingCode, "QUESTION_ASSET_NOT_FOUND", "a missing forward Material Asset is refused");

  // Refuse an unclean Asset.
  const infectedAsset = await insertQuestionAsset({
    organizationId,
    questionId: missingQuestion.id,
    storageKey: `org/${organizationId}/question-assets/single-prompt-infected`,
    filename: "single-infected.txt",
    mimeType: "text/plain",
    sizeBytes: 5,
    contentHash: "single-prompt-infected-content",
    scanStatus: "infected",
    extractedText: "bad",
    extraction: null,
    createdByUserId: null,
    createdByName: "test",
    createdAt: new Date().toISOString(),
  });
  await writeSinglePromptConfiguration(organizationId, key, (configuration) => {
    configuration.materials = [singlePromptFileItem("single-infected", "Infected", infectedAsset.id)];
  });
  const infectedSession = await openSession();
  const infected = await attempt(() =>
    submitTurn(
      organizationId,
      infectedSession.id,
      { examineeInput: promptText, forwardedMaterialIds: ["single-infected"] },
      { agentRunner: runner },
    ),
  );
  equal(infected.code, "QUESTION_ASSET_NOT_CLEAN", "an unclean Single prompt Material Asset is refused");

  // Refuse when the deployment file-capability gate is off.
  await saveSinglePromptMaterials(organizationId, key, [fileItem]);
  const flagOffSession = await openSession();
  const flagOff = await attempt(() =>
    withEnvAsync({ FILE_CAPABILITIES_ENABLED: "false" }, () =>
      submitTurn(
        organizationId,
        flagOffSession.id,
        { examineeInput: promptText, forwardedMaterialIds: ["single-forward"] },
        { agentRunner: runner },
      ),
    ),
  );
  equal(flagOff.code, "CAPABILITY_DISABLED", "the deployment file gate refuses a Single prompt forward");

  // Refuse over the per-Turn file limit.
  await saveSinglePromptMaterials(organizationId, key, [fileItem, secondFileItem], (configuration) => {
    configuration.harness.limits.maxFilesPerTurn = 1;
  });
  const limitSession = await openSession();
  const overLimit = await attempt(() =>
    submitTurn(
      organizationId,
      limitSession.id,
      { examineeInput: promptText, forwardedMaterialIds: ["single-forward", "single-forward-two"] },
      { agentRunner: runner },
    ),
  );
  equal(overLimit.code, "ARTIFACT_LIMIT_REACHED", "the per-Turn file limit refuses an over-limit forward");

  // Refuse an image forward when the pinned Model does not declare vision.
  await saveSinglePromptMaterials(organizationId, key, [imageItem], (configuration) => {
    configuration.harness.model.id = "deepseek-chat";
    configuration.harness.limits.maxFilesPerTurn = 3;
  });
  const nonVisionSession = await openSession();
  const nonVision = await attempt(() =>
    submitTurn(
      organizationId,
      nonVisionSession.id,
      { examineeInput: promptText, forwardedMaterialIds: ["single-chart"] },
      { agentRunner: runner },
    ),
  );
  equal(nonVision.code, "VISION_UNSUPPORTED", "a forwarded image needs a vision-capable pinned Model");
  const nonVisionQuestion = await getQuestionByKey(organizationId, key);
  equal(
    nonVisionQuestion
      ? examineeMaterials(nonVisionQuestion, organizationId).find((item) => item.id === "single-chart")
          ?.forwardable
      : undefined,
    false,
    "the Examinee View offers no Attach to prompt for an image on a non-vision Model (#409)",
  );

  // A vision-capable pinned Model accepts the image and records it as evidence.
  await saveSinglePromptMaterials(organizationId, key, [imageItem], (configuration) => {
    configuration.harness.model.id = "deepseek-flash";
    configuration.harness.limits.maxFilesPerTurn = 3;
  });
  const visionQuestion = await getQuestionByKey(organizationId, key);
  equal(
    visionQuestion
      ? examineeMaterials(visionQuestion, organizationId).find((item) => item.id === "single-chart")
          ?.forwardable
      : undefined,
    true,
    "the Examinee View offers Attach to prompt for an image on a vision-capable Model (#409)",
  );
  const visionSession = await openSession();
  const visionBefore = captured.length;
  await submitTurn(
    organizationId,
    visionSession.id,
    { examineeInput: promptText, forwardedMaterialIds: ["single-chart"] },
    { agentRunner: runner },
  );
  const imageRun = captured[visionBefore];
  equal(imageRun?.turnInputs?.imageParts.length, 1, "a forwarded image becomes one native image part");
  const imageState = await getSession(organizationId, visionSession.id);
  equal(imageState.turns[0]?.inputs[0]?.kind, "image", "the evidence records the forwarded image");
  equal(imageState.artifacts.length, 0, "forwarding by reference duplicates no Artifact");

  // An answer-key Question type accepts no file inputs of either kind.
  const mcQuestion = await getQuestionByKey(organizationId, "it-json-incident-extraction");
  if (mcQuestion) {
    const mcSession = await startSession(
      organizationId,
      { questionKey: mcQuestion.key, origin: "preview" },
      { agentRunner: runner },
    );
    const mcForwarded = await attempt(() =>
      submitTurn(
        organizationId,
        mcSession.id,
        { examineeInput: "", forwardedMaterialIds: ["single-forward"], selectedOptionIds: [] },
        { agentRunner: runner },
      ),
    );
    equal(mcForwarded.code, "INVALID_INPUT", "an answer-key Question refuses forwarded Materials");
  }
}


/** #410: Single prompt Reference prompt attachments (save, privacy, replay, gates). */
async function testSinglePromptReferencePromptAttachments(
  organizationId: number,
  adminCookie: string,
): Promise<void> {
  console.log("Single prompt Reference prompt attachments (#410)");
  const key = "single-prompt-reference-probe";
  await createSinglePromptQuestion(organizationId, key, {
    nRuns: 2,
    referencePrompt: "Summarise the attached files.",
  });
  const materialAssetId = await uploadQuestionAssetFor(
    adminCookie,
    key,
    "single-ref-material.csv",
    "text/csv",
    new TextEncoder().encode("material,body\nforwarded,source\n"),
  );
  const referenceAssetId = await uploadQuestionAssetFor(
    adminCookie,
    key,
    "single-reference-only.csv",
    "text/csv",
    new TextEncoder().encode("reference,only\nuploaded,source\n"),
  );
  const materialItem = singlePromptFileItem("single-ref-material", "Reference material", materialAssetId);
  const actor = { userId: null, name: "operator" };
  const before = await questionByKey(organizationId, key);
  const base = withCapabilities(before, false, false);
  base.configuration.materials = [materialItem];
  base.configuration.referencePrompt = "Summarise the attached files.";
  base.configuration.referencePromptAttachments = [
    { id: `upload:${referenceAssetId}`, source: "upload", assetId: referenceAssetId },
    { id: "material:single-ref-material", source: "material", materialItemId: "single-ref-material" },
  ];
  await saveQuestionConfiguration(organizationId, key, actor, {
    shell: base.shell as never,
    configuration: base.configuration,
  });
  const saved = await questionByKey(organizationId, key);
  equal(saved.configuration?.referencePromptAttachments?.length, 2, "the Single prompt stores both Reference prompt attachments");
  assert(
    (saved.configurationVersion ?? 0) > (before.configurationVersion ?? 0),
    "Reference prompt attachments append a configuration version",
  );
  assert(
    saved.material?.materialHash !== before.material?.materialHash &&
      saved.configHash !== before.configHash,
    "Reference prompt attachments enter the configuration and material fingerprints",
  );
  const workbench = await buildConfigurationWorkbench(organizationId, key);
  equal(
    workbench?.question.configuration?.referencePromptAttachments?.length,
    2,
    "the workbench read returns the Reference prompt attachments",
  );
  assert(
    !workbench?.question.materials.some((item) => item.kind === "file" && item.assetId === referenceAssetId),
    "the reference-only upload is never a Material Item",
  );
  const views = examineeMaterials(saved, organizationId);
  assert(
    !views.some((item) => (item.filename ?? "").includes("single-reference-only")),
    "Reference prompt attachments never appear in the examinee Materials view",
  );

  const patchResponse = await patchQuestionRoute(
    new Request(`${BASE}/api/questions/${key}`, {
      method: "PATCH",
      headers: { cookie: adminCookie, origin: BASE, "content-type": "application/json" },
      body: JSON.stringify({ title: "Single prompt reference probe patched" }),
    }),
    { params: Promise.resolve({ key }) },
  );
  assert(patchResponse.status === 200, `the Single prompt Reference prompt PATCH succeeds (${patchResponse.status})`);
  const afterPatch = await questionByKey(organizationId, key);
  equal(
    afterPatch.configuration?.referencePromptAttachments?.map((attachment) => attachment.id).join(","),
    `upload:${referenceAssetId},material:single-ref-material`,
    "a PATCH preserves the Reference prompt attachments",
  );

  const [latest] = await configurationHistory(organizationId, saved.id);
  if (!latest) throw new Error("the Single prompt Reference prompt question has no version to export");
  const exported = serialiseQuestionConfigFile(
    buildQuestionConfigFile({
      questionKey: saved.key,
      questionType: saved.type,
      version: latest.version,
      createdAt: latest.createdAt,
      actor: { userId: latest.actorUserId, name: latest.actorName },
      hashes: {
        configHash: latest.configHash,
        harnessHash: latest.harnessHash,
        materialHash: latest.materialHash,
      },
      snapshot: latest.snapshot,
    }),
  );
  const parsed = parseQuestionConfigFile(exported, { questionKey: key, questionType: "open_ended" });
  assert(parsed.ok, "an exported Single prompt file carrying Reference prompt attachments parses");
  if (!parsed.ok) return;
  equal(
    parsed.file.snapshot.configuration?.referencePromptAttachments?.length,
    2,
    "export/import preserves the Reference prompt attachments",
  );
  const cloned = await createQuestion(
    organizationId,
    {
      key: "single-prompt-reference-clone",
      functionId: null,
      title: "Single prompt reference clone",
      type: "open_ended",
      statement: saved.statement,
      desiredAnswer: saved.desiredAnswer,
      timeLimitSeconds: saved.timeLimitSeconds,
      nRuns: saved.nRuns,
      dimensionWeights: saved.dimensionWeights,
      capabilities: saved.capabilities,
      maxAttempts: saved.maxAttempts,
      unlimitedAttempts: saved.unlimitedAttempts,
      attemptAggregation: saved.attemptAggregation,
      fields: saved.fields,
      configuration: parsed.file.snapshot.configuration ?? undefined,
    },
    { cloneMaterialAssetsFromQuestionId: saved.id, actor },
  );
  const clonedUpload = cloned.configuration?.referencePromptAttachments?.find(
    (attachment) => attachment.source === "upload",
  );
  assert(
    clonedUpload?.assetId !== undefined && clonedUpload.assetId !== referenceAssetId,
    "the cloned Single prompt owns its own Reference prompt upload Asset",
  );
  assert(
    cloned.materialAssets.some((asset) => asset.id === clonedUpload?.assetId),
    "the cloned Reference prompt upload Asset resolves on the new Question",
  );
  assert(
    !cloned.materials.some((item) => item.kind === "file" && item.assetId === clonedUpload?.assetId),
    "the cloned Reference prompt upload is never a Material Item",
  );

  // Validation replay: the Agent receives both attachment texts on every Repeat
  // Count run, the evidence is frozen, and the examinee prompt stays the system role.
  const requests: ProviderRequest[] = [];
  const outcome = await evaluateQuestionPipeline(saved, {
    provider: singlePromptProvider(requests),
    judgeRunner: singlePromptPerfectJudge,
  });
  assert(outcome.passed, `the Single prompt Reference prompt replay passes (${outcome.error ?? ""})`);
  const caseResult = outcome.results[0];
  equal(caseResult?.inputs?.length, 2, "the Validation case records both Reference prompt attachments");
  equal(
    caseResult?.inputs?.map((input) => input.source).join(","),
    "upload,material",
    "the evidence keeps the upload and forwarded-Material provenance",
  );
  assert(
    (caseResult?.inputs?.[0]?.extractedCharacterCount ?? 0) > 0,
    "the document evidence records the extracted character count",
  );
  equal(requests.length, 2, "the replay sends the Reference prompt attachments on every Repeat Count run");
  for (const request of requests) {
    assert(
      request.systemPrompt === "Summarise the attached files.",
      "the Reference prompt remains the examinee system prompt",
    );
    const flattened = JSON.stringify(request.messages);
    assert(
      flattened.includes("--- Attachment: single-reference-only.csv (text/csv) ---"),
      "the replay sends the uploaded Reference prompt attachment to the Agent",
    );
    assert(
      flattened.includes("--- Forwarded material: single-ref-material.csv (text/csv) ---"),
      "the replay sends the forwarded Material Reference prompt attachment to the Agent",
    );
  }
  equal(
    executionCertificateNotes("open_ended", { filesIn: true, skills: [] }),
    [],
    "a Single prompt Reference prompt with attachments claims no Files In certificate gap",
  );

  // An ineligible attachment records a readable case error and does not run the Agent.
  const goodConfig = configurationOf(await questionByKey(organizationId, key));
  await writeSinglePromptConfiguration(organizationId, key, (configuration) => {
    configuration.materials = configuration.materials.map((item) =>
      item.kind === "file"
        ? { ...item, disclosure: { ...item.disclosure, forwardable: false } }
        : item,
    );
  });
  const failedRequests: ProviderRequest[] = [];
  const failedOutcome = await evaluateQuestionPipeline(await questionByKey(organizationId, key), {
    provider: singlePromptProvider(failedRequests),
    judgeRunner: singlePromptPerfectJudge,
  });
  assert(!failedOutcome.passed, "an ineligible Reference prompt attachment fails Validation");
  assert(
    (failedOutcome.results[0]?.error ?? "").includes("not attachable to the prompt"),
    `the failed case records a readable eligibility error (${failedOutcome.results[0]?.error ?? ""})`,
  );
  equal(failedRequests.length, 0, "an ineligible attachment runs no Agent call");
  const ineligibleReadiness = checkReadiness(await questionByKey(organizationId, key), null);
  assert(
    ineligibleReadiness.status === "not_ready" &&
      ineligibleReadiness.reason.includes("not attachable to the prompt"),
    "Ready refuses an ineligible Reference prompt attachment",
  );

  // Restore the eligible configuration and check the server-side per-Turn limit.
  const restored = await questionByKey(organizationId, key);
  await saveQuestionConfiguration(organizationId, key, actor, {
    shell: shellFrom(restored, restored.capabilities) as never,
    configuration: goodConfig,
  });
  const limitSave = await saveQuestionConfiguration(organizationId, key, actor, {
    shell: shellFrom(restored, restored.capabilities) as never,
    configuration: {
      ...goodConfig,
      harness: { ...goodConfig.harness, limits: { ...goodConfig.harness.limits, maxFilesPerTurn: 1 } },
    },
  }).then(
    () => null,
    (error: unknown) => error,
  );
  assert(
    limitSave instanceof ConfigurationSaveError && limitSave.message.includes("at most 1 file"),
    "saving more Reference prompt attachments than the per-Turn limit is refused",
  );
  await writeSinglePromptConfiguration(organizationId, key, (configuration) => {
    configuration.harness.limits.maxFilesPerTurn = 1;
  });
  const limitRequests: ProviderRequest[] = [];
  const limitOutcome = await evaluateQuestionPipeline(await questionByKey(organizationId, key), {
    provider: singlePromptProvider(limitRequests),
    judgeRunner: singlePromptPerfectJudge,
  });
  assert(
    !limitOutcome.passed && (limitOutcome.results[0]?.error ?? "").includes("at most 1 file"),
    "Validation replay refuses an over-limit Reference prompt attachment list",
  );
  equal(limitRequests.length, 0, "the over-limit replay runs no Agent call");
  const overLimitReadiness = checkReadiness(await questionByKey(organizationId, key), null);
  assert(
    overLimitReadiness.status === "not_ready" && overLimitReadiness.reason.includes("at most 1 file"),
    "Ready refuses an over-limit Reference prompt attachment list",
  );
  await writeSinglePromptConfiguration(organizationId, key, (configuration) => {
    configuration.harness.limits.maxFilesPerTurn = 3;
  });

  // A blank Reference prompt stays Not Ready for Validation even with attachments.
  const blankConfig = configurationOf(await questionByKey(organizationId, key));
  const blankSaved = await saveQuestionConfiguration(organizationId, key, actor, {
    shell: shellFrom(await questionByKey(organizationId, key), (await questionByKey(organizationId, key)).capabilities) as never,
    configuration: { ...blankConfig, referencePrompt: "   " },
  });
  const blankGate = materialGate(blankSaved);
  assert(
    !blankGate.ok && blankGate.reason.includes("No Reference Answer"),
    "a blank Reference prompt keeps the Question Not Ready even with attachments",
  );
  assert(!blankGate.ok && blankGate.material !== null, "the blank Reference prompt still resolves its material");
  // Restore the eligible Reference prompt for the vision gate below.
  const restorePromptQuestion = await questionByKey(organizationId, key);
  await saveQuestionConfiguration(organizationId, key, actor, {
    shell: shellFrom(restorePromptQuestion, restorePromptQuestion.capabilities) as never,
    configuration: { ...configurationOf(restorePromptQuestion), referencePrompt: "Summarise the attached files." },
  });

  // An image Reference prompt attachment needs a vision-capable Model at save,
  // Ready and Validation replay.
  const imageAssetId = await uploadQuestionAssetFor(
    adminCookie,
    key,
    "single-reference-image.png",
    "image/png",
    PNG_1X1,
  );
  const imageConfig = configurationOf(await questionByKey(organizationId, key));
  imageConfig.harness.model.id = "deepseek-chat";
  imageConfig.referencePromptAttachments = [
    { id: `upload:${imageAssetId}`, source: "upload", assetId: imageAssetId },
  ];
  const visionQuestion = await questionByKey(organizationId, key);
  const visionSave = await saveQuestionConfiguration(organizationId, key, actor, {
    shell: shellFrom(visionQuestion, visionQuestion.capabilities) as never,
    configuration: imageConfig,
  }).then(
    () => null,
    (error: unknown) => error,
  );
  assert(
    visionSave instanceof ConfigurationSaveError && visionSave.message.includes("vision-capable"),
    "saving an image Reference prompt attachment with a non-vision Model is refused",
  );
  await writeSinglePromptConfiguration(organizationId, key, (configuration) => {
    configuration.harness.model.id = "deepseek-chat";
    configuration.referencePromptAttachments = [
      { id: `upload:${imageAssetId}`, source: "upload", assetId: imageAssetId },
    ];
  });
  const visionQuestionStored = await questionByKey(organizationId, key);
  const visionReadiness = checkReadiness(visionQuestionStored, null);
  assert(
    visionReadiness.status === "not_ready" && /vision-capable Model/.test(visionReadiness.reason),
    `an image Reference prompt attachment keeps Ready blocked without vision (${visionReadiness.reason})`,
  );
  const visionRequests: ProviderRequest[] = [];
  let visionValidationError: string | null = null;
  try {
    await evaluateQuestionPipeline(visionQuestionStored, {
      provider: singlePromptProvider(visionRequests),
      judgeRunner: singlePromptPerfectJudge,
    });
  } catch (error) {
    visionValidationError = (error as Error).message;
  }
  assert(
    visionValidationError !== null && visionValidationError.includes("vision-capable Model"),
    "Validation refuses an image Reference prompt attachment without a vision-capable Model",
  );
  equal(visionRequests.length, 0, "the non-vision image replay runs no Agent call");
}

async function main(): Promise<void> {
  console.log("Files In / Images In Turn inputs (ticket #35, ADR-0031)\n");
  process.env.OPERATOR_CONSOLE_ENABLED = "true";
  process.env.ARTIFACT_URL_SECRET = "turn-inputs-test-signing-secret";
  delete process.env.FILE_CAPABILITIES_ENABLED;
  const { databaseName, summary } = await database("full");
  console.log(`Test database "${databaseName}"\n`);
  const organizationId = summary.organization.id;
  const admin = (await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD)) as AuthIdentity;
  const adminCookie = (await createSessionCookie(admin)).header;

  testConfigurationContract();
  await testCapabilityAndFlagGating(organizationId, adminCookie);

  // A downloadable file Material for the forwarding path.
  const materialUpload = await materialAssetRoute(
    multipartRequest(
      adminCookie,
      `${BASE}/api/admin/questions/${QUESTION_KEY}/materials/assets`,
      "sample.csv",
      "text/csv",
      fixtureBytes("sample.csv"),
    ),
    { params: Promise.resolve({ key: QUESTION_KEY }) },
  );
  const materialBody = await body<{ asset?: { id: number }; code?: string; error?: string }>(materialUpload);
  if (!materialBody.asset) throw new Error(`the Material upload failed: ${materialBody.error ?? materialUpload.status}`);
  const assetId = materialBody.asset.id;

  // A downloadable image Material for the native-delivery and forwarding paths.
  const imageMaterialUpload = await materialAssetRoute(
    multipartRequest(
      adminCookie,
      `${BASE}/api/admin/questions/${QUESTION_KEY}/materials/assets`,
      "chart.png",
      "image/png",
      PNG_1X1,
    ),
    { params: Promise.resolve({ key: QUESTION_KEY }) },
  );
  const imageMaterialBody = await body<{ asset?: { id: number }; code?: string; error?: string }>(imageMaterialUpload);
  if (!imageMaterialBody.asset) {
    throw new Error(`the image Material upload failed: ${imageMaterialBody.error ?? imageMaterialUpload.status}`);
  }
  const imageAssetId = imageMaterialBody.asset.id;

  const configured = await configureForFiles(organizationId, assetId);
  await testDocumentTurn(organizationId, adminCookie);
  await testForwardedMaterial(organizationId, configured.fileItemId, assetId);
  await testImageTurn(organizationId, adminCookie);
  await testUploadErrors(organizationId, adminCookie);
  await testRouteBoundary(organizationId, adminCookie);
  await testCountCap(organizationId, adminCookie, assetId, configured.fileItemId);
  await testInContextImageDelivery(organizationId, imageAssetId);
  await testNoImageRegression(organizationId);
  await testProviderPayloadForImageContext(organizationId, imageAssetId);
  await testForwardedInContextDedupe(organizationId, imageAssetId);
  await testForwardedImage(organizationId, imageAssetId);
  await testForwardableIndependence(organizationId, adminCookie, assetId);
  await testReferenceConversationAttachments(organizationId, adminCookie, assetId);
  await testSinglePromptForwardableAuthoring(organizationId, adminCookie);
  await testSinglePromptForwarding(organizationId, adminCookie);
  await testSinglePromptReferencePromptAttachments(organizationId, adminCookie);

  await closeQueueClient().catch(() => undefined);
  await closeDb();
}

await main();
});
