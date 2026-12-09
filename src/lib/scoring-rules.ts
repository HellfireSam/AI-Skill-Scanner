/**
 * The one canonical definition of the Rubric Field scoring rules (#202).
 *
 * Every consumer derives from this module: the API payload parser, the save-time
 * and Ready validators, the developer-material check, the Scoring tab's option
 * list and per-rule hint, and the Session report's labels, full-marks sentence
 * and measurement.
 * Adding a rule means adding it here once; a consumer that hand-maintains its own
 * kind list, label map or validity check is caught by `test:scoring`.
 *
 * The database's `rubric_fields_kind_check` is the **one intentional duplicate**
 * that cannot be derived from this module: it is a SQL check constraint and only
 * changes with a migration (`npm run db:generate` + `npm run db:migrate`). Keep it
 * in step with `FIELD_KINDS`; the `test:scoring` consistency check reads the
 * schema and fails when a canonical rule has no database value.
 *
 * This module deliberately imports nothing: it is the root the other modules
 * depend on, never the reverse.
 */

/**
 * The stored `kind` of a Rubric Field. The value is the wire/database token; the
 * label is the interface wording (`SCORING_RULES[kind].label`).
 */
export type FieldKind = "count_at_least" | "count_at_most" | "boolean" | "zero_at_target";

/**
 * How a rule turns the judged value into a score:
 * - `present`: a Yes/No behaviour; true is full marks, false is zero.
 * - `rises`: a count that earns more the higher it goes (full marks at/above the target).
 * - `falls`: a count of defects that costs more the higher it goes (zero at the target).
 */
export type ScoringRuleDirection = "present" | "rises" | "falls";

export interface ScoringRule {
  kind: FieldKind;
  /**
   * Reader-facing name in the authoring select, the collapsed row and the report.
   * The three current rules read as one set, each label naming what its Target
   * Value means: Full at target / Zero at target (#205).
   */
  label: string;
  /**
   * The authoring select's one-line hint (#205): what this rule's Target Value
   * means, i.e. which way the score moves at it. A rule that authors no target
   * says so instead. Interface copy, so it carries no terminal full stop.
   */
  hint: string;
  /** How the rule turns the value into a score. */
  direction: ScoringRuleDirection;
  /**
   * Whether the Target Value is authored for this rule. A Yes/No field is always
   * stored at target 1 and never asks for one; a counted rule always does.
   */
  authorsTarget: boolean;
  /**
   * Whether a Target Value of zero is meaningful for this rule. A counted rule
   * reserved for tolerances (zero defects) allows it; a rule whose target is the
   * point of full marks does not.
   */
  allowsZeroTarget: boolean;
  /** Whether new fields may still be authored with this rule. */
  authorable: boolean;
  /** True for a rule retained only to read and replay stored instruments. */
  retired: boolean;
  /**
   * The 0-100 score this rule gives a judged value against its target. The curve
   * lives here with the rule so adding a rule is one edit (plus the database
   * constraint), not a second switch in the scoring engine (#202).
   */
  score: (value: number | boolean, target: number) => number;
  /** The Session report's full-marks sentence for this rule and target. */
  fullMarksText: (target: number) => string;
  /** The Session report's measured-value sentence for this rule and target. */
  measurementText: (target: number, value: number | boolean | null) => string;
}

/** A judged count as a number; anything else counts as zero. */
function countValue(value: number | boolean): number {
  return typeof value === "number" ? value : Number(value) || 0;
}

/** Clamp a 0-1 ratio into its range. */
function clampRatio(ratio: number): number {
  return Math.min(1, Math.max(0, ratio));
}

/**
 * The canonical rules, in the order the authoring select offers them. The `kind`
 * keys are the stored tokens; nothing else may enumerate them.
 */
