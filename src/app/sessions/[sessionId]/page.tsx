import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppTopbar } from "@/components/AppTopbar";
import { SessionReport } from "@/components/report/SessionReport";
import { CONVERSATION_INSTRUMENT_LABEL } from "@/lib/types";
import { PageHeader, Stamp, TypeMark, BandStamp } from "@/components/ui";
import { createArtifactDownloadUrl, createQuestionAssetDownloadUrl } from "@/lib/artifact-url";
import { canReadSession, parseSessionId } from "@/lib/engine/http";
import { getSessionAccess, getSessionReport, getSessionEvents } from "@/lib/engine";
import { turnEventSeqsFromEvents } from "@/lib/report-transcript";
import { currentIdentity, homePathFor } from "@/lib/auth/server";
import { ATTEMPT_STATUS_COPY, PREVIEW_NOT_ATTEMPT_LABEL, SESSION_STATUS_COPY } from "@/lib/vocabulary";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Session report" };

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
  const homeHref = homePathFor(identity.role);
  const header = <AppTopbar identity={identity} homeHref={homeHref} />;

  // Abandoned Sessions never carry frozen evidence; a direct link is treated as
  // a missing record rather than rendering an empty plate.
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
              {report.preview ? <Stamp tone="pending">{PREVIEW_NOT_ATTEMPT_LABEL}</Stamp> : null}
              {report.result?.band ? <BandStamp band={report.result.band} /> : null}
              {report.questionType === "conversation" ? (
                report.result ? (
                  <Stamp tone="neutral">{CONVERSATION_INSTRUMENT_LABEL}</Stamp>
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
            <Link href={backHref} className="btn btn-secondary">
              {admin ? "Back to Sessions" : "Back to your home"}
            </Link>
          }
        />

        <SessionReport
          report={report}
          artifactUrls={artifactUrls}
          assetUrls={assetUrls}
          turnEventSeqs={turnEventSeqs}
        />
      </main>
    </div>
  );
}
