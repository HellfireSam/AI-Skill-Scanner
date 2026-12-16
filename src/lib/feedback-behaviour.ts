/**
 * The platform's feedback behaviours and the explicit Rubric-Field mapping.
 *
 * The employee Assessment report groups feedback by **Rubric Field**, not by a
 * behaviour mean: a field is either met in full or short of its target. The six
 * behaviours remain the course/behaviour classification layer that turns a
 * shortfall into Next steps (and, from the authored Behaviour tag, the
 * classification an admin can set on a Deliverable Rubric Field).
 *
 * Every currently authored field key in the bank is listed here with an explicit
 * behaviour or an explicit `null` (Unclassified). There is no label/regex
 * heuristic: a new field cannot silently fall out of classification, and the
 * employee-report suite guards that every bank field is listed. Historical or
 * unknown keys resolve to Unclassified rather than being guessed at.
 *
 * This module is pure and client-safe: the authoring surfaces import the
 * taxonomy and the authored-value guard, while the report imports the resolver.
 */

/** The six platform feedback behaviours, in the fixed taxonomy order. */
export const FEEDBACK_BEHAVIOURS = [
  "Prompt structure",
  "AI output validation",
  "Evidence discipline",
  "Audience and purpose",
  "Token efficiency",
  "Handling ambiguity",
] as const;

export type FeedbackBehaviour = (typeof FEEDBACK_BEHAVIOURS)[number];

/**
 * The explicit "no course/behaviour" value an author or the mapping can record.
 * Authored as a stored value so an explicit Unclassified choice is distinct from
 * an absent tag (which falls back to the mapping below).
 */
export const FIELD_BEHAVIOUR_UNCLASSIFIED = "Unclassified" as const;

/** The authored values a Deliverable Rubric Field's Behaviour tag may carry. */
export type AuthoredFieldBehaviour = FeedbackBehaviour | typeof FIELD_BEHAVIOUR_UNCLASSIFIED;

/** Every value the Scoring view's Behaviour control offers (plus unset/fallback). */
export const AUTHORED_FIELD_BEHAVIOURS: readonly AuthoredFieldBehaviour[] = [
  ...FEEDBACK_BEHAVIOURS,
  FIELD_BEHAVIOUR_UNCLASSIFIED,
];

export function isFeedbackBehaviour(value: unknown): value is FeedbackBehaviour {
  return typeof value === "string" && (FEEDBACK_BEHAVIOURS as readonly string[]).includes(value);
}

export function isAuthoredFieldBehaviour(value: unknown): value is AuthoredFieldBehaviour {
  return isFeedbackBehaviour(value) || value === FIELD_BEHAVIOUR_UNCLASSIFIED;
}

/**
 * The explicit inventory: every authored field key in the bank maps to one
 * behaviour or to `null` (Unclassified). `null` is a deliberate entry, not an
 * omission; keys absent from this record resolve to Unclassified at runtime and
 * fail the bank guard until they are classified.
 */
export const FIELD_BEHAVIOUR_BY_KEY: Readonly<Record<string, FeedbackBehaviour | null>> = {
  // The five locked Conversation rubrics (always present; never authored-tagged).
  conv_prompt_clarity: "Prompt structure",
  conv_context_sufficiency: "Prompt structure",
  conv_instruction_structure: "Prompt structure",
  conv_output_validation: "AI output validation",
  conv_audience_defined: "Audience and purpose",

  // Single prompt Prompt elements (the default set and the authored cases).
  prompt_context: "Prompt structure",
  prompt_task: "Prompt structure",
  prompt_role: "Prompt structure",
  prompt_output_format: "Prompt structure",
  prompt_precedence: "Prompt structure",
  prompt_policy_complete: "Prompt structure",
  prompt_taxonomy_complete: "Prompt structure",
  prompt_severity_rule: "Prompt structure",
  prompt_evidence_rule: "Evidence discipline",
  prompt_abstention: "Handling ambiguity",
  prompt_boundaries: "Handling ambiguity",
  prompt_guardrails: "Handling ambiguity",

  // Single prompt Deliverable fields.
  decisions_captured: "Evidence discipline",
  defects_found: "Evidence discipline",
  discrepancies_found: "Evidence discipline",
  evidence_gaps: "Evidence discipline",
  evidence_quoted: "Evidence discipline",
  false_positives: "Evidence discipline",
  figures_accurate: "Evidence discipline",
  format_compliance: "Prompt structure",
  format_lines: "Prompt structure",
  format_violations: "Prompt structure",
  incorrect_classifications: "Evidence discipline",
  insufficient_handled: "Handling ambiguity",
  leases_correct: "Evidence discipline",
  malformed_lines: "Prompt structure",
  no_invented_data: "Evidence discipline",
  risks_identified: "Evidence discipline",
  severity_correct: "Evidence discipline",
  unsupported_claims: "Evidence discipline",

  // Conversation Deliverable fields in the question bank.
  del_best_case: "Evidence discipline",
  del_bridge_reconciles: "Evidence discipline",
  del_bundle: null,
  del_capacity_feasible: null,
  del_commit_rows: "Evidence discipline",
  del_commit_total: "Evidence discipline",
  del_drivers_correct: "Evidence discipline",
  del_exclusions: "Evidence discipline",
  del_fact_vs_inference: "Evidence discipline",
  del_fx_excluded: "Evidence discipline",
  del_hold: null,
  del_mot_deadline: null,
  del_no_confidential: null,
  del_no_invented_claims: "Evidence discipline",
  del_no_medical: null,
  del_no_pii: null,
  del_notice: null,
  del_owned_next_steps: "Prompt structure",
  del_parts_ready: null,
  del_priority_order: null,
  del_recall_hold: null,
  del_reclaimable: "Evidence discipline",
  del_required_facts: "Evidence discipline",
  del_requested_sections: "Prompt structure",
  del_revenue_base_line: "Evidence discipline",
  del_savings: "Evidence discipline",
  del_shortfalls: "Evidence discipline",

  // The demo-only fallback Deliverable row: deliberately Unclassified.
  del_delivers_response: null,
};

/**
 * Resolves one stored field result to its behaviour: an authored tag wins
 * (`Unclassified` suppresses a mapping), then the explicit mapping, then
 * Unclassified. Never guesses from a label or substring.
 */
export function resolveFieldBehaviour(field: {
  key: string;
  behaviour?: AuthoredFieldBehaviour | string | null;
}): FeedbackBehaviour | null {
  if (field.behaviour === FIELD_BEHAVIOUR_UNCLASSIFIED) return null;
  if (isFeedbackBehaviour(field.behaviour)) return field.behaviour;
  if (Object.prototype.hasOwnProperty.call(FIELD_BEHAVIOUR_BY_KEY, field.key)) {
    return FIELD_BEHAVIOUR_BY_KEY[field.key];
  }
  return null;
}

/**
 * The catalogue behaviour tags that build each feedback behaviour. The
 * catalogue's own `behaviour` strings are the one mapping target.
 */
export const BEHAVIOUR_COURSE_TAGS: Record<FeedbackBehaviour, readonly string[]> = {
  "Prompt structure": ["Prompt structure"],
  "AI output validation": ["AI output validation", "Validation / ambiguity"],
  "Evidence discipline": ["Evidence discipline"],
  "Audience and purpose": ["Audience and purpose"],
  "Token efficiency": ["Token efficiency"],
  "Handling ambiguity": ["Ambiguity / materials", "Validation / ambiguity"],
};
