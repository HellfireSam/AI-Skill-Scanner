/**
 * Files Out: deterministic document builders and the Tool loop (ADR-0032, ticket #33).
 *
 * Offline and deterministic against real Postgres: a local OpenAI-compatible stub
 * on 127.0.0.1 stands in for the provider (no public network, no key, no token
 * spend), the engine runs the real provider adapter Tool loop, and the document
 * builders are exercised directly.
 *
 * Proves:
 * - the same Tool arguments always produce the same bytes for DOCX/XLSX/CSV/Markdown
 *   (and the produced Office files parse back through the extraction port);
 * - `create_document` is offered only when Files Out is enabled and the selected
 *   Model declares tools, and is absent from the request otherwise;
 * - a generated file becomes an Artifact of the generated kind through an
 *   `artifact_created` Event, with its Tool-call provenance, download, evidence row
 *   and G3 rebuild coverage;
 * - Tool failures are recorded as failed results and fed back to the model;
 * - the Harness Profile's step limit blocks the Turn with a recorded guardrail
 *   verdict;
 * - PDF is out of scope.
 *
 * Run with: npm run test:tools
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { closeDb } from "../src/lib/db/client";
import { closeQueueClient } from "../src/lib/queue/client";
import {
  finishSession,
  getSession,
  getSessionReport,
  getSessionEvents,
  listSessionArtifacts,
  rebuildSessionProjections,
  startSession,
  submitTurn,
} from "../src/lib/engine";
import { SessionEngineError } from "../src/lib/engine/types";
import type { AgentRunner } from "../src/lib/engine/ports";
import type { DeveloperMaterial, QuestionRecord } from "../src/lib/types";
import { createLocalExtractionPort } from "../src/lib/extraction";
import { GET as artifactDownloadRoute } from "../src/app/api/artifacts/[id]/download/route";
import { getQuestionByKey, updateQuestion } from "../src/lib/repository";
import { loadDeveloperMaterial } from "../src/lib/developer-material";
import { evaluateConversationGoldenScript } from "../src/lib/conversation-validation";
import type { ConversationAgentRunner } from "../src/lib/engine";
import { resetProviderCatalogCache } from "../src/lib/provider/catalog";
import { buildDocument, buildDocx, buildMarkdown, buildXlsx } from "../src/lib/tools/builders";
import type { DocumentBlock } from "../src/lib/tools/builders";
import { CREATE_DOCUMENT_TOOL, createDocumentToolkit } from "../src/lib/tools/create-document";
import { openEndedStrategy } from "../src/lib/engine/strategies/open-ended";
import type { ObjectStorage } from "../src/lib/storage/types";
import { createObjectStorage } from "../src/lib/storage";
import { suite, assert, equal, database, withEnvAsync, startStubProvider } from "../tests/harness/index";

suite("tools", async () => {


function sha256(bytes: Uint8Array): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

const DOCX_ARGS: { filename: string; format: "docx"; title: string; blocks: DocumentBlock[] } = {
  filename: "renewal-brief",
  format: "docx",
  title: "Renewal brief",
  blocks: [
    { type: "heading", text: "Summary" },
    { type: "paragraph", text: "The renewal is at risk." },
    { type: "table", headers: ["Risk", "Owner"], rows: [["Contract registration", "Sales"]] },
  ],
};

function completion(
  message: Record<string, unknown>,
  finishReason: "stop" | "tool_calls",
  usage = { prompt_tokens: 12, completion_tokens: 6, total_tokens: 18 },
): Record<string, unknown> {
  return {
    model: "deepseek-flash",
    choices: [{ index: 0, message, finish_reason: finishReason }],
    usage,
  };
}

function toolCallResponse(name: string, rawArguments: string): Record<string, unknown> {
  return completion(
    {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call-1",
          type: "function",
          function: { name, arguments: rawArguments },
        },
      ],
    },
    "tool_calls",
  );
}

function textResponse(text: string): Record<string, unknown> {
  return completion({ role: "assistant", content: text }, "stop");
}

async function testBuilders(): Promise<void> {
  console.log("Deterministic document builders");
  const docxA = buildDocx(DOCX_ARGS.title, DOCX_ARGS.blocks);
  const docxB = buildDocx(DOCX_ARGS.title, DOCX_ARGS.blocks);
  assert(sha256(docxA) === sha256(docxB), "the same DOCX content always produces the same bytes");

  const xlsxSheets = [
    { name: "Budget", headers: ["Item", "Q1"], rows: [["Licences", "12000"], ["Services", "8000"]] },
    { name: "Notes", headers: ["Note"], rows: [["Renewal is conditional on the security review."]] },
  ];
  const xlsxA = buildXlsx(xlsxSheets);
  const xlsxB = buildXlsx(xlsxSheets);
  assert(sha256(xlsxA) === sha256(xlsxB), "the same XLSX content always produces the same bytes");

  const csv = buildDocument({
    format: "csv",
    filename: "budget",
    rows: [["Item", "Q1"], ["Licences", "12000"], ["Services", "8,000"]],
  });
  equal(
    new TextDecoder().decode(csv.bytes),
    'Item,Q1\nLicences,12000\nServices,"8,000"\n',
    "CSV output is deterministic with RFC 4180 quoting",
  );
  equal(csv.filename, "budget.csv", "the builder appends the format extension");

  const markdown = buildDocument({
    format: "markdown",
    filename: "brief",
    title: "Renewal brief",
    blocks: [
      { type: "heading", text: "Summary" },
      { type: "paragraph", text: "The renewal is at risk." },
      { type: "table", headers: ["Risk", "Owner"], rows: [["Contract", "Sales"]] },
    ],
  });
  const markdownText = new TextDecoder().decode(markdown.bytes);
  assert(
    markdownText.includes("# Renewal brief") &&
      markdownText.includes("## Summary") &&
      markdownText.includes("| Risk | Owner |"),
    "Markdown renders headings, paragraphs and tables",
  );

  let pdfRejected = false;
  try {
    buildDocument({ format: "pdf" as never, filename: "x" });
  } catch {
    pdfRejected = true;
  }
  assert(pdfRejected, "PDF output is rejected: it is out of scope for this phase");
  let invalidShape = false;
  try {
    buildDocument({ format: "csv", filename: "empty", rows: [] });
  } catch {
    invalidShape = true;
  }
  assert(invalidShape, "a format without its required content shape fails loudly");

  const port = createLocalExtractionPort();
  {
    const docxExtracted = await port.extract({
      bytes: docxA,
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    assert(
      docxExtracted.ok &&
        docxExtracted.document.text.includes("Renewal brief") &&
        docxExtracted.document.text.includes("The renewal is at risk.") &&
        docxExtracted.document.text.includes("Contract registration"),
      "the generated DOCX parses back through the extraction port",
    );
    const xlsxExtracted = await port.extract({
      bytes: xlsxA,
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    assert(
      xlsxExtracted.ok &&
        xlsxExtracted.document.text.includes("--- Sheet: Budget ---") &&
        xlsxExtracted.document.text.includes("Licences"),
      "the generated XLSX parses back with its sheet names",
    );
  }
}

function memoryStorage(): ObjectStorage {
  return createObjectStorage({ mode: "memory", directory: null, s3: null });
}

async function testToolkit(): Promise<void> {
  console.log("create_document Tool contract");
  const storage = memoryStorage();
  const toolkit = createDocumentToolkit({
    organizationId: 1,
    questionId: 1,
    sessionId: 1,
    storage,
    maxDocumentsPerTurn: 1,
  });
  const result = await toolkit.execute({
    id: "call-1",
    name: CREATE_DOCUMENT_TOOL.name,
    arguments: JSON.stringify(DOCX_ARGS),
  });
  const summary = JSON.parse(result) as { ok: boolean; filename: string; sizeBytes: number };
  assert(summary.ok === true && summary.filename === "renewal-brief.docx", "a valid call returns the generated file summary");
  const pending = toolkit.pendingArtifacts();
  assert(pending.length === 1 && pending[0]?.mimeType.includes("wordprocessingml"), "the call stages one generated Artifact");
  assert(pending[0]?.contentHash === sha256(buildDocx(DOCX_ARGS.title, DOCX_ARGS.blocks)), "the Artifact hash matches the deterministic bytes");
  const stored = await storage.getObject(pending[0]?.storageKey ?? "");
  assert(stored !== null && sha256(new Uint8Array(stored.body)) === pending[0]?.contentHash, "the bytes are stored content-addressed");

  const invalidToolkit = createDocumentToolkit({ organizationId: 1, questionId: 1, sessionId: 1, storage });
  let invalidThrew = false;
  try {
    await invalidToolkit.execute({ id: "call-2", name: CREATE_DOCUMENT_TOOL.name, arguments: "{not-json" });
  } catch (error) {
    invalidThrew = true;
    assert(String((error as Error).message).includes("valid JSON"), "an invalid argument failure explains itself");
  }
  assert(invalidThrew, "invalid Tool arguments throw so the adapter records a failed tool_result");

  let limitedThrew = false;
  try {
    await toolkit.execute({ id: "call-3", name: CREATE_DOCUMENT_TOOL.name, arguments: JSON.stringify(DOCX_ARGS) });
  } catch {
    limitedThrew = true;
  }
  assert(limitedThrew, "the per-Turn document limit is enforced");
  assert(toolkit.pendingArtifacts().length === 1, "failed calls stage no Artifact");
}

async function enableFilesOut(organizationId: number, enabled: boolean): Promise<void> {
  const question = await getQuestionByKey(organizationId, "sales-northwind-client-brief");
  if (!question) throw new Error("seeded Conversation missing");
  await updateQuestion(organizationId, question.key, {
    capabilities: { ...question.capabilities, filesOut: enabled },
  });
}

async function setMaxSteps(organizationId: number, maxSteps: number): Promise<void> {
  const question = await getQuestionByKey(organizationId, "sales-northwind-client-brief");
  if (!question?.configuration) throw new Error("seeded Conversation has no configuration");
  await updateQuestion(organizationId, question.key, {
    configuration: {
      ...question.configuration,
      harness: {
        ...question.configuration.harness,
        limits: { ...question.configuration.harness.limits, maxSteps },
      },
    },
  });
}

/** A replay that records the same Tool call a Files Out Turn would make. */
function filesOutReplayRunner(): ConversationAgentRunner {
  return async ({ messages, executeTool }) => {
    const turnIndex = messages.length - 1;
    if (turnIndex > 0) {
      return {
        agentOutput: "Updated the workbook and confirmed the totals.",
        tokens: { input: 40, output: 20, total: 60 },
        agentDurationMs: 100,
        model: "deepseek-flash",
      };
    }
    if (!executeTool) throw new Error("the replay was not offered the Files Out Tool");
    const argumentsText = JSON.stringify(DOCX_ARGS);
    const result = await executeTool({ id: "replay-turn-1", name: CREATE_DOCUMENT_TOOL.name, arguments: argumentsText });
    return {
      agentOutput: "Created the renewal brief workbook.",
      tokens: { input: 40, output: 20, total: 60 },
      agentDurationMs: 100,
      model: "deepseek-flash",
      steps: 2,
      toolCalls: [{ id: "replay-turn-1", name: CREATE_DOCUMENT_TOOL.name, arguments: argumentsText, ok: true, result }],
    };
  };
}

