/**
 * The configuration service seam (ADR-0026, ticket #27 Phase 3).
 *
 * One module owns reading, saving and rolling back the database-backed
 * per-Question configuration, so HTTP routes and UI stay thin and the console's
 * behaviour is proven through this seam. The pure contract in
 * `question-configuration.ts` owns the document shape; the repository owns the
 * relational writes and the runtime resolves the effective material from the
 * latest immutable version.
 */

import {
  getLatestValidation,
  getLatestValidationRun,
  getQuestionAssetsByIds,
  getQuestionById,
  getQuestionByKey,
  getPreviousValidationAtFingerprint,
  listQuestionConfigurations,
  listRubricFieldKeysUsedByAttempts,
  MaterialAssetError,
  updateQuestion,
  type ConfigurationActor,
  type QuestionWriteInput,
} from "./repository";
import { checkReadiness } from "./readiness";
import { safeQuestionAssetDownloadUrl } from "./artifact-url";
import {
  ProviderCatalogError,
  capabilityCompatibilityError,
  findCatalogModel,
  resolveProviderCatalog,
} from "./provider/catalog";
import { executionCertificateNotes, referenceDrift, referenceScoreOfValidation } from "./validation-report";
import {
  agentMaterialText,
  conversationFieldsTemplateError,
  firstExamineeMaterialTitleError,
  materialItemsFromDeveloperItems,
  materialItemsFromLegacyText,
} from "./material-items";
import {
  defaultConfigurationFor,
  normaliseMaterialItems,
  normaliseQuestionConfiguration,
} from "./question-configuration";
import {
  isEgressRelevanceEnabled,
  isFileCapabilitiesEnabled,
  isPromptingCustomisationEnabled,
  isSkillExecutionEnabled,
} from "./feature-flags";
import { withFixedConversationRubrics } from "./conversation-fixed-rubrics";
import {
  configurationReferenceAssetIds,
  configurationReferenceAttachments,
  hasImageReferencePromptAttachment,
  hasReferenceUploadAttachments,
  referenceAttachmentCapabilityError,
} from "./reference-attachments";
import { hasImageInAgentContext } from "./material-images";
import { QuestionAssetError } from "./question-assets";
import {
  TextMaterialError,
  convertLegacyTextMaterialItems,
} from "./text-material-assets";
import { listSkills, skillWhitelistError } from "./skills/registry";
import {
  defaultScreeningClassifier,
  screenMaterialItems,
  type ScreeningClassifier,
} from "./screening";
import { deriveTaskScope } from "./question-configuration";
import type { SkillSummary } from "./skills/types";
import {
  DEFAULT_EGRESS_POLICY,
  DEFAULT_FILE_CREATION,
  guardrailsEnabled,
  isAnswerKeyQuestionType,
  isWeightedQuestionType,
} from "./types";
import type {
  ConfigurationReferenceConversation,
  DeveloperMaterial,
  MaterialItem,
  QuestionAssetRecord,
  QuestionConfigurationDocument,
  QuestionCapabilities,
  QuestionConfigurationSnapshot,
  QuestionRecord,
  QuestionType,
  ValidationRecord,
} from "./types";

export class ConfigurationSaveError extends Error {
  readonly code: "QUESTION_NOT_FOUND" | "INVALID_CONFIGURATION" | "VERSION_NOT_FOUND";
  constructor(code: ConfigurationSaveError["code"], message: string) {
    super(message);
    this.name = "ConfigurationSaveError";
    this.code = code;
  }
}

/** The shell fields the workbench saves with its configuration document. */
export type ConfigurationShellInput = Omit<QuestionWriteInput, "configuration"> & { archived?: boolean };

export interface SaveConfigurationInput {
  shell: ConfigurationShellInput;
  /** Raw document from the browser; normalised and validated here. */
  configuration: unknown;
  /**
   * Answer-key only (#265): the Material Items a Multiple choice Question shows to
   * the Examinee. A weighted Question carries its items in `configuration`.
   */
  materials?: unknown;
}

export interface SaveConfigurationOptions {
  /**
   * Injected classifier for tests and the offline demo (ADR-0033). Production
   * leaves it unset and the deployment seam resolves the configured Model.
   */
  screeningClassifier?: ScreeningClassifier;
}

/**
 * The screening Model must be declared in the Provider/Model catalog before a
 * policy can reference it; a save that names an unknown Model is refused instead
 * of failing closed on the first Turn.
 */
/**
 * The Assessment-criteria template gate (#216): a Conversation field's criteria may
 * reference Material-title identifiers, and the save and rollback paths refuse an
 * unresolvable one with the same words the editor warns with.
 */
