"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import Link from "next/link";
import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";
import { MeasureCell, MeasureStrip, Stamp } from "@/components/ui";
import { SubmissionPanel } from "@/components/examinee/SubmissionPanel";
import { requestJson } from "@/lib/client-http";
import { formatBytes } from "@/lib/format";
import {
  activeTranscript,
  displacedTurnCount,
  recordedTurnCount,
  initialTranscriptState,
  reduceTranscript,
  type PendingTurnMode,
  type TranscriptEvent,
} from "@/lib/conversation-transcript";
import type { SessionEvent, SessionState, TurnInputEvidence } from "@/lib/engine/types";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import { MaterialList } from "./MaterialList";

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
  downloadUrl: string;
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
  /** The employee's home, linked from the finished state (Preview omits it). */
  homeHref?: string;
}

const EVENT_KINDS: SessionEvent["kind"][] = [
  "session_started",
  "user_prompt",
  "artifact_added",
  "skill_invoked",
  "model_request",
  "model_response",
  "tool_call",
  "tool_result",
  "artifact_created",
  "usage",
  "guardrail_verdict",
  "branch_created",
  "submission_updated",
  "judging_started",
  "judging_completed",
  "session_finished",
  "session_expired",
];

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safe / 60);
  return `${minutes}:${(safe % 60).toString().padStart(2, "0")}`;
}

