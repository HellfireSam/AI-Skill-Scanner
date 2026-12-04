/**
 * Skill packages (Phase 5, ADR-0035, ticket #36).
 *
 * A Skill is a developer-defined, versioned capability package: a manifest
 * (name, version, description, instruction text) plus one or more Tools with a
 * JSON parameter schema and a deterministic in-process handler. Packages are
 * declared in the repository and never authored through the web; an operator only
 * whitelists registered names per Question.
 *
 * The toolkit here turns whitelisted packages into the provider adapter's existing
 * Tool set and records every invocation so the engine can project and freeze it.
 * No handler executes arbitrary code, spawns a process or opens a sandbox
 * (ADR-0016, re-confirmed for Skills).
 */

import type { ProviderTool, ToolExecutor } from "../provider/types";

/** One Tool a Skill offers; the schema is sent to the model verbatim. */
export type SkillToolDefinition = ProviderTool;

/** A deterministic handler: validates its own arguments and returns text. */
export type SkillToolHandler = (args: Record<string, unknown>) => string;

export interface SkillPackage {
  /** Stable registry id the Question whitelist references. */
  name: string;
  /** Package version; a change is visible in the content hash. */
  version: string;
  description: string;
  /** Instruction text an operator can read before whitelisting the package. */
  instructions: string;
  tools: SkillToolDefinition[];
  /** One handler per tool name; a missing handler is a registry error. */
  handlers: Record<string, SkillToolHandler>;
  /**
   * Shared behaviour a handler reads but that lives outside its own source: a
   * module-scope helper function or a constant's evaluated value. The content
   * hash folds these in, so editing shared behaviour changes the package
   * identity even though `handler.toString()` is unchanged (ADR-0035 addendum).
   * Every module-scope helper or constant a handler calls must be declared here.
   */
  behaviourSources?: readonly SkillBehaviourSource[];
}

/** One shared behaviour source: a helper function (hashed by source) or literal text. */
export type SkillBehaviourSource = string | ((...args: never[]) => unknown);

/** The read-only list an operator sees (never includes handler code). */
export interface SkillSummary {
  name: string;
  version: string;
  description: string;
  instructions: string;
  /** SHA-256 over the package manifest, schemas and handler source. */
  contentHash: string;
  tools: string[];
}

/** One recorded Tool activation, projected onto the Turn and frozen in evidence. */
export interface RecordedSkillInvocation {
  skill: string;
  skillVersion: string;
  skillHash: string;
  tool: string;
  /** The provider Tool-call id; null for a test or engine-internal call. */
  callId: string | null;
  /** The raw JSON argument text the model produced. */
  arguments: string;
  ok: boolean;
  result: string | null;
  error: string | null;
}

export interface SkillToolkit {
  /** The Tools offered to the model for this Turn. */
  tools: ProviderTool[];
  /** Dispatches one Tool call to its package handler. */
  execute: ToolExecutor;
  /** Every invocation observed so far, in call order. */
  invocations: () => RecordedSkillInvocation[];
}
