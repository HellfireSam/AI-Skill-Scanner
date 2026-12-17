import {
  clampMaxAttempts,
  type AllowCopySettings,
  type AttemptAggregation,
  DEFAULT_ALLOW_COPY,
  DEFAULT_CAPABILITIES,
  DEFAULT_WEIGHTS,
  isAnswerKeyQuestionType,
  isAttemptAggregation,
  isWeightedQuestionType,
  RATIONALE_MAX_LENGTH,
  normaliseCapabilities,
  type DimensionWeights,
  type FieldDimension,
  type FieldKind,
  type QuestionCapabilities,
  type QuestionType,
  type RubricField,
} from "./types";
import { validateWeights } from "./scoring";
import { fieldTargetError, isFieldKind, SCORING_RULES } from "./scoring-rules";
import { slugify } from "./question-config";
import { skillWhitelistError } from "./skills/registry";
import { withFixedConversationRubrics } from "./conversation-fixed-rubrics";
import { isPromptingCustomisationEnabled } from "./feature-flags";
import { normaliseProblemStatementReferences } from "./conversation-template";
import { defaultOrderingItemPayloads } from "./ordering";
import { isAuthoredFieldBehaviour, type AuthoredFieldBehaviour } from "./classification-taxonomy";

export interface ParsedField {
  key: string;
  label: string;
  description: string;
  kind: FieldKind;
  target: number;
  weight: number;
  dimension: FieldDimension;
  /** Optional per-Question guidance the assessor receives with the field. */
  guidance: string | null;
  /** Authored Behaviour tag on a Deliverable field; null on untagged/other fields. */
  behaviour: AuthoredFieldBehaviour | null;
}

export interface ParsedOption {
  label: string;
  text: string;
  isCorrect: boolean;
}

/**
 * The historical Question time-limit default (the `questions.time_limit_seconds`
 * column default). Question-level time-limit authoring is retired (spec §3): a
 * Question no longer authors a limit, but the stored value stays readable.
 */
export const DEFAULT_QUESTION_TIME_LIMIT_SECONDS = 600;

