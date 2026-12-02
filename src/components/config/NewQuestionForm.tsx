"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DIMENSION_LABELS,
  FIELD_KIND_LABELS,
  type DimensionWeights,
  type FieldDimension,
  type FieldKind,
  type QuestionType,
} from "@/lib/types";

interface Props {
  functions: { id: number; slug: string; name: string }[];
  defaultOpenWeights: DimensionWeights;
  defaultMcWeights: DimensionWeights;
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

const APPLICABLE: Record<QuestionType, (keyof DimensionWeights)[]> = {
  open_ended: ["output", "prompt", "token_efficiency", "time_spent", "execution_time"],
  multiple_choice: ["output", "time_spent"],
};

function draftOptions() {
  return ["A", "B", "C", "D"].map((label, index) => ({ label, text: "", isCorrect: index === 0 }));
}

export function NewQuestionForm({ functions, defaultOpenWeights, defaultMcWeights, defaultPromptFields }: Props) {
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applicable = APPLICABLE[type];
  const correctCount = options.filter((option) => option.isCorrect).length;
  const weightSum = useMemo(
    () => applicable.reduce((sum, dimension) => sum + (Number(weights[dimension]) || 0), 0),
    [applicable, weights],
  );

  const changeType = (next: QuestionType) => {
    setType(next);
    setWeights(next === "open_ended" ? { ...defaultOpenWeights } : { ...defaultMcWeights });
    setFields(next === "open_ended" ? defaultPromptFields.map((field) => ({ ...field })) : []);
    setTimeMinutes(next === "open_ended" ? "10" : "3");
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
          fields: type === "open_ended" ? fields : [],
          options: type === "multiple_choice" ? options : undefined,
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
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="card-pad space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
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
            <label className="label" htmlFor="new-type">
              Question type
            </label>
            <select
              id="new-type"
              className="input"
              value={type}
              onChange={(event) => changeType(event.target.value as QuestionType)}
            >
              <option value="open_ended">Open-ended prompt</option>
              <option value="multiple_choice">Multiple choice</option>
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
              Problem statement
            </label>
            <textarea
              id="new-statement"
              className="input min-h-[180px] font-mono text-[12.5px] leading-relaxed"
              value={statement}
              onChange={(event) => setStatement(event.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="new-desired">
              Desired answer — worked example
            </label>
            <textarea
              id="new-desired"
              className="input min-h-[100px] font-mono text-[12.5px] leading-relaxed"
              value={desiredAnswer}
              onChange={(event) => setDesiredAnswer(event.target.value)}
            />
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <div>
              <h2 className="section-title">Dimension weights</h2>
              <p className="section-sub">Defaults come from the question type; fine-tune later in the Config View.</p>
            </div>
            <span
              className={`badge ${Math.abs(weightSum - 100) < 0.01 ? "bg-mint-100 text-mint-500" : "bg-rose-100 text-rose-500"}`}
            >
              sum {weightSum}%
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {applicable.map((dimension) => (
              <div key={dimension}>
                <label className="label">{DIMENSION_LABELS[dimension]}</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  className="input"
                  value={weights[dimension]}
                  onChange={(event) =>
                    setWeights((current) => ({ ...current, [dimension]: Number(event.target.value) || 0 }))
                  }
                />
              </div>
            ))}
          </div>
        </div>

        {type === "open_ended" ? (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <div>
                <h2 className="section-title">Rubric fields</h2>
                <p className="section-sub">
                  Prompt elements are pre-filled. Output fields must be supported by the pipeline you ask a developer to build.
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  setFields((current) => [
                    ...current,
                    {
                      label: "New output metric",
                      description: "",
                      kind: "count_at_least",
                      target: 0,
                      weight: 1,
                      dimension: "output",
                    },
                  ])
                }
              >
                + Output field
              </button>
            </div>
            <div className="space-y-2">
              {fields.map((field, index) => (
                <div key={index} className="grid gap-2 rounded-xl border border-ink-100 bg-ink-50/40 p-3 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <label className="label">Label</label>
                    <input
                      className="input"
                      value={field.label}
                      onChange={(event) =>
                        setFields((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, label: event.target.value } : item,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="label">Judge instruction</label>
                    <input
                      className="input"
                      value={field.description}
                      onChange={(event) =>
                        setFields((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, description: event.target.value } : item,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label">Dimension</label>
                    <select
                      className="input"
                      value={field.dimension}
                      onChange={(event) =>
                        setFields((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, dimension: event.target.value as FieldDimension }
                              : item,
                          ),
                        )
                      }
                    >
                      <option value="output">Output</option>
                      <option value="prompt">Prompt</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label">Kind</label>
                    <select
                      className="input"
                      value={field.kind}
                      onChange={(event) =>
                        setFields((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, kind: event.target.value as FieldKind } : item,
                          ),
                        )
                      }
                    >
                      {Object.entries(FIELD_KIND_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <div>
                <h2 className="section-title">Answer options</h2>
                <p className="section-sub">
                  Tick every correct option. One tick = single-select; two or more = multi-select (negative marking).
                </p>
              </div>
              <span className="badge bg-ink-100 text-ink-600">
                {correctCount > 1 ? `multi-select · ${correctCount} correct` : "single-select"}
              </span>
            </div>
            <div className="space-y-2">
              {options.map((option, index) => (
                <div key={index} className="grid gap-2 rounded-xl border border-ink-100 bg-ink-50/40 p-3 sm:grid-cols-12">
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
                      className="input min-h-[64px]"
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
                    <label className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs font-medium text-ink-700">
                      <input
                        type="checkbox"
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
            </div>
          </div>
        )}
      </div>

      <div className="space-y-4">
        <div className="card-pad">
          <h2 className="section-title">What happens next</h2>
          <ol className="mt-2 space-y-2 text-[12px] leading-relaxed text-ink-600">
            <li>
              <span className="font-semibold text-ink-800">1.</span> The question is created as{" "}
              <span className="font-semibold">Not Ready</span> for open-ended questions.
            </li>
            <li>
              <span className="font-semibold text-ink-800">2.</span> A developer implements the pipeline in{" "}
              <span className="font-mono text-[11px]">pipelines/&lt;question-key&gt;/</span>.
            </li>
            <li>
              <span className="font-semibold text-ink-800">3.</span> You run validation from the Config View; when the
              golden answer scores full marks the question becomes Ready.
            </li>
            <li>
              <span className="font-semibold text-ink-800">4.</span> Multiple choice questions are Ready immediately once
              the key is set.
            </li>
          </ol>
        </div>

        {error ? (
          <div className="rounded-xl border border-rose-500/30 bg-rose-100/50 p-3.5 text-[12px] text-ink-800">{error}</div>
        ) : null}

        <div className="card-pad">
          <button type="button" className="btn-primary w-full" onClick={() => void submit()} disabled={saving}>
            {saving ? "Creating…" : "Create question"}
          </button>
          <p className="mt-2 text-center text-[11px] text-ink-400">
            You will be taken to the Config View to finish setting up rubric fields.
          </p>
        </div>
      </div>
    </div>
  );
}
