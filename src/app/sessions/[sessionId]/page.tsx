import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppTopbar } from "@/components/AppTopbar";
import { SessionReport } from "@/components/report/SessionReport";
import { PageHeader, Stamp, TypeMark } from "@/components/ui";
import { createArtifactDownloadUrl, createQuestionAssetDownloadUrl } from "@/lib/artifact-url";
import { canReadSession, parseSessionId } from "@/lib/engine/http";
import { getSessionAccess, getSessionReport, getSessionEvents, getPeerComparison } from "@/lib/engine";
import { getQuestionAtConfigurationVersion, getQuestionByKey } from "@/lib/repository";
import { turnEventSeqsFromEvents } from "@/lib/report-transcript";
import { currentIdentity, homePathFor } from "@/lib/auth/server";
import { buildAttemptReportHref } from "@/lib/assessment-attempts";
import { findSessionAssessmentReportTarget } from "@/lib/employee-assessment-result";
import { ATTEMPT_STATUS_COPY, SESSION_STATUS_COPY } from "@/lib/vocabulary";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Session report" };

/**
 * `getPeerComparison` excludes the viewed employee's own Attempts by id. A
 * Preview Session has no employee to exclude, and no stored employee id is
 * negative, so this sentinel means "exclude nobody".
 */
const NO_VIEWED_EMPLOYEE = -1;

/** Mints app-signed short-lived download URLs; a page still renders if signing is unconfigured. */
function artifactUrlsFor(
  organizationId: number,
  artifacts: { id: number }[],
): Record<number, string> {
  const urls: Record<number, string> = {};
  for (const artifact of artifacts) {
    try {
      urls[artifact.id] = createArtifactDownloadUrl(artifact.id, organizationId).url;
    } catch {
      // No signing secret configured: render the metadata without a link.
    }
  }
  return urls;
}

/** Mints app-signed short-lived download URLs for forwarded Material assets. */
function assetUrlsFor(organizationId: number, assets: { id: number }[]): Record<number, string> {
  const urls: Record<number, string> = {};
  for (const asset of assets) {
    try {
      urls[asset.id] = createQuestionAssetDownloadUrl(asset.id, organizationId).url;
    } catch {
      // No signing secret configured: render the metadata without a link.
    }
  }
  return urls;
}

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

  const [report, events] = await Promise.all([
    getSessionReport(identity.organizationId, sessionId),
    getSessionEvents(identity.organizationId, sessionId),
  ]);
  // The frozen evidence keeps each Turn's ordinal but not its prompt Event
  // sequence; the Event log anchors guardrail notices to the moment they happened.
  const turnEventSeqs = turnEventSeqsFromEvents(events);
  // The Related course placeholder and the peer seam both need the Question the
  // Attempt was pinned to: its stable id and its plain-word field source
  // references come from the Session's own configuration version, never a later
  // edit. A missing version row falls back to the current record for the id, but
  // then no course reference is mapped — the report never borrows a revision the
  // Attempt was not scored against.
  let question =
    report.configurationVersion !== null
      ? await getQuestionAtConfigurationVersion(
          identity.organizationId,
          report.questionKey,
          report.configurationVersion,
        )
      : null;
  const pinnedInstrumentResolved = question !== null;
  question ??= await getQuestionByKey(identity.organizationId, report.questionKey);
  // "Peers" are the other employees' scored Attempts at this Question. Unscored
  // records carry no Scoring section and load no peers.
  const peerComparison =
    report.result !== null && question !== null
      ? await getPeerComparison(identity.organizationId, question.id, report.employee?.id ?? NO_VIEWED_EMPLOYEE)
      : null;
  const fieldSourceRefs: Record<string, string | null> = {};
  const instrumentFields =
    report.configurationVersion === null || pinnedInstrumentResolved ? (question?.fields ?? []) : [];
  for (const field of instrumentFields) fieldSourceRefs[field.key] = field.sourceRef ?? null;
  const artifactUrls = artifactUrlsFor(identity.organizationId, report.artifacts);
  const assetUrls = assetUrlsFor(identity.organizationId, report.materialAssets);
  const backHref = admin ? `/admin/questions/${report.questionKey}/sessions` : homeHref;

  return (
    <div className="shell">
      {header}
      <main className="wrap">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          {admin ? (
            <>
              <Link href="/admin/questions">Question log</Link>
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
                report.judgeStatus === "pending" ? (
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
              <Link href={backHref} className="btn btn-secondary">
                {admin ? "Back to Sessions" : "Back to your home"}
              </Link>
            </>
          }
        />

        <SessionReport
          report={report}
          artifactUrls={artifactUrls}
          assetUrls={assetUrls}
          turnEventSeqs={turnEventSeqs}
          peerComparison={peerComparison}
          fieldSourceRefs={fieldSourceRefs}
        />
      </main>
    </div>
  );
}
