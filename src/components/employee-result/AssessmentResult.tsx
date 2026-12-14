"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef } from "react";
import { AccountMenu } from "@/components/AccountMenu";
import { PwCLogo } from "@/components/icons";
import type { AuthIdentity } from "@/lib/auth/identity";
import type { EmployeeAssessmentResultModel } from "@/lib/employee-assessment-result";
import {
  DEMO_LABEL,
  INCOMPLETE_COPY,
  LABELS,
  MCQ_NOT_APPLICABLE_COPY,
  SCORING_COPY,
  labelIndex,
  type PendingPanelCopy,
  type ResultFigures,
} from "./demo-data";
import { ResultIcon, type ResultIconName } from "./icons";
import styles from "./AssessmentResult.module.css";

/**
 * The employee's per-Assessment result — ticket T-20261214-002 (confirmed).
 *
 * The issuer chose the `dashboard` design and approved shipping it as an
 * approved demo-data result surface, so this component is a 1:1 port of the
 * proposal's reference chrome (nav + hero + six-card grid) with the Assessment's
 * real name/composition and the employee's real identity; the result figures are
 * the approved demo data selected by the server read model.
 *
 * The proposal's viewport fitting is part of the design, not decoration: the
 * page is a fixed-height sheet and `--rep-dh` is the factor every length is
 * multiplied by. The measuring loop below picks the largest factor between 0.6
 * and 1.02 at which no card clips and the content does not scroll — the same
 * loop, range and step as the proposal. It is not a page-wide `transform: scale`,
 * so type is never raster-scaled, and nothing shrinks unless the viewport
 * genuinely cannot fit the 1440 design.
 *
 * The design's other finish states (scoring in progress, not finished, one
 * Question counted as 0) are rendered from the model's `state`; the route ships
 * `completed`.
 */

const MIN_SCALE = 0.6;
const MAX_SCALE = 1.02;
const SCALE_STEP = 0.02;

/** One decimal, matching the proposal's printed figures (84.0, 78.2, …). */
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
  model,
}: {
  identity: AuthIdentity;
  model: EmployeeAssessmentResultModel;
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
      // Start at the design's largest factor, then step down to the first fit.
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
    // Fonts change text metrics; re-fit once they settle (the proposal does the
    // same through `document.fonts.ready`).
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
    // Re-fit when the rendered state or make-up changes.
  }, [model.state, model.makeup]);

  const { state, makeup, composition, figures } = model;

  // The result grid renders for a scored result; MCQ-only has no zero state
  // because an answer-key Question cannot be unscorable (the design says so
  // instead of fabricating one).
  const showsResult = (state === "completed" || state === "zero") && figures !== null;
  const showsScoring = state === "scoring" && makeup !== "mcq";
  const showsIncomplete = state === "incomplete";
  const showsNotApplicable = makeup === "mcq" && (state === "scoring" || state === "zero");

  const completedPart =
    state === "incomplete"
      ? "In progress"
      : state === "scoring"
        ? `${model.completedLabel} · result pending`
        : model.completedLabel;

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
            <span className={`${styles.dashLink} ${styles.dashLinkActive}`} aria-current="page">
              Assessments
            </span>
            {/* No employee Learning library or Insights route ships yet: the
                design's labels stay as plain text rather than fake links. */}
            <span className={styles.dashLink} aria-disabled="true">
              Learning library
            </span>
            <span className={styles.dashLink} aria-disabled="true">
              Insights
            </span>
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
            <h1 className={styles.dashTitle}>Assessment results</h1>
            <p className={styles.dashSub}>
              {model.assessmentName} · {completedPart} · {DEMO_LABEL}
            </p>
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
            <Link className="btn btn-secondary" href="/employee">
              Back to home
            </Link>
            {/* No employee Assessments list route ships yet: the design's
                second action is kept as labelled text, not a fake link. */}
            <span
              className="btn btn-primary"
              title="Return to Assessments is not available yet: the employee Assessments list has not shipped"
            >
              Return to Assessments
            </span>
          </div>
        </div>
      </div>

      <main className={styles.repWrap} data-fit="wrap">
        {showsResult && figures !== null ? (
          <ResultGrid figures={figures} />
        ) : null}

        {showsScoring ? (
          <PendingPanel
            copy={SCORING_COPY}
            total={composition.total}
            done={Math.max(0, composition.total - 1)}
            idle={false}
          />
        ) : null}

        {showsIncomplete ? (
          <PendingPanel
            copy={INCOMPLETE_COPY}
            total={composition.total}
            done={makeup === "mcq" ? 0 : Math.max(0, composition.total - 1)}
            idle
          />
        ) : null}

        {showsNotApplicable ? <NotApplicablePanel /> : null}
      </main>
    </div>
  );
}

