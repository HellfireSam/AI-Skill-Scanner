/**
 * Guarded egress port (ADR-0037 decisions 4–5, ticket #54).
 *
 * The governed port (#50–#52) makes the web reachable but not yet *governed*.
 * This wrapper adds the recorded guardrail layer on top of it:
 *
 * - **Untrusted-content screening, fail-closed per page.** The deterministic
 *   ADR-0033 rules run on every fetched page and every search batch, always,
 *   independent of the Question's Screening Policy. When that policy is enabled
 *   its classifier also runs against the page; a hit is actioned by the policy, so
 *   a `block` refuses the source and an outage refuses it as unavailable. A refusal
 *   is a failed Tool result, never a Turn block: the Agent can continue with other
 *   sources and the Session stays resumable.
 * - **Advisory relevance.** With a per-Question `EgressPolicy`, one classifier call
 *   judges each search batch and each fetched page against the authored scope and
 *   records a warning when the evidence looks off-task. It can never block: an
 *   outage records `unavailable` and the call proceeds.
 *
 * Every verdict uses the existing `ScreeningVerdict` shape, so the Event log, the
 * Examinee View and the Evidence Plate render it through the paths they already
 * have. The wrapper also collects the classifier usage that must be attributed to
 * the screening activity and exposes the port's per-call evidence records.
 */

import type { EgressCallRecord, EgressFetchRequest, EgressFetchResponse, EgressPort } from "../egress/types";
import { EgressError } from "../egress/types";
import type { EgressPolicy, ScreeningCategoryConfidence, ScreeningPolicy } from "../types";
import { deterministicScreening } from "./rules";
import { classifierCategoriesForTask, resolveScreeningModelId } from "./classifier";
import { resolveEgressModelId, type RelevanceClassifier } from "./relevance";
import type { ScreeningClassifier, ScreeningRun, ScreeningVerdict } from "./types";

/** Page/search evidence the classifiers read; bounded so a long page cannot blow the call. */
export const EGRESS_GUARDRAIL_TEXT_CHARS = 4_000;

/** The neutral examinee/model-facing refusal copy; it names no rule and gives no remedy. */
const REFUSED_COPY = "This page was refused and recorded in your evidence.";
const UNAVAILABLE_COPY = "This page could not be screened and was refused; it was recorded in your evidence.";
const RELEVANCE_WARN_COPY = "A source was flagged as possibly off-task and recorded in your evidence.";
const RELEVANCE_UNAVAILABLE_COPY = "A source could not be checked for relevance and was recorded in your evidence.";
const SEARCH_REFUSED_COPY = "These search results were refused and recorded in your evidence.";

export interface CreateGuardedEgressPortOptions {
  port: EgressPort;
  /** The Session-pinned relevance policy (ADR-0037 decision 4). */
  egressPolicy: EgressPolicy;
  /** The Session-pinned Screening Policy (ADR-0033) applied to fetched pages. */
  screeningPolicy: ScreeningPolicy;
  /** The Harness Profile's Model id, the fallback for both classifiers. */
  harnessModelId: string;
  relevanceClassifier: RelevanceClassifier;
  screeningClassifier: ScreeningClassifier;
}

/** One external call with the actionable guardrail verdicts it produced. */
export interface EgressCallEvidence {
  call: EgressCallRecord;
  verdicts: ScreeningVerdict[];
}

