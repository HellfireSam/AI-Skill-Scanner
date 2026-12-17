"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef } from "react";
import { EmployeeTopbar } from "@/components/EmployeeTopbar";
import { ReportBody } from "@/components/assessment-report/ReportBody";
import { ResultIcon, type ResultIconName } from "@/components/assessment-report/icons";
import { attemptReportPresentation } from "@/components/assessment-report/presentation";
import type { AuthIdentity } from "@/lib/auth/identity";
import type { AssessmentReportViewModel } from "@/lib/employee-assessment-report";
import styles from "./AssessmentResult.module.css";

/**
 * The employee's **Assessment report** page frame for one Attempt (#344; page
 * frame extracted in #358).
 *
 * Every figure arrives in `AssessmentReportViewModel` from the pure
 * `employee-assessment-report.ts` computation, projected by the server page so
 * internal diagnostics and classifications never enter the employee payload.
 * The shared **Report body** renders the report cards,
 * Attempts selector and state panels; this frame supplies the employee chrome,
 * the hero (title, identity line, Question composition, Final Score context) and
 * the actions, then fits the report to the viewport through the approved
 * `--rep-dh` loop (0.6–1.02). The shared 52px employee header is fixed chrome
 * and never scaled.
 *
 * T-20261214-006 newest port: the shared `EmployeeTopbar` replaces the custom
 * dashboard nav; the action bar is Back to home + Return to Assessments only
 * (the list's tab follows the report state); the Attempts selector sits above
 * the result grid inside the Report body.
 *
 * States: `completed` (including the zero flag), `scoring` (no figures, refresh)
 * and `incomplete` (no completed figures, Continue assessment).
 */

const MIN_SCALE = 0.6;
const MAX_SCALE = 1.02;
const SCALE_STEP = 0.02;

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
  if (grid.scrollHeight > grid.clientHeight + 1) return false;
  for (const card of Array.from(grid.querySelectorAll<HTMLElement>('[data-fit="card"]'))) {
    if (card.scrollHeight > card.clientHeight + 1) return false;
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
  report: AssessmentReportViewModel;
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
    report.courses.length,
    report.notes.zero,
    report.notes.feedback,
    report.notes.feedbackCoverage,
    report.learnerLabel?.name ?? null,
  ]);

  const { composition } = report;
  const meta: { icon: ResultIconName; label: string }[] = [
    { icon: "list", label: `Total questions: ${composition.total}` },
    { icon: "grid", label: `Multiple choice: ${composition.multipleChoice}` },
    { icon: "list", label: `Ordering: ${composition.ordering}` },
    { icon: "lines", label: `Single prompt: ${composition.singlePrompt}` },
    { icon: "chat", label: `Conversation: ${composition.conversation}` },
  ];

  const presentation = attemptReportPresentation({
    scoringActions: (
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
    ),
    incompleteActions: (
      <Link className="btn btn-primary" href={report.actions.continueAssessmentHref}>
        Continue assessment
      </Link>
    ),
  });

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
        <ReportBody report={report} presentation={presentation} />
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
