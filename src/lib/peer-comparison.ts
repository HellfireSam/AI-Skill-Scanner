/**
 * Peer comparison read seam for the Session report (#179).
 *
 * "Peers" are the other employees' stored scored Attempts at the **same Question**
 * in the **same Organization**. The seam has one shape and no invented numbers:
 * every average is computed from what the engine already froze on those Attempts —
 * the stored Weighted Total and dimension scores for the overall and dimension
 * levels, and the stored per-field results for each Rubric Field key. Nothing here
 * stores or returns a benchmark table or an illustrative constant.
 *
 * The module is split by audience:
 * - {@link buildPeerTrackPresentation} is the **pure** 0–100 single-track
 *   presentation helper the report renders from; it decides the fill, the dashed
 *   peer-average marker, the signed delta wording and the explicit thin-sample
 *   state, so the view never formats a comparison of its own.
 * - the aggregate types and {@link aggregatePeerComparison} turn the stored
 *   Attempt facts into the peer samples; the Organization- and Question-scoped
 *   loader lives with the other Session-report reads.
 *
 * The threshold is deliberately in one place: it is a presentation cutoff, not a
 * stored benchmark.
 */

import type { FieldDimension } from "./types";
import type { AttemptStatus } from "./engine/types";

/**
 * The smallest peer-Attempt count the report will present as an average. Below it
 * the track shows the explicit "Not enough peer attempts yet" state rather than an
 * average a thin sample cannot support.
 */
export const PEER_COMPARISON_MIN_ATTEMPTS = 3;

/** The thin-sample state's one wording (interface copy: no terminal full stop). */
export const PEER_TRACK_BELOW_THRESHOLD_MESSAGE = "Not enough peer attempts yet";

/** The 0–100 track's inputs: the viewed score, the peer mean and its sample size. */
export interface PeerTrackInput {
  /** The viewed Attempt's score on the 0–100 scale. */
  you: number;
  /** The peers' mean score on the 0–100 scale; null when no peer stored a value. */
  peerAverage: number | null;
  /** How many peer Attempts backed the average. */
  peerCount: number;
}

/** A comparable sample: a fill, a dashed marker and a signed, worded delta. */
export interface PeerTrackComparison {
  state: "comparison";
  /** Fill width as a percentage of the 0–100 track, one decimal. */
  fillPercent: number;
  /** Dashed peer-average marker position as a percentage of the track, one decimal. */
  markerPercent: number;
  /** The viewed score minus the peer average, one decimal. */
  delta: number;
  /** The signed delta line, e.g. `+5.7 points above peer average`. */
  deltaLine: string;
  /** The peer-Attempt count, e.g. `24 peer attempts`. */
  peerCountLabel: string;
}

/** The explicit thin-sample state: no marker or delta is fabricated. */
export interface PeerTrackBelowThreshold {
  state: "below-threshold";
  /** The viewed score's fill still renders. */
  fillPercent: number;
  /** The peer-Attempt count that was too thin, e.g. `2 peer attempts`. */
  peerCountLabel: string;
  /** `Not enough peer attempts yet`. */
  message: string;
}

export type PeerTrackPresentation = PeerTrackComparison | PeerTrackBelowThreshold;

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

/** A track position: one decimal, clamped to the 0–100 track. */
function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, roundOne(value)));
}

/** `24 peer attempts` / `1 peer attempt`. */
function peerAttemptCountLabel(count: number): string {
  return `${count} peer attempt${count === 1 ? "" : "s"}`;
}

/** The signed delta line, in words; level reads without a fabricated zero sign. */
function deltaLine(delta: number): string {
  if (delta === 0) return "Level with peer average";
  const direction = delta > 0 ? "above" : "below";
  return `${delta > 0 ? "+" : ""}${delta.toFixed(1)} points ${direction} peer average`;
}

/**
 * Turns the viewed score and its peer sample into the single-track presentation
 * data. The delta reads from the rendered (rounded, clamped) positions, so the
 * marker and the delta line never disagree.
 */
export function buildPeerTrackPresentation(input: PeerTrackInput): PeerTrackPresentation {
  const fillPercent = clampPercent(input.you);
  const peerCountLabel = peerAttemptCountLabel(input.peerCount);
  if (input.peerAverage === null || !Number.isFinite(input.peerAverage) || input.peerCount < PEER_COMPARISON_MIN_ATTEMPTS) {
    return {
      state: "below-threshold",
      fillPercent,
      peerCountLabel,
      message: PEER_TRACK_BELOW_THRESHOLD_MESSAGE,
    };
  }
  const markerPercent = clampPercent(input.peerAverage);
  const delta = roundOne(fillPercent - markerPercent);
  return {
    state: "comparison",
    fillPercent,
    markerPercent,
    delta,
    deltaLine: deltaLine(delta),
    peerCountLabel,
  };
}

