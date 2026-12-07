import {
  DEFAULT_WEIGHTS,
  HARNESS_LIMIT_DEFAULTS,
  type DimensionWeights,
  type FieldKind,
  type HarnessLimits,
  type McOption,
  type QuestionType,
  type RubricField,
} from "./types";
import { resolveTokenGoals } from "./session-limits";

/**
 * The Config View's Limits form state: the stored limits over the defaults.
 *
 * Every key the stored Harness Profile carries must survive the round trip,
 * including ones the form does not render yet (the Goal token usage, ADR-0044),
 * because the save path PUTs the whole object back. An enumerated key list here
 * silently dropped an authored goal and re-versioned the instrument (#142).
 */
export function limitsFormState(stored: HarnessLimits | null | undefined): HarnessLimits {
  return { ...HARNESS_LIMIT_DEFAULTS, ...(stored ?? {}) };
}

/**
 * Builds the Harness limits the Config View's save path sends (#144). The Goal
 * token usage is included only when the stored document already records one or
 * the form value differs from the resolved default (the current Session token
 * limit). A Question with no recorded goal therefore saved unchanged stays
 * goal-less: identical bytes, no hash change, no configuration version.
 *
 * The goal/limit refusal is not re-derived here: the save path runs the shared
 * `tokenGoalViolationOf` over the returned object, the same predicate the API and
 * the Ready gate use.
 */
export function limitsSavePayload(
  form: HarnessLimits,
  stored: HarnessLimits | null | undefined,
): HarnessLimits {
  const goalRecorded = resolveTokenGoals(stored).goalRecorded;
  const { goalSessionTokens, ...withoutGoal } = form;
  const goalAuthored =
    goalSessionTokens !== undefined && (goalRecorded || goalSessionTokens !== form.maxSessionTokens);
  return goalAuthored && goalSessionTokens !== undefined
    ? { ...withoutGoal, goalSessionTokens }
    : withoutGoal;
}

/**
 * **Reset to defaults** for the Limits section (#144): the numbers the section
 * authors go back to `HARNESS_LIMIT_DEFAULTS` and any explicit Goal token usage is
 * dropped, so the goal resolves to the Session token limit again. The Engine-only
 * caps the section does not render (`maxSteps`, `maxFilesPerTurn`) keep their
 * stored values — a visible Reset must not silently rewrite a hidden number.
 */
export function limitsResetFormState(current: HarnessLimits): HarnessLimits {
  const { goalSessionTokens: _goal, ...withoutGoal } = current;
  return {
    ...withoutGoal,
    maxSessionTokens: HARNESS_LIMIT_DEFAULTS.maxSessionTokens,
    maxOutputChars: HARNESS_LIMIT_DEFAULTS.maxOutputChars,
    maxTurnInputChars: HARNESS_LIMIT_DEFAULTS.maxTurnInputChars,
    maxSubmissionChars: HARNESS_LIMIT_DEFAULTS.maxSubmissionChars,
    maxFileBytes: HARNESS_LIMIT_DEFAULTS.maxFileBytes,
    maxFilesPerSubmission: HARNESS_LIMIT_DEFAULTS.maxFilesPerSubmission,
  };
}

export function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "question";
}

export function defaultPromptFields(): Omit<RubricField, "sortOrder">[] {
  return [
    {
      key: "prompt_context",
      label: "Context",
      description:
        "The prompt supplies the background the agent needs: what the data is, who it is for, or the situation being handled.",
      kind: "boolean",
      target: 1,
      weight: 1,
      dimension: "prompt",
      elicitation: null,
      sourceRef: null,
    },
    {
      key: "prompt_task",
      label: "Task",
      description:
        "The prompt states the specific action the agent must perform, in an imperative and unambiguous way.",
      kind: "boolean",
      target: 1,
      weight: 1,
      dimension: "prompt",
      elicitation: null,
      sourceRef: null,
    },
    {
      key: "prompt_role",
      label: "Role",
      description:
        "The prompt assigns the agent an explicit role or persona suited to the task (e.g. 'You are a financial auditor').",
      kind: "boolean",
      target: 1,
      weight: 1,
      dimension: "prompt",
      elicitation: null,
      sourceRef: null,
    },
    {
      key: "prompt_output_format",
      label: "Output Format",
      description:
        "The prompt specifies the exact output format: fields, ordering, delimiters, units and sentinel values.",
      kind: "boolean",
      target: 1,
      weight: 1,
      dimension: "prompt",
      elicitation: null,
      sourceRef: null,
    },
  ];
}

export function defaultWeights(type: QuestionType): DimensionWeights {
  return { ...DEFAULT_WEIGHTS[type] };
}

export function fieldKindFromInput(value: string): FieldKind {
  if (value === "count_at_least" || value === "count_at_most" || value === "boolean") return value;
  return "count_at_least";
}

export function normalizeFieldKey(label: string, existing: string[]): string {
  const base = slugify(label).replace(/-/g, "_");
  let key = base;
  let n = 2;
  while (existing.includes(key)) {
    key = `${base}_${n}`;
    n += 1;
  }
  return key;
}

export function nextOptionLabel(index: number): string {
  return String.fromCharCode(65 + index);
}

export function emptyOptions(): Omit<McOption, "id" | "sortOrder">[] {
  return [
    { label: "A", text: "", isCorrect: true },
    { label: "B", text: "", isCorrect: false },
    { label: "C", text: "", isCorrect: false },
    { label: "D", text: "", isCorrect: false },
  ];
}
