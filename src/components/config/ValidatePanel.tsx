"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { VALIDATION_IN_PROGRESS_REASON, isValidationInFlight, type ValidationRecord } from "@/lib/types";
import { triggerValidation } from "@/lib/validation-trigger";
import { ReplayExpectations } from "@/components/config/ReplayExpectations";
import { driftNote, referenceDrift, referenceScoreOfValidation, referenceScoresOf } from "@/lib/validation-report";
import { SectionHeading, Stamp, StatusStamp, formatScore } from "@/components/ui";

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
  /** Standing notes about what the certificate does not cover (ADR-0031). */
  certificateNotes?: string[];
}

function elapsedLabel(createdAt: string, nowMs: number): string {
  const seconds = Math.max(0, Math.round((nowMs - new Date(createdAt).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/**
 * The execution certificate (ADR-0025).
 *
 * Validation is an execution gate: it passes when the replay completes and every
 * Rubric Field returns a judgement. The Reference Answer's score is printed per
 * Test Case as a suggestive baseline with a drift note — never as a pass line and
 * never with a pass/fail stamp.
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
  certificateNotes = [],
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

  const stateStamp = runStatus ? `Validation ${runStatus}` : null;
  const stateTone = runStatus === "passed" ? "ready" : runStatus === "failed" ? "danger" : "pending";
  const referenceScore = referenceScoreOfValidation(validation);
  const caseScores = referenceScoresOf(validation);
  const drift = validation ? referenceDrift(validation, previous) : null;

  return (
    <section className="plate-focus scroll-mt-20" id="validation">
      <div className="plate-head">
        <SectionHeading
          title="Execution certificate"
          subtitle={
            questionType === "conversation"
              ? "Ready is gated by a settled replay of the Reference Conversation for the current configuration, harness and model."
              : "Ready is gated by a settled execution of the Reference Answer for the current configuration, harness and model."
          }
        />
        <StatusStamp status={servedStatus} reason={servedReason} />
      </div>

      <div className="plate-body space-y-3">
        <p className="text-[12px] leading-relaxed text-graphite">{servedReason}</p>
        {certificateNotes.length > 0 ? (
          <div className="note note-warn" role="note">
            <span className="note-title">Certificate scope</span>
            {certificateNotes.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </div>
        ) : null}
        {running ? <p className="text-[12px] leading-relaxed text-measure">{VALIDATION_IN_PROGRESS_REASON}</p> : null}

        {questionType === "multiple_choice" ? (
          <div className="note">
            <span className="note-title">Deterministic scoring</span>
            Multiple choice questions are scored by their answer key, so no pipeline validation is required. Edit the
            key in the answer options.
          </div>
        ) : (
          <>
            <div className="note">
              <span className="note-title">What validation does</span>
              {questionType === "conversation"
                ? "Replays the Reference Conversation through the Harness Profile and checks its derived expectations (completion within limits, an accepted Submission, no guardrail block). It runs as a background worker job and makes real model calls."
                : "Replays the Reference Answer through the Harness Profile and Judging Pipeline on every Test Case. Ready requires the replay to complete with a judgement for every Rubric Field; the Reference Answer's score is recorded as a baseline, not a pass line. It runs as a background worker job and makes real model calls."}
            </div>

            {!structuralOk ? (
              <div className="note note-warn">
                <span className="note-title">Structurally blocked</span>
                {structuralReason}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy || running} onClick={() => void start()}>
                  {running ? "Validation running…" : validation ? "Replay validation" : "Run validation"}
                </button>
                {running && run ? (
                  <span className="font-mono text-[11px] uppercase tracking-[0.07em] text-pending">
                    {run.status} · {elapsedLabel(run.createdAt, now)}
                  </span>
                ) : null}
                {stateStamp ? <Stamp tone={stateTone}>{stateStamp}</Stamp> : null}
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
                  <span className="kv-val font-mono text-[12px]">
                    #{run.id} · {run.status}
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Harness</span>
                  <span className="kv-val font-mono text-[12px]">v{run.harnessVersion ?? "—"}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Model</span>
                  <span className="kv-val font-mono text-[12px]">{run.modelId ?? "—"}</span>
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
            <span className="figure-ref !mb-0">Certificate</span>
            <Stamp tone={validation.passed ? "ready" : "danger"}>
              {validation.passed ? "Executed" : "Execution failed"}
            </Stamp>
          </div>
          <div className="kv mx-4 mb-4 border-x-0 sm:mx-5">
            <div className="kv-row">
              <span className="kv-key">Issued</span>
              <span className="kv-val">
                {new Date(validation.completedAt ?? validation.createdAt).toLocaleString()}
                {validation.actorName ? (
                  <span className="ml-2 text-[11.5px] text-muted">by {validation.actorName}</span>
                ) : null}
              </span>
            </div>
            {questionType !== "conversation" ? (
              <div className="kv-row">
                <span className="kv-key">Reference score</span>
                <span className="kv-val">
                  <span className="num font-medium">{formatScore(referenceScore)}</span>
                  <span className="ml-2 text-[11.5px] text-muted">suggestive baseline, not a gate</span>
                  {drift ? (
                    <span className="mt-1 block font-mono text-[11px] text-pending">{driftNote(drift)}</span>
                  ) : (
                    <span className="mt-1 block font-mono text-[11px] text-faint">
                      no earlier run at this configuration
                    </span>
                  )}
                </span>
              </div>
            ) : null}
            <div className="kv-row">
              <span className="kv-key">Material</span>
              <span className="kv-val font-mono text-[12px]">{validation.materialHash.slice(0, 16)}…</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Configuration</span>
              <span className="kv-val font-mono text-[12px]">{validation.configHash.slice(0, 16)}…</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Harness</span>
              <span className="kv-val font-mono text-[12px]">v{validation.harnessVersion ?? "—"}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Model</span>
              <span className="kv-val font-mono text-[12px]">{validation.modelId ?? "—"}</span>
            </div>
            {validation.expectations ? (
              <div className="sm:col-span-2">
                <ReplayExpectations expectations={validation.expectations} />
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
                      <span className="font-mono text-[11.5px] text-graphite">
                        score {formatScore(caseScores[index] ?? null)}
                      </span>
                    ) : null}
                    <Stamp tone={result.passed ? "ready" : "danger"}>
                      {result.passed ? "Judged" : "No judgement"}
                    </Stamp>
                  </span>
                </summary>
                <div className="space-y-1.5 border-t border-rule px-3 py-2.5">
                  {result.error ? <p className="text-[12px] text-signal">{result.error}</p> : null}
                  {questionType === "conversation" && result.agentOutput ? (
                    <pre className="mono-block max-h-[180px] scroll-thin whitespace-pre-wrap">{result.agentOutput}</pre>
                  ) : null}
                  {result.model ? <p className="font-mono text-[11px] text-faint">model: {result.model}</p> : null}
                  {[...result.fields, ...result.promptFields].map((field) => (
                    <div key={field.key} className="flex items-baseline justify-between gap-3 text-[12px]">
                      <span className="text-muted">{field.label}</span>
                      <span className="font-mono text-graphite">
                        {String(field.value)} / {field.kind === "boolean" ? (field.target ? "required" : "n/a") : field.target}
                        <span className="text-faint"> · {formatScore(field.score)}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            ))}
          </div>
        </div>
      ) : (
        <div className="plate-foot">
          <span className="margin-note">
            {questionType === "multiple_choice"
              ? "No pipeline validation applies to answer-key scoring."
              : "No execution certificate stored for this configuration yet."}
          </span>
        </div>
      )}
    </section>
  );
}
