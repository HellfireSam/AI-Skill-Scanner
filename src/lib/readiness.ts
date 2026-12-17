import { conversationInstrumentError, validateWeights } from "./scoring";
import { tokenGoalViolationOf } from "./session-limits";
import { conversationJudgeIdentity } from "./question-configuration";
import { conversationTemplateContract, conversationTemplateError } from "./conversation-template";
import {
  conversationFieldsTemplateError,
  firstExamineeMaterialTitleError,
  firstMaterialTitleError,
  materialIdentifierContext,
} from "./material-items";
import { hasImageInAgentContext } from "./material-images";
import { isFileCapabilitiesEnabled } from "./feature-flags";
import {
  configurationReferenceAttachments,
  hasImageReferencePromptAttachment,
  referenceAttachmentCapabilityError,
} from "./reference-attachments";
import { answerKeyReadinessError } from "./answer-key-readiness";
import { skillWhitelistError } from "./skills/registry";
import {
  capabilityCompatibilityError,
  findCatalogModel,
  resolveProviderCatalog,
} from "./provider/catalog";
import {
  isAnswerKeyQuestionType,
  isValidationInFlight,
  VALIDATION_IN_PROGRESS_REASON,
  type DeveloperMaterial,
  type QuestionRecord,
  type Readiness,
  type ValidationRecord,
} from "./types";

export type MaterialGate =
  | { ok: true; reason: string; material: DeveloperMaterial }
  | { ok: false; reason: string; material: DeveloperMaterial | null };

/**
 * The Capability/Model gate (ADR-0030): a Question whose Model cannot support its
 * enabled Capabilities is not Ready, with the catalog's explanation as the reason.
 * This is the same pure check the save path uses, so a catalog change cannot make
 * a saved Question silently takeable.
 */
function modelCapabilityGate(
  question: QuestionRecord,
  material: DeveloperMaterial,
): { ok: true } | { ok: false; reason: string } {
  try {
    const model = findCatalogModel(resolveProviderCatalog(), material.harness.model.id);
    if (!model) {
      return {
        ok: false,
        reason: `Harness Profile Model "${material.harness.model.id}" is not declared in the Provider/Model catalog.`,
      };
    }
    const gap = capabilityCompatibilityError(
      model,
      question.capabilities,
      material.harness.model.reasoningEffort,
      // Delivering an in-context image Material needs a vision-capable Model even
      // when the Images In Capability is off (ticket #44).
      hasImageInAgentContext(question.materials, question.materialAssets),
      // A Single prompt whose Reference prompt carries an image attachment also
      // needs vision even though it authors no Images In capability (#410).
      hasImageReferencePromptAttachment(question.configuration, question.materials, question.materialAssets),
    );
    return gap === null ? { ok: true } : { ok: false, reason: gap };
  } catch (error) {
    return { ok: false, reason: (error as Error).message };
  }
}

/**
 * Structural readiness: is the Question configured well enough to execute, and
 * can the configuration be validated at all? Does not consider validation state.
 *
 * ADR-0025 removed the developer-owned full-marks gate: the Judging Pipeline can
 * judge any configured Rubric Field, so there is no `supportedFields` match to
 * keep, and a missing per-Question `judge.py` falls back to the shared generic
 * judging engine. What remains is the configuration a replay actually needs: a
 * Harness Profile, at least one Test Case with a Reference Answer (Open-Ended), or
 * a Reference Conversation and system prompt (Conversation).
 *
 * The effective configuration is resolved from the database by the repository and
 * attached to the Question record, so the runtime never consults the developer
 * directory for configuration (ADR-0026).
 */
/**
 * The template gate both weighted Question types share (#321/#323): Material
 * titles are identifiers, the optional system prompt's references must resolve,
 * and every Assessment-criteria/guidance reference must resolve against the
 * Materials the author can see. Save and Ready use the same pure contract.
 */
