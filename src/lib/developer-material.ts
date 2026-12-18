/**
 * Seed-migration loader for the repository configuration material.
 *
 * Since ADR-0026 the **database is the source of truth**: the runtime resolves
 * the harness, Materials, Test Cases, Reference Answers and Reference
 * Conversation from the immutable configuration version, not from these files.
 * This module still parses `questions/<key>/` for two jobs:
 *
 *   1. `npm run seed` migrates the committed material into configuration
 *      version 1 byte-identically (`configurationFromDeveloperMaterial`);
 *   2. `loadCustomJudge` exposes the optional per-Question `judge.py` override;
 *      without it the shared generic judging engine runs.
 *
 * The directory layout (`manifest.json`, `harness.json`, `golden-script.json`,
 * `cases/`, optional `judge.py`) is the seed-migration source documented in
 * docs/pipeline-contract.md.
 */

import fs from "node:fs";
import path from "node:path";
import { ACCEPTED_ARTIFACT_TYPES } from "./artifact-validation";
import { FIELD_KINDS, fieldTargetError, isFieldKind } from "./scoring-rules";
import { getJudgeWorkerDir, getQuestionsDir } from "./env";
import { isAuthoredFieldBehaviour } from "./classification-taxonomy";
import {
  DEFAULT_CONVERSATION_INSTRUMENT_VERSION,
  DEFAULT_CONVERSATION_INSTRUMENT_WEIGHTS,
  FIXED_CONVERSATION_RUBRICS,
} from "./conversation-fixed-rubrics";
import { sha256, sha256Bytes } from "./hash";
import {
  DEFAULT_GUARDRAIL_POLICY,
  DEFAULT_EGRESS_POLICY,
  HARNESS_LIMIT_DEFAULTS,
  REASONING_EFFORTS,
  isReasoningEffort,
} from "./types";
import { goalTokenLimitViolation, resolveSessionTokenLimit } from "./session-limits";
import type {
  ConversationGoldenScript,
  ConversationGoldenTurn,
  DeveloperMaterial,
  DeveloperMaterialItem,
  DeveloperTestCase,
  HarnessLimits,
  HarnessModel,
  HarnessProfile,
  MaterialDisclosure,
  QuestionManifest,
  RubricField,
} from "./types";

export interface MaterialScan {
  materials: Map<string, DeveloperMaterial>;
  errors: Map<string, string>;
}

interface RawManifest {
  key?: unknown;
  version?: unknown;
  supportedFields?: unknown;
  tokenBudget?: unknown;
  executionBudgetMs?: unknown;
  agent?: unknown;
  testCases?: unknown;
  goldenScript?: unknown;
  materials?: unknown;
}

