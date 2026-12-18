import Link from "next/link";
import type { EmployeeDashboardModel } from "../../lib/employee-dashboard";
import { Icon, type IconName } from "./icons";
import { assessmentJourneyHref } from "./presentation";
import styles from "./Dashboard.module.css";

/**
 * Card 2 — "Learning progress" (T-20261217-001): the two Assessment counters and
 * **Your assessment journey** by Assessment type. The upcoming count is the
 * outstanding Assessments (not started or in progress); completed counts every
 * finished Assessment. The course counters and their meta lines are removed
 * from this card until a course completion model exists. The three Assessment
 * types come from the taxonomy in order and show completed of delivered for
 * this employee. Each journey row is one link to the Assessments list on the
 * Outstanding tab filtered to that Assessment type (#431).
 */
export function LearningProgressCard({
  learning,
  upcomingCount,
}: {
  learning: EmployeeDashboardModel["learning"];
  upcomingCount: number;
}) {
  const stats = [
    {
      key: "upcoming",
      icon: "calendar",
      value: upcomingCount,
      label: "Upcoming Assessments",
      tone: "orange",
    },
    {
      key: "assessments",
      icon: "checkCircle",
      value: learning.assessmentsCompleted,
      label: "Assessments completed",
      tone: "green",
    },
  ] as const;
  const assessmentJourney = learning.byType.map((entry) => ({
    title: entry.type,
    done: entry.completed,
    total: entry.delivered,
    percent: entry.delivered === 0 ? 0 : Math.round((entry.completed / entry.delivered) * 1000) / 10,
  }));

  return (
    <section className={`${styles.card} ${styles.learning}`} aria-labelledby="employee-learning-title">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="employee-learning-title">
          Learning progress
        </h2>
      </div>

      <div className={styles.learnBody}>
        <div className={styles.stats}>
          {stats.map((stat) => (
            <div key={stat.key} className={styles.stat}>
              <div className={styles.statTop}>
                <Icon
                  name={stat.icon as IconName}
                  className={`${styles.statIcon} ${stat.tone === "green" ? styles.statIconGreen : ""}`}
                />
                <span className={`${styles.statNumber} ${styles.num}`}>{stat.value}</span>
              </div>
              <div className={styles.statLabel}>{stat.label}</div>
            </div>
          ))}
        </div>

        <div className={styles.learnJourney}>
          <h3 className={styles.journeyH}>Your assessment journey</h3>
          <div className={styles.journey}>
            {assessmentJourney.map((module) => (
              <Link
                key={module.title}
                href={assessmentJourneyHref(module.title)}
                className={styles.module}
                aria-label={`${module.title}: ${module.done} of ${module.total} completed — view outstanding Assessments`}
              >
                <span className={styles.moduleTitle} title={module.title}>
                  {module.title}
                </span>
                <span
                  className={styles.bar}
                  role="img"
                  aria-label={`${module.title}: ${module.done} of ${module.total} completed`}
                >
                  <i style={{ width: `${module.percent}%` }} />
                </span>
                <b className={`${styles.moduleCount} ${styles.num}`}>
                  {module.done} of {module.total}
                </b>
                <Icon name="chevronRight" className={styles.moduleChev} />
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
