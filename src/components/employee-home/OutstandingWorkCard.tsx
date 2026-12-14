import Link from "next/link";
import type { EmployeeAssessmentRow } from "@/lib/types";
import { Icon } from "./icons";
import {
  completedReportHref,
  EMPLOYEE_ASSESSMENTS_HREF,
  homeRowMeta,
  outstandingRowAction,
  statePresentation,
  type HomeNextWork,
} from "./presentation";
import styles from "./Dashboard.module.css";

/**
 * Card 4 — "Outstanding work": the live section of the Employee home (#345;
 * settled decisions 9 and 16).
 *
 * Rows are the delivered Assessments from `buildEmployeeHomeData`: outstanding
 * rows (not started / in progress) with real progress, Attempts used, the muted
 * display-only due date and Start / Resume; completed and scoring rows with the
 * Final Score and its Attempt context and View report. Retake lives only on the
 * Assessments list, so it never appears here; there are no per-Question report
 * links. With nothing delivered the card shows the empty state.
 */
export function OutstandingWorkCard({
  outstanding,
  completed,
  nextWork,
}: {
  outstanding: EmployeeAssessmentRow[];
  completed: EmployeeAssessmentRow[];
  nextWork: HomeNextWork;
}) {
  const empty = outstanding.length === 0 && completed.length === 0;
  return (
    <section className={styles.card} aria-labelledby="employee-outstanding-title">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="employee-outstanding-title">
          Outstanding work
        </h2>
        <span className={`${styles.stateTag} ${styles.stateTagLive}`}>Live</span>
        <span className={styles.hRight}>
          <Link href={EMPLOYEE_ASSESSMENTS_HREF} className={styles.allLink}>
            All Assessments →
          </Link>
        </span>
      </div>

      <div className={styles.due}>
        {empty ? (
          <div className={styles.dueEmpty}>
            <span className={`${styles.dueStatus} ${styles.dueStatusDone}`}>All clear</span>
            <b>No Assessments outstanding</b>
            <span>
              Nothing is waiting for you. Anything delivered to your Function or to you by name
              appears here — open Assessments for your results and Attempts.
            </span>
            <Link href={EMPLOYEE_ASSESSMENTS_HREF}>View Assessments →</Link>
          </div>
        ) : (
          <>
            {outstanding.map((row) => (
              <HomeRow key={row.assessmentId} row={row} nextWork={nextWork} />
            ))}
            {completed.map((row) => (
              <HomeRow key={row.assessmentId} row={row} nextWork={nextWork} />
            ))}
          </>
        )}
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
  const meta = homeRowMeta(row);
  const action = outstandingRowAction(row, nextWork);
  const reportHref = completedReportHref(row);
  const tileDone = row.state === "completed" || row.state === "scoring";

  return (
    <div
      className={styles.dueRow}
      data-home-row={row.assessmentId}
      data-home-state={row.state}
    >
      <div
        className={`${styles.progTile} ${tileDone ? styles.progTileDone : ""}`}
        aria-hidden="true"
      >
        <b className={`${styles.progCount} ${styles.num}`}>{row.questionsDone}</b>
        <span className={styles.progOf}>of {row.questionsTotal}</span>
      </div>
      <div className={styles.dueBody}>
        <div className={styles.dueTitleRow}>
          <span className={`${styles.dueStatus} ${STATE_CLASSES[state.tone]}`}>
            {state.label}
          </span>
          <span className={styles.dueTitle}>{row.name}</span>
        </div>
        <div className={styles.dueMeta}>
          <span>{meta.parts.join(" · ")}</span>
          {meta.dueDate !== null ? (
            <>
              {" · "}
              <span
                className={`${styles.dueDate} ${
                  meta.dueDate.overdue ? styles.dueDateOverdue : ""
                }`}
                data-due-date
                data-overdue={meta.dueDate.overdue ? "true" : "false"}
              >
                {meta.dueDate.label}
              </span>
            </>
          ) : null}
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
      ) : reportHref !== null ? (
        <Link
          href={reportHref}
          className={`${styles.start} ${styles.startResult}`}
          aria-label={`View report for ${row.name}`}
        >
          View report
        </Link>
      ) : null}
    </div>
  );
}
