/**
 * Server-side import of a `pfe-assessment-config/1` file (#427, ADR-0084).
 *
 * Import always creates a **new draft** Assessment and new Question rows with
 * fresh keys; it never overwrites an existing Assessment and never imports named
 * Examinees. Each ordered Question entry is recreated through the same Question
 * import preparation and create path as the per-Question Import config, so v2
 * embedded Assets are recreated content-addressed, legacy v1 Question snapshots
 * clone resolving Assets, and the Question's full saved state (including Not
 * ready drafts) round-trips.
 */

import {
  createAssessment,
  removeAssessment,
  updateAssessmentDraft,
} from "./assessment-repository";
import { ConfigurationSaveError } from "./configuration-service";
import { withFixedConversationRubrics } from "./conversation-fixed-rubrics";
import { isPromptingCustomisationEnabled } from "./feature-flags";
import { ProviderCatalogError } from "./provider/catalog";
import { prepareQuestionConfigImport } from "./question-config-import";
import { createQuestion, MaterialAssetError, type EmbeddedQuestionAssetInput } from "./repository";
import { SkillRegistryError } from "./skills/registry";
import {
  normaliseCapabilities,
  type AssessmentRecord,
  type RubricField,
} from "./types";
import type { AssessmentConfigFile, AssessmentConfigFileQuestion } from "./assessment-config-file";

export interface ImportAssessmentConfigActor {
  userId: number | null;
  name: string;
}

export type ImportAssessmentConfigResult =
  | { ok: true; assessment: AssessmentRecord; questionKeys: string[] }
  | { ok: false; error: string };

/** A readable refusal for one nested Question; the caller prefixes its index. */
class QuestionImportError extends Error {}

function titleFromKey(key: string): string {
  return key
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

async function createImportedQuestion(
  organizationId: number,
  assessmentId: number,
  entry: AssessmentConfigFileQuestion,
  actor: ImportAssessmentConfigActor,
) {
  const snapshot = entry.snapshot;
  const type = snapshot.shell.type;
  const capabilities = normaliseCapabilities(snapshot.shell.capabilities);
  const prepared = await prepareQuestionConfigImport({
    organizationId,
    file: entry,
    type,
    capabilities,
    actor,
  });
  if (!prepared.ok) throw new QuestionImportError(prepared.error);

  let fields: RubricField[] = snapshot.shell.fields.map((field, index) => ({
    ...field,
    sortOrder: index,
  }));
  if (type === "conversation" && !isPromptingCustomisationEnabled()) {
    fields = withFixedConversationRubrics(fields);
  }
  const title = entry.title.trim() === "" ? titleFromKey(entry.questionKey) : entry.title.trim();
  const options = snapshot.shell.options.map((option) => ({
    label: option.label,
    text: option.text,
    isCorrect: option.isCorrect,
  }));
  const embedded: EmbeddedQuestionAssetInput[] = prepared.value.embeddedQuestionAssets;
  try {
    return await createQuestion(
      organizationId,
      {
        ownerAssessmentId: assessmentId,
        functionId: null,
        title,
        type,
        statement: snapshot.shell.statement,
        // The file carries the Question's display metadata outside the snapshot;
        // a historical file without it starts blank, as per-Question import does.
        desiredAnswer: entry.desiredAnswer ?? "",
        timeLimitSeconds: snapshot.shell.timeLimitSeconds,
        nRuns: snapshot.shell.nRuns,
        dimensionWeights: snapshot.shell.dimensionWeights,
        capabilities,
        maxAttempts: snapshot.shell.maxAttempts,
        unlimitedAttempts: snapshot.shell.unlimitedAttempts === true,
        attemptAggregation: snapshot.shell.attemptAggregation,
        fields,
        options,
        rationale: snapshot.shell.rationale ?? "",
        allowCopy: prepared.value.allowCopy,
        configuration: prepared.value.configuration,
        ...(prepared.value.materials.length > 0 ? { materials: prepared.value.materials } : {}),
      },
      {
        actor,
        ...(prepared.value.cloneMaterialAssetsFromQuestionId !== undefined
          ? { cloneMaterialAssetsFromQuestionId: prepared.value.cloneMaterialAssetsFromQuestionId }
          : {}),
        ...(embedded.length > 0 ? { embeddedQuestionAssets: embedded } : {}),
      },
    );
  } catch (error) {
    if (
      error instanceof ConfigurationSaveError ||
      error instanceof MaterialAssetError ||
      error instanceof ProviderCatalogError ||
      error instanceof SkillRegistryError ||
      error instanceof QuestionImportError
    ) {
      throw new QuestionImportError(error.message);
    }
    throw error;
  }
}

/**
 * Creates a new draft Assessment and its ordered Questions from a parsed file.
 * On any refusal the partially created Assessment is removed; nothing existing
 * is ever modified.
 */
export async function importAssessmentConfigFile(args: {
  organizationId: number;
  file: AssessmentConfigFile;
  actor: ImportAssessmentConfigActor;
}): Promise<ImportAssessmentConfigResult> {
  const { organizationId, file, actor } = args;
  const settings = file.assessment;
  let created: AssessmentRecord | null = null;
  try {
    created = await createAssessment(organizationId, {
      name: settings.name,
      description: settings.description,
      type: settings.type,
      timeLimitSeconds: settings.timeLimitSeconds,
      dueDate: settings.dueDate,
    });
    const questionIds: number[] = [];
    const questionKeys: string[] = [];
    for (const [index, entry] of file.questions.entries()) {
      try {
        const question = await createImportedQuestion(organizationId, created.id, entry, actor);
        questionIds.push(question.id);
        questionKeys.push(question.key);
      } catch (error) {
        if (error instanceof QuestionImportError) {
          throw new QuestionImportError(`questions[${index}]: ${error.message}`);
        }
        throw error;
      }
    }
    const updated = await updateAssessmentDraft(organizationId, created.id, {
      weights: settings.weights,
      attemptPolicy: settings.attemptPolicy,
      questionIds,
    });
    if (!updated) throw new QuestionImportError("The imported Assessment could not be loaded.");
    return { ok: true, assessment: updated, questionKeys };
  } catch (error) {
    if (created) {
      // A failed import must not leave a partial draft behind.
      await removeAssessment(organizationId, created.id, { force: true }).catch(() => undefined);
    }
    if (error instanceof QuestionImportError) return { ok: false, error: error.message };
    if (error instanceof Error) return { ok: false, error: error.message };
    throw error;
  }
}
