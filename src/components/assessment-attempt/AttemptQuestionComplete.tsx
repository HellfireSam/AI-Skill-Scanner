"use client";

import Link from "next/link";
import type { AttemptRunnerContext } from "./attempt-context";
import { AttemptSubmitAction } from "./AttemptSubmitAction";

/**
 * What the Question-finished handoff offers (#343). Every Attempt is the quiz journey
 * and never reaches this state: answers are saved through the arrows and the one
 * Submit assessment.
 *
 * A non-last Question moves on to the next Question's take route; the last
 * Question offers the explicit **Submit assessment**. There is deliberately no
 * per-Question report link in the journey — the employee report is the
 * per-Attempt Assessment report.
 */
export function AttemptQuestionComplete({ attempt }: { attempt: AttemptRunnerContext }) {
  if (attempt.nextQuestionHref !== null) {
    return (
      <Link href={attempt.nextQuestionHref} className="btn btn-primary">
        Next question
      </Link>
    );
  }
  return (
    <AttemptSubmitAction
      assessmentId={attempt.assessmentId}
      attemptNumber={attempt.attemptNumber}
      reportHref={attempt.reportHref}
    />
  );
}
