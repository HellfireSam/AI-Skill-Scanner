import type { FieldDimension, FieldResult } from "@/lib/types";
import type { EvaluationResult } from "@/lib/types";
import {
  type DimensionExplanation,
  type FieldExplanation,
  explainField,
  explainScore,
} from "@/lib/score-explanation";
import { formatScore } from "@/lib/format";
import { NO_EVIDENCE_TEXT } from "@/lib/scoring";
import { scoreColor } from "@/lib/score-colour";
import { BandStamp, SectionHeading } from "@/components/ui";

/**
 * The explanatory scoring view (tickets #86, #90).
 *
 * A score is only meaningful if its reader can answer "why this number?" and
 * "what would full marks have needed?". `ScoreSummary` explains the weighted
 * total, each dimension's contribution and the still-available points, and the
 * distance to the next Proficiency Band. `FieldEvidenceSection` explains every
 * judged field in its own units and shows the judge's evidence.
 *
 * The same pieces are used by the Session report's Scoring section and by the
 * post-attempt result page, so one score is never described two ways.
 */

function nextBandSentence(explanation: ReturnType<typeof explainScore>): string {
  if (explanation.band === null) return "This Session has no Proficiency Band.";
  if (explanation.nextBand === null) return `${explanation.band} is the highest band.`;
  const needed = formatScore(explanation.nextBand.pointsNeeded);
  const threshold = explanation.total === null ? null : Math.round(explanation.total + explanation.nextBand.pointsNeeded);
  return threshold === null
    ? `${explanation.nextBand.band} needs ${needed} more points.`
    : `${explanation.nextBand.band} starts at ${threshold}: ${needed} more points.`;
}

/** The MC correctness rule as actually scored (single-select 100/0, multi-select negative marking). */
function multipleChoiceRule(correctOptions: number): string {
  return correctOptions > 1
    ? "Output is scored deterministically against the answer key: correct picks earn credit and incorrect picks subtract, floored at zero. No judge is involved."
    : "Output is all-or-nothing against the answer key: the single correct option scores 100, anything else 0. No judge is involved.";
}

function DimensionRowCells({ dimension }: { dimension: DimensionExplanation }) {
  return (
    <>
      <td>
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-medium text-ink">{dimension.label}</span>
        </div>
        <div className="mt-1 max-w-[38ch] text-[12px] leading-snug text-muted">{dimension.basis}</div>
      </td>
      <td className="num text-right font-semibold" style={{ color: scoreColor(dimension.score) }}>
        {dimension.scoreLabel}
      </td>
      <td className="num text-right">{formatScore(dimension.weightShare)}%</td>
      <td className="num text-right">{formatScore(dimension.pointsEarned)}</td>
      <td className="num text-right">{formatScore(dimension.pointsAvailable)}</td>
      <td className="max-w-[24ch] text-[12px] leading-snug text-muted">{dimension.fullMarks}</td>
    </>
  );
}

