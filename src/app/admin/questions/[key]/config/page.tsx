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
import { shortHash } from "@/lib/hash";
import { ConfigEditor } from "@/components/config/ConfigEditor";
import { ConfigurationHistory } from "@/components/config/ConfigurationHistory";
import { ValidatePanel } from "@/components/config/ValidatePanel";
import { PageHeader, SectionHeading, TypeMark } from "@/components/ui";
import { ARCHIVED_STATE, statusMarkerClass } from "@/lib/vocabulary";
import { formatScore } from "@/lib/format";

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
  const currentVersion = workbench.versions.find((version) => version.current) ?? null;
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
        subtitle="The instrument's workbench: question shell, scoring, the harness, Test Cases and the Reference Conversation. Save appends an immutable configuration version; Save & validate replays it."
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
              certificateNotes={workbench.certificateNotes}
            />

            <details className="panel scroll-mt-20" id="provenance" open>
              <summary className="plate-head cursor-pointer">
                <SectionHeading
                  title="Configuration provenance"
                  subtitle="What this Question resolves today, and who saved it. Every save appends an immutable version."
                />
                <span className="text-[13px] text-muted">
                  {currentVersion ? `v${currentVersion.version}` : question.type === "multiple_choice" ? "Answer key" : "—"}
                </span>
              </summary>
              <div className="plate-body">
                {currentVersion ? (
                  <div className="kv">
                    <div className="kv-row">
                      <span className="kv-key">Actor</span>
                      <span className="kv-val">{currentVersion.actorName}</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Saved</span>
                      <span className="kv-val num">{new Date(currentVersion.createdAt).toLocaleString()}</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Model</span>
                      <span className="kv-val text-[12px]">{currentVersion.modelId}</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Config hash</span>
                      <span className="kv-val text-[11.5px]" title={currentVersion.configHash}>
                        {shortHash(currentVersion.configHash)}
                      </span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-key">Harness hash</span>
                      <span className="kv-val text-[11.5px]" title={currentVersion.harnessHash}>
                        {shortHash(currentVersion.harnessHash)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-[12.5px] leading-relaxed text-muted">
                    A Multiple Choice Question has no agent configuration version: its answer key is the instrument.
                  </p>
                )}
              </div>
              {question.type !== "multiple_choice" ? (
                <div className="plate-foot">
                  <span className="margin-note">
                    Reference Score{" "}
                    <span className="text-graphite">{formatScore(workbench.referenceScore)}</span> · suggestive baseline,
                    not a gate
                  </span>
                </div>
              ) : null}
              <div className="border-t border-rule px-4 py-4 sm:px-5">
                <ConfigurationHistory questionKey={question.key} versions={workbench.versions} />
              </div>
            </details>
          </div>
        </aside>
      </div>
    </div>
  );
}
