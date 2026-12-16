"use client";

import { useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import {
  QUESTION_TYPE_LABELS,
  type DimensionWeights,
  type FieldDimension,
  type FieldKind,
  type QuestionType,
} from "@/lib/types";
import { addEditableField, updateEditableField, updateEditableOption } from "@/lib/question-draft";
import { RubricFieldEditor } from "@/components/config/RubricFieldEditor";
import { SectionHeading, Stamp } from "@/components/ui";
import { CONFIG_COPY } from "@/components/config/config-copy";
import { parseQuestionConfigFile, type QuestionConfigFile } from "@/lib/question-config-file";
import {
  applyImportedConfiguration,
  changeQuestionDraftType,
  questionDraftCreatePayload,
  questionDraftFromNewQuestion,
  questionTitleFromKey,
  type NewQuestionDraftDefaults,
  type QuestionDraft,
} from "@/lib/question-draft";

interface Props {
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

export function NewQuestionForm({
  defaultOpenWeights,
  defaultMcWeights,
  defaultConversationWeights,
  defaultPromptFields,
}: Props) {
  const router = useRouter();
  const defaults: NewQuestionDraftDefaults = {
    defaultOpenWeights,
    defaultMcWeights,
    defaultConversationWeights,
    defaultPromptFields,
  };
  const [draft, setDraft] = useState<QuestionDraft>(() => questionDraftFromNewQuestion(defaults));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  // The parsed imported file rides along to Create so the whole configuration
  // (agent document, Reference, Materials, rubric guidance) is cloned, not just
  // the shell the form shows (#319).
  const [importedFile, setImportedFile] = useState<QuestionConfigFile | null>(null);

  const type = draft.type;
  const correctCount = draft.options.filter((option) => option.isCorrect).length;

  const changeType = (next: QuestionType) => {
    setDraft((current) => changeQuestionDraftType(current, next, defaults));
    // A manual type change no longer matches the imported file's fixed type.
    setImportedFile(null);
  };

  /**
   * Start the new Question from a saved configuration file (#319). The file is
   * parsed by the one shared contract; its authored shell prefills this form and
   * the parsed file rides along so Create clones the full configuration. File
   * Materials are copied from the source Question's immutable Assets server-side;
   * Create remains the only writer.
   */
  const importConfigurationFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Clearing the value lets the Admin pick the same file again after a refusal.
    event.target.value = "";
    if (!file) return;
    setImportError(null);
    setImportedFile(null);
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
    setImportedFile(parsed.file);
    setDraft((current) => {
      const imported = applyImportedConfiguration(current, parsed.file.snapshot, {
        taskScopeFallback: parsed.file.snapshot.shell.statement,
        applyType: true,
        applyRationale: true,
        preserveOptionsOnEmpty: true,
      });
      return {
        ...imported,
        title: current.title.trim() === "" ? questionTitleFromKey(parsed.file.questionKey) : current.title,
      };
    });
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...questionDraftCreatePayload(draft),
          ...(importedFile ? { importedFile } : {}),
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
              subtitle="Import a saved configuration to prefill this Question. It creates a new Question with its own key and copies the saved configuration, including its Materials and Reference."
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
                value={draft.title}
                onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
              />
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
            <div className="sm:col-span-2">
              <label className="label" htmlFor="new-statement">
                Problem statement (shown to examinee)
              </label>
              <textarea
                id="new-statement"
                className="textarea min-h-[180px] text-[12.5px]"
                value={draft.statement}
                onChange={(event) => setDraft((current) => ({ ...current, statement: event.target.value }))}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="new-desired">
                Expected output
              </label>
              <textarea
                id="new-desired"
                className="textarea min-h-[100px] text-[12.5px]"
                value={draft.desiredAnswer}
                onChange={(event) => setDraft((current) => ({ ...current, desiredAnswer: event.target.value }))}
              />
            </div>
          </div>
        </section>

        {type === "open_ended" ? (
          <section className="plate">
            <div className="plate-head">
              <SectionHeading title="Rubric fields" />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setDraft((current) => addEditableField(current, "output"))}
                >
                  Add output field
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setDraft((current) => addEditableField(current, "prompt"))}
                >
                  Add prompt field
                </button>
              </div>
            </div>
            <div className="space-y-2 p-4 sm:p-5">
              {/* The one shared Rubric Field editor (#181) the workbench's
                  Scoring tab also uses. */}
              {draft.fields.map((field, index) => (
                <div key={index} className="border border-rule bg-paper p-3">
                  <RubricFieldEditor
                    field={field}
                    ariaPrefix={`Rubric field ${index + 1}`}
                    onChange={(patch) =>
                      setDraft((current) => updateEditableField(current, index, patch))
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
              {draft.options.map((option, index) => (
                <div key={index} className="grid gap-3 border border-rule bg-paper p-3 sm:grid-cols-12">
                  <div className="sm:col-span-1">
                    <label className="label">Label</label>
                    <input
                      className="input"
                      value={option.label}
                      onChange={(event) =>
                        setDraft((current) => updateEditableOption(current, index, { label: event.target.value }))
                      }
                    />
                  </div>
                  <div className="sm:col-span-9">
                    <label className="label">Option text</label>
                    <textarea
                      className="textarea min-h-[64px]"
                      value={option.text}
                      onChange={(event) =>
                        setDraft((current) => updateEditableOption(current, index, { text: event.target.value }))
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
                          setDraft((current) =>
                            updateEditableOption(current, index, { isCorrect: event.target.checked }),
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
                  value={draft.rationale}
                  onChange={(event) => setDraft((current) => ({ ...current, rationale: event.target.value }))}
                />
              </div>
            </div>
          </section>
        ) : null}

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
