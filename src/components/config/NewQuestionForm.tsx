"use client";

import { useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ATTEMPT_AGGREGATIONS,
  ATTEMPT_AGGREGATION_LABELS,
  clampMaxAttempts,
  DEFAULT_ATTEMPT_POLICY,
  DEFAULT_CAPABILITIES,
  QUESTION_TYPE_LABELS,
  type AttemptAggregation,
  type DimensionWeights,
  type FieldDimension,
  type FieldKind,
  type QuestionCapabilities,
  type QuestionType,
} from "@/lib/types";
import { applicableDimensions } from "@/lib/scoring";
import { normaliseFieldTarget } from "@/lib/rubric-display";
import { DEFAULT_FIELD_KIND_BY_DIMENSION, defaultFieldTarget } from "@/lib/scoring-rules";
import { WeightsSection } from "@/components/config/scoring/WeightsSection";
import { RubricFieldEditor } from "@/components/config/RubricFieldEditor";
import { SectionHeading, Stamp } from "@/components/ui";
import { CONFIG_COPY } from "@/components/config/config-copy";
import { parseQuestionConfigFile } from "@/lib/question-config-file";
import { importedConfigurationValues } from "@/components/config/imported-configuration";

/** A readable default title from an imported file's source Question key. */
function titleFromKey(key: string): string {
  const words = key.split(/[-_]+/).filter(Boolean).join(" ");
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : key;
}

interface Props {
  functions: { id: number; slug: string; name: string }[];
  defaultOpenWeights: DimensionWeights;
  defaultMcWeights: DimensionWeights;
  defaultConversationWeights: DimensionWeights;
  defaultPromptFields: {
    label: string;
    description: string;
    kind: FieldKind;
    target: number;
    weight: number;
    dimension: FieldDimension;
  }[];
}

interface DraftField {
  label: string;
  description: string;
  kind: FieldKind;
  target: number;
  weight: number;
  dimension: FieldDimension;
}

function draftOptions() {
  return ["A", "B", "C", "D"].map((label, index) => ({ label, text: "", isCorrect: index === 0 }));
}

