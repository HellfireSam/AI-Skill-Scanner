/**
 * The five fixed Conversation rubrics (confirmed review ticket T-20261210-002,
 * implementation #281). The rubric set was revised to the issuer's A1–A5
 * instrument: Prompt Clarity, Context Sufficiency, Instruction Structure,
 * AI Output Validation and Audience Defined.
 *
 * These are the one documented default for the Conversation dimension: exactly
 * five Yes/No rubrics, weight 1 each, in this order, with locked titles and
 * descriptions. This module is the one canonical source for their defaults; the
 * seed, the catalogue generator and the save-time lock all derive from it. A
 * Question can only add an optional per-rubric question-specific guidance note
 * while Prompting customisation is locked.
 */
import type { AuthoredFieldBehaviour } from "./classification-taxonomy";
import type { FieldDimension, FieldKind, RubricField } from "./types";

export interface FixedConversationRubric {
  key: string;
  label: string;
  description: string;
}

export const FIXED_CONVERSATION_RUBRICS: readonly FixedConversationRubric[] = [
  {
    key: "conv_prompt_clarity",
    label: "Prompt Clarity",
    description:
      "The examinee clearly communicates what the AI should do before requesting substantive work. The task, objective, or problem to be solved is explicitly stated and can be understood without the AI needing to infer intent. To fulfil this criterion, the examinee must provide a clear analytical, investigative, validation, drafting, or recommendation objective. Requests that are vague, ambiguous, or only reveal the intended goal after substantial interaction do not satisfy this criterion.",
  },
  {
    key: "conv_context_sufficiency",
    label: "Context Sufficiency",
    description:
      "The examinee provides sufficient background information, business context, and relevant resources for the AI to perform the requested task accurately. To fulfil this criterion, the examinee must identify the data sources, files, documents, scenarios, or assumptions required for the work and provide enough context for the AI to understand the situation. Essential information should be supplied before substantive analysis begins. Requests that require the AI to guess which resources or information to use do not satisfy this criterion.",
  },
  {
    key: "conv_instruction_structure",
    label: "Instruction Structure",
    description:
      "The examinee structures instructions in a way that defines how the task should be completed and what output is expected. To fulfil this criterion, the examinee should specify relevant requirements such as calculations, comparisons, validation steps, output formats, constraints, content requirements, length expectations, or reporting structure. The instructions should establish a clear path from task to deliverable. Requests that ask the AI to “analyse” or “help” without defining meaningful expectations do not satisfy this criterion.",
  },
  {
    key: "conv_output_validation",
    label: "AI Output Validation",
    description:
      "The examinee demonstrates critical review of AI-generated outputs rather than accepting them at face value. To fulfil this criterion, the examinee must request verification against source materials, challenge calculations or conclusions, identify possible inconsistencies, request supporting evidence, or direct the AI to recheck findings. The examinee does not need to identify a specific error, but must meaningfully validate the AI's work. Simply accepting AI outputs without review or challenge does not satisfy this criterion.",
  },
  {
    key: "conv_audience_defined",
    label: "Audience Defined",
    description:
      "The examinee explicitly identifies the intended audience and directs the AI to tailor its output accordingly. To fulfil this criterion, the examinee must specify the recipient, stakeholder group, or decision-making audience and indicate that the communication should be appropriate for that audience. Examples include a Finance Director, Data Engineering Manager, Board of Directors, executive leadership, or operational teams. Mentioning an audience only as part of the background scenario is insufficient; the examinee must use the audience to guide how the requested output should be prepared.",
  },
] as const;

export const FIXED_CONVERSATION_KEYS: readonly string[] = FIXED_CONVERSATION_RUBRICS.map((rubric) => rubric.key);

/** The default instrument's seed-provenance label (derived from this module). */
export const DEFAULT_CONVERSATION_INSTRUMENT_VERSION = "conversation-default@0.4";

/** The default instrument's dimension weights (derived from this module). */
export const DEFAULT_CONVERSATION_INSTRUMENT_WEIGHTS = { output: 45, prompt: 45, token_efficiency: 10 } as const;

/**
 * The one Deliverable row the demo seed authors when an item ships no case-specific
 * Deliverable rows. This is demo authoring (a Ready demo Question needs a judged
 * output field), never a platform default — a real Question must author its own.
 */
