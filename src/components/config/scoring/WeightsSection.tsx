"use client";

/**
 * Dimension weights for the scoring envelope.
 *
 * A horizontal allocation ruler replaces the typed inputs. Dragging a boundary
 * trades weight only between its two adjacent applicable Dimensions, so the
 * applicable total stays at 100; keyboard arrows adjust the focused boundary.
 * Exact percentages are always visible as labelled chips.
 */

import { useEffect, useRef, useState } from "react";
import {
  CONVERSATION_DIMENSION_LABELS,
  DIMENSION_LABELS,
  type Dimension,
} from "@/lib/types";
import {
  displayWidths,
  formatWeight,
  moveWeightBoundary,
  normaliseWeightTotal,
  nudgeWeightBoundary,
} from "@/lib/scoring-editor";
import { Stamp } from "@/components/ui";
import { ScoringSectionHead } from "./ScoringSectionHead";
import type { WeightsSectionProps } from "./types";

interface DimensionTone {
  background: string;
  text: string;
}

const DIMENSION_TONE: Record<Dimension, DimensionTone> = {
  output: { background: "var(--series-1)", text: "var(--white)" },
  prompt: { background: "var(--orange)", text: "var(--ink)" },
  token_efficiency: { background: "var(--series-3)", text: "var(--ink)" },
  time_spent: { background: "var(--series-4)", text: "var(--white)" },
  execution_time: { background: "var(--line-strong)", text: "var(--ink)" },
};

const TICKS = [0, 25, 50, 75, 100];

export function WeightsSection({
  type,
  applicable,
  weights,
  weightSum,
  setWeights,
  onResetWeights,
}: WeightsSectionProps) {
  const labels = type === "conversation" ? CONVERSATION_DIMENSION_LABELS : DIMENSION_LABELS;
  const barRef = useRef<HTMLDivElement>(null);
  const weightsRef = useRef(weights);
  weightsRef.current = weights;
  const dragRef = useRef<{ index: number; startX: number; startLeft: number; width: number } | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);

  useEffect(() => {
    if (dragging === null) return;
    function onMove(event: PointerEvent): void {
      const drag = dragRef.current;
      const bar = barRef.current;
      if (!drag || !bar) return;
      const width = bar.getBoundingClientRect().width;
      if (width <= 0) return;
      const deltaPercent = ((event.clientX - drag.startX) / width) * 100;
      setWeights(moveWeightBoundary(weightsRef.current, applicable, drag.index, drag.startLeft + deltaPercent));
    }
    function onUp(): void {
      dragRef.current = null;
      setDragging(null);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [applicable, dragging, setWeights]);

  const startDrag = (index: number) => (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const bar = barRef.current;
    if (!bar) return;
    event.preventDefault();
    dragRef.current = {
      index,
      startX: event.clientX,
      startLeft: Number(weights[applicable[index]]) || 0,
      width: bar.getBoundingClientRect().width,
    };
    setDragging(index);
  };

  const widths = displayWidths(weights, applicable);
  const boundaries: number[] = [];
  let running = 0;
  for (let index = 0; index < applicable.length - 1; index += 1) {
    running += widths[index];
    boundaries.push(running);
  }
  const sumOk = Math.abs(weightSum - 100) < 0.01;

  return (
    <section className="plate scroll-mt-20" id="weights">
      <ScoringSectionHead
        title="Scoring weights"
        note="Drag a boundary; only its two adjacent Dimensions trade weight."
      >
        <Stamp tone={sumOk ? "ready" : "danger"} title="Applicable Dimension weights must sum to 100">
          sum {formatWeight(weightSum)}%
        </Stamp>
        {sumOk ? null : (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setWeights(normaliseWeightTotal(weights, applicable))}
          >
            Balance to 100
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-sm" onClick={onResetWeights}>
          Reset to defaults
        </button>
      </ScoringSectionHead>
      <div className="plate-body">
        <div className="weight-ruler-scroll">
        <div className="weight-ruler" ref={barRef}>
          <div className="weight-ruler-bar">
            {applicable.map((dimension, index) => {
              const tone = DIMENSION_TONE[dimension];
              return (
                <div
                  key={dimension}
                  className="weight-segment"
                  style={{
                    width: `${widths[index]}%`,
                    backgroundColor: tone.background,
                    color: tone.text,
                  }}
                  title={`${labels[dimension]}: ${formatWeight(weights[dimension])}%`}
                >
                  {widths[index] >= 10 ? `${formatWeight(weights[dimension])}%` : ""}
                </div>
              );
            })}
          </div>

          {boundaries.map((offset, index) => {
            const left = applicable[index];
            const right = applicable[index + 1];
            const pairSum = Math.round((Number(weights[left]) || 0) + (Number(weights[right]) || 0));
            if (pairSum <= 0) {
              return (
                <span
                  key={`boundary-${index}`}
                  className="weight-grip is-disabled"
                  style={{ left: `calc(${offset}% - 7px)` }}
                  title={`${labels[left]} and ${labels[right]} are both 0 — no weight to trade`}
                  aria-hidden="true"
                />
              );
            }
            return (
              <button
                key={`boundary-${index}`}
                type="button"
                className={`weight-grip ${dragging === index ? "is-dragging" : ""}`}
                style={{ left: `calc(${offset}% - 7px)` }}
                role="slider"
                aria-orientation="horizontal"
                aria-label={`Adjust the boundary between ${labels[left]} and ${labels[right]}`}
                aria-valuemin={0}
                aria-valuemax={pairSum}
                aria-valuenow={Math.round(Number(weights[left]) || 0)}
                aria-valuetext={`${labels[left]} ${formatWeight(weights[left])}%, ${labels[right]} ${formatWeight(weights[right])}%`}
                title={`${labels[left]} ${formatWeight(weights[left])}% · ${labels[right]} ${formatWeight(weights[right])}% — drag or use arrow keys`}
                onPointerDown={startDrag(index)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowLeft") {
                    event.preventDefault();
                    setWeights(nudgeWeightBoundary(weights, applicable, index, event.shiftKey ? -5 : -1));
                  }
                  if (event.key === "ArrowRight") {
                    event.preventDefault();
                    setWeights(nudgeWeightBoundary(weights, applicable, index, event.shiftKey ? 5 : 1));
                  }
                }}
              />
            );
          })}

          <div className="weight-ticks" aria-hidden="true">
            {TICKS.map((tick) => (
              <span
                key={tick}
                className={`weight-tick ${tick === 0 || tick === 100 ? "is-major" : ""}`}
                style={{ left: `${tick}%` }}
              >
                <span className="weight-tick-label">{tick}</span>
              </span>
            ))}
          </div>
        </div>
        </div>

        <div className="weight-chips">
          {applicable.map((dimension) => (
            <span className="weight-chip" key={dimension}>
              <span
                className="weight-swatch"
                style={{ backgroundColor: DIMENSION_TONE[dimension].background }}
                aria-hidden="true"
              />
              <span className="weight-chip-name">{labels[dimension]}</span>
              <span className="weight-chip-pct">{formatWeight(weights[dimension])}%</span>
            </span>
          ))}
        </div>

      </div>
    </section>
  );
}
