/**
 * The Employee home's standing-ladder band definitions.
 *
 * The home now derives every analytic figure from stored Assessment facts
 * (`src/lib/employee-dashboard.ts`); the former approved static course counters
 * were removed from Learning progress by T-20261217-001. The ladder bands stay
 * an alias of the shared four-band Learner label source so the home never
 * carries its own band copy.
 *
 * Kept free of JSX and of any database/identity import so the home's bands stay
 * easy to compare with the shared learner-label source.
 */

import { LEARNER_LABEL_BANDS } from "../../lib/learner-labels";

/** The four learner label bands in standing order (Foundational → Emerging → Practicing → Fluent). */
export const STANDING_BANDS = LEARNER_LABEL_BANDS;
