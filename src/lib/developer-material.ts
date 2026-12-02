/**
 * Developer material loader (the contract in docs/pipeline-contract.md).
 *
 * Per Question Key the repository carries `questions/<key>/`:
 *
 *   manifest.json        supported fields, budgets, Test Cases, golden material
 *   harness.json         the Harness Profile (model, sampling, skills, limits)
 *   judge.py             Open-Ended only: the Judging Pipeline (protocol v2)
 *   golden-script.json   Conversation only: declared expectations
 *   cases/               material files referenced by the manifest
 *
 * Two hashes protect Ready:
 * - the **Harness hash**, folded into the question config hash later;
 * - the **material hash** over the manifest, judge.py, cases, golden script and
 *   the shared Python judging helpers. A change in any of them invalidates the
 *   stored Validation.
 *
 * Admins never edit this material: the Config View shows it read-only.
 */

import fs from "node:fs";
import path from "node:path";
import { getJudgeWorkerDir, getQuestionsDir } from "./env";
import { sha256 } from "./hash";
import type {
  DeveloperMaterial,
  DeveloperTestCase,
  HarnessLimits,
  HarnessModel,
  HarnessProfile,
  QuestionManifest,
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

function readText(file: string, label: string): string {
  if (!fs.existsSync(file)) throw new Error(`missing ${label} at questions/${path.basename(path.dirname(file))}/${path.basename(file)}`);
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
  if (!goldenAnswer) throw new Error(`testCases[${index}] needs "goldenAnswer" or "goldenAnswerFile".`);
  return { id, label, input, goldenAnswer };
}

function parseManifest(key: string, dir: string): QuestionManifest {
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
  if (typeof raw.tokenBudget !== "number" || raw.tokenBudget <= 0) {
    throw new Error('"tokenBudget" must be a positive number.');
  }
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
    tokenBudget: raw.tokenBudget,
    executionBudgetMs,
    agent: { name: agentName, description: agentDescription },
    testCases,
  };
  if (typeof raw.goldenScript === "string") manifest.goldenScript = raw.goldenScript;
  return manifest;
}

function optionalNumber(value: unknown, label: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`harness.${label} must be a number.`);
  return value;
}

function parseHarness(dir: string): { harness: HarnessProfile; raw: string } {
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
  const model: HarnessModel = {
    id: stringField(modelRecord.id, "harness.model.id"),
    temperature: optionalNumber(modelRecord.temperature, "model.temperature") ?? 0,
    maxTokens: optionalNumber(modelRecord.maxTokens, "model.maxTokens") ?? 1200,
  };
  const topP = optionalNumber(modelRecord.topP, "model.topP");
  if (topP !== undefined) model.topP = topP;
  if (typeof modelRecord.reasoningEffort === "string") model.reasoningEffort = modelRecord.reasoningEffort;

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
  const limits: HarnessLimits = {
    maxTurns: limit("maxTurns", 20),
    maxTokensPerTurn: limit("maxTokensPerTurn", model.maxTokens),
    maxSessionTokens: limit("maxSessionTokens", 100000),
    maxFileBytes: limit("maxFileBytes", 10 * 1024 * 1024),
    maxSteps: limit("maxSteps", 8),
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
  return sha256(files.map((file) => `${file}\n${fs.readFileSync(path.join(casesDir, file), "utf8")}`).join("\n---\n"));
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

function parseMaterial(key: string, dir: string): DeveloperMaterial {
  const manifest = parseManifest(key, dir);
  const { harness, raw: harnessRaw } = parseHarness(dir);
  const judgeFile = path.join(dir, "judge.py");
  const goldenScriptFile = path.join(dir, "golden-script.json");
  const hasJudge = fs.existsSync(judgeFile);
  const hasGoldenScript = fs.existsSync(goldenScriptFile) || Boolean(manifest.goldenScript);
  if (!hasJudge && !hasGoldenScript) {
    throw new Error("missing judge.py (Open-Ended) or golden-script.json (Conversation).");
  }
  const judgedMaterial = [
    fs.readFileSync(path.join(dir, "manifest.json"), "utf8"),
    hasJudge ? fs.readFileSync(judgeFile, "utf8") : "",
    hasGoldenScript && fs.existsSync(goldenScriptFile) ? fs.readFileSync(goldenScriptFile, "utf8") : "",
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
  };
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
