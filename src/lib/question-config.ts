import {
  DEFAULT_WEIGHTS,
  type DimensionWeights,
  type FieldKind,
  type McOption,
  type QuestionType,
  type RubricField,
} from "./types";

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
