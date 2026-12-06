import Link from "next/link";
import { getFunctionBySlug, getLatestValidation, listFunctions, listQuestionSummaries, listQuestions } from "@/lib/repository";
import { checkReadiness } from "@/lib/readiness";
import { requireAdminIdentity } from "@/lib/auth/server";
import { bandOf } from "@/lib/scoring";
import { EmptyState, FilterLink, PageHeader, StatusStamp, SummaryBand, SummaryCell, TypeMark, formatScore } from "@/components/ui";
import { ARCHIVED_STATE } from "@/lib/vocabulary";

export const dynamic = "force-dynamic";

export default async function QuestionLogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawFilter = Array.isArray(params.function) ? params.function[0] : params.function;
  const { organizationId } = await requireAdminIdentity();
  const functions = await listFunctions(organizationId);
  const selected = rawFilter ? await getFunctionBySlug(organizationId, rawFilter) : null;
  const filter = selected?.slug ?? null;

  const questions = await listQuestions(organizationId);
  const readinessByKey = new Map(
    await Promise.all(
      questions.map(async (question) => [
        question.key,
        checkReadiness(question, await getLatestValidation(organizationId, question.id)),
      ] as const),
    ),
  );
  const summaries = (await listQuestionSummaries(organizationId)).filter((summary) =>
    filter ? summary.functionSlug === filter : true,
  );
  const activeQuestions = questions.filter((question) => !question.archived);
  const readyCount = activeQuestions.filter(
    (question) => readinessByKey.get(question.key)?.status === "ready",
  ).length;
  const archivedCount = questions.filter((question) => question.archived).length;
  const attemptCount = summaries.reduce((sum, summary) => sum + summary.attempts, 0);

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

        <nav aria-label="Function scope" className="flex flex-wrap items-baseline gap-x-6 gap-y-2 pb-5">
          <span className="text-[13px] text-muted">Scope</span>
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <FilterLink href="/admin/questions" active={filter === null}>
              All functions
            </FilterLink>
            {functions.map((fn) => (
              <FilterLink key={fn.slug} href={`/admin/questions?function=${fn.slug}`} active={filter === fn.slug}>
                {fn.name}
              </FilterLink>
            ))}
          </div>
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
                            <span className={`status status-${ARCHIVED_STATE.tone === "neutral" ? "idle" : "pending"}`}>
                              {ARCHIVED_STATE.label}
                            </span>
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
