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
  /** Demo Assessments the T-R1-242 seed authors (three published, one draft). */
  assessments: number;
}

export const SEED_COUNTS: Readonly<Record<SeedProfileName, SeedProfileCounts>> = {
  // The default `npm run seed` profile: three Questions, one per Question Type.
  // 71 scored Attempts = 20 IT Multiple Choice + 46 Business Single prompt + the
  // pilot Conversation's 5 scored demo Attempts.
  pilot: {
    functions: 2,
    departments: 5,
    employees: 66,
    questions: 3,
    readyQuestions: 3,
    validations: 2,
    attempts: 71,
    assessmentAttempts: 66,
    scoredAttempts: 71,
    awaitingAttempts: 0,
    conversationScoredAttempts: 5,
    assessments: 4,
  },
  // The explicit `npm run seed:full` catalogue.
  full: {
    functions: 2,
    departments: 5,
    employees: 66,
    questions: 19,
    readyQuestions: 18,
    validations: 16,
    attempts: 169,
    assessmentAttempts: 71,
    scoredAttempts: 161,
    awaitingAttempts: 8,
    conversationScoredAttempts: 29,
    assessments: 4,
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
  /** Pilot: Prompt foundations (two Questions) finished Attempts, the scored-Conversation cohort. */
  pilotPromptFoundationsAttempts: 5,
  /** Pilot: Vendor spend audit (one Question) finished Attempts, the rest of Business. */
  pilotVendorSpendAttempts: 41,
  /** Both profiles: Incident response essentials (one MC Question) finished Attempts, all IT. */
  incidentResponseAttempts: 20,
  /** Full: Prompt foundations (two Single prompt Questions) finished Attempts, all Business. */
  fullPromptFoundationsAttempts: 46,
  /** Full: Vendor spend audit (seven Questions) finished Attempts, the scored-Conversation cohort. */
  fullVendorSpendAttempts: 5,
  /** Full: fixture-backed Sessions kept as direct Session records, outside any Assessment Attempt. */
  fullLegacyDirectSessions: 22,
  /** Both profiles: the retained pilot Conversation's scored demo Attempts (#169). */
  pilotConversationScored: 5,
  /** Full profile: IT Multiple Choice Question demo Attempts (20 of the 161 scored). */
  multipleChoiceScored: 20,
  /** Full profile: folded Business Functions' Single prompt Attempts (131 of the 161 scored). */
  businessScored: 131,
  /** Full profile: IT's Multiple Choice plus file-work Conversation Attempts (30 of the 161 scored). */
  itScored: 30,
  /** Full profile: the demo `sales-northwind-client-brief` Conversation's instrumented Attempts. */
  demoConversationScored: 4,
  /** Full profile: its pre-instrument Attempts, kept unscored (not a scored slice). */
  demoConversationAwaiting: 8,
} as const;
