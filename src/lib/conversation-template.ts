/**
 * The one Conversation template-variable contract (ticket #40; title identifiers
 * #215).
 *
 * A Conversation's Harness Profile carries a system prompt that may reference the
 * reserved runtime variables (`{{problemStatement}}`, `{{materials}}`) and one
 * identifier per Material Item disclosed in the Agent's context. The legacy
 * internal alias `{{questionContext}}` is accepted for saved configurations and
 * pinned templates but is never offered (#322). The identifier is
 * the Material's **exact title** — `{{Vendor policy}}`, `{{Renewal offer}}` — so
 * the author inserts the name they already see. A hidden `{{material_N}}` legacy
 * alias keeps an already-saved positional prompt validating and resolving without
 * ever being offered.
 *
 * Before this module the allowed set was maintained in three places — save-time
 * validation, the Ready gate and the runtime substitution — so adding a variable
 * meant three edits that could silently drift. This module is the single pure,
 * derived contract all consumers share: the document normaliser, the Ready gate,
 * the live preview, the judge criteria substitution and the harness renderer. It
 * has no database, filesystem or Next.js dependency.
 */

/**
 * The reserved runtime variables new authoring offers, in canonical order (#322).
 * `problemStatement` is the product word for the Question statement.
 */
export const CONVERSATION_RESERVED_VARIABLES = ["problemStatement", "materials"] as const;

/**
 * Reserved variables accepted only as legacy aliases: a saved configuration or a
 * pinned template that still names `questionContext` keeps validating and
 * resolving, but the editor never writes or offers it (#322).
 */
export const CONVERSATION_LEGACY_VARIABLES = ["questionContext"] as const;

/**
 * Matches a `{{name}}` placeholder. The name is everything up to the closing
 * braces, so a Material title may contain spaces and punctuation; surrounding
 * whitespace is trimmed (`{{ Vendor policy }}` names `Vendor policy`). Braces are
 * excluded so one token can never swallow another.
 */
export const TEMPLATE_VARIABLE_TOKEN = /\{\{\s*([^{}]+?)\s*\}\}/g;

/**
 * The hidden positional identifier form (`material_1`, `material_2`, …). It is the
 * pre-#215 alias: a saved prompt that uses it still validates and resolves, but it
 * is never offered as a chip or listed as available. A Material title may not use
 * this form, so the two identifier namespaces stay disjoint.
 */
export const LEGACY_MATERIAL_VARIABLE_PATTERN = /^material_([1-9]\d*)$/;

/** The `{{material_N}}` legacy alias for an authored, 1-based Material position. */
export function materialVariable(position: number): string {
  return `material_${position}`;
}

/** Whether a name is the hidden positional identifier form (available or not). */
export function isLegacyMaterialVariable(name: string): boolean {
  return LEGACY_MATERIAL_VARIABLE_PATTERN.test(name);
}

/**
 * The Material identifiers one Question exposes to its templates.
 *
 * `available` are the titles of the items disclosed in the Agent's context (the
 * chips and the listed identifiers); `known` adds every other Material title so a
 * reference to an item toggled out of the context is reported as an unavailable
 * material rather than an unknown variable; `availableAliases` are the hidden
 * `material_N` aliases that still resolve for already-saved prompts.
 */
export interface MaterialIdentifierContext {
  available: readonly string[];
  known: readonly string[];
  /** The hidden positional aliases of in-context items; always present. */
  availableAliases: readonly string[];
}

export const EMPTY_MATERIAL_IDENTIFIER_CONTEXT: MaterialIdentifierContext = {
  available: [],
  known: [],
  availableAliases: [],
};

/**
 * Every variable a Conversation may reference, in canonical order: the reserved
 * runtime variables followed by the Material titles available in the Agent's
 * context, in authored order. The legacy aliases are deliberately absent — they
 * are accepted but never offered or listed.
 */