function assertConversationCriteriaResolve(
  fields: readonly { label: string; description: string }[],
  materials: readonly MaterialItem[],
): void {
  const error = conversationFieldsTemplateError(fields, materials);
  if (error !== null) throw new ConfigurationSaveError("INVALID_CONFIGURATION", error);
}

function assertPolicyModelDeclared(modelId: string | null, label: string): void {
  if (modelId === null) return;
  const catalog = resolveProviderCatalog();
  if (findCatalogModel(catalog, modelId) === null) {
    throw new ConfigurationSaveError(
      "INVALID_CONFIGURATION",
      `${label} Model "${modelId}" is not declared in the provider catalog (${catalog.models
        .map((model) => model.id)
        .join(", ")}).`,
    );
  }
}

function assertScreeningModelDeclared(configuration: QuestionConfigurationDocument | null): void {
  assertPolicyModelDeclared(configuration?.guardrails.modelId ?? null, "Guardrail");
}

/** The egress relevance Model must be declared before a policy can reference it (#54). */
function assertEgressModelDeclared(configuration: QuestionConfigurationDocument | null): void {
  assertPolicyModelDeclared(configuration?.egress.modelId ?? null, "Egress relevance");
}

function attachAssetIds(configuration: QuestionConfigurationDocument): number[] {
  return [
    ...new Set([
      ...configuration.materials
        .filter((item) => item.kind === "file" && typeof item.assetId === "number")
        .map((item) => item.assetId as number),
      ...configurationReferenceAssetIds(configuration),
    ]),
  ];
}

/**
 * The shared gate for reference-only attachments (#391, #410): a Conversation's
 * Reference conversation Turns require Files In / Images In; a Single prompt's
 * Reference prompt skips those authored capabilities (the deliberate difference:
 * it has no Files In / Images In to author), enforces the Harness Profile's
 * per-Turn file limit, and requires a vision-capable Model when an image is
 * attached. Both require an eligible clean, shown, Forwardable file Material or
 * a clean uploaded reference Asset.
 */
export function referenceAttachmentGateError(args: {
  questionType: QuestionType;
  configuration: QuestionConfigurationDocument;
  capabilities: QuestionCapabilities;
  assets: readonly QuestionAssetRecord[];
}): string | null {
  const attachments = configurationReferenceAttachments(args.configuration);
  if (attachments.length === 0) return null;
  if (args.questionType === "open_ended") {
    const maxFiles = args.configuration.harness.limits.maxFilesPerTurn;
    if (attachments.length > maxFiles) {
      return `A Reference prompt can carry at most ${maxFiles} file${maxFiles === 1 ? "" : "s"}.`;
    }
  }
  const capabilityError = referenceAttachmentCapabilityError({
    attachments,
    capabilities: args.capabilities,
    materialItems: args.configuration.materials,
    assets: args.assets,
    requireFileCapabilities: args.questionType === "conversation",
  });
  if (capabilityError !== null) return capabilityError;
  if (
    args.questionType === "open_ended" &&
    hasImageReferencePromptAttachment(args.configuration, args.configuration.materials, args.assets)
  ) {
    const catalog = resolveProviderCatalog();
    const model = findCatalogModel(catalog, args.configuration.harness.model.id);
    if (!model) {
      return `Harness Profile Model "${args.configuration.harness.model.id}" is not declared in the Provider/Model catalog.`;
    }
    const gap = capabilityCompatibilityError(
      model,
      args.capabilities,
      args.configuration.harness.model.reasoningEffort,
      hasImageInAgentContext(args.configuration.materials, args.assets),
      true,
    );
    if (gap !== null) return gap;
  }
  return null;
}

/**
 * The seed's single Materials string as one text Material Item (ADR-0028). The
 * text is preserved exactly so a migrated Question renders (and replays) the same
 * `{{materials}}` value.
 */
function conversationMaterials(
  materials: string,
  material: DeveloperMaterial,
  materialAssetIds: ReadonlyMap<string, number>,
): MaterialItem[] {
  // The Admin-authored shell (workbench) wins; then the seed manifest's ordered
  // Material Items with their Disclosure (ADR-0028); then the legacy single text.
  if (materials.trim() !== "" || !material.manifest.materials) {
    const text = materials.trim() !== "" ? materials : (material.manifest.testCases[0]?.input ?? "");
    return materialItemsFromLegacyText(text, "material-1");
  }
  return materialItemsFromDeveloperItems(material.manifest.materials, materialAssetIds);
}

export interface ConfigurationFromMaterialOptions {
  /**
   * Question Asset ids for binary Material files, by Material Item id. Binary
   * files are uploaded after the Question row exists (an Asset is Question-scoped),
   * so the seed resolves them and passes the mapping in. A binary item without an
   * id is refused rather than silently dropped from the configuration.
   */
  materialAssetIds?: ReadonlyMap<string, number>;
}

