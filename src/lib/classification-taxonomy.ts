/**
 * The one canonical classification taxonomy: feedback behaviours, Learning
 * categories / Assessment types, the approved Course Library and the mapping
 * from a classification to its courses.
 *
 * Ticket #388. This module is the single code-owned data source behind:
 * - the admin Behaviour tag options and the default field-key mapping;
 * - the Assessment type options (the three Learning categories);
 * - the employee Assessment report's Next steps course selection;
 * - the admin Session report's Related course line;
 * - the Course Library page and the employee home's learning journey.
 *
 * Adding a feedback behaviour, an Assessment type/category or remapping a
 * behaviour to courses is a **data change here**: report, Next steps and
 * scoring code read this data and never hard-code the six/three values. The
 * database stores these values as plain text with no allowed-value check, so a
 * new value needs no migration. Unknown or Unclassified values fail safe to
 * Unclassified: nothing is guessed from a label, key suffix or substring.
 *
 * Pure data and helpers only — safe to import from server and client modules.
 */

/** The explicit "no behaviour/course" value an author or the mapping records. */
export const FIELD_BEHAVIOUR_UNCLASSIFIED = "Unclassified" as const;

/** The label an unknown or unmapped classification reads as. */
export const UNCLASSIFIED_LABEL = FIELD_BEHAVIOUR_UNCLASSIFIED;

export interface CourseCatalogueEntry {
  /** Stable fragment anchor and report link target (`#<slug>`). */
  slug: string;
  /** The approved catalogue name; the Assessment report uses the same string. */
  name: string;
  /** The Learning category the course belongs to (its Assessment type group). */
  category: string;
  lengthMinutes: number;
  /** The AI-fluency behaviour the course builds (shown in the Course Library). */
  behaviour: string;
}

/**
 * The canonical data. One object owns every classification value and mapping so
 * a future admin editor can sit directly on it and a new value is one data edit.
 */
export const CLASSIFICATION_TAXONOMY = {
  /** The six platform feedback behaviours, in the fixed taxonomy order. */
  feedbackBehaviours: [
    "Prompt structure",
    "AI output validation",
    "Evidence discipline",
    "Audience and purpose",
    "Token efficiency",
    "Handling ambiguity",
  ],
  /** The three Learning categories; each is also an Assessment type. */
  assessmentTypes: ["Foundational AI Skills", "Using AI Skills", "Building AI Skills"],
  /**
   * The approved ten-course catalogue grouped 3 / 5 / 2 under the three
   * categories. Order is the grouped category order, shared by the Course
   * Library, the employee home journey and the report's Next steps.
   */
  courses: [
    {
      slug: "prompting-foundations",
      name: "Prompting Foundations: Role, Task and Context",
      category: "Foundational AI Skills",
      lengthMinutes: 25,
      behaviour: "Prompt structure",
    },
    {
      slug: "structuring-ai-output",
      name: "Structuring AI Output: Formats and Sections",
      category: "Foundational AI Skills",
      lengthMinutes: 20,
      behaviour: "Prompt structure",
    },
    {
      slug: "defining-your-audience",
      name: "Defining Your Audience in AI Prompts",
      category: "Foundational AI Skills",
      lengthMinutes: 20,
      behaviour: "Audience and purpose",
    },
    {
      slug: "validating-ai-output",
      name: "Validating AI-Generated Output",
      category: "Using AI Skills",
      lengthMinutes: 30,
      behaviour: "AI output validation",
    },
    {
      slug: "grounding-in-source-material",
      name: "Grounding AI Output in Source Material",
      category: "Using AI Skills",
      lengthMinutes: 30,
      behaviour: "Evidence discipline",
    },
    {
      slug: "prompting-for-evidence",
      name: "Prompting for Evidence: Figures, Quotes and Citations",
      category: "Using AI Skills",
      lengthMinutes: 25,
      behaviour: "Evidence discipline",
    },
    {
      slug: "token-efficiency",
      name: "Token Efficiency: Doing More with Fewer Tokens",
      category: "Using AI Skills",
      lengthMinutes: 20,
      behaviour: "Token efficiency",
    },
    {
      slug: "iterating-with-ai",
      name: "Iterating with AI: Challenge and Regenerate",
      category: "Using AI Skills",
      lengthMinutes: 25,
      behaviour: "Validation / ambiguity",
    },
    {
      slug: "working-with-ai-agents",
      name: "Working with AI Agents: Materials, Tools and Boundaries",
      category: "Building AI Skills",
      lengthMinutes: 35,
      behaviour: "Ambiguity / materials",
    },
    {
      slug: "choosing-the-right-prompt",
      name: "Choosing the Right Prompt: Evidence over Folklore",
      category: "Building AI Skills",
      lengthMinutes: 30,
      behaviour: "MCQ concept knowledge",
    },
  ] satisfies readonly CourseCatalogueEntry[],
  /**
   * The mapping from each feedback behaviour to the Course Library entries that
   * close it, in recommendation order. This is the one mapping Next steps and
   * the Related course line read; remapping a behaviour to a course is a data
   * edit here and nothing else.
   */
  behaviourCourseSlugs: {
    "Prompt structure": ["prompting-foundations", "structuring-ai-output"],
    "AI output validation": ["validating-ai-output", "iterating-with-ai"],
    "Evidence discipline": ["grounding-in-source-material", "prompting-for-evidence"],
    "Audience and purpose": ["defining-your-audience"],
    "Token efficiency": ["token-efficiency"],
    "Handling ambiguity": ["working-with-ai-agents", "iterating-with-ai"],
  } as Readonly<Record<string, readonly string[]>>,
  /**
   * The explicit default field-key inventory: every bank field key maps to one
   * behaviour or to `null` (Unclassified). An authored Behaviour tag wins over
   * this mapping; an unknown key resolves to Unclassified.
   */
  fieldBehaviourByKey: {
    // The five default Conversation Prompting rubrics.
    conv_prompt_clarity: "Prompt structure",
    conv_context_sufficiency: "Prompt structure",
    conv_instruction_structure: "Prompt structure",
    conv_output_validation: "AI output validation",
    conv_audience_defined: "Audience and purpose",

    // Supplied seed-pack Conversation Deliverable fields.
    monthly_revenue_analysis: "Evidence discipline",
    historical_trend_identification: "Evidence discipline",
    revenue_composition_analysis: "Evidence discipline",
    business_recommendation: "Audience and purpose",
    output_format: "Prompt structure",
    evidence_based_interpretation: "AI output validation",
    del_statuses_correct: "Evidence discipline",
    del_guardrails: "Handling ambiguity",
    del_needs_your_check: "Evidence discipline",
    del_report_quality: "Audience and purpose",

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
  } as Readonly<Record<string, string | null>>,
  /** The catalogue behaviour tag that marks the answer-key concept course. */
  answerKeyCourseBehaviour: "MCQ concept knowledge",
  /** The taxonomy behaviour the Token Efficiency dimension maps to. */
  tokenEfficiencyBehaviour: "Token efficiency",
} as const;

