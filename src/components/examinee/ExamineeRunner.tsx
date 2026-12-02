"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EvaluationResult, McOption, QuestionType } from "@/lib/types";
import { EvaluationResultView } from "@/components/EvaluationResultView";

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

const STAGES = [
  { at: 0, label: "Agent Under Test is executing your prompt", detail: "The prompt is sent as the agent's system prompt, the assessment data as its first user message." },
  { at: 16, label: "Judge is scoring the output rubric", detail: "An LLM judge evaluates each rubric field and records evidence." },
  { at: 28, label: "Judge is scoring the prompt itself", detail: "Prompt elements (context, task, role, output format) are checked individually." },
  { at: 38, label: "Computing dimension scores", detail: "The shared scoring engine normalises all five dimensions and the weighted total." },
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
      const timeSpentMs = Math.min(Date.now() - startedAt.current, question.timeLimitSeconds * 1000);
      try {
        const response = await fetch("/api/evaluate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            questionKey: question.key,
            prompt: isMc ? null : prompt,
            selectedOptionIds: isMc ? selected : null,
            timeSpentMs: auto ? question.timeLimitSeconds * 1000 : timeSpentMs,
          }),
        });
        const data = (await response.json()) as { ok: boolean; result?: EvaluationResult; error?: string };
        if (!response.ok || !data.ok || !data.result) {
          setError(data.error ?? "Evaluation failed.");
          setPhase("error");
          return;
        }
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

  const activeStage = useMemo(() => {
    let index = 0;
    STAGES.forEach((stage, stageIndex) => {
      if (runSeconds >= stage.at) index = stageIndex;
    });
    return index;
  }, [runSeconds]);

  const toggleOption = (id: number) => {
    if (phase !== "writing") return;
    if (multiSelect) {
      setSelected((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
    } else {
      setSelected([id]);
    }
  };

  const disabled = phase !== "writing";
  const canSubmit = isMc ? selected.length > 0 : prompt.trim().length >= 10;
  const urgent = remaining <= 60;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3.5">
            <div>
              <h2 className="section-title">Question</h2>
              <p className="section-sub">{question.title}</p>
            </div>
            <span className="badge bg-ink-100 text-ink-700">
              {isMc ? "Multiple choice" : "Open-ended prompt"}
            </span>
          </div>
          <div className="max-h-[640px] space-y-4 overflow-auto p-5 scroll-thin">
            <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-ink-800">
              {question.statement}
            </div>
            {materials ? (
              <div>
                <div className="label">Assessment data supplied to the agent</div>
                <pre className="mono-block max-h-[320px] scroll-thin">{materials}</pre>
              </div>
            ) : null}
            {question.desiredAnswer ? (
              <details className="rounded-xl border border-ink-100 bg-ink-50/60 p-3.5">
                <summary className="cursor-pointer text-xs font-semibold text-ink-700">
                  Worked example (desired answer)
                </summary>
                <div className="mt-2 whitespace-pre-wrap text-[12.5px] leading-relaxed text-ink-600">
                  {question.desiredAnswer}
                </div>
              </details>
            ) : null}
          </div>
        </div>

        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3.5">
            <div>
              <h2 className="section-title">Your response</h2>
              <p className="section-sub">
                {isMc
                  ? multiSelect
                    ? "Select every option that applies; negative marking applies."
                    : "Select the option you would give the agent."
                  : "Write the prompt that becomes the agent's system prompt."}
              </p>
            </div>
            <div
              className={`flex items-center gap-2 rounded-lg px-3 py-1.5 font-mono text-sm font-semibold ${
                phase === "writing"
                  ? urgent
                    ? "bg-rose-100 text-rose-500"
                    : "bg-ink-100 text-ink-700"
                  : "bg-ink-100 text-ink-400"
              }`}
              title="Time remaining"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${urgent && phase === "writing" ? "bg-rose-500" : "bg-ink-400"}`} />
              {formatClock(remaining)}
            </div>
          </div>

          <div className="p-5">
            {phase !== "writing" ? (
              <div className="mb-4">
                <div className="label">{isMc ? "Your selection" : "Your submitted prompt"}</div>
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
                <div className="space-y-2.5">
                  {question.options.map((option) => {
                    const active = selected.includes(option.id);
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => toggleOption(option.id)}
                        className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                          active
                            ? "border-accent-500 bg-accent-100/60 ring-1 ring-accent-500/30"
                            : "border-ink-100 hover:border-ink-200 hover:bg-ink-50"
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                            active ? "bg-accent-500 text-white" : "bg-ink-100 text-ink-500"
                          }`}
                        >
                          {option.label}
                        </span>
                        <span className="text-[13px] leading-relaxed text-ink-800">{option.text}</span>
                      </button>
                    );
                  })}
                  <p className="mt-2 text-[11px] text-ink-400">
                    {multiSelect ? "Select all that apply." : "Select one option."} Keep an eye on the timer.
                  </p>
                </div>
              ) : (
                <div>
                  <textarea
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value)}
                    placeholder={"Write the prompt you want the agent to follow…"}
                    className="input min-h-[340px] resize-y font-mono text-[12.5px] leading-relaxed"
                    spellCheck={false}
                  />
                  <div className="mt-2 flex items-center justify-between text-[11px] text-ink-400">
                    <span>{prompt.length.toLocaleString()} characters · ≈{Math.ceil(prompt.length / 4).toLocaleString()} tokens</span>
                    <span>Your prompt is used exactly as written — no follow-up turns.</span>
                  </div>
                </div>
              )
            ) : null}

            {phase === "running" ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink-900">
                  <span className="pulse-dot h-2 w-2 rounded-full bg-accent-500" />
                  Evaluating your response… {runSeconds}s
                </div>
                <div className="space-y-2">
                  {STAGES.map((stage, index) => {
                    const done = index < activeStage;
                    const active = index === activeStage;
                    return (
                      <div
                        key={stage.label}
                        className={`flex items-start gap-3 rounded-xl border p-3 transition ${
                          active ? "border-accent-500/40 bg-accent-100/40" : done ? "border-mint-500/30 bg-mint-100/30" : "border-ink-100"
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                            done ? "bg-mint-500 text-white" : active ? "bg-accent-500 text-white" : "bg-ink-100 text-ink-400"
                          }`}
                        >
                          {done ? "✓" : index + 1}
                        </span>
                        <div>
                          <div className="text-[12.5px] font-semibold text-ink-800">{stage.label}</div>
                          <div className="mt-0.5 text-[11px] leading-snug text-ink-400">{stage.detail}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-ink-400">
                  The model is a reasoning model, so a live run usually takes 20–60 seconds. Repeated runs of the same
                  prompt are served from the response cache.
                </p>
              </div>
            ) : null}

            {phase === "error" ? (
              <div className="rounded-xl border border-rose-500/30 bg-rose-100/50 p-4 text-sm text-ink-800">
                <div className="font-semibold text-rose-500">Evaluation failed</div>
                <p className="mt-1 text-[12.5px] leading-relaxed">{error}</p>
                <button type="button" className="btn-secondary mt-3" onClick={() => window.location.reload()}>
                  Start a new attempt
                </button>
              </div>
            ) : null}
          </div>

          {phase === "writing" ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 bg-ink-50/50 px-5 py-3.5">
              <span className="text-[11px] text-ink-400">
                One submission · timer auto-submits at 0:00
              </span>
              <button type="button" className="btn-primary" disabled={!canSubmit} onClick={() => void submit(false)}>
                Submit &amp; evaluate
              </button>
            </div>
          ) : null}
          {phase === "result" ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 bg-ink-50/50 px-5 py-3.5">
              <span className="text-[11px] text-ink-400">Preview run — nothing was recorded.</span>
              <button type="button" className="btn-secondary" onClick={() => window.location.reload()}>
                New attempt
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {phase === "result" && result ? <EvaluationResultView result={result} /> : null}
    </div>
  );
}
