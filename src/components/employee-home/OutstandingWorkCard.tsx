import Link from "next/link";
import type { EmployeeAssessmentRow } from "@/lib/types";
import { Icon } from "./icons";
import { outstandingRowAction, statePresentation, type HomeNextWork } from "./presentation";
import styles from "./Dashboard.module.css";

/**
 * Card 4 — "Upcoming Assessments" (T-20261217-001 revision of the #345
 * Outstanding work card): only the Assessments the employee can still work on —
 * not started or in progress — with the status marker, title and the Start /
 * Resume action. Completed and scoring rows are removed from the home; their
 * reports live on the Assessments list. The rows carry no due-date or
 * Assessment meta line, and the card's empty state covers both "nothing
 * outstanding" and "nothing delivered". Its All Assessments and View
 * Assessments links follow the home state (Outstanding, or Completed when only
 * results remain), unchanged from the shipped card.
 *
 * Ticket #431: the list is the one internal scroll region on the desktop
 * dashboard. The inner `.dueList` carries the vertical centring for short and
 * empty lists, so when rows exceed the card the list starts at the top and every
 * row is reachable (no flex overflow above the scroll origin); the outer
 * `.due` region is keyboard-focusable and scrolls natively.
 */
export function OutstandingWorkCard({
  outstanding,
  nextWork,
  allHref,
}: {
  outstanding: EmployeeAssessmentRow[];
  nextWork: HomeNextWork;
  allHref: string;
}) {
  return (
    <section className={`${styles.card} ${styles.upcoming}`} aria-labelledby="employee-outstanding-title">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="employee-outstanding-title">
          Upcoming Assessments
        </h2>
        <span className={styles.hRight}>
          <Link href={allHref} className={styles.allLink}>
            All Assessments →
          </Link>
        </span>
      </div>

      <div
        className={styles.due}
        data-home-due
        role="group"
        aria-label="Upcoming Assessments list"
        tabIndex={outstanding.length > 0 ? 0 : undefined}
      >
        <div className={styles.dueList} data-home-due-list>
          {outstanding.length === 0 ? (
            <div className={styles.dueEmpty}>
              <span className={`${styles.dueStatus} ${styles.dueStatusDone}`}>All clear</span>
              <b>No Assessments outstanding</b>
              <span>
                Nothing is waiting for you. Anything delivered to your Function or to you by name
                appears here — open Assessments for your results and Attempts.
              </span>
              <Link href={allHref}>View Assessments →</Link>
            </div>
          ) : (
            outstanding.map((row) => <HomeRow key={row.assessmentId} row={row} nextWork={nextWork} />)
          )}
        </div>
      </div>
    </section>
  );
}

const STATE_CLASSES = {
  start: styles.dueStatusStart,
  progress: styles.dueStatusProgress,
  scoring: styles.dueStatusScoring,
  done: styles.dueStatusDone,
} as const;

function HomeRow({
  row,
  nextWork,
}: {
  row: EmployeeAssessmentRow;
  nextWork: HomeNextWork;
}) {
  const state = statePresentation(row.state);
  const action = outstandingRowAction(row, nextWork);

  return (
    <div
      className={styles.dueRow}
      data-home-row={row.assessmentId}
      data-home-state={row.state}
    >
      <div className={styles.dueBody}>
        <div className={styles.dueTitleRow}>
          <span className={`${styles.dueStatus} ${STATE_CLASSES[state.tone]}`}>
            {state.label}
          </span>
          <span className={styles.dueTitle}>{row.name}</span>
        </div>
      </div>
      {action !== null ? (
        <Link
          href={action.href}
          className={styles.start}
          aria-label={`${action.label} ${row.name}`}
        >
          <Icon name="play" />
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}
