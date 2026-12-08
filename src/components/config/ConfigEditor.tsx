"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  defaultPromptFields,
  defaultWeights,
  limitsFormState,
  limitsResetFormState,
  limitsSavePayload,
} from "@/lib/question-config";
import { resolveTokenGoals, tokenGoalViolationOf } from "@/lib/session-limits";
import { applicableDimensions } from "@/lib/scoring";
import { mergeLibraryFields, weightTotal } from "@/lib/scoring-editor";
import { normaliseFieldTarget, normaliseSourceRef, sourceRefText } from "@/lib/rubric-display";
import { triggerValidation } from "@/lib/validation-trigger";
import { DangerZone } from "@/components/config/DangerZone";
import type { ConfigurationWorkbench } from "@/lib/configuration-service";
import {
  ATTEMPT_AGGREGATIONS,
  ATTEMPT_AGGREGATION_LABELS,
  clampMaxAttempts,
  DEFAULT_EGRESS_POLICY,
  DEFAULT_GUARDRAIL_POLICY,
  QUESTION_TYPE_LABELS,
  SCREENING_ACTIONS,
  type AttemptAggregation,
  type DimensionWeights,
  type FieldDimension,
  type ConfigurationReferenceTurn,
  type ConfigurationTestCase,
  type HarnessLimits,
  type MaterialItem,
  type QuestionAssetRecord,
  type QuestionCapabilities,
  type QuestionType,
  type ScreeningAction,
} from "@/lib/types";
import {
  conversationTemplateContract,
  conversationTemplateError,
  conversationTemplateVariables,
  deriveTemplateVariables,
  insertTemplateVariable,
  renderConversationSystemPrompt,
  templateVariablePreview,
  templateVariableSnippet,
} from "@/lib/conversation-template";
import { availableMaterialIdentifiers, conversationTemplateValues } from "@/lib/material-items";
import { SectionHeading, Stamp } from "@/components/ui";
import { Dialog } from "@/components/Dialog";
import { ArrowDownIcon, ArrowUpIcon } from "@/components/icons";
import { MaterialsEditor } from "@/components/config/MaterialsEditor";
import { ScoringTab } from "@/components/config/scoring/ScoringTab";
import type { EditableField, EditableOption } from "@/components/config/scoring/types";

type WorkbenchTab = "question" | "assessment" | "agent" | "validation";

interface EditableTestCase {
  id: string;
  label: string;
  input: string;
  referenceAnswer: string;
  isLiveCase: boolean;
}

interface EditableTurn extends ConfigurationReferenceTurn {}

interface Props {
  workbench: ConfigurationWorkbench;
  functions: { id: number; slug: string; name: string }[];
  /** Deployment allowlist; the Agent tab may only choose from these models. */
  approvedModels: string[];
  /** Recorded Attempt count, so the archive / delete dialog can warn. */
  attempts: number;
  /** The constant documented Conversation instrument (#165), used on a type change. */
  defaultConversationFields: EditableField[];
  defaultConversationWeights: DimensionWeights;
  /** Every field of the constant Conversation catalogue, for the Scoring default library. */
  defaultConversationLibraryFields: EditableField[];
  /** The constant catalogue's provenance label, shown in the default library. */
  conversationInstrumentVersion: string;
}

const OPTION_LABELS = ["A", "B", "C", "D", "E", "F"];

function emptyOptions(): EditableOption[] {
  return OPTION_LABELS.slice(0, 4).map((label, index) => ({ label, text: "", isCorrect: index === 0 }));
}

/** A Limits number input holds a whole positive count; blank becomes the minimum. */
function positiveWholeInput(value: string): number {
  return Math.max(1, Math.round(Number(value) || 1));
}

