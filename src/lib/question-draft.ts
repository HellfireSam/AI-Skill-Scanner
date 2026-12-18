/**
 * The pure Question authoring draft (#355).
 *
 * Owns the load → edit → validate → save/create payload round trip for a Question:
 * the shell fields, the configuration document (built through the shared
 * configuration contract), Materials, the authored signature and imported-configuration
 * application. The React workbench hook and New question form are shells over this
 * module; no React, browser, database or environment dependency lives here.
 *
 * Server-owned rules are delegated, not re-derived: the configuration document is
 * normalised by `question-configuration-contract.ts` with the caller-supplied
 * approved Models, and the server remains authoritative. Fingerprint/SHA-256
 * computation stays server-side (`question-configuration.ts`).
 */

import {
  addMissingDefaultConversationRubrics,
  fixedConversationFields,
} from "./conversation-fixed-rubrics";
import {
  conversationTemplateContract,
  conversationTemplateError,
  conversationTemplateVariables,
  deriveTemplateVariables,
  renderConversationSystemPrompt,
  type MaterialIdentifierContext,
} from "./conversation-template";
import { stableStringify } from "./canonical";
import { materialIdentifierContext, conversationTemplateValues } from "./material-items";
import { DEFAULT_ORDERING_ITEM_COUNT } from "./ordering";
import { normaliseQuestionConfiguration } from "./question-configuration-contract";
import {
  alwaysOnGuardrailPolicy,
  limitsFormState,
  limitsResetFormState,
  limitsSavePayload,
  referencePromptFromConfiguration,
  taskRelevanceScopeError,
} from "./question-config";
import { normaliseFieldTarget } from "./rubric-display";
import { DEFAULT_FIELD_KIND_BY_DIMENSION, defaultFieldTarget } from "./scoring-rules";
import { resolveTokenGoals, tokenGoalViolationOf } from "./session-limits";
import type { AuthoredFieldBehaviour } from "./classification-taxonomy";
import {
  clampMaxAttempts,
  DEFAULT_ALLOW_COPY,
  DEFAULT_ATTEMPT_POLICY,
  DEFAULT_CAPABILITIES,
  resolveAllowCopy,
  DEFAULT_EGRESS_POLICY,
  DEFAULT_FILE_CREATION,
  DEFAULT_GUARDRAIL_POLICY,
  DEFAULT_HARNESS_TEMPERATURE,
  DEFAULT_REASONING_EFFORT,
  isAnswerKeyQuestionType,
  isWeightedQuestionType,
  normaliseCapabilities,
  type AllowCopySettings,
  type AttemptAggregation,
  type DimensionWeights,
  type FileCreationPolicy,
  type FieldDimension,
  type FieldKind,
  type HarnessLimits,
  type MaterialItem,
  type McOption,
  type QuestionAssetRecord,
  type QuestionCapabilities,
  type QuestionConfigurationDocument,
  type QuestionConfigurationSnapshot,
  type QuestionType,
  type ReferenceTurnAttachment,
  type RubricField,
} from "./types";

// ---------------------------------------------------------------------------
// Editable draft shapes
// ---------------------------------------------------------------------------

/** The editable shape of one Rubric Field in the workbench. */
export interface EditableField {
  key?: string;
  /** Client-only stable identity for keyed reorder rows (T-20261214-001). */
  clientId?: string;
  label: string;
  description: string;
  kind: FieldKind;
  target: number;
  weight: number;
  dimension: FieldDimension;
  /** Optional per-Question guidance the assessor receives with the field. */
  guidance?: string;
  /**
   * The authored Behaviour tag on a Deliverable field (#385): one of the six
   * feedback behaviours, the explicit Unclassified value, or blank for the
   * explicit mapping fallback. Prompt-dimension fields leave it blank.
   */
  behaviour?: string;
}

/** The editable shape of one Multiple Choice answer option. */
export interface EditableOption {
  /** Client-only stable identity for keyed reorder rows (T-20261214-001). */
  clientId?: string;
  label: string;
  text: string;
  isCorrect: boolean;
}

/** The editable shape of one Ordering item: plain text, no correctness flag (#401). */
export interface EditableOrderingItem {
  /** Client-only stable identity for keyed reorder rows. */
  clientId?: string;
  text: string;
}

/** One editable Reference-conversation turn. */
export interface EditableTurn {
  /** Client-only identity so a reordered row keeps its DOM node (T-20261214-001). */
  id: string;
  input: string;
  /** Reference-only attachments replayed with this Turn (#391). */
  attachments: ReferenceTurnAttachment[];
}

/** Every authored value the workbench and New question edit. */
export interface QuestionDraft {
  type: QuestionType;
  title: string;
  functionId: number | null;
  statement: string;
  desiredAnswer: string;
  nRuns: string;
  materialItems: MaterialItem[];
  materialAssets: QuestionAssetRecord[];
  materialAssetUrls: Record<number, string>;
  capabilities: QuestionCapabilities;
  promptInjectionThreshold: string;
  taskRelevanceThreshold: string;
  taskRelevanceScope: string;
  guardrailModelId: string | null;
  maxAttempts: string;
  unlimitedAttempts: boolean;
  attemptAggregation: AttemptAggregation;
  modelId: string;
  temperature: string;
  topP: string;
  reasoningEffort: string;
  agentName: string;
  agentDescription: string;
  systemPrompt: string;
  limits: HarnessLimits;
  goalTouched: boolean;
  fileCreation: FileCreationPolicy;
  weights: DimensionWeights;
  fields: EditableField[];
  options: EditableOption[];
  /** Ordering only: the authored top-to-bottom items (the answer key, #401). */
  orderingItems: EditableOrderingItem[];
  rationale: string;
  /** The three per-Question Allow copying settings (#389). */
  allowCopy: AllowCopySettings;
  referencePrompt: string;
  /** Reference-only attachments on the Single prompt's Reference prompt (#410). */
  referencePromptAttachments: ReferenceTurnAttachment[];
  referenceTurns: EditableTurn[];
}

