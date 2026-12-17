import { apiError, internalError } from "@/lib/api-error";
import { requireAdmin } from "@/lib/auth/session";
import { configurationHistory } from "@/lib/configuration-service";
import { attachmentResponse } from "@/lib/download-response";
import { createLogger } from "@/lib/logging";
import {
  assessmentConfigFileName,
  buildAssessmentConfigFile,
  serialiseAssessmentConfigFile,
  type AssessmentConfigFileQuestion,
} from "@/lib/assessment-config-file";
import { getAssessment } from "@/lib/assessment-repository";
import { buildQuestionConfigFile } from "@/lib/question-config-file";
import { buildQuestionConfigAssets, QuestionConfigAssetError } from "@/lib/question-config-assets";
import { getQuestionById } from "@/lib/repository";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "admin-assessment-configuration-export" });

/**
 * Exports an Assessment's saved draft and its ordered Questions as one
 * `pfe-assessment-config/1` file with embedded Assets (#427, ADR-0084).
 *
 * The body is composed server-side from the current saved Assessment state and
 * each Question's latest saved configuration version — never the builder's
 * unsaved editor — so Export config always reflects the last save. Every
 * referenced file/image Material and reference upload is embedded with the same
 * asset shape as `pfe-question-config/2`. Named Examinees are never included.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const assessmentId = Number(id);
  if (!Number.isInteger(assessmentId) || assessmentId <= 0) {
    return apiError("INVALID_INPUT", "The Assessment id is invalid.", 422);
  }
  const organizationId = guarded.identity.organizationId;
  try {
    const assessment = await getAssessment(organizationId, assessmentId);
    if (!assessment) return apiError("ASSESSMENT_NOT_FOUND", "Assessment not found.", 404);
    const questions: AssessmentConfigFileQuestion[] = [];
    // Deterministic provenance: the latest saved moment of the Assessment and
    // its Questions, so an unchanged saved state exports byte-identically.
    let savedAt = assessment.updatedAt;
    const later = (candidate: string): void => {
      if (Date.parse(candidate) > Date.parse(savedAt)) savedAt = candidate;
    };
    for (const summary of assessment.questions) {
      const question = await getQuestionById(organizationId, summary.questionId);
      if (!question) {
        return apiError(
          "QUESTION_NOT_FOUND",
          `Question "${summary.key}" is no longer available to export.`,
          404,
        );
      }
      const [latest] = await configurationHistory(organizationId, question.id);
      if (!latest) {
        return apiError(
          "CONFIGURATION_NOT_FOUND",
          `Question "${question.key}" has no saved configuration version to export.`,
          404,
        );
      }
      later(question.updatedAt);
      later(latest.createdAt);
      const assets = await buildQuestionConfigAssets(organizationId, question.id, latest.snapshot);
      const file = buildQuestionConfigFile({
        questionKey: question.key,
        questionType: question.type,
        version: latest.version,
        createdAt: latest.createdAt,
        actor: { userId: latest.actorUserId, name: latest.actorName },
        hashes: {
          configHash: latest.configHash,
          harnessHash: latest.harnessHash,
          materialHash: latest.materialHash,
        },
        snapshot: latest.snapshot,
        assets,
      });
      questions.push({
        ...file,
        title: question.title,
        desiredAnswer: question.desiredAnswer,
      });
    }
    const body = serialiseAssessmentConfigFile(
      buildAssessmentConfigFile({
        exportedAt: savedAt,
        actor: { userId: guarded.identity.userId, name: guarded.identity.name },
        assessment: {
          name: assessment.name,
          type: assessment.type,
          description: assessment.description,
          dueDate: assessment.dueDate,
          weights: assessment.weights,
          attemptPolicy: assessment.attemptPolicy,
          timeLimitSeconds: assessment.timeLimitSeconds,
        },
        questions,
      }),
    );
    return attachmentResponse({
      body,
      filename: assessmentConfigFileName(assessment.name),
      contentType: "application/json; charset=utf-8",
      // The file is a saved-state read: never cache it behind a shared proxy.
      cacheControl: "private, no-store",
    });
  } catch (error) {
    if (error instanceof QuestionConfigAssetError) {
      return apiError("CONFIGURATION_ASSET_UNAVAILABLE", error.message, 500);
    }
    logger.error("assessment configuration export failed", { error });
    return internalError();
  }
}
