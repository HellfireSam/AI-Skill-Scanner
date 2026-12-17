"use client";

/**
 * The Validation replay log (#129, #133, #139).
 *
 * A full-width modal that shows the stored Validation replay, read one section at
 * a time through the shared section switcher — the same primitive the Session
 * report and the Scoring tab use, configured dialog-local so switching a section
 * never writes the URL hash. A Conversation replay opens on **Overview** (the
 * validation status, issued date, assessor model, dimension roll-up and assessor
 * identity), then **Transcript** (the stored replay Turns: each examinee input and
 * the Agent reply that was judged as the deliverable) and **Scoring** (the
 * Session report's Scoring presentation, fed from the certificate's stored
 * dimension roll-up and field judgements: the Score plate, then the Deliverable
 * and Conversation field breakdowns with no Feedback block and no peer
 * comparisons — #192). An Open-Ended replay offers **Replay** (each Test Case's
 * input, Reference Answer and Agent output) and **Field evidence**.
 *
 * Everything rendered here comes from what the certificate stored at Validation
 * time — the dialog never recomputes history from the current configuration. The
 * failed-validation note and the "no replay log stored" state sit in the section
 * they describe. A failed Conversation replay also names the Turn it halted on,
 * so an execution failure is explainable without a database query (#146). The
 * modal head (title, subtitle, status stamp, Close) is unchanged.
 *
 * #183 adds exactly three edit links in the dialog footer — **Edit scoring
 * rubric**, **Edit system prompt** and **Edit reference turns**. Each closes the
 * log, switches the workbench to the matching tab through the page-level tab
 * navigation seam (`useConfigNavigation`) and scrolls the matching section into
 * view. The footer adds no second Close: the header keeps the one Close, and the
 * Dialog primitive's focus containment and Escape behaviour are untouched.
 *
 * The keyboard contract lives in the shared Dialog primitive; the parent returns
 * focus to its trigger after unmount.
 */

import { useRef, useState } from "react";
import {
  CONVERSATION_ASSESSMENT_CASE_ID,
  type DimensionWeights,
  type FieldDimension,
  type QuestionType,
  type ValidationCaseResult,
  type ValidationDimensionRollup,
  type ValidationEffectiveWeights,
  type ValidationRecord,
  type ValidationReplayTurn,
} from "@/lib/types";
import {
  conversationTurnFailures,
  conversationTurnNumberOf,
  validationScorePresentation,
} from "@/lib/validation-report";
import {
  validationWeightsLabel,
  validationWeightsSourceLabel,
  validationWeightsStale,
} from "@/lib/validation-weights";
import { replayLogEditTargets } from "@/lib/question-config";
import { useConfigNavigation } from "@/components/config/ConfigEditor";
import { Dialog } from "@/components/Dialog";
import { ReportScorePlate } from "@/components/report/ReportScoreSection";
import {
  ReportFieldBreakdown,
  REPORT_BREAKDOWN_SUBTITLE,
  reportBreakdownTitle,
  reportDimensionName,
} from "@/components/report/ReportFieldEvidence";
import { SectionSwitcher, type SectionDefinition } from "@/components/SectionSwitcher";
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
  return `Assessed by ${judge.modelId} · ${passes}${agreement}`;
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

/**
 * The effective dimension weights and their source (#428), read from the
 * certificate itself. A legacy certificate without recorded weights reads with
 * the Question's recorded weights or a clear unknown; a stale marker compares
 * the stored/used weights with the owning Assessment's current weights.
 */
