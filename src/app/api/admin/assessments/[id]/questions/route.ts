import { NextResponse } from "next/server";
import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { requireAdmin } from "@/lib/auth/session";
import { createLogger } from "@/lib/logging";
import { getAssessment } from "@/lib/assessment-repository";
import { getQuestionAssetsByIds, getQuestionByKey, createQuestion } from "@/lib/repository";
import { parseQuestionBody } from "@/lib/question-input";
import {
  ConfigurationSaveError,
  prepareImportedQuestionConfiguration,
  referenceAttachmentGateError,
} from "@/lib/configuration-service";
import { parseQuestionConfigFile } from "@/lib/question-config-file";
import { checkReadiness, previewMaterialValid } from "@/lib/readiness";
import { defaultQuestionConfiguration } from "@/lib/question-configuration";
import { conversationInstrumentDefaults } from "@/lib/conversation-instrument";
import { defaultPromptFields, defaultWeights } from "@/lib/question-config";
import {
  configurationReferenceAssetIds,
  configurationReferenceAttachments,
} from "@/lib/reference-attachments";
import { isPromptingCustomisationEnabled } from "@/lib/feature-flags";
import { withFixedConversationRubrics } from "@/lib/conversation-fixed-rubrics";
import { defaultOrderingItemPayloads } from "@/lib/ordering";
import {
  DEFAULT_ALLOW_COPY,
  DEFAULT_CAPABILITIES,
  QUESTION_TYPE_LABELS,
  isAnswerKeyQuestionType,
  type QuestionConfigurationDocument,
  type QuestionType,
} from "@/lib/types";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "admin-assessment-questions" });

const QUESTION_TYPES: readonly QuestionType[] = [
  "open_ended",
  "multiple_choice",
  "conversation",
  "ordering",
];

function isQuestionType(value: unknown): value is QuestionType {
  return typeof value === "string" && (QUESTION_TYPES as readonly string[]).includes(value);
}

