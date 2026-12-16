"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { SessionState } from "@/lib/engine/types";
import type { EvaluationResult } from "@/lib/types";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import { EvaluationResultView } from "@/components/EvaluationResultView";
import { ChatSessionHeader } from "@/components/examinee/ChatSessionHeader";
import { SingleTurnAnswerPanel } from "@/components/examinee/SingleTurnAnswerPanel";
import { singleTurnSubline } from "@/lib/chat-view-model";
import { AttemptQuestionComplete } from "@/components/assessment-attempt/AttemptQuestionComplete";
import { useAttemptClock } from "@/components/assessment-attempt/attempt-clock";
import type { ResumeSession } from "@/lib/session-runner";
import {
  autoSubmitsOnTimeout,
  measureTimeSpent,
  opensMaterialsInitially,
  previewQuestionBanner,
  sessionTimeActive,
  singleTurnResultFooter,
  singleTurnRetryLabel,
  type DeliveryAdapter,
  type SessionRunnerController,
} from "@/lib/session-runner";
import {
  SessionAttemptBand,
  SessionAttemptHandoff,
  SessionContextFacts,
} from "@/components/session-runner/SessionChrome";
import {
  SessionWorkspace,
  useSessionWorkspace,
} from "@/components/session-runner/SessionWorkspace";
import type { ContextBanner, SessionRunnerQuestion } from "@/components/session-runner/types";

type Phase = "writing" | "running" | "scoring" | "result" | "finished" | "error" | "closed";

function initialRemaining(timeLimitSeconds: number, resume: ResumeSession | null): number {
  if (!resume) return timeLimitSeconds;
  const elapsedSeconds = (Date.now() - Date.parse(resume.startedAt)) / 1000;
  return Math.max(0, timeLimitSeconds - elapsedSeconds);
}

/** Preview Runs keep the synchronous answer-key scoring state (#366). */
const MC_STAGES = [
  {
    at: 0,
    label: "Scoring your selection",
    detail: "Answer-key scoring is deterministic and synchronous — no agent or judge is involved",
  },
];

/**
 * Employee Multiple Choice records the answer only: no score, answer key or
 * judge runs when a Question finishes (#366).
 */
const MC_RECORD_STAGES = [
  {
    at: 0,
    label: "Recording your answer",
    detail: "Your answer is saved with this Question",
  },
];

/** The Attempt wording names the one place scoring happens: Submit assessment. */
const MC_ATTEMPT_STAGES = [
  {
    at: 0,
    label: "Recording your answer",
    detail: "Your answer is saved with this Question; it is scored when you submit the assessment",
  },
];

const AGENT_STAGES = [
  {
    at: 0,
    label: "Agent Under Test is executing your prompt",
    detail: "The prompt is sent as the agent's system prompt, the assessment data as its first user message",
  },
];

const JUDGE_STAGES = [
  {
    at: 0,
    label: "Judge is scoring the output rubric",
    detail: "An LLM judge evaluates each rubric field and records evidence",
  },
  {
    at: 6,
    label: "Judge is scoring the prompt itself",
    detail: "Prompt elements (context, task, role, output format) are checked individually",
  },
  {
    at: 12,
    label: "Computing dimension scores",
    detail: "The shared scoring engine normalises the three dimensions and the weighted total",
  },
];

const JUDGE_TIMEOUT_MS = 180_000;

/** The header's stated reason while the one primary submit is inert (T-R1-271). */
const SUBMIT_REASON_MC = "Select an option to submit";
const SUBMIT_REASON_PROMPT = "Write a prompt to submit";

/**
 * The single-turn Session surface: Multiple choice and Single prompt (#353).
 *
 * It is the same focus-mode workspace for every delivery mode; the delivery
 * adapter carries the start payload, resume, Attempt clock/handoff, finish
 * routing and Preview facts, and the controller owns the Session API.
 *
 * Finishing is delivery-aware (#366): an Assessment Attempt Question immediately
 * hands off to the Assessment with no per-Question result, scoring stages, judge
 * progress or missing-result error; the legacy direct take returns to Employee
 * home; only an Admin Preview Run keeps its per-Session scoring and result view.
 */
