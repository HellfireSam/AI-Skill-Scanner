import { PeerComparisonTrack } from "@/components/report/PeerComparisonTrack";
import { SectionHeading } from "@/components/ui";
import type { PeerTrackView } from "@/lib/peer-comparison";
import { explainReportScore, type ReportScorePresentation } from "@/lib/score-explanation";
import type { EvaluationResult } from "@/lib/types";

/**
 * The report's Score plate, rendered from a stored presentation. The Session
 * report feeds it the explanation of a stored `EvaluationResult`; the Validation
 * replay log feeds it the certificate's stored dimension roll-up (#192). Both
 * surfaces share this one markup so a score is never presented two ways, and a
 * variant that has no peer seam simply omits the peer track.
 */
export function ReportScorePlate({
  presentation,
  peerTrack = null,
}: {
  presentation: ReportScorePresentation;
  /** The overall single-track peer comparison, when the viewed score and seam allow one. */
  peerTrack?: PeerTrackView | null;
}) {
  return (
    <section className="plate" aria-label="Score">
      <div className="plate-head">
        <SectionHeading title="Score" />
      </div>
      <div className="plate-body">
        <div className={peerTrack ? "report-score-grid" : undefined}>
          <div className="report-score-hero">
            <span className="report-score-total num">{presentation.totalLabel}</span>
            <span className="report-score-out">/ 100</span>
          </div>
          {peerTrack ? (
            <PeerComparisonTrack label="Overall peer comparison" view={peerTrack} variant="overall" />
          ) : null}
        </div>
        <div className="table-wrap report-score-table-wrap">
          <table className="data report-score-table">
            <thead>
              <tr>
                <th>Dimension</th>
                <th className="right report-score-weight">Weight</th>
                <th className="right report-score-weighted">Weighted Score</th>
              </tr>
            </thead>
            <tbody>
              {presentation.rows.map((row) => (
                <tr key={row.dimension}>
                  <td>
                    <span className="row-title">{row.label}</span>
                    {row.detail ? <span className="report-score-detail">{row.detail}</span> : null}
                  </td>
                  <td className="right num">{row.weightLabel}</td>
                  <td className="right num">
                    {row.weightedLabel} <span className="report-score-of">/ {row.weightedOutOfLabel}</span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td className="right num">{presentation.totalWeightLabel}</td>
                <td className="right num">
                  {presentation.totalLabel} <span className="report-score-of">/ {presentation.totalOutOfLabel}</span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </section>
  );
}

/**
 * The Session report's Score section (ticket #178, peer track added by #180).
 *
 * The report's scoring tab opens on the measured result, not an explanation of
 * the scoring model: the hero is the stored score out of 100 and one
 * three-column table prints each dimension's weight and weighted contribution,
 * closed by a totals row. No subtitle, computation or full-marks sentence is
 * printed here — the field-by-field evidence follows below it.
 *
 * The overall peer comparison sits beside the hero on the same single 0–100
 * track the breakdown heads and field rows use (#180); it is absent when the
 * viewed Attempt stored no score, so no comparison is fabricated.
 *
 * This presentation is the report's own half of the score-summary split: the
 * examinee's result view keeps the fuller `ScoreSummary`, so neither surface
 * redecorates the other. Every figure is read from the frozen result.
 *
 * The section is a thin wrapper over the shared `ReportScorePlate`, which the
 * Validation replay log also renders from a certificate's stored roll-up (#192).
 */
export function ReportScoreSection({
  result,
  tokenGoal,
  peerTrack = null,
}: {
  result: EvaluationResult;
  /** The Goal token usage the Attempt was scored against, when known (ADR-0044). */
  tokenGoal: number | null;
  /** The overall single-track peer comparison, when the viewed score and seam allow one. */
  peerTrack?: PeerTrackView | null;
}) {
  return (
    <ReportScorePlate
      presentation={explainReportScore(result, { tokenGoal })}
      peerTrack={peerTrack}
    />
  );
}
