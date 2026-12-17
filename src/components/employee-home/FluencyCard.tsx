import type { DashboardFluency } from "../../lib/employee-dashboard";
import {
  ladderMarkerLeftPercent,
  ladderSegmentColours,
  learnerLabelDescription,
} from "./presentation";
import { STANDING_BANDS } from "./static-figures";
import styles from "./Dashboard.module.css";

/**
 * Card 1 — "Your AI Fluency Score" (T-20261211-001; revised T-20261217-001): the
 * score dial, the learner label with its peer line, the four-band standing
 * ladder and the four learner-label descriptions in one row under the ladder.
 * The score is the unweighted mean of the employee's per-Assessment Final
 * Scores across completed Assessments; the label is the aggregate four-band
 * Learner label; the peer line is the Department percentile cohort (#397).
 *
 * The revision removes the "Score" caption, the movement line and the
 * Department / Function / Organization percentile columns: the four issuer
 * definitions now fill the space under the ladder, with the current band
 * washed. With no completed Assessment the card renders an honest empty state,
 * never a static figure.
 */
export function FluencyCard({ fluency }: { fluency: DashboardFluency }) {
  if (fluency.score === null || fluency.label === null) {
    return (
      <section className={`${styles.card} ${styles.fluency}`} aria-labelledby="employee-fluency-title">
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle} id="employee-fluency-title">
            Your AI Fluency Score
          </h2>
        </div>
        <div className={styles.emptyState} role="status">
          <b>No completed Assessments yet</b>
          Your AI Fluency Score, learner label and standing appear once you complete an Assessment.
        </div>
      </section>
    );
  }
  const score = fluency.score;
  const label = fluency.label;
  const currentLevel = STANDING_BANDS.findIndex((band) => band.name === label.name);
  // The marker and segment highlight follow the learner label, so an Emerging
  // learner's arrow sits on Emerging rather than the old fixed Practicing slot.
  const markerLeft = ladderMarkerLeftPercent(currentLevel, STANDING_BANDS.length);
  const segmentColours = ladderSegmentColours(currentLevel, STANDING_BANDS.length);
  const departmentPercentile = fluency.percentiles.department;
  const peerLine =
    departmentPercentile.percentile === null
      ? "No peer comparison yet"
      : `Above ${departmentPercentile.percentile}% of peers`;

  return (
    <section className={`${styles.card} ${styles.fluency}`} aria-labelledby="employee-fluency-title">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="employee-fluency-title">
          Your AI Fluency Score
        </h2>
      </div>

      <div className={styles.fluencyBody}>
        <div className={styles.dial}>
          <svg
            viewBox="0 0 200 200"
            role="img"
            aria-label={`AI fluency ${score} out of 100, ${label.name} level.`}
          >
            <circle cx="100" cy="100" r="78" fill="none" stroke="#f0f2f4" strokeWidth="16" />
            <circle
              cx="100"
              cy="100"
              r="78"
              fill="none"
              stroke="#fd5108"
              strokeWidth="16"
              strokeLinecap="butt"
              pathLength={100}
              strokeDasharray={`${score} ${100 - score}`}
              transform="rotate(-90 100 100)"
            />
          </svg>
          <div className={styles.dialCenter}>
            <span className={`${styles.score} ${styles.num}`}>
              <b className={styles.scoreValue}>{score}</b>
              <small className={styles.scoreOutOf}>/100</small>
            </span>
          </div>
        </div>

        <div className={styles.level}>
          <div className={styles.levelName}>{label.name}</div>
          <div className={styles.levelPct}>{peerLine}</div>
        </div>

        <div className={styles.standing}>
          <div className={styles.ladder}>
            <div className={styles.ladderLabels} aria-hidden="true">
              {STANDING_BANDS.map((band, index) => (
                <span
                  key={band.name}
                  className={index === currentLevel ? styles.ladderLabelCurrent : undefined}
                  title={learnerLabelDescription(band)}
                >
                  {band.name}
                </span>
              ))}
            </div>
            <div
              className={styles.ladderBand}
              role="img"
              aria-label={`Role level ladder. You are at ${label.name}, level ${currentLevel + 1} of ${STANDING_BANDS.length}: ${STANDING_BANDS.map((band) => band.name).join(", ")}.`}
            >
              {STANDING_BANDS.map((band, index) => (
                <i key={band.name} style={{ background: segmentColours[index] }} />
              ))}
            </div>
            <span
              className={styles.ladderMarker}
              style={{ left: `calc(${markerLeft}% - 5px)` }}
              aria-hidden="true"
            />
          </div>
          <dl className={styles.definitions} aria-label="Learner label descriptions">
            {STANDING_BANDS.map((band, index) => (
              <div
                key={band.name}
                className={`${styles.definition} ${index === currentLevel ? styles.definitionCurrent : ""}`}
              >
                <dt>{band.name}</dt>
                <dd>{learnerLabelDescription(band)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}
