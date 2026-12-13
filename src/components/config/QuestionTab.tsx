"use client";

/**
 * The Question tab (#181): Question design, Materials, Capabilities, Guardrails
 * and Attempt policy.
 *
 * The Type is fixed at creation, so the surface has no Question-type control and
 * no type-change warning. The Function select stays the only grouping control;
 * the section carries its approved subtitle and the two authoring hints sit under
 * their labels. Materials are their own plate with head actions, Capabilities
 * carry plain-language names and one-line descriptions, and Guardrails are always
 * enforced with the shared threshold hint and a required task-relevance statement.
 */

import {
  ATTEMPT_AGGREGATIONS,
  ATTEMPT_AGGREGATION_LABELS,
  type AttemptAggregation,
  isWeightedQuestionType,
} from "@/lib/types";
import { SectionHeading } from "@/components/ui";
import { MaterialsEditor } from "@/components/config/MaterialsEditor";
import { CONFIG_COPY } from "@/components/config/config-copy";
import type { ConfigSectionId } from "@/lib/question-config";
import type { ConfigurationDraft } from "@/components/config/useConfigurationDraft";

interface Props {
  draft: ConfigurationDraft;
  functions: { id: number; name: string }[];
  /** The section the workbench Index has open (T-R1-273 #318). */
  section: ConfigSectionId;
}

/**
 * The Question surfaces of the workbench. Each one renders alone: the shell owns
 * the Index and mounts exactly the open section (T-R1-273 #318).
 */
