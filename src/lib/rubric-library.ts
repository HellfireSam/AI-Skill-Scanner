/**
 * Grouping for the global 4D rubric-field library (#188).
 *
 * The library is one list of framework-derived process fields, so it is read by
 * the four 4D competencies rather than by the scoring dimension: Delegation,
 * Description, Discernment and Diligence, in the framework's order. Within a
 * competency the fields follow the behavioural-indicator number their provenance
 * names, so the dialog reads 1, 2, 4, 5 … rather than the catalogue's sort order.
 *
 * Pure and client-safe: the fields themselves are resolved server-side and passed
 * to the workbench, so this module never touches the catalogue loader.
 */

export type FourDCompetency = "Delegation" | "Description" | "Discernment" | "Diligence";

/** The framework's competency order. */
export const FOUR_D_COMPETENCIES: readonly FourDCompetency[] = [
  "Delegation",
  "Description",
  "Discernment",
  "Diligence",
];

export interface FourDLibraryGroup<T> {
  competency: FourDCompetency;
  fields: T[];
}

const FOUR_D_PROVENANCE = "Anthropic's 4D Framework";
const COMPETENCY_SOURCE = /Anthropic's 4D Framework · (Delegation|Description|Discernment|Diligence)/;
const INDICATOR_SOURCE = /#(\d+)/;

/**
 * The competency a field's provenance names, or null when the provenance is not
 * purely 4D-derived. A composite whose provenance starts with another source
 * (`Self-designed + Anthropic's 4D Framework …`) is not a framework indicator, so
 * it names no competency and never enters the global library.
 */
export function fourDCompetencyOf(sourceRef: string): FourDCompetency | null {
  if (!sourceRef.startsWith(FOUR_D_PROVENANCE)) return null;
  const match = COMPETENCY_SOURCE.exec(sourceRef);
  return match ? (match[1] as FourDCompetency) : null;
}

function indicatorNumber(sourceRef: string): number {
  const match = INDICATOR_SOURCE.exec(sourceRef);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

/**
 * Group the library fields by competency, in framework order, then by indicator
 * number. Fields that name no competency are dropped: the library is 4D-only.
 */
export function groupFourDLibraryFields<T extends { sourceRef: string }>(
  fields: readonly T[],
): FourDLibraryGroup<T>[] {
  return FOUR_D_COMPETENCIES.map((competency) => ({
    competency,
    fields: fields
      .filter((field) => fourDCompetencyOf(field.sourceRef) === competency)
      .slice()
      .sort((a, b) => indicatorNumber(a.sourceRef) - indicatorNumber(b.sourceRef)),
  })).filter((group) => group.fields.length > 0);
}
