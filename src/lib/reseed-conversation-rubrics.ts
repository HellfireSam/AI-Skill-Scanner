/**
 * The grandfather/reseed policy for existing Conversation Questions (#289,
 * follow-up to #281/#284).
 *
 * The policy has two halves:
 *
 * 1. **Grandfather stored history.** A Question keeps the rubric rows its stored
 *    configuration versions were saved with. Those versions are immutable, a
 *    historical Attempt or Validation resolves against its pinned version, and
 *    nothing rewrites them.
 * 2. **Force the fixed model on the next save.** The save path normalises a
 *    Conversation instrument to the fixed five Conversation rubrics (each with its
 *    per-Question guidance) plus the authored Deliverable rows
 *    (`withFixedConversationRubrics`); `saveQuestionConfiguration` also converts
 *    legacy inline text Materials into immutable Question Assets (#291).
 *
 * `reseedConversationRubrics` is the one-off path that applies the same rules to a
 * whole bank (pilot or dev) without waiting for a human to open every Question: it
 * writes a new configuration version for each Conversation Question that still
 * carries pre-fix prompt rows, is missing a Deliverable row, or still has an inline
 * text Material. It is idempotent and reports what it changed.
 */

import {
  FIXED_CONVERSATION_KEYS,
  withFixedConversationRubrics,
} from "./conversation-fixed-rubrics";
import { saveQuestionConfiguration } from "./configuration-service";
import { listQuestions, getQuestionByKey, type ConfigurationActor } from "./repository";
import type { QuestionRecord, RubricField } from "./types";

/**
 * The one demo Deliverable row the reseed authors when a Conversation Question
 * has none. It is **pilot/dev authoring for a bank that predates the
 * Deliverable-from-blank gate (#284)**, not a platform default: a new Question
 * still author its own case-specific Deliverable field.
 */
export function reseedDeliverableField(): RubricField {
  return {
    key: "del_delivers_response",
    label: "Delivers the requested response",
    description:
      "The submission delivers the response the task asked for, in the requested form, using the case facts rather than generic advice.",
    kind: "boolean",
    target: 1,
    weight: 1,
    dimension: "output",
    sourceRef: "This case's brief",
    guidance: null,
    sortOrder: FIXED_CONVERSATION_KEYS.length,
  };
}

export interface ConversationReseedEntry {
  key: string;
  title: string;
  previousFields: string[];
  nextFields: string[];
  /** The seed's demo Deliverable row was added because the Question had none. */
  addedDeliverable: boolean;
  /** Legacy inline text Materials the save converts into immutable Assets. */
  legacyTextMaterials: number;
  previousConfigurationVersion: number | null;
  configurationVersion: number | null;
  changed: boolean;
  /** Set only for a Question that cannot be reseeded (for example, no configuration). */
  skipped?: string;
}

export interface ConversationReseedSummary {
  organizationId: number;
  dryRun: boolean;
  entries: ConversationReseedEntry[];
  changed: number;
}

export interface ReseedConversationRubricsOptions {
  /** Report what would change without writing configuration versions. */
  dryRun?: boolean;
  /** Actor recorded on the new configuration versions. */
  actor?: ConfigurationActor;
}

const RESEED_ACTOR: ConfigurationActor = { userId: null, name: "Conversation rubric reseed" };

function fieldSignature(fields: readonly RubricField[]): string {
  return JSON.stringify(
    fields.map((field) => ({
      key: field.key,
      label: field.label,
      description: field.description,
      dimension: field.dimension,
      kind: field.kind,
      target: field.target,
      weight: field.weight,
      guidance: field.guidance ?? null,
      behaviour: field.behaviour ?? null,
    })),
  );
}

function nextFieldsFor(question: QuestionRecord): { fields: RubricField[]; addedDeliverable: boolean } {
  const fixed = withFixedConversationRubrics(question.fields);
  if (fixed.some((field) => field.dimension === "output")) {
    return { fields: fixed, addedDeliverable: false };
  }
  return { fields: [...fixed, reseedDeliverableField()], addedDeliverable: true };
}

function legacyTextMaterialCount(question: QuestionRecord): number {
  return question.materials.filter((item) => item.kind === "text" && (item.text ?? "").trim() !== "").length;
}