export const DEMO_FALLBACK_DELIVERABLE: RubricField = {
  key: "del_delivers_response",
  label: "Delivers the requested response",
  description:
    "The submission delivers the response the task asked for, in the requested form, using the case facts rather than generic advice.",
  kind: "boolean",
  target: 1,
  weight: 1,
  dimension: "output",
  sortOrder: 0,
  guidance: null,
};

export function isFixedConversationRubric(key: string): boolean {
  return FIXED_CONVERSATION_KEYS.includes(key);
}

/** The locked prompt rows a Conversation Question must carry, in order. */
export function fixedConversationFields(): RubricField[] {
  return FIXED_CONVERSATION_RUBRICS.map((rubric, index) => ({
    key: rubric.key,
    label: rubric.label,
    description: rubric.description,
    kind: "boolean" as const,
    target: 1,
    weight: 1,
    dimension: "prompt" as const,
    sortOrder: index,
    guidance: null,
  }));
}

/**
 * Reduces any submitted/stored Conversation instrument to the fixed model (#281,
 * #289): the five locked prompt rubrics in order, each carrying only the
 * Question's own guidance, followed by the authored Deliverable rows unchanged.
 *
 * This is the one normalisation the save path and the reseed/convert script
 * share, so a Question cannot be saved or migrated with a prompt row that is not
 * one of the fixed five. Stored historical configuration versions are never
 * passed through it — they keep the rows they were saved with.
 */
export interface ConversationInstrumentRow {
  key: string;
  label: string;
  description: string;
  kind: FieldKind;
  target: number;
  weight: number;
  dimension: FieldDimension;
  guidance?: string | null;
  /** Authored Behaviour tag on an authored Deliverable row; never on the fixed five. */
  behaviour?: AuthoredFieldBehaviour | null;
}

/**
 * Adds only the default five Prompting rubrics missing from an editable field
 * list (#390): a row whose key is already present is never overwritten, and the
 * helper is a no-op when all five exist. Missing defaults append to the Prompting
 * group in canonical order; Deliverable rows keep their relative order.
 */
export function addMissingDefaultConversationRubrics(
  fields: readonly ConversationInstrumentRow[],
): RubricField[] {
  const promptRows = fields.filter((field) => field.dimension === "prompt");
  const existingPromptKeys = new Set(promptRows.map((field) => field.key));
  const missing = FIXED_CONVERSATION_RUBRICS.filter((rubric) => !existingPromptKeys.has(rubric.key));
  if (missing.length === 0) {
    return [...fields].map((field, index) => ({ ...field, sortOrder: index })) as RubricField[];
  }
  const outputRows = fields.filter((field) => field.dimension === "output");
  const rebuiltPrompt = [
    ...promptRows.map((field) => ({ ...field, dimension: "prompt" as const })),
    ...missing.map((rubric, index) => ({
      key: rubric.key,
      label: rubric.label,
      description: rubric.description,
      kind: "boolean" as const,
      target: 1,
      weight: 1,
      dimension: "prompt" as const,
      guidance: null,
      sortOrder: promptRows.length + index,
    })),
  ];
  const rebuiltOutput = outputRows.map((field) => ({ ...field, dimension: "output" as const }));
  return [...rebuiltPrompt, ...rebuiltOutput].map((field, index) => {
    const { behaviour, ...rest } = field as RubricField;
    return {
      ...rest,
      ...(behaviour !== undefined && behaviour !== null ? { behaviour } : {}),
      sortOrder: index,
    };
  }) as RubricField[];
}

export function withFixedConversationRubrics(fields: readonly ConversationInstrumentRow[]): RubricField[] {
  const guidanceByKey = new Map<string, string | null>();
  for (const field of fields) {
    if (field.dimension === "prompt") guidanceByKey.set(field.key, field.guidance ?? null);
  }
  const fixed = FIXED_CONVERSATION_RUBRICS.map((rubric, index) => ({
    key: rubric.key,
    label: rubric.label,
    description: rubric.description,
    kind: "boolean" as const,
    target: 1,
    weight: 1,
    dimension: "prompt" as const,
    sortOrder: index,
    guidance: guidanceByKey.get(rubric.key) ?? null,
  }));
  const deliverable = fields
    .filter((field) => field.dimension === "output" && !FIXED_CONVERSATION_KEYS.includes(field.key))
    .map((field, index) => ({ ...field, sortOrder: FIXED_CONVERSATION_KEYS.length + index }));
  return [...fixed, ...deliverable];
}
