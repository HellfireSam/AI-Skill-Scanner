"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChatComposer } from "@/components/examinee/ChatComposer";
import { ChatSessionHeader } from "@/components/examinee/ChatSessionHeader";
import { ChatTranscript } from "@/components/examinee/ChatTranscript";
import { SubmitConversationCard } from "@/components/examinee/SubmitConversationCard";
import { AlertIcon, InfoIcon } from "@/components/icons";
import { chatHasTurns, projectChat } from "@/lib/chat-view-model";
import {
  CONVERSATION_STREAM_EVENT_KINDS,
  initialTranscriptState,
  reduceTranscript,
  type PendingTurnMode,
  type TranscriptEvent,
} from "@/lib/conversation-transcript";
import type { SessionState } from "@/lib/engine/types";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import { sessionTokenUsage } from "@/lib/session-limits";
import { AttemptQuestionComplete } from "@/components/assessment-attempt/AttemptQuestionComplete";
import { AttemptSubmitDialog } from "@/components/assessment-attempt/AttemptSubmitDialog";
import {
  AttemptRequestError,
  attemptRequest,
  reportHrefFromError,
} from "@/components/assessment-attempt/attempt-client";
import { useAttemptClock } from "@/components/assessment-attempt/attempt-clock";
import {
  conversationFinishHref,
  newTurnClientRequestId,
  opensMaterialsInitially,
  quizSubmitNeedsConfirmation,
  quizUnansweredCount,
  sessionTimeActive,
  skipsSubmitConfirmation,
  type DeliveryAdapter,
  type SessionRunnerController,
  type UploadedTurnInput,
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

const EVENT_KINDS = CONVERSATION_STREAM_EVENT_KINDS;

/** Reconnect delays: capped exponential backoff, silent until it keeps failing. */
const RECONNECT_BASE_MS = 400;
const RECONNECT_MAX_MS = 10_000;
/** Real failures before the surface admits the connection is a problem. */
const RECONNECT_NOTICE_AFTER = 3;

/** The machine-readable error code a Session request failed with, when present. */
function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : undefined;
}

function reconnectDelay(attempt: number): number {
  return Math.min(RECONNECT_BASE_MS * 2 ** Math.min(attempt - 1, 5), RECONNECT_MAX_MS);
}

/**
 * The Conversation Session surface (#353).
 *
 * One implementation for every delivery mode: the delivery adapter carries the
 * start payload, resume, Attempt clock/handoff, finish routing and Preview
 * disclosure, and the controller owns the Session API. This surface owns the
 * transcript, Event-stream recovery, composer, pending Turn inputs, Stop and
 * Submission confirmation.
 */
