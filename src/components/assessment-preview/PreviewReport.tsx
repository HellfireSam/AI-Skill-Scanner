import Link from "next/link";
import { PageHeader } from "@/components/ui";
import {
  LEARNER_LABEL_BANDS,
  type AssessmentReportModel,
} from "@/lib/employee-assessment-report";
import styles from "./PreviewReport.module.css";

/**
 * The **Assessment report in preview mode** (#346, T-20261214-007).
 *
 * The figures come from `computeEmployeeAssessmentReport` over the in-memory
 * Preview Run input — the same aggregation, Assessment comparison, learner
 * label, strengths/gaps and courses as the employee report. There is no Attempt
 * context, no Final Score and no Attempt history: a Preview Run records no
 * Attempt. The return paths are Back to Assessments, Open builder and Preview
 * again; the per-Question Preview Sessions remain in the Session register.
 */
export interface PreviewReportProps {
  assessmentName: string;
  sourceLabel: string;
  report: AssessmentReportModel;
  nextQuestionKey: string | null;
  reportHref: string;
  builderHref: string;
  listHref: string;
  /** The first unfinished Question's preview route (Incomplete / Continue preview). */
  continueHref: string;
  previewRuns: number;
}

function fmt(value: number): string {
  return value.toFixed(1);
}