/** Parse the optional ordered Conversation Material Item list (ADR-0028). */
function parseManifestMaterials(raw: unknown, dir: string): DeveloperMaterialItem[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('"materials" must be a non-empty array when declared.');
  }
  const ids = new Set<string>();
  return raw.map((entry, index) => {
    if (!entry || typeof entry !== "object") throw new Error(`materials[${index}] must be an object.`);
    const row = entry as Record<string, unknown>;
    const id = stringField(row.id, `materials[${index}].id`).trim();
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`materials[${index}].id must be lower-case kebab-case.`);
    if (ids.has(id)) throw new Error(`materials[${index}].id "${id}" is duplicated.`);
    ids.add(id);
    const title = stringField(row.title, `materials[${index}].title`).trim();
    const file = stringField(row.file, `materials[${index}].file`);
    const disclosure = row.disclosure;
    if (!disclosure || typeof disclosure !== "object") {
      throw new Error(`materials[${index}].disclosure must be an object.`);
    }
    const flags = disclosure as Record<string, unknown>;
    // Seed Material declarations are explicit (#399): every Disclosure flag,
    // including the independent Forwardable permission, must be declared.
    for (const flag of ["shownToExaminee", "downloadable", "forwardable", "inAgentContext"] as const) {
      if (typeof flags[flag] !== "boolean") {
        throw new Error(`materials[${index}].disclosure.${flag} must be a boolean.`);
      }
    }
    const parsedDisclosure: MaterialDisclosure = {
      shownToExaminee: flags.shownToExaminee as boolean,
      downloadable: flags.downloadable as boolean,
      forwardable: flags.forwardable as boolean,
      inAgentContext: flags.inAgentContext as boolean,
    };
    if (!parsedDisclosure.shownToExaminee && !parsedDisclosure.downloadable && !parsedDisclosure.inAgentContext) {
      throw new Error(`materials[${index}] declares no Disclosure channel; the item would be invisible.`);
    }
    // The seed material is repository content, but keep the file reference inside
    // the Question directory: a `..` segment would otherwise let a one-line data
    // edit pull an arbitrary file into the configuration and the agent context.
    const resolved = path.resolve(dir, file);
    const relative = path.relative(path.resolve(dir), resolved);
    if (path.isAbsolute(relative) || relative.startsWith("..")) {
      throw new Error(`materials[${index}].file must stay inside the Question directory.`);
    }
    // A text Material is normally an inline text item. `asFile: true` opts into
    // the file pipeline for a text file (used when a Material must be attachable
    // to a Reference Turn as a file input, #396): the seed uploads its bytes as an
    // immutable Question Asset and stores a file Material Item.
    const asFile = row.asFile === true;
    if (isTextMaterialFile(file) && !asFile) {
      return { id, title, file, text: readText(resolved, `materials[${index}].file`), disclosure: parsedDisclosure };
    }
    if (asFile && isTextMaterialFile(file)) {
      if (!fs.existsSync(resolved)) {
        throw new Error(`missing materials[${index}].file at ${path.relative(process.cwd(), resolved) || resolved}`);
      }
      const extension = extensionOf(file);
      const mimeType = extension === "md" ? "text/markdown" : extension === "csv" ? "text/csv" : "text/plain";
      return {
        id,
        title,
        file,
        text: "",
        disclosure: parsedDisclosure,
        mimeType,
        bytes: new Uint8Array(fs.readFileSync(resolved)),
      };
    }
    // A non-text Material file (XLSX/DOCX/PDF/PNG/JPEG) is uploaded as an immutable
    // Question Asset by the seed; the bytes never become part of the configuration
    // document. Its extracted text is what the Agent receives.
    const mimeType = binaryMaterialMime(file);
    if (mimeType === null) {
      throw new Error(
        `materials[${index}].file "${file}" is not a supported material type (use a text file or one of the accepted document/image types).`,
      );
    }
    if (!fs.existsSync(resolved)) {
      throw new Error(`missing materials[${index}].file at ${path.relative(process.cwd(), resolved) || resolved}`);
    }
    return {
      id,
      title,
      file,
      text: "",
      disclosure: parsedDisclosure,
      mimeType,
      bytes: new Uint8Array(fs.readFileSync(resolved)),
    };
  });
}

interface RawHarness {
  version?: unknown;
  systemPrompt?: unknown;
  templateVariables?: unknown;
  model?: unknown;
  skills?: unknown;
  limits?: unknown;
}

function stringField(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`"${label}" must be a non-empty string.`);
  }
  return value;
}

/** Extensions read as authored text (their bytes are UTF-8 material content). */
const TEXT_MATERIAL_EXTENSIONS = new Set([
  "md",
  "markdown",
  "txt",
  "json",
  "csv",
  "tsv",
  "html",
  "htm",
  "xml",
  "yaml",
  "yml",
]);

function extensionOf(file: string): string {
  const index = file.lastIndexOf(".");
  return index < 0 ? "" : file.slice(index + 1).toLowerCase();
}

function isTextMaterialFile(file: string): boolean {
  return TEXT_MATERIAL_EXTENSIONS.has(extensionOf(file));
}

/** The declared MIME type for a supported binary material file, or null. */
function binaryMaterialMime(file: string): string | null {
  const extension = extensionOf(file);
  for (const type of ACCEPTED_ARTIFACT_TYPES) {
    if (type.extensions.includes(extension)) return type.mimeType;
  }
  return null;
}

function readText(file: string, label: string): string {
  if (!fs.existsSync(file)) {
    throw new Error(`missing ${label} at ${path.relative(process.cwd(), file) || file}`);
  }
  return fs.readFileSync(file, "utf8");
}

function resolveTestCase(raw: unknown, index: number, dir: string): DeveloperTestCase {
  if (!raw || typeof raw !== "object") throw new Error(`testCases[${index}] must be an object.`);
  const tc = raw as Record<string, unknown>;
  const id = stringField(tc.id, `testCases[${index}].id`);
  const label = stringField(tc.label, `testCases[${index}].label`);
  const input =
    typeof tc.input === "string"
      ? tc.input
      : tc.inputFile
        ? readText(path.join(dir, String(tc.inputFile)), `testCases[${index}].inputFile`)
        : null;
  const goldenAnswer =
    typeof tc.goldenAnswer === "string"
      ? tc.goldenAnswer
      : tc.goldenAnswerFile
        ? readText(path.join(dir, String(tc.goldenAnswerFile)), `testCases[${index}].goldenAnswerFile`)
        : null;
  if (!input) throw new Error(`testCases[${index}] needs "input" or "inputFile".`);
  // Conversation Test Cases carry no Golden Answer (the Golden Script defines the
  // replay); Open-Ended readiness rejects an empty Golden Answer explicitly.
  return { id, label, input, goldenAnswer: goldenAnswer ?? "" };
}