/**
 * Converts the seeded developer material into the database configuration
 * document. The migration preserves every effective input — harness, test cases,
 * Reference Answers, Reference Conversation, materials and agent identity — so
 * the committed provider fixtures and the offline acceptance journey keep
 * replaying the same instrument (user story 52/62). The execution budget is
 * retired (ADR-0041) and is not migrated.
 */
export function configurationFromDeveloperMaterial(
  question: { type: QuestionRecord["type"]; materials: string },
  material: DeveloperMaterial,
  options: ConfigurationFromMaterialOptions = {},
): QuestionConfigurationDocument {
  const type = question.type;
  const materialAssetIds = options.materialAssetIds ?? new Map<string, number>();
  if (type !== "conversation" && (material.manifest.materials?.length ?? 0) > 0) {
    throw new Error(
      `Question ${material.manifest.key} declares Conversation Material Items but its type is ${type}.`,
    );
  }
  const referenceConversation: ConfigurationReferenceConversation | null =
    type === "conversation" && material.goldenScript
      ? {
          // The authored Reference Turn is unlabelled since #198: the Golden
          // Script's own `label` stays a developer-material field and is not
          // migrated into the configured Turn.
          turns: material.goldenScript.turns.map((turn) => ({
            input: turn.input,
            ...((turn.attachments?.length ?? 0) > 0 ? { attachments: turn.attachments } : {}),
          })),
          // The retired authored submission is not migrated (#145): the judged
          // deliverable is the replayed Active Path's own final reply.
          // Only present when declared, so existing migrated Questions keep their
          // exact configuration/material hashes and recorded certificates.
          ...(material.goldenScript.expectations.requiredToolCalls.length > 0
            ? { requiredToolCalls: [...material.goldenScript.expectations.requiredToolCalls] }
            : {}),
          ...(material.goldenScript.expectations.requiredArtifacts.length > 0
            ? { requiredArtifacts: [...material.goldenScript.expectations.requiredArtifacts] }
            : {}),
        }
      : null;
  return {
    harness: material.harness,
    agent: { ...material.manifest.agent },
    // The execution budget is retired with Execution Time (ADR-0041). Token
    // Efficiency is scored against the Harness Profile's resolved Goal token
    // usage (ADR-0044): the migrated harness carries no goal of its own, so it
    // resolves to the Session token limit — exactly the old scoring budget — and
    // the seeded demo's recorded scores do not move.
    // The migration source predates the database document and the seeded
    // Conversation's recorded replay must stay byte-identical, so screening is
    // pinned off in the migrated configuration (ADR-0033).
    guardrails: { ...material.guardrails },
    // The egress relevance policy is opt-in (#54); a migrated Question starts off.
    egress: { ...DEFAULT_EGRESS_POLICY },
    materials: type === "conversation" ? conversationMaterials(question.materials, material, materialAssetIds) : [],
    fileCreation: { ...DEFAULT_FILE_CREATION },
    testCases:
      type === "open_ended"
        ? material.manifest.testCases.map((testCase, index) => ({
            id: testCase.id,
            label: testCase.label,
            input: testCase.input,
            referenceAnswer: testCase.goldenAnswer,
            isLiveCase: index === 0,
          }))
        : [],
    referenceConversation,
  };
}

/**
 * The pilot hides the per-Question network-egress relevance policy and forces it
 * off (#120). The policy type, ADR-0037 code and NETWORK_EGRESS_ENABLED stay; this
 * helper makes the stored policy inert without deleting it.
 */
function pinHiddenEgressPolicy(
  configuration: QuestionConfigurationDocument | null,
): QuestionConfigurationDocument | null {
  if (configuration === null || isEgressRelevanceEnabled()) return configuration;
  return { ...configuration, egress: { ...DEFAULT_EGRESS_POLICY } };
}

/** Normalises a workbench save into the document the repository persists. */
function resolveConfigurationDocument(
  question: QuestionRecord,
  shell: ConfigurationShellInput,
  raw: unknown,
): QuestionConfigurationDocument | null {
  if (isAnswerKeyQuestionType(shell.type)) return null;
  // A type change clears incompatible configuration behind the confirmation the
  // UI shows: restored defaults are the only honest state for the new type.
  if (shell.type !== question.type) return defaultConfigurationFor(shell.type);
  const candidate = raw ?? question.configuration;
  const normalised = normaliseQuestionConfiguration(candidate, { type: shell.type });
  if (!normalised.ok) throw new ConfigurationSaveError("INVALID_CONFIGURATION", normalised.error);
  return pinHiddenEgressPolicy(normalised.value);
}

/**
 * The answer-key half of a save (#265): a Multiple choice Question has no
 * configuration document, so its ordered Material Items are normalised here with
 * the shared Material contract and validated with the Examinee-only title rules.
 * Returns null for every weighted Question, whose items live in the document.
 */
