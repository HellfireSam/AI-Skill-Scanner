"use client";

/**
 * The Validation replay log (#129, #133).
 *
 * A full-width modal that shows the stored Validation replay: the interleaved
 * examinee / Agent Turns (or, for an Open-Ended Prompt, each Test Case's input,
 * Reference Answer and Agent output), the dimension roll-up, the per-field judge
 * evidence grouped by dimension, and the judge identity. Everything rendered here
 * comes from what the certificate stored at Validation time — the dialog never
 * recomputes history from the current configuration.
 *
 * The keyboard contract lives in the shared Dialog primitive; the parent returns
 * focus to its trigger after unmount.
 */

import { useRef, useState } from "react";
import {
  CONVERSATION_ASSESSMENT_CASE_ID,
  type QuestionType,
  type ValidationCaseResult,
  type ValidationDimensionRollup,
  type ValidationRecord,
  type ValidationReplayTurn,
} from "@/lib/types";
import { Dialog } from "@/components/Dialog";
import { ChatMarkdown } from "@/components/examinee/ChatMarkdown";
import { FieldEvidenceSection } from "@/components/scoring/ScoreExplanation";
import { formatScore, formatUtcTimestamp } from "@/lib/format";
import { Stamp } from "@/components/ui";
import { VALIDATION_CASE_COPY, VALIDATION_STATUS_COPY } from "@/lib/vocabulary";

function judgeFooter(result: ValidationCaseResult | null): string | null {
  const judge = result?.judge;
  if (!judge) return null;
  const passes = `${judge.passes} pass${judge.passes === 1 ? "" : "es"}`;
  const agreement = typeof judge.agreement === "number" ? ` · agreement ${judge.agreement}` : "";
  return `Judged by ${judge.modelId} · protocol v${judge.protocolVersion} · ${passes}${agreement}`;
}