interface ParsedManifest {
  manifest: QuestionManifest;
  /**
   * A pre-change `manifest.json` carried the separate scoring "Token budget".
   * Once the Harness Profile authors the Session token limit (ADR-0043) — and the
   * Goal token usage beside it (ADR-0044) — the field is retired; a legacy value
   * is still the honest fallback for the limit (and therefore the goal).
   */
  legacyTokenBudget: number | undefined;
}

function parseManifest(key: string, dir: string): ParsedManifest {
  const manifestRaw = readText(path.join(dir, "manifest.json"), "manifest.json");
  let raw: RawManifest;
  try {
    raw = JSON.parse(manifestRaw) as RawManifest;
  } catch (error) {
    throw new Error(`manifest.json is not valid JSON (${(error as Error).message}).`);
  }
  const manifestKey = stringField(raw.key, "key");
  if (manifestKey !== key) {
    throw new Error(`manifest key "${manifestKey}" does not match directory "${key}".`);
  }
  if (typeof raw.version !== "number") throw new Error('"version" must be a number.');
  if (!Array.isArray(raw.supportedFields) || raw.supportedFields.some((field) => typeof field !== "string")) {
    throw new Error('"supportedFields" must be an array of field keys.');
  }
  const legacyTokenBudget =
    typeof raw.tokenBudget === "number" && Number.isFinite(raw.tokenBudget) && raw.tokenBudget > 0
      ? raw.tokenBudget
      : undefined;
  // Operational timing fact for the judge payload only: Execution Time is retired
  // as a Scoring Dimension (ADR-0041) and no score is computed against it.
  const executionBudgetMs =
    typeof raw.executionBudgetMs === "number" && raw.executionBudgetMs > 0 ? raw.executionBudgetMs : 15000;
  const agent = raw.agent as { name?: unknown; description?: unknown } | undefined;
  const agentName = stringField(agent?.name, "agent.name");
  const agentDescription = stringField(agent?.description, "agent.description");
  if (!Array.isArray(raw.testCases) || raw.testCases.length === 0) {
    throw new Error('"testCases" must be a non-empty array.');
  }
  const testCases = raw.testCases.map((tc, index) => resolveTestCase(tc, index, dir));
  const ids = new Set(testCases.map((tc) => tc.id));
  if (ids.size !== testCases.length) throw new Error("test case ids must be unique.");
  const manifest: QuestionManifest = {
    key,
    version: raw.version,
    supportedFields: raw.supportedFields as string[],
    executionBudgetMs,
    agent: { name: agentName, description: agentDescription },
    testCases,
  };
  if (typeof raw.goldenScript === "string") manifest.goldenScript = raw.goldenScript;
  const materials = parseManifestMaterials(raw.materials, dir);
  if (materials) manifest.materials = materials;
  return { manifest, legacyTokenBudget };
}

function optionalNumber(value: unknown, label: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`harness.${label} must be a number.`);
  return value;
}