export function ConversationRunner({
  question,
  materialItems,
  preview = false,
  resumeSessionId = null,
  homeHref,
}: Props) {
  const [state, dispatch] = useReducer(reduceTranscript, initialTranscriptState);
  const [composer, setComposer] = useState("");
  const [editTurnId, setEditTurnId] = useState<number | null>(null);
  // Files In / Images In (ADR-0031): uploaded but not yet sent, and Materials the
  // examinee forwarded by reference. Both clear after the Turn is recorded.
  const [pendingInputs, setPendingInputs] = useState<UploadedTurnInput[]>([]);
  const [forwardedIds, setForwardedIds] = useState<string[]>([]);
  const [uploadingInputs, setUploadingInputs] = useState(false);
  const inputFileRef = useRef<HTMLInputElement>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(question.timeLimitSeconds);
  const [starting, setStarting] = useState(true);
  const [startError, setStartError] = useState<string | null>(null);
  const streamRef = useRef<EventSource | null>(null);
  const startedRef = useRef(false);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const expiredRef = useRef(false);
  const startedAtRef = useRef<number>(Date.now());
  const statusRef = useRef<string>("active");
  statusRef.current = state.status;

  const transcript = useMemo(() => activeTranscript(state), [state]);
  const streaming = state.streaming;
  const terminal = state.status !== "active";
  const canCompose = state.sessionId !== null && state.status === "active" && !streaming && remainingSeconds > 0;
  const branching = state.capabilities.branching;
  const filesIn = state.capabilities.filesIn;
  const imagesIn = state.capabilities.imagesIn;
  const displaced = displacedTurnCount(state);
  const recordedTurns = recordedTurnCount(state);
  // Pending Turn inputs are shown in the composer, not as Session evidence; only
  // inputs linked to a recorded Turn are evidence.
  const evidenceArtifacts = state.artifacts.filter(
    (artifact) => !(artifact.kind === "turn_input" && artifact.turnId === null),
  );

  const loadSession = useCallback(
    async (sessionId: number): Promise<SessionState> => {
      const data = await requestJson<{ session: SessionState }>(`/api/sessions/${sessionId}`, {
        headers: { accept: "application/json" },
      });
      startedAtRef.current = Date.parse(data.session.startedAt);
      dispatch({ type: "session_loaded", session: data.session });
      if (data.session.status === "active") {
        const elapsed = (Date.now() - startedAtRef.current) / 1000;
        setRemainingSeconds(Math.max(0, question.timeLimitSeconds - elapsed));
      }
      return data.session;
    },
    [question.timeLimitSeconds],
  );

  const connectStream = useCallback(
    (sessionId: number, afterSeq: number) => {
      streamRef.current?.close();
      dispatch({ type: "connection", connection: "connecting" });
      const source = new EventSource(`/api/sessions/${sessionId}/events?after=${afterSeq}`);
      streamRef.current = source;
      source.onopen = () => dispatch({ type: "connection", connection: "live" });
      source.onerror = () => {
        // A terminal Session closes its stream; do not let EventSource retry it
        // forever. Otherwise EventSource reconnects with Last-Event-ID and the
        // reducer ignores replayed sequences, so a blip cannot corrupt the view.
        if (statusRef.current !== "active") {
          source.close();
          dispatch({ type: "connection", connection: "closed" });
          return;
        }
        dispatch({ type: "connection", connection: "reconnecting" });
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
      source.addEventListener("stream_error", (raw) => {
        const message = raw as MessageEvent<string>;
        dispatch({ type: "connection", connection: "reconnecting" });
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
          if (resumed.status === "active") connectStream(resumed.id, resumed.lastEventSeq);
          setTimeout(() => composerRef.current?.focus(), 0);
          return;
        }
        const started = await requestJson<{ session: SessionState }>("/api/sessions", {
          method: "POST",
          body: JSON.stringify({ questionKey: question.key }),
        });
        startedAtRef.current = Date.parse(started.session.startedAt);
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
      streamRef.current?.close();
    };
  }, [connectStream, loadSession, question.key, question.timeLimitSeconds, resumeSessionId]);

  // Countdown; at 0:00 fetch the Session once so the server's lazy expiry runs.
  useEffect(() => {
    if (!state.sessionId || state.status !== "active") return;
    const timer = setInterval(() => {
      setRemainingSeconds((current) => {
        const next = Math.max(0, current - 1);
        if (next === 0 && !expiredRef.current && state.sessionId) {
          expiredRef.current = true;
          void loadSession(state.sessionId).catch(() => undefined);
        }
        return next;
      });
    }, 1_000);
    return () => clearInterval(timer);
  }, [loadSession, state.sessionId, state.status]);

  // A finished/expired Session must not leave a reconnecting stream behind.
  useEffect(() => {
    if (state.status !== "active") {
      streamRef.current?.close();
      dispatch({ type: "connection", connection: "closed" });
    }
  }, [state.status]);

  // A pending Turn input is recorded evidence before it is sent, so a reload must
  // show it again instead of losing it: hydrate the composer from the Session read
  // model whenever it loads a Session or records a Turn.
  useEffect(() => {
    if (state.sessionId === null) return;
    const pending = state.artifacts.filter(
      (artifact) => artifact.kind === "turn_input" && artifact.turnId === null,
    );
    if (pending.length === 0) return;
    setPendingInputs((current) => {
      const byId = new Map(current.map((input) => [input.id, input]));
      for (const artifact of pending) {
        if (byId.has(artifact.id)) continue;
        byId.set(artifact.id, {
          id: artifact.id,
          filename: artifact.filename,
          mimeType: artifact.mimeType,
          sizeBytes: artifact.sizeBytes,
          extractedCharacterCount: artifact.extractedCharacterCount,
          downloadUrl: artifact.downloadUrl ?? "",
        });
      }
      return [...byId.values()];
    });
  }, [state.artifacts, state.sessionId]);

  // Keep the newest record in view as the transcript grows (the page scrolls; the
  // transcript is never a fixed-height pane).
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ block: "nearest" });
  }, [transcript.length, streaming]);

  const sendTurn = useCallback(
    async (mode: PendingTurnMode, targetTurnId: number | null) => {
      if (!state.sessionId) return;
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
        dispatch({ type: "turn_failed", message: failure.message, code: failure.code ?? null });
        setTimeout(() => composerRef.current?.focus(), 0);
      }
    },
    [composer, forwardedIds, pendingInputs, state.sessionId, state.turns],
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
        if (inputFileRef.current) inputFileRef.current.value = "";
      }
    },
    [state.sessionId],
  );

  const toggleForwarded = (materialItemId: string) => {
    setForwardedIds((current) =>
      current.includes(materialItemId)
        ? current.filter((id) => id !== materialItemId)
        : [...current, materialItemId],
    );
  };

  const beginEdit = (turnId: number, input: string) => {
    setEditTurnId(turnId);
    setComposer(input);
    dispatch({ type: "clear_error" });
    setTimeout(() => composerRef.current?.focus(), 0);
  };

  const cancelEdit = () => {
    setEditTurnId(null);
    setComposer("");
    setTimeout(() => composerRef.current?.focus(), 0);
  };

  const retryStream = () => {
    if (!state.sessionId) return;
    connectStream(state.sessionId, state.lastEventSeq);
  };

  return (
    <div className="space-y-4">
      <section className="plate" aria-label="Conversation session">
        <div className="plate-head flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="figure-ref">Session 01</div>
            <h2 className="section-title">{question.title}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <Stamp tone="measure" title="The Agent Under Test is configured by the platform, not by your prompt.">
                Standard harness · v{state.harnessVersion ?? "—"}
              </Stamp>
              <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
                {state.modelId ?? "model pending"}
              </span>
              {preview ? <Stamp tone="pending">Preview · not recorded as an Attempt</Stamp> : null}
              {state.hasBranched ? <Stamp tone="pending">Branched</Stamp> : null}
              {terminal ? <Stamp tone={state.status === "finished" ? "ready" : "danger"}>{state.status}</Stamp> : null}
            </div>
          </div>
        </div>
        <MeasureStrip>
          <MeasureCell
            label="Time remaining"
            value={
              <span className={remainingSeconds <= 60 && state.status === "active" ? "text-signal" : undefined}>
                {formatClock(remainingSeconds)}
              </span>
            }
            hint="Auto-expires at 0:00; recorded Turns stay as evidence."
          />
          <MeasureCell
            label="Turn"
            value={`${recordedTurns} / ${state.maxTurns}`}
            hint="Every recorded Turn counts, including Turns displaced by a branch. Cap from the Standard harness."
          />
          <MeasureCell label="Connection" value={state.connection} hint={`Event ${state.lastEventSeq} · resumable`} />
        </MeasureStrip>
        <div className="plate-body grid gap-4 xl:grid-cols-12">
          <div className="min-w-0 xl:col-span-4">
            <details className="note" open>
              <summary className="note-title cursor-pointer">Question materials</summary>
              <p className="mt-2 whitespace-pre-wrap text-[12.5px] leading-relaxed text-graphite">
                {question.statement}
              </p>
              <MaterialList
                items={materialItems}
                compact
                forwardable={filesIn}
                forwardedIds={forwardedIds}
                onToggleForward={toggleForwarded}
              />
              {question.desiredAnswer ? (
                <details className="mt-2 border border-rule bg-paper">
                  <summary className="disclosure px-3 py-2 text-[12px] font-medium text-graphite">
                    Desired answer (worked example)
                  </summary>
                  <div className="whitespace-pre-wrap border-t border-rule px-3 py-2.5 text-[12px] leading-relaxed text-muted">
                    {question.desiredAnswer}
                  </div>
                </details>
              ) : null}
            </details>
          </div>

          <div className="min-w-0 xl:col-span-8">
            {starting ? (
              <div className="border border-rule px-3.5 py-4" aria-live="polite">
                <div className="flex items-center gap-2 text-[13px] font-medium text-ink">
                  <span className="h-[6px] w-[6px] bg-measure pulse-mark" />
                  Opening the Session
                </div>
                <p className="mt-1 text-[12px] text-muted">The Standard harness is starting; no provider call yet.</p>
              </div>
            ) : startError ? (
              <div className="note note-danger">
                <span className="note-title">The Session could not start</span>
                <p>{startError}</p>
              </div>
            ) : (
              <>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="zone-label">Transcript</span>
                  <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
                    {state.connection === "live"
                      ? "live"
                      : state.connection === "reconnecting"
                        ? "reconnecting"
                        : state.connection}
                  </span>
                </div>
                {state.connection === "reconnecting" ? (
                  <div className="note note-warn mb-2" role="status">
                    <span className="note-title">Reconnecting</span>
                    The event stream dropped. The view resumes from Event {state.lastEventSeq}; recorded Turns are
                    never lost.{" "}
                    <button type="button" className="btn btn-secondary btn-sm ml-2" onClick={retryStream}>
                      Retry now
                    </button>
                  </div>
                ) : null}
                {state.hasBranched ? (
                  <div className="note mb-2">
                    <span className="note-title">Active path</span>
                    Showing the active path only — this is the transcript that will be assessed.{" "}
                    {displaced > 0
                      ? `${displaced} displaced Turn${displaced === 1 ? "" : "s"} remain in the Session evidence.`
                      : null}
                  </div>
                ) : null}
                {state.error ? (
                  <div className="note note-danger mb-2" role="alert">
                    <span className="note-title">That Turn was not recorded</span>
                    <p className="mb-2">{state.error.message}</p>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => dispatch({ type: "clear_error" })}>
                      Dismiss
                    </button>
                  </div>
                ) : null}
                {state.notices.length > 0 ? (
                  <div className="mb-2 space-y-1.5" role="status" aria-live="polite">
                    {state.notices.map((notice) => (
                      <div key={notice.seq} className={`note ${notice.outcome === "block" ? "note-danger" : "note-warn"}`}>
                        <span className="note-title">
                          {notice.rule === "egress_relevance"
                            ? "Source notice"
                            : notice.outcome === "block"
                              ? "Limit reached"
                              : "Budget warning"}
                        </span>
                        {notice.reason}
                      </div>
                    ))}
                  </div>
                ) : null}
                <div className="border border-rule" aria-live="polite">
                  {transcript.length === 0 && !streaming ? (
                    <p className="px-3.5 py-4 text-[12.5px] text-muted">
                      Send the first Turn. The agent is configured by the platform, so your message is a request to the
                      agent — not its system prompt.
                    </p>
                  ) : null}
                  {transcript.map((turn, index) => {
                    return (
                      <div key={turn.id} className="border-b border-rule px-3.5 py-3 last:border-b-0">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="font-mono text-[11px] uppercase tracking-[0.09em] text-measure">Examinee</span>
                          <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
                            Turn {index + 1}
                          </span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-ink">
                          {turn.examineeInput}
                        </p>
                        {turn.inputs.length > 0 ? (
                          <div className="mt-2 space-y-1.5 border border-rule bg-paper px-2.5 py-2">
                            <span className="zone-label">Sent to the Agent</span>
                            {turn.inputs.map((input, inputIndex) => {
                              const artifact =
                                input.artifactId !== null
                                  ? state.artifacts.find((candidate) => candidate.id === input.artifactId)
                                  : undefined;
                              // A forwarded Material has no Artifact of its own; the
                              // problem screen already resolves its signed Asset URL.
                              const materialItem =
                                input.materialItemId !== null
                                  ? materialItems.find((candidate) => candidate.id === input.materialItemId)
                                  : undefined;
                              const downloadUrl = artifact?.downloadUrl ?? materialItem?.downloadUrl;
                              return (
                                <div key={`${input.filename}:${inputIndex}`} className="flex flex-wrap items-center gap-2">
                                  {input.kind === "image" && downloadUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={downloadUrl}
                                      alt={input.filename}
                                      className="h-12 w-12 border border-rule object-cover"
                                    />
                                  ) : null}
                                  <span className="font-mono text-[11px] text-muted">
                                    {input.source === "material" ? "MATERIAL" : "ATTACHED"} · {input.filename} ·{" "}
                                    {input.mimeType} · {formatBytes(input.sizeBytes)}
                                    {input.extractedCharacterCount !== null
                                      ? ` · ${input.extractedCharacterCount.toLocaleString()} chars extracted`
                                      : ""}
                                  </span>
                                  {downloadUrl ? (
                                    <a
                                      className="font-mono text-[11px] uppercase tracking-[0.06em] text-measure underline decoration-measure/40 underline-offset-2"
                                      href={downloadUrl}
                                    >
                                      Download
                                    </a>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        ) : null}
                        {branching && state.status === "active" && !streaming ? (
                          <div className="mt-1.5 flex flex-wrap items-center gap-3 font-mono text-[11px] uppercase tracking-[0.06em]">
                            <button
                              type="button"
                              className="text-measure underline decoration-measure/40 underline-offset-[3px] hover:decoration-measure"
                              onClick={() => beginEdit(turn.id, turn.examineeInput ?? "")}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="text-measure underline decoration-measure/40 underline-offset-[3px] hover:decoration-measure"
                              onClick={() => void sendTurn("regenerate", turn.id)}
                            >
                              Regenerate
                            </button>
                            {state.hasBranched ? <span className="text-faint">Current path</span> : null}
                          </div>
                        ) : null}
                        <div className="mt-2 border-t border-rule pt-2">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="font-mono text-[11px] uppercase tracking-[0.09em] text-graphite">Agent</span>
                            {turn.tokens || turn.agentDurationMs !== null ? (
                              <span className="font-mono text-[11px] tabular-nums text-faint">
                                {turn.tokens ? `${turn.tokens.total.toLocaleString()} tok` : ""}
                                {turn.tokens && turn.agentDurationMs !== null ? " · " : ""}
                                {turn.agentDurationMs !== null ? `${(turn.agentDurationMs / 1000).toFixed(1)}s` : ""}
                              </span>
                            ) : null}
                          </div>
                          {turn.agentOutput ? (
                            <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed text-graphite">
                              {turn.agentOutput}
                            </p>
                          ) : (
                            <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
                              No reply recorded
                            </p>
                          )}
                          {turn.toolCalls.length > 0 ? (
                            <div className="mt-2 space-y-1 border-t border-rule pt-2">
                              {turn.toolCalls.map((call, callIndex) => (
                                <div
                                  key={`tool:${call.id ?? "call"}:${callIndex}`}
                                  className="pl-4 font-mono text-[11px] text-muted"
                                >
                                  TOOL · {call.name}
                                  {call.ok === false ? ` · failed${call.error ? `: ${call.error}` : ""}` : call.ok === true ? " · ok" : ""}
                                </div>
                              ))}
                            </div>
                          ) : null}
                          {turn.skillInvocations.length > 0 ? (
                            <div className="mt-2 space-y-1 border-t border-rule pt-2">
                              {turn.skillInvocations.map((invocation, invocationIndex) => (
                                <div
                                  key={`skill:${invocation.callId ?? "skill"}:${invocationIndex}`}
                                  className="pl-4 font-mono text-[11px] text-muted"
                                >
                                  SKILL · {invocation.skill}@{invocation.skillVersion} · {invocation.tool} ·{" "}
                                  {invocation.ok ? "ok" : `failed${invocation.error ? `: ${invocation.error}` : ""}`}
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                  {streaming ? (
                    <div className="border-t border-rule px-3.5 py-3" aria-live="polite">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="font-mono text-[11px] uppercase tracking-[0.09em] text-graphite">Agent</span>
                        <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-measure">Responding</span>
                      </div>
                      <div className="mt-2 h-[2px] w-full overflow-hidden bg-rule">
                        <div className="measure-sweep h-full bg-measure" />
                      </div>
                      <p className="mt-1.5 text-[12px] text-muted">
                        The Standard harness is working through your Turn. The reply appears here when it lands.
                      </p>
                    </div>
                  ) : null}
                  <div ref={transcriptEndRef} />
                </div>

                {evidenceArtifacts.length > 0 ? (
                  <div className="mt-3 border border-rule bg-paper px-3 py-2">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="zone-label">Session evidence · Artifacts</span>
                      <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
                        {evidenceArtifacts.length}
                      </span>
                    </div>
                    <div className="mt-1.5 space-y-1">
                      {evidenceArtifacts.map((artifact) => (
                        <div
                          key={artifact.id}
                          className="flex flex-wrap items-center justify-between gap-2 pl-4 font-mono text-[11px] text-muted"
                        >
                          <span>
                            {artifact.kind === "generated"
                              ? "GENERATED"
                              : artifact.kind === "turn_input"
                                ? "TURN INPUT"
                                : "ARTIFACT"}{" "}
                            · {artifact.filename} ·{" "}
                            {artifact.mimeType} · {artifact.sizeBytes.toLocaleString()} B · {artifact.scanStatus}
                            {artifact.turnId !== null ? ` · Turn ${artifact.turnId}` : ""}
                          </span>
                          {artifact.downloadUrl ? (
                            <a className="text-measure underline decoration-measure/40 underline-offset-2" href={artifact.downloadUrl}>
                              Download
                            </a>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {terminal ? (
                  <div className="note mt-3">
                    <span className="note-title">Session {state.status}</span>
                    {state.status === "expired"
                      ? "The time limit was reached; recorded Turns are preserved as Session evidence."
                      : "This Conversation is closed; the transcript is read-only."}
                    {state.sessionId !== null ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Link href={`/evidence/${state.sessionId}`} className="btn btn-secondary btn-sm">
                          View evidence
                        </Link>
                        {homeHref ? (
                          <Link href={homeHref} className="btn btn-primary btn-sm">
                            Back to Ready Questions
                          </Link>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <form
                    className="sticky bottom-0 z-10 -mx-4 mt-3 border-t border-rule bg-plate px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:static sm:mx-0 sm:border-t-0 sm:px-0 sm:pb-0 sm:pt-0"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void sendTurn(editTurnId === null ? "append" : "edit", editTurnId);
                    }}
                  >
                    {editTurnId !== null ? (
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border border-measure bg-measure-tint px-3 py-2">
                        <span className="text-[12px] text-graphite">
                          Editing an earlier Turn. Sending creates a new branch and moves the active path; later Turns
                          stay in the evidence.
                        </span>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={cancelEdit}>
                          Cancel edit
                        </button>
                      </div>
                    ) : null}
                    {filesIn ? (
                      <div className="mb-2 space-y-2">
                        <input
                          ref={inputFileRef}
                          type="file"
                          multiple
                          className="sr-only"
                          accept={
                            imagesIn
                              ? ".pdf,.docx,.xlsx,.csv,.tsv,.txt,.md,.json,.png,.jpg,.jpeg"
                              : ".pdf,.docx,.xlsx,.csv,.tsv,.txt,.md,.json"
                          }
                          onChange={(event) => {
                            const list = Array.from(event.target.files ?? []);
                            void uploadTurnInputs(list);
                          }}
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={!canCompose || uploadingInputs}
                            onClick={() => inputFileRef.current?.click()}
                          >
                            {uploadingInputs ? "Uploading…" : "Attach file"}
                          </button>
                          <span className="hint">
                            Documents are extracted to text for the Agent; images reach a vision-capable model
                            natively. Uploaded files are recorded Turn evidence and count toward this Turn&apos;s file
                            cap, so they are sent with your next Turn. A forwarded Material is referenced, never
                            re-uploaded.
                          </span>
                        </div>
                        {pendingInputs.length > 0 || forwardedIds.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {pendingInputs.map((pending) => (
                              <span
                                key={`pending-${pending.id}`}
                                className="inline-flex items-center gap-1.5 border border-rule bg-paper px-2 py-1 font-mono text-[11px] text-graphite"
                              >
                                {pending.mimeType.startsWith("image/") ? "IMAGE" : "FILE"} · {pending.filename}
                              </span>
                            ))}
                            {forwardedIds.map((materialItemId) => {
                              const item = materialItems.find((candidate) => candidate.id === materialItemId);
                              return (
                                <span
                                  key={`forwarded-${materialItemId}`}
                                  className="inline-flex items-center gap-1.5 border border-measure bg-measure-tint px-2 py-1 font-mono text-[11px] text-graphite"
                                >
                                  {item?.previewUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={item.previewUrl}
                                      alt={item.filename ?? item.title}
                                      className="h-7 w-7 border border-rule object-cover"
                                    />
                                  ) : null}
                                  FORWARDED · {item?.title ?? materialItemId}
                                  <button
                                    type="button"
                                    className="text-faint hover:text-ink"
                                    aria-label={`Stop forwarding ${item?.title ?? materialItemId}`}
                                    onClick={() => toggleForwarded(materialItemId)}
                                  >
                                    ×
                                  </button>
                                </span>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    <AutoGrowTextarea
                      ref={composerRef}
                      value={composer}
                      onValueChange={setComposer}
                      disabled={!canCompose}
                      placeholder={
                        canCompose
                          ? editTurnId === null
                            ? filesIn
                              ? "Write your next Turn, or send files on their own…"
                              : "Write your next Turn…"
                            : "Revise this Turn and resend…"
                          : streaming
                            ? "Wait for the agent to finish this Turn…"
                            : "This Session is closed."
                      }
                      aria-label="Your next Turn"
                      className="input min-h-[88px] resize-y text-[13px] leading-relaxed"
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          if (
                            canCompose &&
                            (composer.trim().length > 0 || pendingInputs.length > 0 || forwardedIds.length > 0)
                          ) {
                            void sendTurn(editTurnId === null ? "append" : "edit", editTurnId);
                          }
                        }
                      }}
                    />
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] uppercase tracking-[0.07em] text-faint">
                        {composer.length.toLocaleString()} chars · ≈{Math.ceil(composer.length / 4).toLocaleString()} tokens
                        {" · Enter sends, Shift+Enter newlines"}
                      </span>
                      <button
                        type="submit"
                        className="btn btn-primary"
                        disabled={
                          !canCompose ||
                          (composer.trim().length === 0 && pendingInputs.length === 0 && forwardedIds.length === 0)
                        }
                      >
                        {editTurnId === null ? "Send Turn" : "Resend as branch"}
                      </button>
                    </div>
                  </form>
                )}
                {state.sessionId !== null ? (
                  <SubmissionPanel
                    key={state.sessionId}
                    sessionId={state.sessionId}
                    status={state.status}
                    submission={state.submission}
                    artifacts={state.artifacts}
                    hasTurns={transcript.length > 0}
                    preview={preview}
                    onFinished={(session) => dispatch({ type: "session_loaded", session })}
                  />
                ) : null}
                <p className="mt-2 text-[11px] leading-relaxed text-faint">
                  The Standard harness is fixed for this Question: system prompt, model and limits are set by the
                  platform and recorded in this Session&apos;s evidence. Only the active path is assessed.
                </p>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
