/**
 * Skill registry, whitelist validation and the Tool toolkit (Phase 5, ADR-0035).
 *
 * The registry is the single read-only listing of the packages this build
 * contains. A Question's `capabilities.skills` is a whitelist of registry names:
 * saving an unregistered name is refused, and the engine offers only the tools of
 * the packages the Session pinned. Every invocation is recorded so the engine can
 * write `skill_invoked` Events and project the calls onto the Turn.
 */

import { sha256, stableStringify } from "../hash";
import { isSkillExecutionEnabled } from "../feature-flags";
import {
  isNetworkEgressEnabled,
  isSearchCredentialConfigured,
  resolveEgressMode,
  searchCredentialEnvName,
} from "../egress/config";
import type { ProviderTool } from "../provider/types";
import type {
  RecordedSkillInvocation,
  SkillPackage,
  SkillSummary,
  SkillToolContext,
  SkillToolkit,
  SkillToolkitOptions,
} from "./types";
import { SKILL_PACKAGES } from "./packages";

export class SkillRegistryError extends Error {
  readonly code = "SKILL_NOT_REGISTERED";
  constructor(message: string) {
    super(message);
    this.name = "SkillRegistryError";
  }
}

export class SkillInvocationError extends Error {
  readonly code = "SKILL_INVOCATION_FAILED";
  constructor(message: string) {
    super(message);
    this.name = "SkillInvocationError";
  }
}

const PACKAGES_BY_NAME = new Map(SKILL_PACKAGES.map((packages) => [packages.name, packages]));

/** Tool names are offered to a model in one flat list, so they must be unique. */
const TOOL_OWNERS = new Map<string, string>();
for (const pack of SKILL_PACKAGES) {
  for (const tool of pack.tools) {
    const owner = TOOL_OWNERS.get(tool.name);
    if (owner !== undefined) {
      throw new Error(`Skill Tool "${tool.name}" is declared by both "${owner}" and "${pack.name}".`);
    }
    TOOL_OWNERS.set(tool.name, pack.name);
    if (pack.handlers[tool.name] === undefined) {
      throw new Error(`Skill "${pack.name}" declares Tool "${tool.name}" without a handler.`);
    }
  }
  const extraHandlers = Object.keys(pack.handlers).filter((name) => !pack.tools.some((tool) => tool.name === name));
  if (extraHandlers.length > 0) {
    throw new Error(`Skill "${pack.name}" has handlers without Tool definitions: ${extraHandlers.join(", ")}.`);
  }
}

/**
 * Content hash over the package manifest, Tool schemas, handler source and any
 * declared shared behaviour source. A handler or shared-helper edit therefore
 * changes the package identity even when the version string was not bumped, so
 * configuration provenance stays truthful (ADR-0035 addendum).
 */
export function skillContentHash(pack: SkillPackage): string {
  const behaviourSources = (pack.behaviourSources ?? [])
    .map((source) => (typeof source === "string" ? source : source.toString()))
    .sort();
  return sha256(
    stableStringify({
      name: pack.name,
      version: pack.version,
      description: pack.description,
      instructions: pack.instructions,
      // Only a networked package hashes the declaration, so every existing
      // deterministic package keeps its byte-identical content hash (ADR-0037).
      ...(pack.network === true ? { network: true } : {}),
      tools: pack.tools,
      handlers: Object.entries(pack.handlers)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([name, handler]) => [name, handler.toString()]),
      ...(behaviourSources.length > 0 ? { behaviourSources } : {}),
    }),
  );
}

const HASHES = new Map(SKILL_PACKAGES.map((pack) => [pack.name, skillContentHash(pack)]));