function parseHarness(dir: string, legacyTokenBudget?: number): { harness: HarnessProfile; raw: string } {
  const raw = readText(path.join(dir, "harness.json"), "harness.json");
  let parsed: RawHarness;
  try {
    parsed = JSON.parse(raw) as RawHarness;
  } catch (error) {
    throw new Error(`harness.json is not valid JSON (${(error as Error).message}).`);
  }
  if (typeof parsed.version !== "number") throw new Error('harness: "version" must be a number.');
  const modelRaw = parsed.model;
  if (!modelRaw || typeof modelRaw !== "object") throw new Error('harness: "model" must be an object.');
  const modelRecord = modelRaw as Record<string, unknown>;
  // `model.maxTokens` is a retired authored field (ADR-0043): the completion
  // allowance is authored under limits (ticket #363), so a legacy value parses
  // and is ignored.
  const model: HarnessModel = {
    id: stringField(modelRecord.id, "harness.model.id"),
    temperature: optionalNumber(modelRecord.temperature, "model.temperature") ?? 0,
  };
  const topP = optionalNumber(modelRecord.topP, "model.topP");
  if (topP !== undefined) model.topP = topP;
  if (modelRecord.reasoningEffort !== undefined && modelRecord.reasoningEffort !== null) {
    if (typeof modelRecord.reasoningEffort !== "string" || !isReasoningEffort(modelRecord.reasoningEffort)) {
      throw new Error(`harness.model.reasoningEffort must be one of ${REASONING_EFFORTS.join(", ")}.`);
    }
    model.reasoningEffort = modelRecord.reasoningEffort;
  }

  const limitsRaw = parsed.limits;
  if (!limitsRaw || typeof limitsRaw !== "object") throw new Error('harness: "limits" must be an object.');
  const limitsRecord = limitsRaw as Record<string, unknown>;
  const limit = (name: keyof HarnessLimits, fallback: number): number => {
    const value = limitsRecord[name];
    if (value === undefined || value === null) return fallback;
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
      throw new Error(`harness.limits.${name} must be a positive number.`);
    }
    return value;
  };
  const maxSessionTokens = resolveSessionTokenLimit(
    limitsRecord.maxSessionTokens,
    legacyTokenBudget,
    HARNESS_LIMIT_DEFAULTS.maxSessionTokens,
  );
  // The Goal token usage (ADR-0044) is optional on the seed material: a committed
  // harness.json that never authored one resolves to the Session token limit, so
  // the migrated configuration records no goal and keeps its historic hash,
  // budget and evidence wording. When declared it is a whole token count no
  // larger than the limit.
  let goalSessionTokens: number | undefined;
  if (limitsRecord.goalSessionTokens !== undefined && limitsRecord.goalSessionTokens !== null) {
    const value = limitsRecord.goalSessionTokens;
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || !Number.isInteger(value)) {
      throw new Error("harness.limits.goalSessionTokens must be a positive whole number.");
    }
    const violation = goalTokenLimitViolation(value, maxSessionTokens);
    if (violation !== null) throw new Error(violation.message);
    goalSessionTokens = value;
  }
  const wholeOptional = (name: "completionAllowanceTokens" | "retryCompletionAllowanceTokens"): number | undefined => {
    const value = limitsRecord[name];
    if (value === undefined || value === null) return undefined;
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || !Number.isInteger(value)) {
      throw new Error(`harness.limits.${name} must be a positive whole number.`);
    }
    return value;
  };
  const completionAllowanceTokens = wholeOptional("completionAllowanceTokens");
  const retryCompletionAllowanceTokens = wholeOptional("retryCompletionAllowanceTokens");
  const limits: HarnessLimits = {
    // Pre-change materials declared `maxTurns`/`maxTokensPerTurn` and (for
    // Open-Ended) a separate manifest token budget; all are normalised into the
    // Session token limit, never into an accidental one-Turn or NaN cap.
    maxSessionTokens,
    ...(goalSessionTokens !== undefined ? { goalSessionTokens } : {}),
    ...(completionAllowanceTokens !== undefined ? { completionAllowanceTokens } : {}),
    ...(retryCompletionAllowanceTokens !== undefined ? { retryCompletionAllowanceTokens } : {}),
    maxFileBytes: limit("maxFileBytes", HARNESS_LIMIT_DEFAULTS.maxFileBytes),
    maxSteps: limit("maxSteps", HARNESS_LIMIT_DEFAULTS.maxSteps),
    maxOutputChars: limit("maxOutputChars", HARNESS_LIMIT_DEFAULTS.maxOutputChars),
    maxTurnInputChars: limit("maxTurnInputChars", HARNESS_LIMIT_DEFAULTS.maxTurnInputChars),
    maxSubmissionChars: limit("maxSubmissionChars", HARNESS_LIMIT_DEFAULTS.maxSubmissionChars),
    maxFilesPerSubmission: limit("maxFilesPerSubmission", HARNESS_LIMIT_DEFAULTS.maxFilesPerSubmission),
    maxFilesPerTurn: limit("maxFilesPerTurn", HARNESS_LIMIT_DEFAULTS.maxFilesPerTurn),
  };

  if (parsed.systemPrompt !== null && parsed.systemPrompt !== undefined && typeof parsed.systemPrompt !== "string") {
    throw new Error('harness: "systemPrompt" must be a string or null.');
  }
  if (parsed.templateVariables !== undefined && !Array.isArray(parsed.templateVariables)) {
    throw new Error('harness: "templateVariables" must be an array.');
  }
  if (parsed.skills !== undefined && !Array.isArray(parsed.skills)) {
    throw new Error('harness: "skills" must be an array.');
  }
  return {
    harness: {
      version: parsed.version,
      systemPrompt: typeof parsed.systemPrompt === "string" ? parsed.systemPrompt : null,
      templateVariables: Array.isArray(parsed.templateVariables) ? (parsed.templateVariables as string[]) : [],
      model,
      skills: Array.isArray(parsed.skills) ? (parsed.skills as string[]) : [],
      limits,
    },
    raw,
  };
}

