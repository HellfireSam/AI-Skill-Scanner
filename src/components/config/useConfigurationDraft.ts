"use client";

/**
 * The configuration workbench's one draft hook (#181).
 *
 * Every authored value the four task tabs edit lives here, together with the one
 * save seam that turns the draft into the Question shell + configuration document
 * request. The tab modules are presentational: they read a `ConfigurationDraft`
 * and call its setters, so the Question, Scoring, Agent and Validation surfaces
 * cannot drift apart about what a save will send.
 *
 * Dead type-change plumbing is gone: a Question's Type is fixed at creation, so
 * the draft never carries a second type, a type-change dialog or the seed fields
 * that dialog used to swap in.
 */

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  alwaysOnGuardrailPolicy,
  limitsFormState,
  limitsResetFormState,
  limitsSavePayload,
  taskRelevanceScopeError,
  referencePromptFromConfiguration,
} from "@/lib/question-config";
import { resolveTokenGoals, tokenGoalViolationOf } from "@/lib/session-limits";
import { normaliseFieldTarget } from "@/lib/rubric-display";
import { DEFAULT_FIELD_KIND_BY_DIMENSION, defaultFieldTarget } from "@/lib/scoring-rules";
import { triggerValidation } from "@/lib/validation-trigger";
import type { ConfigurationWorkbench } from "@/lib/configuration-service";
import {
  DEFAULT_EGRESS_POLICY,
  DEFAULT_FILE_CREATION,
  DEFAULT_GUARDRAIL_POLICY,
  DEFAULT_HARNESS_TEMPERATURE,
  clampMaxAttempts,
  normaliseCapabilities,
  type AttemptAggregation,
  type DimensionWeights,
  type FileCreationPolicy,
  type FieldDimension,
  type HarnessLimits,
  type MaterialItem,
  type QuestionAssetRecord,
  type QuestionCapabilities,
  type QuestionConfigurationSnapshot,
  type QuestionRecord,
} from "@/lib/types";
import {
  conversationTemplateContract,
  conversationTemplateError,
  conversationTemplateVariables,
  deriveTemplateVariables,
  renderConversationSystemPrompt,
  type MaterialIdentifierContext,
} from "@/lib/conversation-template";
import {
  conversationTemplateValues,
  materialIdentifierContext,
} from "@/lib/material-items";
import type { EditableField, EditableOption } from "@/components/config/scoring/types";
import { editableFieldsFrom, importedConfigurationValues } from "@/components/config/imported-configuration";
import { captureCaret, insertTemplateVariableIntoTextarea } from "@/components/config/template-caret";

interface EditableTestCase {
  id: string;
  label: string;
  input: string;
  referenceAnswer: string;
  isLiveCase: boolean;
}

interface EditableTurn {
  /** Client-only identity so a reordered row keeps its DOM node (T-20261214-001). */
  id: string;
  input: string;
}

let referenceTurnSequence = 0;
function nextReferenceTurnId(): string {
  referenceTurnSequence += 1;
  return `reference-turn-${referenceTurnSequence}`;
}

let reorderClientSequence = 0;
function nextClientId(prefix: string): string {
  reorderClientSequence += 1;
  return `${prefix}-${reorderClientSequence}`;
}

/** A Limits number input holds a whole positive count; blank becomes the minimum. */
export function positiveWholeInput(value: string): number {
  return Math.max(1, Math.round(Number(value) || 1));
}

/**
 * The ordered Material Items as the save path sees them (#181).
 *
 * Download is always allowed and is no longer an authored channel, so the draft
 * normalises it on when a saved configuration is loaded: a Question that still
 * stores `downloadable: false` gains the channel back on its next save. A
 * historical Session's pinned snapshot keeps its stored value and enforcement.
 */
function withAlwaysDownloadable(items: MaterialItem[]): MaterialItem[] {
  return items.map((item) => ({ ...item, disclosure: { ...item.disclosure, downloadable: true } }));
}


/** The save-bar message: a saved result, a refusal, or an imported draft note. */
export type DraftMessage = { kind: "ok" | "error" | "info"; text: string };

export interface ConfigurationDraft {
  question: ConfigurationWorkbench["question"];
  configuration: ConfigurationWorkbench["question"]["configuration"];

