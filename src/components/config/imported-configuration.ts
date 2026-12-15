/**
 * The editor values an imported configuration file seeds (#209).
 *
 * Import config parses the file with the shared contract and hands its snapshot to
 * the workbench as an **unsaved draft**. This pure mapping is the seam between the
 * saved document and the draft's editable values: extracting it from the React
 * hook keeps the whole file→editor round trip testable, so a value the file
 * carries cannot be silently dropped by the loader.
 *
 * Display metadata the snapshot does not carry (Title, Function, Expected output)
 * is deliberately absent: importing a file never rewrites it.
 */

import { limitsFormState, referencePromptFromConfiguration } from "@/lib/question-config";
import { DEFAULT_FILE_CREATION } from "@/lib/types";
import { normaliseSourceRef } from "@/lib/rubric-display";
import type {
  AttemptAggregation,
  ConfigurationTestCase,
  DimensionWeights,
  FileCreationPolicy,
  HarnessLimits,
  MaterialItem,
  QuestionCapabilities,
  QuestionConfigurationSnapshot,
  RubricField,
} from "@/lib/types";
import type { EditableField, EditableOption } from "@/components/config/scoring/types";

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
    sourceRef: normaliseSourceRef(field.sourceRef) ?? "",
    guidance: field.guidance ?? "",
  }));
}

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
  testCases: ConfigurationTestCase[];
  /** The one Reference prompt the editor authors (T-20261214-001). */
  referencePrompt: string;
  referenceTurns: { input: string }[];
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
  /** Multiple choice only: the optional examinee-facing rationale (#326). */
  rationale: string;
  /** Null for an answer-key (Multiple Choice) Question. */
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
    options: shell.options.map((option) => ({
      clientId: option.label,
      label: option.label,
      text: option.text,
      isCorrect: option.isCorrect,
    })),
    rationale: shell.rationale ?? "",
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
            reasoningEffort: configuration.harness.model.reasoningEffort ?? "",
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
            referenceTurns: (configuration.referenceConversation?.turns ?? []).map((turn) => ({
              input: turn.input,
            })),
            fileCreation: configuration.fileCreation ?? { ...DEFAULT_FILE_CREATION },
          },
  };
}