/** Deterministic hash of every file under `cases/` (name and content). */
function hashCases(dir: string): string {
  const casesDir = path.join(dir, "cases");
  if (!fs.existsSync(casesDir)) return "no-cases";
  const files: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(path.relative(casesDir, full));
    }
  };
  walk(casesDir);
  return sha256(
    files
      .map((file) => {
        const full = path.join(casesDir, file);
        // Text case files keep the historical hash; binary material files are
        // pinned by the SHA-256 of their bytes (reading an XLSX as UTF-8 would be
        // lossy and would not pin the artifact a Session saw).
        const content = isTextMaterialFile(file)
          ? fs.readFileSync(full, "utf8")
          : `sha256:${sha256Bytes(new Uint8Array(fs.readFileSync(full)))}`;
        return `${file}\n${content}`;
      })
      .join("\n---\n"),
  );
}

let sharedHashCache: { key: string; hash: string } | null = null;

/** Hash the shared Python judging helpers so a change there invalidates Validation. */
function hashSharedHelpers(): string {
  const dir = getJudgeWorkerDir();
  if (!fs.existsSync(dir)) return "no-shared-helpers";
  const files = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".py"))
    .sort();
  const key = files
    .map((file) => {
      const stat = fs.statSync(path.join(dir, file));
      return `${file}:${stat.mtimeMs}:${stat.size}`;
    })
    .join("|");
  if (sharedHashCache && sharedHashCache.key === key) return sharedHashCache.hash;
  const hash = sha256(files.map((file) => fs.readFileSync(path.join(dir, file), "utf8")).join("\n---\n"));
  sharedHashCache = { key, hash };
  return hash;
}

/** Parses and validates a Conversation Golden Script. */
function parseGoldenScript(file: string): ConversationGoldenScript {
  const raw = readText(file, "golden-script.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`golden-script.json is not valid JSON (${(error as Error).message}).`);
  }
  if (!parsed || typeof parsed !== "object") throw new Error("golden-script.json must be an object.");
  const record = parsed as Record<string, unknown>;
  if (typeof record.version !== "number") throw new Error('golden-script: "version" must be a number.');
  if (!Array.isArray(record.turns) || record.turns.length === 0) {
    throw new Error('golden-script: "turns" must be a non-empty array.');
  }
  const turns = record.turns.map((entry, index) => {
    if (!entry || typeof entry !== "object") throw new Error(`golden-script.turns[${index}] must be an object.`);
    const row = entry as Record<string, unknown>;
    const input = stringField(row.input, `golden-script.turns[${index}].input`);
    const turn: ConversationGoldenTurn = { input };
    if (typeof row.label === "string" && row.label.trim() !== "") turn.label = row.label;
    // Reference-conversation attachments (#391/#396): a seeded Golden Script may
    // forward a Material Item to a Reference Turn. Uploads are not supported from
    // the seed manifest (they are authored as reference-only Assets in the app).
    if (row.attachments !== undefined && row.attachments !== null) {
      if (!Array.isArray(row.attachments)) {
        throw new Error(`golden-script.turns[${index}].attachments must be an array.`);
      }
      const attachments = row.attachments.map((entry, attachmentIndex) => {
        if (!entry || typeof entry !== "object") {
          throw new Error(`golden-script.turns[${index}].attachments[${attachmentIndex}] must be an object.`);
        }
        const attachment = entry as Record<string, unknown>;
        if (attachment.source !== "material") {
          throw new Error(`golden-script.turns[${index}].attachments[${attachmentIndex}] must be a forwarded material.`);
        }
        const materialItemId = stringField(
          attachment.materialItemId,
          `golden-script.turns[${index}].attachments[${attachmentIndex}].materialItemId`,
        ).trim();
        if (materialItemId === "") {
          throw new Error(`golden-script.turns[${index}].attachments[${attachmentIndex}].materialItemId is required.`);
        }
        return {
          id: `material:${materialItemId}`,
          source: "material" as const,
          materialItemId,
        };
      });
      if (attachments.length > 0) turn.attachments = attachments;
    }
    return turn;
  });
  const expectationsRaw = record.expectations;
  if (!expectationsRaw || typeof expectationsRaw !== "object") {
    throw new Error('golden-script: "expectations" must be an object.');
  }
  const exp = expectationsRaw as Record<string, unknown>;
  const stringArray = (value: unknown, label: string): string[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      throw new Error(`golden-script.expectations.${label} must be an array of strings.`);
    }
    return value as string[];
  };
  // The retired `expectations.submission` field (#145) is deliberately ignored:
  // Validation judges the replayed final Agent reply, so a legacy Golden Script
  // that still carries an authored submission parses and behaves identically to
  // one that does not. It is never validated, so a stale value cannot throw.
  return {
    version: record.version,
    turns,
    expectations: {
      completeWithinLimits: exp.completeWithinLimits !== false,
      requiredToolCalls: stringArray(exp.requiredToolCalls, "requiredToolCalls"),
      requiredArtifacts: stringArray(exp.requiredArtifacts, "requiredArtifacts"),
      noGuardrailBlock: exp.noGuardrailBlock !== false,
    },
  };
}

