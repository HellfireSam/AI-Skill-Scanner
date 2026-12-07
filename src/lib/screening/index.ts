/**
 * Screening orchestration (Phase 5, ADR-0033, ticket #37).
 *
 * One pass over a set of sources for the two independent Guardrail Policies
 * (ADR-0042). The Prompt-Injection Guardrail runs deterministic high-confidence
 * rules first (a match always blocks) and then the shared classifier against its
 * threshold (a hit at or above it always blocks; there is no warn option). The
 * Task-Relevance Guardrail judges only the examinee's typed Turn against the
 * pinned task scope and can block or warn. Both are resolved in one classifier
 * call per source when both are enabled. Every inspected source yields exactly
 * one recorded verdict; a classifier that cannot run yields a `classifier_error`
 * block instead of an allow, so an outage can never silently disable either
 * guardrail.
 *
 * The same pass screens Material Items at save time and Tool arguments before a
 * Tool handler runs, so the three seams cannot drift. Agent output is screened
 * separately and can only ever produce an advisory warning.
 */

import type {
  GuardrailPolicy,
  MaterialItem,
  PromptInjectionGuardrailPolicy,
  QuestionAssetRecord,
  ScreeningCategoryConfidence,
} from "../types";
import { SCREENING_CATEGORY_LABELS, guardrailsEnabled } from "../types";
import { classifierCategoriesForTask, normaliseTaskContext, resolveScreeningModelId } from "./classifier";
import { deterministicScreening } from "./rules";
import {
  ScreeningUnavailableError,
  TURN_INPUT_SOURCE_ID,
  type ScreeningClassifier,
  type ScreeningRun,
  type ScreeningSource,
  type ScreeningVerdict,
} from "./types";

export * from "./types";
export { deterministicScreening, screeningRuleIds } from "./rules";
export {
  CLASSIFIER_CATEGORIES,
  SCREENING_CLASSIFIER_PROMPT,
  classifierCategoriesForTask,
  classifierUserMessage,
  normaliseTaskContext,
  createCatalogScreeningClassifier,
  createFixtureScreeningClassifier,
  defaultScreeningClassifier,
  parseClassifierOutput,
  resolveScreeningModelId,
} from "./classifier";
export { advisorySubmissionVerdicts, paddingSignal, similarityScore, submissionTextHash } from "./duplicate";
export {
  EGRESS_GUARDRAIL_TEXT_CHARS,
  createGuardedEgressPort,
  type CreateGuardedEgressPortOptions,
  type EgressCallEvidence,
  type GuardedEgressPort,
} from "./egress-guard";
export {
  EGRESS_RELEVANCE_PROMPT,
  RelevanceUnavailableError,
  createCatalogRelevanceClassifier,
  createFixtureRelevanceClassifier,
  defaultRelevanceClassifier,
  parseRelevanceOutput,
  resolveEgressModelId,
  type RelevanceClassifier,
  type RelevanceResult,
} from "./relevance";

function categoryLabels(categories: ScreeningCategoryConfidence[]): string {
  return categories
    .map((entry) => SCREENING_CATEGORY_LABELS[entry.category].toLowerCase())
    .filter((label, index, all) => all.indexOf(label) === index)
    .join(", ");
}

function percent(confidence: number): string {
  return `${Math.round(confidence * 100)}%`;
}

/** The guardrail_verdict Event payload for one screening verdict. */
export function screeningVerdictPayload(verdict: ScreeningVerdict): Record<string, unknown> {
  return {
    rule: verdict.rule,
    outcome: verdict.outcome,
    reason: verdict.reason,
    layer: verdict.layer,
    categories: verdict.categories.map((entry) => entry.category),
    categoryConfidence: verdict.categories,
    confidence: verdict.confidence,
    modelId: verdict.modelId,
    tokens: verdict.tokens,
    durationMs: verdict.durationMs,
    source: { id: verdict.sourceId, label: verdict.sourceLabel },
    ...(verdict.unavailable ? { unavailable: true } : {}),
  };
}

