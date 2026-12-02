import Link from "next/link";
import { FUNCTION_COLORS, bandColor, buildDashboard } from "@/lib/analytics";
import { getLatestValidation, listFunctions, listQuestions } from "@/lib/repository";
import { checkReadiness } from "@/lib/readiness";
import { bandOf } from "@/lib/scoring";
import { BandChip, KpiCard, PageHeader, formatScore } from "@/components/ui";
import { BandMiniBar, DimensionBars, HistogramChart, Legend } from "@/components/charts";
import { DIMENSION_LABELS, DIMENSIONS } from "@/lib/types";

export const dynamic = "force-dynamic";

const DIMENSION_BLURBS: Record<string, string> = {
  output: "Scored against the agent's output: per-question rubric fields judged by an LLM judge.",
  prompt: "Scored on the prompt itself: whether it contains the key prompt elements (0/1 each).",
  token_efficiency: "Tokens the agent consumed versus the question's token budget.",
  time_spent: "How much of the question's time limit the examinee used.",
  execution_time: "How long the agent took to execute the prompt versus its execution budget.",
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawFilter = Array.isArray(params.function) ? params.function[0] : params.function;
  const allFunctions = listFunctions();
  const filter = rawFilter && allFunctions.some((fn) => fn.slug === rawFilter) ? rawFilter : null;
  const data = buildDashboard(filter);
  const colors: Record<string, string> = {};
  allFunctions.forEach((fn, index) => {
    colors[fn.slug] = FUNCTION_COLORS[index % FUNCTION_COLORS.length];
  });

  const questions = listQuestions();
  const readyQuestions = questions.filter(
    (question) => !question.archived && checkReadiness(question, getLatestValidation(question.id)).status === "ready",
  ).length;
  const activeQuestions = questions.filter((question) => !question.archived).length;
  const averageBand = bandOf(data.kpis.avgTotal);

  return (
    <div>
      <PageHeader
        eyebrow="Admin overview"
        title="Prompting fluency dashboard"
        subtitle="Weighted scores across every assessment taken by seeded employees. Every attempt was computed by the same scoring engine used for live runs."
        actions={
          <div className="flex items-center gap-2">
            <Link href="/admin/questions/new" className="btn-primary">
              New question
            </Link>
            <Link href="/admin/questions" className="btn-secondary">
              Question log
            </Link>
          </div>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-1.5">
        <Link
          href="/admin/dashboard"
          className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
            filter === null ? "bg-ink-950 text-white" : "bg-white text-ink-500 ring-1 ring-ink-100 hover:text-ink-900"
          }`}
        >
          All functions
        </Link>
        {allFunctions.map((fn) => (
          <Link
            key={fn.slug}
            href={`/admin/dashboard?function=${fn.slug}`}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              filter === fn.slug ? "bg-ink-950 text-white" : "bg-white text-ink-500 ring-1 ring-ink-100 hover:text-ink-900"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: colors[fn.slug] }} />
            {fn.name}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard label="Attempts analysed" value={data.kpis.attempts} hint="seeded employees" />
        <KpiCard
          label="Average weighted total"
          value={data.kpis.avgTotal === null ? "—" : formatScore(data.kpis.avgTotal)}
          hint={<BandChip band={averageBand} />}
        />
        <KpiCard
          label="Employees assessed"
          value={`${data.kpis.assessed}/${data.kpis.employees}`}
          hint="in scope"
        />
        <KpiCard label="Ready questions" value={`${readyQuestions}/${activeQuestions}`} hint="pipeline validated" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-5">
        <div className="card-pad xl:col-span-3">
          <div className="mb-1 flex items-start justify-between gap-4">
            <div>
              <h2 className="section-title">Score distribution by function</h2>
              <p className="section-sub">Weighted totals (0–100) bucketed into 20-point bands.</p>
            </div>
            <Legend functions={data.functions} colors={colors} />
          </div>
          <div className="mt-3">
            <HistogramChart bins={data.histogram} functions={data.functions} colors={colors} />
          </div>
        </div>

        <div className="card-pad xl:col-span-2">
          <div className="mb-1 flex items-start justify-between gap-3">
            <div>
              <h2 className="section-title">Dimension averages by function</h2>
              <p className="section-sub">Which dimension drives the gap. Multiple-choice questions only carry output and time.</p>
            </div>
            <Legend functions={data.functions} colors={colors} />
          </div>
          <div className="mt-4">
            <DimensionBars rows={data.dimensionAverages} functions={data.functions} colors={colors} />
          </div>
        </div>
      </div>

      <div className="card mt-4 overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-5 pt-4">
          <div>
            <h2 className="section-title">Function summary</h2>
            <p className="section-sub">Participation and proficiency mix per function.</p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-ink-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: bandColor("Developing") }} /> Developing
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: bandColor("Proficient") }} /> Proficient
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: bandColor("Advanced") }} /> Advanced
            </span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="mt-2 w-full border-collapse">
            <thead>
              <tr className="border-y border-ink-100 bg-ink-50/60">
                <th className="table-th">Function</th>
                <th className="table-th">Employees</th>
                <th className="table-th">Assessed</th>
                <th className="table-th">Attempts</th>
                <th className="table-th">Avg weighted total</th>
                <th className="table-th w-[220px]">Proficiency mix</th>
              </tr>
            </thead>
            <tbody>
              {data.functions.map((fn) => (
                <tr key={fn.slug} className="border-b border-ink-100 last:border-0 hover:bg-ink-50/40">
                  <td className="table-td">
                    <span className="inline-flex items-center gap-2 font-semibold text-ink-900">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colors[fn.slug] }} />
                      {fn.name}
                    </span>
                  </td>
                  <td className="table-td">{fn.employees}</td>
                  <td className="table-td">{fn.assessed}</td>
                  <td className="table-td">{fn.attempts}</td>
                  <td className="table-td">
                    <span className="font-semibold">{fn.avgTotal === null ? "—" : formatScore(fn.avgTotal)}</span>
                    {fn.avgTotal !== null ? (
                      <span className="ml-2 text-xs text-ink-400">
                        {fn.bands.Advanced} adv · {fn.bands.Proficient} prof · {fn.bands.Developing} dev
                      </span>
                    ) : null}
                  </td>
                  <td className="table-td">
                    <div className="flex items-center gap-2">
                      <BandMiniBar bands={fn.bands} total={fn.attempts} />
                      <span className="text-[11px] text-ink-400">
                        {fn.attempts === 0 ? "no attempts" : `${fn.attempts} scored`}
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.functions.length === 0 ? (
          <div className="px-5 pb-5 text-sm text-ink-400">No functions match this filter.</div>
        ) : null}
      </div>

      <div className="card-pad mt-4">
        <h2 className="section-title">The five-dimension scoring model</h2>
        <p className="section-sub">
          No assessment vendor we researched scores token efficiency or execution time — this model is our design claim.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {DIMENSIONS.map((dimension) => (
            <div key={dimension} className="rounded-xl border border-ink-100 bg-ink-50/50 p-3.5">
              <div className="text-xs font-semibold text-ink-900">{DIMENSION_LABELS[dimension]}</div>
              <div className="mt-1.5 text-[11.5px] leading-relaxed text-ink-500">{DIMENSION_BLURBS[dimension]}</div>
            </div>
          ))}
        </div>
        <div className="mt-3 text-[11px] text-ink-400">
          Seeded attempt times and tokens are realistic fixtures; the weighted totals are computed by the live scoring engine.
        </div>
      </div>
    </div>
  );
}
