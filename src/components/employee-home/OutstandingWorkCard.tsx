import Link from "next/link";
import { OUTSTANDING } from "./demo-data";
import { Icon } from "./icons";
import styles from "./Dashboard.module.css";

/**
 * Card 4 — "Outstanding work": the dated rows with Start / Not open.
 *
 * The rows are the agreed static demo data. Where the proposal shows an action
 * with an obvious shipped equivalent — the Assessment row starting the
 * employee's real assessment/take surface — the Start is a real link; the demo
 * course rows keep the proposal's static affordance, announced as unavailable
 * rather than pretending to act.
 */
export function OutstandingWorkCard({ nextWorkHref }: { nextWorkHref: string | null }) {
  return (
    <section className={styles.card} aria-labelledby="employee-outstanding-title">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="employee-outstanding-title">
          Outstanding work
        </h2>
        <span className={`${styles.hRight} ${styles.dueHeadRight}`}>
          <Icon name="clock" />
          {OUTSTANDING.dueCount} due · next {OUTSTANDING.nextDue}
        </span>
      </div>

      <div className={styles.due}>
        {OUTSTANDING.rows.map((row) => {
          const href = "takeSurface" in row && row.takeSurface ? nextWorkHref : null;
          return (
            <div key={row.key} className={styles.dueRow}>
              <div className={styles.dateTile}>
                <b className={`${styles.dateDay} ${styles.num}`}>{row.day}</b>
                <span className={styles.dateMonth}>{row.month}</span>
                <em className={styles.dateCountdown}>{row.countdown}</em>
              </div>
              <div className={styles.dueBody}>
                <div className={styles.dueTitle}>{row.title}</div>
                <div className={styles.dueMeta} title={row.meta}>
                  {row.meta}
                </div>
              </div>
              {row.actionable ? (
                href !== null ? (
                  <Link href={href} className={styles.start}>
                    <Icon name="play" />
                    Start
                  </Link>
                ) : (
                  <button type="button" className={styles.start} aria-disabled="true">
                    <Icon name="play" />
                    Start
                  </button>
                )
              ) : (
                <span className={styles.locked} aria-disabled="true">
                  <Icon name="lock" />
                  Not open
                </span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
