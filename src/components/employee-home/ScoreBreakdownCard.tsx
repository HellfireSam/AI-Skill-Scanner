import type { EmployeeDashboardModel } from "../../lib/employee-dashboard";
import styles from "./Dashboard.module.css";

/** The y-axis steps and gridlines, top label first (the proposal prints 100 → 0). */
const Y_AXIS = [100, 80, 60, 40, 20, 0];

/**
 * Card 3 — "Score breakdown": the employee's average Final Score by Assessment
 * type against the peer average, and the grouped bar chart against the 80
 * target (#397). Only Assessment types the employee has completed appear; a
 * type with no peer yet shows the employee's bar and "No peer average yet"
 * beside the peer average slot. With no completed Assessment the card renders an
 * honest empty state.
 */
export function ScoreBreakdownCard({ breakdown }: { breakdown: EmployeeDashboardModel["breakdown"] }) {
  const target = breakdown.target;
  if (breakdown.types.length === 0) {
    return (
      <section className={styles.card} aria-labelledby="employee-breakdown-title">
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle} id="employee-breakdown-title">
            Score breakdown
          </h2>
        </div>
        <div className={styles.emptyState} role="status">
          <b>No scores yet</b>
          Your average by Assessment type and the peer average appear once you complete an Assessment.
        </div>
      </section>
    );
  }
  const chartLabel = [
    `Mean of completed assessments by type against the peer average and the ${target} target.`,
    ...breakdown.types.map(
      (type) =>
        `${type.type}: you ${type.yourAverage}, ${type.peerAverage === null ? "no peer average yet" : `peers ${type.peerAverage}`}.`,
    ),
  ].join(" ");

  return (
    <section className={styles.card} aria-labelledby="employee-breakdown-title">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="employee-breakdown-title">
          Score breakdown
        </h2>
      </div>

      <div className={styles.breakdownBody}>
        <div className={styles.peers}>
          <h3 className={styles.peersH}>Your performance vs peers</h3>
          <div className={styles.peerRow}>
            <div className={styles.peer}>
              <div className={styles.peerLabel}>Your score</div>
              <div className={`${styles.peerValue} ${styles.num}`}>
                {breakdown.overall.yourAverage}
                <small>/100</small>
              </div>
            </div>
            <div className={styles.peer}>
              <div className={styles.peerLabel}>Peer average</div>
              <div className={`${styles.peerValue} ${styles.num}`}>
                {breakdown.overall.peerAverage === null ? "—" : breakdown.overall.peerAverage}
                {breakdown.overall.peerAverage === null ? null : <small>/100</small>}
              </div>
            </div>
          </div>
          {breakdown.overall.peerAverage === null ? (
            <p className={styles.hint}>No peer average yet — it appears once another employee completes an Assessment.</p>
          ) : null}
        </div>

        <div className={styles.chart}>
          <div className={styles.chartTop}>
            <span className={styles.chartTitle}>Mean of completed assessments</span>
            <span className={styles.legend} aria-hidden="true">
              <span>
                <i />
                You
              </span>
              <span>
                <i />
                Peer average
              </span>
            </span>
          </div>
          <div className={styles.chartMain}>
            <div className={styles.yAxis} aria-hidden="true">
              {Y_AXIS.map((value) => (
                <span key={value}>{value}</span>
              ))}
            </div>
            <div className={styles.plot} role="img" aria-label={chartLabel}>
              {Y_AXIS.map((value) => (
                <i key={`grid-${value}`} className={styles.gridline} style={{ bottom: `${value}%` }} aria-hidden="true" />
              ))}
              <i className={styles.targetLine} style={{ bottom: `${target}%` }} aria-hidden="true" />
              <div className={styles.groups} aria-hidden="true">
                {breakdown.types.map((type) => (
                  <div key={type.type} className={styles.group}>
                    <div className={styles.bars}>
                      <div
                        className={`${styles.barColumn} ${styles.barColumnYou}`}
                        style={{ height: `${type.yourAverage}%` }}
                      >
                        <span className={`${styles.barValue} ${styles.num}`}>{type.yourAverage}</span>
                      </div>
                      {type.peerAverage === null ? null : (
                        <div
                          className={`${styles.barColumn} ${styles.barColumnPeer}`}
                          style={{ height: `${type.peerAverage}%` }}
                        >
                          <span className={`${styles.barValue} ${styles.num}`}>{type.peerAverage}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className={styles.xRow}>
              {breakdown.types.map((type) => (
                <div key={type.type} className={styles.xCell}>
                  <b>{type.type}</b>
                  <span>
                    {type.assessments} assessment{type.assessments === 1 ? "" : "s"} ·{" "}
                    {type.yourAverage >= target
                      ? `${Math.round((type.yourAverage - target) * 10) / 10} above target`
                      : `${Math.round((target - type.yourAverage) * 10) / 10} below target`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
