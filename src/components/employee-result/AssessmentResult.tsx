"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { AccountMenu } from "@/components/AccountMenu";
import { PwCLogo } from "@/components/icons";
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
 * list). The approved viewport-fitting loop (`--rep-dh`, 0.6–1.02) is kept.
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
  }, [report.state, report.makeup, report.dimensions.length, report.strengths.length, report.gaps.length]);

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
      <header className={styles.dashNav}>
        <div className={styles.dashNavInner}>
          <Link className={styles.dashBrand} href="/employee">
            <PwCLogo className={styles.brandLogo} />
            <span className={styles.dashBrandWord}>AI Skill Scanner</span>
          </Link>
          <nav className={styles.dashLinks} aria-label="Primary">
            <Link className={styles.dashLink} href="/employee">
              Dashboard
            </Link>
            <Link
              className={`${styles.dashLink} ${styles.dashLinkActive}`}
              href="/employee/assessments"
              aria-current="page"
            >
              Assessments
            </Link>
            <Link className={styles.dashLink} href="/employee/course-library">
              Course Library
            </Link>
          </nav>
          <div className={styles.dashUtils}>
            <AccountMenu identity={identity} />
          </div>
        </div>
      </header>

      <div className={styles.dashHero}>
        <div className={styles.dashHeroImg} aria-hidden="true" />
        <div className={styles.dashHeroInner}>
          <div className={styles.heroMain}>
            <h1 className={styles.dashTitle}>Assessment report</h1>
            <p className={styles.dashSub}>{report.identityLine}</p>
            <p className={styles.contextLine}>{report.contextLine}</p>
            <div className={styles.dashMeta}>
              {meta.map((item) => (
                <span key={item.label} className={styles.dashMetaItem}>
                  <ResultIcon name={item.icon} className={styles.dashMetaIcon} />
                  {item.label}
                </span>
              ))}
            </div>
          </div>
          <div className={styles.dashActions}>
            <Link className="btn btn-secondary" href={report.actions.backToHomeHref}>
              Back to home
            </Link>
            <Link className="btn btn-secondary" href={report.actions.viewAttemptsHref}>
              View Attempts
            </Link>
            <Link className="btn btn-primary" href={report.actions.returnToAssessmentsHref}>
              Return to Assessments
            </Link>
          </div>
        </div>
      </div>

      <main className={styles.repWrap} data-fit="wrap">
        {showsResult ? <ResultGrid report={report} /> : null}

        {showsScoring ? (
          <PendingPanel
            copy={SCORING_COPY}
            total={report.questionsTotal}
            done={report.questionsScored}
            idle={false}
            actions={
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => window.location.reload()}
              >
                Refresh report
              </button>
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
            <p className={styles.note}>{report.notes.labelUnavailable}</p>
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
                  </span>
                  <span className={styles.browWeight}>Weight: {dimension.weight}%</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className={styles.breakdownNa}>
            <span className={styles.helper}>Multiple choice-only Assessment</span>
            <p className={styles.note}>{report.notes.breakdownUnavailable}</p>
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
  const showPercentile = comparison.percentileAvailable && comparison.percentileSentence !== null;
  return (
    <>
      <div className={styles.overline}>Peer average</div>
      {showAverage ? (
        <>
          <div className={styles.peerNum}>
            <span>{fmt(average)}</span> <span>/ 100</span>
          </div>
          <div className={styles.peerFrom}>
            from <span>{comparison.peerCount}</span> employees
          </div>
        </>
      ) : null}
      <hr className={styles.overallDivider} />
      <div className={styles.percentile}>
        <ResultIcon name="info" className={styles.percentileIcon} />
        {showPercentile ? (
          <p>
            You scored higher than <b>{comparison.percentile}%</b> of employees who completed this
            Assessment.
          </p>
        ) : (
          <p>{comparison.fallback ?? "Not enough completions yet."}</p>
        )}
      </div>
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
