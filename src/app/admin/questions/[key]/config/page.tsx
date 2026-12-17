import Link from "next/link";
import { notFound } from "next/navigation";
import { countAttempts } from "@/lib/repository";
import { getAssessmentWeights } from "@/lib/assessment-repository";
import { requireAdminIdentity } from "@/lib/auth/server";
import { approvedAgentModels } from "@/lib/operator-console";
import { findCatalogModel, resolveProviderCatalog } from "@/lib/provider/catalog";
import { isPromptingCustomisationEnabled } from "@/lib/feature-flags";
import { buildConfigurationWorkbench } from "@/lib/configuration-service";
import { ConfigEditor } from "@/components/config/ConfigEditor";
import { configLedeFor } from "@/lib/question-config";
import { ValidatePanel } from "@/components/config/ValidatePanel";
import { PageHeader, TypeMark } from "@/components/ui";
import { DownloadIcon } from "@/components/icons";
import { LifecycleAction } from "@/components/config/LifecycleAction";
import { exportConfigUnavailableReason, questionConfigFileName } from "@/lib/question-config-file";
import { ARCHIVED_STATE, statusMarkerClass } from "@/lib/vocabulary";
import { isAnswerKeyQuestionType } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * The per-Question config workbench (ADR-0027 Phase 3).
 *
 * Four tabs — Question, Scoring, Agent and Reference conversation (#183) — under
 * one action bar, with the execution certificate fixed in the aside. The page is
 * an Organization Admin capability inside Assessments (#395): the operator
 * deployment flag does not gate Question authoring; Platform, Usage & cost and
 * the Configuration Register remain operator-gated.
 *
 * The workbench client shell owns the active tab and renders the Validation rail
 * as its aside child, so the rail, the workbench and the replay log's edit links
 * share the tab state (#181, #183).
 */
export default async function ConfigPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const { organizationId } = await requireAdminIdentity();
  const workbench = await buildConfigurationWorkbench(organizationId, key);
  if (!workbench) notFound();
  const attempts = await countAttempts(organizationId, workbench.question.id);
  const { question, readiness, validation, latestRun } = workbench;
  // #428: the owning Assessment's current weights for the stale marker on the
  // Validation rail and Replay log; null when the Question has no owning Assessment.
  const owningAssessment =
    question.ownerAssessmentId === null || question.ownerAssessmentId === undefined
      ? null
      : await getAssessmentWeights(question.ownerAssessmentId, organizationId);
  const structuralOk = isAnswerKeyQuestionType(question.type) ? false : readiness.hasMaterial;
  const approvedModels = approvedAgentModels();
  const catalog = resolveProviderCatalog();
  const visionModels = approvedModels.filter(
    (modelId) => findCatalogModel(catalog, modelId)?.capabilities.vision === true,
  );
  const structuralReason = structuralOk ? "" : readiness.reason;
  const workbenchRevision = `${question.configurationVersion ?? "none"}-${validation?.id ?? "none"}-${readiness.status}`;
  // Export config (#208/#319): the page-head icon downloads the saved version. The
  // disabled state names the same reason the seam would refuse.
  const configurationVersion = question.configurationVersion;
  const exportReason = exportConfigUnavailableReason(configurationVersion);

  return (
    <div>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/assessments">Assessments</Link>
        <span>/</span>
        <span>Question configuration</span>
      </nav>

      <PageHeader
        kicker={
          <>
            <TypeMark type={question.type} />
            <span className="page-kicker-sep" aria-hidden="true">
              ·
            </span>
            <span>Question configuration</span>
          </>
        }
        title={question.title}
        subtitle={configLedeFor(question.type)}
        meta={
          question.archived ? (
            <span className={statusMarkerClass(ARCHIVED_STATE.tone)}>{ARCHIVED_STATE.label}</span>
          ) : undefined
        }
        actions={
          <div className="config-head-actions">
            <div className="config-head-actions-row">
            {exportReason === null && configurationVersion !== null ? (
              <a
                className="btn btn-secondary inline-flex w-10 items-center justify-center px-0"
                href={`/api/admin/questions/${encodeURIComponent(question.key)}/configuration/export`}
                download={questionConfigFileName(question.key, configurationVersion)}
                aria-label="Export configuration"
                title="Export configuration"
              >
                <DownloadIcon aria-hidden="true" />
              </a>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-secondary inline-flex w-10 items-center justify-center px-0"
                  disabled
                  aria-label="Export configuration"
                  aria-describedby="export-config-reason"
                  title={exportReason ?? "Export configuration"}
                >
                  <DownloadIcon aria-hidden="true" />
                </button>
                {/* #208: the disabled reason is visible beside the action, not only
                    in a hover tooltip. */}
                <span id="export-config-reason" className="max-w-[220px] text-[12px] leading-snug text-muted">
                  {exportReason}
                </span>
              </>
            )}
            <Link href={`/admin/questions/${question.key}/sessions`} className="btn btn-secondary">
              Reports{attempts > 0 ? ` (${attempts})` : ""}
            </Link>
            {readiness.status === "ready" ? (
              <Link href={`/admin/questions/${question.key}/examinee`} className="btn btn-primary">
                Open examinee view
              </Link>
            ) : null}
            </div>
            <LifecycleAction questionKey={question.key} archived={question.archived} attempts={attempts} />
          </div>
        }
      />

      <ConfigEditor
        key={workbenchRevision}
        workbench={workbench}
        approvedModels={approvedModels}
        visionModels={visionModels}
        promptingCustomisationEnabled={isPromptingCustomisationEnabled()}
      >
        <ValidatePanel
          questionKey={question.key}
          questionType={question.type}
          structuralOk={structuralOk}
          structuralReason={structuralReason}
          status={readiness.status}
          reason={readiness.reason}
          initialValidation={validation}
          initialRun={latestRun}
          owningAssessment={owningAssessment}
        />
      </ConfigEditor>
    </div>
  );
}
