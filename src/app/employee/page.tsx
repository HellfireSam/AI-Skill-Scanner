import Link from "next/link";
import { PageHeader, SectionHeading, Stamp } from "@/components/ui";

export const metadata = { title: "Employee view · coming soon" };

const FEATURES = [
  {
    title: "Employee login",
    body: "Every employee signs in with their company account and sees only the assessments assigned to their function.",
  },
  {
    title: "Assigned tests",
    body: "Employees start any question that is Ready, with the same timer, agent and scoring pipeline you can preview from the Admin View.",
  },
  {
    title: "Past records",
    body: "Each completed attempt keeps its five dimension scores, agent output and judge evidence for review and coaching.",
  },
];

function BrandMark() {
  return (
    <svg
      className="brand-mark"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
    >
      <rect x="1.5" y="1.5" width="21" height="21" />
      <path d="M6.5 17.5V6.5h11" />
      <path d="M6.5 13.5h2M6.5 10h2M14 17.5v-2M17.5 17.5v-2" />
    </svg>
  );
}

export default function EmployeePage() {
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/employee" className="brand">
            <BrandMark />
            <span className="wordmark">Prompting Fluency</span>
            <span className="wordmark-sub">Employee</span>
          </Link>
          <div className="topbar-meta">
            <span className="topbar-note">Not in this build</span>
            <Link href="/admin/dashboard" className="btn btn-secondary btn-sm">
              Back to admin
            </Link>
          </div>
        </div>
      </header>

      <main className="wrap">
        <PageHeader
          title="The employee experience is next"
          subtitle="This MVP focuses on the Admin View: the measurement dashboard, the question log, question configuration and a fully working Examinee View that admins can preview."
          meta={
            <>
              <Stamp tone="pending">Planned · not in this MVP</Stamp>
              <Stamp tone="neutral">Employee view</Stamp>
            </>
          }
        />

        <div className="grid gap-6 xl:grid-cols-12">
          <section className="plate min-w-0 xl:col-span-8">
            <div className="plate-head">
              <SectionHeading
                figure="Specification"
                title="What the employee experience covers"
                subtitle="Scoped, deliberately not built yet. Each part reuses the governed question and scoring system."
              />
            </div>
            <div className="table-wrap hidden sm:block">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="w-[46px]">#</th>
                    <th className="w-[190px]">Part</th>
                    <th>Scope</th>
                  </tr>
                </thead>
                <tbody>
                  {FEATURES.map((feature, index) => (
                    <tr key={feature.title}>
                      <td className="num font-mono text-[11px] text-faint">{String(index + 1).padStart(2, "0")}</td>
                      <td className="font-medium text-ink">{feature.title}</td>
                      <td className="max-w-[52ch] text-[12.5px] leading-relaxed text-muted">{feature.body}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="divide-y divide-rule sm:hidden">
              {FEATURES.map((feature, index) => (
                <div key={feature.title} className="px-4 py-3">
                  <div className="flex items-baseline gap-3">
                    <span className="font-mono text-[11px] text-faint">{String(index + 1).padStart(2, "0")}</span>
                    <span className="text-[13px] font-medium text-ink">{feature.title}</span>
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-muted">{feature.body}</p>
                </div>
              ))}
            </div>
          </section>

          <aside className="min-w-0 xl:col-span-4">
            <section className="panel">
              <div className="plate-head">
                <SectionHeading
                  title="Prepared in the data model"
                  subtitle="The employee view can be added without reshaping the dashboard."
                />
              </div>
              <div className="plate-body">
                <p className="text-[12.5px] leading-relaxed text-muted">
                  Employees already exist per function and seeded attempts are attributed to them. When the Employee
                  View ships, Preview Runs will remain separate from recorded Attempts.
                </p>
              </div>
              <div className="plate-foot">
                <Link href="/admin/dashboard" className="btn-link">
                  Return to the dashboard
                </Link>
              </div>
            </section>
          </aside>
        </div>
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>Employee view · scoped, not built</span>
          <span>Preview runs are not recorded</span>
        </div>
      </footer>
    </div>
  );
}