function resolveAnswerKeyMaterials(
  question: QuestionRecord,
  shell: ConfigurationShellInput,
  raw: unknown,
): MaterialItem[] | null {
  if (!isAnswerKeyQuestionType(shell.type)) return null;
  if (raw !== undefined && !Array.isArray(raw)) {
    throw new ConfigurationSaveError("INVALID_CONFIGURATION", "Materials must be an ordered array of Material Items.");
  }
  let materials: MaterialItem[];
  try {
    materials = normaliseMaterialItems(raw === undefined ? question.materials : raw, shell.type);
  } catch (error) {
    throw new ConfigurationSaveError("INVALID_CONFIGURATION", (error as Error).message);
  }
  const titleError = firstExamineeMaterialTitleError(materials);
  if (titleError !== null) throw new ConfigurationSaveError("INVALID_CONFIGURATION", titleError);
  return materials;
}

/**
 * Normalises an imported configuration snapshot for a **new** Question (#319).
 * The visible shell fields are authored on the New question form and arrive
 * separately; this prepares the imported configuration document (weighted
 * Questions) or the answer-key Materials (Multiple choice) so Create writes the
 * same validated document a workbench Save would.
 */
export function prepareImportedQuestionConfiguration(
  snapshot: QuestionConfigurationSnapshot,
  type: QuestionConfigurationSnapshot["shell"]["type"],
): { configuration: QuestionConfigurationDocument | null; materials: MaterialItem[] } {
  if (isAnswerKeyQuestionType(type)) {
    if (snapshot.configuration !== null) {
      throw new ConfigurationSaveError(
        "INVALID_CONFIGURATION",
        "An answer-key Question configuration cannot carry an agent document.",
      );
    }
    const materials = normaliseMaterialItems(snapshot.materials ?? [], type);
    const titleError = firstExamineeMaterialTitleError(materials);
    if (titleError !== null) throw new ConfigurationSaveError("INVALID_CONFIGURATION", titleError);
    if (!isFileCapabilitiesEnabled() && materials.some((item) => item.kind === "file")) {
      throw new ConfigurationSaveError(
        "INVALID_CONFIGURATION",
        "File Material Items are disabled for this deployment (FILE_CAPABILITIES_ENABLED), so this configuration cannot be imported.",
      );
    }
    return { configuration: null, materials };
  }
  const normalised = normaliseQuestionConfiguration(snapshot.configuration, { type });
  if (!normalised.ok) throw new ConfigurationSaveError("INVALID_CONFIGURATION", normalised.error);
  const configuration = pinHiddenEgressPolicy(normalised.value);
  if (
    !isFileCapabilitiesEnabled() &&
    ((configuration?.materials ?? []).some((item) => item.kind === "file") ||
      hasReferenceUploadAttachments(configuration))
  ) {
    throw new ConfigurationSaveError(
      "INVALID_CONFIGURATION",
      "File Material Items are disabled for this deployment (FILE_CAPABILITIES_ENABLED), so this configuration cannot be imported.",
    );
  }
  return { configuration, materials: configuration?.materials ?? [] };
}

/**
 * Saves the workbench: shell fields plus the configuration document, atomically.
 * The repository appends an immutable version when an instrument input changed;
 * display-metadata-only saves update the Question without a version or a Ready
 * drop (user stories 27, 29, 36).
 */
