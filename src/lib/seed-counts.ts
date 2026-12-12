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
  profile: SeedProfileName;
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
    profile: "pilot",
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
    profile: "full",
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
 * Per-Question demo shapes the analytics suite pins. Kept beside the profile
 * totals so the suite reads one module rather than restating numbers.
 */
export const SEED_DEMO_BREAKDOWN = {
  /** IT Multiple Choice Question demo Attempts. */
  multipleChoiceScored: 20,
  /** Folded Business Functions' Single prompt Attempts (131 of the 161 scored). */
  businessScored: 131,
  /** IT's Multiple Choice plus file-work Conversation Attempts (30 of the 161). */
  itScored: 30,
  /** The retained pilot Conversation's scored demo Attempts (#169). */
  pilotConversationScored: 5,
  /** The demo `sales-northwind-client-brief` Conversation's instrumented Attempts. */
  demoConversationScored: 4,
  /** Its pre-instrument Attempts, kept unscored. */
  demoConversationAwaiting: 8,
} as const;

/** The profile the default seed command produces. */
export const DEFAULT_SEED_PROFILE: SeedProfileName = "pilot";
