/**
 * The server-facing per-Question configuration facade (ADR-0026, #355).
 *
 * The pure contract — configuration normalisers, canonical configuration/Material
 * forms and default builders — lives in `question-configuration-contract.ts` and is
 * re-exported here. This module supplies the environment defaults (approved Models
 * and default Model) and keeps the SHA-256/fingerprint computation, the runtime
 * `DeveloperMaterial` builder and the server-only helpers.
 */

import { approvedAgentModels, defaultAgentModel } from "./operator-console";
import { conversationJudgeUsageModelId } from "./cost";
import { CONVERSATION_JUDGE_PROTOCOL_VERSION } from "./judge/protocol-v4";
import { sha256, stableStringify } from "./hash";
import { agentMaterialText } from "./material-items";
import {
  canonicalConfigurationDocument,
  canonicalMaterialItems,
  defaultQuestionConfiguration as defaultQuestionConfigurationContract,
  normaliseQuestionConfiguration as normaliseQuestionConfigurationContract,
  type ConfigurationResult,
} from "./question-configuration-contract";
import {
  JUDGE_EXECUTION_TIMING_MS,
  type ConfigurationReferenceConversation,
  type ConfigurationTestCase,
  type ConversationGoldenScript,
  type DeveloperMaterial,
  type DimensionWeights,
  type HarnessProfile,
  type MaterialItem,
  type McOption,
  type QuestionAssetRecord,
  type QuestionCapabilities,
  type QuestionConfigurationDocument,
  type QuestionConfigurationSnapshot,
  type QuestionInstrumentShell,
  type QuestionType,
  type RubricField,
  resolveAllowCopy,
} from "./types";

export type {
  ConfigurationContractContext,
  ConfigurationResult,
  PersistedQuestionConfiguration,
  QuestionConfigurationDefaultsContext,
} from "./question-configuration-contract";
export {
  canonicalConfigurationDocument,
  canonicalMaterialItems,
  deriveTaskScope,
  normaliseEgressPolicy,
  normaliseFileCreation,
  normaliseGuardrailPolicy,
  normaliseMaterialItems,
  normaliseScreeningPolicy,
  upgradeLegacyMaterials,
} from "./question-configuration-contract";

export interface ConfigurationContext {
  type: QuestionType;
  /** Deployment allowlist; a saved model must be on it. */
  approvedModels?: string[];
  /** Default model for a new harness. */
  defaultModel?: string;
}

/** A new Question's starting configuration; server defaults fill the model. */
export function defaultQuestionConfiguration(context: ConfigurationContext): QuestionConfigurationDocument | null {
  return defaultQuestionConfigurationContract({
    type: context.type,
    defaultModel: context.defaultModel ?? defaultAgentModel(),
  });
}

/** The default configuration for a Question Type, used by creation and type changes. */
export function defaultConfigurationFor(
  type: QuestionType,
  options: { defaultModel?: string } = {},
): QuestionConfigurationDocument | null {
  return defaultQuestionConfiguration({ type, defaultModel: options.defaultModel });
}

/** Validates/normalises a raw configuration with the environment's approved Models. */
export function normaliseQuestionConfiguration(
  raw: unknown,
  context: ConfigurationContext,
): ConfigurationResult {
  return normaliseQuestionConfigurationContract(raw, {
    type: context.type,
    approvedModels: context.approvedModels ?? approvedAgentModels(),
  });
}

// ---------------------------------------------------------------------------
// Fingerprints
// ---------------------------------------------------------------------------

