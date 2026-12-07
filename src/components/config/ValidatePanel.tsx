"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  VALIDATION_IN_PROGRESS_REASON,
  isValidationInFlight,
  type ValidationCaseResult,
  type ValidationRecord,
} from "@/lib/types";
import { triggerValidation } from "@/lib/validation-trigger";

import { driftNote, referenceDrift, referenceScoreOfValidation, referenceScoresOf } from "@/lib/validation-report";
import { SectionHeading, Stamp, StatusStamp } from "@/components/ui";
import { statusMarkerClass, VALIDATION_STATUS_COPY } from "@/lib/vocabulary";
import { formatScore } from "@/lib/format";

interface Props {
  questionKey: string;
  questionType: "open_ended" | "multiple_choice" | "conversation";
  structuralOk: boolean;
  structuralReason: string;
  status: "ready" | "not_ready";
  reason: string;
  /** Latest settled certificate (Ready derives from this one). */
  initialValidation: ValidationRecord | null;
  /** The previous settled certificate at the same fingerprint, for the drift note. */
  initialPrevious: ValidationRecord | null;
  /** Latest run of any status, so a queued run survives a page refresh. */
  initialRun: ValidationRecord | null;
}

function elapsedLabel(createdAt: string, nowMs: number): string {
  const seconds = Math.max(0, Math.round((nowMs - new Date(createdAt).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/**
 * The Validation panel and its stored Result (ADR-0025, ticket #118).
 *
 * Validation is an execution gate: it passes when the replay completes and every
 * Rubric Field returns a judgement. The surface uses plain names — the panel is
 * **Validation**, the settled record is the **Result**, and the action is always
 * **Run validation**. The Result shows only the facts an Admin acts on (issued
 * date, classification Model, Reference Score and drift, and one expandable row
 * per Test Case) and expands each case into Input → Output → field judgements
 * from the replay input snapshotted into the stored result.
 */
export function ValidatePanel({
  questionKey,
  questionType,
  structuralOk,
  structuralReason,
  status,
  reason,
  initialValidation,
  initialPrevious,
  initialRun,
}: Props) {
  const router = useRouter();
  const [validation, setValidation] = useState<ValidationRecord | null>(initialValidation);
  const [previous, setPrevious] = useState<ValidationRecord | null>(initialPrevious);
  const [run, setRun] = useState<ValidationRecord | null>(initialRun);
  const [servedReason, setServedReason] = useState(reason);
  const [servedStatus, setServedStatus] = useState(status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Server props are the source of truth after a refresh; keep local state in sync.
  useEffect(() => setValidation(initialValidation), [initialValidation]);
  useEffect(() => setPrevious(initialPrevious), [initialPrevious]);
  useEffect(() => setRun(initialRun), [initialRun]);
  useEffect(() => {
    setServedReason(reason);
    setServedStatus(status);
  }, [reason, status]);

  const running = isValidationInFlight(run?.status);
  const runId = run?.id;
  const runStatus = run?.status;

  // Poll while the worker owns the run: queued -> running -> passed/failed.
  useEffect(() => {
    if (!runId || !running) return;
    if (pollTimer.current) clearTimeout(pollTimer.current);
    let cancelled = false;
    const poll = async () => {
      try {
        const response = await fetch(`/api/questions/${encodeURIComponent(questionKey)}/validate`, {
          headers: { accept: "application/json" },
        });
        const data = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          run?: ValidationRecord | null;
          validation?: ValidationRecord | null;
          readiness?: { status: "ready" | "not_ready"; reason: string };
        };
        if (cancelled) return;
        if (data.ok) {
          if (data.run) setRun(data.run);
          if (data.validation) setValidation(data.validation);
          if (data.readiness) {
            setServedStatus(data.readiness.status);
            setServedReason(data.readiness.reason);
          }
          const settled = data.run ? data.run.status === "passed" || data.run.status === "failed" : true;
          if (settled) {
            router.refresh();
            return;
          }
        }
      } catch {
        // Keep polling through a transient network failure.
      }
      if (!cancelled) pollTimer.current = setTimeout(poll, 2_000);
    };
    pollTimer.current = setTimeout(poll, 1_000);
    const ticker = setInterval(() => setNow(Date.now()), 1_000);
    return () => {
      cancelled = true;
      if (pollTimer.current) clearTimeout(pollTimer.current);
      clearInterval(ticker);
    };
  }, [questionKey, router, running, runId, runStatus]);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await triggerValidation(questionKey);
      if (result.kind === "queued") {
        setRun(result.validation);
      } else if (result.kind === "in-flight") {
        // A run already exists; the poll effect picks it up after a refresh.
        router.refresh();
      } else {
        setError(result.message);
      }
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const referenceScore = referenceScoreOfValidation(validation);
  const caseScores = referenceScoresOf(validation);
  const drift = validation ? referenceDrift(validation, previous) : null;

  /** A field's judged value in the words its Scoring type uses (ticket #118). */
  const fieldValueLabel = (field: ValidationCaseResult["fields"][number]): string => {
    if (field.kind === "boolean") {
      const numeric = typeof field.value === "boolean" ? (field.value ? 1 : 0) : Number(field.value ?? 0);
      return numeric >= Math.max(1, field.target) ? "Yes" : "No";
    }
    if (field.kind === "count_at_most") return `${String(field.value ?? "—")} (max ${field.target})`;
    return `${String(field.value ?? "—")} of ${field.target} required`;
  };

  return (
    <section className="plate-focus scroll-mt-20" id="validation">
      <div className="plate-head">
        <SectionHeading title="Validation" />
        <StatusStamp status={servedStatus} reason={servedReason} />
      </div>

      <div className="plate-body space-y-3">
        <p className="text-[12px] leading-relaxed text-graphite">{servedReason}</p>
        {running ? <p className="text-[12px] leading-relaxed text-measure">{VALIDATION_IN_PROGRESS_REASON}</p> : null}

        {questionType === "multiple_choice" ? null : (
          <>
            {!structuralOk ? (
              <div className="note note-warn">
                <span className="note-title">Structurally blocked</span>
                {structuralReason}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy || running} onClick={() => void start()}>
                  {running ? "Validation running…" : "Run validation"}
                </button>
                {running && run ? (
                  <span className="inline-flex items-center gap-2">
                    <span className={statusMarkerClass(VALIDATION_STATUS_COPY[run.status].tone)}>
                      {VALIDATION_STATUS_COPY[run.status].label}
                    </span>
                    <span className="text-[13px] text-muted">{elapsedLabel(run.createdAt, now)}</span>
                  </span>
                ) : null}
              </div>
            )}

            {error ? (
              <div className="note note-danger">
                <span className="note-title">Validation was not queued</span>
                {error}
              </div>
            ) : null}

            {run && (running || run.status === "failed") ? (
              <div className="kv">
                <div className="kv-row">
                  <span className="kv-key">Run</span>
                  <span className="kv-val text-[12px]">
                    #{run.id} · {VALIDATION_STATUS_COPY[run.status].label}
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Model</span>
                  <span className="kv-val text-[12px]">{run.modelId ?? "—"}</span>
                </div>
                {run.error ? (
                  <div className="kv-row">
                    <span className="kv-key">Reason</span>
                    <span className="kv-val text-signal">{run.error}</span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>

      {validation ? (
        <div className="border-t border-rule">
          <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <span className="text-[13px] font-bold text-ink">Result</span>
            <span className={statusMarkerClass(VALIDATION_STATUS_COPY[validation.passed ? "passed" : "failed"].tone)}>
              {VALIDATION_STATUS_COPY[validation.passed ? "passed" : "failed"].label}
            </span>
          </div>
          <div className="kv mx-4 mb-4 border-x-0 sm:mx-5">
            <div className="kv-row">
              <span className="kv-key">Issued</span>
              <span className="kv-val">{new Date(validation.completedAt ?? validation.createdAt).toLocaleString()}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Classification model</span>
              <span className="kv-val text-[12px]">{validation.modelId ?? "—"}</span>
            </div>
            {questionType !== "conversation" ? (
              <div className="kv-row">
                <span className="kv-key">Reference score</span>
                <span className="kv-val">
                  <span className="num font-medium">{formatScore(referenceScore)}</span>
                  <span className="ml-2 text-[11.5px] text-muted">suggestive baseline, not a gate</span>
                  {drift ? (
                    <span className="mt-1 block text-[13px] text-pending">{driftNote(drift)}</span>
                  ) : (
                    <span className="mt-1 block text-[13px] text-faint">no earlier run at this configuration</span>
                  )}
                </span>
              </div>
            ) : null}
          </div>
          <div className="space-y-2 px-4 pb-4 sm:px-5">
            {validation.results.map((result, index) => (
              <details key={result.testCaseId} className="border border-rule bg-paper" open={!result.passed}>
                <summary className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2">
                  <span className="text-[12px] font-medium text-graphite">{result.label}</span>
                  <span className="flex items-center gap-3">
                    {questionType !== "conversation" ? (
                      <span className="text-[11.5px] text-graphite">score {formatScore(caseScores[index] ?? null)}</span>
                    ) : null}
                    <Stamp tone={result.passed ? "ready" : "danger"}>{result.passed ? "Judged" : "No judgement"}</Stamp>
                  </span>
                </summary>
                <div className="space-y-2.5 border-t border-rule px-3 py-2.5">
                  {result.error ? <p className="text-[12px] text-signal">{result.error}</p> : null}
                  {result.replayInput ? (
                    <div className="space-y-2">
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wide text-faint">Input</div>
                        {result.replayInput.testCaseInput !== undefined ? (
                          <pre className="mono-block max-h-[160px] scroll-thin whitespace-pre-wrap">{result.replayInput.testCaseInput}</pre>
                        ) : null}
                        {result.replayInput.referenceAnswer !== undefined ? (
                          <>
                            <div className="mt-1 text-[11px] text-faint">Reference answer</div>
                            <pre className="mono-block max-h-[160px] scroll-thin whitespace-pre-wrap">{result.replayInput.referenceAnswer}</pre>
                          </>
                        ) : null}
                        {(result.replayInput.turns ?? []).length > 0 ? (
                          <ol className="mt-1 list-decimal space-y-1 pl-5 text-[12px] text-graphite">
                            {(result.replayInput.turns ?? []).map((turn, turnIndex) => (
                              <li key={`${result.testCaseId}-turn-${turnIndex}`}>{turn}</li>
                            ))}
                          </ol>
                        ) : null}
                        {result.replayInput.submission !== undefined ? (
                          <>
                            <div className="mt-1 text-[11px] text-faint">Declared submission</div>
                            <pre className="mono-block max-h-[160px] scroll-thin whitespace-pre-wrap">{result.replayInput.submission}</pre>
                          </>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                  {result.agentOutput ? (
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wide text-faint">Output</div>
                      <pre className="mono-block max-h-[180px] scroll-thin whitespace-pre-wrap">{result.agentOutput}</pre>
                    </div>
                  ) : null}
                  {result.model ? <p className="text-[13px] text-faint">model: {result.model}</p> : null}
                  {[...result.fields, ...result.promptFields].length > 0 ? (
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wide text-faint">Field judgements</div>
                      {[...result.fields, ...result.promptFields].map((field) => (
                        <div key={field.key} className="flex items-baseline justify-between gap-3 text-[12px]">
                          <span className="text-muted">{field.label}</span>
                          <span className="text-graphite">
                            {fieldValueLabel(field)}
                            <span className="text-faint"> · {formatScore(field.score)}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              </details>
            ))}
          </div>
        </div>
      ) : (
        <div className="plate-foot">
          <span className="margin-note">
            {questionType === "multiple_choice" ? "No pipeline validation applies to answer-key scoring." : "No Result stored for this configuration yet."}
          </span>
        </div>
      )}
    </section>
  );
}
