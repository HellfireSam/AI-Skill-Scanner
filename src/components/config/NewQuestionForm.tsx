"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ATTEMPT_AGGREGATIONS,
  ATTEMPT_AGGREGATION_LABELS,
  clampMaxAttempts,
  DEFAULT_ATTEMPT_POLICY,
  DEFAULT_CAPABILITIES,
  DIMENSION_LABELS,
  FIELD_KIND_LABELS,
  QUESTION_TYPE_LABELS,
  type AttemptAggregation,
  type DimensionWeights,
  type FieldDimension,
  type FieldKind,
  type QuestionCapabilities,
  type QuestionType,
} from "@/lib/types";
import { applicableDimensions } from "@/lib/scoring";
import { SectionHeading, Stamp } from "@/components/ui";
import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";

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

const WEIGHT_TONES: Record<string, string> = {
  output: "var(--measure)",
  prompt: "var(--measure-deep)",
  token_efficiency: "var(--series-2)",
  time_spent: "var(--series-3)",
  execution_time: "var(--graphite)",
};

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
  const [capabilities, setCapabilities] = useState<QuestionCapabilities>({ ...DEFAULT_CAPABILITIES });
  const [maxAttempts, setMaxAttempts] = useState(String(DEFAULT_ATTEMPT_POLICY.maxAttempts));
  const [attemptAggregation, setAttemptAggregation] = useState<AttemptAggregation>(
    DEFAULT_ATTEMPT_POLICY.attemptAggregation,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applicable = applicableDimensions(type);
  const correctCount = options.filter((option) => option.isCorrect).length;
  const weightSum = useMemo(
    () => applicable.reduce((sum, dimension) => sum + (Number(weights[dimension]) || 0), 0),
    [applicable, weights],
  );

  const changeType = (next: QuestionType) => {
    setType(next);
    if (next === "conversation") {
      // The instrument's 13 required default fields are attached server-side from
      // the data-only catalogue (ADR-0036, #59); the form authors them in the
      // Config View after creation.
      setWeights({ ...defaultConversationWeights });
      setFields([]);
      setTimeMinutes("15");
      setCapabilities({ ...DEFAULT_CAPABILITIES, branching: true });
      return;
    }
    setWeights(next === "open_ended" ? { ...defaultOpenWeights } : { ...defaultMcWeights });
    setFields(next === "open_ended" ? defaultPromptFields.map((field) => ({ ...field })) : []);
    setTimeMinutes(next === "open_ended" ? "10" : "3");
    setCapabilities({ ...DEFAULT_CAPABILITIES });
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
          capabilities,
          maxAttempts: clampMaxAttempts(Number(maxAttempts)),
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
      <section className="panel">
        <div className="plate-head">
          <SectionHeading
            title="What happens next"
            subtitle="The gate is deliberate: nothing is takeable until it passes."
          />
        </div>
        <div className="plate-body grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            "The question is created as Not Ready unless it is fully specified.",
            "A new Question starts with default configuration. Configure the harness, Test Cases and Reference Answer in the workbench.",
            "You replay validation from Config View; when it passes, the question becomes Ready.",
            "Multiple choice questions are Ready once the key and weights are set; Conversations need a settled Reference Conversation replay.",
          ].map((step, index) => (
            <div key={step} className="flex items-start gap-3">
              <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center border border-rule-strong font-mono text-[11px] text-muted">
                {index + 1}
              </span>
              <span className="text-[12px] leading-relaxed text-muted">{step}</span>
            </div>
          ))}
        </div>
      </section>
        <section className="plate">
          <div className="plate-head">
            <SectionHeading
              figure="Form 01"
              title="Question design"
              subtitle="Admin-authored content. The statement and worked example are shown to the examinee; the engine consumes them too."
            />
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
                <option value="open_ended">Open-ended prompt</option>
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
            <div className="flex items-end">
              <p className="hint mb-1">
                Runs per evaluation, rubric fields and answer keys are configured in the Config View after creation.
              </p>
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="new-statement">
                Problem statement (shown to examinee)
              </label>
              <textarea
                id="new-statement"
                className="textarea min-h-[180px] font-mono text-[12.5px]"
                value={statement}
                onChange={(event) => setStatement(event.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="new-desired">
                Desired answer — worked example (material, never scored)
              </label>
              <textarea
                id="new-desired"
                className="textarea min-h-[100px] font-mono text-[12.5px]"
                value={desiredAnswer}
                onChange={(event) => setDesiredAnswer(event.target.value)}
              />
            </div>
          </div>
        </section>

        {applicable.length > 0 ? (
        <section className="plate">
          <div className="plate-head">
            <SectionHeading
              title="Dimension weights"
              subtitle="Applicable weights must sum to 100. Defaults come from the question type; fine-tune later in Config View."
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
            <div className="grid gap-4 sm:grid-cols-3">
              {applicable.map((dimension) => (
                <div key={dimension}>
                  <label className="label" htmlFor={`new-weight-${dimension}`}>
                    {DIMENSION_LABELS[dimension]}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id={`new-weight-${dimension}`}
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
        ) : null}

        {type === "open_ended" ? (
          <section className="plate">
            <div className="plate-head">
              <SectionHeading
                title="Rubric fields"
                subtitle="Prompt elements are pre-filled. Every Rubric Field is judged by the shared judging engine."
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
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
                Add output field
              </button>
            </div>
            <div className="space-y-2 p-4 sm:p-5">
              {fields.map((field, index) => (
                <div key={index} className="grid gap-3 border border-rule bg-paper p-3 sm:grid-cols-12">
                  <div className="sm:col-span-3">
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
                    <AutoGrowTextarea
                      className="textarea min-h-[44px] resize-none"
                      value={field.description}
                      onValueChange={(value) =>
                        setFields((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, description: value } : item,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label">Dimension</label>
                    <select
                      className="select"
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
                      className="select"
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
          </section>
        ) : type === "multiple_choice" ? (
          <section className="plate">
            <div className="plate-head">
              <SectionHeading
                title="Answer options"
                subtitle="Tick every correct option. One tick = single-select; two or more = multi-select with negative marking."
              />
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
            </div>
          </section>
        ) : null}

        {type === "conversation" ? (
          <section className="plate">
            <div className="plate-head">
              <SectionHeading
                title="Capabilities"
                subtitle="Only branching is usable in the pilot. The other features are stored enforcement seams for later phases."
              />
              <Stamp tone="neutral">{capabilities.branching ? "branching on" : "branching off"}</Stamp>
            </div>
            <div className="plate-body space-y-2">
              <label className="flex items-start gap-3 border border-rule bg-paper p-3">
                <input
                  type="checkbox"
                  className="checkbox mt-0.5"
                  checked={capabilities.branching}
                  onChange={(event) => setCapabilities((current) => ({ ...current, branching: event.target.checked }))}
                />
                <span>
                  <span className="block text-[12.5px] font-medium text-graphite">Branching</span>
                  <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">
                    Edit an earlier Turn or regenerate a reply; the active path moves to the new branch.
                  </span>
                </span>
              </label>
              <p className="text-[12px] leading-relaxed text-muted">
                Files in/out, images and Skills stay off in the pilot; they are enabled in the instrument configuration
                Profile and Question capabilities in later phases.
              </p>
            </div>
          </section>
        ) : null}

        <section className="plate">
          <div className="plate-head">
            <SectionHeading
              title="Attempt policy"
              subtitle="How many Attempts an employee may take and how their Final Score is resolved. Excluded from the validation hash."
            />
            <Stamp tone="neutral">{maxAttempts} max · {ATTEMPT_AGGREGATION_LABELS[attemptAggregation]}</Stamp>
          </div>
          <div className="plate-body grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="new-max-attempts">
                Maximum attempts
              </label>
              <select
                id="new-max-attempts"
                className="select"
                value={maxAttempts}
                onChange={(event) => setMaxAttempts(event.target.value)}
              >
                {[1, 2, 3, 4, 5].map((value) => (
                  <option key={value} value={String(value)}>
                    {value} attempt{value === 1 ? "" : "s"}
                  </option>
                ))}
              </select>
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

      <div className="plate-focus">
        <div className="plate-foot !border-t-0">
          <p className="max-w-[62ch] text-[12px] leading-relaxed text-muted">
            The question opens in Config View to finish its rubric fields and runs.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={saving}>
            {saving ? "Creating…" : "Create question"}
          </button>
        </div>
      </div>
    </div>
  );
}