function titleFromKey(key: string): string {
  return key
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/**
 * Adds a Question inside an owning Assessment (#394).
 *
 * Only two entry points exist: **Add question** (type only; auto-title; creates
 * the draft owned by the Assessment immediately and returns its builder summary so
 * the Questions tab can append the placeholder in place without navigating) and
 * **Import config** (parses the configuration file, clones its file Assets,
 * creates the Question owned by the Assessment and returns its key).
 * The old choose-from-Question-log path is gone; a Question can never be shared.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const organizationId = guarded.identity.organizationId;
  const { id } = await context.params;
  const assessmentId = Number(id);
  if (!Number.isInteger(assessmentId) || assessmentId <= 0) {
    return invalidInput("The Assessment id is invalid.");
  }
  try {
    const assessment = await getAssessment(organizationId, assessmentId);
    if (!assessment) return apiError("ASSESSMENT_NOT_FOUND", "Assessment not found.", 404);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const actor = { userId: guarded.identity.userId, name: guarded.identity.name };

    if (body.mode === "import") {
      const text = typeof body.text === "string" ? body.text : "";
      if (text.trim() === "") return invalidInput("Choose a configuration file to import.");
      const parsedFile = parseQuestionConfigFile(text, {
        byteLength: typeof body.byteLength === "number" ? body.byteLength : undefined,
      });
      if (!parsedFile.ok) return invalidInput(parsedFile.error);
      const snapshot = parsedFile.file.snapshot;
      const type = snapshot.shell.type;
      let prepared: ReturnType<typeof prepareImportedQuestionConfiguration>;
      try {
        prepared = prepareImportedQuestionConfiguration(snapshot, type);
      } catch (error) {
        if (error instanceof ConfigurationSaveError) return invalidInput(error.message);
        throw error;
      }
      const parsed = parseQuestionBody({
        type,
        title: titleFromKey(parsedFile.file.questionKey),
        functionId: null,
        statement: snapshot.shell.statement,
        // The configuration file carries no Expected output (display metadata);
        // the new owned Question starts with a blank one, as the old import did.
        desiredAnswer: "",
        timeLimitSeconds: snapshot.shell.timeLimitSeconds,
        nRuns: snapshot.shell.nRuns,
        dimensionWeights: snapshot.shell.dimensionWeights,
        capabilities: snapshot.shell.capabilities,
        maxAttempts: snapshot.shell.maxAttempts,
        unlimitedAttempts: snapshot.shell.unlimitedAttempts,
        attemptAggregation: snapshot.shell.attemptAggregation,
        fields: snapshot.shell.fields,
        options: snapshot.shell.options,
        rationale: snapshot.shell.rationale ?? "",
        allowCopy: snapshot.shell.allowCopy,
        archived: false,
      });
      if (!parsed.ok) return invalidInput(parsed.error);
      let fields: import("@/lib/types").RubricField[] = parsed.value.fields.map((field, index) => ({
        ...field,
        sortOrder: index,
      }));
      if (type === "conversation" && !isPromptingCustomisationEnabled()) {
        fields = withFixedConversationRubrics(fields);
      }
      const importedAssetIds = [
        ...new Set([
          ...[...(prepared.configuration?.materials ?? []), ...prepared.materials]
            .filter((item) => item.kind === "file" && typeof item.assetId === "number")
            .map((item) => item.assetId as number),
          ...configurationReferenceAssetIds(prepared.configuration),
        ]),
      ];
      let cloneMaterialAssetsFromQuestionId: number | undefined;
      if (importedAssetIds.length > 0) {
        const source = await getQuestionByKey(organizationId, parsedFile.file.questionKey);
        if (!source) {
          return invalidInput(
            `This file references file Materials from Question "${parsedFile.file.questionKey}", which is not available in this Organization.`,
          );
        }
        cloneMaterialAssetsFromQuestionId = source.id;
        if (prepared.configuration) {
          const attachments = configurationReferenceAttachments(prepared.configuration);
          if (attachments.length > 0) {
            const assets = await getQuestionAssetsByIds(organizationId, source.id, importedAssetIds);
            const attachmentError = referenceAttachmentGateError({
              questionType: parsed.value.type,
              configuration: prepared.configuration,
              capabilities: parsed.value.capabilities,
              assets,
            });
            if (attachmentError !== null) return invalidInput(attachmentError);
          }
        }
      } else if (prepared.configuration) {
        const attachments = configurationReferenceAttachments(prepared.configuration);
        if (attachments.length > 0) {
          return invalidInput(
            "Reference attachments need their source Question's Assets; the file does not name an importable source Question.",
          );
        }
      }
      const question = await createQuestion(
        organizationId,
        {
          ownerAssessmentId: assessmentId,
          functionId: null,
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
          fields,
          options: parsed.value.options,
          rationale: parsed.value.rationale,
          allowCopy: parsed.value.allowCopy,
          ...(prepared.configuration !== undefined ? { configuration: prepared.configuration } : {}),
          ...(prepared.materials.length > 0 ? { materials: prepared.materials } : {}),
        },
        {
          actor,
          ...(cloneMaterialAssetsFromQuestionId !== undefined ? { cloneMaterialAssetsFromQuestionId } : {}),
        },
      );
      return NextResponse.json({ ok: true, key: question.key });
    }

    // Add question: type only; auto-title; no pre-form.
    if (!isQuestionType(body.type)) return invalidInput("Choose a Question type.");
    const type = body.type;
    const title = `New ${QUESTION_TYPE_LABELS[type]} question`;
    const weights = defaultWeights(type);
    const capabilities = { ...DEFAULT_CAPABILITIES, branching: true };
    const configuration: QuestionConfigurationDocument | null = isAnswerKeyQuestionType(type)
      ? null
      : defaultQuestionConfiguration({ type });
    const fields =
      type === "conversation"
        ? conversationInstrumentDefaults().fields
        : type === "open_ended"
          ? defaultPromptFields().map((field, index) => ({ ...field, sortOrder: index }))
          : [];
    // A new Multiple choice Question starts with four empty options and no answer
    // marked correct, so the placeholder stays Not ready until the author marks
    // its key (#424); a new Ordering Question starts with its default empty items.
    const options =
      type === "multiple_choice"
        ? ["A", "B", "C", "D"].map((label) => ({ label, text: "", isCorrect: false }))
        : type === "ordering"
          ? defaultOrderingItemPayloads()
          : undefined;
    const question = await createQuestion(
      organizationId,
      {
        ownerAssessmentId: assessmentId,
        functionId: null,
        title,
        type,
        statement: "",
        desiredAnswer: "",
        timeLimitSeconds: 600,
        nRuns: 1,
        dimensionWeights: weights,
        capabilities,
        fields,
        ...(options !== undefined ? { options } : {}),
        configuration,
        allowCopy: { ...DEFAULT_ALLOW_COPY },
      },
      { actor },
    );
    // Return the created placeholder's builder summary so Add question can append
    // it in place without navigating or discarding unsaved builder edits (#424).
    const readiness = checkReadiness(question, null);
    const preview = previewMaterialValid(question);
    return NextResponse.json({
      ok: true,
      key: question.key,
      question: {
        id: question.id,
        key: question.key,
        title: question.title,
        type: question.type,
        functionName: question.functionName ?? "Unassigned",
        functionSlug: question.functionSlug ?? "unassigned",
        ready: readiness.status === "ready",
        readyReason: readiness.reason,
        materialValid: preview.ok,
        materialReason: preview.reason,
      },
    });
  } catch (error) {
    if (error instanceof ConfigurationSaveError) return invalidInput(error.message);
    logger.error("assessment question create failed", { error });
    return internalError();
  }
}
