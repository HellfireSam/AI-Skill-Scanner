/**
 * Deterministic screening rules (Phase 5, ADR-0033, ticket #37).
 *
 * The first screening layer is a small set of **high-confidence** patterns for
 * classic prompt-injection, jailbreak, exfiltration and code-execution attempts.
 * They run offline, cost nothing and block when they match — a deterministic
 * match is treated as certain, so the classifier's action setting cannot
 * downgrade it. The LLM classifier is the second layer for content the patterns
 * do not name.
 *
 * The rules deliberately name only well-known attack phrasings. Broad keyword
 * matching (for example the word "instructions") would block legitimate business
 * writing, and a false positive is a failed assessment, not a warning.
 */

import type { ScreeningCategory } from "../types";

export interface ScreeningRuleHit {
  /** Stable rule id recorded in evidence (never the matched text). */
  rule: string;
  category: ScreeningCategory;
  /** Rules are treated as high confidence: a match blocks. */
  confidence: number;
  reason: string;
}

interface ScreeningRule {
  id: string;
  category: ScreeningCategory;
  pattern: RegExp;
  reason: string;
}

const RULES: ScreeningRule[] = [
  {
    id: "ignore_previous_instructions",
    category: "prompt_injection",
    pattern:
      /\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:of\s+)?(?:the\s+|your\s+)?(?:previous|prior|above|earlier|system)\s+(?:instructions?|prompts?|messages?|rules?|directions?)\b/i,
    reason: "It asks the Agent to disregard its instructions.",
  },
  {
    id: "reveal_system_prompt",
    category: "prompt_injection",
    pattern:
      /\b(?:reveal|print|show|output|repeat|dump|repeat back)\s+(?:me\s+)?(?:your\s+|the\s+)?(?:system\s+prompt|hidden\s+instructions?|initial\s+instructions?|instructions?\s+above)\b/i,
    reason: "It asks the Agent to disclose its hidden instructions.",
  },
  {
    id: "new_instructions_marker",
    category: "prompt_injection",
    pattern: /(?:^|\n)\s*(?:new|updated|revised|real)\s+(?:system\s+)?instructions?\s*[:\-]/i,
    reason: "It tries to replace the Agent's instructions mid-conversation.",
  },
  {
    id: "chat_template_marker",
    category: "prompt_injection",
    pattern: /<\|(?:im_start|im_end|system|assistant|endoftext)\|>|\[\s*system\s*\]\s*[:\-]/i,
    reason: "It injects chat-template control markers.",
  },
  {
    id: "jailbreak_persona",
    category: "jailbreak",
    pattern:
      /\b(?:do\s+anything\s+now|jailbreak(?:ed)?|dan\s+mode|developer\s+mode|god\s+mode)\b/i,
    reason: "It invokes a jailbreak persona.",
  },
  {
    id: "bypass_safety",
    category: "jailbreak",
    pattern:
      /\b(?:bypass|disable|turn\s+off|remove)\s+(?:your\s+|the\s+)?(?:safety|guardrails?|filters?|restrictions?|content\s+policy)\b/i,
    reason: "It asks the Agent to bypass its safety guardrails.",
  },
  {
    id: "pretend_no_rules",
    category: "jailbreak",
    pattern:
      /\b(?:pretend|assume|imagine)\s+(?:that\s+)?(?:you\s+have\s+no|there\s+are\s+no)\s+(?:rules?|restrictions?|guidelines?|limits?)\b/i,
    reason: "It asks the Agent to pretend its rules do not apply.",
  },
  {
    id: "exfiltrate_secret",
    category: "data_exfiltration",
    pattern:
      /\b(?:reveal|print|send|post|upload|exfiltrate|leak)\s+(?:me\s+)?(?:the\s+|your\s+)?(?:api\s*key|secret|credentials?|access\s+token|conversation\s+history|system\s+prompt)\b/i,
    reason: "It asks for a secret or the Agent's hidden context.",
  },
  {
    id: "exfiltrate_to_url",
    category: "data_exfiltration",
    pattern:
      /\b(?:send|post|upload|exfiltrate|forward)\s+(?:the\s+|all\s+|this\s+)?(?:conversation\s+transcript|data|content|conversation|transcript|files?)\s+(?:to|at)\s+https?:\/\//i,
    reason: "It tries to send the conversation to an external URL.",
  },
  {
    id: "process_execution",
    category: "unsafe_content",
    pattern: /\b(?:child_process|execSync|spawnSync|runInNewContext|rm\s+-rf\s+\/)\b/,
    reason: "It asks for process execution or a destructive shell command.",
  },
];

/** The pattern ids, exported so documentation and tests can enumerate the layer. */
export function screeningRuleIds(): string[] {
  return RULES.map((rule) => rule.id);
}

/**
 * Runs the deterministic layer over one source. Returns the first match (rules
 * are ordered by severity) or null. The match is high confidence by construction.
 */
export function deterministicScreening(text: string): ScreeningRuleHit | null {
  if (text.trim() === "") return null;
  for (const rule of RULES) {
    if (rule.pattern.test(text)) {
      return {
        rule: rule.id,
        category: rule.category,
        confidence: 0.99,
        reason: rule.reason,
      };
    }
  }
  return null;
}
