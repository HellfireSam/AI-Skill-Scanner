"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { EmployeeTopbar } from "@/components/EmployeeTopbar";
import type { AuthIdentity } from "@/lib/auth/identity";
import {
  INCOMPLETE_COPY,
  LEARNER_LABEL_BANDS,
  MCQ_NOT_APPLICABLE_COPY,
  SCORING_COPY,
  type AssessmentReportComparison,
  type AssessmentReportFeedbackPoint,
  type AssessmentReportModel,
  type PendingPanelCopy,
} from "@/lib/employee-assessment-report";
import { ResultIcon, type ResultIconName } from "./icons";
import styles from "./AssessmentResult.module.css";

/**
 * The employee's **Assessment report** for one Attempt — #344 (settled
 * decisions 7–15, 21–22; the approved T-20261214-002 Dashboard visual
 * language, wired to real data).
 *
 * Every figure arrives in `AssessmentReportModel` from the pure
 * `employee-assessment-report.ts` computation (server-side, or an in-memory
 * preview input in #346). The component renders only what the model contains:
 * the client-facing name is **Assessment report**, there is no "demo" wording,
 * no per-Question detail and no Retake action (Retake lives on the Assessments
 * list). The approved viewport-fitting loop (`--rep-dh`, 0.6–1.02) is kept but
 * the shared 52px employee header is fixed chrome and never scaled.
 *
 * T-20261214-006 newest port: the shared `EmployeeTopbar` replaces the custom
 * dashboard nav; the Attempts selector sits in the content area above the
 * result grid; the action bar is Back to home + Return to Assessments only (the
 * list's tab follows the report state); per-dimension peer averages/markers and
 * the overall comparison fallback come from the model.
 *
 * States: `completed` (including the zero flag), `scoring` (no figures, refresh)
 * and `incomplete` (no completed figures, Continue assessment).
 */

const MIN_SCALE = 0.6;
const MAX_SCALE = 1.02;
const SCALE_STEP = 0.02;

