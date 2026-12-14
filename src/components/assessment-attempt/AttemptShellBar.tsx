"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  attemptPositionLabel,
  formatAttemptClock,
  questionPositionLabel,
  remainingAttemptSeconds,
  type AttemptRunnerContext,
} from "./attempt-context";

/**
 * The Attempt shell bar (ticket #343).
 *
 * It names the Assessment, the Question position, the Attempt position and the
 * display-only due date, and owns the **one** Assessment countdown. The clock is
 * driven from the server's `deadlineAt` (calibrated with the server's `serverNow`)
 * so leaving and resuming continues the same deadline; it never pauses.
 *
 * When the countdown reaches zero the bar asks the server for the Attempt state.
 * The state read lazily expires the Attempt with its live Sessions, so the bar
 * then redirects to the per-Attempt Assessment report instead of showing an
 * expired Question. Starting or finishing past the deadline is refused by the
 * engine; this surface only reflects the server's decision.
 */
export function AttemptShellBar({ context }: { context: AttemptRunnerContext }) {
  const router = useRouter();
  const {
    assessmentId,
    assessmentName,
    attemptNumber,
    attemptPolicy,
    questionNumber,
    questionTotal,
    deadlineAt,
    serverNow,
    dueDateLabel,
    reportHref,
    exitHref,
  } = context;
  // Deterministic on the server and the first client render; the calibrated
  // tick takes over after mount.
  const [remaining, setRemaining] = useState(() =>
    remainingAttemptSeconds(deadlineAt, Date.parse(serverNow)),
  );
  const expiryStarted = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const offset = Date.parse(serverNow) - Date.now();
    const tick = (): void => {
      setRemaining(remainingAttemptSeconds(deadlineAt, Date.now() + offset));
    };
    tick();
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [deadlineAt, serverNow]);

  useEffect(() => {
    if (remaining > 0 || expiryStarted.current) return;
    expiryStarted.current = true;
    let cancelled = false;
    const check = async (): Promise<void> => {
      if (cancelled) return;
      try {
        const response = await fetch(
          `/api/employee/assessments/${assessmentId}/attempts/${attemptNumber}`,
          { headers: { accept: "application/json" }, cache: "no-store" },
        );
        const data = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          state?: { status?: string; deadlinePassed?: boolean; reportHref?: string };
        };
        if (response.ok && data.ok === true && data.state) {
          if (data.state.status === "submitted" || data.state.deadlinePassed === true) {
            router.replace(data.state.reportHref ?? reportHref);
            return;
          }
        }
      } catch {
        // A transient network failure keeps checking; the Attempt is already over
        // server-side and the next read lands on the report.
      }
      if (cancelled) return;
      retryTimer.current = setTimeout(() => void check(), 500);
    };
    void check();
    return () => {
      cancelled = true;
      if (retryTimer.current) clearTimeout(retryTimer.current);
      retryTimer.current = null;
    };
  }, [remaining, assessmentId, attemptNumber, reportHref, router]);

  const urgent = remaining <= 60;
  return (
    <div
      className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-hairline bg-band px-4 py-2 text-[12px] text-muted"
      data-attempt-shell
    >
      <span className="micro faint">Assessment</span>
      <span className="font-bold text-ink">{assessmentName}</span>
      <span>{questionPositionLabel(questionNumber, questionTotal)}</span>
      <span>{attemptPositionLabel(attemptNumber, attemptPolicy)}</span>
      {dueDateLabel ? <span className="faint">{dueDateLabel}</span> : null}
      <span className="ml-auto flex items-center gap-3">
        <span className="flex items-baseline gap-2">
          <span className="micro faint">Time remaining</span>
          <span
            className={urgent ? "value num timer-urgent" : "value num"}
            data-attempt-clock
          >
            {formatAttemptClock(remaining)}
          </span>
        </span>
        <Link href={exitHref} className="btn btn-secondary btn-sm">
          Exit
        </Link>
      </span>
    </div>
  );
}
