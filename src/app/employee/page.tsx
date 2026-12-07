import Link from "next/link";
import { AppTopbar } from "@/components/AppTopbar";
import { formatScore, formatUtcTimestamp } from "@/lib/format";
import { buildEmployeeWorkspace } from "@/lib/employee-workspace";
import { listEvidenceSessions } from "@/lib/repository";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import { bandOf } from "@/lib/scoring";
import { BandStamp, PageHeader, SectionHeading, Stamp, TypeMark } from "@/components/ui";
import { CONVERSATION_INSTRUMENT_LABEL } from "@/lib/types";
import { ATTEMPT_STATUS_COPY, statusMarkerClass } from "@/lib/vocabulary";

export const dynamic = "force-dynamic";
export const metadata = { title: "Employee home" };

/** The employee half of the Session Engine: Ready Questions, resume, own history. */
export default async function EmployeePage() {
  const identity = await requireEmployeeIdentity();
  const workspace = await buildEmployeeWorkspace(identity);
  const evidenceRows =
    identity.employeeId !== null
      ? await listEvidenceSessions(identity.organizationId, { employeeId: identity.employeeId })
      : [];

  const readyCount = workspace.readyQuestions.length;
  const takeableCount = workspace.readyQuestions.filter((row) => !row.resumeOnly).length;
  const remainingTotal = workspace.readyQuestions.reduce((sum, row) => sum + row.remainingAttempts, 0);
  const inFlight = workspace.readyQuestions.filter((row) => row.activeSessionId !== null).length;
  const awaiting = workspace.readyQuestions.reduce((sum, row) => sum + row.awaitingAssessment, 0);

  return (
    <div className="shell">
      <AppTopbar identity={identity} homeHref="/employee" />

      <main className="wrap">
        <PageHeader
          title={`Welcome, ${identity.name}`}
          subtitle={
            readyCount === 0
              ? "No Question in your Function is Ready yet. Your admin prepares and validates each Question before it appears here; until then there is nothing to take."
              : takeableCount === 0
                ? "Nothing new is Ready right now, but you have an open Session to finish. Revalidation never strands recorded work; your finished Attempts are read-only below."
                : "These are the validated Questions for your Function. Start one when you are ready, or resume a Session you already have open; your finished Attempts are listed read-only below."
          }
          meta={
            <>
              <Stamp tone="neutral">{identity.organizationName}</Stamp>
              <Stamp tone="measure">
                {takeableCount} ready · {workspace.functionName ?? "No Function"}
              </Stamp>
              {inFlight > 0 ? <Stamp tone="pending">{inFlight} in progress</Stamp> : null}
            </>
          }
        />

        <section className="plate mt-6 scroll-mt-24" aria-labelledby="ready-title" id="ready">
          <div className="plate-head">
            <SectionHeading
              title="Ready Questions"
              subtitle="Only Questions that pass their readiness gate are takeable. Attempt counts are finished Attempts; abandoned starts do not count. An open Session stays resumable even if its Question is being revalidated."
            />
            <div className="flex flex-wrap items-center gap-2">
              <Stamp tone="neutral">{readyCount} available</Stamp>
              {remainingTotal > 0 ? <Stamp tone="measure">{remainingTotal} attempts left</Stamp> : null}
            </div>
          </div>

          {workspace.readyQuestions.length === 0 ? (
            <div className="plate-body">
              <p className="text-[13px] leading-relaxed text-muted">
                No Ready Questions for {workspace.functionName ?? "your Function"} yet. A Question appears here once
                its developer material and Validation are current; your admin can see the exact reason it is waiting
                in the Config View.
              </p>
            </div>
          ) : (
            <>
              <div className="table-wrap hidden md:block">
                <table className="data-table min-w-[860px]">
                  <thead>
                    <tr>
                      <th>Assessment</th>
                      <th className="hidden lg:table-cell">Type</th>
                      <th>Attempts</th>
                      <th className="hidden sm:table-cell">Final score</th>
                      <th className="text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workspace.readyQuestions.map((row) => (
                      <tr key={row.questionKey}>
                        <td>
                          <span className="font-medium text-ink">{row.title}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-2">
                            <span className="text-[13px] text-faint">{row.questionKey}</span>
                            {row.activeSessionId !== null ? (
                              <Stamp tone="pending">Session in progress</Stamp>
                            ) : null}
                            {row.resumeOnly ? <Stamp tone="neutral">Resume only</Stamp> : null}
                            {row.awaitingAssessment > 0 ? (
                              <span className="text-[13px] text-muted">
                                {row.awaitingAssessment} not assessed
                              </span>
                            ) : null}
                          </span>
                        </td>
                        <td className="hidden lg:table-cell">
                          <TypeMark type={row.type} />
                        </td>
                        <td className="whitespace-nowrap">
                          <span className="num font-medium text-ink">
                            {row.unlimitedAttempts
                              ? `${row.attemptsUsed} attempt${row.attemptsUsed === 1 ? "" : "s"} · Unlimited`
                              : `${row.attemptsUsed} of ${row.maxAttempts}`}
                          </span>
                          <span className="mt-1 block text-[13px] text-faint">
                            {row.unlimitedAttempts ? "No attempt limit" : `${row.remainingAttempts} remaining`}
                          </span>
                        </td>
                        <td className="hidden whitespace-nowrap sm:table-cell">
                          {row.finalScore !== null ? (
                            <span className="inline-flex flex-wrap items-center gap-2">
                              <span className="num font-medium">{formatScore(row.finalScore)}</span>
                              {row.finalScoreBand !== null ? <BandStamp band={row.finalScoreBand} /> : null}
                            </span>
                          ) : row.awaitingAssessment > 0 ? (
                            <span className="text-[13px] text-faint">
                              Not assessed
                            </span>
                          ) : (
                            <span className="text-[13px] text-faint">—</span>
                          )}
                        </td>
                        <td className="text-right">
                          {row.activeSessionId !== null ? (
                            <Link
                              href={`/employee/questions/${row.questionKey}`}
                              className="btn btn-primary btn-sm"
                            >
                              Resume
                            </Link>
                          ) : row.canStart ? (
                            <Link
                              href={`/employee/questions/${row.questionKey}`}
                              className="btn btn-primary btn-sm"
                            >
                              Start
                            </Link>
                          ) : (
                            <span className="text-[13px] text-faint">
                              Attempt limit reached
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-rule md:hidden">
                {workspace.readyQuestions.map((row) => (
                  <div key={row.questionKey} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-ink">{row.title}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <TypeMark type={row.type} />
                          {row.finalScore !== null ? (
                            <span className="inline-flex flex-wrap items-center gap-2">
                              <span className="num text-[12px] font-medium">{formatScore(row.finalScore)}</span>
                              {row.finalScoreBand !== null ? <BandStamp band={row.finalScoreBand} /> : null}
                            </span>
                          ) : row.awaitingAssessment > 0 ? (
                            <span className="text-[13px] text-faint">
                              Not assessed
                            </span>
                          ) : null}
                        </div>
                      </div>
                      {row.activeSessionId !== null ? (
                        <Link href={`/employee/questions/${row.questionKey}`} className="btn btn-primary btn-sm">
                          Resume
                        </Link>
                      ) : row.canStart ? (
                        <Link href={`/employee/questions/${row.questionKey}`} className="btn btn-primary btn-sm">
                          Start
                        </Link>
                      ) : null}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-faint">
                      <span>
                        {row.unlimitedAttempts
                          ? `${row.attemptsUsed} attempt${row.attemptsUsed === 1 ? "" : "s"} · Unlimited`
                          : `${row.attemptsUsed} of ${row.maxAttempts} attempts`}
                      </span>
                      <span>{row.unlimitedAttempts ? "No attempt limit" : `${row.remainingAttempts} remaining`}</span>
                      {row.activeSessionId !== null ? <Stamp tone="pending">In progress</Stamp> : null}
                      {row.resumeOnly ? <Stamp tone="neutral">Resume only</Stamp> : null}
                      {!row.canStart && row.activeSessionId === null ? <span>Limit reached</span> : null}
                      {row.awaitingAssessment > 0 ? <span>{row.awaitingAssessment} not assessed</span> : null}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="plate-foot">
            <p className="text-[12px] leading-relaxed text-muted">
              Your admin sets each Question&apos;s Attempt Policy. Only a finished Attempt counts against it; a Session
              abandoned before its first Turn does not.
            </p>
          </div>
        </section>

        <div className="mt-6 grid gap-6 xl:grid-cols-12">
          <section className="plate min-w-0 xl:col-span-8" aria-labelledby="history-title" id="history">
            <div className="plate-head">
              <SectionHeading
                title="Your Attempts"
                subtitle="Every finished Attempt, read-only. An instrumented Conversation is scored asynchronously behind the Not calibrated label; a Conversation with no instrument stays not assessed rather than given a fabricated score."
              />
              <Stamp tone="neutral">{evidenceRows.length} recorded</Stamp>
            </div>
            <div className="table-wrap">
              <table className="data-table min-w-[720px]">
                <thead>
                  <tr>
                    <th>Question</th>
                    <th className="hidden sm:table-cell">Type</th>
                    <th className="hidden sm:table-cell">Outcome</th>
                    <th>Finished</th>
                    <th className="text-right">Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  {evidenceRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-[12.5px] text-muted">
                        No finished Attempts yet. Finish a Question and its record appears here.
                      </td>
                    </tr>
                  ) : (
                    evidenceRows.map((row) => (
                      <tr key={row.sessionId}>
                        <td>
                          <span className="font-medium text-ink">{row.questionTitle}</span>
                          <span className="mt-1 block text-[13px] text-faint">{row.questionKey}</span>
                        </td>
                        <td className="hidden sm:table-cell">
                          <TypeMark type={row.type} />
                        </td>
                        <td className="hidden sm:table-cell">
                          {row.attemptStatus === "unscored" ? (
                            <span className={statusMarkerClass(ATTEMPT_STATUS_COPY.unscored.tone)}>
                              {ATTEMPT_STATUS_COPY.unscored.label}
                            </span>
                          ) : row.attemptStatus === "scoring" ? (
                            <span className={statusMarkerClass(ATTEMPT_STATUS_COPY.scoring.tone)}>
                              {ATTEMPT_STATUS_COPY.scoring.label}
                            </span>
                          ) : row.attemptStatus === "failed" ? (
                            <span className={statusMarkerClass(ATTEMPT_STATUS_COPY.failed.tone)}>
                              {ATTEMPT_STATUS_COPY.failed.label}
                            </span>
                          ) : row.attemptStatus === "scored" && row.resultScore !== null ? (
                            <span className="inline-flex flex-wrap items-center gap-2">
                              <span className="num font-medium">{formatScore(row.resultScore)}</span>
                              <BandStamp band={bandOf(row.resultScore)} />
                              {row.type === "conversation" ? (
                                <Stamp tone="neutral">{CONVERSATION_INSTRUMENT_LABEL}</Stamp>
                              ) : null}
                            </span>
                          ) : (
                            <Stamp tone="neutral">{row.attemptStatus ?? "—"}</Stamp>
                          )}
                        </td>
                        <td className="num text-[12px] text-muted">{formatUtcTimestamp(row.endedAt)}</td>
                        <td className="text-right">
                          <Link href={`/evidence/${row.sessionId}`} className="btn btn-secondary btn-sm">
                            Evidence
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="plate-foot">
              <p className="text-[12px] leading-relaxed text-muted">
                Read-only. You see only your own evidence; Preview Sessions are admin-only and never Attempts.
              </p>
            </div>
          </section>

          <aside className="min-w-0 xl:col-span-4">
            <section className="panel">
              <div className="plate-head">
                <SectionHeading title="How a Session works" subtitle="What the engine guarantees while you work." />
              </div>
              <div className="plate-body space-y-3 text-[12.5px] leading-relaxed text-muted">
                <p>
                  <span className="font-medium text-graphite">One Session at a time.</span> Only one live Session per
                  Question is allowed, and it survives a refresh, a dropped connection or a deployment — open this page
                  again and the Session resumes from its last recorded event.
                </p>
                <p>
                  <span className="font-medium text-graphite">Time limits are real.</span> A Session that runs out of
                  time with no Turns is abandoned and uses no Attempt. One that already has Turns is finished as an
                  Attempt so your work is assessed rather than discarded.
                </p>
                <p>
                  <span className="font-medium text-graphite">Caps are explained.</span> If a Turn, token, file-size or
                  rate limit is hit, the Session says what happened and what to do instead of failing silently.
                </p>
                <p>
                  <span className="font-medium text-graphite">Conversations are assessed behind a label.</span> An
                  instrumented Conversation is judged asynchronously and scored with its field evidence attached; the
                  label says the instrument is not calibrated yet. A Conversation with no instrument stays not assessed.
                </p>
              </div>
              <div className="plate-foot">
                <span className="text-[13px] text-faint">
                  {awaiting > 0 ? `${awaiting} Conversation Attempt${awaiting === 1 ? "" : "s"} not assessed` : "Evidence is frozen at finish"}
                </span>
              </div>
            </section>
          </aside>
        </div>
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>Employee view · Ready Questions for your Function</span>
          <span>Preview Sessions are stored but never become Attempts</span>
        </div>
      </footer>
    </div>
  );
}