export const SCORING_RULES: Record<FieldKind, ScoringRule> = {
  boolean: {
    kind: "boolean",
    label: "Yes / No",
    hint: "A Yes / No field needs no Target Value",
    direction: "present",
    authorsTarget: false,
    allowsZeroTarget: false,
    authorable: true,
    retired: false,
    score: (value) => (value === true || value === 1 ? 100 : 0),
    fullMarksText: () => "Full marks: the behaviour is present.",
    measurementText: (_target, value) => (value === true ? "Present" : "Absent"),
  },
  count_at_least: {
    kind: "count_at_least",
    label: "Full at target",
    hint: "The score rises to full at the Target Value",
    direction: "rises",
    authorsTarget: true,
    allowsZeroTarget: true,
    authorable: true,
    retired: false,
    score: (value, target) => {
      const effective = target > 0 ? target : 1;
      return clampRatio(countValue(value) / effective) * 100;
    },
    // A zero target is scored against an effective target of 1, so "any count"
    // would be a lie: zero scores 0 and one scores full marks.
    fullMarksText: (target) => (target > 0 ? `Full marks: ${target} or more.` : "Full marks: at least one."),
    measurementText: (target, value) => {
      const counted = typeof value === "number" ? value : 0;
      return target > 0 ? `${counted} of ${target} required` : `${counted} counted`;
    },
  },
  count_at_most: {
    kind: "count_at_most",
    // The historical wording is kept for replay only: the rule was retired from
    // authoring by the catalogue migration (#206) and the authoring surface
    // (#207). A stored field keeps its token, label, curve and target forever so
    // saved configuration versions and historical Session snapshots still read
    // and score exactly as they did (ADR-0054); it must not be removed.
    label: "Count at most",
    hint: "Full marks up to the Target Value; the score falls above it",
    direction: "falls",
    authorsTarget: true,
    allowsZeroTarget: true,
    authorable: false,
    retired: true,
    score: (value, target) => {
      const limit = Math.max(target, 0);
      const counted = countValue(value);
      if (counted <= limit) return 100;
      // Each occurrence above target costs 25 points, floored at 0 (the retired
      // curve, kept exactly for replay).
      return Math.max(0, 100 - 25 * (counted - limit));
    },
    fullMarksText: (target) => (target > 0 ? `Full marks: ${target} or fewer.` : "Full marks: none found."),
    measurementText: (target, value) => {
      const counted = typeof value === "number" ? value : 0;
      return target > 0 ? `${counted} found, limit ${target}` : `${counted} found (limit 0)`;
    },
  },
  zero_at_target: {
    kind: "zero_at_target",
    label: "Zero at target",
    hint: "The score falls to zero at the Target Value",
    direction: "falls",
    authorsTarget: true,
    // Zero tolerance is what Yes / No (or Count at most at target 0) is for: this
    // rule's target is the count at which the score reaches zero, so it starts at 1.
    allowsZeroTarget: false,
    authorable: true,
    retired: false,
    score: (value, target) => {
      // Full marks at zero occurrences, linear fall to zero at the target, floored
      // at 0 above it: target 4 scores 100/75/50/25/0 for 0/1/2/3/4-or-more.
      const zeroAt = target > 0 ? target : 1;
      return clampRatio(1 - countValue(value) / zeroAt) * 100;
    },
    fullMarksText: () => "Full marks: none found.",
    measurementText: (target, value) => {
      const counted = typeof value === "number" ? value : 0;
      return `${counted} found; zero at ${target}`;
    },
  },
};

/** Every stored kind, in the canonical order. */
export const FIELD_KINDS: readonly FieldKind[] = Object.freeze(
  Object.keys(SCORING_RULES) as FieldKind[],
);

/**
 * The rules the Scoring tab offers when authoring a **new** field. A retired rule
 * (`authorable: false`) stays readable for stored fields and historical snapshots
 * but is never offered again (#207).
 */
export const AUTHORABLE_FIELD_KINDS: readonly FieldKind[] = Object.freeze(
  FIELD_KINDS.filter((kind) => SCORING_RULES[kind].authorable),
);

/** The kind a new field starts from when no dimension is known. */
export const DEFAULT_FIELD_KIND: FieldKind = "count_at_least";

/** The kind a new field starts from, by dimension: a process field is Yes/No. */
export const DEFAULT_FIELD_KIND_BY_DIMENSION: { output: FieldKind; prompt: FieldKind } = {
  output: "count_at_least",
  prompt: "boolean",
};

/**
 * The Target Value a new field of this rule starts from: the floor the rule
 * allows. A defect-count field therefore starts at 1 — an authored target (the
 * catalogue uses 4) is the admin's call, never a silent full-marks default.
 */
export function defaultFieldTarget(kind: FieldKind): number {
  if (!SCORING_RULES[kind].authorsTarget) return 1;
  return SCORING_RULES[kind].allowsZeroTarget ? 0 : 1;
}

