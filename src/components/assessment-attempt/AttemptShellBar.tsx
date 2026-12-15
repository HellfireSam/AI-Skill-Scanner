"use client";

import {
  attemptPositionLabel,
  questionPositionLabel,
  type AttemptRunnerContext,
} from "./attempt-context";
import { AttemptExitButton } from "./AttemptExitDialog";
import styles from "./AttemptJourney.module.css";

/**
 * The Assessment band inside the session shell (T-20261214-006).
 *
 * The session header owns the Question title and the one **Time remaining**
 * clock; the band below names the Assessment, the Question position, the
 * Attempt position and the **Exit assessment** confirmation action. There is no
 * Previous-question navigation (a finished Question never reopens) and the
 * clock is not repeated here. The deadline auto-submits and opens the report
 * through the shared clock hook, never through a blocking modal.
 */
export function AttemptShellBar({ context }: { context: AttemptRunnerContext }) {
  return (
    <div className={styles.band} data-attempt-shell>
      <span className="micro faint">Assessment</span>
      <span className={styles.bandName}>{context.assessmentName}</span>
      <span>{questionPositionLabel(context.questionNumber, context.questionTotal)}</span>
      <span>{attemptPositionLabel(context.attemptNumber, context.attemptPolicy)}</span>
      <span className={styles.bandAction}>
        <AttemptExitButton context={context} />
      </span>
    </div>
  );
}
