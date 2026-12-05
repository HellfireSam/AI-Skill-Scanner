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

/** The enabled default instrument for a new Conversation Question. */
export function conversationInstrumentDefaults(): ConversationInstrumentDefaults {
  const catalogue = loadDefaultConversationRubricCatalogue();
  return {
    instrumentVersion: catalogue.instrumentVersion,
    dimensionWeights: dimensionWeightsOf(catalogue),
    fields: defaultEnabledInstrumentFields(catalogue).map((field, index) => ({ ...field, sortOrder: index })),
  };
}
