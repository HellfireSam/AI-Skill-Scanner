/**
 * The **Report body** (#358; T-20261214-006 C · Dossier; T-20261216-001
 * answer-key): one renderer for the Assessment report model in every state,
 * shared by the employee **Assessment report** page frame and the **Assessment
 * report in preview mode** page frame.
 *
 * The body owns the completed report cards — the C · Dossier rail and cards for
 * a weighted or mixed Attempt (score ring, peer comparison, learner label and
 * its four definitions, Next steps, Result breakdown, and the two-up What you
 * did well / What to work on feedback) and the one-card answer-key layout for a
 * completed answer-key-only Attempt (score wheel with the comparison below it,
 * learner label with its four definitions and the three Foundational AI Skills
 * Next steps) — plus the Attempts selector and the scoring/incomplete/
 * not-applicable panels. The shared ScoreGauge, LearnerLabel and NextSteps parts
 * keep the two completed layouts one implementation. The page frames own the
 * chrome and pass a `ReportPresentation` context for the Attempt versus Preview
 * Run wording and the actions each pending state offers. The figures, card markup
 * and card copy therefore live once: a report change shows on both surfaces.
 *
 * The completed bodies are shared identically by both surfaces: there is no
 * per-card "This Attempt's result" / "This Preview Run's result" heading (the
 * score leads the card), no "Recommended courses" card, no recommendation count
 * or lede, no rail attempt-context footer and no conversation caveat. The
 * subject wording survives in preview-only places: the score plate's aria-label,
 * the pending-panel copy, the answer-key learner-label caveat and the
 * context-sensitive notes supplied by the presentation context.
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
  FEEDBACK_POINT_LIMIT,
  LEARNER_LABEL_BANDS,
  ANSWER_KEY_NOT_APPLICABLE_COPY,
  type AssessmentReportComparison,
  type AssessmentReportFeedbackPointView,
  type AssessmentReportNotes,
  type AssessmentReportViewModel,
  type PendingPanelCopy,
} from "@/lib/employee-assessment-report";
import { ResultIcon } from "./icons";
import type { ReportPresentation } from "./presentation";
import styles from "./ReportBody.module.css";

/** One decimal, matching the approved figures (84.0, 78.2, …). */
function fmt(value: number): string {
  return value.toFixed(1);
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/** The inline arrow used by Next steps rows and the Course Library footer. */
function ArrowIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3 10h13" />
      <path d="M11 4.5L16.5 10 11 15.5" />
    </svg>
  );
}

export interface ReportBodyProps {
  report: AssessmentReportViewModel;
  presentation: ReportPresentation;
}

