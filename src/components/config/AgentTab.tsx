"use client";

/**
 * The Agent tab: Agent configuration and the always-visible Limits section.
 *
 * Structural in #181 (the tab split) and refreshed in #183: the one prompt preview
 * is named **Preview the final system prompt** and keeps only the insertable chips
 * and the rendered prompt (no explanatory line, no identifier blocks); the Limits
 * section authors the Session token limit, the two completion allowances (#363) and
 * the character/file caps but not the Goal token usage, which lives on the Scoring
 * tab's Token Efficiency group (#182). Agent configuration authors reasoning effort
 * (#364).
 */

import { useId } from "react";
import { SectionHeading, Stamp } from "@/components/ui";
import { FieldInfo } from "@/components/config/FieldInfo";
import {
  FILE_CREATION_FORMATS,
  FILE_CREATION_FORMAT_LABELS,
  REASONING_EFFORTS,
  type FileCreationFormat,
} from "@/lib/types";
import { CONFIG_COPY } from "@/components/config/config-copy";
import { isWeightedQuestionType } from "@/lib/types";
import { TemplateVariablePicker } from "@/components/config/TemplateVariablePicker";
import { positiveWholeInput } from "@/lib/question-draft";
import type { ConfigurationDraft } from "@/components/config/useConfigurationDraft";
import type { HarnessLimits } from "@/lib/types";
import type { ConfigSectionId } from "@/lib/question-config";

interface Props {
  draft: ConfigurationDraft;
  approvedModels: string[];
  /** The section the workbench Index has open (T-R1-273 #318). */
  section: ConfigSectionId;
}

