/**
 * The default Conversation assessment instrument (ADR-0036, #59).
 *
 * The catalogue itself is data (`data/instruments/conversation-default.json`):
 * wording, targets, weights, ordering and elicitation are tunable without a code
 * change. This module only resolves the catalogue's **enabled default** — the
 * `required` fields — and its dimension weights for a new Question, the config
 * workbench and the seed. The runtime scores from the pinned database
 * configuration; it never reads the catalogue file.
 */

import {
  defaultEnabledInstrumentFields,
  loadDefaultConversationRubricCatalogue,
  loadQuestionRubricCatalogue,
  type ConversationRubricCatalogue,
} from "./developer-material";
import { validateWeights } from "./scoring";
import { DEFAULT_WEIGHTS, type DimensionWeights, type RubricField } from "./types";

export interface ConversationInstrumentDefaults {
  instrumentVersion: string;
  dimensionWeights: DimensionWeights;
  /** The 13 enabled default fields (8 prompt + 5 output); conditionals are opt-in. */
  fields: RubricField[];
}

/** The whole pinned catalogue for the Rubric Field library (enabled + opt-in). */
export interface ConversationInstrumentCatalogue {
  instrumentVersion: string;
  fields: RubricField[];
}

function dimensionWeightsOf(catalogue: ConversationRubricCatalogue): DimensionWeights {
  const weights: DimensionWeights = { ...DEFAULT_WEIGHTS.conversation };
  for (const dimension of Object.keys(weights) as (keyof DimensionWeights)[]) {
    const value = catalogue.dimensionWeights[dimension];
    if (typeof value === "number" && Number.isFinite(value)) weights[dimension] = value;
  }
  const check = validateWeights("conversation", weights);
  if (!check.ok) {
    throw new Error(`The default Conversation instrument's dimension weights are invalid: ${check.error}`);
  }
  return weights;
}

/** The catalogue a Question resolves to: its own seed file, else the default. */
function resolveCatalogue(questionKey?: string): ConversationRubricCatalogue {
  return questionKey ? loadQuestionRubricCatalogue(questionKey) : loadDefaultConversationRubricCatalogue();
}

/**
 * The enabled instrument for a new Conversation Question: the Question's own
 * seed catalogue (`questions/<key>/rubric.json`) when it has one, otherwise the
 * committed default catalogue.
 */
export function conversationInstrumentDefaults(questionKey?: string): ConversationInstrumentDefaults {
  const catalogue = resolveCatalogue(questionKey);
  return {
    instrumentVersion: catalogue.instrumentVersion,
    dimensionWeights: dimensionWeightsOf(catalogue),
    fields: defaultEnabledInstrumentFields(catalogue).map((field, index) => ({ ...field, sortOrder: index })),
  };
}

/**
 * Every field in the resolved catalogue, including the opt-in conditional ones.
 * The Scoring tab's default library offers these; the runtime never reads the
 * file, it scores from the pinned database configuration.
 */
export function conversationInstrumentCatalogue(questionKey?: string): ConversationInstrumentCatalogue {
  const catalogue = resolveCatalogue(questionKey);
  return {
    instrumentVersion: catalogue.instrumentVersion,
    fields: [...catalogue.fields].sort((a, b) => a.sortOrder - b.sortOrder),
  };
}
