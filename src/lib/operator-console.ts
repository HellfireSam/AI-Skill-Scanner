/**
 * The operator-console deployment flag (ADR-0024, ticket #27).
 *
 * The Platform record, Usage & cost and Configuration Register are operator
 * powers: the internal team that owns the instrument. They are gated by one
 * deployment flag checked **server-side** on every operator page and API route,
 * so a future customer-Organization Admin cannot inherit them merely by holding
 * the `admin` role. Question authoring inside Assessments is an Organization
 * Admin capability and is not gated by this flag (#395).
 *
 * The flag is deliberately off unless a deployment sets it: the secure default is
 * that no operator powers exist. The demo, test suites and compose stack set it
 * explicitly.
 */

import { loadEnv } from "./env";
import {
  resolveApprovedAgentModels,
  resolveDefaultModelId,
  resolveProviderCatalog,
} from "./provider/catalog";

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
 * True when this deployment exposes the read-only Settings pages (Usage & cost,
 * Configuration Register, Platform Record). The pilot hides them: the flag is
 * default-off and the Settings menu is not rendered, while the pages, read models
 * and APIs stay in the codebase so the surfaces can be re-enabled without a
 * rewrite. Question authoring inside Assessments is not gated by this flag
 * (#395).
 */
export function isSettingsPagesEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  loadEnv();
  return flagEnabled(env.SETTINGS_PAGES_ENABLED);
}

/**
 * The approved Agent Under Test Models an operator may pick from. Derived from
 * and validated against the Provider/Model catalog (ADR-0030), so the workbench
 * can never offer a Model the adapter cannot resolve; it always contains the
 * deployment default.
 */
export function approvedAgentModels(env: NodeJS.ProcessEnv = process.env): string[] {
  loadEnv();
  return resolveApprovedAgentModels(resolveProviderCatalog(env), env);
}

/** The default Model a new Question's harness starts from (a catalog Model id). */
export function defaultAgentModel(env: NodeJS.ProcessEnv = process.env): string {
  loadEnv();
  return resolveDefaultModelId(resolveProviderCatalog(env), env);
}
