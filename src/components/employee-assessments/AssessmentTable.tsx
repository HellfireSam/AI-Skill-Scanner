import Link from "next/link";
import {
  groupEmployeeAssessmentViewsByType,
  type EmployeeAssessmentListView,
  type EmployeeAssessmentTab,
} from "@/lib/employee-assessments-list";
import styles from "./AssessmentsList.module.css";

const CAPTIONS: Record<EmployeeAssessmentTab, string> = {
  outstanding: "Outstanding Assessments",
  scoring: "Assessments scoring in progress",
  completed: "Completed Assessments",
};

/**
 * The flat table (variant A, the recommended design) for one tab.
 *
 * Column order follows the proposal exactly: Assessment, Attempts, Time limit,
 * Due, then Final Score on Completed rows only, then the right-aligned actions.
 * The Assessment cell carries the title link, description and state line; the
 * list never shows Questions done or an inline Attempts expansion.
 */
export function AssessmentTable({
  tab,
  rows,
}: {
  tab: EmployeeAssessmentTab;
  rows: EmployeeAssessmentListView[];
}) {
  if (rows.length === 0) {
    return (
      <section className={styles.empty} aria-label="No Assessments" data-empty-state={tab}>
        <div className={styles.emptyPanel}>
          <h2 className={styles.emptyTitle}>No Assessments in this view</h2>
          <p className={styles.emptyCopy}>
            Nothing is waiting in this tab right now. When an Assessment is delivered to you by
            name, it appears here.
          </p>
        </div>
      </section>
    );
  }

  return (
    <div className={styles.tableWrap} data-assessments-table={tab}>
      <table className={styles.table}>
        <caption className="sr-only">{CAPTIONS[tab]}</caption>
        <thead>
          <tr>
            <th scope="col">Assessment</th>
            <th scope="col">Attempts</th>
            <th scope="col">Time limit</th>
            <th scope="col">Due</th>
            {tab === "completed" ? <th scope="col">Final Score</th> : null}
            <th scope="col">
              <span className="sr-only">Action</span>
            </th>
          </tr>
        </thead>
        {groupEmployeeAssessmentViewsByType(rows).map((group) => (
          <tbody key={group.type} data-assessment-type-group={group.type}>
            <tr className={styles.typeGroupRow}>
              <th scope="rowgroup" colSpan={tab === "completed" ? 6 : 5}>
                <span data-assessment-type-heading>{group.type}</span>
              </th>
            </tr>
            {group.rows.map((view) => (
              <AssessmentRow key={view.assessmentId} view={view} tab={tab} />
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function AssessmentRow({
  view,
  tab,
}: {
  view: EmployeeAssessmentListView;
  tab: EmployeeAssessmentTab;
}) {
  return (
    <tr
      id={view.rowId}
      data-assessment-row
      data-assessment-id={view.assessmentId}
      data-assessment-type={view.type}
      data-state={view.state}
      data-tab={tab}
    >
      <td>
        <p className={styles.name}>
          <Link href={view.titleHref}>{view.name}</Link>
        </p>
        {view.description ? <p className={styles.desc}>{view.description}</p> : null}
        <div className={styles.rowMeta} data-state-line data-state={view.state}>
          {view.stateLine}
        </div>
      </td>
      <td>
        <span
          className={styles.attempts}
          data-attempts-used
          data-unlimited={view.unlimitedAttempts ? "true" : undefined}
        >
          {view.unlimitedAttempts ? (
            "Unlimited"
          ) : (
            <>
              <b className={styles.num}>{view.attemptsUsed}</b> of{" "}
              <b className={styles.num}>{view.maxAttempts}</b> used
            </>
          )}
        </span>
      </td>
      <td>
        <span className={styles.limit} data-time-limit>
          {view.timeLimitLabel}
        </span>
      </td>
      <td>
        <span
          className={`${styles.due} ${view.dueDateIsOverdue ? styles.dueOverdue : ""}`}
          data-due-date
          data-due-status={view.dueDateStatus}
          title={
            view.dueDateIsOverdue
              ? "Display only — overdue does not stop you starting or submitting"
              : undefined
          }
        >
          {view.dueDateLabel}
        </span>
      </td>
      {tab === "completed" ? (
        <td>
          {view.finalScore ? (
            <div className={styles.final} data-final-score>
              <span className={styles.finalLabel}>{view.finalScore.label}</span>
              <b className={styles.finalScore} data-final-score-value>
                {view.finalScore.value}
              </b>
              <span className={styles.finalContext}>{view.finalScore.context}</span>
            </div>
          ) : (
            <span className={styles.dash} aria-label="No Final Score">
              —
            </span>
          )}
        </td>
      ) : null}
      <td>
        <div className={styles.actionsCell}>
          {view.actions.map((action) => (
            <Link
              key={action.kind}
              href={action.href}
              className={`btn ${action.primary ? "btn-primary" : "btn-secondary"} btn-sm`}
              aria-label={action.ariaLabel}
              data-action={action.kind}
            >
              {action.label}
            </Link>
          ))}
          {view.actionNotice ? <span className="helper">{view.actionNotice}</span> : null}
        </div>
      </td>
    </tr>
  );
}
