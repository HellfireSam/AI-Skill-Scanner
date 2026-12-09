/**
 * The Scoring tab's interface copy (#182).
 *
 * One module owns the words the dimension ruler, rubric rule blocks/editor, default
 * library and Token Efficiency group share, so the approved comp's exact wording
 * lives in one place and the suites can assert it. Interface copy has no terminal
 * full stop; authored/assessment content keeps its own punctuation.
 *
 * The Scoring rule's labels and hints are the exception: they are per-rule words,
 * so each canonical rule owns them (`src/lib/scoring-rules.ts`, #202/#205) and
 * `editor.ruleHint` only carries the selected rule's hint to the surface. The
 * single static hint this module used to own is gone (#205).
 */

import { SCORING_TYPES, scoringRuleHint, type FieldKind } from "@/lib/scoring-rules";
import { withCount } from "./labels";

export const SCORING_COPY = {
  dimensions: {
    title: "Scoring dimensions",
    subtitle: "Each dimension is scored out of 100, then weighted into the final score",
    descriptions: {
      output: "Assesses the agent's final output",
      prompt: "Assesses how the examinee prompted the agent",
      token_efficiency: "Assesses token usage against the target",
    },
    reset: "Reset to defaults",
    /** The ruler is inert while the typed weights are not exactly 100 (#221). */
    unbalanced: (total: string) => `Weights total ${total}% — they must total 100% before the ruler can be adjusted`,
  },
  rubric: {
    title: "Rubric fields",
    subtitle: "Each field is a rule the AI assessor applies to the conversation or the final output",
    addField: "Add field",
    browseDefaults: (count: number) => withCount("Browse defaults", count),
    /** The rule block's metadata labels and target note (#213). */
    ruleLabel: "Scoring rule",
    weightLabel: "Weight",
    targetValue: (target: number) => `Target ${target}`,
    empty: (dimensionLabel: string) => `No ${dimensionLabel} fields yet. Add one to score this dimension`,
  },
  editor: {
    title: "Edit field",
    titleLabel: "Title",
    criteriaLabel: "Assessment criteria",
    ruleLabel: "Scoring rule",
    /** The selected rule's one-line hint (#205); the words live on the rule. */
    ruleHint: (kind: FieldKind) => scoringRuleHint(kind),
    /**
     * Every authorable rule's label and one-line hint in canonical order (#222):
     * the information affordance teaches all the rules at once instead of only
     * the selected one.
     */
    ruleHints: SCORING_TYPES.map((option) => ({
      label: option.label,
      hint: scoringRuleHint(option.value),
    })),
    /** Marks the rule the opened field currently stores in the all-rules hint (#222). */
    currentRuleSuffix: " (current)",
    retiredRuleNote: (label: string) => `${label} is no longer available for new fields; this saved field keeps its rule`,
    targetLabel: "Target Value",
    weightLabel: "Weight",
    weightHint: "The dimension score is split between its fields in proportion to their weights",
  },
  library: {
    title: "Default rubric fields",
    subtitle:
      "Anthropic's 4D AI Fluency behavioural indicators, adapted for this rubric. Click + to add a field to this question as a custom field",
    done: "Done",
  },
  tokenEfficiency: {
    note: "Token Efficiency has no rubric fields: it compares the tokens the agent spends with the target below",
    goalLabel: "Target token usage",
    goalHint: "Token Efficiency is scored against this target",
    /** The scoring algorithm, stated once where the target is authored (#222). */
    algorithmHint:
      "Full marks at or below the target; above it the score falls in proportion to target ÷ tokens used, with no threshold and no floor",
    sessionLimitLabel: "Session token limit",
    sessionLimitNote: "set on the Agent tab",
    ruleHint: "The target must be less than or equal to the session token limit",
  },
} as const;
