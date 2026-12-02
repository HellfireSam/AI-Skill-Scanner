import Link from "next/link";
import { getFunctionBySlug, getLatestValidation, listFunctions, listQuestionSummaries, listQuestions } from "@/lib/repository";
import { checkReadiness } from "@/lib/readiness";
import { bandOf } from "@/lib/scoring";
import { PageHeader, StatusBadge, TypeBadge, formatScore } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function QuestionLogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawFilter = Array.isArray(params.function) ? params.function[0] : params.function;
  const functions = listFunctions();
  const selected = rawFilter ? getFunctionBySlug(rawFilter) : null;
  const filter = selected?.slug ?? null;

  const questions = listQuestions();
  const readinessByKey = new Map(
    questions.map((question) => [question.key, checkReadiness(question, getLatestValidation(question.id))]),
  );
  const summaries = listQuestionSummaries().filter((summary) => (filter ? summary.functionSlug === filter : true));

  return (
    <div>
      <PageHeader
        eyebrow="Question log"
        title="Questions by function"
        subtitle="Each question belongs to one function. Open the Config View to author it, or the Examinee View to experience it exactly as an employee would."
        actions={
          <Link href="/admin/questions/new" className="btn-primary">
            New question
          </Link>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-1.5">
        <Link
          href="/admin/questions"
          className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
            filter === null ? "bg-ink-950 text-white" : "bg-white text-ink-500 ring-1 ring-ink-100 hover:text-ink-900"
          }`}
        >
          All functions
        </Link>
        {functions.map((fn) => (
          <Link
            key={fn.slug}
            href={`/admin/questions?function=${fn.slug}`}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              filter === fn.slug ? "bg-ink-950 text-white" : "bg-white text-ink-500 ring-1 ring-ink-100 hover:text-ink-900"
            }`}
          >
            {fn.name}
          </Link>
        ))}
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-ink-100 bg-ink-50/60">
                <th className="table-th">Question</th>
                <th className="table-th">Function</th>
                <th className="table-th">Status</th>
                <th className="table-th">Attempts</th>
                <th className="table-th">Avg total</th>
                <th className="table-th text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {summaries.map((summary) => {
                const readiness = readinessByKey.get(summary.key);
                const ready = readiness?.status === "ready";
                return (
                  <tr key={summary.key} className="border-b border-ink-100 last:border-0 hover:bg-ink-50/40">
                    <td className="table-td">
                      <Link
                        href={`/admin/questions/${summary.key}/config`}
                        className="font-semibold text-ink-900 hover:text-accent-600"
                      >
                        {summary.title}
                      </Link>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <TypeBadge type={summary.type} multiSelect={summary.correctCount > 1} />
                        <span className="max-w-[320px] truncate font-mono text-[10.5px] text-ink-300">{summary.key}</span>
                      </div>
                    </td>
                    <td className="table-td">{summary.functionName}</td>
                    <td className="table-td">
                      <StatusBadge status={ready ? "ready" : "not_ready"} reason={readiness?.reason} />
                      {!ready ? (
                        <div className="mt-1.5 max-w-[280px] text-[11px] leading-snug text-ink-400">
                          {readiness?.reason}
                        </div>
                      ) : null}
                    </td>
                    <td className="table-td">{summary.attempts}</td>
                    <td className="table-td">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{formatScore(summary.avgTotal ?? null)}</span>
                        {summary.avgTotal !== null ? (
                          <span className="text-[11px] text-ink-400">{bandOf(summary.avgTotal)}</span>
                        ) : null}
                      </div>
                    </td>
                    <td className="table-td">
                      <div className="flex items-center justify-end gap-2">
                        <Link href={`/admin/questions/${summary.key}/config`} className="btn-secondary px-2.5 py-1.5 text-xs">
                          Config
                        </Link>
                        {ready ? (
                          <Link
                            href={`/admin/questions/${summary.key}/examinee`}
                            className="btn-primary px-2.5 py-1.5 text-xs"
                          >
                            Preview
                          </Link>
                        ) : (
                          <span className="btn-secondary cursor-not-allowed px-2.5 py-1.5 text-xs opacity-40" title={readiness?.reason}>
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
        {summaries.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-400">No questions in this function yet.</div>
        ) : null}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="card-pad">
          <div className="text-xs font-semibold text-ink-900">Ready means validated</div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-500">
            An open-ended question is Ready only when its developer-owned pipeline exists, covers every rubric field, and
            its golden answer scores full marks on every test case.
          </p>
        </div>
        <div className="card-pad">
          <div className="text-xs font-semibold text-ink-900">Multiple choice is different</div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-500">
            Multiple choice questions need no pipeline: their answer key is the scoring logic, so they are Ready once the
            key and weights are configured.
          </p>
        </div>
        <div className="card-pad">
          <div className="text-xs font-semibold text-ink-900">Attempts come from seed</div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-500">
            Admin preview runs are never recorded, so the dashboard analyses only the seeded employee attempts. The
            Evaluate flow you experience in Preview is the real one.
          </p>
        </div>
      </div>
    </div>
  );
}
