import { NextResponse } from "next/server";
import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { createLogger } from "@/lib/logging";
import { getAssessment } from "@/lib/assessment-repository";
import { createQuestion, getFunctionById, getQuestionByKey, MaterialAssetError } from "@/lib/repository";
import { parseQuestionBody } from "@/lib/question-input";
import { ConfigurationSaveError, prepareImportedQuestionConfiguration } from "@/lib/configuration-service";
import { parseQuestionConfigFile } from "@/lib/question-config-file";
import { requireAdmin } from "@/lib/auth/session";
import { ProviderCatalogError } from "@/lib/provider/catalog";
import { getQuestionAssetsByIds } from "@/lib/repository";
import {
  configurationReferenceAssetIds,
  referenceAttachmentCapabilityError,
  referenceConversationAttachments,
} from "@/lib/reference-attachments";
import { isAnswerKeyQuestionType, resolveAllowCopy } from "@/lib/types";
import type { AllowCopySettings, MaterialItem, QuestionConfigurationDocument } from "@/lib/types";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "questions" });

export async function POST(request: Request) {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const organizationId = guarded.identity.organizationId;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const parsed = parseQuestionBody(body);
    if (!parsed.ok) {
      return invalidInput(parsed.error);
    }
    if (
      parsed.value.functionId !== null &&
      !(await getFunctionById(organizationId, parsed.value.functionId))
    ) {
      // A cross-tenant Function and a missing Function are deliberately the same
      // 422 INVALID_INPUT response, so the route never reveals another tenant's id.
      return invalidInput("Function not found.");
    }
    // Every Question lives inside one owning Assessment (#394). The creation API
    // refuses a Question without its owner; historical unowned rows can only be
    // claimed once through the Assessment draft update path.
    if (body.assessmentId === undefined || body.assessmentId === null) {
      return invalidInput("A Question is created inside its owning Assessment; assessmentId is required.");
    }
    const ownerAssessmentId = Number(body.assessmentId);
    if (!Number.isInteger(ownerAssessmentId) || ownerAssessmentId <= 0) {
      return invalidInput("The owning Assessment id is invalid.");
    }
    if (!(await getAssessment(organizationId, ownerAssessmentId))) {
      // A cross-tenant Assessment and a missing Assessment are the same 404
      // ASSESSMENT_NOT_FOUND response, matching the Assessment Question route.
      return apiError("ASSESSMENT_NOT_FOUND", "Assessment not found.", 404);
    }
    // Import config (#319): a new Question created from a saved configuration
    // file receives the whole imported document, not only the shell. File
    // Materials are cloned from the source Question (same-Organization lookup)
    // so the new Question owns its own Asset rows rather than dangling ids.
    let importedConfiguration: QuestionConfigurationDocument | null | undefined;
    let importedMaterials: MaterialItem[] | undefined;
    let importedAllowCopy: AllowCopySettings | undefined;
    let cloneMaterialAssetsFromQuestionId: number | undefined;
    if (body.importedFile !== undefined) {
      const importedFile = parseQuestionConfigFile(
        typeof body.importedFile === "string" ? body.importedFile : JSON.stringify(body.importedFile),
        { questionType: parsed.value.type },
      );
      if (!importedFile.ok) return invalidInput(importedFile.error);
      // #389: the imported snapshot is the source of truth for Allow copying; a
      // caller cannot silently override the file's protection settings.
      importedAllowCopy = resolveAllowCopy(importedFile.file.snapshot.shell);
      let prepared: ReturnType<typeof prepareImportedQuestionConfiguration>;
      try {
        prepared = prepareImportedQuestionConfiguration(importedFile.file.snapshot, parsed.value.type);
      } catch (error) {
        if (error instanceof ConfigurationSaveError) return invalidInput(error.message);
        throw error;
      }
      const importedFileAssetIds = [
        ...new Set([
          ...[...(prepared.configuration?.materials ?? []), ...prepared.materials]
            .filter((item) => item.kind === "file" && typeof item.assetId === "number")
            .map((item) => item.assetId as number),
          ...configurationReferenceAssetIds(prepared.configuration),
        ]),
      ];
      if (importedFileAssetIds.length > 0) {
        const source = await getQuestionByKey(organizationId, importedFile.file.questionKey);
        if (!source) {
          return invalidInput(
            `This file references file Materials from Question "${importedFile.file.questionKey}", which is not available in this Organization.`,
          );
        }
        cloneMaterialAssetsFromQuestionId = source.id;
        // Reference attachments (#391) are gated by the importing Question's own
        // capabilities and must refer to clean Assets on the source Question.
        if (prepared.configuration) {
          const attachments = referenceConversationAttachments(prepared.configuration.referenceConversation);
          if (attachments.length > 0) {
            const assets = await getQuestionAssetsByIds(organizationId, source.id, importedFileAssetIds);
            const attachmentError = referenceAttachmentCapabilityError({
              attachments,
              capabilities: parsed.value.capabilities,
              materialItems: prepared.configuration.materials,
              assets,
            });
            if (attachmentError !== null) return invalidInput(attachmentError);
          }
        }
      } else if (prepared.configuration) {
        const attachments = referenceConversationAttachments(prepared.configuration.referenceConversation);
        if (attachments.length > 0) {
          return invalidInput(
            "Reference attachments need their source Question's Assets; the file does not name an importable source Question.",
          );
        }
      }
      importedConfiguration = prepared.configuration;
      importedMaterials = isAnswerKeyQuestionType(parsed.value.type) ? prepared.materials : undefined;
    }
    const question = await createQuestion(organizationId, {
      functionId: parsed.value.functionId,
      ownerAssessmentId,
      title: parsed.value.title,
      type: parsed.value.type,
      statement: parsed.value.statement,
      desiredAnswer: parsed.value.desiredAnswer,
      timeLimitSeconds: parsed.value.timeLimitSeconds,
      nRuns: parsed.value.nRuns,
      dimensionWeights: parsed.value.dimensionWeights,
      capabilities: parsed.value.capabilities,
      maxAttempts: parsed.value.maxAttempts,
      unlimitedAttempts: parsed.value.unlimitedAttempts,
      attemptAggregation: parsed.value.attemptAggregation,
      fields: parsed.value.fields.map((field, index) => ({ ...field, sortOrder: index })),
      options: parsed.value.options,
      rationale: parsed.value.rationale,
      allowCopy: importedAllowCopy ?? parsed.value.allowCopy,
      ...(importedConfiguration !== undefined ? { configuration: importedConfiguration } : {}),
      ...(importedMaterials !== undefined ? { materials: importedMaterials } : {}),
    }, {
      actor: { userId: guarded.identity.userId, name: guarded.identity.name },
      ...(cloneMaterialAssetsFromQuestionId !== undefined ? { cloneMaterialAssetsFromQuestionId } : {}),
    });
    return NextResponse.json({ ok: true, key: question.key });
  } catch (error) {
    if (error instanceof ProviderCatalogError || error instanceof MaterialAssetError) {
      return invalidInput(error.message);
    }
    if (error instanceof ConfigurationSaveError) return invalidInput(error.message);
    logger.error("question create failed", { error });
    return internalError();
  }
}
