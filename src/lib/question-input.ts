import {
  clampMaxAttempts,
  type AttemptAggregation,
  DEFAULT_CAPABILITIES,
  DEFAULT_WEIGHTS,
  isAttemptAggregation,
  normaliseCapabilities,
  type DimensionWeights,
  type FieldDimension,
  type FieldKind,
  type QuestionCapabilities,
  type QuestionType,
  type RubricElicitation,
  type RubricField,
} from "./types";
import { validateWeights } from "./scoring";
import { slugify } from "./question-config";
import { skillWhitelistError } from "./skills/registry";

export interface ParsedField {
  key: string;
  label: string;
  description: string;
  kind: FieldKind;
  target: number;
  weight: number;
  dimension: FieldDimension;
  /** Conversation instrument only (ADR-0036); null for Open-Ended fields. */
  elicitation: RubricElicitation | null;
  /** The field's provenance; null when the author left it blank. */
  sourceRef: string | null;
}

export interface ParsedOption {
  label: string;
  text: string;
  isCorrect: boolean;
}

export interface ParsedQuestion {
  title: string;
  functionId: number;
  type: QuestionType;
  statement: string;
  desiredAnswer: string;
  timeLimitSeconds: number;
  nRuns: number;
  dimensionWeights: DimensionWeights;
  capabilities: QuestionCapabilities;
  maxAttempts: number;
  /** The explicit Unlimited attempts policy value (#128). */
  unlimitedAttempts: boolean;
  attemptAggregation: AttemptAggregation;
  fields: ParsedField[];
  options?: ParsedOption[];
  archived?: boolean;
}

type Body = Record<string, unknown>;

function asTrimmed(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.trim();
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function isFieldKind(value: unknown): value is FieldKind {
  return value === "count_at_least" || value === "count_at_most" || value === "boolean";
}

function isFieldDimension(value: unknown): value is FieldDimension {
  return value === "output" || value === "prompt";
}

function isFieldElicitation(value: unknown): value is RubricElicitation {
  return value === "required" || value === "conditional";
}

function parseFields(raw: unknown, type: QuestionType): { ok: true; value: ParsedField[] } | { ok: false; error: string } {
  // Multiple Choice is scored by an answer key and has no rubric fields. Open-Ended
  // and Conversation both author rubric fields; Conversation adds the two
  // instrument columns (ADR-0036, #59).
  if (type === "multiple_choice") return { ok: true, value: [] };
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw)) return { ok: false, error: "fields must be an array." };
  const usedKeys = new Set<string>();
  const fields: ParsedField[] = [];
  for (const [index, entry] of raw.entries()) {
    if (!entry || typeof entry !== "object") return { ok: false, error: `fields[${index}] must be an object.` };
    const row = entry as Record<string, unknown>;
    const label = asTrimmed(row.label);
    if (!label) return { ok: false, error: `fields[${index}].label is required.` };
    const requestedKey = asTrimmed(row.key);
    let key = (requestedKey ?? slugify(label).replace(/-/g, "_")).replace(/[^a-zA-Z0-9_]/g, "_");
    let suffix = 2;
    while (usedKeys.has(key)) {
      key = `${key.replace(/_\d+$/, "")}_${suffix}`;
      suffix += 1;
    }
    usedKeys.add(key);
    if (!isFieldKind(row.kind)) return { ok: false, error: `fields[${index}].kind is invalid.` };
    if (!isFieldDimension(row.dimension)) return { ok: false, error: `fields[${index}].dimension is invalid.` };
    const target = asNumber(row.target) ?? (row.kind === "boolean" ? 1 : 0);
    if (target < 0) return { ok: false, error: `fields[${index}].target cannot be negative.` };
    const weight = asNumber(row.weight) ?? 1;
    if (weight <= 0) return { ok: false, error: `fields[${index}].weight must be greater than zero.` };
    // Elicitation is a Conversation authoring property only. Open-Ended fields
    // leave it null so their stored hashes stay exactly as they were.
    let elicitation: RubricElicitation | null = null;
    if (type === "conversation") {
      if (row.elicitation !== undefined && row.elicitation !== null && row.elicitation !== "") {
        if (!isFieldElicitation(row.elicitation)) {
          return { ok: false, error: `fields[${index}].elicitation must be required or conditional.` };
        }
        elicitation = row.elicitation;
      } else {
        // The default catalogue enables required fields; an omitted value is
        // required rather than silently conditional.
        elicitation = "required";
      }
    }
    const sourceRef = asTrimmed(row.sourceRef);
    fields.push({
      key,
      label,
      description: asTrimmed(row.description) ?? "",
      kind: row.kind,
      target,
      weight,
      dimension: row.dimension,
      elicitation,
      sourceRef: sourceRef && sourceRef !== "" ? sourceRef : null,
    });
  }
  return { ok: true, value: fields };
}

function parseOptions(raw: unknown): { ok: true; value: ParsedOption[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: "options must be an array for multiple choice questions." };
  if (raw.length < 2) return { ok: false, error: "At least two answer options are required." };
  const options: ParsedOption[] = [];
  for (const [index, entry] of raw.entries()) {
    if (!entry || typeof entry !== "object") return { ok: false, error: `options[${index}] must be an object.` };
    const row = entry as Record<string, unknown>;
    const text = asTrimmed(row.text);
    if (!text) return { ok: false, error: `options[${index}].text is required.` };
    const label = asTrimmed(row.label) ?? String.fromCharCode(65 + index);
    options.push({ label, text, isCorrect: row.isCorrect === true });
  }
  if (!options.some((option) => option.isCorrect)) {
    return { ok: false, error: "Mark at least one answer option as correct." };
  }
  return { ok: true, value: options };
}