export function NewQuestionForm({
  functions,
  defaultOpenWeights,
  defaultMcWeights,
  defaultConversationWeights,
  defaultPromptFields,
}: Props) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [functionId, setFunctionId] = useState(functions[0]?.id ?? 0);
  const [type, setType] = useState<QuestionType>("open_ended");
  const [statement, setStatement] = useState("");
  const [desiredAnswer, setDesiredAnswer] = useState("");
  const [timeMinutes, setTimeMinutes] = useState("10");
  const [weights, setWeights] = useState<DimensionWeights>({ ...defaultOpenWeights });
  const [fields, setFields] = useState<DraftField[]>(defaultPromptFields.map((field) => ({ ...field })));
  const [options, setOptions] = useState(draftOptions());
  // Multiple choice only: the optional examinee-facing rationale (#326).
  const [rationale, setRationale] = useState("");
  const [maxAttempts, setMaxAttempts] = useState(String(DEFAULT_ATTEMPT_POLICY.maxAttempts));
  const [unlimitedAttempts, setUnlimitedAttempts] = useState(false);
  const [attemptAggregation, setAttemptAggregation] = useState<AttemptAggregation>(
    DEFAULT_ATTEMPT_POLICY.attemptAggregation,
  );
  const [capabilities, setCapabilities] = useState<QuestionCapabilities>({ ...DEFAULT_CAPABILITIES });
  const [nRuns, setNRuns] = useState("1");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const applicable = applicableDimensions(type);
  const defaultWeightsFor = (questionType: QuestionType): DimensionWeights =>
    questionType === "open_ended"
      ? defaultOpenWeights
      : questionType === "multiple_choice"
        ? defaultMcWeights
        : defaultConversationWeights;
  const correctCount = options.filter((option) => option.isCorrect).length;

  const changeType = (next: QuestionType) => {
    setType(next);
    if (next === "conversation") {
      // The constant documented template's 13 fields are attached server-side
      // (#165); the form authors them in the Config View after creation.
      setWeights({ ...defaultConversationWeights });
      setFields([]);
      setTimeMinutes("15");
      return;
    }
    setWeights(next === "open_ended" ? { ...defaultOpenWeights } : { ...defaultMcWeights });
    setFields(next === "open_ended" ? defaultPromptFields.map((field) => ({ ...field })) : []);
    setTimeMinutes(next === "open_ended" ? "10" : "3");
  };

  /**
   * Start the new Question from a saved configuration file (#319). The file is
   * parsed by the one shared contract; its authored shell prefills this form so
   * Create is still the only writer. Material files stay with the source
   * Question's assets, so a clone authors its own Materials after creation.
   */
  const importConfigurationFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Clearing the value lets the Admin pick the same file again after a refusal.
    event.target.value = "";
    if (!file) return;
    setImportError(null);
    let text: string;
    try {
      text = await file.text();
    } catch {
      setImportError("The configuration file could not be read.");
      return;
    }
    const parsed = parseQuestionConfigFile(text, { byteLength: file.size });
    if (!parsed.ok) {
      setImportError(parsed.error);
      return;
    }
    const values = importedConfigurationValues(parsed.file.snapshot, {
      taskScopeFallback: parsed.file.snapshot.shell.statement,
    });
    setType(parsed.file.questionType);
    setTitle((current) => (current.trim() === "" ? titleFromKey(parsed.file.questionKey) : current));
    setStatement(values.statement);
    setTimeMinutes(values.timeMinutes);
    setNRuns(values.nRuns);
    setWeights(values.weights);
    setCapabilities(values.capabilities);
    setMaxAttempts(values.maxAttempts);
    setUnlimitedAttempts(values.unlimitedAttempts);
    setAttemptAggregation(values.attemptAggregation);
    setFields(
      values.fields.map((field) => ({
        label: field.label,
        description: field.description,
        kind: field.kind,
        target: field.target,
        weight: field.weight,
        dimension: field.dimension,
      })),
    );
    if (values.options.length > 0) {
      setOptions(values.options.map((option) => ({ label: option.label, text: option.text, isCorrect: option.isCorrect })));
    }
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          functionId,
          type,
          statement,
          desiredAnswer,
          timeLimitSeconds: Math.max(30, Math.round(Number(timeMinutes) * 60)),
          dimensionWeights: weights,
          fields:
            type === "open_ended"
              ? fields.map((field) => ({
                  ...field,
                  target: normaliseFieldTarget(field.kind, field.target),
                }))
              : [],
          options: type === "multiple_choice" ? options : undefined,
          rationale: type === "multiple_choice" ? rationale.trim() : "",
          // Branching is always available (#181). An imported configuration may
          // enable the file capabilities; a fresh Question starts from the
          // canonical set.
          capabilities,
          nRuns: Math.max(1, Math.round(Number(nRuns) || 1)),
          maxAttempts: clampMaxAttempts(Number(maxAttempts)),
          unlimitedAttempts,
          attemptAggregation,
        }),
      });
      const data = (await response.json()) as { ok: boolean; key?: string; error?: string };
      if (!response.ok || !data.ok || !data.key) {
        setError(data.error ?? "Could not create the question.");
        return;
      }
      router.push(`/admin/questions/${data.key}/config`);
      router.refresh();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
        <section className="plate">
          <div className="plate-head">
            <SectionHeading
              title="Start from a configuration file"
              subtitle="Import a saved configuration to prefill this Question. It starts a new Question with its own key; Material files are authored after creation."
            />
          </div>
          <div className="plate-body">
            <label className="btn btn-secondary cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-ink">
              Import config
              <input
                type="file"
                accept=".json"
                className="sr-only"
                aria-label="Configuration file to import"
                onChange={(event) => void importConfigurationFile(event)}
              />
            </label>
            {importError === null ? null : (
              <div role="alert" className="mt-3 border border-signal bg-signal-tint px-3.5 py-3 text-[12px] leading-relaxed text-ink">
                <span className="note-title">Import failed</span>
                {importError}
              </div>
            )}
          </div>
        </section>

        <section className="plate">
          <div className="plate-head">
            <SectionHeading title="Question design" />
            <Stamp tone="neutral">
              {QUESTION_TYPE_LABELS[type]}
            </Stamp>
          </div>
          <div className="plate-body grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="new-title">
                Title
              </label>
              <input
                id="new-title"
                className="input"
                placeholder="e.g. Supplier escalation summary"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="new-function">
                Function
              </label>
              <select
                id="new-function"
                className="select"
                value={functionId}
                onChange={(event) => setFunctionId(Number(event.target.value))}
              >
                {functions.map((fn) => (
                  <option key={fn.id} value={fn.id}>
                    {fn.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="new-type">
                Question type
              </label>
              <select
                id="new-type"
                className="select"
                value={type}
                onChange={(event) => changeType(event.target.value as QuestionType)}
              >
                <option value="open_ended">Single prompt</option>
                <option value="multiple_choice">Multiple choice</option>
                <option value="conversation">Conversation</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="new-time">
                Time limit (minutes)
              </label>
              <input
                id="new-time"
                type="number"
                min={0.5}
                step={0.5}
                className="input"
                value={timeMinutes}
                onChange={(event) => setTimeMinutes(event.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="new-statement">
                Problem statement (shown to examinee)
              </label>
              <textarea
                id="new-statement"
                className="textarea min-h-[180px] text-[12.5px]"
                value={statement}
                onChange={(event) => setStatement(event.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="new-desired">
                Expected output
              </label>
              <textarea
                id="new-desired"
                className="textarea min-h-[100px] text-[12.5px]"
                value={desiredAnswer}
                onChange={(event) => setDesiredAnswer(event.target.value)}
              />
            </div>
          </div>
        </section>

        {applicable.length > 0 ? (
          <WeightsSection
            type={type}
            applicable={applicable}
            weights={weights}
            setWeights={setWeights}
            onResetWeights={() => setWeights({ ...defaultWeightsFor(type) })}
          />
        ) : null}

        {type === "open_ended" ? (
          <section className="plate">
            <div className="plate-head">
              <SectionHeading title="Rubric fields" />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setFields((current) => [
                      ...current,
                      {
                        label: "New output metric",
                        description: "",
                        kind: DEFAULT_FIELD_KIND_BY_DIMENSION.output,
                        target: defaultFieldTarget(DEFAULT_FIELD_KIND_BY_DIMENSION.output),
                        weight: 1,
                        dimension: "output",
                      },
                    ])
                  }
                >
                  Add output field
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setFields((current) => [
                      ...current,
                      {
                        label: "New prompt element",
                        description: "",
                        kind: DEFAULT_FIELD_KIND_BY_DIMENSION.prompt,
                        target: defaultFieldTarget(DEFAULT_FIELD_KIND_BY_DIMENSION.prompt),
                        weight: 1,
                        dimension: "prompt",
                      },
                    ])
                  }
                >
                  Add prompt field
                </button>
              </div>
            </div>
            <div className="space-y-2 p-4 sm:p-5">
              {/* The one shared Rubric Field editor (#181) the workbench's
                  Scoring tab also uses. */}
              {fields.map((field, index) => (
                <div key={index} className="border border-rule bg-paper p-3">
                  <RubricFieldEditor
                    field={field}
                    ariaPrefix={`Rubric field ${index + 1}`}
                    onChange={(patch) =>
                      setFields((current) =>
                        current.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, ...patch } : item,
                        ),
                      )
                    }
                  />
                </div>
              ))}
            </div>
          </section>
        ) : type === "multiple_choice" ? (
          <section className="plate">
            <div className="plate-head">
              <SectionHeading title="Answer options" />
              <Stamp tone="neutral">
                {correctCount > 1 ? `multi-select · ${correctCount} correct` : "single-select"}
              </Stamp>
            </div>
            <div className="space-y-2 p-4 sm:p-5">
              {options.map((option, index) => (
                <div key={index} className="grid gap-3 border border-rule bg-paper p-3 sm:grid-cols-12">
                  <div className="sm:col-span-1">
                    <label className="label">Label</label>
                    <input
                      className="input"
                      value={option.label}
                      onChange={(event) =>
                        setOptions((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, label: event.target.value } : item,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="sm:col-span-9">
                    <label className="label">Option text</label>
                    <textarea
                      className="textarea min-h-[64px]"
                      value={option.text}
                      onChange={(event) =>
                        setOptions((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, text: event.target.value } : item,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="flex items-end sm:col-span-2">
                    <label className="flex w-full cursor-pointer items-center gap-2 border border-rule-strong bg-plate px-3 py-2 text-[12px] font-medium text-graphite">
                      <input
                        type="checkbox"
                        className="checkbox"
                        checked={option.isCorrect}
                        onChange={(event) =>
                          setOptions((current) =>
                            current.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, isCorrect: event.target.checked } : item,
                            ),
                          )
                        }
                      />
                      Correct
                    </label>
                  </div>
                </div>
              ))}
              <div className="border-t border-rule pt-3">
                <label className="label" htmlFor="new-rationale">
                  {CONFIG_COPY.rationale.title}
                </label>
                <p className="hint mb-2">{CONFIG_COPY.rationale.hint}</p>
                <textarea
                  id="new-rationale"
                  className="textarea min-h-[100px]"
                  placeholder={CONFIG_COPY.rationale.placeholder}
                  maxLength={2000}
                  value={rationale}
                  onChange={(event) => setRationale(event.target.value)}
                />
              </div>
            </div>
          </section>
        ) : null}

        <section className="plate">
          <div className="plate-head">
            <SectionHeading title="Attempt policy" />
          </div>
          <div className="plate-body grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="new-max-attempts">
                Maximum attempts
              </label>
              <input
                id="new-max-attempts"
                className="input"
                type="number"
                min={0}
                step={1}
                value={maxAttempts}
                disabled={unlimitedAttempts}
                onChange={(event) => setMaxAttempts(event.target.value)}
              />
              <label className="mt-2 flex items-center gap-2 text-[12px] text-graphite">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={unlimitedAttempts}
                  onChange={(event) => setUnlimitedAttempts(event.target.checked)}
                />
                <span className="font-medium">Unlimited attempts</span>
              </label>
            </div>
            <div>
              <label className="label" htmlFor="new-attempt-aggregation">
                Final Score resolves to
              </label>
              <select
                id="new-attempt-aggregation"
                className="select"
                value={attemptAggregation}
                onChange={(event) => setAttemptAggregation(event.target.value as AttemptAggregation)}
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

      {error ? (
        <div className="note note-danger">
          <span className="note-title">Could not create the question</span>
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
        <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={saving}>
          {saving ? "Creating…" : "Create question"}
        </button>
      </div>
    </div>
  );
}
