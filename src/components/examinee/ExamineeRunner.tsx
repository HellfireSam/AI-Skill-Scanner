"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { EvaluationResult, QuestionType } from "@/lib/types";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import { EvaluationResultView } from "@/components/EvaluationResultView";
import { SplitPane, SplitterHandle, useResizableSplit } from "@/components/SplitPane";
import { MaterialList } from "./MaterialList";
import { Stamp } from "@/components/ui";

interface ClientQuestion {
  key: string;
  title: string;
  type: QuestionType;
  statement: string;
  desiredAnswer: string;
  timeLimitSeconds: number;
  options: { id: number; label: string; text: string }[];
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
  /**
   * The published Assessment this Session is delivered under (#336): the start
   * body carries it so the engine freezes the version's weights and Attempt
   * policy. Null for a direct Session and every Preview.
   */
  assessmentId?: number | null;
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

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function ExamineeRunner({
  question,
  materialItems,
  multiSelect,
  preview = false,
  resumeSession = null,
  homeHref,
  assessmentId = null,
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
  // The Materials | Response split is a reading preference: a fraction of the
  // container so it scales with the viewport, restored per surface on reload.
  // The default reproduces the designed 5/12 split.
  const materialsSplit = useResizableSplit({
    storageKey: "pfe.split.question-materials",
    defaultValue: 5 / 12,
    min: 0.25,
    max: 0.65,
    unit: "fraction",
    step: 0.02,
    label: "Materials panel width",
    cssVariable: "--split-fraction",
  });

  /** Reuses the resumed Session when the Employee View passed one, else starts a fresh one. */
  const openSession = useCallback(async (): Promise<number> => {
    if (sessionId !== null) return sessionId;
    const started = await postJson<{ session: { id: number } }>("/api/sessions", {
      questionKey: question.key,
      ...(assessmentId === null ? {} : { assessmentId }),
    });
    setSessionId(started.session.id);
    return started.session.id;
  }, [question.key, sessionId, assessmentId]);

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

  // Countdown while writing; auto-submit at zero.
  useEffect(() => {
    if (phase !== "writing") return;
    const interval = setInterval(() => {
      const elapsedSeconds = (Date.now() - startedAt.current) / 1000;
      const left = Math.max(0, question.timeLimitSeconds - elapsedSeconds);
      setRemaining(left);
      if (left <= 0) {
        void submit(true);
      }
    }, 250);
    return () => clearInterval(interval);
  }, [phase, question.timeLimitSeconds, submit]);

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

  const canSubmit = isMc ? selected.length > 0 : prompt.trim().length >= 10;
  const urgent = remaining <= 60;
  const elapsedFraction = Math.min(1, Math.max(0, 1 - remaining / question.timeLimitSeconds));

  return (
    <div className="space-y-6">
      <SplitPane split={materialsSplit}>
        {/* The page's orange rule opens this run, so the two panels below it give
            up their own opening black rule (#226): one rule per section head. */}
        <section className="panel plate-flush min-w-0" aria-labelledby="materials-title">
          <div className="plate-head">
            <div>
              <h2 className="section-title" id="materials-title">
                Materials
              </h2>
              <p className="section-sub">{question.title}</p>
            </div>
            <Stamp tone="neutral">{isMc ? "Multiple choice" : "Single prompt"}</Stamp>
          </div>
          <div className="max-h-[620px] space-y-4 overflow-auto p-4 sm:p-5">
            <div className="body-copy whitespace-pre-wrap">{question.statement}</div>
            <MaterialList items={materialItems} />
            {question.desiredAnswer && phase === "result" ? (
              <details className="border border-rule bg-paper">
                <summary className="disclosure field-label px-3 py-2">
                  Expected output
                </summary>
                <div className="body-copy whitespace-pre-wrap border-t border-rule px-3 py-2.5">
                  {question.desiredAnswer}
                </div>
              </details>
            ) : null}
          </div>
        </section>

        <SplitterHandle split={materialsSplit} className="split-pane-handle" />

        <section className="plate-focus plate-flush min-w-0" aria-labelledby="response-title">
          <div className="plate-head !items-center">
            <div>
              <h2 className="section-title" id="response-title">
                {isMc ? "Your selection" : "Your prompt"}
              </h2>
              <p className="section-sub">
                {isMc
                  ? multiSelect
                    ? "Select every option that applies; negative marking applies"
                    : "Select the option you would give the agent"
                  : "One submission. It becomes the agent's system prompt exactly as written"}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <div className="measure-label">Time remaining</div>
              <div
                className={`text-[28px] leading-none tabular-nums ${
                  urgent && phase === "writing" ? "text-pending" : phase === "writing" ? "text-ink" : "text-faint"
                }`}
              >
                {formatClock(remaining)}
              </div>
            </div>
          </div>

          {phase === "writing" ? (
            <div className="h-[3px] w-full bg-sunk" aria-hidden="true">
              <div
                className={`h-full ${urgent ? "bg-pending" : "bg-ink"}`}
                style={{ width: `${elapsedFraction * 100}%` }}
              />
            </div>
          ) : null}

          <div className="p-4 sm:p-5">
            {phase === "writing" && refusal !== null ? (
              <div role="alert" className="mb-4 border border-signal bg-signal-tint px-3.5 py-3 text-[12.5px] leading-relaxed text-ink">
                <span className="note-title">Submission blocked</span>
                {refusal} Nothing was sent to the agent — edit your prompt and submit again.
              </div>
            ) : null}
            {phase !== "writing" ? (
              <div className="mb-4">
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
            ) : null}

            {phase === "writing" ? (
              isMc ? (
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
                            ? "border-ink bg-measure-tint"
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
                  <p className="pt-1 helper faint">
                    {multiSelect ? "Select all that apply" : "Select one option"} · timer auto-submits at 0:00
                  </p>
                </div>
              ) : (
                <div>
                  <textarea
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value)}
                    placeholder="Write the prompt you want the agent to follow…"
                    aria-label="Your prompt"
                    className="input min-h-[320px] resize-y"
                    spellCheck={false}
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 helper faint">
                    <span>
                      {prompt.length.toLocaleString()} characters · ≈{Math.ceil(prompt.length / 4).toLocaleString()} tokens
                    </span>
                    <span>No follow-up turns</span>
                  </div>
                </div>
              )
            ) : null}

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

            {phase === "error" ? (
              <div className="note note-danger">
                <span className="note-title">Evaluation failed</span>
                <p className="mb-3">{error}</p>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>
                  Start a new attempt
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
                      Back to Ready Questions
                    </Link>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          {phase === "writing" ? (
            <div className="plate-foot">
              <span className="helper faint">
                One submission · auto-submits at 0:00
              </span>
              <button type="button" className="btn btn-primary" disabled={!canSubmit} onClick={() => void submit(false)}>
                Submit &amp; evaluate
              </button>
            </div>
          ) : null}
          {phase === "result" ? (
            <div className="plate-foot">
              <span className="helper faint">
                {preview ? "Preview Session stored — the Session report is read-only" : "Attempt recorded — the Session report is read-only"}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {preview ? (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>
                    New attempt
                  </button>
                ) : null}
                {sessionId !== null ? (
                  <Link href={`/sessions/${sessionId}`} className="btn btn-secondary btn-sm">
                    View report
                  </Link>
                ) : null}
                {homeHref ? (
                  <Link href={homeHref} className="btn btn-primary btn-sm">
                    Back to Ready Questions
                  </Link>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      </SplitPane>

      {phase === "result" && result ? <EvaluationResultView result={result} /> : null}
    </div>
  );
}
