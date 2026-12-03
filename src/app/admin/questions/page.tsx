import Link from "next/link";
import { getFunctionBySlug, getLatestValidation, listFunctions, listQuestionSummaries, listQuestions } from "@/lib/repository";
import { checkReadiness } from "@/lib/readiness";
import { requireAdminIdentity } from "@/lib/auth/server";
import { bandOf } from "@/lib/scoring";
import { PageHeader, SectionHeading, Stamp, StatusStamp, TypeMark, formatScore } from "@/components/ui";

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

      <div className="grid gap-6 xl:grid-cols-[196px_minmax(0,1fr)] xl:gap-8">
        <nav className="hidden xl:block" aria-label="Page sections">
          <div className="sticky top-20 space-y-4">
            <section className="panel">
              <div className="border-b border-rule px-3 py-2.5">
                <span className="figure-ref !mb-0">On this page</span>
              </div>
              <nav className="divide-y divide-rule">
                <a href="#register" className="flex items-baseline justify-between gap-2 px-3 py-2 text-[12px] text-graphite transition-colors hover:bg-paper hover:text-ink">
                  <span>Table 01 Register</span>
                  <span className="font-mono text-[11px] text-faint">01</span>
                </a>
                <a href="#reading" className="flex items-baseline justify-between gap-2 px-3 py-2 text-[12px] text-graphite transition-colors hover:bg-paper hover:text-ink">
                  <span>Reading the log</span>
                  <span className="font-mono text-[11px] text-faint">02</span>
                </a>
              </nav>
            </section>
          </div>
        </nav>
        <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pb-4">
        <span className="font-mono text-[11px] uppercase tracking-[0.09em] text-muted">Scope</span>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <Link
            href="/admin/questions"
            aria-current={filter === null ? "page" : undefined}
            className={
              filter === null
                ? "border-b-2 border-measure pb-1 text-[13px] font-medium text-ink"
                : "border-b-2 border-transparent pb-1 text-[13px] font-medium text-muted transition-colors hover:text-ink"
            }
          >
            All functions
          </Link>
          {functions.map((fn) => {
            const active = filter === fn.slug;
            return (
              <Link
                key={fn.slug}
                href={`/admin/questions?function=${fn.slug}`}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? "border-b-2 border-measure pb-1 text-[13px] font-medium text-ink"
                    : "border-b-2 border-transparent pb-1 text-[13px] font-medium text-muted transition-colors hover:text-ink"
                }
              >
                {fn.name}
              </Link>
            );
          })}
        </div>
        <div className="ml-auto flex items-center gap-4 font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
          <span>{activeQuestions.length} active</span>
          <span>{readyCount} ready</span>
          <span>{archivedCount} archived</span>
        </div>
      </div>

      <div className="group-head">
        <span className="group-label">Register</span>
        <span className="group-rule" />
        <span className="group-note">one row per question</span>
      </div>

      <div className="plate-focus scroll-mt-24" id="register">
        <div className="plate-head">
          <SectionHeading
            figure="Table 01"
            title="Questions by function"
            subtitle="A question can only be taken when its readiness gate is satisfied."
          />
          <span className="stamp stamp-neutral">{summaries.length} shown</span>
        </div>
        <div className="table-wrap hidden md:block">
          <table className="data-table min-w-[860px]">
            <thead>
              <tr>
                <th>Question</th>
                <th className="hidden sm:table-cell">Function</th>
                <th className="w-[300px]">Readiness</th>
                <th className="text-right">Attempts</th>
                <th className="text-right">Avg total</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {summaries.map((summary) => {
                const readiness = readinessByKey.get(summary.key);
                const ready = readiness?.status === "ready";
                return (
                  <tr key={summary.key}>
                    <td>
                      <Link href={`/admin/questions/${summary.key}/config`} className="strong-link text-[13.5px]">
                        {summary.title}
                      </Link>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <TypeMark type={summary.type} multiSelect={summary.correctCount > 1} />
                        <span className="mono-key max-w-[320px] truncate">{summary.key}</span>
                      </div>
                    </td>
                    <td className="hidden font-mono text-[11px] uppercase tracking-[0.06em] text-muted sm:table-cell">
                      {summary.functionName}
                    </td>
                    <td>
                      <StatusStamp status={ready ? "ready" : "not_ready"} reason={readiness?.reason} />
                      {!ready ? (
                        <p className="mt-1.5 max-w-[42ch] text-[12px] leading-snug text-muted">{readiness?.reason}</p>
                      ) : (
                        <p className="mt-1.5 max-w-[42ch] text-[12px] leading-snug text-faint">
                          Validation stored · pipeline present · rubric covered
                        </p>
                      )}
                    </td>
                    <td className="num text-right">{summary.attempts}</td>
                    <td className="text-right">
                      <span className="num font-medium">{formatScore(summary.avgTotal ?? null)}</span>
                      {summary.avgTotal !== null ? (
                        <span className="ml-2 font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
                          {bandOf(summary.avgTotal)}
                        </span>
                      ) : null}
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-2">
                        <Link
                          href={`/admin/questions/${summary.key}/config`}
                          className="btn btn-secondary btn-sm"
                        >
                          Config
                        </Link>
                        <Link
                          href={`/admin/questions/${summary.key}/evidence`}
                          className="btn btn-secondary btn-sm"
                        >
                          Evidence
                        </Link>
                        {ready ? (
                          <Link
                            href={`/admin/questions/${summary.key}/examinee`}
                            className="btn btn-primary btn-sm"
                          >
                            Preview
                          </Link>
                        ) : (
                          <span
                            className="btn btn-secondary btn-sm cursor-not-allowed opacity-40"
                            title={readiness?.reason}
                          >
                            Preview
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="divide-y divide-rule md:hidden">
          {summaries.map((summary) => {
            const readiness = readinessByKey.get(summary.key);
            const ready = readiness?.status === "ready";
            return (
              <div key={summary.key} className="px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <Link href={`/admin/questions/${summary.key}/config`} className="strong-link text-[13.5px]">
                    {summary.title}
                  </Link>
                  <StatusStamp status={ready ? "ready" : "not_ready"} reason={readiness?.reason} />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <TypeMark type={summary.type} multiSelect={summary.correctCount > 1} />
                  <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">
                    {summary.functionName}
                  </span>
                </div>
                <div className="mono-key mt-1 truncate">{summary.key}</div>
                {!ready ? (
                  <p className="mt-1.5 text-[12px] leading-snug text-muted">{readiness?.reason}</p>
                ) : (
                  <p className="mt-1.5 text-[12px] leading-snug text-faint">
                    Validation stored · pipeline present · rubric covered
                  </p>
                )}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
                    {summary.attempts} attempts · {formatScore(summary.avgTotal ?? null)}
                    {summary.avgTotal !== null ? ` · ${bandOf(summary.avgTotal)}` : ""}
                  </span>
                  <div className="flex gap-2">
                    <Link href={`/admin/questions/${summary.key}/config`} className="btn btn-secondary btn-sm">
                      Config
                    </Link>
                    {ready ? (
                      <Link href={`/admin/questions/${summary.key}/examinee`} className="btn btn-primary btn-sm">
                        Preview
                      </Link>
                    ) : (
                      <span className="btn btn-secondary btn-sm cursor-not-allowed opacity-40" title={readiness?.reason}>
                        Preview
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {summaries.length === 0 ? (
          <div className="plate-body">
            <div className="empty">
              <div className="empty-title">No questions in this function yet</div>
              <div className="empty-body">
                A question starts as Not Ready. Create one, then configure its harness, Test Cases and Reference Answer in the workbench.
              </div>
            </div>
          </div>
        ) : null}
        <div className="plate-foot">
          <span className="margin-note">
            {attemptCount} recorded attempts across the {summaries.length} question
            {summaries.length === 1 ? "" : "s"} shown
          </span>
          <span className="margin-note hidden sm:block">Preview runs are never recorded</span>
        </div>
      </div>

      <section className="mt-12 scroll-mt-24" id="reading">
        <div className="group-head">
          <span className="group-label">Reference</span>
          <span className="group-rule" />
          <span className="group-note">how to read readiness and attempts</span>
        </div>
        <div className="panel">
          <div className="plate-head">
            <SectionHeading
              title="Reading the log"
              subtitle="What separates a validated question from one that merely exists."
            />
          </div>
          <div className="plate-body grid gap-x-8 gap-y-5 md:grid-cols-3">
            <div>
              <div className="flex items-center gap-2">
                <Stamp tone="ready">Ready</Stamp>
              </div>
              <p className="mt-2 text-[12px] leading-relaxed text-muted">
                An open-ended question is Ready only when its configuration executes with a judgement for every rubric
                field, and its Reference Answer was executed with a judgement for every Rubric Field.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <Stamp tone="neutral">Multiple choice</Stamp>
              </div>
              <p className="mt-2 text-[12px] leading-relaxed text-muted">
                Multiple choice questions need no pipeline: their answer key is the scoring logic, so they are Ready
                once the key and weights are configured.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <Stamp tone="measure">Attempts</Stamp>
              </div>
              <p className="mt-2 text-[12px] leading-relaxed text-muted">
                Admin preview runs are never recorded, so the dashboard measures only the seeded employee attempts.
                The Evaluate flow you experience in Preview is the real one.
              </p>
            </div>
          </div>
        </div>
      </section>
        </div>
      </div>
    </div>
  );
}
