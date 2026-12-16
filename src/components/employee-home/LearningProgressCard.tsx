import type { EmployeeDashboardModel } from "../../lib/employee-dashboard";
import { LEARNING } from "./static-figures";
import { Icon, type IconName } from "./icons";
import styles from "./Dashboard.module.css";

/**
 * Card 2 — "Learning progress": the Assessment counters and journey by
 * Assessment type are real (#397); the course counter and course journey keep
 * the approved static figures from `static-figures.ts` until a course completion
 * model exists. The three Assessment types come from the taxonomy in order and
 * show completed of delivered for this employee.
 */
export function LearningProgressCard({ learning }: { learning: EmployeeDashboardModel["learning"] }) {
  const outstandingAssessments = Math.max(0, learning.assessmentsDelivered - learning.assessmentsCompleted);
  // The Outstanding counter keeps the approved static course count and adds the
  // real outstanding Assessments (#397); the course journey and courses-completed
  // counter stay static too.
  const stats = [
    {
      key: "outstanding",
      icon: "trophy",
      value: LEARNING.coursesOutstanding + outstandingAssessments,
      label: "Outstanding",
      meta: `(${LEARNING.coursesOutstanding} courses · ${outstandingAssessments} assessment${outstandingAssessments === 1 ? "" : "s"})`,
      tone: "orange",
    },
    {
      key: "assessments",
      icon: "checkCircle",
      value: learning.assessmentsCompleted,
      label: "Assessments completed",
      meta: `(of ${learning.assessmentsDelivered} delivered)`,
      tone: "green",
    },
    {
      key: "courses",
      icon: "cap",
      value: LEARNING.coursesCompleted,
      label: "Courses completed",
      meta: `(of ${LEARNING.courseTotal} in the library)`,
      tone: "orange",
    },
  ] as const;
  const assessmentJourney = learning.byType.map((entry) => ({
    title: entry.type,
    done: entry.completed,
    total: entry.delivered,
    percent: entry.delivered === 0 ? 0 : Math.round((entry.completed / entry.delivered) * 1000) / 10,
  }));

  return (
    <section className={styles.card} aria-labelledby="employee-learning-title">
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
              <div className={styles.statMeta}>{stat.meta}</div>
            </div>
          ))}
        </div>

        <div className={styles.learnJourney}>
          <h3 className={styles.journeyH}>Your assessment journey</h3>
          <div className={styles.journey}>
            {assessmentJourney.map((module) => (
              <div key={module.title} className={styles.module}>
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
              </div>
            ))}
          </div>
        </div>

        <div className={styles.learnJourney}>
          <h3 className={styles.journeyH}>Your course journey</h3>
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
