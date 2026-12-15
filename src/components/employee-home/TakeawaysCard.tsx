import { TAKEAWAYS } from "./static-figures";
import { Icon } from "./icons";
import styles from "./Dashboard.module.css";

/**
 * Row 3 — "Key takeaways" (full width along the bottom of the grid): what the
 * employee does well and what to improve. The coaching copy is the approved
 * static figures; the revised T-006 home removes the third next-steps column.
 * The card carries the same title size as the four cards above, with the two
 * coaching columns as its sections.
 */
export function TakeawaysCard() {
  return (
    <section className={`${styles.card} ${styles.take}`} aria-labelledby="employee-takeaways-title">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="employee-takeaways-title">
          Key takeaways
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
      </div>
    </section>
  );
}
