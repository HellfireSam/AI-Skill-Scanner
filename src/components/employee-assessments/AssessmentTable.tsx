import Link from "next/link";
import {
  type AssessmentActionView,
  type EmployeeAssessmentListView,
  type EmployeeAssessmentTab,
} from "@/lib/employee-assessments-list";
import styles from "./AssessmentsList.module.css";

const CAPTIONS: Record<EmployeeAssessmentTab, string> = {
  outstanding: "Outstanding Assessments",
  completed: "Completed Assessments",
};

/**
 * The flat table for one tab (#417).
 *
 * Columns: Assessment (name link only), Assessment type, Attempts, Time limit,
 * Due, Status, Completion date, Score on Completed rows only, View report and
 * New attempt aligned columns on both tabs, and the Start / Resume Action column
 * on Outstanding rows. View report and New attempt stay present and grey out
 * when the read model allows no action. The Score cell is plain table type with
 * no Attempt aggregation context.
 */
export function AssessmentTable({
  tab,
  rows,
  tabTotal,
}: {
  tab: EmployeeAssessmentTab;
  rows: EmployeeAssessmentListView[];
  /** The unfiltered row count in this tab, so a filtered empty state stays honest. */
  tabTotal: number;
}) {
  if (rows.length === 0) {
    const filtered = tabTotal > 0;
    return (
      <section
        className={styles.empty}
        aria-label="No Assessments"
        data-empty-state={tab}
        data-empty-reason={filtered ? "filtered" : "none"}
      >
        <div className={styles.emptyPanel}>
          <h2 className={styles.emptyTitle}>
            {filtered ? "No Assessments match" : "No Assessments in this view"}
          </h2>
          <p className={styles.emptyCopy}>
            {filtered
              ? "Clear the search or the filters to see the rest of this tab."
              : "Nothing is waiting in this tab right now. When an Assessment is delivered to you by name, it appears here."}
          </p>
        </div>
      </section>
    );
  }

  const completed = tab === "completed";
  return (
    <div className={styles.tableWrap} data-assessments-table={tab}>
      <table className={styles.table}>
        <caption className="sr-only">{CAPTIONS[tab]}</caption>
        <thead>
          <tr>
            <th scope="col">Assessment</th>
            <th scope="col">Assessment type</th>
            <th scope="col">Attempts</th>
            <th scope="col">Time limit</th>
            <th scope="col">Due</th>
            <th scope="col">Status</th>
            <th scope="col">Completion date</th>
            {completed ? <th scope="col">Score</th> : null}
            <th scope="col" className={styles.actionColumn}>
              View report
            </th>
            <th scope="col" className={styles.actionColumn}>
              New attempt
            </th>
            {completed ? null : (
              <th scope="col" className={styles.actionColumn}>
                Action
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((view) => (
            <AssessmentRow key={view.assessmentId} view={view} tab={tab} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function actionByKind(
  view: EmployeeAssessmentListView,
  kind: AssessmentActionView["kind"],
): AssessmentActionView | null {
  return view.actions.find((action) => action.kind === kind) ?? null;
}

function ActionButton({ action }: { action: AssessmentActionView }) {
  if (action.available && action.href !== null) {
    return (
      <Link
        href={action.href}
        className={`btn ${action.primary ? "btn-primary" : "btn-secondary"} btn-sm`}
        aria-label={action.ariaLabel}
        data-action={action.kind}
        data-action-available="true"
      >
        {action.label}
      </Link>
    );
  }
  return (
    <span
      className={`btn ${action.primary ? "btn-primary" : "btn-secondary"} btn-sm ${styles.actionDisabled}`}
      role="link"
      aria-label={action.ariaLabel}
      aria-disabled="true"
      data-action={action.kind}
      data-action-available="false"
    >
      {action.label}
    </span>
  );
}

function AssessmentRow({
  view,
  tab,
}: {
  view: EmployeeAssessmentListView;
  tab: EmployeeAssessmentTab;
}) {
  const completed = tab === "completed";
  const viewReport = actionByKind(view, "view_report");
  const newAttempt = actionByKind(view, "new_attempt");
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
      </td>
      <td data-type-cell={view.type}>{view.type}</td>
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
              <b className={styles.num}>{view.maxAttempts}</b>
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
      <td>
        <span className={styles.statusCell} data-status-cell data-state={view.state}>
          {view.stateLabel}
        </span>
      </td>
      <td>
        <span
          className={view.completionDate === null ? styles.dash : styles.completion}
          data-completion-date
        >
          {view.completionDateLabel}
        </span>
      </td>
      {completed ? (
        <td>
          {view.finalScore ? (
            <span className={styles.score} data-score>
              <span data-score-value>{view.finalScore.value}</span>
            </span>
          ) : (
            <span className={styles.dash} data-score aria-label="No Score">
              —
            </span>
          )}
        </td>
      ) : null}
      <td className={styles.actionColumn} data-action-column="view_report">
        {viewReport ? <ActionButton action={viewReport} /> : null}
      </td>
      <td className={styles.actionColumn} data-action-column="new_attempt">
        {newAttempt ? <ActionButton action={newAttempt} /> : null}
      </td>
      {completed ? null : (
        <td className={styles.actionColumn} data-action-column="action">
          <div className={styles.actionsCell}>
            {view.actions
              .filter((action) => action.kind === "start" || action.kind === "resume")
              .map((action) => (
                <ActionButton key={action.kind} action={action} />
              ))}
          </div>
        </td>
      )}
    </tr>
  );
}
