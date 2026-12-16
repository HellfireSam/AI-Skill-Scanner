/**
 * Conversation judge protocol version 4 (ADR-0036, tickets #57/#176).
 *
 * A superset of the judge-only protocol v2: the worker consumes the **pinned**
 * configuration snapshot, the Active Path with Turn ids and quotes, the declared
 * Submission and its attachments' extracted text, the branch counts as revision
 * context and the computed evidence inputs. It returns one judged entry per
 * rubric field with a value, an `elicited` state (with a reason when false), a
 * Turn anchor and a verbatim quote for a positive prompt verdict, a supporting
 * evidence note (required for Deliverable verdicts, which are judged from the
 * Submission and carry no Turn anchor), and judge agreement when more than one
 * pass ran.
 *
 * Version 4 (#176) adds the per-field material the redesigned Session report
 * renders instead of raw judge output: a one-line `overview`, a `criteria`
 * explanation for this particular answer, the counted/found items as structured
 * `evidenceItems` rows (item, description, optional verbatim quote and note) and
 * an explicit performance signal — a `tip` when the field is short of its
 * target, or `noAction` when it is met in full. The fields are optional on the
 * stored result so a historical Attempt still renders the evidence it stored; a
 * live worker reply must carry them (see `requireCommentary`).
 *
 * The payload is assembled from the Event log / frozen evidence, never from live
 * reads: a displaced branch Turn, the Reference Conversation or another
 * examinee's data must never enter it. Nothing here talks to the database.
 */

import type {
  FieldCommentary,
  FieldDimension,
  FieldEvidenceItem,
  FieldKind,
  HarnessLimits,
  QuestionCapabilities,
  RubricField,
  TokenUsage,
} from "../types";
import { fieldMeetsTarget } from "../scoring";
import type { JudgeLlmConfig } from "./protocol";

export const CONVERSATION_JUDGE_PROTOCOL_VERSION = 5;

export type ConversationJudgeProtocolVersion = typeof CONVERSATION_JUDGE_PROTOCOL_VERSION;

/** One Material Item as the judge sees it (pinned configuration, not a live read). */
export interface ConversationJudgeMaterial {
  id: string;
  kind: string;
  title: string;
  /** Delivered text for a text Material; a short note for a file/image Material. */
  text: string;
  deliveredToExaminee: boolean;
  deliveredToAgent: boolean;
}

/** One Turn on the Active Path: the examinee's input and the agent's reply. */
export interface ConversationJudgeTurn {
  turnId: number;
  examineeInput: string;
  agentOutput: string;
}

/** One confirmed-final-response attachment, with the extracted text the judge may read. */
export interface ConversationJudgeAttachment {
  artifactId: number;
  filename: string;
  mimeType: string;
  text: string;
}

/** The pinned instrument fields the judge must verdict, one entry each. */
export interface ConversationJudgeFieldSpec {
  key: string;
  label: string;
  description: string;
  kind: FieldKind;
  target: number;
  weight: number;
  dimension: FieldDimension;
  sourceRef: string | null;
}

/** Computed evidence inputs: the numbers the engine already measures. */
export interface ConversationJudgeEvidence {
  tokens: TokenUsage;
  timeSpentMs: number;
  timeLimitSeconds: number;
  agentDurationMs: number;
  executionBudgetMs: number;
}

