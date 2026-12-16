"use client";

import Link from "next/link";
import type { AttemptRunnerContext } from "./attempt-context";
import { AttemptSubmitAction } from "./AttemptSubmitAction";

/**
 * What the Attempt journey offers once a Question's Session is finished (#343).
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
