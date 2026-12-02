"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { defaultPromptFields, defaultWeights } from "@/lib/question-config";
import { applicableDimensions } from "@/lib/scoring";
import {
  DIMENSION_LABELS,
  EMPTY_WEIGHTS,
  FIELD_KIND_LABELS,
  QUESTION_TYPE_LABELS,
  type DimensionWeights,
  type FieldDimension,
  type FieldKind,
  type QuestionType,
} from "@/lib/types";
import { SectionHeading, Stamp } from "@/components/ui";
import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";

interface EditableField {
  key?: string;
  label: string;
  description: string;
  kind: FieldKind;
  target: number;
  weight: number;
  dimension: FieldDimension;
}

interface EditableOption {
  label: string;
  text: string;
  isCorrect: boolean;
}

interface Props {
  question: {
    key: string;
    title: string;
    type: QuestionType;
    functionId: number;
    statement: string;
    desiredAnswer: string;
    timeLimitSeconds: number;
    nRuns: number;
    dimensionWeights: DimensionWeights;
    archived: boolean;
    fields: {
      key: string;
      label: string;
      description: string;
      kind: FieldKind;
      target: number;
      weight: number;
      dimension: FieldDimension;
    }[];
    options: { id: number; label: string; text: string; isCorrect: boolean }[];
  };
  functions: { id: number; slug: string; name: string }[];
}

const OPTION_LABELS = ["A", "B", "C", "D", "E", "F"];

const WEIGHT_TONES: Record<string, string> = {
  output: "var(--measure)",
  prompt: "var(--measure-deep)",
  token_efficiency: "var(--series-2)",
  time_spent: "var(--series-3)",
  execution_time: "var(--graphite)",
};

function emptyOptions(): EditableOption[] {
  return OPTION_LABELS.slice(0, 4).map((label, index) => ({ label, text: "", isCorrect: index === 0 }));
}