async function testFilesOutValidationReplay(organizationId: number): Promise<void> {
  console.log("Files Out in the Reference Conversation replay");
  const question = await getQuestionByKey(organizationId, "sales-northwind-client-brief");
  if (!question?.material) throw new Error("the seeded Conversation material is missing");
  const baseMaterial: DeveloperMaterial = question.material;
  const filesOutQuestion: QuestionRecord = {
    ...question,
    capabilities: { ...question.capabilities, filesOut: true },
    // Structural validation only: the assessment instrument is exercised by the
    // conversation-assessment suite, not here.
    fields: [],
  };
  const scriptMaterial = (requiredArtifacts: string[]): DeveloperMaterial => ({
    ...baseMaterial,
    goldenScript: {
      version: 1,
      turns: [{ input: "Create the renewal brief document.", label: "Turn 1" }, { input: "Confirm the totals." }],
      expectations: {
        completeWithinLimits: true,
        requiredToolCalls: ["create_document"],
        requiredArtifacts,
        noGuardrailBlock: true,
      },
    },
    harness: baseMaterial.harness,
  });

  const passed = await evaluateConversationGoldenScript(filesOutQuestion, scriptMaterial(["renewal-brief.docx"]), {
    conversationRunner: filesOutReplayRunner(),
  });
  assert(passed.passed, `a replay that produces its declared Artifact passes Validation (${passed.error ?? "no error"})`);
  equal(passed.results[0]?.artifacts, ["renewal-brief.docx"], "the certificate records the Artifact the Turn produced");
  assert(
    passed.results[0]?.label === "Turn 1" && passed.results[1]?.label === "Turn 2",
    "a developer-material Golden Script label names its Turn case while an unlabelled one falls back to Turn N (#198)",
  );
  assert(
    passed.results.every((result) => result.passed),
    "every replayed Turn completes within limits",
  );

  const missing = await evaluateConversationGoldenScript(filesOutQuestion, scriptMaterial(["missing-workbook.xlsx"]), {
    conversationRunner: filesOutReplayRunner(),
  });
  assert(!missing.passed, "a declared Artifact the replay did not produce fails Validation");
  assert(
    (missing.error ?? "").includes("missing-workbook.xlsx") && (missing.error ?? "").includes("renewal-brief.docx"),
    "the failure names the missing Artifact and what the replay produced instead",
  );
  const missingToolScript = scriptMaterial(["renewal-brief.docx"]);
  missingToolScript.goldenScript = {
    ...missingToolScript.goldenScript!,
    expectations: { ...missingToolScript.goldenScript!.expectations, requiredToolCalls: ["create_document", "web_search"] },
  };
  const missingTool = await evaluateConversationGoldenScript(filesOutQuestion, missingToolScript, {
    conversationRunner: filesOutReplayRunner(),
  });
  assert(!missingTool.passed && (missingTool.error ?? "").includes("web_search"), "a required Tool the replay never called fails with its name");
}

