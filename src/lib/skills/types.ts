/**
 * Skill packages (Phase 5, ADR-0035; governed egress ADR-0037, ticket #50).
 *
 * A Skill is a developer-defined, versioned capability package: a manifest
 * (name, version, description, instruction text) plus one or more Tools with a
 * JSON parameter schema and a deterministic in-process handler. Packages are
 * declared in the repository and never authored through the web; an operator only
 * whitelists registered names per Question.
 *
 * The toolkit here turns whitelisted packages into the provider adapter's existing
 * Tool set and records every invocation so the engine can project and freeze it.
 * A handler executes no arbitrary code, spawns no process and opens no sandbox
 * (ADR-0016). A package that declares `network: true` is the one exception to the
 * old no-network reading, and even it never touches the network itself: the engine
 * injects the governed egress port (ADR-0037) and only that port may connect.
 */

import type { EgressPort } from "../egress/types";
import type { ProviderTool, ToolExecutor } from "../provider/types";

/** One Tool a Skill offers; the schema is sent to the model verbatim. */
export type SkillToolDefinition = ProviderTool;

/** What the engine injects into one handler invocation. */
export interface SkillToolContext {
  /**
   * The governed egress port, present only for a package declaring
   * `network: true`. An undeclared handler receives `null` and therefore has no
   * network seam at all.
   */
  readonly egress: EgressPort | null;
}

/** A handler: validates its own arguments and returns text (may be async). */
export type SkillToolHandler = (
  args: Record<string, unknown>,
  context: SkillToolContext,
) => string | Promise<string>;

export interface SkillPackage {
  /** Stable registry id the Question whitelist references. */
  name: string;
  /** Package version; a change is visible in the content hash. */
  version: string;
  description: string;
  /** Instruction text an operator can read before whitelisting the package. */
  instructions: string;
  /**
   * True when the package's Tools need governed network egress. The declaration
   * joins the content hash, the whitelist validation and the Ready gate, and it is
   * the only way a handler receives the egress port (ADR-0037).
   */
  network?: boolean;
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
  /** True when the package needs governed network egress (ADR-0037). */
  network: boolean;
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

export interface SkillToolkitOptions {
  /**
   * The governed egress port injected into packages declaring `network: true`.
   * Omitted for a Session with network egress unavailable: a declared handler then
   * fails closed with a recorded refusal rather than reaching an empty success.
   */
  egress?: EgressPort | null;
}

export interface SkillToolkit {
  /** The Tools offered to the model for this Turn. */
  tools: ProviderTool[];
  /** Dispatches one Tool call to its package handler. */
  execute: ToolExecutor;
  /** Every invocation observed so far, in call order. */
  invocations: () => RecordedSkillInvocation[];
}
