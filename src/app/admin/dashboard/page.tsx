import { requireAdminIdentity } from "@/lib/auth/server";
import { AreaProgressCard, CapabilityOverviewCard, HeatMapCard } from "@/components/admin-dashboard/DashboardCards";
import { EmployeesCard } from "@/components/admin-dashboard/EmployeesCard";
import { FUNCTION_FILTERS, ORGANISATION, TEAM_FILTERS } from "@/components/admin-dashboard/demo-data";
import styles from "@/components/admin-dashboard/Dashboard.module.css";

export const dynamic = "force-dynamic";

export const metadata = { title: "Organisation overview" };

/**
 * Admin Dashboard — the Organization's AI-literacy overview for L&D
 * (T-20261211-002, confirmed).
 *
 * One full-width, single-screen 2x2 grid: two ring-stat tiles over the
 * individual-score plot, three 270° target gauges, the Function × team heat map,
 * and the Employees list whose rows open the assigned-work window. The proposal
 * is shipped as agreed, including its static demo data: the numbers in
 * `components/admin-dashboard/demo-data.ts` are the ticket's 66-employee mock and
 * are not read from the database. The analytics queries, the level/capability
 * model, the assignment programme and the courses are a later spec (see the
 * ticket's "What the mock does not decide").
 *
 * T-20261214-005 adds the page-scoped wide-screen sizing layer (variant A,
 * max-width cap above 1440): content frames at 1450px and centres, type and
 * cards keep their design size; the shared 56px header stays full-width/fixed.
 *
 * The admin guard ran at the layout boundary; re-asserting it here keeps the
 * page safe on its own and gives the page head the real Organization name.
 */
export default async function DashboardPage() {
  const identity = await requireAdminIdentity();

  return (
    <div className={styles.dashboard} id="admin-dashboard-root">
      <p className="sr-only">
        The Function and team filters and Export are illustrative.
      </p>

      <div className={styles.head}>
        <div className={styles.headCopy}>
          <h1 className={styles.title}>Organisation overview</h1>
          <p className={styles.subtitle}>
            {identity.organizationName} · {ORGANISATION.period} · {ORGANISATION.headcount} employees
          </p>
        </div>

        <div className={styles.filters}>
          <span className={styles.filterLabel}>Function</span>
          <div className={styles.seg} role="group" aria-label="Function filter">
            {FUNCTION_FILTERS.map((label) => (
              <button
                key={label}
                type="button"
                className={styles.segButton}
                aria-pressed={label === "All"}
              >
                {label}
              </button>
            ))}
          </div>
          <select className={styles.select} aria-label="Team" defaultValue={TEAM_FILTERS[0]}>
            {TEAM_FILTERS.map((team) => (
              <option key={team} value={team}>
                {team}
              </option>
            ))}
          </select>
          <button type="button" className={`btn btn-primary ${styles.export}`}>
            Export
          </button>
        </div>
      </div>

      <div className={styles.grid}>
        <CapabilityOverviewCard />
        <AreaProgressCard />
        <HeatMapCard />
        <EmployeesCard />
      </div>
    </div>
  );
}
