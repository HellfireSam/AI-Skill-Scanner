"use client";

/**
 * Answer options for Multiple Choice Questions (T-R1-273 #326).
 *
 * The list is a hairline list of auto-lettered options: the letter square is the
 * correct toggle (it fills black), the option text is authored inline, and a
 * per-row remove icon replaces the old danger button. Options are auto-lettered
 * A, B, C…, so there is no separate Label input; adding or removing re-letters the
 * list. Two or more correct options make the key multi-select (the engine applies
 * negative marking); the stamp reports how many options are marked correct, and
 * remove is disabled at two.
 *
 * The optional Rationale sits under the list, is never scored, and is shown to the
 * examinee only after they answer.
 */

import { CloseIcon, PlusIcon } from "@/components/icons";
import { ReorderGrip } from "@/components/reorder/ReorderGrip";
import { useReorder } from "@/components/reorder/useReorder";
import { CONFIG_COPY } from "@/components/config/config-copy";
import { RATIONALE_MAX_LENGTH } from "@/lib/types";
import { SectionHeading, Stamp } from "@/components/ui";
import type { AnswerOptionsSectionProps } from "./types";

function optionLetter(index: number): string {
  return String.fromCharCode(65 + index);
}

export function AnswerOptionsSection({
  options,
  correctCount,
  updateOption,
  removeOption,
  addOption,
  moveOption,
  rationale,
  setRationale,
}: AnswerOptionsSectionProps) {
  const { containerRef, liveMessage } = useReorder<HTMLOListElement>({
    onMove: moveOption,
    itemLabel: (index) => `Option ${optionLetter(index)}`,
  });
  return (
    <div className="space-y-6">
      <section className="plate scroll-mt-20" id="answer-options" aria-label="Answer options">
        <div className="plate-head">
          <SectionHeading
            title="Answer options"
            aside={
              <div className="flex flex-wrap items-center gap-2">
                <Stamp tone="neutral">
                  {correctCount === 1 ? "1 correct answer" : `${correctCount} correct answers`}
                </Stamp>
                <button type="button" className="btn btn-secondary btn-sm" onClick={addOption}>
                  <PlusIcon className="icon-sm" aria-hidden="true" />
                  Add option
                </button>
              </div>
            }
          />
        </div>
        <div className="plate-body">
          {options.length === 0 ? null : (
            <ol ref={containerRef} className="border border-rule bg-paper" aria-label="Answer options" data-reorder-list>
              {options.map((option, index) => {
                const letter = optionLetter(index);
                const cannotRemove = options.length <= 2;
                return (
                  <li
                    key={option.clientId ?? `${option.label}-${index}`}
                    className={`flex items-start gap-3 px-3 py-2.5 ${index === 0 ? "" : "border-t border-rule"}`}
                    data-reorder-item
                    data-item-label={`Option ${letter}`}
                  >
                    <ReorderGrip label={`Option ${letter}`} />
                    <button
                      type="button"
                      aria-pressed={option.isCorrect}
                      aria-label={`Mark option ${letter} correct`}
                      title={option.isCorrect ? "Correct option" : "Mark as correct"}
                      className={`mt-0.5 inline-flex h-8 w-8 flex-none items-center justify-center border text-[13px] font-bold ${
                        option.isCorrect
                          ? "border-ink bg-ink text-white"
                          : "border-rule-strong bg-white text-graphite"
                      }`}
                      onClick={() => updateOption(index, { isCorrect: !option.isCorrect })}
                    >
                      {letter}
                    </button>
                    <div className="min-w-0 flex-1">
                      <label className="sr-only" htmlFor={`answer-option-${index}`}>
                        Option {letter} text
                      </label>
                      <textarea
                        id={`answer-option-${index}`}
                        className="textarea min-h-[64px] w-full"
                        placeholder={`Option ${letter}`}
                        value={option.text}
                        onChange={(event) => updateOption(index, { text: event.target.value })}
                      />
                    </div>
                    <label className="mt-2 flex flex-none cursor-pointer items-center gap-1.5 text-[12px] font-medium text-graphite">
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
                      className="btn btn-quiet mt-2 p-1 text-signal"
                      aria-label={`Remove option ${letter}`}
                      title={cannotRemove ? "A key needs at least two options" : "Remove option"}
                      disabled={cannotRemove}
                      onClick={() => removeOption(index)}
                    >
                      <CloseIcon aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
          <span className="sr-only" role="status" aria-live="polite">
            {liveMessage}
          </span>
          {correctCount === 0 ? (
            <p className="mt-3 text-[13px] font-medium text-signal" role="status">
              Mark at least one option as correct, otherwise the question cannot become Ready.
            </p>
          ) : null}
        </div>
      </section>

      <section className="plate" id="rationale" aria-label="Rationale">
        <div className="plate-head">
          <SectionHeading title={CONFIG_COPY.rationale.title} subtitle={CONFIG_COPY.rationale.hint} />
        </div>
        <div className="plate-body">
          <label className="sr-only" htmlFor="answer-rationale">
            Rationale
          </label>
          <textarea
            id="answer-rationale"
            className="textarea min-h-[120px]"
            placeholder={CONFIG_COPY.rationale.placeholder}
            maxLength={RATIONALE_MAX_LENGTH}
            value={rationale}
            onChange={(event) => setRationale(event.target.value)}
          />
          <p className="hint mt-1.5">{CONFIG_COPY.rationale.empty}</p>
        </div>
      </section>
    </div>
  );
}
