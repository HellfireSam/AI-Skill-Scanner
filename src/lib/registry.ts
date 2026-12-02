import fs from "node:fs";
import path from "node:path";
import { getPipelinesDir } from "./env";
import { sha256 } from "./hash";
import type { PipelineManifest, PipelineManifestEntry, PipelineTestCase } from "./types";

export interface PipelineScan {
  entries: Map<string, PipelineManifestEntry>;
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
}

function stringField(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`manifest: "${label}" must be a non-empty string.`);
  }
  return value;
}

function readText(file: string, label: string): string {
  if (!fs.existsSync(file)) throw new Error(`manifest: missing ${label} at pipelines/${path.basename(path.dirname(file))}/${path.basename(file)}`);
  return fs.readFileSync(file, "utf8");
}

function resolveTestCase(raw: unknown, index: number, dir: string): PipelineTestCase {
  if (!raw || typeof raw !== "object") throw new Error(`manifest: testCases[${index}] must be an object.`);
  const tc = raw as Record<string, unknown>;
  const id = stringField(tc.id, `testCases[${index}].id`);
  const label = stringField(tc.label, `testCases[${index}].label`);
  const input = typeof tc.input === "string" ? tc.input : tc.inputFile ? readText(path.join(dir, String(tc.inputFile)), `testCases[${index}].inputFile`) : null;
  const goldenAnswer =
    typeof tc.goldenAnswer === "string"
      ? tc.goldenAnswer
      : tc.goldenAnswerFile
        ? readText(path.join(dir, String(tc.goldenAnswerFile)), `testCases[${index}].goldenAnswerFile`)
        : null;
  if (!input) throw new Error(`manifest: testCases[${index}] needs "input" or "inputFile".`);
  if (!goldenAnswer) throw new Error(`manifest: testCases[${index}] needs "goldenAnswer" or "goldenAnswerFile".`);
  return { id, label, input, goldenAnswer };
}

function parseManifest(key: string, dir: string): PipelineManifestEntry {
  const manifestPath = path.join(dir, "manifest.json");
  const pipelinePath = path.join(dir, "pipeline.py");
  if (!fs.existsSync(manifestPath)) throw new Error("manifest.json not found.");
  if (!fs.existsSync(pipelinePath)) throw new Error("pipeline.py not found.");
  const manifestRaw = fs.readFileSync(manifestPath, "utf8");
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
  if (typeof raw.version !== "number") throw new Error('manifest: "version" must be a number.');
  if (!Array.isArray(raw.supportedFields) || raw.supportedFields.some((field) => typeof field !== "string")) {
    throw new Error('manifest: "supportedFields" must be an array of field keys.');
  }
  if (typeof raw.tokenBudget !== "number" || raw.tokenBudget <= 0) {
    throw new Error('manifest: "tokenBudget" must be a positive number.');
  }
  const executionBudgetMs =
    typeof raw.executionBudgetMs === "number" && raw.executionBudgetMs > 0 ? raw.executionBudgetMs : 15000;
  const agent = raw.agent as { name?: unknown; description?: unknown } | undefined;
  const agentName = stringField(agent?.name, "agent.name");
  const agentDescription = stringField(agent?.description, "agent.description");
  if (!Array.isArray(raw.testCases) || raw.testCases.length === 0) {
    throw new Error('manifest: "testCases" must be a non-empty array.');
  }
  const testCases = raw.testCases.map((tc, index) => resolveTestCase(tc, index, dir));
  const ids = new Set(testCases.map((tc) => tc.id));
  if (ids.size !== testCases.length) throw new Error("manifest: test case ids must be unique.");

  const manifest: PipelineManifest = {
    key,
    version: raw.version,
    supportedFields: raw.supportedFields as string[],
    tokenBudget: raw.tokenBudget,
    executionBudgetMs,
    agent: { name: agentName, description: agentDescription },
    testCases,
  };
  const pipelineRaw = fs.readFileSync(pipelinePath, "utf8");
  const sharedHash = hashSharedHarness();
  const hash = sha256(`${manifestRaw}\n---pipeline.py---\n${pipelineRaw}\n---shared---\n${sharedHash}`);
  return { manifest, hash, dir };
}

let sharedHashCache: { key: string; hash: string } | null = null;

/** Hash the shared Python harness so pipeline changes there also invalidate validation. */
function hashSharedHarness(): string {
  const dir = path.join(getPipelinesDir(), "_shared");
  if (!fs.existsSync(dir)) return "no-shared-harness";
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

export function listPipelineKeys(): string[] {
  const dir = getPipelinesDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_") && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort();
}

export function scanPipelines(): PipelineScan {
  const entries = new Map<string, PipelineManifestEntry>();
  const errors = new Map<string, string>();
  for (const key of listPipelineKeys()) {
    try {
      entries.set(key, parseManifest(key, path.join(getPipelinesDir(), key)));
    } catch (error) {
      errors.set(key, (error as Error).message);
    }
  }
  return { entries, errors };
}

export function loadPipeline(key: string): { entry: PipelineManifestEntry | null; error: string | null } {
  if (!listPipelineKeys().includes(key)) return { entry: null, error: null };
  try {
    return { entry: parseManifest(key, path.join(getPipelinesDir(), key)), error: null };
  } catch (error) {
    return { entry: null, error: (error as Error).message };
  }
}