/** Instrument shell fields that participate in the fingerprint (display metadata does not). */
function instrumentShell(type: QuestionType, shell: QuestionInstrumentShell) {
  return {
    type,
    statement: shell.statement,
    timeLimitSeconds: shell.timeLimitSeconds,
    nRuns: shell.nRuns,
    dimensionWeights: shell.dimensionWeights,
    capabilities: {
      ...shell.capabilities,
      skills: [...shell.capabilities.skills].sort(),
    },
    // The optional MCQ rationale is an instrument input (#326): editing it
    // appends a version and drops Ready, exactly as an option edit does. Absent
    // for every existing Question, so their fingerprints are unchanged.
    ...(shell.rationale ? { rationale: shell.rationale } : {}),
    // The three Allow copying settings are instrument inputs (#389): an edit
    // appends a configuration version and drops Ready. Historical shells resolve
    // all three on, so the hash includes the resolved shape.
    allowCopy: resolveAllowCopy(shell),
    fields: [...shell.fields]
      .map((field) => ({
        key: field.key,
        label: field.label,
        description: field.description,
        kind: field.kind,
        target: field.target,
        weight: field.weight,
        dimension: field.dimension,
        // The retired Applies-to value (#164) and source reference are never read:
        // a historical snapshot that still carries either hashes exactly as if it
        // did not, so the retired concepts cannot move a fingerprint.
        ...(field.guidance ? { guidance: field.guidance } : {}),
        // The authored Behaviour tag is an instrument input (#385): editing it
        // appends a configuration version and drops Ready. Absent on every
        // historical/untagged field, so existing fingerprints are unchanged.
        ...(field.behaviour ? { behaviour: field.behaviour } : {}),
      }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)),
    options: [...shell.options]
      .map((option) => ({ label: option.label, text: option.text, isCorrect: option.isCorrect }))
      .sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)),
  };
}

/**
 * The canonical document that enters a fingerprint: derived fields are excluded
 * so a save that changes nothing does not invent a new version. `harness.version`
 * is derived from the configuration version and `templateVariables` from the
 * system prompt, so neither belongs in a content hash.
 */
/**
 * The configuration hash: every instrument input, and no display metadata.
 *
 * An answer-key Question has no configuration document, so its Materials are
 * passed separately (#265): they still enter the fingerprint, which is what makes
 * a Materials edit append a version and a pinned Session keep what it began with.
 */
export function computeConfigurationHash(
  shell: QuestionInstrumentShell,
  type: QuestionType,
  configuration: QuestionConfigurationDocument | null,
  assetHashes: Readonly<Record<number, string>> = {},
  answerKeyMaterials: readonly MaterialItem[] = [],
): string {
  return sha256(
    stableStringify({
      shell: instrumentShell(type, shell),
      configuration: configuration ? canonicalConfigurationDocument(configuration, assetHashes) : null,
      // Only an answer-key Question uses this slot; a weighted Question's items are
      // already inside its canonical configuration document.
      ...(configuration === null && answerKeyMaterials.length > 0
        ? { materials: canonicalMaterialItems(answerKeyMaterials, assetHashes) }
        : {}),
    }),
  );
}

/** The Harness hash: the harness content alone (its version is derived), so a real change is visible. */
export function computeHarnessHash(harness: HarnessProfile): string {
  const { version: _derivedVersion, ...content } = harness;
  return sha256(stableStringify(content));
}

/**
 * The material hash: the configured document plus the optional custom judging
 * code. The shared generic judging engine makes the custom directory optional.
 */
export function computeMaterialHash(
  configuration: QuestionConfigurationDocument | null,
  customJudgeHash: string,
  assetHashes: Readonly<Record<number, string>> = {},
  conversationJudge: { modelId: string; protocolVersion: number } | null = null,
): string {
  return sha256(
    stableStringify({
      configuration: configuration ? canonicalConfigurationDocument(configuration, assetHashes) : null,
      customJudge: customJudgeHash,
      // The Conversation judge identity enters the fingerprint (ADR-0036): a
      // shared-judge change re-baselines the certificate honestly instead of
      // silently retaining Ready. Null for Open-Ended/answer-key Questions, whose
      // stored certificates are therefore byte-identical to before.
      ...(conversationJudge ? { conversationJudge } : {}),
    }),
  );
}

