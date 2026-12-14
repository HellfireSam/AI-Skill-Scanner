import { LEARNING, PROPOSAL } from "./static-figures";
import { Icon, type IconName } from "./icons";
import styles from "./Dashboard.module.css";

/**
 * Card 2 — "Learning progress": the outstanding/completed counters, the three
 * learning-journey modules with their bars, and the next-module hint. The
 * figures are the approved static figures; the Q4 cycle selector is a static
 * affordance (no period switcher ships yet).
 */
export function LearningProgressCard() {
  return (
    <section className={styles.card} aria-labelledby="employee-learning-title">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="employee-learning-title">
          Learning progress
        </h2>
        <span className={styles.hRight}>
          <button type="button" className={styles.cycleBtn} aria-disabled="true">
            {PROPOSAL.cycleShort}
            <Icon name="chevronDown" />
          </button>
        </span>
      </div>

      <div className={styles.learnBody}>
        <div className={styles.stats}>
          {LEARNING.stats.map((stat) => (
            <div key={stat.key} className={styles.stat}>
              <Icon
                name={stat.icon as IconName}
                className={`${styles.statIcon} ${stat.tone === "green" ? styles.statIconGreen : ""}`}
              />
              <div className={styles.statBody}>
                <div className={styles.statLine}>
                  <span className={`${styles.statNumber} ${styles.num}`}>{stat.value}</span>
                  <span className={styles.statLabel}>{stat.label}</span>
                </div>
                <div className={styles.statMeta}>{stat.meta}</div>
              </div>
            </div>
          ))}
        </div>

        <h3 className={styles.journeyH}>Your learning journey</h3>
        <div className={styles.journey}>
          {LEARNING.journey.map((module) => (
            <div key={module.title} className={styles.module}>
              <span className={styles.moduleTitle} title={module.title}>
                {module.title}
              </span>
              <span
                className={styles.bar}
                role="img"
                aria-label={`${module.title}: ${module.done} of ${module.total}`}
              >
                <i style={{ width: `${module.percent}%` }} />
              </span>
              <b className={`${styles.moduleCount} ${styles.num}`}>
                {module.done} of {module.total}
              </b>
              <Icon name="chevronRight" className={styles.moduleChev} />
            </div>
          ))}
        </div>

        <div className={styles.hint}>
          <Icon name="info" />
          <span>
            <b>Next module:</b> {LEARNING.hint.nextModule}
          </span>
          <span className={styles.hintNote}>{LEARNING.hint.note}</span>
        </div>
      </div>
    </section>
  );
}
