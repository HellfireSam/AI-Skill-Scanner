import Link from "next/link";
import { EmployeeTopbar } from "@/components/EmployeeTopbar";
import type { AuthIdentity } from "@/lib/auth/identity";
import type { EmployeeHomeModel } from "@/lib/employee-home";
import { FluencyCard } from "./FluencyCard";
import { LearningProgressCard } from "./LearningProgressCard";
import { OutstandingWorkCard } from "./OutstandingWorkCard";
import { ScoreBreakdownCard } from "./ScoreBreakdownCard";
import { TakeawaysCard } from "./TakeawaysCard";
import { homeNextWorkAction, homeStatus } from "./presentation";
import { Icon, IconSprite } from "./icons";
import styles from "./Dashboard.module.css";

/**
 * The Employee home (T-20261211-001 approved dashboard, revised T-006 walkthrough
 * home, T-20261214-005 variant A max-width cap): the shared fixed 52px employee
 * nav, the faceted orange hero behind the page head, the live Assessment status
 * strip and head actions, and the three-row grid whose last row spans the full
 * width.
 *
 * The real identity, the delivered Assessments, the live status strip and the
 * next-work action arrive from `buildEmployeeHome`; the four analytics cards keep
 * the approved static figures in `static-figures.ts` (unlabelled). Above 1440
 * the page content caps at the 1450px design frame and centres; type and card
 * sizes stay at the 1440 design size (no proportional scaling), and the shared
 * EmployeeTopbar stays fixed/full-width across every employee surface.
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
  const nextWork = homeNextWorkAction(model.nextWork, model.completed);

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

          <div className={styles.headActions}>
            <div className={styles.headCourse}>
              <Link
                href={model.courseLibraryHref}
                className={`${styles.btn} ${styles.btnDark}`}
              >
                <Icon name="book" className={styles.btnIcon} />
                Course Library
              </Link>
              <Link
                href={model.courseLibraryHref}
                className={`${styles.btn} ${styles.btnOutline}`}
              >
                Continue learning
                <Icon name="chevronRight" className={styles.btnChev} />
              </Link>
            </div>
            <Link href={nextWork.href} className={`${styles.btn} ${styles.btnAmber}`}>
              {nextWork.label}
              <Icon name="chevronRight" className={styles.btnChev} />
            </Link>
          </div>
        </div>

        <div className={styles.grid}>
          <FluencyCard
            organizationName={model.organizationName}
            departmentName={model.departmentName}
            functionName={model.functionName}
          />
          <LearningProgressCard />
          <ScoreBreakdownCard />
          <OutstandingWorkCard
            outstanding={model.outstanding}
            completed={model.completed}
            nextWork={model.nextWork}
          />
          <TakeawaysCard />
        </div>
      </main>
    </div>
  );
}
