import Link from "next/link";
import { notFound } from "next/navigation";
import { buildConfigurationRegister } from "@/lib/configuration-register";
import { requireAdminIdentity } from "@/lib/auth/server";
import { isOperatorConsoleEnabled } from "@/lib/operator-console";
import { PageHeader, SectionHeading, Stamp, StatusStamp, TypeMark, formatScore } from "@/components/ui";

export const dynamic = "force-dynamic";

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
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
        meta={
          <>
            <Stamp tone="neutral">{register.counts.total} shown</Stamp>
            <Stamp tone="ready">{register.counts.ready} ready</Stamp>
            <Stamp tone="pending">{register.counts.notReady} not ready</Stamp>
            {register.counts.archived > 0 ? <Stamp tone="neutral">{register.counts.archived} archived</Stamp> : null}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pb-4">
        <span className="font-mono text-[11px] uppercase tracking-[0.09em] text-muted">Function</span>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <Link
            href={link({ function: null })}
            aria-current={functionFilter === null ? "page" : undefined}
            className={
              functionFilter === null
                ? "border-b-2 border-measure pb-1 text-[13px] font-medium text-ink"
                : "border-b-2 border-transparent pb-1 text-[13px] font-medium text-muted transition-colors hover:text-ink"
            }
          >
            All functions
          </Link>
          {register.functions.map((fn) => (
            <Link
              key={fn.slug}
              href={link({ function: fn.slug })}
              aria-current={functionFilter === fn.slug ? "page" : undefined}
              className={
                functionFilter === fn.slug
                  ? "border-b-2 border-measure pb-1 text-[13px] font-medium text-ink"
                  : "border-b-2 border-transparent pb-1 text-[13px] font-medium text-muted transition-colors hover:text-ink"
              }
            >
              {fn.name}
            </Link>
          ))}
        </div>
        <span className="ml-auto font-mono text-[11px] uppercase tracking-[0.09em] text-muted">Readiness</span>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <Link
            href={link({ readiness: null })}
            aria-current={readiness === null ? "page" : undefined}
            className={
              readiness === null
                ? "border-b-2 border-measure pb-1 text-[13px] font-medium text-ink"
                : "border-b-2 border-transparent pb-1 text-[13px] font-medium text-muted transition-colors hover:text-ink"
            }
          >
            Any
          </Link>
          <Link
            href={link({ readiness: "ready" })}
            aria-current={readiness === "ready" ? "page" : undefined}
            className={
              readiness === "ready"
                ? "border-b-2 border-measure pb-1 text-[13px] font-medium text-ink"
                : "border-b-2 border-transparent pb-1 text-[13px] font-medium text-muted transition-colors hover:text-ink"
            }
          >
            Ready
          </Link>
          <Link
            href={link({ readiness: "not_ready" })}
            aria-current={readiness === "not_ready" ? "page" : undefined}
            className={
              readiness === "not_ready"
                ? "border-b-2 border-measure pb-1 text-[13px] font-medium text-ink"
                : "border-b-2 border-transparent pb-1 text-[13px] font-medium text-muted transition-colors hover:text-ink"
            }
          >
            Not ready
          </Link>
        </div>
      </div>

      <div className="group-head">
        <span className="group-label">Register</span>
        <span className="group-rule" />
        <span className="group-note">one row per question</span>
      </div>

      <div className="plate-focus">
        <div className="plate-head">
          <SectionHeading
            figure="Table 01"
            title="Effective configuration"
            subtitle="What the runtime would resolve today, and the certificate that gates it."
          />
          <span className="stamp stamp-neutral">{register.rows.length} rows</span>
        </div>
        {register.rows.length === 0 ? (
          <div className="empty">
            <div className="empty-title">No Questions match this view</div>
            <div className="empty-body">
              Create a Question in the Question log, or clear the Function and readiness filters.
            </div>
          </div>
        ) : (
          <>
            <div className="table-wrap hidden lg:block">
              <table className="data-table min-w-[1180px]">
                <thead>
                  <tr>
                    <th>Question</th>
                    <th>Readiness</th>
                    <th>Instrument</th>
                    <th>Agent</th>
                    <th>Budgets</th>
                    <th className="text-right">Test cases</th>
                    <th>Certificate</th>
                    <th className="text-right">Reference score</th>
                    <th className="text-right">Config</th>
                  </tr>
                </thead>
                <tbody>
                  {register.rows.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <Link href={`/admin/questions/${row.key}/config`} className="strong-link text-[13.5px]">
                          {row.title}
                        </Link>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <TypeMark type={row.type} />
                          <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">
                            {row.functionName}
                          </span>
                        </div>
                        <div className="mono-key mt-1 max-w-[280px] truncate">{row.key}</div>
                      </td>
                      <td>
                        <StatusStamp status={row.readiness.status} reason={row.readiness.reason} />
                        {row.readiness.status === "not_ready" ? (
                          <p className="mt-1.5 max-w-[38ch] text-[12px] leading-snug text-muted">
                            {row.readiness.reason}
                          </p>
                        ) : null}
                      </td>
                      <td className="max-w-[200px]">
                        {row.instrument ? (
                          row.instrument.instrumented ? (
                            <>
                              <div className="font-mono text-[11.5px] text-ink">
                                {row.instrument.fieldCount} fields
                              </div>
                              <div className="mt-1 font-mono text-[10.5px] uppercase tracking-[0.06em] text-faint">
                                {row.instrument.requiredCount} required ·{" "}
                                {row.instrument.conditionalCount} conditional
                              </div>
                              <div className="mt-1 max-w-[170px] text-[11px] leading-snug text-muted">
                                {row.instrument.label}
                              </div>
                            </>
                          ) : (
                            <span className="text-[12px] text-muted">
                              Not instrumented — Attempts stay not assessed.
                            </span>
                          )
                        ) : (
                          <span className="text-[12px] text-faint">—</span>
                        )}
                      </td>
                      <td className="max-w-[240px]">
                        {row.agent.model ? (
                          <>
                            <div className="font-mono text-[12px] text-ink">{row.agent.model}</div>
                            <div className="mt-1 text-[11.5px] leading-snug text-muted">{row.agent.summary}</div>
                          </>
                        ) : (
                          <span className="text-[12px] text-muted">{row.agent.summary ?? "No configuration"}</span>
                        )}
                      </td>
                      <td>
                        <div className="font-mono text-[11.5px] leading-relaxed text-graphite">
                          <div>tokens {row.budgets.tokenBudget?.toLocaleString() ?? "—"}</div>
                          <div>exec {row.budgets.executionBudgetMs ? `${row.budgets.executionBudgetMs}ms` : "—"}</div>
                          <div>turns {row.budgets.maxTurns ?? "—"}</div>
                        </div>
                      </td>
                      <td className="num text-right">
                        {row.testCases.count}
                        {row.testCases.referenceAnswerCount > 0 ? (
                          <div className="mt-1 font-mono text-[10.5px] uppercase tracking-[0.06em] text-faint">
                            {row.testCases.referenceAnswerCount} with reference
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <Stamp
                          tone={
                            row.certificate.status === "passed"
                              ? "ready"
                              : row.certificate.status === "failed"
                                ? "danger"
                                : row.certificate.status
                                  ? "pending"
                                  : "neutral"
                          }
                        >
                          {row.certificate.status ?? "none"}
                        </Stamp>
                        {row.certificate.completedAt ? (
                          <div className="mt-1 font-mono text-[11px] text-faint">
                            {new Date(row.certificate.completedAt).toLocaleDateString("en-GB")}
                          </div>
                        ) : null}
                        {row.certificate.error ? (
                          <p className="mt-1 max-w-[30ch] text-[11.5px] leading-snug text-signal">
                            {row.certificate.error}
                          </p>
                        ) : null}
                      </td>
                      <td className="text-right">
                        <span className="num font-medium">{formatScore(row.certificate.referenceScore)}</span>
                        {row.certificate.driftNote ? (
                          <div className="mt-1 max-w-[180px] font-mono text-[10.5px] leading-snug text-pending">
                            {row.certificate.driftNote}
                          </div>
                        ) : null}
                      </td>
                      <td className="text-right">
                        <div className="font-mono text-[11.5px] text-graphite">
                          {row.configuration.version !== null ? `v${row.configuration.version}` : "—"}
                        </div>
                        <div className="mt-1 max-w-[140px] text-[11px] leading-snug text-faint">
                          {row.configuration.actor ?? "file-owned"}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-rule lg:hidden">
              {register.rows.map((row) => (
                <div key={row.key} className="px-4 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <Link href={`/admin/questions/${row.key}/config`} className="strong-link text-[13.5px]">
                      {row.title}
                    </Link>
                    <StatusStamp status={row.readiness.status} reason={row.readiness.reason} />
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <TypeMark type={row.type} />
                    <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">{row.functionName}</span>
                  </div>
                  {row.readiness.status === "not_ready" ? (
                    <p className="mt-1.5 text-[12px] leading-snug text-muted">{row.readiness.reason}</p>
                  ) : null}
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px]">
                    <div>
                      <dt className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-faint">Agent</dt>
                      <dd className="truncate text-graphite">{row.agent.model ?? "—"}</dd>
                    </div>
                    <div>
                      <dt className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-faint">Budgets</dt>
                      <dd className="text-graphite">
                        {row.budgets.tokenBudget?.toLocaleString() ?? "—"} tokens · {row.budgets.maxTurns ?? "—"} turns
                      </dd>
                    </div>
                    <div>
                      <dt className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-faint">Test cases</dt>
                      <dd className="text-graphite">{row.testCases.count}</dd>
                    </div>
                    <div>
                      <dt className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-faint">Reference score</dt>
                      <dd className="text-graphite">
                        {formatScore(row.certificate.referenceScore)}
                        {row.certificate.driftNote ? (
                          <span className="ml-1 text-pending">{row.certificate.driftNote}</span>
                        ) : null}
                      </dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