export async function saveQuestionConfiguration(
  organizationId: number,
  key: string,
  actor: ConfigurationActor,
  input: SaveConfigurationInput,
  options: SaveConfigurationOptions = {},
): Promise<QuestionRecord> {
  const existing = await getQuestionByKey(organizationId, key);
  if (!existing) throw new ConfigurationSaveError("QUESTION_NOT_FOUND", "Question not found.");
  // Prompting customisation kill switch (#390): when off, the save path reduces
  // submitted Conversation Prompting rows to the locked default five, preserving
  // their guidance. When on (the default), Prompting rows are authored freely.
  if (input.shell.type === "conversation" && !isPromptingCustomisationEnabled()) {
    input = {
      ...input,
      shell: { ...input.shell, fields: withFixedConversationRubrics(input.shell.fields) },
    };
  }
  let configuration = resolveConfigurationDocument(existing, input.shell, input.configuration);
  const answerKeyMaterials = resolveAnswerKeyMaterials(existing, input.shell, input.materials);
  // Reference attachments (#391 Conversation Turns, #410 Single prompt
  // Reference prompt): the same eligibility gate as examinee Turn inputs, with
  // Single prompt skipping Files In / Images In but enforcing its per-Turn file
  // limit and the vision requirement for images. Uploads are reference-only
  // Question Assets and remain gated by the deployment flag.
  if (configuration && isWeightedQuestionType(input.shell.type)) {
    const attachments = configurationReferenceAttachments(configuration);
    if (attachments.length > 0) {
      if (!isFileCapabilitiesEnabled() && hasReferenceUploadAttachments(configuration)) {
        throw new ConfigurationSaveError(
          "INVALID_CONFIGURATION",
          "File Material Items are disabled for this deployment (FILE_CAPABILITIES_ENABLED), so reference uploads cannot be saved.",
        );
      }
      const assetIds = [...attachAssetIds(configuration)];
      const assets =
        assetIds.length === 0
          ? []
          : await getQuestionAssetsByIds(organizationId, existing.id, assetIds);
      const attachmentError = referenceAttachmentGateError({
        questionType: input.shell.type,
        configuration,
        capabilities: input.shell.capabilities ?? existing.capabilities,
        assets,
      });
      if (attachmentError !== null) {
        throw new ConfigurationSaveError("INVALID_CONFIGURATION", attachmentError);
      }
    }
  }
  // #291: the file-only model for new versions. A legacy inline text Material Item
  // is converted into an immutable text-authored Question Asset on this save,
  // keeping its id, title and channels (so its identifier and Agent context stay
  // byte-equivalent for the same content). Pinned historical versions are untouched.
  if (configuration !== null && isWeightedQuestionType(input.shell.type)) {
    try {
      const conversion = await convertLegacyTextMaterialItems(
        organizationId,
        key,
        configuration.materials,
        { actor: { userId: actor.userId ?? null, name: actor.name ?? null } },
      );
      if (conversion.converted > 0) {
        configuration = { ...configuration, materials: conversion.items };
      }
    } catch (error) {
      if (error instanceof QuestionAssetError || error instanceof TextMaterialError) {
        throw new ConfigurationSaveError("INVALID_CONFIGURATION", error.message);
      }
      throw error;
    }
  }
  // The relevance scope defaults to the Question statement + Materials; the Admin
  // can edit the derived text, and an empty scope on an enabled policy is filled
  // here so the classifier always receives a real statement (#54).
  if (configuration && configuration.egress.enabled && configuration.egress.scope.trim() === "") {
    const assetIds = configuration.materials
      .filter((item) => item.kind === "file" && typeof item.assetId === "number")
      .map((item) => item.assetId as number);
    const assets = await getQuestionAssetsByIds(organizationId, existing.id, assetIds);
    configuration = {
      ...configuration,
      egress: {
        ...configuration.egress,
        scope: deriveTaskScope(input.shell.statement ?? existing.statement, configuration.materials, assets),
      },
    };
  }
  const skillError = skillWhitelistError(input.shell.capabilities?.skills ?? []);
  if (skillError !== null) throw new ConfigurationSaveError("INVALID_CONFIGURATION", skillError);
  // Assessment criteria may reference Material identifiers (#216): validate them
  // with the same template contract as the system prompt, against the Material
  // Items this save stores, so a renamed or hidden title is refused before it can
  // create a version.
  if (configuration !== null && isWeightedQuestionType(input.shell.type)) {
    assertConversationCriteriaResolve(input.shell.fields, configuration.materials);
  }
  const savedMaterials = configuration?.materials ?? answerKeyMaterials ?? [];
  if (!isFileCapabilitiesEnabled() && savedMaterials.some((item) => item.kind === "file")) {
    throw new ConfigurationSaveError(
      "INVALID_CONFIGURATION",
      "File Material Items are disabled for this deployment (FILE_CAPABILITIES_ENABLED).",
    );
  }
  assertScreeningModelDeclared(configuration);
  assertEgressModelDeclared(configuration);
  // Rubric Field keys are immutable once an Attempt has been scored under them
  // (ADR-0036, #59): a stored score/evidence row links to the key, so dropping or
  // renaming it would sever the evidence trail. A new behaviour is a new key.
  if (existing.type === "conversation" && input.shell.type === "conversation") {
    const usedKeys = await listRubricFieldKeysUsedByAttempts(organizationId, existing.id);
    const submittedKeys = new Set(input.shell.fields.map((field) => field.key));
    const dropped = usedKeys.filter((key) => !submittedKeys.has(key));
    if (dropped.length > 0) {
      throw new ConfigurationSaveError(
        "INVALID_CONFIGURATION",
        `Field key${dropped.length === 1 ? "" : "s"} ${dropped
          .map((key) => `"${key}"`)
          .join(", ")} cannot be removed or renamed: an Attempt was already scored under them. Add a new field for a new behaviour instead.`,
      );
    }
  }
  // Material Items are screened when an operator saves them (ADR-0033): hostile
  // content cannot be planted through authoring by accident, and an unavailable
  // classifier refuses the save rather than storing unexamined content.
  if (configuration !== null && guardrailsEnabled(configuration.guardrails) && configuration.materials.length > 0) {
    const assetIds = configuration.materials
      .filter((item) => item.kind === "file" && typeof item.assetId === "number")
      .map((item) => item.assetId as number);
    const assets = await getQuestionAssetsByIds(organizationId, existing.id, assetIds);
    const screened = await screenMaterialItems({
      guardrails: configuration.guardrails,
      harnessModelId: configuration.harness.model.id,
      classifier: options.screeningClassifier ?? defaultScreeningClassifier(),
      items: configuration.materials,
      assets,
    });
    if (screened.blocked !== null) {
      const blocked = screened.blocked;
      throw new ConfigurationSaveError(
        "INVALID_CONFIGURATION",
        blocked.unavailable === true
          ? `The Materials could not be screened because the screening service is unavailable: ${blocked.reason}`
          : `Material Item "${blocked.sourceLabel.replace(/^Material Item "|"$/g, "")}" was blocked by screening: ${blocked.reason}`,
      );
    }
  }
  try {
    return await updateQuestion(
      organizationId,
      key,
      {
        ...input.shell,
        configuration,
        ...(answerKeyMaterials === null ? {} : { materials: answerKeyMaterials }),
      },
      { actor },
    );
  } catch (error) {
    // A Capability/Model mismatch (ADR-0030) is an invalid configuration, not a
    // server fault: the workbench prints the catalog's explanation.
    if (error instanceof ProviderCatalogError || error instanceof MaterialAssetError) {
      throw new ConfigurationSaveError("INVALID_CONFIGURATION", error.message);
    }
    throw error;
  }
}

