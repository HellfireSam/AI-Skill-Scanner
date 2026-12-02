"use client";

import { useState } from "react";
import type { ValidationRecord } from "@/lib/types";
import { SectionHeading, Stamp, StatusStamp, formatScore } from "@/components/ui";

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
  const [validation] = useState<ValidationRecord | null>(initialValidation);

  return (
    <section className="plate-focus scroll-mt-20" id="validation">
      <div className="plate-head">
        <SectionHeading
          title="Validation certificate"
          subtitle="Ready is gated by a stored golden-answer validation for the current configuration."
        />
        <StatusStamp status={status} reason={reason} />
      </div>

      <div className="plate-body space-y-3">
        <p className="text-[12px] leading-relaxed text-graphite">{reason}</p>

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
              Runs the developer-owned golden answer through the pipeline on every test case and requires full marks on
              every rubric field. It makes real model calls (usually 60–120 seconds) and is cached on repeat runs.
            </div>

            {!structuralOk ? (
              <div className="note note-warn">
                <span className="note-title">Structurally blocked</span>
                {structuralReason}
              </div>
            ) : (
              <div className="note">
                <span className="note-title">Queued validation</span>
                Validation runs as a queued worker job in the next release (#14); it no longer runs Python inside a
                request. The stored certificate below still gates Ready.
              </div>
            )}
          </>
        )}
      </div>

      {validation ? (
        <div className="border-t border-rule">
          <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <span className="figure-ref !mb-0">Certificate</span>
            <Stamp tone={validation.passed ? "ready" : "danger"}>
              {validation.passed ? "Validation passed" : "Validation failed"}
            </Stamp>
          </div>
          <div className="kv mx-4 mb-4 border-x-0 sm:mx-5">
            <div className="kv-row">
              <span className="kv-key">Issued</span>
              <span className="kv-val">{new Date(validation.createdAt).toLocaleString()}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Pipeline</span>
              <span className="kv-val font-mono text-[12px]">{validation.materialHash.slice(0, 16)}…</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Configuration</span>
              <span className="kv-val font-mono text-[12px]">{validation.configHash.slice(0, 16)}…</span>
            </div>
          </div>
          <div className="space-y-2 px-4 pb-4 sm:px-5">
            {validation.results.map((result) => (
              <details key={result.testCaseId} className="border border-rule bg-paper" open={!result.passed}>
                <summary className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2">
                  <span className="text-[12px] font-medium text-graphite">{result.label}</span>
                  <Stamp tone={result.passed ? "ready" : "danger"}>{result.passed ? "Pass" : "Fail"}</Stamp>
                </summary>
                <div className="space-y-1.5 border-t border-rule px-3 py-2.5">
                  {result.error ? <p className="text-[12px] text-signal">{result.error}</p> : null}
                  {[...result.fields, ...result.promptFields].map((field) => (
                    <div key={field.key} className="flex items-baseline justify-between gap-3 text-[12px]">
                      <span className="text-muted">{field.label}</span>
                      <span className="font-mono text-graphite">
                        {String(field.value)} / {field.kind === "boolean" ? (field.target ? "required" : "n/a") : field.target}
                        <span className={field.score === 100 ? "text-ready" : "text-signal"}> · {formatScore(field.score)}</span>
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
              : "No validation stored for this configuration yet."}
          </span>
        </div>
      )}
    </section>
  );
}
