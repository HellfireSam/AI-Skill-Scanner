import Link from "next/link";
import type { EmployeeDashboardModel } from "../../lib/employee-dashboard";
import { Icon } from "./icons";
import { homeNextStepTitle, withoutTerminalStop } from "./presentation";
import styles from "./Dashboard.module.css";

/**
 * Card 5 — "Key takeaways" (T-20261217-001): three columns — What you do well,
 * What to improve and a new Next Steps column of the three Foundational AI
 * Skills courses (the catalogue's default category) once the employee has a
 * completed Assessment. The two coaching columns still
 * render up to two strengths and two improvements from the most recent
 * completed Attempt with scored field outcomes (#397, #412); each item is one
 * sentence of code-owned general prompting advice with its terminal full stop
 * dropped for the home's short-prompt treatment. No stored per-Question
 * wording, field label, Question detail, met / not-met status or source
 * Assessment meta appears here.
 *
 * With no coaching feedback and no Next Steps (no completed Assessment) the
 * card keeps its honest empty state. When the coaching columns are empty but
 * Next Steps exist, the three columns render with honest per-column hints so
 * the recommendations stay visible.
 */
export function TakeawaysCard({
  takeaways,
  nextSteps,
}: {
  takeaways: EmployeeDashboardModel["takeaways"];
  nextSteps: EmployeeDashboardModel["nextSteps"];
}) {
  const noFeedback = takeaways.strengths.length === 0 && takeaways.improvements.length === 0;
  const empty = noFeedback && nextSteps.length === 0;
  const noAttempt = takeaways.sourceAssessmentName === null;
  const strengthHint = noAttempt
    ? "Complete an Assessment with scored feedback to see your strengths."
    : "No strengths were recorded on this Attempt.";
  const improvementHint = noAttempt
    ? "Complete an Assessment with scored feedback to see your improvements."
    : "No improvements were recorded on this Attempt.";

  return (
    <section className={`${styles.card} ${styles.take}`} aria-labelledby="employee-takeaways-title">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="employee-takeaways-title">
          Key takeaways
        </h2>
      </div>

      {empty ? (
        <div className={styles.emptyState} role="status">
          <b>No feedback yet</b>
          Your strengths and improvements appear here once you complete an Assessment with scored feedback.
        </div>
      ) : (
        <div className={styles.takeBody}>
          <div className={styles.takeCol}>
            <h3 className={`${styles.takeColHeading} ${styles.takeGood}`}>
              <Icon name="checkCircle" />
              What you do well
            </h3>
            {takeaways.strengths.length === 0 ? (
              <p className={styles.hint}>{strengthHint}</p>
            ) : (
              <ul className={styles.takeList}>
                {takeaways.strengths.map((item) => (
                  <li key={item.text} className={styles.takeItem}>
                    {withoutTerminalStop(item.text)}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={styles.takeCol}>
            <h3 className={`${styles.takeColHeading} ${styles.takeWarn}`}>
              <Icon name="alert" />
              What to improve
            </h3>
            {takeaways.improvements.length === 0 ? (
              <p className={styles.hint}>{improvementHint}</p>
            ) : (
              <ul className={styles.takeList}>
                {takeaways.improvements.map((item) => (
                  <li key={item.text} className={styles.takeItem}>
                    {withoutTerminalStop(item.text)}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={styles.takeCol}>
            <h3 className={`${styles.takeColHeading} ${styles.takeNext}`}>
              <Icon name="next" />
              Next Steps
            </h3>
            {nextSteps.length === 0 ? (
              <p className={styles.hint}>Complete an Assessment to see recommended courses.</p>
            ) : (
              <ul className={styles.nextStepsList}>
                {nextSteps.map((course, index) => (
                  <li key={course.slug} className={styles.nextStep}>
                    <Link href={course.href} className={styles.nextStepLink}>
                      <span className={styles.nextStepNum} aria-hidden="true">
                        {index + 1}
                      </span>
                      <span className={styles.nextStepMain}>
                        <b className={styles.nextStepTitle}>{homeNextStepTitle(course)}</b>{" "}
                        <span className={styles.nextStepMeta}>· {course.lengthMinutes} min</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
