import Link from "next/link";
import { notFound } from "next/navigation";
import { countAttempts, listFunctions } from "@/lib/repository";
import { requireAdminIdentity } from "@/lib/auth/server";
import { isOperatorConsoleEnabled, approvedAgentModels } from "@/lib/operator-console";
import { buildConfigurationWorkbench } from "@/lib/configuration-service";
import { fourDLibraryFields } from "@/lib/conversation-instrument";
import { ConfigEditor } from "@/components/config/ConfigEditor";
import { configLedeFor } from "@/lib/question-config";
import { ValidatePanel } from "@/components/config/ValidatePanel";
import { PageHeader, TypeMark } from "@/components/ui";
import { DownloadIcon } from "@/components/icons";
import { exportConfigUnavailableReason, questionConfigFileName } from "@/lib/question-config-file";
import { ARCHIVED_STATE, statusMarkerClass } from "@/lib/vocabulary";

export const dynamic = "force-dynamic";

/**
 * The per-Question config workbench (ADR-0027 Phase 3).
 *
 * Four tabs — Question, Scoring, Agent and Reference conversation (#183) — under
 * one action bar, with the execution certificate fixed in the aside. The page is
 * an operator surface: the deployment flag is checked before the Admin role, so a
 * customer-Organization Admin can never inherit the instrument console.
 *
 * The workbench client shell owns the active tab and renders the Validation rail
 * as its aside child, so the rail, the workbench and the replay log's edit links
 * share the tab state (#181, #183).
 */
export default async function ConfigPage({ params }: { params: Promise<{ key: string }> }) {
  if (!isOperatorConsoleEnabled()) notFound();
  const { key } = await params;
  const { organizationId } = await requireAdminIdentity();
  const workbench = await buildConfigurationWorkbench(organizationId, key);
  if (!workbench) notFound();
  const [functions, attempts] = await Promise.all([
    listFunctions(organizationId),
    countAttempts(organizationId, workbench.question.id),
  ]);
  const { question, readiness, validation, latestRun } = workbench;
  const structuralOk = question.type === "multiple_choice" ? false : readiness.hasMaterial;
  const structuralReason = structuralOk ? "" : readiness.reason;
  const workbenchRevision = `${question.configurationVersion ?? "none"}-${validation?.id ?? "none"}-${readiness.status}`;
  // The Scoring default library is one global list of fields adapted from
  // Anthropic's 4D AI Fluency Framework behavioural indicators (#188): every
  // rubric-authoring Question Type offers the same list, and no per-Question
  // authored revision or case-specific field enters it (#165). Multiple Choice
  // has no rubric, so it must not depend on the developer-material catalogue
  // being readable.
  const libraryFields = question.type === "multiple_choice" ? [] : fourDLibraryFields();
  // Export config (#208/#319): the page-head icon downloads the saved version. The
  // disabled state names the same reason the seam would refuse.
  const configurationVersion = question.configurationVersion;
  const exportReason = exportConfigUnavailableReason(configurationVersion);

  return (
    <div>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/questions">Question log</Link>
        <span>/</span>
        <span>{question.functionName}</span>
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
          <>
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
          </>
        }
      />

      <ConfigEditor
        key={workbenchRevision}
        workbench={workbench}
        functions={functions.map((fn) => ({ id: fn.id, slug: fn.slug, name: fn.name }))}
        approvedModels={approvedAgentModels()}
        attempts={attempts}
        libraryFields={libraryFields.map((field) => ({
          key: field.key,
          label: field.label,
          description: field.description,
          kind: field.kind,
          target: field.target,
          weight: field.weight,
          dimension: field.dimension,
          sourceRef: field.sourceRef ?? "",
        }))}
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
        />
      </ConfigEditor>
    </div>
  );
}
