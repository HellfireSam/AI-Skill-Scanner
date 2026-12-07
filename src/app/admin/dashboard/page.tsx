import Link from "next/link";
import { FUNCTION_COLORS, buildDashboard } from "@/lib/analytics";
import { requireAdminIdentity } from "@/lib/auth/server";
import { getLatestValidation, listFunctions, listQuestions } from "@/lib/repository";
import { checkReadiness } from "@/lib/readiness";
import { bandOf } from "@/lib/scoring";
import { EmptyState, FilterLink, PageHeader, Stamp, StatusStamp, SummaryBand, SummaryCell } from "@/components/ui";
import { BandMiniBar, DimensionMatrix } from "@/components/charts";
import { DEFAULT_WEIGHTS, DIMENSIONS, DIMENSION_LABELS, QUESTION_TYPE_LABELS } from "@/lib/types";
import { formatScore } from "@/lib/format";

export const dynamic = "force-dynamic";

const DIMENSION_BLURBS: Record<string, string> = {
  output: "The agent's output, field by field, judged against the question's rubric by an LLM judge.",
  prompt: "The prompt itself: whether it carries the key prompt elements, 0 or 1 each.",
  token_efficiency: "Agent tokens consumed against the question's token budget.",
  time_spent: "Time the examinee used against the question's limit.",
  execution_time: "Agent wall-clock against the question's execution budget.",
};