export function ConfigEditor({
  workbench,
  functions,
  approvedModels,
  attempts,
  defaultConversationFields,
  defaultConversationWeights,
  defaultConversationLibraryFields,
  conversationInstrumentVersion,
}: Props) {
  const router = useRouter();
  const question = workbench.question;
  const configuration = question.configuration;
  const [title, setTitle] = useState(question.title);
  const [functionId, setFunctionId] = useState(question.functionId);
  const [type, setType] = useState<QuestionType>(question.type);
  const [statement, setStatement] = useState(question.statement);
  const [materialItems, setMaterialItems] = useState<MaterialItem[]>(
    configuration?.materials ?? question.materials,
  );
  const [materialAssets, setMaterialAssets] = useState<QuestionAssetRecord[]>(question.materialAssets);
  const [materialAssetUrls, setMaterialAssetUrls] = useState<Record<number, string>>(
    question.materialAssetUrls ?? {},
  );
  const [desiredAnswer, setDesiredAnswer] = useState(question.desiredAnswer);
  const [timeMinutes, setTimeMinutes] = useState(String(question.timeLimitSeconds / 60));
  const [nRuns, setNRuns] = useState(String(question.nRuns));
  const [weights, setWeights] = useState<DimensionWeights>({ ...question.dimensionWeights });
  // While Skills are hidden (the pilot default) the stored whitelist is inert and
  // left untouched: the Config View offers no Skill control, and an unrelated save
  // must not rewrite or refuse a stored whitelist (#120).
  const [capabilities, setCapabilities] = useState<QuestionCapabilities>({ ...question.capabilities });
  const [maxAttempts, setMaxAttempts] = useState(String(question.maxAttempts));
  // Explicit Unlimited attempts policy value (#128): the typed maximum is inert
  // while it is on, so the two settings cannot contradict.
  const [unlimitedAttempts, setUnlimitedAttempts] = useState(question.unlimitedAttempts === true);
  const [attemptAggregation, setAttemptAggregation] = useState<AttemptAggregation>(question.attemptAggregation);
  // Two independent guardrail policies (ADR-0042): stored in the document but
  // excluded from the configuration hash, so tuning them never invalidates the
  // execution certificate. They share one catalog classification Model.
  const [promptInjectionEnabled, setPromptInjectionEnabled] = useState(
    configuration?.guardrails.promptInjection.enabled ?? false,
  );
  const [promptInjectionThreshold, setPromptInjectionThreshold] = useState(
    String(configuration?.guardrails.promptInjection.threshold ?? DEFAULT_GUARDRAIL_POLICY.promptInjection.threshold),
  );
  const [taskRelevanceEnabled, setTaskRelevanceEnabled] = useState(
    configuration?.guardrails.taskRelevance.enabled ?? false,
  );
  const [taskRelevanceAction, setTaskRelevanceAction] = useState<ScreeningAction>(
    configuration?.guardrails.taskRelevance.action ?? DEFAULT_GUARDRAIL_POLICY.taskRelevance.action,
  );
  const [taskRelevanceThreshold, setTaskRelevanceThreshold] = useState(
    String(configuration?.guardrails.taskRelevance.threshold ?? DEFAULT_GUARDRAIL_POLICY.taskRelevance.threshold),
  );
  const [guardrailModelId, setGuardrailModelId] = useState(configuration?.guardrails.modelId ?? "");
  // The Authored on-task statement (#125): the textarea is seeded with the
  // authored value when present and with the derived Task Scope when blank, so the
  // Admin starts from the current behaviour. Blank (or equal to the derived value)
  // saves as `null` and keeps resolving to the derived statement.
  const [taskRelevanceScope, setTaskRelevanceScope] = useState(
    configuration?.guardrails.taskRelevance.taskScope?.trim() || question.taskScope,
  );
  const [fields, setFields] = useState<EditableField[]>(
    question.fields.map((field) => ({
      key: field.key,
      label: field.label,
      description: field.description,
      kind: field.kind,
      target: field.target,
      weight: field.weight,
      dimension: field.dimension,
      // A stored machine tag (#166 legacy) reads and saves as plain words: the
      // editable field is a display surface and must never show a raw tag.
      sourceRef: normaliseSourceRef(field.sourceRef) ?? "",
    })),
  );
  const [options, setOptions] = useState<EditableOption[]>(
    question.options.length > 0
      ? question.options.map((option) => ({ label: option.label, text: option.text, isCorrect: option.isCorrect }))
      : emptyOptions(),
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const initialTab: WorkbenchTab =
    question.type === "multiple_choice" ? "assessment" : "question";
  const [activeTab, setActiveTab] = useState<WorkbenchTab>(initialTab);
  const [modelId, setModelId] = useState(configuration?.harness.model.id ?? approvedModels[0] ?? "");
  const [temperature, setTemperature] = useState(String(configuration?.harness.model.temperature ?? 0));
  // These two stored sampling values are engine behaviour this tab no longer
  // authors (#158): both are read from the stored configuration and written back
  // unchanged on Save, so a Question that already stores them round-trips. (topP
  // is only part of the stored Conversation model shape, so it is written back
  // for Conversation Questions only.)
  const topP =
    configuration?.harness.model.topP === undefined ? "" : String(configuration.harness.model.topP);
  const reasoningEffort = configuration?.harness.model.reasoningEffort ?? "";
  const [systemPrompt, setSystemPrompt] = useState(configuration?.harness.systemPrompt ?? "");
  const systemPromptRef = useRef<HTMLTextAreaElement>(null);
  // The last known caret/selection. Chip buttons keep the textarea focused (their
  // mouse-down is prevented), but the value is captured anyway so a re-render or a
  // programmatic blur cannot lose the insertion point (#109).
  const systemPromptSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const [agentName, setAgentName] = useState(configuration?.agent.name ?? "Agent Under Test");
  const [agentDescription, setAgentDescription] = useState(configuration?.agent.description ?? "");
  const [limits, setLimits] = useState<HarnessLimits>(() =>
    // Stored limits over defaults: every stored key survives the save round trip,
    // including one the form does not render yet (the Goal token usage, #142).
    limitsFormState(configuration?.harness.limits),
  );
  // A goal-less Question shows its resolved goal in the field, so an explicit
  // edit that happens to equal the cap cannot be told apart from the untouched
  // default by value alone. Tracking the touch means the explicit edit is still
  // saved: it versions and drops Ready like any other instrument edit (#144).
  const [goalTouched, setGoalTouched] = useState(false);
  // **Reset to defaults** in the Limits section (#144): the numbers the section
  // authors go back to HARNESS_LIMIT_DEFAULTS and any explicit Goal token usage is
  // dropped, so the goal resolves to the Session token limit again. Nothing is
  // stored until Save, so the action needs no confirmation.
  const resetLimits = () => {
    setLimits((current) => limitsResetFormState(current));
    setGoalTouched(false);
    setMessage(null);
  };
  // Archive / delete is a destructive flow, so it opens in the shared modal
  // Dialog (#138) instead of expanding as a slab in the save bar. The trigger is
  // kept so focus can return to it when the dialog closes.
  const [dangerOpen, setDangerOpen] = useState(false);
  const dangerTriggerRef = useRef<HTMLButtonElement>(null);
  const closeDanger = () => {
    setDangerOpen(false);
    requestAnimationFrame(() => dangerTriggerRef.current?.focus());
  };
  const [testCases, setTestCases] = useState<EditableTestCase[]>(
    (configuration?.testCases ?? []).map((testCase) => ({ ...testCase })),
  );
  const [referenceTurns, setReferenceTurns] = useState<EditableTurn[]>(
    (configuration?.referenceConversation?.turns ?? []).map((turn) => ({ ...turn })),
  );

  // The Agent tab's template-variable chips, live preview and pre-save warning all
  // come from the same contract the backend validates with (#40–#42).
  const materialIdentifiers = availableMaterialIdentifiers(materialItems);
  const templateChips = conversationTemplateVariables(materialIdentifiers);
  const systemPromptContract = conversationTemplateContract(systemPrompt, materialIdentifiers);
  const systemPromptError = conversationTemplateError(systemPromptContract);
  const previewTemplateValues = conversationTemplateValues(statement, materialItems, materialAssets);
  const renderedSystemPrompt = renderConversationSystemPrompt(systemPrompt, previewTemplateValues);
  // The one chip whose hover/focus preview is open (#159), the side it opens on
  // so a chip near the right edge never pushes the page sideways, and the id its
  // chip points at while the preview is up. Escape closes it from anywhere.
  const [previewChip, setPreviewChip] = useState<string | null>(null);
  const [previewAlign, setPreviewAlign] = useState<"left" | "right">("left");
  const chipPreviewId = useId();
  const chipWrappers = useRef<Record<string, HTMLSpanElement | null>>({});
  const openChipPreview = (name: string) => {
    const wrapper = chipWrappers.current[name];
    if (wrapper !== null && wrapper !== undefined) {
      setPreviewAlign(wrapper.getBoundingClientRect().left > window.innerWidth / 2 ? "right" : "left");
    }
    setPreviewChip(name);
  };
  useEffect(() => {
    if (previewChip === null) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const wrapper = chipWrappers.current[previewChip];
      // A keyboard reader may have moved focus into the scrollable preview;
      // return it to the chip that opened it before unmounting the panel.
      if (wrapper?.contains(document.activeElement)) {
        wrapper.querySelector("button")?.focus();
      }
      setPreviewChip(null);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [previewChip]);
  const rememberSystemPromptSelection = () => {
    const textarea = systemPromptRef.current;
    if (!textarea) return;
    systemPromptSelectionRef.current = {
      start: textarea.selectionStart,
      end: textarea.selectionEnd,
    };
  };
  const insertTemplateVariableAtCaret = (name: string) => {
    // Append only when the field has never held a caret; once the author has
    // focused the prompt, a chip click inserts at their last cursor position.
    const inserted = insertTemplateVariable(systemPrompt, name, systemPromptSelectionRef.current);
    setSystemPrompt(inserted.text);
    requestAnimationFrame(() => {
      const textarea = systemPromptRef.current;
      if (!textarea) return;
      textarea.focus();
      textarea.setSelectionRange(inserted.caret, inserted.caret);
      // Record the caret *after* focus and the range are set: focus() fires the
      // textarea's onFocus handler, which reads the stale selection and would
      // otherwise clobber the advancing caret on repeated chip clicks.
      systemPromptSelectionRef.current = { start: inserted.caret, end: inserted.caret };
    });
  };

  const applicable = applicableDimensions(type);
  const weightSum = useMemo(() => weightTotal(weights, applicable), [applicable, weights]);
  // The default library is the documented instrument for this Question Type:
  // the constant Conversation catalogue (#165) or the built-in Open-Ended prompt
  // elements. Multiple Choice has no rubric.
  const instrumentLibraryFields = useMemo<EditableField[]>(() => {
    if (type === "conversation") {
      // The library is the constant documented catalogue (#165); its provenance
      // is recommended for storage in plain words (#166).
      return defaultConversationLibraryFields.map((field) => ({ ...field, sourceRef: sourceRefText(field.sourceRef) }));
    }
    if (type === "open_ended") {
      return defaultPromptFields().map((field) => ({
        ...field,
        sourceRef: "",
      }));
    }
    return [];
  }, [type, defaultConversationLibraryFields]);
  const instrumentLibraryLabel =
    type === "conversation" ? conversationInstrumentVersion : "Built-in default prompt elements";
  const addLibraryFields = (incoming: EditableField[]) => {
    setFields((current) => mergeLibraryFields(current, incoming).fields);
  };
  const typeChanged = type !== question.type;
  const correctCount = options.filter((option) => option.isCorrect).length;
  const tabs: { id: WorkbenchTab; label: string }[] = [
    { id: "question", label: "Question" },
    // Scoring serves every Question Type (ADR-0036, #59); it holds the dimension
    // weights and, for Open-Ended and Conversation, the rubric fields.
    { id: "assessment", label: "Scoring" },
    ...(type === "multiple_choice" ? [] : [{ id: "agent" as const, label: "Agent" }]),
    ...(type === "multiple_choice" ? [] : [{ id: "validation" as const, label: "Validation" }]),
  ];
  const currentTab: WorkbenchTab = tabs.some((tab) => tab.id === activeTab) ? activeTab : tabs[0].id;

  const changeType = (next: QuestionType) => {
    if (next === type) return;
    const labels: Record<QuestionType, string> = {
      open_ended: "Open-Ended Prompt",
      multiple_choice: "Multiple Choice Selection",
      conversation: "Conversation",
    };
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        `Change this Question to ${labels[next]}? Incompatible configuration (rubric fields, Test Cases or the Reference Conversation) is cleared when you save, and the stored certificate requires revalidation.`,
      )
    ) {
      return;
    }
    setType(next);
    setWeights(defaultWeights(next));
    if (next === "open_ended" && fields.length === 0) {
      setFields(
        defaultPromptFields().map((field) => ({
          ...field,
          sourceRef: "",
        })),
      );
    }
    if (next === "multiple_choice" && options.length < 2) {
      setOptions(emptyOptions());
    }
    if (next === "conversation") {
      // A new Conversation instrument starts from the constant documented
      // template (#165): the 13 template fields, editable in the Scoring tab.
      setFields(defaultConversationFields.map((field) => ({ ...field, sourceRef: sourceRefText(field.sourceRef) })));
      setWeights({ ...defaultConversationWeights });
    }
    if (next === "conversation" && !capabilities.branching) {
      setCapabilities((current) => ({ ...current, branching: true }));
    }
  };

  const updateField = (index: number, patch: Partial<EditableField>) => {
    setFields((current) =>
      current.map((field, fieldIndex) => {
        if (fieldIndex !== index) return field;
        const next = { ...field, ...patch };
        // A Yes/No field has no meaningful target; switching it keeps the stored
        // shape at 1 while count fields retain their numeric target (#121).
        return { ...next, target: normaliseFieldTarget(next.kind, next.target) };
      }),
    );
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
        sourceRef: "",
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

  /**
   * The save document. `savedLimits` is the Limits form state run through
   * `limitsSavePayload` (#144): a Question with no recorded goal stays goal-less
   * on an unrelated save, so the instrument hash and version do not move.
   */
  const buildConfiguration = (savedLimits: HarnessLimits): unknown => {
    if (type === "multiple_choice") return null;
    // The one derived contract the save path and the runtime share (#40).
    const templateVariables = deriveTemplateVariables(systemPrompt);
    const model: {
      id: string;
      temperature: number;
      topP?: number;
      reasoningEffort?: string;
    } = {
      id: modelId,
      temperature: Number(temperature) || 0,
    };
    // Stored sampling values the Agent tab no longer authors (#158): written back
    // exactly as stored, so they round-trip unchanged instead of being dropped.
    if (type === "conversation" && topP.trim() !== "") model.topP = Number(topP);
    if (reasoningEffort.trim() !== "") model.reasoningEffort = reasoningEffort.trim();
    return {
      harness: {
        version: configuration?.harness.version ?? 1,
        systemPrompt: type === "conversation" ? systemPrompt : null,
        templateVariables: type === "conversation" ? templateVariables : [],
        model,
        // Legacy Harness Profile field: `capabilities.skills` is the whitelist
        // (ADR-0035), so the harness copy is left as stored and never authored here.
        skills: configuration?.harness.skills ?? [],
        limits: savedLimits,
      },
      agent: { name: agentName, description: agentDescription },
      // The execution budget is retired with Execution Time (ADR-0041); Token
      // Efficiency is scored against the Session token limit authored on the
      // Agent tab, so no budget is authored here (ADR-0043).
      guardrails:
        type === "conversation"
          ? {
              modelId: guardrailModelId === "" ? null : guardrailModelId,
              promptInjection: {
                enabled: promptInjectionEnabled,
                threshold: Math.min(
                  1,
                  Math.max(0.05, Number(promptInjectionThreshold) || DEFAULT_GUARDRAIL_POLICY.promptInjection.threshold),
                ),
              },
              taskRelevance: {
                enabled: taskRelevanceEnabled,
                action: taskRelevanceAction,
                threshold: Math.min(
                  1,
                  Math.max(0.05, Number(taskRelevanceThreshold) || DEFAULT_GUARDRAIL_POLICY.taskRelevance.threshold),
                ),
                // Blank, or the pre-filled derived statement, resolves to the
                // derived Task Scope so a later statement/Material edit still
                // updates it; only an edited value is stored as authoritative.
                taskScope:
                  taskRelevanceScope.trim() === "" || taskRelevanceScope.trim() === question.taskScope.trim()
                    ? null
                    : taskRelevanceScope.trim(),
              },
            }
          : {
              ...DEFAULT_GUARDRAIL_POLICY,
              promptInjection: { ...DEFAULT_GUARDRAIL_POLICY.promptInjection },
              taskRelevance: { ...DEFAULT_GUARDRAIL_POLICY.taskRelevance },
            },
      // The per-Question relevance policy is hidden at the pilot and forced off
      // by the server (#120); the workbench never authors it.
      egress: { ...DEFAULT_EGRESS_POLICY },
      materials: type === "conversation" ? materialItems : [],
      testCases:
        type === "open_ended"
          ? testCases.map((testCase, index) => ({
              id: testCase.id.trim() || `test-case-${index + 1}`,
              label: testCase.label,
              input: testCase.input,
              referenceAnswer: testCase.referenceAnswer,
              isLiveCase: testCase.isLiveCase,
            }))
          : [],
      referenceConversation:
        type === "conversation" && referenceTurns.some((turn) => turn.input.trim() !== "")
          ? {
              turns: referenceTurns
                .filter((turn) => turn.input.trim() !== "")
                .map((turn) => ({ input: turn.input, ...(turn.label ? { label: turn.label } : {}) })),
            }
          : null,
    };
  };

  const buildQuestion = () => ({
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
      type === "open_ended" || type === "conversation"
        ? fields.map((field) => ({
            key: field.key,
            label: field.label,
            description: field.description,
            kind: field.kind,
            target: normaliseFieldTarget(field.kind, Number(field.target) || 0),
            weight: Number(field.weight) || 1,
            dimension: field.dimension,
            // The retired Applies-to declaration (#164) is never authored: every
            // configured field is required, and only the provenance remains.
            sourceRef: type === "conversation" && field.sourceRef.trim() !== "" ? field.sourceRef.trim() : null,
          }))
        : [],
    options:
      type === "multiple_choice"
        ? options.map((option) => ({ label: option.label, text: option.text, isCorrect: option.isCorrect }))
        : undefined,
    capabilities,
    maxAttempts: clampMaxAttempts(Number(maxAttempts)),
    unlimitedAttempts,
    attemptAggregation,
    archived: question.archived,
  });

  /** One single save seam: shell + configuration, one atomic request. */
  const persist = async (): Promise<boolean> => {
    // The client half of the goal/limit rule (#144): the same shared predicate the
    // API and Ready gate use, so an unreachable target is refused beside the
    // action bar before anything is sent. The server error surfaces here too.
    const savedLimits = limitsSavePayload(limits, configuration?.harness.limits, goalTouched);
    const limitsViolation = tokenGoalViolationOf(savedLimits);
    if (limitsViolation !== null) {
      setMessage({ kind: "error", text: limitsViolation.message });
      return false;
    }
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/questions/${encodeURIComponent(question.key)}/configuration`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: buildQuestion(),
          configuration: buildConfiguration(savedLimits),
        }),
      });
      const data = (await response.json()) as { ok: boolean; error?: string; question?: { configurationVersion?: number } };
      if (!response.ok || !data.ok) {
        setMessage({ kind: "error", text: data.error ?? "Could not save." });
        return false;
      }
      setMessage({
        kind: "ok",
        text: typeChanged
          ? "A configuration version was appended; no validation was queued. The type change cleared incompatible configuration."
          : "A configuration version was appended; no validation was queued.",
      });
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

  const saveButton = (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn btn-secondary" onClick={() => void save()} disabled={saving}>
        {saving ? "Saving…" : "Save"}
      </button>
      <button type="button" className="btn btn-primary" onClick={() => void saveAndValidate()} disabled={saving}>
        {saving ? "Saving…" : "Save & validate"}
      </button>
    </div>
  );

  const updateTestCase = (index: number, patch: Partial<EditableTestCase>) => {
    setTestCases((current) => current.map((testCase, i) => (i === index ? { ...testCase, ...patch } : testCase)));
  };
  const addTestCase = () => {
    const index = testCases.length + 1;
    setTestCases((current) => [
      ...current,
      { id: `test-case-${index}`, label: `Test Case ${index}`, input: "", referenceAnswer: "", isLiveCase: current.length === 0 },
    ]);
  };
  const removeTestCase = (index: number) => {
    setTestCases((current) => {
      const next = current.filter((_, i) => i !== index);
      if (next.length > 0 && !next.some((testCase) => testCase.isLiveCase)) next[0] = { ...next[0], isLiveCase: true };
      return next;
    });
  };
  const updateTurn = (index: number, patch: Partial<EditableTurn>) => {
    setReferenceTurns((current) => current.map((turn, i) => (i === index ? { ...turn, ...patch } : turn)));
  };
  const addTurn = () => {
    setReferenceTurns((current) => [...current, { input: "" }]);
  };
  const moveTurn = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    setReferenceTurns((current) => {
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };
  const removeTurn = (index: number) => {
    setReferenceTurns((current) => current.filter((_, i) => i !== index));
  };

  return (
    <div className="min-w-0 space-y-6">
      <div
        className="mode-strip"
        role="tablist"
        aria-label="Configuration sections"
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          const index = tabs.findIndex((tab) => tab.id === currentTab);
          const next =
            event.key === "ArrowRight" ? (index + 1) % tabs.length : (index - 1 + tabs.length) % tabs.length;
          setActiveTab(tabs[next].id);
          requestAnimationFrame(() => document.getElementById(`mode-tab-${tabs[next].id}`)?.focus());
        }}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            id={`mode-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={currentTab === tab.id}
            tabIndex={currentTab === tab.id ? 0 : -1}
            className="mode-tab"
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule bg-plate px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {saveButton}
          <button
            ref={dangerTriggerRef}
            type="button"
            className="btn btn-quiet text-[13px]"
            onClick={() => setDangerOpen(true)}
          >
            Archive / delete
          </button>
        </div>
      </div>

      {dangerOpen ? (
        <Dialog labelledBy="lifecycle-title" onClose={closeDanger}>
          <DangerZone
            questionKey={question.key}
            archived={question.archived}
            attempts={attempts}
            onClose={closeDanger}
          />
        </Dialog>
      ) : null}

      {message ? (
        <div
          // The save-bar cluster: a refusal (including the goal/limit rule, #144)
          // is announced as an alert beside the save actions; a success is status.
          role={message.kind === "ok" ? "status" : "alert"}
          className={`border px-3.5 py-3 text-[12px] leading-relaxed ${message.kind === "ok" ? "border-ready bg-ready-tint text-ink" : "border-signal bg-signal-tint text-ink"}`}
        >
          <span className="note-title">{message.kind === "ok" ? "Saved" : "Not saved"}</span>
          {message.text}
        </div>
      ) : null}

      <div
        role="tabpanel"
        id={`mode-panel-${currentTab}`}
        aria-labelledby={`mode-tab-${currentTab}`}
        className="space-y-6"
      >

      {currentTab === "question" ? (
      <section className="plate scroll-mt-20" id="design">
        <div className="plate-head">
          <SectionHeading title="Question design" />
        </div>

        {typeChanged ? (
          <div className="note note-warn mx-4 mt-4 sm:mx-5">
            <span className="note-title">Changing question type</span>
            Multiple choice is scored by an answer key, open-ended by rubric fields and a pipeline, and Conversation by a
            Reference Conversation replay. Saving this change resets the other scoring configuration and invalidates the stored
            validation until it is re-run.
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
              <option value="conversation">Conversation</option>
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
          {type !== "conversation" ? (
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
            </div>
          ) : null}
          <div className="sm:col-span-2">
            <label className="label" htmlFor="statement">
              Problem statement (shown to examinee)
            </label>
            <textarea
              id="statement"
              className="textarea min-h-[200px] text-[12.5px]"
              value={statement}
              onChange={(event) => setStatement(event.target.value)}
            />
          </div>
          {type === "conversation" ? (
            <MaterialsEditor
              questionKey={question.key}
              items={materialItems}
              assets={materialAssets}
              assetUrls={materialAssetUrls}
              fileCapabilitiesEnabled={question.fileCapabilitiesEnabled}
              systemPrompt={systemPrompt}
              questionContext={statement}
              onChange={setMaterialItems}
              onAssetUploaded={(asset, downloadUrl) => {
                setMaterialAssets((current) => [...current, asset]);
                if (downloadUrl) {
                  setMaterialAssetUrls((current) => ({ ...current, [asset.id]: downloadUrl }));
                }
              }}
              onError={(text) => setMessage({ kind: "error", text })}
            />
          ) : null}
          <div className="sm:col-span-2">
            <label className="label" htmlFor="desired">
              Expected output
            </label>
            <textarea
              id="desired"
              className="textarea min-h-[120px] text-[12.5px]"
              value={desiredAnswer}
              onChange={(event) => setDesiredAnswer(event.target.value)}
            />
          </div>
        </div>
      </section>
      ) : null}

      {currentTab === "assessment" ? (
        <ScoringTab
          type={type}
          applicable={applicable}
          weights={weights}
          weightSum={weightSum}
          setWeights={setWeights}
          onResetWeights={() => setWeights(defaultWeights(type))}
          fields={fields}
          libraryFields={instrumentLibraryFields}
          librarySourceLabel={instrumentLibraryLabel}
          onAddLibraryFields={addLibraryFields}
          updateField={updateField}
          removeField={removeField}
          addField={addField}
          options={options}
          correctCount={correctCount}
          updateOption={updateOption}
          removeOption={removeOption}
          addOption={addOption}
        />
      ) : null}

      {currentTab === "question" && type === "conversation" ? (
        <section className="plate scroll-mt-20" id="capabilities">
          <div className="plate-head">
            <SectionHeading title="Capabilities" />
          </div>
          <div className="plate-body space-y-3">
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
                  Lets an examinee edit an earlier Turn or regenerate a reply; the active path moves to the new branch
                  and displaced Turns stay in evidence.
                </span>
              </span>
            </label>
            {(
              [
                ["filesIn", "Files in", "Lets the examinee attach documents to a Turn; text is extracted and sent to the Agent. Requires the file-capabilities deployment flag."],
                ["imagesIn", "Images in", "Lets the examinee attach images to a Turn; they are sent natively to a vision-capable Model."],
                ["filesOut", "Files out", "Lets the Agent Under Test produce downloadable DOCX/XLSX/CSV/Markdown documents."],
              ] as const
            ).map(([key, label, description]) => (
              <label key={key} className="flex items-start gap-3 border border-rule bg-paper p-3">
                <input
                  type="checkbox"
                  className="checkbox mt-0.5"
                  checked={capabilities[key]}
                  onChange={(event) =>
                    setCapabilities((current) => ({ ...current, [key]: event.target.checked }))
                  }
                />
                <span>
                  <span className="block text-[12.5px] font-medium text-graphite">{label}</span>
                  <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">{description}</span>
                </span>
              </label>
            ))}
          </div>
        </section>
      ) : null}

      {currentTab === "question" && type === "conversation" ? (
        <section className="plate scroll-mt-20" id="guardrails">
          <div className="plate-head">
            <SectionHeading title="Guardrails" />
          </div>
          <div className="plate-body space-y-4">
            {/* Two quiet cards (#125): each is a checkbox row and only its own
                controls — no prose descriptions and no status stamps. */}
            <div className="border border-rule bg-paper p-3">
              <label className="flex items-center gap-3">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={promptInjectionEnabled}
                  onChange={(event) => setPromptInjectionEnabled(event.target.checked)}
                />
                <span className="text-[12.5px] font-medium text-graphite">Prompt injection</span>
              </label>
              <div className="mt-3">
                <label className="label" htmlFor="prompt-injection-threshold">
                  Confidence threshold
                </label>
                <input
                  id="prompt-injection-threshold"
                  className="input"
                  type="number"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={promptInjectionThreshold}
                  disabled={!promptInjectionEnabled}
                  onChange={(event) => setPromptInjectionThreshold(event.target.value)}
                />
              </div>
            </div>
            <div className="border border-rule bg-paper p-3">
              <label className="flex items-center gap-3">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={taskRelevanceEnabled}
                  onChange={(event) => setTaskRelevanceEnabled(event.target.checked)}
                />
                <span className="text-[12.5px] font-medium text-graphite">Task relevance</span>
              </label>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="task-relevance-action">
                    Action on a hit
                  </label>
                  <select
                    id="task-relevance-action"
                    className="select"
                    value={taskRelevanceAction}
                    disabled={!taskRelevanceEnabled}
                    onChange={(event) => setTaskRelevanceAction(event.target.value as ScreeningAction)}
                  >
                    {SCREENING_ACTIONS.map((value) => (
                      <option key={value} value={value}>
                        {value === "block" ? "Block the Turn" : "Record a warning"}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="task-relevance-threshold">
                    Confidence threshold
                  </label>
                  <input
                    id="task-relevance-threshold"
                    className="input"
                    type="number"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={taskRelevanceThreshold}
                    disabled={!taskRelevanceEnabled}
                    onChange={(event) => setTaskRelevanceThreshold(event.target.value)}
                  />
                </div>
              </div>
              <div className="mt-3">
                <label className="label" htmlFor="task-relevance-scope">
                  What counts as on-task for this Question
                </label>
                <textarea
                  id="task-relevance-scope"
                  className="textarea mt-2 min-h-[120px] text-[12.5px]"
                  value={taskRelevanceScope}
                  disabled={!taskRelevanceEnabled}
                  onChange={(event) => setTaskRelevanceScope(event.target.value)}
                />
                <div className="mt-2">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={!taskRelevanceEnabled || taskRelevanceScope.trim() === question.taskScope.trim()}
                    onClick={() => setTaskRelevanceScope(question.taskScope)}
                  >
                    Reset to the derived default
                  </button>
                </div>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="guardrail-model">
                Classification model
              </label>
              <select
                id="guardrail-model"
                className="select"
                value={guardrailModelId}
                onChange={(event) => setGuardrailModelId(event.target.value)}
              >
                <option value="">Follow the Harness Profile&apos;s Model</option>
                {question.classifierModels.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>
      ) : null}

      {currentTab === "question" ? (
      <section className="plate scroll-mt-20" id="attempt-policy">
        <div className="plate-head">
          <SectionHeading title="Attempt policy" />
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
            <label className="label" htmlFor="attempt-aggregation">
              Final Score resolves to
            </label>
            <select
              id="attempt-aggregation"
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
      ) : null}

      {currentTab === "agent" && type !== "multiple_choice" ? (
        <div className="space-y-6">
          <section className="plate scroll-mt-20" id="agent">
            <div className="plate-head">
              <SectionHeading title="Agent configuration" />
              <Stamp tone="neutral">{modelId}</Stamp>
            </div>
            <div className="plate-body grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="agent-model">
                  Model
                </label>
                <select
                  id="agent-model"
                  className="select"
                  value={modelId}
                  onChange={(event) => setModelId(event.target.value)}
                >
                  {approvedModels.map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="agent-temperature">
                  Temperature
                </label>
                <input
                  id="agent-temperature"
                  type="number"
                  min={0}
                  max={2}
                  step={0.1}
                  className="input"
                  value={temperature}
                  onChange={(event) => setTemperature(event.target.value)}
                />
              </div>
              <div>
                <label className="label" htmlFor="agent-name">
                  Agent display name
                </label>
                <input
                  id="agent-name"
                  className="input"
                  value={agentName}
                  onChange={(event) => setAgentName(event.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor="agent-description">
                  Agent description
                </label>
                <input
                  id="agent-description"
                  className="input"
                  value={agentDescription}
                  onChange={(event) => setAgentDescription(event.target.value)}
                />
              </div>

              {type === "conversation" ? (
                <div className="sm:col-span-2 border-t border-rule pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="label" htmlFor="agent-system-prompt">
                      System prompt
                    </label>
                    <span className="text-[13px] text-muted">{systemPromptContract.availableMaterials.length} material identifier
                      {systemPromptContract.availableMaterials.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[13px] text-faint">insert</span>
                    {templateChips.map((name) => {
                      const preview = templateVariablePreview(previewTemplateValues, name);
                      const open = previewChip === name;
                      const wrapperContainsFocus = (child: EventTarget | null): boolean => {
                        const wrapper = chipWrappers.current[name];
                        return wrapper !== null && wrapper !== undefined && child instanceof Node && wrapper.contains(child);
                      };
                      return (
                        <span
                          key={name}
                          ref={(element) => {
                            chipWrappers.current[name] = element;
                          }}
                          className="relative inline-flex"
                          // Hover/focus opens the preview; the pop-up is a child of
                          // this wrapper, so crossing into it keeps the preview open
                          // and a long value can be scrolled (#159).
                          onMouseEnter={() => openChipPreview(name)}
                          onMouseLeave={() => {
                            if (wrapperContainsFocus(document.activeElement)) return;
                            setPreviewChip(null);
                          }}
                        >
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm text-[13px]"
                            // Keep focus (and therefore the caret) in the textarea when
                            // the chip is clicked (#109).
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => insertTemplateVariableAtCaret(name)}
                            onFocus={() => openChipPreview(name)}
                            onBlur={(event) => {
                              if (wrapperContainsFocus(event.relatedTarget)) return;
                              setPreviewChip(null);
                            }}
                            aria-describedby={open ? chipPreviewId : undefined}
                          >
                            {templateVariableSnippet(name)}
                          </button>
                          {open ? (
                            <div
                              className={`absolute top-full z-30 w-[min(520px,calc(100vw-3rem))] pt-1.5 ${
                                previewAlign === "right" ? "right-0" : "left-0"
                              }`}
                            >
                              <div
                                id={chipPreviewId}
                                role="group"
                                aria-label={`Preview of ${templateVariableSnippet(name)}`}
                                onBlur={(event) => {
                                  if (wrapperContainsFocus(event.relatedTarget)) return;
                                  setPreviewChip(null);
                                }}
                                className="border border-rule bg-paper p-2 text-left"
                              >
                                <p className="text-[11px] font-medium text-graphite">
                                  {templateVariableSnippet(name)}
                                </p>
                                {preview.empty ? (
                                  <p
                                    tabIndex={0}
                                    aria-label={`Content inserted by ${templateVariableSnippet(name)}`}
                                    className="mt-1 text-[11.5px] leading-relaxed text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                                  >
                                    {preview.content}
                                  </p>
                                ) : (
                                  <div
                                    tabIndex={0}
                                    aria-label={`Content inserted by ${templateVariableSnippet(name)}`}
                                    className="scroll-thin mt-1 max-h-64 overflow-y-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                                  >
                                    <pre className="mono-block whitespace-pre-wrap break-words text-[11.5px]">
                                      {preview.content}
                                    </pre>
                                  </div>
                                )}
                              </div>
                            </div>
                          ) : null}
                        </span>
                      );
                    })}
                  </div>
                  {materialIdentifiers.length === 0 ? (
                    <p className="hint mt-1.5">
                      No Material Item is disclosed in the Agent&apos;s context, so no <code>{"{{material_N}}"}</code>{" "}
                      identifier is available. Toggle <span className="text-graphite">Sent to the Agent</span> on a Material
                      item to make its identifier usable.
                    </p>
                  ) : null}
                  <textarea
                    id="agent-system-prompt"
                    ref={systemPromptRef}
                    className="textarea mt-2 min-h-[160px] text-[12.5px]"
                    value={systemPrompt}
                    onChange={(event) => {
                      setSystemPrompt(event.target.value);
                      rememberSystemPromptSelection();
                    }}
                    onSelect={rememberSystemPromptSelection}
                    onFocus={rememberSystemPromptSelection}
                    onKeyUp={rememberSystemPromptSelection}
                    onClick={rememberSystemPromptSelection}
                  />
                  {systemPromptError ? (
                    <p className="mt-1.5 border border-rule bg-paper px-2 py-1.5 text-[11.5px] text-signal">
                      {systemPromptError}
                    </p>
                  ) : null}
                  <details className="mt-2 border border-rule bg-paper">
                    <summary className="disclosure cursor-pointer px-2 py-1.5 text-[12px] font-medium text-graphite">
                      Preview what the Agent receives
                    </summary>
                    <pre className="mono-block max-h-[240px] scroll-thin whitespace-pre-wrap border-t border-rule px-2 py-2 text-[11.5px]">
                      {renderedSystemPrompt.trim() === "" ? "(no system prompt yet)" : renderedSystemPrompt}
                    </pre>
                  </details>
                </div>
              ) : null}
            </div>
          </section>
          {/* One always-visible Limits section (#138): the two token numbers lead
              (#144) — the Session token limit cap then the Goal token usage
              target, each with one line that distinguishes cap from target — then
              the per-Turn/Submission character and file caps. The retired
              hide/edit disclosure hid the very numbers an Admin comes here to
              read, and the stale read-only "Tool steps (reserved)" row is gone —
              `maxSteps` stays stored and enforced by the Engine. */}
          <section className="plate scroll-mt-20" id="limits">
            <div className="plate-head">
              <SectionHeading title="Limits" />
              <button type="button" className="btn btn-ghost btn-sm" onClick={resetLimits}>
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
                  value={limits.maxSessionTokens}
                  onChange={(event) =>
                    setLimits((current) => ({
                      ...current,
                      maxSessionTokens: positiveWholeInput(event.target.value),
                    }))
                  }
                />
                <p id="limit-maxSessionTokens-hint" className="hint mt-1.5">
                  Caps the whole Session, hidden reasoning included
                </p>
              </div>
              <div>
                <label className="label" htmlFor="limit-goalSessionTokens">
                  Goal token usage
                </label>
                <input
                  id="limit-goalSessionTokens"
                  type="number"
                  min={1}
                  step={1}
                  className="input"
                  aria-describedby="limit-goalSessionTokens-hint"
                  // Shows the resolved goal, never blank (#144): a Question with no
                  // recorded goal shows its Session token limit and follows a cap
                  // edit, because that is what absence resolves to.
                  value={resolveTokenGoals(limits).goalSessionTokens}
                  onChange={(event) => {
                    setGoalTouched(true);
                    setLimits((current) => ({
                      ...current,
                      goalSessionTokens: positiveWholeInput(event.target.value),
                    }));
                  }}
                />
                <p id="limit-goalSessionTokens-hint" className="hint mt-1.5">
                  Token Efficiency is scored against this target; it never blocks the Session
                </p>
              </div>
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
                    value={limits[key]}
                    onChange={(event) =>
                      setLimits((current) => ({
                        ...current,
                        [key]: positiveWholeInput(event.target.value),
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : null}

      {currentTab === "validation" && type !== "multiple_choice" ? (
        <div className="space-y-6">
          {type === "open_ended" ? (
            <section className="plate scroll-mt-20" id="test-cases">
              <div className="plate-head">
                <SectionHeading title="Test cases and Reference Answers" />
                <div className="flex items-center gap-2">
                  <Stamp tone="neutral">{testCases.length} case{testCases.length === 1 ? "" : "s"}</Stamp>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={addTestCase}>
                    Add Test Case
                  </button>
                </div>
              </div>
              {testCases.length === 0 ? (
                <div className="empty">
                  <div className="empty-title">No Test Cases yet</div>
                  <div className="empty-body">
                    Add a Test Case with its input material and Reference Answer. Without one the Question cannot be
                    validated and stays Not Ready.
                  </div>
                </div>
              ) : (
                <div className="space-y-3 p-4 sm:p-5">
                  {testCases.map((testCase, index) => (
                    <details key={index} className="border border-rule bg-paper" open={index === 0}>
                      <summary className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2">
                        <span className="flex items-center gap-2">
                          <span className="text-[12px] font-medium text-graphite">
                            {testCase.label || `Test Case ${index + 1}`}
                          </span>
                          {testCase.isLiveCase ? <Stamp tone="measure">Live run case</Stamp> : null}
                        </span>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => removeTestCase(index)}
                        >
                          Remove
                        </button>
                      </summary>
                      <div className="grid gap-4 border-t border-rule p-3 sm:grid-cols-2">
                        <div>
                          <label className="label" htmlFor={`tc-label-${index}`}>
                            Label
                          </label>
                          <input
                            id={`tc-label-${index}`}
                            className="input"
                            value={testCase.label}
                            onChange={(event) => updateTestCase(index, { label: event.target.value })}
                          />
                        </div>
                        <div>
                          <label className="label" htmlFor={`tc-id-${index}`}>
                            Test Case id
                          </label>
                          <input
                            id={`tc-id-${index}`}
                            className="input text-[12px]"
                            value={testCase.id}
                            onChange={(event) => updateTestCase(index, { id: event.target.value })}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="label" htmlFor={`tc-input-${index}`}>
                            Input material
                          </label>
                          <textarea
                            id={`tc-input-${index}`}
                            className="textarea min-h-[140px] text-[12.5px]"
                            value={testCase.input}
                            onChange={(event) => updateTestCase(index, { input: event.target.value })}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="label" htmlFor={`tc-answer-${index}`}>
                            Reference Answer (the prompt Validation replays)
                          </label>
                          <textarea
                            id={`tc-answer-${index}`}
                            className="textarea min-h-[140px] text-[12.5px]"
                            value={testCase.referenceAnswer}
                            onChange={(event) => updateTestCase(index, { referenceAnswer: event.target.value })}
                          />
                        </div>
                        <label className="flex items-center gap-2 sm:col-span-2">
                          <input
                            type="radio"
                            name="live-test-case"
                            className="checkbox"
                            checked={testCase.isLiveCase}
                            onChange={() =>
                              setTestCases((current) =>
                                current.map((entry, i) => ({ ...entry, isLiveCase: i === index })),
                              )
                            }
                          />
                          <span className="text-[12.5px] text-graphite">
                            Use this as the live-run case the examinee and the agent see
                          </span>
                        </label>
                      </div>
                    </details>
                  ))}
                </div>
              )}
            </section>
          ) : null}

          {type === "conversation" ? (
            <section className="plate scroll-mt-20" id="reference-conversation">
              <div className="plate-head">
                <SectionHeading title="Reference Conversation" />
                <button type="button" className="btn btn-secondary btn-sm" onClick={addTurn}>
                  Add Turn
                </button>
              </div>
              <p className="px-4 pt-3 text-[12px] leading-relaxed text-muted sm:px-5">
                Validation replays these Turn inputs and judges the replay&apos;s own final Agent reply
                plus the files it generates — there is no separate Submission to author.
              </p>
              <div className="space-y-3 p-4 sm:p-5">
                {referenceTurns.map((turn, index) => (
                  <div key={index} className="grid gap-3 border border-rule bg-paper p-3 sm:grid-cols-[1fr_auto]">
                    <div>
                      <label className="label" htmlFor={`turn-input-${index}`}>
                        Turn {index + 1} examinee input
                      </label>
                      <textarea
                        id={`turn-input-${index}`}
                        className="textarea min-h-[90px] text-[12.5px]"
                        value={turn.input}
                        onChange={(event) => updateTurn(index, { input: event.target.value })}
                      />
                      <label className="label mt-2" htmlFor={`turn-label-${index}`}>
                        Label (optional)
                      </label>
                      <input
                        id={`turn-label-${index}`}
                        className="input"
                        value={turn.label ?? ""}
                        onChange={(event) => updateTurn(index, { label: event.target.value })}
                      />
                    </div>
                    <div className="flex flex-row gap-1.5 sm:flex-col sm:self-start">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        aria-label={`Move Turn ${index + 1} up`}
                        title={`Move Turn ${index + 1} up`}
                        disabled={index === 0}
                        onClick={() => moveTurn(index, -1)}
                      >
                        <ArrowUpIcon className="icon icon-sm" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        aria-label={`Move Turn ${index + 1} down`}
                        title={`Move Turn ${index + 1} down`}
                        disabled={index === referenceTurns.length - 1}
                        onClick={() => moveTurn(index, 1)}
                      >
                        <ArrowDownIcon className="icon icon-sm" aria-hidden="true" />
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => removeTurn(index)}>
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      </div>
    </div>
  );
}
