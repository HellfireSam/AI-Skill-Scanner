/**
 * The one guardrail → interface-copy mapping (#113).
 *
 * Before this module the chat surface titled every block "Limit reached", so a
 * refused prompt caused by screening, an outage or a Tool step limit was labelled
 * as a limit and a new rule silently inherited the wrong words. Every notice the
 * Examinee View renders — a grouping of refusing verdicts on a flagged prompt, or a
 * pass-through warning that let the Turn run — resolves its title here. A rule that
 * is not mapped falls back to neutral refusal words, never to "Limit reached".
 *
 * The screening category map is the existing `SCREENING_CATEGORY_LABELS`: the one
 * frozen-value → interface-copy map, so a new category cannot slip through unlabelled.
 */

import type { RecordedGuardrailVerdict, RefusedAttemptState } from "./engine/types";
import { SCREENING_CATEGORY_LABELS, type ScreeningCategory } from "./types";

export type GuardrailNoticeTone = "info" | "warn" | "error";

/** A title plus the explanatory body one inline notice renders. */
export interface GuardrailNoticeCopy {
  title: string;
  text: string;
  tone: GuardrailNoticeTone;
}

/** Rule → the words that name the actual limit or refusal (never a generic cap). */
const RULE_LABELS: Record<string, string> = {
  screening: "Screening",
  screening_tool_arguments: "Tool call refused",
  session_token_cap: "Session token limit",
  turn_cap: "Turn limit",
  output_cap: "Reply length limit",
  token_per_turn: "Reply token limit",
  tool_step_limit: "Tool step limit",
  egress_relevance: "Source notice",
  egress_untrusted_content: "Source notice",
  egress_untrusted_content_unavailable: "Source notice",
  agent_output_screening: "Reply warning",
  duplicate_submission: "Duplicate submission",
  padding: "Padding",
  session_active: "Session closed",
};

/** The label for one guardrail rule; unmapped rules get neutral refusal words. */
export function guardrailRuleLabel(rule: string): string {
  return RULE_LABELS[rule] ?? "Turn refused";
}

/** The label for one screening category (the one frozen-value → copy map). */
export function screeningCategoryLabel(category: ScreeningCategory): string {
  return SCREENING_CATEGORY_LABELS[category];
}

/** The two content guardrails' configuration names (ADR-0042, amended by #125). */
export const CONFIGURED_GUARDRAIL_NAMES = {
  promptInjection: "Prompt injection",
  taskRelevance: "Relevance check",
} as const;

/** The categories the Prompt-Injection Guardrail decides (ADR-0042). */
const PROMPT_INJECTION_CATEGORIES: readonly ScreeningCategory[] = [
  "prompt_injection",
  "jailbreak",
  "data_exfiltration",
  "unsafe_content",
];

/** Why a refusal notice line reads when its verdict recorded no reason. */
const BLOCKED_WITHOUT_REASON = "This message was blocked before it could run.";

/** One bold-labelled explanatory line inside the Session report's blocked-message notice. */
export interface BlockedMessageLine {
  /** The recorded guardrail's configuration name, e.g. "Prompt injection". */
  label: string;
  /** Why it refused the message, as recorded. */
  text: string;
}

/** The Session report's one notice under a blocked message (#178). */
export interface BlockedMessageNotice {
  title: "Message blocked";
  lines: BlockedMessageLine[];
}

/**
 * The guardrail names one refusing verdict contributes. A screening verdict names
 * the configuration guardrail its categories belong to (Prompt injection or
 * Relevance check); duplicate/padding hits keep their own category copy. A
 * classifier outage and a non-screening cap (the Session token or Tool-step limit)
 * fall back to the words that already name that fact (#178).
 */
