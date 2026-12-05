import Link from "next/link";
import { notFound } from "next/navigation";
import { buildConfigurationRegister } from "@/lib/configuration-register";
import { requireAdminIdentity } from "@/lib/auth/server";
import { isOperatorConsoleEnabled } from "@/lib/operator-console";
import { EmptyState, FilterLink, PageHeader, SectionHeading, StatusStamp, TypeMark, formatScore, SummaryBand, SummaryCell } from "@/components/ui";

export const dynamic = "force-dynamic";

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Certificate lifecycle as a word plus the state marker; unknown states stay literal. */
const CERTIFICATE_STATE: Record<string, { label: string; tone: string }> = {
  queued: { label: "Queued", tone: "status-pending" },
  running: { label: "Running", tone: "status-pending" },
  passed: { label: "Passed", tone: "status-ready" },
  failed: { label: "Failed", tone: "status-blocked" },
};

function certificateState(status: string): { label: string; tone: string } {
  const known = Object.prototype.hasOwnProperty.call(CERTIFICATE_STATE, status)
    ? CERTIFICATE_STATE[status]
    : undefined;
  return known ?? { label: status, tone: "status-idle" };
}

/** The harness summary repeats the model id; show the model once, then its settings. */
function agentSummary(model: string | null, summary: string | null): string | null {
  if (!summary) return null;
  const detail = model && summary.startsWith(`${model} · `) ? summary.slice(model.length + 3) : summary;
  // Sentence separators read better than a leading middot when a narrow cell wraps.
  return detail.replaceAll(" · ", ", ");
}

/**
 * The read-only cross-Question configuration register (ADR-0027, Phase 1).
 *
 * No write endpoint is called from this page: it exists to answer "what is every
 * Question's effective instrument, and which ones need attention?" and links into
 * the per-Question workbench for editing.
 */
