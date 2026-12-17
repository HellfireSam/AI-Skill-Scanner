import type { EmployeeDashboardModel } from "../../lib/employee-dashboard";
import { Icon } from "./icons";
import styles from "./Dashboard.module.css";

/**
 * Row 3 — "Key takeaways" (full width along the bottom of the grid): up to two
 * strengths and two improvements from the most recent completed Attempt with
 * scored field outcomes (#397, #412). Each item is one sentence of code-owned
 * general prompting advice from the shared catalogue; no stored per-Question
 * wording, field label, Question detail or met / not-met status appears here.
 * With no scored field outcomes the card renders an honest empty state.
 */
export function TakeawaysCard({ takeaways }: { takeaways: EmployeeDashboardModel["takeaways"] }) {
  const empty = takeaways.strengths.length === 0 && takeaways.improvements.length === 0;
  return (
    <section className={`${styles.card} ${styles.take}`} aria-labelledby="employee-takeaways-title">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="employee-takeaways-title">
          Key takeaways
        </h2>
        {takeaways.sourceAssessmentName === null ? null : (
          <span className={styles.cardMeta}>
            From {takeaways.sourceAssessmentName}
            {takeaways.sourceAttemptNumber === null ? "" : ` · Attempt ${takeaways.sourceAttemptNumber}`}
          </span>
        )}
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
              <p className={styles.hint}>No strengths were recorded on this Attempt.</p>
            ) : (
              <ul className={styles.takeList}>
                {takeaways.strengths.map((item) => (
                  <li key={item.text} className={styles.takeItem}>
                    {item.text}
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
              <p className={styles.hint}>No improvements were recorded on this Attempt.</p>
            ) : (
              <ul className={styles.takeList}>
                {takeaways.improvements.map((item) => (
                  <li key={item.text} className={styles.takeItem}>
                    {item.text}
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