export type FeedbackBehaviour = (typeof CLASSIFICATION_TAXONOMY.feedbackBehaviours)[number];
export type AssessmentType = (typeof CLASSIFICATION_TAXONOMY.assessmentTypes)[number];
export type CourseCategory = AssessmentType;

/**
 * The shape a taxonomy consumer accepts: the canonical data or an augmented or
 * remapped copy (used by tests and a future admin editor) without changing the
 * report or scoring code.
 */
export interface ClassificationTaxonomy {
  readonly feedbackBehaviours: readonly string[];
  readonly assessmentTypes: readonly string[];
  readonly courses: readonly CourseCatalogueEntry[];
  readonly behaviourCourseSlugs: Readonly<Record<string, readonly string[]>>;
  readonly fieldBehaviourByKey: Readonly<Record<string, string | null>>;
  readonly answerKeyCourseBehaviour: string;
  readonly tokenEfficiencyBehaviour: string;
}

export const TAXONOMY: ClassificationTaxonomy = CLASSIFICATION_TAXONOMY;

/** The platform feedback behaviours, in taxonomy order. */
export const FEEDBACK_BEHAVIOURS: readonly string[] = CLASSIFICATION_TAXONOMY.feedbackBehaviours;

/** The three Learning categories / Assessment types, in journey order. */
export const COURSE_CATEGORIES: readonly CourseCategory[] = CLASSIFICATION_TAXONOMY.assessmentTypes;
export const ASSESSMENT_TYPES: readonly AssessmentType[] = CLASSIFICATION_TAXONOMY.assessmentTypes;

/** The canonical Course Library route. */
export const COURSE_LIBRARY_PATH = "/employee/course-library";

/** The approved ten courses, in catalogue order. */
export const COURSE_CATALOGUE: readonly CourseCatalogueEntry[] = CLASSIFICATION_TAXONOMY.courses;

/** The default field-key mapping (exported for inventory and tests). */
export const FIELD_BEHAVIOUR_BY_KEY: Readonly<Record<string, FeedbackBehaviour | null>> =
  CLASSIFICATION_TAXONOMY.fieldBehaviourByKey as Readonly<Record<string, FeedbackBehaviour | null>>;

/** The authored values a Rubric Field's Behaviour tag may carry. */
export type AuthoredFieldBehaviour = FeedbackBehaviour | typeof FIELD_BEHAVIOUR_UNCLASSIFIED;
export const AUTHORED_FIELD_BEHAVIOURS: readonly AuthoredFieldBehaviour[] = [
  ...(CLASSIFICATION_TAXONOMY.feedbackBehaviours as readonly FeedbackBehaviour[]),
  FIELD_BEHAVIOUR_UNCLASSIFIED,
];

export function isFeedbackBehaviour(
  value: unknown,
  taxonomy: Pick<ClassificationTaxonomy, "feedbackBehaviours"> = TAXONOMY,
): value is FeedbackBehaviour {
  return (
    typeof value === "string" &&
    (taxonomy.feedbackBehaviours as readonly string[]).includes(value)
  );
}