/** The Question facts a draft loads from (the workbench read model's question). */
export interface QuestionDraftQuestionSource {
  title: string;
  type: QuestionType;
  functionId: number | null;
  statement: string;
  materials: MaterialItem[];
  materialAssets: QuestionAssetRecord[];
  materialAssetUrls?: Record<number, string>;
  taskScope: string;
  desiredAnswer: string;
  nRuns: number;
  dimensionWeights: DimensionWeights;
  capabilities: QuestionCapabilities;
  maxAttempts: number;
  unlimitedAttempts?: boolean;
  attemptAggregation: AttemptAggregation;
  fields: RubricField[];
  options: McOption[];
  rationale?: string;
  allowCopy?: AllowCopySettings;
  configuration: QuestionConfigurationDocument | null;
}

export interface NewQuestionDraftDefaults {
  defaultOpenWeights: DimensionWeights;
  defaultMcWeights: DimensionWeights;
  defaultConversationWeights: DimensionWeights;
  defaultPromptFields: Array<{
    key?: string;
    label: string;
    description: string;
    kind: FieldKind;
    target: number;
    weight: number;
    dimension: FieldDimension;
    guidance?: string;
  }>;
}

// ---------------------------------------------------------------------------
// Client-only identities and small pure helpers
// ---------------------------------------------------------------------------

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



/** The editable shape of stored Rubric Fields; a legacy tag reads as plain words. */
export function editableFieldsFrom(fields: readonly RubricField[]): EditableField[] {
  return fields.map((field) => ({
    key: field.key,
    clientId: field.key,
    label: field.label,
    description: field.description,
    kind: field.kind,
    target: field.target,
    weight: field.weight,
    dimension: field.dimension,
    guidance: field.guidance ?? "",
    behaviour: field.behaviour ?? "",
  }));
}

// ---------------------------------------------------------------------------
// Load
// ---------------------------------------------------------------------------

/** Editable options from any stored option shape; the label is the client identity. */
function editableOptionsFrom(
  options: readonly { label: string; text: string; isCorrect: boolean }[],
): EditableOption[] {
  return options.map((option) => ({
    clientId: option.label,
    label: option.label,
    text: option.text,
    isCorrect: option.isCorrect,
  }));
}

/** The default Single prompt rubric fields as editable draft rows. */
function defaultPromptDraftFields(defaults: NewQuestionDraftDefaults): EditableField[] {
  return defaults.defaultPromptFields.map((field) => ({
    ...field,
    guidance: field.guidance ?? "",
    clientId: field.key ?? nextClientId("field"),
  }));
}

/** A new Ordering draft's default set of empty item rows (#401). */
function defaultOrderingDraftItems(): EditableOrderingItem[] {
  return Array.from({ length: DEFAULT_ORDERING_ITEM_COUNT }, () => ({
    clientId: nextClientId("ordering-item"),
    text: "",
  }));
}

/** A readable default title from an imported file's source Question key. */
export function questionTitleFromKey(key: string): string {
  const words = key.split(/[-_]+/).filter(Boolean).join(" ");
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : key;
}

/** Loads the workbench's authored draft from its saved Question read model. */
export function questionDraftFromQuestion(
  question: QuestionDraftQuestionSource,
  options: { approvedModels: string[] },
): QuestionDraft {
  const configuration = question.configuration;
  return {
    type: question.type,
    title: question.title,
    functionId: question.functionId,
    statement: question.statement,
    desiredAnswer: question.desiredAnswer,
    nRuns: String(question.nRuns),
    materialItems: isAnswerKeyQuestionType(question.type)
      ? []
      : configuration?.materials ?? question.materials,
    materialAssets: question.materialAssets,
    materialAssetUrls: question.materialAssetUrls ?? {},
    capabilities: { ...normaliseCapabilities(question.capabilities) },
    promptInjectionThreshold: String(
      configuration?.guardrails.promptInjection.threshold ?? DEFAULT_GUARDRAIL_POLICY.promptInjection.threshold,
    ),
    taskRelevanceThreshold: String(
      configuration?.guardrails.taskRelevance.threshold ?? DEFAULT_GUARDRAIL_POLICY.taskRelevance.threshold,
    ),
    taskRelevanceScope: configuration?.guardrails.taskRelevance.taskScope?.trim() || question.taskScope,
    guardrailModelId: configuration?.guardrails.modelId ?? null,
    maxAttempts: String(question.maxAttempts),
    unlimitedAttempts: question.unlimitedAttempts === true,
    attemptAggregation: question.attemptAggregation,
    modelId: configuration?.harness.model.id ?? options.approvedModels[0] ?? "",
    temperature: String(configuration?.harness.model.temperature ?? 0),
    topP: configuration?.harness.model.topP === undefined ? "" : String(configuration.harness.model.topP),
    reasoningEffort: configuration?.harness.model.reasoningEffort ?? DEFAULT_REASONING_EFFORT,
    agentName: configuration?.agent.name ?? "Agent Under Test",
    agentDescription: configuration?.agent.description ?? "",
    systemPrompt: configuration?.harness.systemPrompt ?? "",
    limits: limitsFormState(configuration?.harness.limits),
    goalTouched: false,
    fileCreation: {
      ...(configuration?.fileCreation ?? DEFAULT_FILE_CREATION),
      formats: [...(configuration?.fileCreation?.formats ?? [])],
    },
    weights: { ...question.dimensionWeights },
    fields: editableFieldsFrom(question.fields),
    options: editableOptionsFrom(question.options),
    orderingItems:
      question.type === "ordering"
        ? question.options.map((option) => ({ clientId: nextClientId("ordering-item"), text: option.text }))
        : [],
    rationale: question.rationale ?? "",
    allowCopy: resolveAllowCopy(question),
    referencePrompt: referencePromptFromConfiguration(configuration),
    referencePromptAttachments: configuration?.referencePromptAttachments ?? [],
    referenceTurns: (configuration?.referenceConversation?.turns ?? []).map((turn) => ({
      id: nextReferenceTurnId(),
      input: turn.input,
      attachments: turn.attachments ?? [],
    })),
  };
}

