import type { EmployeeDashboardModel } from "../../lib/employee-dashboard";
import styles from "./Dashboard.module.css";

/** The y-axis steps and gridlines, top label first (the proposal prints 100 → 0). */
const Y_AXIS = [100, 80, 60, 40, 20, 0];

/**
 * Card 3 — "Your Performance" (T-20261217-001 revision of Score breakdown):
 * the employee's average Final Score by Assessment type against the peer
 * average and the 80 target (#397). The left block shows only **Your score**;
 * the "Your performance vs peers" heading and overall peer-average number are
 * removed. The chart is titled **Score** and keeps the peer-average legend and
 * side-by-side bars; the per-category count/target meta lines are removed.
 * Only Assessment types with a completed Assessment appear; a type with no peer
 * yet shows the employee's bar and omitted peer bar. With no completed
 * Assessment the card renders an honest empty state.
 */
export function ScoreBreakdownCard({ breakdown }: { breakdown: EmployeeDashboardModel["breakdown"] }) {
  const target = breakdown.target;
  if (breakdown.types.length === 0) {
    return (
      <section className={`${styles.card} ${styles.performance}`} aria-labelledby="employee-breakdown-title">
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle} id="employee-breakdown-title">
            Your Performance
          </h2>
        </div>
        <div className={styles.emptyState} role="status">
          <b>No scores yet</b>
          Your average by Assessment type and the peer average appear once you complete an Assessment.
        </div>
      </section>
    );
  }
  const typeColumns = `repeat(${Math.max(1, breakdown.types.length)}, minmax(0, 1fr))`;
  const chartLabel = [
    `Score by Assessment type against the peer average and the ${target} target.`,
    ...breakdown.types.map(
      (type) =>
        `${type.type}: you ${type.yourAverage}, ${type.peerAverage === null ? "no peer average yet" : `peers ${type.peerAverage}`}.`,
    ),
  ].join(" ");

  return (
    <section className={`${styles.card} ${styles.performance}`} aria-labelledby="employee-breakdown-title">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="employee-breakdown-title">
          Your Performance
        </h2>
      </div>

      <div className={styles.breakdownBody}>
        <div className={styles.peers}>
          <div className={styles.peerRow}>
            <div className={styles.peer}>
              <div className={styles.peerLabel}>Your score</div>
              <div className={`${styles.peerValue} ${styles.num}`}>
                {breakdown.overall.yourAverage}
                <small>/100</small>
              </div>
            </div>
          </div>
        </div>

        <div className={styles.chart}>
          <div className={styles.chartTop}>
            <span className={styles.chartTitle}>Score</span>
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
              <div className={styles.groups} style={{ gridTemplateColumns: typeColumns }} aria-hidden="true">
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
            <div className={styles.xRow} style={{ gridTemplateColumns: typeColumns }}>
              {breakdown.types.map((type) => (
                <div key={type.type} className={styles.xCell}>
                  <b>{type.type}</b>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
