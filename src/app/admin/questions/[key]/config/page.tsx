import Link from "next/link";
import { notFound } from "next/navigation";
import { countAttempts, listFunctions } from "@/lib/repository";
import { requireAdminIdentity } from "@/lib/auth/server";
import { isOperatorConsoleEnabled, approvedAgentModels } from "@/lib/operator-console";
import { buildConfigurationWorkbench } from "@/lib/configuration-service";
import { conversationInstrumentCatalogue } from "@/lib/conversation-instrument";
import { ConfigEditor } from "@/components/config/ConfigEditor";
import { ValidatePanel } from "@/components/config/ValidatePanel";
import { PageHeader, TypeMark } from "@/components/ui";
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
  // The Scoring default library offers the constant documented catalogue's full
  // field set (the template fields plus the opt-in ones), not only the
  // type-change seed and never a per-Question seed revision (#165). Only
  // Conversation Questions use it; a non-Conversation Question must not depend on
  // a developer-material catalogue being readable.
  const conversationCatalogue =
    question.type === "conversation" ? conversationInstrumentCatalogue() : null;

  return (
    <div>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/questions">Question log</Link>
        <span>/</span>
        <span>{question.functionName}</span>
      </nav>

      <PageHeader
        title={question.title}
        meta={
          <>
            <TypeMark type={question.type} />
            {question.archived ? <span className={statusMarkerClass(ARCHIVED_STATE.tone)}>{ARCHIVED_STATE.label}</span> : null}
          </>
        }
        actions={
          <>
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
        defaultConversationLibraryFields={conversationCatalogue?.fields.map((field) => ({
          key: field.key,
          label: field.label,
          description: field.description,
          kind: field.kind,
          target: field.target,
          weight: field.weight,
          dimension: field.dimension,
          sourceRef: field.sourceRef ?? "",
        })) ?? []}
        conversationInstrumentVersion={conversationCatalogue?.instrumentVersion ?? ""}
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