/** A fresh New question draft from the page's type defaults. */
export function questionDraftFromNewQuestion(defaults: NewQuestionDraftDefaults): QuestionDraft {
  return {
    type: "open_ended",
    title: "",
    functionId: null,
    statement: "",
    desiredAnswer: "",
    nRuns: "1",
    materialItems: [],
    materialAssets: [],
    materialAssetUrls: {},
    capabilities: { ...DEFAULT_CAPABILITIES },
    promptInjectionThreshold: String(DEFAULT_GUARDRAIL_POLICY.promptInjection.threshold),
    taskRelevanceThreshold: String(DEFAULT_GUARDRAIL_POLICY.taskRelevance.threshold),
    taskRelevanceScope: "",
    guardrailModelId: null,
    maxAttempts: String(DEFAULT_ATTEMPT_POLICY.maxAttempts),
    unlimitedAttempts: false,
    attemptAggregation: DEFAULT_ATTEMPT_POLICY.attemptAggregation,
    modelId: "",
    temperature: String(DEFAULT_HARNESS_TEMPERATURE),
    topP: "",
    reasoningEffort: DEFAULT_REASONING_EFFORT,
    agentName: "Agent Under Test",
    agentDescription: "",
    systemPrompt: "",
    limits: limitsFormState(undefined),
    goalTouched: false,
    fileCreation: { ...DEFAULT_FILE_CREATION, formats: [...DEFAULT_FILE_CREATION.formats] },
    weights: { ...defaults.defaultOpenWeights },
    fields: defaultPromptDraftFields(defaults),
    options: ["A", "B", "C", "D"].map((label, index) => ({
      clientId: nextClientId("option"),
      label,
      text: "",
      isCorrect: index === 0,
    })),
    orderingItems: [],
    rationale: "",
    allowCopy: { ...DEFAULT_ALLOW_COPY },
    referencePrompt: "",
    referencePromptAttachments: [],
    referenceTurns: [],
  };
}

/** The type-change reset New question uses (a Question's Type is fixed after creation). */
export function changeQuestionDraftType(
  draft: QuestionDraft,
  next: QuestionType,
  defaults: NewQuestionDraftDefaults,
): QuestionDraft {
  const weights = isAnswerKeyQuestionType(next)
    ? { ...defaults.defaultMcWeights }
    : next === "open_ended"
      ? { ...defaults.defaultOpenWeights }
      : { ...defaults.defaultConversationWeights };
  const fields = next === "open_ended" ? defaultPromptDraftFields(defaults) : [];
  // An Ordering draft starts with a default set of empty items; another type
  // keeps no stale item list.
  const orderingItems =
    next === "ordering" ? (draft.orderingItems.length > 0 ? draft.orderingItems : defaultOrderingDraftItems()) : [];
  return { ...draft, type: next, weights, fields, orderingItems };
}

// ---------------------------------------------------------------------------
// Imported-configuration application
// ---------------------------------------------------------------------------

/** The Agent-side values an imported configuration restores. */
export interface ImportedAgentConfiguration {
  modelId: string;
  temperature: string;
  topP: string;
  reasoningEffort: string;
  systemPrompt: string;
  agentName: string;
  agentDescription: string;
  limits: HarnessLimits;
  /** Whether the imported configuration records an explicit Target token usage. */
  goalTouched: boolean;
  guardrailModelId: string | null;
  promptInjectionThreshold: string;
  taskRelevanceThreshold: string;
  /** The authored task-relevance statement, or the derived Task Scope fallback. */
  taskRelevanceScope: string;
  materials: MaterialItem[];
  testCases: { id: string; label: string; input: string; referenceAnswer: string; isLiveCase: boolean }[];
  /** The one Reference prompt the editor authors (T-20261214-001). */
  referencePrompt: string;
  /** Reference-only attachments on the Single prompt's Reference prompt (#410). */
  referencePromptAttachments: ReferenceTurnAttachment[];
  referenceTurns: { input: string; attachments?: ReferenceTurnAttachment[] }[];
  /** Files in the deliverable capability (#324). */
  fileCreation: FileCreationPolicy;
}

/** Every editor value one imported configuration snapshot seeds. */
export interface ImportedConfigurationValues {
  statement: string;
  nRuns: string;
  weights: DimensionWeights;
  capabilities: QuestionCapabilities;
  maxAttempts: string;
  unlimitedAttempts: boolean;
  attemptAggregation: AttemptAggregation;
  fields: EditableField[];
  options: EditableOption[];
  /** Ordering only: the imported authored item list (the answer key, #401). */
  orderingItems: EditableOrderingItem[];
  /** Answer-key only: the optional examinee-facing rationale (#326). */
  rationale: string;
  /** The Material Items the snapshot carries (top-level for an answer-key Question). */
  materials: MaterialItem[];
  /** The imported Allow copying settings (#389); historical files default on. */
  allowCopy: AllowCopySettings;
  /** Null for an answer-key Question. */
  agent: ImportedAgentConfiguration | null;
}

/**
 * Maps a parsed file's snapshot to the draft values, faithfully: a saved value is
 * reproduced even when the current workbench would normalise it differently on
 * save, so the draft matches the file the Admin reviewed.
 */