  // Question design
  title: string;
  setTitle: (value: string) => void;
  functionId: number | null;
  setFunctionId: (value: number | null) => void;
  statement: string;
  setStatement: (value: string) => void;
  desiredAnswer: string;
  setDesiredAnswer: (value: string) => void;
  timeMinutes: string;
  setTimeMinutes: (value: string) => void;
  nRuns: string;
  setNRuns: (value: string) => void;

  // Materials
  materialItems: MaterialItem[];
  setMaterialItems: (items: MaterialItem[]) => void;
  materialAssets: QuestionAssetRecord[];
  materialAssetUrls: Record<number, string>;
  onMaterialAssetUploaded: (asset: QuestionAssetRecord, downloadUrl?: string) => void;

  // Capabilities
  capabilities: QuestionCapabilities;
  setCapabilities: (updater: (current: QuestionCapabilities) => QuestionCapabilities) => void;

  // Guardrails
  promptInjectionThreshold: string;
  setPromptInjectionThreshold: (value: string) => void;
  taskRelevanceThreshold: string;
  setTaskRelevanceThreshold: (value: string) => void;
  taskRelevanceScope: string;
  setTaskRelevanceScope: (value: string) => void;

  // Attempt policy
  maxAttempts: string;
  setMaxAttempts: (value: string) => void;
  unlimitedAttempts: boolean;
  setUnlimitedAttempts: (value: boolean) => void;
  attemptAggregation: AttemptAggregation;
  setAttemptAggregation: (value: AttemptAggregation) => void;

  // Agent
  modelId: string;
  setModelId: (value: string) => void;
  temperature: string;
  setTemperature: (value: string) => void;
  agentName: string;
  setAgentName: (value: string) => void;
  agentDescription: string;
  setAgentDescription: (value: string) => void;
  systemPrompt: string;
  setSystemPrompt: (value: string) => void;
  systemPromptRef: React.RefObject<HTMLTextAreaElement | null>;
  rememberSystemPromptSelection: () => void;
  insertTemplateVariableAtCaret: (name: string) => void;
  /** The title identifiers the Question's in-context Materials expose (#215). */
  materialContext: MaterialIdentifierContext;
  /** The reserved and title variables the chips offer; never the hidden aliases. */
  templateChips: string[];
  systemPromptContract: ReturnType<typeof conversationTemplateContract>;
  systemPromptError: string | null;
  /** The exact values a chip preview or the judge criteria substitution uses. */
  templateValues: Record<string, string>;
  renderedSystemPrompt: string;
  limits: HarnessLimits;
  setLimits: (updater: (current: HarnessLimits) => HarnessLimits) => void;
  resolvedGoalTokens: number;
  onGoalEdited: (value: string) => void;
  resetLimits: () => void;

  // Scoring
  weights: DimensionWeights;
  setWeights: React.Dispatch<React.SetStateAction<DimensionWeights>>;
  fields: EditableField[];
  updateField: (index: number, patch: Partial<EditableField>) => void;
  removeField: (index: number) => void;
  moveField: (from: number, to: number) => void;
  addField: (dimension: FieldDimension) => void;
  options: EditableOption[];
  rationale: string;
  setRationale: (value: string) => void;
  fileCreation: FileCreationPolicy;
  setFileCreation: (value: FileCreationPolicy) => void;
  updateOption: (index: number, patch: Partial<EditableOption>) => void;
  addOption: () => void;
  removeOption: (index: number) => void;
  /** Reorder one answer option to another position and re-letter the list. */
  moveOption: (from: number, to: number) => void;

  /**
   * The Single prompt's one Reference prompt (ticket T-20261214-001): what
   * Validation inserts and replays. It replaces the per-Test-Case list in the
   * editor; the legacy testCases state is kept only for import compatibility.
   */
  referencePrompt: string;
  setReferencePrompt: (value: string) => void;
  // Validation
  testCases: EditableTestCase[];
  updateTestCase: (index: number, patch: Partial<EditableTestCase>) => void;
  addTestCase: () => void;
  removeTestCase: (index: number) => void;
  setLiveTestCase: (index: number) => void;
  referenceTurns: EditableTurn[];
  updateTurn: (index: number, patch: Partial<EditableTurn>) => void;
  addTurn: () => void;
  moveTurn: (from: number, to: number) => void;
  removeTurn: (index: number) => void;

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
  const configuration = question.configuration;
  // A Question's Type is fixed at creation (#181): the draft reads it once and no
  // surface authors a different one.
  const type = question.type;