function templateGate(question: QuestionRecord, material: DeveloperMaterial): string | null {
  const titleError = firstMaterialTitleError(question.materials);
  if (titleError !== null) return titleError;
  if (material.harness.systemPrompt !== null && material.harness.systemPrompt.trim() !== "") {
    const templateError = conversationTemplateError(
      conversationTemplateContract(material.harness.systemPrompt, materialIdentifierContext(question.materials)),
    );
    if (templateError !== null) return templateError;
  }
  return conversationFieldsTemplateError(question.fields, question.materials);
}

export function materialGate(question: QuestionRecord): MaterialGate {
  if (isAnswerKeyQuestionType(question.type)) {
    return {
      ok: false,
      reason: "Answer-key questions are scored deterministically and have no material gate.",
      material: null,
    };
  }
  const material = question.material;
  if (!material) {
    return {
      ok: false,
      reason: "No Question configuration found — configure the Harness Profile and Reference Answer in the Config View.",
      material: null,
    };
  }
  // The two authored token numbers (ADR-0044): an unreachable goal (larger than
  // the Session token limit) can never be met before the Session is blocked, so
  // the same machine-readable reason the save path prints keeps the Question Not
  // Ready even if a direct write or a rollback stored the pair.
  const goalViolation = tokenGoalViolationOf(material.harness.limits);
  if (goalViolation !== null) {
    return { ok: false, reason: goalViolation.message, material };
  }
  // The optional system prompt (#323) and the Material/identifier gates apply to
  // both weighted types; the conversation-only gates follow.
  const sharedTemplateError = templateGate(question, material);
  if (sharedTemplateError !== null) return { ok: false, reason: sharedTemplateError, material };
  if (question.type === "conversation") {
    if (!material.goldenScript) {
      return {
        ok: false,
        reason: "No Reference Conversation — a Conversation needs one before it can be validated.",
        material,
      };
    }
    // While Skills are hidden the stored whitelist is inert; it cannot make a
    // Question Not Ready (#120).
    const skillGate = skillWhitelistError(question.capabilities.skills);
    if (skillGate !== null) return { ok: false, reason: skillGate, material };
    const capabilityGate = modelCapabilityGate(question, material);
    if (!capabilityGate.ok) return { ok: false, reason: capabilityGate.reason, material };
    // Instrument authoring contract (ADR-0036, #59): a Question with rubric
    // fields must be well formed before the certificate can pass. A Question
    // with no fields keeps the pilot's structural-only behaviour.
    if (question.fields.length > 0) {
      const instrumentError = conversationInstrumentError(question.fields, question.dimensionWeights);
      if (instrumentError !== null) return { ok: false, reason: instrumentError, material };
    }
    // Confirmed review ticket T-20261210-002 (#284): the Deliverable dimension has
    // no default rubric, so the author must add at least one case-specific field
    // before the Question can be Ready. A stored pre-instrument Question with no
    // fields at all is the documented historical exception (ADR-0036/ADR-0057): it
    // keeps the older unscored path, and its next save forces the fixed model.
    if (question.fields.length > 0 && question.fields.filter((field) => field.dimension === "output").length === 0) {
      return { ok: false, reason: "Add at least one Deliverable rubric field before validating.", material };
    }
    return { ok: true, reason: "Conversation configuration gate passed.", material };
  }
  const outputFields = question.fields.filter((field) => field.dimension === "output");
  if (outputFields.length === 0) {
    return { ok: false, reason: "No output rubric fields configured.", material };
  }
  const withReferenceAnswer = material.manifest.testCases.filter((testCase) => testCase.goldenAnswer.trim() !== "");
  if (withReferenceAnswer.length === 0) {
    return {
      ok: false,
      reason: "No Reference Answer — at least one Test Case needs one before the Question can be validated.",
      material,
    };
  }
  const capabilityGate = modelCapabilityGate(question, material);
  if (!capabilityGate.ok) return { ok: false, reason: capabilityGate.reason, material };
  return { ok: true, reason: "Open-Ended configuration gate passed.", material };
}

