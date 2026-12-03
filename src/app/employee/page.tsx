import Link from "next/link";
import { AppTopbar } from "@/components/AppTopbar";
import { formatUtcTimestamp } from "@/lib/format";
import { listEvidenceSessions } from "@/lib/repository";
import { bandOf } from "@/lib/scoring";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import { BandStamp, PageHeader, SectionHeading, Stamp, formatScore } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Employee home" };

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

export default async function EmployeePage() {
  const identity = await requireEmployeeIdentity();
  // The read-only evidence list is the employee half of the Evidence Plate (#22);
  // Ready Questions, taking and resuming Sessions arrive with the workspace (#24).
  const evidenceRows =
    identity.employeeId !== null
      ? await listEvidenceSessions(identity.organizationId, { employeeId: identity.employeeId })
      : [];
  return (
    <div className="shell">
      <AppTopbar
        identity={identity}
        homeHref="/employee"
        section="Employee"
        note={`${identity.functionName ?? "No Function"} · ${identity.name}`}
      />

      <main className="wrap">
        <PageHeader
          title={`Welcome, ${identity.name}`}
          subtitle="You are signed in with the account your admin invited. Your recorded evidence is available read-only below; the assessment workspace — Ready Questions for your Function, taking and resuming Sessions, and the full Attempt history — is the next phase of this build."
          meta={
            <>
              <Stamp tone="pending">Workspace next phase</Stamp>
              <Stamp tone="neutral">{identity.organizationName}</Stamp>
            </>
          }
        />

        <section className="plate mt-6" aria-label="Your evidence">
          <div className="plate-head">
            <SectionHeading
              figure="Table 01"
              title="Your evidence"
              subtitle="Every Attempt you have finished, read-only. A Conversation Attempt is stored unscored and printed as awaiting assessment rather than given a fabricated score."
            />
            <Stamp tone="neutral">{evidenceRows.length} recorded</Stamp>
          </div>
          <div className="table-wrap">
            <table className="data-table min-w-[720px]">
              <thead>
                <tr>
                  <th>Question</th>
                  <th className="hidden sm:table-cell">Function</th>
                  <th className="hidden sm:table-cell">Outcome</th>
                  <th>Finished</th>
                  <th className="text-right">Evidence</th>
                </tr>
              </thead>
              <tbody>
                {evidenceRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-[12.5px] text-muted">
                      No recorded evidence yet. Finish an assessment and it appears here as your read-only evidence.
                    </td>
                  </tr>
                ) : (
                  evidenceRows.map((row) => (
                    <tr key={row.sessionId}>
                      <td>
                        <span className="font-medium text-ink">{row.questionTitle}</span>
                        <span className="mt-1 block font-mono text-[11px] text-faint">{row.questionKey}</span>
                      </td>
                      <td className="hidden font-mono text-[11px] uppercase tracking-[0.06em] text-muted sm:table-cell">
                        {row.functionName}
                      </td>
                      <td className="hidden sm:table-cell">
                        {row.attemptStatus === "unscored" ? (
                          <Stamp tone="pending">Awaiting assessment</Stamp>
                        ) : row.attemptStatus === "scored" && row.resultScore !== null ? (
                          <span className="inline-flex flex-wrap items-center gap-2">
                            <span className="num font-medium">{formatScore(row.resultScore)}</span>
                            <BandStamp band={bandOf(row.resultScore)} />
                          </span>
                        ) : (
                          <Stamp tone="neutral">{row.attemptStatus ?? "—"}</Stamp>
                        )}
                      </td>
                      <td className="num text-[12px] text-muted">{formatUtcTimestamp(row.endedAt)}</td>
                      <td className="text-right">
                        <Link href={`/evidence/${row.sessionId}`} className="btn btn-secondary btn-sm">
                          Evidence
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="plate-foot">
            <p className="text-[12px] leading-relaxed text-muted">
              Read-only. Employees see only their own examinee evidence; Preview Sessions are admin-only and never
              Attempts.
            </p>
          </div>
        </section>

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
          <span>Preview Sessions are stored but never become Attempts</span>
        </div>
      </footer>
    </div>
  );
}