export function importedConfigurationValues(
  snapshot: QuestionConfigurationSnapshot,
  options: { taskScopeFallback: string },
): ImportedConfigurationValues {
  const { shell } = snapshot;
  const configuration = snapshot.configuration;
  return {
    statement: shell.statement,
    // Question-level time-limit authoring is retired (#341): the stored shell
    // value stays readable in the snapshot, but importing never surfaces or
    // rewrites it through the editor.
    nRuns: String(shell.nRuns),
    weights: { ...shell.dimensionWeights },
    capabilities: { ...shell.capabilities },
    maxAttempts: String(shell.maxAttempts),
    unlimitedAttempts: shell.unlimitedAttempts === true,
    attemptAggregation: shell.attemptAggregation,
    fields: editableFieldsFrom(shell.fields),
    options: editableOptionsFrom(shell.options),
    orderingItems:
      shell.type === "ordering"
        ? shell.options.map((option) => ({ clientId: `ordering-item-${option.id}`, text: option.text }))
        : [],
    rationale: shell.rationale ?? "",
    // An answer-key snapshot carries no Materials (#421, ADR-0082); a weighted
    // one carries them in the document.
    materials: configuration === null ? [] : [...configuration.materials],
    allowCopy: resolveAllowCopy(shell),
    agent:
      configuration === null
        ? null
        : {
            modelId: configuration.harness.model.id,
            temperature: String(configuration.harness.model.temperature),
            topP:
              configuration.harness.model.topP === undefined
                ? ""
                : String(configuration.harness.model.topP),
            reasoningEffort: configuration.harness.model.reasoningEffort ?? DEFAULT_REASONING_EFFORT,
            systemPrompt: configuration.harness.systemPrompt ?? "",
            agentName: configuration.agent.name,
            agentDescription: configuration.agent.description,
            limits: limitsFormState(configuration.harness.limits),
            goalTouched: configuration.harness.limits.goalSessionTokens !== undefined,
            guardrailModelId: configuration.guardrails.modelId ?? null,
            promptInjectionThreshold: String(configuration.guardrails.promptInjection.threshold),
            taskRelevanceThreshold: String(configuration.guardrails.taskRelevance.threshold),
            taskRelevanceScope:
              configuration.guardrails.taskRelevance.taskScope?.trim() || options.taskScopeFallback,
            materials: configuration.materials,
            testCases: configuration.testCases,
            referencePrompt: referencePromptFromConfiguration(configuration),
            referencePromptAttachments: configuration.referencePromptAttachments ?? [],
            referenceTurns: (configuration.referenceConversation?.turns ?? []).map((turn) => ({
              input: turn.input,
              ...((turn.attachments?.length ?? 0) > 0 ? { attachments: turn.attachments } : {}),
            })),
            fileCreation: configuration.fileCreation ?? { ...DEFAULT_FILE_CREATION },
          },
  };
}

/**
 * Replaces the editor values with an imported snapshot as an **unsaved draft**:
 * no request is made and Save/Create remains the only writer. Display metadata
 * the snapshot does not carry (Title, Function, Expected output) is not touched
 * unless `applyType`/`applyTitle` are requested by the New question form.
 */
export function applyImportedConfiguration(
  draft: QuestionDraft,
  snapshot: QuestionConfigurationSnapshot,
  options: {
    taskScopeFallback: string;
    /** The New question form adopts the file's type and rationale; the workbench keeps its fixed Type. */
    applyType?: boolean;
    applyRationale?: boolean;
    /** New question keeps its A–D defaults when a Single prompt/Conversation file carries no options. */
    preserveOptionsOnEmpty?: boolean;
  },
): QuestionDraft {
  const values = importedConfigurationValues(snapshot, {
    taskScopeFallback: options.taskScopeFallback,
  });
  const next: QuestionDraft = {
    ...draft,
    ...(options.applyType === true ? { type: snapshot.shell.type } : {}),
    statement: values.statement,
    nRuns: values.nRuns,
    weights: values.weights,
    capabilities: { ...values.capabilities },
    maxAttempts: values.maxAttempts,
    unlimitedAttempts: values.unlimitedAttempts,
    attemptAggregation: values.attemptAggregation,
    fields: values.fields,
    ...(options.preserveOptionsOnEmpty === true && values.options.length === 0
      ? {}
      : { options: values.options }),
    // Ordering items and the answer-key Rationale round-trip through every import
    // (#401); an answer-key file carries no Materials (#421, ADR-0082).
    orderingItems: values.orderingItems,
    rationale: values.rationale,
    materialItems: values.materials,
    allowCopy: { ...values.allowCopy },
  };
  if (values.agent === null) return next;
  return {
    ...next,
    modelId: values.agent.modelId,
    temperature: values.agent.temperature,
    topP: values.agent.topP,
    reasoningEffort: values.agent.reasoningEffort,
    systemPrompt: values.agent.systemPrompt,
    fileCreation: {
      ...values.agent.fileCreation,
      formats: [...values.agent.fileCreation.formats],
    },
    agentName: values.agent.agentName,
    agentDescription: values.agent.agentDescription,
    limits: values.agent.limits,
    goalTouched: values.agent.goalTouched,
    guardrailModelId: values.agent.guardrailModelId,
    promptInjectionThreshold: values.agent.promptInjectionThreshold,
    taskRelevanceThreshold: values.agent.taskRelevanceThreshold,
    taskRelevanceScope: values.agent.taskRelevanceScope,
    materialItems: values.agent.materials,
    referencePrompt: values.agent.referencePrompt,
    referencePromptAttachments: values.agent.referencePromptAttachments.map((attachment) => ({ ...attachment })),
    referenceTurns: values.agent.referenceTurns.map((turn) => ({
      id: nextReferenceTurnId(),
      input: turn.input,
      attachments: turn.attachments ?? [],
    })),
  };
}

