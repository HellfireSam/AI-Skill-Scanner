import {
  DEFAULT_WEIGHTS,
  HARNESS_LIMIT_DEFAULTS,
  isAnswerKeyQuestionType,
  isWeightedQuestionType,
  type DimensionWeights,
  type FieldKind,
  type GuardrailPolicy,
  type HarnessLimits,
  type QuestionType,
  type RubricField,
} from "./types";
import { DEFAULT_FIELD_KIND, isFieldKind } from "./scoring-rules";
import { resolveTokenGoals } from "./session-limits";

// ---------------------------------------------------------------------------
// Config View sections (#181, T-R1-273 #318)
// ---------------------------------------------------------------------------

/** The group a workbench section sits in; the Index prints these as headings. */
export type ConfigSectionGroup = "question" | "scoring" | "agent" | "reference";

export const CONFIG_SECTION_GROUP_LABELS: Record<ConfigSectionGroup, string> = {
  question: "Question",
  scoring: "Scoring",
  agent: "Agent",
  reference: "Reference",
};

/**
 * The workbench's surfaces (T-R1-273 #318). The Index opens exactly one at a
 * time; each id is the section the main column renders.
 */
export type ConfigSectionId =
  | "question-design"
  | "capabilities"
  | "guardrails"
  | "attempt-policy"
  | "scoring-dimensions"
  | "rubric-fields"
  | "answer-options"
  | "ordering-items"
  | "agent-configuration"
  | "limits"
  | "reference-conversation"
  | "reference-prompt";

export interface ConfigSectionDefinition {
  id: ConfigSectionId;
  label: string;
  group: ConfigSectionGroup;
}

/**
 * The fourth surface's words for a Conversation (#183): it stores the reference
 * turns Validation replays, so it reads **Reference conversation**. One source for
 * the Index row, the section title and the route label.
 */
export const REFERENCE_CONVERSATION_LABEL = "Reference conversation";
/** The Single prompt equivalent: one Reference prompt Validation inserts and replays. */
export const REFERENCE_PROMPT_LABEL = "Reference prompt";
export const REFERENCE_PROMPT_DESCRIPTION =
  "The one prompt Validation inserts and replays; the judge scores the agent response against this Question's rubric";
export const REFERENCE_PROMPT_HINT =
  "Inserted as the examinee's single prompt for Validation. The agent's response is judged against the configured rubric, and the Question stays Not Ready until this reference prompt validates";
export const REFERENCE_CONVERSATION_DESCRIPTION = "Validation replays this conversation";

/**
 * The authored Reference prompt a saved configuration shows (ticket
 * T-20261214-001): the canonical field when the document has been re-saved under
 * the one-reference-prompt contract, otherwise the live/first legacy Test Case's
 * Reference Answer. Structural on purpose so this stays client-safe.
 */
export function referencePromptFromConfiguration(
  configuration:
    | {
        referencePrompt?: string;
        testCases: { referenceAnswer: string; isLiveCase: boolean }[];
      }
    | null
    | undefined,
): string {
  if (!configuration) return "";
  if (typeof configuration.referencePrompt === "string") return configuration.referencePrompt;
  const liveCase =
    configuration.testCases.find((testCase) => testCase.isLiveCase) ?? configuration.testCases[0];
  return liveCase?.referenceAnswer ?? "";
}

/**
 * The sections a Question Type offers, in reading order (#318).
 *
 * A pure, type-dependent helper: the page-level shell owns the active section and
 * the Index renders this list. Multiple Choice has no Agent or Reference surface
 * and keeps Question design and Answer options only. **Interim state:** for every
 * type this still includes the per-Question Capabilities, Attempt policy and
 * Scoring dimensions surfaces; the Assessment-owned ticket (#325) removes them once
 * the Assessments feature lands.
 */
