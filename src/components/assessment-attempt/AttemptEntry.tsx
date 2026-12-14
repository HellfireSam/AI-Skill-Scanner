"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AssessmentAttemptState } from "@/lib/types";
import type { AttemptEntryView } from "@/lib/employee-assessment-attempt";
import { AttemptRequestError, attemptRequest, reportHrefFromError } from "./attempt-client";
import { attemptQuestionHref } from "./attempt-context";

type EntryAction = "start" | "resume" | "retake";

interface StartAttemptResponse {
  attempt?: { attemptNumber: number };
  state?: AssessmentAttemptState | null;
}

/**
 * The Assessment Attempt entry overview (#343).
 *
 * Start, Resume and Retake all call the Attempt start API first (one lifecycle
 * path), then enter the journey at the current Question. `?action=start` and
 * `?action=retake` from the Assessments list (#342) auto-trigger the same call
 * once on mount. The completed/scoring overview links to the per-Attempt
 * Assessment report; the report itself never offers Retake.
 */
export function AttemptEntry({
  view,
  autoAction,
}: {
  view: AttemptEntryView;
  /** `?action=start` / `?action=retake` from the Assessments list. */
  autoAction: "start" | "retake" | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<EntryAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const autoTriggered = useRef(false);
  const errorId = useId();

  const enterJourney = useCallback(
    (state: AssessmentAttemptState | null | undefined): void => {
      if (!state) {
        router.refresh();
        return;
      }
      if (state.status === "submitted" || state.deadlinePassed) {
        router.replace(state.reportHref);
        return;
      }
      if (state.currentQuestionKey !== null) {
        router.push(
          attemptQuestionHref(
            view.assessmentId,
            state.currentQuestionKey,
            state.attemptNumber,
          ),
        );
        return;
      }
      if (state.submitEligible) {
        const last = state.questions[state.questions.length - 1];
        if (last) {
          router.push(
            attemptQuestionHref(view.assessmentId, last.questionKey, state.attemptNumber),
          );
          return;
        }
      }
      router.refresh();
    },
    [router, view.assessmentId],
  );

  const startAttempt = useCallback(
    async (action: EntryAction): Promise<void> => {
      if (busy !== null) return;
      setBusy(action);
      setError(null);
      try {
        const data = await attemptRequest<StartAttemptResponse>(
          `/api/employee/assessments/${view.assessmentId}/attempts`,
          { method: "POST", body: JSON.stringify({}) },
        );
        enterJourney(data.state);
      } catch (caught) {
        if (caught instanceof AttemptRequestError) {
          const deadlineReport = reportHrefFromError(caught);
          if (caught.code === "ATTEMPT_DEADLINE_PASSED" && deadlineReport) {
            router.replace(deadlineReport);
            return;
          }
          setError(caught.message);
        } else {
          setError("The Assessment could not be started. Try again.");
        }
      } finally {
        setBusy(null);
      }
    },
    [busy, enterJourney, router, view.assessmentId],
  );

  useEffect(() => {
    if (autoAction === null || autoTriggered.current) return;
    autoTriggered.current = true;
    void startAttempt(autoAction);
  }, [autoAction, startAttempt]);

  const busyLabel = (action: EntryAction): string => {
    if (busy !== action) return "";
    return action === "retake" ? "Starting a new attempt…" : action === "resume" ? "Resuming…" : "Starting…";
  };

  return (
    <div className="space-y-5">
      <section className="plate" aria-label="Attempt overview">
        <div className="plate-body space-y-4">
          <dl className="kv kv-2">
            <div className="kv-row">
              <dt className="kv-key">Status</dt>
              <dd className="kv-val">
                {view.state === "not_started"
                  ? "Not started"
                  : view.state === "in_progress"
                    ? "In progress"
                    : view.state === "scoring"
                      ? "Scoring in progress"
                      : "Completed"}
              </dd>
            </div>
            <div className="kv-row">
              <dt className="kv-key">Questions</dt>
              <dd className="kv-val num">
                {view.questionsDone} of {view.questionsTotal} complete
              </dd>
            </div>
            <div className="kv-row">
              <dt className="kv-key">Attempts</dt>
              <dd className="kv-val num">
                {view.unlimitedAttempts
                  ? `${view.attemptsUsed} used · Unlimited`
                  : `${view.attemptsUsed} of ${view.maxAttempts} used`}
              </dd>
            </div>
            <div className="kv-row">
              <dt className="kv-key">Attempt policy</dt>
              <dd className="kv-val">{view.policyLine}</dd>
            </div>
            <div className="kv-row">
              <dt className="kv-key">Time limit</dt>
              <dd className="kv-val">{Math.max(1, Math.round(view.timeLimitSeconds / 60))} minutes</dd>
            </div>
            {view.dueDateLabel ? (
              <div className="kv-row">
                <dt className="kv-key">Due date</dt>
                <dd className="kv-val text-muted">{view.dueDateLabel}</dd>
              </div>
            ) : null}
            {view.finalScore !== null ? (
              <div className="kv-row">
                <dt className="kv-key">Final Score</dt>
                <dd className="kv-val num">{view.finalScore}</dd>
              </div>
            ) : null}
            {view.currentQuestionTitle ? (
              <div className="kv-row">
                <dt className="kv-key">Current Question</dt>
                <dd className="kv-val">{view.currentQuestionTitle}</dd>
              </div>
            ) : null}
          </dl>

          <div className="flex flex-wrap items-center gap-3">
            {view.resuming ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void startAttempt("resume")}
                disabled={busy !== null}
              >
                {busy === "resume" ? busyLabel("resume") : "Resume assessment"}
              </button>
            ) : null}

            {view.state === "not_started" && view.canStart ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void startAttempt("start")}
                disabled={busy !== null}
              >
                {busy === "start" ? busyLabel("start") : "Start assessment"}
              </button>
            ) : null}

            {view.state === "completed" || view.state === "scoring" ? (
              <>
                {view.reportHref ? (
                  <Link href={view.reportHref} className="btn btn-primary">
                    View report
                  </Link>
                ) : null}
                {view.canRetake ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void startAttempt("retake")}
                    disabled={busy !== null}
                  >
                    {busy === "retake" ? busyLabel("retake") : "Retake assessment"}
                  </button>
                ) : null}
              </>
            ) : null}

            {!view.resuming &&
            view.state === "not_started" &&
            !view.canStart &&
            view.attemptsExhausted ? (
              <p className="helper muted">No attempts remain for this Assessment.</p>
            ) : null}
            {view.state === "completed" && view.attemptsExhausted ? (
              <p className="helper muted">You have used every attempt for this Assessment.</p>
            ) : null}
          </div>

          {view.state === "in_progress" && !view.resuming ? (
            <p className="helper muted">
              Your Attempt is in progress. Return to the Assessment overview to resume it.
            </p>
          ) : null}
          {view.submitEligible && view.resuming ? (
            <p className="helper muted">
              Every Question is complete. Resume to submit the Assessment from the last Question.
            </p>
          ) : null}

          {error !== null ? (
            <div id={errorId} role="alert" className="note note-danger">
              <span className="note-title">The Assessment could not be opened</span>
              <p>{error}</p>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
