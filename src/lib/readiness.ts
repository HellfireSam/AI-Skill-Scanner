import { loadDeveloperMaterial } from "./developer-material";
import { validateWeights } from "./scoring";
import {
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
 * Structural readiness: does valid developer material exist for this Question
 * Key, is its Judging Pipeline (Open-Ended) or Golden Script (Conversation)
 * present, and can the material cover the configured output fields? Does not
 * consider validation state.
 */
export function materialGate(question: QuestionRecord): MaterialGate {
  if (question.type === "multiple_choice") {
    return { ok: false, reason: "Multiple Choice questions are scored deterministically.", material: null };
  }
  const { material, error } = loadDeveloperMaterial(question.key);
  if (error) {
    return { ok: false, reason: `Developer material invalid — ${error}`, material: null };
  }
  if (!material) {
    return {
      ok: false,
      reason: `No developer material found — a developer must implement questions/${question.key}/.`,
      material: null,
    };
  }
  if (question.type === "conversation") {
    if (!material.harness.systemPrompt) {
      return {
        ok: false,
        reason: "Harness Profile has no system prompt — Conversation needs a developer-owned agent configuration.",
        material,
      };
    }
    if (!material.goldenScript) {
      return {
        ok: false,
        reason: `No Golden Script — questions/${question.key}/golden-script.json is missing.`,
        material,
      };
    }
    const supported = new Set(["questionContext", "materials"]);
    const unknown = material.harness.templateVariables.filter((name) => !supported.has(name));
    if (unknown.length > 0) {
      return {
        ok: false,
        reason: `Harness Profile template variables unsupported for Conversation: ${unknown.join(", ")}.`,
        material,
      };
    }
    return { ok: true, reason: "Conversation developer material gate passed.", material };
  }
  if (!material.judgePath) {
    return {
      ok: false,
      reason: `No Judging Pipeline — questions/${question.key}/judge.py is missing.`,
      material,
    };
  }
  const outputFields = question.fields.filter((field) => field.dimension === "output");
  if (outputFields.length === 0) {
    return { ok: false, reason: "No output rubric fields configured.", material };
  }
  const missing = outputFields
    .filter((field) => !material.manifest.supportedFields.includes(field.key))
    .map((field) => field.label);
  if (missing.length > 0) {
    return {
      ok: false,
      reason: `Field mismatch — the Judging Pipeline cannot score ${missing.map((label) => `"${label}"`).join(", ")}.`,
      material,
    };
  }
  const missingGolden = material.manifest.testCases.filter((testCase) => testCase.goldenAnswer.trim() === "");
  if (missingGolden.length > 0) {
    return {
      ok: false,
      reason: `Missing Golden Answer for Test Case${missingGolden.length === 1 ? "" : "s"} ${missingGolden
        .map((testCase) => `"${testCase.label}"`)
        .join(", ")}.`,
      material,
    };
  }
  return { ok: true, reason: "Developer material gate passed.", material };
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
  if (question.type === "multiple_choice") {
    const correctOptions = question.options.filter((option) => option.isCorrect);
    if (correctOptions.length === 0) {
      return {
        status: "not_ready",
        reason: "Answer key incomplete — mark at least one correct option.",
        material: null,
        validation,
      };
    }
    if (question.options.length < 2) {
      return {
        status: "not_ready",
        reason: "At least two answer options are required.",
        material: null,
        validation,
      };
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
  if (validation.materialHash !== material.materialHash) {
    return {
      status: "not_ready",
      reason: "Needs revalidation — the developer material changed since the last validation.",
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
      reason: "Needs revalidation — the Harness Profile version changed since the last validation.",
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
  if (validation.configHash !== question.configHash) {
    return {
      status: "not_ready",
      reason: "Needs revalidation — the question configuration changed since the last validation.",
      material,
      validation,
    };
  }
  if (!validation.passed) {
    return {
      status: "not_ready",
      reason: validation.error
        ? `Validation failed — ${validation.error}`
        : question.type === "conversation"
          ? "Validation failed — the Golden Script replay did not meet its declared expectations."
          : "Validation failed — the Golden Answer did not score full marks on every Test Case.",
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