export interface ParsedQuestion {
  title: string;
  functionId: number | null;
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
  /** Multiple choice options or the Ordered items in authored (answer-key) order. */
  options?: ParsedOption[];
  /** Answer-key only: the optional examinee-facing rationale (#326). */
  rationale: string;
  /** The three per-Question Allow copying settings (#389). */
  allowCopy: AllowCopySettings;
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

function isFieldDimension(value: unknown): value is FieldDimension {
  return value === "output" || value === "prompt";
}

function parseFields(
  raw: unknown,
  type: QuestionType,
  existingFields: RubricField[] = [],
): { ok: true; value: ParsedField[] } | { ok: false; error: string } {
  // An answer-key Question is scored deterministically and has no rubric fields;
  // the weighted types author them.
  if (isAnswerKeyQuestionType(type)) return { ok: true, value: [] };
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
    // A retired rule stays readable on the stored field that carries it, but a new
    // or renamed field cannot be authored with it (#207). The editor does not offer
    // it; this is the save-path guard behind that.
    if (SCORING_RULES[row.kind].retired) {
      const retained = existingFields.some((field) => field.key === key && field.kind === row.kind);
      if (!retained) {
        return {
          ok: false,
          error: `fields[${index}].kind: ${SCORING_RULES[row.kind].label} is retired from authoring and cannot be used on a new field.`,
        };
      }
    }
    if (!isFieldDimension(row.dimension)) return { ok: false, error: `fields[${index}].dimension is invalid.` };
    const target = asNumber(row.target) ?? (row.kind === "boolean" ? 1 : 0);
    // The canonical rule definition owns the Target Value contract (#202/#203).
    const targetError = fieldTargetError(row.kind, target);
    if (targetError !== null) return { ok: false, error: `fields[${index}].target: ${targetError}` };
    const weight = asNumber(row.weight) ?? 1;
    if (weight <= 0) return { ok: false, error: `fields[${index}].weight must be greater than zero.` };
    // The retired Applies-to value (#164) and the retired source reference are
    // tolerated on an old save payload and ignored: portability keeps old files
    // readable, but neither is stored or written again.
    const guidance = asTrimmed(row.guidance);
    // The authored Behaviour tag applies to any Rubric Field (#385/#390): the
    // taxonomy owns the allowed values, so a new behaviour needs no parser edit.
    let behaviour: AuthoredFieldBehaviour | null = null;
    const rawBehaviour = asTrimmed(row.behaviour);
    if (rawBehaviour !== null && rawBehaviour !== "") {
      if (!isAuthoredFieldBehaviour(rawBehaviour)) {
        return { ok: false, error: `fields[${index}].behaviour is invalid.` };
      }
      behaviour = rawBehaviour;
    }
    fields.push({
      key,
      label,
      description: asTrimmed(row.description) ?? "",
      kind: row.kind,
      target,
      weight,
      dimension: row.dimension,
      guidance: guidance && guidance !== "" ? guidance : null,
      behaviour,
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

/**
 * Ordering items are authored top-to-bottom and the order **is** the answer key
 * (#401). Unlike Multiple choice options, an incomplete item list is saveable —
 * the Ready gate names fewer-than-two, empty and duplicate items — so this parser
 * trims text and assigns position labels without a correctness flag.
 */
function parseOrderingItems(raw: unknown): { ok: true; value: ParsedOption[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: "options must be an array of ordering items." };
  const items: ParsedOption[] = [];
  for (const [index, entry] of raw.entries()) {
    if (!entry || typeof entry !== "object") return { ok: false, error: `options[${index}] must be an object.` };
    const row = entry as Record<string, unknown>;
    const text = typeof row.text === "string" ? row.text.trim() : "";
    items.push({ label: String(index + 1), text, isCorrect: false });
  }
  return { ok: true, value: items };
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
    guidance: field.guidance ?? null,
    behaviour: field.behaviour ?? null,
  }));
}

function parseAllowCopy(
  raw: unknown,
  existing: AllowCopySettings,
): { ok: true; value: AllowCopySettings } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: { ...existing } };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "allowCopy must be an object with its three Boolean settings." };
  }
  const row = raw as Record<string, unknown>;
  const value = { ...existing };
  for (const key of ["problemStatement", "expectedOutput", "materials"] as const) {
    if (row[key] === undefined) continue;
    if (typeof row[key] !== "boolean") {
      return { ok: false, error: `allowCopy.${key} must be true or false.` };
    }
    value[key] = row[key];
  }
  return { ok: true, value };
}