export interface ConversationJudgeRequest {
  protocolVersion: typeof CONVERSATION_JUDGE_PROTOCOL_VERSION;
  questionKey: string;
  /** The Session's pinned configuration snapshot (never the live Question). */
  configuration: {
    /**
     * Context is per field (#283): the assessor receives no global statement or
     * material list. Each field's description carries the rendered locked
     * description plus its question-specific guidance / assessment criteria, with
     * any identifiers resolved into that field's instructions.
     */
    capabilities: QuestionCapabilities;
    limits: HarnessLimits;
    fields: ConversationJudgeFieldSpec[];
  };
  /** Root-to-active-leaf Turns, ordered; displaced Turns are absent by design. */
  activePath: ConversationJudgeTurn[];
  submission: {
    text: string;
    attachments: ConversationJudgeAttachment[];
  };
  /** Revision context only; displaced Turns are never judged text. */
  branchCounts: {
    recordedTurns: number;
    activePathTurns: number;
    displacedTurns: number;
  };
  evidence: ConversationJudgeEvidence;
  /** Judge passes: 1 (default) or more; agreement is reported when > 1. */
  passes: number;
  llm: JudgeLlmConfig;
}

/** One field's judged verdict. */
export interface ConversationFieldVerdict extends FieldCommentary {
  value: number | boolean;
  /**
   * True when the Conversation or Submission gave an occasion to demonstrate
   * the behaviour; false only when the task gave no occasion at all. An unmet
   * criterion where an occasion existed is `elicited: true` with the failing
   * value (a 0 score), never `elicited: false` (ADR-0053 amendment).
   */
  elicited: boolean;
  /** Required when `elicited` is false. */
  elicitReason?: string;
  /** The anchored examinee Turn for a positive `prompt` verdict. */
  turnId?: number;
  /** The examinee's exact words that satisfy the field. */
  quote?: string;
  /**
   * The judge's supporting note: for a Deliverable field, a verbatim Submission
   * quote or a compact note of the counted items; for a negative prompt verdict,
   * a short reason. Required for an elicited Deliverable verdict.
   */
  evidence?: string;
  // The v4 per-field commentary (#176) is the inherited `FieldCommentary`.
  /** Fraction of judge passes that agreed on the final value (when > 1 pass). */
  agreement?: number;
}

export interface ConversationJudgeResponse {
  /** 5 for new requests; 4 for stored evidence recorded before the context-gating change. */
  protocolVersion: number;
  ok: boolean;
  error?: string;
  fields?: Record<string, ConversationFieldVerdict>;
  warnings?: string[];
  judgeTokens?: TokenUsage;
  judgeDurationMs?: number;
  /** The provider-reported model string that judged. */
  judgeModel?: string;
  /** Number of passes the worker actually ran. */
  passes?: number;
  /**
   * How many feedback repair rounds the worker spent fixing a reply that broke
   * the live contract. Zero on a first-try pass; diagnostics, never a score input.
   */
  contractRepairs?: number;
  /** Model calls the worker made, including cache hits, retries and repair rounds. */
  judgeCalls?: number;
}

export interface ConversationJudgeValidationOptions {
  /**
   * Enforce the v4 per-field commentary (#176) on a **live worker reply**: every
   * verdict must carry an `overview`, an elicited verdict must carry `criteria`
   * and at least one `evidenceItems` row, and the performance signal must match
   * the deterministic score curve (`noAction` at full marks, a `tip` otherwise).
   * Recorded-shape fixtures and stored historical results are validated without
   * this flag, so they keep the evidence they stored and degrade gracefully.
   */
  requireCommentary?: boolean;
}

export class ConversationJudgeProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConversationJudgeProtocolError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const MAX_EVIDENCE_CHARS = 400;
const MAX_OVERVIEW_CHARS = 240;
const MAX_CRITERIA_CHARS = 1200;
const MAX_TIP_CHARS = 600;
const MAX_ITEM_TEXT_CHARS = 400;
const MAX_EVIDENCE_ITEMS = 12;

/** A trimmed, length-bounded optional string; blank input becomes undefined. */
function boundedText(value: unknown, maxChars: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new ConversationJudgeProtocolError("The judge returned a non-text commentary field.");
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed.slice(0, maxChars);
}

/**
 * Normalises the counted/found items (#176). Malformed rows fail the response —
 * structured evidence is load-bearing for the report — while over-long text is
 * clamped so one verbose reply cannot blow up the stored result.
 */