export default async function ConfigurationRegisterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!isOperatorConsoleEnabled()) notFound();
  const params = await searchParams;
  const functionFilter = single(params.function) ?? null;
  const readinessParam = single(params.readiness);
  const readiness = readinessParam === "ready" || readinessParam === "not_ready" ? readinessParam : null;
  const { organizationId } = await requireAdminIdentity();
  const register = await buildConfigurationRegister(organizationId, { functionSlug: functionFilter, readiness });

  const link = (query: { function?: string | null; readiness?: "ready" | "not_ready" | null }) => {
    const search = new URLSearchParams();
    const fn = query.function === undefined ? functionFilter : query.function;
    const state = query.readiness === undefined ? readiness : query.readiness;
    if (fn) search.set("function", fn);
    if (state) search.set("readiness", state);
    const suffix = search.toString();
    return suffix ? `/admin/configuration?${suffix}` : "/admin/configuration";
  };

  return (
    <div>
      <PageHeader
        title="Configuration register"
        subtitle="The instrument across every Question: effective model and limits, budgets, Test Case count, readiness, execution certificate and Reference Score. Read-only; open a Question to edit it."
      />

      <SummaryBand
        label="Register in view"
        innerClassName={register.counts.archived > 0 ? "" : "grid-cols-2 lg:grid-cols-3"}
      >
        <SummaryCell label="Questions in view">{register.counts.total}</SummaryCell>
        <SummaryCell label="Ready to take">{register.counts.ready}</SummaryCell>
        <SummaryCell label="Not ready">{register.counts.notReady}</SummaryCell>
        {register.counts.archived > 0 ? (
          <SummaryCell label="Archived">{register.counts.archived}</SummaryCell>
        ) : null}
      </SummaryBand>

      <div className="flex flex-wrap items-baseline gap-x-10 gap-y-4 pt-7">
        <div role="group" aria-labelledby="function-filter-label" className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
          <span id="function-filter-label" className="text-[13px] font-bold text-muted">
            Function
          </span>
          <FilterLink href={link({ function: null })} active={functionFilter === null}>
            All functions
          </FilterLink>
          {register.functions.map((fn) => (
            <FilterLink key={fn.slug} href={link({ function: fn.slug })} active={functionFilter === fn.slug}>
              {fn.name}
            </FilterLink>
          ))}
        </div>
        <div
          role="group"
          aria-labelledby="readiness-filter-label"
          className="flex flex-wrap items-baseline gap-x-4 gap-y-2 sm:ml-auto"
        >
          <span id="readiness-filter-label" className="text-[13px] font-bold text-muted">
            Readiness
          </span>
          <FilterLink href={link({ readiness: null })} active={readiness === null}>
            Any
          </FilterLink>
          <FilterLink href={link({ readiness: "ready" })} active={readiness === "ready"}>
            Ready
          </FilterLink>
          <FilterLink href={link({ readiness: "not_ready" })} active={readiness === "not_ready"}>
            Not ready
          </FilterLink>
        </div>
      </div>

      <section className="section" aria-label="Effective configuration">
        <div className="panel">
          <div className="panel-head">
            <SectionHeading
              title="Effective configuration"
              subtitle="What the runtime would resolve today, and the certificate that gates it. One row per Question."
            />
          </div>

          {register.rows.length === 0 ? (
            <EmptyState
              title="No Questions match this view"
              body="Create a Question in the Question log, or clear the Function and readiness filters."
            />
          ) : (
            <>
              <div className="table-wrap">
                <table className="data table-stack lg:min-w-[1180px]">
                  <thead>
                    <tr>
                      <th className="min-w-[240px]">Question</th>
                      <th className="min-w-[160px]">Readiness</th>
                      <th className="min-w-[140px]">Instrument</th>
                      <th className="min-w-[170px]">Agent</th>
                      <th className="min-w-[105px]">Budgets</th>
                      <th className="right min-w-[110px]">Test cases</th>
                      <th className="min-w-[130px]">Certificate</th>
                      <th className="right min-w-[120px]">Reference score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {register.rows.map((row) => {
                      const certificate = row.certificate.status ? certificateState(row.certificate.status) : null;
                      return (
                        <tr key={row.key}>
                          <td className="max-w-[320px]" data-label="Question">
                            <Link href={`/admin/questions/${row.key}/config`} className="strong-link">
                              {row.title}
                            </Link>
                            <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px] text-muted">
                              <TypeMark type={row.type} />
                              <span aria-hidden="true" className="text-faint">
                                ·
                              </span>
                              <span>{row.functionName}</span>
                            </div>
                            <div className="micro faint mt-0.5 max-w-[280px] truncate">{row.key}</div>
                          </td>
                          <td data-label="Readiness">
                            <StatusStamp status={row.readiness.status} reason={row.readiness.reason} />
                            {row.readiness.status === "not_ready" ? (
                              <p className="mt-1.5 max-w-[34ch] text-[13px] leading-snug text-muted">
                                {row.readiness.reason}
                              </p>
                            ) : null}
                          </td>
                          <td className="max-w-[220px]" data-label="Instrument">
                            {row.instrument ? (
                              row.instrument.instrumented ? (
                                <>
                                  <div className="text-[13px] font-bold text-ink">{row.instrument.fieldCount} fields</div>
                                  <div className="text-[13px] leading-snug text-muted">
                                    {row.instrument.requiredCount} required · {row.instrument.conditionalCount} conditional
                                  </div>
                                  <div className="mt-0.5 max-w-[200px] text-[13px] leading-snug text-muted">
                                    {row.instrument.label}
                                  </div>
                                </>
                              ) : (
                                <span className="text-[13px] text-muted">
                                  Not instrumented — Attempts stay not assessed.
                                </span>
                              )
                            ) : (
                              <span className="text-[13px] text-faint">—</span>
                            )}
                          </td>
                          <td className="max-w-[240px]" data-label="Agent">
                            {row.agent.model ? (
                              <>
                                <div className="text-[13px] font-bold text-ink">{row.agent.model}</div>
                                <div className="text-[13px] leading-snug text-muted">
                                  {agentSummary(row.agent.model, row.agent.summary)}
                                </div>
                              </>
                            ) : (
                              <span className="text-[13px] text-muted">
                                {agentSummary(null, row.agent.summary) ?? "No configuration"}
                              </span>
                            )}
                          </td>
                          <td data-label="Budgets">
                            <div className="text-[13px] leading-relaxed whitespace-nowrap">
                              <div>
                                <span className="text-muted">tokens</span>{" "}
                                <span className="num">{row.budgets.tokenBudget?.toLocaleString() ?? "—"}</span>
                              </div>
                              <div>
                                <span className="text-muted">exec</span>{" "}
                                <span className="num">
                                  {row.budgets.executionBudgetMs ? `${row.budgets.executionBudgetMs}ms` : "—"}
                                </span>
                              </div>
                              <div>
                                <span className="text-muted">turns</span>{" "}
                                <span className="num">{row.budgets.maxTurns ?? "—"}</span>
                              </div>
                            </div>
                          </td>
                          <td className="right" data-label="Test cases">
                            <span className="num">{row.testCases.count}</span>
                            {row.testCases.referenceAnswerCount > 0 ? (
                              <div className="text-[13px] text-muted">{row.testCases.referenceAnswerCount} with reference</div>
                            ) : null}
                          </td>
                          <td data-label="Certificate">
                            {certificate ? (
                              <span className={`status ${certificate.tone}`}>{certificate.label}</span>
                            ) : (
                              <span className="text-[13px] text-muted">None</span>
                            )}
                            {row.certificate.completedAt ? (
                              <div className="text-[13px] text-muted">
                                {new Date(row.certificate.completedAt).toLocaleDateString("en-GB")}
                              </div>
                            ) : null}
                            {row.certificate.error ? (
                              <p className="mt-1 max-w-[30ch] text-[13px] leading-snug text-error">
                                {row.certificate.error}
                              </p>
                            ) : null}
                          </td>
                          <td className="right" data-label="Reference score">
                            <span className="num">{formatScore(row.certificate.referenceScore)}</span>
                            {row.certificate.driftNote ? (
                              <div className="mt-1 max-w-[180px] text-[13px] leading-snug text-pending">
                                {row.certificate.driftNote}
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <details className="mt-4 border-t border-rule">
                <summary className="disclosure py-3 text-[13px] font-bold text-ink">
                  Configuration provenance
                </summary>
                <dl className="grid gap-x-10 sm:grid-cols-2">
                  {register.rows.map((row) => (
                    <div
                      key={row.key}
                      className="flex items-baseline justify-between gap-4 border-b border-rule py-2"
                    >
                      <dt className="min-w-0 text-[13px] leading-snug">
                        <Link href={`/admin/questions/${row.key}/config`} className="strong-link">
                          {row.title}
                        </Link>
                      </dt>
                      <dd className="shrink-0 text-[13px] text-muted">
                        {row.configuration.version !== null ? `v${row.configuration.version}` : "—"} ·{" "}
                        {row.configuration.actor ?? "file-owned"}
                      </dd>
                    </div>
                  ))}
                </dl>
              </details>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