export function parseQuestionBody(
  body: Body,
  existing?: { type: QuestionType; title: string; functionId: number | null; statement: string; desiredAnswer: string; timeLimitSeconds: number; nRuns: number; dimensionWeights: DimensionWeights; capabilities: QuestionCapabilities; maxAttempts: number; unlimitedAttempts?: boolean; attemptAggregation: AttemptAggregation; fields: RubricField[]; options: { label: string; text: string; isCorrect: boolean }[]; rationale?: string; allowCopy?: AllowCopySettings; archived: boolean },
): { ok: true; value: ParsedQuestion } | { ok: false; error: string } {
  const typeRaw = body.type ?? existing?.type;
  if (
    typeRaw !== "open_ended" &&
    typeRaw !== "multiple_choice" &&
    typeRaw !== "conversation" &&
    typeRaw !== "ordering"
  ) {
    return { ok: false, error: "type must be open_ended, multiple_choice, conversation or ordering." };
  }
  const type = typeRaw;

  const title = asTrimmed(body.title) ?? existing?.title ?? "";
  if (title.length < 3) return { ok: false, error: "Title must be at least 3 characters." };

  // Function-free Questions (#325): Function membership is never authored on a
  // Question; a stored legacy value is kept when the body omits it.
  const rawFunctionId = body.functionId === undefined ? existing?.functionId ?? null : body.functionId;
  const functionId = rawFunctionId === null ? null : asNumber(rawFunctionId);
  if (functionId !== null && (!Number.isInteger(functionId) || functionId <= 0)) {
    return { ok: false, error: "functionId must be a positive integer when supplied." };
  }

  const statement = asTrimmed(body.statement) ?? existing?.statement ?? "";
  if (statement.length < 10) return { ok: false, error: "Problem statement must be at least 10 characters." };

  // ADR-0028: Materials live only in the configuration document. Rejecting the
  // old shell field explicitly keeps one source of truth instead of silently
  // ignoring a value the caller believes it saved.
  if (body.materials !== undefined) {
    return { ok: false, error: "Materials are edited in the configuration document, not on the question shell." };
  }

  const desiredAnswer = asTrimmed(body.desiredAnswer) ?? existing?.desiredAnswer ?? "";

  // Question-level time-limit authoring is retired (spec §3): the save path never
  // rewrites the stored Question limit. An existing Question keeps its historical
  // value exactly; a new Question takes the column's historical default. A value
  // supplied by an older client or configuration file is tolerated but ignored.
  const timeLimitSeconds = existing?.timeLimitSeconds ?? DEFAULT_QUESTION_TIME_LIMIT_SECONDS;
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
    existing?.fields ?? [],
  );
  if (!fieldsResult.ok) return { ok: false, error: fieldsResult.error };
  // Prompting customisation (#390): by default the Conversation's Prompting
  // Rubric Fields are authored like Deliverable fields (including zero Prompting
  // fields). When the deployment kill switch is off, the fixed five remain
  // locked: submitted prompt rows reduce to the default five with only their
  // guidance preserved (the #281/#289 normalisation). Deliverable rows are
  // always authored.
  let parsedFields = fieldsResult.value;
  if (type === "conversation" && !isPromptingCustomisationEnabled()) {
    parsedFields = withFixedConversationRubrics(parsedFields).map((field) => ({
      key: field.key,
      label: field.label,
      description: field.description,
      kind: field.kind,
      target: field.target,
      weight: field.weight,
      dimension: field.dimension,
      guidance: field.guidance ?? null,
      behaviour: field.behaviour ?? null,
    }));
  }

  // New authoring writes {{problemStatement}}; a legacy {{questionContext}} in a
  // saved criterion/guidance is normalised on save (#322). Answer-key Questions
  // have no rubric fields or templates, so the normalisation is weighted-ready.
  if (isWeightedQuestionType(type)) {
    parsedFields = parsedFields.map((field) => ({
      ...field,
      description: normaliseProblemStatementReferences(field.description),
      guidance: field.guidance === null ? null : normaliseProblemStatementReferences(field.guidance),
    }));
  }

  let options: ParsedOption[] | undefined;
  let rationale = "";
  // Answer options are the Multiple choice presentation of an answer-key answer;
  // the optional Rationale is shared by every answer-key Question Type (#326).
  if (type === "multiple_choice") {
    const rawOptions = body.options !== undefined ? body.options : existing?.options;
    const optionResult = parseOptions(rawOptions);
    if (!optionResult.ok) return { ok: false, error: optionResult.error };
    options = optionResult.value;
  }
  if (type === "ordering") {
    // A newly created Ordering Question starts with a default set of empty items;
    // an existing one keeps its list when the body omits it.
    const rawItems =
      body.options !== undefined
        ? body.options
        : existing?.options !== undefined
          ? existing.options
          : defaultOrderingItemPayloads();
    const itemResult = parseOrderingItems(rawItems);
    if (!itemResult.ok) return { ok: false, error: itemResult.error };
    options = itemResult.value;
  }
  if (isAnswerKeyQuestionType(type)) {
    // The optional rationale is examinee-facing after answering and never scored
    // (#326); a whitespace-only value stores as none.
    const rawRationale = body.rationale ?? existing?.rationale ?? "";
    if (typeof rawRationale !== "string") return { ok: false, error: "Rationale must be text." };
    rationale = rawRationale.trim();
    if (rationale.length > RATIONALE_MAX_LENGTH) {
      return { ok: false, error: `Rationale must be ${RATIONALE_MAX_LENGTH} characters or fewer.` };
    }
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

  const allowCopyResult = parseAllowCopy(body.allowCopy, existing?.allowCopy ?? DEFAULT_ALLOW_COPY);
  if (!allowCopyResult.ok) return { ok: false, error: allowCopyResult.error };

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
      fields: parsedFields,
      options,
      rationale,
      allowCopy: allowCopyResult.value,
      archived,
    },
  };
}
