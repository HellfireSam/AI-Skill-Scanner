"use client";

/**
 * The Agent tab: Agent configuration and the always-visible Limits section.
 *
 * Structural only in #181 (the tab split): the surface is moved out of the one
 * large workbench component without restyling. #183 owns the Agent refresh.
 */

import { useEffect } from "react";
import { templateVariablePreview, templateVariableSnippet } from "@/lib/conversation-template";
import { SectionHeading, Stamp } from "@/components/ui";
import { CONFIG_COPY } from "@/components/config/config-copy";
import {
  positiveWholeInput,
  type ConfigurationDraft,
} from "@/components/config/useConfigurationDraft";

interface Props {
  draft: ConfigurationDraft;
  approvedModels: string[];
}

export function AgentTab({ draft, approvedModels }: Props) {
  const { question } = draft;
  const type = question.type;
  const { previewChip, chipWrappers, setPreviewChip } = draft;

  // Escape closes the open identifier preview from anywhere, and a keyboard reader
  // may have moved focus into the scrollable preview, so focus returns to the chip
  // that opened it before the panel unmounts (#159).
  useEffect(() => {
    if (previewChip === null) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const wrapper = chipWrappers.current[previewChip];
      if (wrapper?.contains(document.activeElement)) {
        wrapper.querySelector("button")?.focus();
      }
      setPreviewChip(null);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [previewChip, chipWrappers, setPreviewChip]);

  return (
    <div className="space-y-6">
      <section className="plate scroll-mt-20" id="agent">
        <div className="plate-head">
          <SectionHeading title="Agent configuration" />
          <Stamp tone="neutral">{draft.modelId}</Stamp>
        </div>
        <div className="plate-body grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="agent-model">
              Model
            </label>
            <select
              id="agent-model"
              className="select"
              value={draft.modelId}
              onChange={(event) => draft.setModelId(event.target.value)}
            >
              {approvedModels.map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="agent-temperature">
              Temperature
            </label>
            <input
              id="agent-temperature"
              type="number"
              min={0}
              max={2}
              step={0.1}
              className="input"
              value={draft.temperature}
              onChange={(event) => draft.setTemperature(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="agent-name">
              Agent display name
            </label>
            <input
              id="agent-name"
              className="input"
              value={draft.agentName}
              onChange={(event) => draft.setAgentName(event.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="agent-description">
              Agent description
            </label>
            <input
              id="agent-description"
              className="input"
              value={draft.agentDescription}
              onChange={(event) => draft.setAgentDescription(event.target.value)}
            />
          </div>

          {type === "conversation" ? (
            <div className="sm:col-span-2 border-t border-rule pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="label" htmlFor="agent-system-prompt">
                  System prompt
                </label>
                <span className="text-[13px] text-muted">
                  {draft.systemPromptContract.availableMaterials.length} material identifier
                  {draft.systemPromptContract.availableMaterials.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="text-[13px] text-faint">insert</span>
                {draft.templateChips.map((name) => {
                  const preview = templateVariablePreview(draft.previewTemplateValues, name);
                  const open = draft.previewChip === name;
                  const wrapperContainsFocus = (child: EventTarget | null): boolean => {
                    const wrapper = draft.chipWrappers.current[name];
                    return wrapper !== null && wrapper !== undefined && child instanceof Node && wrapper.contains(child);
                  };
                  return (
                    <span
                      key={name}
                      ref={(element) => {
                        draft.chipWrappers.current[name] = element;
                      }}
                      className="relative inline-flex"
                      // Hover/focus opens the preview; the pop-up is a child of
                      // this wrapper, so crossing into it keeps the preview open
                      // and a long value can be scrolled (#159).
                      onMouseEnter={() => draft.openChipPreview(name)}
                      onMouseLeave={() => {
                        if (wrapperContainsFocus(document.activeElement)) return;
                        draft.setPreviewChip(null);
                      }}
                    >
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm text-[13px]"
                        // Keep focus (and therefore the caret) in the textarea when
                        // the chip is clicked (#109).
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => draft.insertTemplateVariableAtCaret(name)}
                        onFocus={() => draft.openChipPreview(name)}
                        onBlur={(event) => {
                          if (wrapperContainsFocus(event.relatedTarget)) return;
                          draft.setPreviewChip(null);
                        }}
                        aria-describedby={open ? draft.chipPreviewId : undefined}
                      >
                        {templateVariableSnippet(name)}
                      </button>
                      {open ? (
                        <div
                          className={`absolute top-full z-30 w-[min(520px,calc(100vw-3rem))] pt-1.5 ${
                            draft.previewAlign === "right" ? "right-0" : "left-0"
                          }`}
                        >
                          <div
                            id={draft.chipPreviewId}
                            role="group"
                            aria-label={`Preview of ${templateVariableSnippet(name)}`}
                            onBlur={(event) => {
                              if (wrapperContainsFocus(event.relatedTarget)) return;
                              draft.setPreviewChip(null);
                            }}
                            className="border border-rule bg-paper p-2 text-left"
                          >
                            <p className="text-[11px] font-medium text-graphite">{templateVariableSnippet(name)}</p>
                            {preview.empty ? (
                              <p
                                tabIndex={0}
                                aria-label={`Content inserted by ${templateVariableSnippet(name)}`}
                                className="mt-1 text-[11.5px] leading-relaxed text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                              >
                                {preview.content}
                              </p>
                            ) : (
                              <div
                                tabIndex={0}
                                aria-label={`Content inserted by ${templateVariableSnippet(name)}`}
                                className="scroll-thin mt-1 max-h-64 overflow-y-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                              >
                                <pre className="mono-block whitespace-pre-wrap break-words text-[11.5px]">
                                  {preview.content}
                                </pre>
                              </div>
                            )}
                          </div>
                        </div>
                      ) : null}
                    </span>
                  );
                })}
              </div>
              {draft.materialIdentifiers.length === 0 ? (
                <p className="hint mt-1.5">
                  No Material Item is disclosed in the Agent&apos;s context, so no <code>{"{{material_N}}"}</code>{" "}
                  identifier is available. Toggle{" "}
                  <span className="text-graphite">{CONFIG_COPY.materials.channels[1]}</span> on a Material item to
                  make its identifier usable.
                </p>
              ) : null}
              <textarea
                id="agent-system-prompt"
                ref={draft.systemPromptRef}
                className="textarea mt-2 min-h-[160px] text-[12.5px]"
                value={draft.systemPrompt}
                onChange={(event) => {
                  draft.setSystemPrompt(event.target.value);
                  draft.rememberSystemPromptSelection();
                }}
                onSelect={draft.rememberSystemPromptSelection}
                onFocus={draft.rememberSystemPromptSelection}
                onKeyUp={draft.rememberSystemPromptSelection}
                onClick={draft.rememberSystemPromptSelection}
              />
              {draft.systemPromptError ? (
                <p className="mt-1.5 border border-rule bg-paper px-2 py-1.5 text-[11.5px] text-signal">
                  {draft.systemPromptError}
                </p>
              ) : null}
              <details className="mt-2 border border-rule bg-paper">
                <summary className="disclosure cursor-pointer px-2 py-1.5 text-[12px] font-medium text-graphite">
                  Preview what the Agent receives
                </summary>
                <pre className="mono-block max-h-[240px] scroll-thin whitespace-pre-wrap border-t border-rule px-2 py-2 text-[11.5px]">
                  {draft.renderedSystemPrompt.trim() === "" ? "(no system prompt yet)" : draft.renderedSystemPrompt}
                </pre>
              </details>
            </div>
          ) : null}
        </div>
      </section>

      {/* One always-visible Limits section (#138): the two token numbers lead
          (#144) — the Session token limit cap then the Goal token usage target,
          each with one line that distinguishes cap from target — then the
          per-Turn/Submission character and file caps. The retired hide/edit
          disclosure hid the very numbers an Admin comes here to read, and the
          stale read-only "Tool steps (reserved)" row is gone — `maxSteps` stays
          stored and enforced by the Engine. */}
      <section className="plate scroll-mt-20" id="limits">
        <div className="plate-head">
          <SectionHeading title="Limits" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={draft.resetLimits}>
            Reset to defaults
          </button>
        </div>
        <div className="plate-body grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="label" htmlFor="limit-maxSessionTokens">
              Session token limit
            </label>
            <input
              id="limit-maxSessionTokens"
              type="number"
              min={1}
              step={100}
              className="input"
              aria-describedby="limit-maxSessionTokens-hint"
              value={draft.limits.maxSessionTokens}
              onChange={(event) =>
                draft.setLimits((current) => ({
                  ...current,
                  maxSessionTokens: positiveWholeInput(event.target.value),
                }))
              }
            />
            <p id="limit-maxSessionTokens-hint" className="hint mt-1.5">
              Caps the whole Session, hidden reasoning included
            </p>
          </div>
          <div>
            <label className="label" htmlFor="limit-goalSessionTokens">
              Goal token usage
            </label>
            <input
              id="limit-goalSessionTokens"
              type="number"
              min={1}
              step={1}
              className="input"
              aria-describedby="limit-goalSessionTokens-hint"
              // Shows the resolved goal, never blank (#144): a Question with no
              // recorded goal shows its Session token limit and follows a cap
              // edit, because that is what absence resolves to.
              value={draft.resolvedGoalTokens}
              onChange={(event) => draft.onGoalEdited(event.target.value)}
            />
            <p id="limit-goalSessionTokens-hint" className="hint mt-1.5">
              Token Efficiency is scored against this target; it never blocks the Session
            </p>
          </div>
          {(
            [
              ["maxOutputChars", "Output characters", 1],
              ["maxTurnInputChars", "Turn input characters", 1],
              ["maxSubmissionChars", "Submission characters", 1],
              ["maxFileBytes", "Max file bytes", 1],
              ["maxFilesPerSubmission", "Files per Submission", 1],
            ] as const
          ).map(([key, label, step]) => (
            <div key={key}>
              <label className="label" htmlFor={`limit-${key}`}>
                {label}
              </label>
              <input
                id={`limit-${key}`}
                type="number"
                min={1}
                step={step}
                className="input"
                value={draft.limits[key]}
                onChange={(event) =>
                  draft.setLimits((current) => ({
                    ...current,
                    [key]: positiveWholeInput(event.target.value),
                  }))
                }
              />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
