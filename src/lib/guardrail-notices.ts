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
 * The screening category map is a `Record<ScreeningCategory, …>`, so adding a
 * category to the frozen type is a compile error until its label exists.
 */

import type { RecordedGuardrailVerdict, RefusedAttemptState } from "./engine/types";
import type { ScreeningCategory } from "./types";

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

const CATEGORY_LABELS: Record<ScreeningCategory, string> = {
  prompt_injection: "Prompt injection",
  jailbreak: "Jailbreak",
  data_exfiltration: "Data exfiltration",
  unsafe_content: "Unsafe content",
  off_task: "Off-task use",
  duplicate_submission: "Duplicate submission",
  padding: "Padding",
};

/** The label for one guardrail rule; unmapped rules get neutral refusal words. */
export function guardrailRuleLabel(rule: string): string {
  return RULE_LABELS[rule] ?? "Turn refused";
}

/** The label for one screening category. */
export function screeningCategoryLabel(category: ScreeningCategory): string {
  return CATEGORY_LABELS[category];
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
    if (rule === "session_token_cap") return "Session token budget";
    return "Guardrail warning";
  }
  return guardrailRuleLabel(rule);
}

/**
 * One notice for one refused attempt. Several verdicts from the same attempt group
 * here instead of stacking: the titles name every violation that refused the input
 * (a screening detection by category, an outage as unavailable, or the cap's own
 * name) and the body keeps each distinct reason once.
 */
export function refusedAttemptNotice(attempt: RefusedAttemptState): GuardrailNoticeCopy {
  const blocking = attempt.verdicts.filter((verdict) => verdict.outcome === "block");
  const labels: string[] = [];
  const reasons: string[] = [];
  for (const verdict of blocking) {
    for (const label of verdictLabels(verdict)) {
      if (!labels.includes(label)) labels.push(label);
    }
    const reason = verdict.reason.trim();
    if (reason !== "" && !reasons.includes(reason)) reasons.push(reason);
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
