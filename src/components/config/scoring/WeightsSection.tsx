"use client";

/**
 * Dimension weights for the scoring envelope. The editor was extracted from
 * ConfigEditor unchanged in the prefactor; the allocation ruler lands on top of
 * this component.
 */

import { DIMENSION_LABELS } from "@/lib/types";
import { SectionHeading, Stamp } from "@/components/ui";
import type { WeightsSectionProps } from "./types";

const WEIGHT_TONES: Record<string, string> = {
  output: "var(--measure)",
  prompt: "var(--measure-deep)",
  token_efficiency: "var(--series-2)",
  time_spent: "var(--series-3)",
  execution_time: "var(--graphite)",
};

export function WeightsSection({ applicable, weights, weightSum, setWeights }: WeightsSectionProps) {
  return (
<section className="plate scroll-mt-20" id="weights">
  <div className="plate-head">
    <SectionHeading
      title="Scoring dimension weights"
      subtitle="Applicable weights must sum to 100. Inapplicable dimensions are ignored."
    />
    <Stamp tone={Math.abs(weightSum - 100) < 0.01 ? "ready" : "danger"}>sum {weightSum}%</Stamp>
  </div>
  <div className="plate-body">
    <div className="mb-5 flex h-2 w-full border border-rule bg-paper" aria-hidden="true">
      {applicable.map((dimension) => {
        const value = Number(weights[dimension]) || 0;
        return value > 0 ? (
          <div
            key={dimension}
            style={{ width: `${(value / Math.max(weightSum, 1)) * 100}%`, backgroundColor: WEIGHT_TONES[dimension] }}
            title={`${DIMENSION_LABELS[dimension]} ${value}%`}
          />
        ) : null;
      })}
    </div>
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {applicable.map((dimension) => (
        <div key={dimension}>
          <label className="label" htmlFor={`weight-${dimension}`}>
            {DIMENSION_LABELS[dimension]}
          </label>
          <div className="flex items-center gap-2">
            <input
              id={`weight-${dimension}`}
              type="number"
              min={0}
              max={100}
              className="input"
              value={weights[dimension]}
              onChange={(event) =>
                setWeights((current) => ({ ...current, [dimension]: Number(event.target.value) || 0 }))
              }
            />
            <span className="text-[13px] text-faint">%</span>
          </div>
        </div>
      ))}
    </div>
  </div>
</section>
  );
}
