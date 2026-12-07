"use client";

import { useMemo, useState } from "react";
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
import { weightTotal } from "@/lib/scoring-editor";
import { SCORING_TYPES, normaliseFieldTarget } from "@/lib/rubric-display";
import { WeightsSection } from "@/components/config/scoring/WeightsSection";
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
  const [unlimitedAttempts, setUnlimitedAttempts] = useState(false);
  const [attemptAggregation, setAttemptAggregation] = useState<AttemptAggregation>(
    DEFAULT_ATTEMPT_POLICY.attemptAggregation,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applicable = applicableDimensions(type);
  const defaultWeightsFor = (questionType: QuestionType): DimensionWeights =>
    questionType === "open_ended"
      ? defaultOpenWeights
      : questionType === "multiple_choice"
        ? defaultMcWeights
        : defaultConversationWeights;
  const correctCount = options.filter((option) => option.isCorrect).length;
  const weightSum = useMemo(() => weightTotal(weights, applicable), [applicable, weights]);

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
          fields:
            type === "open_ended"
              ? fields.map((field) => ({
                  ...field,
                  target: normaliseFieldTarget(field.kind, field.target),
                }))
              : [],
          options: type === "multiple_choice" ? options : undefined,
          capabilities,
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
                Desired answer — worked example (material, never scored)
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
            weightSum={weightSum}
            setWeights={setWeights}
            onResetWeights={() => setWeights({ ...defaultWeightsFor(type) })}
          />
        ) : null}

        {type === "open_ended" ? (
          <section className="plate">
            <div className="plate-head">
              <SectionHeading title="Rubric fields" />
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
                    <label className="label">Scoring type</label>
                    <select
                      className="select"
                      value={field.kind}
                      onChange={(event) => {
                        const kind = event.target.value as FieldKind;
                        setFields((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, kind, target: normaliseFieldTarget(kind, item.target) }
                              : item,
                          ),
                        );
                      }}
                    >
                      {SCORING_TYPES.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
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
            </div>
          </section>
        ) : null}

        {type === "conversation" ? (
          <section className="plate">
            <div className="plate-head">
              <SectionHeading title="Capabilities" />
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
            </div>
          </section>
        ) : null}

        <section className="plate">
          <div className="plate-head">
            <SectionHeading title="Attempt policy" />
            <Stamp tone="neutral">
              {unlimitedAttempts ? "Unlimited" : `${maxAttempts} max`} · {ATTEMPT_AGGREGATION_LABELS[attemptAggregation]}
            </Stamp>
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
