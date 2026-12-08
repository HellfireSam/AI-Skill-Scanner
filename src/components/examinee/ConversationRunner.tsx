"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChatComposer } from "./ChatComposer";
import { ChatRail } from "./ChatRail";
import { ChatSessionHeader } from "./ChatSessionHeader";
import { ChatTranscript } from "./ChatTranscript";
import { SubmitConversationCard } from "./SubmitConversationCard";
import { SplitterHandle, useResizableSplit } from "@/components/SplitPane";
import { AlertIcon, InfoIcon } from "@/components/icons";
import { requestJson } from "@/lib/client-http";
import { chatHasTurns, projectChat } from "@/lib/chat-view-model";
import {
  CONVERSATION_STREAM_EVENT_KINDS,
  activeTranscript,
  initialTranscriptState,
  reduceTranscript,
  type PendingTurnMode,
  type TranscriptEvent,
} from "@/lib/conversation-transcript";
import type { SessionEvent, SessionState } from "@/lib/engine/types";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import { sessionTokenUsage } from "@/lib/session-limits";

interface ClientConversationQuestion {
  key: string;
  title: string;
  statement: string;
  desiredAnswer: string;
  timeLimitSeconds: number;
}

/** A file uploaded through the Turn-input route, waiting to be sent with a Turn. */
interface UploadedTurnInput {
  id: number;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  extractedCharacterCount: number | null;
}

interface Props {
  question: ClientConversationQuestion;
  materialItems: ExamineeMaterialItem[];
  /** Preview runs are flagged in the header and never become Attempts. */
  preview?: boolean;
  /**
   * An active Session to resume instead of opening a new one: the Employee View
   * passes this after a refresh, a dropped connection or a deployment so the
   * transcript is re-read and the Event stream resumes from its watermark.
   */
  resumeSessionId?: number | null;
  /** Admin Preview only: why a not-ready Conversation may still be previewed. */
  previewWarning?: string | null;
  /** Where the header's back link points; the focus shell has no app navigation. */
  backHref?: string;
  backLabel?: string;
  /** Where Exit goes — the admin Question log or the employee home. */
  exitHref?: string;
}

const EVENT_KINDS = CONVERSATION_STREAM_EVENT_KINDS;


/** Reconnect delays: capped exponential backoff, silent until it keeps failing. */
const RECONNECT_BASE_MS = 400;
const RECONNECT_MAX_MS = 10_000;
/** Real failures before the surface admits the connection is a problem. */
const RECONNECT_NOTICE_AFTER = 3;

function reconnectDelay(attempt: number): number {
  return Math.min(RECONNECT_BASE_MS * 2 ** Math.min(attempt - 1, 5), RECONNECT_MAX_MS);
}

