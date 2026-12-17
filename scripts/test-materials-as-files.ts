/**
 * Text Materials authored as real Question Assets (#285, materials-as-files).
 *
 * The focused offline gate for the authored-text path, proving against real
 * Postgres with an in-memory object store:
 *
 * - the shared file-name rules: only `.txt`, `.md` and `.csv`, no path characters,
 *   no empty stem, and the File type / extension stay in step;
 * - the route's boundary: authentication, CSRF, JSON parsing, the deployment flag,
 *   Question type, the upload size limit and the typed validation codes;
 * - the pipeline: the same malware scan and extraction as an upload, fail closed on
 *   infected content and on a scanner error, content-addressed bytes in object
 *   storage, and an immutable `question_assets` row;
 * - prompt parity: the same bytes authored or uploaded produce the same extracted
 *   text, the same `--- File: name (mime) ---` block and the same `{{materials}}` /
 *   `{{<title>}}` values, so the Agent-facing identifier contract is unchanged;
 * - the editor's Material Item shape: `kind: "file"` with the Asset id and the two
 *   channels (Allow download off by default, #389), never a new Material kind;
 * - legacy inline text Material Items still load, render and save alongside an
 *   authored file.
 *
 * No provider key, network, token spend or object-store credentials are needed: the
 * object store is the in-memory adapter. The database is reset with `DROP SCHEMA
 * public CASCADE`, so the target must end in `_test`.
 *
 * Run with: npm run test:materials-files
 */
import { POST as textMaterialRoute } from "../src/app/api/admin/questions/[key]/materials/text/route";
import { POST as materialUploadRoute } from "../src/app/api/admin/questions/[key]/materials/assets/route";
import { PUT as configurationRoute } from "../src/app/api/admin/questions/[key]/configuration/route";
import { POST as replaceTextMaterialRoute } from "../src/app/api/admin/questions/[key]/materials/text/replace/route";
import { GET as assetDownloadRoute } from "../src/app/api/question-assets/[id]/download/route";
import { verifyQuestionAssetDownloadUrl } from "../src/lib/artifact-url";
import { ensureAdminIdentity, type AuthIdentity } from "../src/lib/auth/identity";
import { loadAuthRuntimeConfig } from "../src/lib/auth/runtime";
import { createSessionCookie } from "../src/lib/auth/session";
import { closeDb, getDb } from "../src/lib/db/client";
import { runMigrations } from "../src/lib/db/migrate";
import { organizations } from "../src/lib/db/schema";
import { extractDocument } from "../src/lib/extraction";
import { sha256Bytes } from "../src/lib/hash";
import {
  AUTHORED_TEXT_MATERIAL_FILE_TYPE_OPTIONS,
  authoredTextMaterialFileType,
  authoredTextMaterialFilenameError,
  authoredTextMaterialMimeType,
  authoredTextMaterialTitleFromFilename,
  replaceAuthoredTextMaterialExtension,
} from "../src/lib/material-authoring";
import {
  DEFAULT_MATERIAL_DISCLOSURE,
  agentMaterialBlock,
  agentMaterialText,
  conversationTemplateValues,
  materialTitleError,
} from "../src/lib/material-items";
import { defaultWeights } from "../src/lib/question-config";
import { normaliseMaterialItems } from "../src/lib/question-configuration";
import { closeQueueClient } from "../src/lib/queue/client";
import {
  createQuestion,
  getQuestionAsset,
  getQuestionByKey,
  insertFunction,
  listQuestionAssets,
  listQuestionConfigurations,
} from "../src/lib/repository";
import { getObjectStorage, resetObjectStorageForTests } from "../src/lib/storage";
import {
  HARNESS_LIMIT_DEFAULTS,
  type MaterialItem,
  type QuestionAssetRecord,
  type QuestionConfigurationDocument,
  type QuestionRecord,
} from "../src/lib/types";
import { suite, assert, equal, resetTestDatabase } from "../tests/harness/index";

