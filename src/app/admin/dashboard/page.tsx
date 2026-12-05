import Link from "next/link";
import { FUNCTION_COLORS, buildDashboard } from "@/lib/analytics";
import { requireAdminIdentity } from "@/lib/auth/server";
import { getLatestValidation, listFunctions, listQuestions } from "@/lib/repository";
import { checkReadiness } from "@/lib/readiness";
import { bandOf } from "@/lib/scoring";
import {
  BandStamp,
  MeasureCell,
  MeasureStrip,
  PageHeader,
  SectionHeading,
  Stamp,
  StatusStamp,
  formatScore,
} from "@/components/ui";
import { BandMiniBar, DimensionMatrix, HistogramBands, HistogramChart, Legend } from "@/components/charts";
import { DEFAULT_WEIGHTS, DIMENSIONS, DIMENSION_LABELS, QUESTION_TYPE_LABELS } from "@/lib/types";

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

      <div className="grid gap-6 xl:grid-cols-[196px_minmax(0,1fr)] xl:gap-8">
        <nav className="hidden xl:block" aria-label="Page sections">
          <div className="sticky top-20 space-y-4">
            <section className="plate">
              <div className="border-b border-rule px-3 py-2.5">
                <span className="figure-ref !mb-0">On this page</span>
              </div>
              <nav className="divide-y divide-rule">
                {[
                  ["#figure-01", "Fig. 01 Weighted total"],
                  ["#table-01", "Table 01 Function record"],
                  ["#table-02", "Table 02 Question record"],
                  ["#figure-02", "Fig. 02 Dimension profile"],
                  ["#figure-03", "Fig. 03 Five-dimension model"],
                ].map(([href, label], index) => (
                  <a
                    key={href}
                    href={href}
                    className="flex items-baseline justify-between gap-2 px-3 py-2 text-[12px] text-graphite transition-colors hover:bg-paper hover:text-ink"
                  >
                    <span>{label}</span>
                    <span className="font-mono text-[11px] tabular-nums text-faint">{String(index + 1).padStart(2, "0")}</span>
                  </a>
                ))}
              </nav>
            </section>
          </div>
        </nav>
        <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pb-4">
        <span className="font-mono text-[11px] uppercase tracking-[0.09em] text-muted">Scope</span>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <Link
            href="/admin/dashboard"
            aria-current={filter === null ? "page" : undefined}
            className={
              filter === null
                ? "border-b-2 border-measure pb-1 text-[13px] font-medium text-ink"
                : "border-b-2 border-transparent pb-1 text-[13px] font-medium text-muted transition-colors hover:text-ink"
            }
          >
            All functions
          </Link>
          {allFunctions.map((fn) => {
            const active = filter === fn.slug;
            return (
              <Link
                key={fn.slug}
                href={`/admin/dashboard?function=${fn.slug}`}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? "inline-flex items-center gap-1.5 border-b-2 border-measure pb-1 text-[13px] font-medium text-ink"
                    : "inline-flex items-center gap-1.5 border-b-2 border-transparent pb-1 text-[13px] font-medium text-muted transition-colors hover:text-ink"
                }
              >
                <span className="swatch" style={{ backgroundColor: colors[fn.slug] }} />
                {fn.name}
              </Link>
            );
          })}
        </div>
        <span className="ml-auto hidden font-mono text-[11px] uppercase tracking-[0.08em] text-faint lg:block">
          Filter applies to figure 01, table 01, table 02 and figure 02
        </span>
      </div>

      <section aria-label="Measurement">
      <div className="group-head">
        <span className="group-label">Measurement</span>
        <span className="group-rule" />
        <span className="group-note">weighted totals across the programme</span>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-12">
        <section className="min-w-0 scroll-mt-24 xl:col-span-8" id="figure-01" aria-labelledby="figure-01">
          <div className="plate-focus">
            <div className="plate-head">
              <SectionHeading
                figure="Fig. 01"
                title="Weighted total, by function"
                subtitle="Attempts bucketed by weighted total in 20-point bands. Band limits are drawn at 60 and 80."
              />
              <Legend functions={data.functions} colors={colors} />
            </div>
            <div className="plate-body">
              <div>
                <div className="min-w-0">
                  <div className="sm:hidden">
                    <HistogramBands bins={data.histogram} functions={data.functions} colors={colors} />
                  </div>
                  <div className="hidden sm:block">
                    <HistogramChart bins={data.histogram} functions={data.functions} colors={colors} />
                  </div>
                </div>
                <div className="mt-5 border-t border-rule pt-3">
                  <span className="figure-ref">Reading</span>
                  <ul className="mt-1 grid gap-x-10 gap-y-2 sm:grid-cols-2">
                    <li className="text-[12px] leading-relaxed text-muted">
                      <span className="mr-1 inline-block h-[6px] w-[6px] align-middle" style={{ background: "var(--measure)" }} />
                      {topBand} of {totalAttempts} attempts land in the <span className="text-ink">80–100</span> band.
                    </li>
                    <li className="text-[12px] leading-relaxed text-muted">
                      {belowForty > 0 ? `${belowForty} attempts score below 40; ` : "No attempt scores below 40; "}
                      {lowest ? (
                        <>
                          the lowest function average is <span className="text-ink">{lowest.name}</span>, at{" "}
                          {formatScore(lowest.avgTotal)}.
                        </>
                      ) : null}
                    </li>
                    {highest ? (
                      <li className="text-[12px] leading-relaxed text-muted">
                        <span className="text-ink">{highest.name}</span> carries the highest function average at{" "}
                        {formatScore(highest.avgTotal)}.
                      </li>
                    ) : null}
                    {silentFunctions.length > 0 ? (
                      <li className="text-[12px] leading-relaxed text-muted">
                        {silentFunctions.map((fn) => fn.name).join(", ")} {silentFunctions.length === 1 ? "has" : "have"}{" "}
                        no attempts yet.
                      </li>
                    ) : null}
                  </ul>
                </div>
              </div>
            </div>
            <div className="plate-foot">
              <p className="figure-caption !mt-0 max-w-[64ch]">
                n = {totalAttempts} attempts · {data.functions.length} function
                {data.functions.length === 1 ? "" : "s"} · band limits 60 / 80 · seeded fixture scores computed by the
                live engine
              </p>
            </div>
          </div>
        </section>

        <aside className="min-w-0 xl:col-span-4">
          <div className="panel">
            <div className="plate-head">
              <SectionHeading
                title="Readiness gate"
                subtitle="A question is takeable only when its pipeline validation passes for the current configuration."
              />
              <div className="shrink-0">
                <Stamp tone={readyCount === activeQuestions.length ? "ready" : "pending"}>
                  {readyCount} of {activeQuestions.length} ready
                </Stamp>
              </div>
            </div>
            <div className="plate-body !py-3">
              <ul className="divide-y divide-rule">
                {readiness.map(({ question, state }) => (
                  <li key={question.key} className="py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-3">
                      <Link
                        href={`/admin/questions/${question.key}/config`}
                        className="strong-link text-[12.5px] leading-snug"
                      >
                        {question.title}
                      </Link>
                      <StatusStamp status={state.status} reason={state.reason} />
                    </div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="shrink-0 font-mono text-[11px] uppercase tracking-[0.07em] text-faint">
                        {question.functionName}
                      </span>
                      {state.status !== "ready" ? (
                        <span className="line-clamp-1 text-[12px] leading-snug text-muted" title={state.reason}>
                          {state.reason}
                        </span>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="plate-foot">
              <Link href="/admin/questions" className="btn-link">
                Open the question log
              </Link>
              <span className="margin-note hidden sm:block">{activeQuestions.length} active</span>
            </div>
          </div>
        </aside>
      </div>

      <div className="mt-6">
        <MeasureStrip variant="five">
          <MeasureCell label="Attempts analysed" value={data.kpis.attempts} hint="scored attempts only" />
          <MeasureCell
            label="Not assessed"
            value={data.kpis.awaitingAssessment}
            hint="no-instrument Conversation Attempts · unscored by design"
          />
          <MeasureCell
            label="Average weighted total"
            value={data.kpis.avgTotal === null ? "—" : formatScore(data.kpis.avgTotal)}
            unit="/ 100"
            hint={<BandStamp band={averageBand} />}
          />
          <MeasureCell
            label="Employees assessed"
            value={`${data.kpis.assessed}/${data.kpis.employees}`}
            hint="in scope"
          />
          <MeasureCell
            label="Ready questions"
            value={`${readyCount}/${activeQuestions.length}`}
            hint="pipeline validated"
          />
        </MeasureStrip>
      </div>
      </section>

      <section aria-label="Record" className="mt-12">
        <div className="group-head">
          <span className="group-label">Record</span>
          <span className="group-rule" />
          <span className="group-note">participation and dimension profile</span>
        </div>
      <div className="space-y-6">
      <section className="scroll-mt-24" id="table-01" aria-labelledby="table-01">
        <div className="plate">
          <div className="plate-head">
            <SectionHeading
              figure="Table 01"
              title="Function record"
              subtitle="Participation and proficiency mix per function."
            />
            <div className="legend">
              <span className="legend-item">
                <span className="swatch" style={{ backgroundColor: "var(--pending)" }} /> Developing
              </span>
              <span className="legend-item">
                <span className="swatch" style={{ backgroundColor: "var(--measure)" }} /> Proficient
              </span>
              <span className="legend-item">
                <span className="swatch" style={{ backgroundColor: "var(--ready)" }} /> Advanced
              </span>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Function</th>
                  <th className="hidden text-right sm:table-cell">Employees</th>
                  <th className="hidden text-right sm:table-cell">Assessed</th>
                  <th className="text-right">Attempts</th>
                  <th className="text-right">Awaiting</th>
                  <th className="hidden text-right md:table-cell">Avg final score</th>
                  <th className="text-right">Avg weighted total</th>
                  <th className="hidden w-[240px] md:table-cell">Proficiency mix</th>
                </tr>
              </thead>
              <tbody>
                {data.functions.map((fn) => (
                  <tr key={fn.slug}>
                    <td>
                      <span className="inline-flex items-center gap-2 font-medium text-ink">
                        <span className="swatch" style={{ backgroundColor: colors[fn.slug] }} />
                        {fn.name}
                      </span>
                    </td>
                    <td className="num hidden text-right sm:table-cell">{fn.employees}</td>
                    <td className="num hidden text-right sm:table-cell">{fn.assessed}</td>
                    <td className="num text-right">{fn.attempts}</td>
                    <td className="num text-right">
                      {fn.awaitingAttempts > 0 ? (
                        <span title="Conversation Attempts awaiting the deferred assessment framework">
                          {fn.awaitingAttempts}
                        </span>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                    <td className="num hidden text-right md:table-cell">
                      {fn.avgFinalScore === null ? <span className="text-faint">—</span> : formatScore(fn.avgFinalScore)}
                    </td>
                    <td className="text-right">
                      <span className="num font-medium">{fn.avgTotal === null ? "—" : formatScore(fn.avgTotal)}</span>
                      {fn.avgTotal !== null ? (
                        <span className="ml-2 hidden font-mono text-[11px] uppercase tracking-[0.06em] text-faint sm:inline">
                          {fn.bands.Advanced} adv · {fn.bands.Proficient} prof · {fn.bands.Developing} dev
                        </span>
                      ) : null}
                    </td>
                    <td className="hidden md:table-cell">
                      <div className="flex items-center gap-3">
                        <BandMiniBar bands={fn.bands} total={fn.attempts} />
                        <span className="shrink-0 font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
                          {fn.attempts === 0 ? "no attempts" : `${fn.attempts} scored`}
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="plate-foot">
            <p className="figure-caption !mt-0 max-w-[64ch]">
              {data.kpis.attempts} scored Attempts across {inScope} function{inScope === 1 ? "" : "s"} ·{" "}
              {data.kpis.awaitingAssessment} no-instrument Conversation Attempt
              {data.kpis.awaitingAssessment === 1 ? "" : "s"} not assessed and excluded from every band and score
              distribution.
            </p>
          </div>
          {data.functions.length === 0 ? (
            <div className="plate-body">
              <p className="text-[13px] text-muted">No functions match this filter.</p>
            </div>
          ) : null}
        </div>
      </section>

      <section className="scroll-mt-24" id="table-02" aria-labelledby="table-02">
        <div className="plate">
          <div className="plate-head">
            <SectionHeading
              figure="Table 02"
              title="Question record"
              subtitle="Attempt counts, derived Final Scores, proficiency bands and recorded Agent Under Test tokens per Question. Instrumented Conversations join the scored analytics; a Question with no instrument stays not assessed and is never banded."
            />
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Question</th>
                  <th className="hidden lg:table-cell">Function</th>
                  <th className="text-right">Attempts</th>
                  <th className="hidden text-right sm:table-cell">Scored</th>
                  <th className="hidden text-right sm:table-cell" title="instrumented Conversations awaiting the judge">Scoring</th>
                  <th className="hidden text-right sm:table-cell" title="judging terminally failed">Failed</th>
                  <th className="text-right" title="no-instrument Conversation Attempts, unscored by design">Not assessed</th>
                  <th className="hidden text-right md:table-cell">Avg final score</th>
                  <th className="hidden w-[220px] md:table-cell">Final-score bands</th>
                  <th className="hidden text-right lg:table-cell">Agent tokens</th>
                </tr>
              </thead>
              <tbody>
                {data.questionUsage.map((row) => (
                  <tr key={row.questionKey}>
                    <td>
                      <span className="block font-medium text-ink">{row.questionTitle}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
                          {QUESTION_TYPE_LABELS[row.type]}
                        </span>
                        <span className="font-mono text-[11px] text-faint">{row.questionKey}</span>
                        {row.archived ? <Stamp tone="neutral">Archived</Stamp> : null}
                      </span>
                    </td>
                    <td className="hidden text-[12px] text-muted lg:table-cell">{row.functionName}</td>
                    <td className="num text-right">{row.attempts}</td>
                    <td className="num hidden text-right sm:table-cell">{row.scoredAttempts}</td>
                    <td className="num hidden text-right sm:table-cell">
                      {row.scoringAttempts > 0 ? row.scoringAttempts : <span className="text-faint">—</span>}
                    </td>
                    <td className="num hidden text-right sm:table-cell">
                      {row.failedAttempts > 0 ? row.failedAttempts : <span className="text-faint">—</span>}
                    </td>
                    <td className="num text-right">
                      {row.awaitingAttempts > 0 ? row.awaitingAttempts : <span className="text-faint">—</span>}
                    </td>
                    <td className="num hidden text-right md:table-cell">
                      {row.avgFinalScore === null ? <span className="text-faint">—</span> : formatScore(row.avgFinalScore)}
                    </td>
                    <td className="hidden md:table-cell">
                      <div className="flex items-center gap-3">
                        <BandMiniBar bands={row.finalScoreBands} total={row.finalScoreCount} />
                        <span className="shrink-0 font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
                          {row.finalScoreCount === 0 ? "unscored" : `${row.finalScoreCount} final`}
                        </span>
                      </div>
                    </td>
                    <td className="num hidden text-right lg:table-cell">{row.tokens.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="plate-foot">
            <p className="figure-caption !mt-0 max-w-[68ch]">
              n = {data.kpis.attempts} scored Attempts · {data.kpis.awaitingAssessment} not assessed · token usage
              counts recorded Agent Under Test tokens for examinee Sessions only, so Preview Sessions are
              excluded and abandoned examinee work still counts.
            </p>
          </div>
        </div>
      </section>

      <section className="scroll-mt-24" id="figure-02" aria-labelledby="figure-02">
        <div className="plate">
          <div className="plate-head">
            <SectionHeading
              figure="Fig. 02"
              title="Dimension profile"
              subtitle="Average dimension score per function, with the 60 / 80 band limits marked in each cell."
            />
          </div>
          <DimensionMatrix rows={data.dimensionAverages} functions={data.functions} colors={colors} />
        </div>
      </section>
      </div>
      </section>

      <section aria-label="Method" className="mt-12">
        <div className="group-head">
          <span className="group-label">Method</span>
          <span className="group-rule" />
          <span className="group-note">how a score is built</span>
        </div>
      <section className="scroll-mt-24" id="figure-03" aria-labelledby="figure-03">
        <div className="panel">
          <div className="plate-head">
            <SectionHeading
              figure="Fig. 03"
              title="The five-dimension model"
              subtitle="The scoring claim: five independent measurements per attempt, weighted per question."
            />
            <span className="stamp stamp-measure">Design claim</span>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="w-[180px]">Dimension</th>
                  <th>What it measures</th>
                  <th className="hidden w-[130px] md:table-cell">Applies to</th>
                  <th className="hidden w-[130px] text-right lg:table-cell">Open-ended weight</th>
                  <th className="hidden w-[140px] text-right lg:table-cell">Multiple choice weight</th>
                </tr>
              </thead>
              <tbody>
                {DIMENSIONS.map((dimension) => (
                  <tr key={dimension}>
                    <td className="font-medium text-ink">{DIMENSION_LABELS[dimension]}</td>
                    <td className="max-w-[52ch] text-[12.5px] leading-relaxed text-muted">
                      {DIMENSION_BLURBS[dimension]}
                    </td>
                    <td className="hidden font-mono text-[11px] uppercase tracking-[0.06em] text-muted md:table-cell">
                      {DIMENSION_APPLIES[dimension]}
                    </td>
                    <td className="num hidden text-right lg:table-cell">{DEFAULT_WEIGHTS.open_ended[dimension]}%</td>
                    <td className="num hidden text-right lg:table-cell">{DEFAULT_WEIGHTS.multiple_choice[dimension]}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="plate-foot">
            <p className="max-w-[62ch] text-[12px] leading-relaxed text-muted">
              No assessment vendor we researched scores token efficiency or execution time — this model is the
              product&apos;s design claim. Weights are admin-editable per question and must sum to 100 over the
              applicable dimensions.
            </p>
          </div>
        </div>
      </section>
      </section>
        </div>
      </div>
    </div>
  );
}
