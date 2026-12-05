import {
  listAttemptFacts,
  listEmployees,
  listFinalScoreFacts,
  listFunctions,
  listQuestionTokenUsage,
  listQuestions,
} from "./repository";
import { resolveFinalScore } from "./attempt-policy";
import { bandOf } from "./scoring";
import {
  DIMENSION_LABELS,
  DIMENSIONS,
  type AttemptAggregation,
  type Dimension,
  type FunctionSummary,
  type ProficiencyBand,
  type QuestionType,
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
  /** Scored Attempts entering the score distributions. */
  attempts: number;
  /** Finished Conversation Attempts with no score by design. */
  awaitingAssessment: number;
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

/**
 * Per-Question usage and attempt counts for the admin dashboard. `attempts`
 * includes awaiting-assessment Conversation Attempts; the scored and awaiting
 * splits drive the band-independent presentation. `tokens` is recorded Agent
 * Under Test usage and excludes Preview Sessions.
 */
export interface QuestionUsageRow {
  questionId: number;
  questionKey: string;
  questionTitle: string;
  type: QuestionType;
  functionSlug: string;
  functionName: string;
  archived: boolean;
  attempts: number;
  scoredAttempts: number;
  /** Instrumented Conversation Attempts still waiting for the queued v3 judge. */
  scoringAttempts: number;
  /** Attempts whose judging terminally failed; never a fabricated score. */
  failedAttempts: number;
  /** Finished Attempts with no score by design (no-rubric Conversation, i.e. not assessed). */
  awaitingAttempts: number;
  avgFinalScore: number | null;
  finalScoreBands: Record<ProficiencyBand, number>;
  finalScoreCount: number;
  tokens: number;
}

export interface DashboardData {
  kpis: DashboardKpis;
  functions: FunctionSummary[];
  histogram: HistogramBin[];
  dimensionAverages: DimensionAverageRow[];
  /** Derived per employee per Question; Conversation-only groups have no score. */
  finalScores: FinalScoreRow[];
  /** Attempt counts, derived Final Scores, bands and token usage per Question. */
  questionUsage: QuestionUsageRow[];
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
  const [allFunctions, employees, allFacts, finalScoreFacts, allQuestions, tokenUsage] = await Promise.all([
    listFunctions(organizationId),
    listEmployees(organizationId),
    listAttemptFacts(organizationId),
    listFinalScoreFacts(organizationId),
    listQuestions(organizationId),
    listQuestionTokenUsage(organizationId),
  ]);
  const functions = filterSlug ? allFunctions.filter((fn) => fn.slug === filterSlug) : allFunctions;
  const visibleSlugs = new Set(functions.map((fn) => fn.slug));
  const facts = allFacts.filter((fact) => visibleSlugs.has(fact.functionSlug));
  const employeesInScope = employees.filter((employee) => visibleSlugs.has(employee.functionSlug));
  const attemptsInScope = finalScoreFacts.filter((fact) => visibleSlugs.has(fact.functionSlug));
  const questionsInScope = allQuestions.filter((question) => visibleSlugs.has(question.functionSlug));

  // Derive Final Scores first: the Function and Question rows both report them.
  const groups = new Map<string, typeof finalScoreFacts>();
  for (const fact of attemptsInScope) {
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
  const average = (values: number[]): number | null =>
    values.length > 0 ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10 : null;
  const isAwaitingAssessment = (fact: (typeof attemptsInScope)[number]): boolean => fact.status === "unscored";

  const awaitingFacts = attemptsInScope.filter(isAwaitingAssessment);
  const awaitingByFunction = new Map<string, number>();
  for (const fact of awaitingFacts) {
    awaitingByFunction.set(fact.functionSlug, (awaitingByFunction.get(fact.functionSlug) ?? 0) + 1);
  }

  const summaries: FunctionSummary[] = functions.map((fn) => {
    const fnFacts = facts.filter((fact) => fact.functionSlug === fn.slug);
    const assessed = new Set(fnFacts.map((fact) => fact.employeeId)).size;
    const avg = average(fnFacts.map((fact) => fact.weightedTotal));
    const bands: Record<ProficiencyBand, number> = { Developing: 0, Proficient: 0, Advanced: 0 };
    for (const fact of fnFacts) {
      if (fact.weightedTotal >= 80) bands.Advanced += 1;
      else if (fact.weightedTotal >= 60) bands.Proficient += 1;
      else bands.Developing += 1;
    }
    const fnFinalScores = finalScores
      .filter((row) => row.functionSlug === fn.slug && row.finalScore !== null)
      .map((row) => row.finalScore as number);
    return {
      slug: fn.slug,
      name: fn.name,
      attempts: fnFacts.length,
      employees: employees.filter((employee) => employee.functionSlug === fn.slug).length,
      assessed,
      avgTotal: avg,
      bands,
      awaitingAttempts: awaitingByFunction.get(fn.slug) ?? 0,
      avgFinalScore: average(fnFinalScores),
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

  const tokensByQuestion = new Map(tokenUsage.map((entry) => [entry.questionId, entry.tokens]));
  const questionUsage: QuestionUsageRow[] = questionsInScope.map((question) => {
    const questionAttempts = attemptsInScope.filter((fact) => fact.questionId === question.id);
    const questionFinalScores = finalScores.filter((row) => row.questionKey === question.key);
    const scoredFinals = questionFinalScores
      .map((row) => row.finalScore)
      .filter((value): value is number => value !== null);
    const finalScoreBands: Record<ProficiencyBand, number> = { Developing: 0, Proficient: 0, Advanced: 0 };
    for (const score of scoredFinals) {
      const band = bandOf(score);
      if (band) finalScoreBands[band] += 1;
    }
    return {
      questionId: question.id,
      questionKey: question.key,
      questionTitle: question.title,
      type: question.type,
      functionSlug: question.functionSlug,
      functionName: question.functionName,
      archived: question.archived,
      // Only finished, visible Attempts are counted, so the columns always
      // reconcile: Attempts = Scored + Awaiting assessment.
      attempts:
        questionAttempts.filter((fact) => fact.status === "scored").length +
        questionAttempts.filter(isAwaitingAssessment).length,
      scoredAttempts: questionAttempts.filter((fact) => fact.status === "scored").length,
      scoringAttempts: questionAttempts.filter((fact) => fact.status === "scoring").length,
      failedAttempts: questionAttempts.filter((fact) => fact.status === "failed").length,
      awaitingAttempts: questionAttempts.filter(isAwaitingAssessment).length,
      avgFinalScore: average(scoredFinals),
      finalScoreBands,
      finalScoreCount: scoredFinals.length,
      tokens: tokensByQuestion.get(question.id) ?? 0,
    };
  });

  const avgTotal = average(facts.map((fact) => fact.weightedTotal));

  return {
    kpis: {
      attempts: facts.length,
      awaitingAssessment: awaitingFacts.length,
      avgTotal,
      employees: employeesInScope.length,
      assessed: new Set(facts.map((fact) => fact.employeeId)).size,
    },
    functions: summaries,
    histogram,
    dimensionAverages,
    finalScores,
    questionUsage,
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
