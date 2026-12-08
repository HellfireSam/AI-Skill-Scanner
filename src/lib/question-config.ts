import {
  DEFAULT_WEIGHTS,
  HARNESS_LIMIT_DEFAULTS,
  type DimensionWeights,
  type FieldKind,
  type GuardrailPolicy,
  type HarnessLimits,
  type QuestionType,
  type RubricField,
} from "./types";
import { resolveTokenGoals } from "./session-limits";

// ---------------------------------------------------------------------------
// Config View tabs (#181)
// ---------------------------------------------------------------------------

/** The workbench's task tabs. Question, Scoring, Agent and Validation. */
export type ConfigTab = "question" | "assessment" | "agent" | "validation";

export interface ConfigTabDefinition {
  id: ConfigTab;
  label: string;
}

/**
 * The tabs a Question Type offers, in reading order (#181).
 *
 * A pure, type-dependent helper: the page-level shell owns the active tab, the
 * workbench renders this list, and the replay-log edit links (#183) resolve the
 * tab a section lives on through the same function. Multiple Choice has no Agent
 * or Validation tab, so it keeps Question and Scoring only.
 */
export function configTabsFor(type: QuestionType): ConfigTabDefinition[] {
  const tabs: ConfigTabDefinition[] = [
    { id: "question", label: "Question" },
    // Scoring serves every Question Type (ADR-0036, #59).
    { id: "assessment", label: "Scoring" },
  ];
  if (type === "multiple_choice") return tabs;
  return [
    ...tabs,
    { id: "agent", label: "Agent" },
    { id: "validation", label: "Validation" },
  ];
}

/** The tab a Question Type opens on: Scoring for Multiple Choice, else Question. */
export function initialConfigTab(type: QuestionType): ConfigTab {
  return type === "multiple_choice" ? "assessment" : "question";
}

// ---------------------------------------------------------------------------
// Guardrail authoring (#181)
// ---------------------------------------------------------------------------

/** The on-topic statement is required when a Conversation's guardrails save. */
export const ON_TOPIC_SCOPE_REQUIRED = "Add what counts as on-topic for this question before saving.";

/**
 * The save-side guardrail shape (#181): both guardrails are always enforced.
 *
 * The Config View no longer authors an enable toggle, an action or a classifier,
 * so a workbench save always stores both guardrails on and the relevance
 * guardrail always blocks. The stored classification Model and the two confidence
 * thresholds round-trip untouched. The engine keeps honouring a historical
 * Session's snapshotted policy, so old configurations stay enforced as they were.
 */
export function alwaysOnGuardrailPolicy(policy: GuardrailPolicy): GuardrailPolicy {
  return {
    modelId: policy.modelId,
    promptInjection: { ...policy.promptInjection, enabled: true },
    taskRelevance: { ...policy.taskRelevance, enabled: true, action: "block" },
  };
}

/** The client-side required check for the authored on-topic statement. */
export function onTopicScopeError(scope: string): string | null {
  return scope.trim() === "" ? ON_TOPIC_SCOPE_REQUIRED : null;
}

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
 * token usage is included when the admin touched the field, when the stored
 * document already records one, or when the form value differs from the resolved
 * default (the current Session token limit). A Question with no recorded goal
 * therefore saved without touching the field stays goal-less: identical bytes, no
 * hash change, no configuration version. An explicit edit that happens to equal
 * the cap is still an authored instrument input and is saved, so it versions and
 * drops Ready like any other edit.
 *
 * The goal/limit refusal is not re-derived here: the save path runs the shared
 * `tokenGoalViolationOf` over the returned object, the same predicate the API and
 * the Ready gate use.
 */
export function limitsSavePayload(
  form: HarnessLimits,
  stored: HarnessLimits | null | undefined,
  goalTouched = false,
): HarnessLimits {
  const goalRecorded = resolveTokenGoals(stored).goalRecorded;
  const { goalSessionTokens, ...withoutGoal } = form;
  if (goalSessionTokens === undefined) return withoutGoal;
  const goalAuthored =
    goalTouched || goalRecorded || goalSessionTokens !== form.maxSessionTokens;
  return goalAuthored ? { ...withoutGoal, goalSessionTokens } : withoutGoal;
}

/**
 * **Reset to defaults** for the Limits section (#144): the numbers the section
 * authors go back to `HARNESS_LIMIT_DEFAULTS` and any explicit Goal token usage is
 * dropped, so the goal resolves to the Session token limit again. The Engine-only
 * caps the section does not render (`maxSteps`, `maxFilesPerTurn`) keep their
 * stored values — a visible Reset must not silently rewrite a hidden number.
 */
export function limitsResetFormState(current: HarnessLimits): HarnessLimits {
  const { maxSteps, maxFilesPerTurn } = current;
  return {
    ...HARNESS_LIMIT_DEFAULTS,
    maxSteps,
    maxFilesPerTurn,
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
