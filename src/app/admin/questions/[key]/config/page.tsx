import Link from "next/link";
import { notFound } from "next/navigation";
import { countAttempts, listFunctions } from "@/lib/repository";
import { requireAdminIdentity } from "@/lib/auth/server";
import { isOperatorConsoleEnabled, approvedAgentModels } from "@/lib/operator-console";
import { buildConfigurationWorkbench } from "@/lib/configuration-service";
import {
  conversationInstrumentCatalogue,
  conversationInstrumentDefaults,
} from "@/lib/conversation-instrument";
import { ConfigEditor } from "@/components/config/ConfigEditor";
import { ValidatePanel } from "@/components/config/ValidatePanel";
import { PageHeader, TypeMark } from "@/components/ui";
import { ARCHIVED_STATE, statusMarkerClass } from "@/lib/vocabulary";

export const dynamic = "force-dynamic";

/**
 * The per-Question config workbench (ADR-0027 Phase 3).
 *
 * Four tabs — Question, Scoring, Agent, Validation — under one action bar, with
 * the execution certificate fixed in the aside. The page is an operator surface:
 * the deployment flag is checked before the Admin role, so a customer-
 * Organization Admin can never inherit the instrument console.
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
  const { question, readiness, validation, latestRun, previousValidation } = workbench;
  const structuralOk = question.type === "multiple_choice" ? false : readiness.hasMaterial;
  const structuralReason = structuralOk ? "" : readiness.reason;
  const workbenchRevision = `${question.configurationVersion ?? "none"}-${validation?.id ?? "none"}-${readiness.status}`;
  const conversationDefaults = conversationInstrumentDefaults();
  // The Scoring default library offers the resolved catalogue's full field set
  // (enabled defaults + the opt-in conditionals), not only the type-change seed.
  // Only Conversation Questions use it; a non-Conversation Question must not
  // depend on a developer-material catalogue being readable.
  const conversationCatalogue =
    question.type === "conversation" ? conversationInstrumentCatalogue(question.key) : null;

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
            <Link href={`/admin/questions/${question.key}/evidence`} className="btn btn-secondary">
              Evidence{attempts > 0 ? ` (${attempts})` : ""}
            </Link>
            {readiness.status === "ready" ? (
              <Link href={`/admin/questions/${question.key}/examinee`} className="btn btn-primary">
                Open examinee view
              </Link>
            ) : null}
          </>
        }
      />

      <div className="grid items-start gap-6 xl:grid-cols-12">
        <div className="order-2 min-w-0 xl:order-1 xl:col-span-8">
          <ConfigEditor
            key={workbenchRevision}
            workbench={workbench}
            functions={functions.map((fn) => ({ id: fn.id, slug: fn.slug, name: fn.name }))}
            approvedModels={approvedAgentModels()}
            attempts={attempts}
            defaultConversationFields={conversationDefaults.fields.map((field) => ({
              label: field.label,
              description: field.description,
              kind: field.kind,
              target: field.target,
              weight: field.weight,
              dimension: field.dimension,
              elicitation: field.elicitation ?? "required",
              sourceRef: field.sourceRef ?? "",
            }))}
            defaultConversationWeights={conversationDefaults.dimensionWeights}
            defaultConversationLibraryFields={conversationCatalogue?.fields.map((field) => ({
              key: field.key,
              label: field.label,
              description: field.description,
              kind: field.kind,
              target: field.target,
              weight: field.weight,
              dimension: field.dimension,
              elicitation: field.elicitation ?? "required",
              sourceRef: field.sourceRef ?? "",
            })) ?? []}
            conversationInstrumentVersion={conversationCatalogue?.instrumentVersion ?? ""}
          />
        </div>

        <aside className="order-1 min-w-0 lg:mb-2 xl:order-2 xl:col-span-4">
          <div className="space-y-6">
            <ValidatePanel
              questionKey={question.key}
              questionType={question.type}
              structuralOk={structuralOk}
              structuralReason={structuralReason}
              status={readiness.status}
              reason={readiness.reason}
              initialValidation={validation}
              initialPrevious={previousValidation}
              initialRun={latestRun}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}
