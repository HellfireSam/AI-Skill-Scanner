import { notFound } from "next/navigation";
import { requireAdminIdentity } from "@/lib/auth/server";
import { isSettingsPagesEnabled } from "@/lib/operator-console";
import { buildCostReport, formatCost } from "@/lib/cost-report";
import { USAGE_ACTIVITIES, USAGE_ACTIVITY_LABELS, type CostBreakdownRow } from "@/lib/cost";
import { EmptyState, PageHeader, SectionHeading, SummaryBand, SummaryCell } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * Read-only usage and cost dashboards (ADR-0034, ticket #38).
 *
 * Reports tokens and cost by Question, Function, employee and day, split by
 * activity, from the immutable `usage_records` rows. There are no caps, alerts or
 * gateway: this page never blocks anything.
 */
export default async function CostPage() {
  if (!isSettingsPagesEnabled()) notFound();
  const { organizationId } = await requireAdminIdentity();
  const report = await buildCostReport(organizationId);

  const breakdown = (title: string, subtitle: string, rows: CostBreakdownRow[]) => (
    <section className="section" aria-label={title}>
      <div className="panel">
        <div className="panel-head">
          <SectionHeading title={title} subtitle={subtitle} />
          <span className="shrink-0 text-[13px] text-muted">
            {rows.length} {rows.length === 1 ? "row" : "rows"}
          </span>
        </div>
        {rows.length === 0 ? (
          <EmptyState title="No usage recorded" body="No usage has been recorded yet." />
        ) : (
          <div className="table-wrap">
            <table className="data min-w-[720px]">
              <thead>
                <tr>
                  <th>{title.replace(/^By /, "")}</th>
                  <th className="right">Tokens</th>
                  {USAGE_ACTIVITIES.map((activity) => (
                    <th key={activity} className="right">
                      {USAGE_ACTIVITY_LABELS[activity]}
                    </th>
                  ))}
                  <th className="right">Cost</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    <td className="min-w-[180px]">
                      <span className="text-ink">{row.label}</span>
                      {row.detail ? <span className="micro faint mt-0.5 block">{row.detail}</span> : null}
                    </td>
                    <td className="right num">{row.tokens.toLocaleString("en-US")}</td>
                    {USAGE_ACTIVITIES.map((activity) => (
                      <td key={activity} className="right num text-[13px] text-muted">
                        {row.activities[activity].tokens === 0 && row.activities[activity].cost === 0 ? (
                          "—"
                        ) : (
                          <>
                            {row.activities[activity].tokens > 0
                              ? `${row.activities[activity].tokens.toLocaleString("en-US")} · `
                              : ""}
                            {formatCost(row.activities[activity].cost, report.currency)}
                          </>
                        )}
                      </td>
                    ))}
                    <td className="right num text-ink">{formatCost(row.cost, report.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );

  return (
    <div>
      <PageHeader
        title="Usage & cost"
        subtitle="Read-only tokens and cost from recorded usage, by Question, Function, employee and day, split by Agent, judge, screening, extraction and network egress. Reporting only: no caps, alerts or gateway."
      />

      <SummaryBand label="Reported usage" innerClassName="grid-cols-2 lg:grid-cols-3">
        <SummaryCell label="Recorded across examinee Sessions">
          {report.totals.tokens.toLocaleString("en-US")}
          <small>tokens</small>
        </SummaryCell>
        <SummaryCell label={`Recorded cost · ${report.currency}`}>
          {formatCost(report.totals.cost, report.currency)}
        </SummaryCell>
        <SummaryCell label="Preview rows excluded">
          {report.previewRecordsExcluded.toLocaleString("en-US")}
        </SummaryCell>
      </SummaryBand>

      <section className="section" aria-label="Totals by activity">
        <div className="panel">
          <div className="panel-head">
            <SectionHeading
              title="Totals by activity"
              subtitle="Every examinee Session's recorded model usage, split by what spent it."
            />
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Activity</th>
                  <th className="right">Tokens</th>
                  <th className="right">Cost</th>
                </tr>
              </thead>
              <tbody>
                {USAGE_ACTIVITIES.map((activity) => (
                  <tr key={activity}>
                    <td>{USAGE_ACTIVITY_LABELS[activity]}</td>
                    <td className="right num">
                      {report.totals.activities[activity].tokens.toLocaleString("en-US")}
                    </td>
                    <td className="right num">
                      {formatCost(report.totals.activities[activity].cost, report.currency)}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td className="strong">Total</td>
                  <td className="right num strong">{report.totals.tokens.toLocaleString("en-US")}</td>
                  <td className="right num strong">{formatCost(report.totals.cost, report.currency)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="mt-5 border-t border-rule pt-3">
            <span className="text-[13px] font-bold text-ink">Notes</span>
            <ul className="mt-1.5 space-y-1">
              {report.notes.map((note) => (
                <li key={note} className="micro muted measure-width">
                  {note}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {breakdown("By Question", "Tokens and cost per Question, split by activity.", report.byQuestion)}
      {breakdown("By Function", "Tokens and cost per Function, split by activity.", report.byFunction)}
      {breakdown("By Employee", "Tokens and cost per employee, split by activity.", report.byEmployee)}
      {breakdown("By Day", "Tokens and cost per UTC day, split by activity.", report.byDay)}
    </div>
  );
}
