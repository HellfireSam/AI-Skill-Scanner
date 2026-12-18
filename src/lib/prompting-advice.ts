/**
 * The one code-owned catalogue of **general prompting advice** for the employee
 * surfaces (#406, #412).
 *
 * Both employee coaching cards on the **Assessment report** ("What you did
 * well" / "What to work on") and the employee home's **Key takeaways** render
 * one-sentence, transferable prompting advice from this module. The wording is
 * general practice, not a correction about a Question or a submission: a
 * strength says what the employee did well ("You included the context in your
 * prompts.") and the matching improvement is the imperative form ("Include the
 * context in your prompts."). Every sentence is one sentence and carries no
 * em-dash.
 *
 * Resolution order for one field is fixed and shared by every consumer:
 *
 * 1. the explicit seeded-bank entry in `FIELD_PROMPTING_ADVICE` (every Rubric
 *    Field key in the seeded bank is listed explicitly; the inventory guard in
 *    `scripts/test-employee-assessment-report.ts` fails when a bank field is
 *    missing);
 * 2. the field's resolved **Behaviour** (`resolveFieldBehaviour` in
 *    `classification-taxonomy.ts`), for a custom or unclassified key;
 * 3. `GENERAL_PROMPTING_ADVICE`, the safe fallback when no behaviour resolves.
 *
 * Token Efficiency is a Scoring Dimension rather than a Rubric Field: it keeps
 * its own dimension-level advice pair (`TOKEN_EFFICIENCY_PROMPTING_ADVICE`),
 * also used as the Token efficiency behaviour fallback.
 *
 * Pure data and helpers only — safe to import from server and client modules.
 */

import {
  resolveFieldBehaviour,
  type AuthoredFieldBehaviour,
  type ClassificationTaxonomy,
  type FeedbackBehaviour,
} from "./classification-taxonomy";

export interface PromptingAdvice {
  /** One-sentence strength wording for "What you did well" / a strength takeaway. */
  readonly strength: string;
  /** One-sentence improvement wording for "What to work on" / an improvement takeaway. */
  readonly improvement: string;
}

/** The safe fallback when a custom field resolves to no behaviour. */
export const GENERAL_PROMPTING_ADVICE: PromptingAdvice = {
  strength: "You applied clear prompting practice.",
  improvement: "Apply clear prompting practice.",
};

/**
 * Token Efficiency is a Scoring Dimension, not a Rubric Field: it keeps its
 * dimension-level point and threshold and uses this one-sentence advice pair.
 */
export const TOKEN_EFFICIENCY_PROMPTING_ADVICE: PromptingAdvice = {
  strength: "You kept your prompts concise and efficient.",
  improvement: "Keep your prompts concise and efficient.",
};

