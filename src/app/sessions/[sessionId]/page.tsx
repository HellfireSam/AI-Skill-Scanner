import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppTopbar } from "@/components/AppTopbar";
import { SessionReport } from "@/components/report/SessionReport";
import { PageHeader, Stamp, TypeMark } from "@/components/ui";
import { canReadSession, parseSessionId } from "@/lib/engine/http";
import { getSessionAccess, getSessionReportView } from "@/lib/engine";
import { currentIdentity, homePathFor } from "@/lib/auth/server";
import { buildAttemptReportHref } from "@/lib/assessment-attempts";
import { findSessionAssessmentReportTarget } from "@/lib/employee-assessment-result";
import { ATTEMPT_STATUS_COPY, SESSION_STATUS_COPY } from "@/lib/vocabulary";
import "../../styles/report.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Session report" };

/**
 * `Session report` page (#359): access check, employee redirect and rendering
 * only. The Session report read model (`getSessionReportView`) resolves the
 * pinned Question and its field source references, the Turn Event anchors, the
 * peer comparison and the deliverable/material download views; this route never
 * queries the repository directly or re-reads the Event log itself.
 */
export default async function SessionReportPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId: rawSessionId } = await params;
  const identity = await currentIdentity();
  if (!identity) redirect("/login");
  const sessionId = parseSessionId(rawSessionId);
  if (sessionId === null) notFound();

  let access: Awaited<ReturnType<typeof getSessionAccess>>;
  try {
    access = await getSessionAccess(identity.organizationId, sessionId);
  } catch {
    notFound();
  }
  // Employees read only their own examinee records; an admin reads the
  // Organization's Attempts and Preview Sessions. Forbidden and missing look the
  // same so the route never reveals another tenant's or colleague's record.
  if (!canReadSession(identity, access)) notFound();

  const admin = identity.role === "admin";
  // The per-Question Session report is an admin surface (#344; settled decision
  // 7): an employee is sent to the Assessment report for the Attempt their
  // Session ran under, and a Session that is not part of an Assessment (legacy
  // direct delivery) is refused rather than shown as an employee report.
  if (!admin) {
    const target = await findSessionAssessmentReportTarget(identity.organizationId, sessionId);
    if (target === null) notFound();
    redirect(buildAttemptReportHref(target.assessmentId, target.attemptNumber));
  }

  const homeHref = homePathFor(identity.role);
  const header = <AppTopbar identity={identity} homeHref={homeHref} />;

  // Abandoned Sessions never carry frozen evidence; a direct link is treated as
  // a missing record rather than rendering an empty report.
  if (access.status === "abandoned") notFound();

  if (access.status === "active") {
    return (
      <div className="shell">
        {header}
        <main className="wrap">
          <PageHeader
            title="Session report is frozen at finish"
            actions={
              <Link href={homeHref} className="btn btn-secondary">
                {admin ? "Back to the dashboard" : "Back to your home"}
              </Link>
            }
          />
        </main>
        <footer className="footer">
          <div className="footer-inner">
            <span>Read-only report</span>
            <span>Preview Sessions are never Attempts</span>
          </div>
        </footer>
      </div>
    );
  }

  const view = await getSessionReportView(identity.organizationId, sessionId);
  const { report } = view;
  const backHref = admin ? `/admin/questions/${report.questionKey}/sessions` : homeHref;

  return (
    <div className="shell">
      {header}
      <main className="wrap">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          {admin ? (
            <>
              <Link href="/admin/assessments">Assessments</Link>
              <span>/</span>
              <Link href={`/admin/questions/${report.questionKey}/sessions`}>Sessions</Link>
              <span>/</span>
              <span>Session report</span>
            </>
          ) : (
            <>
              <Link href={homeHref}>Employee home</Link>
              <span>/</span>
              <span>Session report</span>
            </>
          )}
        </nav>

        <PageHeader
          title={report.questionTitle}
          meta={
            <>
              <TypeMark type={report.questionType} />
              <Stamp tone={SESSION_STATUS_COPY[report.status].tone}>{SESSION_STATUS_COPY[report.status].label}</Stamp>
              {report.result === null ? (
                report.attempt?.status === "pending" ? (
                  <Stamp tone={ATTEMPT_STATUS_COPY.pending.tone}>{ATTEMPT_STATUS_COPY.pending.label}</Stamp>
                ) : report.judgeStatus === "pending" ? (
                  <Stamp tone={ATTEMPT_STATUS_COPY.scoring.tone}>{ATTEMPT_STATUS_COPY.scoring.label}</Stamp>
                ) : report.judgeStatus === "failed" ? (
                  <Stamp tone={ATTEMPT_STATUS_COPY.failed.tone}>{ATTEMPT_STATUS_COPY.failed.label}</Stamp>
                ) : (
                  <Stamp tone={ATTEMPT_STATUS_COPY.unscored.tone}>{ATTEMPT_STATUS_COPY.unscored.label}</Stamp>
                )
              ) : null}
            </>
          }
          actions={
            <>
              {admin ? (
                <a
                  href={`/api/admin/sessions/${report.sessionId}/report.csv`}
                  className="btn btn-secondary"
                  download={`session-${report.sessionId}-report.csv`}
                >
                  Export CSV
                </a>
              ) : null}
              <Link href={backHref} className="btn btn-secondary">
                {admin ? "Back to Sessions" : "Back to your home"}
              </Link>
            </>
          }
        />

        <SessionReport
          report={report}
          artifactUrls={view.artifactUrls}
          assetUrls={view.assetUrls}
          turnEventSeqs={view.turnEventSeqs}
          peerComparison={view.peerComparison}
          fieldBehaviours={view.fieldBehaviours}
        />
      </main>
    </div>
  );
}