/** One decimal, matching the approved figures (84.0, 78.2, …). */
function fmt(value: number): string {
  return value.toFixed(1);
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

const ATTEMPT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "5 Dec 2026" — the short date the Attempts selector prints. */
function formatAttemptDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getUTCDate()} ${ATTEMPT_MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/**
 * True when the current `--rep-dh` makes every card fit its row and the content
 * column fit the sheet. Mirrors the proposal's `dashboardFits()`.
 */
function dashboardFits(app: HTMLElement): boolean {
  const grid = app.querySelector<HTMLElement>('[data-fit="grid"]');
  if (!grid) {
    const panel = app.querySelector<HTMLElement>('[data-fit="panel"]');
    return !panel || panel.getBoundingClientRect().bottom <= window.innerHeight + 1;
  }
  for (const card of Array.from(grid.querySelectorAll<HTMLElement>('[data-fit="card"]'))) {
    if (card.scrollHeight > card.clientHeight) return false;
  }
  const wrap = app.querySelector<HTMLElement>('[data-fit="wrap"]');
  return !wrap || wrap.scrollHeight <= wrap.clientHeight + 1;
}

/** The layout runs on the server too; the loop itself only runs in the browser. */
const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function AssessmentResult({
  identity,
  report,
}: {
  identity: AuthIdentity;
  report: AssessmentReportModel;
}) {
  const appRef = useRef<HTMLDivElement>(null);

  useBrowserLayoutEffect(() => {
    const app = appRef.current;
    if (!app) return;

    // The factor lives on <html>, not on the surface: the static source-tree
    // capture clones only <body>, so the browser fit is not baked into the
    // snapshot and the stylesheet's viewport breakpoints take over there.
    const root = document.documentElement;
    const fit = () => {
      let best = MIN_SCALE;
      for (let scale = MAX_SCALE; scale >= MIN_SCALE - 1e-9; scale -= SCALE_STEP) {
        root.style.setProperty("--rep-dh", scale.toFixed(4));
        if (dashboardFits(app)) {
          best = scale;
          break;
        }
      }
      root.style.setProperty("--rep-dh", best.toFixed(4));
    };

    fit();
    window.addEventListener("resize", fit);
    const fontsReady = document.fonts?.ready;
    let cancelled = false;
    if (fontsReady) {
      void fontsReady.then(() => {
        if (!cancelled) fit();
      });
    }
    const observer = new ResizeObserver(fit);
    observer.observe(app);

    return () => {
      cancelled = true;
      window.removeEventListener("resize", fit);
      observer.disconnect();
      root.style.removeProperty("--rep-dh");
    };
  }, [
    report.state,
    report.makeup,
    report.attemptNumber,
    report.attempts.length,
    report.dimensions.length,
    report.strengths.length,
    report.gaps.length,
  ]);

  const { state, makeup, composition } = report;
  const showsResult = state === "completed";
  const showsScoring = state === "scoring" && makeup !== "mcq";
  const showsIncomplete = state === "incomplete";
  const showsNotApplicable = makeup === "mcq" && state === "scoring";

  const meta: { icon: ResultIconName; label: string }[] = [
    { icon: "list", label: `Total questions: ${composition.total}` },
    { icon: "grid", label: `Multiple choice: ${composition.multipleChoice}` },
    { icon: "lines", label: `Single prompt: ${composition.singlePrompt}` },
    { icon: "chat", label: `Conversation: ${composition.conversation}` },
  ];

  return (
    <div className={styles.app} ref={appRef}>
      <EmployeeTopbar identity={identity} active="assessments" />

      <div className={styles.dashHero}>
        <div className={styles.dashHeroImg} aria-hidden="true" />
        <div className={styles.dashHeroInner}>
          <div className={styles.heroMain}>
            <h1 className={styles.dashTitle}>Assessment report</h1>
            <p className={styles.dashSub}>{report.identityLine}</p>
            <div className={styles.dashMeta}>
              {meta.map((item) => (
                <span key={item.label} className={styles.dashMetaItem}>
                  <ResultIcon name={item.icon} className={styles.dashMetaIcon} />
                  {item.label}
                </span>
              ))}
            </div>
            <p className={styles.contextLine}>
              <ContextLine line={report.contextLine} />
            </p>
          </div>
          <div className={styles.dashActions}>
            <Link className="btn btn-secondary" href={report.actions.backToHomeHref}>
              Back to home
            </Link>
            <Link className="btn btn-primary" href={report.actions.returnToAssessmentsHref}>
              Return to Assessments
            </Link>
          </div>
        </div>
      </div>

      <main className={styles.repWrap} data-fit="wrap">
        {showsResult ? <AttemptsStrip report={report} /> : null}
        {showsResult ? <ResultGrid report={report} /> : null}

        {showsScoring ? (
          <PendingPanel
            copy={SCORING_COPY}
            total={report.questionsTotal}
            done={report.questionsScored}
            idle={false}
            actions={
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => window.location.reload()}
                >
                  Refresh report
                </button>
                <Link className="btn btn-secondary" href={report.actions.returnToAssessmentsHref}>
                  Return to Assessments
                </Link>
                <Link className="btn btn-secondary" href={report.actions.backToHomeHref}>
                  Back to home
                </Link>
              </>
            }
          />
        ) : null}

        {showsIncomplete ? (
          <PendingPanel
            copy={INCOMPLETE_COPY}
            total={report.questionsTotal}
            done={report.questionsFinished}
            idle
            actions={
              <Link className="btn btn-primary" href={report.actions.continueAssessmentHref}>
                Continue assessment
              </Link>
            }
          />
        ) : null}

        {showsNotApplicable ? <NotApplicablePanel /> : null}
      </main>
    </div>
  );
}

/**
 * The context line prints "Attempt N of M · highest score · Final Score X
 * (from Attempt N)". Only the Final Score portion takes the ink/bold treatment
 * of the approved design; the Attempt and aggregation text stays muted.
 */