// ---------------------------------------------------------------------------
// Edit helpers (all pure; callers set the returned draft)
// ---------------------------------------------------------------------------

export function addQuestionDraftMaterialAsset(
  draft: QuestionDraft,
  asset: QuestionAssetRecord,
  downloadUrl?: string,
): QuestionDraft {
  return {
    ...draft,
    materialAssets: [...draft.materialAssets, asset],
    materialAssetUrls: downloadUrl
      ? { ...draft.materialAssetUrls, [asset.id]: downloadUrl }
      : draft.materialAssetUrls,
  };
}

export function updateEditableField(
  draft: QuestionDraft,
  index: number,
  patch: Partial<EditableField>,
): QuestionDraft {
  return {
    ...draft,
    fields: draft.fields.map((field, fieldIndex) => {
      if (fieldIndex !== index) return field;
      const next = { ...field, ...patch };
      // A Yes/No field has no meaningful target; switching it keeps the stored
      // shape at 1 while count fields retain their numeric target (#121).
      return { ...next, target: normaliseFieldTarget(next.kind, next.target) };
    }),
  };
}

export function addEditableField(draft: QuestionDraft, dimension: FieldDimension): QuestionDraft {
  return {
    ...draft,
    fields: [
      ...draft.fields,
      {
        clientId: nextClientId("field"),
        label: dimension === "prompt" ? "New prompt element" : "New output metric",
        description: "",
        kind: DEFAULT_FIELD_KIND_BY_DIMENSION[dimension],
        target: defaultFieldTarget(DEFAULT_FIELD_KIND_BY_DIMENSION[dimension]),
        weight: 1,
        dimension,
        guidance: "",
        behaviour: "",
      },
    ],
  };
}

/**
 * **Add default rubrics** (#390): adds only the default five Conversation
 * Prompting rubrics that are missing, never overwriting an existing row (matched
 * by its stable default key). No-op when all five are present.
 */
export function addDefaultConversationRubrics(draft: QuestionDraft): QuestionDraft {
  if (draft.type !== "conversation") return draft;
  const existingKeys = new Set(draft.fields.filter((field) => field.dimension === "prompt").map((field) => field.key));
  if (fixedConversationFields().every((field) => existingKeys.has(field.key))) return draft;
  const rebuilt = addMissingDefaultConversationRubrics(
    draft.fields.map((field) => ({
      ...field,
      key: field.key ?? "",
      behaviour: (field.behaviour ?? null) as AuthoredFieldBehaviour | null,
    })),
  );
  // Keep client-only identities for the rows that already existed; new default
  // rows get a fresh identity so the keyed reorder list never collides.
  const existingByKey = new Map(
    draft.fields
      .filter((field): field is EditableField & { key: string } => typeof field.key === "string")
      .map((field) => [field.key, field.clientId ?? field.key]),
  );
  return {
    ...draft,
    fields: rebuilt.map((field) => ({
      ...field,
      clientId: existingByKey.get(field.key) ?? nextClientId("field"),
      guidance: field.guidance ?? "",
      behaviour: field.behaviour ?? "",
    })),
  };
}

export function removeEditableField(draft: QuestionDraft, index: number): QuestionDraft {
  return { ...draft, fields: draft.fields.filter((_, fieldIndex) => fieldIndex !== index) };
}

/** Reorder one authored field to another position (Deliverable drag, #320). */
export function moveEditableField(draft: QuestionDraft, from: number, to: number): QuestionDraft {
  if (from === to || from < 0 || to < 0 || from >= draft.fields.length || to >= draft.fields.length) return draft;
  const next = [...draft.fields];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return { ...draft, fields: next };
}

export function updateEditableOption(
  draft: QuestionDraft,
  index: number,
  patch: Partial<EditableOption>,
): QuestionDraft {
  return {
    ...draft,
    options: draft.options.map((option, optionIndex) =>
      optionIndex === index ? { ...option, ...patch } : option,
    ),
  };
}

/** Options are auto-lettered A, B, C…: a separate Label input is retired (#326). */
function relabelOptions(list: EditableOption[]): EditableOption[] {
  return list.map((option, index) => ({ ...option, label: String.fromCharCode(65 + index) }));
}

export function addEditableOption(draft: QuestionDraft): QuestionDraft {
  return {
    ...draft,
    options: relabelOptions([
      ...draft.options,
      { clientId: nextClientId("option"), label: "", text: "", isCorrect: false },
    ]),
  };
}

export function removeEditableOption(draft: QuestionDraft, index: number): QuestionDraft {
  return {
    ...draft,
    options: relabelOptions(draft.options.filter((_, optionIndex) => optionIndex !== index)),
  };
}

/** Grip drag / keyboard reorder: the correct flag travels with its option and the
 *  list re-letters on drop (T-20261214-001 round 3). */
export function moveEditableOption(draft: QuestionDraft, from: number, to: number): QuestionDraft {
  if (from === to || from < 0 || to < 0 || from >= draft.options.length || to >= draft.options.length) return draft;
  const next = [...draft.options];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return { ...draft, options: relabelOptions(next) };
}

/** Edit one Ordering item's text; the position (not a flag) is the answer key (#401). */
export function updateEditableOrderingItem(
  draft: QuestionDraft,
  index: number,
  text: string,
): QuestionDraft {
  return {
    ...draft,
    orderingItems: draft.orderingItems.map((item, itemIndex) =>
      itemIndex === index ? { ...item, text } : item,
    ),
  };
}

export function addEditableOrderingItem(draft: QuestionDraft): QuestionDraft {
  return {
    ...draft,
    orderingItems: [...draft.orderingItems, { clientId: nextClientId("ordering-item"), text: "" }],
  };
}

