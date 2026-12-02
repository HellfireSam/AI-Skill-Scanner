"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EvaluationResult, QuestionType } from "@/lib/types";
import { EvaluationResultView } from "@/components/EvaluationResultView";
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
  materials: string | null;
  multiSelect: boolean;
}

type Phase = "writing" | "running" | "result" | "error";

/** The subset of the engine Session read model this preview surface consumes. */
interface SessionOutcomePayload {
  result: EvaluationResult | null;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string } & Record<string, unknown>;
  if (!response.ok || data.ok !== true) {
    throw new Error(typeof data.error === "string" ? data.error : "The request failed.");
  }
  return data as T;
}

const MC_STAGES = [
  {
    at: 0,
    label: "Scoring your selection",
    detail: "Answer-key scoring is deterministic and synchronous — no agent or judge is involved.",
  },
];

const STAGES = [
  {
    at: 0,
    label: "Agent Under Test is executing your prompt",
    detail: "The prompt is sent as the agent's system prompt, the assessment data as its first user message.",
  },
  {
    at: 16,
    label: "Judge is scoring the output rubric",
    detail: "An LLM judge evaluates each rubric field and records evidence.",
  },
  {
    at: 28,
    label: "Judge is scoring the prompt itself",
    detail: "Prompt elements (context, task, role, output format) are checked individually.",
  },
  {
    at: 38,
    label: "Computing dimension scores",
    detail: "The shared scoring engine normalises all five dimensions and the weighted total.",
  },
];

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function ExamineeRunner({ question, materials, multiSelect }: Props) {
  const isMc = question.type === "multiple_choice";
  const [phase, setPhase] = useState<Phase>("writing");
  const [prompt, setPrompt] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(question.timeLimitSeconds);
  const [runSeconds, setRunSeconds] = useState(0);
  const startedAt = useRef<number>(Date.now());
  const submittedRef = useRef(false);
  const stateRef = useRef({ prompt, selected, phase });
  stateRef.current = { prompt, selected, phase };

  const submit = useCallback(
    async (auto = false) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setPhase("running");
      setRunSeconds(0);
      const measuredTimeSpentMs = auto
        ? question.timeLimitSeconds * 1000
        : Math.min(Date.now() - startedAt.current, question.timeLimitSeconds * 1000);
      try {
        if (isMc) {
          // Multiple Choice runs through the Session Engine: a persisted Preview
          // Session (origin = preview) is started, answered, and finished.
          const started = await postJson<{ session: { id: number } }>("/api/sessions", {
            questionKey: question.key,
          });
          await postJson<unknown>(`/api/sessions/${started.session.id}/turns`, {
            selectedOptionIds: selected,
            timeSpentMs: measuredTimeSpentMs,
          });
          const finished = await postJson<{ session: SessionOutcomePayload }>(
            `/api/sessions/${started.session.id}/finish`,
            {},
          );
          const scored = finished.session.result;
          if (!scored) {
            setError("The Session finished without a stored result.");
            setPhase("error");
            return;
          }
          setResult(scored);
          setPhase("result");
          return;
        }
        const data = await postJson<{ result: EvaluationResult }>("/api/evaluate", {
          questionKey: question.key,
          prompt,
          timeSpentMs: measuredTimeSpentMs,
        });
        setResult(data.result);
        setPhase("result");
      } catch (caught) {
        setError((caught as Error).message);
        setPhase("error");
      }
    },
    [isMc, prompt, question.key, question.timeLimitSeconds, selected],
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

  // Run timer while the evaluation request is in flight.
  useEffect(() => {
    if (phase !== "running") return;
    const interval = setInterval(() => setRunSeconds((value) => value + 1), 1000);
    return () => clearInterval(interval);
  }, [phase]);

  const stages = isMc ? MC_STAGES : STAGES;
  const activeStage = useMemo(() => {
    let index = 0;
    stages.forEach((stage, stageIndex) => {
      if (runSeconds >= stage.at) index = stageIndex;
    });
    return index;
  }, [runSeconds, stages]);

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
      <div className="grid items-start gap-6 xl:grid-cols-12">
        <section className="panel min-w-0 xl:col-span-5" aria-labelledby="materials-title">
          <div className="plate-head">
            <div>
              <h2 className="section-title" id="materials-title">
                Materials
              </h2>
              <p className="section-sub">{question.title}</p>
            </div>
            <Stamp tone="neutral">{isMc ? "Multiple choice" : "Open-ended prompt"}</Stamp>
          </div>
          <div className="max-h-[620px] space-y-4 overflow-auto p-4 sm:p-5">
            <div className="whitespace-pre-wrap text-[13px] leading-relaxed text-graphite">{question.statement}</div>
            {materials ? (
              <div>
                <div className="label">Assessment data supplied to the agent</div>
                <pre className="mono-block max-h-[320px] scroll-thin">{materials}</pre>
              </div>
            ) : null}
            {question.desiredAnswer ? (
              <details className="border border-rule bg-paper">
                <summary className="disclosure px-3 py-2 text-[12px] font-medium text-graphite">
                  Worked example (desired answer)
                </summary>
                <div className="whitespace-pre-wrap border-t border-rule px-3 py-2.5 text-[12px] leading-relaxed text-muted">
                  {question.desiredAnswer}
                </div>
              </details>
            ) : null}
          </div>
        </section>

        <section className="plate-focus min-w-0 xl:col-span-7" aria-labelledby="response-title">
          <div className="plate-head !items-center">
            <div>
              <h2 className="section-title" id="response-title">
                {isMc ? "Your selection" : "Your prompt"}
              </h2>
              <p className="section-sub">
                {isMc
                  ? multiSelect
                    ? "Select every option that applies; negative marking applies."
                    : "Select the option you would give the agent."
                  : "One submission. It becomes the agent's system prompt exactly as written."}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <div className="measure-label">Time remaining</div>
              <div
                className={`font-mono text-[28px] leading-none tracking-[-0.02em] tabular-nums ${
                  urgent && phase === "writing" ? "text-signal" : phase === "writing" ? "text-ink" : "text-faint"
                }`}
              >
                {formatClock(remaining)}
              </div>
            </div>
          </div>

          {phase === "writing" ? (
            <div className="h-[3px] w-full bg-sunk" aria-hidden="true">
              <div
                className={`h-full ${urgent ? "bg-signal" : "bg-measure"}`}
                style={{ width: `${elapsedFraction * 100}%` }}
              />
            </div>
          ) : null}

          <div className="p-4 sm:p-5">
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
                      : "No option selected."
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
                            ? "border-measure bg-measure-tint"
                            : "border-rule bg-plate hover:border-rule-strong hover:bg-paper"
                        }`}
                      >
                        <span
                          className={`mt-px flex h-6 w-6 shrink-0 items-center justify-center border font-mono text-[11px] ${
                            active ? "border-measure bg-measure text-white" : "border-rule-strong text-muted"
                          }`}
                        >
                          {option.label}
                        </span>
                        <span className="text-[13px] leading-relaxed text-graphite">{option.text}</span>
                      </button>
                    );
                  })}
                  <p className="pt-1 font-mono text-[11px] uppercase tracking-[0.07em] text-faint">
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
                    className="input min-h-[320px] resize-y font-mono text-[12.5px] leading-relaxed"
                    spellCheck={false}
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.07em] text-faint">
                    <span>
                      {prompt.length.toLocaleString()} characters · ≈{Math.ceil(prompt.length / 4).toLocaleString()} tokens
                    </span>
                    <span>No follow-up turns</span>
                  </div>
                </div>
              )
            ) : null}

            {phase === "running" ? (
              <div className="space-y-4" aria-live="polite">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                    <span className={`h-[6px] w-[6px] ${urgent ? "bg-signal" : "bg-measure"} pulse-mark`} />
                    Measuring response
                  </span>
                  <span className="font-mono text-[12px] tabular-nums text-muted">{runSeconds}s</span>
                </div>
                <div className="h-[2px] w-full overflow-hidden bg-rule">
                  <div className="measure-sweep h-full bg-measure" />
                </div>
                <div className="space-y-2">
                  {stages.map((stage, index) => {
                    const done = index < activeStage;
                    const active = index === activeStage;
                    return (
                      <div
                        key={stage.label}
                        className={`flex items-start gap-3 border p-3 ${
                          active ? "border-measure bg-measure-tint" : done ? "border-ready bg-ready-tint" : "border-rule"
                        }`}
                      >
                        <span
                          className={`mt-px flex h-5 w-5 shrink-0 items-center justify-center border font-mono text-[11px] ${
                            done
                              ? "border-ready bg-ready text-white"
                              : active
                                ? "border-measure bg-measure text-white"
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
                          <div className="text-[12.5px] font-medium text-graphite">{stage.label}</div>
                          <div className="mt-0.5 text-[12px] leading-snug text-muted">{stage.detail}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
                  Usually 20–60 seconds · repeated runs are served from cache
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
          </div>

          {phase === "writing" ? (
            <div className="plate-foot">
              <span className="font-mono text-[11px] uppercase tracking-[0.07em] text-faint">
                One submission · auto-submits at 0:00
              </span>
              <button type="button" className="btn btn-primary" disabled={!canSubmit} onClick={() => void submit(false)}>
                Submit &amp; evaluate
              </button>
            </div>
          ) : null}
          {phase === "result" ? (
            <div className="plate-foot">
              <span className="font-mono text-[11px] uppercase tracking-[0.07em] text-faint">
                Preview Session stored — never an Attempt
              </span>
              <button type="button" className="btn btn-secondary" onClick={() => window.location.reload()}>
                New attempt
              </button>
            </div>
          ) : null}
        </section>
      </div>

      {phase === "result" && result ? <EvaluationResultView result={result} /> : null}
    </div>
  );
}
