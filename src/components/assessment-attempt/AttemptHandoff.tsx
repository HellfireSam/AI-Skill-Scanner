"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ATTEMPT_AGGREGATION_LABELS, QUESTION_TYPE_LABELS } from "@/lib/types";
import { AttemptSubmitAction } from "./AttemptSubmitAction";
import { AttemptExitButton } from "./AttemptExitDialog";
import { useAttemptClock } from "./attempt-clock";
import {
  attemptPositionLabel,
  formatAttemptClock,
  type AttemptRunnerContext,
} from "./attempt-context";
import styles from "./AttemptJourney.module.css";

interface Fact {
  label: string;
  value: string;
}

function Facts({ facts }: { facts: Fact[] }) {
  return (
    <div className={styles.facts}>
      {facts.map((fact) => (
        <div className={styles.fact} key={fact.label}>
          <span>{fact.label}</span>
          <b>{fact.value}</b>
        </div>
      ))}
    </div>
  );
}

function SubmitConfirmation({
  attempt,
  onKeepWorking,
  titleId,
}: {
  attempt: AttemptRunnerContext;
  onKeepWorking?: () => void;
  titleId?: string;
}) {
  return (
    <>
      <span className="status status-ready">All Questions finished</span>
      <h2 id={titleId} className={styles.title}>
        Submit {attempt.assessmentName}?
      </h2>
      <p className={styles.copy}>
        You have finished every Question in this Assessment. Submitting sends your answers for scoring
        and finishes this attempt — your Assessment report appears when scoring is complete.
      </p>
      <Facts
        facts={[
          { label: "Questions", value: `${attempt.questionTotal} of ${attempt.questionTotal} finished` },
          {
            label: "Attempt",
            value: attemptPositionLabel(attempt.attemptNumber, attempt.attemptPolicy),
          },
          {
            label: "Attempt rule",
            value: ATTEMPT_AGGREGATION_LABELS[attempt.attemptPolicy.attemptAggregation],
          },
        ]}
      />
      <div className={styles.actions}>
        <AttemptSubmitAction
          assessmentId={attempt.assessmentId}
          attemptNumber={attempt.attemptNumber}
          reportHref={attempt.reportHref}
        />
        {onKeepWorking ? (
          <button type="button" className="btn btn-secondary" onClick={onKeepWorking}>
            Keep working
          </button>
        ) : null}
      </div>
    </>
  );
}

function HandoffDialog({
  titleId,
  children,
  onStay,
  wide = true,
}: {
  titleId: string;
  children: ReactNode;
  onStay: () => void;
  wide?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onStayRef = useRef(onStay);
  onStayRef.current = onStay;
  useEffect(() => {
    panelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onStayRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
  return (
    <div className={styles.overlay} role="presentation">
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`${styles.dialog} ${wide ? styles.handoffDialog : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * The Question-finished handoff (T-20261214-006; retired for Attempts by #372/#377).
 *
 * Every Attempt is the quiz journey: answers are saved as the employee moves with
 * the arrows and this overlay never opens in an Attempt. The component carries the
 * Question-finished outcome for the non-Attempt surfaces. A non-last Question
 * offers **Next question** and **Stay on this question**;
 * the last Question opens the explicit **Submit assessment** confirmation
 * (**Keep working** dismisses it). There is no Previous-question navigation and
 * no per-Question report link; every action uses the existing Attempt routes and
 * APIs.
 */
export function AttemptQuestionHandoff({
  attempt,
  onStay,
}: {
  attempt: AttemptRunnerContext;
  onStay: () => void;
}) {
  const titleId = useId();
  const next = attempt.nextQuestion;
  const nextHref = attempt.nextQuestionHref;
  if (next === null || nextHref === null) {
    return (
      <HandoffDialog titleId={titleId} onStay={onStay}>
        <SubmitConfirmation attempt={attempt} onKeepWorking={onStay} titleId={titleId} />
      </HandoffDialog>
    );
  }
  return (
    <HandoffDialog titleId={titleId} onStay={onStay}>
      <span className="status status-ready">Question {attempt.questionNumber} finished</span>
      <h2 id={titleId} className={styles.title}>
        Question {attempt.questionNumber} finished
      </h2>
      <p className={styles.copy}>
        You can move on to Question {attempt.questionNumber + 1} when you are ready.
      </p>
      <Facts
        facts={[
          {
            label: "Questions",
            value: `${attempt.questionNumber} of ${attempt.questionTotal} finished`,
          },
          {
            label: "Attempt",
            value: attemptPositionLabel(attempt.attemptNumber, attempt.attemptPolicy),
          },
          {
            label: "Next",
            value: `Question ${next.number} · ${QUESTION_TYPE_LABELS[next.type]}`,
          },
        ]}
      />
      <div className={styles.actions}>
        <Link href={nextHref} className="btn btn-primary">
          Next question
        </Link>
        <button type="button" className="btn btn-secondary" onClick={onStay}>
          Stay on this question
        </button>
      </div>
    </HandoffDialog>
  );
}

/**
 * The last-Question Submit confirmation as a full plate (a reload or direct
 * take link on a finished last Question). It keeps the same explicit Submit /
 * Keep working choices, the same facts, and the shared deadline clock.
 */
export function AttemptSubmitPlate({ context }: { context: AttemptRunnerContext }) {
  useAttemptClock(context);
  const [keepWorkingDismissed, setKeepWorkingDismissed] = useState(false);
  return (
    <main className={styles.stage}>
      <div className={styles.plate}>
        <SubmitConfirmation
          attempt={context}
          onKeepWorking={keepWorkingDismissed ? undefined : () => setKeepWorkingDismissed(true)}
        />
      </div>
    </main>
  );
}

/**
 * The newest "Not available yet" plate for a Question that dropped out of Ready
 * mid-Attempt. The Attempt stays resumable and the clock keeps running; only
 * **Back to home** and the confirmed **Exit assessment** are offered.
 */
export function AttemptUnavailablePlate({
  context,
  heading,
  body,
}: {
  context: AttemptRunnerContext;
  heading: string;
  body: string;
}) {
  const remaining = useAttemptClock(context);
  return (
    <main className={styles.stage}>
      <div className={styles.plate}>
        <span className="status status-pending">Not available yet</span>
        <h1 className={styles.handoffTitle}>{heading}</h1>
        <p className={styles.copy}>{body}</p>
        <Facts
          facts={[
            {
              label: "Question",
              value: `${context.questionNumber} of ${context.questionTotal} · ${
                QUESTION_TYPE_LABELS[context.questionType]
              }`,
            },
            {
              label: "Attempt",
              value: attemptPositionLabel(context.attemptNumber, context.attemptPolicy),
            },
            { label: "Time remaining", value: formatAttemptClock(remaining ?? 0) },
          ]}
        />
        <div className={styles.plateActions}>
          <Link href={context.exitHref} className="btn btn-primary">
            Back to home
          </Link>
          <AttemptExitButton context={context} className="btn btn-secondary" />
        </div>
        <p className={styles.note}>
          Your Attempt stays resumable and the clock keeps running. If the time limit is reached first,
          the Attempt submits automatically and opens the Assessment report.
        </p>
      </div>
    </main>
  );
}