const DIMENSION_APPLIES: Record<string, string> = {
  output: "Both types",
  prompt: "Open-ended",
  token_efficiency: "Open-ended",
  time_spent: "Both types",
  execution_time: "Open-ended",
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawFilter = Array.isArray(params.function) ? params.function[0] : params.function;
  const { organizationId } = await requireAdminIdentity();
  const allFunctions = await listFunctions(organizationId);
  const filter = rawFilter && allFunctions.some((fn) => fn.slug === rawFilter) ? rawFilter : null;
  const data = await buildDashboard(organizationId, filter);
  const colors: Record<string, string> = {};
  allFunctions.forEach((fn, index) => {
    colors[fn.slug] = FUNCTION_COLORS[index % FUNCTION_COLORS.length];
  });

  const questions = await listQuestions(organizationId);
  const activeQuestions = questions.filter((question) => !question.archived);
  const readiness = await Promise.all(
    activeQuestions.map(async (question) => ({
      question,
      state: checkReadiness(question, await getLatestValidation(organizationId, question.id)),
    })),
  );
  const readyCount = readiness.filter((entry) => entry.state.status === "ready").length;
  const averageBand = bandOf(data.kpis.avgTotal);
  const inScope = data.functions.length;
  const totalAttempts = data.kpis.attempts;

  const scoredFunctions = data.functions
    .filter((fn) => fn.avgTotal !== null)
    .slice()
    .sort((a, b) => (b.avgTotal ?? 0) - (a.avgTotal ?? 0));
  const highest = scoredFunctions[0] ?? null;
  const lowest = scoredFunctions[scoredFunctions.length - 1] ?? null;
  const topBand = data.histogram[data.histogram.length - 1]?.total ?? 0;
  const belowForty = (data.histogram[0]?.total ?? 0) + (data.histogram[1]?.total ?? 0);
  const silentFunctions = data.functions.filter((fn) => fn.attempts === 0);

  return (
    <div>
      <PageHeader
        title="Programme measurement"
        subtitle="Every scored attempt in the seeded programme, scored by the same engine that runs live, plus the Conversation Attempts awaiting assessment. Each number opens onto the question, rubric and validation that produced it."
        actions={
          <>
            <Link href="/admin/questions/new" className="btn btn-primary">
              New question
            </Link>
            <Link href="/admin/questions" className="btn btn-secondary">
              Question log
            </Link>
          </>
        }
      />

      <SummaryBand
        label="Programme summary"
        innerClassName="mt-10 grid-cols-2 lg:grid-cols-4"
      >
        <SummaryCell label={`Attempts analysed, scored · ${data.kpis.awaitingAssessment} not assessed`}>
          {data.kpis.attempts}
        </SummaryCell>
        <SummaryCell label={`Average weighted total${averageBand ? ` · ${averageBand}` : ""}`}>
          {data.kpis.avgTotal === null ? "—" : formatScore(data.kpis.avgTotal)}
          <small>/ 100</small>
        </SummaryCell>
        <SummaryCell label="Employees assessed, in scope">
          {data.kpis.assessed}
          <small>of {data.kpis.employees}</small>
        </SummaryCell>
        <SummaryCell label="Questions ready, validation passed">
          {readyCount}
          <small>of {activeQuestions.length}</small>
        </SummaryCell>
      </SummaryBand>

      <div className="mt-7 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3">
        <nav aria-label="Function scope" className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
          <span className="text-[13px] font-bold text-ink">Scope</span>
          <FilterLink href="/admin/dashboard" active={filter === null}>
            All functions
          </FilterLink>
          {allFunctions.map((fn) => (
            <FilterLink key={fn.slug} href={`/admin/dashboard?function=${fn.slug}`} active={filter === fn.slug}>
              <span className="mr-2 inline-block">
                <span className="swatch" style={{ backgroundColor: colors[fn.slug] }} />
              </span>
              {fn.name}
            </FilterLink>
          ))}
        </nav>
        <p className="text-[13px] text-faint">
          Filter applies to the chart, both records and the dimension profile.
        </p>
      </div>

      <section className="split section" id="figure-01" aria-labelledby="measurement-title">
        <div className="panel">
          <div className="panel-head">
            <div>
              <h2 id="measurement-title" className="section-title">
                Weighted total by function
              </h2>
              <p className="section-sub">
                Average weighted total per function across scored attempts. Band limits are drawn at 60 and 80.
              </p>
            </div>
          </div>
          <div className="panel-body">
            <ul className="chart">
              {data.functions.map((fn) => (
                <li
                  key={fn.slug}
                  className="chart-row grid-cols-[88px_minmax(0,1fr)_100px] gap-x-3 sm:grid-cols-[110px_minmax(0,1fr)_104px] sm:gap-x-[18px]"
                >
                  <div className="chart-name">
                    <span className="swatch" style={{ backgroundColor: colors[fn.slug] }} />
                    {fn.name}
                  </div>
                  <div className="chart-track">
                    <span className="chart-cut" style={{ left: "60%" }} aria-hidden="true" />
                    <span className="chart-cut" style={{ left: "80%" }} aria-hidden="true" />
                    {fn.avgTotal !== null ? (
                      <span
                        className="chart-bar"
                        style={{
                          width: `${Math.min(Math.max(fn.avgTotal, 0), 100)}%`,
                          backgroundColor: colors[fn.slug],
                        }}
                      />
                    ) : null}
                  </div>
                  <div className="chart-value">
                    {fn.avgTotal === null ? (
                      <span>No attempts yet</span>
                    ) : (
                      <>
                        {formatScore(fn.avgTotal)} <span>· n {fn.attempts}</span>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            <div className="chart-legend">
              <span>
                n = {totalAttempts} scored attempts · {data.functions.length} function
                {data.functions.length === 1 ? "" : "s"} · band limits 60 / 80
              </span>
              <span>Seeded fixture scores, computed by the live engine</span>
            </div>

            <div className="mt-6 border-t border-hairline pt-4">
              <h3 className="text-[13px] font-bold text-ink">Reading</h3>
              <ul className="mt-2 grid gap-x-10 gap-y-2 sm:grid-cols-2">
                <li className="text-[13px] leading-relaxed text-muted">
                  {topBand} of {totalAttempts} attempts land in the 80–100 band.
                </li>
                <li className="text-[13px] leading-relaxed text-muted">
                  {belowForty > 0 ? `${belowForty} attempts score below 40; ` : "No attempt scores below 40; "}
                  {lowest ? (
                    <>
                      the lowest function average is <span className="text-ink">{lowest.name}</span>, at{" "}
                      {formatScore(lowest.avgTotal)}.
                    </>
                  ) : null}
                </li>
                {highest ? (
                  <li className="text-[13px] leading-relaxed text-muted">
                    <span className="text-ink">{highest.name}</span> carries the highest function average at{" "}
                    {formatScore(highest.avgTotal)}.
                  </li>
                ) : null}
                {silentFunctions.length > 0 ? (
                  <li className="text-[13px] leading-relaxed text-muted">
                    {silentFunctions.map((fn) => fn.name).join(", ")} {silentFunctions.length === 1 ? "has" : "have"} no
                    attempts yet.
                  </li>
                ) : null}
              </ul>
            </div>
          </div>
        </div>

        <aside className="panel" aria-labelledby="gate-title">
          <div className="panel-head">
            <h2 id="gate-title" className="section-title">
                Readiness gate
              </h2>
            <div className="shrink-0">
              <Stamp tone={readyCount === activeQuestions.length ? "ready" : "pending"}>
                {readyCount} of {activeQuestions.length} ready
              </Stamp>
            </div>
          </div>
          <div className="panel-body">
            <p className="mb-4 text-[14px] leading-relaxed text-muted">
              A question is takeable only when its pipeline validation passes for the current configuration.
            </p>
            <ul className="border-t border-hairline">
              {readiness.map(({ question, state }) => (
                <li key={question.key} className="border-b border-hairline py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <Link
                      href={`/admin/questions/${question.key}/config`}
                      className="strong-link text-[14px] leading-snug"
                    >
                      {question.title}
                    </Link>
                    <StatusStamp status={state.status} reason={state.reason} />
                  </div>
                  <span className="block text-[13px] text-muted">{question.functionName}</span>
                  {state.status !== "ready" ? (
                    <p className="mt-1 text-[13px] leading-snug text-muted" title={state.reason}>
                      {state.reason}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
            <div className="mt-4 flex flex-wrap items-baseline justify-between gap-3">
              <Link href="/admin/questions" className="row-action">
                Open the question log
              </Link>
              <span className="text-[13px] text-faint">{activeQuestions.length} active</span>
            </div>
          </div>
        </aside>
      </section>

      <section className="section" id="table-01" aria-labelledby="function-record-title">
        <div className="section-head">
          <div>
            <h2 id="function-record-title">Function record</h2>
            <p className="section-sub">Participation and proficiency mix per function.</p>
          </div>
          <div className="legend">
            <span className="legend-item">
              <span className="swatch" style={{ backgroundColor: "var(--series-1)" }} /> Advanced
            </span>
            <span className="legend-item">
              <span className="swatch" style={{ backgroundColor: "var(--series-2)" }} /> Proficient
            </span>
            <span className="legend-item">
              <span className="swatch" style={{ backgroundColor: "var(--series-3)" }} /> Developing
            </span>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data min-w-[840px]">
            <thead>
              <tr>
                <th>Function</th>
                <th className="right">Employees</th>
                <th className="right">Assessed</th>
                <th className="right">Attempts</th>
                <th className="right">Awaiting</th>
                <th className="right">Avg final score</th>
                <th className="right">Avg weighted total</th>
                <th className="w-[190px]">Proficiency mix</th>
              </tr>
            </thead>
            <tbody>
              {data.functions.map((fn) => (
                <tr key={fn.slug}>
                  <td>
                    <span className="inline-flex items-center gap-2 font-bold text-ink">
                      <span className="swatch" style={{ backgroundColor: colors[fn.slug] }} />
                      {fn.name}
                    </span>
                  </td>
                  <td className="num right">{fn.employees}</td>
                  <td className="num right">{fn.assessed}</td>
                  <td className="num right">{fn.attempts}</td>
                  <td className="num right">
                    {fn.awaitingAttempts > 0 ? (
                      <span title="Conversation Attempts awaiting the deferred assessment framework">
                        {fn.awaitingAttempts}
                      </span>
                    ) : (
                      <span className="text-faint">—</span>
                    )}
                  </td>
                  <td className="num right">
                    {fn.avgFinalScore === null ? <span className="text-faint">—</span> : formatScore(fn.avgFinalScore)}
                  </td>
                  <td className="num right font-bold">{fn.avgTotal === null ? "—" : formatScore(fn.avgTotal)}</td>
                  <td>
                    <div className="w-[190px]">
                      <BandMiniBar bands={fn.bands} total={fn.attempts} />
                      {fn.attempts > 0 ? (
                        <span className="mt-1 block text-[13px] leading-snug text-faint">
                          {fn.bands.Advanced} advanced · {fn.bands.Proficient} proficient · {fn.bands.Developing}{" "}
                          developing
                        </span>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 max-w-[68ch] text-[13px] leading-relaxed text-muted">
          {data.kpis.attempts} scored Attempts across {inScope} function{inScope === 1 ? "" : "s"} ·{" "}
          {data.kpis.awaitingAssessment} no-instrument Conversation Attempt
          {data.kpis.awaitingAssessment === 1 ? "" : "s"} not assessed and excluded from every band and score
          distribution.
        </p>
        {data.functions.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              title="No functions match this filter."
              body="No Function is in scope for this view, so there is no participation or proficiency mix to show."
            />
          </div>
        ) : null}
      </section>

      <section className="section" id="table-02" aria-labelledby="question-record-title">
        <div className="section-head">
          <div>
            <h2 id="question-record-title">Question record</h2>
            <p className="section-sub">
              Attempt counts, derived Final Scores, proficiency bands and recorded Agent Under Test tokens per
              Question. Instrumented Conversations join the scored analytics; a Question with no instrument stays
              not assessed and is never banded.
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data min-w-[1040px]">
            <thead>
              <tr>
                <th>Question</th>
                <th>Function</th>
                <th className="right">Attempts</th>
                <th className="right">Scored</th>
                <th className="right" title="instrumented Conversations awaiting the judge">
                  Scoring
                </th>
                <th className="right" title="judging terminally failed">
                  Failed
                </th>
                <th className="right" title="no-instrument Conversation Attempts, not assessed by design">
                  Not assessed
                </th>
                <th className="right">Avg final score</th>
                <th className="w-[210px]">Final-score bands</th>
                <th className="right">Agent tokens</th>
              </tr>
            </thead>
            <tbody>
              {data.questionUsage.map((row) => (
                <tr key={row.questionKey}>
                  <td>
                    <span className="block font-bold text-ink">{row.questionTitle}</span>
                    <span className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13px] text-faint">
                      <span>{QUESTION_TYPE_LABELS[row.type]}</span>
                      {row.archived ? <span className="status status-pending">Archived</span> : null}
                    </span>
                    <span className="block text-[13px] text-faint">{row.questionKey}</span>
                  </td>
                  <td className="text-muted">{row.functionName}</td>
                  <td className="num right">{row.attempts}</td>
                  <td className="num right">{row.scoredAttempts}</td>
                  <td className="num right">
                    {row.scoringAttempts > 0 ? row.scoringAttempts : <span className="text-faint">—</span>}
                  </td>
                  <td className="num right">
                    {row.failedAttempts > 0 ? row.failedAttempts : <span className="text-faint">—</span>}
                  </td>
                  <td className="num right">
                    {row.awaitingAttempts > 0 ? row.awaitingAttempts : <span className="text-faint">—</span>}
                  </td>
                  <td className="num right">
                    {row.avgFinalScore === null ? <span className="text-faint">—</span> : formatScore(row.avgFinalScore)}
                  </td>
                  <td>
                    <div className="flex items-center gap-3">
                      <BandMiniBar bands={row.finalScoreBands} total={row.finalScoreCount} />
                      <span className="shrink-0 text-[13px] text-faint">
                        {row.finalScoreCount === 0 ? "not assessed" : `${row.finalScoreCount} final`}
                      </span>
                    </div>
                  </td>
                  <td className="num right">{row.tokens.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 max-w-[72ch] text-[13px] leading-relaxed text-muted">
          n = {data.kpis.attempts} scored Attempts · {data.kpis.awaitingAssessment} not assessed · token usage counts
          recorded Agent Under Test tokens for examinee Sessions only, so Preview Sessions are excluded and abandoned
          examinee work still counts.
        </p>
      </section>

      <section className="section" id="figure-02" aria-labelledby="dimension-profile-title">
        <div className="section-head">
          <div>
            <h2 id="dimension-profile-title">Dimension profile</h2>
            <p className="section-sub">
              Average dimension score per function, with the 60 / 80 band limits marked in each cell.
            </p>
          </div>
        </div>
        <DimensionMatrix rows={data.dimensionAverages} functions={data.functions} colors={colors} />
      </section>

      <section className="section" id="figure-03" aria-labelledby="model-title">
        <div className="section-head">
          <div>
            <h2 id="model-title">The five-dimension model</h2>
            <p className="section-sub">
              The scoring claim: five independent measurements per attempt, weighted per question.
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data min-w-[800px]">
            <thead>
              <tr>
                <th className="w-[180px]">Dimension</th>
                <th>What it measures</th>
                <th className="w-[130px]">Applies to</th>
                <th className="right w-[150px]">Open-ended weight</th>
                <th className="right w-[160px]">Multiple choice weight</th>
              </tr>
            </thead>
            <tbody>
              {DIMENSIONS.map((dimension) => (
                <tr key={dimension}>
                  <td className="font-bold text-ink">{DIMENSION_LABELS[dimension]}</td>
                  <td className="max-w-[52ch] text-muted">{DIMENSION_BLURBS[dimension]}</td>
                  <td className="text-[13px] text-muted">{DIMENSION_APPLIES[dimension]}</td>
                  <td className="num right">{DEFAULT_WEIGHTS.open_ended[dimension]}%</td>
                  <td className="num right">{DEFAULT_WEIGHTS.multiple_choice[dimension]}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 max-w-[68ch] text-[13px] leading-relaxed text-muted">
          No assessment vendor we researched scores token efficiency or execution time — this model is the product&apos;s
          design claim. Weights are admin-editable per question and must sum to 100 over the applicable dimensions.
        </p>
      </section>
    </div>
  );
}
