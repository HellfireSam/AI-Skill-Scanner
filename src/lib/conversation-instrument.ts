/**
 * The default Conversation assessment instrument (ADR-0036; ADR-0057; #59, #165, #281).
 *
 * The current Conversation instrument is the **fixed five locked prompt rubrics**
 * (`src/lib/conversation-fixed-rubrics.ts`) plus each Question's own case-specific
 * Deliverable rows: the Deliverable dimension has no platform default, so a
 * Conversation with no Deliverable field is Not Ready. The committed developer
 * catalogue `data/instruments/conversation-default.json` now declares only the
 * five locked rubrics; it is the seed's starting source, never an authoring
 * default. The current per-Question instrument is generated in
 * `docs/question-bank/instrument-catalogue.md`.
 *
 * A per-Question `questions/<key>/rubric.json` is a **seed-authored revision**
 * only: the seed applies its Deliverable rows when it creates that Question
 * (`conversationInstrumentFromCatalogue`), and it is never a default or a library
 * source for authoring. The runtime scores from the pinned database
 * configuration; it never reads a catalogue file. The legacy `template`/opt-in
 * declarations remain readable for grandfathered developer material only.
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
  /** The catalogue's enabled fields — for the current developer catalogue, the five locked prompt rubrics. */
  fields: RubricField[];
}

/** The whole pinned developer catalogue for the Rubric Field library (fixed rubrics plus any legacy opt-in fields). */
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
 * The constant developer catalogue for a seeded Conversation Question: the five
 * locked prompt rubrics plus whatever case-specific Deliverable rows the caller
 * supplies. It never depends on the Question key.
 */
export function conversationInstrumentDefaults(): ConversationInstrumentDefaults {
  return conversationInstrumentFromCatalogue(loadDefaultConversationRubricCatalogue());
}

/**
 * Every field in the constant developer catalogue, including any legacy opt-in
 * fields. This is the seed source, not the Browse-defaults library: the library
 * filters it to the pure-4D process fields below (ADR-0052). The runtime never
 * reads the file; it scores from the pinned database configuration.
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
 * ("This case's brief") and a fixed rubric such as `conv_output_validation`
 * stay out, so the library offers framework-derived process fields only, in the
 * same list for every Question Type. The field shape and plain-word provenance
 * travel with the copy unchanged.
 */
export function fourDLibraryFields(): ConversationRubricCatalogueField[] {
  return conversationInstrumentCatalogue().fields.filter(
    (field) => field.dimension === "prompt" && fourDCompetencyOf(field.sourceRef ?? "") !== null,
  );
}
