/**
 * The Session report: one read-only record for a stored Attempt or Preview
 * Session (ticket #22, ADR-0020), arranged as clickable sections (ticket #89).
 *
 * The report is linked from the admin Session register and from an employee's own
 * Attempt history, which share this one read-only route. It never offers an action and never prints
 * a score for an unscored Conversation Attempt: it prints what the engine froze —
 * the Session's operational facts, the active transcript with per-Turn
 * tokens/latency/model and
 * Artifacts, and the confirmed final response — or, for a scored Question Type,
 * the stored EvaluationResult with dimension and field evidence. Guardrail
 * warnings, blocks and refused prompts are read inline in the Transcript where
 * they happened (issue #141), never in a separate table. Signed download URLs
 * are passed in from the Session report read model (#359) so this component
 * stays free of server-only signing code.
 *
 * Readers arrive with a question ("why this score?", "what did I write?", "which
 * guardrails fired?"), so the record is sectioned rather than one long scroll.
 * A Conversation renders **Scoring · Transcript · Deliverable · Interrupted
 * attempts · Session details**, and a Single prompt renders **Scoring ·
 * Transcript · Interrupted attempts · Session details** (#411) — with only the
 * sections that apply rendered. Scoring opens by default on a scored record (a
 * record with no score opens on its first available section); the Overview, its
 * measurement certificate, dimension strip and conversation facts strip are
 * retired (#178).
 */

import {
  AgentOutputPanel,
  AnswerKey,
  OrderingAnswer,
  ResultWarnings,
} from "@/components/EvaluationResultView";
import { ReportScoreSection } from "@/components/report/ReportScoreSection";
import {
  ReportFieldBreakdown,
  REPORT_BREAKDOWN_SUBTITLE,
  reportBreakdownTitle,
  reportDimensionName,
  type ReportFieldAids,
} from "@/components/report/ReportFieldEvidence";
import { ReportSections, type ReportSectionDefinition } from "@/components/report/ReportSections";
import { SectionHeading, Stamp } from "@/components/ui";
import { ChatMarkdown } from "@/components/examinee/ChatMarkdown";
import type {
  SessionReport as SessionReportModel,
  SinglePromptTranscript,
  SinglePromptTranscriptTurn,
} from "@/lib/engine/session-report";
import type { PeerComparison, PeerTrackView } from "@/lib/peer-comparison";
import { peerTrackFor } from "@/lib/peer-comparison";
import { relatedCourseNamesForBehaviour, type FeedbackBehaviour } from "@/lib/classification-taxonomy";
import type {
  ConversationTurnEvidence,
  InterruptedAttemptState,
  RecordedGuardrailVerdict,
  RefusedAttemptState,
  TurnInputEvidence,
} from "@/lib/engine/types";
import { reportTranscriptEntries } from "@/lib/report-transcript";
import { formatBytes, formatScore, formatUtcTimestamp } from "@/lib/format";
import { blockedMessageNotice, guardrailRuleLabel, screeningCategoryLabel } from "@/lib/guardrail-notices";
import {
  ARTIFACT_KIND_COPY,
  ARTIFACT_SCAN_STATUS_COPY,
  GUARDRAIL_OUTCOME_COPY,
} from "@/lib/vocabulary";
import { displayWeightedTotal, formatDuration } from "@/lib/scoring";
import {
  ATTEMPT_AGGREGATION_LABELS,
  QUESTION_TYPE_LABELS,
  type EvaluationResult,
  type FieldDimension,
  type QuestionType,
} from "@/lib/types";

/**
 * The Session's operational facts: who took it, what it asked, when it ran, the
 * model that answered and the Attempt behind it. It is its own section because an
 * audit read is deliberately a different task from reading the result: the
 * Session details stay one click away and never push the record down the page.
 *
 * The Question key, the delivered image-materials row and the closing evidence
 * sentence are retired (#178), and the rows carry the role sizes rather than
 * per-row overrides: values 14px, keys 13px.
 */