export function configSectionsFor(type: QuestionType): ConfigSectionDefinition[] {
  const question: ConfigSectionDefinition[] = [
    { id: "question-design", label: "Question design", group: "question" },
  ];
  if (type === "conversation") {
    question.push({ id: "capabilities", label: "Capabilities", group: "question" });
  }
  if (isWeightedQuestionType(type)) {
    question.push({ id: "guardrails", label: "Guardrails", group: "question" });
  }

  if (type === "multiple_choice") {
    return [...question, { id: "answer-options", label: "Answer options", group: "scoring" }];
  }

  if (type === "ordering") {
    // Ordering is an answer-key Question like Multiple choice: Question design and
    // the Ordering items section (with its optional Rationale) only — no rubric,
    // Agent, Limits or Reference surface (#401).
    return [...question, { id: "ordering-items", label: "Ordering items", group: "scoring" }];
  }

  return [
    ...question,
    { id: "rubric-fields", label: "Rubric fields", group: "scoring" },
    { id: "agent-configuration", label: "Agent configuration", group: "agent" },
    { id: "limits", label: "Limits", group: "agent" },
    type === "conversation"
      ? { id: "reference-conversation", label: REFERENCE_CONVERSATION_LABEL, group: "reference" }
      : { id: "reference-prompt", label: REFERENCE_PROMPT_LABEL, group: "reference" },
  ];
}

/** The section a Question Type opens on: its answer-key editor for the answer-key types, else Question design. */
export function initialConfigSection(type: QuestionType): ConfigSectionId {
  if (type === "multiple_choice") return "answer-options";
  if (type === "ordering") return "ordering-items";
  return "question-design";
}

/** One edit link in the Validation replay log (#183). */
export interface ReplayLogEditTarget {
  label: string;
  section: ConfigSectionId;
  /** The id of the workbench plate the link scrolls into view. */
  sectionId: string;
}

/**
 * The edit links the Validation replay log offers (#183).
 *
 * Pure so the dialog does not hardcode section ids: each link closes the log,
 * switches the workbench to the section that owns the plate and scrolls it into
 * view. A Conversation stores reference turns, so its third link targets the
 * Reference conversation plate; an Open-Ended Prompt stores one Reference prompt
 * (ticket T-20261214-001). A Multiple Choice Question has no Validation, so it
 * never opens a replay log and gets no links.
 */
export function replayLogEditTargets(type: QuestionType): ReplayLogEditTarget[] {
  if (isAnswerKeyQuestionType(type)) return [];
  if (type === "open_ended") {
    return [
      { label: "Edit scoring rubric", section: "rubric-fields", sectionId: "rubric" },
      { label: "Edit agent configuration", section: "agent-configuration", sectionId: "agent" },
      { label: "Edit reference prompt", section: "reference-prompt", sectionId: "reference-prompt" },
    ];
  }
  return [
    { label: "Edit scoring rubric", section: "rubric-fields", sectionId: "rubric" },
    { label: "Edit system prompt", section: "agent-configuration", sectionId: "agent" },
    { label: "Edit reference turns", section: "reference-conversation", sectionId: "reference-conversation" },
  ];
}

/**
 * The per-type explainer under the compact page head (T-R1-273 round 8). Product
 * help copy for the Admin, not review annotation.
 */
export function configLedeFor(type: QuestionType): string {
  // Revised, one-lens page ledes (ticket T-20261214-001 rounds 3 and 7): one
  // process sentence then one scoring sentence, third-person and subject-first.
  if (type === "multiple_choice") {
    return "The examinee picks from a fixed set of options and the answer key decides the score. There is no agent and no AI assessor.";
  }
  if (type === "ordering") {
    return "The examinee arranges the items into the order the statement requires, and the authored order is the answer key. There is no agent and no AI assessor.";
  }
  if (type === "open_ended") {
    return "The examinee writes a single prompt, the agent runs it and returns the output. The AI assessor scores the output, the prompt's quality and token efficiency.";
  }
  return "The examinee works with an AI agent in chat to perform a task, then submits a final deliverable. The AI assessor scores the deliverable, the prompting across the turns and token efficiency.";
}

// ---------------------------------------------------------------------------
// Guardrail authoring (#181)
// ---------------------------------------------------------------------------

/** The task-relevance statement is required when a Conversation's guardrails save. */
export const TASK_RELEVANCE_SCOPE_REQUIRED =
  "Add what counts as task-relevant for this question before saving.";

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

