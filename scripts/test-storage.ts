/**
 * Artifact upload pipeline, object storage, malware scanning and signed links
 * (ticket #18).
 *
 * Proves, against real Postgres with no provider key, public network or Python:
 *
 * - accepted kinds validate on extension + declared MIME + magic bytes; wrong
 *   type, mismatch, empty, oversize and JSON-invalid uploads are rejected with a
 *   machine-readable code;
 * - the scanner port blocks infected files and rejects unscannable ones, and a
 *   rejected upload is never recorded or attachable;
 * - Artifacts are content-addressed and recorded with an `artifact_added` Event;
 * - the S3-compatible adapter signs SigV4 PUT/GET/DELETE requests against a local
 *   stub without exposing credentials, and the ClamAV TCP scanner maps clean,
 *   infected and error replies;
 * - downloads use short-lived signed app URLs: valid links stream the object,
 *   tampered or expired links are refused, and storage credentials never appear
 *   in the browser;
 * - a Submission can attach clean Artifacts of its Session, refuses foreign or
 *   unknown ids, and a file-only Submission satisfies the Conversation finish
 *   rule; the stored evidence keeps the Submission Artifacts;
 * - the Artifact projection rebuilds from the Event log (G3).
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test`.
 *
 * Run with: npm run test:storage
 */

import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { closeDb } from "../src/lib/db/client";
import { closeQueueClient } from "../src/lib/queue/client";
import { runMigrations } from "../src/lib/db/migrate";
import {
  finishSession,
  getSession,
  getSessionEvents,
  getSessionProjectionSnapshot,
  listSessionArtifacts,
  rebuildSessionProjections,
  recordArtifact,
  startSession,
  submitTurn,
  updateSubmission,
  verifyEventChain,
} from "../src/lib/engine";
import type { ConversationAgentRunner } from "../src/lib/engine";
import { validateArtifactUpload } from "../src/lib/artifact-validation";
import { createArtifactDownloadUrl, verifyArtifactDownloadUrl } from "../src/lib/artifact-url";
import { ClamAvScanner } from "../src/lib/scanner/clamav";
import { DeterministicScanner } from "../src/lib/scanner/deterministic";
import { getMalwareScanner, resetMalwareScannerForTests } from "../src/lib/scanner";
import { S3ObjectStorage, signS3Request } from "../src/lib/storage/s3";
import { FileSystemObjectStorage } from "../src/lib/storage/filesystem";
import { getObjectStorage, getObjectStorageConfig, resetObjectStorageForTests } from "../src/lib/storage";
import { POST as startSessionRoute } from "../src/app/api/sessions/route";
import { POST as uploadRoute, GET as listArtifactsRoute } from "../src/app/api/sessions/[id]/artifacts/route";
import { PUT as submissionRoute } from "../src/app/api/sessions/[id]/submission/route";
import { POST as finishRoute } from "../src/app/api/sessions/[id]/finish/route";
import { GET as downloadRoute } from "../src/app/api/artifacts/[id]/download/route";
import { createEmployeeAccount, exchangeInvite, authenticateUser, type AuthIdentity } from "../src/lib/auth/identity";
import { createSessionCookie } from "../src/lib/auth/session";
import { getQuestionByKey, listEmployees } from "../src/lib/repository";
import { loadDeveloperMaterial } from "../src/lib/developer-material";
import { seedDemoData, DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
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
  assert(JSON.stringify(actual) === JSON.stringify(expected), message);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    console.error(`    expected: ${JSON.stringify(expected)}`);
    console.error(`    actual:   ${JSON.stringify(actual)}`);
  }
}

const BASE = "http://127.0.0.1:3100";

