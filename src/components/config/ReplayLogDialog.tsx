"use client";

/**
 * The Validation replay log (#129).
 *
 * A full-width modal that shows the stored Validation replay: the interleaved
 * examinee / Agent Turns (or, for an Open-Ended Prompt, each Test Case's input,
 * Reference Answer and Agent output), the dimension roll-up, the per-field judge
 * evidence grouped by dimension, and the judge identity. Everything rendered here
 * comes from what the certificate stored at Validation time — the dialog never
 * recomputes history from the current configuration.
 *
 * The dialog owns the keyboard while open: focus starts inside the panel, Tab is
 * contained, Escape or the backdrop closes it, and the parent returns focus to the
 * View replay log trigger after unmount.
 */

import { useEffect, useRef, useState } from "react";
import type {
  QuestionType,
  ValidationCaseResult,
  ValidationDimensionRollup,
  ValidationRecord,
} from "@/lib/types";
import { FieldEvidenceSection } from "@/components/scoring/ScoreExplanation";
import { formatScore } from "@/lib/format";
import { formatUtcTimestamp } from "@/lib/format";
import { Stamp } from "@/components/ui";

const CONVERSATION_ASSESSMENT_CASE_ID = "reference-assessment";

function judgeFooter(result: ValidationCaseResult | null): string | null {
  const judge = result?.judge;
  if (!judge) return null;
  const passes = `${judge.passes} pass${judge.passes === 1 ? "" : "es"}`;
  const agreement = typeof judge.agreement === "number" ? ` · agreement ${judge.agreement}` : "";
  return `Judged by ${judge.modelId} · protocol v${judge.protocolVersion} · ${passes}${agreement}`;
}