/**
 * The Preview gate (settled 14 Dec 2026, #346): **material-valid, not Ready**.
 * Ready gates employee delivery only. A weighted Question is previewable when
 * its configuration material is structurally valid even if its Validation
 * certificate is stale or absent; a Multiple choice Question has no material
 * gate, so its structural answer-key readiness is its material validity. The
 * Question log, Session register, preview page and builder use this one rule.
 */
export function previewMaterialValid(question: QuestionRecord): { ok: boolean; reason: string } {
  if (question.archived) {
    return { ok: false, reason: "Archived — hidden from examinees." };
  }
  if (isAnswerKeyQuestionType(question.type)) {
    const readiness = checkReadiness(question, null);
    return { ok: readiness.status === "ready", reason: readiness.reason };
  }
  const gate = materialGate(question);
  return { ok: gate.ok, reason: gate.reason };
}

/**
 * Single prompt Reference prompt attachments (#410): Ready enforces the same
 * eligibility and per-Turn limit the save path enforces, so a direct write,
 * import or rollback cannot leave a Ready Question whose Reference prompt
 * attachment is ineligible. Images need a vision-capable Model, which the
 * material gate's model capability check already covers. This sits in the Ready
 * check rather than the material gate so a Validation run still replays and
 * records the readable attachment failure as its case error.
 */
function openEndedReferenceAttachmentGateError(
  question: QuestionRecord,
  material: DeveloperMaterial,
): string | null {
  if (question.type !== "open_ended" || !question.configuration) return null;
  const attachments = configurationReferenceAttachments(question.configuration);
  if (attachments.length === 0) return null;
  if (!isFileCapabilitiesEnabled()) {
    return "File Material Items are disabled for this deployment (FILE_CAPABILITIES_ENABLED).";
  }
  const maxFiles = question.configuration.harness.limits.maxFilesPerTurn;
  if (attachments.length > maxFiles) {
    return `A Reference prompt can carry at most ${maxFiles} file${maxFiles === 1 ? "" : "s"}.`;
  }
  return referenceAttachmentCapabilityError({
    attachments,
    capabilities: question.capabilities,
    materialItems: question.configuration.materials,
    assets: question.materialAssets,
    requireFileCapabilities: false,
  });
}