/**
 * The judged value that earns full marks under this rule (ADR-0054). One source
 * for the report copy and for the offline judge seams, which otherwise each
 * hand-code "boolean true / target / zero depending on the rule".
 */
export function fullMarksFieldValue(kind: FieldKind, target: number): number | boolean {
  const rule = SCORING_RULES[kind];
  if (rule.direction === "present") return true;
  if (rule.direction === "rises") return Math.max(1, Math.round(target));
  // Both falling rules are perfect at zero occurrences.
  return 0;
}

/** A judged value that is short of full marks under this rule (never a false zero). */
export function shortOfFullMarksFieldValue(kind: FieldKind, target: number): number | boolean {
  const rule = SCORING_RULES[kind];
  if (rule.direction === "present") return false;
  if (rule.direction === "rises") return 0;
  // Count at most has a tolerance band, so one above its limit is short; Zero at
  // target is perfect only at zero, so any occurrence is short.
  if (kind === "count_at_most") return Math.max(0, Math.floor(target)) + 1;
  return Math.max(1, Math.round(target));
}

/** The user-facing name of a stored kind. */
export function scoringRuleLabel(kind: FieldKind): string {
  return SCORING_RULES[kind].label;
}

/**
 * The authoring select's one-line hint for a stored kind: what that rule's Target
 * Value means (#205). Derived here so the wording cannot drift from the rule it
 * describes; `SCORING_COPY.editor.ruleHint` only carries it to the surface.
 */
export function scoringRuleHint(kind: FieldKind): string {
  return SCORING_RULES[kind].hint;
}

/** Labels keyed by kind, for table and select rendering. */
export const SCORING_TYPE_LABELS: Record<FieldKind, string> = Object.fromEntries(
  FIELD_KINDS.map((kind) => [kind, SCORING_RULES[kind].label]),
) as Record<FieldKind, string>;

/** The Scoring rule select: the authorable rules, in canonical order. */
export const SCORING_TYPES: readonly { value: FieldKind; label: string }[] = Object.freeze(
  AUTHORABLE_FIELD_KINDS.map((kind) => ({ value: kind, label: scoringRuleLabel(kind) })),
);

/**
 * True when a value is a stored kind this build understands. This is the validity
 * check every parser uses; a new rule becomes valid everywhere by being declared
 * in `SCORING_RULES`.
 */
export function isFieldKind(value: unknown): value is FieldKind {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(SCORING_RULES, value);
}

/**
 * True when a stored kind may still be authored on a new save. Deliberately a
 * plain boolean: the authorable set is a runtime subset of `FieldKind`, and a
 * type predicate would wrongly narrow a known-retired `FieldKind` to `never`.
 */
export function isAuthorableFieldKind(value: unknown): boolean {
  return isFieldKind(value) && SCORING_RULES[value].authorable;
}

/**
 * The validity of one field's Target Value under its rule, or null when valid.
 * A Yes/No field has no authored target; a counted rule needs a non-negative
 * integer, and a rule that does not allow zero tolerance rejects zero.
 */
export function fieldTargetError(kind: FieldKind, target: number): string | null {
  if (SCORING_RULES[kind].authorsTarget === false) return null;
  if (!Number.isFinite(target)) return "The Target Value must be a number.";
  if (target < 0) return "The Target Value cannot be negative.";
  if (target === 0 && !SCORING_RULES[kind].allowsZeroTarget) {
    return `A ${scoringRuleLabel(kind)} field needs a Target Value of at least 1.`;
  }
  return null;
}

/**
 * A Yes/No field has no meaningful numeric target: it is always stored as 1 so
 * the judge and every consumer keep the same shape. Counted fields keep theirs.
 */
export function normaliseFieldTarget(kind: FieldKind, target: number): number {
  return SCORING_RULES[kind].authorsTarget ? target : 1;
}

// ---------------------------------------------------------------------------
// Report copy derived from the rule
// ---------------------------------------------------------------------------

/**
 * The full-marks sentence the Session report shows for one field, derived from the
 * rule's own copy (a rule that counts defects has full marks at zero).
 */
export function fieldFullMarksText(kind: FieldKind, target: number): string {
  return SCORING_RULES[kind].fullMarksText(target);
}

/** The measured-value sentence the Session report shows for one field. */
export function fieldMeasurementText(kind: FieldKind, target: number, value: number | boolean | null): string {
  return SCORING_RULES[kind].measurementText(target, value);
}
