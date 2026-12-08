/**
 * The Scoring tab's interface copy (#182).
 *
 * One module owns the words the dimension ruler, rubric table/editor, default
 * library and Token Efficiency group share, so the approved comp's exact wording
 * lives in one place and the suites can assert it. Interface copy has no terminal
 * full stop; authored/assessment content keeps its own punctuation.
 */

export const SCORING_COPY = {
  dimensions: {
    title: "Scoring dimensions",
    subtitle: "Each dimension is scored out of 100, then weighted into the final score",
    descriptions: {
      output: "Assesses the agent's final output",
      prompt: "Assesses how the examinee prompted the agent",
      token_efficiency: "Assesses token usage against the question's goal",
    },
    reset: "Reset to defaults",
  },
  rubric: {
    title: "Rubric fields",
    subtitle: "Each field is a rule the AI assessor applies to the conversation or the final output",
    addField: "Add field",
    browseDefaults: (count: number) => `Browse defaults (${count})`,
    columns: ["Title", "Scoring rule", "Weight", "Actions"] as const,
    empty: (dimensionLabel: string) => `No ${dimensionLabel} fields yet. Add one to score this dimension`,
  },
  editor: {
    title: "Edit field",
    titleLabel: "Title",
    criteriaLabel: "Assessment criteria",
    ruleLabel: "Scoring rule",
    ruleHint:
      "Yes/No for a behaviour that is present or absent; Count at least / Count at most for a targeted number of items",
    targetLabel: "Target Value",
    targetHint: "Integer",
    weightLabel: "Weight",
    weightHint: "The dimension score is split between its fields in proportion to their weights",
  },
  library: {
    title: "Default rubric fields",
    subtitle:
      "Fields extracted from Anthropic's 4D Framework research. Click + to add a field to this question as a custom field",
    openEndedSubtitle:
      "The built-in default prompt elements. Click + to add a field to this question as a custom field",
    done: "Done",
  },
  tokenEfficiency: {
    note: "Token Efficiency has no rubric fields: it compares the tokens the agent spends with the goal below",
    goalLabel: "Goal token usage",
    goalHint: "Token Efficiency is scored against this target",
    sessionLimitLabel: "Session token limit",
    sessionLimitNote: "set on the Agent tab",
    ruleHint: "The goal must be less than or equal to the session token limit",
  },
} as const;