/** Rollback: restores an old snapshot as a **new** version and therefore revalidates. */
export async function rollbackQuestionConfiguration(
  organizationId: number,
  questionId: number,
  version: number,
  actor: ConfigurationActor,
): Promise<QuestionRecord> {
  const question = await getQuestionById(organizationId, questionId);
  if (!question) throw new ConfigurationSaveError("QUESTION_NOT_FOUND", "Question not found.");
  const versions = await listQuestionConfigurations(organizationId, questionId);
  const target = versions.find((entry) => entry.version === version);
  if (!target) throw new ConfigurationSaveError("VERSION_NOT_FOUND", `Configuration version ${version} not found.`);
  const snapshot = target.snapshot;
  let configuration = snapshot.configuration;
  if (configuration) {
    const normalised = normaliseQuestionConfiguration(configuration, { type: snapshot.shell.type });
    if (!normalised.ok) {
      throw new ConfigurationSaveError(
        "INVALID_CONFIGURATION",
        `Configuration version ${version} is no longer valid: ${normalised.error}`,
      );
    }
    configuration = pinHiddenEgressPolicy(normalised.value);
  }
  // An answer-key snapshot freezes its Materials at the top level (#265): restore
  // them with the shell, validated by the same title rules a save uses.
  const answerKeyMaterials =
    snapshot.configuration === null && isAnswerKeyQuestionType(snapshot.shell.type)
      ? normaliseMaterialItems(snapshot.materials ?? [], snapshot.shell.type)
      : null;
  if (answerKeyMaterials !== null) {
    const titleError = firstExamineeMaterialTitleError(answerKeyMaterials);
    if (titleError !== null) {
      throw new ConfigurationSaveError("INVALID_CONFIGURATION", `Configuration version ${version} is no longer valid: ${titleError}`);
    }
  }
  const { options: shellOptions, ...shellRest } = snapshot.shell;
  // The Prompting customisation kill switch (#390) also governs rollback: an old
  // custom Prompting snapshot is readable, and when the deployment currently has
  // customisation off the restored version keeps the locked five's guidance.
  if (shellRest.type === "conversation" && !isPromptingCustomisationEnabled()) {
    shellRest.fields = withFixedConversationRubrics(shellRest.fields);
  }
  const skillError = skillWhitelistError(shellRest.capabilities.skills);
  if (skillError !== null) throw new ConfigurationSaveError("INVALID_CONFIGURATION", skillError);
  // A restored snapshot may predate a catalog change; refuse a screening Model
  // the deployment no longer declares instead of failing closed on the next Turn.
  assertScreeningModelDeclared(configuration);
  assertEgressModelDeclared(configuration);
  // A Single prompt rollback restores its Reference prompt attachments through
  // the same eligibility, per-Turn limit and vision gate a save uses (#410).
  if (configuration !== null && snapshot.shell.type === "open_ended") {
    if (!isFileCapabilitiesEnabled() && hasReferenceUploadAttachments(configuration)) {
      throw new ConfigurationSaveError(
        "INVALID_CONFIGURATION",
        "File Material Items are disabled for this deployment (FILE_CAPABILITIES_ENABLED), so reference uploads cannot be saved.",
      );
    }
    const assetIds = [...attachAssetIds(configuration)];
    const assets =
      assetIds.length === 0 ? [] : await getQuestionAssetsByIds(organizationId, question.id, assetIds);
    const attachmentError = referenceAttachmentGateError({
      questionType: snapshot.shell.type,
      configuration,
      capabilities: shellRest.capabilities,
      assets,
    });
    if (attachmentError !== null) {
      throw new ConfigurationSaveError("INVALID_CONFIGURATION", attachmentError);
    }
  }
  // A restored snapshot's Assessment criteria must still resolve against the
  // Material titles it restores (#216).
  if (configuration !== null && snapshot.shell.type === "conversation") {
    assertConversationCriteriaResolve(snapshot.shell.fields, configuration.materials);
  }
  // A rollback may not drop a key a stored Attempt was scored under (ADR-0036).
  if (snapshot.shell.type === "conversation") {
    const usedKeys = await listRubricFieldKeysUsedByAttempts(organizationId, question.id);
    const restoredKeys = new Set(snapshot.shell.fields.map((field) => field.key));
    const dropped = usedKeys.filter((key) => !restoredKeys.has(key));
    if (dropped.length > 0) {
      throw new ConfigurationSaveError(
        "INVALID_CONFIGURATION",
        `This configuration version predates Field key${dropped.length === 1 ? "" : "s"} ${dropped
          .map((key) => `"${key}"`)
          .join(", ")}, which a stored Attempt was already scored under; rolling back would sever the evidence trail. Add the field instead of rolling back.`,
      );
    }
  }
  try {
    const restored = await updateQuestion(
      organizationId,
      question.key,
      {
        functionId: question.functionId,
        title: question.title,
        desiredAnswer: question.desiredAnswer,
        ...shellRest,
        options: shellOptions.map((option) => ({ label: option.label, text: option.text, isCorrect: option.isCorrect })),
        configuration,
        ...(answerKeyMaterials === null ? {} : { materials: answerKeyMaterials }),
      },
      { actor, forceVersion: true },
    );
    return restored;
  } catch (error) {
    if (error instanceof ProviderCatalogError || error instanceof MaterialAssetError) {
      throw new ConfigurationSaveError("INVALID_CONFIGURATION", error.message);
    }
    throw error;
  }
}

