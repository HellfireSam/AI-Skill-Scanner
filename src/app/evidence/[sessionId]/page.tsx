import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppTopbar } from "@/components/AppTopbar";
import { EvidencePlate } from "@/components/evidence/EvidencePlate";
import { CONVERSATION_INSTRUMENT_LABEL } from "@/lib/types";
import { PageHeader, Stamp, TypeMark, BandStamp } from "@/components/ui";
import { createArtifactDownloadUrl, createQuestionAssetDownloadUrl } from "@/lib/artifact-url";
import { canReadSession, parseSessionId } from "@/lib/engine/http";
import { getSessionAccess, getSessionEvidence } from "@/lib/engine";
import { currentIdentity, homePathFor } from "@/lib/auth/server";
import { ATTEMPT_STATUS_COPY, SESSION_STATUS_COPY } from "@/lib/vocabulary";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Evidence" };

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

export default async function EvidencePage({ params }: { params: Promise<{ sessionId: string }> }) {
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
  // Employees read only their own examinee evidence; an admin reads the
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
            title="Evidence is frozen at finish"
            subtitle="This Session is still active. Its Attempt or Preview record is created when it finishes, and the Evidence Plate reads only that stored record."
            actions={
              <Link href={homeHref} className="btn btn-secondary">
                {admin ? "Back to the dashboard" : "Back to your home"}
              </Link>
            }
          />
        </main>
        <footer className="footer">
          <div className="footer-inner">
            <span>Read-only evidence</span>
            <span>Preview Sessions are never Attempts</span>
          </div>
        </footer>
      </div>
    );
  }

  const evidence = await getSessionEvidence(identity.organizationId, sessionId);
  const artifactUrls = artifactUrlsFor(identity.organizationId, evidence.artifacts);
  const assetUrls = assetUrlsFor(identity.organizationId, evidence.materialAssets);
  const backHref = admin ? `/admin/questions/${evidence.questionKey}/evidence` : homeHref;

  return (
    <div className="shell">
      {header}
      <main className="wrap">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          {admin ? (
            <>
              <Link href="/admin/questions">Question log</Link>
              <span>/</span>
              <Link href={`/admin/questions/${evidence.questionKey}/evidence`}>Evidence register</Link>
              <span>/</span>
              <span>Evidence</span>
            </>
          ) : (
            <>
              <Link href={homeHref}>Employee home</Link>
              <span>/</span>
              <span>Evidence</span>
            </>
          )}
        </nav>

        <PageHeader
          title={evidence.questionTitle}
          subtitle={
            evidence.preview
              ? "A Preview Session's stored record, section by section: the same evidence an Attempt keeps and its preview score, flagged because a preview never becomes an Attempt."
              : evidence.questionType === "conversation"
                ? "The stored record of this Conversation Session: the score at a glance, the field evidence behind it, the active path, the declared Submission and the guardrail verdicts."
                : "The stored record of this Attempt: the score at a glance, the rubric field evidence behind it, the agent output and the configuration that produced it."
          }
          meta={
            <>
              <TypeMark type={evidence.questionType} />
              <Stamp tone={SESSION_STATUS_COPY[evidence.status].tone}>{SESSION_STATUS_COPY[evidence.status].label}</Stamp>
              {evidence.preview ? <Stamp tone="pending">Preview · not an Attempt</Stamp> : null}
              {evidence.result?.band ? <BandStamp band={evidence.result.band} /> : null}
              {evidence.questionType === "conversation" ? (
                evidence.result ? (
                  <Stamp tone="neutral">{CONVERSATION_INSTRUMENT_LABEL}</Stamp>
                ) : evidence.judgeStatus === "pending" ? (
                  <Stamp tone={ATTEMPT_STATUS_COPY.scoring.tone}>{ATTEMPT_STATUS_COPY.scoring.label}</Stamp>
                ) : evidence.judgeStatus === "failed" ? (
                  <Stamp tone={ATTEMPT_STATUS_COPY.failed.tone}>{ATTEMPT_STATUS_COPY.failed.label}</Stamp>
                ) : (
                  <Stamp tone={ATTEMPT_STATUS_COPY.unscored.tone}>{ATTEMPT_STATUS_COPY.unscored.label}</Stamp>
                )
              ) : null}
            </>
          }
          actions={
            <Link href={backHref} className="btn btn-secondary">
              {admin ? "Back to evidence register" : "Back to your home"}
            </Link>
          }
        />

        <EvidencePlate evidence={evidence} artifactUrls={artifactUrls} assetUrls={assetUrls} />
      </main>
      <footer className="footer">
        <div className="footer-inner">
          <span>Read-only evidence · scores are never recalculated here</span>
          <span>Preview Sessions are never Attempts and never enter analytics</span>
        </div>
      </footer>
    </div>
  );
}
