"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { AttemptRequestError, attemptRequest, reportHrefFromError } from "./attempt-client";

/**
 * The explicit **Submit assessment** action (ticket #343).
 *
 * It is offered on the last Question once every Question has a finished Session,
 * including a reload of the last Question's Submit confirmation. The server is authoritative and
 * idempotent: a repeat Submit is a no-op and returns the same report route; an
 * incomplete Attempt before the deadline is refused with `ATTEMPT_INCOMPLETE`,
 * which is surfaced here instead of silently proceeding.
 */
export function AttemptSubmitAction({
  assessmentId,
  attemptNumber,
  reportHref,
}: {
  assessmentId: number;
  attemptNumber: number;
  reportHref: string;
}) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();

  const submit = async (): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const data = await attemptRequest<{ reportHref?: string }>(
        `/api/employee/assessments/${assessmentId}/attempts/${attemptNumber}/submit`,
        { method: "POST", body: JSON.stringify({}) },
      );
      router.replace(typeof data.reportHref === "string" ? data.reportHref : reportHref);
    } catch (caught) {
      if (caught instanceof AttemptRequestError) {
        const deadlineReport = reportHrefFromError(caught);
        if (caught.code === "ATTEMPT_DEADLINE_PASSED" && deadlineReport) {
          router.replace(deadlineReport);
          return;
        }
        setError(caught.message);
      } else {
        setError("The Assessment could not be submitted. Try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => void submit()}
        disabled={submitting}
        aria-describedby={error !== null ? errorId : undefined}
      >
        {submitting ? "Submitting…" : "Submit assessment"}
      </button>
      {error !== null ? (
        <div id={errorId} role="alert" className="note note-danger">
          <span className="note-title">The Assessment was not submitted</span>
          <p>{error}</p>
        </div>
      ) : null}
    </div>
  );
}