function ValidationWeightsNote({
  effective,
  stale,
}: {
  effective: ValidationEffectiveWeights | null;
  stale: boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="kv">
        <div className="kv-row">
          <span className="kv-key">Effective weights</span>
          <span className="kv-val text-[12px]">
            {effective ? validationWeightsLabel(effective.weights) : "Unknown — no recorded weights"}
          </span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Weights source</span>
          <span className="kv-val text-[12px]">
            {effective ? validationWeightsSourceLabel(effective) : "Unknown"}
            {effective?.reason ? (
              <span className="mt-0.5 block text-muted">{effective.reason}</span>
            ) : null}
          </span>
        </div>
      </div>
      {stale ? (
        <div className="note note-warn">
          <span className="note-title">
            <Stamp tone="pending">Needs revalidation</Stamp>
          </span>
          The owning Assessment&apos;s weights changed since this Result was issued. The stored Reference Score and
          dimension roll-up keep the weights they used; run validation again to refresh them.
        </div>
      ) : null}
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

/** The Open-Ended replay's field evidence: the judge's stored fields, by dimension. */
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
        title="Output field evidence"
        lead="Each field as the judge saw it, with the instruction, measurement and evidence it recorded."
      />
      <FieldEvidenceSection
        fields={promptFields}
        title="Prompt field evidence"
        lead="The prompting behaviour the judge found in the replayed prompt, field by field."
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

/** The "no replay log stored" explanation, shown by the section that would hold it. */
function NoReplayLogNote() {
  return (
    <p className="text-[13px] leading-relaxed text-muted">
      No replay log was stored with this certificate. The stored case results, dimension roll-up and field judgements
      below are all that is available; run Validation again to record the replay.
    </p>
  );
}

/** The replay as stored for an Open-Ended Prompt: one block per Test Case. */
function OpenEndedReplay({ results }: { results: ValidationCaseResult[] }) {
  return (
    <div className="replay-transcript">
      {results.map((result) => (
        <div
          key={result.testCaseId}
          className="space-y-3 border-b border-rule pb-4 last:border-b-0 last:pb-0"
        >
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
  );
}

export function ReplayLogDialog({
  validation,
  questionType,
  currentAssessmentWeights = null,
  onClose,
}: {
  validation: ValidationRecord;
  questionType: QuestionType;
  /** The owning Assessment's current weights for the stale marker (#428). */
  currentAssessmentWeights?: DimensionWeights | null;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [issueDate] = useState(() =>
    formatUtcTimestamp(validation.completedAt ?? validation.createdAt, { seconds: true }),
  );

  const isConversation = questionType === "conversation";
  const effectiveWeights = validation.effectiveWeights ?? null;
  const weightsStale = validationWeightsStale(effectiveWeights, currentAssessmentWeights);
  const withReplay = assessmentCase(validation);
  // A Conversation run that failed before the assessment case existed still stored
  // each replayed Turn as a `turn-N` case: rebuild the log from that stored truth
  // rather than calling a fresh failure an old certificate.
  const turnCases = validation.results.filter(
    (result) => conversationTurnNumberOf(result.testCaseId) !== null,
  );
  const fallbackReplay: ValidationReplayTurn[] = [];
  for (const result of turnCases) {
    const turn = conversationTurnNumberOf(result.testCaseId);
    if (turn === null) continue;
    const input = result.replayInput?.turns?.[result.replayInput.turns.length - 1];
    if (input !== undefined) fallbackReplay.push({ role: "examinee", turn, content: input });
    if (result.agentOutput) fallbackReplay.push({ role: "agent", turn, content: result.agentOutput });
  }
  const replayTurns = withReplay?.replayTurns ?? fallbackReplay;
  const rollup = withReplay?.dimensionRollup ?? [];
  const openEndedCases = validation.results.filter(
    (result) => result.testCaseId !== CONVERSATION_ASSESSMENT_CASE_ID,
  );
  // Only the cases that actually stored field evidence need a Field report section.
  const fieldEvidenceCases = openEndedCases.filter(
    (result) => result.fields.length > 0 || result.promptFields.length > 0,
  );
  const judge = withReplay ? judgeFooter(withReplay) : null;
  const statusCopy = VALIDATION_STATUS_COPY[validation.passed ? "passed" : "failed"];
  // A failed Conversation replay stores its reason on the Turn it halted on. The
  // certificate's own error names the failure; the stored Turn cases name where,
  // so the dialog opens on an explanation instead of an unexplained "Execution
  // failed" (#146). Legacy certificates with no row error still explain
  // themselves from their Turn cases.
  const turnFailures = isConversation ? conversationTurnFailures(validation.results) : [];
  const turnFailureByTurn = new Map(turnFailures.map((failure) => [failure.turn, failure.message]));
  const failureReason = validation.error ?? turnFailures[0]?.message ?? null;
  const haltedTurns = turnFailures.map((failure) => failure.turn);

  // #192: the Scoring section mirrors the Session report's Scoring tab from the
  // certificate's stored dimension roll-up and field judgements. Either half
  // degrades to an explicit explanation when the certificate stored no roll-up
  // or no judged field evidence, so no figure or field is ever fabricated.
  const scorePresentation = withReplay
    ? validationScorePresentation(rollup, withReplay.weightedTotal ?? null, {
        output: withReplay.fields,
        prompt: withReplay.promptFields,
      })
    : null;
  const dimensionScore = (dimension: FieldDimension): number | null =>
    rollup.find((entry) => entry.dimension === dimension)?.score ?? null;
  const storedFieldEvidence =
    withReplay !== null && (withReplay.fields.length > 0 || withReplay.promptFields.length > 0);

  // #183: exactly three edit links, the only way into the configuration sections
  // from a stored replay. Each closes the log, switches the matching tab through
  // the page-level shell and scrolls that section into view.
  const { navigateToConfigSection } = useConfigNavigation();
  const editTargets = replayLogEditTargets(questionType);

  const failedNote = failureReason ? (
    <div className="note note-danger">
      <span className="note-title">Validation failed</span>
      <span className="block">{failureReason}</span>
      {haltedTurns.length > 0 ? (
        <span className="mt-1 block">The replay halted on Turn {haltedTurns.join(", ")}.</span>
      ) : null}
    </div>
  ) : null;

  const sections: SectionDefinition[] = [];

  if (isConversation) {
    sections.push({
      id: "overview",
      label: "Overview",
      content: (
        <div className="space-y-6">
          {failedNote}
          <div className="kv">
            <div className="kv-row">
              <span className="kv-key">Validation</span>
              <span className="kv-val">{statusCopy.label}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Issued</span>
              <span className="kv-val">{issueDate}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Assessor model</span>
              <span className="kv-val text-[12px]">{validation.modelId ?? "model not recorded"}</span>
            </div>
          </div>
          <ValidationWeightsNote effective={effectiveWeights} stale={weightsStale} />
          {rollup.length > 0 ? (
            <section aria-label="Dimension scores">
              <h3 className="replay-section-title">Dimension scores</h3>
              <div className="mt-2">
                <DimensionTable rollup={rollup} total={withReplay?.weightedTotal ?? null} />
              </div>
            </section>
          ) : null}
          {judge ? <p className="text-[12px] leading-relaxed text-faint">{judge}</p> : null}
        </div>
      ),
    });

    sections.push({
      id: "transcript",
      label: "Transcript",
      content:
        replayTurns.length > 0 ? (
          <div className="replay-transcript">
            {replayTurns.map((entry, index) => {
              const turn = entry.turn;
              // Name the stored failure once, after the Turn's last entry, so the
              // operator sees which replayed Turn halted and why.
              const endsTurn =
                index === replayTurns.length - 1 || replayTurns[index + 1]?.turn !== turn;
              const turnError = turn !== undefined && endsTurn ? turnFailureByTurn.get(turn) : undefined;
              return (
                <div key={`${entry.role}-${entry.turn ?? index}-${index}`} className="space-y-1">
                  <ReplayEntry
                    roleLabel={entry.role === "examinee" ? `Examinee · Turn ${entry.turn ?? index + 1}` : "Agent"}
                    content={entry.content}
                    markdown={entry.role === "agent"}
                  />
                  {turnError ? (
                    <p className="text-[12px] leading-relaxed text-signal">{turnError}</p>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <NoReplayLogNote />
        ),
    });

    // Every Conversation replay has the three named sections (#139). The Scoring
    // section is the Session report's Scoring tab presentation (#192): the Score
    // plate from the stored roll-up, then the report-style collapsed field rows
    // for the Deliverable and Conversation dimensions — with no Feedback block and
    // no peer comparison, because those are report-only aids.
    sections.push({
      id: "scoring",
      label: "Scoring",
      content: (
        <div className="space-y-6">
          {scorePresentation ? (
            <ReportScorePlate presentation={scorePresentation} />
          ) : (
            <p className="text-[12.5px] leading-relaxed text-muted">
              No weighted score was stored with this certificate, so no score is shown — run Validation
              again to record one
            </p>
          )}
          {withReplay !== null && storedFieldEvidence ? (
            <>
              {withReplay.fields.length > 0 ? (
                <ReportFieldBreakdown
                  title={reportBreakdownTitle("conversation", "output")}
                  dimensionName={reportDimensionName("conversation", "output")}
                  subtitle={REPORT_BREAKDOWN_SUBTITLE}
                  fields={withReplay.fields}
                  dimensionScore={dimensionScore("output")}
                  variant="replay"
                />
              ) : (
                <p className="text-[12.5px] leading-relaxed text-muted">
                  No judged Deliverable field evidence was stored for this replay
                </p>
              )}
              {withReplay.promptFields.length > 0 ? (
                <ReportFieldBreakdown
                  title={reportBreakdownTitle("conversation", "prompt")}
                  dimensionName={reportDimensionName("conversation", "prompt")}
                  subtitle={REPORT_BREAKDOWN_SUBTITLE}
                  fields={withReplay.promptFields}
                  dimensionScore={dimensionScore("prompt")}
                  variant="replay"
                />
              ) : (
                <p className="text-[12.5px] leading-relaxed text-muted">
                  No judged Conversation field evidence was stored for this replay
                </p>
              )}
            </>
          ) : (
            <p className="text-[12.5px] leading-relaxed text-muted">
              No judged field evidence was stored for this replay — run Validation again to record it
            </p>
          )}
        </div>
      ),
    });
  } else {
    sections.push({
      id: "replay",
      label: "Replay",
      content: (
        <div className="space-y-6">
          {failedNote}
          <ValidationWeightsNote effective={effectiveWeights} stale={weightsStale} />
          {openEndedCases.length > 0 ? <OpenEndedReplay results={openEndedCases} /> : <NoReplayLogNote />}
        </div>
      ),
    });

    if (fieldEvidenceCases.length > 0) {
      sections.push({
        id: "field-evidence",
        label: "Field evidence",
        content: (
          <div className="space-y-6">
            {fieldEvidenceCases.map((result) => (
              <section key={`${result.testCaseId}-fields`} aria-label={`Field evidence for ${result.label}`}>
                <h3 className="replay-section-title">Field evidence · {result.label}</h3>
                <div className="mt-4">
                  <FieldEvidenceGroups outputFields={result.fields} promptFields={result.promptFields} />
                </div>
              </section>
            ))}
          </div>
        ),
      });
    }
  }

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
            {isConversation ? "Reference conversation" : "Reference answer"} replay · issued {issueDate} ·{" "}
            {validation.modelId ?? "model not recorded"}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {weightsStale ? <Stamp tone="pending">Needs revalidation</Stamp> : null}
          <Stamp tone={statusCopy.tone}>{statusCopy.label}</Stamp>
          <button ref={closeRef} type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      <div className="replay-body">
        <SectionSwitcher
          sections={sections}
          ariaLabel="Replay log sections"
          idPrefix="replay"
          panelClassName="pt-5"
        />
      </div>

      <div className="replay-foot">
        <div className="replay-actions">
          {editTargets.map((target) => (
            <button
              key={target.label}
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                onClose();
                navigateToConfigSection(target.section, target.sectionId);
              }}
            >
              {target.label}
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
