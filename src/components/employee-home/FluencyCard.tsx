import type { DashboardFluency } from "../../lib/employee-dashboard";
import {
  ladderMarkerLeftPercent,
  ladderSegmentColours,
} from "./presentation";
import { STANDING_BANDS } from "./static-figures";
import styles from "./Dashboard.module.css";

/** 76 → "76th" (the proposal prints ordinals beside the percentile bars). */
function ordinal(value: number): string {
  const remainder100 = value % 100;
  if (remainder100 >= 11 && remainder100 <= 13) return `${value}th`;
  switch (value % 10) {
    case 1:
      return `${value}st`;
    case 2:
      return `${value}nd`;
    case 3:
      return `${value}rd`;
    default:
      return `${value}th`;
  }
}

/**
 * Card 1 — "Your AI fluency": the score dial with the percentile ring, the
 * learner label and movement, the four-band standing ladder (Foundational /
 * Emerging / Practicing / Fluent, with each band's issuer definition as its
 * title) and the Department → Function → Company percentile columns. All
 * figure is the unweighted mean of the employee's per-Assessment Final Scores
 * across completed Assessments, the label is the aggregate four-band Learner
 * label, and the percentiles compare against peers with at least one completed
 * Assessment (#397). With no completed Assessment the card renders an honest
 * empty state, never a static 78.
 */
export function FluencyCard({
  organizationName,
  departmentName,
  functionName,
  fluency,
}: {
  organizationName: string;
  departmentName: string | null;
  functionName: string | null;
  fluency: DashboardFluency;
}) {
  if (fluency.score === null || fluency.label === null) {
    return (
      <section className={styles.card} aria-labelledby="employee-fluency-title">
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle} id="employee-fluency-title">
            Your AI fluency
          </h2>
        </div>
        <div className={styles.emptyState} role="status">
          <b>No completed Assessments yet</b>
          Your AI fluency score, learner label, movement and percentiles appear once you complete an Assessment.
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
  const percentile =
    departmentPercentile.percentile === null ? null : ordinal(departmentPercentile.percentile);
  const peerCopy = (entry: typeof departmentPercentile) =>
    entry.percentile === null
      ? "No peer comparison yet"
      : `${ordinal(entry.percentile)} percentile · ${entry.peerCount} peer${entry.peerCount === 1 ? "" : "s"}`;
  /*
   * The proposal's sentence names the Department and the Organization. Real
   * Department names are longer than the proposal's "Finance", and the standing
   * column is a fixed track on the single screen, so the full wording is kept
   * whenever it fits one line and the Organization is dropped when it would wrap
   * (the Company column beside it still names the Organization).
   */
  const fullPercentileSentence =
    percentile === null
      ? departmentName !== null
        ? `Not enough peers in ${departmentName} yet`
        : "Not enough peers yet"
      : departmentName !== null
        ? `You are in the ${percentile} percentile in ${departmentName} at ${organizationName}`
        : `You are in the ${percentile} percentile at ${organizationName}`;
  const percentileSentence =
    percentile !== null && departmentName !== null && fullPercentileSentence.length > 50
      ? `You are in the ${percentile} percentile in ${departmentName}`
      : fullPercentileSentence;

  const ranks = [
    { label: "Department", name: departmentName ?? "—", entry: fluency.percentiles.department },
    { label: "Function", name: functionName ?? "—", entry: fluency.percentiles.function },
    { label: "Organization", name: organizationName, entry: fluency.percentiles.organization },
  ];

  return (
    <section className={styles.card} aria-labelledby="employee-fluency-title">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="employee-fluency-title">
          Your AI fluency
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
            <span className={styles.scoreLabel}>Score</span>
          </div>
        </div>

        <div className={styles.level}>
          <div className={styles.levelName}>{label.name}</div>
          <div className={styles.levelPct}>{percentile === null ? "No peer comparison yet" : `${percentile} percentile`}</div>
          <div className={styles.movement}>
            {fluency.movement === null
              ? "First completed Assessment"
              : `${fluency.movement.points > 0 ? "+" : ""}${fluency.movement.points} points since ${fluency.movement.previousAssessmentName}`}
          </div>
        </div>

        <div className={styles.standing}>
          <h3 className={styles.standingH}>Your standing</h3>
          <div className={styles.ladder}>
            <div className={styles.ladderLabels} aria-hidden="true">
              {STANDING_BANDS.map((band, index) => (
                <span
                  key={band.name}
                  className={index === currentLevel ? styles.ladderLabelCurrent : undefined}
                  title={band.copy}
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
          <p className={styles.ladderSay}>{percentileSentence}</p>
          <div className={styles.ranks}>
            {ranks.map((rank) => (
              <div key={rank.label} className={styles.rank}>
                <div className={styles.rankLabel}>{rank.label}</div>
                <div className={styles.rankName} title={rank.name}>
                  {rank.name}
                </div>
                <div className={`${styles.rankScore} ${styles.num}`}>
                  {rank.entry.percentile === null ? (
                    <span className={styles.rankP}>{peerCopy(rank.entry)}</span>
                  ) : (
                    <>
                      <span className={styles.rankValue}>{ordinal(rank.entry.percentile)}</span>
                      <span className={styles.rankP}>
                        percentile · {rank.entry.peerCount} peer{rank.entry.peerCount === 1 ? "" : "s"}
                      </span>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
