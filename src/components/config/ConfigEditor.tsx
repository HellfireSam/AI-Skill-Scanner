"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { defaultPromptFields, defaultWeights } from "@/lib/question-config";
import { applicableDimensions } from "@/lib/scoring";
import { triggerValidation } from "@/lib/validation-trigger";
import { DangerZone } from "@/components/config/DangerZone";
import type { ConfigurationWorkbench } from "@/lib/configuration-service";
import {
  ATTEMPT_AGGREGATIONS,
  ATTEMPT_AGGREGATION_LABELS,
  clampMaxAttempts,
  DEFAULT_EGRESS_POLICY,
  DEFAULT_SCREENING_POLICY,
  DIMENSION_LABELS,
  FIELD_KIND_LABELS,
  QUESTION_TYPE_LABELS,
  SCREENING_ACTIONS,
  type AttemptAggregation,
  type DimensionWeights,
  type FieldDimension,
  type FieldKind,
  type ConfigurationReferenceTurn,
  type ConfigurationTestCase,
  type HarnessLimits,
  type MaterialItem,
  type QuestionAssetRecord,
  type QuestionCapabilities,
  type QuestionType,
  type RubricElicitation,
  type ScreeningAction,
} from "@/lib/types";
import { HARNESS_LIMIT_DEFAULTS, RUBRIC_ELICITATION_LABELS } from "@/lib/types";
import {
  conversationTemplateContract,
  conversationTemplateError,
  conversationTemplateVariables,
  deriveTemplateVariables,
  renderConversationSystemPrompt,
} from "@/lib/conversation-template";
import { availableMaterialIdentifiers, conversationTemplateValues } from "@/lib/material-items";
import { SectionHeading, Stamp } from "@/components/ui";
import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";
import { MaterialsEditor } from "@/components/config/MaterialsEditor";

interface EditableField {
  key?: string;
  label: string;
  description: string;
  kind: FieldKind;
  target: number;
  weight: number;
  dimension: FieldDimension;
  /** Conversation instrument only (ADR-0036): required or conditional. */
  elicitation: RubricElicitation;
  /** The field's provenance; blank when the author has none to record. */
  sourceRef: string;
}

interface EditableOption {
  label: string;
  text: string;
  isCorrect: boolean;
}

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
  /** Recorded Attempt count, so the action bar's lifecycle overflow can warn. */
  attempts: number;
  /** The enabled default Conversation instrument (ADR-0036, #59), used on a type change. */
  defaultConversationFields: EditableField[];
  defaultConversationWeights: DimensionWeights;
}

/**
 * A group heading renders only when its group has content beneath it (spec #63).
 * The workbench previously left "Scoring / Rubric / Harness / Validation content"
 * label-plus-rule pairs orphaned under the other tabs.
 */