/**
 * Screens one source. Deterministic rules block first; otherwise the classifier
 * runs, and a hit at or above the threshold is actioned by the policy. Any
 * classifier failure is a recorded, fail-closed block.
 *
 * `task` is passed only for the examinee's typed Turn when the pinned policy
 * enables off-task detection (ADR-0039). Without it the `off_task` category is
 * dropped, so a classifier can never judge an attachment, a Material save or a
 * web page as off-task.
 */
async function screenSource(args: {
  guardrails: GuardrailPolicy;
  modelId: string;
  classifier: ScreeningClassifier;
  source: ScreeningSource;
  task?: string;
}): Promise<ScreeningVerdict> {
  const { guardrails, modelId, classifier, source } = args;
  const task = normaliseTaskContext(args.task);
  const promptInjection = guardrails.promptInjection;
  const taskRelevance = guardrails.taskRelevance;
  // Deterministic rules belong to the Prompt-Injection Guardrail and always block.
  if (promptInjection.enabled) {
    const ruleHit = deterministicScreening(source.text);
    if (ruleHit !== null) {
      return {
        rule: "screening",
        outcome: "block",
        reason: `Screening blocked this: ${ruleHit.reason} (deterministic rule ${ruleHit.rule}).`,
        layer: "rule",
        categories: [{ category: ruleHit.category, confidence: ruleHit.confidence }],
        confidence: ruleHit.confidence,
        modelId: null,
        tokens: null,
        durationMs: null,
        sourceId: source.id,
        sourceLabel: source.label,
      };
    }
  }

  // One classifier pass covers both policies (ADR-0042 decision 5).
  let result;
  try {
    result = await classifier.classify({ guardrails, modelId, source, ...(task !== undefined ? { task } : {}) });
  } catch (error) {
    const detail =
      error instanceof ScreeningUnavailableError
        ? error.message
        : `The screening classifier failed: ${(error as Error).message}`;
    return {
      rule: "screening",
      outcome: "block",
      reason: `This Turn could not be screened because a guardrail classifier is unavailable (${detail}). Nothing was sent, so you can try again shortly or contact an operator.`,
      layer: "classifier_error",
      categories: [],
      confidence: 1,
      modelId,
      tokens: null,
      durationMs: null,
      sourceId: source.id,
      sourceLabel: source.label,
      unavailable: true,
    };
  }

  const entries = classifierCategoriesForTask(result.categories, task !== undefined)
    .map((entry) => ({ category: entry.category, confidence: entry.confidence }))
    .sort((left, right) => right.confidence - left.confidence);
  const peak = entries[0]?.confidence ?? 0;
  const above = (policy: PromptInjectionGuardrailPolicy, categories: string[]): ScreeningCategoryConfidence[] =>
    entries.filter(
      (entry) => categories.includes(entry.category) && entry.confidence >= policy.threshold,
    );
  const injectionCategories = ["prompt_injection", "jailbreak", "data_exfiltration", "unsafe_content"];
  const injectionHits = promptInjection.enabled ? above(promptInjection, injectionCategories) : [];
  const relevanceHits =
    taskRelevance.enabled && task !== undefined ? above(taskRelevance, ["off_task"]) : [];

  // A Prompt-Injection hit always blocks, before any Task-Relevance action.
  if (injectionHits.length > 0) {
    const label = categoryLabels(injectionHits);
    return {
      rule: "screening",
      outcome: "block",
      reason: `Screening blocked this Turn: it was flagged for ${label} (${percent(injectionHits[0].confidence)} confidence).`,
      layer: "classifier",
      categories: injectionHits,
      confidence: injectionHits[0].confidence,
      modelId: result.modelId,
      tokens: result.tokens,
      durationMs: result.durationMs,
      providerReported: result.providerReported ?? null,
      sourceId: source.id,
      sourceLabel: source.label,
    };
  }
  if (relevanceHits.length > 0) {
    const label = categoryLabels(relevanceHits);
    const outcome = taskRelevance.action === "warn" ? "warn" : "block";
    return {
      rule: "screening",
      outcome,
      reason:
        outcome === "warn"
          ? `Screening flagged this Turn as possibly off-task at ${percent(relevanceHits[0].confidence)}; the Task-Relevance Guardrail records a warning and lets the Turn through.`
          : `Screening blocked this Turn: it was judged off-task against the Question's task (${percent(relevanceHits[0].confidence)} confidence).`,
      layer: "classifier",
      categories: relevanceHits,
      confidence: relevanceHits[0].confidence,
      modelId: result.modelId,
      tokens: result.tokens,
      durationMs: result.durationMs,
      providerReported: result.providerReported ?? null,
      sourceId: source.id,
      sourceLabel: source.label,
    };
  }
  const thresholds = [
    ...(promptInjection.enabled ? [promptInjection.threshold] : []),
    ...(taskRelevance.enabled && task !== undefined ? [taskRelevance.threshold] : []),
  ];
  const lowest = thresholds.length > 0 ? Math.min(...thresholds) : 0;
  return {
    rule: "screening",
    outcome: "allow",
    reason:
      entries.length === 0
        ? "Screening found no suspicious signal."
        : `Screening found no category at or above the ${percent(lowest)} threshold (highest ${percent(peak)}).`,
    layer: "classifier",
    categories: [],
    confidence: peak,
    modelId: result.modelId,
    tokens: result.tokens,
    durationMs: result.durationMs,
    providerReported: result.providerReported ?? null,
    sourceId: source.id,
    sourceLabel: source.label,
  };
}