/* ------------------------------------------------------------ result grid */

function ResultGrid({ figures }: { figures: ResultFigures }) {
  const gaugeRadius = 66;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const gaugeOffset = gaugeCircumference * (1 - clampPercent(figures.overall) / 100);
  const currentLabelIndex = labelIndex(figures.label.name);
  const weighting = figures.dimensions
    .map((dimension) => `${dimension.label} ${dimension.weight}%`)
    .join(" · ");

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
            Overall result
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
                aria-label={`Overall score ${fmt(figures.overall)} out of 100`}
              >
                <span className={styles.gaugeNum}>{fmt(figures.overall)}</span>
                <span className={styles.gaugeOut}>/ 100</span>
              </div>
            </div>
            <div className={styles.gaugeLabel}>Overall score</div>
          </div>

          <div className={styles.overallSide}>
            <div className={styles.overline}>Peer average</div>
            <div className={styles.peerNum}>
              <span>{fmt(figures.peerAverage)}</span> <span>/ 100</span>
            </div>
            <div className={styles.peerFrom}>
              from <span>{figures.peerCount}</span> employees
            </div>
            <hr className={styles.overallDivider} />
            <div className={styles.percentile}>
              <ResultIcon name="info" className={styles.percentileIcon} />
              <p>
                You scored higher than <b>{figures.percentile}%</b> of employees who completed this
                Assessment.
              </p>
            </div>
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
        <div className={styles.labelMain}>
          <div className={styles.heroMain}>
            <div className={styles.labelName}>
              <b>{figures.label.name}</b>
              <span className={styles.labelChip}>{figures.label.level}</span>
            </div>
          </div>
          <div className={styles.labelGoal}>
            <b>{figures.label.points}</b>
            <span>{figures.label.next}</span>
          </div>
        </div>

        <div className={styles.scale} aria-label="Learner label scale">
          <div className={styles.scaleLine} aria-hidden="true" />
          <div className={styles.scaleGrid}>
            {LABELS.map((entry, index) => {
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
        <ul className={styles.points}>
          {figures.well.map((point) => (
            <li key={point.lead}>
              <b>{point.lead}</b> — {point.detail}
            </li>
          ))}
        </ul>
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
        <p className={styles.weighting}>Overall result weighting: {weighting}</p>
        <div className={styles.brows}>
          {figures.dimensions.map((dimension) => (
            <div key={dimension.label} className={styles.brow}>
              <span className={styles.browLabel}>{dimension.label}</span>
              <span className={styles.browScore}>
                <b>{fmt(dimension.score)}</b> / 100
              </span>
              <span className={styles.bar} aria-hidden="true">
                <span
                  className={styles.barFill}
                  style={{ width: `${clampPercent(dimension.score)}%` }}
                />
                <span
                  className={styles.barPeer}
                  style={{ left: `${clampPercent(dimension.peer)}%` }}
                />
              </span>
              <span className={styles.browPeer}>
                Peer: <b>{fmt(dimension.peer)}</b>
              </span>
              <span className={styles.browWeight}>Weight: {dimension.weight}%</span>
            </div>
          ))}
        </div>
        <div className={styles.legend}>
          <span>
            <span className={`${styles.key} ${styles.keyYou}`} aria-hidden="true" />
            Your score
          </span>
          <span>
            <span className={`${styles.key} ${styles.keyPeer}`} aria-hidden="true" />
            Peer average
          </span>
        </div>
        <p className={styles.note}>
          {figures.note.strong ? (
            <>
              <b>{figures.note.strong}</b> {figures.note.text}
            </>
          ) : (
            figures.note.text
          )}
        </p>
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
        <ul className={styles.points}>
          {figures.work.map((point) => (
            <li key={point.lead}>
              <b>{point.lead}</b> — {point.detail}
            </li>
          ))}
        </ul>
        {figures.feedbackNote !== "" ? (
          <p className={styles.note}>{figures.feedbackNote}</p>
        ) : null}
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
        <ul className={styles.courseList}>
          {figures.courses.map((course) => (
            <li key={course}>
              {/* Placeholder target until the course catalogue ships. */}
              <a
                className={styles.courseLink}
                href="#"
                onClick={(event) => event.preventDefault()}
              >
                <span>{course}</span>
                <ResultIcon name="chevronRight" className={styles.courseLinkIcon} />
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/* ------------------------------------------------------ pending panels */

function PendingPanel({
  copy,
  total,
  done,
  idle,
}: {
  copy: PendingPanelCopy;
  total: number;
  done: number;
  idle: boolean;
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