export function checkReadiness(question: QuestionRecord, validation: ValidationRecord | null): Readiness {
  if (question.archived) {
    return {
      status: "not_ready",
      reason: "Archived — hidden from examinees.",
      material: null,
      validation,
    };
  }
  const weightCheck = validateWeights(question.type, question.dimensionWeights);
  if (!weightCheck.ok) {
    return {
      status: "not_ready",
      reason: weightCheck.error ?? "Dimension weights are invalid.",
      material: null,
      validation,
    };
  }
  if (isAnswerKeyQuestionType(question.type)) {
    // The family branch decides answer-key vs weighted; the helper owns only the
    // type-specific answer-key shape (Multiple choice options vs Ordering items).
    const answerKeyError = answerKeyReadinessError(question);
    if (answerKeyError !== null) {
      return { status: "not_ready", reason: answerKeyError, material: null, validation };
    }
    // An answer-key Question's Materials never reach an agent, so they cannot make
    // the answer key ambiguous; their titles must still be usable labels because
    // the examinee reads them (#265). Save refuses an invalid title too.
    const materialLabelError = firstExamineeMaterialTitleError(question.materials);
    if (materialLabelError !== null) {
      return { status: "not_ready", reason: materialLabelError, material: null, validation };
    }
    return {
      status: "ready",
      reason: "Ready — deterministic answer key.",
      material: null,
      validation,
    };
  }

  const gate = materialGate(question);
  if (!gate.ok) {
    return { status: "not_ready", reason: gate.reason, material: gate.material, validation };
  }
  const material = gate.material;
  const referenceAttachmentError = openEndedReferenceAttachmentGateError(question, material);
  if (referenceAttachmentError !== null) {
    return { status: "not_ready", reason: referenceAttachmentError, material, validation };
  }
  if (!validation) {
    return {
      status: "not_ready",
      reason: "Not validated — run validation in the Config View.",
      material,
      validation: null,
    };
  }
  if (isValidationInFlight(validation.status)) {
    return {
      status: "not_ready",
      reason: VALIDATION_IN_PROGRESS_REASON,
      material,
      validation,
    };
  }
  // A settled run that did not pass is the reason the Question is Not Ready: the
  // certificate never issued. Checking this before the staleness probes stops a
  // failed run being misreported as a stale one — in particular a Conversation
  // replay halted before judging has no judge identity, and asking for a
  // revalidation "for a missing judge" hides the failure that actually happened
  // (#146). For a passed certificate the staleness reasons below stay the order.
  if (!validation.passed) {
    return {
      status: "not_ready",
      reason: validation.error
        ? `Validation failed — ${validation.error}`
        : question.type === "conversation"
          ? "Validation failed — the Reference Conversation replay did not meet its expectations."
          : "Validation failed — the replay did not complete with a judgement for every Rubric Field.",
      material,
      validation,
    };
  }
  // The Conversation certificate covers a judge identity (ADR-0036, #60): a
  // change to the shared judge re-baselines honestly instead of silently
  // retaining Ready. The identity is also folded into the material hash, so this
  // check only exists to name the actual reason.
  if (question.type === "conversation" && question.fields.length > 0) {
    const recorded = validation.results.find((result) => result.judge !== undefined)?.judge;
    const current = conversationJudgeIdentity();
    if (!recorded) {
      return {
        status: "not_ready",
        reason:
          "Needs revalidation — this certificate has no Conversation judge identity recorded.",
        material,
        validation,
      };
    }
    if (recorded.modelId !== current.modelId || recorded.protocolVersion !== current.protocolVersion) {
      return {
        status: "not_ready",
        reason: `Needs revalidation — the Conversation judge changed (certificate ${recorded.modelId} v${recorded.protocolVersion}, current ${current.modelId} v${current.protocolVersion}).`,
        material,
        validation,
      };
    }
  }
  if (validation.materialHash !== material.materialHash) {
    return {
      status: "not_ready",
      reason: "Needs revalidation — the configured material changed.",
      material,
      validation,
    };
  }
  if (validation.configHash !== question.configHash) {
    return {
      status: "not_ready",
      reason: "Needs revalidation — the question configuration changed.",
      material,
      validation,
    };
  }
  if (validation.configurationVersion === undefined || validation.configurationVersion === null) {
    return {
      status: "not_ready",
      reason: "Needs revalidation — this certificate has no configuration version recorded.",
      material,
      validation,
    };
  }
  if (validation.configurationVersion !== question.configurationVersion) {
    return {
      status: "not_ready",
      reason: "Needs revalidation — the configuration version changed since the last validation.",
      material,
      validation,
    };
  }
  if (validation.harnessVersion === null) {
    return {
      status: "not_ready",
      reason: "Needs revalidation — this certificate has no Harness Profile version recorded.",
      material,
      validation,
    };
  }
  if (validation.harnessVersion !== material.harness.version) {
    return {
      status: "not_ready",
      reason: "Needs revalidation — the Harness Profile changed since the last validation.",
      material,
      validation,
    };
  }
  if (validation.harnessHash === undefined || validation.harnessHash === null) {
    return {
      status: "not_ready",
      reason: "Needs revalidation — this certificate has no harness hash recorded.",
      material,
      validation,
    };
  }
  if (validation.harnessHash !== material.harnessHash) {
    return {
      status: "not_ready",
      reason: "Needs revalidation — the harness changed since the last validation.",
      material,
      validation,
    };
  }
  if (validation.modelId === null) {
    return {
      status: "not_ready",
      reason: "Needs revalidation — this certificate has no provider model string recorded.",
      material,
      validation,
    };
  }
  if (validation.modelId !== material.harness.model.id) {
    return {
      status: "not_ready",
      reason: "Needs revalidation — the provider model string changed since the last validation.",
      material,
      validation,
    };
  }
  const completedAt = new Date(validation.completedAt ?? validation.createdAt);
  return {
    status: "ready",
    reason: `Ready — last validated ${completedAt.toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    })}.`,
    material,
    validation,
  };
}
