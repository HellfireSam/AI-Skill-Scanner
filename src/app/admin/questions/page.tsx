import Link from "next/link";
import {
  getLatestValidations,
  listFunctions,
  listQuestionSummaries,
  listQuestions,
} from "@/lib/repository";
import { assessmentContextsForQuestions, questionDeliveryFunctionLabel } from "@/lib/assessment-delivery";
import { checkReadiness, previewMaterialValid } from "@/lib/readiness";
import { requireAdminIdentity } from "@/lib/auth/server";
import { EmptyState, FilterLink, PageHeader, StatusStamp } from "@/components/ui";
import { ARCHIVED_STATE, statusMarkerClass } from "@/lib/vocabulary";
import { QUESTION_TYPE_LABELS } from "@/lib/types";
import { formatScore } from "@/lib/format";
import {
  describeQuestionLogFilters,
  hasQuestionLogFilters,
  parseQuestionLogFilters,
  questionLogFiltersWith,
  questionLogHref,
  QUESTION_LOG_SEARCH_PLACEHOLDER,
  QUESTION_LOG_TYPE_FACETS,
  questionTypeFilterLabel,
} from "@/lib/question-log";

export const dynamic = "force-dynamic";

/**
 * The Question log (#184): one flat table with Question, Question type, Function,
 * Status, Attempts, Avg score and three main action headers. The filters sit
 * directly under the page rule — no summary band and no section heading — and the
 * Question key stays out of the row while the search keeps matching it.
 */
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
  const questions = await listQuestions(organizationId, filters);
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
  // One preview gate for every surface (#346): material-valid, not Ready. Ready
  // gates employees only; a not-ready Question with valid material still previews.
  const previewByKey = new Map(
    questions.map((question) => [question.key, previewMaterialValid(question)]),
  );
  const activeFilters = describeQuestionLogFilters(filters, functionName);
  // A Function-free Question resolves its reader-facing Function from the
  // published Assessment(s) that deliver it (#325).
  const deliveryContexts = await assessmentContextsForQuestions(
    organizationId,
    summaries.map((summary) => summary.id),
  );
  const functionLabelFor = (summary: { id: number; functionName: string }) =>
    questionDeliveryFunctionLabel(deliveryContexts.get(summary.id), summary.functionName);

  return (
    <div>
      <PageHeader
        title="Question log"
        actions={
          <Link href="/admin/questions/new" className="btn btn-primary">
            New question
          </Link>
        }
      />

      <section className="scroll-mt-24 pt-7" id="register" aria-label="Question log">
        <nav aria-label="Question log filters">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <span className="helper">Function</span>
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
            <span className="helper">Question type</span>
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
                className="input mt-1 w-[260px]"
                type="search"
                name="q"
                defaultValue={filters.keyword}
                placeholder={QUESTION_LOG_SEARCH_PLACEHOLDER}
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
            <p className="mt-3 helper">
              Showing {summaries.length} question{summaries.length === 1 ? "" : "s"} filtered by{" "}
              {activeFilters.join(" · ")}
            </p>
          ) : null}
        </nav>

        {summaries.length > 0 ? (
          <div className="table-wrap mt-6">
            <table className="data question-log-table">
              <thead>
                <tr>
                  <th>Question</th>
                  <th className="hidden w-[160px] lg:table-cell">Question type</th>
                  <th className="hidden lg:table-cell">Function</th>
                  <th className="hidden w-[260px] lg:table-cell">Status</th>
                  <th className="right hidden lg:table-cell">Sessions</th>
                  <th className="right hidden lg:table-cell">Avg score</th>
                  <th className="action-head right hidden lg:table-cell">Config</th>
                  <th className="action-head right hidden lg:table-cell">Report</th>
                  <th className="action-head right hidden lg:table-cell">Preview</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((summary) => {
                  const readiness = readinessByKey.get(summary.key);
                  const ready = readiness?.status === "ready";
                  const preview = previewByKey.get(summary.key);
                  const previewable = preview?.ok === true;
                  // Readiness reasons are authored in `lib/readiness.ts`; interface
                  // copy drops the terminal full stop (#173), as the comp does.
                  const stateDetail = ready ? null : readiness?.reason?.replace(/\.$/, "");
                  const rowActions = (
                    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 whitespace-nowrap">
                      <Link href={`/admin/questions/${summary.key}/config`} className="row-action">
                        Config
                      </Link>
                      <Link href={`/admin/questions/${summary.key}/sessions`} className="row-action">
                        Report
                      </Link>
                      {previewable ? (
                        <Link href={`/admin/questions/${summary.key}/examinee`} className="row-action">
                          Preview
                        </Link>
                      ) : (
                        <span
                          className="row-action text-faint"
                          title={preview?.reason}
                          aria-disabled="true"
                        >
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
                          className="row-title inline-block text-ink hover:underline hover:underline-offset-[3px]"
                        >
                          {summary.title}
                        </Link>
                        {summary.archived ? (
                          <span className={`ml-2 ${statusMarkerClass(ARCHIVED_STATE.tone)}`}>
                            {ARCHIVED_STATE.label}
                          </span>
                        ) : null}
                        <div className="mt-2 lg:hidden">
                          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 helper">
                            <span>{QUESTION_TYPE_LABELS[summary.type]}</span>
                            <span>{functionLabelFor(summary)}</span>
                            <StatusStamp status={ready ? "ready" : "not_ready"} reason={readiness?.reason} />
                          </div>
                          {stateDetail ? (
                            <p className="mt-1 max-w-[52ch] helper">{stateDetail}</p>
                          ) : null}
                          <p className="mt-1 helper">
                            {summary.attempts} Sessions · {formatScore(summary.avgTotal ?? null)} avg score
                          </p>
                          <div className="mt-2">{rowActions}</div>
                        </div>
                      </td>
                      <td className="hidden lg:table-cell">{QUESTION_TYPE_LABELS[summary.type]}</td>
                      <td className="hidden lg:table-cell">{functionLabelFor(summary)}</td>
                      <td className="hidden lg:table-cell">
                        <StatusStamp status={ready ? "ready" : "not_ready"} reason={readiness?.reason} />
                        {stateDetail ? (
                          <p className="mt-1.5 max-w-[44ch] helper">{stateDetail}</p>
                        ) : null}
                      </td>
                      <td className="right num hidden lg:table-cell">{summary.attempts}</td>
                      <td className="right hidden lg:table-cell">
                        <span className="num font-bold text-ink">{formatScore(summary.avgTotal ?? null)}</span>
                      </td>
                      <td className="action-cell hidden lg:table-cell">
                        <Link href={`/admin/questions/${summary.key}/config`} className="row-action">
                          Config
                        </Link>
                      </td>
                      <td className="action-cell hidden lg:table-cell">
                        <Link href={`/admin/questions/${summary.key}/sessions`} className="row-action">
                          Report
                        </Link>
                      </td>
                      <td className="action-cell hidden lg:table-cell">
                        {previewable ? (
                          <Link href={`/admin/questions/${summary.key}/examinee`} className="row-action">
                            Preview
                          </Link>
                        ) : (
                          <span
                            className="row-action text-faint"
                            title={preview?.reason}
                            aria-disabled="true"
                          >
                            Preview
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : filtered ? (
          <div className="mt-6">
            <EmptyState
              title="No questions match these filters"
              body={`No Question in the current scope matches ${activeFilters.join(" · ")}. Clear the filters or loosen one facet to see the rest of the bank`}
            />
            <div className="mt-4">
              <Link href="/admin/questions" className="btn btn-secondary">
                Clear filters
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-6">
            <EmptyState
              title="No questions in this function yet"
              body="A question starts as Not Ready. Create one, then configure its harness, Test Cases and Reference Answer in the workbench"
            />
          </div>
        )}
      </section>
    </div>
  );
}