function SessionDetailsSection({ report }: { report: SessionReportModel }) {
  const attempt = report.attempt;
  const scoredTotal = report.result ? displayWeightedTotal(report.result) : (attempt?.weightedTotal ?? null);
  return (
    <section className="plate" aria-label="Session details">
      <div className="plate-head">
        <SectionHeading title="Session details" />
      </div>
      <div className="plate-body">
        <dl className="kv">
          <div className="kv-row">
            <dt className="kv-key">Question</dt>
            <dd className="kv-val">{report.questionTitle}</dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Department</dt>
            <dd className="kv-val">{report.departmentName}</dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Question type</dt>
            <dd className="kv-val">{QUESTION_TYPE_LABELS[report.questionType]}</dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Examinee</dt>
            <dd className="kv-val">
              {report.employee ? report.employee.name : "Not attributed — Preview Session"}
            </dd>
          </div>
          {report.employee ? (
            <div className="kv-row">
              <dt className="kv-key">Job title</dt>
              <dd className="kv-val">{report.employee.jobTitle ?? "—"}</dd>
            </div>
          ) : null}
          <div className="kv-row">
            <dt className="kv-key">Started</dt>
            <dd className="kv-val num">{formatUtcTimestamp(report.startedAt, { seconds: true })}</dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Finished</dt>
            <dd className="kv-val num">{formatUtcTimestamp(report.endedAt, { seconds: true })}</dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Provider model</dt>
            <dd className="kv-val">{report.modelId ?? "— (no model call)"}</dd>
          </div>
          {report.tokenGoal !== null ? (
            <div className="kv-row">
              <dt className="kv-key">Target token usage</dt>
              <dd className="kv-val num">{report.tokenGoal.toLocaleString()}</dd>
            </div>
          ) : null}
          <div className="kv-row">
            <dt className="kv-key">Score</dt>
            <dd className="kv-val num">{scoredTotal !== null ? `${formatScore(scoredTotal)}/100` : "—"}</dd>
          </div>
          {attempt ? (
            <div className="kv-row">
              <dt className="kv-key">Attempt policy</dt>
              <dd className="kv-val">
                {attempt.unlimitedAttempts
                  ? "Unlimited attempts"
                  : `${attempt.maxAttempts} attempt${attempt.maxAttempts === 1 ? "" : "s"}`}{" "}
                · {ATTEMPT_AGGREGATION_LABELS[attempt.attemptAggregation]}
              </dd>
            </div>
          ) : null}
        </dl>
      </div>
    </section>
  );
}

