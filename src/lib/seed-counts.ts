/**
 * Canonical demo-seed counts.
 *
 * One source of truth for "what does the demo seed produce", shared by the suites
 * that assert the live seed against it and by the generated `STATUS.md` and
 * docs-truth check. A count is changed here once; the suites prove the seed still
 * matches it, and the docs either quote it from here or fail the docs check.
 *
 * The numbers are the settled full-bank and pilot-bank shapes recorded in
 * `docs/testing.md` § Seed profiles and demo data; see the comments for the
 * per-Question split the analytics suite exercises.
 */

export type SeedProfileName = "pilot" | "full";

export interface SeedProfileCounts {
  functions: number;
  employees: number;
  questions: number;
  /** Questions that seed Ready (one full-bank Single prompt item starts Not Ready). */
  readyQuestions: number;
  validations: number;
  /** Finished Attempts, scored plus awaiting assessment. */
  attempts: number;
  scoredAttempts: number;
  /** Pre-instrument Conversation Attempts kept unscored (no backfill). */
  awaitingAttempts: number;
  /** Conversation Attempts that carry a scored instrument result. */
  conversationScoredAttempts: number;
}

export const SEED_COUNTS: Readonly<Record<SeedProfileName, SeedProfileCounts>> = {
  // The default `npm run seed` profile: three Questions, one per Question Type.
  // 71 scored Attempts = 20 IT Multiple Choice + 46 Business Single prompt + the
  // pilot Conversation's 5 scored demo Attempts.
  pilot: {
    functions: 2,
    employees: 66,
    questions: 3,
    readyQuestions: 3,
    validations: 2,
    attempts: 71,
    scoredAttempts: 71,
    awaitingAttempts: 0,
    conversationScoredAttempts: 5,
  },
  // The explicit `npm run seed:full` catalogue.
  full: {
    functions: 2,
    employees: 66,
    questions: 19,
    readyQuestions: 18,
    validations: 16,
    attempts: 169,
    scoredAttempts: 161,
    awaitingAttempts: 8,
    conversationScoredAttempts: 29,
  },
} as const;

/**
 * Per-Question demo shapes the analytics suite pins, grouped by the profile they
 * describe. The `full` slices overlap on purpose (the analytics suite pins each
 * dashboard cut separately); they are not meant to sum to `SEED_COUNTS.full`.
 */
export const SEED_DEMO_BREAKDOWN = {
  /** Shapes shared by both profiles. */
  both: {
    /** The retained pilot Conversation's scored demo Attempts (#169). */
    pilotConversationScored: 5,
  },
  /** Full-profile slices the analytics suite pins. */
  full: {
    /** IT Multiple Choice Question demo Attempts (20 of the 161 scored). */
    multipleChoiceScored: 20,
    /** Folded Business Functions' Single prompt Attempts (131 of the 161 scored). */
    businessScored: 131,
    /** IT's Multiple Choice plus file-work Conversation Attempts (30 of the 161 scored). */
    itScored: 30,
    /** The demo `sales-northwind-client-brief` Conversation's instrumented Attempts. */
    demoConversationScored: 4,
    /** Its pre-instrument Attempts, kept unscored. */
    demoConversationAwaiting: 8,
  },
} as const;