export function SingleTurnSurface({
  question,
  materialItems,
  multiSelect,
  adapter,
  controller,
  contextBanner,
}: {
  question: SessionRunnerQuestion;
  materialItems: ExamineeMaterialItem[];
  multiSelect: boolean;
  adapter: DeliveryAdapter;
  controller: SessionRunnerController;
  contextBanner: ContextBanner | null;
}) {
  const router = useRouter();
  const isMc = question.type === "multiple_choice";
  const [phase, setPhase] = useState<Phase>("writing");
  const [prompt, setPrompt] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A guardrail refusal (#270): the submission never reached the agent and the
  // examinee's text is kept for revision.
  const [refusal, setRefusal] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(() =>
    initialRemaining(question.timeLimitSeconds, adapter.resume),
  );
  const [runSeconds, setRunSeconds] = useState(0);
  const [scoringSeconds, setScoringSeconds] = useState(0);
  const [sessionId, setSessionId] = useState<number | null>(adapter.resume?.sessionId ?? null);
  const startedAt = useRef<number>(adapter.resume ? Date.parse(adapter.resume.startedAt) : Date.now());
  const submittedRef = useRef(false);
  // The finished-Question handoff overlay can be dismissed to review this
  // Question; it never navigates back to a previous Question.
  const [handoffDismissed, setHandoffDismissed] = useState(false);
  const dismissHandoff = useCallback(() => setHandoffDismissed(true), []);
  const submitReasonId = useId();
  // In the Attempt journey the session header carries the one Assessment clock.
  const attemptRemaining = useAttemptClock(adapter.attempt);
  const workspace = useSessionWorkspace({
    materialItems,
    openMaterialsInitially: opensMaterialsInitially(adapter),
    briefSplitKey: "pfe.split.single-turn-brief-v2",
    answerSplitKey: "pfe.split.single-turn-answer-v2",
    answerLabel: "Answer column width",
  });

  /** Reuses the resumed Session when the page found one, else starts a fresh one. */
  const openSession = useCallback(async (): Promise<number> => {
    if (sessionId !== null) return sessionId;
    const started = await controller.start(question.key);
    setSessionId(started.id);
    return started.id;
  }, [controller, question.key, sessionId]);

  // Resume recovery. A single-turn Session holds at most one Turn, so a reload
  // that lands after the Turn was recorded but before Finish must finish the
  // stored Turn rather than ask for a resubmission (which the Turn cap would
  // refuse, stranding the work until expiry). What a settled Session becomes
  // follows the delivery (#366): an Attempt hands off to the Assessment, a
  // direct Session returns to the employee home and a Preview Run shows its
  // per-Session result or scoring state.
  const resumeSession = adapter.resume;
  const recoveredRef = useRef(false);
  useEffect(() => {
    if (!resumeSession || recoveredRef.current) return;
    recoveredRef.current = true;
    const recover = async () => {
      // A resumed Session is reconciled before the composer can submit again: the
      // stored Turn is finished (or the terminal state shown), never resubmitted.
      submittedRef.current = true;
      const outcome = await controller.recoverSingleTurn(resumeSession.sessionId, {
        onFinishingStoredTurn: () => setPhase("running"),
      });
      switch (outcome.kind) {
        case "result":
          setResult(outcome.result);
          setPhase("result");
          return;
        case "scoring":
          setSessionId(outcome.session.id);
          setScoringSeconds(0);
          setPhase("scoring");
          return;
        case "attempt-handoff":
          // A finished Attempt Session lands on the same handoff-only state as a
          // fresh finish: no result, scoring stages or missing-result error.
          setSessionId(outcome.session.id);
          setPhase("finished");
          return;
        case "leave":
          setSessionId(outcome.session.id);
          setPhase("finished");
          router.replace(outcome.href);
          return;
        case "closed":
          setError(outcome.message);
          setPhase("closed");
          return;
        case "active":
          // An active zero-Turn Session stays ready to answer: allow the submit
          // that the reconciliation guard held while recovery was in flight.
          submittedRef.current = false;
          return;
      }
    };
    void recover().catch((caught) => {
      setError((caught as Error).message);
      setPhase("error");
    });
  }, [controller, resumeSession, router]);

  /**
   * Settles a finished single-turn Session by delivery (#366). A Preview Run
   * keeps its per-Session result view or judge-polling state; an Attempt
   * immediately opens the Question-finished handoff; the direct employee take
   * returns to the employee home. Neither employee surface shows a per-Question
   * result, judge progress or a missing-result error.
   */
  const settleFinished = useCallback(
    (finished: SessionState): void => {
      const outcome = adapter.finish("single_turn");
      if (outcome.kind === "leave") {
        setSessionId(finished.id);
        setPhase("finished");
        router.replace(outcome.href);
        return;
      }
      if (outcome.kind === "attempt-handoff") {
        setSessionId(finished.id);
        setPhase("finished");
        return;
      }
      // Preview Runs keep their scoring stages and result view.
      if (finished.result) {
        setResult(finished.result);
        setPhase("result");
        return;
      }
      if (isMc) {
        setError("The Session finished without a stored result");
        setPhase("error");
        return;
      }
      setScoringSeconds(0);
      setPhase("scoring");
    },
    [adapter, isMc, router],
  );

  const submit = useCallback(
    async (auto = false) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setRefusal(null);
      setPhase("running");
      setRunSeconds(0);
      const measuredTimeSpentMs = measureTimeSpent(adapter, {
        auto,
        elapsedMs: Date.now() - startedAt.current,
        limitSeconds: question.timeLimitSeconds,
      });
      try {
        const activeSessionId = await openSession();
        if (isMc) {
          // Multiple Choice runs through the Session Engine: a persisted Session is
          // started (or resumed), answered, and finished.
          await controller.sendTurn(activeSessionId, {
            selectedOptionIds: selected,
            timeSpentMs: measuredTimeSpentMs,
          });
          settleFinished(await controller.finish(activeSessionId));
          return;
        }
        // Open-Ended Prompt runs through the Session Engine too: the Turn records
        // the Agent Under Test run, and finish settles the Session by delivery
        // (only a Preview Run enqueues judging and polls for its result; no Python
        // in the request path).
        await controller.sendTurn(activeSessionId, {
          examineeInput: prompt,
          timeSpentMs: measuredTimeSpentMs,
        });
        settleFinished(await controller.finish(activeSessionId));
      } catch (caught) {
        const failure = caught as Error & { code?: string };
        // A blocked submission is refused before the agent runs (#270): no Turn and
        // no Attempt, and the editor reopens with the examinee's text intact.
        if (failure.code === "GUARDRAIL_BLOCKED") {
          submittedRef.current = false;
          setRunSeconds(0);
          setRefusal(failure.message);
          setPhase("writing");
          return;
        }
        setError(failure.message);
        setPhase("error");
      }
    },
    [adapter, controller, isMc, openSession, prompt, question.timeLimitSeconds, selected, settleFinished],
  );

  // Countdown while writing; auto-submit at zero where the delivery allows it.
  // In the Attempt journey the one Assessment clock lives in the Attempt shell
  // bar and expiry is server-driven (#343); an Assessment Preview never enforces
  // the limit (the preview shell shows it for reference only).
  useEffect(() => {
    if (phase !== "writing" || !autoSubmitsOnTimeout(adapter)) return;
    const interval = setInterval(() => {
      const elapsedSeconds = (Date.now() - startedAt.current) / 1000;
      const left = Math.max(0, question.timeLimitSeconds - elapsedSeconds);
      setRemaining(left);
      if (left <= 0) {
        void submit(true);
      }
    }, 250);
    return () => clearInterval(interval);
  }, [adapter, phase, question.timeLimitSeconds, submit]);

  // Run timer while the Agent Under Test request is in flight.
  useEffect(() => {
    if (phase !== "running") return;
    const interval = setInterval(() => setRunSeconds((value) => value + 1), 1000);
    return () => clearInterval(interval);
  }, [phase]);

  // Scoring timer while the judge result is pending.
  useEffect(() => {
    if (phase !== "scoring") return;
    const interval = setInterval(() => setScoringSeconds((value) => value + 1), 1000);
    return () => clearInterval(interval);
  }, [phase]);

  // Poll the Session until judging lands (or terminally fails). Only a Preview
  // Run reaches this state (#366); no values are fabricated while waiting.
  useEffect(() => {
    if (phase !== "scoring" || sessionId === null) return;
    let cancelled = false;
    const poll = async (): Promise<void> => {
      try {
        const session = await controller.resume(sessionId);
        if (session.result) {
          setResult(session.result);
          setPhase("result");
          return;
        }
        if (session.judgeStatus === "failed" || session.attempt?.status === "failed") {
          setError(session.judgeError ?? session.attempt?.error ?? "The assessment failed");
          setPhase("error");
        }
      } catch {
        // Transient network errors keep polling until the deadline.
      }
    };
    void poll();
    const interval = setInterval(() => void poll(), 2_000);
    const deadline = setTimeout(() => {
      if (cancelled) return;
      setError("Judging is taking longer than expected. Your Session is saved; ask an admin to check the judging worker");
      setPhase("error");
    }, JUDGE_TIMEOUT_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
      clearTimeout(deadline);
    };
  }, [controller, phase, sessionId]);

  const stages =
    phase === "scoring"
      ? JUDGE_STAGES
      : isMc
        ? adapter.mode === "preview"
          ? MC_STAGES
          : adapter.mode === "attempt"
            ? MC_ATTEMPT_STAGES
            : MC_RECORD_STAGES
        : AGENT_STAGES;
  const runningLabel =
    phase === "scoring"
      ? "Awaiting judge scoring"
      : isMc && adapter.mode !== "preview"
        ? "Recording your answer"
        : "Measuring response";
  const activeStage = useMemo(() => {
    const elapsed = phase === "scoring" ? scoringSeconds : runSeconds;
    let index = 0;
    stages.forEach((stage, stageIndex) => {
      if (elapsed >= stage.at) index = stageIndex;
    });
    return index;
  }, [phase, runSeconds, scoringSeconds, stages]);

  const toggleOption = (id: number) => {
    if (phase !== "writing") return;
    if (multiSelect) {
      setSelected((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
    } else {
      setSelected([id]);
    }
  };

  const writing = phase === "writing";
  const canSubmit = isMc ? selected.length > 0 : prompt.trim().length >= 10;
  const submitReason = isMc ? SUBMIT_REASON_MC : SUBMIT_REASON_PROMPT;
  const displayedRemaining = attemptRemaining ?? remaining;
  const urgent = displayedRemaining <= 60;
  const resultFooter = singleTurnResultFooter(adapter.finish("single_turn"));
  // The running progress note is delivery-aware (#366): an Attempt saves the
  // answer for scoring at Submit assessment and a direct Session does not promise
  // an immediate result; only a Preview Run talks about the judge landing here.
  const progressNote =
    phase === "scoring"
      ? "The judge runs in the worker process; this view updates when the score lands"
      : adapter.mode === "attempt"
        ? question.type === "open_ended"
          ? "The Agent Under Test runs your prompt; scoring happens when you submit the assessment"
          : "Your answer is saved with this Question; it is scored when you submit the assessment"
        : adapter.mode === "direct"
          ? question.type === "open_ended"
            ? "The Agent Under Test runs your prompt"
            : "Your answer is saved with this Question"
          : `Usually 20–60 seconds · ${question.type === "open_ended" ? "the judge is queued after execution" : "no agent or judge is involved"}`;
  // The admin Question preview owns its Preview disclosure here; direct delivery
  // passes its Session facts from the page, and the Attempt band / Assessment
  // preview journey shell carry their own.
  const banner =
    adapter.preview?.scope === "question"
      ? previewQuestionBanner(adapter.preview.warning)
      : contextBanner;

  const refusalNotice =
    writing && refusal !== null ? (
      <div
        role="alert"
        className="mb-4 border border-signal bg-signal-tint px-3.5 py-3 text-[12.5px] leading-relaxed text-ink"
      >
        <span className="note-title">Submission blocked</span>
        {refusal} Nothing was sent to the agent — edit your prompt and submit again.
      </div>
    ) : null;

  return (
    <div className="focus-root">
      <ChatSessionHeader
        title={question.title}
        subline={singleTurnSubline(question.type === "multiple_choice" ? "multiple_choice" : "open_ended", multiSelect)}
        status={writing ? "active" : "finished"}
        remainingSeconds={displayedRemaining}
        backHref={adapter.backHref}
        backLabel={adapter.backLabel}
        railOpen={workspace.railOpen}
        onOpenRail={workspace.openRail}
        materialsOpen={workspace.viewerOpen}
        onOpenMaterials={workspace.onOpenMaterials}
        variant="single-turn"
        showTime={sessionTimeActive(adapter)}
        submitAction={
          writing ? (
            <>
              {/* The one primary action states why it is inert until an answer exists (#177, T-R1-271). */}
              {canSubmit ? null : (
                <span className="session-submit-reason" id={submitReasonId}>
                  {submitReason}
                </span>
              )}
              <button
                type="button"
                className="btn btn-primary"
                disabled={!canSubmit}
                aria-describedby={canSubmit ? undefined : submitReasonId}
                onClick={() => void submit(false)}
              >
                Submit &amp; evaluate
              </button>
            </>
          ) : undefined
        }
      />

      <SessionAttemptBand attempt={adapter.attempt} />

      <SessionContextFacts banner={banner} />

      <SessionWorkspace
        workspace={workspace}
        statement={question.statement}
        desiredAnswer={question.desiredAnswer}
        materialItems={materialItems}
        forwardable={false}
        forwardedIds={[]}
        onToggleForward={() => {}}
      >
        <div className="chat-main" role="region" aria-label="Answer">
          {writing ? (
            isMc ? (
              <SingleTurnAnswerPanel
                title="Your selection"
                meta={multiSelect ? "Select all that apply" : "Single-select"}
              >
                {refusalNotice}
                <div className="space-y-2">
                  {question.options.map((option) => {
                    const active = selected.includes(option.id);
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => toggleOption(option.id)}
                        aria-pressed={active}
                        className={`flex w-full items-start gap-3 border p-3.5 text-left transition-colors ${
                          active
                            ? "border-ink bg-white"
                            : "border-rule bg-plate hover:border-rule-strong hover:bg-paper"
                        }`}
                      >
                        <span
                          className={`mt-px flex h-6 w-6 shrink-0 items-center justify-center border field-label ${
                            active ? "border-ink bg-ink text-white" : "border-rule-strong text-muted"
                          }`}
                        >
                          {option.label}
                        </span>
                        <span className="body-copy">{option.text}</span>
                      </button>
                    );
                  })}
                </div>
              </SingleTurnAnswerPanel>
            ) : (
              <SingleTurnAnswerPanel
                title="Your prompt"
                footer={<span className="helper faint">{prompt.length} characters</span>}
              >
                {refusalNotice}
                <textarea
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  placeholder="Write the prompt you want the agent to follow…"
                  aria-label="Your prompt"
                  className="input h-auto min-h-[320px] flex-1 resize-y"
                  spellCheck={false}
                />
              </SingleTurnAnswerPanel>
            )
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
              <div>
                <div className="label">{isMc ? "Submitted selection" : "Submitted prompt"}</div>
                <pre className="mono-block max-h-[220px] scroll-thin">
                  {isMc
                    ? selected.length > 0
                      ? question.options
                          .filter((option) => selected.includes(option.id))
                          .map((option) => `${option.label}. ${option.text}`)
                          .join("\n")
                      : "No option selected"
                    : prompt}
                </pre>
              </div>

              {phase === "running" || phase === "scoring" ? (
                <div className="space-y-4" aria-live="polite">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="flex items-center gap-2 field-label">
                      <span className={`h-[6px] w-[6px] ${urgent ? "bg-pending" : "bg-ink"} pulse-mark`} />
                      {runningLabel}
                    </span>
                    <span className="helper tabular-nums">
                      {phase === "scoring" ? scoringSeconds : runSeconds}s
                    </span>
                  </div>
                  <div className="h-[2px] w-full overflow-hidden bg-rule">
                    <div className="measure-sweep h-full bg-ink" />
                  </div>
                  <div className="space-y-2">
                    {stages.map((stage, index) => {
                      const done = index < activeStage;
                      const active = index === activeStage;
                      return (
                        <div
                          key={stage.label}
                          className={`flex items-start gap-3 border p-3 ${
                            active ? "border-ink bg-measure-tint" : done ? "border-ready bg-ready-tint" : "border-rule"
                          }`}
                        >
                          <span
                            className={`mt-px flex h-5 w-5 shrink-0 items-center justify-center border helper ${
                              done
                                ? "border-ready bg-ready text-white"
                                : active
                                  ? "border-ink bg-ink text-white"
                                  : "border-rule-strong text-faint"
                            }`}
                          >
                            {done ? (
                              <svg viewBox="0 0 12 12" className="h-[10px] w-[10px]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                                <path d="M2.4 6.2l2.4 2.4 4.8-5.2" />
                              </svg>
                            ) : (
                              index + 1
                            )}
                          </span>
                          <div>
                            <div className="field-label">{stage.label}</div>
                            <div className="mt-0.5 helper">{stage.detail}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="helper faint">{progressNote}</p>
                </div>
              ) : null}

              {adapter.attempt !== null && (phase === "finished" || phase === "scoring" || phase === "result") ? (
                <div className="plate-foot">
                  <span className="helper faint">
                    {adapter.attempt.nextQuestionHref === null ? "All Questions finished" : "Question finished"}
                  </span>
                  <AttemptQuestionComplete attempt={adapter.attempt} />
                </div>
              ) : null}

              {phase === "error" ? (
                <div className="note note-danger">
                  <span className="note-title">Evaluation failed</span>
                  <p className="mb-3">{error}</p>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>
                    {singleTurnRetryLabel(adapter)}
                  </button>
                </div>
              ) : null}

              {phase === "closed" ? (
                <div className="note">
                  <span className="note-title">Session closed</span>
                  <p className="mb-3">{error}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => window.location.reload()}
                    >
                      Reload
                    </button>
                    {adapter.homeHref ? (
                      <Link href={adapter.homeHref} className="btn btn-primary btn-sm">
                        Back to Employee home
                      </Link>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {phase === "result" && result && adapter.attempt === null ? (
                <>
                  {resultFooter !== null ? (
                    <div className="plate-foot">
                      <span className="helper faint">{resultFooter.note}</span>
                      <div className="flex flex-wrap items-center gap-2">
                        {resultFooter.newAttempt ? (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => window.location.reload()}
                          >
                            New attempt
                          </button>
                        ) : null}
                        {resultFooter.reportLink && sessionId !== null ? (
                          <Link href={`/sessions/${sessionId}`} className="btn btn-secondary btn-sm">
                            View report
                          </Link>
                        ) : null}
                        {adapter.homeHref ? (
                          <Link href={adapter.homeHref} className="btn btn-primary btn-sm">
                            Back to Employee home
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                  <EvaluationResultView result={result} />
                </>
              ) : null}
            </div>
          )}
        </div>
      </SessionWorkspace>
      <SessionAttemptHandoff
        attempt={adapter.attempt}
        open={(phase === "finished" || phase === "scoring" || phase === "result") && !handoffDismissed}
        onStay={dismissHandoff}
      />
    </div>
  );
}