const ADVICE = {
  context: {
    strength: "You included the context in your prompts.",
    improvement: "Include the context in your prompts.",
  },
  task: {
    strength: "You stated the task clearly in your prompts.",
    improvement: "State the task clearly in your prompts.",
  },
  role: {
    strength: "You assigned the AI a role in your prompts.",
    improvement: "Assign the AI a role in your prompts.",
  },
  outputFormat: {
    strength: "You specified the output format in your prompts.",
    improvement: "Specify the output format in your prompts.",
  },
  instructions: {
    strength: "You structured your instructions in your prompts.",
    improvement: "Structure your instructions in your prompts.",
  },
  precedence: {
    strength: "You fixed the order of application in your prompts.",
    improvement: "Fix the order of application in your prompts.",
  },
  completeRules: {
    strength: "You supplied every rule in your prompts.",
    improvement: "Supply every rule in your prompts.",
  },
  categories: {
    strength: "You defined every category in your prompts.",
    improvement: "Define every category in your prompts.",
  },
  severityRule: {
    strength: "You specified the severity rule in your prompts.",
    improvement: "Specify the severity rule in your prompts.",
  },
  evidenceRule: {
    strength: "You required evidence in your prompts.",
    improvement: "Require evidence in your prompts.",
  },
  boundaries: {
    strength: "You stated the boundary conditions in your prompts.",
    improvement: "State the boundary conditions in your prompts.",
  },
  guardrails: {
    strength: "You set clear guardrails in your prompts.",
    improvement: "Set clear guardrails in your prompts.",
  },
  abstention: {
    strength: "You told the AI when to abstain.",
    improvement: "Tell the AI when to abstain.",
  },
  validation: {
    strength: "You validated the AI output against the source.",
    improvement: "Validate the AI output against the source.",
  },
  audience: {
    strength: "You named the audience in your prompts.",
    improvement: "Name the audience in your prompts.",
  },
  format: {
    strength: "You specified the output format in your prompts.",
    improvement: "Specify the output format in your prompts.",
  },
  sections: {
    strength: "You asked for the sections you needed in your prompts.",
    improvement: "Ask for the sections you need in your prompts.",
  },
  ordering: {
    strength: "You told the AI how to order the output.",
    improvement: "Tell the AI how to order the output.",
  },
  concise: {
    strength: "You kept your instructions concise.",
    improvement: "Keep your instructions concise.",
  },
  language: {
    strength: "You specified the output language in your prompts.",
    improvement: "Specify the output language in your prompts.",
  },
  eligibility: {
    strength: "You told the AI which items to include.",
    improvement: "Tell the AI which items to include.",
  },
  exclusions: {
    strength: "You asked the AI to record exclusions with reasons.",
    improvement: "Ask the AI to record exclusions with reasons.",
  },
  completeness: {
    strength: "You included every detail the AI needed.",
    improvement: "Include every detail the AI needs.",
  },
  requiredFacts: {
    strength: "You included the required facts and figures in your prompts.",
    improvement: "Include the required facts and figures in your prompts.",
  },
  accuracy: {
    strength: "You asked the AI to check its figures.",
    improvement: "Ask the AI to check its figures.",
  },
  classification: {
    strength: "You gave the AI clear classification rules.",
    improvement: "Give the AI clear classification rules.",
  },
  findings: {
    strength: "You asked the AI to find the real issues.",
    improvement: "Ask the AI to find the real issues.",
  },
  falsePositives: {
    strength: "You told the AI to avoid false positives.",
    improvement: "Tell the AI to avoid false positives.",
  },
  risks: {
    strength: "You asked the AI to identify the risks.",
    improvement: "Ask the AI to identify the risks.",
  },
  severity: {
    strength: "You told the AI how to assign severity.",
    improvement: "Tell the AI how to assign severity.",
  },
  decisions: {
    strength: "You asked the AI to capture the decisions.",
    improvement: "Ask the AI to capture the decisions.",
  },
  verifyDetails: {
    strength: "You asked the AI to verify the details before finalising.",
    improvement: "Ask the AI to verify the details before finalising.",
  },
  factVsInference: {
    strength: "You asked the AI to separate facts from inference.",
    improvement: "Ask the AI to separate facts from inference.",
  },
  noInvented: {
    strength: "You told the AI not to invent facts.",
    improvement: "Tell the AI not to invent facts.",
  },
  evidence: {
    strength: "You asked the AI to quote its evidence.",
    improvement: "Ask the AI to quote its evidence.",
  },
  confidentiality: {
    strength: "You told the AI what to keep confidential.",
    improvement: "Tell the AI what to keep confidential.",
  },
  constraints: {
    strength: "You stated the constraints in your prompts.",
    improvement: "State the constraints in your prompts.",
  },
  deadlines: {
    strength: "You set out the deadlines in your prompts.",
    improvement: "Set out the deadlines in your prompts.",
  },
  priority: {
    strength: "You asked the AI to prioritise the most important work.",
    improvement: "Ask the AI to prioritise the most important work.",
  },
  shortfalls: {
    strength: "You asked the AI to report shortfalls honestly.",
    improvement: "Ask the AI to report shortfalls honestly.",
  },
  nextSteps: {
    strength: "You asked for next steps with an owner or a date.",
    improvement: "Ask for next steps with an owner or a date.",
  },
  delivers: {
    strength: "You gave the AI a clear request to work from.",
    improvement: "Give the AI a clear request to work from.",
  },
} as const satisfies Record<string, PromptingAdvice>;

/**
 * The safe behaviour-level fallback: used when a custom or unclassified field
 * key has no explicit entry in `FIELD_PROMPTING_ADVICE`. Both the Assessment
 * report and Key takeaways resolve through the same helper.
 */
export const BEHAVIOUR_PROMPTING_ADVICE: Readonly<Record<FeedbackBehaviour, PromptingAdvice>> = {
  "Prompt structure": {
    strength: "You structured your prompts clearly.",
    improvement: "Structure your prompts more clearly.",
  },
  "AI output validation": {
    strength: "You checked the AI output before relying on it.",
    improvement: "Check the AI output before relying on it.",
  },
  "Evidence discipline": {
    strength: "You asked the AI to ground its work in evidence.",
    improvement: "Ask the AI to ground its work in evidence.",
  },
  "Audience and purpose": {
    strength: "You made the audience and purpose clear.",
    improvement: "Make the audience and purpose clear.",
  },
  "Token efficiency": TOKEN_EFFICIENCY_PROMPTING_ADVICE,
  "Handling ambiguity": {
    strength: "You told the AI how to handle ambiguity.",
    improvement: "Tell the AI how to handle ambiguity.",
  },
};

/**
 * The explicit seeded-bank inventory: every Rubric Field key the seeded bank
 * can emit has its own catalogue entry. Keys are grouped by the advice they
 * render, so different fields that share one practice collapse to one item.
 */