function normaliseEvidenceItems(
  field: ConversationJudgeFieldSpec,
  raw: unknown,
): FieldEvidenceItem[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new ConversationJudgeProtocolError(
      `The judge returned malformed evidence items for field "${field.key}".`,
    );
  }
  const items: FieldEvidenceItem[] = [];
  for (const entry of raw.slice(0, MAX_EVIDENCE_ITEMS)) {
    if (!isRecord(entry)) {
      throw new ConversationJudgeProtocolError(
        `The judge returned a malformed evidence item for field "${field.key}".`,
      );
    }
    const item = boundedText(entry.item, MAX_ITEM_TEXT_CHARS);
    const description = boundedText(entry.description, MAX_ITEM_TEXT_CHARS);
    if (item === undefined || description === undefined) {
      throw new ConversationJudgeProtocolError(
        `Field "${field.key}" has an evidence item without an item label and description.`,
      );
    }
    const normalised: FieldEvidenceItem = { item, description };
    const quote = boundedText(entry.quote, MAX_ITEM_TEXT_CHARS);
    const note = boundedText(entry.note, MAX_ITEM_TEXT_CHARS);
    if (quote !== undefined) normalised.quote = quote;
    if (note !== undefined) normalised.note = note;
    items.push(normalised);
  }
  return items;
}