export function ConfigEditor({ question, functions }: Props) {
  const router = useRouter();
  const [title, setTitle] = useState(question.title);
  const [functionId, setFunctionId] = useState(question.functionId);
  const [type, setType] = useState<QuestionType>(question.type);
  const [statement, setStatement] = useState(question.statement);
  const [desiredAnswer, setDesiredAnswer] = useState(question.desiredAnswer);
  const [timeMinutes, setTimeMinutes] = useState(String(question.timeLimitSeconds / 60));
  const [nRuns, setNRuns] = useState(String(question.nRuns));
  const [weights, setWeights] = useState<DimensionWeights>({ ...question.dimensionWeights });
  const [fields, setFields] = useState<EditableField[]>(
    question.fields.map((field) => ({
      key: field.key,
      label: field.label,
      description: field.description,
      kind: field.kind,
      target: field.target,
      weight: field.weight,
      dimension: field.dimension,
    })),
  );
  const [options, setOptions] = useState<EditableOption[]>(
    question.options.length > 0
      ? question.options.map((option) => ({ label: option.label, text: option.text, isCorrect: option.isCorrect }))
      : emptyOptions(),
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const applicable = applicableDimensions(type);
  const weightSum = useMemo(
    () => applicable.reduce((sum, dimension) => sum + (Number(weights[dimension]) || 0), 0),
    [applicable, weights],
  );
  const typeChanged = type !== question.type;
  const correctCount = options.filter((option) => option.isCorrect).length;

  const changeType = (next: QuestionType) => {
    if (next === type) return;
    setType(next);
    setWeights(defaultWeights(next));
    if (next === "open_ended" && fields.length === 0) {
      setFields(defaultPromptFields().map((field) => ({ ...field })));
    }
    if (next === "multiple_choice" && options.length < 2) {
      setOptions(emptyOptions());
    }
  };

  const updateField = (index: number, patch: Partial<EditableField>) => {
    setFields((current) => current.map((field, fieldIndex) => (fieldIndex === index ? { ...field, ...patch } : field)));
  };

  const addField = (dimension: FieldDimension) => {
    setFields((current) => [
      ...current,
      {
        label: dimension === "prompt" ? "New prompt element" : "New output metric",
        description: "",
        kind: dimension === "prompt" ? "boolean" : "count_at_least",
        target: dimension === "prompt" ? 1 : 0,
        weight: 1,
        dimension,
      },
    ]);
  };

  const removeField = (index: number) => {
    setFields((current) => current.filter((_, fieldIndex) => fieldIndex !== index));
  };

  const updateOption = (index: number, patch: Partial<EditableOption>) => {
    setOptions((current) => current.map((option, optionIndex) => (optionIndex === index ? { ...option, ...patch } : option)));
  };

  const addOption = () => {
    setOptions((current) => [
      ...current,
      { label: OPTION_LABELS[current.length] ?? String(current.length + 1), text: "", isCorrect: false },
    ]);
  };

  const removeOption = (index: number) => {
    setOptions((current) => current.filter((_, optionIndex) => optionIndex !== index));
  };

  const save = async () => {
    setSaving(true);
    setMessage(null);
    const payload = {
      title,
      functionId,
      type,
      statement,
      desiredAnswer,
      timeLimitSeconds: Math.max(30, Math.round(Number(timeMinutes) * 60)),
      nRuns: Math.max(1, Math.min(5, Math.round(Number(nRuns) || 1))),
      dimensionWeights: Object.fromEntries(
        Object.entries(weights).map(([key, value]) => [key, Number(value) || 0]),
      ),
      fields:
        type === "open_ended"
          ? fields.map((field) => ({
              key: field.key,
              label: field.label,
              description: field.description,
              kind: field.kind,
              target: Number(field.target) || 0,
              weight: Number(field.weight) || 1,
              dimension: field.dimension,
            }))
          : [],
      options:
        type === "multiple_choice"
          ? options.map((option) => ({ label: option.label, text: option.text, isCorrect: option.isCorrect }))
          : undefined,
    };
    try {
      const response = await fetch(`/api/questions/${question.key}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setMessage({ kind: "error", text: data.error ?? "Could not save." });
      } else {
        setMessage({
          kind: "ok",
          text: typeChanged
            ? "Saved. The question type changed, so the scoring configuration was reset and the pipeline validation is now stale — re-validate to restore Ready."
            : "Saved. If scoring configuration changed, the pipeline validation is now stale — re-validate to restore Ready.",
        });
        router.refresh();
      }
    } catch (error) {
      setMessage({ kind: "error", text: (error as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const saveButton = (
    <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving}>
      {saving ? "Saving…" : "Save changes"}
    </button>
  );

  return (
    <div className="min-w-0 space-y-6">
      <section className="plate scroll-mt-20" id="design">
        <div className="plate-head">
          <SectionHeading
            figure="Form 01"
            title="Question design"
            subtitle="Admin-owned content. Shown to the examinee and consumed by the pipeline."
          />
          {saveButton}
        </div>

        {message ? (
          <div className={`mx-4 mt-4 border px-3.5 py-3 text-[12px] leading-relaxed sm:mx-5 ${message.kind === "ok" ? "border-ready bg-ready-tint text-ink" : "border-signal bg-signal-tint text-ink"}`}>
            <span className="note-title">{message.kind === "ok" ? "Saved" : "Not saved"}</span>
            {message.text}
          </div>
        ) : null}

        {typeChanged ? (
          <div className="note note-warn mx-4 mt-4 sm:mx-5">
            <span className="note-title">Changing question type</span>
            Multiple choice is scored by an answer key, open-ended by rubric fields and a pipeline. Saving this change
            resets the other scoring configuration and invalidates the pipeline validation.
          </div>
        ) : null}

        <div className="plate-body grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="title">
              Title
            </label>
            <input id="title" className="input" value={title} onChange={(event) => setTitle(event.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="function">
              Function
            </label>
            <select
              id="function"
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
            <label className="label" htmlFor="type">
              Question type
            </label>
            <select
              id="type"
              className="select"
              value={type}
              onChange={(event) => changeType(event.target.value as QuestionType)}
            >
              <option value="open_ended">Open-ended prompt</option>
              <option value="multiple_choice">Multiple choice</option>
              {question.type === "conversation" ? <option value="conversation">Conversation</option> : null}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="time">
              Time limit (minutes)
            </label>
            <input
              id="time"
              type="number"
              min={0.5}
              step={0.5}
              className="input"
              value={timeMinutes}
              onChange={(event) => setTimeMinutes(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="runs">
              Runs per evaluation (N)
            </label>
            <input
              id="runs"
              type="number"
              min={1}
              max={5}
              step={1}
              className="input"
              value={nRuns}
              onChange={(event) => setNRuns(event.target.value)}
            />
            <p className="hint">
              N independent agent runs. Execution time = mean; tokens = sum; rubric values = consensus (median /
              majority).
            </p>
          </div>
          <div className="sm:col-span-2">
            <div className="flex items-center justify-between gap-3">
              <label className="label" htmlFor="statement">
                Problem statement (shown to examinee)
              </label>
              <span className="stamp stamp-neutral">markdown / plain text</span>
            </div>
            <textarea
              id="statement"
              className="textarea min-h-[200px] font-mono text-[12.5px]"
              value={statement}
              onChange={(event) => setStatement(event.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="desired">
              Desired answer — worked example
            </label>
            <p className="hint mb-1.5">Shown to the examinee as material; never used for scoring.</p>
            <textarea
              id="desired"
              className="textarea min-h-[120px] font-mono text-[12.5px]"
              value={desiredAnswer}
              onChange={(event) => setDesiredAnswer(event.target.value)}
            />
          </div>
        </div>
        <div className="plate-foot">
          <p className="margin-note">
            Question key <span className="text-graphite">{question.key}</span> is immutable and links this question to
            its pipeline.
          </p>
        </div>
      </section>

      <section className="plate scroll-mt-20" id="weights">
        <div className="plate-head">
          <SectionHeading
            figure="Form 02"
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
                  <span className="font-mono text-[11px] text-faint">%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {type === "open_ended" ? (
        <section className="plate scroll-mt-20" id="rubric">
          <div className="plate-head">
            <SectionHeading
              figure="Form 03"
              title="Rubric fields"
              subtitle="Output fields must be supported by the pipeline; prompt elements are judged generically."
            />
            <div className="flex gap-2">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => addField("output")}>
                Add output field
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => addField("prompt")}>
                Add prompt element
              </button>
            </div>
          </div>
          <div className="space-y-2 p-4 sm:p-5">
            {fields.length === 0 ? (
              <p className="text-[12px] text-muted">No rubric fields yet. Add one to start scoring.</p>
            ) : null}
            {fields.map((field, index) => (
              <div key={`${field.key ?? "new"}-${index}`} className="border border-rule bg-paper p-3">
                <div className="grid gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <label className="label">Label</label>
                    <input
                      className="input"
                      aria-label={`Rubric field ${index + 1} label`}
                      value={field.label}
                      onChange={(event) => updateField(index, { label: event.target.value })}
                    />
                    <div className="mono-key mt-1 truncate">{field.key ?? "key generated on save"}</div>
                  </div>
                  <div className="sm:col-span-9">
                    <label className="label">Judge instruction</label>
                    <AutoGrowTextarea
                      className="textarea min-h-[44px] resize-none"
                      aria-label={`Rubric field ${index + 1} judge instruction`}
                      value={field.description}
                      onValueChange={(value) => updateField(index, { description: value })}
                    />
                  </div>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <label className="label">Dimension</label>
                    <select
                      className="select"
                      aria-label={`Rubric field ${index + 1} dimension`}
                      value={field.dimension}
                      onChange={(event) => updateField(index, { dimension: event.target.value as FieldDimension })}
                    >
                      <option value="output">Output</option>
                      <option value="prompt">Prompt</option>
                    </select>
                  </div>
                  <div className="sm:col-span-4">
                    <label className="label">Kind</label>
                    <select
                      className="select"
                      aria-label={`Rubric field ${index + 1} kind`}
                      value={field.kind}
                      onChange={(event) => updateField(index, { kind: event.target.value as FieldKind })}
                    >
                      {Object.entries(FIELD_KIND_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label">Target</label>
                    <input
                      type="number"
                      min={0}
                      className="input"
                      aria-label={`Rubric field ${index + 1} target`}
                      value={field.target}
                      onChange={(event) => updateField(index, { target: Number(event.target.value) || 0 })}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label">Weight</label>
                    <input
                      type="number"
                      min={0.1}
                      step={0.1}
                      className="input"
                      aria-label={`Rubric field ${index + 1} weight`}
                      value={field.weight}
                      onChange={(event) => updateField(index, { weight: Number(event.target.value) || 1 })}
                    />
                  </div>
                  <div className="flex items-end sm:col-span-1 sm:justify-end">
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => removeField(index)}>
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <section className="plate scroll-mt-20" id="answer-options">
          <div className="plate-head">
            <SectionHeading
              figure="Form 03"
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
              <p className="text-[11px] font-medium text-signal">
                Mark at least one option as correct, otherwise the question cannot become Ready.
              </p>
            ) : null}
          </div>
        </section>
      )}

      <div className="plate">
        <div className="plate-foot !border-t-0">
          <p className="max-w-[62ch] text-[12px] leading-relaxed text-muted">
            Editing rubric fields, weights, runs or the question type changes the question&apos;s config hash, which
            invalidates the stored pipeline validation until it is re-run.
          </p>
          {saveButton}
        </div>
      </div>
    </div>
  );
}