/** Employee report notes adapted to the preview context (no Attempt wording). */
function previewNote(note: string | null): string | null {
  if (note === null) return null;
  return note
    .replaceAll("this Attempt's result", "this Preview Run's result")
    .replaceAll("this Attempt", "this Preview Run");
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
  const score = report.attemptScore;
  const composition = report.composition;
  const completion = state === "completed" ? report.completionLabel : STATE_LABEL[state];
  const subtitle = `${assessmentName} · Preview Run — no Attempt recorded · ${completion}`;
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
          {composition.multipleChoice} · Single prompt: {composition.singlePrompt} · Conversation:{" "}
          {composition.conversation} · {previewRuns} Preview{" "}
          {previewRuns === 1 ? "Run" : "Runs"} recorded
        </p>

        {state === "completed" ? (
          <div className={styles.grid} data-preview-report>
            <section className={`${styles.card} ${styles.overall}`} aria-labelledby="preview-overall-title">
              <h2 id="preview-overall-title">This Preview Run&apos;s result</h2>
              <div className={styles.scoreRow}>
                <div>
                  <div className={styles.score}>
                    <span
                      className={styles.scoreNum}
                      role="img"
                      aria-label={`This Preview Run's overall score ${fmt(score ?? 0)} out of 100`}
                    >
                      {fmt(score ?? 0)}
                    </span>
                    <span className={styles.scoreOut}>/ 100</span>
                  </div>
                  <div className={styles.muted}>Overall score</div>
                </div>
                <div>
                  <div className={styles.muted}>Peer average</div>
                  {report.comparison?.averageAvailable && report.comparison.average !== null ? (
                    <>
                      <div className={styles.score}>
                        <span className={styles.scoreNum} style={{ fontSize: 28 }}>
                          {fmt(report.comparison.average)}
                        </span>
                        <span className={styles.scoreOut}>/ 100</span>
                      </div>
                      <div className={styles.muted}>from {report.comparison.peerCount} employees</div>
                      {report.comparison.percentileAvailable && report.comparison.percentileSentence ? (
                        <p>{report.comparison.percentileSentence}</p>
                      ) : (
                        <p>{report.comparison.fallback}</p>
                      )}
                    </>
                  ) : (
                    <p>{report.comparison?.fallback ?? "Not enough completions yet."}</p>
                  )}
                </div>
              </div>
            </section>

            <section className={styles.card} aria-labelledby="preview-label-title">
              <h2 id="preview-label-title">Your learner label</h2>
              {report.learnerLabel ? (
                <>
                  <div className={styles.scoreRow}>
                    <div>
                      <b style={{ fontSize: 20 }}>{report.learnerLabel.name}</b>{" "}
                      <span className={styles.muted}>{report.learnerLabel.level}</span>
                    </div>
                    {report.learnerLabel.pointsToNext !== null && report.learnerLabel.nextLabelText ? (
                      <div className={styles.muted}>
                        <b>{report.learnerLabel.pointsToNext.toFixed(1)} points</b>{" "}
                        {report.learnerLabel.nextLabelText}
                      </div>
                    ) : null}
                  </div>
                  <div className={styles.rows} style={{ marginTop: 12 }}>
                    {LEARNER_LABEL_BANDS.map((band) => (
                      <div key={band.name} className={styles.row}>
                        <span>
                          <b>{band.name}</b>{" "}
                          <span className={styles.muted}>
                            {band.range} · {band.copy}
                          </span>
                        </span>
                        {band.name === report.learnerLabel?.name ? (
                          <span className={styles.muted}>current</span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  <p className={styles.caveat}>
                    This is the preview&apos;s own result. It is not an Attempt and does not change
                    any employee&apos;s figure.
                  </p>
                </>
              ) : (
                <>
                  <span className={styles.muted}>No learner label for this Assessment</span>
                  <p>{previewNote(report.notes.labelUnavailable)}</p>
                </>
              )}
            </section>

            <section className={styles.card} aria-labelledby="preview-well-title">
              <h2 id="preview-well-title">What you did well</h2>
              {report.strengths.length > 0 ? (
                <ul>
                  {report.strengths.map((point) => (
                    <li key={point.behaviour}>
                      <b>{point.lead}</b> — {point.detail}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{previewNote(report.notes.strengthsEmpty ?? report.notes.feedbackEmpty)}</p>
              )}
            </section>

            <section className={styles.card} aria-labelledby="preview-breakdown-title">
              <h2 id="preview-breakdown-title">Result breakdown</h2>
              {report.dimensions.length > 0 ? (
                <>
                  <p>Result weighting: {report.weightingLine}</p>
                  <div className={styles.rows}>
                    {report.dimensions.map((dimension) => (
                      <div key={dimension.key} className={styles.row}>
                        <span>{dimension.label}</span>
                        <span>
                          <b>{fmt(dimension.score)}</b> / 100 · Weight: {dimension.weight}%
                        </span>
                      </div>
                    ))}
                  </div>
                  {previewNote(report.notes.zero) ? <p>{previewNote(report.notes.zero)}</p> : null}
                  {report.notes.conversation ? <p>{report.notes.conversation}</p> : null}
                </>
              ) : (
                <>
                  <span className={styles.muted}>Multiple choice-only Assessment</span>
                  <p>{previewNote(report.notes.breakdownUnavailable)}</p>
                </>
              )}
            </section>

            <section className={styles.card} aria-labelledby="preview-work-title">
              <h2 id="preview-work-title">What to work on</h2>
              {report.gaps.length > 0 ? (
                <ul>
                  {report.gaps.map((point) => (
                    <li key={point.behaviour}>
                      <b>{point.lead}</b> — {point.detail}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{previewNote(report.notes.gapsEmpty ?? report.notes.feedbackEmpty)}</p>
              )}
              {report.notes.feedback ? <p>{previewNote(report.notes.feedback)}</p> : null}
            </section>

            <section className={styles.card} aria-labelledby="preview-courses-title">
              <h2 id="preview-courses-title">Recommended courses</h2>
              {report.courses.length > 0 ? (
                <ul className={styles.course}>
                  {report.courses.map((course) => (
                    <li key={course.slug}>
                      <a href={course.href}>{course.name}</a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{previewNote(report.notes.coursesEmpty)}</p>
              )}
            </section>
          </div>
        ) : null}

        {state === "scoring" ? (
          <div className={styles.panel} role="status">
            <h2>Scoring in progress</h2>
            <p>
              The preview report is nearly ready. {report.questionsScored} of{" "}
              {report.questionsTotal} Questions are scored; one or more Questions are still being
              scored. No figure is shown until the judge result lands.
            </p>
            <div className={styles.actions}>
              <Link className="btn btn-primary" href={reportHref}>
                Refresh report
              </Link>
              <Link className="btn btn-secondary" href={builderHref}>
                Open builder
              </Link>
            </div>
          </div>
        ) : null}

        {state === "incomplete" ? (
          <div className={styles.panel} role="status">
            <h2>Preview not finished</h2>
            <p>
              Finish every Question in this Assessment preview to see the result, learner label and
              feedback. {report.questionsFinished} of {report.questionsTotal} Questions have a
              finished Preview Run.
            </p>
            <div className={styles.actions}>
              <Link className="btn btn-primary" href={continueHref}>
                Continue preview
              </Link>
              <Link className="btn btn-secondary" href={builderHref}>
                Open builder
              </Link>
            </div>
          </div>
        ) : null}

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
