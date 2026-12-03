import Link from "next/link";
import { notFound } from "next/navigation";
import {
  countAttempts,
  getLatestValidation,
  getLatestValidationRun,
  getPreviousValidationAtFingerprint,
  getQuestionByKey,
  listFunctions,
} from "@/lib/repository";
import { checkReadiness, materialGate } from "@/lib/readiness";
import { requireAdminIdentity } from "@/lib/auth/server";
import { loadDeveloperMaterial } from "@/lib/developer-material";
import { ConfigEditor } from "@/components/config/ConfigEditor";
import { DangerZone } from "@/components/config/DangerZone";
import { GoldenScriptPanel } from "@/components/config/GoldenScriptPanel";
import { HarnessProfilePanel } from "@/components/config/HarnessProfilePanel";
import { ValidatePanel } from "@/components/config/ValidatePanel";
import { PageHeader, SectionHeading, Stamp, StatusStamp, TypeMark } from "@/components/ui";

export const dynamic = "force-dynamic";

const SECTION_LINKS = [
  { href: "#design", label: "Question design" },
  { href: "#weights", label: "Dimension weights" },
  { href: "#rubric", label: "Rubric fields" },
  { href: "#answer-options", label: "Answer options" },
  { href: "#validation", label: "Execution certificate" },
  { href: "#harness", label: "Harness Profile" },
  { href: "#golden-script", label: "Reference Conversation" },
  { href: "#pipeline", label: "Developer material" },
  { href: "#test-cases", label: "Test cases" },
  { href: "#lifecycle", label: "Lifecycle" },
];

