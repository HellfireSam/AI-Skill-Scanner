import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminIdentity } from "@/lib/auth/server";
import { getLatestValidation, getQuestionByKey, listEvidenceSessions } from "@/lib/repository";
import { checkReadiness } from "@/lib/readiness";
import { formatScore, formatUtcTimestamp } from "@/lib/format";
import { bandOf } from "@/lib/scoring";
import { BandStamp, PageHeader, SectionHeading, Stamp, StatusStamp, TypeMark } from "@/components/ui";
import { QUESTION_TYPE_LABELS } from "@/lib/types";
import { ATTEMPT_STATUS_COPY, SESSION_STATUS_COPY, statusMarkerClass } from "@/lib/vocabulary";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Evidence register" };

export default async function EvidenceRegisterPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const { organizationId } = await requireAdminIdentity();
  const question = await getQuestionByKey(organizationId, key);
  if (!question) notFound();

  const [rows, validation] = await Promise.all([
    listEvidenceSessions(organizationId, { questionId: question.id }),
    getLatestValidation(organizationId, question.id),
  ]);
  const readiness = checkReadiness(question, validation);
  const attempts = rows.filter((row) => row.origin === "examinee");
  const previews = rows.filter((row) => row.origin === "preview");
  const correctCount = question.options.filter((option) => option.isCorrect).length;

  return (
    <div>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/questions">Question log</Link>
        <span>/</span>
        <Link href={`/admin/questions/${question.key}/config`}>{question.functionName}</Link>
        <span>/</span>
        <span>Evidence</span>
      </nav>

      <PageHeader
        title={`${question.title} · evidence`}
        subtitle="Every stored Attempt is an immutable record: the evidence used to explain its result and to replay how the Session unfolded. Preview Sessions are kept separate because a preview never becomes an Attempt."
        meta={
          <>
            <TypeMark type={question.type} multiSelect={correctCount > 1} />
            <StatusStamp status={readiness.status} reason={readiness.reason} />
            <Stamp tone="neutral">
              {attempts.length} Attempt{attempts.length === 1 ? "" : "s"} · {previews.length} Preview
              {previews.length === 1 ? "" : "s"}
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

      <section aria-label="Employee Attempts">
        <div className="group-head">
          <span className="group-label">Employee Attempts</span>
          <span className="group-rule" />
          <span className="group-note">stored, scored, scoring or not assessed</span>
        </div>
        <div className="plate-focus">
          <div className="plate-head">
            <SectionHeading
              title="Attempts"
              subtitle="One row per finished examinee Session. Open the Evidence Plate for the active path, scoring evidence and provenance."
            />
            <Stamp tone="neutral">{QUESTION_TYPE_LABELS[question.type]}</Stamp>
          </div>
          <div className="table-wrap">
            <table className="data-table min-w-[760px]">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th className="hidden sm:table-cell">Outcome</th>
                  <th className="hidden w-[120px] lg:table-cell">Attempt</th>
                  <th>Finished</th>
                  <th className="text-right">Evidence</th>
                </tr>
              </thead>
              <tbody>
                {attempts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-[12.5px] text-muted">
                      No employee Attempts yet. An Attempt appears here when an employee finishes a Session.
                    </td>
                  </tr>
                ) : (
                  attempts.map((row) => (
                    <tr key={row.sessionId}>
                      <td>
                        <span className="font-medium text-ink">{row.employeeName ?? "Unknown employee"}</span>
                        <span className="mt-1 block text-[13px] text-faint">Session #{row.sessionId}</span>
                      </td>
                      <td className="hidden sm:table-cell">
                        {row.attemptStatus === "unscored" ? (
                          <span className={statusMarkerClass(ATTEMPT_STATUS_COPY.unscored.tone)}>
                            {ATTEMPT_STATUS_COPY.unscored.label}
                          </span>
                        ) : row.attemptStatus === "scored" && row.resultScore !== null ? (
                          <span className="inline-flex flex-wrap items-center gap-2">
                            <span className="num font-medium">{formatScore(row.resultScore)}</span>
                            <BandStamp band={bandOf(row.resultScore)} />
                          </span>
                        ) : row.attemptStatus ? (
                          <span className={statusMarkerClass(ATTEMPT_STATUS_COPY[row.attemptStatus].tone)}>
                            {ATTEMPT_STATUS_COPY[row.attemptStatus].label}
                          </span>
                        ) : (
                          <span className="text-[13px] text-faint">—</span>
                        )}
                      </td>
                      <td className="hidden text-[13px] text-muted lg:table-cell">
                        {row.attemptId !== null ? `#${row.attemptId}` : "—"}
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
              {attempts.length} Attempt{attempts.length === 1 ? "" : "s"} · An instrumented Conversation Attempt is scored
              behind the not-calibrated label; a Conversation with no instrument stays not assessed and is never banded.
              Employees can open their own evidence read-only.
            </p>
          </div>
        </div>
      </section>

      <section aria-label="Preview Sessions" className="mt-12">
        <div className="group-head">
          <span className="group-label">Preview Sessions</span>
          <span className="group-rule" />
          <span className="group-note">admin runs · never Attempts</span>
        </div>
        <div className="plate">
          <div className="plate-head">
            <SectionHeading
              title="Previews, not Attempts"
              subtitle="An admin Preview Run is a real Session with its real harness and evidence. It is flagged here and never appears in Attempt counts or analytics."
            />
            <Stamp tone="pending">Preview · not recorded as an Attempt</Stamp>
          </div>
          <div className="table-wrap">
            <table className="data-table min-w-[760px]">
              <thead>
                <tr>
                  <th>Origin</th>
                  <th className="hidden sm:table-cell">Result</th>
                  <th className="hidden lg:table-cell">Status</th>
                  <th>Finished</th>
                  <th className="text-right">Evidence</th>
                </tr>
              </thead>
              <tbody>
                {previews.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-[12.5px] text-muted">
                      No Preview Sessions stored. Open the Examinee View as an admin to create one; it is stored as
                      evidence and never becomes an Attempt.
                    </td>
                  </tr>
                ) : (
                  previews.map((row) => (
                    <tr key={row.sessionId}>
                      <td>
                        <span className="font-medium text-ink">Preview</span>
                        <span className="mt-1 block text-[13px] text-faint">Session #{row.sessionId}</span>
                      </td>
                      <td className="hidden sm:table-cell">
                        {row.resultScore !== null ? (
                          <span className="inline-flex flex-wrap items-center gap-2">
                            <span className="num font-medium">{formatScore(row.resultScore)}</span>
                            <BandStamp band={bandOf(row.resultScore)} />
                            <span className="text-[13px] text-faint">preview score · not an Attempt</span>
                          </span>
                        ) : row.judgeStatus === "pending" ? (
                          <span className={statusMarkerClass(ATTEMPT_STATUS_COPY.scoring.tone)}>
                            {ATTEMPT_STATUS_COPY.scoring.label}
                          </span>
                        ) : row.judgeStatus === "failed" ? (
                          <span className={statusMarkerClass(ATTEMPT_STATUS_COPY.failed.tone)}>
                            {ATTEMPT_STATUS_COPY.failed.label}
                          </span>
                        ) : (
                          <span className={statusMarkerClass(ATTEMPT_STATUS_COPY.unscored.tone)}>
                            {ATTEMPT_STATUS_COPY.unscored.label}
                          </span>
                        )}
                      </td>
                      <td className="hidden lg:table-cell">
                        <Stamp tone={SESSION_STATUS_COPY[row.status].tone}>{SESSION_STATUS_COPY[row.status].label}</Stamp>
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
              {previews.length} Preview Session{previews.length === 1 ? "" : "s"} · visible to admins only; employees
              cannot read a Preview Session and none reaches analytics.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
