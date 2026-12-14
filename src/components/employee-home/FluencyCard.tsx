import { FLUENCY, LEVELS } from "./static-figures";
import { Icon } from "./icons";
import styles from "./Dashboard.module.css";

/** Colours of the five standing segments; the current level's segment is the solid orange. */
const SEGMENT_COLOURS = ["#ffe3cf", "#ffb98c", "#fd5108", "#f6ece4", "#f6ece4"];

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
 * Card 1 — "Your AI fluency": the score dial with the percentile ring, the level
 * and movement, the five-level standing ladder and the Department → Function →
 * Company percentile columns. All figures are the approved static figures; the
 * Department and Function names are the employee's real ones.
 */
export function FluencyCard({
  organizationName,
  departmentName,
  functionName,
}: {
  organizationName: string;
  departmentName: string | null;
  functionName: string | null;
}) {
  const percentile = ordinal(FLUENCY.percentile);
  const currentLevel = LEVELS.indexOf(FLUENCY.level);
  const department = departmentName ?? functionName ?? "your Department";
  /*
   * The proposal's sentence names the Department and the Organization. Real
   * Department names are longer than the proposal's "Finance", and the standing
   * column is a fixed track on the single screen, so the full wording is kept
   * whenever it fits one line and the Organization is dropped when it would wrap
   * (the Company column beside it still names the Organization).
   */
  const fullPercentileSentence =
    departmentName !== null
      ? `You are in the ${percentile} percentile in ${departmentName} at ${organizationName}`
      : `You are in the ${percentile} percentile at ${organizationName}`;
  const percentileSentence =
    departmentName !== null && fullPercentileSentence.length > 59
      ? `You are in the ${percentile} percentile in ${departmentName}`
      : fullPercentileSentence;

  const ranks = FLUENCY.ranks.map((rank) => ({
    label: rank.label,
    name:
      rank.key === "department"
        ? (departmentName ?? "—")
        : rank.key === "function"
          ? (functionName ?? "—")
          : organizationName,
    percentile: rank.percentile,
  }));

  return (
    <section className={styles.card} aria-labelledby="employee-fluency-title">
      <div className={`${styles.cardHead} ${styles.fluencyNote}`}>
        <h2 className={styles.cardTitle} id="employee-fluency-title">
          Your AI fluency
        </h2>
        <Icon name="info" className={styles.info} />
        <span className={styles.note}>{FLUENCY.updated}</span>
        <button type="button" className={styles.iconBtn} aria-label="Refresh AI fluency" aria-disabled="true">
          <Icon name="refresh" />
        </button>
      </div>

      <div className={styles.fluencyBody}>
        <div className={styles.dial}>
          <svg
            viewBox="0 0 200 200"
            role="img"
            aria-label={`AI fluency ${FLUENCY.score} out of ${FLUENCY.scoreOutOf}, ${FLUENCY.level} level. The outer ring marks the ${percentile} percentile in ${department}.`}
          >
            <circle cx="100" cy="100" r="92" fill="none" stroke="#eef1f3" strokeWidth="5" />
            <circle
              cx="100"
              cy="100"
              r="92"
              fill="none"
              stroke="#ffc79e"
              strokeWidth="5"
              strokeLinecap="butt"
              pathLength={100}
              strokeDasharray={`${FLUENCY.percentile} ${100 - FLUENCY.percentile}`}
              transform="rotate(-90 100 100)"
            />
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
              strokeDasharray={`${FLUENCY.score} ${100 - FLUENCY.score}`}
              transform="rotate(-90 100 100)"
            />
          </svg>
          <div className={styles.dialCenter}>
            <span className={`${styles.score} ${styles.num}`}>
              <b className={styles.scoreValue}>{FLUENCY.score}</b>
              <small className={styles.scoreOutOf}>/{FLUENCY.scoreOutOf}</small>
            </span>
            <span className={styles.scoreLabel}>Score</span>
          </div>
        </div>

        <div className={styles.level}>
          <div className={styles.levelName}>{FLUENCY.level}</div>
          <div className={styles.levelPct}>{percentile} percentile</div>
          <div className={styles.delta}>
            <Icon name="up" />
            <span>
              <b>+{FLUENCY.movement.points}</b> since {FLUENCY.movement.since}
            </span>
          </div>
          <div className={styles.levelNote}>Outer ring: percentile in {department}</div>
        </div>

        <div className={styles.standing}>
          <h3 className={styles.standingH}>Your standing</h3>
          <div className={styles.ladder}>
            <div className={styles.ladderLabels} aria-hidden="true">
              {LEVELS.map((level, index) => (
                <span key={level} className={index === currentLevel ? styles.ladderLabelCurrent : undefined}>
                  {level}
                </span>
              ))}
            </div>
            <div
              className={styles.ladderBand}
              role="img"
              aria-label={`Role level ladder. You are at ${FLUENCY.level}, level ${currentLevel + 1} of ${LEVELS.length}: ${LEVELS.join(", ")}.`}
            >
              {LEVELS.map((level, index) => (
                <i key={level} style={{ background: SEGMENT_COLOURS[index] }} />
              ))}
            </div>
            <span className={styles.ladderMarker} aria-hidden="true" />
          </div>
          <p className={styles.ladderSay}>{percentileSentence}</p>
          <div className={styles.ranks}>
            {ranks.map((rank) => (
              <div key={rank.label} className={styles.rank}>
                <div className={styles.rankLabel}>{rank.label}</div>
                <div className={styles.rankName} title={rank.name}>
                  {rank.name}
                </div>
                <div className={`${styles.rankValue} ${styles.num}`}>{ordinal(rank.percentile)}</div>
                <div className={styles.rankP}>percentile</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