function parseMaterial(key: string, dir: string): DeveloperMaterial {
  const { manifest, legacyTokenBudget } = parseManifest(key, dir);
  const { harness, raw: harnessRaw } = parseHarness(dir, legacyTokenBudget);
  const judgeFile = path.join(dir, "judge.py");
  const goldenScriptFile = manifest.goldenScript
    ? path.join(dir, manifest.goldenScript)
    : path.join(dir, "golden-script.json");
  const hasJudge = fs.existsSync(judgeFile);
  const hasGoldenScript = fs.existsSync(goldenScriptFile);
  if (!hasJudge && !hasGoldenScript) {
    throw new Error("missing judge.py (Open-Ended) or golden-script.json (Conversation).");
  }
  if (manifest.goldenScript && !hasGoldenScript) {
    throw new Error(`manifest "goldenScript" points at a missing file: ${manifest.goldenScript}`);
  }
  const goldenScript = hasGoldenScript ? parseGoldenScript(goldenScriptFile) : null;
  const judgedMaterial = [
    fs.readFileSync(path.join(dir, "manifest.json"), "utf8"),
    hasJudge ? fs.readFileSync(judgeFile, "utf8") : "",
    hasGoldenScript ? fs.readFileSync(goldenScriptFile, "utf8") : "",
    hashCases(dir),
    hashSharedHelpers(),
  ].join("\n---\n");
  return {
    manifest,
    harness,
    harnessHash: sha256(harnessRaw),
    materialHash: sha256(judgedMaterial),
    dir,
    judgePath: hasJudge ? judgeFile : "",
    liveTestCaseId:
      manifest.testCases[0] !== undefined
        ? manifest.testCases[0].id
        : goldenScript
          ? "reference-conversation"
          : null,
    goldenScript,
    // The seed-migration source predates the database config document; the
    // seeded configuration pins screening off so its recorded replay stays
    // byte-identical (ADR-0033).
    guardrails: { ...DEFAULT_GUARDRAIL_POLICY },
    egress: { ...DEFAULT_EGRESS_POLICY },
  };
}

/**
 * The optional custom judging seam (ADR-0026): `questions/<key>/judge.py`.
 *
 * The database is the source of truth for configuration; this directory is now
 * only an override for Question-specific judging code. Its content participates
 * in the material hash, so changing it invalidates a stored certificate, but a
 * Question with no directory falls back to the shared generic judging engine.
 */
export function loadCustomJudge(questionKey: string): { path: string; hash: string } | null {
  const file = path.join(getQuestionsDir(), questionKey, "judge.py");
  if (!fs.existsSync(file)) return null;
  return { path: file, hash: sha256(fs.readFileSync(file, "utf8")) };
}

/**
 * The Conversation instrument catalogue (ADR-0036, #59; #164; #165).
 *
 * The **default** is one canonical code module,
 * `conversation-fixed-rubrics.ts`, independent of any Question (#390). A
 * `questions/<key>/rubric.json` is a **seed-authored revision** only: the seed
 * applies it when it creates that Question (or, for the demo's original
 * Conversation Question, when it authors the post-instrument version), and it is
 * never a default or a library source for authoring (#165).
 *
 * The seed migrates a catalogue's template fields into `rubric_fields` and the
 * configuration document; the runtime never reads a catalogue file to score, so
 * editing one cannot silently change a live Question. The catalogue is data:
 * wording, targets, weights, ordering and **template membership**.
 */
