"use client";

/**
 * The **Scoring dimensions** plate (#182).
 *
 * Three definition boxes each carry the dimension name, its own percentage
 * weight input inside the box and one line of description. Below them the
 * allocation ruler keeps its drag behaviour: dragging a boundary trades weight
 * only between its two adjacent applicable Dimensions, so the applicable total
 * stays at 100 exactly; keyboard arrows adjust the focused boundary. The ruler
 * has no nested scroll container, and there is no sum indicator, Balance action
 * or long helper — an unfunded split typed into the boxes stays in the draft and
 * the save seam refuses it with the sum message. Reset to defaults stays.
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
  nudgeWeightBoundary,
  setDimensionWeight,
  weightAllocation,
} from "@/lib/scoring-editor";
import { ScoringSectionHead } from "./ScoringSectionHead";
import { SCORING_COPY } from "./scoring-copy";
import type { WeightsSectionProps } from "./types";

interface DimensionTone {
  background: string;
  text: string;
}

const DIMENSION_TONE: Record<Dimension, DimensionTone> = {
  output: { background: "var(--series-1)", text: "var(--white)" },
  prompt: { background: "var(--orange)", text: "var(--ink)" },
  token_efficiency: { background: "var(--series-3)", text: "var(--ink)" },
};

const TICKS = [0, 25, 50, 75, 100];

/** Two vertical bars inside the draggable boundary handle. */
function GripBars() {
  return (
    <span className="weight-grip-bars" aria-hidden="true">
      <span />
      <span />
    </span>
  );
}

export function WeightsSection({
  type,
  applicable,
  weights,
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
  const allocation = weightAllocation(weights, applicable);
  // The ruler only adjusts a funded split (#221): away from exactly 100 the
  // boundaries are inert and the plate states the current total, while the
  // number inputs above stay editable so the split can be corrected.
  const rulerLocked = applicable.length > 0 && !allocation.balanced;
  const boundaries: number[] = [];
  let running = 0;
  for (let index = 0; index < applicable.length - 1; index += 1) {
    running += widths[index];
    boundaries.push(running);
  }

  return (
    <section className="plate scroll-mt-20" id="weights">
      <ScoringSectionHead title={SCORING_COPY.dimensions.title} subtitle={SCORING_COPY.dimensions.subtitle}>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onResetWeights}>
          {SCORING_COPY.dimensions.reset}
        </button>
      </ScoringSectionHead>
      <div className="plate-body">
        {rulerLocked ? (
          <p className="hint mb-3" role="status">
            {SCORING_COPY.dimensions.unbalanced(formatWeight(allocation.total))}
          </p>
        ) : null}
        <div className="dimension-cards">
          {applicable.map((dimension) => (
            <div className="dimension-card" key={dimension}>
              <div className="dimension-card-head">
                <h3 className="row-title">{labels[dimension]}</h3>
                <label className="dimension-weight">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    aria-label={`${labels[dimension]} weight`}
                    value={weights[dimension]}
                    onChange={(event) => setWeights(setDimensionWeight(weights, dimension, event.target.value))}
                  />
                  <span>%</span>
                </label>
              </div>
              <p>{SCORING_COPY.dimensions.descriptions[dimension]}</p>
            </div>
          ))}
        </div>

        <div className={`weight-ruler${rulerLocked ? " is-unbalanced" : ""}`} ref={barRef}>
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
            if (rulerLocked) {
              return (
                <span
                  key={`boundary-${index}`}
                  className="weight-grip is-disabled"
                  style={{ left: `${offset}%` }}
                  title={SCORING_COPY.dimensions.rulerLocked}
                  aria-hidden="true"
                >
                  <GripBars />
                </span>
              );
            }
            const pairSum = Math.round((Number(weights[left]) || 0) + (Number(weights[right]) || 0));
            if (pairSum <= 0) {
              return (
                <span
                  key={`boundary-${index}`}
                  className="weight-grip is-disabled"
                  style={{ left: `${offset}%` }}
                  title={`${labels[left]} and ${labels[right]} are both 0 — no weight to trade`}
                  aria-hidden="true"
                >
                  <GripBars />
                </span>
              );
            }
            return (
              <button
                key={`boundary-${index}`}
                type="button"
                className={`weight-grip ${dragging === index ? "is-dragging" : ""}`}
                style={{ left: `${offset}%` }}
                role="slider"
                aria-orientation="horizontal"
                aria-label={`Adjust the boundary between ${labels[left]} and ${labels[right]}`}
                aria-valuemin={0}
                aria-valuemax={pairSum}
                aria-valuenow={Math.round(Number(weights[left]) || 0)}
                aria-valuetext={`${labels[left]} ${formatWeight(weights[left])}%, ${labels[right]} ${formatWeight(weights[right])}%`}
                title={`${labels[left]} ${formatWeight(weights[left])}% · ${labels[right]} ${formatWeight(weights[right])}%`}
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
              >
                <GripBars />
              </button>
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
    </section>
  );
}