  const [title, setTitle] = useState(question.title);
  // Function-free (#325): a stored legacy Function is preserved, never authored.
  const [functionId, setFunctionId] = useState<number | null>(question.functionId);
  const [statement, setStatement] = useState(question.statement);
  const [materialItems, setMaterialItems] = useState<MaterialItem[]>(() =>
    withAlwaysDownloadable(configuration?.materials ?? question.materials),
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
  const [capabilities, setCapabilitiesState] = useState<QuestionCapabilities>({
    ...normaliseCapabilities(question.capabilities),
  });
  const setCapabilities = (updater: (current: QuestionCapabilities) => QuestionCapabilities) =>
    setCapabilitiesState((current) => updater(current));
  const [maxAttempts, setMaxAttempts] = useState(String(question.maxAttempts));
  // Explicit Unlimited attempts policy value (#128): the typed maximum is inert
  // while it is on, so the two settings cannot contradict.
  const [unlimitedAttempts, setUnlimitedAttempts] = useState(question.unlimitedAttempts === true);
  const [attemptAggregation, setAttemptAggregation] = useState<AttemptAggregation>(question.attemptAggregation);
  // The two confidence thresholds survive a save untouched (#181). The guardrails
  // are always enforced, so there is no enable state, no action choice and no
  // classifier choice to author; the stored classification Model round-trips.
  // The stored classification Model is not authored on the surface but an
  // imported configuration carries it, so it round-trips through state (#209).
  const [guardrailModelId, setGuardrailModelId] = useState(configuration?.guardrails.modelId ?? null);
  const [promptInjectionThreshold, setPromptInjectionThreshold] = useState(
    String(configuration?.guardrails.promptInjection.threshold ?? DEFAULT_GUARDRAIL_POLICY.promptInjection.threshold),
  );
  const [taskRelevanceThreshold, setTaskRelevanceThreshold] = useState(
    String(configuration?.guardrails.taskRelevance.threshold ?? DEFAULT_GUARDRAIL_POLICY.taskRelevance.threshold),
  );
  // The authored task-relevance statement is required (#181): the textarea is
  // seeded with the authored value when present and with the derived Task Scope
  // when blank, so the Admin always starts from a real statement.
  const [taskRelevanceScope, setTaskRelevanceScope] = useState(
    configuration?.guardrails.taskRelevance.taskScope?.trim() || question.taskScope,
  );
  const [fields, setFields] = useState<EditableField[]>(() => editableFieldsFrom(question.fields));
  const [options, setOptions] = useState<EditableOption[]>(
    question.options.map((option) => ({
      clientId: option.label,
      label: option.label,
      text: option.text,
      isCorrect: option.isCorrect,
    })),
  );
  // The optional examinee-facing rationale (#326): authored on Multiple choice
  // only, shown after the examinee answers, never scored.
  const [rationale, setRationale] = useState(question.rationale ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<DraftMessage | null>(null);
  const [modelId, setModelId] = useState(configuration?.harness.model.id ?? approvedModels[0] ?? "");
  const [temperature, setTemperature] = useState(String(configuration?.harness.model.temperature ?? 0));
  // These stored sampling values are engine behaviour this tab no longer authors
  // (#158): they are written back exactly as loaded on Save, so a Question that
  // already stores them round-trips — and an imported file restores them (#209).
  // They are state rather than props-derived so the loader can replace them; the
  // workbench remounts on every revision change, so a rollback or refresh reloads
  // the stored values instead of resurrecting pre-rollback ones. (topP is only part
  // of the stored Conversation model shape, so it is written back for Conversation
  // Questions only.)
  const [topP, setTopP] = useState(
    configuration?.harness.model.topP === undefined ? "" : String(configuration.harness.model.topP),
  );
  const [reasoningEffort, setReasoningEffort] = useState(configuration?.harness.model.reasoningEffort ?? "");
  const [systemPrompt, setSystemPrompt] = useState(configuration?.harness.systemPrompt ?? "");
  // Files in the deliverable (#324): authored beside the agent, frozen in the
  // configuration version and bounded by the runtime Tool.
  const [fileCreation, setFileCreation] = useState<FileCreationPolicy>(() => ({
    ...(configuration?.fileCreation ?? DEFAULT_FILE_CREATION),
    formats: [...(configuration?.fileCreation?.formats ?? [])],
  }));
  const systemPromptRef = useRef<HTMLTextAreaElement>(null);
  // The last known caret/selection. Chip buttons keep the textarea focused (their
  // mouse-down is prevented), but the value is captured anyway so a re-render or a
  // programmatic blur cannot lose the insertion point (#109).
  const systemPromptSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const [agentName, setAgentName] = useState(configuration?.agent.name ?? "Agent Under Test");
  const [agentDescription, setAgentDescription] = useState(configuration?.agent.description ?? "");
  const [limits, setLimitsState] = useState<HarnessLimits>(() =>
    // Stored limits over defaults: every stored key survives the save round trip,
    // including one the form does not render yet (the Goal token usage, #142).
    limitsFormState(configuration?.harness.limits),
  );
  const setLimits = (updater: (current: HarnessLimits) => HarnessLimits) => setLimitsState(updater);
  // A goal-less Question shows its resolved goal in the field, so an explicit
  // edit that happens to equal the cap cannot be told apart from the untouched
  // default by value alone. Tracking the touch means the explicit edit is still
  // saved: it versions and drops Ready like any other instrument edit (#144).
  const [goalTouched, setGoalTouched] = useState(false);
  // **Reset to defaults** in the Agent tab's Limits section (#144, settled by
  // #183): the numbers the section authors go back to HARNESS_LIMIT_DEFAULTS. The
  // Goal token usage is authored on the Scoring tab's Token Efficiency group
  // (#182), so the reset preserves it and the authored/touched flag with it — a
  // Reset must neither drop a recorded goal nor let a goal-less Question gain one.
  // Nothing is stored until Save, so the action needs no confirmation.
  const resetLimits = () => {
    setLimitsState((current) => limitsResetFormState(current));
    setMessage(null);
  };
  const onGoalEdited = (value: string) => {
    setGoalTouched(true);
    setLimits((current) => ({ ...current, goalSessionTokens: positiveWholeInput(value) }));
  };
  const [testCases, setTestCases] = useState<EditableTestCase[]>(
    (configuration?.testCases ?? []).map((testCase) => ({ ...testCase })),
  );
  // Ticket T-20261214-001: one Reference prompt replaces the Test Case list in the
  // editor. A legacy document still shows its live/first Reference Answer.
  const [referencePrompt, setReferencePrompt] = useState(() =>
    referencePromptFromConfiguration(configuration),
  );
  // A legacy stored per-Turn `label` is dropped on load (#198), so the next save
  // is label-free.
  const [referenceTurns, setReferenceTurns] = useState<EditableTurn[]>(
    (configuration?.referenceConversation?.turns ?? []).map((turn) => ({
      id: nextReferenceTurnId(),
      input: turn.input,
    })),
  );

  // The Agent tab's template-variable chips, live preview, the Scoring tab's
  // Assessment-criteria chips (#216) and the pre-save warnings all come from the
  // same contract the backend validates with (#40–#42, #215).
  const materialContext = materialIdentifierContext(materialItems);
  const templateChips = conversationTemplateVariables(materialContext);
  const systemPromptContract = conversationTemplateContract(systemPrompt, materialContext);
  const systemPromptError = conversationTemplateError(systemPromptContract);
  const templateValues = conversationTemplateValues(statement, materialItems, materialAssets);
  const renderedSystemPrompt = renderConversationSystemPrompt(systemPrompt, templateValues);
  const rememberSystemPromptSelection = () => {
    systemPromptSelectionRef.current = captureCaret(systemPromptRef.current);
  };
  const insertTemplateVariableAtCaret = (name: string) => {
    // Append only when the field has never held a caret; once the author has
    // focused the prompt, a chip click inserts at their last cursor position.
    insertTemplateVariableIntoTextarea({
      textarea: systemPromptRef.current,
      selection: systemPromptSelectionRef.current,
      value: systemPrompt,
      name,
      onChange: setSystemPrompt,
      onCaret: (selection) => {
        systemPromptSelectionRef.current = selection;
      },
    });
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
        clientId: nextClientId("field"),
        label: dimension === "prompt" ? "New prompt element" : "New output metric",
        description: "",
        kind: DEFAULT_FIELD_KIND_BY_DIMENSION[dimension],
        target: defaultFieldTarget(DEFAULT_FIELD_KIND_BY_DIMENSION[dimension]),
        weight: 1,
        dimension,
        sourceRef: "",
        guidance: "",
      },
    ]);
  };

  const removeField = (index: number) => {
    setFields((current) => current.filter((_, fieldIndex) => fieldIndex !== index));
  };

  /** Reorder one authored field to another position (Deliverable drag, #320). */
  const moveField = (from: number, to: number) => {
    setFields((current) => {
      if (from === to || from < 0 || to < 0 || from >= current.length || to >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  const updateOption = (index: number, patch: Partial<EditableOption>) => {
    setOptions((current) => current.map((option, optionIndex) => (optionIndex === index ? { ...option, ...patch } : option)));
  };

  /** Options are auto-lettered A, B, C…: a separate Label input is retired (#326). */
  const relabelOptions = (list: EditableOption[]): EditableOption[] =>
    list.map((option, index) => ({ ...option, label: String.fromCharCode(65 + index) }));

  const addOption = () => {
    setOptions((current) =>
      relabelOptions([...current, { clientId: nextClientId("option"), label: "", text: "", isCorrect: false }]),
    );
  };

  const removeOption = (index: number) => {
    setOptions((current) => relabelOptions(current.filter((_, optionIndex) => optionIndex !== index)));
  };

  /** Grip drag / keyboard reorder: the correct flag travels with its option and
   *  the list re-letters on drop (T-20261214-001 round 3). */
  const moveOption = (from: number, to: number) => {
    setOptions((current) => {
      if (from === to || from < 0 || to < 0 || from >= current.length || to >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return relabelOptions(next);
    });
  };

  const onMaterialAssetUploaded = (asset: QuestionAssetRecord, downloadUrl?: string) => {
    setMaterialAssets((current) => [...current, asset]);
    if (downloadUrl) {
      setMaterialAssetUrls((current) => ({ ...current, [asset.id]: downloadUrl }));
    }
  };

  // One signature of every authored value, so Import config can tell whether the
  // editor holds unsaved edits it would discard (#209). The baseline is the loaded
  // saved version and moves forward after a successful save.
  const authoredSignature = JSON.stringify({
    title,
    functionId,
    statement,
    desiredAnswer,
    timeMinutes,
    nRuns,
    materialItems,
    weights,
    capabilities,
    maxAttempts,
    unlimitedAttempts,
    attemptAggregation,
    promptInjectionThreshold,
    taskRelevanceThreshold,
    taskRelevanceScope,
    guardrailModelId,
    fields,
    options,
    modelId,
    temperature,
    topP,
    reasoningEffort,
    systemPrompt,
    agentName,
    agentDescription,
    limits,
    goalTouched,
    testCases,
    referencePrompt,
    referenceTurns,
  });
  const savedAuthoredSignature = useRef<string | null>(null);
  if (savedAuthoredSignature.current === null) savedAuthoredSignature.current = authoredSignature;
  const hasUnsavedEdits = authoredSignature !== savedAuthoredSignature.current;

  /**
   * Replace the editor with an imported configuration file's saved snapshot as an
   * **unsaved draft** (#209): every value the snapshot carries is seeded, no
   * request is made, and the normal Save is the only writer. Display metadata the
   * snapshot does not carry (Title, Function, Expected output) stays as it is.
   */
  const loadImportedConfiguration = (snapshot: QuestionConfigurationSnapshot) => {
    const values = importedConfigurationValues(snapshot, { taskScopeFallback: question.taskScope });
    setStatement(values.statement);
    setTimeMinutes(values.timeMinutes);
    setNRuns(values.nRuns);
    setWeights(values.weights);
    setCapabilitiesState(values.capabilities);
    setMaxAttempts(values.maxAttempts);
    setUnlimitedAttempts(values.unlimitedAttempts);
    setAttemptAggregation(values.attemptAggregation);
    setFields(values.fields);
    setOptions(values.options);
    if (values.agent !== null) {
      setModelId(values.agent.modelId);
      setTemperature(values.agent.temperature);
      setTopP(values.agent.topP);
      setReasoningEffort(values.agent.reasoningEffort);
      setSystemPrompt(values.agent.systemPrompt);
    setFileCreation({ ...values.agent.fileCreation, formats: [...values.agent.fileCreation.formats] });
      setAgentName(values.agent.agentName);
      setAgentDescription(values.agent.agentDescription);
      setLimitsState(values.agent.limits);
      setGoalTouched(values.agent.goalTouched);
      setGuardrailModelId(values.agent.guardrailModelId);
      setPromptInjectionThreshold(values.agent.promptInjectionThreshold);
      setTaskRelevanceThreshold(values.agent.taskRelevanceThreshold);
      setTaskRelevanceScope(values.agent.taskRelevanceScope);
      // Raw, not re-normalised: the draft must match the file the Admin imported.
      setMaterialItems(values.agent.materials);
      setTestCases(values.agent.testCases.map((testCase) => ({ ...testCase })));
      setReferencePrompt(values.agent.referencePrompt);
      setReferenceTurns(
        values.agent.referenceTurns.map((turn) => ({ id: nextReferenceTurnId(), input: turn.input })),
      );
    }
    setMessage({
      kind: "info",
      text: "Configuration imported as an unsaved draft. Review it, then Save to apply it.",
    });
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
    // A cleared (or unparsable) field saves the documented new-Question default
    // rather than a silent zero: the Agent tab's hint says "Default 0.3", and zero
    // remains a real authored value when the Admin types it (#212).
    const parsedTemperature = Number(temperature);
    const model: {
      id: string;
      temperature: number;
      topP?: number;
      reasoningEffort?: string;
    } = {
      id: modelId,
      temperature:
        temperature.trim() === "" || !Number.isFinite(parsedTemperature)
          ? DEFAULT_HARNESS_TEMPERATURE
          : parsedTemperature,
    };
    // Stored sampling values the Agent tab no longer authors (#158): written back
    // exactly as stored, so they round-trip unchanged instead of being dropped.
    if (type === "conversation" && topP.trim() !== "") model.topP = Number(topP);
    if (reasoningEffort.trim() !== "") model.reasoningEffort = reasoningEffort.trim();
    return {
      harness: {
        version: configuration?.harness.version ?? 1,
        systemPrompt: systemPrompt.trim() === "" ? null : systemPrompt,
        templateVariables,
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
      guardrails: alwaysOnGuardrailPolicy({
              modelId: guardrailModelId,
              promptInjection: {
                enabled: true,
                threshold: Math.min(
                  1,
                  Math.max(0.05, Number(promptInjectionThreshold) || DEFAULT_GUARDRAIL_POLICY.promptInjection.threshold),
                ),
              },
              taskRelevance: {
                enabled: true,
                action: "block",
                threshold: Math.min(
                  1,
                  Math.max(0.05, Number(taskRelevanceThreshold) || DEFAULT_GUARDRAIL_POLICY.taskRelevance.threshold),
                ),
                // The task-relevance statement is required (#181), so a blank one
                // never reaches this build. When the Admin leaves it equal to the derived
                // Task Scope it saves as `null`, so a later statement or Material
                // edit still updates the derived statement (ADR-0042 addendum).
                taskScope:
                  taskRelevanceScope.trim() === "" || taskRelevanceScope.trim() === question.taskScope.trim()
                    ? null
                    : taskRelevanceScope.trim(),
              },
            }),
      // The per-Question relevance policy is hidden at the pilot and forced off
      // by the server (#120); the workbench never authors it.
      egress: { ...DEFAULT_EGRESS_POLICY },
      // Both weighted Types carry Materials in the document (#321); a Multiple
      // choice Question has no document and sends them beside the shell (#265).
      materials: materialItems,
      // The one-reference-prompt contract (T-20261214-001): the authored prompt
      // is canonical, and the internal replay case is derived from it so the
      // existing Validation pipeline keeps one case to replay.
      ...(type === "open_ended" ? { referencePrompt: referencePrompt.trim() } : {}),
      testCases:
        type === "open_ended"
          ? referencePrompt.trim() === ""
            ? []
            : [
                {
                  id: "reference-prompt",
                  label: "Reference prompt",
                  input: "",
                  referenceAnswer: referencePrompt.trim(),
                  isLiveCase: true,
                },
              ]
          : [],
      fileCreation: {
        enabled: fileCreation.enabled,
        formats: [...fileCreation.formats],
      },
      referenceConversation:
        type === "conversation" && referenceTurns.some((turn) => turn.input.trim() !== "")
          ? {
              turns: referenceTurns
                .filter((turn) => turn.input.trim() !== "")
                .map((turn) => ({ input: turn.input })),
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
            guidance: type === "conversation" && (field.guidance ?? "").trim() !== "" ? (field.guidance ?? "").trim() : null,
          }))
        : [],
    options:
      type === "multiple_choice"
        ? options.map((option) => ({ label: option.label, text: option.text, isCorrect: option.isCorrect }))
        : undefined,
    rationale: type === "multiple_choice" ? rationale.trim() : "",
    // Branching is always available (#181): the draft normalises it on so a save
    // cannot switch editing or retrying an earlier Turn off.
    capabilities: { ...capabilities, branching: true },
    maxAttempts: clampMaxAttempts(Number(maxAttempts)),
    unlimitedAttempts,
    attemptAggregation,
    archived: question.archived,
  });

  /** One single save seam: shell + configuration, one atomic request. */
  const persist = async (): Promise<boolean> => {
    // The authored task-relevance statement is required (#181): refuse beside the
    // save actions before anything is sent when it is blank.
    const scopeError = type === "conversation" ? taskRelevanceScopeError(taskRelevanceScope) : null;
    if (scopeError !== null) {
      setMessage({ kind: "error", text: scopeError });
      return false;
    }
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
          // Answer-key Materials live beside the shell because the Question has no
          // configuration document (#265).
          ...(type === "multiple_choice" ? { materials: materialItems } : {}),
        }),
      });
      const data = (await response.json()) as { ok: boolean; error?: string; question?: { configurationVersion?: number } };
      if (!response.ok || !data.ok) {
        setMessage({ kind: "error", text: data.error ?? "Could not save." });
        return false;
      }
      savedAuthoredSignature.current = authoredSignature;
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
  const setLiveTestCase = (index: number) => {
    setTestCases((current) => current.map((entry, i) => ({ ...entry, isLiveCase: i === index })));
  };
  const updateTurn = (index: number, patch: Partial<Omit<EditableTurn, "id">>) => {
    setReferenceTurns((current) => current.map((turn, i) => (i === index ? { ...turn, ...patch } : turn)));
  };
  const addTurn = () => {
    setReferenceTurns((current) => [...current, { id: nextReferenceTurnId(), input: "" }]);
  };
  /** Move one Turn to another position (grip drag / keyboard reorder). */
  const moveTurn = (from: number, to: number) => {
    setReferenceTurns((current) => {
      if (from === to || from < 0 || to < 0 || from >= current.length || to >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };
  const removeTurn = (index: number) => {
    setReferenceTurns((current) => current.filter((_, i) => i !== index));
  };

  const resolvedGoalTokens = useMemo(() => resolveTokenGoals(limits).goalSessionTokens, [limits]);

  return {
    question,
    configuration,
    title,
    setTitle,
    functionId,
    setFunctionId,
    statement,
    setStatement,
    desiredAnswer,
    setDesiredAnswer,
    timeMinutes,
    setTimeMinutes,
    nRuns,
    setNRuns,
    materialItems,
    setMaterialItems: (items: MaterialItem[]) => setMaterialItems(withAlwaysDownloadable(items)),
    materialAssets,
    materialAssetUrls,
    onMaterialAssetUploaded,
    capabilities,
    setCapabilities,
    promptInjectionThreshold,
    setPromptInjectionThreshold,
    taskRelevanceThreshold,
    setTaskRelevanceThreshold,
    taskRelevanceScope,
    setTaskRelevanceScope,
    maxAttempts,
    setMaxAttempts,
    unlimitedAttempts,
    setUnlimitedAttempts,
    attemptAggregation,
    setAttemptAggregation,
    modelId,
    setModelId,
    temperature,
    setTemperature,
    agentName,
    setAgentName,
    agentDescription,
    setAgentDescription,
    systemPrompt,
    setSystemPrompt,
    systemPromptRef,
    rememberSystemPromptSelection,
    insertTemplateVariableAtCaret,
    materialContext,
    templateChips,
    systemPromptContract,
    systemPromptError,
    templateValues,
    renderedSystemPrompt,
    limits,
    setLimits,
    resolvedGoalTokens,
    onGoalEdited,
    resetLimits,
    weights,
    setWeights,
    fields,
    updateField,
    removeField,
    moveField,
    addField,
    options,
    rationale,
    setRationale,
    fileCreation,
    setFileCreation,
    updateOption,
    addOption,
    removeOption,
    moveOption,
    testCases,
    updateTestCase,
    addTestCase,
    removeTestCase,
    setLiveTestCase,
    referencePrompt,
    setReferencePrompt,
    referenceTurns,
    updateTurn,
    addTurn,
    moveTurn,
    removeTurn,
    saving,
    message,
    setMessage,
    hasUnsavedEdits,
    loadImportedConfiguration,
    save,
    saveAndValidate,
  };
}
