/**
 * The default Conversation assessment instrument (ADR-0036, #59; #165).
 *
 * The default instrument is **one constant documented template**, independent of
 * the Question: `data/instruments/conversation-default.json` declares its
 * `template: true` fields, and every new Question and type switch resolves that
 * same catalogue whatever the Question key (#165). Browse defaults is a narrower,
 * global view of the catalogue: its pure-4D process fields only (#188, ADR-0052).
 *
 * A per-Question `questions/<key>/rubric.json` is a **seed-authored revision**
 * only: the seed applies it when it creates that Question
 * (`conversationInstrumentFromCatalogue`) and it is never a default or a library
 * source for authoring. The runtime scores from the pinned database
 * configuration; it never reads a catalogue file.
 */

import {
  defaultEnabledInstrumentFields,
  loadDefaultConversationRubricCatalogue,
  type ConversationRubricCatalogue,
  type ConversationRubricCatalogueField,
} from "./developer-material";
import { fourDCompetencyOf } from "./rubric-library";
import { validateWeights } from "./scoring";
import { DEFAULT_WEIGHTS, type DimensionWeights, type RubricField } from "./types";

export interface ConversationInstrumentDefaults {
  instrumentVersion: string;
  dimensionWeights: DimensionWeights;
  /** The fields the catalogue declares as the template (13 by default: 8 prompt + 5 output). */
  fields: RubricField[];
}

/** The whole pinned catalogue for the Rubric Field library (template + opt-in). */
export interface ConversationInstrumentCatalogue {
  instrumentVersion: string;
  fields: ConversationRubricCatalogueField[];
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

/**
 * The enabled instrument a catalogue declares: its explicit `template` fields and
 * dimension weights. The seed calls this with a Question's authored revision, so
 * that data is applied only when the Question is seeded (#165).
 */
export function conversationInstrumentFromCatalogue(
  catalogue: ConversationRubricCatalogue,
): ConversationInstrumentDefaults {
  return {
    instrumentVersion: catalogue.instrumentVersion,
    dimensionWeights: dimensionWeightsOf(catalogue),
    // The catalogue-only template declaration is resolved here and never leaks
    // into the stored Rubric Field shape.
    fields: defaultEnabledInstrumentFields(catalogue).map((field, index) => ({
      key: field.key,
      label: field.label,
      description: field.description,
      kind: field.kind,
      target: field.target,
      weight: field.weight,
      dimension: field.dimension,
      sourceRef: field.sourceRef ?? null,
      sortOrder: index,
    })),
  };
}

/**
 * The constant documented default instrument for every new Conversation Question
 * and every switch to Conversation (#165). It never
 * depends on the Question key: a Question whose key collides with a seeded
 * authored revision still starts from this template.
 */
export function conversationInstrumentDefaults(): ConversationInstrumentDefaults {
  return conversationInstrumentFromCatalogue(loadDefaultConversationRubricCatalogue());
}

/**
 * Every field in the constant documented default catalogue, including the opt-in
 * ones. This is the template/seed source, not the Browse-defaults library: the
 * library filters it to the pure-4D process fields below (ADR-0052). The runtime
 * never reads the file, it scores from the pinned database configuration.
 */
export function conversationInstrumentCatalogue(): ConversationInstrumentCatalogue {
  const catalogue = loadDefaultConversationRubricCatalogue();
  return {
    instrumentVersion: catalogue.instrumentVersion,
    fields: [...catalogue.fields].sort((a, b) => a.sortOrder - b.sortOrder),
  };
}

/**
 * The Scoring tab's one global library (#188): the fields adapted from Anthropic's
 * 4D AI Fluency Framework behavioural indicators for this platform.
 *
 * It is deliberately not the whole catalogue: the case-specific Deliverable fields
 * ("This case's brief") and the self-designed composite (`conv_corrects_error`)
 * stay out, so the library offers framework-derived process fields only, in the
 * same list for every Question Type. The field shape and plain-word provenance
 * travel with the copy unchanged.
 */
export function fourDLibraryFields(): ConversationRubricCatalogueField[] {
  return conversationInstrumentCatalogue().fields.filter(
    (field) => field.dimension === "prompt" && fourDCompetencyOf(field.sourceRef ?? "") !== null,
  );
}