/** The Assessment report cards and state panels for one model and context. */
export function ReportBody({ report, presentation }: ReportBodyProps) {
  const { state, makeup } = report;
  const showsResult = state === "completed";
  const showsScoring = state === "scoring" && makeup !== "answer-key";
  const showsIncomplete = state === "incomplete";
  const showsNotApplicable = makeup === "answer-key" && state === "scoring";
  const notes: AssessmentReportNotes = { ...report.notes, ...(presentation.notes ?? {}) };

  return (
    <>
      {showsResult ? <AttemptsStrip report={report} /> : null}
      {showsResult && makeup === "answer-key" ? (
        <AnswerKeyResult report={report} presentation={presentation} notes={notes} />
      ) : null}
      {showsResult && makeup !== "answer-key" ? (
        <ResultGrid report={report} presentation={presentation} notes={notes} />
      ) : null}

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
function AttemptsStrip({ report }: { report: AssessmentReportViewModel }) {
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
            <b className={styles.attemptScore}>
              {attempt.score !== null ? fmt(attempt.score) : "Pending"}
            </b>
            {date ? <span className={styles.attemptDate}>{date}</span> : null}
            {attempt.flag ? <span className={styles.attemptFlag}>{attempt.flag}</span> : null}
          </Link>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------- shared report parts */

/** The Attempt/Preview score value and the subject-aware aria label. */
function scoreParts(
  report: AssessmentReportViewModel,
  presentation: ReportPresentation,
): { score: number; label: string } {
  const score = report.attemptScore ?? 0;
  return {
    score,
    label: `This ${presentation.subject}'s overall score ${fmt(score)} out of 100`,
  };
}

/** The score gauge, shared by the Dossier rail and the answer-key report. */
function ScoreGauge({ score, label }: { score: number; label: string }) {
  const gaugeRadius = 66;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const gaugeOffset = gaugeCircumference * (1 - clampPercent(score) / 100);
  return (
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
        <div className={styles.gaugeCenter} role="img" aria-label={label}>
          <span className={styles.gaugeNum}>{fmt(score)}</span>
          <span className={styles.gaugeOut}>/ 100</span>
        </div>
      </div>
    </div>
  );
}

/** The learner label and its four definitions; shared by both report formats. */
function LearnerLabel({
  label,
  caveat,
}: {
  label: AssessmentReportViewModel["learnerLabel"];
  caveat?: string | null;
}) {
  if (!label) return null;
  return (
    <>
      <div className={styles.labelHead}>
        <span className={styles.eyebrow}>Your learner label</span>
        <span className={styles.labelName}>{label.name}</span>
      </div>
      <div className={styles.labelCards}>
        {LEARNER_LABEL_BANDS.map((entry) => {
          const current = entry.name === label.name;
          return (
            <div
              key={entry.name}
              className={`${styles.labelCard} ${current ? styles.labelCardCurrent : ""}`}
              aria-current={current ? "true" : undefined}
            >
              <span className={styles.lcardTop}>
                <span className={styles.lcardName}>{entry.name}</span>
                <span className={styles.lcardRange}>{entry.range}</span>
              </span>
              <span className={styles.lcardCopy}>{entry.copy}</span>
            </div>
          );
        })}
      </div>
      {caveat ? <p className={styles.caveat}>{caveat}</p> : null}
    </>
  );
}

/** Next steps: up to three course rows, or the fallback supplied by the notes. */
function NextSteps({
  report,
  notes,
}: {
  report: AssessmentReportViewModel;
  notes: AssessmentReportNotes;
}) {
  return (
    <>
      <div className={`${styles.cardHead} ${styles.nextHead}`}>
        <h2 className={styles.cardTitle} id="result-next-title">
          Next steps
        </h2>
      </div>
      {report.courses.length > 0 ? (
        <>
          <ol className={styles.nextList}>
            {report.courses.map((course, index) => (
              <li key={course.slug} className={styles.step} data-course-slug={course.slug}>
                <span className={styles.stepNum} aria-hidden="true">
                  {index + 1}
                </span>
                <div className={styles.stepMain}>
                  <a className={styles.stepTitle} href={course.href}>
                    {course.name}
                  </a>
                  <span className={styles.stepMeta}>
                    {course.category} · {course.lengthMinutes} min
                  </span>
                </div>
                <span className={styles.stepArrow} aria-hidden="true">
                  <ArrowIcon />
                </span>
              </li>
            ))}
          </ol>
          <a className={styles.nextFooter} href={report.courseLibraryHref}>
            Open Course Library
            <span className={styles.nextFooterArrow} aria-hidden="true">
              <ArrowIcon />
            </span>
          </a>
        </>
      ) : notes.coursesEmpty ? (
        <div className={styles.nextEmpty}>
          <p className={styles.emptyTitle}>{notes.coursesEmpty}</p>
          <p className={styles.note}>{notes.coursesEmptyNote}</p>
        </div>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------ result grid */

/** C · Dossier: the report for a completed weighted or mixed Attempt. */
function ResultGrid({
  report,
  presentation,
  notes,
}: {
  report: AssessmentReportViewModel;
  presentation: ReportPresentation;
  notes: AssessmentReportNotes;
}) {
  const { score, label: scoreLabel } = scoreParts(report, presentation);
  const showPeerLegend = report.dimensions.some((dimension) => dimension.peerAverage !== null);

  return (
    <div className={styles.repGrid} data-fit="grid" data-makeup={report.makeup}>
      {/* C · Dossier rail: score ring, peer comparison, learner label. */}
      <section
        className={`${styles.repCard} ${styles.railCard}`}
        aria-label="Score and learner label"
        data-fit="card"
      >
        <div className={styles.scoreBody}>
          <ScoreGauge score={score} label={scoreLabel} />
          <div className={styles.compareBlock}>
            <ComparisonSide comparison={report.comparison} />
          </div>
        </div>

        <hr className={styles.topRule} />

        <div className={styles.labelBlock}>
          <LearnerLabel label={report.learnerLabel} caveat={presentation.learnerLabelCaveat} />
        </div>
      </section>

      {/* Next steps: up to three course rows, or the honest fallback. */}
      <section
        className={`${styles.repCard} ${styles.nextCard}`}
        aria-labelledby="result-next-title"
        data-fit="card"
      >
        <NextSteps report={report} notes={notes} />
      </section>

      {/* Result breakdown */}
      <section
        className={`${styles.repCard} ${styles.breakdownCard}`}
        aria-labelledby="result-breakdown-title"
        data-fit="card"
      >
        <div className={`${styles.cardHead} ${styles.bdHead}`}>
          <h2 className={styles.cardTitle} id="result-breakdown-title">
            Result breakdown
          </h2>
          {report.dimensions.length > 0 ? (
            <div className={styles.legend}>
              <span data-legend-score>
                <span className={`${styles.key} ${styles.keyYou}`} aria-hidden="true" />
                Your score
              </span>
              {showPeerLegend ? (
                <span data-legend-peer>
                  <span className={`${styles.key} ${styles.keyPeer}`} aria-hidden="true" />
                  Peer average
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
        {report.weightingLine ? (
          <p className={styles.weightingLine} data-weighting-line>
            <span className={styles.weightingLabel}>Weighting</span> {report.weightingLine}
          </p>
        ) : null}
        {report.dimensions.length > 0 ? (
          <div className={styles.brows}>
            {report.dimensions.map((dimension) => (
              <div key={dimension.key} className={styles.brow}>
                <div className={styles.browHead}>
                  <span className={styles.browLabel}>{dimension.label}</span>
                  <span className={styles.browScore}>
                    <b>{fmt(dimension.score)}</b>
                    <small>/100</small>
                  </span>
                </div>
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
                <div className={styles.browMeta}>
                  {dimension.peerAverage !== null ? (
                    <span className={styles.browPeer} data-peer-value>
                      Peer <b>{fmt(dimension.peerAverage)}</b>
                    </span>
                  ) : null}
                  <span className={styles.browWeight}>
                    Weight <b>{dimension.weight}%</b>
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : null}
        {notes.zero ? <p className={styles.note}>{notes.zero}</p> : null}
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

      <FeedbackCard
        cardClassName={styles.workCard}
        titleId="result-work-title"
        icon="alert"
        iconClassName={`${styles.feedbackIcon} ${styles.feedbackIconWork}`}
        title="What to work on"
        points={report.gaps}
        emptyNote={notes.gapsEmpty ?? notes.feedbackEmpty}
        footerNotes={[notes.feedback, notes.feedbackCoverage]}
      />
    </div>
  );
}

/**
 * Completed answer-key-only report (Multiple choice and/or Ordering, no weighted
 * Question): the approved one-card layout — score wheel with the peer comparison
 * below it, the learner label with all four definitions, and the three
 * Foundational AI Skills Next steps. No dimension rows, feedback cards or
 * no-info notes.
 */
function AnswerKeyResult({
  report,
  presentation,
  notes,
}: {
  report: AssessmentReportViewModel;
  presentation: ReportPresentation;
  notes: AssessmentReportNotes;
}) {
  const { score, label: scoreLabel } = scoreParts(report, presentation);
  return (
    <div className={styles.answerKeyReport} data-fit="grid" data-makeup={report.makeup}>
      <section
        className={`${styles.repCard} ${styles.answerKeyCard}`}
        aria-label="Score, learner label and Next steps"
        data-fit="card"
      >
        <div className={styles.answerKeyColumns}>
          <div className={styles.answerKeyScore}>
            <div className={styles.answerKeyWheel}>
              <span className={styles.overline}>Overall score</span>
              <ScoreGauge score={score} label={scoreLabel} />
            </div>
            <div className={styles.compareBlock}>
              <ComparisonSide comparison={report.comparison} />
            </div>
          </div>
          <div className={styles.answerKeyLabel}>
            <LearnerLabel label={report.learnerLabel} caveat={presentation.learnerLabelCaveat} />
          </div>
          <section className={styles.answerKeyNext} aria-labelledby="result-next-title">
            <NextSteps report={report} notes={notes} />
          </section>
        </div>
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
  footerNotes = [],
}: {
  cardClassName: string;
  titleId: string;
  icon: "checkCircle" | "alert";
  iconClassName: string;
  title: string;
  points: readonly AssessmentReportFeedbackPointView[];
  emptyNote: string | null;
  footerNotes?: ReadonlyArray<string | null>;
}) {
  // The model keeps every feedback point for Next steps and coverage; each
  // coaching card shows only its three highest-priority points.
  const visiblePoints = points.slice(0, FEEDBACK_POINT_LIMIT);
  return (
    <section
      className={`${styles.repCard} ${styles.feedbackCard} ${cardClassName}`}
      aria-labelledby={titleId}
      data-fit="card"
    >
      <div className={`${styles.cardHead} ${styles.feedbackHead}`}>
        <ResultIcon name={icon} className={iconClassName} />
        <h2 className={styles.cardTitle} id={titleId}>
          {title}
        </h2>
      </div>
      {visiblePoints.length > 0 ? (
        <ul className={styles.points}>
          {visiblePoints.map((point) => (
            <FeedbackItem key={point.text} point={point} />
          ))}
        </ul>
      ) : emptyNote ? (
        <p className={`${styles.note} ${styles.emptyNote}`}>{emptyNote}</p>
      ) : null}
      {footerNotes
        .filter((note): note is string => note !== null)
        .map((note) => (
          <p key={note} className={styles.note}>
            {note}
          </p>
        ))}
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

  // With no peer Attempts the whole comparison is the honest no-peers-yet block
  // (no peer number, no percentile sentence).
  if (!showAverage) {
    const fallback = comparison.fallback ?? "No peer attempts yet.";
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
      <div className={styles.compareHead}>
        <div className={styles.overline}>Peer average</div>
        <div className={styles.peerNum}>
          <span>{fmt(average)}</span> <span>/ 100</span>
        </div>
        <div className={styles.peerFrom}>
          from <span>{comparison.peerCount}</span> employees
        </div>
      </div>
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
            <FallbackSentence text={comparison.fallback ?? "No peer attempts yet."} />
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

/**
 * One feedback bullet: the one-sentence general prompting advice only (#406).
 * No Rubric Field wording, Question context, stored overview, prompting-tip
 * line or met / not-met status appears here; no em-dash in the fixed copy.
 */
function FeedbackItem({ point }: { point: AssessmentReportFeedbackPointView }) {
  return <li>{point.text}</li>;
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

/** Answer-key-only: the honest "no judging step" panel, never a fake wait (#404). */
function NotApplicablePanel() {
  return (
    <section
      className={`${styles.statePanel} ${styles.stateNote}`}
      aria-labelledby="result-answer-key-na-title"
      data-fit="panel"
    >
      <span className={styles.helper}>{ANSWER_KEY_NOT_APPLICABLE_COPY.helper}</span>
      <h2 className={styles.stateTitle} id="result-answer-key-na-title">
        {ANSWER_KEY_NOT_APPLICABLE_COPY.title}
      </h2>
      <p className={styles.stateCopy}>{ANSWER_KEY_NOT_APPLICABLE_COPY.copy}</p>
      <p className={styles.stateHelp}>{ANSWER_KEY_NOT_APPLICABLE_COPY.help}</p>
    </section>
  );
}
