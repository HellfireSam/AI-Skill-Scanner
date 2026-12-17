/**
 * Canonical demo-seed counts.
 *
 * One source of truth for "what does the demo seed produce", shared by the suites
 * that assert the live seed against it and by the generated `STATUS.md` and
 * docs-truth check. A count is changed here once; the suites prove the seed still
 * matches it, and the docs either quote it from here or fail the docs check.
 *
 * The per-Question Session record counts are the settled full-bank and
 * pilot-bank shapes recorded in `docs/testing.md` § Seed profiles and demo data;
 * `assessmentAttempts` is the Assessment-level Attempt count the delivered
 * Assessments carry (#347). See the comments for the per-Question split the
 * analytics suite exercises.
 */

export type SeedProfileName = "pilot" | "full";

export interface SeedProfileCounts {
  functions: number;
  /** Departments under those Functions (Business: 3, IT: 2). */
  departments: number;
  employees: number;
  questions: number;
  /** Questions that seed Ready (one full-bank Single prompt item starts Not Ready). */
  readyQuestions: number;
  validations: number;
  /**
   * Per-Question Session records (the engine's `attempts` rows; every Session
   * carries one). They are Session records, never Assessment-level Attempts.
   * Scored plus awaiting assessment.
   */
  attempts: number;
  /** Assessment-level Attempts (`assessment_attempts`) the delivered Assessments carry. */
  assessmentAttempts: number;
  scoredAttempts: number;
  /** Pre-instrument Conversation Sessions kept unscored (no backfill). */
  awaitingAttempts: number;
  /** Conversation Sessions that carry a scored instrument result. */
  conversationScoredAttempts: number;
  /** Seeded Assessments (pilot: six; full: six earlier plus three MCQ-bank; #394/#396/#405/#429). */
  assessments: number;
}

export const SEED_COUNTS: Readonly<Record<SeedProfileName, SeedProfileCounts>> = {
  // The default `npm run seed` profile: five Questions (one per Question Type plus
  // the Meeting notes Conversation, #396/#405). All 91 per-Question Sessions are
  // Assessment-level Attempts: Prompt foundations (5 Conversation), Vendor spend
  // audit (41 Single prompt), Incident response essentials (20 Multiple choice),
  // Ordering essentials (20 Ordering) and Meeting notes to action list (5
  // Conversation). No direct Sessions remain.
  pilot: {
    functions: 2,
    departments: 5,
    employees: 66,
    questions: 5,
    readyQuestions: 5,
    validations: 3,
    attempts: 91,
    assessmentAttempts: 91,
    scoredAttempts: 91,
    awaitingAttempts: 0,
    conversationScoredAttempts: 10,
    assessments: 6,
  },
  // The explicit `npm run seed:full` catalogue: 155 Questions — the 21 earlier
  // ones (#396 adds Meeting notes, #405 adds Ordering) plus the supplied
  // 134-question MCQ bank (#429) — all owned by exactly one Assessment. 288
  // per-Question Sessions are all Assessment-level Attempts: Prompt foundations
  // (46 Business x 3 Single prompt), Vendor spend audit (5 cohort x 9
  // Conversation), Incident response essentials (20 IT x 4: two Multiple choice +
  // two Conversation), Ordering essentials (20 IT x 1 Ordering) and Meeting notes
  // to action list (5 cohort x 1 Conversation). The Q3 draft holds the
  // not-ready/undelivered fixture Questions and carries no history. The MCQ bank
  // adds three published answer-key Assessments (70/32/32 Questions) delivered to
  // all 66 Employees with no seeded Attempt history. No direct Sessions remain.
  full: {
    functions: 2,
    departments: 5,
    employees: 66,
    questions: 155,
    readyQuestions: 154,
    validations: 16,
    attempts: 288,
    assessmentAttempts: 96,
    scoredAttempts: 288,
    awaitingAttempts: 0,
    conversationScoredAttempts: 90,
    assessments: 9,
  },
} as const;

/**
 * Canonical demo shapes the analytics and persistence suites pin. The
 * full-profile slices overlap on purpose (the suite pins each dashboard cut
 * separately) and are not meant to sum to `SEED_COUNTS.full`; each comment names
 * the profile it belongs to. The Assessment-attempt and legacy-direct fields
 * describe how the seeded history splits into Assessment Attempts (#347).
 */
export const SEED_DEMO_BREAKDOWN = {
  /** Pilot: Prompt foundations (one Conversation Question) finished Attempts, the conversation cohort. */
  pilotPromptFoundationsAttempts: 5,
  /** Pilot: Vendor spend audit (one Single prompt Question) finished Attempts, the rest of Business. */
  pilotVendorSpendAttempts: 41,
  /** Pilot and full: Meeting notes to action list (one Conversation Question) finished Attempts, the conversation cohort (#396). */
  pilotMeetingNotesAttempts: 5,
  fullMeetingNotesAttempts: 5,
  /** Both profiles: Incident response essentials finished Attempts, all IT. */
  incidentResponseAttempts: 20,
  /** Both profiles: Ordering essentials finished Attempts, all IT (#405). */
  orderingAttempts: 20,
  /** Both profiles: Ordering demo Attempts submitting the authored key order (100). */
  orderingCorrect: 10,
  /** Both profiles: Ordering demo Attempts submitting a wrong arrangement (0). */
  orderingIncorrect: 10,
  /** Full: Prompt foundations (three Single prompt Questions) finished Attempts, all Business. */
  fullPromptFoundationsAttempts: 46,
  /** Full: Vendor spend audit (nine Conversation Questions) finished Attempts, the conversation cohort. */
  fullVendorSpendAttempts: 5,
  /** Full: fixture-backed Questions kept in the Q3 draft; no direct Session records remain (#394). */
  fullLegacyDirectSessions: 0,
  /** Both profiles: the pilot Prompt foundations Conversation's scored demo Attempts. */
  pilotConversationScored: 5,
  /** Full profile: Multiple choice scored Sessions (Incident response essentials: 20 IT x 2). */
  multipleChoiceScored: 40,
  /** Both profiles: Ordering scored Sessions (Ordering essentials: 20 IT x 1). */
  orderingScored: 20,
  /** Full profile: Business scored Sessions (Prompt foundations 138 + Vendor spend 45 + Meeting notes 5). */
  businessScored: 188,
  /** Full profile: IT scored Sessions (Incident response essentials 20 x 4 + Ordering essentials 20 x 1). */
  itScored: 100,
  /** Full profile: the `sales-northwind-client-brief` Conversation's scored demo Attempts. */
  demoConversationScored: 5,
  /** Full profile: Conversation Sessions kept unscored (no pre-instrument history remains). */
  demoConversationAwaiting: 0,
} as const;
