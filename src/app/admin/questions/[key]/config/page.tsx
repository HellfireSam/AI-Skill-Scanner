import Link from "next/link";
import { notFound } from "next/navigation";
import { countAttempts, getLatestValidation, getQuestionByKey, listFunctions } from "@/lib/repository";
import { checkReadiness, pipelineGate } from "@/lib/readiness";
import { loadPipeline } from "@/lib/registry";
import { ConfigEditor } from "@/components/config/ConfigEditor";
import { DangerZone } from "@/components/config/DangerZone";
import { ValidatePanel } from "@/components/config/ValidatePanel";
import { PageHeader, StatusBadge, TypeBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ConfigPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const question = getQuestionByKey(key);
  if (!question) notFound();

  const validation = getLatestValidation(question.id);
  const readiness = checkReadiness(question, validation);
  const gate = pipelineGate(question);
  const functions = listFunctions();
  const attempts = countAttempts(question.id);
  const correctCount = question.options.filter((option) => option.isCorrect).length;
  const { entry, error: pipelineError } = loadPipeline(question.key);

  return (
    <div>
      <div className="mb-4 text-xs">
        <Link href="/admin/questions" className="text-ink-400 transition hover:text-ink-800">
          ← Question log
        </Link>
        <span className="mx-2 text-ink-300">/</span>
        <span className="text-ink-500">{question.functionName}</span>
      </div>

      <PageHeader
        eyebrow="Config View"
        title={question.title}
        subtitle="Author the question design, rubric fields and weights. Test cases, golden answers and scoring logic stay developer-owned in the pipeline directory."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <TypeBadge type={question.type} multiSelect={correctCount > 1} />
            <StatusBadge status={readiness.status} reason={readiness.reason} />
            {readiness.status === "ready" ? (
              <Link href={`/admin/questions/${question.key}/examinee`} className="btn-primary">
                Open Examinee View
              </Link>
            ) : null}
          </div>
        }
      />

      <div className="mb-4 rounded-xl border border-ink-100 bg-white px-4 py-3 text-xs text-ink-500 shadow-card">
        <span className="font-semibold text-ink-700">Status:</span> {readiness.reason}
        {question.archived ? <span className="ml-2 font-semibold text-amber-500">Archived</span> : null}
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-4">
          <ConfigEditor
            question={{
              key: question.key,
              title: question.title,
              type: question.type,
              functionId: question.functionId,
              statement: question.statement,
              desiredAnswer: question.desiredAnswer,
              timeLimitSeconds: question.timeLimitSeconds,
              nRuns: question.nRuns,
              dimensionWeights: question.dimensionWeights,
              archived: question.archived,
              fields: question.fields,
              options: question.options,
            }}
            functions={functions.map((fn) => ({ id: fn.id, slug: fn.slug, name: fn.name }))}
          />
        </div>

        <div className="space-y-4">
          <ValidatePanel
            questionKey={question.key}
            questionType={question.type}
            structuralOk={gate.ok}
            structuralReason={gate.reason}
            status={readiness.status}
            reason={readiness.reason}
            initialValidation={validation}
          />

          {entry ? (
            <div className="card-pad">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="section-title">Pipeline</h2>
                  <p className="section-sub">Developer-owned implementation, read-only here.</p>
                </div>
                <span className="badge bg-ink-100 text-ink-500">v{entry.manifest.version}</span>
              </div>
              <div className="mt-3 space-y-2 text-[11.5px] leading-relaxed text-ink-600">
                <div>
                  <span className="font-semibold text-ink-800">Agent:</span> {entry.manifest.agent.name} —{" "}
                  {entry.manifest.agent.description}
                </div>
                <div>
                  <span className="font-semibold text-ink-800">Directory:</span>{" "}
                  <span className="font-mono text-[11px]">pipelines/{question.key}/</span>
                </div>
                <div>
                  <span className="font-semibold text-ink-800">Manifest hash:</span>{" "}
                  <span className="font-mono text-[11px]">{entry.hash.slice(0, 16)}…</span>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="rounded-lg border border-ink-100 bg-ink-50/60 p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-ink-400">Token budget</div>
                    <div className="text-sm font-semibold text-ink-900">
                      {entry.manifest.tokenBudget.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-lg border border-ink-100 bg-ink-50/60 p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-ink-400">Exec budget</div>
                    <div className="text-sm font-semibold text-ink-900">
                      {(entry.manifest.executionBudgetMs / 1000).toFixed(0)}s
                    </div>
                  </div>
                </div>
                <div>
                  <span className="font-semibold text-ink-800">Supported output fields:</span>{" "}
                  {entry.manifest.supportedFields.length > 0 ? (
                    <span className="font-mono text-[11px]">{entry.manifest.supportedFields.join(", ")}</span>
                  ) : (
                    <span>none</span>
                  )}
                </div>
              </div>
            </div>
          ) : pipelineError ? (
            <div className="card-pad">
              <h2 className="section-title">Pipeline</h2>
              <p className="section-sub">The pipeline directory exists but is invalid.</p>
              <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-100/50 p-3 text-[11.5px] leading-relaxed text-ink-800">
                {pipelineError}
              </div>
            </div>
          ) : question.type === "open_ended" ? (
            <div className="card-pad">
              <h2 className="section-title">Pipeline</h2>
              <p className="section-sub">No implementation found.</p>
              <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-100/50 p-3 text-[11.5px] leading-relaxed text-ink-700">
                A developer must implement <span className="font-mono">pipelines/{question.key}/pipeline.py</span> and{" "}
                <span className="font-mono">manifest.json</span> before this question can become Ready.
              </div>
            </div>
          ) : null}

          {question.type === "open_ended" && entry ? (
            <div className="card-pad">
              <h2 className="section-title">Test cases</h2>
              <p className="section-sub">
                Developer-owned scenarios. The first case is the version shown to examinees during a live run.
              </p>
              <div className="mt-3 space-y-2">
                {entry.manifest.testCases.map((testCase, index) => (
                  <details key={testCase.id} className="rounded-xl border border-ink-100 p-3">
                    <summary className="cursor-pointer text-[12px] font-semibold text-ink-800">
                      {testCase.label}
                      {index === 0 ? (
                        <span className="ml-2 badge bg-accent-100 text-accent-600">live run case</span>
                      ) : null}
                    </summary>
                    <div className="mt-2 space-y-2">
                      <div>
                        <div className="label">Input material</div>
                        <pre className="mono-block max-h-[220px] scroll-thin">{testCase.input}</pre>
                      </div>
                      <div>
                        <div className="label">Golden answer (expected examinee prompt)</div>
                        <pre className="mono-block max-h-[220px] scroll-thin">{testCase.goldenAnswer}</pre>
                      </div>
                    </div>
                  </details>
                ))}
              </div>
            </div>
          ) : null}

          {question.type === "multiple_choice" ? (
            <div className="card-pad">
              <h2 className="section-title">Answer key</h2>
              <p className="section-sub">Deterministic scoring — no judge, no pipeline.</p>
              <div className="mt-3 space-y-2">
                {question.options.map((option) => (
                  <div
                    key={option.id}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 text-[12px] ${
                      option.isCorrect ? "border-mint-500/40 bg-mint-100/40" : "border-ink-100"
                    }`}
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                        option.isCorrect ? "bg-mint-500 text-white" : "bg-ink-100 text-ink-500"
                      }`}
                    >
                      {option.label}
                    </span>
                    <span className="leading-relaxed text-ink-800">{option.text}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <DangerZone questionKey={question.key} archived={question.archived} attempts={attempts} />
        </div>
      </div>
    </div>
  );
}
