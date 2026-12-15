"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  remainingAttemptSeconds,
  type AttemptRunnerContext,
} from "./attempt-context";

/**
 * The one Assessment clock, driven from the server's `deadlineAt` and calibrated
 * with the server's `serverNow`.
 *
 * The countdown ticks locally from the server-anchored instant; it never pauses
 * and never restarts. At zero the hook asks the server for the Attempt state
 * (the read lazily auto-submits the Attempt with its live Sessions) and replaces
 * the page with the per-Attempt Assessment report — no blocking modal, no
 * client-side Attempt write.
 *
 * Returns `null` when there is no Attempt context (direct delivery / preview).
 */
export function useAttemptClock(context: AttemptRunnerContext | null): number | null {
  const router = useRouter();
  const [remaining, setRemaining] = useState<number | null>(() =>
    context === null
      ? null
      : remainingAttemptSeconds(context.deadlineAt, Date.parse(context.serverNow)),
  );
  const expiryStarted = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deadlineAt = context?.deadlineAt ?? null;
  const serverNow = context?.serverNow ?? null;
  const assessmentId = context?.assessmentId ?? null;
  const attemptNumber = context?.attemptNumber ?? null;
  const reportHref = context?.reportHref ?? null;

  useEffect(() => {
    if (deadlineAt === null || serverNow === null) {
      setRemaining(null);
      return;
    }
    const offset = Date.parse(serverNow) - Date.now();
    const tick = (): void => {
      setRemaining(remainingAttemptSeconds(deadlineAt, Date.now() + offset));
    };
    tick();
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [deadlineAt, serverNow]);

  useEffect(() => {
    if (remaining === null || remaining > 0 || !assessmentId || !attemptNumber || !reportHref) return;
    if (expiryStarted.current) return;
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

  return remaining;
}