function DimensionTable({ rollup, total }: { rollup: ValidationDimensionRollup[]; total: number | null }) {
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

/** One entry of the replay: a role label and the stored content. */
function ReplayEntry({
  roleLabel,
  content,
  markdown = false,
}: {
  roleLabel: string;
  content: string;
  markdown?: boolean;
}) {
  return (
    <div className="replay-entry">
      <div className="replay-entry-label">{roleLabel}</div>
      {markdown ? (
        <ChatMarkdown>{content}</ChatMarkdown>
      ) : (
        <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-graphite">{content}</p>
      )}
    </div>
  );
}

function FieldEvidenceGroups({
  outputFields,
  promptFields,
  conversation,
}: {
  outputFields: ValidationCaseResult["fields"];
  promptFields: ValidationCaseResult["fields"];
  conversation: boolean;
}) {
  return (
    <>
      <FieldEvidenceSection
        fields={outputFields}
        title={conversation ? "Deliverable field evidence" : "Output field evidence"}
        lead="Each field as the judge saw it, with the instruction, measurement and evidence it recorded."
      />
      <FieldEvidenceSection
        fields={promptFields}
        title={conversation ? "Conversation field evidence" : "Prompt field evidence"}
        lead={
          conversation
            ? "The prompting behaviour the judge found in the active-path Turns, field by field."
            : "The prompting behaviour the judge found in the replayed prompt, field by field."
        }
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
  const closeRef = useRef<HTMLButtonElement>(null);
  const [issueDate] = useState(() =>
    formatUtcTimestamp(validation.completedAt ?? validation.createdAt, { seconds: true }),
  );

  const isConversation = questionType === "conversation";
  const withReplay = assessmentCase(validation);
  // A Conversation run that failed before the assessment case existed still stored
  // each replayed Turn as a `turn-N` case: rebuild the log from that stored truth
  // rather than calling a fresh failure an old certificate.
  const turnCases = validation.results.filter((result) => result.testCaseId.startsWith("turn-"));
  const fallbackReplay: ValidationReplayTurn[] = [];
  for (const result of turnCases) {
    const turn = Number(result.testCaseId.replace("turn-", ""));
    const input = result.replayInput?.turns?.[result.replayInput.turns.length - 1];
    if (input !== undefined) fallbackReplay.push({ role: "examinee", turn, content: input });
    if (result.agentOutput) fallbackReplay.push({ role: "agent", turn, content: result.agentOutput });
  }
  const replayTurns = withReplay?.replayTurns ?? fallbackReplay;
  const rollup = withReplay?.dimensionRollup ?? [];
  const openEndedCases = validation.results.filter(
    (result) => result.testCaseId !== CONVERSATION_ASSESSMENT_CASE_ID,
  );
  const judge = withReplay ? judgeFooter(withReplay) : null;

  return (
    <Dialog
      labelledBy="replay-log-title"
      onClose={onClose}
      initialFocus={closeRef}
      panelClassName="dialog-panel dialog-panel-wide"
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
          <Stamp tone={VALIDATION_STATUS_COPY[validation.passed ? "passed" : "failed"].tone}>
            {VALIDATION_STATUS_COPY[validation.passed ? "passed" : "failed"].label}
          </Stamp>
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
              <div className="replay-transcript">
                {replayTurns.map((entry, index) => (
                  <ReplayEntry
                    key={`${entry.role}-${entry.turn ?? index}-${index}`}
                    roleLabel={entry.role === "examinee" ? `Examinee · Turn ${entry.turn ?? index + 1}` : "Agent"}
                    content={entry.content}
                    markdown={entry.role === "agent"}
                  />
                ))}
                {withReplay?.replayInput?.submission !== undefined ? (
                  <ReplayEntry roleLabel="Examinee · Declared Submission" content={withReplay.replayInput.submission} />
                ) : null}
              </div>
            ) : (
              <p className="mt-2 text-[13px] leading-relaxed text-muted">
                No replay log was stored with this certificate. The stored case results, dimension roll-up and field
                judgements below are all that is available; run Validation again to record the replay.
              </p>
            )
          ) : (
            <div className="replay-transcript">
              {openEndedCases.map((result) => (
                <div key={result.testCaseId} className="space-y-3 border-b border-rule pb-4 last:border-b-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-[13px] font-bold text-ink">{result.label}</span>
                    <Stamp tone={VALIDATION_CASE_COPY[result.passed ? "judged" : "unjudged"].tone}>
                      {VALIDATION_CASE_COPY[result.passed ? "judged" : "unjudged"].label}
                    </Stamp>
                  </div>
                  {result.error ? <p className="text-[12px] text-signal">{result.error}</p> : null}
                  {result.replayInput?.testCaseInput !== undefined ? (
                    <ReplayEntry roleLabel="Input" content={result.replayInput.testCaseInput} />
                  ) : null}
                  {result.replayInput?.referenceAnswer !== undefined ? (
                    <ReplayEntry roleLabel="Reference answer" content={result.replayInput.referenceAnswer} />
                  ) : null}
                  {result.agentOutput ? <ReplayEntry roleLabel="Agent" content={result.agentOutput} markdown /> : null}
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
          <FieldEvidenceGroups
            outputFields={withReplay.fields}
            promptFields={withReplay.promptFields}
            conversation
          />
        ) : null}

        {!isConversation
          ? openEndedCases.map((result) => (
              <section key={`${result.testCaseId}-fields`} aria-label={`Field evidence for ${result.label}`}>
                <h3 className="replay-section-title">Field evidence · {result.label}</h3>
                <div className="mt-4">
                  <FieldEvidenceGroups
                    outputFields={result.fields}
                    promptFields={result.promptFields}
                    conversation={false}
                  />
                </div>
              </section>
            ))
          : null}

        {judge ? <p className="border-t border-rule pt-3 text-[12px] leading-relaxed text-faint">{judge}</p> : null}
      </div>
    </Dialog>
  );
}