/** Artifact rows, with an app-signed download link when the page minted one. */
function ArtifactRows({
  report,
  artifactIds,
  artifactUrls,
  emptyLabel,
}: {
  report: SessionReportModel;
  artifactIds: number[];
  artifactUrls: Record<number, string>;
  emptyLabel: string;
}) {
  const artifacts = report.artifacts.filter((artifact) => artifactIds.includes(artifact.id));
  if (artifacts.length === 0) {
    return <p className="text-[12px] text-muted">{emptyLabel}</p>;
  }
  return (
    <ul className="divide-y divide-rule border border-hairline">
      {artifacts.map((artifact) => (
        <li key={artifact.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <span className="min-w-0">
            <span className="block truncate text-[12.5px] text-ink">{artifact.filename}</span>
            <span className="text-[13px] text-faint">
              {ARTIFACT_KIND_COPY[artifact.kind]} · {artifact.mimeType} · {formatBytes(artifact.sizeBytes)} ·{" "}
              {ARTIFACT_SCAN_STATUS_COPY[artifact.scanStatus].label}
            </span>
          </span>
          {artifactUrls[artifact.id] ? (
            <a
              className="text-[13px] text-orange underline decoration-orange/40 underline-offset-[3px] hover:decoration-orange"
              href={artifactUrls[artifact.id]}
            >
              Download
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * One recorded guardrail warning or block, read inline where it happened (#141).
 *
 * Only warn/block verdicts ever reach this component: the shared copy map names
 * the rule (or the screening categories), the reason says why, and a classifier
 * outage keeps its unavailable marker. Allow verdicts are everyday bookkeeping and
 * are never rendered.
 */
export function InlineGuardrailNotice({ verdict }: { verdict: RecordedGuardrailVerdict }) {
  const outcome = GUARDRAIL_OUTCOME_COPY[verdict.outcome];
  const ruleCopy = guardrailRuleLabel(verdict.rule);
  // The rule and a category can carry the same words (Duplicate submission): show
  // each human-readable label once, in the shared copy.
  const categories = [
    ...new Set((verdict.categories ?? []).map((category) => screeningCategoryLabel(category))),
  ].filter((label) => label !== ruleCopy);
  return (
    <div className={`note ${verdict.outcome === "block" ? "note-danger" : "note-warn"}`}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <Stamp tone={outcome.tone}>{outcome.label}</Stamp>
        <span className="note-title">{ruleCopy}</span>
      </div>
      {categories.length > 0 ? (
        <p className="text-[11.5px] leading-relaxed text-faint">{categories.join(", ")}</p>
      ) : null}
      <p className="text-[12.5px] leading-relaxed text-text">{verdict.reason}</p>
      {verdict.source ? (
        <p className="mt-1 text-[11.5px] text-faint">Source: {verdict.source.label}</p>
      ) : null}
      {verdict.unavailable ? (
        <p className="mt-1 text-[12px] text-pending">Screening unavailable</p>
      ) : null}
    </div>
  );
}

/**
 * A blocked message, read inline in the Transcript where it was recorded (#141,
 * #178): the examinee's input verbatim under `Examinee · Blocked message`, with
 * the one notice that names the recorded guardrails by their configuration names
 * (Prompt injection, Relevance check) and why they refused it. It takes no Turn
 * number and states no Attempt bookkeeping.
 */
export function RefusedPromptInline({ attempt }: { attempt: RefusedAttemptState }) {
  const notice = blockedMessageNotice(attempt);
  return (
    <div className="report-blocked border-b border-hairline px-4 py-3 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <span className="text-field-label font-bold text-error">Examinee · Blocked message</span>
      </div>
      <p className="mt-1 whitespace-pre-wrap text-table-row leading-relaxed text-ink">
        {attempt.input.trim() === "" ? "(no text)" : attempt.input}
      </p>
      <div className="note note-danger mt-2">
        <span className="note-title">{notice.title}</span>
        {notice.lines.map((line) => (
          <p key={line.label} className="text-helper leading-relaxed text-text">
            <strong>{line.label}:</strong> {line.text}
          </p>
        ))}
      </div>
    </div>
  );
}

/**
 * One interrupted attempt read inline in the Single prompt Transcript where it
 * happened (#411, #108): the input verbatim, how long it ran and the certainty
 * that no reply was stored and it was not counted.
 */
export function InterruptedPromptInline({ attempt }: { attempt: InterruptedAttemptState }) {
  return (
    <div className="report-blocked border-b border-hairline px-4 py-3 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <span className="text-field-label font-bold text-muted">Examinee · Interrupted attempt</span>
        <span className="text-[12px] text-faint">
          stopped after {formatDuration(attempt.elapsedMs)} · not counted toward the Attempt
        </span>
      </div>
      <p className="mt-1 whitespace-pre-wrap text-table-row leading-relaxed text-ink">
        {attempt.input.trim() === "" ? "(no text)" : attempt.input}
      </p>
      <p className="mt-1 text-[12px] leading-relaxed text-muted">
        The examinee stopped this reply. No reply was recorded and the Session stayed active.
      </p>
    </div>
  );
}

/**
 * Interrupted Turn attempts (#108): a Turn the examinee stopped while the Agent
 * was replying. The written input is retained verbatim; no reply was stored and
 * the attempt is not counted toward the Attempt.
 */
export function InterruptedAttemptsSection({ attempts }: { attempts: SessionReportModel["interruptedAttempts"] }) {
  return (
    <section className="plate" aria-label="Interrupted attempts">
      <div className="plate-head">
        <SectionHeading
          title="Interrupted attempts"
          subtitle="Turns the examinee stopped while the Agent was replying. Retained as evidence; no reply was stored and none became a Turn or an Attempt."
        />
        <Stamp tone="neutral">{attempts.length} interrupted</Stamp>
      </div>
      <div className="space-y-4">
        {attempts.map((attempt) => (
          <div key={`interrupted:${attempt.seq}`} className="border-t border-line pt-3 first:border-t-0 first:pt-0">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[13px] font-bold text-ink">Event {attempt.seq}</span>
              <span className="text-[12px] text-faint">
                stopped after {formatDuration(attempt.elapsedMs) ?? "0ms"} · not counted toward the Attempt
              </span>
            </div>
            <p className="mono-block mt-1 whitespace-pre-wrap text-[12px]">
              {attempt.input.trim() === "" ? "(no text)" : attempt.input}
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              The examinee stopped this reply. No reply was recorded and the Session stayed active. Token use the
              provider had not reported when the run was cancelled is not available; screening and egress spend
              already made stays in the usage and cost records.
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

/** File-input rows (attached uploads and forwarded Materials), with signed links when minted. */
function TurnInputsBlock({
  inputs,
  artifactUrls,
  assetUrls,
}: {
  inputs: TurnInputEvidence[];
  artifactUrls: Record<number, string>;
  assetUrls: Record<number, string>;
}) {
  if (inputs.length === 0) return null;
  return (
    <div className="mt-2 border border-hairline bg-white px-3 py-2">
      <span className="text-[13px] text-faint">File inputs</span>
      <ul className="mt-1.5 space-y-1.5">
        {inputs.map((input, inputIndex) => {
          const url =
            input.artifactId !== null
              ? artifactUrls[input.artifactId]
              : input.questionAssetId !== null
                ? assetUrls[input.questionAssetId]
                : undefined;
          return (
            <li key={`${input.filename}:${inputIndex}`} className="flex flex-wrap items-center gap-2">
              {input.kind === "image" && url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt={input.filename} className="h-12 w-12 border border-hairline object-cover" />
              ) : null}
              <span className="text-[13px] text-muted">
                {input.source === "material" ? "MATERIAL" : "ATTACHED"} · {input.filename} · {input.mimeType} ·{" "}
                {formatBytes(input.sizeBytes)}
                {input.extractedCharacterCount !== null
                  ? ` · ${input.extractedCharacterCount.toLocaleString()} chars extracted`
                  : " · native image part"}
              </span>
              {url ? (
                <a
                  className="text-[13px] text-orange underline decoration-orange/40 underline-offset-[3px] hover:decoration-orange"
                  href={url}
                >
                  Download
                </a>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** One recorded Turn: the examinee's input, the Agent's reply and the measures. */
function TurnRecord({
  report,
  turn,
  turnNumber,
  artifactUrls,
  assetUrls,
}: {
  report: SessionReportModel;
  turn: ConversationTurnEvidence;
  turnNumber: number;
  artifactUrls: Record<number, string>;
  assetUrls: Record<number, string>;
}) {
  return (
    <div className="border-b border-hairline px-4 py-3 last:border-b-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-field-label font-bold text-orange">Examinee · Turn {turnNumber}</span>
        <span className="text-micro text-faint">#{turn.turnId}</span>
      </div>
      <p className="mt-1 whitespace-pre-wrap text-table-row leading-relaxed text-ink">
        {turn.examineeInput ?? "—"}
      </p>
      <TurnInputsBlock inputs={turn.inputs} artifactUrls={artifactUrls} assetUrls={assetUrls} />
      <div className="mt-2 border-t border-hairline pt-2">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-field-label font-bold text-muted">Agent</span>
          <span className="text-micro tabular-nums text-faint">
            {turn.tokens ? `${turn.tokens.total.toLocaleString()} tok` : "— tok"}
            {turn.latencyMs !== null ? ` · ${formatDuration(turn.latencyMs)}` : ""}
            {turn.modelId ? ` · ${turn.modelId}` : ""}
          </span>
        </div>
        <div className="mt-1 text-text">
          <ChatMarkdown className="report-md">{turn.agentOutput ?? "No reply recorded."}</ChatMarkdown>
        </div>
        {turn.artifactIds.length > 0 ? (
          <div className="mt-2 border-t border-hairline pt-2">
            <span className="text-[13px] text-faint">Turn Artifacts</span>
            <ArtifactRows
              report={report}
              artifactIds={turn.artifactIds}
              artifactUrls={artifactUrls}
              emptyLabel="No Artifact metadata available."
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The active path in the order the record was written: the Turns, the guardrail
 * warnings and blocks that fired between them, and the refused prompts that were
 * never Turns (#141). Tool calls and Skill invocations stay recorded but are not
 * rendered here: the application is temporarily hiding that debug detail.
 */
function ActivePathSection({
  report,
  artifactUrls,
  assetUrls,
  turnEventSeqs,
}: {
  report: SessionReportModel;
  artifactUrls: Record<number, string>;
  assetUrls: Record<number, string>;
  turnEventSeqs?: Record<number, number>;
}) {
  const conversation = report.conversation;
  if (!conversation) {
    return (
      <div className="note note-warn">
        <span className="note-title">No Conversation evidence</span>
        The Session has no frozen transcript. The Event log still holds every Turn.
      </div>
    );
  }
  const entries = reportTranscriptEntries({
    turns: conversation.turns,
    verdicts: report.guardrailVerdicts,
    refusedAttempts: report.refusedAttempts,
    ...(turnEventSeqs ? { turnEventSeqs } : {}),
  });
  const turnNumbers = new Map(conversation.turns.map((turn, index) => [turn.turnId, index + 1]));
  return (
    <section className="plate-focus" aria-label="Conversation transcript">
      <div className="plate-head">
        <SectionHeading title="Active path" />
        <Stamp tone="neutral">{conversation.activePathTurnIds.length} Turn records</Stamp>
      </div>
      <div>
        {conversation.turns.length === 0 && report.refusedAttempts.length === 0 ? (
          <p className="px-4 py-4 text-[12.5px] text-muted">No Turns were recorded on the active path.</p>
        ) : null}
        {entries.map((entry) => {
          if (entry.kind === "turn") {
            return (
              <TurnRecord
                key={entry.key}
                report={report}
                turn={entry.turn}
                turnNumber={turnNumbers.get(entry.turn.turnId) ?? 1}
                artifactUrls={artifactUrls}
                assetUrls={assetUrls}
              />
            );
          }
          if (entry.kind === "notice") {
            return (
              <div key={entry.key} className="border-b border-hairline px-4 py-3 last:border-b-0">
                <InlineGuardrailNotice verdict={entry.verdict} />
              </div>
            );
          }
          if (entry.kind === "refused") {
            return <RefusedPromptInline key={entry.key} attempt={entry.attempt} />;
          }
          // A Conversation never places interrupted attempts inline (#108 keeps its
          // own section), so this branch renders nothing for it.
          return null;
        })}
      </div>
      {conversation.displacedTurnIds.length > 0 ? (
        <div className="plate-foot">
          <p className="text-[12px] leading-relaxed text-muted">
            {conversation.displacedTurnIds.length} displaced Turn
            {conversation.displacedTurnIds.length === 1 ? "" : "s"} remain in the Event log (ids{" "}
            {conversation.displacedTurnIds.join(", ")}) and are not part of the assessed active path.
          </p>
        </div>
      ) : null}
    </section>
  );
}

/** One recorded Single prompt Turn: prompt, file inputs, Agent runs and Artifacts. */
function SinglePromptTurnRecord({
  report,
  turn,
  turnNumber,
  artifactUrls,
  assetUrls,
}: {
  report: SessionReportModel;
  turn: SinglePromptTranscriptTurn;
  turnNumber: number;
  artifactUrls: Record<number, string>;
  assetUrls: Record<number, string>;
}) {
  return (
    <div className="border-b border-hairline px-4 py-3 last:border-b-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-field-label font-bold text-orange">Examinee · Turn {turnNumber}</span>
        <span className="text-micro text-faint">#{turn.turnId}</span>
      </div>
      <p className="mt-1 whitespace-pre-wrap text-table-row leading-relaxed text-ink">
        {turn.examineeInput ?? "—"}
      </p>
      <TurnInputsBlock inputs={turn.inputs} artifactUrls={artifactUrls} assetUrls={assetUrls} />
      <div className="mt-2 border-t border-hairline pt-2">
        {turn.runs.length > 0 ? (
          turn.runs.map((run, index) => (
            <div
              key={`${turn.turnId}:run:${run.run}:${index}`}
              className="mt-2 border-t border-hairline pt-2 first:border-t-0 first:pt-0"
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-field-label font-bold text-muted">Agent · Run {run.run + 1}</span>
                <span className="text-micro tabular-nums text-faint">
                  {run.tokens ? `${run.tokens.total.toLocaleString()} tok` : "— tok"}
                  {run.latencyMs !== null ? ` · ${formatDuration(run.latencyMs)}` : ""}
                  {run.modelId ? ` · ${run.modelId}` : ""}
                </span>
              </div>
              <div className="mt-1 text-text">
                <ChatMarkdown className="report-md">
                  {run.agentOutput.length > 0 ? run.agentOutput : "No reply recorded."}
                </ChatMarkdown>
              </div>
            </div>
          ))
        ) : (
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-field-label font-bold text-muted">Agent</span>
          </div>
        )}
        {turn.runs.length === 0 ? (
          <div className="mt-1 text-text">
            <ChatMarkdown className="report-md">{turn.aggregatedReply ?? "No reply recorded."}</ChatMarkdown>
          </div>
        ) : null}
        {turn.artifactIds.length > 0 ? (
          <div className="mt-2 border-t border-hairline pt-2">
            <span className="text-[13px] text-faint">Turn Artifacts</span>
            <ArtifactRows
              report={report}
              artifactIds={turn.artifactIds}
              artifactUrls={artifactUrls}
              emptyLabel="No Artifact metadata available."
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** The historical result-level prompt/reply when no Turn row was kept (never fabricated). */
function SinglePromptStoredResult({ transcript }: { transcript: SinglePromptTranscript }) {
  return (
    <div className="border-b border-hairline px-4 py-3 last:border-b-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-field-label font-bold text-orange">Examinee · Stored prompt</span>
        <span className="text-micro text-faint">Stored result</span>
      </div>
      <p className="mt-1 whitespace-pre-wrap text-table-row leading-relaxed text-ink">
        {transcript.resultPrompt ?? "—"}
      </p>
      <div className="mt-2 border-t border-hairline pt-2">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-field-label font-bold text-muted">Agent</span>
          <span className="text-micro text-faint">Stored aggregate reply</span>
        </div>
        <div className="mt-1 text-text">
          <ChatMarkdown className="report-md">{transcript.resultAgentOutput ?? "No reply recorded."}</ChatMarkdown>
        </div>
      </div>
    </div>
  );
}

/**
 * The Single prompt Transcript (#411): the recorded Turn with its submitted
 * prompt, every Agent Under Test run (or the stored aggregate reply when per-run
 * evidence is unavailable), file inputs, generated Artifacts and the guardrail,
 * refused and interrupted facts in Event order. A record that stored no Turn or
 * result evidence prints the honest no-transcript note instead.
 */
export function SinglePromptTranscriptSection({
  report,
  artifactUrls,
  assetUrls,
  turnEventSeqs,
}: {
  report: SessionReportModel;
  artifactUrls: Record<number, string>;
  assetUrls: Record<number, string>;
  turnEventSeqs?: Record<number, number>;
}) {
  const transcript = report.singlePromptTranscript;
  const turns = transcript?.turns ?? [];
  const entries = reportTranscriptEntries({
    turns,
    verdicts: report.guardrailVerdicts,
    refusedAttempts: report.refusedAttempts,
    interruptedAttempts: report.interruptedAttempts,
    ...(turnEventSeqs ? { turnEventSeqs } : {}),
  });
  const storedResult =
    transcript !== null &&
    turns.length === 0 &&
    (transcript.resultPrompt !== null || transcript.resultAgentOutput !== null)
      ? transcript
      : null;
  const unlinkedArtifactIds = transcript?.artifactIds ?? [];
  const hasEvidence =
    turns.length > 0 || storedResult !== null || unlinkedArtifactIds.length > 0 || entries.length > 0;
  if (!hasEvidence) {
    return (
      <div className="note note-warn">
        <span className="note-title">No transcript evidence</span>
        This Single prompt Session stored no frozen Turn or Agent output evidence.
      </div>
    );
  }
  const turnNumbers = new Map(turns.map((turn, index) => [turn.turnId, index + 1]));
  const runCount = turns.reduce((total, turn) => total + turn.runs.length, 0);
  return (
    <section className="plate-focus" aria-label="Single prompt transcript">
      <div className="plate-head">
        <SectionHeading title="Transcript" />
        {runCount > 0 ? (
          <Stamp tone="neutral">
            {runCount} Agent run{runCount === 1 ? "" : "s"}
          </Stamp>
        ) : null}
      </div>
      <div>
        {storedResult ? <SinglePromptStoredResult transcript={storedResult} /> : null}
        {entries.map((entry) => {
          if (entry.kind === "turn") {
            return (
              <SinglePromptTurnRecord
                key={entry.key}
                report={report}
                turn={entry.turn}
                turnNumber={turnNumbers.get(entry.turn.turnId) ?? 1}
                artifactUrls={artifactUrls}
                assetUrls={assetUrls}
              />
            );
          }
          if (entry.kind === "notice") {
            return (
              <div key={entry.key} className="border-b border-hairline px-4 py-3 last:border-b-0">
                <InlineGuardrailNotice verdict={entry.verdict} />
              </div>
            );
          }
          if (entry.kind === "interrupted") {
            return <InterruptedPromptInline key={entry.key} attempt={entry.attempt} />;
          }
          return <RefusedPromptInline key={entry.key} attempt={entry.attempt} />;
        })}
        {unlinkedArtifactIds.length > 0 ? (
          <div className="border-b border-hairline px-4 py-3 last:border-b-0">
            <span className="text-[13px] text-faint">Generated artifacts</span>
            <ArtifactRows
              report={report}
              artifactIds={unlinkedArtifactIds}
              artifactUrls={artifactUrls}
              emptyLabel="No Artifact metadata available."
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}

/**
 * The Submission confirmed at finish (#143): the final Agent reply on the Active
 * Path, with the files the Agent generated on that path. A historical Attempt
 * keeps whatever Submission it stored; nothing is backfilled or recomputed.
 */
export function SubmissionSection({
  report,
  artifactUrls,
}: {
  report: SessionReportModel;
  artifactUrls: Record<number, string>;
}) {
  const submission = report.conversation?.submission ?? null;
  const attachmentIds = submission?.artifactIds ?? [];
  return (
    <section aria-label="Submission">
      <div className="plate">
        <div className="plate-head">
          <SectionHeading title="Confirmed final response" />
        </div>
        <div className="plate-body">
          {submission && submission.text.trim().length > 0 ? (
            <div className="text-ink">
              <ChatMarkdown className="report-md">{submission.text}</ChatMarkdown>
            </div>
          ) : (
            <p className="text-[12.5px] text-muted">No final reply was stored.</p>
          )}
          <div className="mt-3 border-t border-hairline pt-3">
            <span className="text-[13px] text-muted">Generated files</span>
            <div className="mt-2">
              <ArtifactRows
                report={report}
                artifactIds={attachmentIds}
                artifactUrls={artifactUrls}
                emptyLabel="No files were generated on the Active Path."
              />
            </div>
          </div>
          {report.artifacts.some((artifact) => !attachmentIds.includes(artifact.id)) ? (
            <div className="mt-3 border-t border-hairline pt-3">
              <span className="text-[13px] text-muted">Other Session Artifacts</span>
              <div className="mt-2">
                <ArtifactRows
                  report={report}
                  artifactIds={report.artifacts
                    .map((artifact) => artifact.id)
                    .filter((id) => !attachmentIds.includes(id))}
                  artifactUrls={artifactUrls}
                  emptyLabel="None."
                />
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** The stored dimension score, or null when the result carries none. */
function dimensionScore(result: EvaluationResult, dimension: FieldDimension): number | null {
  return result.dimensions.find((entry) => entry.dimension === dimension)?.score ?? null;
}

/** The viewed scores and their peer tracks, one level each, for the Scoring section. */
interface ReportPeerTracks {
  overall: PeerTrackView | null;
  /** One track per judged dimension, keyed by the stored dimension id. */
  dimensions: Record<FieldDimension, PeerTrackView | null>;
}

/**
 * The report's peer tracks for one stored result (#180): overall, each judged
 * dimension and each stored field. `peerTrackFor` returns null where the viewed
 * measure stored no score or the seam carries no sample, so a comparison is only
 * ever printed for two real values.
 */
function reportPeerTracks(result: EvaluationResult, peers: PeerComparison | null): {
  peers: ReportPeerTracks;
  fieldAids: Record<string, ReportFieldAids>;
} {
  const fieldAids: Record<string, ReportFieldAids> = {};
  for (const field of [...result.fieldResults, ...result.promptFieldResults]) {
    fieldAids[field.key] = {
      peerTrack: peerTrackFor(field.score, peers?.fields[field.key]),
      relatedCourses: [],
    };
  }
  return {
    peers: {
      overall: peerTrackFor(displayWeightedTotal(result), peers?.overall),
      dimensions: {
        output: peerTrackFor(dimensionScore(result, "output"), peers?.dimensions.output),
        prompt: peerTrackFor(dimensionScore(result, "prompt"), peers?.dimensions.prompt),
      },
    },
    fieldAids,
  };
}

/**
 * One dimension's judged fields in the approved collapsed-row presentation: the
 * Deliverable breakdown then the Conversation/Prompt one, so both Question Types
 * share the same pair instead of repeating the two blocks.
 */
function ScoredFieldBreakdowns({
  result,
  questionType,
  peerTracks,
  fieldAids,
  fieldGuidance,
}: {
  result: EvaluationResult;
  questionType: QuestionType;
  peerTracks: ReportPeerTracks;
  fieldAids: Record<string, ReportFieldAids>;
  fieldGuidance: Record<string, string | null>;
}) {
  return (
    <>
      <ReportFieldBreakdown
        title={reportBreakdownTitle(questionType, "output")}
        dimensionName={reportDimensionName(questionType, "output")}
        subtitle={REPORT_BREAKDOWN_SUBTITLE}
        fields={result.fieldResults}
        dimensionScore={dimensionScore(result, "output")}
        peerTrack={peerTracks.dimensions.output}
        fieldAids={fieldAids}
        fieldGuidance={fieldGuidance}
      />
      <ReportFieldBreakdown
        title={reportBreakdownTitle(questionType, "prompt")}
        dimensionName={reportDimensionName(questionType, "prompt")}
        subtitle={REPORT_BREAKDOWN_SUBTITLE}
        fields={result.promptFieldResults}
        dimensionScore={dimensionScore(result, "prompt")}
        peerTrack={peerTracks.dimensions.prompt}
        fieldAids={fieldAids}
        fieldGuidance={fieldGuidance}
      />
    </>
  );
}

/** The scored open-ended or answer-key result, split into readable plates. */
function NonConversationScoring({
  result,
  tokenGoal,
  peerTracks,
  fieldAids,
  fieldGuidance,
  showAgentOutput = true,
}: {
  result: EvaluationResult;
  tokenGoal: number | null;
  peerTracks: ReportPeerTracks;
  fieldAids: Record<string, ReportFieldAids>;
  fieldGuidance: Record<string, string | null>;
  /** Single prompt moves the stored Agent output to its Transcript (#411). */
  showAgentOutput?: boolean;
}) {
  return (
    <div className="space-y-6">
      <ReportScoreSection result={result} tokenGoal={tokenGoal} peerTrack={peerTracks.overall} />
      {result.mc ? <AnswerKey mc={result.mc} /> : null}
      {result.ordering ? <OrderingAnswer ordering={result.ordering} /> : null}
      <ScoredFieldBreakdowns
        result={result}
        questionType={result.type}
        peerTracks={peerTracks}
        fieldAids={fieldAids}
        fieldGuidance={fieldGuidance}
      />
      {showAgentOutput && result.agentOutput ? <AgentOutputPanel agentOutput={result.agentOutput} /> : null}
      <ResultWarnings warnings={result.warnings} />
    </div>
  );
}

export function SessionReport({
  report,
  artifactUrls,
  assetUrls = {},
  turnEventSeqs,
  peerComparison = null,
  fieldBehaviours = {},
}: {
  report: SessionReportModel;
  /** App-signed short-lived download URL per Artifact id, minted by the Session report read model. */
  artifactUrls: Record<number, string>;
  /** App-signed short-lived download URL per forwarded Question Asset id. */
  assetUrls?: Record<number, string>;
  /**
   * The prompt Event sequence per Turn id, from the one Event read in the Session
   * report read model. It places inline guardrail facts at the position they were recorded.
   */
  turnEventSeqs?: Record<number, number>;
  /**
   * The #179 peer seam for this Question, with the viewed employee excluded. The
   * read model loads it; the report only presents it, and never prints a comparison
   * when it is null or a measure stored no score.
   */
  peerComparison?: PeerComparison | null;
  /**
   * Each stored Rubric Field's resolved Behaviour classification from the pinned
   * configuration, keyed by field key. It only feeds the Related course line
   * (#387/#388); a field outside the pinned instrument is simply omitted.
   */
  fieldBehaviours?: Record<string, FeedbackBehaviour | null | undefined>;
}) {
  const conversation = report.questionType === "conversation";
  const singlePrompt = report.questionType === "open_ended";
  const result = report.result;
  const fieldGuidance = report.fieldGuidance ?? {};
  const derived = result ? reportPeerTracks(result, peerComparison) : null;
  const peerTracks = derived?.peers ?? null;
  // The read model supplies each stored field's pinned Behaviour classification
  // separately, so a historical Attempt maps its Related course line from its
  // own instrument.
  const fieldAids: Record<string, ReportFieldAids> = {};
  for (const [key, aids] of Object.entries(derived?.fieldAids ?? {})) {
    fieldAids[key] = {
      ...aids,
      relatedCourses: relatedCourseNamesForBehaviour(fieldBehaviours[key]),
    };
  }
  const sections: ReportSectionDefinition[] = [];

  // The default is the first rendered section: Scoring on a scored record, and a
  // record with no score opens on its first available section (transcript for a
  // Conversation). Overview is retired (#178).
  if (conversation) {
    if (result && peerTracks) {
      sections.push({
        id: "scoring",
        label: "Scoring",
        content: (
          <div className="space-y-6">
            <ReportScoreSection result={result} tokenGoal={report.tokenGoal} peerTrack={peerTracks.overall} />
            <ScoredFieldBreakdowns
              result={result}
              questionType="conversation"
              peerTracks={peerTracks}
              fieldAids={fieldAids}
              fieldGuidance={fieldGuidance}
            />
            <ResultWarnings warnings={result.warnings} title="Judge warnings" />
          </div>
        ),
      });
    }
    sections.push({
      id: "transcript",
      label: "Transcript",
      content: (
        <ActivePathSection
          report={report}
          artifactUrls={artifactUrls}
          assetUrls={assetUrls}
          turnEventSeqs={turnEventSeqs}
        />
      ),
    });
    sections.push({
      id: "deliverable",
      label: "Deliverable",
      content: <SubmissionSection report={report} artifactUrls={artifactUrls} />,
    });
  } else if (singlePrompt) {
    if (result && peerTracks) {
      sections.push({
        id: "scoring",
        label: "Scoring",
        content: (
          <NonConversationScoring
            result={result}
            tokenGoal={report.tokenGoal}
            peerTracks={peerTracks}
            fieldAids={fieldAids}
            fieldGuidance={fieldGuidance}
            showAgentOutput={false}
          />
        ),
      });
    }
    sections.push({
      id: "transcript",
      label: "Transcript",
      content: (
        <SinglePromptTranscriptSection
          report={report}
          artifactUrls={artifactUrls}
          assetUrls={assetUrls}
          turnEventSeqs={turnEventSeqs}
        />
      ),
    });
  } else if (result && peerTracks) {
    sections.push({
      id: "scoring",
      label: "Scoring",
      content: (
        <NonConversationScoring
          result={result}
          tokenGoal={report.tokenGoal}
          peerTracks={peerTracks}
          fieldAids={fieldAids}
          fieldGuidance={fieldGuidance}
        />
      ),
    });
  }

  if (report.interruptedAttempts.length > 0) {
    sections.push({
      id: "interrupted",
      label: "Interrupted attempts",
      content: <InterruptedAttemptsSection attempts={report.interruptedAttempts} />,
    });
  }

  sections.push({
    id: "session",
    label: "Session details",
    content: <SessionDetailsSection report={report} />,
  });

  return <ReportSections sections={sections} />;
}
