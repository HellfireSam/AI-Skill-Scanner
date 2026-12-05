import { requireAdminIdentity } from "@/lib/auth/server";
import { buildCostReport, formatCost } from "@/lib/cost-report";
import { USAGE_ACTIVITIES, USAGE_ACTIVITY_LABELS, type CostBreakdownRow } from "@/lib/cost";
import { PageHeader, SectionHeading, Stamp } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * Read-only usage and cost dashboards (ADR-0034, ticket #38).
 *
 * Reports tokens and cost by Question, Function, employee and day, split by
 * activity, from the immutable `usage_records` rows. There are no caps, alerts or
 * gateway: this page never blocks anything.
 */
export default async function CostPage() {
  const { organizationId } = await requireAdminIdentity();
  const report = await buildCostReport(organizationId);
  const totalTokens = report.totals.tokens;

  const breakdown = (title: string, subtitle: string, rows: CostBreakdownRow[]) => (
    <section className="plate">
      <div className="plate-head">
        <SectionHeading title={title} subtitle={subtitle} />
        <Stamp tone="neutral">{rows.length}</Stamp>
      </div>
      <div className="table-wrap">
        <table className="data-table min-w-[640px]">
          <thead>
            <tr>
              <th>{title.replace(/^By /, "")}</th>
              <th className="w-[110px] text-right">Tokens</th>
              {USAGE_ACTIVITIES.map((activity) => (
                <th key={activity} className="w-[130px] text-right">
                  {USAGE_ACTIVITY_LABELS[activity]}
                </th>
              ))}
              <th className="w-[120px] text-right">Cost</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={USAGE_ACTIVITIES.length + 3} className="text-[12px] text-muted">
                  No usage has been recorded yet.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.key}>
                  <td className="text-[12.5px] text-ink">
                    {row.label}
                    {row.detail ? (
                      <span className="mt-0.5 block font-mono text-[10.5px] text-faint">{row.detail}</span>
                    ) : null}
                  </td>
                  <td className="num text-right text-[12px] text-graphite">{row.tokens.toLocaleString("en-US")}</td>
                  {USAGE_ACTIVITIES.map((activity) => (
                    <td key={activity} className="num text-right text-[11.5px] text-muted">
                      {row.activities[activity].tokens === 0 && row.activities[activity].cost === 0
                        ? "—"
                        : `${
                            row.activities[activity].tokens > 0
                              ? `${row.activities[activity].tokens.toLocaleString("en-US")} · `
                              : ""
                          }${formatCost(row.activities[activity].cost, report.currency)}`}
                    </td>
                  ))}
                  <td className="num text-right text-[12px] font-medium text-ink">
                    {formatCost(row.cost, report.currency)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );

  return (
    <div>
      <PageHeader
        title="Usage and cost"
        subtitle="Read-only tokens and cost from recorded usage, by Question, Function, employee and day, split by Agent, judge, screening, extraction and network egress. Reporting only: no caps, alerts or gateway."
        meta={
          <>
            <Stamp tone="neutral">{report.currency}</Stamp>
            <Stamp tone="neutral">{report.previewRecordsExcluded} Preview rows excluded</Stamp>
          </>
        }
      />

      <div className="grid gap-6">
        <section className="plate">
          <div className="plate-head">
            <SectionHeading
              title="Totals by activity"
              subtitle="Every examinee Session's recorded model usage, split by what spent it."
            />
            <Stamp tone="neutral">{totalTokens.toLocaleString("en-US")} tokens</Stamp>
          </div>
          <div className="table-wrap">
            <table className="data-table min-w-[520px]">
              <thead>
                <tr>
                  <th>Activity</th>
                  <th className="text-right">Tokens</th>
                  <th className="text-right">Cost</th>
                </tr>
              </thead>
              <tbody>
                {USAGE_ACTIVITIES.map((activity) => (
                  <tr key={activity}>
                    <td className="text-[12.5px] text-ink">{USAGE_ACTIVITY_LABELS[activity]}</td>
                    <td className="num text-right text-[12px] text-graphite">
                      {report.totals.activities[activity].tokens.toLocaleString("en-US")}
                    </td>
                    <td className="num text-right text-[12px] text-graphite">
                      {formatCost(report.totals.activities[activity].cost, report.currency)}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td className="text-[12.5px] font-medium text-ink">Total</td>
                  <td className="num text-right text-[12px] font-medium text-ink">
                    {report.totals.tokens.toLocaleString("en-US")}
                  </td>
                  <td className="num text-right text-[12px] font-medium text-ink">
                    {formatCost(report.totals.cost, report.currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="plate-body">
            <ul className="space-y-1 text-[11.5px] leading-relaxed text-muted">
              {report.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </div>
        </section>

        {breakdown("By Question", "Tokens and cost per Question, split by activity.", report.byQuestion)}
        {breakdown("By Function", "Tokens and cost per Function, split by activity.", report.byFunction)}
        {breakdown("By Employee", "Tokens and cost per employee, split by activity.", report.byEmployee)}
        {breakdown("By Day", "Tokens and cost per UTC day, split by activity.", report.byDay)}
      </div>
    </div>
  );
}