/** The Agent surfaces; the workbench Index mounts one at a time (T-R1-273 #318). */
export function AgentSection({ draft, approvedModels, section }: Props) {
  const { question } = draft;
  const type = question.type;
  const updateLimits = (updater: (current: HarnessLimits) => HarnessLimits) =>
    draft.updateDraft((current) => ({ ...current, limits: updater(current.limits) }));
  // Ticket T-20261214-001 round 5: the Temperature default lives in the shipped
  // info tooltip, not in a visible helper line. The reasoning effort tooltip
  // (#364) and the completion-allowance tooltips (#363) follow the same pattern.
  const temperatureHintId = `${useId()}-agent-temperature-hint`;
  const reasoningEffortHintId = `${useId()}-agent-reasoning-effort-hint`;
  const completionAllowanceHintId = `${useId()}-limit-completion-allowance-hint`;
  const retryCompletionAllowanceHintId = `${useId()}-limit-retry-completion-allowance-hint`;
  // The completion-allowance inputs keep a typed value raw so the shared
  // normaliser can refuse a zero, negative or fractional allowance with its clear
  // message instead of silently rounding it into a valid number.
  const allowanceInput = (value: string): number => (value.trim() === "" ? Number.NaN : Number(value));
  const allowanceValue = (value: number | undefined): number | "" =>
    value === undefined || !Number.isFinite(value) ? "" : value;

  return (
    <div className="space-y-6">
      {section === "agent-configuration" ? (
      <>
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
              onChange={(event) => draft.updateDraft((current) => ({ ...current, modelId: event.target.value }))}
            >
              {approvedModels.map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span className="label-row">
              <label className="label" htmlFor="agent-temperature">
                Temperature
              </label>
              <FieldInfo
                hintId={temperatureHintId}
                label="the temperature"
                hint={CONFIG_COPY.agent.temperatureHint}
              />
            </span>
            <input
              id="agent-temperature"
              type="number"
              min={0}
              max={2}
              step={0.1}
              className="input"
              aria-describedby={temperatureHintId}
              value={draft.temperature}
              onChange={(event) => draft.updateDraft((current) => ({ ...current, temperature: event.target.value }))}
            />
          </div>
          <div>
            <span className="label-row">
              <label className="label" htmlFor="agent-reasoningEffort">
                {CONFIG_COPY.agent.reasoningEffortLabel}
              </label>
              <FieldInfo
                hintId={reasoningEffortHintId}
                label="the reasoning effort"
                hint={CONFIG_COPY.agent.reasoningEffortHint}
              />
            </span>
            <select
              id="agent-reasoningEffort"
              className="select"
              aria-describedby={reasoningEffortHintId}
              value={draft.reasoningEffort}
              onChange={(event) =>
                draft.updateDraft((current) => ({ ...current, reasoningEffort: event.target.value }))
              }
            >
              {REASONING_EFFORTS.map((effort) => (
                <option key={effort} value={effort}>
                  {effort}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="agent-name">
              Agent display name
            </label>
            <input
              id="agent-name"
              className="input"
              value={draft.agentName}
              onChange={(event) => draft.updateDraft((current) => ({ ...current, agentName: event.target.value }))}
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
              onChange={(event) => draft.updateDraft((current) => ({ ...current, agentDescription: event.target.value }))}
            />
          </div>

          {isWeightedQuestionType(type) ? (
            <div className="sm:col-span-2 border-t border-rule pt-4">
              <label className="label" htmlFor="agent-system-prompt">
                System prompt <span className="font-normal text-muted">(optional)</span>
              </label>
              <p className="hint mb-2">
                Leave empty to send no system prompt: the agent runs with its default behaviour. When filled, the
                identifiers below resolve before the agent sees it.
                The Question&apos;s guardrails still apply.
              </p>
              <TemplateVariablePicker
                names={draft.templateChips}
                values={draft.templateValues}
                onInsert={draft.insertTemplateVariableAtCaret}
                ariaLabel="Insert a template identifier into the system prompt"
              />
              <textarea
                id="agent-system-prompt"
                ref={draft.systemPromptRef}
                className="textarea mt-2 min-h-[160px] text-[12.5px]"
                placeholder="Optional. An empty field sends no system prompt."
                value={draft.systemPrompt}
                onChange={(event) => {
                  draft.updateDraft((current) => ({ ...current, systemPrompt: event.target.value }));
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
                  Preview the final system prompt
                </summary>
                <pre className="mono-block max-h-[240px] scroll-thin whitespace-pre-wrap border-t border-rule px-2 py-2 text-[11.5px]">
                  {draft.renderedSystemPrompt.trim() === "" ? "(no system prompt yet)" : draft.renderedSystemPrompt}
                </pre>
              </details>
            </div>
          ) : null}
        </div>
      </section>

      <section className="plate" id="files-capability" aria-label="Files in the deliverable">
        <div className="plate-head">
          <SectionHeading
            title={CONFIG_COPY.filesCapability.title}
            subtitle={CONFIG_COPY.filesCapability.subtitle}
          />
          <Stamp tone="neutral">{draft.fileCreation.enabled ? "On" : "Off"}</Stamp>
        </div>
        <div className="plate-body space-y-4">
          <label className="flex items-center gap-2 text-[13px] font-medium text-graphite">
            <input
              type="checkbox"
              checked={draft.fileCreation.enabled}
              onChange={(event) => {
                const enabled = event.target.checked;
                draft.updateDraft((current) => ({
                  ...current,
                  fileCreation: {
                    enabled,
                    formats:
                      enabled && current.fileCreation.formats.length === 0
                        ? [...FILE_CREATION_FORMATS]
                        : current.fileCreation.formats,
                  },
                }));
              }}
            />
            {CONFIG_COPY.filesCapability.enable}
          </label>
          <fieldset disabled={!draft.fileCreation.enabled}>
            <legend className="label">{CONFIG_COPY.filesCapability.formatsLegend}</legend>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
              {FILE_CREATION_FORMATS.map((format) => (
                <label key={format} className="flex items-baseline gap-1.5 text-[13px]">
                  <input
                    type="checkbox"
                    checked={draft.fileCreation.formats.includes(format)}
                    onChange={(event) =>
                      draft.updateDraft((current) => ({
                        ...current,
                        fileCreation: {
                          ...current.fileCreation,
                          formats: event.target.checked
                            ? [...current.fileCreation.formats, format]
                            : current.fileCreation.formats.filter((entry) => entry !== format),
                        },
                      }))
                    }
                  />
                  {FILE_CREATION_FORMAT_LABELS[format as FileCreationFormat]}
                </label>
              ))}
            </div>
          </fieldset>
          {draft.fileCreation.enabled && draft.fileCreation.formats.length === 0 ? (
            <p role="alert" className="text-[12.5px] font-medium text-signal">
              {CONFIG_COPY.filesCapability.empty}
            </p>
          ) : (
            <p className="hint">
              {draft.fileCreation.enabled
                ? CONFIG_COPY.filesCapability.on(
                    draft.fileCreation.formats.map(
                      (format) => FILE_CREATION_FORMAT_LABELS[format as FileCreationFormat],
                    ),
                  )
                : CONFIG_COPY.filesCapability.off}
            </p>
          )}
          <p className="hint">{CONFIG_COPY.filesCapability.limitsHint}</p>
        </div>
      </section>
      </>
      ) : null}

      {section === "limits" ? (
      /* One always-visible Limits section (#138): the Session token limit cap
          leads (#144), then the per-Turn/Submission character and file caps. The
          Target token usage moved to the Scoring tab's Token Efficiency group
          (#182), so this section no longer authors it — and Reset to defaults
          leaves it untouched (#183). The retired hide/edit disclosure hid the
          very numbers an Admin comes here to read, and the stale read-only "Tool
          steps (reserved)" row is gone — `maxSteps` stays stored and enforced by
          the Engine. */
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
                updateLimits((current) => ({
                  ...current,
                  maxSessionTokens: positiveWholeInput(event.target.value),
                }))
              }
            />
            <p id="limit-maxSessionTokens-hint" className="hint mt-1.5">
              Caps the whole Session, hidden reasoning included
            </p>
          </div>
          {(
            [
              [
                "completionAllowanceTokens",
                CONFIG_COPY.agent.completionAllowanceLabel,
                CONFIG_COPY.agent.completionAllowanceHint,
                completionAllowanceHintId,
                "the completion allowance",
              ],
              [
                "retryCompletionAllowanceTokens",
                CONFIG_COPY.agent.retryCompletionAllowanceLabel,
                CONFIG_COPY.agent.retryCompletionAllowanceHint,
                retryCompletionAllowanceHintId,
                "the retry completion allowance",
              ],
            ] as const
          ).map(([key, label, hint, hintId, infoLabel]) => (
            <div key={key}>
              <span className="label-row">
                <label className="label" htmlFor={`limit-${key}`}>
                  {label}
                </label>
                <FieldInfo hintId={hintId} label={infoLabel} hint={hint} />
              </span>
              <input
                id={`limit-${key}`}
                type="number"
                min={1}
                step={1}
                className="input"
                aria-describedby={hintId}
                value={allowanceValue(draft.limits[key])}
                onChange={(event) =>
                  updateLimits((current) => ({
                    ...current,
                    [key]: allowanceInput(event.target.value),
                  }))
                }
              />
            </div>
          ))}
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
                  updateLimits((current) => ({
                    ...current,
                    [key]: positiveWholeInput(event.target.value),
                  }))
                }
              />
            </div>
          ))}
        </div>
      </section>
      ) : null}
    </div>
  );
}
