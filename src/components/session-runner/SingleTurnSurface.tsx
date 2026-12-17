"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { SessionState } from "@/lib/engine/types";
import { isAnswerKeyQuestionType, type EvaluationResult } from "@/lib/types";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import { CloseIcon, FileIcon } from "@/components/icons";
import { EvaluationResultView } from "@/components/EvaluationResultView";
import { ChatSessionHeader } from "@/components/examinee/ChatSessionHeader";
import { OrderingAnswerList } from "@/components/examinee/OrderingAnswerList";
import { SingleTurnAnswerPanel } from "@/components/examinee/SingleTurnAnswerPanel";
import { singleTurnSubline } from "@/lib/chat-view-model";
import { sameOrderingOrder } from "@/lib/ordering";
import { AttemptQuestionComplete } from "@/components/assessment-attempt/AttemptQuestionComplete";
import { AttemptSubmitDialog } from "@/components/assessment-attempt/AttemptSubmitDialog";
import {
  AttemptRequestError,
  attemptRequest,
  reportHrefFromError,
} from "@/components/assessment-attempt/attempt-client";
import { useAttemptClock } from "@/components/assessment-attempt/attempt-clock";
import type { ResumeSession } from "@/lib/session-runner";
import {
  autoSubmitsOnTimeout,
  measureTimeSpent,
  opensMaterialsInitially,
  previewQuestionBanner,
  quizPromptBlocksNavigation,
  quizSubmitNeedsConfirmation,
  quizUnansweredCount,
  sessionTimeActive,
  singlePromptAnswerUnchanged,
  singleTurnQuizAnswerIsSkipped,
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

/** Ordering uses the same synchronous answer-key scoring, in its own words (#402). */
const ORDERING_STAGES = [
  {
    at: 0,
    label: "Scoring your order",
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

const ORDERING_RECORD_STAGES = [
  {
    at: 0,
    label: "Recording your order",
    detail: "Your order is saved with this Question",
  },
];

const ORDERING_ATTEMPT_STAGES = [
  {
    at: 0,
    label: "Recording your order",
    detail: "Your order is saved with this Question; it is scored when you submit the assessment",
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
const SUBMIT_REASON_ORDERING = "Arrange the items to submit";
const SUBMIT_REASON_PROMPT = "Write a prompt to submit";

/** Same answer as a set of option ids, regardless of click order. */
function sameSelection(left: number[], right: number[]): boolean {
  return left.length === right.length && left.every((id) => right.includes(id));
}

/** The machine-readable error code a Session request failed with, when present. */
function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : undefined;
}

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
  const isOrdering = question.type === "ordering";
  const answerKey = isAnswerKeyQuestionType(question.type);
  // Every Attempt is the quiz journey (#372/#376): answers are saved as the
  // employee moves between Questions through the band arrows, and the only
  // scoring submission is the header's Submit assessment. No per-Question
  // Submit & evaluate and no Question-finished handoff rerender here.
  const quiz = adapter.mode === "attempt" && adapter.attempt?.quiz === true;
  const quizContext = quiz ? adapter.attempt : null;
  const [phase, setPhase] = useState<Phase>("writing");
  const [prompt, setPrompt] = useState(() =>
    quiz && !answerKey ? (quizContext?.savedInput ?? "") : "",
  );
  const [selected, setSelected] = useState<number[]>(() => {
    const saved = quizContext?.savedSelection ?? [];
    if (!isOrdering) return saved;
    // An answered Ordering Question reopens in the submitted order; an
    // unanswered one opens in its stable scrambled presentation order (#403).
    const optionIds = new Set(question.options.map((option) => option.id));
    const complete =
      saved.length === question.options.length &&
      saved.length > 0 &&
      saved.every((id) => optionIds.has(id)) &&
      new Set(saved).size === saved.length;
    return complete ? saved : question.options.map((option) => option.id);
  });
  const [savedSelection, setSavedSelection] = useState<number[]>(() => quizContext?.savedSelection ?? []);
  const [savedInput, setSavedInput] = useState<string | null>(() => quizContext?.savedInput ?? null);
  // Forwarded Materials (#409): the Single prompt's Attach to prompt selection.
  // A reopened saved answer hydrates its recorded forwarded ids so an
  // attachment-only change counts as a new answer.
  const [forwardedIds, setForwardedIds] = useState<string[]>(() =>
    quiz && !answerKey ? (quizContext?.savedForwardedIds ?? []) : [],
  );
  const [savedForwardedIds, setSavedForwardedIds] = useState<string[]>(() =>
    quizContext?.savedForwardedIds ?? [],
  );
  const [savedSessionId, setSavedSessionId] = useState<number | null>(() => quizContext?.savedSessionId ?? null);
  const [savedSessionStatus, setSavedSessionStatus] = useState<"active" | "finished" | null>(
    () => quizContext?.savedSessionStatus ?? null,
  );
  const initialCurrentFinished = useRef(quizContext?.savedSessionStatus === "finished");
  const [quizBusy, setQuizBusy] = useState(false);
  const [quizSubmitting, setQuizSubmitting] = useState(false);
  const [orderingTouched, setOrderingTouched] = useState(false);
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const [quizError, setQuizError] = useState<{ title: string; message: string } | null>(null);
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
  const resumeSession = quiz ? null : adapter.resume;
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
  }, [controller, quiz, resumeSession, router]);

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
      if (answerKey) {
        setError("The Session finished without a stored result");
        setPhase("error");
        return;
      }
      setScoringSeconds(0);
      setPhase("scoring");
    },
    [adapter, answerKey, router],
  );

  const toggleForwarded = useCallback((materialItemId: string) => {
    setForwardedIds((current) =>
      current.includes(materialItemId)
        ? current.filter((id) => id !== materialItemId)
        : [...current, materialItemId],
    );
  }, []);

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
        if (answerKey) {
          // An answer-key Question (Multiple choice or Ordering) runs through the
          // Session Engine: a persisted Session is started (or resumed), answered,
          // and finished. The ordered answer travels as selectedOptionIds.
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
          // Forwarded Materials travel by reference; the server validates them
          // against the pinned Question (#409).
          ...(forwardedIds.length > 0 ? { forwardedMaterialIds: forwardedIds } : {}),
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
    [adapter, answerKey, controller, forwardedIds, openSession, prompt, question.timeLimitSeconds, selected, settleFinished],
  );

  /**
   * Records the quiz answer that is not persisted yet. An unchanged saved answer
   * is a no-op (a stray live Session is finished); a changed answer starts a new
   * Session for the Question, sends the Turn and finishes it. The finish records
   * a pending Session record only — no score, answer key or judge runs before the
   * one Submit assessment.
   */
  const persistAnswer = useCallback(async (): Promise<void> => {
    if (!quiz || adapter.attempt === null) return;
    const selection = selected;
    const input = prompt;
    const forwarded = forwardedIds;
    // A Multiple choice selection compares as a set; an Ordering arrangement
    // compares as an ordered sequence, so a pure reorder is a changed answer
    // (#403). A Single prompt compares its text **and** forwarded Materials:
    // changing only the attachment is a new saved answer (#409).
    const unchanged =
      savedSessionId !== null &&
      (isOrdering
        ? sameOrderingOrder(savedSelection, selection)
        : isMc
          ? sameSelection(savedSelection, selection)
          : singlePromptAnswerUnchanged({
              savedInput,
              input,
              savedForwardedIds,
              forwardedIds: forwarded,
            }));
    if (unchanged) {
      if (savedSessionStatus === "active") {
        try {
          await controller.finish(savedSessionId);
        } catch {
          // A Session already settled on the server is still the saved answer.
        }
        setSavedSessionStatus("finished");
      }
      return;
    }
    // Skip rather than save (#420): an empty Multiple choice, an untouched
    // Ordering scramble, or an empty/below-minimum Single prompt leaves no Session
    // record and the Question unanswered (0 at Submit). A touched Ordering
    // arrangement and a valid Single prompt are saved.
    if (
      singleTurnQuizAnswerIsSkipped({
        isMultipleChoice: isMc,
        isOrdering,
        savedSessionId,
        selectionLength: selection.length,
        prompt: input,
        orderingTouched,
      })
    ) {
      return;
    }
    if (savedSessionId !== null && savedSessionStatus === "active") {
      try {
        await controller.finish(savedSessionId);
      } catch {
        // Replacing a live Session with the new answer still needs no old row.
      }
    }
    const started = await controller.start(question.key);
    await controller.sendTurn(
      started.id,
      answerKey
        ? { selectedOptionIds: selection, timeSpentMs: Math.max(0, Date.now() - startedAt.current) }
        : {
            examineeInput: input,
            timeSpentMs: Math.max(0, Date.now() - startedAt.current),
            ...(forwarded.length > 0 ? { forwardedMaterialIds: forwarded } : {}),
          },
    );
    await controller.finish(started.id);
    setSessionId(started.id);
    setSavedSessionId(started.id);
    if (answerKey) setSavedSelection(selection);
    else {
      setSavedInput(input);
      setSavedForwardedIds(forwarded);
    }
    setSavedSessionStatus("finished");
  }, [
    adapter.attempt,
    answerKey,
    controller,
    forwardedIds,
    isMc,
    isOrdering,
    orderingTouched,
    prompt,
    question.key,
    quiz,
    savedForwardedIds,
    savedInput,
    savedSelection,
    savedSessionId,
    savedSessionStatus,
    selected,
  ]);

  /** The quiz arrows: save the current answer (when needed), then move. */
  const navigateQuiz = useCallback(
    async (href: string) => {
      if (quizBusy) return;
      setQuizBusy(true);
      setQuizError(null);
      try {
        await persistAnswer();
        router.push(href);
      } catch (caught) {
        if (errorCode(caught) === "ATTEMPT_DEADLINE_PASSED") {
          if (adapter.attempt !== null) router.replace(adapter.attempt.reportHref);
          return;
        }
        setQuizError({
          title: "Your answer was not saved",
          message: caught instanceof Error ? caught.message : "Your answer could not be saved. Try again.",
        });
      } finally {
        setQuizBusy(false);
      }
    },
    [adapter.attempt, persistAnswer, quizBusy, router],
  );

  /** The quiz's one scoring submission: persist the current answer, then Submit. */
  const submitQuiz = useCallback(async () => {
    if (adapter.attempt === null || quizBusy || quizSubmitting) return;
    setQuizSubmitting(true);
    setQuizError(null);
    try {
      await persistAnswer();
      const data = await attemptRequest<{ reportHref?: string }>(
        `/api/employee/assessments/${adapter.attempt.assessmentId}/attempts/${adapter.attempt.attemptNumber}/submit`,
        { method: "POST", body: JSON.stringify({}) },
      );
      router.replace(
        typeof data.reportHref === "string" ? data.reportHref : adapter.attempt.reportHref,
      );
    } catch (caught) {
      if (errorCode(caught) === "ATTEMPT_DEADLINE_PASSED") {
        if (adapter.attempt !== null) router.replace(adapter.attempt.reportHref);
        return;
      }
      if (caught instanceof AttemptRequestError) {
        const deadlineReport = reportHrefFromError(caught);
        if (caught.code === "ATTEMPT_DEADLINE_PASSED" && deadlineReport) {
          router.replace(deadlineReport);
          return;
        }
        setQuizError({ title: "The assessment was not submitted", message: caught.message });
        return;
      }
      setQuizError({
        title: "The assessment was not submitted",
        message: caught instanceof Error ? caught.message : "The Assessment could not be submitted. Try again.",
      });
    } finally {
      setQuizSubmitting(false);
    }
  }, [adapter.attempt, persistAnswer, quizBusy, quizSubmitting, router]);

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
      : isOrdering
        ? adapter.mode === "preview"
          ? ORDERING_STAGES
          : adapter.mode === "attempt"
            ? ORDERING_ATTEMPT_STAGES
            : ORDERING_RECORD_STAGES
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
      : isOrdering && adapter.mode !== "preview"
        ? "Recording your order"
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
    if (quiz) setQuizError(null);
    if (multiSelect) {
      setSelected((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
    } else {
      setSelected([id]);
    }
  };

  /** Move one Ordering item to another position; the new order is the answer. */
  const moveOrderingItem = (from: number, to: number) => {
    if (phase !== "writing") return;
    if (from === to || from < 0 || to < 0 || from >= selected.length || to >= selected.length) return;
    if (quiz) {
      setQuizError(null);
      setOrderingTouched(true);
    }
    setSelected((current) => {
      if (from === to || from < 0 || to < 0 || from >= current.length || to >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  const writing = phase === "writing";
  // An Ordering arrangement is present as soon as the items are shown; an empty
  // list has nothing to submit.
  const hasAnswer = isOrdering
    ? question.options.length > 0 && selected.length === question.options.length
    : isMc
      ? selected.length > 0
      : prompt.trim().length >= 10;
  const canSubmit = hasAnswer;
  const submitReason = isOrdering
    ? SUBMIT_REASON_ORDERING
    : isMc
      ? SUBMIT_REASON_MC
      : SUBMIT_REASON_PROMPT;
  // The Ordering arrangement's text, in the current order (the ids alone are the
  // answer channel; the text is presentation from the scrambled payload).
  const selectedOrderingItems = isOrdering
    ? selected.map((id) => ({
        id,
        text: question.options.find((option) => option.id === id)?.text ?? "",
      }))
    : [];
  // Quiz: the current answer counts as answered when it is saved or the employee
  // has a saveable answer (Submit persists it first). A skipped Question stays
  // unanswered and counts 0 at Submit. The server-side state's questionsDone
  // already includes a Question answered before this page loaded; the current
  // Question adds one only when it was not counted.
  const quizCurrentAnswered =
    savedSessionStatus === "finished" ||
    (isOrdering ? orderingTouched : isMc ? selected.length > 0 : hasAnswer);
  const quizQuestionsDone = adapter.attempt?.questionsDone ?? 0;
  const quizUnanswered =
    adapter.attempt === null
      ? 0
      : quizUnansweredCount({
          questionTotal: adapter.attempt.questionTotal,
          questionsDone: quizQuestionsDone,
          currentQuestionAnswered: quizCurrentAnswered,
          currentQuestionAlreadyCounted: initialCurrentFinished.current,
        });
  // Next always advances when navigation is ready (#420); a non-empty Single
  // prompt below its 10-character minimum keeps the existing block.
  const quizNextBlockedByPrompt = !isMc && !isOrdering && quizPromptBlocksNavigation(prompt);
  const quizNextEnabled = writing && !quizBusy && !quizSubmitting && !quizNextBlockedByPrompt;
  const requestQuizSubmit = useCallback(() => {
    if (adapter.attempt === null || quizBusy || quizSubmitting) return;
    if (quizSubmitNeedsConfirmation(quizUnanswered)) {
      setSubmitDialogOpen(true);
      return;
    }
    void submitQuiz();
  }, [adapter.attempt, quizBusy, quizSubmitting, quizUnanswered, submitQuiz]);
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
          : isOrdering
            ? "Your order is saved with this Question; it is scored when you submit the assessment"
            : "Your answer is saved with this Question; it is scored when you submit the assessment"
        : adapter.mode === "direct"
          ? question.type === "open_ended"
            ? "The Agent Under Test runs your prompt"
            : isOrdering
              ? "Your order is saved with this Question; it is scored against the answer key"
              : "Your answer is saved with this Question"
          : isOrdering
            ? "Answer-key scoring is deterministic and synchronous · no agent or judge is involved"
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
        subline={singleTurnSubline(
          question.type === "multiple_choice"
            ? "multiple_choice"
            : question.type === "ordering"
              ? "ordering"
              : "open_ended",
          multiSelect,
        )}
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
          quiz ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={quizBusy || quizSubmitting}
              onClick={() => requestQuizSubmit()}
            >
              {quizSubmitting ? "Submitting…" : "Submit assessment"}
            </button>
          ) : writing ? (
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

      <SessionAttemptBand
        attempt={adapter.attempt}
        onNavigate={quiz ? (href) => void navigateQuiz(href) : undefined}
        nextEnabled={quiz ? quizNextEnabled : true}
      />

      <SessionContextFacts banner={banner} />

      <SessionWorkspace
        workspace={workspace}
        statement={question.statement}
        desiredAnswer={question.desiredAnswer}
        allowCopy={question.allowCopy}
        materialItems={materialItems}
        filesIn={false}
        imagesIn={false}
        // A Single prompt forwards by Forwardable plus the shown/clean/deployment
        // gates, without authoring Files In / Images In (#409). An answer-key
        // Question accepts no file inputs, so it offers no attach action.
        forwardingMode={answerKey ? "none" : "single_prompt"}
        forwardedIds={forwardedIds}
        onToggleForward={toggleForwarded}
      >
        <div className="chat-main" role="region" aria-label="Answer">
          {writing ? (
            isOrdering ? (
              <SingleTurnAnswerPanel
                title="Your order"
                meta="Drag the grip, or press Alt / Ctrl / Cmd + Arrow to move an item"
              >
                {refusalNotice}
                {quizError !== null ? (
                  <div role="alert" className="note note-danger mb-3">
                    <span className="note-title">{quizError.title}</span>
                    <p>{quizError.message}</p>
                  </div>
                ) : null}
                <OrderingAnswerList items={selectedOrderingItems} onMove={moveOrderingItem} />
                {quiz ? (
                  <>
                    <p className="helper faint mt-3">
                      Your order is saved when you move between questions; scoring happens once you submit
                      the assessment.
                    </p>
                    {quizBusy || quizSubmitting ? (
                      <p role="status" className="helper faint mt-2">
                        Saving your order…
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p className="helper faint mt-3">
                    Drag a grip to rearrange the items. Scoring is exact order against the answer key — no
                    agent or judge is involved.
                  </p>
                )}
              </SingleTurnAnswerPanel>
            ) : isMc ? (
              <SingleTurnAnswerPanel
                title="Your selection"
                meta={multiSelect ? "Select all that apply" : "Single-select"}
              >
                {refusalNotice}
                {quizError !== null ? (
                  <div role="alert" className="note note-danger mb-3">
                    <span className="note-title">{quizError.title}</span>
                    <p>{quizError.message}</p>
                  </div>
                ) : null}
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
                {quiz ? (
                  <>
                    <p className="helper faint mt-3">
                      Your answer is saved when you move between questions; scoring happens once you submit
                      the assessment.
                    </p>
                    {quizBusy || quizSubmitting ? (
                      <p role="status" className="helper faint mt-2">
                        Saving your answer…
                      </p>
                    ) : null}
                  </>
                ) : null}
              </SingleTurnAnswerPanel>
            ) : (
              <SingleTurnAnswerPanel
                title="Your prompt"
                footer={<span className="helper faint">{prompt.length} characters</span>}
              >
                {refusalNotice}
                {quizError !== null ? (
                  <div role="alert" className="note note-danger mb-3">
                    <span className="note-title">{quizError.title}</span>
                    <p>{quizError.message}</p>
                  </div>
                ) : null}
                {forwardedIds.length > 0 ? (
                  <div className="attached-row composer-attachments">
                    {forwardedIds.map((materialItemId) => {
                      const material = materialItems.find((candidate) => candidate.id === materialItemId);
                      const label = material?.title ?? materialItemId;
                      return (
                        <span key={`forwarded-${materialItemId}`} className="file-chip file-chip-forwarded">
                          <FileIcon aria-hidden="true" />
                          <span className="file-chip-name">Attached to prompt · {label}</span>
                          <button
                            type="button"
                            className="file-chip-remove"
                            aria-label={`Remove ${label} from the prompt`}
                            onClick={() => toggleForwarded(materialItemId)}
                          >
                            <CloseIcon aria-hidden="true" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                ) : null}
                <textarea
                  value={prompt}
                  onChange={(event) => {
                    setPrompt(event.target.value);
                    if (quiz) setQuizError(null);
                  }}
                  placeholder="Write the prompt you want the agent to follow…"
                  aria-label="Your prompt"
                  className="input h-auto min-h-[320px] flex-1 resize-y"
                  spellCheck={false}
                />
                {quiz ? (
                  <>
                    <p className="helper faint mt-3">
                      Your prompt is run and saved when you move between questions; judging starts once
                      you submit the assessment.
                    </p>
                    {quizBusy || quizSubmitting ? (
                      <p role="status" className="helper faint mt-2">
                        Running your prompt and saving the answer…
                      </p>
                    ) : null}
                  </>
                ) : null}
              </SingleTurnAnswerPanel>
            )
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
              <div>
                <div className="label">
                  {isOrdering ? "Submitted order" : isMc ? "Submitted selection" : "Submitted prompt"}
                </div>
                <pre className="mono-block max-h-[220px] scroll-thin">
                  {isOrdering
                    ? selected.length > 0
                      ? selectedOrderingItems
                          .map((item, index) => `${index + 1}. ${item.text}`)
                          .join("\n")
                      : "No arrangement submitted"
                    : isMc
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
        open={
          !quiz &&
          (phase === "finished" || phase === "scoring" || phase === "result") &&
          !handoffDismissed
        }
        onStay={dismissHandoff}
      />
      {quiz ? (
        <AttemptSubmitDialog
          open={submitDialogOpen}
          unansweredCount={quizUnanswered}
          submitting={quizSubmitting}
          onKeepWorking={() => setSubmitDialogOpen(false)}
          onConfirm={() => {
            setSubmitDialogOpen(false);
            void submitQuiz();
          }}
        />
      ) : null}
    </div>
  );
}