export function removeEditableOrderingItem(draft: QuestionDraft, index: number): QuestionDraft {
  return {
    ...draft,
    orderingItems: draft.orderingItems.filter((_, itemIndex) => itemIndex !== index),
  };
}

/** Grip drag / keyboard reorder: the authored order is the Ordering answer key. */
export function moveEditableOrderingItem(draft: QuestionDraft, from: number, to: number): QuestionDraft {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= draft.orderingItems.length ||
    to >= draft.orderingItems.length
  ) {
    return draft;
  }
  const next = [...draft.orderingItems];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return { ...draft, orderingItems: next };
}

export function updateEditableTurn(
  draft: QuestionDraft,
  index: number,
  patch: Partial<Omit<EditableTurn, "id">>,
): QuestionDraft {
  return {
    ...draft,
    referenceTurns: draft.referenceTurns.map((turn, turnIndex) =>
      turnIndex === index ? { ...turn, ...patch } : turn,
    ),
  };
}

export function addEditableTurn(draft: QuestionDraft): QuestionDraft {
  return {
    ...draft,
    referenceTurns: [...draft.referenceTurns, { id: nextReferenceTurnId(), input: "", attachments: [] }],
  };
}

/** Add or remove one reference-only attachment on a Turn (#391). */
export function addEditableTurnAttachment(
  draft: QuestionDraft,
  turnIndex: number,
  attachment: ReferenceTurnAttachment,
): QuestionDraft {
  return {
    ...draft,
    referenceTurns: draft.referenceTurns.map((turn, index) =>
      index === turnIndex && !turn.attachments.some((existing) => existing.id === attachment.id)
        ? { ...turn, attachments: [...turn.attachments, attachment] }
        : turn,
    ),
  };
}

export function removeEditableTurnAttachment(
  draft: QuestionDraft,
  turnIndex: number,
  attachmentId: string,
): QuestionDraft {
  return {
    ...draft,
    referenceTurns: draft.referenceTurns.map((turn, index) =>
      index === turnIndex
        ? { ...turn, attachments: turn.attachments.filter((existing) => existing.id !== attachmentId) }
        : turn,
    ),
  };
}

/** Add or remove one reference-only attachment on the Single prompt's Reference prompt (#410). */
export function addEditablePromptAttachment(
  draft: QuestionDraft,
  attachment: ReferenceTurnAttachment,
): QuestionDraft {
  return {
    ...draft,
    referencePromptAttachments: draft.referencePromptAttachments.some((existing) => existing.id === attachment.id)
      ? draft.referencePromptAttachments
      : [...draft.referencePromptAttachments, attachment],
  };
}

export function removeEditablePromptAttachment(draft: QuestionDraft, attachmentId: string): QuestionDraft {
  return {
    ...draft,
    referencePromptAttachments: draft.referencePromptAttachments.filter((existing) => existing.id !== attachmentId),
  };
}

export function moveEditableTurn(draft: QuestionDraft, from: number, to: number): QuestionDraft {
  if (from === to || from < 0 || to < 0 || from >= draft.referenceTurns.length || to >= draft.referenceTurns.length) {
    return draft;
  }
  const next = [...draft.referenceTurns];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return { ...draft, referenceTurns: next };
}

export function removeEditableTurn(draft: QuestionDraft, index: number): QuestionDraft {
  return { ...draft, referenceTurns: draft.referenceTurns.filter((_, turnIndex) => turnIndex !== index) };
}

/** The Scoring tab's Token Efficiency edit: marks the goal explicitly touched. */
export function setQuestionDraftGoal(draft: QuestionDraft, value: string): QuestionDraft {
  return {
    ...draft,
    goalTouched: true,
    limits: { ...draft.limits, goalSessionTokens: positiveWholeInput(value) },
  };
}

/** **Reset to defaults** in the Agent tab's Limits section (#144). */
export function resetQuestionDraftLimits(draft: QuestionDraft): QuestionDraft {
  return { ...draft, limits: limitsResetFormState(draft.limits) };
}

// ---------------------------------------------------------------------------
// Derived read values
// ---------------------------------------------------------------------------

export interface QuestionDraftDerived {
  materialContext: MaterialIdentifierContext;
  templateChips: string[];
  systemPromptContract: ReturnType<typeof conversationTemplateContract>;
  systemPromptError: string | null;
  templateValues: Record<string, string>;
  renderedSystemPrompt: string;
  resolvedGoalTokens: number;
}

/** Everything a surface derives from the draft, from the shared contracts. */
export function questionDraftDerived(draft: QuestionDraft): QuestionDraftDerived {
  const materialContext = materialIdentifierContext(draft.materialItems);
  const systemPromptContract = conversationTemplateContract(draft.systemPrompt, materialContext);
  const templateValues = conversationTemplateValues(draft.statement, draft.materialItems, draft.materialAssets);
  return {
    materialContext,
    templateChips: conversationTemplateVariables(materialContext),
    systemPromptContract,
    systemPromptError: conversationTemplateError(systemPromptContract),
    templateValues,
    renderedSystemPrompt: renderConversationSystemPrompt(draft.systemPrompt, templateValues),
    resolvedGoalTokens: resolveTokenGoals(draft.limits).goalSessionTokens,
  };
}

