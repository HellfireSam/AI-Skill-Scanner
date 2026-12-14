import Link from "next/link";
import { AppTopbar } from "@/components/AppTopbar";
import { EmptyState, PageHeader, SectionHeading } from "@/components/ui";
import type { AuthIdentity } from "@/lib/auth/identity";
import {
  buildEmployeeAssessmentListViews,
} from "@/lib/employee-assessments-list";
import type { EmployeeAssessmentRow } from "@/lib/types";
import { AssessmentRowCard } from "./AssessmentRowCard";
import styles from "./AssessmentsList.module.css";

/**
 * The employee **Assessments list** at `/employee/assessments` (#342,
 * T-20261214-006; settled decisions 9–10, 12, 16).
 *
 * Every delivered Assessment comes from `buildEmployeeAssessmentsList`; this
 * server component only maps the read model to labels and passes each row's
 * view to the client row card that owns the Attempts expansion. There is no
 * client-side Final Score or attempt-state recomputation and no per-Question
 * score on this list. The layout is provisional per the settled decisions (the
 * refined T-006 design follows the confirmed design variant).
 */
export function AssessmentsList({
  identity,
  rows,
  expandedIds,
}: {
  identity: AuthIdentity;
  rows: EmployeeAssessmentRow[];
  expandedIds: number[];
}) {
  const views = buildEmployeeAssessmentListViews(rows);
  const subtitle = [identity.name, identity.organizationName, identity.functionName]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="shell">
      <AppTopbar identity={identity} homeHref="/employee" nav={<AssessmentsNav />} />

      <main className="wrap">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link href="/employee">Employee home</Link>
          <span aria-hidden="true">/</span>
          <span>Assessments</span>
        </nav>

        <PageHeader
          kicker="Employee"
          title="Assessments"
          subtitle={`${subtitle ? `${subtitle} · ` : ""}Every Assessment delivered to you, with its Questions, progress, Attempts used and the action you can take now.`}
          actions={
            <Link href="/employee" className="btn btn-secondary">
              Back to home
            </Link>
          }
        />

        {views.length === 0 ? (
          <section className={styles.section} aria-label="Your Assessments">
            <EmptyState
              title="No Assessments assigned"
              body="Nothing has been delivered to you yet. When an Assessment is delivered to your Function or to you by name, it appears here with its Questions, state and the action you can take."
            />
            <div className={styles.emptyActions}>
              <Link href="/employee" className="btn btn-primary">
                Employee home
              </Link>
              <Link href="/employee/course-library" className="btn btn-secondary">
                Course Library
              </Link>
            </div>
          </section>
        ) : (
          <section className={styles.section} aria-label="Your Assessments">
            <SectionHeading
              title="Your Assessments"
              subtitle="Start an outstanding Assessment, resume one in progress, or open a finished Assessment's Assessment report. Finished rows expand into their Attempts."
              aside={
                <span className="helper">
                  {views.length} Assessment{views.length === 1 ? "" : "s"}
                </span>
              }
            />
            <div className={styles.list}>
              {views.map((view) => (
                <AssessmentRowCard
                  key={view.assessmentId}
                  view={view}
                  defaultExpanded={expandedIds.includes(view.assessmentId)}
                />
              ))}
            </div>
          </section>
        )}
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>Employee view</span>
          <span>Assessments</span>
        </div>
      </footer>
    </div>
  );
}

/**
 * Employee primary navigation aligned to the settled model: Dashboard,
 * Assessments and Course Library, with Insights removed in v1. Assessments is
 * the current surface here; the shared employee nav may consolidate this in the
 * Employee home ticket.
 */
function AssessmentsNav() {
  return (
    <nav className="nav" aria-label="Primary">
      <Link href="/employee" className="nav-link">
        Dashboard
      </Link>
      <Link href="/employee/assessments" aria-current="page" className="nav-link">
        Assessments
      </Link>
      <Link href="/employee/course-library" className="nav-link">
        Course Library
      </Link>
    </nav>
  );
}
