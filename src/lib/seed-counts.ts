/**
 * Canonical demo-seed counts.
 *
 * One source of truth for "what does the demo seed produce", shared by the suites
 * that assert the live seed against it and by the generated `STATUS.md` and
 * docs-truth check. A count is changed here once; the suites prove the seed still
 * matches it, and the docs either quote it from here or fail the docs check.
 *
 * The per-Question Session record counts are the settled supplied-pack and
 * full-bank shapes recorded in `docs/testing.md` § Seed profiles and demo data;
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
  /** Questions that seed Ready (every supplied and bank Question is Ready). */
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
  /** Seeded Assessments (pilot: four supplied; full: four supplied plus three MCQ-bank; #429). */
  assessments: number;
}

export const SEED_COUNTS: Readonly<Record<SeedProfileName, SeedProfileCounts>> = {
  // The default `npm run seed` profile: the supplied nine Questions grouped into
  // four Assessments. All 411 per-Question Sessions are Assessment-level
  // Attempts: AI Foundations Check (66 employees x 6 answer-key Questions),
  // Reusable Prompting Practice (5 Conversation), Finance April Revenue Review
  // (5 Conversation) and Meeting Notes to Action Items (5 Conversation). No
  // direct Sessions remain.
  pilot: {
    functions: 2,
    departments: 5,
    employees: 66,
    questions: 9,
    readyQuestions: 9,
    validations: 3,
    attempts: 411,
    assessmentAttempts: 81,
    scoredAttempts: 411,
    awaitingAttempts: 0,
    conversationScoredAttempts: 15,
    assessments: 4,
  },
  // The explicit `npm run seed:full` catalogue: the same nine supplied Questions
  // plus the supplied 134-question MCQ bank (#429), all owned by exactly one of
  // seven Assessments. The 411 per-Question Sessions are unchanged because the
  // three published bank Assessments (70/32/32 Questions) carry no seeded
  // Attempt history. No direct Sessions remain.
  full: {
    functions: 2,
    departments: 5,
    employees: 66,
    questions: 143,
    readyQuestions: 143,
    validations: 3,
    attempts: 411,
    assessmentAttempts: 81,
    scoredAttempts: 411,
    awaitingAttempts: 0,
    conversationScoredAttempts: 15,
    assessments: 7,
  },
} as const;

/**
 * Canonical demo shapes the analytics and persistence suites pin. The profile
 * slices overlap on purpose (the suite pins each dashboard cut separately) and
 * are not meant to sum to `SEED_COUNTS.full`; each comment names the profile it
 * belongs to.
 */
export const SEED_DEMO_BREAKDOWN = {
  /** Both profiles: the AI Foundations Check answer-key Questions. */
  aiFoundationsQuestions: 6,
  /** Both profiles: AI Foundations Check finished Attempts, all 66 employees. */
  aiFoundationsAttempts: 66,
  /** Both profiles: Multiple choice Sessions inside AI Foundations Check (5 x 66). */
  aiFoundationsMultipleChoiceScored: 330,
  /** Both profiles: Ordering Sessions inside AI Foundations Check (1 x 66). */
  aiFoundationsOrderingAttempts: 66,
  /** Both profiles: Ordering demo Attempts submitting the authored key order (100). */
  aiFoundationsOrderingCorrect: 33,
  /** Both profiles: Ordering demo Attempts submitting a wrong arrangement (0). */
  aiFoundationsOrderingIncorrect: 33,
  /** Both profiles: Reusable Prompting Practice finished Attempts, the conversation cohort. */
  reusablePromptingAttempts: 5,
  /** Both profiles: Finance April Revenue Review finished Attempts, the conversation cohort. */
  financeAprilAttempts: 5,
  /** Both profiles: Meeting Notes to Action Items finished Attempts, the conversation cohort. */
  meetingNotesAttempts: 5,
  /** Both profiles: Conversation Sessions with a scored instrument result (3 x 5). */
  conversationCohortScored: 15,
  /** Both profiles: Business scored Sessions (AI Foundations 46 x 6 + the 15 conversation cohort). */
  businessScored: 291,
  /** Both profiles: IT scored Sessions (AI Foundations 20 x 6). */
  itScored: 120,
  /** Full profile: the three published MCQ-bank Assessments. */
  fullBankAssessments: 3,
  /** Full profile: the supplied 134-question MCQ bank Questions. */
  fullBankQuestions: 134,
} as const;