/** One signature of every authored value, so Import can tell whether a draft is dirty. */
export function questionDraftSignature(draft: QuestionDraft): string {
  return stableStringify({
    title: draft.title,
    functionId: draft.functionId,
    statement: draft.statement,
    desiredAnswer: draft.desiredAnswer,
    nRuns: draft.nRuns,
    materialItems: draft.materialItems,
    capabilities: draft.capabilities,
    promptInjectionThreshold: draft.promptInjectionThreshold,
    taskRelevanceThreshold: draft.taskRelevanceThreshold,
    taskRelevanceScope: draft.taskRelevanceScope,
    guardrailModelId: draft.guardrailModelId,
    maxAttempts: draft.maxAttempts,
    unlimitedAttempts: draft.unlimitedAttempts,
    attemptAggregation: draft.attemptAggregation,
    modelId: draft.modelId,
    temperature: draft.temperature,
    topP: draft.topP,
    reasoningEffort: draft.reasoningEffort,
    agentName: draft.agentName,
    agentDescription: draft.agentDescription,
    systemPrompt: draft.systemPrompt,
    limits: draft.limits,
    goalTouched: draft.goalTouched,
    fileCreation: draft.fileCreation,
    weights: draft.weights,
    fields: draft.fields,
    options: draft.options,
    orderingItems: draft.orderingItems,
    rationale: draft.rationale,
    allowCopy: draft.allowCopy,
    referencePrompt: draft.referencePrompt,
    referencePromptAttachments: draft.referencePromptAttachments,
    referenceTurns: draft.referenceTurns,
  });
}

// ---------------------------------------------------------------------------
// Validation and payloads
// ---------------------------------------------------------------------------

export interface QuestionDraftSaveContext {
  approvedModels: string[];
  /** The derived Task Scope the relevance statement is compared against. */
  taskScope: string;
  storedConfiguration: QuestionConfigurationDocument | null;
  archived: boolean;
}

export interface QuestionDraftSavePayload {
  question: Record<string, unknown>;
  configuration: QuestionConfigurationDocument | null;
}

export type QuestionDraftSaveResult =
  | { ok: true; payload: QuestionDraftSavePayload }
  | { ok: false; error: string };

function clampThreshold(value: string, fallback: number): number {
  return Math.min(1, Math.max(0.05, Number(value) || fallback));
}

function nRunsPayload(draft: QuestionDraft): number {
  return Math.max(1, Math.min(5, Math.round(Number(draft.nRuns) || 1)));
}

function editableFieldCore(field: EditableField): Record<string, unknown> {
  return {
    label: field.label,
    description: field.description,
    kind: field.kind,
    target: normaliseFieldTarget(field.kind, Number(field.target) || 0),
    weight: Number(field.weight) || 1,
    dimension: field.dimension,
    // The Behaviour tag is authored on any Rubric Field (#390); blank keeps the
    // historical mapping fallback instead of storing a value.
    ...((field.behaviour ?? "").trim() !== ""
      ? { behaviour: (field.behaviour ?? "").trim() }
      : {}),
  };
}

function shellFieldsForSave(draft: QuestionDraft): Record<string, unknown>[] {
  if (!isWeightedQuestionType(draft.type)) return [];
  return draft.fields.map((field) => ({
    key: field.key,
    ...editableFieldCore(field),
    // The retired Applies-to declaration (#164) and the retired source reference
    // are never authored: every configured field is required.
    guidance:
      draft.type === "conversation" && (field.guidance ?? "").trim() !== ""
        ? (field.guidance ?? "").trim()
        : null,
  }));
}

function shellFieldsForCreate(draft: QuestionDraft): Record<string, unknown>[] {
  if (!isWeightedQuestionType(draft.type)) return [];
  return draft.fields.map((field) => ({
    ...(field.key !== undefined ? { key: field.key } : {}),
    ...editableFieldCore(field),
    ...((field.guidance ?? "").trim() !== "" ? { guidance: (field.guidance ?? "").trim() } : {}),
  }));
}

/**
 * The shell option rows: Multiple choice answer options, or the Ordering items
 * in authored (answer-key) order. An Ordering item stores its position as the
 * label and carries no correctness flag (#401).
 */
function optionsPayload(draft: QuestionDraft): { label: string; text: string; isCorrect: boolean }[] | undefined {
  if (draft.type === "multiple_choice") {
    return draft.options.map((option) => ({ label: option.label, text: option.text, isCorrect: option.isCorrect }));
  }
  if (draft.type === "ordering") {
    return draft.orderingItems.map((item, index) => ({
      label: String(index + 1),
      text: item.text,
      isCorrect: false,
    }));
  }
  return undefined;
}

function weightsPayload(weights: DimensionWeights): Record<string, number> {
  return Object.fromEntries(Object.entries(weights).map(([key, value]) => [key, Number(value) || 0]));
}