/** The history payload the workbench and the register read. */
export async function configurationHistory(organizationId: number, questionId: number) {
  return listQuestionConfigurations(organizationId, questionId);
}

/** One row of the workbench history: cheap metadata, not the whole snapshot. */
export interface ConfigurationVersionSummary {
  version: number;
  actorName: string;
  actorUserId: number | null;
  createdAt: string;
  configHash: string;
  harnessHash: string;
  materialHash: string;
  modelId: string;
  /** True for the version the Question currently resolves. */
  current: boolean;
}

/** Everything the config workbench needs to render, in one server-side read. */
export interface ConfigurationWorkbench {
  question: {
    id: number;
    key: string;
    title: string;
    type: QuestionRecord["type"];
    functionId: number | null;
    /** The one Assessment that owns this Question (#428 stale marker input). */
    ownerAssessmentId: QuestionRecord["ownerAssessmentId"];
    functionName: string;
    statement: string;
    /** The Material Items the current configuration version resolves (ADR-0028). */
    materials: MaterialItem[];
    /** The immutable Question Assets the Material Items reference. */
    materialAssets: QuestionAssetRecord[];
    /**
     * Short-lived signed URLs for the Assets, so the workbench can show an image
     * thumbnail; absent when the deployment has no signing secret (ticket #43).
     */
    materialAssetUrls: Record<number, string>;
    /** The exact `{{materials}}` text the Agent Under Test will receive. */
    agentMaterials: string;
    /** Whether file Material uploads/saves are enabled for this deployment. */
    fileCapabilitiesEnabled: boolean;
    /** The read-only Skill packages this deployment registers (ADR-0035). */
    availableSkills: SkillSummary[];
    /** Whether Skill whitelisting and execution are enabled for this deployment. */
    skillExecutionEnabled: boolean;
    /** The read-only catalog Models the screening and egress classifiers may select. */
    classifierModels: string[];
    /**
     * The derived statement of what the Question is about (statement + Materials).
     * It seeds the egress relevance scope (#54) and is the pinned task context of
     * off-task screening (ADR-0039); it is never authored as a second value.
     */
    taskScope: string;
    desiredAnswer: string;
    timeLimitSeconds: number;
    nRuns: number;
    dimensionWeights: QuestionRecord["dimensionWeights"];
    capabilities: QuestionRecord["capabilities"];
    maxAttempts: number;
    /** True when the Attempt Policy is Unlimited (#128): `maxAttempts` is inert. */
    unlimitedAttempts: boolean;
    attemptAggregation: QuestionRecord["attemptAggregation"];
    archived: boolean;
    fields: QuestionRecord["fields"];
    options: QuestionRecord["options"];
    /** Answer-key only: the optional examinee-facing rationale (#326). */
    rationale: string;
    /** The three per-Question Allow copying settings (#389). */
    allowCopy: QuestionRecord["allowCopy"];
    configuration: QuestionConfigurationDocument | null;
    configurationVersion: number | null;
  };
  readiness: { status: "ready" | "not_ready"; reason: string; hasMaterial: boolean };
  validation: ValidationRecord | null;
  latestRun: ValidationRecord | null;
  previousValidation: ValidationRecord | null;
  referenceScore: number | null;
  drift: ReturnType<typeof referenceDrift>;
  /** Standing notes about what Validation does not cover (ADR-0031). */
  certificateNotes: string[];
  versions: ConfigurationVersionSummary[];
}