/** The judge identity the Conversation certificate covers (ADR-0036, #60). */
export function conversationJudgeIdentity(): { modelId: string; protocolVersion: number } {
  return { modelId: conversationJudgeUsageModelId(), protocolVersion: CONVERSATION_JUDGE_PROTOCOL_VERSION };
}

// ---------------------------------------------------------------------------
// Runtime material
// ---------------------------------------------------------------------------

/** Converts the Reference Conversation document into the replay script the validator consumes. */
export function referenceConversationToScript(
  referenceConversation: ConfigurationReferenceConversation | null,
  version: number,
): ConversationGoldenScript | null {
  if (!referenceConversation) return null;
  return {
    version,
    // The authored Turn is unlabelled since #198; Validation's Turn cases fall
    // back to `Turn N`. The Golden Script `label` itself is untouched (a
    // developer-material replay can still author one).
    turns: referenceConversation.turns.map((turn) => ({
      input: turn.input,
      ...((turn.attachments?.length ?? 0) > 0 ? { attachments: turn.attachments } : {}),
    })),
    expectations: {
      // Derived, never hand-edited (user story 17): the replay completes within
      // limits, records no guardrail block, and checks the Files Out Tool
      // calls/Artifacts the configuration declares (empty for a text-only
      // Conversation, so its certificate is unchanged). The judged deliverable is
      // the replayed Active Path's own final reply (#145), so there is no authored
      // submission expectation to declare.
      completeWithinLimits: true,
      requiredToolCalls: [...(referenceConversation.requiredToolCalls ?? [])],
      requiredArtifacts: [...(referenceConversation.requiredArtifacts ?? [])],
      noGuardrailBlock: true,
    },
  };
}

/** The Test Case the live run shows: the operator-marked one, else the first. */
export function liveTestCase(configuration: QuestionConfigurationDocument | null): ConfigurationTestCase | null {
  if (!configuration || configuration.testCases.length === 0) return null;
  return configuration.testCases.find((testCase) => testCase.isLiveCase) ?? configuration.testCases[0];
}

export interface BuildMaterialArgs {
  questionKey: string;
  type: QuestionType;
  fields: RubricField[];
  configuration: QuestionConfigurationDocument;
  version: number;
  customJudge: { path: string; hash: string } | null;
  /** The immutable Question Assets the configuration's file Material Items reference. */
  assets?: readonly QuestionAssetRecord[];
  /** Asset content hashes by asset id, for the material fingerprint. */
  assetHashes?: Readonly<Record<number, string>>;
}


/**
 * Resolves the `DeveloperMaterial` shape the engine, validation and scoring
 * already consume from the database-backed configuration. The manifest's
 * `supportedFields` are **derived** from the configured rubric fields, so adding
 * an output field no longer dead-ends a Question on a developer-owned list.
 */
