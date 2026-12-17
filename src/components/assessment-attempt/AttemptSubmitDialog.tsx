"use client";

import { useEffect, useId, useRef } from "react";
import { Dialog } from "@/components/Dialog";
import styles from "./AttemptJourney.module.css";

/**
 * The one Submit confirmation when unanswered Questions remain (#420).
 *
 * Submitting an Attempt is allowed at any stage. When every Question has an
 * answer the header's **Submit assessment** proceeds directly; when one or more
 * Questions are unanswered this dialog states how many will count as 0 under the
 * 0-rule. **Keep working** is the primary action and closes the dialog;
 * **Submit assessment** is the secondary action that submits.
 *
 * The shared `Dialog` primitive owns the modal contract (backdrop, focus in, Tab
 * containment, Escape/backdrop close, scroll lock); this wrapper returns focus to
 * the element that opened it when the employee keeps working.
 */
export function AttemptSubmitDialog({
  open,
  unansweredCount,
  submitting,
  onKeepWorking,
  onConfirm,
}: {
  open: boolean;
  /** How many Questions will be left unanswered and counted as 0. */
  unansweredCount: number;
  /** True while the Submit request is in flight. */
  submitting?: boolean;
  onKeepWorking: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const keepWorkingRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  // Capture the trigger before the shared Dialog mounts and moves focus (its
  // effects run before the parent's), and return to it when the dialog closes
  // (Keep working, Escape or backdrop) without navigating.
  if (open) {
    if (!wasOpenRef.current && typeof document !== "undefined") {
      returnFocusRef.current = document.activeElement as HTMLElement | null;
    }
    wasOpenRef.current = true;
  } else if (wasOpenRef.current) {
    wasOpenRef.current = false;
  }

  useEffect(() => {
    if (open) return;
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    target?.focus?.();
  }, [open]);

  if (!open) return null;
  const questionLabel = unansweredCount === 1 ? "Question is" : "Questions are";

  return (
    <Dialog
      labelledBy={titleId}
      onClose={onKeepWorking}
      initialFocus={keepWorkingRef}
      panelClassName={`dialog-panel ${styles.submitDialog}`}
    >
      <span className="status status-pending">In progress</span>
      <h2 id={titleId} className={styles.title}>
        Submit assessment?
      </h2>
      <p className={styles.copy}>
        {unansweredCount} {questionLabel} unanswered and will count as 0. Submitting finishes this
        attempt and opens your Assessment report.
      </p>
      <div className={styles.actions}>
        <button
          ref={keepWorkingRef}
          type="button"
          className="btn btn-primary"
          onClick={onKeepWorking}
        >
          Keep working
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={submitting === true}
          onClick={onConfirm}
        >
          {submitting === true ? "Submitting…" : "Submit assessment"}
        </button>
      </div>
      <p className={styles.note}>
        Unanswered Questions are skipped and cannot be changed after you submit.
      </p>
    </Dialog>
  );
}
