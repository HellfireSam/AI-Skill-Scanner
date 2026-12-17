import { NextResponse } from "next/server";
import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { createLogger } from "@/lib/logging";
import { getAssessment } from "@/lib/assessment-repository";
import { createQuestion, getFunctionById, MaterialAssetError } from "@/lib/repository";
import { parseQuestionBody } from "@/lib/question-input";
import { ConfigurationSaveError } from "@/lib/configuration-service";
import { parseQuestionConfigFile } from "@/lib/question-config-file";
import { prepareQuestionConfigImport } from "@/lib/question-config-import";
import { requireAdmin } from "@/lib/auth/session";
import { ProviderCatalogError } from "@/lib/provider/catalog";
import { isAnswerKeyQuestionType } from "@/lib/types";
import type {
  AllowCopySettings,
  MaterialItem,
  QuestionConfigurationDocument,
} from "@/lib/types";
import type { EmbeddedQuestionAssetInput } from "@/lib/repository";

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
    // Import config (#319/#426): a new Question created from a saved configuration
    // file receives the whole imported document, not only the shell. A v2 file
    // embeds its Asset bytes, so Prepare recreates them without the source
    // Question; a legacy v1 file clones the Assets that resolve on its source.
    let importedConfiguration: QuestionConfigurationDocument | null | undefined;
    let importedMaterials: MaterialItem[] | undefined;
    let importedAllowCopy: AllowCopySettings | undefined;
    let cloneMaterialAssetsFromQuestionId: number | undefined;
    let embeddedQuestionAssets: EmbeddedQuestionAssetInput[] = [];
    if (body.importedFile !== undefined) {
      const importedFile = parseQuestionConfigFile(
        typeof body.importedFile === "string" ? body.importedFile : JSON.stringify(body.importedFile),
        { questionType: parsed.value.type },
      );
      if (!importedFile.ok) return invalidInput(importedFile.error);
      const preparedImport = await prepareQuestionConfigImport({
        organizationId,
        file: importedFile.file,
        type: parsed.value.type,
        capabilities: parsed.value.capabilities,
        actor: { userId: guarded.identity.userId, name: guarded.identity.name },
      });
      if (!preparedImport.ok) return invalidInput(preparedImport.error);
      // #389: the imported snapshot is the source of truth for Allow copying; a
      // caller cannot silently override the file's protection settings.
      importedAllowCopy = preparedImport.value.allowCopy;
      importedConfiguration = preparedImport.value.configuration;
      importedMaterials = isAnswerKeyQuestionType(parsed.value.type)
        ? preparedImport.value.materials
        : undefined;
      cloneMaterialAssetsFromQuestionId = preparedImport.value.cloneMaterialAssetsFromQuestionId;
      embeddedQuestionAssets = preparedImport.value.embeddedQuestionAssets;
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
      ...(embeddedQuestionAssets.length > 0 ? { embeddedQuestionAssets } : {}),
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