/** The client-side required check for the authored task-relevance statement. */
export function taskRelevanceScopeError(scope: string): string | null {
  return scope.trim() === "" ? TASK_RELEVANCE_SCOPE_REQUIRED : null;
}

/**
 * The Config View's Limits form state: the stored limits over the defaults.
 *
 * Every key the stored Harness Profile carries must survive the round trip,
 * including ones the form does not render yet (the Goal token usage, ADR-0044),
 * because the save path PUTs the whole object back. An enumerated key list here
 * silently dropped an authored goal and re-versioned the instrument (#142).
 * The completion allowances (ticket #363) show their recommended defaults when
 * absent; the save payload keeps absence for a pre-change document.
 */
export function limitsFormState(stored: HarnessLimits | null | undefined): HarnessLimits {
  return { ...HARNESS_LIMIT_DEFAULTS, ...(stored ?? {}) };
}

/**
 * Builds the Harness limits the Config View's save path sends (#144, ticket #363).
 * The Goal token usage is included when the admin touched the field, when the
 * stored document already records one, or when the form value differs from the
 * resolved default (the current Session token limit). A Question with no recorded
 * goal therefore saved without touching the field stays goal-less: identical
 * bytes, no hash change, no configuration version. An explicit edit that happens
 * to equal the cap is still an authored instrument input and is saved, so it
 * versions and drops Ready like any other edit.
 *
 * The completion allowances are included when the stored document records them,
 * when the form value differs from the recommended default, or when the Question
 * has no stored configuration yet (a new Question authors the defaults). A
 * pre-change document saved without touching them therefore stays byte-identical
 * and gains no configuration version.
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
  const allowanceAuthored = (
    key: "completionAllowanceTokens" | "retryCompletionAllowanceTokens",
    value: number,
  ): boolean => {
    if (stored == null) return true;
    const recorded = stored[key] !== undefined && stored[key] !== null;
    return recorded || value !== HARNESS_LIMIT_DEFAULTS[key];
  };
  // Filter the form object in its own order, so a no-op payload is byte-identical
  // to the stored limits (the hash compares canonical JSON, and the equality
  // contract in tests compares key order too).
  const payload = {} as Record<string, unknown>;
  for (const [key, value] of Object.entries(form) as [keyof HarnessLimits, number | undefined][]) {
    if (key === "goalSessionTokens") {
      if (value === undefined) continue;
      const goalAuthored =
        goalTouched || goalRecorded || value !== form.maxSessionTokens;
      if (goalAuthored) payload[key] = value;
      continue;
    }
    if (key === "completionAllowanceTokens" || key === "retryCompletionAllowanceTokens") {
      if (value === undefined) continue;
      if (allowanceAuthored(key, value)) payload[key] = value;
      continue;
    }
    payload[key] = value;
  }
  return payload as unknown as HarnessLimits;
}

/**
 * **Reset to defaults** for the Agent tab's Limits section (#144, settled by #183).
 *
 * The numbers the section authors go back to `HARNESS_LIMIT_DEFAULTS`, including
 * the completion allowances (ticket #363). Every key the section does not render
 * keeps its stored value — the Engine-only caps (`maxSteps`, `maxFilesPerTurn`)
 * and, since #183, the **Goal token usage**, which is authored on the Scoring
 * tab's Token Efficiency group (#182). A visible Reset must not silently rewrite
 * a hidden number: it neither drops a recorded goal nor invents one for a
 * Question that has none.
 */
export function limitsResetFormState(current: HarnessLimits): HarnessLimits {
  const { maxSteps, maxFilesPerTurn, goalSessionTokens } = current;
  return {
    ...HARNESS_LIMIT_DEFAULTS,
    maxSteps,
    maxFilesPerTurn,
    ...(goalSessionTokens === undefined ? {} : { goalSessionTokens }),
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
    },
  ];
}

export function defaultWeights(type: QuestionType): DimensionWeights {
  return { ...DEFAULT_WEIGHTS[type] };
}

export function fieldKindFromInput(value: string): FieldKind {
  return isFieldKind(value) ? value : DEFAULT_FIELD_KIND;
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