export function ConversationRunner({
  question,
  materialItems,
  preview = false,
  resumeSessionId = null,
  previewWarning = null,
  backHref = "/employee",
  backLabel = "Employee home",
  exitHref,
}: Props) {
  const router = useRouter();
  const [state, dispatch] = useReducer(reduceTranscript, initialTranscriptState);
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
  const [railOpen, setRailOpen] = useState(false);
  // The case-file rail is a reading preference measured in pixels: 336px is the
  // designed default, and the width is restored per surface on reload.
  const railSplit = useResizableSplit({
    storageKey: "pfe.split.conversation-rail",
    defaultValue: 336,
    min: 240,
    max: 480,
    unit: "pixels",
    step: 16,
    label: "Case-file rail width",
    cssVariable: "--rail-width",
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

  const transcriptLength = activeTranscript(state).length;
  const streaming = state.streaming;
  const terminal = state.status !== "active";
  const canCompose = state.sessionId !== null && state.status === "active" && remainingSeconds > 0 && !starting;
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
      const data = await requestJson<{ session: SessionState }>(`/api/sessions/${sessionId}`, {
        headers: { accept: "application/json" },
      });
      startedAtRef.current = Date.parse(data.session.startedAt);
      // Seed the resume watermark from the Session read; only the Stream advances
      // it afterwards (never a Turn POST response — the stream owns the watermark).
      lastSeqRef.current = Math.max(lastSeqRef.current, data.session.lastEventSeq);
      dispatch({ type: "session_loaded", session: data.session });
      hydratePendingInputs(data.session);
      if (data.session.status === "active") {
        const elapsed = (Date.now() - startedAtRef.current) / 1000;
        setRemainingSeconds(Math.max(0, question.timeLimitSeconds - elapsed));
      }
      return data.session;
    },
    [hydratePendingInputs, question.timeLimitSeconds],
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
        const started = await requestJson<{ session: SessionState }>("/api/sessions", {
          method: "POST",
          body: JSON.stringify({ questionKey: question.key }),
        });
        startedAtRef.current = Date.parse(started.session.startedAt);
        lastSeqRef.current = started.session.lastEventSeq;
        dispatch({ type: "session_loaded", session: started.session });
        const elapsed = (Date.now() - startedAtRef.current) / 1000;
        setRemainingSeconds(Math.max(0, question.timeLimitSeconds - elapsed));
        setStarting(false);
        connectStream(started.session.id, started.session.lastEventSeq);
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
  }, [connectStream, loadSession, question.key, question.timeLimitSeconds, resumeSessionId]);

  // Countdown; at 0:00 fetch the Session once so the server's lazy expiry runs.
  useEffect(() => {
    if (!state.sessionId || state.status !== "active") return;
    const timer = setInterval(() => {
      setRemainingSeconds((current) => Math.max(0, current - 1));
    }, 1_000);
    return () => clearInterval(timer);
  }, [state.sessionId, state.status]);

  useEffect(() => {
    if (remainingSeconds > 0 || expiredRef.current || state.sessionId === null || state.status !== "active") return;
    expiredRef.current = true;
    void loadSession(state.sessionId).catch(() => undefined);
  }, [loadSession, remainingSeconds, state.sessionId, state.status]);

  // A finished/expired Session must not leave a reconnecting stream behind, and
  // its chat address redirects straight to the Session report instead of showing
  // an intermediate submitted screen (#177). An abandoned Session has no report
  // (the report route treats it as missing), so it keeps its inline notice.
  useEffect(() => {
    if (state.status === "active") return;
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    streamRef.current?.close();
    setConnectionNotice(null);
    if (state.sessionId !== null && (state.status === "finished" || state.status === "expired")) {
      router.replace(`/sessions/${state.sessionId}`);
    }
  }, [router, state.sessionId, state.status]);

  // Close the mobile brief sheet with Escape, like any other disclosure.
  useEffect(() => {
    if (!railOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setRailOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [railOpen]);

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
      const clientRequestId =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `turn-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      activeClientRequestIdRef.current = clientRequestId;
      dispatch({ type: "turn_started", clientRequestId, input, mode, targetTurnId });
      setComposer("");
      setEditTurnId(null);
      try {
        const data = await requestJson<{ session: SessionState }>(`/api/sessions/${state.sessionId}/turns`, {
          method: "POST",
          body: JSON.stringify({
            examineeInput: input,
            clientRequestId,
            ...(mode === "edit" && targetTurnId !== null ? { editTurnId: targetTurnId } : {}),
            ...(mode === "regenerate" && targetTurnId !== null ? { regenerateTurnId: targetTurnId } : {}),
            ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
            ...(forwardedMaterialIds.length > 0 ? { forwardedMaterialIds } : {}),
          }),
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
    [branching, composer, forwardedIds, loadSession, pendingInputs, state.sessionId, state.status, state.streaming, state.turns],
  );

  const uploadTurnInputs = useCallback(
    async (files: File[]) => {
      if (!state.sessionId || files.length === 0) return;
      setUploadingInputs(true);
      try {
        for (const file of files) {
          const form = new FormData();
          form.append("file", file);
          const data = await requestJson<{ artifacts: UploadedTurnInput[] }>(
            `/api/sessions/${state.sessionId}/turn-inputs`,
            { method: "POST", body: form },
          );
          const uploaded = data.artifacts[0];
          if (uploaded) setPendingInputs((current) => [...current, uploaded]);
        }
      } catch (error) {
        const failure = error as Error & { code?: string };
        dispatch({ type: "turn_failed", message: failure.message, code: failure.code ?? null });
      } finally {
        setUploadingInputs(false);
      }
    },
    [state.sessionId],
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
      const data = await requestJson<{ interrupted: boolean }>(`/api/sessions/${state.sessionId}/interrupt`, {
        method: "POST",
        body: JSON.stringify({ clientRequestId: activeClientRequestIdRef.current }),
      });
      // Nothing was running (the reply landed first): let the examinee try again
      // rather than leaving the control stuck on "Stopping…".
      if (!data.interrupted) setStopping(false);
    } catch {
      // A Stop that arrives just after the reply landed is a no-op; the stream
      // still settles the working state, so there is nothing to surface here.
      setStopping(false);
    }
  }, [state.sessionId, state.streaming, stopping]);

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
  const empty = state.status === "active" && !chatHasTurns(items) && !streaming && !starting && startError === null;
  const showTranscript = !starting && startError === null;

  return (
    <div className="focus-root">
      <ChatSessionHeader
        title={question.title}
        modelId={state.modelId}
        startedAt={state.startedAt}
        tokenUsage={tokenUsage}
        preview={preview}
        status={state.status}
        remainingSeconds={remainingSeconds}
        backHref={backHref}
        backLabel={backLabel}
        exitHref={exitHref ?? backHref}
        onOpenRail={() => setRailOpen(true)}
        railOpen={railOpen}
        submitAction={
          state.sessionId !== null && state.status === "active" ? (
            <SubmitConversationCard
              key={state.sessionId}
              sessionId={state.sessionId}
              activePath={activePath}
              artifacts={state.artifacts}
              onFinished={(session) => dispatch({ type: "session_loaded", session })}
              onFinishError={setFinishError}
            />
          ) : undefined
        }
      />

      <div className="chat-shell" {...railSplit.containerProps}>
        <ChatRail
          statement={question.statement}
          desiredAnswer={question.desiredAnswer}
          materials={materialItems}
          forwardable={filesIn}
          forwardedIds={forwardedIds}
          onToggleForward={toggleForwarded}
          open={railOpen}
          onClose={() => setRailOpen(false)}
        />

        <SplitterHandle split={railSplit} className="chat-rail-handle" />

        <div className="chat-main">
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
                      <Link className="btn btn-secondary btn-sm" href={exitHref ?? backHref}>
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
      </div>
    </div>
  );
}
