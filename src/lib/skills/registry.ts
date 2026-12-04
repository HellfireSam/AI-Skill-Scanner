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
import type { ProviderTool } from "../provider/types";
import type {
  RecordedSkillInvocation,
  SkillPackage,
  SkillSummary,
  SkillToolkit,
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

/** Why a whitelist cannot be saved or started, or null when it is valid. */
export function skillWhitelistError(
  names: readonly string[],
  options: { skillExecutionEnabled?: boolean } = {},
): string | null {
  if (names.length === 0) return null;
  const enabled = options.skillExecutionEnabled ?? isSkillExecutionEnabled();
  if (!enabled) {
    return "Skill execution is disabled for this deployment (SKILL_EXECUTION_ENABLED), so a Skill whitelist cannot be saved or started.";
  }
  const unknown = names.filter((name) => getSkillPackage(name) === null);
  if (unknown.length > 0) {
    return `${unregisteredNamesMessage(unknown)} The question cannot be saved or started with a missing Skill.`;
  }
  return null;
}

/** Throws a registry error for an unregistered name (repository- and seed-time guard). */
export function assertRegisteredSkills(names: readonly string[]): void {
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
 */
export function createSkillToolkit(packages: readonly SkillPackage[]): SkillToolkit {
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
    try {
      const result = handler(args);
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
