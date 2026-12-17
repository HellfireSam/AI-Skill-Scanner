import type {
  DimensionScore,
  EvaluationResult,
  FieldResult,
  McResultDetail,
  OrderingResultDetail,
} from "@/lib/types";
import { currentDimensions, displayWeightedTotal, formatDuration } from "@/lib/scoring";
import { SectionHeading, Stamp } from "@/components/ui";
import { FieldEvidenceForDimension, ScoreSummary } from "@/components/scoring/ScoreExplanation";
import { formatScore } from "@/lib/format";

/**
 * The pieces of the post-attempt scoring view, exported one at a time.
 *
 * The examinee's result page renders all of them in their original order, while
 * the Session report arranges the same pieces into sections (tickets #86, #89).
 * Keeping the presentation in one module means a score is described the same
 * way whether it is read right after finishing or from the stored evidence.
 */

/** The headline certificate: the weighted total and run facts. */
export function MeasurementCertificate({
  result,
  subtitle,
}: {
  result: EvaluationResult;
  subtitle?: string;
}) {
  // Preview Sessions never become Attempts (#194): the certificate never borrows
  // the attempt framing or re-states the retired status marker.
  const defaultSubtitle = result.preview
    ? "Scored across its applicable dimensions. Every dimension and field judgement below is the stored evidence behind the score"
    : "One attempt, scored across its applicable dimensions. Every dimension and field judgement below is the stored evidence behind the score";
  // A legacy five-dimension result is shown on the three-dimension model: its
  // retired axes are filtered out and the total is renormalised (ADR-0041).
  const total = displayWeightedTotal(result);
  return (
    <section className="plate-focus" id="result">
      <div className="plate-head">
        <SectionHeading title="Measurement certificate" subtitle={subtitle ?? defaultSubtitle} />
      </div>
      <div className="plate-body">
        <div className="flex flex-wrap items-end gap-x-10 gap-y-6">
          <div>
            <div className="measure-label">Weighted total</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-[56px] font-medium leading-none text-ink tabular-nums">
                {formatScore(total)}
              </span>
              <span className="micro faint">/ 100</span>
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
                <span className="kv-val">{result.model ?? "—"}</span>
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
  );
}