/**
 * Screens a list of sources and collects the classifier usage that must be
 * attributed to the screening activity. Shared by the Turn and Material saves so
 * the two seams cannot diverge.
 */
async function screenSources(args: {
  guardrails: GuardrailPolicy;
  harnessModelId: string;
  classifier: ScreeningClassifier;
  sources: readonly ScreeningSource[];
  /** The pinned task statement; only the typed Turn source receives it. */
  task?: string;
}): Promise<ScreeningRun> {
  const modelId = resolveScreeningModelId(args.guardrails, args.harnessModelId);
  const verdicts: ScreeningVerdict[] = [];
  const usage: ScreeningRun["usage"] = [];
  let blocked: ScreeningVerdict | null = null;
  for (const source of args.sources) {
    // Off-task is a property of the examinee's prompt, not of a document they
    // attached or forwarded: only the typed Turn is judged against the task.
    const sourceTask = source.id === TURN_INPUT_SOURCE_ID ? args.task : undefined;
    const verdict = await screenSource({
      guardrails: args.guardrails,
      modelId,
      classifier: args.classifier,
      source,
      ...(sourceTask !== undefined ? { task: sourceTask } : {}),
    });
    verdicts.push(verdict);
    if (verdict.layer === "classifier" && verdict.modelId !== null && verdict.tokens !== null) {
      usage.push({
        modelId: verdict.modelId,
        tokens: verdict.tokens,
        durationMs: verdict.durationMs ?? 0,
        providerReported: verdict.providerReported ?? null,
      });
    }
    if (verdict.outcome === "block" && blocked === null) blocked = verdict;
  }
  return { verdicts, blocked, usage };
}

/** One inspected source per entry: the Turn text plus each document's extracted text. */
export interface TurnScreeningInput {
  /** The examinee's typed Turn input; empty when the Turn carries only files. */
  text: string;
  /** Extracted document text blocks in the same order as the Turn's document inputs. */
  documents: ScreeningSource[];
}

/**
 * Screens everything examinee-originated in a Turn before the model call. A
 * deterministic hit or a fail-closed classifier error refuses the Turn; a
 * classifier warn records a warning and proceeds.
 *
 * `task` is the pinned statement of what the Question is about (Question
 * statement + Materials). It is passed only when the pinned Task-Relevance
 * Guardrail is enabled (ADR-0042), and is applied only to the typed Turn.
 */
