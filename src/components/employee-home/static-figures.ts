/**
 * Approved static figures for the Employee home dashboard — ticket
 * T-20261211-001 (confirmed), kept by the settled T-20261214-006 home model
 * (revised T-006 proposal, 14 Dec 2026).
 *
 * Ticket #397 replaced the AI-fluency score/learner label/movement, the
 * Department/Function/Organization percentiles, the peer averages, the
 * Assessment counts/journey and the coaching copy with real derived data
 * (`src/lib/employee-dashboard.ts`). The **course** counters keep the approved
 * static figures here, unlabelled, until a course completion model exists. The
 * static course journey was removed with its Learning progress section.
 *
 * Keep this module free of JSX and of any database/identity import so the
 * approved figures stay easy to find, compare with the proposal and replace.
 */

import { LEARNER_LABEL_BANDS } from "../../lib/learner-labels";
import { COURSE_CATALOGUE } from "../../lib/classification-taxonomy";

/** The four learner label bands in standing order (Foundational → Emerging → Practicing → Fluent). */
export const STANDING_BANDS = LEARNER_LABEL_BANDS;

// ---------------------------------------------------------- Learning progress

export const LEARNING = {
  /** Approved static course counter: 2 courses still outstanding. */
  coursesOutstanding: 2,
  /** Approved static course counter: 2 of the ten-course library. */
  coursesCompleted: 2,
  courseTotal: COURSE_CATALOGUE.length,
} as const;
