/**
 * Conversation judge protocol version 3 (ADR-0036, ticket #57).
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
 * The payload is assembled from the Event log / frozen evidence, never from live
 * reads: a displaced branch Turn, the Reference Conversation or another
 * examinee's data must never enter it. Nothing here talks to the database.
 */

import type {
  FieldDimension,
  FieldKind,
  HarnessLimits,
  QuestionCapabilities,
  RubricElicitation,
  RubricField,
  TokenUsage,
} from "../types";
import type { JudgeLlmConfig } from "./protocol";

export const CONVERSATION_JUDGE_PROTOCOL_VERSION = 3;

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
  elicitation: RubricElicitation;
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
    statement: string;
    materials: ConversationJudgeMaterial[];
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
export interface ConversationFieldVerdict {
  value: number | boolean;
  /** False when the task never occasioned the behaviour (never a zero score). */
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
  /** Fraction of judge passes that agreed on the final value (when > 1 pass). */
  agreement?: number;
}

export interface ConversationJudgeResponse {
  protocolVersion: ConversationJudgeProtocolVersion;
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

/** Normalises one raw verdict and enforces the field-kind contract. */
function normaliseVerdict(
  field: ConversationJudgeFieldSpec,
  raw: unknown,
  request: ConversationJudgeRequest,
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
    if (typeof raw.value !== "boolean") {
      throw new ConversationJudgeProtocolError(`Field "${field.key}" needs a boolean value.`);
    }
    value = raw.value;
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
  const evidence =
    typeof raw.evidence === "string" && raw.evidence.trim() !== ""
      ? raw.evidence.trim().slice(0, MAX_EVIDENCE_CHARS)
      : undefined;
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
  return verdict;
}

/**
 * Validates the worker's v3 reply: one verdict per requested field, an elicitation
 * reason when not elicited, an Active-Path Turn anchor and quote for a positive
 * prompt verdict. A missing field is a **warning** (never silently scored); a
 * malformed verdict fails the job so a typo cannot become a number.
 */
export function validateConversationJudgeResponse(
  request: ConversationJudgeRequest,
  response: ConversationJudgeResponse,
): { verdicts: Record<string, ConversationFieldVerdict>; warnings: string[] } {
  if (response.protocolVersion !== CONVERSATION_JUDGE_PROTOCOL_VERSION) {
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
    verdicts[field.key] = normaliseVerdict(field, raw, request);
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
 * The elicitation proof (ADR-0036): every `required` field must be elicited by the
 * reference/attempt for the execution certificate to pass. Returns the labels of
 * the required fields that were not elicited.
 */
export function unelicitedRequiredFields(
  fields: ConversationJudgeFieldSpec[],
  verdicts: Record<string, ConversationFieldVerdict>,
): ConversationJudgeFieldSpec[] {
  return fields.filter(
    (field) => field.elicitation === "required" && verdicts[field.key]?.elicited !== true,
  );
}

/** The field spec the v3 worker judges: one entry per configured instrument field. */
export function conversationFieldSpecs(fields: RubricField[]): ConversationJudgeFieldSpec[] {
  return fields.map((field) => ({
    key: field.key,
    label: field.label,
    description: field.description,
    kind: field.kind,
    target: field.target,
    weight: field.weight,
    dimension: field.dimension,
    // A conversation field is authored with an elicitation; the parser defaults
    // an omitted value to `required`, so a legacy absent value is treated as
    // required rather than silently excluded from the proof.
    elicitation: field.elicitation ?? "required",
    sourceRef: field.sourceRef ?? null,
  }));
}