/** Normalises one raw verdict and enforces the field-kind contract. */
function normaliseVerdict(
  field: ConversationJudgeFieldSpec,
  raw: unknown,
  request: ConversationJudgeRequest,
  options: ConversationJudgeValidationOptions,
): ConversationFieldVerdict {
  if (!isRecord(raw)) {
    throw new ConversationJudgeProtocolError(`The judge returned a malformed verdict for field "${field.key}".`);
  }
  if (typeof raw.elicited !== "boolean") {
    throw new ConversationJudgeProtocolError(
      `The judge did not state whether field "${field.key}" was elicited.`,
    );
  }
  const elicited = raw.elicited;
  let value: number | boolean;
  if (field.kind === "boolean") {
    if (typeof raw.value === "boolean") {
      value = raw.value;
    } else if (typeof raw.value === "number" && Number.isFinite(raw.value) && raw.value >= 0) {
      // Stored v4 evidence recorded the fixed rubrics as counted rules; coerce a
      // non-negative count to its boolean verdict so old Attempts stay readable.
      value = raw.value > 0;
    } else {
      throw new ConversationJudgeProtocolError(`Field "${field.key}" needs a boolean value.`);
    }
  } else {
    const numeric = typeof raw.value === "number" ? raw.value : Number(raw.value);
    if (!Number.isFinite(numeric) || numeric < 0) {
      throw new ConversationJudgeProtocolError(`Field "${field.key}" needs a non-negative integer value.`);
    }
    value = Math.round(numeric);
  }
  const elicitReason =
    typeof raw.elicitReason === "string" && raw.elicitReason.trim() !== "" ? raw.elicitReason.trim().slice(0, 400) : undefined;
  if (!elicited && elicitReason === undefined) {
    throw new ConversationJudgeProtocolError(
      `Field "${field.key}" is not elicited but gives no reason; a missing occasion must be explained.`,
    );
  }
  const verdict: ConversationFieldVerdict = { value, elicited };
  if (elicitReason !== undefined) verdict.elicitReason = elicitReason;
  const evidence = boundedText(raw.evidence, MAX_EVIDENCE_CHARS);
  if (evidence !== undefined) verdict.evidence = evidence;

  // A positive prompt verdict must be anchored to the examinee's own Active-Path
  // Turn and quote their words. Output fields are judged from the Submission, so
  // they carry no Turn anchor.
  if (field.dimension === "prompt") {
    const positive = elicited && (field.kind === "boolean" ? value === true : Number(value) >= 1);
    if (positive) {
      const turnId = typeof raw.turnId === "number" ? raw.turnId : Number(raw.turnId);
      if (!Number.isInteger(turnId) || !request.activePath.some((turn) => turn.turnId === turnId)) {
        throw new ConversationJudgeProtocolError(
          `Field "${field.key}" has a positive verdict but no Active-Path Turn anchor.`,
        );
      }
      if (typeof raw.quote !== "string" || raw.quote.trim() === "") {
        throw new ConversationJudgeProtocolError(
          `Field "${field.key}" has a positive verdict but no verbatim quote.`,
        );
      }
      verdict.turnId = turnId;
      verdict.quote = raw.quote.trim().slice(0, MAX_EVIDENCE_CHARS);
    } else if (typeof raw.quote === "string" && raw.quote.trim() !== "") {
      verdict.quote = raw.quote.trim().slice(0, MAX_EVIDENCE_CHARS);
    }
  }
  // A Deliverable field is judged from the Submission, so it has no Turn anchor;
  // its evidence note is the only proof the score can point at. An elicited
  // Deliverable verdict without one is malformed, never silently scored.
  if (field.dimension === "output" && elicited && evidence === undefined) {
    throw new ConversationJudgeProtocolError(
      `Field "${field.key}" is judged from the Submission but carries no evidence.`,
    );
  }
  if (typeof raw.agreement === "number" && Number.isFinite(raw.agreement)) {
    verdict.agreement = Math.min(1, Math.max(0, Math.round(raw.agreement * 100) / 100));
  }

  // v4 per-field commentary (#176). Absent commentary is tolerated on recorded
  // and historical data; when present it is validated and clamped, and the live
  // worker path additionally requires it (below).
  if (raw.overview !== undefined && typeof raw.overview !== "string") {
    throw new ConversationJudgeProtocolError(`Field "${field.key}" has a non-text overview.`);
  }
  if (raw.criteria !== undefined && typeof raw.criteria !== "string") {
    throw new ConversationJudgeProtocolError(`Field "${field.key}" has non-text criteria.`);
  }
  if (raw.tip !== undefined && typeof raw.tip !== "string") {
    throw new ConversationJudgeProtocolError(`Field "${field.key}" has a non-text tip.`);
  }
  if (raw.noAction !== undefined && typeof raw.noAction !== "boolean") {
    throw new ConversationJudgeProtocolError(`Field "${field.key}" has a non-boolean no-action signal.`);
  }
  const overview = boundedText(raw.overview, MAX_OVERVIEW_CHARS);
  const criteria = boundedText(raw.criteria, MAX_CRITERIA_CHARS);
  const tip = boundedText(raw.tip, MAX_TIP_CHARS);
  const evidenceItems = normaliseEvidenceItems(field, raw.evidenceItems);
  if (overview !== undefined) verdict.overview = overview;
  if (criteria !== undefined) verdict.criteria = criteria;
  if (elicited) {
    // Counted/found items and the performance signal only make sense when the
    // task actually occasioned the behaviour.
    if (evidenceItems.length > 0) verdict.evidenceItems = evidenceItems;
    if (raw.noAction === true) verdict.noAction = true;
    else if (tip !== undefined) verdict.tip = tip;
  }

  if (options.requireCommentary) {
    enforceCommentary(field, verdict);
  }
  return verdict;
}

/**
 * The live v4 contract: the report can only render what the judge returned, so a
 * live reply must supply the commentary and an honest performance signal. This
 * is a hard failure (the queue retries, then records the terminal failure) —
 * exactly like a missing value or a Deliverable verdict with no evidence.
 */
