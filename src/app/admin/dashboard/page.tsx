import Link from "next/link";
import type { ReactNode } from "react";
import { FUNCTION_COLORS, buildDashboard } from "@/lib/analytics";
import { requireAdminIdentity } from "@/lib/auth/server";
import { getLatestValidation, listQuestions } from "@/lib/repository";
import { checkReadiness } from "@/lib/readiness";
import { EmptyState, PageHeader } from "@/components/ui";
import { formatScore } from "@/lib/format";

export const dynamic = "force-dynamic";

/**
 * The Dashboard is a Ledger: one Function table carrying every headline number,
 * an all-functions totals row, and plain lines for whatever needs attention.
 * It is a single-screen overview; depth lives in the Question log.
 */
export default async function DashboardPage() {
  const { organizationId } = await requireAdminIdentity();
  const data = await buildDashboard(organizationId, null);
  const questions = await listQuestions(organizationId);
  const activeQuestions = questions.filter((question) => !question.archived);
  const readiness = await Promise.all(
    activeQuestions.map(async (question) => ({
      question,
      state: checkReadiness(question, await getLatestValidation(organizationId, question.id)),
    })),
  );

  const readyCount = readiness.filter((entry) => entry.state.status === "ready").length;
  const notReady = readiness.filter((entry) => entry.state.status !== "ready");
  const questionsWithNoAttempts = data.questionUsage.filter((row) => row.attempts === 0 && !row.archived);

  const colors: Record<string, string> = {};
  data.functions.forEach((fn, index) => {
    colors[fn.slug] = FUNCTION_COLORS[index % FUNCTION_COLORS.length];
  });

  const readinessByFunction = new Map<string, { ready: number; total: number }>();
  for (const entry of readiness) {
    const functionKey = entry.question.functionSlug ?? "unassigned";
    const counts = readinessByFunction.get(functionKey) ?? { ready: 0, total: 0 };
    counts.total += 1;
    if (entry.state.status === "ready") counts.ready += 1;
    readinessByFunction.set(functionKey, counts);
  }

  const sortedFunctions = data.functions.slice().sort((a, b) => {
    if (a.avgTotal === null && b.avgTotal === null) return a.name.localeCompare(b.name);
    if (a.avgTotal === null) return 1;
    if (b.avgTotal === null) return -1;
    return b.avgTotal - a.avgTotal;
  });

  const awaitingFunctionNames = data.functions
    .filter((fn) => fn.awaitingAttempts > 0)
    .map((fn) => fn.name);

  const questionWord = (count: number) => (count === 1 ? "Question" : "Questions");
  const attemptWord = (count: number) => (count === 1 ? "Attempt" : "Attempts");

  // One list drives both the block's presence and its lines: a new attention line
  // cannot be added without the block appearing.
  const attentionLines: ReactNode[] = [];
  if (notReady.length > 0) {
    attentionLines.push(
      <li key="not-ready">
        <b className="font-bold text-ink">
          {notReady.length} {questionWord(notReady.length)}{" "}
          {notReady.length === 1 ? "is" : "are"} not ready to take
        </b>
        {" — "}
        {notReady
          .map((entry) => `${entry.question.title} (${entry.question.functionName})`)
          .join(", ")}
      </li>,
    );
  }
  if (questionsWithNoAttempts.length > 0) {
    attentionLines.push(
      <li key="no-attempts">
        <b className="font-bold text-ink">
          {questionsWithNoAttempts.length} {questionWord(questionsWithNoAttempts.length)}
        </b>{" "}
        {questionsWithNoAttempts.length === 1 ? "has" : "have"} no Attempts yet
      </li>,
    );
  }
  if (data.kpis.awaitingAssessment > 0) {
    attentionLines.push(
      <li key="awaiting-assessment">
        <b className="font-bold text-ink">
          {data.kpis.awaitingAssessment}{" "}
          {awaitingFunctionNames.length === 1 ? `${awaitingFunctionNames[0]} ` : ""}
          {attemptWord(data.kpis.awaitingAssessment)}
        </b>{" "}
        await assessment and are excluded from every average
      </li>,
    );
  }

  return (
    <div>
      <PageHeader
        title="Dashboard"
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

      {data.functions.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            title="No Functions yet"
            body="Once a Function exists, its participation and Weighted Total appear here"
          />
        </div>
      ) : (
        <section aria-labelledby="ledger-title">
          <h2 id="ledger-title" className="sr-only">
            Weighted total by Function
          </h2>
          <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2 pt-7 pb-3.5">
            <p className="helper">Average Weighted Total out of 100 · sorted highest first</p>
            <p className="helper">n = {data.kpis.attempts} scored Attempts</p>
          </div>

          <div className="table-wrap">
            <table className="data min-w-full">
              <caption className="sr-only">
                Weighted total, Attempts, employees assessed and Questions ready, by Function, with all-functions
                totals
              </caption>
              <thead>
                <tr>
                  <th scope="col">Function</th>
                  <th scope="col" className="right">
                    Average
                  </th>
                  <th scope="col" className="right">
                    Attempts
                  </th>
                  <th scope="col" className="right hidden sm:table-cell">
                    Assessed
                  </th>
                  <th scope="col" className="right hidden sm:table-cell">
                    Questions ready
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedFunctions.map((fn) => {
                  const readinessCounts = readinessByFunction.get(fn.slug);
                  const average = fn.avgTotal;
                  return (
                    <tr key={fn.slug}>
                      <td>
                        <span className="row-title inline-flex items-center gap-2.5">
                          <span className="swatch" style={{ backgroundColor: colors[fn.slug] }} />
                          {fn.name}
                        </span>
                      </td>
                      <td className="right">
                        <span className="inline-flex items-center justify-end gap-3.5">
                          {average !== null ? (
                            <span className="relative hidden h-1.5 w-[88px] bg-track sm:inline-block">
                              <span
                                className="absolute inset-y-0 left-0"
                                style={{
                                  width: `${Math.min(Math.max(average, 0), 100)}%`,
                                  backgroundColor: colors[fn.slug],
                                }}
                              />
                            </span>
                          ) : null}
                          <span className="num row-title inline-block min-w-[46px] text-right">
                            {formatScore(average)}
                          </span>
                        </span>
                      </td>
                      <td className="num right">{fn.attempts}</td>
                      <td className="num right hidden sm:table-cell">
                        {fn.assessed} of {fn.employees}
                      </td>
                      <td className="num right hidden sm:table-cell">
                        {readinessCounts ? `${readinessCounts.ready} of ${readinessCounts.total}` : "0 of 0"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td>All functions</td>
                  <td className="num right">{formatScore(data.kpis.avgTotal)}</td>
                  <td className="num right">{data.kpis.attempts}</td>
                  <td className="num right hidden sm:table-cell">
                    {data.kpis.assessed} of {data.kpis.employees}
                  </td>
                  <td className="num right hidden sm:table-cell">
                    {readyCount} of {activeQuestions.length}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {attentionLines.length > 0 ? (
            <div className="mt-6 border-t border-hairline pt-4">
              <ul className="max-w-[84ch] space-y-1 body-copy muted">{attentionLines}</ul>
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}