function jsonRequest(cookie: string | null, path: string, body: unknown, method = "POST"): Request {
  const headers: Record<string, string> = { "content-type": "application/json", origin: BASE };
  if (cookie) headers.cookie = cookie;
  return new Request(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

function getRequest(cookie: string | null, path: string): Request {
  const headers: Record<string, string> = {};
  if (cookie) headers.cookie = cookie;
  return new Request(`${BASE}${path}`, { method: "GET", headers });
}

function uploadRequest(cookie: string | null, sessionId: number, file: File): Request {
  const form = new FormData();
  form.append("file", file);
  const headers: Record<string, string> = { origin: BASE };
  if (cookie) headers.cookie = cookie;
  return new Request(`${BASE}/api/sessions/${sessionId}/artifacts`, { method: "POST", headers, body: form });
}

async function body<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

function textFile(name: string, contents: string, type = "text/plain"): File {
  return new File([contents], name, { type });
}

/**
 * A minimal, structurally valid one-page PDF carrying `label` as its text.
 *
 * Submission attachments are extracted at record time (ADR-0040), so the storage
 * suite needs valid documents: a `%PDF-` prefix alone is now (correctly) refused
 * as an unreadable document instead of being stored unextracted.
 */
function pdfBytes(label: string): Uint8Array {
  const escaped = label.replace(/[\\()]/g, (char) => `\\${char}`);
  const stream = `BT /F1 18 Tf 20 100 Td (${escaped}) Tj ET`;
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const body of objects) {
    offsets.push(pdf.length);
    pdf += body;
  }
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

function pdfFile(label: string, name = "brief.pdf"): File {
  return new File([pdfBytes(label) as unknown as BlobPart], name, { type: "application/pdf" });
}

async function createExaminee(
  organizationId: number,
  createdByUserId: number,
  functionId: number,
  name: string,
  email: string,
): Promise<AuthIdentity> {
  const account = await createEmployeeAccount({ organizationId, createdByUserId, name, email, functionId }, BASE, 72);
  const exchanged = await exchangeInvite(account.inviteToken, "employee-password-1");
  if (!exchanged.ok) throw new Error(`Could not exchange the invite: ${exchanged.code}`);
  return exchanged.identity;
}

function offlineRunner(agentOutput = "Replay reply."): ConversationAgentRunner {
  return async () => ({
    agentOutput,
    tokens: { input: 40, output: 20, total: 60 },
    agentDurationMs: 100,
    model: "deepseek-flash",
  });
}

/** Local S3-speaking HTTP stub capturing the request it receives. */
async function withS3Stub(run: (stub: { url: string; requests: { method: string; url: string; headers: http.IncomingHttpHeaders; body: Buffer }[]; object: Buffer }) => Promise<void>): Promise<void> {
  const requests: { method: string; url: string; headers: http.IncomingHttpHeaders; body: Buffer }[] = [];
  const object = Buffer.from("stored bytes");
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      requests.push({ method: request.method ?? "", url: request.url ?? "", headers: request.headers, body: Buffer.concat(chunks) });
      if (request.method === "GET" && request.url?.includes("missing")) {
        response.writeHead(404).end();
        return;
      }
      if (request.method === "GET") {
        response.writeHead(200, { "content-type": "application/pdf" }).end(object);
        return;
      }
      response.writeHead(200).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("stub did not bind");
  try {
    await run({ url: `http://127.0.0.1:${address.port}`, requests, object });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

/** Local clamd-speaking TCP stub returning a configurable reply. */
async function withClamAvStub(reply: string, run: (port: number) => Promise<void>): Promise<void> {
  const server = net.createServer((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      // zINSTREAM\0 then 4-byte big-endian length-delimited chunks; a zero-length
      // chunk ends the stream.
      const command = buffer.indexOf(0);
      if (command < 0) return;
      const body = buffer.subarray(command + 1);
      let offset = 0;
      while (offset + 4 <= body.length) {
        const length = body.readUInt32BE(offset);
        offset += 4;
        if (length === 0) {
          socket.write(Buffer.from(`${reply}\0`, "utf8"));
          return;
        }
        offset += length;
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("clamd stub did not bind");
  try {
    await run(address.port);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function main(): Promise<void> {
  process.env.OBJECT_STORAGE = "memory";
  process.env.MALWARE_SCANNER = "deterministic";
  process.env.ARTIFACT_URL_SECRET = "storage-suite-artifact-secret";
  resetObjectStorageForTests();
  resetMalwareScannerForTests();
  const storage = getObjectStorage();

  const { databaseName } = await resetTestDatabase();
  console.log(`Artifact storage test against database "${databaseName}"\n`);
  await runMigrations();
  const summary = await seedDemoData();
  const organizationId = summary.organization.id;
  const adminIdentity = (await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD)) as AuthIdentity;
  const adminCookie = (await createSessionCookie(adminIdentity)).header;
  const question = await getQuestionByKey(organizationId, "sales-northwind-client-brief");
  if (!question) throw new Error("The seeded Conversation Question is missing.");
  const material = loadDeveloperMaterial(question.key).material;
  if (!material) throw new Error("The seeded Conversation Question has no material.");
  const salesEmployees = (await listEmployees(organizationId)).filter((employee) => employee.functionSlug === "sales");
  const salesFunctionId = salesEmployees[0]?.functionId ?? 0;

  console.log("Upload validation");
  const limits = material.harness.limits;
  const acceptedPdf = validateArtifactUpload({
    filename: "brief.pdf",
    declaredMimeType: "application/pdf",
    bytes: pdfBytes("a"),
    maxBytes: limits.maxFileBytes,
  });
  assert(acceptedPdf.ok && acceptedPdf.mimeType === "application/pdf", "a PDF validates on extension, type and magic bytes");
  const acceptedText = validateArtifactUpload({
    filename: "notes.md",
    declaredMimeType: "text/markdown",
    bytes: new TextEncoder().encode("# Notes\n"),
    maxBytes: limits.maxFileBytes,
  });
  assert(acceptedText.ok, "Markdown validates as text");
  const acceptedJson = validateArtifactUpload({
    filename: "data.json",
    declaredMimeType: "application/json",
    bytes: new TextEncoder().encode('{"ok":true}'),
    maxBytes: limits.maxFileBytes,
  });
  assert(acceptedJson.ok, "JSON validates as UTF-8 text");
  const acceptedDocx = validateArtifactUpload({
    filename: "brief.docx",
    declaredMimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]),
    maxBytes: limits.maxFileBytes,
  });
  assert(acceptedDocx.ok, "DOCX validates as a zip container");
  const badType = validateArtifactUpload({
    filename: "payload.exe",
    declaredMimeType: "application/octet-stream",
    bytes: new TextEncoder().encode("MZ"),
    maxBytes: limits.maxFileBytes,
  });
  assert(badType.ok === false && badType.code === "ARTIFACT_TYPE_REJECTED", "an unsupported extension is rejected");
  const mismatch = validateArtifactUpload({
    filename: "fake.pdf",
    declaredMimeType: "application/pdf",
    bytes: new TextEncoder().encode("not a pdf"),
    maxBytes: limits.maxFileBytes,
  });
  assert(mismatch.ok === false && mismatch.code === "ARTIFACT_TYPE_REJECTED", "a MIME/magic mismatch is rejected");
  const empty = validateArtifactUpload({
    filename: "empty.txt",
    declaredMimeType: "text/plain",
    bytes: new Uint8Array(),
    maxBytes: limits.maxFileBytes,
  });
  assert(empty.ok === false && empty.code === "ARTIFACT_TYPE_REJECTED", "an empty file is rejected");
  const tooLarge = validateArtifactUpload({
    filename: "big.txt",
    declaredMimeType: "text/plain",
    bytes: new Uint8Array(4),
    maxBytes: 3,
  });
  assert(tooLarge.ok === false && tooLarge.code === "ARTIFACT_TOO_LARGE", "an oversize file is rejected");
  const declaredMismatch = validateArtifactUpload({
    filename: "brief.pdf",
    declaredMimeType: "text/plain",
    bytes: pdfBytes("a"),
    maxBytes: limits.maxFileBytes,
  });
  assert(
    declaredMismatch.ok === false && declaredMismatch.code === "ARTIFACT_TYPE_REJECTED",
    "a declared MIME type that disagrees with the extension is rejected",
  );
  const unsupportedDeclared = validateArtifactUpload({
    filename: "brief.pdf",
    declaredMimeType: "application/x-msdownload",
    bytes: pdfBytes("a"),
    maxBytes: limits.maxFileBytes,
  });
  assert(
    unsupportedDeclared.ok === false && unsupportedDeclared.code === "ARTIFACT_TYPE_REJECTED",
    "an unsupported declared MIME type is rejected",
  );
  const genericDeclared = validateArtifactUpload({
    filename: "brief.pdf",
    declaredMimeType: "application/octet-stream",
    bytes: pdfBytes("a"),
    maxBytes: limits.maxFileBytes,
  });
  assert(genericDeclared.ok === true, "a generic declared type falls back to extension and magic bytes");
  const badJson = validateArtifactUpload({
    filename: "broken.json",
    declaredMimeType: "application/json",
    bytes: new TextEncoder().encode("{not json"),
    maxBytes: limits.maxFileBytes,
  });
  assert(badJson.ok === false && badJson.code === "ARTIFACT_TYPE_REJECTED", "invalid JSON is rejected");

  console.log("Scanner port");
  const deterministic = new DeterministicScanner();
  assert((await deterministic.scan({ filename: "a.txt", mimeType: "text/plain", bytes: new TextEncoder().encode("hello") })).status === "clean", "the deterministic scanner passes a clean file");
  const eicar = new TextEncoder().encode(
    "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
  );
  assert((await deterministic.scan({ filename: "eicar.txt", mimeType: "text/plain", bytes: eicar })).status === "infected", "the deterministic scanner detects the EICAR test signature");
  assert((await deterministic.scan({ filename: "scanner-error.txt", mimeType: "text/plain", bytes: eicar })).status === "error", "the deterministic scanner can simulate an outage");
  assert(getMalwareScanner().kind === "deterministic", "the scanner factory follows MALWARE_SCANNER");

  await withClamAvStub("stream: OK", async (port) => {
    const scanner = new ClamAvScanner({ host: "127.0.0.1", port, timeoutMs: 5_000 });
    const result = await scanner.scan({ filename: "clean.txt", mimeType: "text/plain", bytes: new TextEncoder().encode("hello") });
    assert(result.status === "clean", "the ClamAV scanner streams a clean file and reads OK");
  });
  await withClamAvStub("stream: Eicar-Test-Signature FOUND", async (port) => {
    const scanner = new ClamAvScanner({ host: "127.0.0.1", port, timeoutMs: 5_000 });
    const result = await scanner.scan({ filename: "eicar.txt", mimeType: "text/plain", bytes: eicar });
    assert(result.status === "infected", "the ClamAV scanner reports a FOUND signature as infected");
  });
  await withClamAvStub("UNKNOWN COMMAND", async (port) => {
    const scanner = new ClamAvScanner({ host: "127.0.0.1", port, timeoutMs: 5_000 });
    const result = await scanner.scan({ filename: "odd.txt", mimeType: "text/plain", bytes: new TextEncoder().encode("x") });
    assert(result.status === "error", "an unexpected ClamAV reply is an error, never a pass");
  });

  console.log("S3-compatible adapter (SigV4)");
  await withS3Stub(async (stub) => {
    const s3 = new S3ObjectStorage({
      endpoint: stub.url,
      bucket: "artifacts",
      region: "eu-west-1",
      accessKeyId: "AKIDTEST",
      secretAccessKey: "secret-test-key",
      forcePathStyle: true,
      fetchImpl: fetch,
    });
    await s3.putObject("org/1/artifacts/abc", new Uint8Array([1, 2, 3]), "application/pdf");
    const put = stub.requests[0];
    assert(put.method === "PUT" && put.url?.includes("/artifacts/org/1/artifacts/abc") === true, "S3 PUT targets the path-style bucket key");
    assert(String(put.headers.authorization ?? "").startsWith("AWS4-HMAC-SHA256 Credential=AKIDTEST/"), "S3 PUT carries a SigV4 authorization header");
    assert(String(put.headers.authorization ?? "").includes("/eu-west-1/s3/aws4_request"), "S3 signing uses the configured region and service scope");
    assert(String(put.headers["x-amz-content-sha256"] ?? "").length === 64, "S3 signing includes the payload hash");
    assert(!put.url.includes("secret-test-key") && !put.url.includes("AKIDTEST"), "S3 credentials never appear in the URL");
    const read = await s3.getObject("org/1/artifacts/abc");
    assert(read !== null && Buffer.from(read.body).toString() === stub.object.toString(), "S3 GET returns the stored object");
    await s3.deleteObject("org/1/artifacts/abc");
    assert(stub.requests.some((request) => request.method === "DELETE"), "S3 DELETE is issued");
    const missing = await s3.getObject("org/1/artifacts/missing");
    assert(missing === null, "a missing S3 object reads as null");
  });
  const signed = signS3Request(
    { endpoint: "http://127.0.0.1:9000", bucket: "b", region: "us-east-1", accessKeyId: "AK", secretAccessKey: "SK", forcePathStyle: true },
    "PUT",
    "a/b c.txt",
    new Uint8Array(),
  );
  assert(signed.url.includes("a/b%20c.txt") === true, "S3 object keys are URI-encoded by path segment");

  console.log("Filesystem object store (shared local processes)");
  {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "pfe-object-store-"));
    try {
      const store = new FileSystemObjectStorage(root);
      const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff]);
      await store.putObject("org/1/question-assets/abc123", bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      const read = await store.getObject("org/1/question-assets/abc123");
      assert(read !== null && Buffer.from(read.body).equals(Buffer.from(bytes)), "the filesystem store round-trips binary bytes");
      equal(read?.contentType, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "the filesystem store keeps the content type");
      assert(fs.existsSync(path.join(root, "org/1/question-assets/abc123")), "objects are written under the configured directory");
      await store.putObject("org/1/question-assets/abc123", new Uint8Array([1]), "text/plain");
      const overwritten = await store.getObject("org/1/question-assets/abc123");
      assert(overwritten !== null && overwritten.body.length === 1, "a repeated content-addressed put is idempotent and replaces atomically");
      assert(await store.getObject("org/1/question-assets/missing") === null, "a missing filesystem object reads as null");
      let traversal = false;
      try {
        await store.getObject("../../etc/passwd");
      } catch {
        traversal = true;
      }
      assert(traversal, "a traversal key is refused");
      await store.deleteObject("org/1/question-assets/abc123");
      assert(await store.getObject("org/1/question-assets/abc123") === null, "delete removes the object");
      const previousMode = process.env.OBJECT_STORAGE;
      const previousDir = process.env.OBJECT_STORAGE_DIR;
      try {
        process.env.OBJECT_STORAGE = "filesystem";
        process.env.OBJECT_STORAGE_DIR = root;
        const config = getObjectStorageConfig();
        assert(config.mode === "filesystem" && config.directory === path.resolve(root), "OBJECT_STORAGE=filesystem resolves the configured directory");
      } finally {
        if (previousMode === undefined) delete process.env.OBJECT_STORAGE; else process.env.OBJECT_STORAGE = previousMode;
        if (previousDir === undefined) delete process.env.OBJECT_STORAGE_DIR; else process.env.OBJECT_STORAGE_DIR = previousDir;
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }

  console.log("Signed download URLs");
  const artifactUrl = createArtifactDownloadUrl(42, 7, { ttlSeconds: 300 });
  assert(artifactUrl.url.includes("sig=") && artifactUrl.url.includes("org=7"), "a signed URL carries the artifact, Organization and signature");
  assert(!artifactUrl.url.includes("secret") && !artifactUrl.url.includes("ARTIFACT_URL_SECRET"), "a signed URL never contains the signing secret");
  assert(verifyArtifactDownloadUrl(42, "7", new URL(artifactUrl.url, BASE).searchParams.get("expires"), new URL(artifactUrl.url, BASE).searchParams.get("sig")).ok === true, "a fresh signed URL verifies");
  const wrongOrg = verifyArtifactDownloadUrl(42, "8", new URL(artifactUrl.url, BASE).searchParams.get("expires"), new URL(artifactUrl.url, BASE).searchParams.get("sig"));
  assert(wrongOrg.ok === false && wrongOrg.code === "BAD_SIGNATURE", "a changed Organization breaks the signature");
  const tampered = verifyArtifactDownloadUrl(43, "7", new URL(artifactUrl.url, BASE).searchParams.get("expires"), new URL(artifactUrl.url, BASE).searchParams.get("sig"));
  assert(tampered.ok === false && tampered.code === "BAD_SIGNATURE", "a changed Artifact id breaks the signature");
  const expired = createArtifactDownloadUrl(42, 7, { ttlSeconds: 1, now: Date.now() - 10_000 });
  const expiredCheck = verifyArtifactDownloadUrl(42, "7", new URL(expired.url, BASE).searchParams.get("expires"), new URL(expired.url, BASE).searchParams.get("sig"));
  assert(expiredCheck.ok === false && expiredCheck.code === "EXPIRED", "an expired signed URL is refused");

  console.log("Engine upload path and events");
  const clock = { now: Date.parse("2026-03-02T09:00:00.000Z"), clock(): string { return new Date(this.now).toISOString(); } };
  const employee = salesEmployees[0];
  const engineRunner = offlineRunner();
  const session = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: employee.id },
    { clock: () => clock.clock(), conversationAgentRunner: engineRunner },
  );
  clock.now += 5_000;
  await submitTurn(
    organizationId,
    session.id,
    { examineeInput: "Draft the brief.", clientRequestId: "storage-turn-1" },
    { clock: () => clock.clock(), conversationAgentRunner: engineRunner },
  );
  const firstUpload = await recordArtifact(
    organizationId,
    session.id,
    { filename: "brief.pdf", declaredMimeType: "application/pdf", bytes: pdfBytes("one") },
    { clock: () => clock.clock(), objectStorage: storage, malwareScanner: deterministic },
  );
  assert(firstUpload.id > 0 && firstUpload.scanStatus === "clean" && firstUpload.kind === "submission", "the engine records a clean Artifact");
  assert(firstUpload.contentHash.length === 64 && firstUpload.storageKey.includes(firstUpload.contentHash), "the Artifact is content-addressed");
  assert((await storage.getObject(firstUpload.storageKey)) !== null, "the object bytes are in storage");
  const artifactsAfterFirst = await listSessionArtifacts(organizationId, session.id);
  assert(artifactsAfterFirst.length === 1, "the Artifact is in the Session projection");
  const uploadEvents = await getSessionEvents(organizationId, session.id);
  assert(
    uploadEvents.some((event) => event.kind === "artifact_added" && event.payload.artifact !== undefined),
    "the upload is recorded as an artifact_added Event",
  );
  assert(verifyEventChain(uploadEvents).ok, "the Event chain still verifies after an upload");

  const duplicate = await recordArtifact(
    organizationId,
    session.id,
    { filename: "brief-copy.pdf", declaredMimeType: "application/pdf", bytes: pdfBytes("one") },
    { clock: () => clock.clock(), objectStorage: storage, malwareScanner: deterministic },
  );
  assert(duplicate.id === firstUpload.id, "identical bytes in the same Session are deduplicated");
  assert((await listSessionArtifacts(organizationId, session.id)).length === 1, "deduplication adds no Artifact row");

  await expectEngineError(
    "ARTIFACT_SCAN_BLOCKED",
    () =>
      recordArtifact(
        organizationId,
        session.id,
        { filename: "eicar.txt", declaredMimeType: "text/plain", bytes: eicar },
        { clock: () => clock.clock(), objectStorage: storage, malwareScanner: deterministic },
      ),
    "an infected upload is blocked",
  );
  await expectEngineError(
    "ARTIFACT_SCAN_FAILED",
    () =>
      recordArtifact(
        organizationId,
        session.id,
        { filename: "scanner-error.txt", declaredMimeType: "text/plain", bytes: new TextEncoder().encode("hello") },
        { clock: () => clock.clock(), objectStorage: storage, malwareScanner: deterministic },
      ),
    "an unscannable upload is rejected",
  );
  assert((await listSessionArtifacts(organizationId, session.id)).length === 1, "rejected uploads are never recorded");

  console.log("HTTP upload, listing and download");
  const httpEmployee = await createExaminee(
    organizationId,
    adminIdentity.userId,
    salesFunctionId,
    "Storage HTTP Examinee",
    "storage-http@northstar-demo.com",
  );
  const httpCookie = (await createSessionCookie(httpEmployee)).header;
  const startResponse = await startSessionRoute(
    jsonRequest(httpCookie, "/api/sessions", { questionKey: question.key }),
  );
  const startBody = await body<{ ok: boolean; session: { id: number } }>(startResponse);
  const httpSessionId = startBody.session.id;
  assert(startResponse.status === 201, "HTTP: an employee starts a Conversation Session for Artifacts");

  const unauthUpload = await uploadRoute(uploadRequest(null, httpSessionId, pdfFile("unauth")), {
    params: Promise.resolve({ id: String(httpSessionId) }),
  });
  assert(unauthUpload.status === 401, "HTTP: an unauthenticated upload is rejected");

  const pdfUpload = await uploadRoute(uploadRequest(httpCookie, httpSessionId, pdfFile("http-one", "http-brief.pdf")), {
    params: Promise.resolve({ id: String(httpSessionId) }),
  });
  const pdfBody = await body<{ ok: boolean; artifacts: { id: number; filename: string; downloadUrl: string }[] }>(pdfUpload);
  assert(pdfUpload.status === 201 && pdfBody.ok && pdfBody.artifacts.length === 1, "HTTP: a valid multipart upload is accepted");
  const httpArtifact = pdfBody.artifacts[0];
  const downloadUrl = httpArtifact.downloadUrl;

  const download = await downloadRoute(getRequest(null, downloadUrl), {
    params: Promise.resolve({ id: String(httpArtifact.id) }),
  });
  const downloadedBytes = new Uint8Array(await download.arrayBuffer());
  assert(download.status === 200, "HTTP: a valid signed URL streams the file without a session cookie");
  equal(Buffer.from(downloadedBytes).toString("utf8"), Buffer.from(pdfBytes("http-one")).toString("utf8"), "HTTP: the downloaded bytes are the uploaded bytes");
  assert(download.headers.get("content-type") === "application/pdf", "HTTP: the download preserves the MIME type");
  assert(String(download.headers.get("content-disposition") ?? "").includes("http-brief.pdf"), "HTTP: the download is an artifact with the original filename");

  const tamperedDownload = await downloadRoute(getRequest(null, downloadUrl.replace(/sig=([0-9a-f])/, (match, hex: string) => `sig=${hex === "a" ? "b" : "a"}`)), {
    params: Promise.resolve({ id: String(httpArtifact.id) }),
  });
  assert(tamperedDownload.status === 403, "HTTP: a tampered download signature is refused");
  const expiredUrl = createArtifactDownloadUrl(httpArtifact.id, organizationId, { ttlSeconds: 1, now: Date.now() - 10_000 }).url;
  const expiredDownload = await downloadRoute(getRequest(null, expiredUrl), {
    params: Promise.resolve({ id: String(httpArtifact.id) }),
  });
  assert(expiredDownload.status === 403, "HTTP: an expired download link is refused");

  const listResponse = await listArtifactsRoute(getRequest(httpCookie, `/api/sessions/${httpSessionId}/artifacts`), {
    params: Promise.resolve({ id: String(httpSessionId) }),
  });
  const listBody = await body<{ ok: boolean; artifacts: { id: number; downloadUrl: string }[] }>(listResponse);
  assert(listResponse.status === 200 && listBody.artifacts.length === 1 && listBody.artifacts[0].downloadUrl.includes("sig="), "HTTP: listing a Session's Artifacts returns signed URLs");
  const adminList = await listArtifactsRoute(getRequest(adminCookie, `/api/sessions/${httpSessionId}/artifacts`), {
    params: Promise.resolve({ id: String(httpSessionId) }),
  });
  assert(adminList.status === 200, "HTTP: an admin may list an Organization Session's Artifacts");

  const wrongType = await uploadRoute(uploadRequest(httpCookie, httpSessionId, textFile("payload.exe", "MZ", "application/octet-stream")), {
    params: Promise.resolve({ id: String(httpSessionId) }),
  });
  const wrongTypeBody = await body<{ code: string }>(wrongType);
  assert(wrongType.status === 422 && wrongTypeBody.code === "ARTIFACT_TYPE_REJECTED", "HTTP: an unsupported file type is rejected with a code");
  const infected = await uploadRoute(uploadRequest(httpCookie, httpSessionId, textFile("eicar.txt", Buffer.from(eicar).toString("latin1"))), {
    params: Promise.resolve({ id: String(httpSessionId) }),
  });
  const infectedBody = await body<{ code: string }>(infected);
  assert(infected.status === 422 && infectedBody.code === "ARTIFACT_SCAN_BLOCKED", "HTTP: an infected upload is blocked with a code");
  const scanError = await uploadRoute(uploadRequest(httpCookie, httpSessionId, textFile("scanner-error.txt", "hello")), {
    params: Promise.resolve({ id: String(httpSessionId) }),
  });
  const scanErrorBody = await body<{ code: string }>(scanError);
  assert(scanError.status === 422 && scanErrorBody.code === "ARTIFACT_SCAN_FAILED", "HTTP: an unscannable upload is rejected with a code");
  const oversize = await uploadRoute(
    uploadRequest(httpCookie, httpSessionId, new File([new Uint8Array(limits.maxFileBytes + 1) as unknown as BlobPart], "huge.txt", { type: "text/plain" })),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  const oversizeBody = await body<{ code: string }>(oversize);
  assert(oversize.status === 413 && oversizeBody.code === "ARTIFACT_TOO_LARGE", "HTTP: an oversize upload is rejected with a code");

  console.log("Submission Artifacts and finish rule");
  const foreignEmployee = await createExaminee(
    organizationId,
    adminIdentity.userId,
    salesFunctionId,
    "Storage Foreign Examinee",
    "storage-foreign@northstar-demo.com",
  );
  const foreignCookie = (await createSessionCookie(foreignEmployee)).header;
  const foreignUpload = await uploadRoute(uploadRequest(foreignCookie, httpSessionId, pdfFile("foreign")), {
    params: Promise.resolve({ id: String(httpSessionId) }),
  });
  assert(foreignUpload.status === 403, "HTTP: a colleague cannot upload to another employee's Session");

  const unknownArtifact = await submissionRoute(
    jsonRequest(httpCookie, `/api/sessions/${httpSessionId}/submission`, { text: "", artifactIds: [999_999] }, "PUT"),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  assert(unknownArtifact.status === 422, "HTTP: attaching an unknown Artifact id is rejected");
  const attach = await submissionRoute(
    jsonRequest(httpCookie, `/api/sessions/${httpSessionId}/submission`, { text: "", artifactIds: [httpArtifact.id] }, "PUT"),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  const attachBody = await body<{ ok: boolean; session: { submission: { artifactIds: number[] } } }>(attach);
  assert(attach.status === 200 && attachBody.session.submission.artifactIds.includes(httpArtifact.id), "HTTP: a clean Artifact attaches to the Submission");
  const detach = await submissionRoute(
    jsonRequest(httpCookie, `/api/sessions/${httpSessionId}/submission`, { text: "", artifactIds: [] }, "PUT"),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  const detachBody = await body<{ ok: boolean; session: { submission: { artifactIds: number[] } } }>(detach);
  assert(detach.status === 200 && detachBody.session.submission.artifactIds.length === 0, "HTTP: an attached Artifact can be removed before finish");
  const replace = await submissionRoute(
    jsonRequest(httpCookie, `/api/sessions/${httpSessionId}/submission`, { text: "", artifactIds: [httpArtifact.id] }, "PUT"),
    { params: Promise.resolve({ id: String(httpSessionId) }) },
  );
  const replaceBody = await body<{ ok: boolean; session: { submission: { artifactIds: number[] } } }>(replace);
  assert(replace.status === 200 && replaceBody.session.submission.artifactIds.includes(httpArtifact.id), "HTTP: a removed Artifact can be attached again before finish");

  // The HTTP session used the default (real) provider for its Turn; add one via
  // the engine with the offline runner so the session has an active path.
  const httpSessionState = await getSession(organizationId, httpSessionId);
  assert(httpSessionState.status === "active", "the HTTP Session is still active after the uploads");
  await submitTurn(
    organizationId,
    httpSessionId,
    { examineeInput: "Now finish the brief.", clientRequestId: "storage-http-turn" },
    { clock: () => clock.clock(), conversationAgentRunner: engineRunner },
  );
  const finishResponse = await finishRoute(jsonRequest(httpCookie, `/api/sessions/${httpSessionId}/finish`, {}), {
    params: Promise.resolve({ id: String(httpSessionId) }),
  });
  const finishBody = await body<{ ok: boolean; session: { status: string; attempt: { status: string } | null } }>(finishResponse);
  // The seeded Conversation is instrumented (ADR-0036), so a file-only Submission
  // finishes into a `scoring` Attempt awaiting the queued protocol v3 judge.
  assert(finishResponse.status === 200 && finishBody.session.attempt?.status === "scoring", "HTTP: a file-only Submission satisfies the finish rule and stores a scoring Attempt");
  const evidenceProjection = await getSessionProjectionSnapshot(organizationId, httpSessionId);
  const evidence = JSON.parse(evidenceProjection.attempt?.evidenceJson ?? "null") as {
    artifactIds: number[];
    submission: { artifactIds: number[] } | null;
  } | null;
  assert(evidence?.submission?.artifactIds.includes(httpArtifact.id) === true, "the Attempt evidence keeps the Submission Artifacts");
  assert(evidence?.artifactIds.includes(httpArtifact.id) === true, "the Attempt evidence records the Session artifacts");

  console.log("Count cap, content addressing across Sessions, G3");
  const capEmployee = salesEmployees[3];
  const capSession = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: capEmployee.id },
    { clock: () => clock.clock(), conversationAgentRunner: engineRunner },
  );
  const capSeams = { clock: () => clock.clock(), objectStorage: storage, malwareScanner: deterministic };
  for (let index = 0; index < limits.maxFilesPerSubmission; index += 1) {
    await recordArtifact(
      organizationId,
      capSession.id,
      { filename: `cap-${index}.pdf`, declaredMimeType: "application/pdf", bytes: pdfBytes(`cap-${index}`) },
      capSeams,
    );
  }
  await expectEngineError(
    "ARTIFACT_LIMIT_REACHED",
    () =>
      recordArtifact(
        organizationId,
        capSession.id,
        { filename: "overflow.pdf", declaredMimeType: "application/pdf", bytes: pdfBytes("overflow") },
        capSeams,
      ),
    "the per-Submission file cap rejects one more upload",
  );

  const otherEmployee = salesEmployees[4];
  const otherSession = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId: otherEmployee.id },
    { clock: () => clock.clock(), conversationAgentRunner: engineRunner },
  );
  const crossUpload = await recordArtifact(
    organizationId,
    otherSession.id,
    { filename: "brief.pdf", declaredMimeType: "application/pdf", bytes: pdfBytes("one") },
    capSeams,
  );
  assert(crossUpload.id !== firstUpload.id, "identical bytes in another Session are a distinct Artifact row");
  assert(crossUpload.storageKey === firstUpload.storageKey, "identical bytes share one content-addressed storage object");

  const beforeRebuild = await getSessionProjectionSnapshot(organizationId, session.id);
  const rebuilt = await rebuildSessionProjections(organizationId, session.id);
  equal(
    rebuilt.artifacts.map((artifact) => artifact.id),
    beforeRebuild.artifacts.map((artifact) => artifact.id),
    "G3: the Artifact projection rebuilds from the Event log",
  );
  equal(rebuilt.artifacts.map((artifact) => artifact.contentHash), beforeRebuild.artifacts.map((artifact) => artifact.contentHash), "G3: content hashes survive the rebuild");
  assert(verifyEventChain(await getSessionEvents(organizationId, session.id)).ok, "G3: the Artifact Event chain still verifies");

  // Clean up the singleton state so a later suite in the same process is unaffected.
  resetObjectStorageForTests();
  resetMalwareScannerForTests();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

async function expectEngineError(code: string, run: () => Promise<unknown>, message: string): Promise<void> {
  try {
    await run();
    assert(false, message);
  } catch (error) {
    const engineError = error as { code?: string };
    if (engineError.code === code) {
      assert(true, message);
      return;
    }
    assert(false, `${message} (threw ${engineError.code ?? (error as Error).message})`);
  }
}

void (async () => {
  try {
    await main();
  } catch (error) {
    console.error(`\n✗ ${error instanceof Error ? error.stack ?? error.message : error}`);
    process.exitCode = 1;
  } finally {
    await closeQueueClient().catch(() => undefined);
  await closeDb();
  }
})();