function DimensionBlock({ dimension }: { dimension: DimensionExplanation }) {
  return (
    <div className="border-b border-rule px-4 py-3 last:border-b-0 sm:px-5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[14px] font-medium text-ink">{dimension.label}</span>
        <span className="num text-[20px] font-medium" style={{ color: scoreColor(dimension.score) }}>
          {dimension.scoreLabel}
          <span className="text-[12px] font-normal text-faint"> / 100</span>
        </span>
      </div>
      <p className="mt-0.5 text-[12px] leading-snug text-muted">{dimension.basis}</p>
      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[12.5px]">
        <div>
          <span className="text-[11.5px] text-faint">Weight</span>
          <div className="num text-graphite">{formatScore(dimension.weightShare)}%</div>
        </div>
        <div>
          <span className="text-[11.5px] text-faint">Points earned</span>
          <div className="num text-graphite">
            {formatScore(dimension.pointsEarned)} of {formatScore(dimension.weightShare)}
          </div>
        </div>
        <div>
          <span className="text-[11.5px] text-faint">Points available</span>
          <div className="num text-graphite">{formatScore(dimension.pointsAvailable)}</div>
        </div>
        <div>
          <span className="text-[11.5px] text-faint">Full marks requires</span>
          <div className="text-graphite">{dimension.fullMarks}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * The weighted total, its computation, each dimension's points, and the next band.
 *
 * `tokenGoal` is the Goal token usage the Attempt was scored against (ADR-0044),
 * passed by the Session report so its Scoring explanation states the target. The
 * examinee's live result page omits it: the examinee surface never reveals the
 * goal. `omitJudgeFooter` lets a record that already carries its own provenance
 * (the Session report) drop the judge/calibration footer.
 */
export function ScoreSummary({
  result,
  tokenGoal,
  omitJudgeFooter = false,
}: {
  result: EvaluationResult;
  tokenGoal?: number | null;
  /** A record that already carries its own provenance can drop the judge/calibration footer. */
  omitJudgeFooter?: boolean;
}) {
  const explanation = explainScore(result, { tokenGoal });
  const judged = [...result.fieldResults, ...result.promptFieldResults];
  const notElicited = judged.filter((field) => field.elicited === false).length;
  const judge = result.judge ?? null;
  return (
    <section className="plate" aria-label="Why this score">
      <div className="plate-head">
        <SectionHeading title="Why this score" subtitle={explanation.howComputed} />
        <div className="flex flex-wrap items-center gap-2">
          <BandStamp band={result.band} />
        </div>
      </div>
      <div className="plate-body space-y-5">
        <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
          <div>
            <div className="measure-label">Weighted total</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="num text-[44px] font-medium leading-none text-ink">{explanation.totalLabel}</span>
              <span className="text-[12px] text-faint">/ 100</span>
            </div>
          </div>
          <div className="max-w-[56ch] space-y-1.5 text-[13px] leading-relaxed text-graphite">
            <p>{nextBandSentence(explanation)}</p>
            <p className="text-muted">{explanation.fullMarks}</p>
            {result.mc ? <p className="text-muted">{multipleChoiceRule(result.mc.options.filter((option) => option.isCorrect).length)}</p> : null}
          </div>
        </div>

        <div className="table-wrap hidden md:block">
          <table className="data-table min-w-[760px]">
            <thead>
              <tr>
                <th>Dimension and how it is measured</th>
                <th className="w-[80px] text-right">Score</th>
                <th className="w-[80px] text-right">Weight</th>
                <th className="w-[100px] text-right">Earned</th>
                <th className="w-[100px] text-right">Available</th>
                <th className="w-[200px]">Full marks requires</th>
              </tr>
            </thead>
            <tbody>
              {explanation.dimensions.map((dimension) => (
                <tr key={dimension.dimension}>
                  <DimensionRowCells dimension={dimension} />
                </tr>
              ))}
              <tr>
                <td className="font-medium text-ink">Total</td>
                <td className="num text-right font-semibold text-ink">{explanation.totalLabel}</td>
                <td className="num text-right text-muted">100%</td>
                <td className="num text-right font-semibold text-ink">{explanation.totalLabel}</td>
                <td className="num text-right text-muted">{formatScore(explanation.available)}</td>
                <td className="text-[12px] text-muted">Reach 100 to score full marks.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="border border-rule md:hidden">
          {explanation.dimensions.map((dimension) => (
            <DimensionBlock key={dimension.dimension} dimension={dimension} />
          ))}
          <div className="flex items-center justify-between gap-3 bg-paper px-4 py-3 sm:px-5">
            <span className="text-[13px] font-medium text-ink">Total</span>
            <span className="text-[13px] text-muted">
              <span className="num font-semibold text-ink">{explanation.totalLabel}</span> earned ·{" "}
              <span className="num">{formatScore(explanation.available)}</span> available
            </span>
          </div>
        </div>

        {explanation.excluded.length > 0 ? (
          <p className="text-[12.5px] leading-relaxed text-muted">
            Excluded from the total:{" "}
            {explanation.excluded.map((dimension) => `${dimension.label} (${dimension.basis})`).join("; ")}.
          </p>
        ) : null}
        {notElicited > 0 ? (
          <p className="text-[12.5px] leading-relaxed text-muted">
            {notElicited} field{notElicited === 1 ? " was" : "s were"} not elicited and{" "}
            {notElicited === 1 ? "is" : "are"} excluded from {notElicited === 1 ? "its" : "their"} dimension —
            never scored as zero.
          </p>
        ) : null}
      </div>
      {judge && !omitJudgeFooter ? (
        <div className="plate-foot">
          <p className="text-[12px] leading-relaxed text-faint">
            Judged by {judge.modelId} · protocol v{judge.protocolVersion} · {judge.passes} pass
            {judge.passes === 1 ? "" : "es"}
            {typeof judge.agreement === "number" ? ` · agreement ${judge.agreement}` : ""}. The band is the stored
            result under the pinned instrument; calibration is pending, so read it as measurement with evidence,
            not a certified assessment.
          </p>
        </div>
      ) : null}
    </section>
  );
}

function fieldEvidence(field: FieldResult): { label: string; text: string } | null {
  if (field.elicited === false) {
    return { label: "Why it was not elicited", text: field.elicitReason ?? "The task did not occasion this behaviour." };
  }
  if (field.quote && field.quote.length > 0) {
    return { label: field.turnId !== undefined ? `Your words · Turn #${field.turnId}` : "Your words", text: `“${field.quote}”` };
  }
  if (field.evidence && field.evidence !== NO_EVIDENCE_TEXT) {
    return { label: "Judge evidence", text: field.evidence };
  }
  return null;
}

/** One judged field explained in its own units, with its evidence. */
function FieldRow({ field, weightOf }: { field: FieldResult; weightOf: number }) {
  const explanation: FieldExplanation = explainField(field);
  const evidence = fieldEvidence(field);
  const full = explanation.state === "full";
  return (
    <div className="px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="text-[14px] font-medium text-ink">{field.label}</h3>
            <span
              className="text-[13px]"
              style={{ color: explanation.score === null ? "var(--faint)" : scoreColor(explanation.score) }}
            >
              {explanation.stateLabel}
            </span>
          </div>
          <p className="mt-1 max-w-[72ch] text-[12.5px] leading-relaxed text-muted">{field.description}</p>
        </div>
        <div className="shrink-0 text-right">
          <div className="num text-[24px] font-medium leading-none text-ink">{explanation.scoreLabel}</div>
          <div className="mt-1 text-[11.5px] text-faint">{full ? "full marks" : "field score"}</div>
        </div>
      </div>
      <div className="relative mt-3 h-[6px] border border-rule bg-paper">
        <div
          className="absolute inset-y-0 left-0"
          style={{
            width: `${Math.max(explanation.score ?? 0, 1)}%`,
            backgroundColor: explanation.score === null ? "var(--line-strong)" : scoreColor(explanation.score),
          }}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px]">
        <span className="font-medium text-graphite">{explanation.measurement}</span>
        <span className="text-faint">
          weight {formatScore(field.weight)} of {formatScore(weightOf)} in this dimension
        </span>
      </div>
      <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{explanation.fullMarks}</p>
      {evidence ? (
        <div className="mt-2 border-l-2 border-rule pl-3">
          <span className="block text-[11.5px] text-faint">{evidence.label}</span>
          <p className="mt-0.5 whitespace-pre-wrap text-[12.5px] leading-relaxed text-graphite">{evidence.text}</p>
        </div>
      ) : (
        <p className="mt-2 text-[12.5px] leading-relaxed text-faint">
          The judge recorded no evidence text for this field.
        </p>
      )}
    </div>
  );
}

/** A dimension's judged fields, each with its measurement, score and evidence. */
export function FieldEvidenceSection({
  fields,
  title,
  lead,
  aside,
}: {
  fields: FieldResult[];
  title: string;
  lead: string;
  aside?: React.ReactNode;
}) {
  if (fields.length === 0) return null;
  const totalWeight = fields.reduce((sum, field) => sum + field.weight, 0);
  return (
    <section className="plate" aria-label={title}>
      <div className="plate-head">
        <SectionHeading title={title} subtitle={lead} />
        {aside ? <div className="shrink-0">{aside}</div> : null}
      </div>
      <div className="divide-y divide-rule">
        {fields.map((field) => (
          <FieldRow key={field.key} field={field} weightOf={totalWeight} />
        ))}
      </div>
    </section>
  );
}

/** The evidence presentation for one judged dimension, ready to place in a view. */
export function FieldEvidenceForDimension({
  result,
  dimension,
  title,
  lead,
}: {
  result: EvaluationResult;
  dimension: FieldDimension;
  title: string;
  lead: string;
}) {
  const fields = dimension === "output" ? result.fieldResults : result.promptFieldResults;
  const dimensionScore = result.dimensions.find((entry) => entry.dimension === dimension)?.score ?? null;
  const full = fields.filter((field) => field.score === 100).length;
  return (
    <FieldEvidenceSection
      fields={fields}
      title={title}
      lead={lead}
      aside={
        <div className="text-right text-[13px] text-muted">
          <div className="num text-[18px] font-medium text-ink">{formatScore(dimensionScore)} / 100</div>
          <div className="mt-0.5 text-[12px] text-faint">
            {full} of {fields.length} field{fields.length === 1 ? "" : "s"} at full marks
          </div>
        </div>
      }
    />
  );
}