function enforceCommentary(field: ConversationJudgeFieldSpec, verdict: ConversationFieldVerdict): void {
  if (verdict.overview === undefined) {
    throw new ConversationJudgeProtocolError(`Field "${field.key}" carries no overview of how it was judged.`);
  }
  if (!verdict.elicited) return;
  if (verdict.criteria === undefined) {
    throw new ConversationJudgeProtocolError(`Field "${field.key}" carries no scoring-criteria explanation.`);
  }
  if (verdict.evidenceItems === undefined || verdict.evidenceItems.length === 0) {
    throw new ConversationJudgeProtocolError(`Field "${field.key}" carries no structured evidence items.`);
  }
  const full = fieldMeetsTarget(field, verdict.value);
  if (full && verdict.noAction !== true) {
    throw new ConversationJudgeProtocolError(
      `Field "${field.key}" is met in full but gives no explicit no-action signal.`,
    );
  }
  if (!full && verdict.tip === undefined) {
    throw new ConversationJudgeProtocolError(
      `Field "${field.key}" is short of its target but gives no tip.`,
    );
  }
}

/**
 * Validates the worker's v4 reply: one verdict per requested field, an elicitation
 * reason when not elicited, an Active-Path Turn anchor and quote for a positive
 * prompt verdict, and — when `requireCommentary` is set — the per-field overview,
 * criteria, structured evidence items and performance signal (#176). A missing
 * field is a **warning** (never silently scored); a malformed verdict fails the
 * job so a typo cannot become a number.
 */
export function validateConversationJudgeResponse(
  request: ConversationJudgeRequest,
  response: ConversationJudgeResponse,
  options: ConversationJudgeValidationOptions = {},
): { verdicts: Record<string, ConversationFieldVerdict>; warnings: string[] } {
  // Stored Attempts and committed replay fixtures recorded under v4 stay
  // readable; new requests use v5.
  if (response.protocolVersion !== 4 && response.protocolVersion !== CONVERSATION_JUDGE_PROTOCOL_VERSION) {
    throw new ConversationJudgeProtocolError(
      `Unsupported Conversation judge protocol version: ${String(response.protocolVersion)}.`,
    );
  }
  if (response.ok !== true) {
    throw new ConversationJudgeProtocolError(response.error ?? "The Conversation judge worker reported an error.");
  }
  if (!isRecord(response.fields)) {
    throw new ConversationJudgeProtocolError("The Conversation judge worker returned no field verdicts.");
  }
  const warnings = [...new Set(response.warnings ?? [])];
  const verdicts: Record<string, ConversationFieldVerdict> = {};
  const requested = new Set(request.configuration.fields.map((field) => field.key));
  for (const key of Object.keys(response.fields)) {
    if (!requested.has(key)) {
      warnings.push(`The judge returned an unrequested field ${key}; it was ignored.`);
    }
  }
  for (const field of request.configuration.fields) {
    const raw = response.fields[field.key];
    if (raw === undefined) {
      warnings.push(`The judge did not return field ${field.key}.`);
      continue;
    }
    verdicts[field.key] = normaliseVerdict(field, raw, request, options);
  }
  return { verdicts, warnings };
}

/** True when every requested field came back with a verdict. */
export function everyConversationFieldJudged(
  request: ConversationJudgeRequest,
  response: ConversationJudgeResponse,
): boolean {
  return request.configuration.fields.every((field) => response.fields?.[field.key] !== undefined);
}

/**
 * The elicitation proof (ADR-0036, #164): every configured field must be
 * elicited by the Reference Conversation for the execution certificate to pass.
 * Returns the fields that were not elicited.
 */
export function unelicitedFields(
  fields: ConversationJudgeFieldSpec[],
  verdicts: Record<string, ConversationFieldVerdict>,
): ConversationJudgeFieldSpec[] {
  return fields.filter((field) => verdicts[field.key]?.elicited !== true);
}

/** The field spec the v4 worker judges: one entry per configured instrument field. */
export function conversationFieldSpecs(fields: RubricField[]): ConversationJudgeFieldSpec[] {
  return fields.map((field) => ({
    key: field.key,
    label: field.label,
    description: field.description,
    kind: field.kind,
    target: field.target,
    weight: field.weight,
    dimension: field.dimension,
    sourceRef: field.sourceRef ?? null,
  }));
}
