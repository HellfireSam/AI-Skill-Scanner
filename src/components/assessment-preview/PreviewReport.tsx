import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { ReportBody } from "@/components/assessment-report/ReportBody";
import { previewReportPresentation } from "@/components/assessment-report/presentation";
import type { AssessmentReportModel } from "@/lib/employee-assessment-report";
import styles from "./PreviewReport.module.css";

/**
 * The **Assessment report in preview mode** page frame (#346, T-20261214-007;
 * shared Report body in #358).
 *
 * The figures come from `computeEmployeeAssessmentReport` over the in-memory
 * Preview Run input — the same aggregation, Assessment comparison, learner
 * label, strengths/gaps and courses as the employee report. This frame supplies
 * only the admin page chrome, the persistent **Preview Run — no Attempt
 * recorded** disclosure, the preview return paths and the Preview Run
 * presentation context (wording and actions); the shared **Report body** renders
 * the same cards an employee receives. There is no Attempt context, no Final
 * Score and no Attempt history: a Preview Run records no Attempt.
 */
export interface PreviewReportProps {
  assessmentName: string;
  sourceLabel: string;
  report: AssessmentReportModel;
  reportHref: string;
  builderHref: string;
  listHref: string;
  /** The first unfinished Question's preview route (Incomplete / Continue preview). */
  continueHref: string;
  previewRuns: number;
}

const STATE_LABEL: Record<AssessmentReportModel["state"], string> = {
  completed: "",
  scoring: "Scoring in progress",
  incomplete: "In progress",
};

export function PreviewReport({
  assessmentName,
  sourceLabel,
  report,
  reportHref,
  builderHref,
  listHref,
  continueHref,
  previewRuns,
}: PreviewReportProps) {
  const state = report.state;
  const composition = report.composition;
  const completion = state === "completed" ? report.completionLabel : STATE_LABEL[state];
  const subtitle = `${assessmentName} · Preview Run — no Attempt recorded · ${completion}`;
  const presentation = previewReportPresentation({
    report,
    scoringActions: (
      <>
        <Link className="btn btn-primary" href={reportHref}>
          Refresh report
        </Link>
        <Link className="btn btn-secondary" href={builderHref}>
          Open builder
        </Link>
      </>
    ),
    incompleteActions: (
      <>
        <Link className="btn btn-primary" href={continueHref}>
          Continue preview
        </Link>
        <Link className="btn btn-secondary" href={builderHref}>
          Open builder
        </Link>
      </>
    ),
  });

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <Link href={listHref}>Assessments</Link>
        <span>{assessmentName}</span>
        <span className={styles.disclosure} data-preview-disclosure>
          Preview Run — no Attempt recorded
        </span>
      </header>
      <main className={`wrap ${styles.wrap}`}>
        <PageHeader
          title="Assessment report"
          subtitle={subtitle}
          actions={
            <>
              <Link className="btn btn-secondary" href={builderHref}>
                Open builder
              </Link>
              <Link className="btn btn-secondary" href={`${reportHref.replace(/\?view=report$/, "")}`}>
                Preview again
              </Link>
              <Link className="btn btn-primary" href={listHref}>
                Back to Assessments
              </Link>
            </>
          }
        />
        <p className={styles.context}>
          <b>Preview Run</b> · not an Attempt · Final Score not recorded — this run&apos;s result only
        </p>
        <p className={styles.meta}>
          {sourceLabel} · Total questions: {composition.total} · Multiple choice:{" "}
          {composition.multipleChoice} · Ordering: {composition.ordering} · Single prompt:{" "}
          {composition.singlePrompt} · Conversation: {composition.conversation} · {previewRuns} Preview{" "}
          {previewRuns === 1 ? "Run" : "Runs"} recorded
        </p>

        <div className={styles.reportBody} data-preview-report>
          <ReportBody report={report} presentation={presentation} />
        </div>

        <div className={styles.returns}>
          <span>Return paths:</span>
          <Link href={listHref}>Back to Assessments</Link>
          <Link href={builderHref}>Open builder</Link>
          <Link href={reportHref.replace("?view=report", "")}>Preview again</Link>
        </div>
      </main>
    </div>
  );
}
