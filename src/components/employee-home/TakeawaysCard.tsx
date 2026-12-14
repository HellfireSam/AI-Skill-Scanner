import { TAKEAWAYS } from "./static-figures";
import { Icon } from "./icons";
import styles from "./Dashboard.module.css";

/**
 * Card 5 — "Key takeaways and next steps" (full width along the bottom of the
 * grid): what the employee does well, what to improve and the dated next steps.
 * The coaching copy and its dimension scores are the approved static figures.
 */
export function TakeawaysCard() {
  return (
    <section className={`${styles.card} ${styles.take}`} aria-labelledby="employee-takeaways-title">
      <div className={styles.takeHead}>
        <Icon name="bulb" className={styles.takeHeadIcon} />
        <h2 className={styles.cardTitle} id="employee-takeaways-title">
          Key takeaways and next steps
        </h2>
      </div>

      <div className={styles.takeBody}>
        <div className={styles.takeCol}>
          <h3 className={`${styles.takeColHeading} ${styles.takeGood}`}>
            <Icon name="checkCircle" />
            {TAKEAWAYS.strengths.heading}
          </h3>
          <ul className={styles.takeList}>
            {TAKEAWAYS.strengths.items.map((item) => (
              <li key={item.lead} className={styles.takeItem}>
                <b>{item.lead}</b> {item.text}
              </li>
            ))}
          </ul>
        </div>

        <div className={styles.takeCol}>
          <h3 className={`${styles.takeColHeading} ${styles.takeWarn}`}>
            <Icon name="alert" />
            {TAKEAWAYS.improvements.heading}
          </h3>
          <ul className={styles.takeList}>
            {TAKEAWAYS.improvements.items.map((item) => (
              <li key={item.lead} className={styles.takeItem}>
                <b>{item.lead}</b> {item.text}
              </li>
            ))}
          </ul>
        </div>

        <div className={styles.takeCol}>
          <h3 className={`${styles.takeColHeading} ${styles.takeNext}`}>
            <Icon name="next" />
            {TAKEAWAYS.nextSteps.heading}
          </h3>
          <div className={styles.next}>
            {TAKEAWAYS.nextSteps.items.map((item) => (
              <div key={item.action} className={styles.nextRow}>
                <span className={`${styles.nextDate} ${styles.num}`}>{item.date}</span>
                <span className={styles.nextText}>
                  <b>{item.action}</b> · {item.meta}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