// ---------------------------------------------------------------------------
// The aggregate
// ---------------------------------------------------------------------------

/** One stored Attempt fact, as the Organization/Question-scoped loader reads it. */
export interface PeerAttemptFact {
  employeeId: number;
  status: AttemptStatus;
  /** The stored Weighted Total, or null when the Attempt stored no total. */
  weightedTotal: number | null;
  /** The stored `output` dimension score (the **Deliverable** on a Conversation). */
  outputScore: number | null;
  /** The stored `prompt` dimension score (the **Conversation** on a Conversation). */
  promptScore: number | null;
  /** The stored `EvaluationResult` JSON the per-field results live in. */
  resultJson: string | null;
}

/** One peer sample: the mean on the 0–100 scale and the Attempts behind it. */
export interface PeerSample {
  /** One-decimal mean, or null when no peer Attempt stored a value. */
  average: number | null;
  /** The peer Attempts that stored a value for this measure. */
  count: number;
}

/** The peer comparison read model for one Question, excluding the viewed employee. */
export interface PeerComparison {
  /** The stored Weighted Totals. */
  overall: PeerSample;
  /**
   * The two judged dimensions, keyed by the stored Dimension id. For a
   * Conversation Attempt `output` is the **Deliverable** dimension and `prompt`
   * the **Conversation** dimension.
   */
  dimensions: Record<FieldDimension, PeerSample>;
  /** One sample per Rubric Field key any stored peer result carried. */
  fields: Record<string, PeerSample>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function storedScore(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function averageOf(values: number[]): PeerSample {
  if (values.length === 0) return { average: null, count: 0 };
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return { average: roundOne(mean), count: values.length };
}

/**
 * The Rubric Field scores one stored Attempt carries, keyed by field key.
 * Historical Attempts store whatever the instrument produced at the time, so a
 * field can be absent or carry a null score; both are a gap, not a zero.
 */
function storedFieldScores(resultJson: string | null): Map<string, number> | null {
  if (!resultJson) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(resultJson);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const scores = new Map<string, number>();
  for (const group of [parsed.fieldResults, parsed.promptFieldResults]) {
    if (!Array.isArray(group)) continue;
    for (const entry of group) {
      if (!isRecord(entry) || typeof entry.key !== "string") continue;
      const score = entry.score;
      if (storedScore(score)) scores.set(entry.key, score);
    }
  }
  return scores;
}

/**
 * Aggregates the stored Attempt facts into the peer samples the Session report
 * prints. Only `scored` Attempts count; the viewed employee's own Attempts never
 * enter a sample, so "peers" means other employees. Overall and dimension values
 * come from the stored attempt totals; field values come from the stored per-field
 * results, skipping an Attempt that stored no value for that field — the count is
 * the number of Attempts the average was actually computed over.
 *
 * Preview Runs never create Attempts, so they cannot enter this seam.
 */
export function aggregatePeerComparison(
  facts: readonly PeerAttemptFact[],
  viewedEmployeeId: number,
): PeerComparison {
  const overallValues: number[] = [];
  const outputValues: number[] = [];
  const promptValues: number[] = [];
  const fieldValues = new Map<string, number[]>();
  for (const fact of facts) {
    if (fact.status !== "scored" || fact.employeeId === viewedEmployeeId) continue;
    if (storedScore(fact.weightedTotal)) overallValues.push(fact.weightedTotal);
    if (storedScore(fact.outputScore)) outputValues.push(fact.outputScore);
    if (storedScore(fact.promptScore)) promptValues.push(fact.promptScore);
    const fieldScores = storedFieldScores(fact.resultJson);
    if (fieldScores === null) continue;
    for (const [key, score] of fieldScores) {
      const values = fieldValues.get(key);
      if (values) values.push(score);
      else fieldValues.set(key, [score]);
    }
  }
  const fields: Record<string, PeerSample> = {};
  for (const key of [...fieldValues.keys()].sort()) {
    fields[key] = averageOf(fieldValues.get(key) ?? []);
  }
  return {
    overall: averageOf(overallValues),
    dimensions: {
      output: averageOf(outputValues),
      prompt: averageOf(promptValues),
    },
    fields,
  };
}