export function ConversationSurface({
  question,
  materialItems,
  adapter,
  controller,
  contextBanner,
}: {
  question: SessionRunnerQuestion;
  materialItems: ExamineeMaterialItem[];
  adapter: DeliveryAdapter;
  controller: SessionRunnerController;
  contextBanner: ContextBanner | null;
}) {
  const router = useRouter();
  // Every Attempt is the single-Submit quiz journey (#372/#377): the band arrows
  // save the current Conversation on the way out and the header's one Submit
  // assessment is the only scoring action. There is no per-Question Submit
  // conversation and no Question-finished handoff overlay.
  const quiz = adapter.mode === "attempt" && adapter.attempt?.quiz === true;
  const [state, dispatch] = useReducer(reduceTranscript, initialTranscriptState);
  const initialCurrentFinished = useRef(quiz && adapter.attempt?.savedSessionStatus === "finished");
  const [quizBusy, setQuizBusy] = useState(false);
  const [quizSubmitting, setQuizSubmitting] = useState(false);
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const [quizError, setQuizError] = useState<{ title: string; message: string } | null>(null);
  const [composer, setComposer] = useState("");
  const [editTurnId, setEditTurnId] = useState<number | null>(null);
  // Files In / Images In (ADR-0031): uploaded but not yet sent, and Materials the
  // examinee forwarded by reference. Both clear after the Turn is recorded.
  const [pendingInputs, setPendingInputs] = useState<UploadedTurnInput[]>([]);
  const [forwardedIds, setForwardedIds] = useState<string[]>([]);
  const [uploadingInputs, setUploadingInputs] = useState(false);
  // A pending Turn input is a recorded Artifact with no delete route: dismissing
  // it drops it from the next Turn without claiming the bytes were erased, and the
  // dismissal survives a Session re-read.
  const [dismissedInputIds, setDismissedInputIds] = useState<number[]>([]);
  const [remainingSeconds, setRemainingSeconds] = useState(question.timeLimitSeconds);
  const [starting, setStarting] = useState(true);
  const [startError, setStartError] = useState<string | null>(null);
  // The finished-Question handoff overlay can be dismissed to review this
  // Question; it never navigates back to a previous Question.
  const [handoffDismissed, setHandoffDismissed] = useState(false);
  const dismissHandoff = useCallback(() => setHandoffDismissed(true), []);
  // In the Attempt journey the session header carries the one Assessment clock.
  const attemptRemaining = useAttemptClock(adapter.attempt);
  const displayedRemaining = attemptRemaining ?? remainingSeconds;
  const workspace = useSessionWorkspace({
    materialItems,
    openMaterialsInitially: opensMaterialsInitially(adapter),
    briefSplitKey: "pfe.split.conversation-brief-v2",
    answerSplitKey: "pfe.split.conversation-chat-v2",
    answerLabel: "Chat column width",
  });
  const [finishError, setFinishError] = useState<string | null>(null);
  const [connectionNotice, setConnectionNotice] = useState<string | null>(null);
  const streamRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failuresRef = useRef(0);
  const lastSeqRef = useRef(0);
  const startedRef = useRef(false);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  /** The client request id of the Turn currently generating, for the Stop call. */
  const activeClientRequestIdRef = useRef<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const expiredRef = useRef(false);
  const startedAtRef = useRef<number>(Date.now());
  const statusRef = useRef<string>("active");
  statusRef.current = state.status;
  const preview = adapter.preview !== null;
  const previewWarning = adapter.preview?.warning ?? null;
  const resumeSessionId = adapter.resume?.sessionId ?? null;
  const attempt = adapter.attempt;

  const streaming = state.streaming;
  const terminal = state.status !== "active";
  const canCompose =
    state.sessionId !== null &&
    state.status === "active" &&
    (!sessionTimeActive(adapter) || displayedRemaining > 0) &&
    !starting;
  // The composer stays editable while a Turn is in flight so the examinee can draft
  // the next message; only sending (and attachments/edit/regenerate) are gated.
  const composing = !canCompose;
  const branching = state.capabilities.branching;
  const filesIn = state.capabilities.filesIn;
  const imagesIn = state.capabilities.imagesIn;
  // The header's used/limit state derives from the same pure seam the engine
  // enforces with (ADR-0043), so the two can never disagree.
  const tokenUsage = sessionTokenUsage(state.tokensUsed, state.tokenLimit);

  // A pending Turn input is recorded evidence before it is sent, so a reload must
  // show it again instead of losing it: hydrate the composer from the Session read
  // model whenever it loads a Session or records a Turn.
  const hydratePendingInputs = useCallback(
    (session: SessionState): void => {
      const pending = session.artifacts.filter(
        (artifact) => artifact.kind === "turn_input" && artifact.turnId === null,
      );
      setPendingInputs((current) => {
        const byId = new Map(current.map((input) => [input.id, input]));
        for (const artifact of pending) {
          if (byId.has(artifact.id) || dismissedInputIds.includes(artifact.id)) continue;
          byId.set(artifact.id, {
            id: artifact.id,
            filename: artifact.filename,
            mimeType: artifact.mimeType,
            sizeBytes: artifact.sizeBytes,
            extractedCharacterCount: artifact.extractedCharacterCount,
          });
        }
        return [...byId.values()];
      });
    },
    [dismissedInputIds],
  );

  const loadSession = useCallback(
    async (sessionId: number): Promise<SessionState> => {
      const session = await controller.resume(sessionId);
      startedAtRef.current = Date.parse(session.startedAt);
      // Seed the resume watermark from the Session read; only the Stream advances
      // it afterwards (never a Turn POST response — the stream owns the watermark).
      lastSeqRef.current = Math.max(lastSeqRef.current, session.lastEventSeq);
      dispatch({ type: "session_loaded", session });
      hydratePendingInputs(session);
      if (session.status === "active") {
        const elapsed = (Date.now() - startedAtRef.current) / 1000;
        setRemainingSeconds(Math.max(0, question.timeLimitSeconds - elapsed));
      }
      return session;
    },
    [controller, hydratePendingInputs, question.timeLimitSeconds],
  );

  /**
   * Tail the Session's Event stream.
   *
   * A planned 55-second rotation arrives as a `stream_end` sentinel and is
   * resumed immediately with no visible state change; only repeated real
   * failures surface an inline system message. The newest sequence is always the
   * reconnect watermark, so a rotation never replays the log.
   */
  const connectStream = useCallback(
    (sessionId: number, afterSeq: number) => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      streamRef.current?.close();
      const source = new EventSource(`/api/sessions/${sessionId}/events?after=${afterSeq}`);
      streamRef.current = source;
      source.onopen = () => {
        failuresRef.current = 0;
        setConnectionNotice(null);
      };
      source.onerror = () => {
        source.close();
        if (statusRef.current !== "active") return;
        failuresRef.current += 1;
        if (failuresRef.current >= RECONNECT_NOTICE_AFTER) {
          setConnectionNotice(
            "The live connection failed. The transcript resumes from the last recorded Turn; anything new may be delayed.",
          );
        }
        // Manual, capped backoff: the surface stays quiet through a rotation or a
        // brief blip and only speaks up when the connection actually keeps failing.
        if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = setTimeout(() => {
          connectStream(sessionId, lastSeqRef.current);
        }, reconnectDelay(failuresRef.current));
      };
      for (const kind of EVENT_KINDS) {
        source.addEventListener(kind, (raw) => {
          const message = raw as MessageEvent<string>;
          try {
            const payload = JSON.parse(message.data) as {
              seq?: number;
              kind?: string;
              payload?: Record<string, unknown>;
              createdAt?: string;
            };
            if (typeof payload.seq !== "number" || typeof payload.kind !== "string") return;
            lastSeqRef.current = Math.max(lastSeqRef.current, payload.seq);
            dispatch({
              type: "event",
              event: {
                seq: payload.seq,
                kind: payload.kind as TranscriptEvent["kind"],
                payload: payload.payload ?? {},
              },
            });
          } catch {
            // A malformed frame is ignored; the next reconnect replays from the
            // last good sequence number.
          }
        });
      }
      source.addEventListener("stream_end", (raw) => {
        const message = raw as MessageEvent<string>;
        source.onerror = null;
        source.close();
        let reason: string | null = null;
        let lastSeq = lastSeqRef.current;
        try {
          const payload = JSON.parse(message.data) as { reason?: unknown; lastSeq?: unknown };
          if (typeof payload.reason === "string") reason = payload.reason;
          if (typeof payload.lastSeq === "number") lastSeq = Math.max(lastSeq, payload.lastSeq);
        } catch {
          // A malformed sentinel falls back to a normal resume.
        }
        lastSeqRef.current = lastSeq;
        if (reason === "terminal" || statusRef.current !== "active") {
          setConnectionNotice(null);
          return;
        }
        connectStream(sessionId, lastSeq);
      });
      source.addEventListener("stream_error", (raw) => {
        const message = raw as MessageEvent<string>;
        try {
          const payload = JSON.parse(message.data) as { error?: string };
          if (payload.error) dispatch({ type: "turn_failed", message: payload.error, code: "STREAM_ERROR" });
        } catch {
          dispatch({ type: "turn_failed", message: "The live event stream failed; reconnecting." });
        }
      });
    },
    [],
  );

  // Start the Session once (or resume an existing one), then tail the Event stream
  // from its watermark. The started ref absorbs React Strict Mode's double effect
  // invocation so the surface never opens two Sessions in development.
  useEffect(() => {
    const start = async () => {
      if (startedRef.current) return;
      startedRef.current = true;
      try {
        if (resumeSessionId !== null) {
          const resumed = await loadSession(resumeSessionId);
          setStarting(false);
          // A Session that expired while the tab was closed is terminal: show the
          // outcome (abandoned or Attempt) instead of opening a stream that closes.
          if (resumed.status === "active") connectStream(resumed.id, lastSeqRef.current);
          setTimeout(() => composerRef.current?.focus(), 0);
          return;
        }
        const started = await controller.start(question.key);
        startedAtRef.current = Date.parse(started.startedAt);
        lastSeqRef.current = started.lastEventSeq;
        dispatch({ type: "session_loaded", session: started });
        const elapsed = (Date.now() - startedAtRef.current) / 1000;
        setRemainingSeconds(Math.max(0, question.timeLimitSeconds - elapsed));
        setStarting(false);
        connectStream(started.id, started.lastEventSeq);
        setTimeout(() => composerRef.current?.focus(), 0);
      } catch (error) {
        startedRef.current = false;
        setStartError((error as Error).message);
        setStarting(false);
      }
    };
    void start();
    return () => {
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      streamRef.current?.close();
    };
  }, [connectStream, controller, loadSession, question.key, question.timeLimitSeconds, resumeSessionId]);

  // Countdown; at 0:00 fetch the Session once so the server's lazy expiry runs.
  // An Assessment Preview shows its limit for reference only and never enforces
  // it, so the timer and the lazy-expiry read apply only where the Session's own
  // time is tracked.
  useEffect(() => {
    if (!sessionTimeActive(adapter) || !state.sessionId || state.status !== "active") return;
    const timer = setInterval(() => {
      setRemainingSeconds((current) => Math.max(0, current - 1));
    }, 1_000);
    return () => clearInterval(timer);
  }, [adapter, state.sessionId, state.status]);

  useEffect(() => {
    if (!sessionTimeActive(adapter)) return;
    if (remainingSeconds > 0 || expiredRef.current || state.sessionId === null || state.status !== "active") return;
    expiredRef.current = true;
    void loadSession(state.sessionId).catch(() => undefined);
  }, [adapter, loadSession, remainingSeconds, state.sessionId, state.status]);

  // A finished/expired Session must not leave a reconnecting stream behind, and
  // the delivery decides where it goes: the direct employee Conversation returns
  // to the employee home, an admin Question preview opens the Session report, and
  // the Attempt journey / Assessment preview stay on the surface (#343, #346).
  useEffect(() => {
    if (state.status === "active") return;
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    streamRef.current?.close();
    setConnectionNotice(null);
    if (state.status !== "finished" && state.status !== "expired") return;
    const href = conversationFinishHref(adapter.finish("conversation"), state.sessionId);
    if (href !== null) router.replace(href);
  }, [adapter, router, state.sessionId, state.status]);

  const sendTurn = useCallback(
    async (mode: PendingTurnMode, targetTurnId: number | null) => {
      if (!state.sessionId || state.status !== "active" || state.streaming) return;
      if (mode !== "append" && !branching) return;
      const target = targetTurnId === null ? null : state.turns[targetTurnId];
      const input = mode === "regenerate" ? (target?.examineeInput ?? "").trim() : composer.trim();
      // Files In lets a Turn carry only files: the typed text may be empty when
      // at least one uploaded input or forwarded Material is waiting.
      const attachmentIds = pendingInputs.map((pending) => pending.id);
      const forwardedMaterialIds = forwardedIds;
      if (input.length === 0 && attachmentIds.length === 0 && forwardedMaterialIds.length === 0) return;
      const clientRequestId = newTurnClientRequestId();
      activeClientRequestIdRef.current = clientRequestId;
      dispatch({ type: "turn_started", clientRequestId, input, mode, targetTurnId });
      setComposer("");
      setEditTurnId(null);
      try {
        const data = await controller.sendTurn(state.sessionId, {
          examineeInput: input,
          clientRequestId,
          mode,
          ...(mode === "edit" && targetTurnId !== null ? { editTurnId: targetTurnId } : {}),
          ...(mode === "regenerate" && targetTurnId !== null ? { regenerateTurnId: targetTurnId } : {}),
          ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
          ...(forwardedMaterialIds.length > 0 ? { forwardedMaterialIds } : {}),
        });
        dispatch({ type: "turn_succeeded", session: data.session });
        setPendingInputs([]);
        setForwardedIds([]);
        setTimeout(() => composerRef.current?.focus(), 0);
      } catch (error) {
        const failure = error as Error & { code?: string };
        if (failure.code === "GUARDRAIL_BLOCKED" || failure.code === "TURN_INTERRUPTED") {
          // The refusal/interruption is retained Session evidence (a flagged prompt
          // and its one notice). Refresh the read model so it renders even when the
          // SSE frame is late or the stream is down (#108/#113); the reducer clears
          // the streaming state and never shows the generic Turn-failure notice.
          try {
            await loadSession(state.sessionId);
            activeClientRequestIdRef.current = null;
            setStopping(false);
          } catch {
            dispatch({ type: "turn_failed", message: failure.message, code: failure.code });
          }
        } else {
          dispatch({ type: "turn_failed", message: failure.message, code: failure.code ?? null });
        }
        setTimeout(() => composerRef.current?.focus(), 0);
      }
    },
    [branching, composer, controller, forwardedIds, loadSession, pendingInputs, state.sessionId, state.status, state.streaming, state.turns],
  );

  const uploadTurnInputs = useCallback(
    async (files: File[]) => {
      if (!state.sessionId || files.length === 0) return;
      setUploadingInputs(true);
      try {
        for (const file of files) {
          const artifacts = await controller.uploadTurnInput(state.sessionId, file);
          const uploaded = artifacts[0];
          if (uploaded) setPendingInputs((current) => [...current, uploaded]);
        }
      } catch (error) {
        const failure = error as Error & { code?: string };
        dispatch({ type: "turn_failed", message: failure.message, code: failure.code ?? null });
      } finally {
        setUploadingInputs(false);
      }
    },
    [controller, state.sessionId],
  );

  const dismissPendingInput = useCallback((artifactId: number) => {
    setPendingInputs((current) => current.filter((input) => input.id !== artifactId));
    setDismissedInputIds((current) => (current.includes(artifactId) ? current : [...current, artifactId]));
  }, []);

  const toggleForwarded = useCallback((materialItemId: string) => {
    setForwardedIds((current) =>
      current.includes(materialItemId)
        ? current.filter((id) => id !== materialItemId)
        : [...current, materialItemId],
    );
  }, []);

  const beginEdit = useCallback(
    (turnId: number, input: string) => {
      setEditTurnId(turnId);
      setComposer(input);
      dispatch({ type: "clear_error" });
      setTimeout(() => composerRef.current?.focus(), 0);
    },
    [],
  );

  const cancelEdit = useCallback(() => {
    setEditTurnId(null);
    setComposer("");
    setTimeout(() => composerRef.current?.focus(), 0);
  }, []);

  const regenerate = useCallback(
    (turnId: number) => {
      void sendTurn("regenerate", turnId);
    },
    [sendTurn],
  );

  const send = useCallback(() => {
    void sendTurn(editTurnId === null ? "append" : "edit", editTurnId);
  }, [editTurnId, sendTurn]);

  /**
   * Stops the running Turn (#108). The interrupt route aborts the in-flight model
   * run; the Turn POST then settles as "interrupted" and the recorded attempt lands
   * in the transcript and evidence. The drafted next message stays in the composer.
   */
  const stopTurn = useCallback(async () => {
    if (!state.sessionId || !state.streaming || stopping) return;
    setStopping(true);
    try {
      const interrupted = await controller.interrupt(state.sessionId, activeClientRequestIdRef.current);
      // Nothing was running (the reply landed first): let the examinee try again
      // rather than leaving the control stuck on "Stopping…".
      if (!interrupted) setStopping(false);
    } catch {
      // A Stop that arrives just after the reply landed is a no-op; the stream
      // still settles the working state, so there is nothing to surface here.
      setStopping(false);
    }
  }, [controller, state.sessionId, state.streaming, stopping]);

  // Clear the Stop state once the Turn has settled for any reason.
  useEffect(() => {
    if (!streaming) {
      setStopping(false);
      activeClientRequestIdRef.current = null;
    }
  }, [streaming]);

  const canSend =
    !composing &&
    !streaming &&
    state.sessionId !== null &&
    (composer.trim().length > 0 || pendingInputs.length > 0 || forwardedIds.length > 0);

  const items = useMemo(
    () =>
      projectChat(state, {
        preview,
        materials: materialItems,
        previewWarning,
        connectionNotice,
        finishError,
      }),
    [connectionNotice, finishError, materialItems, preview, previewWarning, state],
  );
  // The Submit conversation action confirms exactly the Submission the engine will
  // compose at finish: the final Active-Path reply plus generated Artifacts.
  const activePath = useMemo(
    () =>
      state.activePathTurnIds
        .map((turnId) => state.turns[turnId])
        .filter((turn): turn is NonNullable<typeof turn> => turn !== undefined)
        .map((turn) => ({ id: turn.id, agentOutput: turn.agentOutput })),
    [state.activePathTurnIds, state.turns],
  );
  const finishActiveSession = useCallback(async (): Promise<SessionState> => {
    if (state.sessionId === null) throw new Error("There is no Session to finish.");
    return controller.finish(state.sessionId);
  }, [controller, state.sessionId]);

  const hasTurns = Object.keys(state.turns).length > 0;
  // A Conversation Question is answered when it holds a saved Conversation (or an
  // open one with at least one Turn); a zero-Turn Conversation is a skip (#420)
  // and counts as unanswered (0 at Submit). The current Question counts only when
  // it was not already counted in the state's questionsDone.
  const quizCurrentAnswered =
    state.status === "finished" ||
    state.status === "expired" ||
    (state.status === "active" && hasTurns);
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
  const quizNavigationReady = !starting && !streaming && startError === null;
  // Next always advances when navigation is ready (#420), including a zero-Turn
  // Conversation skip; starting, streaming or busy keeps the arrows inert.
  const quizNextEnabled = quizNavigationReady && !quizBusy && !quizSubmitting;
  const quizSubmitReady = !starting && !streaming;

  /**
   * Records the open Conversation before the employee moves or submits: a
   * Conversation with at least one Turn is finished (composing its Submission
   * and a pending Session record, with no judge or score yet); an empty Session
   * or an already-finished Conversation needs no write.
   */
  const persistConversation = useCallback(async (): Promise<void> => {
    if (!quiz) return;
    if (state.status === "finished" || state.status === "expired") return;
    if (state.sessionId === null) return;
    if (Object.keys(state.turns).length === 0) return;
    const finished = await controller.finish(state.sessionId);
    dispatch({ type: "session_loaded", session: finished });
  }, [controller, quiz, state.sessionId, state.status, state.turns]);

  /** The quiz arrows: save the open Conversation (when it has Turns), then move. */
  const navigateQuiz = useCallback(
    async (href: string) => {
      if (quizBusy || starting || streaming) return;
      setQuizBusy(true);
      setQuizError(null);
      try {
        await persistConversation();
        router.push(href);
      } catch (caught) {
        if (errorCode(caught) === "ATTEMPT_DEADLINE_PASSED") {
          if (adapter.attempt !== null) router.replace(adapter.attempt.reportHref);
          return;
        }
        setQuizError({
          title: "Your conversation was not saved",
          message:
            caught instanceof Error ? caught.message : "Your conversation could not be saved. Try again.",
        });
      } finally {
        setQuizBusy(false);
      }
    },
    [adapter.attempt, persistConversation, quizBusy, router, starting, streaming],
  );

  /** The one scoring submission: finish the open Conversation, then Submit. */
  const submitQuiz = useCallback(async () => {
    if (adapter.attempt === null || quizBusy || quizSubmitting || starting || streaming) return;
    setQuizSubmitting(true);
    setQuizError(null);
    try {
      await persistConversation();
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
        message:
          caught instanceof Error ? caught.message : "The Assessment could not be submitted. Try again.",
      });
    } finally {
      setQuizSubmitting(false);
    }
  }, [adapter.attempt, persistConversation, quizBusy, quizSubmitting, router, starting, streaming]);
  const requestQuizSubmit = useCallback(() => {
    if (adapter.attempt === null || quizBusy || quizSubmitting || !quizSubmitReady) return;
    if (quizSubmitNeedsConfirmation(quizUnanswered)) {
      setSubmitDialogOpen(true);
      return;
    }
    void submitQuiz();
  }, [adapter.attempt, quizBusy, quizSubmitting, quizSubmitReady, quizUnanswered, submitQuiz]);
  const empty = state.status === "active" && !chatHasTurns(items) && !streaming && !starting && startError === null;
  const showTranscript = !starting && startError === null;

  return (
    <div className="focus-root">
      <ChatSessionHeader
        title={question.title}
        modelId={state.modelId}
        startedAt={state.startedAt}
        tokenUsage={tokenUsage}
        status={state.status}
        remainingSeconds={displayedRemaining}
        backHref={adapter.backHref}
        backLabel={adapter.backLabel}
        exitHref={adapter.exitHref}
        showTime={sessionTimeActive(adapter)}
        onOpenRail={workspace.openRail}
        railOpen={workspace.railOpen}
        materialsOpen={workspace.viewerOpen}
        onOpenMaterials={workspace.onOpenMaterials}
        submitAction={
          quiz ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!quizSubmitReady || quizBusy || quizSubmitting}
              onClick={() => requestQuizSubmit()}
            >
              {quizSubmitting ? "Submitting…" : "Submit assessment"}
            </button>
          ) : state.sessionId !== null && state.status === "active" ? (
            <SubmitConversationCard
              key={state.sessionId}
              activePath={activePath}
              artifacts={state.artifacts}
              onFinish={finishActiveSession}
              onFinished={(session) => dispatch({ type: "session_loaded", session })}
              onFinishError={setFinishError}
              skipConfirmation={skipsSubmitConfirmation(adapter)}
            />
          ) : undefined
        }
      />

      <SessionAttemptBand
        attempt={attempt}
        onNavigate={quiz && quizNavigationReady ? (href) => void navigateQuiz(href) : undefined}
        nextEnabled={quiz ? quizNextEnabled : true}
      />

      {attempt !== null && !quiz && (state.status === "finished" || state.status === "expired") ? (
        <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-hairline bg-band px-4 py-2 text-[12px] text-muted">
          <span className="micro faint">
            {attempt.nextQuestionHref === null ? "All Questions finished" : "Question finished"}
          </span>
          <AttemptQuestionComplete attempt={attempt} />
        </div>
      ) : null}

      <SessionContextFacts banner={contextBanner} />

      <SessionWorkspace
        workspace={workspace}
        statement={question.statement}
        desiredAnswer={question.desiredAnswer}
        allowCopy={question.allowCopy}
        materialItems={materialItems}
        filesIn={filesIn}
        imagesIn={imagesIn}
        forwardedIds={forwardedIds}
        onToggleForward={toggleForwarded}
      >
        <div className="chat-main">
          {quiz && quizError !== null ? (
            <div
              role="alert"
              className="note note-danger m-3 flex-none"
            >
              <span className="note-title">{quizError.title}</span>
              <p>{quizError.message}</p>
            </div>
          ) : null}
          {quiz && (quizBusy || quizSubmitting) ? (
            <div role="status" className="helper m-3 flex-none faint">
              Saving your conversation…
            </div>
          ) : null}
          {starting ? (
            <div className="transcript">
              <div className="transcript-inner">
                <div className="system" role="status">
                  <InfoIcon aria-hidden="true" />
                  <div>
                    <strong>Opening the Session.</strong> The Standard harness is starting; no provider call yet.
                  </div>
                </div>
              </div>
            </div>
          ) : startError ? (
            <div className="transcript">
              <div className="transcript-inner">
                <div className="system system-error" role="alert">
                  <AlertIcon aria-hidden="true" />
                  <div>
                    <strong>The Session could not start.</strong> {startError}
                    <div className="system-actions">
                      <Link className="btn btn-secondary btn-sm" href={adapter.exitHref ?? adapter.backHref}>
                        Back
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              {showTranscript ? (
                <ChatTranscript
                  items={items}
                  empty={empty}
                  onEdit={beginEdit}
                  onRegenerate={regenerate}
                  onDismissError={() => dispatch({ type: "clear_error" })}
                />
              ) : null}
              <ChatComposer
                value={composer}
                onValueChange={setComposer}
                onSend={send}
                textareaRef={composerRef}
                disabled={composing}
                streaming={streaming}
                terminal={terminal}
                canSend={canSend}
                editMode={editTurnId !== null}
                onCancelEdit={cancelEdit}
                filesIn={filesIn}
                imagesIn={imagesIn}
                uploading={uploadingInputs}
                onAttachFiles={(files) => void uploadTurnInputs(files)}
                pendingInputs={pendingInputs}
                onDismissPendingInput={dismissPendingInput}
                forwardedIds={forwardedIds}
                materials={materialItems}
                onToggleForward={toggleForwarded}
                onStop={() => void stopTurn()}
                stopping={stopping}
              />
            </>
          )}
        </div>
      </SessionWorkspace>
      <SessionAttemptHandoff
        attempt={attempt}
        open={!quiz && (state.status === "finished" || state.status === "expired") && !handoffDismissed}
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
