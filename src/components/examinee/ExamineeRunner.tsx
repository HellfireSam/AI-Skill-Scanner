"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { EvaluationResult, QuestionType } from "@/lib/types";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import { EvaluationResultView } from "@/components/EvaluationResultView";
import { SplitterHandle, useResizableSplit } from "@/components/SplitPane";
import { ChatRail } from "./ChatRail";
import { ChatSessionHeader } from "./ChatSessionHeader";
import { MaterialViewer } from "./MaterialViewer";
import { SingleTurnAnswerPanel } from "./SingleTurnAnswerPanel";
import { singleTurnSubline } from "@/lib/chat-view-model";
import { AttemptQuestionComplete } from "@/components/assessment-attempt/AttemptQuestionComplete";
import { AttemptQuestionHandoff } from "@/components/assessment-attempt/AttemptHandoff";
import { AttemptShellBar } from "@/components/assessment-attempt/AttemptShellBar";
import { useAttemptClock } from "@/components/assessment-attempt/attempt-clock";
import type { AttemptRunnerContext } from "@/components/assessment-attempt/attempt-context";
import {
  BRIEF_DEFAULT_WIDTH,
  BRIEF_MAX_WIDTH,
  BRIEF_MIN_WIDTH,
  CHAT_DEFAULT_WIDTH,
  CHAT_MAX_WIDTH,
  CHAT_MIN_WIDTH,
  EMPTY_MATERIAL_TABS,
  activateMaterialTab,
  closeMaterialTab,
  initialMaterialTabState,
  moveMaterialTab,
  openMaterialTab,
  workspaceColumns,
  type MaterialTabState,
} from "@/lib/material-workspace";

interface ClientQuestion {
  key: string;
  title: string;
  type: QuestionType;
  statement: string;
  desiredAnswer: string;
  timeLimitSeconds: number;
  options: { id: number; label: string; text: string }[];
}

/** The take surface's context facts above the workspace (#336). */
interface ContextBanner {
  /** What the facts are about: Assessment, Question, Preview… */
  label: string;
  /** The facts in reading order; each renders as its own part, never one sentence. */
  parts: string[];
}

interface Props {
  question: ClientQuestion;
  materialItems: ExamineeMaterialItem[];
  multiSelect: boolean;
  /** Admin Preview Run: preview Sessions never become Attempts. */
  preview?: boolean;
  /**
   * An active Session to resume instead of opening a new one: the Employee View
   * passes this after a refresh, a dropped connection or a deployment so the
   * original Session (and its remaining time) is reused, never duplicated.
   */
  resumeSession?: { sessionId: number; startedAt: string } | null;
  /** The employee's home, linked from the finished state (Preview omits it). */
  homeHref?: string;
  /** Where the header's back link points; the focus shell has no app navigation. */
  backHref?: string;
  backLabel?: string;
  /**
   * The context line above the workspace: the published Assessment's name,
   * version, Attempt policy and scoring, plus the attempt/resume label, or a
   * direct Question's attempt and time-limit facts. Null renders no banner.
   */
  contextBanner?: ContextBanner | null;
  /**
   * The published Assessment this Session is delivered under (#336): the start
   * body carries it so the engine freezes the version's weights and Attempt
   * policy. Null for a direct Session and every Preview.
   */
  assessmentId?: number | null;
  /**
   * The Attempt journey context (#343): the Session starts inside the named
   * Attempt, the shell bar owns the one Assessment clock, and finishing a
   * Question offers the next Question or Submit assessment instead of a
   * per-Question report. Null for direct delivery and Preview Runs.
   */
  attempt?: AttemptRunnerContext | null;
}

function initialRemaining(
  timeLimitSeconds: number,
  resumeSession: Props["resumeSession"],
): number {
  if (!resumeSession) return timeLimitSeconds;
  const elapsedSeconds = (Date.now() - Date.parse(resumeSession.startedAt)) / 1000;
  return Math.max(0, timeLimitSeconds - elapsedSeconds);
}

type Phase = "writing" | "running" | "scoring" | "result" | "error" | "closed";

/** The subset of the engine Session read model this preview surface consumes. */
interface SessionOutcomePayload {
  id?: number;
  result: EvaluationResult | null;
  judgeStatus?: "pending" | "completed" | "failed" | null;
  judgeError?: string | null;
  attempt?: { status: "scored" | "scoring" | "failed"; error?: string | null } | null;
}

