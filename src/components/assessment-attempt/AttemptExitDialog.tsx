"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  attemptPositionLabel,
  questionPositionLabel,
  type AttemptRunnerContext,
} from "./attempt-context";
import styles from "./AttemptJourney.module.css";

/**
 * The truthful Exit confirmation (T-20261214-006, settled rules).
 *
 * Leaving never submits: the Attempt stays in progress, the one clock keeps
 * running and it can be resumed from home or the Assessments list. **Keep
 * working** is the primary action and closes the dialog; **Exit assessment** is
 * the secondary action that leaves the journey.
 */
export function AttemptExitDialog({
  context,
  open,
  onClose,
}: {
  context: AttemptRunnerContext;
  open: boolean;
  onClose: () => void;
}) {
  const titleId = useId();
  const keepWorkingRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    keepWorkingRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className={styles.overlay}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <span className="status status-pending">In progress</span>
        <h2 id={titleId} className={styles.title}>
          Exit this assessment?
        </h2>
        <p className={styles.copy}>
          Your Attempt stays in progress and the time limit keeps running. You can resume it from your
          home page or the Assessments list.
        </p>
        <div className={styles.facts}>
          <div className={styles.fact}>
            <span>Attempt</span>
            <b>{attemptPositionLabel(context.attemptNumber, context.attemptPolicy)}</b>
          </div>
          <div className={styles.fact}>
            <span>Question</span>
            <b>{questionPositionLabel(context.questionNumber, context.questionTotal)}</b>
          </div>
        </div>
        <div className={styles.actions}>
          <button
            ref={keepWorkingRef}
            type="button"
            className="btn btn-primary"
            onClick={onClose}
          >
            Keep working
          </button>
          <Link href={context.exitHref} className="btn btn-secondary">
            Exit assessment
          </Link>
        </div>
        <p className={styles.note}>
          Leaving does not submit or end this Attempt; the clock keeps running until you submit or the
          time limit is reached.
        </p>
      </div>
    </div>
  );
}

/** The band/plate **Exit assessment** control and its confirmation dialog. */
export function AttemptExitButton({
  context,
  className,
}: {
  context: AttemptRunnerContext;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        type="button"
        className={className ?? "btn btn-secondary btn-sm"}
        onClick={() => setOpen(true)}
      >
        Exit assessment
      </button>
      <AttemptExitDialog context={context} open={open} onClose={close} />
    </>
  );
}
