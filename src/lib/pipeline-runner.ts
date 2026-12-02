import { spawn } from "node:child_process";
import path from "node:path";
import { getLlmConfig } from "./env";
import type { FieldDimension, PipelineManifestEntry, PipelineResponse, RubricField } from "./types";

export class PipelineError extends Error {
  readonly detail: string;
  constructor(message: string, detail = "") {
    super(message);
    this.name = "PipelineError";
    this.detail = detail;
  }
}

export interface PipelineRunArgs {
  entry: PipelineManifestEntry;
  prompt: string;
  testCase: { id: string; label: string; input: string };
  outputFields: RubricField[];
  promptFields: RubricField[];
}

export interface PipelineRunResult {
  response: PipelineResponse;
  wallMs: number;
}

function fieldPayload(fields: RubricField[], dimension: FieldDimension) {
  return fields
    .filter((field) => field.dimension === dimension)
    .map((field) => ({
      key: field.key,
      label: field.label,
      description: field.description,
      kind: field.kind,
      target: field.target,
    }));
}

export async function runPipeline(args: PipelineRunArgs): Promise<PipelineRunResult> {
  const llm = getLlmConfig();
  const request = {
    protocolVersion: 1,
    questionKey: args.entry.manifest.key,
    prompt: args.prompt,
    testCase: args.testCase,
    outputFields: fieldPayload(args.outputFields, "output"),
    promptFields: fieldPayload(args.promptFields, "prompt"),
    llm: {
      baseUrl: llm.baseUrl,
      apiKey: llm.apiKey,
      model: llm.model,
      reasoningEffort: llm.reasoningEffort,
      cacheEnabled: llm.cacheEnabled,
      cacheDir: llm.cacheDir,
      maxCalls: llm.maxCallsPerEvaluation,
      timeoutMs: llm.timeoutMs,
    },
  };
  const pipelinePath = path.join(args.entry.dir, "pipeline.py");
  const started = Date.now();
  const { stdout, stderr } = await spawnAndCollect(pipelinePath, JSON.stringify(request), args.entry.dir);
  const wallMs = Date.now() - started;
  const trimmed = stdout.trim();
  if (!trimmed) {
    throw new PipelineError(
      "Pipeline returned no output.",
      stderr.slice(-1200) || "Check pipelines/_shared and the pipeline script.",
    );
  }
  let parsed: PipelineResponse;
  try {
    parsed = JSON.parse(trimmed) as PipelineResponse;
  } catch {
    throw new PipelineError(
      "Pipeline returned invalid JSON.",
      `stdout: ${trimmed.slice(0, 600)}\nstderr: ${stderr.slice(-600)}`,
    );
  }
  if (parsed.protocolVersion !== 1) {
    throw new PipelineError(`Unsupported pipeline protocol version: ${String(parsed.protocolVersion)}.`);
  }
  if (!parsed.ok) {
    throw new PipelineError(parsed.error ?? "Pipeline reported an error.", stderr.slice(-1200));
  }
  return { response: parsed, wallMs };
}

function spawnAndCollect(
  script: string,
  stdin: string,
  cwd: string,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.PYTHON_BIN ?? "python3", [script], {
      cwd,
      env: { ...process.env, PYTHONUNBUFFERED: "1", PYTHONDONTWRITEBYTECODE: "1" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new PipelineError("Pipeline timed out.", stderr.slice(-1200)));
    }, 120_000);
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reject(new PipelineError(`Could not start pipeline: ${error.message}`, "Is python3 installed?"));
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (code !== 0) {
        reject(new PipelineError(`Pipeline exited with code ${code}.`, stderr.slice(-1200)));
        return;
      }
      resolve({ stdout, stderr });
    });
    child.stdin.write(stdin);
    child.stdin.end();
  });
}