/**
 * Files in the deliverable (#324): the authored formats bound the Tool, and a
 * Single prompt's created file text is part of the deliverable the judge reads.
 */
async function testSinglePromptCreatedFiles(): Promise<void> {
  console.log("Files in the deliverable: authored formats bound the Tool (#324)");
  const storage = memoryStorage();
  const bound = createDocumentToolkit({
    organizationId: 1,
    questionId: 1,
    sessionId: 1,
    storage,
    allowedFormats: ["csv"],
  });
  const formatSchema = (bound.tool.parameters as { properties?: { format?: { enum?: string[] } } })
    ?.properties?.format;
  equal(formatSchema?.enum, ["csv"], "the Tool schema offers only the authored formats");
  const oversized = createDocumentToolkit({
    organizationId: 1,
    questionId: 1,
    sessionId: 1,
    storage,
    allowedFormats: ["csv"],
    maxBytes: 8,
  });
  let oversizedThrew = false;
  try {
    await oversized.execute({
      id: "big-1",
      name: CREATE_DOCUMENT_TOOL.name,
      arguments: JSON.stringify({ format: "csv", filename: "big", rows: [["a", "b"], ["one", "two"]] }),
    });
  } catch (error) {
    oversizedThrew = String((error as Error).message).includes("allows files up to");
  }
  assert(oversizedThrew, "a created file larger than the Question's max file bytes is refused (#324)");
  let disallowedThrew = false;
  try {
    await bound.execute({
      id: "wrong-1",
      name: CREATE_DOCUMENT_TOOL.name,
      arguments: JSON.stringify(DOCX_ARGS),
    });
  } catch (error) {
    disallowedThrew = String((error as Error).message).includes("allows only");
  }
  assert(disallowedThrew, "a format outside the authored subset is refused by the runtime (#324)");

  console.log("Files in the deliverable: a created file reaches the Single prompt judge (#324)");
  // The strategy is a pure seam: fabricate the finished Turn and its generated
  // Artifact, then read the judge request it would enqueue.
  const question = {
    id: 1,
    key: "vendor-audit",
    title: "Vendor audit",
    type: "open_ended",
    statement: "Audit the vendor invoice.",
    materials: [],
    materialAssets: [],
    desiredAnswer: "",
    timeLimitSeconds: 600,
    nRuns: 1,
    dimensionWeights: { output: 50, prompt: 35, token_efficiency: 15 },
    capabilities: {
      filesIn: false,
      imagesIn: false,
      filesOut: false,
      skills: [],
      branching: true,
    },
    fields: [
      {
        key: "discrepancies",
        label: "Discrepancies",
        description: "Count the discrepancies.",
        kind: "count_at_least",
        target: 2,
        weight: 1,
        dimension: "output",
        sortOrder: 0,
      },
    ],
    options: [],
    rationale: "",
    archived: false,
    configurationVersion: 1,
    configuration: {
      harness: {
        version: 1,
        systemPrompt: null,
        templateVariables: [],
        model: { id: "deepseek-flash", temperature: 0 },
        skills: [],
        limits: {
          maxSessionTokens: 10_000,
          maxFileBytes: 1024,
          maxSteps: 4,
          maxOutputChars: 1000,
          maxTurnInputChars: 1000,
          maxSubmissionChars: 1000,
          maxFilesPerSubmission: 1,
          maxFilesPerTurn: 1,
        },
      },
      agent: { name: "Agent", description: "" },
      guardrails: {
        modelId: null,
        promptInjection: { enabled: false, threshold: 0.7 },
        taskRelevance: { enabled: false, action: "block", threshold: 0.7, taskScope: null },
      },
      egress: { enabled: false, scope: "", threshold: 0.7, modelId: null },
      materials: [],
      testCases: [],
      referenceConversation: null,
      fileCreation: { enabled: true, formats: ["csv"] },
    },
  } as unknown as QuestionRecord;
  const material = {
    questionKey: question.key,
    harness: question.configuration!.harness,
    manifest: { testCases: [{ id: "case-1", label: "Case", input: "Invoice text.", goldenAnswer: "" }] },
    liveTestCaseId: "case-1",
  } as unknown as DeveloperMaterial;
  const turn = {
    id: 7,
    examineeInput: "Audit the vendor invoice and report every discrepancy you find.",
    agentOutput: "Created the audit workbook.",
    runsJson: JSON.stringify([
      { run: 0, agentOutput: "Created the audit workbook.", tokens: { input: 5, output: 5, total: 10 }, agentDurationMs: 1, model: "deepseek-flash" },
    ]),
    toolsJson: null,
    inputsJson: null,
  } as unknown as import("../src/lib/engine/types").TurnSnapshot;
  const outcome = await openEndedStrategy.finalize({
    question,
    material,
    session: {} as never,
    turns: [turn],
    activePath: [turn],
    artifacts: [
      {
        id: 1,
        kind: "generated",
        turnId: 7,
        filename: "vendor-audit.csv",
        mimeType: "text/csv",
        sizeBytes: 32,
        scanStatus: "clean",
        extractedCharacterCount: 24,
        extractedText: "discrepancy,amount\nmissing proration,1250",
        downloadUrl: null,
        createdAt: new Date().toISOString(),
      },
    ],
    now: new Date().toISOString(),
  });
  assert(outcome.kind === "deferred", "a Single prompt finish enqueues a judge request");
  if (outcome.kind === "deferred") {
    const request = outcome.request as { agentOutputs: { agentOutput: string }[] };
    assert(
      request.agentOutputs[0]?.agentOutput.includes("--- File: vendor-audit.csv (text/csv) ---") &&
        request.agentOutputs[0]?.agentOutput.includes("missing proration"),
      "the judge receives the created file's extracted text inside the deliverable",
    );
  }
}

