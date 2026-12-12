/**
 * The markdown pages the docs generators own and commit.
 *
 * One list so the docs-truth check does not have to re-hardcode each generator's
 * output path. These pages echo source text (ADR status lines, instrument rows),
 * so the retired-token/count rules are enforced on the sources instead; their
 * links are still checked.
 */

export const STATUS_PATH = "STATUS.md";
export const ADR_INDEX_PATH = "docs/adr/README.md";
export const INSTRUMENT_CATALOGUE_PATH = "docs/question-bank/instrument-catalogue.md";

export const GENERATED_PAGES: readonly string[] = [
  STATUS_PATH,
  ADR_INDEX_PATH,
  INSTRUMENT_CATALOGUE_PATH,
];
