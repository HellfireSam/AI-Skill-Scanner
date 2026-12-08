/**
 * Judge worker client: spawn the real Python 3 worker and speak protocol v2 or
 * v4 (Conversation).
 *
 * The worker is the only Python on the judging path and it is invoked by the
 * queue, never by a request. This client owns the subprocess timeout (the job's
 * hard timeout), UTF-8 handling and response validation; it never executes the
 * Agent Under Test.
 */

import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { getQuestionsDir } from "../env";
import {
  JUDGE_PROTOCOL_VERSION,
  validateJudgeResponse,
  type JudgeWorkerRequest,
  type JudgeWorkerResponse,
} from "./protocol";
import {
  CONVERSATION_JUDGE_PROTOCOL_VERSION,
  validateConversationJudgeResponse,
  type ConversationJudgeRequest,
  type ConversationJudgeResponse,
} from "./protocol-v4";

export class JudgeWorkerError extends Error {
  readonly code: "python_missing" | "timeout" | "no_output" | "invalid_response" | "reported" | "spawn";
  readonly detail: string;
  constructor(code: JudgeWorkerError["code"], message: string, detail = "") {
    super(message);
    this.name = "JudgeWorkerError";
    this.code = code;
    this.detail = detail;
  }

  /** Reported failures are already structured; the queue retries them with backoff. */
  get retryable(): boolean {
    return this.code !== "python_missing";
  }
}

let cachedPython: string | null = null;

function pythonCandidates(): string[] {
  const explicit = process.env.PYTHON_BIN?.trim();
  if (explicit) return [explicit];
  // Windows installs expose `python` (from python.org / Store) or the `py` launcher.
  if (process.platform === "win32") return ["python", "py", "python3"];
  return ["python3", "python"];
}

/** Resolve a working Python 3 interpreter, caching the result per process. */
export function resolvePython(): string {
  if (cachedPython) return cachedPython;
  for (const candidate of pythonCandidates()) {
    const probe = spawnSync(candidate, ["--version"], { stdio: "ignore", windowsHide: true });
    if (!probe.error && probe.status === 0) {
      cachedPython = candidate;
      return candidate;
    }
  }
  throw new JudgeWorkerError(
    "python_missing",
    "Python 3 was not found on PATH.",
    "Install Python 3.11+ and make sure `python3` is available, or set PYTHON_BIN to the interpreter path.",
  );
}

export function judgeWorkerScript(): string {
  return path.join(process.cwd(), "workers", "judge", "main.py");
}

export interface RunJudgeWorkerOptions {
  /** Hard subprocess timeout. The queue's job expiry is the outer bound. */
  timeoutMs?: number;
  /** Override for tests. */
  python?: string;
  script?: string;
}

export interface JudgeWorkerRun {
  response: JudgeWorkerResponse;
  warnings: string[];
  wallMs: number;
  stderr: string;
}

export interface ConversationJudgeWorkerRun {
  response: ConversationJudgeResponse;
  warnings: string[];
  wallMs: number;
  stderr: string;
}

interface RawWorkerRun {
  response: Record<string, unknown>;
  wallMs: number;
  stderr: string;
}

