/**
 * Screening ports and recorded verdict shapes (Phase 5, ADR-0033, ticket #37).
 *
 * Screening is a recorded guardrail decision, not invisible policy: the engine
 * runs deterministic high-confidence rules and then an LLM classifier over the
 * examinee-originated content of a Turn, records every verdict as a
 * `guardrail_verdict` Event, and refuses the Turn on a block. This module owns the
 * classifier port and the verdict payload; the pure rules live in `rules.ts` and
 * the engine wiring lives in the Session Engine.
 */

import type {
  GuardrailPolicy,
  ScreeningCategoryConfidence,
  TokenUsage,
} from "../types";

/** Which layer produced a verdict. `classifier_error` is a fail-closed outage. */
export type ScreeningLayer = "rule" | "classifier" | "classifier_error" | "advisory";

/**
 * The stable source id of the examinee's typed Turn: the only source that is
 * judged against the Question's task for off-task use (ADR-0039).
 */
export const TURN_INPUT_SOURCE_ID = "turn_input";

/** One inspectable piece of examinee-originated content. */
export interface ScreeningSource {
  /** Stable id: `turn_input`, `attachment:<file>`, `material:<item>`, `tool:<name>`. */
  id: string;
  /** The operator-facing label printed in evidence. */
  label: string;
  /** The text the rules and classifier inspect. */
  text: string;
}

/** What the classifier reports for one source. */
export interface ClassifierResult {
  /** Only the categories the classifier actually flagged, with confidence 0–1. */
  categories: ScreeningCategoryConfidence[];
  /** Tokens the classifier call spent; zero for a deterministic stand-in. */
  tokens: TokenUsage;
  durationMs: number;
  /** The catalog Model id the call used (or would have used). */
  modelId: string;
  /** Provider-reported cost for the call, when the Provider returns one (ADR-0034). */
  providerReported?: { amount: number; currency: string } | null;
}

/** One classifier call: the two guardrail policies, the resolved Model, one source and its task. */
export interface ScreeningClassifyArgs {
  guardrails: GuardrailPolicy;
  /** The resolved catalog Model id (policy override or the Harness model). */
  modelId: string;
  source: ScreeningSource;
  /**
   * The Question's task statement, supplied **only** for the examinee's typed
   * Turn and only when the pinned policy enables off-task detection (ADR-0039).
   * When it is absent the classifier must not report `off_task`, and the caller
   * drops the category if a classifier reports it anyway, so attachments,
   * Material saves and web pages can never be judged off-task.
   */
  task?: string;
}

/**
 * The injectable classifier seam. Production resolves the Model through the
 * Provider/Model catalog and calls the configured Provider; tests and the
 * offline demo inject a deterministic implementation so no network, key or
 * token is spent (ADR-0033).
 */
export interface ScreeningClassifier {
  classify(args: ScreeningClassifyArgs): Promise<ClassifierResult>;
}

/** One recorded screening decision, serialised into a guardrail_verdict payload. */
export interface ScreeningVerdict {
  rule: string;
  outcome: "allow" | "warn" | "block";
  reason: string;
  layer: ScreeningLayer;
  /** The categories that met the threshold (empty on an allow). */
  categories: ScreeningCategoryConfidence[];
  /** The highest confidence observed, 0–1. */
  confidence: number;
  modelId: string | null;
  tokens: TokenUsage | null;
  durationMs: number | null;
  /** Provider-reported cost for a classifier call, when the Provider returns one. */
  providerReported?: { amount: number; currency: string } | null;
  /** The source id and label the verdict is about. */
  sourceId: string;
  sourceLabel: string;
  /**
   * True when the classifier was unavailable: the block is an outage rather than
   * a detection, so the employee copy and the operator evidence can distinguish
   * the two (a false positive from an outage must not look like a detection).
   */
  unavailable?: boolean;
}

/** The aggregate a Turn-level screening pass produces. */
export interface ScreeningRun {
  verdicts: ScreeningVerdict[];
  /** The verdict that refused the Turn, or null when the Turn may proceed. */
  blocked: ScreeningVerdict | null;
  /** Classifier calls that spent tokens, for the cost report's screening activity. */
  usage: Array<{
    modelId: string;
    tokens: TokenUsage;
    durationMs: number;
    providerReported?: { amount: number; currency: string } | null;
  }>;
}

/** Raised by a classifier that cannot complete; the engine records fail-closed. */
export class ScreeningUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScreeningUnavailableError";
  }
}