/** The dimension readout, with each dimension's weight and basis. */
export function DimensionScores({ dimensions }: { dimensions: DimensionScore[] }) {
  const scored = currentDimensions(dimensions).filter(
    (dimension) => dimension.applicable || dimension.score !== null,
  );
  return (
    <section className="plate">
      <div className="plate-head">
        <SectionHeading
          title="Dimension scores"
          subtitle="Each dimension is normalised to 0–100, then weighted into the total"
        />
      </div>
      <div className={scored.length >= 3 ? "measure-strip-3 !border-t-0" : "measure-strip-2 !border-t-0"}>
        {scored.map((dimension) => (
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
                  backgroundColor: "var(--ink)",
                }}
              />
            </div>
            <div className="mt-2 helper faint">
              weight {dimension.weight}% · {dimension.basis}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Multiple Choice correctness against the answer key, with no judge involved. */
export function AnswerKey({ mc }: { mc: McResultDetail }) {
  return (
    <section className="plate">
      <div className="plate-head">
        <SectionHeading
          title="Answer key"
          subtitle="Correctness is scored deterministically against the key; no judge is involved"
        />
        <Stamp tone="neutral">
          {mc.selectedOptionIds.length} selected · {mc.options.filter((option) => option.isCorrect).length} correct
        </Stamp>
      </div>
      <div className="divide-y divide-rule">
        {mc.options.map((option) => {
          const selected = mc.selectedOptionIds.includes(option.id);
          const correct = option.isCorrect;
          return (
            <div key={option.id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center border field-label ${
                  correct
                    ? "border-ready bg-ready-tint text-ready-text"
                    : selected
                      ? "border-signal bg-signal-tint text-signal"
                      : "border-rule-strong text-muted"
                }`}
              >
                {option.label}
              </span>
              <span className="body-copy flex-1">{option.text}</span>
              <span className="shrink-0 helper faint">
                {correct ? "Correct" : selected ? "Selected" : ""}
              </span>
            </div>
          );
        })}
      </div>
      {mc.rationale && mc.rationale.trim() !== "" ? (
        <div className="plate-body border-t border-rule">
          <div className="label">Rationale</div>
          <p className="mt-1 text-[13px] leading-relaxed text-graphite">{mc.rationale}</p>
          <p className="hint mt-1">Shown after answering. Not scored.</p>
        </div>
      ) : null}
    </section>
  );
}

/**
 * Ordering correctness against the answer key (#402): the submitted sequence
 * against the authored top-to-bottom key, with exact-sequence scoring and no
 * judge involved.
 */
export function OrderingAnswer({ ordering }: { ordering: OrderingResultDetail }) {
  const byId = new Map(ordering.items.map((item) => [item.id, item.text]));
  const textOf = (id: number): string => byId.get(id) ?? `Item ${id}`;
  const submitted = ordering.submittedOrder;
  const outcome = ordering.correct
    ? "Exact order match"
    : submitted.length === 0
      ? "No arrangement submitted"
      : "Order does not match";
  return (
    <section className="plate" aria-label="Ordering answer key">
      <div className="plate-head">
        <SectionHeading
          title="Answer key"
          subtitle="Every item must be in the correct position; scoring is an exact sequence match with no judge involved"
        />
        <Stamp tone={ordering.correct ? "ready" : "neutral"}>{outcome}</Stamp>
      </div>
      <div className="plate-body space-y-4">
        <div>
          <div className="label">Submitted order</div>
          {submitted.length === 0 ? (
            <p className="mt-1 text-[13px] text-graphite">No arrangement submitted — scored 0.</p>
          ) : (
            <ol className="mt-1 divide-y divide-rule border border-rule">
              {submitted.map((id, index) => {
                const inPosition = ordering.correctOrder[index] === id;
                return (
                  <li key={`${id}-${index}`} className="flex items-start gap-3 px-3 py-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center border border-rule-strong text-[12px] font-bold text-graphite tabular-nums">
                      {index + 1}
                    </span>
                    <span className="body-copy flex-1">{textOf(id)}</span>
                    <span className="shrink-0 helper faint">
                      {inPosition ? "Correct position" : "Not in this position"}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
        <div>
          <div className="label">Answer key</div>
          <ol className="mt-1 divide-y divide-rule border border-rule">
            {ordering.correctOrder.map((id, index) => (
              <li key={`${id}-${index}`} className="flex items-start gap-3 px-3 py-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center border border-ready bg-ready-tint text-[12px] font-bold text-ready-text tabular-nums">
                  {index + 1}
                </span>
                <span className="body-copy flex-1">{textOf(id)}</span>
              </li>
            ))}
          </ol>
        </div>
        {ordering.rationale && ordering.rationale.trim() !== "" ? (
          <div>
            <div className="label">Rationale</div>
            <p className="mt-1 text-[13px] leading-relaxed text-graphite">{ordering.rationale}</p>
            <p className="hint mt-1">Shown after answering. Not scored.</p>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** The Agent Under Test's output, before any scoring. */
export function AgentOutputPanel({ agentOutput }: { agentOutput: string }) {
  return (
    <section className="panel">
      <div className="plate-head">
        <SectionHeading
          title="Agent output"
          subtitle="What the Agent Under Test produced from your prompt, before any scoring"
        />
      </div>
      <div className="plate-body">
        <pre className="mono-block max-h-[420px] scroll-thin">{agentOutput}</pre>
      </div>
    </section>
  );
}

/** Stored scoring warnings: never a warning callout for anything already resolved. */
export function ResultWarnings({ warnings, title = "Warnings" }: { warnings: string[]; title?: string }) {
  if (warnings.length === 0) return null;
  return (
    <div className="note note-warn">
      <span className="note-title">{title}</span>
      <ul className="mt-1 list-inside list-disc space-y-1">
        {warnings.map((warning) => (
          <li key={warning} className="helper">
            {warning}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The complete post-attempt scoring view: the original composition, unchanged.
 * Surfaces that need section-level views compose the exported pieces instead.
 */
export function EvaluationResultView({ result, subtitle }: { result: EvaluationResult; subtitle?: string }) {
  return (
    <div className="space-y-6">
      <MeasurementCertificate result={result} subtitle={subtitle} />
      <DimensionScores dimensions={result.dimensions} />
      <ScoreSummary result={result} />
      {result.mc ? <AnswerKey mc={result.mc} /> : null}
      {result.ordering ? <OrderingAnswer ordering={result.ordering} /> : null}

      {/* An Ordering result has no judge and shows the Answer-key plate instead
          (#402); the Multiple choice and weighted result views keep their
          existing Rubric evidence panel unchanged. */}
      {result.ordering ? null : (
        <section className="panel mt-2" aria-label="Rubric evidence">
          <div className="panel-head">
            <SectionHeading
              title="Rubric evidence"
              subtitle="The judge's record behind each score: each field's measured value against its target"
            />
          </div>
          <div className="space-y-6">
            <FieldEvidenceForDimension
              result={result}
              dimension="output"
              title="Output scoring rubric"
              lead="Each field's measured value against its target, with the judge's recorded evidence"
            />
            <FieldEvidenceForDimension
              result={result}
              dimension="prompt"
              title="Prompt scoring rubric"
              lead="Each prompt field's measured value against its target, with the judge's recorded evidence"
            />
          </div>
        </section>
      )}

      {result.agentOutput ? <AgentOutputPanel agentOutput={result.agentOutput} /> : null}
      <ResultWarnings warnings={result.warnings} />
    </div>
  );
}