/**
 * Applies the grandfather/reseed policy to every Conversation Question in one
 * Organization (#289). A Question is left untouched when its instrument is already
 * the fixed model with at least one Deliverable row and it has no legacy text
 * Material; otherwise one new immutable configuration version is written through
 * `saveQuestionConfiguration` (so the Material conversion and hashing are the same
 * as a manual save).
 */
export async function reseedConversationRubrics(
  organizationId: number,
  options: ReseedConversationRubricsOptions = {},
): Promise<ConversationReseedSummary> {
  const actor = options.actor ?? RESEED_ACTOR;
  const dryRun = options.dryRun === true;
  const questions = (await listQuestions(organizationId)).filter((question) => question.type === "conversation");
  const entries: ConversationReseedEntry[] = [];
  for (const question of questions) {
    const previousFields = question.fields.map((field) => field.key);
    if (!question.configuration) {
      entries.push({
        key: question.key,
        title: question.title,
        previousFields,
        nextFields: previousFields,
        addedDeliverable: false,
        legacyTextMaterials: legacyTextMaterialCount(question),
        previousConfigurationVersion: question.configurationVersion,
        configurationVersion: question.configurationVersion,
        changed: false,
        skipped: "No database configuration — configure the Question before reseeding it.",
      });
      continue;
    }
    const { fields, addedDeliverable } = nextFieldsFor(question);
    const legacyTextMaterials = legacyTextMaterialCount(question);
    const changed =
      fieldSignature(fields) !== fieldSignature(question.fields) || legacyTextMaterials > 0;
    const entry: ConversationReseedEntry = {
      key: question.key,
      title: question.title,
      previousFields,
      nextFields: fields.map((field) => field.key),
      addedDeliverable,
      legacyTextMaterials,
      previousConfigurationVersion: question.configurationVersion,
      configurationVersion: question.configurationVersion,
      changed,
    };
    if (changed && !dryRun) {
      await saveQuestionConfiguration(
        organizationId,
        question.key,
        actor,
        {
          shell: {
            functionId: question.functionId,
            title: question.title,
            type: question.type,
            statement: question.statement,
            desiredAnswer: question.desiredAnswer,
            timeLimitSeconds: question.timeLimitSeconds,
            nRuns: question.nRuns,
            dimensionWeights: question.dimensionWeights,
            capabilities: question.capabilities,
            maxAttempts: question.maxAttempts,
            unlimitedAttempts: question.unlimitedAttempts === true,
            attemptAggregation: question.attemptAggregation,
            fields,
            options: question.options.map((option) => ({
              label: option.label,
              text: option.text,
              isCorrect: option.isCorrect,
            })),
            archived: question.archived,
          },
          configuration: question.configuration,
        },
      );
      const reloaded = await getQuestionByKey(organizationId, question.key);
      entry.configurationVersion = reloaded?.configurationVersion ?? null;
    }
    entries.push(entry);
  }
  return {
    organizationId,
    dryRun,
    entries,
    changed: entries.filter((entry) => entry.changed).length,
  };
}

/** A human-readable summary the reseed script prints. */
export function formatReseedSummary(summary: ConversationReseedSummary): string[] {
  const lines = [
    `${summary.dryRun ? "Dry run" : "Reseeded"} ${summary.changed} of ${summary.entries.length} Conversation Question(s).`,
  ];
  for (const entry of summary.entries) {
    if (entry.skipped !== undefined) {
      lines.push(`  - ${entry.key}: skipped — ${entry.skipped}`);
      continue;
    }
    if (!entry.changed) {
      lines.push(`  - ${entry.key}: already on the fixed model (${entry.nextFields.length} fields).`);
      continue;
    }
    const parts = [
      `fields ${entry.previousFields.length} → ${entry.nextFields.length}`,
      entry.addedDeliverable ? "added a Deliverable row" : null,
      entry.legacyTextMaterials > 0
        ? `converted ${entry.legacyTextMaterials} legacy text Material(s)`
        : null,
      `version ${entry.previousConfigurationVersion ?? "—"} → ${entry.configurationVersion ?? "—"}`,
    ].filter((part): part is string => part !== null);
    lines.push(`  - ${entry.key}: ${parts.join(", ")}.`);
  }
  return lines;
}
