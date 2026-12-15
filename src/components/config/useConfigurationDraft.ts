"use client";

/**
 * The configuration workbench's thin React shell over the pure Question draft
 * module (#355).
 *
 * Every authored value, the authored signature, validation and the save payload
 * live in `src/lib/question-draft.ts`; the tabs read the draft and call the pure
 * edit helpers through `updateDraft`. Adding an authored field is a change to the
 * draft module and its section only. This hook owns the React state, the routed
 * save/validate requests, the save-bar message and the textarea caret helpers.
 */

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { triggerValidation } from "@/lib/validation-trigger";
import type { ConfigurationWorkbench } from "@/lib/configuration-service";
import type { QuestionConfigurationSnapshot } from "@/lib/types";
import {
  applyImportedConfiguration,
  questionDraftDerived,
  questionDraftFromQuestion,
  questionDraftSavePayload,
  questionDraftSignature,
  resetQuestionDraftLimits,
  setQuestionDraftGoal,
  type QuestionDraft,
  type QuestionDraftDerived,
} from "@/lib/question-draft";
import { captureCaret, insertTemplateVariableIntoTextarea } from "@/components/config/template-caret";

/** The save-bar message: a saved result, a refusal, or an imported draft note. */
export type DraftMessage = { kind: "ok" | "error" | "info"; text: string };

export interface ConfigurationDraft extends QuestionDraft, QuestionDraftDerived {
  question: ConfigurationWorkbench["question"];
  /** The one draft setter: tabs apply pure edit helpers through it. */
  updateDraft: React.Dispatch<React.SetStateAction<QuestionDraft>>;
  systemPromptRef: React.RefObject<HTMLTextAreaElement | null>;
  rememberSystemPromptSelection: () => void;
  insertTemplateVariableAtCaret: (name: string) => void;
  onGoalEdited: (value: string) => void;
  resetLimits: () => void;

  // Save seam
  saving: boolean;
  message: DraftMessage | null;
  setMessage: (message: DraftMessage | null) => void;
  save: () => Promise<void>;
  saveAndValidate: () => Promise<void>;
  /** True once any authored value differs from the loaded saved version (#209). */
  hasUnsavedEdits: boolean;
  /**
   * Replace the editor with an imported saved snapshot as an unsaved draft (#209):
   * no request is made and the normal Save remains the only writer.
   */
  loadImportedConfiguration: (snapshot: QuestionConfigurationSnapshot) => void;
}

export function useConfigurationDraft({
  workbench,
  approvedModels,
}: {
  workbench: ConfigurationWorkbench;
  approvedModels: string[];
}): ConfigurationDraft {
  const router = useRouter();
  const question = workbench.question;
  const [draft, setDraft] = useState<QuestionDraft>(() =>
    questionDraftFromQuestion(question, { approvedModels }),
  );
  const savedAuthoredSignature = useRef<string | null>(null);
  if (savedAuthoredSignature.current === null) {
    savedAuthoredSignature.current = questionDraftSignature(draft);
  }
  const hasUnsavedEdits = questionDraftSignature(draft) !== savedAuthoredSignature.current;
  const derived = useMemo(() => questionDraftDerived(draft), [draft]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<DraftMessage | null>(null);

  const systemPromptRef = useRef<HTMLTextAreaElement>(null);
  // The last known caret/selection. Chip buttons keep the textarea focused (their
  // mouse-down is prevented), but the value is captured anyway so a re-render or a
  // programmatic blur cannot lose the insertion point (#109).
  const systemPromptSelectionRef = useRef<{ start: number; end: number } | null>(null);

  const rememberSystemPromptSelection = () => {
    systemPromptSelectionRef.current = captureCaret(systemPromptRef.current);
  };
  const insertTemplateVariableAtCaret = (name: string) => {
    // Append only when the field has never held a caret; once the author has
    // focused the prompt, a chip click inserts at their last cursor position.
    insertTemplateVariableIntoTextarea({
      textarea: systemPromptRef.current,
      selection: systemPromptSelectionRef.current,
      value: draft.systemPrompt,
      name,
      onChange: (value) => setDraft((current) => ({ ...current, systemPrompt: value })),
      onCaret: (selection) => {
        systemPromptSelectionRef.current = selection;
      },
    });
  };

  const onGoalEdited = (value: string) => {
    setDraft((current) => setQuestionDraftGoal(current, value));
  };

  // **Reset to defaults** in the Agent tab's Limits section (#144): the pure
  // helper preserves hidden caps and the recorded/absent goal.
  const resetLimits = () => {
    setDraft((current) => resetQuestionDraftLimits(current));
    setMessage(null);
  };

  const loadImportedConfiguration = (snapshot: QuestionConfigurationSnapshot) => {
    setDraft((current) =>
      applyImportedConfiguration(current, snapshot, { taskScopeFallback: question.taskScope }),
    );
    setMessage({
      kind: "info",
      text: "Configuration imported as an unsaved draft. Review it, then Save to apply it.",
    });
  };

  /** One single save seam: the pure payload builder validates and assembles it. */
  const persist = async (): Promise<boolean> => {
    const result = questionDraftSavePayload(draft, {
      approvedModels,
      taskScope: question.taskScope,
      storedConfiguration: question.configuration,
      archived: question.archived,
    });
    if (!result.ok) {
      setMessage({ kind: "error", text: result.error });
      return false;
    }
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/questions/${encodeURIComponent(question.key)}/configuration`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(result.payload),
      });
      const data = (await response.json()) as {
        ok: boolean;
        error?: string;
        question?: { configurationVersion?: number };
      };
      if (!response.ok || !data.ok) {
        setMessage({ kind: "error", text: data.error ?? "Could not save." });
        return false;
      }
      savedAuthoredSignature.current = questionDraftSignature(draft);
      setMessage({ kind: "ok", text: "A configuration version was appended; no validation was queued." });
      return true;
    } catch (error) {
      setMessage({ kind: "error", text: (error as Error).message });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (await persist()) router.refresh();
  };

  const saveAndValidate = async () => {
    if (!(await persist())) return;
    const result = await triggerValidation(question.key);
    if (result.kind === "error") {
      setMessage({ kind: "error", text: result.message });
      return;
    }
    setMessage({
      kind: "ok",
      text:
        result.kind === "queued"
          ? "A configuration version was appended and a validation was queued."
          : "A configuration version was appended; a validation run was already queued.",
    });
    router.refresh();
  };

  return {
    ...draft,
    ...derived,
    question,
    updateDraft: setDraft,
    systemPromptRef,
    rememberSystemPromptSelection,
    insertTemplateVariableAtCaret,
    onGoalEdited,
    resetLimits,
    saving,
    message,
    setMessage,
    save,
    saveAndValidate,
    hasUnsavedEdits,
    loadImportedConfiguration,
  };
}
