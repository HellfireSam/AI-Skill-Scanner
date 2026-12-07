"use client";

/**
 * Answer options for Multiple Choice Questions. Extracted from ConfigEditor
 * unchanged in the prefactor.
 */

import { SectionHeading, Stamp } from "@/components/ui";
import type { AnswerOptionsSectionProps } from "./types";

export function AnswerOptionsSection({
  options,
  correctCount,
  updateOption,
  removeOption,
  addOption,
}: AnswerOptionsSectionProps) {
  return (
<section className="plate scroll-mt-20" id="answer-options">
  <div className="plate-head">
    <SectionHeading
      title="Answer options"
      subtitle="Tick every correct option. One tick = single-select; two or more = multi-select with negative marking."
    />
    <div className="flex items-center gap-2">
      <Stamp tone="neutral">
        {correctCount > 1 ? `multi-select · ${correctCount} correct` : "single-select"}
      </Stamp>
      <button type="button" className="btn btn-secondary btn-sm" onClick={addOption}>
        Add option
      </button>
    </div>
  </div>
  <div className="space-y-2 p-4 sm:p-5">
    {options.map((option, index) => (
      <div key={index} className="grid gap-3 border border-rule bg-paper p-3 lg:grid-cols-12">
        <div className="lg:col-span-1">
          <label className="label">Label</label>
          <input
            className="input"
            aria-label={`Option ${index + 1} label`}
            value={option.label}
            onChange={(event) => updateOption(index, { label: event.target.value })}
          />
        </div>
        <div className="lg:col-span-8">
          <label className="label">Option text</label>
          <textarea
            className="textarea min-h-[70px]"
            aria-label={`Option ${index + 1} text`}
            value={option.text}
            onChange={(event) => updateOption(index, { text: event.target.value })}
          />
        </div>
        <div className="flex items-end gap-2 lg:col-span-3">
          <label className="flex flex-1 cursor-pointer items-center gap-2 border border-rule-strong bg-plate px-3 py-2 text-[12px] font-medium text-graphite">
            <input
              type="checkbox"
              className="checkbox"
              checked={option.isCorrect}
              onChange={(event) => updateOption(index, { isCorrect: event.target.checked })}
            />
            Correct
          </label>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={() => removeOption(index)}
            disabled={options.length <= 2}
          >
            Remove
          </button>
        </div>
      </div>
    ))}
    {correctCount === 0 ? (
      <p className="text-[13px] font-medium text-signal">
        Mark at least one option as correct, otherwise the question cannot become Ready.
      </p>
    ) : null}
  </div>
</section>
  );
}