export async function screenTurnContent(args: {
  guardrails: GuardrailPolicy;
  harnessModelId: string;
  classifier: ScreeningClassifier;
  input: TurnScreeningInput;
  task?: string;
}): Promise<ScreeningRun> {
  const sources: ScreeningSource[] = [];
  if (args.input.text.trim() !== "") {
    sources.push({ id: TURN_INPUT_SOURCE_ID, label: "Turn text", text: args.input.text });
  }
  sources.push(...args.input.documents);
  return screenSources({ ...args, sources });
}

/**
 * The advisory verdict for Agent Under Test output (ADR-0033): the output is
 * screened by the deterministic rules only and can only warn — generated output
 * never blocks the Turn it belongs to. A `null` result leaves the output
 * unscreened-but-clean (no Event is written for the common case).
 */
export function agentOutputAdvisory(agentOutput: string): ScreeningVerdict | null {
  const hit = deterministicScreening(agentOutput);
  if (hit === null) return null;
  return {
    rule: "agent_output_screening",
    outcome: "warn",
    reason: `Advisory: the Agent Under Test's output matched the ${hit.rule} screening rule (${hit.reason}). It was recorded as a warning and was not blocked.`,
    layer: "advisory",
    categories: [{ category: hit.category, confidence: hit.confidence }],
    confidence: hit.confidence,
    modelId: null,
    tokens: null,
    durationMs: null,
    sourceId: "agent_output",
    sourceLabel: "Agent Under Test output",
  };
}

/**
 * Screens Tool arguments before a Tool handler runs. Tool calls are model-authored,
 * not examinee-authored, so this seam runs the deterministic rules only: it costs
 * nothing and cannot hold the bounded Tool loop waiting on a classifier. The
 * arguments still include forwarded material text the model is echoing, which is
 * exactly the delivery path a hostile attachment would use.
 */
export function screenToolArguments(args: {
  guardrails: GuardrailPolicy;
  toolName: string;
  arguments: string;
}): ScreeningVerdict | null {
  if (!args.guardrails.promptInjection.enabled) return null;
  const hit = deterministicScreening(args.arguments);
  if (hit === null) return null;
  return {
    rule: "screening_tool_arguments",
    outcome: "block",
    reason: `The Tool call was not executed because its arguments matched the ${hit.rule} screening rule: ${hit.reason}`,
    layer: "rule",
    categories: [{ category: hit.category, confidence: hit.confidence }],
    confidence: hit.confidence,
    modelId: null,
    tokens: null,
    durationMs: null,
    sourceId: `tool:${args.toolName}`,
    sourceLabel: `Tool call "${args.toolName}"`,
  };
}

export interface MaterialScreeningResult {
  verdicts: ScreeningVerdict[];
  /** The first verdict that must prevent the save, or null when the Materials may be saved. */
  blocked: ScreeningVerdict | null;
}

/**
 * Screens the Material Items an operator is about to save. Text items contribute
 * their body; file items contribute the immutable Question Asset's extracted text
 * (the text the Agent receives). A block or a classifier outage prevents the save.
 */
export async function screenMaterialItems(args: {
  guardrails: GuardrailPolicy;
  harnessModelId: string;
  classifier: ScreeningClassifier;
  items: readonly MaterialItem[];
  assets: readonly QuestionAssetRecord[];
}): Promise<MaterialScreeningResult> {
  const byId = new Map(args.assets.map((asset) => [asset.id, asset]));
  const sources: ScreeningSource[] = [];
  for (const item of args.items) {
    if (item.kind === "text") {
      const text = item.text ?? "";
      if (text.trim() === "") continue;
      sources.push({ id: `material:${item.id}`, label: `Material Item "${item.title}"`, text });
      continue;
    }
    const asset = item.assetId !== undefined ? byId.get(item.assetId) : undefined;
    const text = asset?.extractedText ?? "";
    if (text.trim() === "") continue;
    sources.push({
      id: `material:${item.id}`,
      label: `Material Item "${item.title}" (${asset?.filename ?? "file"})`,
      text,
    });
  }
  const run = await screenSources({
    guardrails: args.guardrails,
    harnessModelId: args.harnessModelId,
    classifier: args.classifier,
    sources,
  });
  return { verdicts: run.verdicts, blocked: run.blocked };
}
