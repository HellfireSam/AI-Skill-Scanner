import type { EvaluationResult, FieldResult } from "@/lib/types";
import { formatDuration } from "@/lib/scoring";
import { BandStamp, SectionHeading, Stamp, formatScore } from "@/components/ui";

function scoreColor(score: number | null): string {
  if (score === null) return "var(--rule-strong)";
  if (score >= 80) return "var(--ready)";
  if (score >= 60) return "var(--measure)";
  return "var(--pending)";
}

function FieldTable({ fields, title, figure }: { fields: FieldResult[]; title: string; figure: string }) {
  if (fields.length === 0) return null;
  return (
    <section className="plate">
      <div className="plate-head">
        <SectionHeading
          figure={figure}
          title={title}
          subtitle="Judged value against the configured target, with the judge's recorded evidence."
        />
      </div>
      <div className="table-wrap hidden md:block">
        <table className="data-table min-w-[720px]">
          <thead>
            <tr>
              <th className="w-[190px]">Rubric field</th>
              <th className="w-[100px]">Target</th>
              <th className="w-[110px]">Judged</th>
              <th className="w-[80px] text-right">Score</th>
              <th>Judge evidence</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((field) => (
              <tr key={field.key}>
                <td>
                  <div className="font-medium text-ink">{field.label}</div>
                  <div className="mt-1 max-w-[34ch] text-[12px] leading-snug text-muted">{field.description}</div>
                </td>
                <td className="font-mono text-[12px] text-muted">
                  {field.kind === "boolean" ? (field.target ? "Required" : "Not required") : field.target}
                </td>
                <td className="num font-mono text-[12px]">
                  {field.value === null ? "—" : typeof field.value === "boolean" ? String(field.value) : field.value}
                </td>
                <td className="text-right">
                  <span className="num font-semibold" style={{ color: scoreColor(field.score) }}>
                    {formatScore(field.score)}
                  </span>
                </td>
                <td className="max-w-[46ch] text-[12px] leading-relaxed text-muted">{field.evidence}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="divide-y divide-rule md:hidden">
        {fields.map((field) => (
          <div key={field.key} className="px-4 py-3 sm:px-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-ink">{field.label}</div>
                <div className="mt-0.5 text-[12px] leading-snug text-muted">{field.description}</div>
              </div>
              <span className="shrink-0 text-[18px] font-semibold tabular-nums" style={{ color: scoreColor(field.score) }}>
                {formatScore(field.score)}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div>
                <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">Target</span>
                <div className="num text-[12px] text-graphite">
                  {field.kind === "boolean" ? (field.target ? "Required" : "Not required") : field.target}
                </div>
              </div>
              <div>
                <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">Judged</span>
                <div className="num font-mono text-[12px] text-graphite">
                  {field.value === null ? "—" : typeof field.value === "boolean" ? String(field.value) : field.value}
                </div>
              </div>
            </div>
            <div className="mt-2 border-t border-rule pt-2 text-[12px] leading-relaxed text-muted">{field.evidence}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function EvaluationResultView({
  result,
  title,
  subtitle,
}: {
  result: EvaluationResult;
  /** Evidence Plate override; the preview runner keeps the measurement-certificate copy. */
  title?: string;
  subtitle?: string;
}) {
  const dimensions = result.dimensions.filter((dimension) => dimension.applicable || dimension.score !== null);
  const defaultSubtitle = result.preview
    ? "One attempt, scored across its applicable dimensions. This is a Preview Session: it is stored as evidence but never becomes an Attempt."
    : "One attempt, scored across its applicable dimensions. Every dimension and field judgement below is the stored evidence behind the score.";
  return (
    <div className="space-y-6">
      <section className="plate-focus" id="result">
        <div className="plate-head">
          <SectionHeading
            figure="Result"
            title={title ?? "Measurement certificate"}
            subtitle={subtitle ?? defaultSubtitle}
          />
          <div className="flex flex-wrap items-center gap-2">
            <BandStamp band={result.band} />
            {result.preview ? <Stamp tone="measure">Preview Session · not an Attempt</Stamp> : null}
          </div>
        </div>
        <div className="plate-body">
          <div className="flex flex-wrap items-end gap-x-10 gap-y-6">
            <div>
              <div className="measure-label">Weighted total</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-[56px] font-medium leading-none tracking-[-0.035em] text-ink tabular-nums">
                  {formatScore(result.weightedTotal)}
                </span>
                <span className="font-mono text-[12px] text-faint">/ 100</span>
              </div>
              <div className="mt-2 font-mono text-[11px] uppercase tracking-[0.07em] text-faint">
                {result.band} · weighted average
              </div>
            </div>
            <div className="min-w-[240px] flex-1">
              <div className="kv">
                <div className="kv-row">
                  <span className="kv-key">Question</span>
                  <span className="kv-val">{result.questionTitle}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Model</span>
                  <span className="kv-val font-mono text-[12px]">{result.model ?? "—"}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Prompt written</span>
                  <span className="kv-val num">{formatDuration(result.timeSpentMs)}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Agent run</span>
                  <span className="kv-val num">
                    {result.agentDurationMs !== null ? formatDuration(result.agentDurationMs) : "—"}
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Agent tokens</span>
                  <span className="kv-val num">{result.tokens ? result.tokens.total.toLocaleString() : "—"}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="plate">
        <div className="plate-head">
          <SectionHeading
            figure="Table 01"
            title="Dimension scores"
            subtitle="Each dimension is normalised to 0–100, then weighted into the total."
          />
        </div>
        <div className={dimensions.length > 2 ? "measure-strip-5 !border-t-0" : "measure-strip-2 !border-t-0"}>
          {dimensions.map((dimension) => (
            <div key={dimension.dimension} className="measure-cell">
              <div className="flex items-baseline justify-between gap-2">
                <span className="measure-label">{dimension.label}</span>
                <span className="num text-[22px] font-medium leading-none">{formatScore(dimension.score)}</span>
              </div>
              <div className="relative mt-3 h-[6px] border border-rule bg-paper">
                <div
                  className="absolute inset-y-0 left-0"
                  style={{
                    width: `${Math.max(dimension.score ?? 0, 1)}%`,
                    backgroundColor: scoreColor(dimension.score),
                  }}
                />
              </div>
              <div className="mt-2 font-mono text-[11px] uppercase leading-relaxed tracking-[0.06em] text-faint">
                weight {dimension.weight}% · {dimension.basis}
              </div>
            </div>
          ))}
        </div>
      </section>

      {result.mc ? (
        <section className="plate">
          <div className="plate-head">
            <SectionHeading
              figure="Table 02"
              title="Answer key"
              subtitle="Correctness is scored deterministically against the key; no judge is involved."
            />
            <Stamp tone="neutral">
              {result.mc.selectedOptionIds.length} selected ·{" "}
              {result.mc.options.filter((option) => option.isCorrect).length} correct
            </Stamp>
          </div>
          <div className="divide-y divide-rule">
            {result.mc.options.map((option) => {
              const selected = result.mc?.selectedOptionIds.includes(option.id);
              const correct = option.isCorrect;
              return (
                <div key={option.id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center border font-mono text-[11px] ${
                      correct
                        ? "border-ready bg-ready text-white"
                        : selected
                          ? "border-signal bg-signal text-white"
                          : "border-rule-strong text-muted"
                    }`}
                  >
                    {option.label}
                  </span>
                  <span className="flex-1 text-[13px] leading-relaxed text-graphite">{option.text}</span>
                  <span className="shrink-0 font-mono text-[11px] uppercase tracking-[0.07em] text-faint">
                    {correct ? "Correct" : selected ? "Selected" : ""}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <div className="group-head mt-2">
        <span className="group-label">Rubric evidence</span>
        <span className="group-rule" />
        <span className="group-note">the judge&apos;s record behind each score</span>
      </div>
      <div className="space-y-6">
        <FieldTable fields={result.fieldResults} title="Output scoring rubric" figure="Table 03" />
        <FieldTable fields={result.promptFieldResults} title="Prompt scoring rubric" figure="Table 04" />
      </div>

      {result.agentOutput ? (
        <section className="panel">
          <div className="plate-head">
            <SectionHeading
              figure="Appendix"
              title="Agent output"
              subtitle="What the Agent Under Test produced from your prompt, before any scoring."
            />
          </div>
          <div className="plate-body">
            <pre className="mono-block max-h-[420px] scroll-thin">{result.agentOutput}</pre>
          </div>
        </section>
      ) : null}

      {result.warnings.length > 0 ? (
        <div className="note note-warn">
          <span className="note-title">Warnings</span>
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