/** A failed Session request keeps the API's machine code for the refusal UI. */
class SessionRequestError extends Error {
  readonly code: string | null;
  constructor(message: string, code: string | null) {
    super(message);
    this.name = "SessionRequestError";
    this.code = code;
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string; code?: string } &
    Record<string, unknown>;
  if (!response.ok || data.ok !== true) {
    throw new SessionRequestError(
      typeof data.error === "string" ? data.error : "The request failed",
      typeof data.code === "string" ? data.code : null,
    );
  }
  return data as T;
}

const MC_STAGES = [
  {
    at: 0,
    label: "Scoring your selection",
    detail: "Answer-key scoring is deterministic and synchronous — no agent or judge is involved",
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

export function ExamineeRunner({
  question,
  materialItems,
  multiSelect,
  preview = false,
  resumeSession = null,
  homeHref,
  backHref = "/employee",
  backLabel = "Employee home",
  contextBanner = null,
  assessmentId = null,
  attempt = null,
}: Props) {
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
    initialRemaining(question.timeLimitSeconds, resumeSession),
  );
  const [runSeconds, setRunSeconds] = useState(0);
  const [scoringSeconds, setScoringSeconds] = useState(0);
  const [sessionId, setSessionId] = useState<number | null>(resumeSession?.sessionId ?? null);
  const startedAt = useRef<number>(resumeSession ? Date.parse(resumeSession.startedAt) : Date.now());
  const submittedRef = useRef(false);
  const stateRef = useRef({ prompt, selected, phase });
  stateRef.current = { prompt, selected, phase };
  // Narrow screens: the rail and the viewer become full-screen sheets opened from
  // the header's Brief and Materials controls (#286).
  const [railOpen, setRailOpen] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  // The open material tabs are a client-only Session preference: the Attempt
  // journey starts with the Materials viewer closed (T-20261214-006), while the
  // admin preview keeps opening the first shown material. Nothing is written
  // anywhere.
  const [tabState, setTabState] = useState<MaterialTabState>(() =>
    attempt === null ? initialMaterialTabState(materialItems) : EMPTY_MATERIAL_TABS,
  );
  // The finished-Question handoff overlay can be dismissed to review this
  // Question; it never navigates back to a previous Question.
  const [handoffDismissed, setHandoffDismissed] = useState(false);
  const dismissHandoff = useCallback(() => setHandoffDismissed(true), []);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [shellWidth, setShellWidth] = useState(0);
  const [narrow, setNarrow] = useState(false);
  // The same two reading widths the Conversation workspace uses: the brief is
  // 340px (280–480) and the answer column 520px (420–720), growing from the right.
  const briefSplit = useResizableSplit({
    storageKey: "pfe.split.single-turn-brief-v2",
    defaultValue: BRIEF_DEFAULT_WIDTH,
    min: BRIEF_MIN_WIDTH,
    max: BRIEF_MAX_WIDTH,
    unit: "pixels",
    step: 8,
    label: "Brief rail width",
    cssVariable: "--rail-width",
    containerRef: shellRef,
  });
  const answerSplit = useResizableSplit({
    storageKey: "pfe.split.single-turn-answer-v2",
    defaultValue: CHAT_DEFAULT_WIDTH,
    min: CHAT_MIN_WIDTH,
    max: CHAT_MAX_WIDTH,
    unit: "pixels",
    step: 8,
    label: "Answer column width",
    cssVariable: "--chat-width",
    anchor: "end",
    containerRef: shellRef,
  });
  const submitReasonId = useId();
  // In the Attempt journey the session header carries the one Assessment clock.
  const attemptRemaining = useAttemptClock(attempt);

  /** Reuses the resumed Session when the Employee View passed one, else starts a fresh one. */
  const openSession = useCallback(async (): Promise<number> => {
    if (sessionId !== null) return sessionId;
    const started = await postJson<{ session: { id: number } }>("/api/sessions", {
      questionKey: question.key,
      ...(assessmentId === null ? {} : { assessmentId }),
      ...(attempt === null ? {} : { attempt: attempt.attemptNumber }),
    });
    setSessionId(started.session.id);
    return started.session.id;
  }, [question.key, sessionId, assessmentId, attempt]);

  // Resume recovery. A single-turn Session holds at most one Turn, so a reload
  // that lands after the Turn was recorded but before Finish must finish the
  // stored Turn rather than ask for a resubmission (which the Turn cap would
  // refuse, stranding the work until expiry). A Session that closed while the tab
  // was away shows its outcome instead of a stale composer.
  const recoveredRef = useRef(false);
  useEffect(() => {
    if (!resumeSession || recoveredRef.current) return;
    recoveredRef.current = true;
    const recover = async () => {
      const response = await fetch(`/api/sessions/${resumeSession.sessionId}`, {
        headers: { accept: "application/json" },
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        session?: {
          id: number;
          status: string;
          turns: unknown[];
          result: EvaluationResult | null;
          attempt: { status: string } | null;
        };
      };
      if (!response.ok || payload.ok !== true || !payload.session) return;
      const session = payload.session;
      submittedRef.current = true;
      if (session.result) {
        setResult(session.result);
        setPhase("result");
        return;
      }
      if (session.status !== "active") {
        if (session.attempt?.status === "scoring") {
          setSessionId(session.id);
          setScoringSeconds(0);
          setPhase("scoring");
          return;
        }
        setError(
          session.status === "abandoned"
            ? "That Session reached its time limit before a Turn was recorded, so it used no attempt. You can start again"
            : "That Session has already closed; its record is in your Attempts",
        );
        setPhase("closed");
        return;
      }
      if (session.turns.length > 0) {
        // The Turn is already recorded: finish it instead of supplying it again.
        setSessionId(session.id);
        setPhase("running");
        const finished = await postJson<{ session: SessionOutcomePayload }>(
          `/api/sessions/${session.id}/finish`,
          {},
        );
        if (finished.session.result) {
          setResult(finished.session.result);
          setPhase("result");
          return;
        }
        setScoringSeconds(0);
        setPhase("scoring");
      }
    };
    void recover().catch((caught) => {
      setError((caught as Error).message);
      setPhase("error");
    });
  }, [resumeSession]);

  const submit = useCallback(
    async (auto = false) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setRefusal(null);
      setPhase("running");
      setRunSeconds(0);
      const measuredTimeSpentMs = auto
        ? question.timeLimitSeconds * 1000
        : Math.min(Date.now() - startedAt.current, question.timeLimitSeconds * 1000);
      try {
        const activeSessionId = await openSession();
        if (isMc) {
          // Multiple Choice runs through the Session Engine: a persisted Session is
          // started (or resumed), answered, and finished.
          await postJson<unknown>(`/api/sessions/${activeSessionId}/turns`, {
            selectedOptionIds: selected,
            timeSpentMs: measuredTimeSpentMs,
          });
          const finished = await postJson<{ session: SessionOutcomePayload }>(
            `/api/sessions/${activeSessionId}/finish`,
            {},
          );
          const scored = finished.session.result;
          if (!scored) {
            setError("The Session finished without a stored result");
            setPhase("error");
            return;
          }
          setResult(scored);
          setPhase("result");
          return;
        }
        // Open-Ended Prompt runs through the Session Engine too: the Turn records
        // the Agent Under Test runs, finish enqueues judging, and the result view
        // polls until the judge result lands (no Python in the request path).
        await postJson<unknown>(`/api/sessions/${activeSessionId}/turns`, {
          examineeInput: prompt,
          timeSpentMs: measuredTimeSpentMs,
        });
        const finished = await postJson<{ session: SessionOutcomePayload }>(
          `/api/sessions/${activeSessionId}/finish`,
          {},
        );
        if (finished.session.result) {
          setResult(finished.session.result);
          setPhase("result");
          return;
        }
        setScoringSeconds(0);
        setPhase("scoring");
      } catch (caught) {
        // A blocked submission is refused before the agent runs (#270): no Turn and
        // no Attempt, and the editor reopens with the examinee's text intact.
        if (caught instanceof SessionRequestError && caught.code === "GUARDRAIL_BLOCKED") {
          submittedRef.current = false;
          setRunSeconds(0);
          setRefusal(caught.message);
          setPhase("writing");
          return;
        }
        setError((caught as Error).message);
        setPhase("error");
      }
    },
    [isMc, openSession, prompt, question.timeLimitSeconds, selected],
  );

  // Countdown while writing; auto-submit at zero. In the Attempt journey the one
  // Assessment clock lives in the Attempt shell bar and expiry is server-driven
  // (#343), so a Question Session never auto-submits its Turn on its own.
  useEffect(() => {
    if (phase !== "writing" || attempt !== null) return;
    const interval = setInterval(() => {
      const elapsedSeconds = (Date.now() - startedAt.current) / 1000;
      const left = Math.max(0, question.timeLimitSeconds - elapsedSeconds);
      setRemaining(left);
      if (left <= 0) {
        void submit(true);
      }
    }, 250);
    return () => clearInterval(interval);
  }, [phase, question.timeLimitSeconds, submit, attempt]);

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

  // Poll the Session until judging lands (or terminally fails). The Attempt is in
  // `scoring`; no values are fabricated while waiting.
  useEffect(() => {
    if (phase !== "scoring" || sessionId === null) return;
    let cancelled = false;
    const poll = async (): Promise<void> => {
      try {
        const response = await fetch(`/api/sessions/${sessionId}`);
        const data = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          session?: SessionOutcomePayload;
        };
        if (!response.ok || data.ok !== true || !data.session) return;
        const session = data.session;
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
  }, [phase, sessionId]);

  // At ≤1100px the answer column owns the width and the brief/viewer are sheets,
  // so the desktop grid columns must not be applied inline. A layout effect so a
  // narrow first paint never flashes the desktop grid.
  useLayoutEffect(() => {
    const query = window.matchMedia("(max-width: 1100px)");
    const update = (): void => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  // The workspace's seven grid tracks are explicit pixel lengths so the 200ms
  // three-to-two-column collapse is one animatable grid transition. Measure the
  // shell once it exists and whenever the viewport (or a stored width) changes.
  useLayoutEffect(() => {
    const element = shellRef.current;
    if (!element) return;
    const measure = (): void => setShellWidth(element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [narrow]);

  // Close either narrow sheet with Escape, like any other disclosure.
  useEffect(() => {
    if (!railOpen && !viewerOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      setRailOpen(false);
      setViewerOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [railOpen, viewerOpen]);

  const materialIds = useMemo(() => new Set(materialItems.map((material) => material.id)), [materialItems]);
  const openTabs = useMemo(
    () => tabState.tabs.filter((id) => materialIds.has(id)),
    [materialIds, tabState.tabs],
  );
  const activeMaterialId =
    tabState.activeId !== null && openTabs.includes(tabState.activeId) ? tabState.activeId : (openTabs[0] ?? null);
  // No material open: the centre column and its separator collapse and the answer
  // column is capped at 720px and centred in the freed width — exactly the
  // Conversation session's two-column state (#286, T-R1-271).
  const twoColumn = !narrow && openTabs.length === 0;
  const gridColumns =
    !narrow && shellWidth > 0
      ? workspaceColumns({
          containerWidth: shellWidth,
          briefWidth: briefSplit.value,
          chatWidth: answerSplit.value,
          twoColumn,
        })
      : undefined;

  const openMaterial = useCallback((materialItemId: string) => {
    setTabState((current) => openMaterialTab(current, materialItemId));
    setViewerOpen(true);
    // On a narrow screen the brief is a sheet: opening a file replaces it with
    // the viewer sheet rather than leaving both stacked.
    setRailOpen(false);
  }, []);
  const activateMaterial = useCallback((materialItemId: string) => {
    setTabState((current) => activateMaterialTab(current, materialItemId));
  }, []);
  const closeMaterial = useCallback((materialItemId: string) => {
    setTabState((current) => closeMaterialTab(current, materialItemId));
  }, []);
  const reorderMaterial = useCallback((materialItemId: string, toIndex: number) => {
    setTabState((current) => moveMaterialTab(current, materialItemId, toIndex));
  }, []);
  // Materials are never forwarded from this surface: forwarding into a Turn is a
  // Conversation capability, so the viewer never offers it.
  const ignoreForward = useCallback(() => {}, []);

  const stages = isMc ? MC_STAGES : phase === "scoring" ? JUDGE_STAGES : AGENT_STAGES;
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
        backHref={backHref}
        backLabel={backLabel}
        railOpen={railOpen}
        onOpenRail={() => setRailOpen(true)}
        materialsOpen={viewerOpen}
        onOpenMaterials={materialItems.length > 0 ? () => setViewerOpen(true) : undefined}
        variant="single-turn"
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

      {attempt === null ? null : <AttemptShellBar context={attempt} />}

      {contextBanner === null ? null : (
        <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-hairline bg-band px-4 py-2 text-[12px] text-muted">
          <span className="micro faint">{contextBanner.label}</span>
          {contextBanner.parts.map((part, index) => (
            <span key={`${index}-${part}`}>{part}</span>
          ))}
        </div>
      )}

      <div
        ref={shellRef}
        className={[
          "chat-shell",
          twoColumn ? "is-two-col" : "",
          briefSplit.isDragging || answerSplit.isDragging ? "is-resizing" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        style={{
          ...briefSplit.containerProps.style,
          ...answerSplit.containerProps.style,
          ...(gridColumns ? { gridTemplateColumns: gridColumns } : {}),
        }}
      >
        <ChatRail
          statement={question.statement}
          // #226's hidden-while-working rule is superseded by the settled round-4
          // decision (#343): Expected output shows in the rail throughout Single
          // prompt and Multiple choice sessions too, exactly as Conversation does.
          desiredAnswer={question.desiredAnswer}
          materials={materialItems}
          activeMaterialId={activeMaterialId}
          onOpenMaterial={openMaterial}
          open={railOpen}
          onClose={() => setRailOpen(false)}
        />

        <SplitterHandle split={briefSplit} className="chat-rail-handle" />

        <MaterialViewer
          materials={materialItems}
          tabs={openTabs}
          activeId={activeMaterialId}
          onActivate={activateMaterial}
          onClose={closeMaterial}
          onReorder={reorderMaterial}
          forwardable={false}
          forwardedIds={[]}
          onToggleForward={ignoreForward}
          open={viewerOpen}
          onCloseSheet={() => setViewerOpen(false)}
          collapsed={twoColumn}
        />

        <SplitterHandle split={answerSplit} className="chat-viewer-handle" />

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
                      {phase === "scoring" ? "Awaiting judge scoring" : "Measuring response"}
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
                  <p className="helper faint">
                    {phase === "scoring"
                      ? "The judge runs in the worker process; this view updates when the score lands"
                      : `Usually 20–60 seconds · ${question.type === "open_ended" ? "the judge is queued after execution" : "no agent or judge is involved"}`}
                  </p>
                </div>
              ) : null}

              {attempt !== null && (phase === "scoring" || phase === "result") ? (
                <div className="plate-foot">
                  <span className="helper faint">
                    {attempt.nextQuestionHref === null ? "All Questions finished" : "Question finished"}
                  </span>
                  <AttemptQuestionComplete attempt={attempt} />
                </div>
              ) : null}

              {phase === "error" ? (
                <div className="note note-danger">
                  <span className="note-title">Evaluation failed</span>
                  <p className="mb-3">{error}</p>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>
                    {attempt === null ? "Start a new attempt" : "Reload"}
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
                    {homeHref ? (
                      <Link href={homeHref} className="btn btn-primary btn-sm">
                        {attempt !== null
                          ? "Back to Employee home"
                          : preview
                            ? "Back to Ready Questions"
                            : "Back to Employee home"}
                      </Link>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {phase === "result" && result ? (
                attempt !== null ? (
                  <EvaluationResultView result={result} />
                ) : (
                  <>
                    <div className="plate-foot">
                      <span className="helper faint">
                        {preview
                          ? "Preview Session stored — the Session report is read-only"
                          : "Attempt recorded"}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {preview ? (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>
                            New attempt
                          </button>
                        ) : null}
                        {preview && sessionId !== null ? (
                          <Link href={`/sessions/${sessionId}`} className="btn btn-secondary btn-sm">
                            View report
                          </Link>
                        ) : null}
                        {homeHref ? (
                          <Link href={homeHref} className="btn btn-primary btn-sm">
                            {attempt === null && !preview ? "Back to Employee home" : "Back to Ready Questions"}
                          </Link>
                        ) : null}
                      </div>
                    </div>
                    <EvaluationResultView result={result} />
                  </>
                )
              ) : null}
            </div>
          )}
        </div>
      </div>
      {attempt !== null && (phase === "scoring" || phase === "result") && !handoffDismissed ? (
        <AttemptQuestionHandoff attempt={attempt} onStay={dismissHandoff} />
      ) : null}
    </div>
  );
}
