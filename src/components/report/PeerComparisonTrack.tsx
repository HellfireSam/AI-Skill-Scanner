import type { PeerTrackView } from "@/lib/peer-comparison";
import { formatScore } from "@/lib/format";

/**
 * The Session report's single 0–100 peer-comparison track (#180).
 *
 * One visual serves every level — beside the Score hero, at each breakdown head
 * and inside an expanded field row: the viewed score as a solid fill, the peer
 * average as a dashed marker with its label, the peer-Attempt count and the
 * signed delta line. The below-threshold state keeps the fill and the count and
 * replaces the marker and delta with its explicit message, so a thin sample can
 * never read as an average.
 *
 * Everything it prints comes from `PeerTrackView`, which the pure
 * `peerTrackFor` builds from the stored score and the #179 seam; this component
 * formats nothing. The peer average is printed only on the marker label, so the
 * track is not hidden from assistive technology: a screen reader reads the
 * average, the count and the delta, and the readout states the same numbers.
 */
export function PeerComparisonTrack({
  label,
  view,
  /** `overall` sits beside the Score hero, `section` under a breakdown head, `field` inside Feedback. */
  variant = "section",
}: {
  label: string;
  view: PeerTrackView;
  variant?: "overall" | "section" | "field";
}) {
  const { track, youLabel } = view;
  const className =
    variant === "overall"
      ? "report-peer report-peer-overall"
      : variant === "field"
        ? "report-peer report-peer-field"
        : "report-peer report-peer-section";
  return (
    <div className={className}>
      <div className="report-peer-head">
        <span className="report-peer-label">{label}</span>
        <span className="report-peer-count">{track.peerCountLabel}</span>
      </div>
      <div className="report-peer-track">
        <div className="report-peer-fill" style={{ width: `${track.fillPercent}%` }} />
        {track.state === "comparison" ? (
          <span className="report-peer-marker" style={{ left: `${track.markerPercent}%` }}>
            <span className="report-peer-marker-label">Peer average {formatScore(track.markerPercent)}%</span>
          </span>
        ) : null}
      </div>
      <div className="report-peer-readout">
        <span>
          You <b className="num">{youLabel}</b>
        </span>
        {track.state === "comparison" ? (
          <span className="report-peer-delta">{track.deltaLine}</span>
        ) : (
          <span className="report-peer-message">{track.message}</span>
        )}
      </div>
    </div>
  );
}