/** Builds the raw configuration document the shared normaliser owns. */
function rawConfigurationPayload(draft: QuestionDraft, context: QuestionDraftSaveContext): unknown {
  if (isAnswerKeyQuestionType(draft.type)) return null;
  const templateVariables = deriveTemplateVariables(draft.systemPrompt);
  const parsedTemperature = Number(draft.temperature);
  const model: { id: string; temperature: number; topP?: number; reasoningEffort?: string } = {
    id: draft.modelId,
    temperature:
      draft.temperature.trim() === "" || !Number.isFinite(parsedTemperature)
        ? DEFAULT_HARNESS_TEMPERATURE
        : parsedTemperature,
  };
  if (draft.type === "conversation" && draft.topP.trim() !== "") model.topP = Number(draft.topP);
  // Reasoning effort (ticket #364): a stored value is preserved; a new Question
  // authors the documented low default; a pre-change document that never recorded
  // one keeps absence on a no-op save so no configuration version is appended.
  const reasoningEffort = draft.reasoningEffort.trim();
  const storedReasoningEffort = context.storedConfiguration?.harness.model.reasoningEffort;
  if (
    reasoningEffort !== "" &&
    (context.storedConfiguration == null ||
      storedReasoningEffort !== undefined ||
      reasoningEffort !== DEFAULT_REASONING_EFFORT)
  ) {
    model.reasoningEffort = reasoningEffort;
  }
  const savedLimits = limitsSavePayload(
    draft.limits,
    context.storedConfiguration?.harness.limits,
    draft.goalTouched,
  );
  return {
    harness: {
      version: context.storedConfiguration?.harness.version ?? 1,
      systemPrompt: draft.systemPrompt.trim() === "" ? null : draft.systemPrompt,
      templateVariables,
      model,
      // Legacy Harness Profile field: `capabilities.skills` is the whitelist
      // (ADR-0035), so the harness copy is left as stored and never authored here.
      skills: context.storedConfiguration?.harness.skills ?? [],
      limits: savedLimits,
    },
    agent: { name: draft.agentName, description: draft.agentDescription },
    guardrails: alwaysOnGuardrailPolicy({
      modelId: draft.guardrailModelId,
      promptInjection: {
        enabled: true,
        threshold: clampThreshold(
          draft.promptInjectionThreshold,
          DEFAULT_GUARDRAIL_POLICY.promptInjection.threshold,
        ),
      },
      taskRelevance: {
        enabled: true,
        action: "block",
        threshold: clampThreshold(
          draft.taskRelevanceThreshold,
          DEFAULT_GUARDRAIL_POLICY.taskRelevance.threshold,
        ),
        // A blank statement never reaches this build; one equal to the derived
        // Task Scope saves as null so a later statement/Material edit updates it.
        taskScope:
          draft.taskRelevanceScope.trim() === "" ||
          draft.taskRelevanceScope.trim() === context.taskScope.trim()
            ? null
            : draft.taskRelevanceScope.trim(),
      },
    }),
    egress: { ...DEFAULT_EGRESS_POLICY },
    materials: draft.materialItems,
    ...(draft.type === "open_ended"
      ? {
          referencePrompt: draft.referencePrompt.trim(),
          ...(draft.referencePromptAttachments.length > 0
            ? { referencePromptAttachments: draft.referencePromptAttachments }
            : {}),
        }
      : {}),
    testCases:
      draft.type === "open_ended"
        ? draft.referencePrompt.trim() === ""
          ? []
          : [
              {
                id: "reference-prompt",
                label: "Reference prompt",
                input: "",
                referenceAnswer: draft.referencePrompt.trim(),
                isLiveCase: true,
              },
            ]
        : [],
    fileCreation: { enabled: draft.fileCreation.enabled, formats: [...draft.fileCreation.formats] },
    referenceConversation:
      draft.type === "conversation" && draft.referenceTurns.some((turn) => turn.input.trim() !== "")
        ? {
            turns: draft.referenceTurns
              .filter((turn) => turn.input.trim() !== "")
              .map((turn) => ({
                input: turn.input,
                ...(turn.attachments.length > 0 ? { attachments: turn.attachments } : {}),
              })),
          }
        : null,
  };
}

/** The shell fields both authoring entry points send; the caller adds its own identity. */
function shellBasePayload(draft: QuestionDraft): Record<string, unknown> {
  return {
    title: draft.title,
    statement: draft.statement,
    desiredAnswer: draft.desiredAnswer,
    // The Assessment owns the time limit (#341); the Question's stored value is
    // preserved by the save path and is no longer authored or sent here.
    nRuns: nRunsPayload(draft),
    dimensionWeights: weightsPayload(draft.weights),
    options: optionsPayload(draft),
    rationale: isAnswerKeyQuestionType(draft.type) ? draft.rationale.trim() : "",
    allowCopy: resolveAllowCopy(draft),
    // Branching is always available (#181): the draft normalises it on so a save
    // cannot switch editing or retrying an earlier Turn off.
    capabilities: { ...draft.capabilities, branching: true },
    maxAttempts: clampMaxAttempts(Number(draft.maxAttempts)),
    unlimitedAttempts: draft.unlimitedAttempts,
    attemptAggregation: draft.attemptAggregation,
  };
}

/**
 * Validates the draft with the shared contracts and builds the one workbench save
 * body (shell + configuration). An answer-key draft sends no Materials (#421,
 * ADR-0082). Invalid configuration returns the server's normaliser message beside
 * the save bar.
 */
export function questionDraftSavePayload(
  draft: QuestionDraft,
  context: QuestionDraftSaveContext,
): QuestionDraftSaveResult {
  // The authored task-relevance statement is required (#181): refuse beside the
  // save actions before anything is sent when it is blank.
  const scopeError = draft.type === "conversation" ? taskRelevanceScopeError(draft.taskRelevanceScope) : null;
  if (scopeError !== null) return { ok: false, error: scopeError };
  // The client half of the goal/limit rule (#144): the same shared predicate the
  // API and Ready gate use, so an unreachable target is refused before posting.
  const savedLimits = limitsSavePayload(
    draft.limits,
    context.storedConfiguration?.harness.limits,
    draft.goalTouched,
  );
  const limitsViolation = tokenGoalViolationOf(savedLimits);
  if (limitsViolation !== null) return { ok: false, error: limitsViolation.message };

  const rawConfiguration = rawConfigurationPayload(draft, context);
  const normalised = normaliseQuestionConfiguration(rawConfiguration, {
    type: draft.type,
    approvedModels: context.approvedModels,
  });
  if (!normalised.ok) return { ok: false, error: normalised.error };

  const question: Record<string, unknown> = {
    ...shellBasePayload(draft),
    functionId: draft.functionId,
    type: draft.type,
    fields: shellFieldsForSave(draft),
    archived: context.archived,
  };
  return {
    ok: true,
    payload: {
      question,
      configuration: normalised.value,
    },
  };
}

/** The New question Create body (the shell only; an imported file rides beside it). */
export function questionDraftCreatePayload(draft: QuestionDraft): Record<string, unknown> {
  return {
    ...shellBasePayload(draft),
    // Function-free (#325): delivery membership lives on the Assessment.
    functionId: null,
    type: draft.type,
    fields: shellFieldsForCreate(draft),
  };
}