export function isAuthoredFieldBehaviour(
  value: unknown,
  taxonomy: Pick<ClassificationTaxonomy, "feedbackBehaviours"> = TAXONOMY,
): value is AuthoredFieldBehaviour {
  return isFeedbackBehaviour(value, taxonomy) || value === FIELD_BEHAVIOUR_UNCLASSIFIED;
}

export function isAssessmentType(
  value: unknown,
  taxonomy: Pick<ClassificationTaxonomy, "assessmentTypes"> = TAXONOMY,
): value is AssessmentType {
  return (
    typeof value === "string" &&
    (taxonomy.assessmentTypes as readonly string[]).includes(value)
  );
}

/** The default Assessment type: the first Learning category (historical rows). */
export function defaultAssessmentType(
  taxonomy: Pick<ClassificationTaxonomy, "assessmentTypes"> = TAXONOMY,
): AssessmentType {
  return (taxonomy.assessmentTypes[0] ?? "Foundational AI Skills") as AssessmentType;
}

/** Narrows an unknown Assessment type, falling back to the default. */
export function normaliseAssessmentType(
  value: unknown,
  taxonomy: Pick<ClassificationTaxonomy, "assessmentTypes"> = TAXONOMY,
): AssessmentType {
  return isAssessmentType(value, taxonomy) ? value : defaultAssessmentType(taxonomy);
}

/**
 * Resolves one stored field result to its behaviour: an authored tag wins
 * (`Unclassified` suppresses a mapping), then the explicit mapping, then
 * Unclassified. Never guesses from a label or substring.
 */
export function resolveFieldBehaviour(
  field: { key: string; behaviour?: AuthoredFieldBehaviour | string | null },
  taxonomy: Pick<ClassificationTaxonomy, "fieldBehaviourByKey" | "feedbackBehaviours"> = TAXONOMY,
): FeedbackBehaviour | null {
  if (field.behaviour !== undefined && field.behaviour !== null && field.behaviour !== "") {
    if (field.behaviour === FIELD_BEHAVIOUR_UNCLASSIFIED) return null;
    // An authored value the taxonomy does not know fails safe to Unclassified; it
    // never falls back to the key mapping and is never guessed at.
    return isFeedbackBehaviour(field.behaviour, taxonomy) ? field.behaviour : null;
  }
  if (Object.prototype.hasOwnProperty.call(taxonomy.fieldBehaviourByKey, field.key)) {
    const mapped = taxonomy.fieldBehaviourByKey[field.key];
    return isFeedbackBehaviour(mapped, taxonomy) ? mapped : null;
  }
  return null;
}

/** The Course Library entries mapped to one behaviour, in mapping order. */
export function coursesForBehaviour(
  behaviour: string | null | undefined,
  taxonomy: Pick<ClassificationTaxonomy, "behaviourCourseSlugs" | "courses"> = TAXONOMY,
): readonly CourseCatalogueEntry[] {
  if (typeof behaviour !== "string" || behaviour === "" || behaviour === FIELD_BEHAVIOUR_UNCLASSIFIED) {
    return [];
  }
  const slugs = taxonomy.behaviourCourseSlugs[behaviour] ?? [];
  return slugs
    .map((slug) => taxonomy.courses.find((entry) => entry.slug === slug))
    .filter((entry): entry is CourseCatalogueEntry => entry !== undefined);
}

/** The Related course line's course names for one Behaviour. */
export function relatedCourseNamesForBehaviour(
  behaviour: string | null | undefined,
  taxonomy: Pick<ClassificationTaxonomy, "behaviourCourseSlugs" | "courses"> = TAXONOMY,
): string[] {
  return coursesForBehaviour(behaviour, taxonomy).map((entry) => entry.name);
}

/** The Related course line's course names for one field, from its Behaviour. */
export function relatedCourseNamesForField(
  field: { key: string; behaviour?: AuthoredFieldBehaviour | string | null },
  taxonomy: ClassificationTaxonomy = TAXONOMY,
): string[] {
  return relatedCourseNamesForBehaviour(resolveFieldBehaviour(field, taxonomy), taxonomy);
}

/** The catalogue entries for one Learning category, in catalogue order. */
export function coursesInCategory(
  category: string,
  taxonomy: Pick<ClassificationTaxonomy, "courses"> = TAXONOMY,
): readonly CourseCatalogueEntry[] {
  return taxonomy.courses.filter((entry) => entry.category === category);
}

/** The catalogue total for one Learning category (3 / 5 / 2). */
export function courseCategoryCount(
  category: string,
  taxonomy: Pick<ClassificationTaxonomy, "courses"> = TAXONOMY,
): number {
  return coursesInCategory(category, taxonomy).length;
}

/** The report-ready Course Library link for one course anchor. */
export function courseLibraryHref(slug: string): string {
  return `${COURSE_LIBRARY_PATH}#${slug}`;
}

/** The answer-key concept course mapped to the taxonomy behaviour. */
export function answerKeyCourse(
  taxonomy: Pick<ClassificationTaxonomy, "courses" | "answerKeyCourseBehaviour"> = TAXONOMY,
): CourseCatalogueEntry | undefined {
  return taxonomy.courses.find((entry) => entry.behaviour === taxonomy.answerKeyCourseBehaviour);
}
