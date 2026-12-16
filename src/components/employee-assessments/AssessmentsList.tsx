import Link from "next/link";
import { EmployeeTopbar } from "@/components/EmployeeTopbar";
import type { AuthIdentity } from "@/lib/auth/identity";
import type {
  EmployeeAssessmentListView,
  EmployeeAssessmentTab,
} from "@/lib/employee-assessments-list";
import { AssessmentsTabs } from "./AssessmentsTabs";
import styles from "./AssessmentsList.module.css";

/**
 * The employee **Assessments list** at `/employee/assessments` (#342,
 * T-20261214-006; newest issuer design — white surface, flat table, three tabs).
 *
 * Every delivered Assessment comes from `buildEmployeeAssessmentsList`; this
 * server component renders the shared employee chrome and the white hero band
 * with the issuer-supplied faceted art. The client `AssessmentsTabs` owns the
 * three tabs, URL sync, keyboard semantics and the per-tab table/empty state.
 * There is no inline Attempts expansion on this list (the report owns the
 * Attempts selector), no per-Question score and no question count.
 */
export function AssessmentsList({
  identity,
  views,
  initialTab,
}: {
  identity: AuthIdentity;
  views: EmployeeAssessmentListView[];
  initialTab: EmployeeAssessmentTab;
}) {
  return (
    <div className={styles.shell}>
      <EmployeeTopbar identity={identity} active="assessments" />

      <section className={styles.hero} aria-labelledby="assessments-title">
        <div className={styles.heroImage} aria-hidden="true" />
        <div className={styles.heroInner}>
          <h1 id="assessments-title" className={styles.title}>
            Assessments
          </h1>
          <div className={styles.heroActions}>
            <Link href="/employee" className={`btn btn-secondary ${styles.heroAction}`}>
              Back to home
            </Link>
          </div>
        </div>
      </section>

      <hr className={styles.ruleOrange} aria-hidden="true" />

      <main className={styles.main}>
        <AssessmentsTabs views={views} initialTab={initialTab} />
      </main>
    </div>
  );
}