function fieldRowsFromExisting(fields: RubricField[]): ParsedField[] {
  return fields.map((field) => ({
    key: field.key,
    label: field.label,
    description: field.description,
    kind: field.kind,
    target: field.target,
    weight: field.weight,
    dimension: field.dimension,
    elicitation: field.elicitation ?? null,
    sourceRef: field.sourceRef ?? null,
  }));
}

export function parseQuestionBody(
  body: Body,
  existing?: { type: QuestionType; title: string; functionId: number; statement: string; desiredAnswer: string; timeLimitSeconds: number; nRuns: number; dimensionWeights: DimensionWeights; capabilities: QuestionCapabilities; maxAttempts: number; unlimitedAttempts?: boolean; attemptAggregation: AttemptAggregation; fields: RubricField[]; options: { label: string; text: string; isCorrect: boolean }[]; archived: boolean },
): { ok: true; value: ParsedQuestion } | { ok: false; error: string } {
  const typeRaw = body.type ?? existing?.type;
  if (typeRaw !== "open_ended" && typeRaw !== "multiple_choice" && typeRaw !== "conversation") {
    return { ok: false, error: "type must be open_ended, multiple_choice or conversation." };
  }
  const type = typeRaw;

  const title = asTrimmed(body.title) ?? existing?.title ?? "";
  if (title.length < 3) return { ok: false, error: "Title must be at least 3 characters." };

  const functionId = asNumber(body.functionId) ?? existing?.functionId ?? 0;
  if (!Number.isInteger(functionId) || functionId <= 0) return { ok: false, error: "A valid function is required." };

  const statement = asTrimmed(body.statement) ?? existing?.statement ?? "";
  if (statement.length < 10) return { ok: false, error: "Problem statement must be at least 10 characters." };

  // ADR-0028: Materials live only in the configuration document. Rejecting the
  // old shell field explicitly keeps one source of truth instead of silently
  // ignoring a value the caller believes it saved.
  if (body.materials !== undefined) {
    return { ok: false, error: "Materials are edited in the configuration document, not on the question shell." };
  }

  const desiredAnswer = asTrimmed(body.desiredAnswer) ?? existing?.desiredAnswer ?? "";

  const timeLimitSeconds = Math.round(
    Math.min(3600, Math.max(30, asNumber(body.timeLimitSeconds) ?? existing?.timeLimitSeconds ?? 600)),
  );
  const nRuns = Math.round(Math.min(5, Math.max(1, asNumber(body.nRuns) ?? existing?.nRuns ?? 1)));

  const weights: DimensionWeights = { ...(existing?.dimensionWeights ?? DEFAULT_WEIGHTS[type]) };
  if (body.dimensionWeights && typeof body.dimensionWeights === "object") {
    const provided = body.dimensionWeights as Record<string, unknown>;
    for (const key of Object.keys(weights) as (keyof DimensionWeights)[]) {
      const value = asNumber(provided[key]);
      if (value !== null) weights[key] = Math.max(0, value);
    }
  }
  const weightCheck = validateWeights(type, weights);
  if (!weightCheck.ok) return { ok: false, error: weightCheck.error ?? "Dimension weights are invalid." };

  const fieldsResult = parseFields(
    body.fields !== undefined ? body.fields : existing ? fieldRowsFromExisting(existing.fields) : [],
    type,
  );
  if (!fieldsResult.ok) return { ok: false, error: fieldsResult.error };

  let options: ParsedOption[] | undefined;
  if (type === "multiple_choice") {
    const rawOptions = body.options !== undefined ? body.options : existing?.options;
    const optionResult = parseOptions(rawOptions);
    if (!optionResult.ok) return { ok: false, error: optionResult.error };
    options = optionResult.value;
  }

  // Capabilities are orthogonal admin-owned configuration. Browser-supplied JSON
  // is normalised to the canonical shape; omitted values keep the current rule.
  const capabilities: QuestionCapabilities =
    body.capabilities !== undefined
      ? normaliseCapabilities(body.capabilities)
      : existing
        ? normaliseCapabilities(existing.capabilities)
        : normaliseCapabilities(DEFAULT_CAPABILITIES);

  // Skills are a whitelist of registered, developer-defined packages: a name the
  // deployment does not contain (or a deployment with Skill execution disabled)
  // is refused instead of being stored as an unenforceable promise (ADR-0035).
  const skillError = skillWhitelistError(capabilities.skills);
  if (skillError !== null) return { ok: false, error: skillError };

  // Attempt Policy is admin-editable and deliberately excluded from the config
  // hash, so changing it does not invalidate the validation certificate.
  const maxAttempts = clampMaxAttempts(asNumber(body.maxAttempts) ?? existing?.maxAttempts);
  const unlimitedAttempts =
    typeof body.unlimitedAttempts === "boolean" ? body.unlimitedAttempts : existing?.unlimitedAttempts === true;
  const attemptAggregation = isAttemptAggregation(body.attemptAggregation)
    ? body.attemptAggregation
    : existing?.attemptAggregation ?? "highest";

  const archived = typeof body.archived === "boolean" ? body.archived : existing?.archived ?? false;

  return {
    ok: true,
    value: {
      title,
      functionId,
      type,
      statement,
      desiredAnswer,
      timeLimitSeconds,
      nRuns,
      dimensionWeights: weights,
      capabilities,
      maxAttempts,
      unlimitedAttempts,
      attemptAggregation,
      fields: fieldsResult.value,
      options,
      archived,
    },
  };
}