/** Short-lived signed URLs for the Question Assets; a missing secret degrades to none. */
function signedMaterialAssetUrls(
  assets: readonly QuestionAssetRecord[],
  organizationId: number,
): Record<number, string> {
  const urls: Record<number, string> = {};
  for (const asset of assets) {
    // No signing secret in this deployment: the editor renders metadata only.
    const url = safeQuestionAssetDownloadUrl(asset.id, organizationId);
    if (url !== null) urls[asset.id] = url;
  }
  return urls;
}

/** Assembles the workbench read model for one Question, Organization-scoped. */
export async function buildConfigurationWorkbench(
  organizationId: number,
  key: string,
): Promise<ConfigurationWorkbench | null> {
  const question = await getQuestionByKey(organizationId, key);
  if (!question) return null;
  const [validation, latestRun, versions] = await Promise.all([
    getLatestValidation(organizationId, question.id),
    getLatestValidationRun(organizationId, question.id),
    listQuestionConfigurations(organizationId, question.id),
  ]);
  const previousValidation = validation
    ? await getPreviousValidationAtFingerprint(organizationId, validation)
    : null;
  return {
    question: {
      id: question.id,
      key: question.key,
      title: question.title,
      type: question.type,
      functionId: question.functionId,
      ownerAssessmentId: question.ownerAssessmentId ?? null,
      functionName: question.functionName ?? "Unassigned",
      statement: question.statement,
      materials: question.materials,
      materialAssets: question.materialAssets,
      materialAssetUrls: signedMaterialAssetUrls(question.materialAssets, organizationId),
      agentMaterials: agentMaterialText(
        question.configuration?.materials ?? [],
        question.materialAssets,
      ),
      fileCapabilitiesEnabled: isFileCapabilitiesEnabled(),
      availableSkills: listSkills(),
      skillExecutionEnabled: isSkillExecutionEnabled(),
      classifierModels: resolveProviderCatalog().models.map((model) => model.id),
      taskScope: deriveTaskScope(
        question.statement,
        question.configuration?.materials ?? [],
        question.materialAssets,
      ),
      desiredAnswer: question.desiredAnswer,
      timeLimitSeconds: question.timeLimitSeconds,
      nRuns: question.nRuns,
      dimensionWeights: question.dimensionWeights,
      capabilities: question.capabilities,
      maxAttempts: question.maxAttempts,
      unlimitedAttempts: question.unlimitedAttempts === true,
      attemptAggregation: question.attemptAggregation,
      archived: question.archived,
      fields: question.fields,
      options: question.options,
      rationale: question.rationale ?? "",
      allowCopy: question.allowCopy,
      configuration: question.configuration,
      configurationVersion: question.configurationVersion,
    },
    readiness: (() => {
      const readiness = checkReadiness(question, validation);
      return { status: readiness.status, reason: readiness.reason, hasMaterial: readiness.material !== null };
    })(),
    validation,
    latestRun,
    previousValidation,
    referenceScore: referenceScoreOfValidation(validation),
    drift: validation ? referenceDrift(validation, previousValidation) : null,
    certificateNotes: executionCertificateNotes(
      question.type,
      question.capabilities,
      listSkills(),
      question.configuration?.referenceConversation ?? null,
    ),
    versions: versions.map((entry) => ({
      version: entry.version,
      actorName: entry.actorName,
      actorUserId: entry.actorUserId,
      createdAt: entry.createdAt,
      configHash: entry.configHash,
      harnessHash: entry.harnessHash,
      materialHash: entry.materialHash,
      modelId: entry.modelId,
      current: entry.version === question.configurationVersion,
    })),
  };
}
