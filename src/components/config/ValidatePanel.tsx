"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ValidationRecord } from "@/lib/types";
import { StatusBadge, formatScore } from "@/components/ui";

interface Props {
  questionKey: string;
  questionType: "open_ended" | "multiple_choice";
  structuralOk: boolean;
  structuralReason: string;
  status: "ready" | "not_ready";
  reason: string;
  initialValidation: ValidationRecord | null;
}

export function ValidatePanel({
  questionKey,
  questionType,
  structuralOk,
  structuralReason,
  status,
  reason,
  initialValidation,
}: Props) {
  const router = useRouter();
  const [validation, setValidation] = useState<ValidationRecord | null>(initialValidation);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!busy) return;
    const interval = setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => clearInterval(interval);
  }, [busy]);

  const run = async () => {
    setBusy(true);
    setError(null);
    setElapsed(0);
    try {
      const response = await fetch(`/api/questions/${questionKey}/validate`, { method: "POST" });
      const data = (await response.json()) as {
        ok: boolean;
        validation?: ValidationRecord;
        error?: string;
      };
      if (!response.ok || !data.ok || !data.validation) {
        setError(data.error ?? "Validation failed.");
      } else {
        setValidation(data.validation);
        router.refresh();
      }
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card-pad">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="section-title">Pipeline status</h2>
          <p className="section-sub">Ready is gated by a stored, golden-answer validation.</p>
        </div>
        <StatusBadge status={status} reason={reason} />
      </div>
      <p className="mt-3 text-xs leading-relaxed text-ink-600">{reason}</p>

      {questionType === "multiple_choice" ? (
        <div className="mt-4 rounded-xl border border-ink-100 bg-ink-50/60 p-3.5 text-[11.5px] leading-relaxed text-ink-500">
          Multiple choice questions are scored deterministically by their answer key, so no pipeline validation is
          required. Edit the key in the answer options below.
        </div>
      ) : (
        <>
          <div className="mt-3 rounded-xl border border-ink-100 bg-ink-50/60 p-3.5 text-[11.5px] leading-relaxed text-ink-500">
            <span className="font-semibold text-ink-700">What validation does:</span> runs the developer-owned golden
            answer through the pipeline on every test case and requires full marks on every rubric field. It makes real
            model calls (usually 60–120 seconds) and is cached on repeat runs.
          </div>

          {!structuralOk ? (
            <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-100/50 p-3.5 text-[11.5px] leading-relaxed text-ink-700">
              Structurally blocked: {structuralReason}
            </div>
          ) : (
            <button type="button" className="btn-primary mt-3 w-full" onClick={() => void run()} disabled={busy}>
              {busy ? `Validating… ${elapsed}s` : "Run pipeline validation"}
            </button>
          )}

          {busy ? (
            <p className="mt-2 text-center text-[11px] text-ink-400">
              Golden answer → agent → judge, once per test case. Do not close the tab.
            </p>
          ) : null}

          {error ? (
            <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-100/50 p-3 text-[11.5px] text-ink-800">
              {error}
            </div>
          ) : null}
        </>
      )}

      {validation ? (
        <div className="mt-4 border-t border-ink-100 pt-3">
          <div className="flex items-center justify-between">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">
              Latest validation
            </div>
            <span
              className={`badge ${validation.passed ? "bg-mint-100 text-mint-500" : "bg-rose-100 text-rose-500"}`}
            >
              {validation.passed ? "passed" : "failed"}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-ink-400">
            {new Date(validation.createdAt).toLocaleString()} · pipeline {validation.pipelineHash.slice(0, 10)} · config{" "}
            {validation.configHash.slice(0, 10)}
          </div>
          <div className="mt-2 space-y-2">
            {validation.results.map((result) => (
              <details key={result.testCaseId} className="rounded-lg border border-ink-100 p-2.5" open={!result.passed}>
                <summary className="cursor-pointer text-[11.5px] font-medium text-ink-700">
                  <span className={result.passed ? "text-mint-500" : "text-rose-500"}>
                    {result.passed ? "PASS" : "FAIL"}
                  </span>{" "}
                  {result.label}
                  {result.error ? ` — ${result.error}` : ""}
                </summary>
                <div className="mt-2 space-y-1">
                  {[...result.fields, ...result.promptFields].map((field) => (
                    <div key={field.key} className="flex items-baseline justify-between gap-3 text-[11px]">
                      <span className="text-ink-600">{field.label}</span>
                      <span className="font-mono text-ink-500">
                        value {String(field.value)} / target {field.kind === "boolean" ? (field.target ? "required" : "n/a") : field.target} ·{" "}
                        <span className={field.score === 100 ? "text-mint-500" : "text-rose-500"}>{formatScore(field.score)}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