export function conversationTemplateVariables(
  materialContext: MaterialIdentifierContext = EMPTY_MATERIAL_IDENTIFIER_CONTEXT,
): string[] {
  return [...CONVERSATION_RESERVED_VARIABLES, ...materialContext.available];
}

/**
 * Rewrites the read-only legacy alias to the product identifier (#322). New
 * authoring never writes `{{questionContext}}`; a saved configuration that still
 * carries it keeps resolving, and the next save normalises it so the exported
 * file names `{{problemStatement}}`.
 */
export function normaliseProblemStatementReferences(text: string): string {
  return text.replace(/\{\{\s*questionContext\s*\}\}/g, "{{problemStatement}}");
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
  /** The variables the runtime can supply, in canonical order (aliases excluded). */
  allowed: string[];
  /** The variables the prompt references, in first-seen order. */
  used: string[];
  /** Referenced variables that are neither reserved, a title, nor an alias. */
  unknown: string[];
  /** The Material titles available in the Agent's context. */
  availableMaterials: string[];
  /** Known Material titles (or legacy aliases) the prompt references but cannot supply. */
  unavailableMaterials: string[];
}

/**
 * Derives the contract for one template. Omitting the Material context validates
 * the reserved variables only (an Open-Ended/Multiple Choice path, or a document
 * with no materials). The legacy aliases of in-context items are accepted but do
 * not appear in `allowed` or `availableMaterials`, so nothing can offer them.
 */
export function conversationTemplateContract(
  template: string,
  materialContext: MaterialIdentifierContext = EMPTY_MATERIAL_IDENTIFIER_CONTEXT,
): ConversationTemplateContract {
  const accepted = [
    ...conversationTemplateVariables(materialContext),
    ...CONVERSATION_LEGACY_VARIABLES,
    ...materialContext.availableAliases,
  ];
  const used = deriveTemplateVariables(template);
  const unknown: string[] = [];
  const unavailableMaterials: string[] = [];
  for (const name of used) {
    if (accepted.includes(name)) continue;
    if (materialContext.known.includes(name) || isLegacyMaterialVariable(name)) {
      unavailableMaterials.push(name);
      continue;
    }
    unknown.push(name);
  }
  return {
    allowed: conversationTemplateVariables(materialContext),
    used,
    unknown,
    availableMaterials: [...materialContext.available],
    unavailableMaterials,
  };
}

/**
 * The one refusal message for unsupported variables, or null when all are
 * supported. Unknown names and unavailable Material references stay distinct so an
 * author is told which identifier to use instead; the available list names the
 * exact titles, never the hidden aliases.
 */
export function conversationTemplateError(contract: ConversationTemplateContract): string | null {
  if (contract.unknown.length === 0 && contract.unavailableMaterials.length === 0) return null;
  const parts: string[] = [];
  if (contract.unknown.length > 0) {
    const unknown = contract.unknown;
    parts.push(
      `Unknown template variable${unknown.length === 1 ? "" : "s"} ${unknown
        .map((name) => `{{${name}}}`)
        .join(", ")}. Supported: ${contract.allowed.map((name) => `{{${name}}}`).join(", ")}.`,
    );
  }
  if (contract.unavailableMaterials.length > 0) {
    const unavailable = contract.unavailableMaterials;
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
 * Substitutes the supplied values into one Conversation template — a system
 * prompt, or (with the same contract and values) a Rubric Field's Assessment
 * criteria (#216). An unsupported placeholder is left untouched (validation
 * refuses it before it reaches the runtime), so the same function can render a
 * draft in the workbench without inventing text.
 */
export function renderConversationTemplate(
  template: string,
  variables: Readonly<Record<string, string>>,
): string {
  return template.replace(TEMPLATE_VARIABLE_TOKEN, (match, name: string) => {
    const value = variables[name];
    return value === undefined ? match : value;
  });
}

/** The system-prompt caller's name for {@link renderConversationTemplate}. */
export function renderConversationSystemPrompt(
  template: string,
  variables: Readonly<Record<string, string>>,
): string {
  return renderConversationTemplate(template, variables);
}
