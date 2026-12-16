"use client";

import {
  attemptPositionLabel,
  questionPositionLabel,
  type AttemptRunnerContext,
} from "./attempt-context";
import { ArrowLeftIcon, ArrowRightIcon } from "@/components/icons";
import { AttemptExitButton } from "./AttemptExitDialog";
import styles from "./AttemptJourney.module.css";

/**
 * The Assessment band inside the session shell (T-20261214-006).
 *
 * The session header owns the Question title and the one **Time remaining**
 * clock; the band below names the Assessment, the Question position, the
 * Attempt position and the **Exit assessment** confirmation action.
 *
 * An MCQ-only Attempt is the quiz journey: the band carries **Previous** and
 * **Next** arrow buttons either side of the Question position. The arrows save
 * the current answer through `onNavigate` before moving, so no per-Question
 * Submit is needed; the other Attempts carry no Previous-question navigation.
 * The deadline auto-submits and opens the report through the shared clock hook,
 * never through a blocking modal.
 */
export function AttemptShellBar({
  context,
  onNavigate,
  nextEnabled = true,
}: {
  context: AttemptRunnerContext;
  onNavigate?: (href: string) => void;
  /** False while the current Question still needs an answer before moving on. */
  nextEnabled?: boolean;
}) {
  const previousHref = context.previousQuestionHref;
  const nextHref = context.nextQuestionHref;
  return (
    <div className={styles.band} data-attempt-shell>
      <span className="micro faint">Assessment</span>
      <span className={styles.bandName}>{context.assessmentName}</span>
      {context.quiz ? (
        <span className={styles.bandNav}>
          <button
            type="button"
            className={styles.bandArrow}
            aria-label="Previous question"
            title="Previous question"
            disabled={previousHref === null || onNavigate === undefined}
            onClick={() => {
              if (previousHref !== null && onNavigate !== undefined) onNavigate(previousHref);
            }}
          >
            <ArrowLeftIcon aria-hidden="true" />
          </button>
          <span>{questionPositionLabel(context.questionNumber, context.questionTotal)}</span>
          <button
            type="button"
            className={styles.bandArrow}
            aria-label="Next question"
            title="Next question"
            disabled={nextHref === null || onNavigate === undefined || !nextEnabled}
            onClick={() => {
              if (nextHref !== null && onNavigate !== undefined) onNavigate(nextHref);
            }}
          >
            <ArrowRightIcon aria-hidden="true" />
          </button>
        </span>
      ) : (
        <span>{questionPositionLabel(context.questionNumber, context.questionTotal)}</span>
      )}
      <span>{attemptPositionLabel(context.attemptNumber, context.attemptPolicy)}</span>
      <span className={styles.bandAction}>
        <AttemptExitButton context={context} />
      </span>
    </div>
  );
}