suite("materials-files", async () => {

const BASE = "http://127.0.0.1:3100";
const EVIL_ORIGIN = "https://evil.example";
const KEY = "operations-fix-prioritisation-evidence";
const OPEN_ENDED_KEY = "finance-vendor-invoice-audit";
const MCQ_KEY = "mcq-materials-probe";
const LEGACY_KEY = "operations-fix-prioritisation-evidence-legacy";


async function body<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

interface TextMaterialPayload {
  title: string;
  filename: string;
  content: string;
  disclosure?: {
    shownToExaminee?: boolean;
    inAgentContext?: boolean;
    downloadable?: boolean;
    forwardable?: boolean;
  };
}

function textMaterialRequest(
  cookie: string | null,
  key: string,
  payload: TextMaterialPayload | string,
  options: { origin?: string | null; contentType?: string } = {},
): Request {
  const headers: Record<string, string> = {
    "content-type": options.contentType ?? "application/json",
  };
  if (cookie) headers.cookie = cookie;
  const origin = options.origin === undefined ? BASE : options.origin;
  if (origin !== null) headers.origin = origin;
  return new Request(`${BASE}/api/admin/questions/${key}/materials/text`, {
    method: "POST",
    headers,
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  });
}

async function authorTextMaterial(
  cookie: string | null,
  key: string,
  payload: TextMaterialPayload | string,
  options: { origin?: string | null; contentType?: string } = {},
): Promise<Response> {
  return textMaterialRoute(textMaterialRequest(cookie, key, payload, options), {
    params: Promise.resolve({ key }),
  });
}

interface TextMaterialResponse {
  ok?: boolean;
  error?: string;
  code?: string;
  asset?: QuestionAssetRecord;
  material?: Pick<MaterialItem, "kind" | "title" | "assetId" | "disclosure">;
  downloadUrl?: string;
}

function multipartRequest(cookie: string | null, key: string, filename: string, mimeType: string, bytes: Uint8Array): Request {
  const form = new FormData();
  const copy = new Uint8Array(bytes);
  form.append("file", new File([copy.buffer], filename, { type: mimeType }));
  return new Request(`${BASE}/api/admin/questions/${key}/materials/assets`, {
    method: "POST",
    headers: { origin: BASE, cookie: cookie ?? "" },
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
  return materialUploadRoute(multipartRequest(cookie, key, filename, mimeType, bytes), {
    params: Promise.resolve({ key }),
  });
}

/**
 * #301: the compose stack interpolates `ARTIFACT_URL_SECRET: ${ARTIFACT_URL_SECRET:-}`,
 * so a deployment that sets only AUTH_SECRET hands the process an *empty* variable.
 * An empty value must fall back to AUTH_SECRET — treating it as a present-but-blank
 * secret made every Material upload return 500 after the Asset was already recorded.
 */
async function testEmptyArtifactSecretFallsBack(adminCookie: string, key: string): Promise<void> {
  console.log("An empty ARTIFACT_URL_SECRET falls back to AUTH_SECRET (#301)");
  const previousArtifactSecret = process.env.ARTIFACT_URL_SECRET;
  const previousAuthSecret = process.env.AUTH_SECRET;
  // Pin AUTH_SECRET to the secret already in force so the minted admin cookie still
  // verifies while the signing secret is exercised.
  process.env.AUTH_SECRET = loadAuthRuntimeConfig().secret;
  process.env.ARTIFACT_URL_SECRET = "";
  try {
    const probe = utf8("# Fallback probe\n\nA deployment configured with only AUTH_SECRET.\n");
    const response = await uploadMaterial(adminCookie, key, "fallback-secret-probe.md", "text/markdown", probe);
    equal(response.status, 201, "the upload succeeds when only AUTH_SECRET is configured");
    const payload = await body<{ asset?: QuestionAssetRecord; downloadUrl?: string }>(response);
    if (payload.asset === undefined) throw new Error("the fallback probe returned no Asset");
    const link = new URL(payload.downloadUrl ?? "", BASE).searchParams;
    assert((payload.downloadUrl ?? "").includes("sig="), "the response carries a signed Asset link");
    assert(
      verifyQuestionAssetDownloadUrl(payload.asset.id, link.get("org") ?? "", link.get("expires"), link.get("sig")).ok,
      "the fallback-signed link verifies",
    );
  } finally {
    if (previousArtifactSecret === undefined) delete process.env.ARTIFACT_URL_SECRET;
    else process.env.ARTIFACT_URL_SECRET = previousArtifactSecret;
    if (previousAuthSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = previousAuthSecret;
  }
}

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function fileItem(asset: QuestionAssetRecord, title: string, overrides: Partial<MaterialItem> = {}): MaterialItem {
  return {
    id: `file-${asset.id}`,
    kind: "file",
    title,
    assetId: asset.id,
    disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE },
    ...overrides,
  };
}

function testAuthoringRules(): void {
  console.log("Authored file-name and title rules");
  equal(authoredTextMaterialFileType("utilisation-brief.md"), "md", "a .md file name declares Markdown");
  equal(authoredTextMaterialFileType("UTILISATION.CSV"), "csv", "the extension is matched case-insensitively");
  equal(authoredTextMaterialFileType("utilisation.pdf"), null, "a non-text extension is not an authored file");
  equal(authoredTextMaterialMimeType("notes.txt"), "text/plain", "TXT maps to text/plain");
  equal(authoredTextMaterialMimeType("notes.md"), "text/markdown", "MD maps to text/markdown");
  equal(authoredTextMaterialMimeType("notes.csv"), "text/csv", "CSV maps to text/csv");
  equal(authoredTextMaterialFilenameError("utilisation-brief.md"), null, "a plain .md name is accepted");
  assert(
    (authoredTextMaterialFilenameError("") ?? "").includes("Enter a file name"),
    "an empty file name is refused",
  );
  assert(
    (authoredTextMaterialFilenameError("brief.pdf") ?? "").includes(".txt, .md or .csv"),
    "a non-text extension is refused with the accepted extensions",
  );
  assert(
    (authoredTextMaterialFilenameError("../brief.md") ?? "").includes('cannot contain "/"'),
    "a path separator is refused instead of being silently stripped",
  );
  assert(
    (authoredTextMaterialFilenameError("notes\\brief.md") ?? "").includes('cannot contain "/"'),
    "a backslash path is refused",
  );
  assert(
    (authoredTextMaterialFilenameError(" brief.md") ?? "").includes("start or end with a space"),
    "surrounding whitespace is refused because the name is stored verbatim",
  );
  assert(
    (authoredTextMaterialFilenameError(".md") ?? "").includes("before the extension"),
    "a name with no stem is refused",
  );
  assert(
    (authoredTextMaterialFilenameError("notes.md", "csv") ?? "").includes(".csv"),
    "a name that disagrees with the File type is refused",
  );
  equal(
    replaceAuthoredTextMaterialExtension("utilisation-brief.md", "csv"),
    "utilisation-brief.csv",
    "changing the File type rewrites only the extension",
  );
  equal(
    replaceAuthoredTextMaterialExtension("notes", "md"),
    "notes.md",
    "changing the File type adds the extension when the name has none",
  );
  equal(
    authoredTextMaterialTitleFromFilename("utilisation-brief.md"),
    "Utilisation Brief",
    "the default Title humanises the file name",
  );
  equal(
    AUTHORED_TEXT_MATERIAL_FILE_TYPE_OPTIONS.map((option) => option.value),
    ["txt", "md", "csv"],
    "the File type select offers exactly TXT, MD and CSV",
  );
  assert(
    (materialTitleError([{ title: "materials" }], 0, "The text material") ?? "").includes("reserved"),
    "a reserved title is refused with the shared identifier rules",
  );
  assert(
    (materialTitleError([{ title: "Brief" }, { title: "Brief" }], 1, "The text material") ?? "").includes(
      "share the title",
    ),
    "two Materials cannot share a title identifier",
  );
}

async function testRouteBoundary(
  organizationId: number,
  adminCookie: string,
  question: QuestionRecord,
): Promise<void> {
  console.log("Text Material route boundary");
  const before = await listQuestionAssets(organizationId, question.id);

  const anonymous = await authorTextMaterial(null, KEY, {
    title: "Anonymous",
    filename: "anonymous.md",
    content: "Body",
  });
  assert(anonymous.status === 401, "authoring a text material requires an authenticated session");

  const crossSite = await authorTextMaterial(
    adminCookie,
    KEY,
    { title: "Cross site", filename: "cross-site.md", content: "Body" },
    { origin: EVIL_ORIGIN },
  );
  assert(crossSite.status === 403, "authoring a text material refuses a cross-site request (CSRF)");

  const wrongType = await authorTextMaterial(
    adminCookie,
    KEY,
    { title: "Wrong type", filename: "wrong-type.md", content: "Body" },
    { contentType: "text/plain" },
  );
  equal((await body<{ code: string }>(wrongType)).code, "INVALID_INPUT", "a non-JSON request is refused");

  const malformed = await authorTextMaterial(adminCookie, KEY, "{not json");
  equal((await body<{ code: string }>(malformed)).code, "INVALID_INPUT", "a malformed JSON body is refused");

  const badExtension = await authorTextMaterial(adminCookie, KEY, {
    title: "Bad extension",
    filename: "brief.pdf",
    content: "Body",
  });
  const badExtensionBody = await body<TextMaterialResponse>(badExtension);
  assert(
    badExtension.status === 422 && badExtensionBody.code === "MATERIAL_FILENAME_INVALID",
    "a non-text extension is refused by the route",
  );

  const pathName = await authorTextMaterial(adminCookie, KEY, {
    title: "Path name",
    filename: "../brief.md",
    content: "Body",
  });
  equal((await body<TextMaterialResponse>(pathName)).code, "MATERIAL_FILENAME_INVALID", "a path-like name is refused");

  const noTitle = await authorTextMaterial(adminCookie, KEY, { title: "   ", filename: "no-title.md", content: "Body" });
  equal((await body<TextMaterialResponse>(noTitle)).code, "MATERIAL_TITLE_INVALID", "an empty title is refused");

  const reservedTitle = await authorTextMaterial(adminCookie, KEY, {
    title: "materials",
    filename: "reserved.md",
    content: "Body",
  });
  equal(
    (await body<TextMaterialResponse>(reservedTitle)).code,
    "MATERIAL_TITLE_INVALID",
    "a reserved variable title is refused",
  );

  const emptyContent = await authorTextMaterial(adminCookie, KEY, {
    title: "Empty content",
    filename: "empty.md",
    content: "   \n  ",
  });
  equal(
    (await body<TextMaterialResponse>(emptyContent)).code,
    "MATERIAL_CONTENT_INVALID",
    "whitespace-only content is refused",
  );

  const nulContent = await authorTextMaterial(adminCookie, KEY, {
    title: "NUL content",
    filename: "nul.md",
    content: "before\u0000after",
  });
  equal((await body<TextMaterialResponse>(nulContent)).code, "MATERIAL_CONTENT_INVALID", "NUL content is refused");

  const badChannel = await authorTextMaterial(adminCookie, KEY, {
    title: "Bad channel",
    filename: "bad-channel.md",
    content: "Body",
    disclosure: { shownToExaminee: "yes" as unknown as boolean },
  });
  equal((await body<{ code: string }>(badChannel)).code, "INVALID_INPUT", "a non-boolean channel is refused");

  const missingQuestion = await authorTextMaterial(adminCookie, "no-such-question", {
    title: "Missing",
    filename: "missing.md",
    content: "Body",
  });
  assert(
    missingQuestion.status === 404 && (await body<TextMaterialResponse>(missingQuestion)).code === "QUESTION_NOT_FOUND",
    "an unknown Question is a 404",
  );

  const openEnded = await authorTextMaterial(adminCookie, OPEN_ENDED_KEY, {
    title: "Open ended",
    filename: "open-ended.md",
    content: "Body",
  });
  assert(openEnded.status === 201, "a Single prompt can author a Material (#321)");
  const multipleChoice = await authorTextMaterial(adminCookie, MCQ_KEY, {
    title: "Examinee note",
    filename: "examinee-note.md",
    content: "Body",
  });
  assert(
    multipleChoice.status === 422 &&
      (await body<TextMaterialResponse>(multipleChoice)).code === "MATERIALS_UNSUPPORTED",
    "a Multiple choice Question refuses authored text Materials (#421)",
  );
  const multipleChoiceFile = await uploadMaterial(
    adminCookie,
    MCQ_KEY,
    "examinee-note-upload.md",
    "text/markdown",
    utf8("# Examinee note"),
  );
  assert(
    multipleChoiceFile.status === 422 &&
      (await body<TextMaterialResponse>(multipleChoiceFile)).code === "MATERIALS_UNSUPPORTED",
    "a Multiple choice Question refuses Material file uploads (#421)",
  );

  const maxBytes = question.material?.harness.limits.maxFileBytes ?? HARNESS_LIMIT_DEFAULTS.maxFileBytes;
  const oversized = await authorTextMaterial(adminCookie, KEY, {
    title: "Oversized",
    filename: "oversized.md",
    content: "a".repeat(maxBytes + 1),
  });
  assert(
    oversized.status === 422 && (await body<TextMaterialResponse>(oversized)).code === "MATERIAL_TOO_LARGE",
    "the upload route's maxFileBytes limit applies to authored content",
  );

  await withFileCapabilities("false", async () => {
    const disabled = await authorTextMaterial(adminCookie, KEY, {
      title: "Disabled",
      filename: "disabled.md",
      content: "Body",
    });
    assert(
      disabled.status === 422 && (await body<TextMaterialResponse>(disabled)).code === "FILE_CAPABILITIES_DISABLED",
      "the FILE_CAPABILITIES_ENABLED flag gates authored text materials",
    );
  });

  const after = await listQuestionAssets(organizationId, question.id);
  equal(after.length, before.length, "every refusal leaves no Question Asset behind");
}

async function withFileCapabilities<T>(value: string, run: () => Promise<T>): Promise<T> {
  const previous = process.env.FILE_CAPABILITIES_ENABLED;
  process.env.FILE_CAPABILITIES_ENABLED = value;
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env.FILE_CAPABILITIES_ENABLED;
    else process.env.FILE_CAPABILITIES_ENABLED = previous;
  }
}

interface AuthoredMaterial {
  asset: QuestionAssetRecord;
  material: Pick<MaterialItem, "kind" | "title" | "assetId" | "disclosure">;
  downloadUrl: string;
}

async function authorOrThrow(
  cookie: string,
  key: string,
  payload: TextMaterialPayload,
  expectedStatus = 201,
): Promise<AuthoredMaterial> {
  const response = await authorTextMaterial(cookie, key, payload);
  const payloadBody = await body<TextMaterialResponse>(response);
  if (response.status !== expectedStatus || !payloadBody.ok || !payloadBody.asset || !payloadBody.material) {
    throw new Error(
      `Authoring "${payload.filename}" failed: ${response.status} ${payloadBody.code ?? ""} ${payloadBody.error ?? ""}`,
    );
  }
  return {
    asset: payloadBody.asset,
    material: payloadBody.material,
    downloadUrl: payloadBody.downloadUrl ?? "",
  };
}

async function testAuthoredAsset(
  organizationId: number,
  admin: AuthIdentity,
  adminCookie: string,
  question: QuestionRecord,
): Promise<{ markdown: AuthoredMaterial; csv: AuthoredMaterial; text: AuthoredMaterial }> {
  console.log("A text material becomes an immutable Question Asset");
  const markdownContent = [
    "# Utilisation brief",
    "",
    "The field team is 82% utilised this quarter, down from 88% in Q1.",
    "",
    "- Two engineers are below 70%: J. Chen (64%) and P. Novak (72%).",
    "- Do not share the internal billing rate with the client.",
  ].join("\n");
  const markdown = await authorOrThrow(adminCookie, KEY, {
    title: "Utilisation Brief",
    filename: "utilisation-brief.md",
    content: markdownContent,
    disclosure: { shownToExaminee: true, inAgentContext: true },
  });
  const markdownBytes = utf8(markdownContent);
  const directExtraction = await extractDocument({
    bytes: markdownBytes,
    mimeType: "text/markdown",
    filename: "utilisation-brief.md",
  });
  if (!directExtraction.ok) throw new Error(`fixture extraction failed: ${directExtraction.error}`);

  equal(markdown.asset.filename, "utilisation-brief.md", "the Asset keeps the authored file name");
  equal(markdown.asset.mimeType, "text/markdown", "the extension decides the stored MIME type");
  equal(markdown.asset.sizeBytes, markdownBytes.byteLength, "the Asset records the exact UTF-8 byte size");
  equal(markdown.asset.contentHash, sha256Bytes(markdownBytes), "the Asset is content-addressed by SHA-256");
  equal(markdown.asset.scanStatus, "clean", "the Asset records a clean scan status");
  equal(markdown.asset.createdByName, admin.name, "the Asset records who authored it");
  equal(markdown.asset.extractedText, directExtraction.document.text, "extraction runs through the shared port");
  equal(markdown.asset.extraction?.extractor, "utf8-passthrough", "the Asset records the passthrough extractor");
  equal(markdown.asset.extraction?.format, "markdown", "the Asset records the extracted format");
  assert(
    (markdown.asset.extractedText ?? "").includes("82% utilised") &&
      (markdown.asset.extractedText ?? "").startsWith("# Utilisation brief"),
    "the extracted text is the authored content",
  );
  equal(
    markdown.material,
    {
      kind: "file",
      title: "Utilisation Brief",
      assetId: markdown.asset.id,
      disclosure: { shownToExaminee: true, downloadable: false, forwardable: false, inAgentContext: true },
    },
    "the route returns a file Material Item with Allow download and Forwardable off by default (no new kind)",
  );
  assert(markdown.downloadUrl.includes("/api/question-assets/"), "the response carries a signed Asset link");

  const stored = await getQuestionAsset(organizationId, markdown.asset.id);
  equal(stored?.contentHash, markdown.asset.contentHash, "the immutable Asset row is readable Organization-scoped");
  const object = await getObjectStorage().getObject(markdown.asset.storageKey);
  equal(Array.from(object?.body ?? []), Array.from(markdownBytes), "the object store holds the authored bytes verbatim");

  const download = await assetDownloadRoute(
    new Request(`${BASE}${markdown.downloadUrl}`, { method: "GET" }),
    { params: Promise.resolve({ id: String(markdown.asset.id) }) },
  );
  equal(Array.from(new Uint8Array(await download.arrayBuffer())), Array.from(markdownBytes), "the signed download returns the authored bytes");
  assert(
    download.headers.get("content-disposition")?.includes("utilisation-brief.md") === true,
    "the download names the authored file",
  );

  console.log("TXT and CSV authored files");
  const csvContent = "account,arr,renewal\nCalder Health,1200000,2027-09-30\n";
  const csv = await authorOrThrow(adminCookie, KEY, {
    title: "Utilisation Data",
    filename: "utilisation.csv",
    content: csvContent,
    // #399: download-only — Allow download on, Forwardable off.
    disclosure: { downloadable: true },
  });
  equal(csv.asset.mimeType, "text/csv", "an authored CSV stores text/csv");
  equal(csv.asset.extraction?.format, "csv", "an authored CSV extracts as CSV");
  equal(csv.material.disclosure.shownToExaminee, true, "the default channels are both on");
  equal(csv.material.disclosure.inAgentContext, true, "the default item joins the Agent context");
  assert(
    csv.material.disclosure.downloadable === true && csv.material.disclosure.forwardable === false,
    "the authoring route stores Allow download on with Forwardable off, independently (#399)",
  );

  const textContent = "Account notes\n\nThe Calder renewal is verbal, not written.\n";
  const text = await authorOrThrow(adminCookie, KEY, {
    title: "Account Notes",
    filename: "account-notes.txt",
    content: textContent,
    // #399: attach-only — Forwardable on, Allow download left off.
    disclosure: { shownToExaminee: true, inAgentContext: false, forwardable: true },
  });
  equal(text.asset.mimeType, "text/plain", "an authored TXT stores text/plain");
  equal(text.asset.extraction?.format, "text", "an authored TXT extracts as text");
  equal(text.material.disclosure.inAgentContext, false, "Shared with agent off is kept on the item");
  assert(
    text.material.disclosure.downloadable === false && text.material.disclosure.forwardable === true,
    "the authoring route stores Forwardable on with Allow download off, independently (#399)",
  );

  return { markdown, csv, text };
}

async function testPromptParity(
  authored: { markdown: AuthoredMaterial; csv: AuthoredMaterial; text: AuthoredMaterial },
  adminCookie: string,
): Promise<void> {
  console.log("The Agent-facing identifier contract is unchanged");
  const content = "# Parity brief\n\nSame text, same bytes.\n";
  const bytes = utf8(content);
  const viaRoute = await authorOrThrow(adminCookie, KEY, {
    title: "Parity Brief",
    filename: "parity-brief.md",
    content,
  });
  const item = fileItem(viaRoute.asset, "Parity Brief");
  const block = agentMaterialBlock(item, [viaRoute.asset]);
  equal(
    block,
    `--- File: parity-brief.md (text/markdown) ---\n${viaRoute.asset.extractedText}`,
    "a text-authored file contributes its extracted text under the existing file header",
  );
  equal(agentMaterialText([item], [viaRoute.asset]), block, "{{materials}} injects the same block");
  equal(
    conversationTemplateValues("Question context", [item], [viaRoute.asset])["Parity Brief"],
    `--- Parity Brief ---\n${block}`,
    "{{<title>}} injects one Material under its title header",
  );
  equal(agentMaterialText([], []), "", "an empty Material list injects nothing");

  // The same bytes through the upload route resolve to the same immutable Asset,
  // so an authored file and an uploaded file are the same thing to the Agent.
  const uploaded = await uploadMaterial(adminCookie, KEY, "parity-brief.md", "text/markdown", bytes);
  const uploadedBody = await body<{ ok: boolean; asset: QuestionAssetRecord }>(uploaded);
  equal(uploadedBody.asset.id, viaRoute.asset.id, "the same bytes uploaded reuse the authored immutable Asset");
  equal(uploadedBody.asset.extractedText, viaRoute.asset.extractedText, "authored and uploaded extraction agree");
  equal(
    agentMaterialText([fileItem(uploadedBody.asset, "Parity Brief")], [uploadedBody.asset]),
    agentMaterialText([item], [viaRoute.asset]),
    "the authored file and the upload produce byte-identical {{materials}} output",
  );
  assert(
    (authored.markdown.asset.extractedText ?? "").includes("82% utilised") &&
      (authored.csv.asset.extractedText ?? "").includes("Calder Health") &&
      (authored.text.asset.extractedText ?? "").includes("verbal, not written"),
    "all three formats reach the Agent with their text",
  );
}

async function testIdempotencyAndCollisions(
  organizationId: number,
  question: QuestionRecord,
  adminCookie: string,
  markdown: AuthoredMaterial,
): Promise<void> {
  console.log("Idempotent re-authoring, file-name collisions and repeated content (#407)");
  const before = await listQuestionAssets(organizationId, question.id);
  const briefContent =
    "# Utilisation brief\n\nThe field team is 82% utilised this quarter, down from 88% in Q1.\n\n- Two engineers are below 70%: J. Chen (64%) and P. Novak (72%).\n- Do not share the internal billing rate with the client.";

  const sameAgain = await authorOrThrow(adminCookie, KEY, {
    title: "Utilisation Brief",
    filename: "utilisation-brief.md",
    content: briefContent,
  });
  equal(sameAgain.asset.id, markdown.asset.id, "the same name and content reuse the immutable Asset");
  equal(
    (await listQuestionAssets(organizationId, question.id)).length,
    before.length,
    "re-authoring the same file records no duplicate Asset",
  );

  const collision = await authorTextMaterial(adminCookie, KEY, {
    title: "Different content",
    filename: "utilisation-brief.md",
    content: "A different body under a taken file name.",
  });
  const collisionBody = await body<TextMaterialResponse>(collision);
  assert(
    collision.status === 409 && collisionBody.code === "MATERIAL_FILENAME_COLLISION",
    "a taken file name with different content is refused as a collision",
  );
  equal(
    (await listQuestionAssets(organizationId, question.id)).length,
    before.length,
    "a file-name collision never records an Asset",
  );

  const contentCopy = await authorOrThrow(adminCookie, KEY, {
    title: "Different name",
    filename: "utilisation-brief-copy.md",
    content: briefContent,
  });
  assert(
    contentCopy.asset.id !== markdown.asset.id,
    "the same content under a new file name records a separate immutable Asset (#407)",
  );
  equal(contentCopy.asset.filename, "utilisation-brief-copy.md", "the new Asset carries the new file name");
  equal(contentCopy.asset.contentHash, markdown.asset.contentHash, "the same bytes share a content hash");
  equal(
    contentCopy.asset.storageKey,
    markdown.asset.storageKey,
    "the same bytes share the content-addressed storage object",
  );
  const copyDownload = await assetDownloadRoute(
    new Request(`${BASE}${contentCopy.downloadUrl}`, { method: "GET" }),
    { params: Promise.resolve({ id: String(contentCopy.asset.id) }) },
  );
  equal(copyDownload.status, 200, "the repeated-content Asset streams its bytes through its own signed link");
  equal(
    Array.from(new Uint8Array(await copyDownload.arrayBuffer())),
    Array.from(utf8(briefContent)),
    "the repeated-content Asset returns the same bytes",
  );
  assert(
    copyDownload.headers.get("content-disposition")?.includes("utilisation-brief-copy.md") === true,
    "the repeated-content Asset downloads under its new file name",
  );
  equal(
    (await listQuestionAssets(organizationId, question.id)).length,
    before.length + 1,
    "the repeated-content Asset is one new row",
  );

  const unchanged = await getQuestionAsset(organizationId, markdown.asset.id);
  equal(unchanged?.contentHash, markdown.asset.contentHash, "the earlier Asset is never rewritten");
  equal(unchanged?.filename, "utilisation-brief.md", "the earlier Asset keeps its own file name");
}

async function testRepeatedContentUploads(organizationId: number, adminCookie: string): Promise<void> {
  console.log("Repeated content through upload and across Question Types (#407)");
  const bytes = utf8("# Uploaded brief\n\nThe same bytes, a different file name.\n");
  const first = await uploadMaterial(adminCookie, KEY, "uploaded-brief.md", "text/markdown", bytes);
  const firstBody = await body<{ ok: boolean; asset: QuestionAssetRecord; downloadUrl: string }>(first);
  assert(first.status === 201 && firstBody.ok, "the first upload records a Material Asset");
  const copy = await uploadMaterial(adminCookie, KEY, "uploaded-brief-copy.md", "text/markdown", bytes);
  const copyBody = await body<{ ok: boolean; asset: QuestionAssetRecord; downloadUrl: string }>(copy);
  assert(copy.status === 201 && copyBody.ok, "the same bytes under a new file name upload successfully");
  assert(copyBody.asset.id !== firstBody.asset.id, "the new file name records a distinct immutable Asset");
  equal(copyBody.asset.filename, "uploaded-brief-copy.md", "the new Asset carries the new file name");
  equal(copyBody.asset.contentHash, firstBody.asset.contentHash, "the same bytes share a content hash");
  equal(copyBody.asset.storageKey, firstBody.asset.storageKey, "the same bytes share the content-addressed object");
  equal(copyBody.asset.extractedText, firstBody.asset.extractedText, "the same bytes extract the same text");
  const copyAgain = await uploadMaterial(adminCookie, KEY, "uploaded-brief-copy.md", "text/markdown", bytes);
  const copyAgainBody = await body<{ asset: QuestionAssetRecord }>(copyAgain);
  equal(copyAgainBody.asset.id, copyBody.asset.id, "the same file name and bytes stay idempotent");

  const download = await assetDownloadRoute(
    new Request(`${BASE}${copyBody.downloadUrl}`, { method: "GET" }),
    { params: Promise.resolve({ id: String(copyBody.asset.id) }) },
  );
  equal(download.status, 200, "the copied Asset downloads through its own signed link");
  equal(
    Array.from(new Uint8Array(await download.arrayBuffer())),
    Array.from(bytes),
    "the copied Asset streams the same bytes",
  );
  assert(
    download.headers.get("content-disposition")?.includes("uploaded-brief-copy.md") === true,
    "the copied Asset download names the new file",
  );

  // Single prompt: authored text and upload both accept repeated content.
  const singleContent = "# Single brief\n\nThe same bytes across Single prompt file names.\n";
  const singleBytes = utf8(singleContent);
  const singleOne = await authorOrThrow(adminCookie, OPEN_ENDED_KEY, {
    title: "Single Brief",
    filename: "single-brief.md",
    content: singleContent,
  });
  const singleCopy = await authorOrThrow(adminCookie, OPEN_ENDED_KEY, {
    title: "Single Brief Copy",
    filename: "single-brief-copy.md",
    content: singleContent,
  });
  assert(
    singleCopy.asset.id !== singleOne.asset.id,
    "a Single prompt authors the same content under a new file name as a distinct Asset",
  );
  equal(singleCopy.asset.filename, "single-brief-copy.md", "the Single prompt copy carries the new file name");
  equal(singleCopy.asset.contentHash, singleOne.asset.contentHash, "the Single prompt copy shares the content hash");
  const singleUpload = await uploadMaterial(
    adminCookie,
    OPEN_ENDED_KEY,
    "single-brief-upload.md",
    "text/markdown",
    singleBytes,
  );
  const singleUploadBody = await body<{ ok: boolean; asset: QuestionAssetRecord }>(singleUpload);
  assert(singleUpload.status === 201 && singleUploadBody.ok, "a Single prompt uploads repeated content under a new name");
  assert(
    singleUploadBody.asset.id !== singleOne.asset.id && singleUploadBody.asset.id !== singleCopy.asset.id,
    "the Single prompt upload records its own immutable Asset",
  );
  equal(singleUploadBody.asset.filename, "single-brief-upload.md", "the Single prompt upload keeps its file name");
  equal(singleUploadBody.asset.contentHash, singleOne.asset.contentHash, "the Single prompt upload shares the content hash");
  const singleUploadAgain = await uploadMaterial(
    adminCookie,
    OPEN_ENDED_KEY,
    "single-brief-upload.md",
    "text/markdown",
    singleBytes,
  );
  equal(
    (await body<{ asset: QuestionAssetRecord }>(singleUploadAgain)).asset.id,
    singleUploadBody.asset.id,
    "the Single prompt same name and bytes stay idempotent",
  );
  const singleCollision = await authorTextMaterial(adminCookie, OPEN_ENDED_KEY, {
    title: "Single Collision",
    filename: "single-brief.md",
    content: "A different body under a taken Single prompt file name.",
  });
  assert(
    singleCollision.status === 409 &&
      (await body<TextMaterialResponse>(singleCollision)).code === "MATERIAL_FILENAME_COLLISION",
    "a taken file name with different content is still refused on a Single prompt",
  );

  // Multiple choice and Ordering carry no Materials (#421, ADR-0082): the same
  // repeated-content upload is refused for the answer-key family.
  const mcqBytes = utf8("# Examinee note");
  const mcqSame = await uploadMaterial(adminCookie, MCQ_KEY, "examinee-note-upload.md", "text/markdown", mcqBytes);
  assert(
    mcqSame.status === 422 && (await body<TextMaterialResponse>(mcqSame)).code === "MATERIALS_UNSUPPORTED",
    "a Multiple choice Question refuses Material uploads even with repeated content (#421)",
  );
  const mcqCopy = await uploadMaterial(
    adminCookie,
    MCQ_KEY,
    "examinee-note-upload-copy.md",
    "text/markdown",
    mcqBytes,
  );
  assert(
    mcqCopy.status === 422 && (await body<TextMaterialResponse>(mcqCopy)).code === "MATERIALS_UNSUPPORTED",
    "a Multiple choice Question refuses a second Material upload under a new file name (#421)",
  );
}

async function testScreening(organizationId: number, question: QuestionRecord, adminCookie: string): Promise<void> {
  console.log("Screening fails closed");
  const before = await listQuestionAssets(organizationId, question.id);

  const infected = await authorTextMaterial(adminCookie, KEY, {
    title: "Infected",
    filename: "infected.md",
    content: "harmless preamble X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
  });
  const infectedBody = await body<TextMaterialResponse>(infected);
  assert(
    infected.status === 422 && infectedBody.code === "MATERIAL_SCAN_BLOCKED",
    "infected content is refused before it is stored",
  );

  const scannerError = await authorTextMaterial(adminCookie, KEY, {
    title: "Scanner error",
    filename: "scanner-error.md",
    content: "Content the deterministic scanner refuses to scan.",
  });
  const scannerErrorBody = await body<TextMaterialResponse>(scannerError);
  assert(
    scannerError.status === 422 && scannerErrorBody.code === "MATERIAL_SCAN_FAILED",
    "a scanner error fails closed instead of storing the content",
  );

  equal(
    (await listQuestionAssets(organizationId, question.id)).length,
    before.length,
    "neither refused file is recorded",
  );
}

function configurationOf(question: QuestionRecord): QuestionConfigurationDocument {
  if (!question.configuration) throw new Error(`Question ${question.key} has no configuration.`);
  return structuredClone(question.configuration);
}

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

/** The workbench save for one configuration's Material list. */
async function saveMaterials(
  adminCookie: string,
  question: QuestionRecord,
  materials: MaterialItem[],
): Promise<Response> {
  const request = new Request(`${BASE}/api/admin/questions/${question.key}/configuration`, {
    method: "PUT",
    headers: { cookie: adminCookie, origin: BASE, "content-type": "application/json" },
    body: JSON.stringify({
      question: workbenchShell(question),
      configuration: { ...configurationOf(question), materials },
    }),
  });
  return configurationRoute(request, { params: Promise.resolve({ key: question.key }) });
}

/**
 * #291: a legacy inline text Material converts into an immutable text-authored
 * Asset on the next save, keeping its id, title and channels; the pinned earlier
 * version keeps the inline body and stays readable.
 */
async function testLegacyConversion(
  organizationId: number,
  functionId: number,
  adminCookie: string,
  templateConfiguration: QuestionConfigurationDocument,
): Promise<void> {
  console.log("Legacy inline text Materials convert to authored files on save (#291)");
  // A trailing space proves the conversion keeps the body verbatim rather than
  // running it through the extraction tidy-up (#291 byte-equivalence).
  const legacyText = "Legacy inline body kept. \n\nSecond paragraph with the figures.";
  const legacy: MaterialItem = {
    id: "legacy-brief",
    kind: "text",
    title: "Legacy Brief",
    text: legacyText,
    disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE },
  };
  const legacyConfiguration = structuredClone(templateConfiguration);
  legacyConfiguration.materials = [legacy];
  const created = await createQuestion(organizationId, {
    key: LEGACY_KEY,
    functionId,
    title: "Legacy text conversion probe",
    type: "conversation",
    statement: "A stored legacy text Material converts on save.",
    desiredAnswer: "",
    timeLimitSeconds: 600,
    nRuns: 1,
    dimensionWeights: defaultWeights("conversation"),
    fields: [],
    configuration: legacyConfiguration,
  });
  const pinned = await getQuestionByKey(organizationId, LEGACY_KEY);
  equal(pinned?.configurationVersion, 1, "the legacy text item is stored on the pinned configuration version 1");
  equal(pinned?.materials[0]?.kind, "text", "version 1 keeps the inline text item it was saved with");
  equal(pinned?.materials[0]?.text, legacyText, "the pinned version keeps the legacy body byte-for-byte");
  assert(created.configuration !== null, "the conversion probe Question has a configuration");

  const response = await saveMaterials(adminCookie, pinned as QuestionRecord, [legacy]);
  const payload = await body<{ ok?: boolean; error?: string }>(response);
  assert(
    response.status === 200 && payload.ok === true,
    `a save with a legacy text item succeeds and converts it (${response.status} ${payload.error ?? ""})`,
  );
  const saved = await getQuestionByKey(organizationId, LEGACY_KEY);
  if (!saved) throw new Error("The legacy conversion Question disappeared.");
  equal(saved.materials.map((item) => item.kind), ["file"], "the saved version is file-only: the legacy item became a real Asset");
  const item = saved.materials[0];
  equal(item.id, "legacy-brief", "the converted item keeps its Material Item id");
  equal(item.title, "Legacy Brief", "the converted item keeps its title, so its {{<title>}} identifier is unchanged");
  equal(item.disclosure, legacy.disclosure, "the converted item keeps both authored channels");
  const asset = saved.materialAssets.find((candidate) => candidate.id === item.assetId);
  assert(asset !== undefined, "the converted item references an immutable Question Asset");
  if (!asset) return;
  equal(asset.filename, "legacy-brief.md", "the converted Asset gets a file name derived from the Material title");
  equal(asset.mimeType, "text/markdown", "the converted Asset is a text file");
  equal(asset.extractedText, legacyText, "the converted Asset stores the same content as the legacy body");
  equal(
    agentMaterialText(saved.materials, saved.materialAssets),
    agentMaterialText([legacy], []),
    "the converted {{materials}} contribution is byte-equivalent to the inline item",
  );
  equal(
    conversationTemplateValues("Question context", saved.materials, saved.materialAssets)["Legacy Brief"],
    `--- Legacy Brief ---\n${legacyText}`,
    "the title identifier resolves the converted content under the same title, byte-equivalently",
  );

  const versions = await listQuestionConfigurations(organizationId, saved.id);
  const first = versions.find((version) => version.version === 1);
  const second = versions.find((version) => version.version === 2);
  assert(first !== undefined && second !== undefined, "the save appended an immutable second configuration version");
  equal(
    first?.snapshot.configuration?.materials[0]?.kind,
    "text",
    "the pinned historical version still reads its inline text Material",
  );
  equal(
    first?.snapshot.configuration?.materials[0]?.text,
    legacyText,
    "the pinned historical version resolves the old body byte-for-byte",
  );
  equal(
    second?.snapshot.configuration?.materials[0]?.kind,
    "file",
    "the new version stores the converted file Material",
  );
  assert(
    first !== undefined && second !== undefined && first.materialHash !== second.materialHash,
    "converting the Material records a new material hash",
  );
}

/**
 * #291: the explicit replace flow edits a text file's content under the same file
 * name; the old immutable Asset stays readable for the versions that pin it.
 */
async function testReplaceFlow(organizationId: number, adminCookie: string, key: string): Promise<void> {
  console.log("Explicit replace flow edits content and keeps the Material identity (#291)");
  const authored = await authorTextMaterial(adminCookie, key, {
    title: "Replace Probe",
    filename: "replace-probe.md",
    content: "First content.",
  });
  const authoredBody = await body<TextMaterialResponse>(authored);
  assert(authored.status === 201 && authoredBody.asset !== undefined, "the probe Material is authored as a file");
  if (!authoredBody.asset || !authoredBody.material) return;
  const item: MaterialItem = {
    id: "file-replace-probe",
    kind: "file",
    title: authoredBody.material.title,
    assetId: authoredBody.asset.id,
    disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE },
  };
  const question = await getQuestionByKey(organizationId, key);
  if (!question) throw new Error(`Question ${key} disappeared.`);
  const saved = await saveMaterials(adminCookie, question, [item]);
  equal(saved.status, 200, "the authored file Material saves into the configuration");

  const before = await getQuestionByKey(organizationId, key);
  if (!before) throw new Error(`Question ${key} disappeared.`);
  const beforeHash = before.material?.materialHash ?? "";

  const originalAssetId = authoredBody.asset.id;
  const replaceRequest = (assetId: number, content: string) =>
    new Request(`${BASE}/api/admin/questions/${key}/materials/text/replace`, {
      method: "POST",
      headers: { cookie: adminCookie, origin: BASE, "content-type": "application/json" },
      body: JSON.stringify({ assetId, content }),
    });
  const replacedResponse = await replaceTextMaterialRoute(replaceRequest(originalAssetId, "Second content, corrected."), {
    params: Promise.resolve({ key }),
  });
  const replaced = await body<{ ok?: boolean; error?: string; asset?: QuestionAssetRecord }>(replacedResponse);
  assert(
    replacedResponse.status === 200 && replaced.ok === true && replaced.asset !== undefined,
    `the replace flow records the new content (${replacedResponse.status} ${replaced.error ?? ""})`,
  );
  if (!replaced.asset) return;
  const replacedAsset = replaced.asset;
  assert(replacedAsset.id !== authoredBody.asset.id, "the replacement is a new immutable Asset, not a rewrite");
  equal(replacedAsset.filename, "replace-probe.md", "the replacement keeps the same file name");
  equal(replacedAsset.mimeType, "text/markdown", "the replacement keeps the same file type");
  equal(replacedAsset.extractedText, "Second content, corrected.", "the replacement stores the new content");
  const previousAsset = await getQuestionAsset(organizationId, authoredBody.asset.id);
  equal(previousAsset?.extractedText, "First content.", "the previous immutable Asset still reads its old content");

  const idempotentResponse = await replaceTextMaterialRoute(
    replaceRequest(originalAssetId, "Second content, corrected."),
    { params: Promise.resolve({ key }) },
  );
  const idempotent = await body<{ asset?: QuestionAssetRecord }>(idempotentResponse);
  equal(
    idempotent.asset?.id,
    replacedAsset.id,
    "replacing with content already stored under the same file name reuses that Asset",
  );

  const intermediateSave = await saveMaterials(
    adminCookie,
    await getQuestionByKey(organizationId, key) as QuestionRecord,
    [{ ...item, assetId: replacedAsset.id }],
  );
  equal(intermediateSave.status, 200, "the configuration saves the Material Item pointing at the first replacement");
  const intermediate = await getQuestionByKey(organizationId, key);
  if (!intermediate) throw new Error(`Question ${key} disappeared.`);
  equal(
    intermediate.materials[0]?.assetId,
    replacedAsset.id,
    "the saved configuration references the first replacement Asset",
  );
  assert(intermediate.material?.materialHash !== beforeHash, "the first replacement records a new material hash");

  // #407: replacing with bytes that already exist under ANOTHER file name is
  // accepted. The Material keeps its file name; a new immutable Asset carries the
  // shared bytes under that name, and the other file's Asset is untouched.
  const otherContent = "Third content from another file.";
  const other = await authorOrThrow(adminCookie, key, {
    title: "Replace Other",
    filename: "replace-other.md",
    content: otherContent,
  });
  assert(
    other.asset.id !== originalAssetId &&
      other.asset.id !== replacedAsset.id &&
      other.asset.contentHash !== replacedAsset.contentHash,
    "the other file is a distinct Asset with different content",
  );

  const crossResponse = await replaceTextMaterialRoute(replaceRequest(originalAssetId, otherContent), {
    params: Promise.resolve({ key }),
  });
  const cross = await body<{ ok?: boolean; error?: string; asset?: QuestionAssetRecord }>(crossResponse);
  assert(
    crossResponse.status === 200 && cross.ok === true && cross.asset !== undefined,
    `replacing with bytes that exist under another file name succeeds (${crossResponse.status} ${cross.error ?? ""})`,
  );
  if (!cross.asset) return;
  const crossAsset = cross.asset;
  assert(
    crossAsset.id !== originalAssetId &&
      crossAsset.id !== replacedAsset.id &&
      crossAsset.id !== other.asset.id,
    "the cross-file replacement records a new immutable Asset",
  );
  equal(crossAsset.filename, "replace-probe.md", "the cross-file replacement keeps the Material's file name");
  equal(crossAsset.contentHash, other.asset.contentHash, "the cross-file replacement shares the other file's bytes");
  equal(crossAsset.extractedText, otherContent, "the cross-file replacement stores the shared content");
  equal(
    (await getQuestionAsset(organizationId, other.asset.id))?.filename,
    "replace-other.md",
    "the other file's Asset keeps its own identity",
  );
  equal(
    (await getQuestionAsset(organizationId, originalAssetId))?.extractedText,
    "First content.",
    "the original Asset still reads its old content after the cross-file replacement",
  );
  equal(
    (await getQuestionAsset(organizationId, replacedAsset.id))?.extractedText,
    "Second content, corrected.",
    "the earlier replacement Asset still reads its own content",
  );

  const crossAgainResponse = await replaceTextMaterialRoute(replaceRequest(originalAssetId, otherContent), {
    params: Promise.resolve({ key }),
  });
  const crossAgain = await body<{ asset?: QuestionAssetRecord }>(crossAgainResponse);
  equal(
    crossAgain.asset?.id,
    crossAsset.id,
    "replacing again with the same file name and content reuses the replacement Asset",
  );
  const crossFromReplacedResponse = await replaceTextMaterialRoute(
    replaceRequest(replacedAsset.id, otherContent),
    { params: Promise.resolve({ key }) },
  );
  const crossFromReplaced = await body<{ asset?: QuestionAssetRecord }>(crossFromReplacedResponse);
  equal(
    crossFromReplaced.asset?.id,
    crossAsset.id,
    "a replacement whose target file name and content already exist reuses that Asset",
  );

  const afterSave = await saveMaterials(adminCookie, await getQuestionByKey(organizationId, key) as QuestionRecord, [
    { ...item, assetId: crossAsset.id },
  ]);
  equal(afterSave.status, 200, "the configuration saves the Material Item pointing at the cross-file replacement");
  const after = await getQuestionByKey(organizationId, key);
  if (!after) throw new Error(`Question ${key} disappeared.`);
  equal(after.materials[0]?.assetId, crossAsset.id, "the saved configuration references the new Asset");
  assert(after.material?.materialHash !== beforeHash, "replacing the content records a new material hash");
  const versions = await listQuestionConfigurations(organizationId, after.id);
  const pinnedOld = versions.find((version) =>
    version.snapshot.configuration?.materials.some((material) => material.assetId === originalAssetId),
  );
  assert(pinnedOld !== undefined, "a pinned configuration version still references the original immutable Asset");
  const pinnedEarlierReplacement = versions.find((version) =>
    version.snapshot.configuration?.materials.some((material) => material.assetId === replacedAsset.id),
  );
  assert(
    pinnedEarlierReplacement !== undefined,
    "a pinned configuration version still references the earlier immutable replacement Asset",
  );
  const currentPinned = versions.find((version) =>
    version.snapshot.configuration?.materials.some((material) => material.assetId === crossAsset.id),
  );
  assert(currentPinned !== undefined, "the newest pinned version references the cross-file replacement Asset");
}

/**
 * #291: the authoring route itself refuses a Material title already used by
 * another Material of the same Question (the editor is not the only gate).
 */
async function testServerTitleUniqueness(organizationId: number, adminCookie: string, key: string): Promise<void> {
  console.log("The authoring route enforces Material title uniqueness (#291)");
  const question = await getQuestionByKey(organizationId, key);
  const taken = question?.materials[0]?.title;
  assert(taken !== undefined, "the Question has a saved Material title to collision-test");
  const duplicate = await authorTextMaterial(adminCookie, key, {
    title: taken ?? "Replace Probe",
    filename: "duplicate-title.md",
    content: "Different content under a taken title.",
  });
  const duplicateBody = await body<{ ok?: boolean; error?: string; code?: string }>(duplicate);
  equal(duplicate.status, 409, "a duplicate Material title is refused server-side");
  equal(duplicateBody.code, "MATERIAL_TITLE_DUPLICATE", "the refusal carries a typed title-duplicate code");
  assert(
    (duplicateBody.error ?? "").includes("already used") && (duplicateBody.error ?? "").includes("unique"),
    "the refusal explains that Material titles are unique identifiers",
  );
  const unique = await authorTextMaterial(adminCookie, key, {
    title: "Unique Probe",
    filename: "unique-probe.md",
    content: "Unique content under a free title.",
  });
  equal(unique.status, 201, "a free title is accepted");
}

async function main(): Promise<void> {
  console.log("Text Materials as real Question Assets (#285)\n");
  process.env.OPERATOR_CONSOLE_ENABLED = "true";
  process.env.ARTIFACT_URL_SECRET = "materials-as-files-test-secret";
  // Saving a configuration screens its Material Items (ADR-0033). Use the
  // deterministic fixture classifier so this suite never depends on a provider
  // credential or the network: in CI the catalog classifier would return 401 and
  // the fail-closed save would be refused before the conversion under test runs.
  process.env.PFE_PROVIDER_MODE = "fixture";
  // The authored-text path stores bytes through the ObjectStorage port; the memory
  // adapter keeps the suite offline and independent of the on-disk demo store.
  process.env.OBJECT_STORAGE = "memory";
  delete process.env.FILE_CAPABILITIES_ENABLED;
  resetObjectStorageForTests();

  const { databaseName } = await resetTestDatabase();
  console.log(`Test database "${databaseName}"\n`);
  await runMigrations();

  // A minimal fixture, not the demo seed: this suite proves the authored-text path
  // only, so it creates its own Organization, function, Admin and two Questions
  // (Conversation and Open-Ended) and never runs a Session or the judge.
  const [organization] = await getDb()
    .insert(organizations)
    .values({
      slug: "materials-as-files-test",
      name: "Materials As Files Test",
      createdAt: new Date().toISOString(),
    })
    .returning();
  const organizationId = organization.id;
  const functionId = await insertFunction(organizationId, "business", "Business", 1);
  const admin: AuthIdentity = await ensureAdminIdentity({
    organizationId,
    email: "materials-as-files-admin@example.com",
    name: "Materials Admin",
    password: "materials-as-files-password-1",
    demoSeed: true,
  });
  const adminCookie = (await createSessionCookie(admin)).header;
  const question = await createQuestion(organizationId, {
    key: KEY,
    functionId,
    title: "Materials as files probe",
    type: "conversation",
    statement: "Author text Materials as files and read them back.",
    desiredAnswer: "",
    timeLimitSeconds: 600,
    nRuns: 1,
    dimensionWeights: defaultWeights("conversation"),
    fields: [],
  });
  await createQuestion(organizationId, {
    key: OPEN_ENDED_KEY,
    functionId,
    title: "Materials as files open-ended probe",
    type: "open_ended",
    statement: "A Single prompt can carry Materials (#321).",
    desiredAnswer: "An answer.",
    timeLimitSeconds: 600,
    nRuns: 1,
    dimensionWeights: defaultWeights("open_ended"),
    fields: [],
  });
  await createQuestion(organizationId, {
    key: MCQ_KEY,
    functionId,
    title: "Materials as files multiple choice probe",
    type: "multiple_choice",
    statement: "Which option is right?",
    desiredAnswer: "",
    timeLimitSeconds: 120,
    nRuns: 1,
    dimensionWeights: defaultWeights("multiple_choice"),
    fields: [],
    options: [
      { label: "A", text: "One", isCorrect: true },
      { label: "B", text: "Two", isCorrect: false },
    ],
  });

  testAuthoringRules();
  await testRouteBoundary(organizationId, adminCookie, question);
  await testEmptyArtifactSecretFallsBack(adminCookie, KEY);
  const authored = await testAuthoredAsset(organizationId, admin, adminCookie, question);
  await testPromptParity(authored, adminCookie);
  await testIdempotencyAndCollisions(organizationId, question, adminCookie, authored.markdown);
  await testRepeatedContentUploads(organizationId, adminCookie);
  await testScreening(organizationId, question, adminCookie);
  const current = await getQuestionByKey(organizationId, KEY);
  if (!current) throw new Error(`Question ${KEY} disappeared.`);
  await testLegacyConversion(organizationId, functionId, adminCookie, configurationOf(current));
  await testReplaceFlow(organizationId, adminCookie, KEY);
  await testReplaceFlow(organizationId, adminCookie, OPEN_ENDED_KEY);
  await testServerTitleUniqueness(organizationId, adminCookie, KEY);

  await closeQueueClient().catch(() => undefined);
  await closeDb();
}

await main();
});
