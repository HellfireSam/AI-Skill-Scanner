/**
 * The **Report body** (#358): one renderer for the Assessment report model in
 * every state, shared by the employee **Assessment report** page frame and the
 * **Assessment report in preview mode** page frame.
 *
 * The body owns the report cards — this result, learner label, strengths/gaps,
 * result breakdown and recommended courses — plus the Attempts selector and the
 * scoring/incomplete/not-applicable panels. The page frames own the chrome and
 * pass a `ReportPresentation` context for the Attempt versus Preview Run wording
 * and the actions each pending state offers. The figures, card markup and card
 * copy therefore live once: a report change shows on both surfaces.
 *
 * Notes come from the model (`report.notes`) or, where a surface words them
 * differently, from its presentation context (`presentation.notes`); the body
 * never rewrites a note string.
 *
 * Every length scales with the page frame's `--rep-dh` factor: the employee
 * frame fits it to the viewport and the preview frame sets it to 1.
 */

import Link from "next/link";
import type { ReactNode } from "react";
import { formatHomeDate } from "@/components/employee-home/presentation";
import {
  LEARNER_LABEL_BANDS,
  MCQ_NOT_APPLICABLE_COPY,
  type AssessmentReportComparison,
  type AssessmentReportFeedbackPoint,
  type AssessmentReportModel,
  type AssessmentReportNotes,
  type PendingPanelCopy,
} from "@/lib/employee-assessment-report";
import { ResultIcon, type ResultIconName } from "./icons";
import type { ReportPresentation } from "./presentation";
import styles from "./ReportBody.module.css";

