import { EmployeeTopbar } from "@/components/EmployeeTopbar";
import type { AuthIdentity } from "@/lib/auth/identity";
import type { EmployeeHomeModel } from "@/lib/employee-home";
import { FluencyCard } from "./FluencyCard";
import { LearningProgressCard } from "./LearningProgressCard";
import { OutstandingWorkCard } from "./OutstandingWorkCard";
import { ScoreBreakdownCard } from "./ScoreBreakdownCard";
import { TakeawaysCard } from "./TakeawaysCard";
import { allAssessmentsHref, homeStatus } from "./presentation";
import { IconSprite } from "./icons";
import styles from "./Dashboard.module.css";

/**
 * The Employee home (T-20261211-001 approved dashboard, revised T-006 walkthrough
 * home and T-20261217-001 dashboard revision, full-width at all viewports): the
 * shared fixed 56px employee nav, the faceted orange hero behind the page head,
 * the live Assessment status strip, and the three-row grid — AI Fluency Score,
 * Learning progress, Key takeaways (with Next Steps) and Upcoming Assessments in
 * the top two rows, Your Performance in the bottom-left column. The page head
 * carries no action buttons: Course Library lives in the shared navigation and
 * the next actions live on the Upcoming Assessments rows.
 *
 * The real identity, the delivered Assessments and the live status arrive from
 * `buildEmployeeHome`; the analytics cards derive their real figures through
 * `src/lib/employee-dashboard.ts`. The home shows only upcoming Assessments;
 * completed reports live on the Assessments list. Wide screens stay full-bleed
 * with the 1440 design type/card sizes (no 1450px frame and no proportional
 * scaling), and the shared admin header stays fixed/full-width across every
 * employee surface.
 */
export function EmployeeHome({
  identity,
  model,
}: {
  identity: AuthIdentity;
  model: EmployeeHomeModel;
}) {
  const place = [model.departmentName, model.functionName].filter(Boolean).join(", ");
  const subtitle = [model.organizationName, place].filter(Boolean).join(" · ");
  const status = homeStatus({ outstanding: model.outstanding, completed: model.completed });

  return (
    <div className={styles.app} id="employee-home-root">
      <IconSprite />

      <div className={styles.hero} aria-hidden="true">
        <div className={styles.heroImage} />
      </div>

      <EmployeeTopbar identity={identity} active="dashboard" />

      <main className={styles.main}>
        <div className={styles.pagehead}>
          <div className={styles.pageheadMain}>
            <h1 className={styles.title}>Welcome back, {model.greetingName}</h1>
            <p className={styles.sub}>{subtitle}</p>
            <div className={styles.deadline} data-home-status={status.kind}>
              <span
                className={`${styles.deadlineDot} ${
                  status.kind === "completed"
                    ? styles.deadlineDotDone
                    : status.kind === "empty"
                      ? styles.deadlineDotIdle
                      : styles.deadlineDotLive
                }`}
                aria-hidden="true"
              />
              <span>
                {status.emphasis === null ? (
                  status.text
                ) : (
                  <>
                    {status.emphasis.lead} <b>{status.emphasis.strong}</b>
                  </>
                )}
              </span>
            </div>
          </div>
        </div>

        <div className={styles.grid}>
          <FluencyCard fluency={model.dashboard.fluency} />
          <LearningProgressCard learning={model.dashboard.learning} upcomingCount={model.outstanding.length} />
          <TakeawaysCard takeaways={model.dashboard.takeaways} nextSteps={model.dashboard.nextSteps} />
          <OutstandingWorkCard
            outstanding={model.outstanding}
            nextWork={model.nextWork}
            allHref={allAssessmentsHref(status.kind)}
          />
          <ScoreBreakdownCard breakdown={model.dashboard.breakdown} />
        </div>
      </main>
    </div>
  );
}
