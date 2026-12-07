import Link from "next/link";
import {
  getLatestValidations,
  listFunctions,
  listQuestionSummaries,
  listQuestions,
} from "@/lib/repository";
import { checkReadiness } from "@/lib/readiness";
import { requireAdminIdentity } from "@/lib/auth/server";
import { bandOf } from "@/lib/scoring";
import { EmptyState, FilterLink, PageHeader, StatusStamp, SummaryBand, SummaryCell, TypeMark } from "@/components/ui";
import { ARCHIVED_STATE, statusMarkerClass } from "@/lib/vocabulary";
import { formatScore } from "@/lib/format";
import {
  describeQuestionLogFilters,
  hasQuestionLogFilters,
  parseQuestionLogFilters,
  questionLogFiltersWith,
  questionLogHref,
  QUESTION_LOG_TYPE_FACETS,
  questionTypeFilterLabel,
} from "@/lib/question-log";

export const dynamic = "force-dynamic";

export default async function QuestionLogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { organizationId } = await requireAdminIdentity();
  const functions = await listFunctions(organizationId);
  // The address bar is the source of truth: every facet is read from the query
  // string, unknown values degrade to "no constraint", and the filtered list is
  // resolved in the data layer rather than by shipping the bank to the client.
  const filters = parseQuestionLogFilters(params, {
    functionSlugs: functions.map((fn) => fn.slug),
  });
  const functionName = filters.functionSlug
    ? (functions.find((fn) => fn.slug === filters.functionSlug)?.name ?? null)
    : null;
  const filtered = hasQuestionLogFilters(filters);

  // One bounded query per facet set; readiness is loaded for the filtered Questions
  // in one more query so filtering never turns the column into an N+1.
  const summaries = await listQuestionSummaries(organizationId, filters);
  const filteredKeys = new Set(summaries.map((summary) => summary.key));
  const questions = (await listQuestions(organizationId)).filter((question) => filteredKeys.has(question.key));
  const latestValidations = await getLatestValidations(
    organizationId,
    questions.map((question) => question.id),
  );
  const readinessByKey = new Map(
    questions.map((question) => [
      question.key,
      checkReadiness(question, latestValidations.get(question.id) ?? null),
    ]),
  );

  const activeQuestions = questions.filter((question) => !question.archived);
  const readyCount = activeQuestions.filter(
    (question) => readinessByKey.get(question.key)?.status === "ready",
  ).length;
  const archivedCount = questions.filter((question) => question.archived).length;
  const attemptCount = summaries.reduce((sum, summary) => sum + summary.attempts, 0);
  const activeFilters = describeQuestionLogFilters(filters, functionName);

  return (
    <div>
      <PageHeader
        title="Question log"
        subtitle="Every question authored against a function. Config View is where a question is written and validated; Examinee View is the assessment exactly as an employee receives it."
        actions={
          <Link href="/admin/questions/new" className="btn btn-primary">
            New question
          </Link>
        }
      />

      <SummaryBand label="Question log summary" innerClassName="mt-10">
        <SummaryCell label="Active questions">{activeQuestions.length}</SummaryCell>
        <SummaryCell label="Ready, validation passed">
          {readyCount}
          <small>of {activeQuestions.length}</small>
        </SummaryCell>
        <SummaryCell label="Archived">{archivedCount}</SummaryCell>
        <SummaryCell label="Questions shown">{summaries.length}</SummaryCell>
      </SummaryBand>

      <section className="section scroll-mt-24" id="register" aria-labelledby="register-title">
        <div className="section-head">
          <div>
            <h2 id="register-title" className="section-title">
              Questions by function
            </h2>
            <p className="section-sub">A question can only be taken when its readiness gate is satisfied.</p>
          </div>
        </div>

        <nav aria-label="Question log filters" className="pb-5">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <span className="text-[13px] text-muted">Function</span>
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <FilterLink
                href={questionLogHref(questionLogFiltersWith(filters, { functionSlug: null }))}
                active={filters.functionSlug === null}
              >
                All functions
              </FilterLink>
              {functions.map((fn) => (
                <FilterLink
                  key={fn.slug}
                  href={questionLogHref(questionLogFiltersWith(filters, { functionSlug: fn.slug }))}
                  active={filters.functionSlug === fn.slug}
                >
                  {fn.name}
                </FilterLink>
              ))}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <span className="text-[13px] text-muted">Type</span>
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <FilterLink
                href={questionLogHref(questionLogFiltersWith(filters, { type: null }))}
                active={filters.type === null}
              >
                All types
              </FilterLink>
              {QUESTION_LOG_TYPE_FACETS.map((type) => (
                <FilterLink
                  key={type}
                  href={questionLogHref(questionLogFiltersWith(filters, { type }))}
                  active={filters.type === type}
                >
                  {questionTypeFilterLabel(type)}
                </FilterLink>
              ))}
            </div>
          </div>
          <form role="search" action="/admin/questions" method="get" className="mt-4 flex flex-wrap items-end gap-2">
            {filters.functionSlug !== null ? (
              <input type="hidden" name="function" value={filters.functionSlug} />
            ) : null}
            {filters.type !== null ? <input type="hidden" name="type" value={filters.type} /> : null}
            <div>
              <label className="label" htmlFor="question-log-keyword">
                Keyword
              </label>
              <input
                id="question-log-keyword"
                className="input mt-1 w-[260px] text-[13px]"
                type="search"
                name="q"
                defaultValue={filters.keyword}
                placeholder="Search title or question key"
                maxLength={200}
              />
            </div>
            <button type="submit" className="btn btn-secondary">
              Search
            </button>
            {filtered ? (
              <Link href="/admin/questions" className="btn btn-secondary">
                Clear filters
              </Link>
            ) : null}
          </form>
          {filtered ? (
            <p className="mt-3 text-[13px] text-muted">
              Showing {summaries.length} question{summaries.length === 1 ? "" : "s"} filtered by{" "}
              {activeFilters.join(" · ")}.
            </p>
          ) : null}
        </nav>

        {summaries.length > 0 ? (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Question</th>
                  <th className="hidden lg:table-cell">Function</th>
                  <th className="hidden w-[300px] lg:table-cell xl:w-[340px]">Readiness</th>
                  <th className="right hidden lg:table-cell">Attempts</th>
                  <th className="right hidden lg:table-cell">Avg total</th>
                  <th className="right hidden w-[220px] lg:table-cell">Actions</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((summary) => {
                  const readiness = readinessByKey.get(summary.key);
                  const ready = readiness?.status === "ready";
                  const stateDetail = ready ? (
                    <>
                      <span className="whitespace-nowrap">Validation stored ·</span>{" "}
                      <span className="whitespace-nowrap">pipeline present ·</span>{" "}
                      <span className="whitespace-nowrap">rubric covered</span>
                    </>
                  ) : (
                    readiness?.reason
                  );
                  const rowActions = (
                    <div className="flex flex-wrap items-baseline justify-start gap-x-4 gap-y-1 whitespace-nowrap lg:flex-nowrap lg:justify-end">
                      <Link href={`/admin/questions/${summary.key}/config`} className="row-action">
                        Config
                      </Link>
                      <Link href={`/admin/questions/${summary.key}/evidence`} className="row-action">
                        Evidence
                      </Link>
                      {ready ? (
                        <Link href={`/admin/questions/${summary.key}/examinee`} className="row-action">
                          Preview
                        </Link>
                      ) : (
                        <span className="row-action text-faint" title={readiness?.reason}>
                          Preview
                        </span>
                      )}
                    </div>
                  );
                  return (
                    <tr key={summary.key}>
                      <td>
                        <Link
                          href={`/admin/questions/${summary.key}/config`}
                          className="font-bold text-ink transition-colors hover:text-measure"
                        >
                          {summary.title}
                        </Link>
                        <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <TypeMark type={summary.type} multiSelect={summary.correctCount > 1} />
                          <span className="text-faint">·</span>
                          <span className="max-w-[200px] truncate text-[13px] text-faint sm:max-w-[300px]">{summary.key}</span>
                          {summary.archived ? (
                            <span className={statusMarkerClass(ARCHIVED_STATE.tone)}>{ARCHIVED_STATE.label}</span>
                          ) : null}
                        </div>
                        <div className="mt-2 lg:hidden">
                          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                            <span className="text-[13px] text-muted">{summary.functionName}</span>
                            <StatusStamp status={ready ? "ready" : "not_ready"} reason={readiness?.reason} />
                          </div>
                          <p className="mt-1 max-w-[52ch] text-[13px] leading-snug text-muted">{stateDetail}</p>
                          <p className="mt-1 text-[13px] text-muted">
                            {summary.attempts} attempts · {formatScore(summary.avgTotal ?? null)}
                            {summary.avgTotal !== null ? ` · ${bandOf(summary.avgTotal)}` : ""}
                          </p>
                          <div className="mt-2">{rowActions}</div>
                        </div>
                      </td>
                      <td className="hidden text-muted lg:table-cell">{summary.functionName}</td>
                      <td className="hidden lg:table-cell">
                        <StatusStamp status={ready ? "ready" : "not_ready"} reason={readiness?.reason} />
                        <p
                          className={`mt-1.5 max-w-[44ch] text-[13px] leading-snug ${
                            ready ? "text-faint" : "text-muted"
                          }`}
                        >
                          {stateDetail}
                        </p>
                      </td>
                      <td className="right num hidden lg:table-cell">{summary.attempts}</td>
                      <td className="right hidden lg:table-cell">
                        <span className="num font-bold text-ink">{formatScore(summary.avgTotal ?? null)}</span>
                        {summary.avgTotal !== null ? (
                          <span className="mt-0.5 block text-[13px] text-muted">{bandOf(summary.avgTotal)}</span>
                        ) : null}
                      </td>
                      <td className="right hidden lg:table-cell">{rowActions}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : filtered ? (
          <div>
            <EmptyState
              title="No questions match these filters"
              body={`No Question in the current scope matches ${activeFilters.join(" · ")}. Clear the filters or loosen one facet to see the rest of the bank.`}
            />
            <div className="mt-4">
              <Link href="/admin/questions" className="btn btn-secondary">
                Clear filters
              </Link>
            </div>
          </div>
        ) : (
          <EmptyState
            title="No questions in this function yet"
            body="A question starts as Not Ready. Create one, then configure its harness, Test Cases and Reference Answer in the workbench."
          />
        )}

        {summaries.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-muted">
            <span>
              {attemptCount} recorded attempts across the {summaries.length} question
              {summaries.length === 1 ? "" : "s"} shown
            </span>
            <span>Preview runs are never recorded</span>
          </div>
        ) : null}
      </section>

      <section className="section scroll-mt-24" id="reading" aria-labelledby="reading-title">
        <div className="section-head">
          <div>
            <h2 id="reading-title" className="section-title">
              Reading the log
            </h2>
            <p className="section-sub">What separates a validated question from one that merely exists.</p>
          </div>
        </div>
        <div className="panel">
          <div className="panel-body grid gap-x-10 gap-y-6 md:grid-cols-3">
            <div>
              <span className="status status-ready">Ready</span>
              <p className="mt-2 text-[14px] leading-relaxed text-muted">
                An open-ended question is Ready only when its configuration executes with a judgement for every rubric
                field, and its Reference Answer was executed with a judgement for every Rubric Field.
              </p>
            </div>
            <div>
              <span className="text-[14px] font-bold text-ink">Multiple choice</span>
              <p className="mt-2 text-[14px] leading-relaxed text-muted">
                Multiple choice questions need no pipeline: their answer key is the scoring logic, so they are Ready
                once the key and weights are configured.
              </p>
            </div>
            <div>
              <span className="text-[14px] font-bold text-ink">Attempts</span>
              <p className="mt-2 text-[14px] leading-relaxed text-muted">
                Admin preview runs are never recorded, so the dashboard measures only the seeded employee attempts.
                The Evaluate flow you experience in Preview is the real one.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
