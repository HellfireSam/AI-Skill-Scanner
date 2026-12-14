import Link from "next/link";
import { AppTopbar } from "@/components/AppTopbar";
import type { AuthIdentity } from "@/lib/auth/identity";
import type { EmployeeHomeModel } from "@/lib/employee-home";
import { FluencyCard } from "./FluencyCard";
import { LearningProgressCard } from "./LearningProgressCard";
import { OutstandingWorkCard } from "./OutstandingWorkCard";
import { ScoreBreakdownCard } from "./ScoreBreakdownCard";
import { TakeawaysCard } from "./TakeawaysCard";
import {
  EMPLOYEE_HOME_NAV,
  homeNextWorkAction,
  homeStatus,
} from "./presentation";
import { PROPOSAL } from "./static-figures";
import { Icon, IconSprite } from "./icons";
import styles from "./Dashboard.module.css";

/**
 * The Employee home (ticket T-20261211-001, confirmed; #345 live Outstanding
 * work): the agreed single-screen AI-fluency dashboard — the shipped brand
 * header row over the faceted orange hero, the page head with the live
 * Assessment status strip and the head actions, and a three-row grid whose last
 * row spans the full width.
 *
 * The real identity, the delivered Assessments, the live status strip and the
 * next-work action arrive from `buildEmployeeHome`; the four analytics cards keep
 * the approved static figures in `static-figures.ts` (unlabelled). The shipped
 * AppTopbar is kept (turned transparent over the hero) and its account menu is
 * the working chrome.
 */
export function EmployeeHome({
  identity,
  model,
}: {
  identity: AuthIdentity;
  model: EmployeeHomeModel;
}) {
  const place = [model.departmentName, model.functionName].filter(Boolean).join(", ");
  const subtitle = [model.organizationName, place, PROPOSAL.cycleLine]
    .filter(Boolean)
    .join(" · ");
  const status = homeStatus({ outstanding: model.outstanding, completed: model.completed });
  const nextWork = homeNextWorkAction(model.nextWork);

  return (
    <div className={styles.app}>
      <IconSprite />

      <div className={styles.hero} aria-hidden="true">
        <div className={styles.heroImage} />
      </div>

      <AppTopbar identity={identity} homeHref="/employee" nav={<EmployeeHomeNav />} />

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
              <span>{status.text}</span>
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

/**
 * The settled employee primary navigation: Dashboard, Assessments and Course
 * Library. Insights is removed in v1 (decision 18), and every destination is a
 * live route — no dead or disabled labels.
 */
function EmployeeHomeNav() {
  return (
    <nav className="nav" aria-label="Primary">
      {EMPLOYEE_HOME_NAV.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={link.href === "/employee" ? "page" : undefined}
          className="nav-link"
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
