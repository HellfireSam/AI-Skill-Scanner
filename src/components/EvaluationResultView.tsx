import type { EvaluationResult, FieldResult } from "@/lib/types";
import { formatDuration } from "@/lib/scoring";
import { BandChip, formatScore } from "@/components/ui";

function ScoreBar({ score }: { score: number | null }) {
  if (score === null) return <div className="mt-2 h-1.5 w-full rounded-full bg-ink-100" />;
  const color = score >= 80 ? "#12b886" : score >= 60 ? "#4f6dff" : score >= 40 ? "#f2a900" : "#e5484d";
  return (
    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-ink-100">
      <div className="h-full rounded-full" style={{ width: `${Math.max(score, 2)}%`, backgroundColor: color }} />
    </div>
  );
}

function FieldTable({ fields, title }: { fields: FieldResult[]; title: string }) {
  if (fields.length === 0) return null;
  return (
    <div className="card overflow-hidden">
      <div className="px-5 pt-4">
        <h3 className="section-title">{title}</h3>
        <p className="section-sub">Judged value against the configured target, with the judge&apos;s evidence.</p>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-y border-ink-100 bg-ink-50/60">
              <th className="table-th">Rubric field</th>
              <th className="table-th">Target</th>
              <th className="table-th">Judged value</th>
              <th className="table-th">Score</th>
              <th className="table-th">Judge evidence</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((field) => (
              <tr key={field.key} className="border-b border-ink-100 last:border-0">
                <td className="table-td">
                  <div className="font-medium text-ink-900">{field.label}</div>
                  <div className="mt-1 text-[11px] leading-snug text-ink-400">{field.description}</div>
                </td>
                <td className="table-td">
                  {field.kind === "boolean" ? (field.target ? "Required" : "Not required") : field.target}
                </td>
                <td className="table-td font-mono text-xs">
                  {field.value === null ? "—" : typeof field.value === "boolean" ? String(field.value) : field.value}
                </td>
                <td className="table-td">
                  <span
                    className={
                      field.score === 100
                        ? "font-semibold text-mint-500"
                        : field.score === 0
                          ? "font-semibold text-rose-500"
                          : "font-semibold text-amber-500"
                    }
                  >
                    {formatScore(field.score)}
                  </span>
                </td>
                <td className="table-td max-w-[340px] text-[11.5px] leading-relaxed text-ink-500">
                  {field.evidence}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function EvaluationResultView({ result }: { result: EvaluationResult }) {
  const dimensions = result.dimensions.filter((dimension) => dimension.applicable || dimension.score !== null);
  return (
    <div className="space-y-4">
      <div className="card-pad">
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-5">
            <div className="flex h-24 w-24 flex-col items-center justify-center rounded-2xl border border-ink-100 bg-ink-50">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">Total</div>
              <div className="text-3xl font-black tracking-tight text-ink-950">{formatScore(result.weightedTotal)}</div>
              <div className="text-[10px] text-ink-400">/ 100</div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <BandChip band={result.band} />
                <span className="text-xs text-ink-400">weighted total</span>
              </div>
              <div className="mt-2 text-sm font-semibold text-ink-900">{result.questionTitle}</div>
              <div className="mt-1 text-xs text-ink-400">
                {result.model ? `model ${result.model} · ` : ""}
                prompt written in {formatDuration(result.timeSpentMs)}
                {result.agentDurationMs !== null ? ` · agent ran ${formatDuration(result.agentDurationMs)}` : ""}
                {result.tokens ? ` · ${result.tokens.total.toLocaleString()} agent tokens` : ""}
              </div>
              {result.preview ? (
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-accent-100 px-2.5 py-1 text-[10.5px] font-semibold text-accent-600">
                  Preview run — not recorded as an attempt
                </div>
              ) : null}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {dimensions.map((dimension) => (
              <div key={dimension.dimension} className="min-w-[150px] rounded-xl border border-ink-100 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-semibold text-ink-500">{dimension.label}</span>
                  <span className="text-lg font-bold text-ink-950">{formatScore(dimension.score)}</span>
                </div>
                <ScoreBar score={dimension.score} />
                <div className="mt-1.5 text-[10px] text-ink-400">
                  weight {dimension.weight}% · {dimension.basis}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {result.mc ? (
        <div className="card overflow-hidden">
          <div className="px-5 pt-4">
            <h3 className="section-title">Answer key</h3>
            <p className="section-sub">Correctness is scored deterministically against the key; the judge is not involved.</p>
          </div>
          <div className="space-y-2 p-5">
            {result.mc.options.map((option) => {
              const selected = result.mc?.selectedOptionIds.includes(option.id);
              const correct = option.isCorrect;
              return (
                <div
                  key={option.id}
                  className={`rounded-xl border p-3.5 text-sm ${
                    correct
                      ? "border-mint-500/40 bg-mint-100/40"
                      : selected
                        ? "border-rose-500/40 bg-rose-100/40"
                        : "border-ink-100"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        correct ? "bg-mint-500 text-white" : selected ? "bg-rose-500 text-white" : "bg-ink-100 text-ink-500"
                      }`}
                    >
                      {option.label}
                    </span>
                    <div className="flex-1 text-[13px] leading-relaxed text-ink-800">{option.text}</div>
                    <div className="shrink-0 text-[10.5px] font-semibold uppercase tracking-wide text-ink-400">
                      {correct ? "correct" : selected ? "selected" : ""}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <FieldTable fields={result.fieldResults} title="Output scoring rubric" />
      <FieldTable fields={result.promptFieldResults} title="Prompt scoring rubric (elements present in your prompt)" />

      {result.agentOutput ? (
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between px-5 pt-4">
            <div>
              <h3 className="section-title">Agent output</h3>
              <p className="section-sub">What the Agent Under Test produced from your prompt, before any scoring.</p>
            </div>
          </div>
          <pre className="mono-block m-5 max-h-[420px] scroll-thin">{result.agentOutput}</pre>
        </div>
      ) : null}

      {result.warnings.length > 0 ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-100/50 p-4 text-xs text-ink-700">
          <div className="mb-1 font-semibold">Warnings</div>
          <ul className="list-inside list-disc space-y-1">
            {result.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
