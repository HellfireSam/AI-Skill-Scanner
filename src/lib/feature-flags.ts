/**
 * Deployment feature flags for the file pipeline (ADR-0028, ticket #34).
 *
 * A flag is a deployment switch, not a per-Question permission: the per-Question
 * Capabilities remain the real enablement. `FILE_CAPABILITIES_ENABLED` gates
 * creating file Material Items and accepting Material uploads, so a deployment can
 * hold file features back until operations sign off. It defaults **on** for the
 * demo/test stacks (where `NODE_ENV` is not production) and **off** in production;
 * a deployment sets it explicitly to choose.
 *
 * Flipping it affects new saves and uploads, never the pinned behaviour of an
 * in-flight Session.
 */

import { loadEnv } from "./env";
import { flagEnabled } from "./operator-console";

/**
 * True when this deployment may save a Skill whitelist and execute Skills.
 *
 * A new deployment defaults **off**: developer-defined packages are code, and the
 * pilot deliberately keeps them behind an explicit operational sign-off. The
 * per-Question Skills Capability remains the real enablement (ADR-0035).
 */
export function isSkillExecutionEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  loadEnv();
  const raw = env.SKILL_EXECUTION_ENABLED;
  if (raw === undefined || raw.trim() === "") return false;
  return flagEnabled(raw);
}

/**
 * True when the per-Question network-egress relevance policy is authorable and
 * enforced. The pilot hides the policy and forces it off; the ADR-0037 machinery
 * and `NETWORK_EGRESS_ENABLED` stay, so a deployment re-enables relevance with this
 * one flag without a rewrite.
 */
export function isEgressRelevanceEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  loadEnv();
  return flagEnabled(env.EGRESS_RELEVANCE_ENABLED);
}

/**
 * True when Conversation Prompting Rubric Fields stay editable (#390).
 *
 * Defaults **on**. When off, the Config View returns to the locked default five
 * with guidance-only editing, and the save path reduces submitted Prompting rows
 * to those five while preserving their guidance; historical snapshots remain
 * readable. This is the single seam for retiring Prompting customisation later
 * without touching the report or scoring code.
 */
export function isPromptingCustomisationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  loadEnv();
  const raw = env.PROMPTING_CUSTOMISATION_ENABLED;
  if (raw === undefined || raw.trim() === "") return true;
  return flagEnabled(raw);
}

/** True when this deployment may create file Materials and accept uploads. */
export function isFileCapabilitiesEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  loadEnv();
  const raw = env.FILE_CAPABILITIES_ENABLED;
  if (raw === undefined || raw.trim() === "") {
    // Secure default for a real deployment; the offline demo, tests and compose
    // stack run outside production and keep the file pipeline available.
    return env.NODE_ENV !== "production";
  }
  return flagEnabled(raw);
}
