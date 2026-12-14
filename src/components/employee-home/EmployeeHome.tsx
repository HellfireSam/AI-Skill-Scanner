import Link from "next/link";
import { AppTopbar } from "@/components/AppTopbar";
import type { AuthIdentity } from "@/lib/auth/identity";
import type { EmployeeHomeModel } from "@/lib/employee-home";
import { FluencyCard } from "./FluencyCard";
import { LearningProgressCard } from "./LearningProgressCard";
import { OutstandingWorkCard } from "./OutstandingWorkCard";
import { ScoreBreakdownCard } from "./ScoreBreakdownCard";
import { TakeawaysCard } from "./TakeawaysCard";
import { PROPOSAL } from "./demo-data";
import { Icon, IconSprite } from "./icons";
import styles from "./Dashboard.module.css";

/**
 * The Employee home (ticket T-20261211-001, confirmed): the agreed single-screen
 * AI-fluency dashboard — the shipped brand header row over the faceted orange
 * hero, the page head with the next-deadline strip and the two head actions, and
 * a three-row grid whose last row spans the full width.
 *
 * The real identity and the one real action target arrive from
 * `buildEmployeeHome`; every dashboard figure is the agreed static demo data in
 * `demo-data.ts`. The shipped AppTopbar is kept (turned transparent over the
 * hero) and its account menu is the working chrome.
 */
export function EmployeeHome({
  identity,
  model,
}: {
  identity: AuthIdentity;
  model: EmployeeHomeModel;
}) {
  const place = [model.departmentName, model.functionName].filter(Boolean).join(", ");
  const subtitle = [model.organizationName, place, PROPOSAL.cycleLine, PROPOSAL.demoLabel]
    .filter(Boolean)
    .join(" · ");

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
            <div className={styles.deadline}>
              <Icon name="calendar" className={styles.deadlineIcon} />
              <span>
                Next deadline: <b>{PROPOSAL.nextDeadline.date}</b> ({PROPOSAL.nextDeadline.days})
              </span>
            </div>
          </div>

          <div className={styles.headActions}>
            {/* No course/library route ships yet: the proposal's control is kept
                as static, labelled text rather than a fake link. */}
            <span className={`${styles.btn} ${styles.btnDark} ${styles.btnStatic}`}>
              <Icon name="book" className={styles.btnIcon} />
              Course Library
              <Icon name="chevronRight" className={styles.btnChev} />
            </span>
            {model.nextWorkHref !== null ? (
              <Link href={model.nextWorkHref} className={`${styles.btn} ${styles.btnAmber}`}>
                Continue learning
                <Icon name="chevronRight" className={styles.btnChev} />
              </Link>
            ) : (
              <span className={`${styles.btn} ${styles.btnAmber} ${styles.btnStatic}`}>
                Continue learning
                <Icon name="chevronRight" className={styles.btnChev} />
              </span>
            )}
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
          <OutstandingWorkCard nextWorkHref={model.nextWorkHref} />
          <TakeawaysCard />
        </div>
      </main>
    </div>
  );
}

/**
 * The proposal's primary navigation. Dashboard is the shipped home route and is
 * current; Assessments, Course Library and Insights have no shipped route yet,
 * so they stay as plain labelled text (not fake links) until those surfaces
 * exist.
 */
function EmployeeHomeNav() {
  return (
    <nav className="nav" aria-label="Primary">
      <Link href="/employee" aria-current="page" className="nav-link">
        Dashboard
      </Link>
      <span className={styles.navItem} aria-disabled="true">
        Assessments
      </span>
      <span className={styles.navItem} aria-disabled="true">
        Course Library
      </span>
      <span className={styles.navItem} aria-disabled="true">
        Insights
      </span>
    </nav>
  );
}