export function QuestionSection({ draft, functions, section }: Props) {
  const { question } = draft;
  const type = question.type;

  return (
    <div className="space-y-6">
      {section === "question-design" ? (
        <>
      <section className="plate scroll-mt-20" id="design">
        <div className="plate-head">
          <SectionHeading title={CONFIG_COPY.questionDesign.title} subtitle={CONFIG_COPY.questionDesign.subtitle} />
        </div>
        <div className="plate-body grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="title">
              {CONFIG_COPY.questionDesign.titleLabel}
            </label>
            <input
              id="title"
              className="input"
              value={draft.title}
              onChange={(event) => draft.setTitle(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="function">
              {CONFIG_COPY.questionDesign.functionLabel}
            </label>
            <select
              id="function"
              className="select"
              value={draft.functionId}
              onChange={(event) => draft.setFunctionId(Number(event.target.value))}
            >
              {functions.map((fn) => (
                <option key={fn.id} value={fn.id}>
                  {fn.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="time">
              {CONFIG_COPY.questionDesign.timeLimitLabel}
            </label>
            <input
              id="time"
              type="number"
              min={0.5}
              step={0.5}
              className="input"
              value={draft.timeMinutes}
              onChange={(event) => draft.setTimeMinutes(event.target.value)}
            />
          </div>
          {type !== "conversation" ? (
            <div>
              <label className="label" htmlFor="runs">
                {CONFIG_COPY.questionDesign.runsLabel}
              </label>
              <input
                id="runs"
                type="number"
                min={1}
                max={5}
                step={1}
                className="input"
                value={draft.nRuns}
                onChange={(event) => draft.setNRuns(event.target.value)}
              />
            </div>
          ) : null}
          <div className="sm:col-span-2">
            <label className="label" htmlFor="statement">
              {CONFIG_COPY.questionDesign.problemStatementLabel}
            </label>
            <p className="hint mb-2">{CONFIG_COPY.questionDesign.problemStatementHint}</p>
            <textarea
              id="statement"
              className="textarea min-h-[200px] text-[12.5px]"
              value={draft.statement}
              onChange={(event) => draft.setStatement(event.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="desired">
              {CONFIG_COPY.questionDesign.expectedOutputLabel}
            </label>
            <p className="hint mb-2">{CONFIG_COPY.questionDesign.expectedOutputHint}</p>
            <textarea
              id="desired"
              className="textarea min-h-[120px] text-[12.5px]"
              value={draft.desiredAnswer}
              onChange={(event) => draft.setDesiredAnswer(event.target.value)}
            />
          </div>
        </div>
      </section>

      {isWeightedQuestionType(type) ? (
        <MaterialsEditor
          questionKey={question.key}
          items={draft.materialItems}
          assets={draft.materialAssets}
          assetUrls={draft.materialAssetUrls}
          fileCapabilitiesEnabled={question.fileCapabilitiesEnabled}
          onChange={draft.setMaterialItems}
          onAssetUploaded={draft.onMaterialAssetUploaded}
          onError={(text) => draft.setMessage({ kind: "error", text })}
        />
      ) : null}
        </>
      ) : null}

      {section === "capabilities" && type === "conversation" ? <CapabilitiesSection draft={draft} /> : null}
      {section === "guardrails" && type !== "multiple_choice" ? <GuardrailsSection draft={draft} /> : null}

      {section === "attempt-policy" ? (
      <section className="plate scroll-mt-20" id="attempt-policy">
        <div className="plate-head">
          <SectionHeading title={CONFIG_COPY.attemptPolicy.title} />
        </div>
        <div className="plate-body grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="max-attempts">
              Maximum attempts
            </label>
            <input
              id="max-attempts"
              className="input"
              type="number"
              min={0}
              step={1}
              value={draft.maxAttempts}
              disabled={draft.unlimitedAttempts}
              onChange={(event) => draft.setMaxAttempts(event.target.value)}
            />
            <label className="mt-2 flex items-center gap-2 text-[12px] text-graphite">
              <input
                type="checkbox"
                className="checkbox"
                checked={draft.unlimitedAttempts}
                onChange={(event) => draft.setUnlimitedAttempts(event.target.checked)}
              />
              <span className="font-medium">Unlimited attempts</span>
            </label>
          </div>
          <div>
            <label className="label" htmlFor="attempt-aggregation">
              Final Score resolves to
            </label>
            <select
              id="attempt-aggregation"
              className="select"
              value={draft.attemptAggregation}
              onChange={(event) => draft.setAttemptAggregation(event.target.value as AttemptAggregation)}
            >
              {ATTEMPT_AGGREGATIONS.map((value) => (
                <option key={value} value={value}>
                  {ATTEMPT_AGGREGATION_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>
      ) : null}
    </div>
  );
}

/**
 * The three file capabilities in plain words (#181). Branching is not a choice:
 * editing and retrying an earlier Turn is always available, so there is no toggle
 * and no "always on" badge — the rows only list what the Question enables.
 */
function CapabilitiesSection({ draft }: { draft: ConfigurationDraft }) {
  return (
    <section className="plate scroll-mt-20" id="capabilities">
      <div className="plate-head">
        <SectionHeading title={CONFIG_COPY.capabilities.title} />
      </div>
      <div className="plate-body space-y-2">
        {CONFIG_COPY.capabilities.items.map((item) => (
          <label key={item.key} className="flex items-start gap-3 border border-rule bg-paper p-3">
            <input
              type="checkbox"
              className="checkbox mt-0.5"
              checked={draft.capabilities[item.key]}
              onChange={(event) =>
                draft.setCapabilities((current) => ({ ...current, [item.key]: event.target.checked }))
              }
            />
            <span>
              <span className="block text-[12.5px] font-medium text-graphite">{item.title}</span>
              <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">{item.description}</span>
            </span>
          </label>
        ))}
      </div>
    </section>
  );
}

/**
 * Guardrails are always enforced (#181): no enable checkboxes, no action choice
 * and no classifier choice. Each card shows only its threshold, and the relevance
 * card carries the required task-relevance statement with no reset to the derived
 * default.
 */
function GuardrailsSection({ draft }: { draft: ConfigurationDraft }) {
  return (
    <section className="plate scroll-mt-20" id="guardrails">
      <div className="plate-head">
        <SectionHeading title={CONFIG_COPY.guardrails.title} subtitle={CONFIG_COPY.guardrails.subtitle} />
      </div>
      <div className="plate-body space-y-4">
        <div className="space-y-3 border border-rule bg-paper p-4">
          <div>
            <h3 className="text-[13px] font-bold text-ink">{CONFIG_COPY.guardrails.promptInjection.title}</h3>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              {CONFIG_COPY.guardrails.promptInjection.note}
            </p>
          </div>
          <div>
            <label className="label" htmlFor="prompt-injection-threshold">
              {CONFIG_COPY.guardrails.thresholdLabel}
            </label>
            <input
              id="prompt-injection-threshold"
              className="input max-w-[180px]"
              type="number"
              min={0.05}
              max={1}
              step={0.05}
              value={draft.promptInjectionThreshold}
              aria-describedby="prompt-injection-threshold-hint"
              onChange={(event) => draft.setPromptInjectionThreshold(event.target.value)}
            />
            <p id="prompt-injection-threshold-hint" className="hint mt-1.5">
              {CONFIG_COPY.guardrails.thresholdHint}
            </p>
          </div>
        </div>

        <div className="space-y-3 border border-rule bg-paper p-4">
          <div>
            <h3 className="text-[13px] font-bold text-ink">{CONFIG_COPY.guardrails.relevance.title}</h3>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">{CONFIG_COPY.guardrails.relevance.note}</p>
          </div>
          <div>
            <label className="label" htmlFor="task-relevance-threshold">
              {CONFIG_COPY.guardrails.thresholdLabel}
            </label>
            <input
              id="task-relevance-threshold"
              className="input max-w-[180px]"
              type="number"
              min={0.05}
              max={1}
              step={0.05}
              value={draft.taskRelevanceThreshold}
              aria-describedby="task-relevance-threshold-hint"
              onChange={(event) => draft.setTaskRelevanceThreshold(event.target.value)}
            />
            <p id="task-relevance-threshold-hint" className="hint mt-1.5">
              {CONFIG_COPY.guardrails.thresholdHint}
            </p>
          </div>
          <div>
            <label className="label" htmlFor="task-relevance-scope">
              {CONFIG_COPY.guardrails.scopeLabel} <span className="text-error">*</span>
            </label>
            <textarea
              id="task-relevance-scope"
              className="textarea mt-2 min-h-[110px] text-[12.5px]"
              value={draft.taskRelevanceScope}
              required
              onChange={(event) => draft.setTaskRelevanceScope(event.target.value)}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
