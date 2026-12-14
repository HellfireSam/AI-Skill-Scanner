import Link from "next/link";
import { AppTopbar } from "@/components/AppTopbar";
import { formatScore, formatUtcTimestamp } from "@/lib/format";
import { buildEmployeeWorkspace } from "@/lib/employee-workspace";
import { listTerminalSessions } from "@/lib/repository";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import { PageHeader, SectionHeading, Stamp, TypeMark } from "@/components/ui";
import { CONVERSATION_INSTRUMENT_LABEL } from "@/lib/types";
import { ATTEMPT_STATUS_COPY, statusMarkerClass } from "@/lib/vocabulary";
import {
  listDeliveredAssessmentsForEmployee,
  type DeliveredAssessmentQuestion,
} from "@/lib/assessment-delivery";
import { deliveredAttemptPolicyLine, deliveredWeightsLine } from "@/lib/delivered-assessment-copy";

export const dynamic = "force-dynamic";
export const metadata = { title: "Employee home" };

/** The employee half of the Session Engine: Assessments, Ready Questions, own history. */
export default async function EmployeePage() {
  const identity = await requireEmployeeIdentity();
  // The Assessment delivery surface (#336) and the legacy Function-grouped direct
  // Questions are read independently: one retirement path does not break the other.
  const [workspace, deliveredAssessments, reportRows] = await Promise.all([
    buildEmployeeWorkspace(identity),
    identity.employeeId !== null
      ? listDeliveredAssessmentsForEmployee(identity.organizationId, identity.employeeId)
      : Promise.resolve([]),
    identity.employeeId !== null
      ? listTerminalSessions(identity.organizationId, { employeeId: identity.employeeId })
      : Promise.resolve([]),
  ]);

  const readyCount = workspace.readyQuestions.length;
  const takeableCount = workspace.readyQuestions.filter((row) => !row.resumeOnly).length;
  const remainingTotal = workspace.readyQuestions.reduce((sum, row) => sum + row.remainingAttempts, 0);
  const inFlight = workspace.readyQuestions.filter((row) => row.activeSessionId !== null).length;
  const noScoreAttempts = workspace.readyQuestions.reduce((sum, row) => sum + row.awaitingAssessment, 0);
  const deliveredQuestionCount = deliveredAssessments.reduce(
    (sum, assessment) => sum + assessment.questions.length,
    0,
  );

  return (
    <div className="shell">
      <AppTopbar identity={identity} homeHref="/employee" />

      <main className="wrap">
        <PageHeader
          title={`Welcome, ${identity.name}`}
          subtitle={
            deliveredAssessments.length > 0
              ? "Your published Assessments are below, each with the Attempt policy and scoring it runs under. Direct-delivery Questions for your Function follow, and your finished Attempts are listed read-only at the end"
              : readyCount === 0
                ? "No Question is Ready for you yet. Your admin prepares and validates each Question before it appears here; until then there is nothing to take"
                : takeableCount === 0
                  ? "Nothing new is Ready right now, but you have an open Session to finish. Revalidation never strands recorded work; your finished Attempts are read-only below"
                  : "These are the validated Questions for your Function. Start one when you are ready, or resume a Session you already have open; your finished Attempts are listed read-only below"
          }
          meta={
            <>
              <Stamp tone="neutral">{identity.organizationName}</Stamp>
              {deliveredAssessments.length > 0 ? (
                <Stamp tone="measure">
                  {deliveredAssessments.length} Assessment{deliveredAssessments.length === 1 ? "" : "s"}
                </Stamp>
              ) : null}
              <Stamp tone="measure">{takeableCount} direct ready</Stamp>
              {/* The employee's own title and Department (their Function), the same
                  pair of words the directory and the Session report use (#234). */}
              <Stamp tone="neutral">
                {identity.jobTitle ?? "No job title"} · {workspace.functionName ?? "No Department"}
              </Stamp>
              {inFlight > 0 ? <Stamp tone="pending">{inFlight} in progress</Stamp> : null}
            </>
          }
        />

        {deliveredAssessments.length > 0 ? (
          <section className="plate mt-6 scroll-mt-24" aria-labelledby="assessments-title" id="assessments">
            <div className="plate-head">
              <SectionHeading
                title="My Assessments"
                subtitle="Published Assessments that include you, directly or through your Function. Each Question starts a Session under that Assessment's frozen Attempt policy and scoring; a Question in more than one Assessment is listed under each"
              />
              <Stamp tone="neutral">{deliveredQuestionCount} Questions</Stamp>
            </div>
            <div className="divide-y divide-rule">
              {deliveredAssessments.map((assessment) => (
                <article
                  key={assessment.assessmentId}
                  className="px-4 py-5"
                  aria-labelledby={`assessment-${assessment.assessmentId}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="row-title" id={`assessment-${assessment.assessmentId}`}>
                        {assessment.name}
                      </h3>
                      {assessment.description !== "" ? (
                        <p className="body-copy muted mt-1">{assessment.description}</p>
                      ) : null}
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Stamp tone="neutral">Published · version {assessment.version}</Stamp>
                        {assessment.functionNames.length > 0 ? (
                          <Stamp tone="neutral">{assessment.functionNames.join(" · ")}</Stamp>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div>
                      <div className="micro faint">Attempt policy</div>
                      <div className="helper mt-1">{deliveredAttemptPolicyLine(assessment.attemptPolicy)}</div>
                    </div>
                    <div>
                      <div className="micro faint">Scoring</div>
                      <div className="helper mt-1">{deliveredWeightsLine(assessment.weights)}</div>
                    </div>
                  </div>

                  <ul
                    className="mt-4 divide-y divide-rule border-t border-rule"
                    aria-label={`${assessment.name} Questions`}
                  >
                    {assessment.questions.map((row) => (
                      <li key={row.questionId} className="flex flex-wrap items-start justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="row-title">{row.title}</span>
                            <TypeMark type={row.type} />
                            {row.activeSession !== null ? <Stamp tone="pending">Session in progress</Stamp> : null}
                            {!row.available && row.activeSession === null ? (
                              <Stamp tone="neutral">Not available yet</Stamp>
                            ) : null}
                          </div>
                          <div className="helper faint mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                            <span className="micro">{row.questionKey}</span>
                            <span>{deliveredAttemptsCopy(row)}</span>
                            <span>
                              Final score{" "}
                              {row.finalScore !== null ? (
                                <span className="num font-medium text-ink">{formatScore(row.finalScore)}</span>
                              ) : (
                                "—"
                              )}
                            </span>
                          </div>
                        </div>
                        <div className="shrink-0">
                          <DeliveredQuestionAction assessmentId={assessment.assessmentId} row={row} />
                        </div>
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
            <div className="plate-foot">
              <p className="helper">
                Only a finished Attempt counts against the policy; a Session abandoned before its first Turn does not.
                Your Attempts and Final Score are scoped to the Assessment you took them under
              </p>
            </div>
          </section>
        ) : null}

        <section className="plate mt-6 scroll-mt-24" aria-labelledby="ready-title" id="ready">
          <div className="plate-head">
            <SectionHeading
              title="Ready Questions"
              subtitle="Direct-delivery Questions for your Function: only Questions that pass their readiness gate are takeable. Attempt counts are finished Attempts; abandoned starts do not count. An open Session stays resumable even if its Question is being revalidated"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Stamp tone="neutral">{readyCount} available</Stamp>
              {remainingTotal > 0 ? <Stamp tone="measure">{remainingTotal} attempts left</Stamp> : null}
            </div>
          </div>

          {workspace.readyQuestions.length === 0 ? (
            <div className="plate-body">
              <p className="body-copy muted">
                No Ready Questions for {workspace.functionName ?? "your Department"} yet. A Question appears here once
                its developer material and Validation are current; your admin can see the exact reason it is waiting
                in the Config View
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
                          <span className="row-title">{row.title}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-2">
                            <span className="micro faint">{row.questionKey}</span>
                            {row.activeSessionId !== null ? (
                              <Stamp tone="pending">Session in progress</Stamp>
                            ) : null}
                            {row.resumeOnly ? <Stamp tone="neutral">Resume only</Stamp> : null}
                            {row.awaitingAssessment > 0 ? (
                              <span className="helper">
                                {row.awaitingAssessment} with no score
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
                          <span className="helper faint">
                            {row.unlimitedAttempts ? "No attempt limit" : `${row.remainingAttempts} remaining`}
                          </span>
                        </td>
                        <td className="hidden whitespace-nowrap sm:table-cell">
                          {row.finalScore !== null ? (
                            <span className="num font-medium">{formatScore(row.finalScore)}</span>
                          ) : row.awaitingAssessment > 0 ? (
                            <span className="helper faint">
                              {ATTEMPT_STATUS_COPY.unscored.label}
                            </span>
                          ) : (
                            <span className="helper faint">—</span>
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
                            <span className="helper faint">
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
                        <div className="row-title">{row.title}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <TypeMark type={row.type} />
                          {row.finalScore !== null ? (
                            <span className="num font-medium">{formatScore(row.finalScore)}</span>
                          ) : row.awaitingAssessment > 0 ? (
                            <span className="helper faint">
                              {ATTEMPT_STATUS_COPY.unscored.label}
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
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 helper faint">
                      <span>
                        {row.unlimitedAttempts
                          ? `${row.attemptsUsed} attempt${row.attemptsUsed === 1 ? "" : "s"} · Unlimited`
                          : `${row.attemptsUsed} of ${row.maxAttempts} attempts`}
                      </span>
                      <span>{row.unlimitedAttempts ? "No attempt limit" : `${row.remainingAttempts} remaining`}</span>
                      {row.activeSessionId !== null ? <Stamp tone="pending">In progress</Stamp> : null}
                      {row.resumeOnly ? <Stamp tone="neutral">Resume only</Stamp> : null}
                      {!row.canStart && row.activeSessionId === null ? <span>Limit reached</span> : null}
                      {row.awaitingAssessment > 0 ? <span>{row.awaitingAssessment} with no score</span> : null}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="plate-foot">
            <p className="helper">
              Your admin sets each Question&apos;s Attempt Policy. Only a finished Attempt counts against it; a Session
              abandoned before its first Turn does not
            </p>
          </div>
        </section>

        <div className="mt-6 grid gap-6 xl:grid-cols-12">
          <section className="plate min-w-0 xl:col-span-8" aria-labelledby="history-title" id="history">
            <div className="plate-head">
              <SectionHeading
                title="Your Attempts"
                subtitle={`Every finished Attempt, read-only. An instrumented Conversation is scored asynchronously behind the Not calibrated label; a Conversation with no instrument reads ${ATTEMPT_STATUS_COPY.unscored.label} rather than being given a fabricated score`}
              />
              <Stamp tone="neutral">{reportRows.length} recorded</Stamp>
            </div>
            <div className="table-wrap">
              <table className="data-table min-w-[720px]">
                <thead>
                  <tr>
                    <th>Question</th>
                    <th className="hidden sm:table-cell">Type</th>
                    <th className="hidden sm:table-cell">Outcome</th>
                    <th>Finished</th>
                    <th className="text-right">Report</th>
                  </tr>
                </thead>
                <tbody>
                  {reportRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-muted">
                        No finished Attempts yet. Finish a Question and its record appears here
                      </td>
                    </tr>
                  ) : (
                    reportRows.map((row) => (
                      <tr key={row.sessionId}>
                        <td>
                          <span className="row-title">{row.questionTitle}</span>
                          <span className="mt-1 block micro faint">{row.questionKey}</span>
                        </td>
                        <td className="hidden sm:table-cell">
                          <TypeMark type={row.type} />
                        </td>
                        <td className="hidden sm:table-cell">
                          {row.attemptStatus === "unscored" ? (
                            // No score is plain text, not a state marker: nothing
                            // is pending and nothing will change (#174).
                            <span className="helper">{ATTEMPT_STATUS_COPY.unscored.label}</span>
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
                              {row.type === "conversation" ? (
                                <Stamp tone="neutral">{CONVERSATION_INSTRUMENT_LABEL}</Stamp>
                              ) : null}
                            </span>
                          ) : (
                            // Defensive: never print a raw stored token. A
                            // `scored` Attempt with no stored total still reads
                            // as a word, not as `scored`.
                            <Stamp tone="neutral">
                              {row.attemptStatus ? ATTEMPT_STATUS_COPY[row.attemptStatus].label : "—"}
                            </Stamp>
                          )}
                        </td>
                        <td className="num text-muted">{formatUtcTimestamp(row.endedAt)}</td>
                        <td className="text-right">
                          <Link href={`/sessions/${row.sessionId}`} className="btn btn-secondary btn-sm">
                            Report
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="plate-foot">
              <p className="helper">
                Read-only. You see only your own reports; Preview Sessions are admin-only and never Attempts
              </p>
            </div>
          </section>

          <aside className="min-w-0 xl:col-span-4">
            <section className="panel">
              <div className="plate-head">
                <SectionHeading title="How a Session works" subtitle="What the engine guarantees while you work" />
              </div>
              <div className="plate-body space-y-3 body-copy muted">
                <p>
                  <span className="font-medium text-graphite">One Session at a time.</span> Only one live Session per
                  Question is allowed, and it survives a refresh, a dropped connection or a deployment — open this page
                  again and the Session resumes from its last recorded event
                </p>
                <p>
                  <span className="font-medium text-graphite">Time limits are real.</span> A Session that runs out of
                  time with no Turns is abandoned and uses no Attempt. One that already has Turns is finished as an
                  Attempt so your work is assessed rather than discarded
                </p>
                <p>
                  <span className="font-medium text-graphite">Caps are explained.</span> If a Turn, token, file-size or
                  rate limit is hit, the Session says what happened and what to do instead of failing silently
                </p>
                <p>
                  <span className="font-medium text-graphite">Conversations are assessed behind a label.</span> An
                  instrumented Conversation is judged asynchronously and scored with its field evidence attached; the
                  label says the instrument is not calibrated yet. A Conversation with no instrument reads{" "}
                  {ATTEMPT_STATUS_COPY.unscored.label}
                </p>
              </div>
              <div className="plate-foot">
                <span className="helper faint">
                  {noScoreAttempts > 0 ? `${noScoreAttempts} Conversation Attempt${noScoreAttempts === 1 ? "" : "s"} with no score` : "Session reports are frozen at finish"}
                </span>
              </div>
            </section>
          </aside>
        </div>
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>Employee view · Assessments and Ready Questions for your Function</span>
          <span>Preview Sessions are stored but never become Attempts</span>
        </div>
      </footer>
    </div>
  );
}

/** "2 of 2 attempts" / "3 attempts · Unlimited" for one delivered Question row. */
function deliveredAttemptsCopy(row: DeliveredAssessmentQuestion): string {
  if (row.unlimitedAttempts) {
    return `${row.attemptsUsed} attempt${row.attemptsUsed === 1 ? "" : "s"} · Unlimited`;
  }
  return `${row.attemptsUsed} of ${row.maxAttempts} attempt${row.maxAttempts === 1 ? "" : "s"}`;
}

/**
 * The Start/Resume control for one delivered Question. A live Session is resumed
 * through the Assessment that owns it; otherwise the link carries this
 * Assessment's id so the Session freezes the right published version.
 */
function DeliveredQuestionAction({
  assessmentId,
  row,
}: {
  assessmentId: number;
  row: DeliveredAssessmentQuestion;
}) {
  if (row.activeSession !== null) {
    const href =
      row.activeSession.assessmentId === null
        ? `/employee/questions/${row.questionKey}`
        : `/employee/questions/${row.questionKey}?assessmentId=${row.activeSession.assessmentId}`;
    return (
      <Link href={href} className="btn btn-primary btn-sm">
        Resume
      </Link>
    );
  }
  if (row.canStart) {
    return (
      <Link href={`/employee/questions/${row.questionKey}?assessmentId=${assessmentId}`} className="btn btn-primary btn-sm">
        Start
      </Link>
    );
  }
  return (
    <span className="helper faint">{row.available ? "Attempt limit reached" : "Not available yet"}</span>
  );
}

