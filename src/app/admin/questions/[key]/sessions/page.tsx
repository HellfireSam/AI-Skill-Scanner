import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminIdentity } from "@/lib/auth/server";
import { getLatestValidation, getQuestionByKey, listTerminalSessions } from "@/lib/repository";
import { checkReadiness } from "@/lib/readiness";
import { formatScore, formatUtcTimestamp } from "@/lib/format";
import { PageHeader, Stamp, StatusStamp, TypeMark } from "@/components/ui";
import { previewRunOrdinals, registerOutcome, type RegisterOutcome } from "@/lib/question-log";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sessions" };

/** One Score cell (#184): the score alone, or the plain, unmarked status word. */
function ScoreValue({ outcome }: { outcome: RegisterOutcome }) {
  if (outcome.kind === "score") {
    return <span className="num font-bold text-ink">{formatScore(outcome.score)}</span>;
  }
  return <span className="text-muted">{outcome.label}</span>;
}

/**
 * The Session register (#184): Employee Attempts and Preview Sessions as two flat
 * tables on one fixed column grid. The Preview table labels runs by their stable
 * finish-order number. No status legend links or routes: the words speak for
 * themselves.
 */
export default async function SessionRegisterPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const { organizationId } = await requireAdminIdentity();
  const question = await getQuestionByKey(organizationId, key);
  if (!question) notFound();

  const [rows, validation] = await Promise.all([
    listTerminalSessions(organizationId, { questionId: question.id }),
    getLatestValidation(organizationId, question.id),
  ]);
  const readiness = checkReadiness(question, validation);
  const correctCount = question.options.filter((option) => option.isCorrect).length;
  // Number the Preview Runs over the Question's full terminal-Session list, then
  // split the tables: numbering a subset would renumber it.
  const registerRows = previewRunOrdinals(rows);
  const attempts = registerRows.filter((row) => row.origin === "examinee");
  const previewRuns = registerRows.filter((row) => row.origin === "preview");

  return (
    <div>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/questions">Question log</Link>
        <span>/</span>
        <Link href={`/admin/questions/${question.key}/config`}>{question.functionName}</Link>
        <span>/</span>
        <span>Sessions</span>
      </nav>

      <PageHeader
        title={question.title}
        meta={
          <>
            <TypeMark type={question.type} multiSelect={correctCount > 1} />
            <StatusStamp status={readiness.status} reason={readiness.reason} />
            <Stamp tone="neutral">
              {attempts.length} Attempt{attempts.length === 1 ? "" : "s"} · {previewRuns.length} Preview
              {previewRuns.length === 1 ? "" : "s"}
            </Stamp>
            {question.archived ? <Stamp tone="pending">Archived</Stamp> : null}
          </>
        }
        actions={
          <>
            <Link href={`/admin/questions/${question.key}/config`} className="btn btn-secondary">
              Config
            </Link>
            <Link href={`/admin/questions/${question.key}/examinee`} className="btn btn-primary">
              Preview
            </Link>
          </>
        }
      />

      {/* The page's orange rule is the only line above the first table (#184). */}
      <section aria-label="Employee Attempts" className="mt-4">
        <div className="plate register-flush">
          <div className="plate-head">
            <h2 className="section-title">Employee Attempts</h2>
          </div>
          <div className="table-wrap">
            <table className="data register-table table-stack">
              <colgroup>
                <col />
                <col />
                <col />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Score</th>
                  <th>Submission Time</th>
                  <th>Report</th>
                </tr>
              </thead>
              <tbody>
                {attempts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-muted" data-label="">
                      No employee Attempts yet. An Attempt appears here when an employee finishes a Session
                    </td>
                  </tr>
                ) : (
                  attempts.map((row) => {
                    const outcome = registerOutcome(row);
                    return (
                      <tr key={row.sessionId}>
                        <td data-label="Employee">
                          <span className="row-title">{row.employeeName ?? "Unknown employee"}</span>
                        </td>
                        <td data-label="Score">
                          <ScoreValue outcome={outcome} />
                        </td>
                        <td data-label="Submission Time">
                          <span className="num text-faint">{formatUtcTimestamp(row.endedAt)}</span>
                        </td>
                        <td data-label="">
                          <Link href={`/sessions/${row.sessionId}`} className="btn btn-secondary btn-sm">
                            Report
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section aria-label="Preview Sessions" className="mt-10">
        <div className="plate">
          <div className="plate-head">
            <h2 className="section-title">Preview Sessions</h2>
          </div>
          <div className="table-wrap">
            <table className="data register-table table-stack">
              <colgroup>
                <col />
                <col />
                <col />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th>Preview run</th>
                  <th>Score</th>
                  <th>Submission Time</th>
                  <th>Report</th>
                </tr>
              </thead>
              <tbody>
                {previewRuns.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-muted" data-label="">
                      No Preview Sessions stored. Open the Examinee View as an admin to create one
                    </td>
                  </tr>
                ) : (
                  previewRuns.map((row) => {
                    const outcome = registerOutcome(row);
                    return (
                      <tr key={row.sessionId}>
                        <td data-label="Preview run">
                          <span className="row-title">
                            {row.previewOrdinal !== null ? `Preview ${row.previewOrdinal}` : "Preview"}
                          </span>
                        </td>
                        <td data-label="Score">
                          <ScoreValue outcome={outcome} />
                        </td>
                        <td data-label="Submission Time">
                          <span className="num text-faint">{formatUtcTimestamp(row.endedAt)}</span>
                        </td>
                        <td data-label="">
                          <Link href={`/sessions/${row.sessionId}`} className="btn btn-secondary btn-sm">
                            Report
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