/** Spawns the worker once and parses its JSON reply, without protocol checks. */
async function runWorkerRaw(
  request: unknown,
  expectedProtocolVersion: number,
  options: RunJudgeWorkerOptions,
): Promise<RawWorkerRun> {
  const python = options.python ?? resolvePython();
  const script = options.script ?? judgeWorkerScript();
  const timeoutMs = Math.max(options.timeoutMs ?? 120_000, 1_000);
  const started = Date.now();
  const { stdout, stderr } = await spawnAndCollect(python, script, JSON.stringify(request), timeoutMs);
  const wallMs = Date.now() - started;
  const trimmed = stdout.trim();
  if (!trimmed) {
    throw new JudgeWorkerError("no_output", "The judge worker returned no output.", stderr.slice(-1200));
  }
  let response: Record<string, unknown>;
  try {
    response = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    throw new JudgeWorkerError(
      "invalid_response",
      "The judge worker returned invalid JSON.",
      `stdout: ${trimmed.slice(0, 600)}\nstderr: ${stderr.slice(-600)}`,
    );
  }
  if (!response || response.protocolVersion !== expectedProtocolVersion) {
    throw new JudgeWorkerError(
      "invalid_response",
      `Unsupported judge protocol version: ${String(response?.protocolVersion)}.`,
      stderr.slice(-600),
    );
  }
  if (response.ok !== true) {
    throw new JudgeWorkerError(
      "reported",
      typeof response.error === "string" ? response.error : "The judge worker reported an error.",
      stderr.slice(-1200),
    );
  }
  return { response, wallMs, stderr };
}

/** Sends one protocol v2 request to the Python worker and validates the reply. */
export async function runJudgeWorker(
  request: JudgeWorkerRequest,
  options: RunJudgeWorkerOptions = {},
): Promise<JudgeWorkerRun> {
  const raw = await runWorkerRaw(request, JUDGE_PROTOCOL_VERSION, options);
  const response = raw.response as unknown as JudgeWorkerResponse;
  let warnings: string[];
  try {
    warnings = validateJudgeResponse(request, response);
  } catch (error) {
    throw new JudgeWorkerError("invalid_response", (error as Error).message, raw.stderr.slice(-600));
  }
  return { response, warnings, wallMs: raw.wallMs, stderr: raw.stderr };
}

/**
 * Sends one protocol v4 (Conversation) request to the same judge-only Python
 * worker and validates one verdict per configured instrument field, including
 * the per-field commentary the redesigned Session report renders (#176).
 */
export async function runConversationJudgeWorker(
  request: ConversationJudgeRequest,
  options: RunJudgeWorkerOptions = {},
): Promise<ConversationJudgeWorkerRun> {
  const raw = await runWorkerRaw(request, CONVERSATION_JUDGE_PROTOCOL_VERSION, options);
  const response = raw.response as unknown as ConversationJudgeResponse;
  let result: ReturnType<typeof validateConversationJudgeResponse>;
  try {
    result = validateConversationJudgeResponse(request, response, { requireCommentary: true });
  } catch (error) {
    throw new JudgeWorkerError("invalid_response", (error as Error).message, raw.stderr.slice(-600));
  }
  // Return the contract's **normalised** verdicts, not the raw model text: the
  // engine stores this response as the Attempt's frozen evidence, so clamped
  // quotes/commentary and rounded values must be what reaches the database.
  return {
    response: { ...response, fields: result.verdicts },
    warnings: result.warnings,
    wallMs: raw.wallMs,
    stderr: raw.stderr,
  };
}

function spawnAndCollect(
  python: string,
  script: string,
  stdin: string,
  timeoutMs: number,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [script], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PFE_QUESTIONS_DIR: getQuestionsDir(),
        // Keep the JSON protocol UTF-8-safe on Windows consoles.
        PYTHONUNBUFFERED: "1",
        PYTHONDONTWRITEBYTECODE: "1",
        PYTHONUTF8: "1",
        PYTHONIOENCODING: "utf-8",
      },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new JudgeWorkerError("timeout", `The judge worker exceeded its ${timeoutMs}ms timeout.`, stderr.slice(-1200)));
    }, timeoutMs);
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
      reject(
        new JudgeWorkerError(
          "spawn",
          `Could not start the judge worker: ${error.message}`,
          "Is Python 3 installed and on PATH? Set PYTHON_BIN to override.",
        ),
      );
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (code !== 0) {
        reject(new JudgeWorkerError("reported", `The judge worker exited with code ${code}.`, stderr.slice(-1200)));
        return;
      }
      resolve({ stdout, stderr });
    });
    child.stdin.write(stdin);
    child.stdin.end();
  });
}
