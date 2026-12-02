import Link from "next/link";

export const metadata = { title: "Employee View · coming soon" };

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

export default function EmployeePage() {
  return (
    <div className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-6 py-12">
      <div className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-500 text-sm font-black text-white">
            PF
          </span>
          <span className="text-sm font-semibold tracking-tight text-ink-900">
            Prompting Fluency <span className="font-normal text-ink-400">/ Employee</span>
          </span>
        </div>
        <Link href="/admin/dashboard" className="btn-secondary">
          Back to Admin View
        </Link>
      </div>

      <div className="card-pad">
        <div className="badge bg-amber-100 text-amber-500">Planned · not in this MVP</div>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink-950">The employee experience is next</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-500">
          This MVP focuses on the Admin View: the scoring dashboard, the question log, question configuration and a fully
          working Examinee View that admins can preview. The employee-facing experience is scoped but deliberately not
          built yet.
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          {FEATURES.map((feature) => (
            <div key={feature.title} className="rounded-xl border border-ink-100 bg-ink-50/50 p-4">
              <div className="text-sm font-semibold text-ink-900">{feature.title}</div>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-500">{feature.body}</p>
            </div>
          ))}
        </div>

        <div className="mt-6 rounded-xl border border-dashed border-ink-200 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">Prepared in the data model</div>
          <p className="mt-1.5 text-[12px] leading-relaxed text-ink-500">
            Employees already exist per function and seeded attempts are attributed to them, so the employee view can be
            added without reshaping the dashboard. When it ships, Preview Runs will remain separate from recorded attempts.
          </p>
        </div>
      </div>

      <div className="mt-6 text-center text-[11px] text-ink-400">
        <Link href="/admin/dashboard" className="hover:text-ink-700">
          ← Return to the admin dashboard
        </Link>
      </div>
    </div>
  );
}
