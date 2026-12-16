/**
 * Approved static figures for the Employee home dashboard — ticket
 * T-20261211-001 (confirmed), kept by the settled T-20261214-006 home model
 * (revised T-006 proposal, 14 Dec 2026).
 *
 * Ticket #397 replaced the AI-fluency score/learner label/movement, the
 * Department/Function/Organization percentiles, the peer averages, the
 * Assessment counts/journey and the coaching copy with real derived data
 * (`src/lib/employee-dashboard.ts`). The **course** counters and the course
 * journey keep the approved static figures here, unlabelled, until a course
 * completion model exists.
 *
 * Keep this module free of JSX and of any database/identity import so the
 * approved figures stay easy to find, compare with the proposal and replace.
 */

import { LEARNER_LABEL_BANDS } from "../../lib/learner-labels";
import {
  COURSE_CATEGORIES,
  COURSE_CATALOGUE,
  courseCategoryCount,
  type CourseCategory,
} from "../../lib/classification-taxonomy";

/** The four learner label bands in standing order (Foundational → Emerging → Practicing → Fluent). */
export const STANDING_BANDS = LEARNER_LABEL_BANDS;

// ---------------------------------------------------------- Learning progress

/**
 * The approved static course completion counts for the three learning
 * categories. The category names and totals derive from the ten-course
 * catalogue so the course journey can never drift from the Course Library.
 */
const JOURNEY_COMPLETED: Record<CourseCategory, number> = {
  "Foundational AI Skills": 1,
  "Using AI Skills": 1,
  "Building AI Skills": 0,
};

export const LEARNING = {
  /** Approved static course counter: 2 courses still outstanding. */
  coursesOutstanding: 2,
  /** Approved static course counter: 2 of the ten-course library. */
  coursesCompleted: 2,
  /**
   * The static course journey: the three catalogue categories in journey order,
   * with the approved done count out of each category's catalogue total (1/3,
   * 1/5, 0/2).
   */
  journey: COURSE_CATEGORIES.map((category) => {
    const done = JOURNEY_COMPLETED[category];
    const total = courseCategoryCount(category);
    return {
      title: category,
      done,
      total,
      percent: total === 0 ? 0 : Math.round((done / total) * 1000) / 10,
    };
  }),
  courseTotal: COURSE_CATALOGUE.length,
} as const;
