import { NextResponse } from "next/server";
import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { createLogger } from "@/lib/logging";
import { createQuestion, getFunctionById, getQuestionByKey, MaterialAssetError } from "@/lib/repository";
import { parseQuestionBody } from "@/lib/question-input";
import { ConfigurationSaveError, prepareImportedQuestionConfiguration } from "@/lib/configuration-service";
import { parseQuestionConfigFile } from "@/lib/question-config-file";
import { requireAdmin } from "@/lib/auth/session";
import { isOperatorConsoleEnabled } from "@/lib/operator-console";
import { ProviderCatalogError } from "@/lib/provider/catalog";
import type { MaterialItem, QuestionConfigurationDocument } from "@/lib/types";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "questions" });

export async function POST(request: Request) {
  if (!isOperatorConsoleEnabled()) return apiError("NOT_FOUND", "Not found.", 404);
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
    // Import config (#319): a new Question created from a saved configuration
    // file receives the whole imported document, not only the shell. File
    // Materials are cloned from the source Question (same-Organization lookup)
    // so the new Question owns its own Asset rows rather than dangling ids.
    let importedConfiguration: QuestionConfigurationDocument | null | undefined;
    let importedMaterials: MaterialItem[] | undefined;
    let cloneMaterialAssetsFromQuestionId: number | undefined;
    if (body.importedFile !== undefined) {
      const importedFile = parseQuestionConfigFile(
        typeof body.importedFile === "string" ? body.importedFile : JSON.stringify(body.importedFile),
        { questionType: parsed.value.type },
      );
      if (!importedFile.ok) return invalidInput(importedFile.error);
      let prepared: ReturnType<typeof prepareImportedQuestionConfiguration>;
      try {
        prepared = prepareImportedQuestionConfiguration(importedFile.file.snapshot, parsed.value.type);
      } catch (error) {
        if (error instanceof ConfigurationSaveError) return invalidInput(error.message);
        throw error;
      }
      const importedFileAssetIds = [
        ...(prepared.configuration?.materials ?? []),
        ...prepared.materials,
      ]
        .filter((item) => item.kind === "file" && typeof item.assetId === "number")
        .map((item) => item.assetId as number);
      if (importedFileAssetIds.length > 0) {
        const source = await getQuestionByKey(organizationId, importedFile.file.questionKey);
        if (!source) {
          return invalidInput(
            `This file references file Materials from Question "${importedFile.file.questionKey}", which is not available in this Organization.`,
          );
        }
        cloneMaterialAssetsFromQuestionId = source.id;
      }
      importedConfiguration = prepared.configuration;
      importedMaterials = parsed.value.type === "multiple_choice" ? prepared.materials : undefined;
    }
    const question = await createQuestion(organizationId, {
      functionId: parsed.value.functionId,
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
