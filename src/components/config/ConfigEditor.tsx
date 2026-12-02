"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { DIMENSION_LABELS, FIELD_KIND_LABELS, type DimensionWeights, type FieldDimension, type FieldKind, type QuestionType } from "@/lib/types";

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

const APPLICABLE: Record<QuestionType, (keyof DimensionWeights)[]> = {
  open_ended: ["output", "prompt", "token_efficiency", "time_spent", "execution_time"],
  multiple_choice: ["output", "time_spent"],
};

export function ConfigEditor({ question, functions }: Props) {
  const router = useRouter();
  const [title, setTitle] = useState(question.title);
  const [functionId, setFunctionId] = useState(question.functionId);
  const [statement, setStatement] = useState(question.statement);
  const [desiredAnswer, setDesiredAnswer] = useState(question.desiredAnswer);
  const [timeMinutes, setTimeMinutes] = useState(String(question.timeLimitSeconds / 60));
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
    question.options.map((option) => ({ label: option.label, text: option.text, isCorrect: option.isCorrect })),
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const applicable = APPLICABLE[question.type];
  const weightSum = useMemo(
    () => applicable.reduce((sum, dimension) => sum + (Number(weights[dimension]) || 0), 0),
    [applicable, weights],
  );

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

  const save = async () => {
    setSaving(true);
    setMessage(null);
    const payload = {
      title,
      functionId,
      type: question.type,
      statement,
      desiredAnswer,
      timeLimitSeconds: Math.max(30, Math.round(Number(timeMinutes) * 60)),
      nRuns: question.nRuns,
      dimensionWeights: Object.fromEntries(
        Object.entries(weights).map(([key, value]) => [key, Number(value) || 0]),
      ),
      fields: fields.map((field) => ({
        key: field.key,
        label: field.label,
        description: field.description,
        kind: field.kind,
        target: Number(field.target) || 0,
        weight: Number(field.weight) || 1,
        dimension: field.dimension,
      })),
      options: question.type === "multiple_choice" ? options : undefined,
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
          text: "Saved. If scoring configuration changed, the pipeline validation is now stale — re-validate to restore Ready.",
        });
        router.refresh();
      }
    } catch (error) {
      setMessage({ kind: "error", text: (error as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="card-pad">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="section-title">Question design</h2>
            <p className="section-sub">Admin-owned content. Shown to the examinee and used by the pipeline.</p>
          </div>
          <button type="button" className="btn-primary" onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>

        {message ? (
          <div
            className={`mb-4 rounded-xl border p-3 text-xs ${
              message.kind === "ok"
                ? "border-mint-500/30 bg-mint-100/40 text-ink-700"
                : "border-rose-500/30 bg-rose-100/50 text-ink-800"
            }`}
          >
            {message.text}
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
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
              className="input"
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
          <div className="sm:col-span-2">
            <div className="flex items-center justify-between">
              <label className="label" htmlFor="statement">
                Problem statement (shown to examinee)
              </label>
              <span className="badge bg-ink-100 text-ink-500">markdown / plain text</span>
            </div>
            <textarea
              id="statement"
              className="input min-h-[200px] font-mono text-[12.5px] leading-relaxed"
              value={statement}
              onChange={(event) => setStatement(event.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="desired">
              Desired answer — worked example (shown to examinee as material, never used for scoring)
            </label>
            <textarea
              id="desired"
              className="input min-h-[120px] font-mono text-[12.5px] leading-relaxed"
              value={desiredAnswer}
              onChange={(event) => setDesiredAnswer(event.target.value)}
            />
          </div>
        </div>
        <p className="mt-3 text-[11px] text-ink-400">
          Question type is <span className="font-semibold text-ink-600">{question.type === "open_ended" ? "open-ended prompt" : "multiple choice"}</span> and cannot be changed after creation. Question key{" "}
          <span className="font-mono">{question.key}</span> is immutable and links this question to its pipeline.
        </p>
      </div>

      <div className="card-pad">
        <div className="mb-3 flex items-start justify-between gap-4">
          <div>
            <h2 className="section-title">Scoring dimension weights</h2>
            <p className="section-sub">Applicable weights must sum to 100. Inapplicable dimensions are ignored.</p>
          </div>
          <span
            className={`badge ${Math.abs(weightSum - 100) < 0.01 ? "bg-mint-100 text-mint-500" : "bg-rose-100 text-rose-500"}`}
          >
            sum {weightSum}%
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
                <span className="text-xs text-ink-400">%</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {question.type === "open_ended" ? (
        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
            <div>
              <h2 className="section-title">Rubric fields</h2>
              <p className="section-sub">
                Admin-owned metrics. Output fields must be supported by the pipeline; prompt elements are judged generically.
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" className="btn-secondary" onClick={() => addField("output")}>
                + Output field
              </button>
              <button type="button" className="btn-secondary" onClick={() => addField("prompt")}>
                + Prompt element
              </button>
            </div>
          </div>
          <div className="space-y-3 p-5">
            {fields.length === 0 ? (
              <p className="text-sm text-ink-400">No rubric fields yet.</p>
            ) : null}
            {fields.map((field, index) => (
              <div key={`${field.key ?? "new"}-${index}`} className="rounded-xl border border-ink-100 bg-ink-50/40 p-3.5">
                <div className="grid gap-3 lg:grid-cols-12">
                  <div className="lg:col-span-4">
                    <label className="label">Label</label>
                    <input
                      className="input"
                      value={field.label}
                      onChange={(event) => updateField(index, { label: event.target.value })}
                    />
                    <div className="mt-1 font-mono text-[10px] text-ink-300">{field.key ?? "key auto-generated on save"}</div>
                  </div>
                  <div className="lg:col-span-3">
                    <label className="label">Judge instruction</label>
                    <input
                      className="input"
                      value={field.description}
                      onChange={(event) => updateField(index, { description: event.target.value })}
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="label">Dimension</label>
                    <select
                      className="input"
                      value={field.dimension}
                      onChange={(event) => updateField(index, { dimension: event.target.value as FieldDimension })}
                    >
                      <option value="output">Output</option>
                      <option value="prompt">Prompt</option>
                    </select>
                  </div>
                  <div className="lg:col-span-3">
                    <label className="label">Kind</label>
                    <select
                      className="input"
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
                  <div className="lg:col-span-2">
                    <label className="label">Target</label>
                    <input
                      type="number"
                      min={0}
                      className="input"
                      value={field.target}
                      onChange={(event) => updateField(index, { target: Number(event.target.value) || 0 })}
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="label">Weight</label>
                    <input
                      type="number"
                      min={0.1}
                      step={0.1}
                      className="input"
                      value={field.weight}
                      onChange={(event) => updateField(index, { weight: Number(event.target.value) || 1 })}
                    />
                  </div>
                  <div className="flex items-end lg:col-span-2">
                    <button type="button" className="btn-danger w-full" onClick={() => removeField(index)}>
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
            <div>
              <h2 className="section-title">Answer options</h2>
              <p className="section-sub">
                Scored deterministically against the key: single-select is 100/0, multi-select uses negative marking.
              </p>
            </div>
            <button
              type="button"
              className="btn-secondary"
              onClick={() =>
                setOptions((current) => [
                  ...current,
                  {
                    label: String.fromCharCode(65 + current.length),
                    text: "",
                    isCorrect: false,
                  },
                ])
              }
            >
              + Option
            </button>
          </div>
          <div className="space-y-3 p-5">
            {options.map((option, index) => (
              <div key={index} className="grid gap-3 rounded-xl border border-ink-100 bg-ink-50/40 p-3.5 lg:grid-cols-12">
                <div className="lg:col-span-1">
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
                <div className="lg:col-span-8">
                  <label className="label">Option text</label>
                  <textarea
                    className="input min-h-[70px]"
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
                <div className="flex items-end gap-2 lg:col-span-3">
                  <label className="flex flex-1 cursor-pointer items-center gap-2 rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs font-medium text-ink-700">
                    <input
                      type="radio"
                      name="correct-option"
                      checked={option.isCorrect}
                      onChange={() =>
                        setOptions((current) =>
                          current.map((item, itemIndex) => ({ ...item, isCorrect: itemIndex === index })),
                        )
                      }
                    />
                    Correct
                  </label>
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={() => setOptions((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                    disabled={options.length <= 2}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
            <p className="text-[11px] text-ink-400">
              For a multi-select question, mark every correct option. The single/multi mode shown to examinees is derived
              from this key.
            </p>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between rounded-2xl border border-ink-100 bg-white p-4 shadow-card">
        <p className="max-w-xl text-[11px] leading-relaxed text-ink-400">
          Editing rubric fields or weights changes the question&apos;s config hash, which invalidates the stored pipeline
          validation until it is re-run.
        </p>
        <button type="button" className="btn-primary" onClick={() => void save()} disabled={saving}>
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </div>
  );
}