function ContextLine({ line }: { line: string }) {
  const at = line.indexOf("Final Score");
  if (at === -1) return <>{line}</>;
  const head = line.slice(0, at);
  const tail = line.slice(at);
  const suffixAt = tail.indexOf(" (from Attempt");
  const score = suffixAt === -1 ? tail : tail.slice(0, suffixAt);
  const suffix = suffixAt === -1 ? "" : tail.slice(suffixAt);
  return (
    <>
      {head}
      <span className={styles.contextScore}>{score}</span>
      {suffix}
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
        const date = formatAttemptDate(attempt.completedAt);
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

function ResultGrid({ report }: { report: AssessmentReportModel }) {
  const score = report.attemptScore ?? 0;
  const gaugeRadius = 66;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const gaugeOffset = gaugeCircumference * (1 - clampPercent(score) / 100);
  const currentLabelIndex = report.learnerLabel
    ? LEARNER_LABEL_BANDS.findIndex((entry) => entry.name === report.learnerLabel?.name)
    : -1;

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
            This Attempt&apos;s result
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
              <div
                className={styles.gaugeCenter}
                role="img"
                aria-label={`This Attempt's overall score ${fmt(score)} out of 100`}
              >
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
              <div className={styles.heroMain}>
                <div className={styles.labelName}>
                  <b>{report.learnerLabel.name}</b>
                  <span className={styles.labelChip}>{report.learnerLabel.level}</span>
                </div>
              </div>
              {report.learnerLabel.pointsToNext !== null && report.learnerLabel.nextLabelText ? (
                <div className={styles.labelGoal}>
                  <b>{report.learnerLabel.pointsToNext.toFixed(1)} points</b>
                  <span>{report.learnerLabel.nextLabelText}</span>
                </div>
              ) : null}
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
          </>
        ) : (
          <div className={styles.labelNa}>
            <span className={styles.helper}>No learner label for this Assessment</span>
            <p className={styles.naCopy}>{report.notes.labelUnavailable}</p>
          </div>
        )}
      </section>

      {/* What you did well */}
      <section
        className={`${styles.repCard} ${styles.wellCard}`}
        aria-labelledby="result-well-title"
        data-fit="card"
      >
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle}>Feedback</h2>
        </div>
        <div className={styles.feedbackLabel}>
          <ResultIcon
            name="checkCircle"
            className={`${styles.feedbackIcon} ${styles.feedbackIconWell}`}
          />
          <span id="result-well-title">What you did well</span>
        </div>
        {report.strengths.length > 0 ? (
          <ul className={styles.points}>
            {report.strengths.map((point) => (
              <FeedbackItem key={point.behaviour} point={point} />
            ))}
          </ul>
        ) : (
          <p className={styles.note}>
            {report.notes.strengthsEmpty ?? report.notes.feedbackEmpty}
          </p>
        )}
      </section>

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
            <p className={styles.weighting}>Result weighting: {report.weightingLine}</p>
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
            <p className={styles.naCopy}>{report.notes.breakdownUnavailable}</p>
          </div>
        )}
        {report.notes.zero ? <p className={styles.note}>{report.notes.zero}</p> : null}
        {report.notes.conversation ? (
          <p className={styles.note}>{report.notes.conversation}</p>
        ) : null}
      </section>

      {/* What to work on */}
      <section
        className={`${styles.repCard} ${styles.workCard}`}
        aria-labelledby="result-work-title"
        data-fit="card"
      >
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle}>Feedback</h2>
        </div>
        <div className={styles.feedbackLabel}>
          <ResultIcon name="alert" className={`${styles.feedbackIcon} ${styles.feedbackIconWork}`} />
          <span id="result-work-title">What to work on</span>
        </div>
        {report.gaps.length > 0 ? (
          <ul className={styles.points}>
            {report.gaps.map((point) => (
              <FeedbackItem key={point.behaviour} point={point} />
            ))}
          </ul>
        ) : (
          <p className={styles.note}>{report.notes.gapsEmpty ?? report.notes.feedbackEmpty}</p>
        )}
        {report.notes.feedback ? <p className={styles.note}>{report.notes.feedback}</p> : null}
      </section>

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
          <p className={styles.note}>{report.notes.coursesEmpty}</p>
        )}
      </section>
    </div>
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
  idle,
  actions,
}: {
  copy: PendingPanelCopy;
  total: number;
  done: number;
  idle: boolean;
  actions: ReactNode;
}) {
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  const ringRadius = 52;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - percent / 100);

  return (
    <section
      className={`${styles.statePanel} ${styles.statePending} ${idle ? styles.stateIdle : ""}`}
      aria-labelledby={`result-pending-${copy.ringSuffix}`}
      data-fit="panel"
    >
      <div className={styles.pendingBody}>
        <span className={`${styles.pendingPill} ${idle ? styles.pendingPillIdle : ""}`}>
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
