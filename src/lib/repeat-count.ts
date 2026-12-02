/**
 * Repeat Count aggregation policy (engine-owned; ADR-0012, ADR-0015).
 *
 * This is the port of the legacy `runs.py` policy, moved into the application so
 * the engine no longer pays Python for aggregation. The behaviour is frozen by
 * the G2 parity cases and must not drift — quirks included:
 *
 * - numeric consensus is `int(round(median))`, and Python's `round` is
 *   round-half-to-even, not round-half-up;
 * - agent duration is `int(round(mean))` with the same rounding;
 * - boolean consensus is `truthy * 2 >= runCount`, so a tie resolves to true;
 * - evidence is taken from the first run whose value equals the consensus;
 * - the output comes from the run with the fewest disagreements (first on ties);
 * - a single run is returned unchanged.
 *
 * `scripts/parity/legacy-runs-policy.py` is the frozen reference; `npm run
 * test:parity` proves this module reproduces the committed oracle cases.
 */

export interface Judgement {
  value: number | boolean;
  evidence?: string;
}

export type JudgementMap = Record<string, Judgement>;

export interface Tokens {
  input?: number;
  output?: number;
  total?: number;
}

export interface RunAggregate {
  agentOutput?: string;
  outputValues?: JudgementMap;
  promptValues?: JudgementMap;
  tokens?: Tokens;
  agentDurationMs?: number;
  model?: string | null;
  [key: string]: unknown;
}

/** Question.n_runs is 1–5; clamping lives here so every caller agrees. */
export function clampRepeatCount(value: number): number {
  return Math.max(1, Math.min(Math.trunc(value) || 1, 5));
}

export class RepeatCountAggregationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RepeatCountAggregationError";
  }
}

/** Python's round(): round half to even. */
export function pythonRound(value: number): number {
  const floor = Math.floor(value);
  const difference = value - floor;
  if (difference < 0.5) return floor;
  if (difference > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

function median(values: number[]): number {
  const ordered = [...values].sort((a, b) => a - b);
  const count = ordered.length;
  if (count === 0) return 0;
  const middle = Math.floor(count / 2);
  if (count % 2 === 1) return ordered[middle];
  return (ordered[middle - 1] + ordered[middle]) / 2;
}

function asNumber(value: unknown): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function tokenValue(run: RunAggregate, key: keyof Tokens): number {
  const tokens = run.tokens;
  if (!tokens || typeof tokens !== "object") return 0;
  return Math.trunc(asNumber(tokens[key]));
}

function durationOf(run: RunAggregate): number {
  return Math.trunc(asNumber(run.agentDurationMs));
}

function aggregateJudgements(runs: RunAggregate[], key: "outputValues" | "promptValues"): JudgementMap {
  const fieldKeys: string[] = [];
  for (const run of runs) {
    const values = run[key];
    if (!values || typeof values !== "object") continue;
    for (const fieldKey of Object.keys(values)) {
      if (!fieldKeys.includes(fieldKey)) fieldKeys.push(fieldKey);
    }
  }

  const aggregated: JudgementMap = {};
  for (const fieldKey of fieldKeys) {
    const entries: Judgement[] = [];
    for (const run of runs) {
      const values = run[key];
      if (values && Object.prototype.hasOwnProperty.call(values, fieldKey)) {
        entries.push(values[fieldKey]);
      }
    }
    if (entries.length === 0) continue;

    const values = entries.map((entry) => entry.value);
    let consensus: number | boolean;
    if (values.some((value) => typeof value === "boolean")) {
      const truthy = values.filter((value) => value === true).length;
      consensus = truthy * 2 >= values.length;
    } else {
      const numeric = values.filter((value): value is number => typeof value === "number");
      consensus = numeric.length > 0 ? pythonRound(median(numeric)) : 0;
    }

    const matching = entries.find((entry) => entry.value === consensus) ?? entries[0];
    aggregated[fieldKey] = { value: consensus, evidence: matching.evidence ?? "" };
  }
  return aggregated;
}

function mismatchCount(run: RunAggregate, outputValues: JudgementMap, promptValues: JudgementMap): number {
  let total = 0;
  for (const [key, aggregate] of [
    ["outputValues", outputValues],
    ["promptValues", promptValues],
  ] as const) {
    for (const [fieldKey, judgement] of Object.entries(aggregate)) {
      const values = run[key];
      const actual = values?.[fieldKey];
      if (actual === undefined || actual.value !== judgement.value) total += 1;
    }
  }
  return total;
}

/** Aggregates N judged runs by the frozen legacy policy. */
export function aggregateRuns(runs: RunAggregate[]): RunAggregate {
  if (runs.length === 0) throw new RepeatCountAggregationError("No runs to aggregate.");
  if (runs.length === 1) return { ...runs[0] };

  const outputValues = aggregateJudgements(runs, "outputValues");
  const promptValues = aggregateJudgements(runs, "promptValues");
  const tokens: Required<Tokens> = {
    input: runs.reduce((sum, run) => sum + tokenValue(run, "input"), 0),
    output: runs.reduce((sum, run) => sum + tokenValue(run, "output"), 0),
    total: runs.reduce((sum, run) => sum + tokenValue(run, "total"), 0),
  };
  const durations = runs.map(durationOf);
  const meanDuration = durations.reduce((sum, value) => sum + value, 0) / durations.length;
  let best = runs[0];
  let bestMismatch = mismatchCount(best, outputValues, promptValues);
  for (const run of runs.slice(1)) {
    const mismatch = mismatchCount(run, outputValues, promptValues);
    if (mismatch < bestMismatch) {
      best = run;
      bestMismatch = mismatch;
    }
  }

  const model = best.model || runs[0].model || null;
  return {
    agentOutput: best.agentOutput ?? "",
    outputValues,
    promptValues,
    tokens,
    agentDurationMs: Math.trunc(pythonRound(meanDuration)),
    model,
  };
}