function GroupHeading({ show, children }: { show: boolean; children: React.ReactNode }) {
  if (!show) return null;
  return (
    <div className="group-head">
      <span className="group-label">{children}</span>
      <span className="group-rule" />
    </div>
  );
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

export function ConfigEditor({
  workbench,
  functions,
  approvedModels,
  attempts,
  defaultConversationFields,
  defaultConversationWeights,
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
  // `capabilities.skills` is the authoritative whitelist. A name that is no
  // longer registered (a package removed between saves) is dropped from the
  // editable state and called out, so the Question can be saved back to a valid
  // whitelist instead of being stuck refused forever.
  const registeredSkillNames = new Set(question.availableSkills.map((skill) => skill.name));
  const unknownSkills = question.capabilities.skills.filter((name) => !registeredSkillNames.has(name));
  const [capabilities, setCapabilities] = useState<QuestionCapabilities>({
    ...question.capabilities,
    skills: question.capabilities.skills.filter((name) => registeredSkillNames.has(name)),
  });
  const [maxAttempts, setMaxAttempts] = useState(String(question.maxAttempts));
  const [attemptAggregation, setAttemptAggregation] = useState<AttemptAggregation>(question.attemptAggregation);
  // Screening policy (ADR-0033): stored in the document but excluded from the
  // configuration hash, so tuning it never invalidates the execution certificate.
  const [screeningEnabled, setScreeningEnabled] = useState(configuration?.screening.enabled ?? false);
  const [screeningAction, setScreeningAction] = useState<ScreeningAction>(
    configuration?.screening.action ?? DEFAULT_SCREENING_POLICY.action,
  );
  const [screeningThreshold, setScreeningThreshold] = useState(
    String(configuration?.screening.threshold ?? DEFAULT_SCREENING_POLICY.threshold),
  );
  const [screeningModelId, setScreeningModelId] = useState(configuration?.screening.modelId ?? "");
  // Advisory egress relevance policy (ADR-0037, #54): also excluded from the
  // configuration hash; the scope starts from the derived statement of the task's
  // source material and the Admin can edit it.
  const [egressEnabled, setEgressEnabled] = useState(configuration?.egress.enabled ?? false);
  const [egressScope, setEgressScope] = useState(
    // `""` is a real value (a policy saved with a blank scope), so fall back to the
    // derived statement rather than showing an empty box the Admin never sees.
    configuration?.egress.scope && configuration.egress.scope.trim() !== ""
      ? configuration.egress.scope
      : question.egressDefaultScope,
  );
  const [egressThreshold, setEgressThreshold] = useState(
    String(configuration?.egress.threshold ?? DEFAULT_EGRESS_POLICY.threshold),
  );
  const [egressModelId, setEgressModelId] = useState(configuration?.egress.modelId ?? "");
  const [fields, setFields] = useState<EditableField[]>(
    question.fields.map((field) => ({
      key: field.key,
      label: field.label,
      description: field.description,
      kind: field.kind,
      target: field.target,
      weight: field.weight,
      dimension: field.dimension,
      elicitation: field.elicitation ?? "required",
      sourceRef: field.sourceRef ?? "",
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
  const [maxTokens, setMaxTokens] = useState(String(configuration?.harness.model.maxTokens ?? 1200));
  const [topP, setTopP] = useState(
    configuration?.harness.model.topP === undefined ? "" : String(configuration.harness.model.topP),
  );
  const [reasoningEffort, setReasoningEffort] = useState(configuration?.harness.model.reasoningEffort ?? "");
  const [systemPrompt, setSystemPrompt] = useState(configuration?.harness.systemPrompt ?? "");
  const systemPromptRef = useRef<HTMLTextAreaElement>(null);
  const [agentName, setAgentName] = useState(configuration?.agent.name ?? "Agent Under Test");
  const [agentDescription, setAgentDescription] = useState(configuration?.agent.description ?? "");
  const [tokenBudget, setTokenBudget] = useState(String(configuration?.budgets.tokenBudget ?? 10000));
  const [executionBudgetSeconds, setExecutionBudgetSeconds] = useState(
    String(Math.round((configuration?.budgets.executionBudgetMs ?? 15000) / 1000)),
  );
  const [limits, setLimits] = useState<HarnessLimits>({
    maxTurns: configuration?.harness.limits.maxTurns ?? HARNESS_LIMIT_DEFAULTS.maxTurns,
    maxTokensPerTurn: configuration?.harness.limits.maxTokensPerTurn ?? 1200,
    maxSessionTokens: configuration?.harness.limits.maxSessionTokens ?? HARNESS_LIMIT_DEFAULTS.maxSessionTokens,
    maxFileBytes: configuration?.harness.limits.maxFileBytes ?? HARNESS_LIMIT_DEFAULTS.maxFileBytes,
    maxSteps: configuration?.harness.limits.maxSteps ?? HARNESS_LIMIT_DEFAULTS.maxSteps,
    maxOutputChars: configuration?.harness.limits.maxOutputChars ?? HARNESS_LIMIT_DEFAULTS.maxOutputChars,
    maxTurnInputChars: configuration?.harness.limits.maxTurnInputChars ?? HARNESS_LIMIT_DEFAULTS.maxTurnInputChars,
    maxSubmissionChars: configuration?.harness.limits.maxSubmissionChars ?? HARNESS_LIMIT_DEFAULTS.maxSubmissionChars,
    maxFilesPerSubmission:
      configuration?.harness.limits.maxFilesPerSubmission ?? HARNESS_LIMIT_DEFAULTS.maxFilesPerSubmission,
    maxFilesPerTurn: configuration?.harness.limits.maxFilesPerTurn ?? HARNESS_LIMIT_DEFAULTS.maxFilesPerTurn,
  });
  const [showLimits, setShowLimits] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [testCases, setTestCases] = useState<EditableTestCase[]>(
    (configuration?.testCases ?? []).map((testCase) => ({ ...testCase })),
  );
  const [referenceTurns, setReferenceTurns] = useState<EditableTurn[]>(
    (configuration?.referenceConversation?.turns ?? []).map((turn) => ({ ...turn })),
  );
  const [referenceSubmission, setReferenceSubmission] = useState(
    configuration?.referenceConversation?.submission ?? "",
  );

  // The Agent tab's template-variable chips, live preview and pre-save warning all
  // come from the same contract the backend validates with (#40–#42).
  const materialIdentifiers = availableMaterialIdentifiers(materialItems);
  const templateChips = conversationTemplateVariables(materialIdentifiers);
  const systemPromptContract = conversationTemplateContract(systemPrompt, materialIdentifiers);
  const systemPromptError = conversationTemplateError(systemPromptContract);
  const previewTemplateValues = conversationTemplateValues(statement, materialItems, materialAssets);
  const renderedSystemPrompt = renderConversationSystemPrompt(systemPrompt, previewTemplateValues);
  const insertTemplateVariable = (name: string) => {
    const snippet = `{{${name}}}`;
    const textarea = systemPromptRef.current;
    // Append when the field has not been focused (there is no cursor to insert at).
    if (!textarea || document.activeElement !== textarea) {
      setSystemPrompt((current) => `${current}${snippet}`);
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    setSystemPrompt(`${systemPrompt.slice(0, start)}${snippet}${systemPrompt.slice(end)}`);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start + snippet.length, start + snippet.length);
    });
  };

  const applicable = applicableDimensions(type);
  const weightSum = useMemo(
    () => applicable.reduce((sum, dimension) => sum + (Number(weights[dimension]) || 0), 0),
    [applicable, weights],
  );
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
          elicitation: "required",
          sourceRef: "",
        })),
      );
    }
    if (next === "multiple_choice" && options.length < 2) {
      setOptions(emptyOptions());
    }
    if (next === "conversation") {
      // A new Conversation instrument starts from the catalogue's enabled default
      // (ADR-0036, #59): the 13 required fields, editable in the Scoring tab.
      setFields(defaultConversationFields.map((field) => ({ ...field })));
      setWeights({ ...defaultConversationWeights });
    }
    if (next === "conversation" && !capabilities.branching) {
      setCapabilities((current) => ({ ...current, branching: true }));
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
        elicitation: "required",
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

  const buildConfiguration = (): unknown => {
    if (type === "multiple_choice") return null;
    // The one derived contract the save path and the runtime share (#40).
    const templateVariables = deriveTemplateVariables(systemPrompt);
    const model: {
      id: string;
      temperature: number;
      maxTokens: number;
      topP?: number;
      reasoningEffort?: string;
    } = {
      id: modelId,
      temperature: Number(temperature) || 0,
      maxTokens: Math.max(1, Math.round(Number(maxTokens) || 1200)),
    };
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
        limits,
      },
      agent: { name: agentName, description: agentDescription },
      budgets: {
        tokenBudget: Math.max(1, Math.round(Number(tokenBudget) || 10000)),
        executionBudgetMs: Math.max(1000, Math.round(Number(executionBudgetSeconds) * 1000 || 15000)),
      },
      screening:
        type === "conversation"
          ? {
              enabled: screeningEnabled,
              action: screeningAction,
              threshold: Math.min(1, Math.max(0.05, Number(screeningThreshold) || DEFAULT_SCREENING_POLICY.threshold)),
              modelId: screeningModelId === "" ? null : screeningModelId,
            }
          : { ...DEFAULT_SCREENING_POLICY },
      egress:
        type === "conversation"
          ? {
              enabled: egressEnabled,
              scope: egressScope,
              threshold: Math.min(1, Math.max(0.05, Number(egressThreshold) || DEFAULT_EGRESS_POLICY.threshold)),
              modelId: egressModelId === "" ? null : egressModelId,
            }
          : { ...DEFAULT_EGRESS_POLICY },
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
              submission: referenceSubmission,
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
            target: Number(field.target) || 0,
            weight: Number(field.weight) || 1,
            dimension: field.dimension,
            // The instrument authoring columns are Conversation-only; an
            // Open-Ended field keeps them null so its fingerprint is unchanged.
            elicitation: type === "conversation" ? field.elicitation : null,
            sourceRef: type === "conversation" && field.sourceRef.trim() !== "" ? field.sourceRef.trim() : null,
          }))
        : [],
    options:
      type === "multiple_choice"
        ? options.map((option) => ({ label: option.label, text: option.text, isCorrect: option.isCorrect }))
        : undefined,
    capabilities,
    maxAttempts: clampMaxAttempts(Number(maxAttempts)),
    attemptAggregation,
    archived: question.archived,
  });

  /** One single save seam: shell + configuration, one atomic request. */
  const persist = async (): Promise<boolean> => {
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/questions/${encodeURIComponent(question.key)}/configuration`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: buildQuestion(), configuration: buildConfiguration() }),
      });
      const data = (await response.json()) as { ok: boolean; error?: string; question?: { configurationVersion?: number } };
      if (!response.ok || !data.ok) {
        setMessage({ kind: "error", text: data.error ?? "Could not save." });
        return false;
      }
      setMessage({
        kind: "ok",
        text: typeChanged
          ? "Saved. The question type changed, so incompatible configuration was cleared and the stored certificate is stale — validate to restore Ready."
          : "Saved. An instrument change appends a configuration version and drops Ready until it is validated; display-only edits keep the certificate.",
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
          ? "Saved and queued. The worker is replaying the current configuration; Ready returns when the certificate settles."
          : "Saved. A validation run was already queued for this Question.",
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
        <p className="max-w-[46ch] text-[11.5px] leading-snug text-muted">
          One save for the whole instrument. An instrument change appends a configuration version and requires
          revalidation; display edits keep the certificate.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {saveButton}
          <details className="relative">
            <summary className="disclosure cursor-pointer px-2 py-1 text-[13px] text-muted">
              Archive / delete
            </summary>
            <div className="mt-2 w-[320px] max-w-[80vw]">
              <DangerZone questionKey={question.key} archived={question.archived} attempts={attempts} />
            </div>
          </details>
        </div>
      </div>

      {message ? (
        <div className={`border px-3.5 py-3 text-[12px] leading-relaxed ${message.kind === "ok" ? "border-ready bg-ready-tint text-ink" : "border-signal bg-signal-tint text-ink"}`}>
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

      <GroupHeading show={currentTab === "question"}>Authoring</GroupHeading>
      {currentTab === "question" ? (
      <section className="plate scroll-mt-20" id="design">
        <div className="plate-head">
          <SectionHeading
            title="Question design"
            subtitle="Operator-owned content. Shown to the examinee and consumed by the engine."
          />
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
              <p className="hint">
                N independent agent runs. Execution time = mean; tokens = sum; rubric values = consensus (median /
                majority).
              </p>
            </div>
          ) : null}
          <div className="sm:col-span-2">
            <div className="flex items-center justify-between gap-3">
              <label className="label" htmlFor="statement">
                Problem statement (shown to examinee)
              </label>
              <span className="text-[13px] text-muted">markdown / plain text</span>
            </div>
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
              Desired answer — worked example
            </label>
            <p className="hint mb-1.5">Shown to the examinee as material; never used for scoring.</p>
            <textarea
              id="desired"
              className="textarea min-h-[120px] text-[12.5px]"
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
      ) : null}

      <GroupHeading show={currentTab === "assessment" && applicable.length > 0}>Scoring</GroupHeading>
      {currentTab === "assessment" && applicable.length > 0 ? (
      <section className="plate scroll-mt-20" id="weights">
        <div className="plate-head">
          <SectionHeading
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
                  <span className="text-[13px] text-faint">%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
      ) : null}

      <GroupHeading
        show={currentTab === "assessment" && (type === "open_ended" || type === "conversation" || type === "multiple_choice")}
      >
        Rubric
      </GroupHeading>
      {currentTab === "assessment" && (type === "open_ended" || type === "conversation") ? (
        <section className="plate scroll-mt-20" id="rubric">
          <div className="plate-head">
            <SectionHeading
              title="Rubric fields"
              subtitle={
                type === "conversation"
                  ? "The Conversation instrument (ADR-0036): a required field must be occasioned by every task; a conditional field is opt-in and skipped when not elicited."
                  : "Output fields must be supported by the pipeline; prompt elements are judged generically."
              }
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
              <p className="text-[12px] text-muted">
                {type === "conversation"
                  ? "No rubric fields yet. Without fields the Question keeps the not-assessed behaviour (Attempts stay Not assessed); adding one enables scoring."
                  : "No rubric fields yet. Add one to start scoring."}
              </p>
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
                {type === "conversation" ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-3">
                      <label className="label">Elicitation</label>
                      <select
                        className="select"
                        aria-label={`Rubric field ${index + 1} elicitation`}
                        value={field.elicitation}
                        onChange={(event) =>
                          updateField(index, { elicitation: event.target.value as RubricElicitation })
                        }
                      >
                        {Object.entries(RUBRIC_ELICITATION_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-9">
                      <label className="label">Source reference</label>
                      <input
                        className="input"
                        aria-label={`Rubric field ${index + 1} source reference`}
                        placeholder="e.g. 4d-indicators@2025#9, case-specific, self-designed"
                        value={field.sourceRef}
                        onChange={(event) => updateField(index, { sourceRef: event.target.value })}
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : currentTab === "assessment" && type === "multiple_choice" ? (
        <section className="plate scroll-mt-20" id="answer-options">
          <div className="plate-head">
            <SectionHeading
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
              <p className="text-[13px] font-medium text-signal">
                Mark at least one option as correct, otherwise the question cannot become Ready.
              </p>
            ) : null}
          </div>
        </section>
      ) : null}

      {currentTab === "question" && type === "conversation" ? (
        <section className="plate scroll-mt-20" id="capabilities">
          <div className="plate-head">
            <SectionHeading
              title="Capabilities"
              subtitle="Orthogonal interaction features. Each is enforced by the engine and the upload path; the catalog rejects a Capability the selected Model cannot support."
            />
            <Stamp tone="neutral">{capabilities.branching ? "branching on" : "branching off"}</Stamp>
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
            <div>
              <label className="label">Skills</label>
              <p className="hint mb-1.5">
                The read-only Skills registered in this deployment. A whitelisted Skill is offered to the Agent Under
                Test as Tools, and every invocation is recorded in the Turn evidence.
              </p>
              {unknownSkills.length > 0 ? (
                <div className="note note-warn mb-2" role="note">
                  <span className="note-title">Stored Skill names are no longer registered</span>
                  {unknownSkills.join(", ")} will be removed from the whitelist when you save this configuration.
                </div>
              ) : null}
              {!question.skillExecutionEnabled ? (
                <div className="note note-warn mb-2" role="note">
                  <span className="note-title">Skill execution is disabled for this deployment</span>
                  Set <code className="">SKILL_EXECUTION_ENABLED</code> to enable whitelisting and execution;
                  a Question with Skills configured cannot be saved or started while it is off.
                </div>
              ) : null}
              <div className="space-y-2">
                {question.availableSkills.length === 0 ? (
                  <p className="text-[12px] text-muted">No Skill packages are registered in this build.</p>
                ) : null}
                {question.availableSkills.map((skill) => {
                  const checked = capabilities.skills.includes(skill.name);
                  return (
                    <label
                      key={skill.name}
                      className="flex items-start gap-3 border border-rule bg-paper p-3"
                    >
                      <input
                        type="checkbox"
                        className="checkbox mt-0.5"
                        checked={checked}
                        disabled={!question.skillExecutionEnabled}
                        onChange={(event) =>
                          setCapabilities((current) => ({
                            ...current,
                            skills: event.target.checked
                              ? [...current.skills, skill.name]
                              : current.skills.filter((name) => name !== skill.name),
                          }))
                        }
                      />
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-baseline gap-2">
                          <span className="block text-[12px] font-medium text-graphite">{skill.name}</span>
                          <Stamp tone="neutral">v{skill.version}</Stamp>
                          <span className="text-[10.5px] text-faint">
                            {skill.tools.join(", ")}
                          </span>
                        </span>
                        <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">{skill.description}</span>
                        <span className="mt-1 block text-[13px] leading-relaxed text-faint">{skill.instructions}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {currentTab === "question" && type === "conversation" ? (
        <section className="plate scroll-mt-20" id="screening">
          <div className="plate-head">
            <SectionHeading
              title="Screening"
              subtitle="Blocking, fail-closed inspection of examinee-originated content before the model call. Excluded from the validation hash, so tuning it never invalidates the certificate."
            />
            <Stamp tone={screeningEnabled ? "pending" : "neutral"}>
              {screeningEnabled ? `${screeningAction} above ${Math.round((Number(screeningThreshold) || 0) * 100)}%` : "off"}
            </Stamp>
          </div>
          <div className="plate-body space-y-4">
            <label className="flex items-start gap-3 border border-rule bg-paper p-3">
              <input
                type="checkbox"
                className="checkbox mt-0.5"
                checked={screeningEnabled}
                onChange={(event) => setScreeningEnabled(event.target.checked)}
              />
              <span>
                <span className="block text-[12.5px] font-medium text-graphite">Screen Turn content and Materials</span>
                <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">
                  Deterministic high-confidence rules block immediately; an LLM classifier resolves the configured
                  catalog Model and actions a hit at or above the threshold. An unavailable classifier blocks closed,
                  the Turn consumes no attempt and the Session stays resumable.
                </span>
              </span>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="screening-action">
                  Action on a classifier hit
                </label>
                <select
                  id="screening-action"
                  className="select"
                  value={screeningAction}
                  disabled={!screeningEnabled}
                  onChange={(event) => setScreeningAction(event.target.value as ScreeningAction)}
                >
                  {SCREENING_ACTIONS.map((value) => (
                    <option key={value} value={value}>
                      {value === "block" ? "Block the Turn" : "Record a warning"}
                    </option>
                  ))}
                </select>
                <p className="hint">A deterministic rule match always blocks, whatever this setting says.</p>
              </div>
              <div>
                <label className="label" htmlFor="screening-threshold">
                  Classifier confidence threshold
                </label>
                <input
                  id="screening-threshold"
                  className="input"
                  type="number"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={screeningThreshold}
                  disabled={!screeningEnabled}
                  onChange={(event) => setScreeningThreshold(event.target.value)}
                />
                <p className="hint">A category below this confidence is recorded as an allow, not actioned.</p>
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor="screening-model">
                  Screening Model
                </label>
                <select
                  id="screening-model"
                  className="select"
                  value={screeningModelId}
                  disabled={!screeningEnabled}
                  onChange={(event) => setScreeningModelId(event.target.value)}
                >
                  <option value="">Follow the Harness Profile&apos;s Model</option>
                  {question.classifierModels.map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>
                <p className="hint">
                  The classifier is one short catalog-Model call per screened source, attributed to the screening
                  activity in the cost report. Material Items are screened when this configuration is saved.
                </p>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {currentTab === "question" && type === "conversation" ? (
        <section className="plate scroll-mt-20" id="egress-relevance">
          <div className="plate-head">
            <SectionHeading
              title="Network egress relevance"
              subtitle="Advisory judgement of whether web sources an Agent retrieves are on-task. Recorded and shown to the examinee; it can never block a source or a Turn. Excluded from the validation hash."
            />
            <Stamp tone={egressEnabled ? "pending" : "neutral"}>
              {egressEnabled
                ? `warn below ${Math.round((Number(egressThreshold) || 0) * 100)}%`
                : "off"}
            </Stamp>
          </div>
          <div className="plate-body space-y-4">
            <label className="flex items-start gap-3 border border-rule bg-paper p-3">
              <input
                type="checkbox"
                className="checkbox mt-0.5"
                checked={egressEnabled}
                onChange={(event) => setEgressEnabled(event.target.checked)}
              />
              <span>
                <span className="block text-[12.5px] font-medium text-graphite">Flag off-task web sources</span>
                <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">
                  One relevance call per search batch and per fetched page, against the source-material statement
                  below. A low score records a neutral warning for the examinee and in the evidence; an unavailable
                  classifier records an unavailable warning. Nothing is blocked or retried.
                </span>
              </span>
            </label>
            <div>
              <label className="label" htmlFor="egress-scope">
                Task source-material statement
              </label>
              <textarea
                id="egress-scope"
                className="textarea"
                rows={3}
                value={egressScope}
                disabled={!egressEnabled}
                onChange={(event) => setEgressScope(event.target.value)}
              />
              <p className="hint">
                Starts from the Question statement and the Material Items; edit it to name the sources this task is
                about. Leave it empty to skip the relevance judgement.
              </p>
              {egressScope.trim() !== question.egressDefaultScope.trim() ? (
                <button
                  type="button"
                  className="btn btn-ghost mt-1"
                  disabled={!egressEnabled}
                  onClick={() => setEgressScope(question.egressDefaultScope)}
                >
                  Reset to derived default
                </button>
              ) : null}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="egress-threshold">
                  On-task threshold
                </label>
                <input
                  id="egress-threshold"
                  className="input"
                  type="number"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={egressThreshold}
                  disabled={!egressEnabled}
                  onChange={(event) => setEgressThreshold(event.target.value)}
                />
                <p className="hint">A source scored below this is flagged as possibly off-task.</p>
              </div>
              <div>
                <label className="label" htmlFor="egress-model">
                  Relevance Model
                </label>
                <select
                  id="egress-model"
                  className="select"
                  value={egressModelId}
                  disabled={!egressEnabled}
                  onChange={(event) => setEgressModelId(event.target.value)}
                >
                  <option value="">Follow the Harness Profile&apos;s Model</option>
                  {question.classifierModels.map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>
                <p className="hint">One short catalog-Model call per source, attributed to the screening activity.</p>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {currentTab === "question" ? (
      <section className="plate scroll-mt-20" id="attempt-policy">
        <div className="plate-head">
          <SectionHeading
            title="Attempt policy"
            subtitle="Controls how many Attempts an employee may take and how their Final Score is resolved. Excluded from the validation hash."
          />
          <Stamp tone="neutral">{maxAttempts} max · {ATTEMPT_AGGREGATION_LABELS[attemptAggregation]}</Stamp>
        </div>
        <div className="plate-body grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="max-attempts">
              Maximum attempts
            </label>
            <select
              id="max-attempts"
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
            <p className="hint">
              Only finished Attempts count. Opening or abandoning a Session never consumes one; the maximum can also be
              lowered after Attempts exist, which blocks new starts.
            </p>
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
            <p className="hint">
              Stored Attempt scores are never rewritten; the policy snapshot on each Attempt keeps history truthful.
            </p>
          </div>
        </div>
      </section>
      ) : null}

      <GroupHeading show={currentTab === "agent" && type !== "multiple_choice"}>Harness</GroupHeading>
      {currentTab === "agent" && type !== "multiple_choice" ? (
        <div className="space-y-6">
          <section className="plate scroll-mt-20" id="agent">
            <div className="plate-head">
              <SectionHeading
                title="Agent configuration"
                subtitle="How the Agent Under Test runs: the approved model, sampling, agent identity and the budgets scoring is measured against."
              />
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
                <p className="hint">Only models on the deployment allowlist are accepted on save.</p>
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
                <label className="label" htmlFor="agent-max-tokens">
                  Max output tokens
                </label>
                <input
                  id="agent-max-tokens"
                  type="number"
                  min={1}
                  step={1}
                  className="input"
                  value={maxTokens}
                  onChange={(event) => setMaxTokens(event.target.value)}
                />
                <p className="hint">
                  The per-call cap. Hidden reasoning counts against it; the request uses the lower of this and Tokens
                  per Turn, and a reasoning-only reply that exhausts this cap is retried once at the Turn budget.
                </p>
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

              <div className="sm:col-span-2 border-t border-rule pt-4">
                <button
                  type="button"
                  className="disclosure flex w-full cursor-pointer items-center justify-between text-left"
                  onClick={() => setShowAdvanced((current) => !current)}
                  aria-expanded={showAdvanced}
                >
                  <span className="text-[12.5px] font-medium text-graphite">Advanced sampling</span>
                  <span className="text-[13px] text-faint">
                    {showAdvanced ? "hide" : "top-p and reasoning effort"}
                  </span>
                </button>
                {showAdvanced ? (
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="label" htmlFor="agent-top-p">
                        Top-p
                      </label>
                      <input
                        id="agent-top-p"
                        type="number"
                        min={0}
                        max={1}
                        step={0.05}
                        className="input"
                        placeholder="provider default"
                        value={topP}
                        onChange={(event) => setTopP(event.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label" htmlFor="agent-reasoning">
                        Reasoning effort
                      </label>
                      <input
                        id="agent-reasoning"
                        className="input text-[12px]"
                        placeholder="low"
                        value={reasoningEffort}
                        onChange={(event) => setReasoningEffort(event.target.value)}
                      />
                      <p className="hint">Sent to the provider for reasoning models; hidden reasoning counts against the token caps.</p>
                    </div>
                  </div>
                ) : null}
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
                    {templateChips.map((name) => (
                      <button
                        key={name}
                        type="button"
                        className="btn btn-secondary btn-sm text-[13px]"
                        onClick={() => insertTemplateVariable(name)}
                        title={`Insert {{${name}}} at the cursor`}
                      >
                        {`{{${name}}}`}
                      </button>
                    ))}
                  </div>
                  {materialIdentifiers.length === 0 ? (
                    <p className="hint mt-1.5">
                      No Material Item is disclosed in the Agent&apos;s context, so no <code>{"{{material_N}}"}</code>{" "}
                      identifier is available. Toggle <span className="text-graphite">In Agent context</span> on a Material
                      item to make its identifier usable.
                    </p>
                  ) : null}
                  <textarea
                    id="agent-system-prompt"
                    ref={systemPromptRef}
                    className="textarea mt-2 min-h-[160px] text-[12.5px]"
                    value={systemPrompt}
                    onChange={(event) => setSystemPrompt(event.target.value)}
                  />
                  {systemPromptError ? (
                    <p className="mt-1.5 border border-rule bg-paper px-2 py-1.5 text-[11.5px] text-signal">
                      {systemPromptError}
                    </p>
                  ) : (
                    <p className="hint mt-1.5">
                      Unknown {"{{variables}}"} and unavailable Material identifiers are rejected on save and report
                      Not Ready. Conversation only: an Open-Ended Prompt&apos;s system role is the examinee&apos;s own
                      prompt.
                    </p>
                  )}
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

      <div className="group-head">
        <span className="group-label">Budgets</span>
        <span className="group-rule" />
      </div>
          <section className="plate scroll-mt-20" id="budgets">
            <div className="plate-head">
              <SectionHeading
                title="Budgets"
                subtitle="Token Efficiency and Execution Time are scored against these budgets, not a global default."
              />
            </div>
            <div className="plate-body grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="token-budget">
                  Token budget
                </label>
                <input
                  id="token-budget"
                  type="number"
                  min={1}
                  step={100}
                  className="input"
                  value={tokenBudget}
                  onChange={(event) => setTokenBudget(event.target.value)}
                />
              </div>
              <div>
                <label className="label" htmlFor="execution-budget">
                  Execution budget (seconds)
                </label>
                <input
                  id="execution-budget"
                  type="number"
                  min={1}
                  step={1}
                  className="input"
                  value={executionBudgetSeconds}
                  onChange={(event) => setExecutionBudgetSeconds(event.target.value)}
                />
              </div>
            </div>
          </section>

      <div className="group-head">
        <span className="group-label">Limits</span>
        <span className="group-rule" />
      </div>
          <section className="plate scroll-mt-20" id="limits">
            <div className="plate-head">
              <SectionHeading
                title="Limits"
                subtitle="The guardrails the engine enforces on every Turn and Submission."
              />
              <button
                type="button"
                className="disclosure text-[13px] text-muted"
                onClick={() => setShowLimits((current) => !current)}
                aria-expanded={showLimits}
              >
                {showLimits ? "Hide limits" : `${limits.maxTurns} turns · ${limits.maxSessionTokens.toLocaleString()} session tokens · edit`}
              </button>
            </div>
            {showLimits ? (
              <div className="plate-body grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {(
                  [
                    ["maxTurns", "Max Turns"],
                    ["maxTokensPerTurn", "Tokens per Turn"],
                    ["maxSessionTokens", "Session tokens"],
                    ["maxOutputChars", "Output characters"],
                    ["maxTurnInputChars", "Turn input characters"],
                    ["maxSubmissionChars", "Submission characters"],
                    ["maxFileBytes", "Max file bytes"],
                    ["maxFilesPerSubmission", "Files per Submission"],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key}>
                    <label className="label" htmlFor={`limit-${key}`}>
                      {label}
                    </label>
                    <input
                      id={`limit-${key}`}
                      type="number"
                      min={1}
                      step={1}
                      className="input"
                      value={limits[key]}
                      onChange={(event) =>
                        setLimits((current) => ({ ...current, [key]: Math.max(1, Math.round(Number(event.target.value) || 1)) }))
                      }
                    />
                    {key === "maxTokensPerTurn" ? (
                      <p className="hint">
                        The per-Turn output cap, including hidden reasoning. The request uses the lower of this and
                        Max output tokens; raise both when validation reports a reasoning-only empty reply.
                      </p>
                    ) : null}
                  </div>
                ))}
                <div className="sm:col-span-2 lg:col-span-3">
                  <div className="label">Tool steps (reserved)</div>
                  <p className="text-[12.5px] leading-relaxed text-muted">
                    {limits.maxSteps} · stored and read-only until tool execution ships; it is not editable in the console.
                  </p>
                </div>
              </div>
            ) : (
              <div className="plate-foot">
                <span className="margin-note">
                  {limits.maxTurns} Turns · {limits.maxTokensPerTurn} tokens/Turn ·{" "}
                  {limits.maxSessionTokens.toLocaleString()} session tokens · {limits.maxOutputChars} output chars ·{" "}
                  {limits.maxSteps} tool steps (reserved, read-only)
                </span>
              </div>
            )}
          </section>
        </div>
      ) : null}

      <GroupHeading show={currentTab === "validation" && type !== "multiple_choice"}>Validation content</GroupHeading>
      {currentTab === "validation" && type !== "multiple_choice" ? (
        <div className="space-y-6">
          {type === "open_ended" ? (
            <section className="plate scroll-mt-20" id="test-cases">
              <div className="plate-head">
                <SectionHeading
                  title="Test cases and Reference Answers"
                  subtitle="Validation replays every Test Case's Reference Answer through the harness and judge. At least one is required before Ready."
                />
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
                          <p className="hint mb-1.5">
                            A suggestive baseline, never a pass line: the replay must complete and every field must be
                            judged.
                          </p>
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
                <SectionHeading
                  title="Reference Conversation"
                  subtitle="The ordered Turn inputs and declared Submission Validation replays. Its technical expectations are derived, never edited."
                />
                <div className="flex items-center gap-2">
                  <Stamp tone="neutral">{referenceTurns.length} Turn{referenceTurns.length === 1 ? "" : "s"}</Stamp>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={addTurn}>
                    Add Turn
                  </button>
                </div>
              </div>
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
                    <button type="button" className="btn btn-secondary btn-sm self-start" onClick={() => removeTurn(index)}>
                      Remove
                    </button>
                  </div>
                ))}
                <div>
                  <label className="label" htmlFor="reference-submission">
                    Declared Submission
                  </label>
                  <p className="hint mb-1.5">The Submission the replay declares before finishing; required for a Conversation Attempt.</p>
                  <textarea
                    id="reference-submission"
                    className="textarea min-h-[120px] text-[12.5px]"
                    value={referenceSubmission}
                    onChange={(event) => setReferenceSubmission(event.target.value)}
                  />
                </div>
                <p className="hint">
                  The replay must complete within the harness limits, declare the Submission above, produce no tool calls
                  or Artifacts in the pilot, and hit no guardrail block. These expectations are derived from this
                  Reference Conversation and cannot be misconfigured by hand.
                </p>
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      </div>

      <div className="plate">
        <div className="plate-foot !border-t-0">
          <p className="max-w-[62ch] text-[12px] leading-relaxed text-muted">
            Rubric fields, weights, runs, the harness and the Question type are instrument inputs: a change appends a
            configuration version and the execution certificate stays stale until it is revalidated.
          </p>
        </div>
      </div>
    </div>
  );
}
