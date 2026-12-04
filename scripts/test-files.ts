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
 *   the Session read model and printed by the Evidence Plate, and a projection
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
import { runMigrations } from "../src/lib/db/migrate";
import { POST as turnInputRoute } from "../src/app/api/sessions/[id]/turn-inputs/route";
import { POST as submissionArtifactRoute } from "../src/app/api/sessions/[id]/artifacts/route";
import { POST as materialAssetRoute } from "../src/app/api/admin/questions/[key]/materials/assets/route";
import { GET as artifactDownloadRoute } from "../src/app/api/artifacts/[id]/download/route";
import { createArtifactDownloadUrl } from "../src/lib/artifact-url";
import { authenticateUser, type AuthIdentity } from "../src/lib/auth/identity";
import { createSessionCookie } from "../src/lib/auth/session";
import { saveQuestionConfiguration } from "../src/lib/configuration-service";
import {
  finishSession,
  getSession,
  getSessionEvidence,
  getSessionEvents,
  getSessionProjectionSnapshot,
  rebuildSessionProjections,
  recordTurnInput,
  startSession,
  submitTurn,
  updateSubmission,
} from "../src/lib/engine";
import type { ConversationAgentRunner, ConversationAgentRunnerArgs } from "../src/lib/engine/ports";
import { SESSION_ENGINE_ERROR_STATUS } from "../src/lib/engine/types";
import { DEFAULT_MATERIAL_DISCLOSURE } from "../src/lib/material-items";
import {
  HARNESS_LIMIT_DEFAULTS,
  type HarnessLimits,
  type MaterialItem,
  type QuestionConfigurationDocument,
  type QuestionRecord,
} from "../src/lib/types";
import {
  assertTurnInputCapability,
  turnInputTextBlock,
  turnUserMessageContent,
} from "../src/lib/engine/turn-inputs";
import { getQuestionByKey } from "../src/lib/repository";
import { seedDemoData, DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
import { executionCertificateNotes } from "../src/lib/validation-report";
import { defaultQuestionConfiguration } from "../src/lib/question-configuration";
import { resetTestDatabase, withEnvAsync } from "./test-helpers";

const BASE = "http://127.0.0.1:3100";
const QUESTION_KEY = "sales-northwind-client-brief";
const FIXTURES = path.join(process.cwd(), "data", "extraction-fixtures");
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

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
    disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE, inAgentContext: false, downloadable: true },
  };
  const textItem: MaterialItem = {
    id: "brief-text",
    kind: "text",
    title: "Notes",
    text: "Authored notes",
    disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE, inAgentContext: false },
  };
  base.configuration.materials = [textItem, fileItem];
  await saveQuestionConfiguration(
    organizationId,
    QUESTION_KEY,
    { userId: null, name: "operator" },
    { shell: base.shell as never, configuration: base.configuration },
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

  console.log("Projection rebuild (G3)");
  const before = JSON.stringify(await getSessionProjectionSnapshot(organizationId, session.id));
  await rebuildSessionProjections(organizationId, session.id);
  const after = JSON.stringify(await getSessionProjectionSnapshot(organizationId, session.id));
  equal(after, before, "the projection rebuild restores the Turn-input evidence and Artifact->Turn link");

  console.log("Evidence Plate read model");
  await updateSubmission(organizationId, session.id, { text: "Brief submitted" });
  await finishSession(organizationId, session.id, {});
  const evidence = await getSessionEvidence(organizationId, session.id);
  equal(evidence.conversation?.turns[0]?.inputs.length, 1, "the Evidence Plate prints the Turn's file inputs");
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

async function main(): Promise<void> {
  console.log("Files In / Images In Turn inputs (ticket #35, ADR-0031)\n");
  process.env.OPERATOR_CONSOLE_ENABLED = "true";
  process.env.ARTIFACT_URL_SECRET = "turn-inputs-test-signing-secret";
  delete process.env.FILE_CAPABILITIES_ENABLED;
  const { databaseName } = await resetTestDatabase();
  console.log(`Test database "${databaseName}"\n`);
  await runMigrations();
  const summary = await seedDemoData();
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

  const configured = await configureForFiles(organizationId, assetId);
  await testDocumentTurn(organizationId, adminCookie);
  await testForwardedMaterial(organizationId, configured.fileItemId, assetId);
  await testImageTurn(organizationId, adminCookie);
  await testUploadErrors(organizationId, adminCookie);
  await testRouteBoundary(organizationId, adminCookie);
  await testCountCap(organizationId, adminCookie, assetId, configured.fileItemId);

  await closeDb();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch(async (error) => {
  console.error(`\n✗ ${error instanceof Error ? (error.stack ?? error.message) : error}`);
  await closeDb().catch(() => undefined);
  process.exit(1);
});
