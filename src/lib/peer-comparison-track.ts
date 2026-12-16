/**
 * The Session report's single-track peer comparison presentation (#179).
 *
 * Pure and view-model only: no database, browser or network. It turns the viewed
 * score and one peer sample into the data the report renders — the 0–100 track
 * fill, the dashed peer-average marker, the signed delta line and its wording, and
 * the explicit no-peers state — so the view never formats a comparison of its
 * own.
 *
 * The threshold is deliberately in one place and is a presentation cutoff, not a
 * stored benchmark (#392: one peer Attempt is enough to show the average and
 * delta). The delta line matches the approved prototype comp: the signed number
 * plus the direction word (`+5.7 points above peer average`,
 * `-23.8 points below peer average`), and level reads in words.
 */

/**
 * The smallest peer-Attempt count the report will present as an average (#392:
 * **1**). Zero peers shows the explicit "No peer attempts yet" state; one peer
 * Attempt already shows the average and the signed delta.
 */
export const PEER_COMPARISON_MIN_ATTEMPTS = 1;

/** The no-peers state's one wording (interface copy: no terminal full stop). */
export const PEER_TRACK_BELOW_THRESHOLD_MESSAGE = "No peer attempts yet";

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
  /** The peer-Attempt count, e.g. `0 peer attempts`. */
  peerCountLabel: string;
  /** `No peer attempts yet`. */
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
 * data. The positions are clamped to the track for rendering; the delta is
 * computed from the rounded scores (not the clamped positions), so a score outside
 * 0–100 never truncates the real difference.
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
  const delta = roundOne(roundOne(input.you) - roundOne(input.peerAverage));
  return {
    state: "comparison",
    fillPercent,
    markerPercent,
    delta,
    deltaLine: deltaLine(delta),
    peerCountLabel,
  };
}
