import { BREAKDOWN, SCORE_TARGET } from "./static-figures";
import { Icon } from "./icons";
import styles from "./Dashboard.module.css";

/** The y-axis steps and gridlines, top label first (the proposal prints 100 → 0). */
const Y_AXIS = [100, 80, 60, 40, 20, 0];

/**
 * Card 3 — "Score breakdown": the employee's weighted score against the peer
 * average, and the grouped bar chart of the three assessment types against peer
 * averages and the 80 target. All figures are approved static figures; the
 * chart is a labelled image so its meaning survives a screen reader.
 */
export function ScoreBreakdownCard() {
  const chartLabel = [
    `Mean of completed assessments by type against the peer average and the ${SCORE_TARGET} target.`,
    ...BREAKDOWN.types.map(
      (type) => `${type.name}: you ${type.you} (${type.movement}), peers ${type.peer}.`,
    ),
  ].join(" ");

  return (
    <section className={styles.card} aria-labelledby="employee-breakdown-title">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="employee-breakdown-title">
          Score breakdown
        </h2>
        <Icon name="info" className={styles.info} />
        <span className={styles.hRight}>
          <span className={styles.weightedScore}>Weighted score</span>
          <span className={`${styles.weightedScoreValue} ${styles.num}`}>{BREAKDOWN.weightedScore}</span>
        </span>
      </div>

      <div className={styles.breakdownBody}>
        <div className={styles.peers}>
          <h3 className={styles.peersH}>Your performance vs peers</h3>
          <div className={styles.peerRow}>
            <div className={styles.peer}>
              <div className={styles.peerLabel}>Your score</div>
              <div className={`${styles.peerValue} ${styles.num}`}>
                {BREAKDOWN.peers.yourScore}
                <small>/100</small>
              </div>
            </div>
            <div className={styles.peer}>
              <div className={styles.peerLabel}>Peer average</div>
              <div className={`${styles.peerValue} ${styles.num}`}>
                {BREAKDOWN.peers.average}
                <small>/100</small>
              </div>
            </div>
          </div>
          <div className={styles.peerDelta}>
            <Icon name="up" />
            <span>+{BREAKDOWN.peers.delta} vs peers</span>
          </div>
        </div>

        <div className={styles.chart}>
          <div className={styles.chartTop}>
            <span className={styles.chartTitle}>Mean of completed assessments by type · 0–100</span>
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
              <i className={styles.targetLine} style={{ bottom: `${SCORE_TARGET}%` }} aria-hidden="true" />
              <div className={styles.groups} aria-hidden="true">
                {BREAKDOWN.types.map((type) => (
                  <div key={type.name} className={styles.group}>
                    <div className={styles.bars}>
                      <div
                        className={`${styles.barColumn} ${styles.barColumnYou}`}
                        style={{ height: `${type.you}%` }}
                      >
                        <span className={`${styles.barValue} ${styles.num}`}>
                          {type.you} <em>({type.movement})</em>
                        </span>
                      </div>
                      <div
                        className={`${styles.barColumn} ${styles.barColumnPeer}`}
                        style={{ height: `${type.peer}%` }}
                      >
                        <span className={`${styles.barValue} ${styles.num}`}>{type.peer}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className={styles.xRow}>
              {BREAKDOWN.types.map((type) => (
                <div key={type.name} className={styles.xCell}>
                  <b>{type.name}</b>
                  <span>
                    {type.note}
                    {"focus" in type && type.focus ? (
                      <>
                        {" · "}
                        <span className={styles.focusLabel}>focus</span>
                      </>
                    ) : null}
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