export interface ConversationRubricCatalogue {
  instrumentVersion: string;
  dimensionWeights: Record<string, number>;
  fields: ConversationRubricCatalogueField[];
  /**
   * True when the catalogue declares its template explicitly (`template` on at
   * least one field). The committed default catalogue and every authored
   * revision declare it explicitly.
   */
  templateDeclared: boolean;
}

/**
 * One catalogue field: the stored Rubric Field shape plus the catalogue-only
 * **template declaration** (#164). `true` means the field belongs to the
 * documented default template a new Conversation starts from; a `false` field is
 * opt-in and is never seeded or selected by default.
 */
export interface ConversationRubricCatalogueField extends RubricField {
  template: boolean;
}

const RUBRIC_DIMENSIONS = new Set(["output", "prompt"]);

function parseRubricCatalogue(raw: string): ConversationRubricCatalogue {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`rubric.json is not valid JSON (${(error as Error).message}).`);
  }
  if (!parsed || typeof parsed !== "object") throw new Error("rubric.json must be an object.");
  const record = parsed as Record<string, unknown>;
  const instrumentVersion = stringField(record.instrumentVersion, "rubric.instrumentVersion");
  const weightsRaw = record.dimensionWeights;
  if (!weightsRaw || typeof weightsRaw !== "object") {
    throw new Error('rubric: "dimensionWeights" must be an object.');
  }
  const dimensionWeights: Record<string, number> = {};
  for (const [dimension, value] of Object.entries(weightsRaw as Record<string, unknown>)) {
    if (!RUBRIC_DIMENSIONS.has(dimension) && dimension !== "token_efficiency") {
      throw new Error(`rubric.dimensionWeights.${dimension} is not a Scoring Dimension.`);
    }
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new Error(`rubric.dimensionWeights.${dimension} must be a non-negative number.`);
    }
    dimensionWeights[dimension] = value;
  }
  if (!Array.isArray(record.fields) || record.fields.length === 0) {
    throw new Error('rubric: "fields" must be a non-empty array.');
  }
  // An explicit `template` declaration turns template selection into catalogue
  // data (#164).
  const templateDeclared = record.fields.some(
    (entry) => entry !== null && typeof entry === "object" && "template" in (entry as Record<string, unknown>),
  );
  const keys = new Set<string>();
  const fields: ConversationRubricCatalogueField[] = record.fields.map((entry, index) => {
    if (!entry || typeof entry !== "object") throw new Error(`rubric.fields[${index}] must be an object.`);
    const row = entry as Record<string, unknown>;
    const key = stringField(row.key, `rubric.fields[${index}].key`).trim();
    if (!/^[a-z0-9_]+$/.test(key)) throw new Error(`rubric.fields[${index}].key must be lowercase snake_case.`);
    if (keys.has(key)) throw new Error(`rubric.fields[${index}].key "${key}" is duplicated.`);
    keys.add(key);
    // The canonical scoring-rule definition owns which kinds exist (#202).
    if (!isFieldKind(row.kind)) {
      throw new Error(`rubric.fields[${index}].kind must be one of ${FIELD_KINDS.join(", ")}.`);
    }
    if (typeof row.dimension !== "string" || !RUBRIC_DIMENSIONS.has(row.dimension)) {
      throw new Error(`rubric.fields[${index}].dimension must be output or prompt.`);
    }
    // A catalogue marks its template members with `template: true`; a field that
    // omits the declaration is opt-in and is never seeded or selected by default
    // (#166). An explicit non-boolean is an authoring error.
    if (row.template !== undefined && typeof row.template !== "boolean") {
      throw new Error(`rubric.fields[${index}].template must be a boolean.`);
    }
    const template = row.template === true;
    if (typeof row.target !== "number") {
      throw new Error(`rubric.fields[${index}].target: The Target Value must be a number.`);
    }
    const targetError = fieldTargetError(row.kind, row.target);
    if (targetError !== null) {
      throw new Error(`rubric.fields[${index}].target: ${targetError}`);
    }
    if (typeof row.weight !== "number" || !Number.isFinite(row.weight) || row.weight <= 0) {
      throw new Error(`rubric.fields[${index}].weight must be a positive number.`);
    }
    if (row.sortOrder !== undefined && (typeof row.sortOrder !== "number" || !Number.isFinite(row.sortOrder))) {
      throw new Error(`rubric.fields[${index}].sortOrder must be a number.`);
    }
    let guidance: string | null | undefined;
    if (row.guidance !== undefined && row.guidance !== null) {
      if (typeof row.guidance !== "string") throw new Error(`rubric.fields[${index}].guidance must be text.`);
      guidance = row.guidance.trim() === "" ? null : row.guidance;
    }
    let behaviour: RubricField["behaviour"];
    if (row.behaviour !== undefined && row.behaviour !== null) {
      if (!isAuthoredFieldBehaviour(row.behaviour)) {
        throw new Error(`rubric.fields[${index}].behaviour is not a taxonomy behaviour.`);
      }
      behaviour = row.behaviour;
    }
    return {
      key,
      label: stringField(row.label, `rubric.fields[${index}].label`).trim(),
      description: stringField(row.description, `rubric.fields[${index}].description`).trim(),
      kind: row.kind as RubricField["kind"],
      target: row.target,
      weight: row.weight,
      dimension: row.dimension as RubricField["dimension"],
      ...(guidance !== undefined ? { guidance } : {}),
      ...(behaviour !== undefined ? { behaviour } : {}),
      sortOrder: typeof row.sortOrder === "number" ? row.sortOrder : index * 10,
      template,
    };
  });
  return { instrumentVersion, dimensionWeights, fields, templateDeclared };
}