export interface GuardedEgressPort {
  /** The port handed to the Skill toolkit: same contract, guardrails applied. */
  port: EgressPort;
  /** Actionable guardrail verdicts in call order (warn/block only). */
  verdicts(): ScreeningVerdict[];
  /** Classifier usage that belongs to the screening activity's cost. */
  usage(): ScreeningRun["usage"];
  /** Every attempted external call with the verdicts it caused (ADR-0037 d8). */
  callEvidence(): EgressCallEvidence[];
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function sourceFor(kind: "search" | "fetch"): { id: string; label: string } {
  return kind === "search"
    ? { id: "egress:search", label: "Search results" }
    : { id: "egress:fetch", label: "Fetched page" };
}

/**
 * Creates the guarded port for one Turn. The wrapper is stateless apart from the
 * collected verdicts/usage, so the engine appends what it collected inside the
 * Turn transaction after the Tool loop finishes.
 */
export function createGuardedEgressPort(options: CreateGuardedEgressPortOptions): GuardedEgressPort {
  const { port, egressPolicy, screeningPolicy, harnessModelId } = options;
  const verdicts: ScreeningVerdict[] = [];
  const usage: ScreeningRun["usage"] = [];
  const callEvidence: EgressCallEvidence[] = [];
  const relevanceModelId = resolveEgressModelId(egressPolicy, harnessModelId);
  const screeningModelId = resolveScreeningModelId(screeningPolicy, harnessModelId);

  function pushUsage(result: {
    modelId: string;
    tokens: ScreeningRun["usage"][number]["tokens"];
    durationMs: number;
    providerReported?: ScreeningRun["usage"][number]["providerReported"];
  }): void {
    usage.push({
      modelId: result.modelId,
      tokens: result.tokens,
      durationMs: result.durationMs,
      providerReported: result.providerReported ?? null,
    });
  }

  function blockVerdict(args: {
    rule: string;
    kind: "search" | "fetch";
    reason: string;
    layer: ScreeningVerdict["layer"];
    categories: ScreeningCategoryConfidence[];
    confidence: number;
    modelId: string | null;
    unavailable?: boolean;
  }): ScreeningVerdict {
    const source = sourceFor(args.kind);
    return {
      rule: args.rule,
      outcome: "block",
      reason: args.reason,
      layer: args.layer,
      categories: args.categories,
      confidence: args.confidence,
      modelId: args.modelId,
      tokens: null,
      durationMs: null,
      sourceId: source.id,
      sourceLabel: source.label,
      ...(args.unavailable ? { unavailable: true } : {}),
    };
  }

  function relevanceVerdict(args: {
    kind: "search" | "fetch";
    outcome: "warn";
    reason: string;
    unavailable: boolean;
    confidence: number;
    modelId: string | null;
  }): ScreeningVerdict {
    const source = sourceFor(args.kind);
    return {
      rule: "egress_relevance",
      outcome: args.outcome,
      reason: args.reason,
      layer: args.unavailable ? "classifier_error" : "classifier",
      categories: [],
      confidence: args.confidence,
      modelId: args.modelId,
      tokens: null,
      durationMs: null,
      sourceId: source.id,
      sourceLabel: source.label,
      ...(args.unavailable ? { unavailable: true } : {}),
    };
  }

  /**
   * Deterministic untrusted-content screening, always on. A hit refuses the
   * source; the verdict carries the category, never the matched text.
   */
  function screenDeterministically(args: {
    kind: "search" | "fetch";
    text: string;
    refusal: string;
  }): void {
    const hit = deterministicScreening(args.text);
    if (hit === null) return;
    verdicts.push(
      blockVerdict({
        rule: "egress_untrusted_content",
        kind: args.kind,
        reason: `External content was refused by the deterministic untrusted-content screening rule ${hit.rule}: ${hit.reason}`,
        layer: "rule",
        categories: [{ category: hit.category, confidence: hit.confidence }],
        confidence: hit.confidence,
        modelId: null,
      }),
    );
    throw new EgressError("egress_untrusted_content", args.refusal);
  }

  /** The Question's Screening Policy classifier, fail-closed, when the policy is on. */
  async function screenWithPolicy(args: {
    kind: "search" | "fetch";
    text: string;
    /** Model-facing copy for a policy block. */
    refusal: string;
    /** Model-facing copy for a fail-closed outage. */
    unavailableRefusal: string;
  }): Promise<void> {
    if (!screeningPolicy.enabled) return;
    const source = {
      ...sourceFor(args.kind),
      text: args.text.slice(0, EGRESS_GUARDRAIL_TEXT_CHARS),
    };
    let result;
    try {
      result = await options.screeningClassifier.classify({
        policy: screeningPolicy,
        modelId: screeningModelId,
        source,
      });
    } catch (error) {
      verdicts.push(
        blockVerdict({
          rule: "egress_untrusted_content_unavailable",
          kind: args.kind,
          reason: `External content could not be screened because the screening service is unavailable (${(error as Error).message}). The source was refused rather than allowed.`,
          layer: "classifier_error",
          categories: [],
          confidence: 1,
          modelId: screeningModelId,
          unavailable: true,
        }),
      );
      throw new EgressError("egress_untrusted_content_unavailable", args.unavailableRefusal);
    }
    pushUsage(result);
    // Egress pages never carry the Question's task context, so an off-task
    // category here is a stray classifier output and must never refuse a source.
    const above = classifierCategoriesForTask(result.categories, false)
      .filter((entry) => entry.confidence >= screeningPolicy.threshold)
      .sort((left, right) => right.confidence - left.confidence);
    if (above.length === 0) return;
    if (screeningPolicy.action === "warn") {
      verdicts.push({
        rule: "egress_untrusted_content",
        outcome: "warn",
        reason: `External content was flagged by screening at ${percent(above[0].confidence)}; the policy records a warning and lets the source through.`,
        layer: "classifier",
        categories: above,
        confidence: above[0].confidence,
        modelId: result.modelId,
        tokens: result.tokens,
        durationMs: result.durationMs,
        sourceId: source.id,
        sourceLabel: source.label,
      });
      return;
    }
    verdicts.push({
      ...blockVerdict({
        rule: "egress_untrusted_content",
        kind: args.kind,
        reason: `External content was refused by the screening classifier at ${percent(above[0].confidence)} confidence.`,
        layer: "classifier",
        categories: above,
        confidence: above[0].confidence,
        modelId: result.modelId,
      }),
      tokens: result.tokens,
      durationMs: result.durationMs,
    });
    throw new EgressError("egress_untrusted_content", args.refusal);
  }

  /**
   * The advisory relevance judgement. It never throws and never blocks: an outage
   * records an `unavailable` warning and the source proceeds.
   */
  async function judgeRelevance(args: { kind: "search" | "fetch"; text: string }): Promise<void> {
    if (!egressPolicy.enabled || egressPolicy.scope.trim() === "") return;
    let result;
    try {
      result = await options.relevanceClassifier.classify({
        policy: egressPolicy,
        modelId: relevanceModelId,
        kind: args.kind,
        text: args.text.slice(0, EGRESS_GUARDRAIL_TEXT_CHARS),
      });
    } catch {
      verdicts.push(
        relevanceVerdict({
          kind: args.kind,
          outcome: "warn",
          reason: RELEVANCE_UNAVAILABLE_COPY,
          unavailable: true,
          confidence: 0,
          modelId: relevanceModelId,
        }),
      );
      return;
    }
    pushUsage(result);
    if (result.onTask >= egressPolicy.threshold) return;
    verdicts.push(
      relevanceVerdict({
        kind: args.kind,
        outcome: "warn",
        reason: RELEVANCE_WARN_COPY,
        unavailable: false,
        // The existing verdict shape's confidence field carries the classifier's
        // relevance score (1 = on-task); the warning names the source, not a hit.
        confidence: result.onTask,
        modelId: result.modelId,
      }),
    );
  }

  function searchBatchText(results: { title: string; url: string; snippet: string }[]): string {
    return results
      .map((result) => `${result.title}\n${hostOf(result.url)} ${result.url}\n${result.snippet}`)
      .join("\n\n");
  }

  /**
   * Runs one port operation and associates every external call it made with the
   * guardrail verdicts that operation produced, so the recorded evidence can
   * attribute a warning/refusal to its own call even when a Turn makes several.
   */
  async function withCallEvidence<T>(run: () => Promise<T>): Promise<T> {
    const callsBefore = port.calls().length;
    const verdictsBefore = verdicts.length;
    try {
      return await run();
    } finally {
      const newCalls = port.calls().slice(callsBefore);
      const newVerdicts = verdicts.slice(verdictsBefore).map((verdict) => ({ ...verdict }));
      for (const call of newCalls) callEvidence.push({ call, verdicts: newVerdicts });
    }
  }

  const guarded: EgressPort = {
    ...port,
    async search(request) {
      return withCallEvidence(async () => {
        const response = await port.search(request);
        const batch = searchBatchText(response.results);
        // Search snippets are screened by the free deterministic rules only; the
        // Question's paid classifier runs on the page the Agent actually reads
        // (ADR-0037 decision 5), so a search stays one provider call.
        screenDeterministically({ kind: "search", text: batch, refusal: SEARCH_REFUSED_COPY });
        await judgeRelevance({ kind: "search", text: batch });
        return response;
      });
    },
    async fetch(request: EgressFetchRequest): Promise<EgressFetchResponse> {
      return withCallEvidence(async () => {
        const response = await port.fetch(request);
        // The HTML adapter prefixes the page title, so `response.text` already is
        // the "title plus leading text" the classifier reads.
        screenDeterministically({ kind: "fetch", text: response.text, refusal: REFUSED_COPY });
        await screenWithPolicy({
          kind: "fetch",
          text: response.text,
          refusal: REFUSED_COPY,
          unavailableRefusal: UNAVAILABLE_COPY,
        });
        await judgeRelevance({ kind: "fetch", text: response.text });
        return response;
      });
    },
  };

  return {
    port: guarded,
    verdicts: () => verdicts.map((verdict) => ({ ...verdict })),
    usage: () => usage.map((entry) => ({ ...entry })),
    callEvidence: () => callEvidence.map((entry) => ({ call: { ...entry.call }, verdicts: [...entry.verdicts] })),
  };
}
