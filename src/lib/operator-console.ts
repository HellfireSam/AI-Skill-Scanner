/**
 * The operator-console deployment flag (ADR-0024, ticket #27).
 *
 * The per-question configuration console and the consolidated register/Platform
 * record are operator powers: the internal team that owns the instrument. They
 * are gated by one deployment flag checked **server-side** on every operator page
 * and API route, so a future customer-Organization Admin cannot inherit them
 * merely by holding the `admin` role.
 *
 * The flag is deliberately off unless a deployment sets it: the secure default is
 * that no operator powers exist. The demo, test suites and compose stack set it
 * explicitly.
 */

import { loadEnv } from "./env";

const TRUTHY = new Set(["1", "true", "yes", "on"]);

/** Reads a boolean-ish environment flag; unset means off. */
export function flagEnabled(value: string | undefined): boolean {
  if (value === undefined) return false;
  return TRUTHY.has(value.trim().toLowerCase());
}

/** True when this deployment exposes the operator configuration console. */
export function isOperatorConsoleEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  loadEnv();
  return flagEnabled(env.OPERATOR_CONSOLE_ENABLED);
}

/**
 * The approved Agent Under Test models an operator may pick from. Deployment
 * configuration owns the allowlist; it always contains the default model so a
 * deployment that never configures one still has a usable choice.
 */
export function approvedAgentModels(env: NodeJS.ProcessEnv = process.env): string[] {
  loadEnv();
  const raw = (env.APPROVED_AGENT_MODELS ?? "").trim();
  const configured = raw
    .split(",")
    .map((model) => model.trim())
    .filter((model) => model.length > 0);
  const fallback = (env.LLM_MODEL ?? "deepseek-flash").trim() || "deepseek-flash";
  return Array.from(new Set([...configured, fallback])).sort();
}

/** The default model a new Question's harness starts from. */
export function defaultAgentModel(env: NodeJS.ProcessEnv = process.env): string {
  loadEnv();
  return (env.LLM_MODEL ?? "deepseek-flash").trim() || "deepseek-flash";
}
