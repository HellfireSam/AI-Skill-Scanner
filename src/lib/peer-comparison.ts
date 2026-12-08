/**
 * Peer comparison read model for the Session report (#179).
 *
 * "Peers" are the other employees' stored scored Attempts at the **same Question**
 * in the **same Organization**. Every average is computed from what the engine
 * already froze on those Attempts — the stored Weighted Total and dimension
 * scores for the overall and dimension levels, and the stored per-field results
 * for each Rubric Field key. Nothing here stores or returns a benchmark table or
 * an illustrative constant.
 *
 * The aggregate is pure so the arithmetic is testable without a database; the
 * Organization- and Question-scoped loader lives with the other Session-report
 * reads. The single-track presentation (fill, marker, signed delta line, the
 * thin-sample state) is its own pure module, `peer-comparison-track.ts`, so the
 * view never formats a comparison of its own. The report surfaces (#180) consume
 * one composition over both, `peerTrackFor`, which omits a track where the viewed
 * measure stored no score.
 */

import type { FieldDimension, PeerAttemptFact } from "./types";
import { formatScore } from "./format";
import { buildPeerTrackPresentation, type PeerTrackPresentation } from "./peer-comparison-track";

/** One peer sample: the mean on the 0–100 scale and the Attempts behind it. */
export interface PeerSample {
  /** One-decimal mean, or null when no peer Attempt stored a value. */
  average: number | null;
  /** The peer Attempts that stored a value for this measure. */
  count: number;
}

/**
 * The peer comparison read model for one Question, excluding the viewed employee.
 *
 * These samples are raw data: a sample with a `count` below the presentation
 * threshold still carries its average, so a caller that needs the visible state
 * asks `buildPeerTrackPresentation` in `peer-comparison-track.ts` rather than
 * reading an average directly.
 */
export interface PeerComparison {
  /** The stored Weighted Totals. */
  overall: PeerSample;
  /**
   * The two judged dimensions, keyed by the stored Dimension id. For a
   * Conversation Attempt `output` is the **Deliverable** dimension and `prompt`
   * the **Conversation** dimension.
   */
  dimensions: Record<FieldDimension, PeerSample>;
  /**
   * One sample per **current** Rubric Field key, in key order. A field no peer
   * stored a value for is an explicit `{average: null, count: 0}` so the report
   * can render its below-threshold state; a stored key the current instrument no
   * longer has is ignored, because a historical Attempt renders that field from
   * its own stored result.
   */
  fields: Record<string, PeerSample>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function storedScore(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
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
 * `fieldKeys` is the current Question's Rubric Field keys, so a configured field
 * with no peer data is an explicit empty sample. A stored key outside that list is
 * ignored (see {@link PeerComparison.fields}).
 *
 * Preview Runs never create Attempts, so they cannot enter this seam.
 */
export function aggregatePeerComparison(
  facts: readonly PeerAttemptFact[],
  viewedEmployeeId: number,
  fieldKeys: readonly string[],
): PeerComparison {
  const overallValues: number[] = [];
  const outputValues: number[] = [];
  const promptValues: number[] = [];
  const fieldValues = new Map<string, number[]>();
  for (const key of fieldKeys) fieldValues.set(key, []);
  for (const fact of facts) {
    if (fact.status !== "scored" || fact.employeeId === viewedEmployeeId) continue;
    if (storedScore(fact.weightedTotal)) overallValues.push(fact.weightedTotal);
    if (storedScore(fact.outputScore)) outputValues.push(fact.outputScore);
    if (storedScore(fact.promptScore)) promptValues.push(fact.promptScore);
    const fieldScores = storedFieldScores(fact.resultJson);
    if (fieldScores === null) continue;
    for (const [key, values] of fieldValues) {
      const score = fieldScores.get(key);
      if (score !== undefined) values.push(score);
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

/**
 * One measure's report-ready comparison (#180): the viewed score and its single
 * 0–100 track. A comparison needs a "you" value, so a measure the viewed Attempt
 * never scored (a not-elicited or not-scored field, a dimension with no score, an
 * unscored record) has no view at all — the report omits the track rather than
 * inventing a score to compare. A measure the peer seam does not carry (a stored
 * field key outside the current instrument) is likewise omitted.
 */
export interface PeerTrackView {
  /** The viewed score on the 0–100 scale. */
  you: number;
  /** The viewed score as an interface label, e.g. `66.7%`. */
  youLabel: string;
  /** The fill, dashed marker, signed delta line and thin-sample state. */
  track: PeerTrackPresentation;
}

/**
 * Composes the viewed score with its peer sample into the report's one track, so
 * the view never formats a comparison of its own and never fabricates one. The
 * arithmetic and the below-threshold cutoff stay in `buildPeerTrackPresentation`.
 */
export function peerTrackFor(
  you: number | null | undefined,
  sample: PeerSample | null | undefined,
): PeerTrackView | null {
  if (typeof you !== "number" || !Number.isFinite(you)) return null;
  if (!sample) return null;
  return {
    you,
    youLabel: `${formatScore(you)}%`,
    track: buildPeerTrackPresentation({ you, peerAverage: sample.average, peerCount: sample.count }),
  };
}