function DimensionTable({
  rollup,
  total,
}: {
  rollup: ValidationDimensionRollup[];
  total: number | null;
}) {
  return (
    <div className="table-wrap">
      <table className="data-table min-w-[760px]">
        <thead>
          <tr>
            <th>Dimension and how it is measured</th>
            <th className="w-[80px] text-right">Score</th>
            <th className="w-[80px] text-right">Weight</th>
            <th className="w-[90px] text-right">Earned</th>
            <th className="w-[90px] text-right">Available</th>
            <th className="w-[220px]">Full marks requires</th>
          </tr>
        </thead>
        <tbody>
          {rollup.map((dimension) => (
            <tr key={dimension.dimension}>
              <td>
                <span className="font-medium text-ink">{dimension.label}</span>
                <span className="mt-1 block max-w-[38ch] text-[12px] leading-snug text-muted">
                  {dimension.measurement}
                </span>
              </td>
              <td className="num text-right font-semibold">{formatScore(dimension.score)}</td>
              <td className="num text-right">{formatScore(dimension.weight)}%</td>
              <td className="num text-right">{formatScore(dimension.earned)}</td>
              <td className="num text-right">{formatScore(dimension.available)}</td>
              <td className="max-w-[26ch] text-[12px] leading-snug text-muted">{dimension.fullMarksRequires}</td>
            </tr>
          ))}
          <tr>
            <td className="font-medium text-ink">Total</td>
            <td className="num text-right font-semibold text-ink">{formatScore(total)}</td>
            <td className="num text-right text-muted">100%</td>
            <td className="num text-right font-semibold text-ink">{formatScore(total)}</td>
            <td className="num text-right text-muted">
              {formatScore(rollup.reduce((sum, dimension) => sum + dimension.available, 0))}
            </td>
            <td className="text-[12px] text-muted">Reach 100 to score full marks.</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function FieldEvidenceGroups({
  outputFields,
  promptFields,
}: {
  outputFields: ValidationCaseResult["fields"];
  promptFields: ValidationCaseResult["fields"];
}) {
  return (
    <>
      <FieldEvidenceSection
        fields={outputFields}
        title="Deliverable field evidence"
        lead="Each field as the judge saw it, with the instruction, measurement and evidence it recorded."
      />
      <FieldEvidenceSection
        fields={promptFields}
        title="Conversation field evidence"
        lead="The prompting behaviour the judge found in the active-path Turns, field by field."
      />
    </>
  );
}

/** The one case that carries the stored Conversation replay + roll-up. */
function assessmentCase(validation: ValidationRecord): ValidationCaseResult | null {
  return (
    validation.results.find((result) => result.testCaseId === CONVERSATION_ASSESSMENT_CASE_ID) ??
    validation.results.find((result) => (result.dimensionRollup?.length ?? 0) > 0) ??
    validation.results.find((result) => (result.replayTurns?.length ?? 0) > 0) ??
    null
  );
}

export function ReplayLogDialog({
  validation,
  questionType,
  onClose,
}: {
  validation: ValidationRecord;
  questionType: QuestionType;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [issueDate] = useState(() =>
    formatUtcTimestamp(validation.completedAt ?? validation.createdAt, { seconds: true }),
  );

  useEffect(() => {
    closeRef.current?.focus();
    const panel = panelRef.current;
    if (!panel) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        panel!.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    panel.addEventListener("keydown", onKeyDown);
    return () => panel.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const isConversation = questionType === "conversation";
  const withReplay = assessmentCase(validation);
  const replayTurns = withReplay?.replayTurns ?? [];
  const rollup = withReplay?.dimensionRollup ?? [];
  const openEndedCases = validation.results.filter(
    (result) => result.testCaseId !== CONVERSATION_ASSESSMENT_CASE_ID,
  );
  const judge = withReplay ? judgeFooter(withReplay) : null;

  return (
    <div
      className="replay-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="replay-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="replay-log-title"
        ref={panelRef}
      >
        <div className="replay-head">
          <div className="min-w-0">
            <h2 className="replay-title" id="replay-log-title">
              Replay log
            </h2>
            <p className="replay-sub">
              {isConversation ? "Reference Conversation" : "Reference Answer"} replay · issued {issueDate} ·{" "}
              {validation.modelId ?? "model not recorded"}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Stamp tone={validation.passed ? "ready" : "danger"}>{validation.passed ? "Passed" : "Failed"}</Stamp>
            <button ref={closeRef} type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              Close
            </button>
          </div>
        </div>

        <div className="replay-body space-y-6">
          {validation.error ? (
            <div className="note note-danger">
              <span className="note-title">Validation failed</span>
              {validation.error}
            </div>
          ) : null}

          <section aria-label="Replay log">
            <h3 className="replay-section-title">Replay log</h3>
            {isConversation ? (
              replayTurns.length > 0 ? (
                <div className="mt-2 space-y-3">
                  {replayTurns.map((entry, index) => (
                    <div key={`${entry.role}-${entry.turn ?? index}-${index}`} className="replay-entry">
                      <div className="replay-entry-label">
                        {entry.role === "examinee" ? `Examinee · Turn ${entry.turn ?? index + 1}` : "Agent"}
                      </div>
                      <pre className="mono-block whitespace-pre-wrap text-[12px] leading-relaxed">{entry.content}</pre>
                    </div>
                  ))}
                  {withReplay?.replayInput?.submission !== undefined ? (
                    <div className="replay-entry">
                      <div className="replay-entry-label">Examinee · Declared Submission</div>
                      <pre className="mono-block whitespace-pre-wrap text-[12px] leading-relaxed">
                        {withReplay.replayInput.submission}
                      </pre>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                  This certificate was issued before the replay log was stored. The stored case judgements and
                  dimension roll-up below are all that is available; run Validation again to record the replay.
                </p>
              )
            ) : (
              <div className="mt-2 space-y-4">
                {openEndedCases.map((result) => (
                  <div key={result.testCaseId} className="replay-entry">
                    <div className="replay-entry-label">{result.label}</div>
                    {result.error ? <p className="text-[12px] text-signal">{result.error}</p> : null}
                    {result.replayInput?.testCaseInput !== undefined ? (
                      <>
                        <div className="mt-2 text-[11px] font-bold uppercase tracking-wide text-faint">Input</div>
                        <pre className="mono-block whitespace-pre-wrap text-[12px] leading-relaxed">
                          {result.replayInput.testCaseInput}
                        </pre>
                      </>
                    ) : null}
                    {result.replayInput?.referenceAnswer !== undefined ? (
                      <>
                        <div className="mt-2 text-[11px] font-bold uppercase tracking-wide text-faint">
                          Reference answer
                        </div>
                        <pre className="mono-block whitespace-pre-wrap text-[12px] leading-relaxed">
                          {result.replayInput.referenceAnswer}
                        </pre>
                      </>
                    ) : null}
                    {result.agentOutput ? (
                      <>
                        <div className="mt-2 text-[11px] font-bold uppercase tracking-wide text-faint">Output</div>
                        <pre className="mono-block whitespace-pre-wrap text-[12px] leading-relaxed">
                          {result.agentOutput}
                        </pre>
                      </>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>

          {isConversation && rollup.length > 0 ? (
            <section aria-label="Dimension scores">
              <h3 className="replay-section-title">Dimension scores</h3>
              <div className="mt-2">
                <DimensionTable rollup={rollup} total={withReplay?.weightedTotal ?? null} />
              </div>
            </section>
          ) : null}

          {isConversation && withReplay ? (
            <FieldEvidenceGroups outputFields={withReplay.fields} promptFields={withReplay.promptFields} />
          ) : null}

          {!isConversation
            ? openEndedCases.map((result) =>
                result.dimensionRollup && result.dimensionRollup.length > 0 ? (
                  <section key={`${result.testCaseId}-rollup`} aria-label={`Dimension scores for ${result.label}`}>
                    <h3 className="replay-section-title">Dimension scores · {result.label}</h3>
                    <div className="mt-2">
                      <DimensionTable rollup={result.dimensionRollup} total={result.weightedTotal ?? null} />
                    </div>
                    <div className="mt-4">
                      <FieldEvidenceGroups outputFields={result.fields} promptFields={result.promptFields} />
                    </div>
                  </section>
                ) : null,
              )
            : null}

          {judge ? (
            <p className="border-t border-rule pt-3 text-[12px] leading-relaxed text-faint">{judge}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
