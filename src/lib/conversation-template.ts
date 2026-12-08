/**
 * The one Conversation system-prompt template-variable contract (ticket #40).
 *
 * A Conversation's Harness Profile carries a system prompt that may reference
 * variables the runtime supplies (`{{questionContext}}`, `{{materials}}`, and —
 * when Material Items are disclosed in the Agent's context — one
 * `{{material_N}}` per authored position, ticket #41). Before this module the
 * allowed set was maintained in three places — save-time validation, the Ready
 * gate and the runtime substitution — so adding a variable meant three edits
 * that could silently drift.
 *
 * This module is the single pure, derived contract those three consumers share:
 * the document normaliser validates against it, the Ready gate reports it and the
 * harness renders with it. It has no database, filesystem or Next.js dependency,
 * so the console's live preview uses the identical substitution.
 */

/** The variables every Conversation runtime supplies, in canonical order. */
export const CONVERSATION_RESERVED_VARIABLES = ["questionContext", "materials"] as const;

/** Matches a `{{name}}` placeholder; the name is the first capture group. */
export const TEMPLATE_VARIABLE_TOKEN = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

/** Matches the per-Material identifier a prompt may reference (`material_1`, …). */
export const MATERIAL_VARIABLE_PATTERN = /^material_([1-9]\d*)$/;

/** The `{{material_N}}` variable for an authored, 1-based Material position. */
export function materialVariable(position: number): string {
  return `material_${position}`;
}

/** Whether a variable name is a per-Material identifier (available or not). */
export function isMaterialVariable(name: string): boolean {
  return MATERIAL_VARIABLE_PATTERN.test(name);
}

/**
 * Every variable a Conversation template may reference, in canonical order: the
 * reserved runtime variables followed by the identifiers of the Material Items
 * disclosed in the Agent's context, in authored order.
 */
export function conversationTemplateVariables(availableMaterialIdentifiers: readonly string[] = []): string[] {
  return [...CONVERSATION_RESERVED_VARIABLES, ...availableMaterialIdentifiers];
}

/** Derives the `{{template}}` names a prompt uses, in first-seen order. */
export function deriveTemplateVariables(template: string): string[] {
  const names: string[] = [];
  for (const match of template.matchAll(TEMPLATE_VARIABLE_TOKEN)) {
    if (!names.includes(match[1])) names.push(match[1]);
  }
  return names;
}

export interface ConversationTemplateContract {
  /** The variables the runtime can supply, in canonical order. */
  allowed: string[];
  /** The variables the prompt references, in first-seen order. */
  used: string[];
  /** Referenced variables the runtime cannot supply. */
  unknown: string[];
  /** The `{{material_N}}` identifiers available in the Agent's context. */
  availableMaterials: string[];
  /** The referenced `{{material_N}}` identifiers that are not available. */
  unavailableMaterials: string[];
}

/**
 * Derives the contract for one system prompt. `availableMaterialIdentifiers` are
 * the `{{material_N}}` names the current Material Items disclose to the Agent;
 * omitting them validates the reserved variables only (the pre-#41 behaviour).
 */
export function conversationTemplateContract(
  systemPrompt: string,
  availableMaterialIdentifiers: readonly string[] = [],
): ConversationTemplateContract {
  const allowed = conversationTemplateVariables(availableMaterialIdentifiers);
  const used = deriveTemplateVariables(systemPrompt);
  const unknown = used.filter((name) => !allowed.includes(name));
  return {
    allowed,
    used,
    unknown,
    availableMaterials: [...availableMaterialIdentifiers],
    unavailableMaterials: unknown.filter((name) => isMaterialVariable(name)),
  };
}

/**
 * The one refusal message for unsupported variables, or null when all are
 * supported. Unknown names and unavailable Material references stay distinct so
 * an author is told which identifier to use instead.
 */
