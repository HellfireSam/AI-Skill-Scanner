import { loadPipeline } from "./registry";
import { validateWeights } from "./scoring";
import type { PipelineManifestEntry, QuestionRecord, Readiness, ValidationRecord } from "./types";

export interface PipelineGate {
  ok: boolean;
  reason: string;
  entry: PipelineManifestEntry | null;
}

/**
 * Structural readiness: does a valid pipeline exist for this question and can it
 * score every configured output field? Does not consider validation state.
 */
export function pipelineGate(question: QuestionRecord): PipelineGate {
  if (question.type === "multiple_choice") {
    return { ok: false, reason: "Multiple Choice questions are scored deterministically.", entry: null };
  }
  const { entry, error } = loadPipeline(question.key);
  if (error) {
    return { ok: false, reason: `Pipeline manifest invalid — ${error}`, entry: null };
  }
  if (!entry) {
    return {
      ok: false,
      reason: `No pipeline found — a developer must implement pipelines/${question.key}/.`,
      entry: null,
    };
  }
  const outputFields = question.fields.filter((field) => field.dimension === "output");
  if (outputFields.length === 0) {
    return { ok: false, reason: "No output rubric fields configured.", entry };
  }
  const missing = outputFields
    .filter((field) => !entry.manifest.supportedFields.includes(field.key))
    .map((field) => field.label);
  if (missing.length > 0) {
    return {
      ok: false,
      reason: `Field mismatch — the pipeline cannot score ${missing.map((label) => `"${label}"`).join(", ")}.`,
      entry,
    };
  }
  return { ok: true, reason: "Pipeline gate passed.", entry };
}

export function checkReadiness(question: QuestionRecord, validation: ValidationRecord | null): Readiness {
  if (question.archived) {
    return {
      status: "not_ready",
      reason: "Archived — hidden from examinees.",
      pipeline: null,
      validation,
    };
  }
  const weightCheck = validateWeights(question.type, question.dimensionWeights);
  if (!weightCheck.ok) {
    return {
      status: "not_ready",
      reason: weightCheck.error ?? "Dimension weights are invalid.",
      pipeline: null,
      validation,
    };
  }
  if (question.type === "multiple_choice") {
    const correctOptions = question.options.filter((option) => option.isCorrect);
    if (correctOptions.length === 0) {
      return {
        status: "not_ready",
        reason: "Answer key incomplete — mark at least one correct option.",
        pipeline: null,
        validation,
      };
    }
    if (question.options.length < 2) {
      return {
        status: "not_ready",
        reason: "At least two answer options are required.",
        pipeline: null,
        validation,
      };
    }
    return {
      status: "ready",
      reason: "Ready — deterministic answer key.",
      pipeline: null,
      validation,
    };
  }

  const gate = pipelineGate(question);
  if (!gate.ok) {
    return { status: "not_ready", reason: gate.reason, pipeline: gate.entry, validation };
  }
  const entry = gate.entry;
  if (!validation) {
    return {
      status: "not_ready",
      reason: "Not validated — run pipeline validation in the Config View.",
      pipeline: entry,
      validation: null,
    };
  }
  if (validation.pipelineHash !== entry?.hash) {
    return {
      status: "not_ready",
      reason: "Needs revalidation — the pipeline code changed since the last validation.",
      pipeline: entry,
      validation,
    };
  }
  if (validation.configHash !== question.configHash) {
    return {
      status: "not_ready",
      reason: "Needs revalidation — the question configuration changed since the last validation.",
      pipeline: entry,
      validation,
    };
  }
  if (!validation.passed) {
    return {
      status: "not_ready",
      reason: "Validation failed — the golden answer did not score full marks on every test case.",
      pipeline: entry,
      validation,
    };
  }
  const validatedAt = new Date(validation.createdAt);
  return {
    status: "ready",
    reason: `Ready — last validated ${validatedAt.toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    })}.`,
    pipeline: entry,
    validation,
  };
}
