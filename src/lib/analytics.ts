import { listAttemptFacts, listEmployees, listFinalScoreFacts, listFunctions } from "./repository";
import { resolveFinalScore } from "./attempt-policy";
import {
  DIMENSION_LABELS,
  DIMENSIONS,
  type AttemptAggregation,
  type Dimension,
  type FunctionSummary,
  type ProficiencyBand,
} from "./types";

export interface HistogramBin {
  label: string;
  min: number;
  max: number;
  counts: Record<string, number>;
  total: number;
}

export interface DimensionAverageRow {
  dimension: Dimension;
  label: string;
  byFunction: Record<string, number | null>;
}

export interface DashboardKpis {
  attempts: number;
  avgTotal: number | null;
  employees: number;
  assessed: number;
}

/** One employee/Question Final Score derived from stored Attempts by policy. */
export interface FinalScoreRow {
  employeeId: number;
  functionSlug: string;
  questionKey: string;
  questionTitle: string;
  aggregation: AttemptAggregation;
  finalScore: number | null;
  basedOnAttemptId: number | null;
  attemptCount: number;
  scoredAttemptCount: number;
}

export interface DashboardData {
  kpis: DashboardKpis;
  functions: FunctionSummary[];
  histogram: HistogramBin[];
  dimensionAverages: DimensionAverageRow[];
  /** Derived per employee per Question; Conversation-only groups have no score. */
  finalScores: FinalScoreRow[];
  filteredFunction: string | null;
}

const BINS = [
  { label: "0–19", min: 0, max: 20 },
  { label: "20–39", min: 20, max: 40 },
  { label: "40–59", min: 40, max: 60 },
  { label: "60–79", min: 60, max: 80 },
  { label: "80–100", min: 80, max: 100.0001 },
];

const BAND_KEYS: ProficiencyBand[] = ["Developing", "Proficient", "Advanced"];

const DIMENSION_COLUMN: Record<Dimension, string> = {
  output: "outputScore",
  prompt: "promptScore",
  token_efficiency: "tokenScore",
  time_spent: "timeScore",
  execution_time: "executionScore",
};

export async function buildDashboard(
  organizationId: number,
  filterSlug: string | null,
): Promise<DashboardData> {
  const [allFunctions, employees, allFacts, finalScoreFacts] = await Promise.all([
    listFunctions(organizationId),
    listEmployees(organizationId),
    listAttemptFacts(organizationId),
    listFinalScoreFacts(organizationId),
  ]);
  const functions = filterSlug ? allFunctions.filter((fn) => fn.slug === filterSlug) : allFunctions;
  const visibleSlugs = new Set(functions.map((fn) => fn.slug));
  const facts = allFacts.filter((fact) => visibleSlugs.has(fact.functionSlug));
  const employeesInScope = employees.filter((employee) => visibleSlugs.has(employee.functionSlug));

  const summaries: FunctionSummary[] = functions.map((fn) => {
    const fnFacts = facts.filter((fact) => fact.functionSlug === fn.slug);
    const assessed = new Set(fnFacts.map((fact) => fact.employeeId)).size;
    const avg =
      fnFacts.length > 0 ? fnFacts.reduce((sum, fact) => sum + fact.weightedTotal, 0) / fnFacts.length : null;
    const bands: Record<ProficiencyBand, number> = { Developing: 0, Proficient: 0, Advanced: 0 };
    for (const fact of fnFacts) {
      if (fact.weightedTotal >= 80) bands.Advanced += 1;
      else if (fact.weightedTotal >= 60) bands.Proficient += 1;
      else bands.Developing += 1;
    }
    return {
      slug: fn.slug,
      name: fn.name,
      attempts: fnFacts.length,
      employees: employees.filter((employee) => employee.functionSlug === fn.slug).length,
      assessed,
      avgTotal: avg === null ? null : Math.round(avg * 10) / 10,
      bands,
    };
  });

  const histogram: HistogramBin[] = BINS.map((bin) => {
    const counts: Record<string, number> = {};
    let total = 0;
    for (const fn of functions) counts[fn.slug] = 0;
    for (const fact of facts) {
      if (fact.weightedTotal >= bin.min && fact.weightedTotal < bin.max) {
        counts[fact.functionSlug] = (counts[fact.functionSlug] ?? 0) + 1;
        total += 1;
      }
    }
    return { label: bin.label, min: bin.min, max: bin.max, counts, total };
  });

  const dimensionAverages: DimensionAverageRow[] = DIMENSIONS.map((dimension) => {
    const column = DIMENSION_COLUMN[dimension] as keyof (typeof facts)[number];
    const byFunction: Record<string, number | null> = {};
    for (const fn of functions) {
      const values = facts
        .filter((fact) => fact.functionSlug === fn.slug)
        .map((fact) => fact[column] as number | null)
        .filter((value): value is number => value !== null && value !== undefined);
      byFunction[fn.slug] =
        values.length > 0
          ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
          : null;
    }
    return { dimension, label: DIMENSION_LABELS[dimension], byFunction };
  });

  const groups = new Map<string, typeof finalScoreFacts>();
  for (const fact of finalScoreFacts) {
    if (!visibleSlugs.has(fact.functionSlug)) continue;
    const key = `${fact.employeeId}:${fact.questionId}`;
    const group = groups.get(key) ?? [];
    group.push(fact);
    groups.set(key, group);
  }
  const finalScores: FinalScoreRow[] = [...groups.values()].map((group) => {
    const first = group[0];
    const resolved = resolveFinalScore(group, first.attemptAggregation);
    return {
      employeeId: first.employeeId,
      functionSlug: first.functionSlug,
      questionKey: first.questionKey,
      questionTitle: first.questionTitle,
      aggregation: first.attemptAggregation,
      finalScore: resolved.finalScore,
      basedOnAttemptId: resolved.basedOnAttemptId,
      attemptCount: resolved.attemptCount,
      scoredAttemptCount: resolved.scoredAttemptCount,
    };
  });

  const avgTotal =
    facts.length > 0 ? Math.round((facts.reduce((sum, fact) => sum + fact.weightedTotal, 0) / facts.length) * 10) / 10 : null;

  return {
    kpis: {
      attempts: facts.length,
      avgTotal,
      employees: employeesInScope.length,
      assessed: new Set(facts.map((fact) => fact.employeeId)).size,
    },
    functions: summaries,
    histogram,
    dimensionAverages,
    finalScores,
    filteredFunction: filterSlug,
  };
}

export function bandColor(band: ProficiencyBand): string {
  if (band === "Advanced") return "var(--ready)";
  if (band === "Proficient") return "var(--measure)";
  return "var(--pending)";
}

export const FUNCTION_COLORS = [
  "var(--series-1)",
  "var(--series-2)",
  "var(--series-3)",
  "var(--series-4)",
  "var(--muted)",
  "var(--graphite)",
];

export { BAND_KEYS };