/** One decimal, matching the approved figures (84.0, 78.2, …). */
function fmt(value: number): string {
  return value.toFixed(1);
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

export interface ReportBodyProps {
  report: AssessmentReportModel;
  presentation: ReportPresentation;
}

/** The Assessment report cards and state panels for one model and context. */
export function ReportBody({ report, presentation }: ReportBodyProps) {
  const { state, makeup } = report;
  const showsResult = state === "completed";
  const showsScoring = state === "scoring" && makeup !== "mcq";
  const showsIncomplete = state === "incomplete";
  const showsNotApplicable = makeup === "mcq" && state === "scoring";
  const notes: AssessmentReportNotes = { ...report.notes, ...(presentation.notes ?? {}) };

  return (
    <>
      {showsResult ? <AttemptsStrip report={report} /> : null}
      {showsResult ? <ResultGrid report={report} presentation={presentation} notes={notes} /> : null}

      {showsScoring ? (
        <PendingPanel
          copy={presentation.scoringCopy}
          total={report.questionsTotal}
          done={report.questionsScored}
          incomplete={false}
          actions={presentation.scoringActions}
        />
      ) : null}

      {showsIncomplete ? (
        <PendingPanel
          copy={presentation.incompleteCopy}
          total={report.questionsTotal}
          done={report.questionsFinished}
          incomplete
          actions={presentation.incompleteActions}
        />
      ) : null}

      {showsNotApplicable ? <NotApplicablePanel /> : null}
    </>
  );
}

/**
 * The Attempts selector (completed reports only). Each item links to that
 * Attempt's report; the viewed Attempt carries `aria-pressed` and the Final
 * Score source carries its aggregation flag from the model (e.g. Highest score).
 */
function AttemptsStrip({ report }: { report: AssessmentReportModel }) {
  if (report.attempts.length === 0) return null;
  return (
    <div className={styles.attempts} role="group" aria-label="Attempts">
      <span className={styles.attemptsLabel}>Attempts</span>
      {report.attempts.map((attempt) => {
        const selected = attempt.attemptNumber === report.attemptNumber;
        const date = formatHomeDate(attempt.completedAt);
        return (
          <Link
            key={attempt.attemptNumber}
            className={styles.attempt}
            href={attempt.reportHref}
            aria-pressed={selected}
          >
            <span className={styles.attemptN}>Attempt {attempt.attemptNumber}</span>
            <b className={styles.attemptScore}>{attempt.score !== null ? fmt(attempt.score) : "—"}</b>
            {date ? <span className={styles.attemptDate}>{date}</span> : null}
            {attempt.flag ? <span className={styles.attemptFlag}>{attempt.flag}</span> : null}
          </Link>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------ result grid */

function ResultGrid({
  report,
  presentation,
  notes,
}: {
  report: AssessmentReportModel;
  presentation: ReportPresentation;
  notes: AssessmentReportNotes;
}) {
  const score = report.attemptScore ?? 0;
  const gaugeRadius = 66;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const gaugeOffset = gaugeCircumference * (1 - clampPercent(score) / 100);
  const currentLabelIndex = report.learnerLabel
    ? LEARNER_LABEL_BANDS.findIndex((entry) => entry.name === report.learnerLabel?.name)
    : -1;
  const resultTitle = `This ${presentation.subject}'s result`;
  const scoreLabel = `This ${presentation.subject}'s overall score ${fmt(score)} out of 100`;

  return (
    <div className={styles.repGrid} data-fit="grid">
      {/* Overall result */}
      <section
        className={`${styles.repCard} ${styles.overallCard}`}
        aria-labelledby="result-overall-title"
        data-fit="card"
      >
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle} id="result-overall-title">
            {resultTitle}
          </h2>
        </div>
        <div className={styles.overall}>
          <div className={styles.gauge}>
            <div className={styles.gaugeWrap}>
              <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
                <circle cx="80" cy="80" r="66" fill="none" stroke="var(--grey-100)" strokeWidth="12" />
                <circle
                  className={styles.gaugeArc}
                  cx="80"
                  cy="80"
                  r="66"
                  fill="none"
                  stroke="var(--orange)"
                  strokeWidth="12"
                  strokeLinecap="round"
                  transform="rotate(-90 80 80)"
                  strokeDasharray={gaugeCircumference}
                  strokeDashoffset={gaugeOffset}
                />
              </svg>
              <div className={styles.gaugeCenter} role="img" aria-label={scoreLabel}>
                <span className={styles.gaugeNum}>{fmt(score)}</span>
                <span className={styles.gaugeOut}>/ 100</span>
              </div>
            </div>
            <div className={styles.gaugeLabel}>Overall score</div>
          </div>

          <div className={styles.overallSide}>
            <ComparisonSide comparison={report.comparison} />
          </div>
        </div>
      </section>

      {/* Learner label */}
      <section
        className={`${styles.repCard} ${styles.labelCard}`}
        aria-labelledby="result-label-title"
        data-fit="card"
      >
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle} id="result-label-title">
            Your learner label
          </h2>
        </div>
        {report.learnerLabel ? (
          <>
            <div className={styles.labelMain}>
              <div className={styles.labelHero}>
                <div className={styles.labelName}>
                  <b>{report.learnerLabel.name}</b>
                </div>
              </div>
            </div>

            <div className={styles.scale} aria-label="Learner label scale">
              <div className={styles.scaleLine} aria-hidden="true" />
              <div className={styles.scaleGrid}>
                {LEARNER_LABEL_BANDS.map((entry, index) => {
                  const current = index === currentLabelIndex;
                  return (
                    <div
                      key={entry.name}
                      className={`${styles.scaleItem} ${current ? styles.scaleItemCurrent : ""}`}
                      aria-current={current ? "step" : undefined}
                    >
                      <div className={styles.scaleDot} />
                      <span className={styles.scaleName}>{entry.name}</span>
                      <span className={styles.scaleRange}>{entry.range}</span>
                      <span className={styles.scaleCopy}>{entry.copy}</span>
                    </div>
                  );
                })}
              </div>
            </div>
            {presentation.learnerLabelCaveat ? (
              <p className={styles.caveat}>{presentation.learnerLabelCaveat}</p>
            ) : null}
          </>
        ) : (
          <div className={styles.labelNa}>
            <span className={styles.helper}>No learner label for this Assessment</span>
            <p className={styles.naCopy}>{notes.labelUnavailable}</p>
          </div>
        )}
      </section>

      <FeedbackCard
        cardClassName={styles.wellCard}
        titleId="result-well-title"
        icon="checkCircle"
        iconClassName={`${styles.feedbackIcon} ${styles.feedbackIconWell}`}
        title="What you did well"
        points={report.strengths}
        emptyNote={notes.strengthsEmpty ?? notes.feedbackEmpty}
      />

      {/* Result breakdown */}
      <section
        className={`${styles.repCard} ${styles.breakdownCard}`}
        aria-labelledby="result-breakdown-title"
        data-fit="card"
      >
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle} id="result-breakdown-title">
            Result breakdown
          </h2>
        </div>
        {report.dimensions.length > 0 ? (
          <>
            <div className={styles.brows}>
              {report.dimensions.map((dimension) => (
                <div key={dimension.key} className={styles.brow}>
                  <span className={styles.browLabel}>{dimension.label}</span>
                  <span className={styles.browScore}>
                    <b>{fmt(dimension.score)}</b> / 100
                  </span>
                  <span className={styles.bar} aria-hidden="true">
                    <span
                      className={styles.barFill}
                      style={{ width: `${clampPercent(dimension.score)}%` }}
                    />
                    {dimension.peerAverage !== null ? (
                      <span
                        className={styles.barPeer}
                        style={{ left: `${clampPercent(dimension.peerAverage)}%` }}
                        data-peer-marker
                      />
                    ) : null}
                  </span>
                  {dimension.peerAverage !== null ? (
                    <span className={styles.browPeer} data-peer-value>
                      Peer: <b>{fmt(dimension.peerAverage)}</b>
                    </span>
                  ) : null}
                  <span className={styles.browWeight}>Weight: {dimension.weight}%</span>
                </div>
              ))}
            </div>
            <div className={styles.legend}>
              <span data-legend-score>
                <span className={`${styles.key} ${styles.keyYou}`} aria-hidden="true" />
                Your score
              </span>
              {report.dimensions.some((dimension) => dimension.peerAverage !== null) ? (
                <span data-legend-peer>
                  <span className={`${styles.key} ${styles.keyPeer}`} aria-hidden="true" />
                  Peer average
                </span>
              ) : null}
            </div>
          </>
        ) : (
          <div className={styles.breakdownNa}>
            <span className={styles.helper}>Multiple choice-only Assessment</span>
            <p className={styles.naCopy}>{notes.breakdownUnavailable}</p>
          </div>
        )}
        {notes.zero ? <p className={styles.note}>{notes.zero}</p> : null}
      </section>

      <FeedbackCard
        cardClassName={styles.workCard}
        titleId="result-work-title"
        icon="alert"
        iconClassName={`${styles.feedbackIcon} ${styles.feedbackIconWork}`}
        title="What to work on"
        points={report.gaps}
        emptyNote={notes.gapsEmpty ?? notes.feedbackEmpty}
        footerNote={notes.feedback}
      />

      {/* Recommended courses */}
      <section
        className={`${styles.repCard} ${styles.coursesCard}`}
        aria-labelledby="result-courses-title"
        data-fit="card"
      >
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle} id="result-courses-title">
            Recommended courses
          </h2>
        </div>
        {report.courses.length > 0 ? (
          <ul className={styles.courseList}>
            {report.courses.map((course) => (
              <li key={course.slug}>
                <a className={styles.courseLink} href={course.href}>
                  <span>{course.name}</span>
                  <ResultIcon name="chevronRight" className={styles.courseLinkIcon} />
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.note}>{notes.coursesEmpty}</p>
        )}
      </section>
    </div>
  );
}

/** One of the two coaching cards ("What you did well" / "What to work on"). */
function FeedbackCard({
  cardClassName,
  titleId,
  icon,
  iconClassName,
  title,
  points,
  emptyNote,
  footerNote = null,
}: {
  cardClassName: string;
  titleId: string;
  icon: "checkCircle" | "alert";
  iconClassName: string;
  title: string;
  points: readonly AssessmentReportFeedbackPoint[];
  emptyNote: string | null;
  footerNote?: string | null;
}) {
  return (
    <section
      className={`${styles.repCard} ${cardClassName}`}
      aria-labelledby={titleId}
      data-fit="card"
    >
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle}>Feedback</h2>
      </div>
      <div className={styles.feedbackLabel}>
        <ResultIcon name={icon} className={iconClassName} />
        <span id={titleId}>{title}</span>
      </div>
      {points.length > 0 ? (
        <ul className={styles.points}>
          {points.map((point) => (
            <FeedbackItem key={point.behaviour} point={point} />
          ))}
        </ul>
      ) : (
        <p className={styles.note}>{emptyNote}</p>
      )}
      {footerNote ? <p className={styles.note}>{footerNote}</p> : null}
    </section>
  );
}

function ComparisonSide({ comparison }: { comparison: AssessmentReportComparison | null }) {
  if (!comparison) return null;
  const average = comparison.average;
  const showAverage = comparison.averageAvailable && average !== null;
  const showPercentile =
    comparison.percentileAvailable &&
    comparison.percentile !== null &&
    comparison.percentileSentence !== null;

  // Below the peer-average threshold the whole comparison is the honest
  // fallback block (no peer number, no percentile box).
  if (!showAverage) {
    const fallback = comparison.fallback ?? "Not enough completions yet.";
    return (
      <div className={styles.fallback}>
        <div className={styles.overline}>Assessment comparison</div>
        <p>
          <FallbackSentence text={fallback} />
        </p>
      </div>
    );
  }

  return (
    <>
      <div className={styles.overline}>Peer average</div>
      <div className={styles.peerNum}>
        <span>{fmt(average)}</span> <span>/ 100</span>
      </div>
      <div className={styles.peerFrom}>
        from <span>{comparison.peerCount}</span> employees
      </div>
      <hr className={styles.overallDivider} />
      <div className={styles.percentile}>
        <ResultIcon name="info" className={styles.percentileIcon} />
        {showPercentile ? (
          <p>
            <PercentileSentence
              sentence={comparison.percentileSentence!}
              percentile={comparison.percentile!}
            />
          </p>
        ) : (
          <p>
            <FallbackSentence text={comparison.fallback ?? "Not enough completions yet."} />
          </p>
        )}
      </div>
    </>
  );
}

/** Bold the lead sentence of a fallback sentence (the model holds the full copy). */
function FallbackSentence({ text }: { text: string }) {
  const end = text.indexOf(". ");
  if (end === -1) return <>{text}</>;
  return (
    <>
      <b>{text.slice(0, end + 1)}</b> {text.slice(end + 2)}
    </>
  );
}

/** Bold the percentile figure inside the model's own sentence. */
function PercentileSentence({ sentence, percentile }: { sentence: string; percentile: number }) {
  const figure = `${percentile}%`;
  const at = sentence.indexOf(figure);
  if (at === -1) return <>{sentence}</>;
  return (
    <>
      {sentence.slice(0, at)}
      <b>{figure}</b>
      {sentence.slice(at + figure.length)}
    </>
  );
}

function FeedbackItem({ point }: { point: AssessmentReportFeedbackPoint }) {
  return (
    <li>
      <b>{point.lead}</b> — {point.detail}
    </li>
  );
}

/* ------------------------------------------------------ pending panels */

function PendingPanel({
  copy,
  total,
  done,
  incomplete,
  actions,
}: {
  copy: PendingPanelCopy;
  total: number;
  done: number;
  incomplete: boolean;
  actions: ReactNode;
}) {
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  const ringRadius = 52;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - percent / 100);

  return (
    <section
      className={`${styles.statePanel} ${styles.statePending} ${incomplete ? styles.stateIdle : ""}`}
      aria-labelledby={`result-pending-${copy.ringSuffix}`}
      data-fit="panel"
    >
      <div className={styles.pendingBody}>
        <span className={`${styles.pendingPill} ${incomplete ? styles.pendingPillIdle : ""}`}>
          <span className={styles.pendingDot} aria-hidden="true" />
          {copy.pill}
        </span>
        <h2 className={styles.stateTitle} id={`result-pending-${copy.ringSuffix}`}>
          {copy.title}
        </h2>
        <p className={styles.stateCopy}>{copy.copy}</p>
        <div className={styles.pendingProgress}>
          <div className={styles.pendingRow}>
            <span>{copy.rowLabel}</span>
            <b>
              {done} of {total}
            </b>
          </div>
          <div
            className={styles.pendingTrack}
            role="progressbar"
            aria-label={copy.rowLabel}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <span style={{ width: `${percent}%` }} />
          </div>
          <div className={styles.pendingLegend}>
            <span>
              <i className={`${styles.pendingKey} ${styles.pendingKeyDone}`} aria-hidden="true" />
              {copy.doneLabel} {done}
            </span>
            <span>
              <i className={`${styles.pendingKey} ${styles.pendingKeyWait}`} aria-hidden="true" />
              {copy.waitLabel} {total - done}
            </span>
          </div>
        </div>
        <p className={styles.stateHelp}>{copy.help}</p>
        <div className={styles.stateActions}>{actions}</div>
      </div>
      <div className={styles.pendingRing} aria-hidden="true">
        <svg viewBox="0 0 120 120" focusable="false">
          <circle className={styles.ringTrack} cx="60" cy="60" r="52" />
          <circle
            className={styles.ringArc}
            cx="60"
            cy="60"
            r="52"
            transform="rotate(-90 60 60)"
            strokeDasharray={ringCircumference}
            strokeDashoffset={ringOffset}
          />
        </svg>
        <div className={styles.pendingRingText}>
          <b>{done}</b>
          <span>
            of {total} {copy.ringSuffix}
          </span>
        </div>
      </div>
    </section>
  );
}

/** Multiple choice only: the honest "no judging step" panel, never a fake wait. */
function NotApplicablePanel() {
  return (
    <section
      className={`${styles.statePanel} ${styles.stateNote}`}
      aria-labelledby="result-mcq-na-title"
      data-fit="panel"
    >
      <span className={styles.helper}>{MCQ_NOT_APPLICABLE_COPY.helper}</span>
      <h2 className={styles.stateTitle} id="result-mcq-na-title">
        {MCQ_NOT_APPLICABLE_COPY.title}
      </h2>
      <p className={styles.stateCopy}>{MCQ_NOT_APPLICABLE_COPY.copy}</p>
      <p className={styles.stateHelp}>{MCQ_NOT_APPLICABLE_COPY.help}</p>
    </section>
  );
}
