import { LEARNING } from "./static-figures";
import { Icon, type IconName } from "./icons";
import styles from "./Dashboard.module.css";

/**
 * Card 2 — "Learning progress": the outstanding/completed counters and the three
 * learning-journey categories (Foundational AI Skills / Using AI Skills /
 * Building AI Skills) with their bars. The category names and totals come from
 * the ten-course catalogue; the completion counts are the approved static
 * figures. The revised T-006 home removes the Q4 cycle selector and the
 * next-module hint.
 */
export function LearningProgressCard() {
  return (
    <section className={styles.card} aria-labelledby="employee-learning-title">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="employee-learning-title">
          Learning progress
        </h2>
      </div>

      <div className={styles.learnBody}>
        <div className={styles.stats}>
          {LEARNING.stats.map((stat) => (
            <div key={stat.key} className={styles.stat}>
              <div className={styles.statTop}>
                <Icon
                  name={stat.icon as IconName}
                  className={`${styles.statIcon} ${stat.tone === "green" ? styles.statIconGreen : ""}`}
                />
                <span className={`${styles.statNumber} ${styles.num}`}>{stat.value}</span>
              </div>
              <div className={styles.statLabel}>{stat.label}</div>
              <div className={styles.statMeta}>{stat.meta}</div>
            </div>
          ))}
        </div>

        <div className={styles.learnJourney}>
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
        </div>
      </div>
    </section>
  );
}
