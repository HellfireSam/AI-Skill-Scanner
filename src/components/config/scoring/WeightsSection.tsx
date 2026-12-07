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
import { DIMENSION_LABELS, type Dimension } from "@/lib/types";
import {
  displayWidths,
  formatWeight,
  moveWeightBoundary,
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
  prompt: { background: "var(--measure)", text: "var(--ink)" },
  token_efficiency: { background: "var(--series-3)", text: "var(--ink)" },
  time_spent: { background: "var(--series-4)", text: "var(--white)" },
  execution_time: { background: "var(--line-strong)", text: "var(--ink)" },
};

const TICKS = [0, 25, 50, 75, 100];

export function WeightsSection({ applicable, weights, weightSum, setWeights, onResetWeights }: WeightsSectionProps) {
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
        <button type="button" className="btn btn-ghost btn-sm" onClick={onResetWeights}>
          Reset to defaults
        </button>
      </ScoringSectionHead>
      <div className="plate-body">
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
                  title={`${DIMENSION_LABELS[dimension]}: ${formatWeight(weights[dimension])}%`}
                >
                  {widths[index] >= 10 ? `${formatWeight(weights[dimension])}%` : ""}
                </div>
              );
            })}
          </div>

          {boundaries.map((offset, index) => (
            <button
              key={`boundary-${index}`}
              type="button"
              className={`weight-grip ${dragging === index ? "is-dragging" : ""}`}
              style={{ left: `calc(${offset}% - 7px)` }}
              role="slider"
              aria-orientation="horizontal"
              aria-label={`Adjust the boundary between ${DIMENSION_LABELS[applicable[index]]} and ${DIMENSION_LABELS[applicable[index + 1]]}`}
              aria-valuemin={0}
              aria-valuemax={Math.round((Number(weights[applicable[index]]) || 0) + (Number(weights[applicable[index + 1]]) || 0))}
              aria-valuenow={Math.round(Number(weights[applicable[index]]) || 0)}
              aria-valuetext={`${DIMENSION_LABELS[applicable[index]]} ${formatWeight(weights[applicable[index]])}%, ${DIMENSION_LABELS[applicable[index + 1]]} ${formatWeight(weights[applicable[index + 1]])}%`}
              title={`${DIMENSION_LABELS[applicable[index]]} ${formatWeight(weights[applicable[index]])}% · ${DIMENSION_LABELS[applicable[index + 1]]} ${formatWeight(weights[applicable[index + 1]])}% — drag or use arrow keys`}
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
          ))}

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

        <div className="weight-chips">
          {applicable.map((dimension) => (
            <span className="weight-chip" key={dimension}>
              <span
                className="weight-swatch"
                style={{ backgroundColor: DIMENSION_TONE[dimension].background }}
                aria-hidden="true"
              />
              <span className="weight-chip-name">{DIMENSION_LABELS[dimension]}</span>
              <span className="weight-chip-pct">{formatWeight(weights[dimension])}%</span>
            </span>
          ))}
          <span className="weight-chip weight-chip-note">
            Judged · Output + Prompt
            <span className="weight-chip-sep" />
            measured · tokens, time, execution
          </span>
        </div>

        <p className="weight-help">
          Both judged Dimensions and the engine-measured Dimensions share one 100% envelope. Inapplicable Dimensions
          for this Question Type are not shown and are saved unchanged.
        </p>
      </div>
    </section>
  );
}