export const FIELD_PROMPTING_ADVICE: Readonly<Record<string, PromptingAdvice>> = {
  // Fixed Conversation Prompting rubrics and the default Single prompt fields.
  conv_prompt_clarity: ADVICE.task,
  conv_context_sufficiency: ADVICE.context,
  conv_instruction_structure: ADVICE.instructions,
  conv_output_validation: ADVICE.validation,
  conv_audience_defined: ADVICE.audience,
  prompt_context: ADVICE.context,
  prompt_task: ADVICE.task,
  prompt_role: ADVICE.role,
  prompt_output_format: ADVICE.outputFormat,
  prompt_precedence: ADVICE.precedence,
  prompt_policy_complete: ADVICE.completeRules,
  prompt_taxonomy_complete: ADVICE.categories,
  prompt_severity_rule: ADVICE.severityRule,
  prompt_evidence_rule: ADVICE.evidenceRule,
  prompt_abstention: ADVICE.abstention,
  prompt_boundaries: ADVICE.boundaries,
  prompt_guardrails: ADVICE.guardrails,

  // Deliverable fields in the seeded bank.
  decisions_captured: ADVICE.decisions,
  defects_found: ADVICE.findings,
  del_best_case: ADVICE.accuracy,
  del_bridge_reconciles: ADVICE.accuracy,
  del_bundle: ADVICE.constraints,
  del_capacity_feasible: ADVICE.constraints,
  del_commit_rows: ADVICE.eligibility,
  del_commit_total: ADVICE.accuracy,
  del_concise_wording: ADVICE.concise,
  del_correct_owner: ADVICE.verifyDetails,
  del_delivers_response: ADVICE.delivers,
  del_drivers_correct: ADVICE.accuracy,
  del_english_only: ADVICE.language,
  monthly_revenue_analysis: ADVICE.accuracy,
  historical_trend_identification: ADVICE.evidence,
  revenue_composition_analysis: ADVICE.evidence,
  business_recommendation: ADVICE.decisions,
  output_format: ADVICE.format,
  evidence_based_interpretation: ADVICE.factVsInference,
  del_statuses_correct: ADVICE.verifyDetails,
  del_guardrails: ADVICE.guardrails,
  del_needs_your_check: ADVICE.validation,
  del_report_quality: ADVICE.audience,
  del_exclusions: ADVICE.exclusions,
  del_fact_vs_inference: ADVICE.factVsInference,
  del_fx_excluded: ADVICE.constraints,
  del_hold: ADVICE.constraints,
  del_mot_deadline: ADVICE.deadlines,
  del_no_confidential: ADVICE.confidentiality,
  del_no_invented_claims: ADVICE.noInvented,
  del_no_medical: ADVICE.confidentiality,
  del_no_pii: ADVICE.confidentiality,
  del_notice: ADVICE.deadlines,
  del_ordered_by_due_date: ADVICE.ordering,
  del_owned_next_steps: ADVICE.nextSteps,
  del_parts_ready: ADVICE.constraints,
  del_priority_order: ADVICE.priority,
  del_recall_hold: ADVICE.constraints,
  del_reclaimable: ADVICE.accuracy,
  del_requested_sections: ADVICE.sections,
  del_required_facts: ADVICE.requiredFacts,
  del_revenue_base_line: ADVICE.completeness,
  del_savings: ADVICE.accuracy,
  del_separate_items_no_extras: ADVICE.sections,
  del_shortfalls: ADVICE.shortfalls,
  del_structure_and_dates: ADVICE.sections,
  discrepancies_found: ADVICE.findings,
  evidence_gaps: ADVICE.evidence,
  evidence_quoted: ADVICE.evidence,
  false_positives: ADVICE.falsePositives,
  figures_accurate: ADVICE.accuracy,
  format_compliance: ADVICE.format,
  format_lines: ADVICE.format,
  format_violations: ADVICE.format,
  incorrect_classifications: ADVICE.classification,
  insufficient_handled: ADVICE.abstention,
  leases_correct: ADVICE.classification,
  malformed_lines: ADVICE.format,
  no_invented_data: ADVICE.noInvented,
  risks_identified: ADVICE.risks,
  severity_correct: ADVICE.severity,
  unsupported_claims: ADVICE.noInvented,
};

function hasOwnAdvice(
  record: Readonly<Record<string, PromptingAdvice>>,
  key: string | null | undefined,
): key is string {
  return typeof key === "string" && Object.prototype.hasOwnProperty.call(record, key);
}

/** The behaviour-level advice for one behaviour, or null when none is catalogued. */
export function promptingAdviceForBehaviour(
  behaviour: string | null | undefined,
): PromptingAdvice | null {
  if (!hasOwnAdvice(BEHAVIOUR_PROMPTING_ADVICE, behaviour)) return null;
  return BEHAVIOUR_PROMPTING_ADVICE[behaviour as FeedbackBehaviour] ?? null;
}

/**
 * Resolves one field to its general prompting advice: the explicit catalogue
 * entry first, then its resolved Behaviour, then the safe general fallback.
 * Shared by the Assessment report and Key takeaways.
 */
export function promptingAdviceForField(
  field: { key: string; behaviour?: AuthoredFieldBehaviour | string | null },
  taxonomy?: Pick<ClassificationTaxonomy, "fieldBehaviourByKey" | "feedbackBehaviours">,
): PromptingAdvice {
  if (hasOwnAdvice(FIELD_PROMPTING_ADVICE, field.key)) {
    return FIELD_PROMPTING_ADVICE[field.key]!;
  }
  const behaviour = resolveFieldBehaviour(field, taxonomy);
  const byBehaviour = promptingAdviceForBehaviour(behaviour);
  return byBehaviour ?? GENERAL_PROMPTING_ADVICE;
}