export default async function ConfigPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const { organizationId } = await requireAdminIdentity();
  const question = await getQuestionByKey(organizationId, key);
  if (!question) notFound();

  const [validation, latestRun] = await Promise.all([
    getLatestValidation(organizationId, question.id),
    getLatestValidationRun(organizationId, question.id),
  ]);
  const previousValidation = validation
    ? await getPreviousValidationAtFingerprint(organizationId, validation)
    : null;
  const readiness = checkReadiness(question, validation);
  const gate = materialGate(question);
  const functions = await listFunctions(organizationId);
  const attempts = await countAttempts(organizationId, question.id);
  const correctCount = question.options.filter((option) => option.isCorrect).length;
  const { material, error: materialError } = loadDeveloperMaterial(question.key);
  const links = SECTION_LINKS.filter((link) => {
    if (link.href === "#rubric") return question.type === "open_ended";
    if (link.href === "#answer-options") return question.type === "multiple_choice";
    if (link.href === "#harness" || link.href === "#pipeline") {
      return (question.type === "open_ended" || question.type === "conversation") && Boolean(material);
    }
    if (link.href === "#golden-script") {
      return question.type === "conversation" && Boolean(material?.goldenScript);
    }
    if (link.href === "#test-cases") return question.type === "open_ended" && Boolean(material);
    return true;
  });

  return (
    <div>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/questions">Question log</Link>
        <span>/</span>
        <span>{question.functionName}</span>
      </nav>

      <PageHeader
        title={question.title}
        subtitle="Author the question design, rubric fields and weights. The Harness Profile, Test Cases, Reference Answers and the Reference Conversation are configuration; the judging engine and scoring constants stay developer-owned."
        meta={
          <>
            <TypeMark type={question.type} multiSelect={correctCount > 1} />
            <StatusStamp status={readiness.status} reason={readiness.reason} />
            {question.archived ? <Stamp tone="pending">Archived</Stamp> : null}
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

      <div className="note note-measure mb-6 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-mono text-[11px] uppercase tracking-[0.09em] text-measure">Status</span>
        <p className="text-[12.5px] leading-relaxed text-graphite">{readiness.reason}</p>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-8">
          <div className="group-head">
            <span className="group-label">Authoring</span>
            <span className="group-rule" />
            <span className="group-note">editable configuration</span>
          </div>
          <ConfigEditor
            question={{
              key: question.key,
              title: question.title,
              type: question.type,
              functionId: question.functionId,
              statement: question.statement,
              materials: question.materials,
              desiredAnswer: question.desiredAnswer,
              timeLimitSeconds: question.timeLimitSeconds,
              nRuns: question.nRuns,
              dimensionWeights: question.dimensionWeights,
              capabilities: question.capabilities,
              maxAttempts: question.maxAttempts,
              attemptAggregation: question.attemptAggregation,
              archived: question.archived,
              fields: question.fields,
              options: question.options,
            }}
            functions={functions.map((fn) => ({ id: fn.id, slug: fn.slug, name: fn.name }))}
          />
        </div>

        <aside className="min-w-0 space-y-6 xl:col-span-4">
          <section className="panel hidden xl:block">
            <div className="plate-head">
              <SectionHeading title="On this page" subtitle="The configuration, its evidence and its gate." />
            </div>
            <nav className="divide-y divide-rule" aria-label="Config sections">
              {links.map((link, index) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="flex items-baseline justify-between gap-3 px-4 py-2.5 text-[12.5px] text-graphite transition-colors hover:bg-paper hover:text-ink sm:px-5"
                >
                  <span>{link.label}</span>
                  <span className="font-mono text-[11px] tabular-nums text-faint">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                </a>
              ))}
            </nav>
          </section>

          <div className="group-head">
            <span className="group-label">Evidence</span>
            <span className="group-rule" />
          </div>

          <ValidatePanel
            questionKey={question.key}
            questionType={question.type}
            structuralOk={gate.ok}
            structuralReason={gate.reason}
            status={readiness.status}
            reason={readiness.reason}
            initialValidation={validation}
            initialPrevious={previousValidation}
            initialRun={latestRun}
          />

          <div className="group-head mt-2">
            <span className="group-label">Developer-owned</span>
            <span className="group-rule" />
            <span className="group-note">read-only implementation</span>
          </div>

          {material ? (
            <HarnessProfilePanel
              questionKey={question.key}
              harness={material.harness}
              harnessHash={material.harnessHash}
              replayable={gate.ok && !question.archived}
              replayReason={question.archived ? "Archived questions are not validated." : gate.reason}
              mode={question.type === "conversation" ? "conversation" : "open_ended"}
            />
          ) : null}

          {material?.goldenScript ? (
            <GoldenScriptPanel questionKey={question.key} script={material.goldenScript} />
          ) : null}

          {material ? (
            <section className="panel scroll-mt-20" id="pipeline">
              <div className="plate-head">
                <SectionHeading
                  title="Configuration material"
                  subtitle="Read-only provenance: the Harness Profile, manifest and Judging Pipeline the runtime resolved."
                />
                <Stamp tone="neutral">v{material.manifest.version}</Stamp>
              </div>
              <div className="plate-body">
                <div className="kv">
                  <div className="kv-row">
                    <span className="kv-key">Agent</span>
                    <span className="kv-val">
                      {material.manifest.agent.name}
                      <span className="mt-0.5 block text-[12px] text-muted">{material.manifest.agent.description}</span>
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Directory</span>
                    <span className="kv-val font-mono text-[12px]">questions/{question.key}/</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Material hash</span>
                    <span className="kv-val font-mono text-[12px]">{material.materialHash.slice(0, 16)}…</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Harness</span>
                    <span className="kv-val font-mono text-[12px]">
                      v{material.harness.version} · {material.harnessHash.slice(0, 16)}…
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Model</span>
                    <span className="kv-val font-mono text-[12px]">{material.harness.model.id}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Token budget</span>
                    <span className="kv-val num">{material.manifest.tokenBudget.toLocaleString()}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Exec budget</span>
                    <span className="kv-val num">{(material.manifest.executionBudgetMs / 1000).toFixed(0)}s</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Output fields</span>
                    <span className="kv-val font-mono text-[12px]">
                      {material.manifest.supportedFields.length > 0
                        ? material.manifest.supportedFields.join(", ")
                        : question.type === "conversation"
                          ? "none (unscored in the pilot)"
                          : "none"}
                    </span>
                  </div>
                  {question.type === "conversation" ? (
                    <div className="kv-row">
                      <span className="kv-key">Reference Conversation</span>
                      <span className="kv-val font-mono text-[12px]">
                        {material.goldenScript ? `v${material.goldenScript.version} · ${material.goldenScript.turns.length} Turns` : "missing"}
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>
            </section>
          ) : materialError ? (
            <section className="panel scroll-mt-20" id="pipeline">
              <div className="plate-head">
                <SectionHeading title="Developer material" subtitle="The material directory exists but is invalid." />
              </div>
              <div className="plate-body">
                <div className="note note-danger">{materialError}</div>
              </div>
            </section>
          ) : question.type === "open_ended" || question.type === "conversation" ? (
            <section className="panel scroll-mt-20" id="pipeline">
              <div className="plate-head">
                <SectionHeading title="Developer material" subtitle="No implementation found." />
              </div>
              <div className="plate-body">
                <div className="note note-warn">
                  {question.type === "conversation" ? (
                    <>
                      A developer must implement <span className="font-mono">questions/{question.key}/</span> (a
                      Harness Profile, <span className="font-mono">golden-script.json</span>,{" "}
                      <span className="font-mono">manifest.json</span> and cases) before this Conversation can become
                      Ready. You can still preview it from the Examinee View once the material exists.
                    </>
                  ) : (
                    <>
                      A developer must implement <span className="font-mono">questions/{question.key}/</span> (harness,{" "}
                      <span className="font-mono">judge.py</span>, <span className="font-mono">manifest.json</span> and
                      cases) before this question can become Ready.
                    </>
                  )}
                </div>
              </div>
            </section>
          ) : null}

          {question.type === "open_ended" && material ? (
            <section className="panel scroll-mt-20" id="test-cases">
              <div className="plate-head">
                <SectionHeading
                  title="Test cases"
                  subtitle="Authored scenarios. The first case is the one shown during a live run."
                />
                <Stamp tone="neutral">{material.manifest.testCases.length}</Stamp>
              </div>
              <div className="space-y-2 p-4 sm:p-5">
                {material.manifest.testCases.map((testCase, index) => (
                  <details key={testCase.id} className="border border-rule bg-paper">
                    <summary className="disclosure px-3 py-2">
                      <span className="text-[12px] font-medium text-graphite">{testCase.label}</span>
                      {index === 0 ? <Stamp tone="measure">Live run case</Stamp> : null}
                    </summary>
                    <div className="space-y-2 border-t border-rule p-3">
                      <div>
                        <div className="label">Input material</div>
                        <pre className="mono-block max-h-[200px] scroll-thin">{testCase.input}</pre>
                      </div>
                      <div>
                        <div className="label">Reference Answer (expected examinee prompt)</div>
                        <pre className="mono-block max-h-[200px] scroll-thin">{testCase.goldenAnswer}</pre>
                      </div>
                    </div>
                  </details>
                ))}
              </div>
            </section>
          ) : null}

          <div className="group-head mt-2">
            <span className="group-label">Lifecycle</span>
            <span className="group-rule" />
          </div>

          <DangerZone questionKey={question.key} archived={question.archived} attempts={attempts} />
        </aside>
      </div>
    </div>
  );
}
