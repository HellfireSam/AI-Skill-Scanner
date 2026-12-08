"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  VALIDATION_IN_PROGRESS_REASON,
  isValidationInFlight,
  type ValidationRecord,
} from "@/lib/types";
import { triggerValidation } from "@/lib/validation-trigger";

import { referenceScoreOfValidation } from "@/lib/validation-report";
import { SectionHeading, StatusStamp } from "@/components/ui";
import { statusMarkerClass, VALIDATION_STATUS_COPY } from "@/lib/vocabulary";
import { formatScore } from "@/lib/format";
import { ReplayLogDialog } from "./ReplayLogDialog";

interface Props {
  questionKey: string;
  questionType: "open_ended" | "multiple_choice" | "conversation";
  structuralOk: boolean;
  structuralReason: string;
  status: "ready" | "not_ready";
  reason: string;
  /** Latest settled certificate (Ready derives from this one). */
  initialValidation: ValidationRecord | null;
  /** Latest run of any status, so a queued run survives a page refresh. */
  initialRun: ValidationRecord | null;
}

function elapsedLabel(createdAt: string, nowMs: number): string {
  const seconds = Math.max(0, Math.round((nowMs - new Date(createdAt).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/**
 * The Validation panel and its stored Result (ADR-0025, #118, #129, #183).
 *
 * Validation is an execution gate: it passes when the replay completes and every
 * Rubric Field returns a judgement. The surface uses plain names — the panel is
 * **Validation** (kept after #183 renamed the fourth tab to Reference
 * conversation), the settled record is the **Result**, and the action is always
 * **Run validation**. The rail keeps the result summary compact (issued date,
 * **Assessor model**, Reference score) with the Result status left-aligned beside
 * its label, and offers one **View replay log** button; the full-width dialog
 * shows the stored replay, the dimension roll-up, the per-field judge evidence and
 * the assessor identity, plus the three edit links back into the workbench (#183).
 */
export function ValidatePanel({
  questionKey,
  questionType,
  structuralOk,
  structuralReason,
  status,
  reason,
  initialValidation,
  initialRun,
}: Props) {
  const router = useRouter();
  const [validation, setValidation] = useState<ValidationRecord | null>(initialValidation);
  const [run, setRun] = useState<ValidationRecord | null>(initialRun);
  const [replayOpen, setReplayOpen] = useState(false);
  const replayTriggerRef = useRef<HTMLButtonElement>(null);
  const [servedReason, setServedReason] = useState(reason);
  const [servedStatus, setServedStatus] = useState(status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Server props are the source of truth after a refresh; keep local state in sync.
  useEffect(() => setValidation(initialValidation), [initialValidation]);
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

  return (
    <section className="plate-focus plate-focus-flush scroll-mt-20" id="validation">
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
          {/* #183: the Result status sits on the left edge beside its label, not
              pushed to the right edge of the rail. */}
          <div className="rail-result-head">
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
              <span className="kv-key">Assessor model</span>
              <span className="kv-val text-[12px]">{validation.modelId ?? "—"}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Reference score</span>
              <span className="kv-val num font-medium">{formatScore(referenceScore)}</span>
            </div>
          </div>
          <div className="px-4 pb-4 sm:px-5">
            <button
              ref={replayTriggerRef}
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setReplayOpen(true)}
            >
              View replay log
            </button>
          </div>
        </div>
      ) : (
        <div className="plate-foot">
          <span className="margin-note">
            {questionType === "multiple_choice"
              ? "No pipeline validation applies to answer-key scoring."
              : "No Result stored for this configuration yet."}
          </span>
        </div>
      )}

      {replayOpen && validation ? (
        <ReplayLogDialog
          validation={validation}
          questionType={questionType}
          onClose={() => {
            setReplayOpen(false);
            requestAnimationFrame(() => replayTriggerRef.current?.focus());
          }}
        />
      ) : null}
    </section>
  );
}