export function buildDeveloperMaterial(args: BuildMaterialArgs): DeveloperMaterial {
  const { questionKey, type, fields, configuration, version, customJudge } = args;
  const assetHashes = args.assetHashes ?? {};
  const agentMaterials = agentMaterialText(configuration.materials, args.assets ?? []);
  const harness: HarnessProfile = { ...configuration.harness, version };
  const supportedFields = fields.filter((field) => field.dimension === "output").map((field) => field.key);
  const referencePrompt = type === "open_ended" ? configuration.referencePrompt : undefined;
  const testCases =
    type !== "open_ended"
      ? []
      : referencePrompt !== undefined
        ? referencePrompt.trim() === ""
          ? []
          : [
              {
                // The one Reference prompt is the examinee prompt Validation
                // inserts and replays; its input material is the Question's own
                // Materials (the retired per-case input, T-20261214-001).
                id: "reference-prompt",
                label: "Reference prompt",
                input: agentMaterials,
                goldenAnswer: referencePrompt,
              },
            ]
        : configuration.testCases
            .filter((testCase) => testCase.referenceAnswer.trim() !== "")
            .map((testCase) => ({
              id: testCase.id,
              label: testCase.label,
              input: testCase.input,
              goldenAnswer: testCase.referenceAnswer,
            }));
  // A Conversation's admin-authored Materials are its live case input. The
  // manifest keeps a synthetic Test Case so the Agent Under Test runner and the
  // committed provider fixtures resolve the same material they did when the
  // material lived in the repository (byte-identical migration).
  if (type === "conversation" && agentMaterials.trim() !== "") {
    testCases.push({ id: "live-case", label: "Live case", input: agentMaterials, goldenAnswer: "" });
  }
  return {
    manifest: {
      key: questionKey,
      version,
      supportedFields,
      // Kept only as an operational timing fact for the judge payload; the
      // Execution Time dimension and its budget are retired (ADR-0041).
      executionBudgetMs: JUDGE_EXECUTION_TIMING_MS,
      agent: { ...configuration.agent },
    // The file-creation capability enters the hash only when enabled, so a
    // configuration that never used it hashes exactly as before (#324).
    ...(configuration.fileCreation?.enabled
      ? { fileCreation: { enabled: true, formats: [...configuration.fileCreation.formats] } }
      : {}),
      testCases,
    },
    harness,
    harnessHash: computeHarnessHash(configuration.harness),
    materialHash: computeMaterialHash(
      configuration,
      customJudge?.hash ?? "generic-judge",
      assetHashes,
      type === "conversation" && fields.length > 0 ? conversationJudgeIdentity() : null,
    ),
    dir: `questions/${questionKey}`,
    judgePath: customJudge?.path ?? "",
    liveTestCaseId:
      type === "open_ended"
        ? (liveTestCase(configuration)?.id ?? null)
        : type === "conversation"
          ? "reference-conversation"
          : null,
    goldenScript:
      type === "conversation" ? referenceConversationToScript(configuration.referenceConversation, version) : null,
    guardrails: { ...configuration.guardrails },
    egress: { ...configuration.egress },
  };
}

/**
 * The snapshot an immutable configuration version stores.
 *
 * A weighted Question's Materials live in `configuration`; an answer-key Question
 * has no document, so its Materials are frozen at the snapshot top level (#265).
 */
export function configurationSnapshot(
  shell: QuestionInstrumentShell,
  configuration: QuestionConfigurationDocument | null,
  answerKeyMaterials: readonly MaterialItem[] = [],
): QuestionConfigurationSnapshot {
  return {
    shell: {
      ...shell,
      fields: shell.fields.map((field) => ({ ...field })),
      options: shell.options.map((option) => ({ ...option })),
      dimensionWeights: { ...shell.dimensionWeights },
      capabilities: { ...shell.capabilities, skills: [...shell.capabilities.skills] },
    },
    configuration: configuration === null ? null : structuredClone(configuration),
    ...(configuration === null && answerKeyMaterials.length > 0
      ? { materials: answerKeyMaterials.map((item) => structuredClone(item)) }
      : {}),
  };
}

/** A shell built from a QuestionRecord (the runtime snapshot input). */
export function shellOf(question: {
  type: QuestionType;
  statement: string;
  timeLimitSeconds: number;
  nRuns: number;
  dimensionWeights: DimensionWeights;
  capabilities: QuestionCapabilities;
  maxAttempts: number;
  unlimitedAttempts?: boolean;
  attemptAggregation: QuestionConfigurationSnapshot["shell"]["attemptAggregation"];
  fields: RubricField[];
  options: McOption[];
}): QuestionInstrumentShell {
  return {
    type: question.type,
    statement: question.statement,
    timeLimitSeconds: question.timeLimitSeconds,
    nRuns: question.nRuns,
    dimensionWeights: question.dimensionWeights,
    capabilities: question.capabilities,
    maxAttempts: question.maxAttempts,
    unlimitedAttempts: question.unlimitedAttempts === true,
    attemptAggregation: question.attemptAggregation,
    fields: question.fields,
    options: question.options,
  };
}