/** Stable ordering so the operator list and tests do not depend on file order. */
function sortedPackages(): SkillPackage[] {
  return [...SKILL_PACKAGES].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** The read-only Skill list an operator can whitelist from. */
export function listSkills(): SkillSummary[] {
  return sortedPackages().map((pack) => ({
    name: pack.name,
    version: pack.version,
    description: pack.description,
    instructions: pack.instructions,
    network: pack.network === true,
    contentHash: HASHES.get(pack.name) ?? skillContentHash(pack),
    tools: pack.tools.map((tool) => tool.name),
  }));
}

export function getSkillPackage(name: string): SkillPackage | null {
  return PACKAGES_BY_NAME.get(name) ?? null;
}

/** The one message shape for an unregistered-name refusal. */
function unregisteredNamesMessage(names: readonly string[]): string {
  const available = sortedPackages()
    .map((pack) => pack.name)
    .join(", ");
  return `Skill${names.length === 1 ? "" : "s"} ${names.join(", ")} ${names.length === 1 ? "is" : "are"} not registered${
    names.length === 1 ? "" : ""
  }. Available: ${available}.`;
}

export interface SkillWhitelistOptions {
  skillExecutionEnabled?: boolean;
  /** Governed network egress enablement (ADR-0037); defaults to the deployment flag. */
  networkEgressEnabled?: boolean;
  /** Search credential presence; defaults to the configured provider's environment. */
  searchCredentialConfigured?: boolean;
  /** `fixture` replay needs no credential; defaults to the deployment mode. */
  egressMode?: "live" | "fixture";
}

/**
 * The governed-egress refusal for a package set, or null when the packages do not
 * need the network or the deployment can provide it (ADR-0037 decision 6). A
 * networked package is useless without the port, so saving or starting it is
 * refused rather than letting every invocation fail at runtime.
 */
export function skillNetworkError(
  packages: readonly SkillPackage[],
  options: SkillWhitelistOptions = {},
): string | null {
  const networkNames = packages.filter((pack) => pack.network === true).map((pack) => pack.name);
  if (networkNames.length === 0) return null;
  const enabled = options.networkEgressEnabled ?? isNetworkEgressEnabled();
  const names = networkNames.join(", ");
  if (!enabled) {
    return `Skill ${names} requires governed network egress, which is not enabled on this deployment (NETWORK_EGRESS_ENABLED). Enable it and configure the search provider before saving or starting this Question.`;
  }
  // Fixture replay spends no key, so a fixture-mode deployment may whitelist a
  // networked package without the search credential; live mode needs the key.
  let mode: "live" | "fixture";
  try {
    mode = options.egressMode ?? resolveEgressMode();
  } catch (error) {
    return `Skill ${names} requires governed network egress, but the deployment's egress mode is invalid: ${(error as Error).message}`;
  }
  const credential = options.searchCredentialConfigured ?? isSearchCredentialConfigured();
  if (mode !== "fixture" && !credential) {
    return `Skill ${names} requires governed network egress, but the search credential is not configured on this deployment. Set ${searchCredentialEnvName()} before saving or starting this Question.`;
  }
  return null;
}

/** Why a whitelist cannot be saved or started, or null when it is valid. */
export function skillWhitelistError(
  names: readonly string[],
  options: SkillWhitelistOptions = {},
): string | null {
  if (names.length === 0) return null;
  const enabled = options.skillExecutionEnabled ?? isSkillExecutionEnabled();
  // While Skills are hidden (the pilot default), a stored whitelist is inert: it
  // is never executed and it must not make a save or Ready fail (#120). A
  // deployment that enables Skills validates the whitelist again.
  if (!enabled) return null;
  const unknown = names.filter((name) => getSkillPackage(name) === null);
  if (unknown.length > 0) {
    return `${unregisteredNamesMessage(unknown)} The question cannot be saved or started with a missing Skill.`;
  }
  const packages = resolveSkillPackages(names);
  return skillNetworkError(packages, options);
}

/** Throws a registry error for an unregistered name (repository- and seed-time guard). */
export function assertRegisteredSkills(names: readonly string[]): void {
  // A hidden/inert whitelist may name a package this deployment no longer ships;
  // it can never execute, so it must not block a write (#120).
  if (!isSkillExecutionEnabled()) return;
  const unknown = names.filter((name) => getSkillPackage(name) === null);
  if (unknown.length > 0) throw new SkillRegistryError(unregisteredNamesMessage(unknown));
}

/** Resolves whitelisted names to packages, refusing an unregistered name. */
export function resolveSkillPackages(names: readonly string[]): SkillPackage[] {
  assertRegisteredSkills(names);
  const seen = new Set<string>();
  const packages: SkillPackage[] = [];
  for (const name of names) {
    if (seen.has(name)) continue;
    seen.add(name);
    const pack = getSkillPackage(name);
    if (pack) packages.push(pack);
  }
  return packages;
}

/**
 * Builds the Tool set and executor for one Turn. Each call is recorded before it
 * returns (success or failure) so the engine can write the evidence even when the
 * adapter turns a thrown handler error into a failed `tool_result`.
 *
 * Only a package declaring `network: true` receives the governed egress port; an
 * undeclared handler has no network seam, and a declared handler without a port
 * (network disabled, credential missing, or a Session pinned before the capability
 * existed) fails closed with a recorded refusal instead of an empty success.
 */
export function createSkillToolkit(
  packages: readonly SkillPackage[],
  options: SkillToolkitOptions = {},
): SkillToolkit {
  const owners = new Map<string, SkillPackage>();
  const tools: ProviderTool[] = [];
  for (const pack of packages) {
    for (const tool of pack.tools) {
      owners.set(tool.name, pack);
      // The package's instruction text is operator-facing review copy; it also
      // reaches the model as guidance on the Tool it belongs to.
      tools.push({
        ...tool,
        description: `${tool.description} Skill ${pack.name} v${pack.version}: ${pack.instructions}`,
      });
    }
  }
  const invocations: RecordedSkillInvocation[] = [];
  const egress = options.egress ?? null;
  const execute = async (call: { id: string; name: string; arguments: string }): Promise<string> => {
    const pack = owners.get(call.name);
    if (!pack) throw new SkillInvocationError(`"${call.name}" is not a Tool of the whitelisted Skills.`);
    const invocation: RecordedSkillInvocation = {
      skill: pack.name,
      skillVersion: pack.version,
      skillHash: HASHES.get(pack.name) ?? skillContentHash(pack),
      tool: call.name,
      callId: call.id || null,
      arguments: call.arguments,
      ok: false,
      result: null,
      error: null,
    };
    invocations.push(invocation);
    let args: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(call.arguments);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error("Tool arguments must be a JSON object.");
      }
      args = parsed as Record<string, unknown>;
    } catch (error) {
      const message = `Invalid arguments for ${call.name}: ${(error as Error).message}`;
      invocation.error = message;
      throw new SkillInvocationError(message);
    }
    const handler = pack.handlers[call.name];
    if (!handler) {
      const message = `Skill "${pack.name}" has no handler for "${call.name}".`;
      invocation.error = message;
      throw new SkillInvocationError(message);
    }
    const networkDeclared = pack.network === true;
    if (networkDeclared && egress === null) {
      const message = `Skill "${pack.name}" declares governed network access, but network egress is not available to this Session (NETWORK_EGRESS_ENABLED or the search credential is missing). The Tool was not run.`;
      invocation.error = message;
      throw new SkillInvocationError(message);
    }
    const context: SkillToolContext = { egress: networkDeclared ? egress : null };
    try {
      const result = await handler(args, context);
      if (typeof result !== "string") {
        throw new Error("The handler returned a non-string result.");
      }
      // The result is fed back into the model context, so bound it explicitly.
      const bounded = result.length > 20_000 ? `${result.slice(0, 20_000)}…` : result;
      invocation.ok = true;
      invocation.result = bounded;
      return bounded;
    } catch (error) {
      const message = (error as Error).message;
      invocation.error = message;
      throw new SkillInvocationError(message);
    }
  };
  return { tools, execute, invocations: () => invocations.map((invocation) => ({ ...invocation })) };
}