async function main(): Promise<void> {
  console.log("Files Out: document builders and Tool loop (ticket #33)\n");
  process.env.OPERATOR_CONSOLE_ENABLED = "true";
  process.env.ARTIFACT_URL_SECRET = "tools-test-signing-secret";
  process.env.LLM_API_KEY = "tools-test-provider-key";
  process.env.PFE_PROVIDER_MODE = "live";
  delete process.env.FILE_CAPABILITIES_ENABLED;
  const stub = await startStubProvider({ fallback: () => textResponse("ok") });
  process.env.LLM_BASE_URL = stub.baseUrl;
  process.env.LLM_MODEL = "deepseek-flash";
  resetProviderCatalogCache();

  try {
    await testBuilders();
    await testToolkit();

    const { databaseName, summary } = await database("legacy");
    console.log(`\nTest database "${databaseName}"\n`);
    const organizationId = summary.organization.id;
    const question = await getQuestionByKey(organizationId, "sales-northwind-client-brief");
    if (!question) throw new Error("seeded Conversation missing");

    console.log("Files Out disabled: no Tool is offered");
    stub.respond([() => textResponse("No document today.")]);
    const noFilesSession = await startSession(organizationId, {
      questionKey: question.key,
      origin: "preview",
    });
    await submitTurn(organizationId, noFilesSession.id, { examineeInput: "Draft something." });
    const noFilesRequestBody = stub.requests[0]?.body ?? {};
    assert(
      noFilesRequestBody.tools === undefined,
      "the create_document Tool is absent when the Files Out Capability is disabled",
    );
    const noFilesState = await getSession(organizationId, noFilesSession.id);
    equal(noFilesState.artifacts.filter((artifact) => artifact.kind === "generated"), [], "no generated Artifact is recorded");

    await enableFilesOut(organizationId, true);
    console.log("Files Out enabled: Tool loop, generated Artifact, evidence and G3");
    stub.respond([
      () => toolCallResponse(CREATE_DOCUMENT_TOOL.name, JSON.stringify(DOCX_ARGS)),
      () => textResponse("Created the renewal brief."),
    ]);
    const session = await startSession(organizationId, {
      questionKey: question.key,
      origin: "preview",
    });
    const afterTurn = await submitTurn(organizationId, session.id, {
      examineeInput: "Create a renewal brief document.",
    });
    const requestBodies = stub.requests.map((request) => request.body);
    assert(requestBodies.length === 2, "the adapter made one model call per Tool-loop step");
    const offeredTools = requestBodies[0]?.tools as Array<{ function?: { name?: string } }> | undefined;
    assert(
      Array.isArray(offeredTools) && offeredTools.some((tool) => tool.function?.name === "create_document"),
      "the create_document Tool is offered when Files Out is enabled and the Model declares tools",
    );
    assert(
      Array.isArray(requestBodies[1]?.messages) &&
        (requestBodies[1]?.messages as Array<{ role?: string }>).some((message) => message.role === "tool"),
      "the Tool result is fed back to the model as a tool-role message",
    );
    const turn = afterTurn.turns[0];
    assert(turn?.toolCalls.length === 1, "the Turn records the Tool call");
    equal(turn?.toolCalls[0]?.name, "create_document", "the recorded Tool call names the built-in Tool");
    assert(turn?.toolCalls[0]?.ok === true, "the recorded Tool call carries its successful result");
    equal(turn?.steps, 2, "the Turn records how many model steps the Tool loop used");

    const generated = afterTurn.artifacts.find((artifact) => artifact.kind === "generated");
    assert(generated !== undefined, "the generated file becomes a Session Artifact of the generated kind");
    equal(generated?.filename, "renewal-brief.docx", "the generated Artifact keeps the Tool's filename");
    assert(generated?.downloadUrl !== null && generated?.downloadUrl !== undefined, "the generated Artifact has a signed download URL");
    const generatedSnapshot = (await listSessionArtifacts(organizationId, session.id)).find(
      (artifact) => artifact.id === generated?.id,
    );
    assert(
      generatedSnapshot?.extractedText !== null &&
        generatedSnapshot?.extractedText?.includes("The renewal is at risk.") === true,
      "the generated document is extracted once so a Submission that attaches it can be judged",
    );
    assert(
      generatedSnapshot?.extractedText?.includes("Contract registration") === true,
      "the generated document's table content is judge-readable",
    );
    const expectedBytes = buildDocx(DOCX_ARGS.title, DOCX_ARGS.blocks);
    assert(generated?.sizeBytes === expectedBytes.byteLength, "the Artifact size matches the deterministic builder output");

    const events = await getSessionEvents(organizationId, session.id);
    const kinds = events.map((event) => event.kind);
    assert(kinds.includes("tool_call") && kinds.includes("tool_result"), "Tool calls and results are recorded as Events");
    assert(kinds.includes("artifact_created"), "the generated file is recorded through an artifact_created Event");
    const artifactEvent = events.find((event) => event.kind === "artifact_created");
    const artifactPayload = artifactEvent?.payload as { turnId?: number; toolCallId?: string } | undefined;
    equal(artifactPayload?.turnId, turn?.id, "the artifact_created Event names the Turn that produced it");
    equal(artifactPayload?.toolCallId, "call-1", "the artifact_created Event carries the Tool-call provenance");

    const downloadUrl = new URL(generated?.downloadUrl ?? "", "http://127.0.0.1:3100");
    const download = await artifactDownloadRoute(
      new Request(downloadUrl.toString()),
      { params: Promise.resolve({ id: String(generated?.id ?? 0) }) },
    );
    equal(download.status, 200, "the generated Artifact downloads through the signed Artifact route");
    equal(
      sha256(new Uint8Array(await download.arrayBuffer())),
      sha256(expectedBytes),
      "the download returns the deterministic builder bytes",
    );

    console.log("Evidence and rebuildability");
    await finishSession(organizationId, session.id);
    const evidence = await getSessionReport(organizationId, session.id);
    const evidenceTurn = evidence.conversation?.turns[0];
    assert(evidenceTurn?.toolCalls.some((call) => call.name === "create_document") === true, "the Session report data records the Tool call");
    assert(
      evidenceTurn?.artifactIds.includes(generated?.id ?? -1) === true,
      "the Turn evidence lists the generated Artifact as its output",
    );
    assert(
      evidence.artifacts.some((artifact) => artifact.kind === "generated" && artifact.filename === "renewal-brief.docx"),
      "the evidence carries the generated Artifact",
    );
    const rebuilt = await rebuildSessionProjections(organizationId, session.id);
    const rebuiltTurn = rebuilt.turns[0];
    assert(rebuiltTurn?.toolsJson?.includes("create_document") === true, "G3 rebuild restores the recorded Tool calls from the Event log");
    assert(
      rebuilt.artifacts.some((artifact) => artifact.kind === "generated" && artifact.turnId === turn?.id),
      "G3 rebuild restores the generated Artifact projection from artifact_created",
    );

    console.log("Two identical generated documents in one Turn keep one Artifact");
    stub.respond([
      () => toolCallResponse(CREATE_DOCUMENT_TOOL.name, JSON.stringify(DOCX_ARGS)),
      () => toolCallResponse(CREATE_DOCUMENT_TOOL.name, JSON.stringify(DOCX_ARGS)),
      () => textResponse("Generated the brief twice."),
    ]);
    const duplicateSession = await startSession(organizationId, {
      questionKey: question.key,
      origin: "preview",
    });
    const duplicated = await submitTurn(organizationId, duplicateSession.id, {
      examineeInput: "Create the same document twice.",
    });
    equal(
      duplicated.artifacts.filter((artifact) => artifact.kind === "generated").length,
      1,
      "content-addressing dedupes two identical generated documents instead of aborting the Turn",
    );
    equal(duplicated.turns[0]?.toolCalls.length, 2, "both Tool calls are still recorded on the Turn");

    console.log("Tool failure is recorded and fed back to the model");
    stub.respond([
      () => toolCallResponse(CREATE_DOCUMENT_TOOL.name, "{not-json"),
      () => textResponse("I could not build the file; here is the summary in text."),
    ]);
    const failureSession = await startSession(organizationId, {
      questionKey: question.key,
      origin: "preview",
    });
    const failedTurnState = await submitTurn(organizationId, failureSession.id, {
      examineeInput: "Create an invalid document.",
    });
    const failedTurn = failedTurnState.turns[0];
    assert(failedTurn?.toolCalls.length === 1 && failedTurn.toolCalls[0]?.ok === false, "a failing Tool call is recorded as a failed result");
    assert(
      (failedTurn?.toolCalls[0]?.error ?? "").includes("valid JSON"),
      "the failure carries the builder's explanation",
    );
    equal(failedTurnState.artifacts.filter((artifact) => artifact.kind === "generated"), [], "a failed call produces no Artifact");

    console.log("Step limit blocks the Turn with a recorded verdict");
    await setMaxSteps(organizationId, 1);
    stub.respond([() => toolCallResponse(CREATE_DOCUMENT_TOOL.name, JSON.stringify(DOCX_ARGS))]);
    const limitSession = await startSession(organizationId, {
      questionKey: question.key,
      origin: "preview",
    });
    let stepLimitError: unknown = null;
    try {
      await submitTurn(organizationId, limitSession.id, { examineeInput: "Loop forever." });
    } catch (error) {
      stepLimitError = error;
    }
    assert(
      stepLimitError instanceof SessionEngineError &&
        stepLimitError.code === "GUARDRAIL_BLOCKED" &&
        stepLimitError.status === 423,
      "reaching the Tool step limit blocks the Turn with GUARDRAIL_BLOCKED",
    );
    assert(
      stepLimitError instanceof SessionEngineError && stepLimitError.details.rule === "tool_step_limit",
      "the step-limit refusal names the tool_step_limit rule",
    );
    const limitEvents = await getSessionEvents(organizationId, limitSession.id);
    const limitVerdict = limitEvents.find(
      (event) => event.kind === "guardrail_verdict" && (event.payload as { rule?: string }).rule === "tool_step_limit",
    );
    assert(limitVerdict !== undefined, "the step-limit block is recorded as a guardrail verdict");
    const limitState = await getSession(organizationId, limitSession.id);
    equal(limitState.turns.length, 0, "a step-limited Turn is not recorded in the transcript");
    // #112: the step-limit refusal keeps the input and rule as evidence, no Turn.
    equal(limitState.refusedAttempts.length, 1, "the step-limit refusal records one refused attempt");
    equal(limitState.refusedAttempts[0]?.input, "Loop forever.", "the step-limit refusal keeps the input verbatim");
    equal(limitState.refusedAttempts[0]?.verdicts[0]?.rule, "tool_step_limit", "the step-limit refusal names its rule");
    equal((await getSessionEvents(organizationId, limitSession.id)).filter((event) => event.kind === "turn_refused").length, 1, "the step-limit refusal writes exactly one turn_refused Event");

    console.log("Catalog without tools: the Tool is absent at request time");
    await setMaxSteps(organizationId, 8);
    stub.respond([() => textResponse("Tools are unavailable.")]);
    const catalogSession = await startSession(organizationId, {
      questionKey: question.key,
      origin: "preview",
    });
    stub.respond([() => textResponse("Tools are unavailable.")]);
    await withEnvAsync(
      {
        PROVIDER_CATALOG_JSON: JSON.stringify({
          models: [{ id: "deepseek-flash", capabilities: { vision: true, tools: false, reasoning: true } }],
        }),
      },
      () => submitTurn(organizationId, catalogSession.id, { examineeInput: "No tools please." }),
    );
    assert(
      (stub.requests[0]?.body ?? {}).tools === undefined,
      "the Tool is absent when the selected Model's declared capabilities lack tools",
    );

    await testSinglePromptCreatedFiles();
    await testFilesOutValidationReplay(organizationId);

    await closeQueueClient().catch(() => undefined);
  await closeDb();
  } finally {
    await stub.close();
  }
}

await main();
});