/**
 * The default Conversation instrument catalogue, derived from the one canonical
 * code module (`conversation-fixed-rubrics.ts`, #390): the five default Prompting
 * rubrics, their wording, rule, target, weight and order live in code, and the
 * duplicate JSON catalogue is gone. Seed, tests and the catalogue generator all
 * read this one source.
 */
export function loadDefaultConversationRubricCatalogue(): ConversationRubricCatalogue {
  return {
    instrumentVersion: DEFAULT_CONVERSATION_INSTRUMENT_VERSION,
    dimensionWeights: { ...DEFAULT_CONVERSATION_INSTRUMENT_WEIGHTS },
    fields: FIXED_CONVERSATION_RUBRICS.map((rubric, index) => ({
      key: rubric.key,
      label: rubric.label,
      description: rubric.description,
      kind: "boolean" as const,
      target: 1,
      weight: 1,
      dimension: "prompt" as const,
      sortOrder: index * 10,
      template: true,
    })),
    templateDeclared: true,
  };
}

/**
 * A Question's **seed-authored** instrument revision: `questions/<key>/rubric.json`
 * when the seed author committed one, otherwise `null` (the constant documented
 * default applies). Only the seed calls this; it is never a default resolution for
 * authoring, so a Question key can never pick up another Question's instrument
 * (#165). The runtime never reads the file; the seed copies the resolved template
 * into the database configuration.
 */
export function loadQuestionRubricCatalogue(questionKey: string): ConversationRubricCatalogue | null {
  const file = path.join(getQuestionsDir(), questionKey, "rubric.json");
  if (!fs.existsSync(file)) return null;
  return parseRubricCatalogue(fs.readFileSync(file, "utf8"));
}

/**
 * The catalogue's enabled fields: those declaring `template: true`. The current
 * developer catalogue declares the five locked prompt rubrics; the retired
 * template/opt-in split stays readable for grandfathered material only, because
 * the live instrument is the fixed five plus each Question's authored Deliverable
 * rows (ADR-0057). The Browse-defaults library is the narrower global view of the
 * catalogue's pure-4D process fields (#188, ADR-0052). The retired `elicitation`
 * fallback exists only for a seed-authored revision that predates the declaration.
 */
export function defaultEnabledInstrumentFields(
  catalogue: ConversationRubricCatalogue,
): ConversationRubricCatalogueField[] {
  return catalogue.fields.filter((field) => field.template).sort((a, b) => a.sortOrder - b.sortOrder);
}

export function listQuestionKeys(): string[] {
  const dir = getQuestionsDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_") && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort();
}

export function scanDeveloperMaterial(): MaterialScan {
  const materials = new Map<string, DeveloperMaterial>();
  const errors = new Map<string, string>();
  for (const key of listQuestionKeys()) {
    try {
      materials.set(key, parseMaterial(key, path.join(getQuestionsDir(), key)));
    } catch (error) {
      errors.set(key, (error as Error).message);
    }
  }
  return { materials, errors };
}

export function loadDeveloperMaterial(key: string): {
  material: DeveloperMaterial | null;
  error: string | null;
} {
  if (!listQuestionKeys().includes(key)) return { material: null, error: null };
  try {
    return { material: parseMaterial(key, path.join(getQuestionsDir(), key)), error: null };
  } catch (error) {
    return { material: null, error: (error as Error).message };
  }
}