export function conversationTemplateError(contract: ConversationTemplateContract): string | null {
  if (contract.unknown.length === 0) return null;
  const parts: string[] = [];
  const genericUnknown = contract.unknown.filter((name) => !isMaterialVariable(name));
  if (genericUnknown.length > 0) {
    parts.push(
      `Unknown template variable${genericUnknown.length === 1 ? "" : "s"} ${genericUnknown
        .map((name) => `{{${name}}}`)
        .join(", ")}. Supported: ${contract.allowed.map((name) => `{{${name}}}`).join(", ")}.`,
    );
  }
  const unavailable = contract.unavailableMaterials;
  if (unavailable.length > 0) {
    const available =
      contract.availableMaterials.length > 0
        ? contract.availableMaterials.map((name) => `{{${name}}}`).join(", ")
        : "none — no Material Item is disclosed in the Agent's context";
    parts.push(
      `Material reference${unavailable.length === 1 ? "" : "s"} ${unavailable
        .map((name) => `{{${name}}}`)
        .join(", ")} not available: no Material Item in the Agent's context has that identifier. Available: ${available}.`,
    );
  }
  return parts.join(" ");
}

/** The literal `{{name}}` snippet the workbench's chips insert (#109). */
export function templateVariableSnippet(name: string): string {
  return `{{${name}}}`;
}

/** What a chip's preview says when its identifier would insert no text (#159). */
export const TEMPLATE_VARIABLE_NOTHING_TO_INSERT =
  "Nothing would be inserted: this identifier resolves to blank text.";

export interface TemplateVariablePreview {
  /** The exact text the identifier inserts now, or the nothing-to-insert sentence. */
  content: string;
  /** Whether `content` is the nothing-to-insert sentence rather than inserted text. */
  empty: boolean;
}

/**
 * What one identifier chip's hover/focus preview shows (#159). The values are the
 * workbench's `conversationTemplateValues`, so this is exactly the content the
 * runtime would substitute — or the nothing-to-insert sentence when the value is
 * missing or blank, so the pop-up never renders an empty panel. Pure, so the
 * decision is testable without a browser.
 */
export function templateVariablePreview(
  values: Readonly<Record<string, string>>,
  name: string,
): TemplateVariablePreview {
  const value = values[name];
  if (value === undefined || value.trim() === "") {
    return { content: TEMPLATE_VARIABLE_NOTHING_TO_INSERT, empty: true };
  }
  return { content: value, empty: false };
}

export interface TemplateInsertion {
  /** The template with the snippet inserted or appended. */
  text: string;
  /** Where the caret belongs after the insertion, immediately after the snippet. */
  caret: number;
}

/**
 * Inserts a template-variable snippet at the caret, or appends it when the field
 * has no cursor (never focused). The selection is replaced when one is present.
 * Indices are clamped to the text so a stale selection captured before a re-render
 * cannot throw or land out of bounds, and a reversed selection still replaces the
 * intended range. Pure so the workbench behaviour is testable without a browser.
 */
export function insertTemplateVariable(
  text: string,
  name: string,
  selection: { start: number; end: number } | null = null,
): TemplateInsertion {
  const snippet = templateVariableSnippet(name);
  const length = text.length;
  if (selection === null) {
    return { text: `${text}${snippet}`, caret: length + snippet.length };
  }
  const start = Math.min(Math.max(selection.start, 0), length);
  const end = Math.min(Math.max(selection.end, 0), length);
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  return {
    text: `${text.slice(0, from)}${snippet}${text.slice(to)}`,
    caret: from + snippet.length,
  };
}

/**
 * Substitutes the supplied values into a template. An unsupported placeholder is
 * left untouched (validation refuses it before it reaches the runtime), so the
 * same function can render a draft prompt in the workbench without inventing text.
 */
export function renderConversationSystemPrompt(
  template: string,
  variables: Readonly<Record<string, string>>,
): string {
  return template.replace(TEMPLATE_VARIABLE_TOKEN, (match, name: string) => {
    const value = variables[name];
    return value === undefined ? match : value;
  });
}
