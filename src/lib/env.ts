import fs from "node:fs";
import path from "node:path";

let loaded = false;

/** Minimal .env.local / .env loader so CLI scripts and the Next server share config. */
export function loadEnv(): void {
  if (loaded) return;
  loaded = true;
  const root = process.cwd();
  for (const file of [".env.local", ".env"]) {
    const full = path.join(root, file);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, "utf8");
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
}

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  reasoningEffort: string;
  cacheEnabled: boolean;
  cacheDir: string;
  maxCallsPerEvaluation: number;
  timeoutMs: number;
}

export function getLlmConfig(): LlmConfig {
  loadEnv();
  return {
    baseUrl: process.env.LLM_BASE_URL ?? "https://api.deepseek.com",
    apiKey: process.env.LLM_API_KEY ?? "",
    model: process.env.LLM_MODEL ?? "deepseek-flash",
    reasoningEffort: process.env.LLM_REASONING_EFFORT ?? "low",
    cacheEnabled: (process.env.LLM_CACHE ?? "1") !== "0",
    cacheDir: path.join(process.cwd(), ".cache", "llm"),
    maxCallsPerEvaluation: Number(process.env.LLM_MAX_CALLS ?? "5"),
    timeoutMs: Number(process.env.LLM_TIMEOUT_MS ?? "45000"),
  };
}

/**
 * The Model that judges Conversation Attempts under protocol v4 (ADR-0036, #57).
 * A dedicated `JUDGE_MODEL` keeps the agent from grading itself; when unset the
 * harness Model is the honest fallback (the same configuration the pilot already
 * ran). Boot validation refuses an id the Provider/Model catalog does not declare.
 */
export function getJudgeModelId(): string {
  loadEnv();
  return judgeModelIdFrom(process.env);
}

/** The dedicated judge Model when one is configured, else null (harness fallback). */
export function getConfiguredJudgeModelId(): string | null {
  loadEnv();
  return configuredJudgeModelIdFrom(process.env);
}

/** Env-parameterised resolution so the Platform record and boot checks agree. */
export function judgeModelIdFrom(env: NodeJS.ProcessEnv): string {
  return configuredJudgeModelIdFrom(env) ?? (env.LLM_MODEL ?? "deepseek-flash").trim();
}

export function configuredJudgeModelIdFrom(env: NodeJS.ProcessEnv): string | null {
  const configured = (env.JUDGE_MODEL ?? "").trim();
  return configured !== "" ? configured : null;
}

/**
 * The Conversation assessor's per-call HTTP timeout (ADR-0053). A 17-18 field v4
 * reply can take far longer than the single-turn harness call the shared
 * `LLM_TIMEOUT_MS` was sized for, and a reasoning spike may pause before the
 * first token. The judge therefore gets its own, longer bound; `llmConfig` takes
 * the larger of it and the shared harness timeout so an operator who deliberately
 * raised `LLM_TIMEOUT_MS` is never shortened.
 */
export function getJudgeLlmTimeoutMs(): number {
  loadEnv();
  const configured = Number(process.env.JUDGE_LLM_TIMEOUT_MS ?? "120000");
  return Number.isFinite(configured) && configured > 0 ? configured : 120_000;
}

export function getRootDir(): string {
  return process.cwd();
}

/** Optional custom judging root: `questions/<question-key>/judge.py`. */
export function getQuestionsDir(): string {
  return process.env.PFE_QUESTIONS_DIR?.trim() || path.join(process.cwd(), "questions");
}

/** Shared Python judging helpers (`llm.py`, `judge_engine.py`). */
export function getJudgeWorkerDir(): string {
  return path.join(process.cwd(), "workers", "judge");
}

export function getFixturesDir(): string {
  return path.join(process.cwd(), "data", "fixtures");
}