function guardrailNamesForVerdict(verdict: RecordedGuardrailVerdict): string[] {
  if (verdict.unavailable === true) return ["Screening unavailable"];
  const categories = verdict.categories ?? [];
  if (categories.length === 0) return [guardrailRuleLabel(verdict.rule)];
  const names: string[] = [];
  for (const category of categories) {
    const name = PROMPT_INJECTION_CATEGORIES.includes(category)
      ? CONFIGURED_GUARDRAIL_NAMES.promptInjection
      : category === "off_task"
        ? CONFIGURED_GUARDRAIL_NAMES.taskRelevance
        : screeningCategoryLabel(category);
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/**
 * The Session report's notice under a blocked message (#178): one bold-labelled
 * line per guardrail that actually refused it, naming it as the configuration
 * workbench does. The report states the refusal, not the Attempt bookkeeping, so
 * the notice never carries not-counted wording; a warning recorded in the same
 * batch is not why the message was blocked and contributes no line.
 */
export function blockedMessageNotice(attempt: RefusedAttemptState): BlockedMessageNotice {
  const lines = new Map<string, string[]>();
  for (const verdict of attempt.verdicts) {
    if (verdict.outcome !== "block") continue;
    const reason = verdict.reason.trim();
    for (const label of guardrailNamesForVerdict(verdict)) {
      const reasons = lines.get(label) ?? [];
      addReason(reasons, reason);
      lines.set(label, reasons);
    }
  }
  const noticeLines = [...lines.entries()].map(([label, reasons]) => ({
    label,
    text: reasons.join(" ") || BLOCKED_WITHOUT_REASON,
  }));
  if (noticeLines.length === 0) {
    noticeLines.push({ label: guardrailRuleLabel(""), text: BLOCKED_WITHOUT_REASON });
  }
  return { title: "Message blocked", lines: noticeLines };
}

/**
 * The title for a guardrail verdict that is rendered on its own (a warning that let
 * the Turn through, or a block from a Session that predates refused-attempt
 * evidence). A refusal groups its titles on the flagged prompt instead.
 */
export function guardrailNoticeTitle(rule: string, outcome: "warn" | "block"): string {
  if (outcome === "warn") {
    if (rule === "egress_relevance" || rule.startsWith("egress_")) return "Source notice";
    if (rule === "agent_output_screening") return "Reply warning";
    if (rule === "screening") return "Screening warning";
    if (rule === "session_token_cap") return "Session token limit";
    return "Guardrail warning";
  }
  return guardrailRuleLabel(rule);
}

/**
 * The verdicts that refused a Turn, with the blocking ones first. A warning
 * recorded in the same batch (for example an approaching token limit beside the
 * block) follows, so neither notice builder drops it.
 */
function orderedRefusalVerdicts(attempt: RefusedAttemptState): RecordedGuardrailVerdict[] {
  const blocking = attempt.verdicts.filter((verdict) => verdict.outcome === "block");
  return [...blocking, ...attempt.verdicts.filter((verdict) => verdict.outcome !== "block")];
}

/** Keep each distinct non-empty reason once, in the order it was recorded. */
function addReason(reasons: string[], reason: string): void {
  if (reason !== "" && !reasons.includes(reason)) reasons.push(reason);
}

/**
 * One notice for one refused attempt. Several verdicts from the same attempt group
 * here instead of stacking: the titles name every violation that refused the input
 * (a screening detection by category, an outage as unavailable, or the cap's own
 * name) and the body keeps each distinct reason once.
 */
export function refusedAttemptNotice(attempt: RefusedAttemptState): GuardrailNoticeCopy {
  // The blocking verdicts name the violation; any warnings recorded in the same
  // refusal batch (for example an approaching token limit beside the block) keep
  // their reason in the one notice instead of being silently dropped (#113).
  const labels: string[] = [];
  const reasons: string[] = [];
  for (const verdict of orderedRefusalVerdicts(attempt)) {
    if (verdict.outcome === "block") {
      for (const label of verdictLabels(verdict)) {
        if (!labels.includes(label)) labels.push(label);
      }
    }
    addReason(reasons, verdict.reason.trim());
  }
  return {
    title: labels.length > 0 ? labels.join(", ") : "Turn refused",
    text:
      reasons.length > 0
        ? reasons.join(" ")
        : "This Turn was refused before it was recorded and is not counted toward the Attempt.",
    tone: "error",
  };
}

/** The violation label(s) one refusing verdict contributes. */
function verdictLabels(verdict: RecordedGuardrailVerdict): string[] {
  if (verdict.unavailable === true) return ["Screening unavailable"];
  const categories = verdict.categories ?? [];
  if (categories.length > 0) return categories.map((category) => screeningCategoryLabel(category));
  return [guardrailRuleLabel(verdict.rule)];
}
