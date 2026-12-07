/**
 * The Evidence Plate: one read-only record for a stored Attempt or Preview
 * Session (ticket #22, ADR-0020), arranged as clickable sections (ticket #89).
 *
 * The plate is shared by the admin Evidence View and an employee reviewing their
 * own Attempt through the same route. It never offers an action and never prints
 * a score for an unscored Conversation Attempt: it prints what the engine froze —
 * provenance, the active transcript with per-Turn tokens/latency/model, tool
 * calls, Artifacts, guardrail verdicts and the confirmed final response — or, for
 * a scored Question Type, the stored EvaluationResult with dimension and field
 * evidence.
 * Signed download URLs are passed in from the page so this component stays free
 * of server-only signing code.
 *
 * Readers arrive with a question ("why this score?", "what did I write?", "which
 * guardrails fired?"), so the record opens as an Overview and the other sections
 * are one click away rather than a long scroll below it.
 */

import {
  AgentOutputPanel,
  AnswerKey,
  DimensionScores,
  MeasurementCertificate,
  ResultWarnings,
} from "@/components/EvaluationResultView";
import { FieldEvidenceForDimension, ScoreSummary } from "@/components/scoring/ScoreExplanation";
import { EvidenceSections, type EvidenceSectionDefinition } from "@/components/evidence/EvidenceSections";
import { MeasureCell, MeasureStrip, SectionHeading, Stamp } from "@/components/ui";
import type { SessionEvidence } from "@/lib/engine/evidence";
import { formatBytes, formatScore, formatUtcTimestamp } from "@/lib/format";
import {
  ARTIFACT_KIND_COPY,
  ARTIFACT_SCAN_STATUS_COPY,
  ATTEMPT_STATUS_COPY,
  GUARDRAIL_OUTCOME_COPY,
} from "@/lib/vocabulary";
import { displayWeightedTotal, formatDuration } from "@/lib/scoring";
import { QUESTION_TYPE_LABELS, type EvaluationResult } from "@/lib/types";

/** A short, printable fingerprint: the first 16 hex characters. */
function shortHash(hash: string): string {
  return hash.length > 16 ? `${hash.slice(0, 16)}…` : hash || "—";
}

/**
 * Provenance and frozen configuration. It is its own section because an audit
 * read is deliberately a different task from reading the result: the Session
 * details stay one click away and never push the record down the page.
 */
function ProvenancePlate({ evidence }: { evidence: SessionEvidence }) {
  const attempt = evidence.attempt;
  const scoredTotal = evidence.result ? displayWeightedTotal(evidence.result) : (attempt?.weightedTotal ?? null);
  return (
    <section className="plate" aria-label="Session details">
      <div className="plate-head">
        <SectionHeading title="Session details" />
        <span className="text-[13px] text-muted">Session #{evidence.sessionId}</span>
      </div>
      <div className="plate-body">
        <dl className="kv">
          <div className="kv-row">
            <dt className="kv-key">Question</dt>
            <dd className="kv-val">
              {evidence.questionTitle}
              <span className="mt-1 block text-[13px] text-faint">{evidence.questionKey}</span>
            </dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Function / type</dt>
            <dd className="kv-val">
              {evidence.functionName} · {QUESTION_TYPE_LABELS[evidence.questionType]}
            </dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Examinee</dt>
            <dd className="kv-val">
              {evidence.employee ? evidence.employee.name : "Not attributed — Preview Session"}
            </dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Session</dt>
            <dd className="kv-val text-[12px]">#{evidence.sessionId}</dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Started</dt>
            <dd className="kv-val num">{formatUtcTimestamp(evidence.startedAt, { seconds: true })}</dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Finished</dt>
            <dd className="kv-val num">{formatUtcTimestamp(evidence.endedAt, { seconds: true })}</dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Configuration</dt>
            <dd className="kv-val text-[12px]">
              {evidence.configurationVersion === null ? "— (unversioned)" : `v${evidence.configurationVersion}`}
              {evidence.harnessHash ? (
                <span className="ml-2 text-[13px] text-faint" title={evidence.harnessHash}>
                  harness {shortHash(evidence.harnessHash)}
                </span>
              ) : null}
            </dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Harness Profile</dt>
            <dd className="kv-val text-[12px]">
              {evidence.harnessVersion === null ? "— (no model harness)" : `v${evidence.harnessVersion}`}
            </dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Live Test Case</dt>
            <dd className="kv-val text-[12px]">{evidence.liveTestCaseId ?? "—"}</dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Effective prompt</dt>
            <dd className="kv-val">
              {evidence.effectivePrompt ? (
                <details>
                  <summary className="cursor-pointer text-[11.5px] text-muted">
                    {evidence.effectivePrompt.length > 72
                      ? `${evidence.effectivePrompt.slice(0, 72)}…`
                      : evidence.effectivePrompt}
                  </summary>
                  <pre className="mono-block mt-1.5 max-h-[160px] scroll-thin whitespace-pre-wrap">
                    {evidence.effectivePrompt}
                  </pre>
                </details>
              ) : (
                "— (the examinee's prompt is the system role)"
              )}
            </dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Config hash</dt>
            <dd className="kv-val">
              <span className="text-[13px]" title={evidence.configHash}>
                {shortHash(evidence.configHash)}
              </span>
            </dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Material hash</dt>
            <dd className="kv-val">
              <span className="text-[13px]" title={evidence.materialHash ?? undefined}>
                {evidence.materialHash ? shortHash(evidence.materialHash) : "—"}
              </span>
            </dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Materials seen</dt>
            <dd className="kv-val">
              {evidence.materials.length === 0 ? (
                "— (no Material Items)"
              ) : (
                <ul className="space-y-1">
                  {evidence.materials.map((item) => {
                    const asset =
                      item.assetId !== undefined
                        ? evidence.materialAssets.find((candidate) => candidate.id === item.assetId)
                        : undefined;
                    return (
                      <li key={item.id} className="text-[11.5px] leading-snug text-graphite">
                        <span className="text-[13px] text-ink">{item.title}</span>{" "}
                        <span className="text-faint">
                          ({item.kind === "text" ? "text" : `file${asset ? `: ${asset.filename}` : ""}`})
                        </span>{" "}
                        <span className="text-[10.5px] text-faint">
                          {[
                            item.disclosure.shownToExaminee ? "shown" : null,
                            item.disclosure.downloadable ? "downloadable" : null,
                            item.disclosure.inAgentContext ? "in agent context" : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </dd>
          </div>
          {evidence.deliveredImages.length > 0 ? (
            <div className="kv-row">
              <dt className="kv-key">Image Materials delivered</dt>
              <dd className="kv-val">
                <ul className="space-y-1.5">
                  {evidence.deliveredImages.map((image) => (
                    <li
                      key={`${image.materialItemId}:${image.questionAssetId}`}
                      className="flex flex-wrap items-center gap-2"
                    >
                      {image.downloadUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={image.downloadUrl}
                          alt={image.filename}
                          className="h-12 w-12 border border-rule object-cover"
                        />
                      ) : null}
                      <span className="text-[13px] text-ink">{image.filename}</span>
                      <span className="text-[10.5px] text-faint">
                        {image.mimeType} · {formatBytes(image.sizeBytes)}
                      </span>
                      <span className="text-[10.5px] text-faint" title={image.contentHash}>
                        sha256 {shortHash(image.contentHash)}
                      </span>
                      {image.downloadUrl ? (
                        <a
                          className="text-[13px] text-measure underline decoration-measure/40 underline-offset-[3px] hover:decoration-measure"
                          href={image.downloadUrl}
                        >
                          Download
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-[13px] leading-snug text-muted">
                  Delivered natively as image parts on every model call, from the immutable pinned Assets.
                </p>
              </dd>
            </div>
          ) : null}
          <div className="kv-row">
            <dt className="kv-key">Provider model</dt>
            <dd className="kv-val text-[12px]">{evidence.modelId ?? "— (no model call)"}</dd>
          </div>
          {evidence.tokenGoal !== null ? (
            <div className="kv-row">
              <dt className="kv-key">Goal token usage</dt>
              <dd className="kv-val">
                <span className="num text-[12px]">{evidence.tokenGoal.toLocaleString()}</span>
                <span className="ml-2 text-[12.5px] text-faint">
                  Token Efficiency target, pinned at Session start
                </span>
              </dd>
            </div>
          ) : null}
          <div className="kv-row">
            <dt className="kv-key">Attempt</dt>
            <dd className="kv-val">
              {attempt ? (
                <span className="text-[12px]">
                  #{attempt.id} · {ATTEMPT_STATUS_COPY[attempt.status].label}
                  {scoredTotal !== null ? ` · ${formatScore(scoredTotal)} / 100` : ""}
                </span>
              ) : evidence.preview ? (
                "None — Preview Sessions never become Attempts"
              ) : (
                "—"
              )}
            </dd>
          </div>
          {attempt ? (
            <div className="kv-row">
              <dt className="kv-key">Attempt policy</dt>
              <dd className="kv-val">
                {attempt.unlimitedAttempts
                  ? "Unlimited attempts"
                  : `${attempt.maxAttempts} attempt${attempt.maxAttempts === 1 ? "" : "s"}`}{" "}
                · {attempt.attemptAggregation}
              </dd>
            </div>
          ) : null}
        </dl>
      </div>
      <div className="plate-foot">
        <p className="max-w-[64ch] text-[12px] leading-relaxed text-muted">
          {evidence.preview
            ? "This Preview Session is stored as evidence and is deliberately absent from Attempts and analytics."
            : "This record is the evidence behind the Attempt: the frozen transcript or scoring result, its limits and the model that produced it."}
        </p>
      </div>
    </section>
  );
}

/** Artifact rows, with an app-signed download link when the page minted one. */
function ArtifactRows({
  evidence,
  artifactIds,
  artifactUrls,
  emptyLabel,
}: {
  evidence: SessionEvidence;
  artifactIds: number[];
  artifactUrls: Record<number, string>;
  emptyLabel: string;
}) {
  const artifacts = evidence.artifacts.filter((artifact) => artifactIds.includes(artifact.id));
  if (artifacts.length === 0) {
    return <p className="text-[12px] text-muted">{emptyLabel}</p>;
  }
  return (
    <ul className="divide-y divide-rule border border-rule">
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
              className="text-[13px] text-measure underline decoration-measure/40 underline-offset-[3px] hover:decoration-measure"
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

/** Guardrail verdicts: the authoritative Event-log copy, shared by every type. */
function GuardrailVerdictsPlate({ verdicts }: { verdicts: SessionEvidence["guardrailVerdicts"] }) {
  return (
    <section className="plate" aria-label="Guardrail verdicts">
      <div className="plate-head">
        <SectionHeading
          title="Guardrail verdicts"
          subtitle="The engine's recorded Allowed, Warned and Blocked decisions, in Event order."
        />
        <Stamp tone="neutral">{verdicts.length} recorded</Stamp>
      </div>
      <div className="table-wrap">
        <table className="data-table min-w-[520px]">
          <thead>
            <tr>
              <th className="w-[70px]">Event</th>
              <th className="w-[170px]">Rule</th>
              <th className="w-[100px]">Outcome</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {verdicts.length === 0 ? (
              <tr>
                <td colSpan={4} className="text-[12px] text-muted">
                  No guardrail verdicts were recorded.
                </td>
              </tr>
            ) : (
              verdicts.map((verdict) => (
                <tr key={`${verdict.seq}:${verdict.rule}`}>
                  <td className="num text-[13px] text-faint">{verdict.seq}</td>
                  <td className="text-[13px] text-graphite">
                    {verdict.rule}
                    {verdict.layer ? (
                      <span className="mt-0.5 block font-sans text-[10.5px] text-faint">{verdict.layer}</span>
                    ) : null}
                  </td>
                  <td>
                    <Stamp tone={GUARDRAIL_OUTCOME_COPY[verdict.outcome].tone}>
                      {GUARDRAIL_OUTCOME_COPY[verdict.outcome].label}
                    </Stamp>
                    {verdict.unavailable ? (
                      <span className="mt-1 block text-[13px] text-pending">screener unavailable</span>
                    ) : null}
                  </td>
                  <td className="max-w-[46ch] text-[12px] leading-relaxed text-muted">
                    {verdict.reason}
                    {verdict.source ? (
                      <span className="mt-0.5 block text-[10.5px] text-faint">{verdict.source.label}</span>
                    ) : null}
                    {verdict.categories && verdict.categories.length > 0 ? (
                      <span className="mt-0.5 block text-[10.5px] text-faint">
                        {verdict.categories.join(", ")}
                        {verdict.confidence !== undefined
                          ? ` · ${Math.round(verdict.confidence * 100)}% confidence`
                          : ""}
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * Refused Turn attempts (#112): the examinee's input verbatim and the verdict that
 * refused it. A refused attempt is retained evidence, never a Turn — it has no Turn
 * number, consumes no Attempt and is outside the Active Path and the score.
 */
export function RefusedAttemptsPlate({ attempts }: { attempts: SessionEvidence["refusedAttempts"] }) {
  return (
    <section className="plate" aria-label="Refused attempts">
      <div className="plate-head">
        <SectionHeading
          title="Refused attempts"
          subtitle="Turn inputs a guardrail refused before recording. The input and the refusing verdicts stay as evidence; no Turn, Attempt or score was created."
        />
        <Stamp tone="neutral">{attempts.length} refused</Stamp>
      </div>
      <div className="space-y-4">
        {attempts.map((attempt) => (
          <div key={`refused:${attempt.seq}`} className="border-t border-line pt-3 first:border-t-0 first:pt-0">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[13px] font-bold text-ink">Event {attempt.seq}</span>
              <span className="text-[12px] text-faint">
                not counted toward the Attempt
              </span>
            </div>
            <p className="mono-block mt-1 whitespace-pre-wrap text-[12px]">
              {attempt.input.trim() === "" ? "(no text)" : attempt.input}
            </p>
            <ul className="mt-2 space-y-1.5">
              {attempt.verdicts.map((verdict, index) => (
                <li
                  key={`${attempt.seq}:${verdict.rule}:${index}`}
                  className="text-[12px] leading-relaxed text-muted"
                >
                  <Stamp tone={GUARDRAIL_OUTCOME_COPY[verdict.outcome].tone}>
                    {GUARDRAIL_OUTCOME_COPY[verdict.outcome].label}
                  </Stamp>{" "}
                  <span className="text-graphite">{verdict.rule}</span>
                  {verdict.layer ? <span className="text-faint"> · {verdict.layer}</span> : null}
                  {verdict.unavailable ? <span className="text-pending"> · screener unavailable</span> : null}
                  <span className="mt-0.5 block">{verdict.reason}</span>
                  {verdict.categories && verdict.categories.length > 0 ? (
                    <span className="mt-0.5 block text-[10.5px] text-faint">
                      {verdict.categories.join(", ")}
                      {verdict.confidence !== undefined
                        ? ` · ${Math.round(verdict.confidence * 100)}% confidence`
                        : ""}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * Interrupted Turn attempts (#108): a Turn the examinee stopped while the Agent
 * was replying. The written input is retained verbatim; no reply was stored and
 * the attempt is not counted toward the Attempt.
 */
export function InterruptedAttemptsPlate({ attempts }: { attempts: SessionEvidence["interruptedAttempts"] }) {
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

/**
 * The headline of a scored Conversation: the certificate, the dimension readout
 * and the session's measured facts. The field-by-field judgement is the Scoring
 * section; this is the answer at a glance.
 */
function ScoredOverview({ evidence }: { evidence: SessionEvidence }) {
  const result = evidence.result as EvaluationResult;
  return (
    <div className="space-y-6">
      <MeasurementCertificate result={result} />
      <DimensionScores dimensions={result.dimensions} />
      <ConversationFactsStrip evidence={evidence} />
    </div>
  );
}

/** The Session counts a Conversation reader checks first. */
function ConversationFactsStrip({ evidence }: { evidence: SessionEvidence }) {
  const conversation = evidence.conversation;
  return (
    <MeasureStrip>
      <MeasureCell
        label="Active Turns"
        value={conversation?.activePathTurnIds.length ?? 0}
        hint="the path that was assessed"
      />
      <MeasureCell
        label="Displaced Turns"
        value={conversation?.displacedTurnIds.length ?? 0}
        hint="retained in the Event log, outside the active path"
      />
      <MeasureCell
        label="Session tokens"
        value={
          evidence.tokenLimit === null
            ? (conversation?.tokens.total ?? 0).toLocaleString()
            : `${(conversation?.tokens.total ?? 0).toLocaleString()} of ${evidence.tokenLimit.toLocaleString()}`
        }
        hint="every Turn, including displaced branches, against the Session token limit"
      />
      <MeasureCell
        label="Guardrail verdicts"
        value={evidence.guardrailVerdicts.length}
        hint="recorded allow / warn / block decisions"
      />
      <MeasureCell
        label="Refused attempts"
        value={evidence.refusedAttempts.length}
        hint="retained as evidence, never Turns"
      />
      <MeasureCell
        label="Interrupted attempts"
        value={evidence.interruptedAttempts.length}
        hint="stopped by the examinee, never Turns"
      />
    </MeasureStrip>
  );
}

/** What the record says when no Assessment exists: never a fabricated score. */
function UnassessedNote({ evidence }: { evidence: SessionEvidence }) {
  if (evidence.judgeStatus === "pending") {
    return (
      <div className="note">
        <span className="note-title">{ATTEMPT_STATUS_COPY.scoring.label}</span>
        The judge is scoring this Session. The result appears here when it lands; no score is shown while it runs.
      </div>
    );
  }
  if (evidence.judgeStatus === "failed") {
    return (
      <div className="note note-danger">
        <span className="note-title">{ATTEMPT_STATUS_COPY.failed.label}</span>
        The judge did not produce a result{evidence.judgeError ? `: ${evidence.judgeError}` : "."} No score is
        invented; the transcript, the confirmed final response and the guardrails remain the stored evidence.
      </div>
    );
  }
  return (
    <div className="note">
      <span className="note-title">{ATTEMPT_STATUS_COPY.unscored.label}</span>
      {evidence.questionType === "conversation"
        ? "This Conversation has no Assessment: its Question had no rubric fields under the pinned instrument. The transcript, the confirmed final response and the guardrail verdicts remain its evidence."
        : "This Session has no stored EvaluationResult. The Event log retains the Session record."}
    </div>
  );
}

/** The active path: one record per Turn, with tokens, latency and tool evidence. */
function ActivePathPlate({
  evidence,
  artifactUrls,
  assetUrls,
}: {
  evidence: SessionEvidence;
  artifactUrls: Record<number, string>;
  assetUrls: Record<number, string>;
}) {
  const conversation = evidence.conversation;
  if (!conversation) {
    return (
      <div className="note note-warn">
        <span className="note-title">No Conversation evidence</span>
        The Session has no frozen transcript. The Event log still holds every Turn.
      </div>
    );
  }
  return (
    <section className="plate-focus" aria-label="Conversation transcript evidence">
      <div className="plate-head">
        <SectionHeading
          title="Active path"
          subtitle="Each Turn is a record: the examinee's input, the Agent Under Test reply, and the measured tokens and latency."
        />
        <Stamp tone="neutral">{conversation.activePathTurnIds.length} Turn records</Stamp>
      </div>
      <div>
        {conversation.turns.length === 0 ? (
          <p className="px-4 py-4 text-[12.5px] text-muted">No Turns were recorded on the active path.</p>
        ) : null}
        {conversation.turns.map((turn, index) => (
          <div key={turn.turnId} className="border-b border-rule px-4 py-3 last:border-b-0">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[13px] text-measure">Examinee</span>
              <span className="text-[13px] text-faint">
                Turn {index + 1} · #{turn.turnId}
              </span>
            </div>
            <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-ink">
              {turn.examineeInput ?? "—"}
            </p>
            {turn.inputs.length > 0 ? (
              <div className="mt-2 border border-rule bg-paper px-3 py-2">
                <span className="text-[13px] text-faint">File inputs</span>
                <ul className="mt-1.5 space-y-1.5">
                  {turn.inputs.map((input, inputIndex) => {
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
                          <img src={url} alt={input.filename} className="h-12 w-12 border border-rule object-cover" />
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
                            className="text-[13px] text-measure underline decoration-measure/40 underline-offset-[3px] hover:decoration-measure"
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
            ) : null}
            <div className="mt-2 border-t border-rule pt-2">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[13px] text-graphite">Agent</span>
                <span className="text-[13px] tabular-nums text-faint">
                  {turn.tokens ? `${turn.tokens.total.toLocaleString()} tok` : "— tok"}
                  {turn.latencyMs !== null ? ` · ${formatDuration(turn.latencyMs)}` : ""}
                  {turn.modelId ? ` · ${turn.modelId}` : ""}
                </span>
              </div>
              <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed text-graphite">
                {turn.agentOutput ?? "No reply recorded."}
              </p>
              <div className="mt-2 border-t border-rule pt-2">
                <span className="text-[13px] text-faint">Tool calls</span>
                {turn.toolCalls.length === 0 ? (
                  <p className="mt-1 text-[12px] text-muted">None recorded for this Turn.</p>
                ) : (
                  <ul className="mt-1 space-y-1">
                    {turn.toolCalls.map((call, callIndex) => (
                      <li key={`tool:${call.id ?? "call"}:${callIndex}`} className="pl-4 text-[13px] text-muted">
                        TOOL · {call.name} · {call.ok === false ? "failed" : "ok"}
                        {call.error ? ` · ${call.error}` : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="mt-2 border-t border-rule pt-2">
                <span className="text-[13px] text-faint">Skill invocations</span>
                {turn.skillInvocations.length === 0 ? (
                  <p className="mt-1 text-[12px] text-muted">None recorded for this Turn.</p>
                ) : (
                  <ul className="mt-1 space-y-1">
                    {turn.skillInvocations.map((invocation, invocationIndex) => (
                      <li
                        key={`skill:${invocation.callId ?? "skill"}:${invocationIndex}`}
                        className="pl-4 text-[13px] text-muted"
                      >
                        SKILL · {invocation.skill}@{invocation.skillVersion} · {invocation.tool} ·{" "}
                        {invocation.ok ? "ok" : `failed${invocation.error ? `: ${invocation.error}` : ""}`} · hash{" "}
                        {invocation.skillHash.slice(0, 8)}
                        {invocation.arguments ? ` · args ${invocation.arguments}` : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {turn.artifactIds.length > 0 ? (
                <div className="mt-2 border-t border-rule pt-2">
                  <span className="text-[13px] text-faint">Turn Artifacts</span>
                  <ArtifactRows
                    evidence={evidence}
                    artifactIds={turn.artifactIds}
                    artifactUrls={artifactUrls}
                    emptyLabel="No Artifact metadata available."
                  />
                </div>
              ) : null}
            </div>
          </div>
        ))}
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

/**
 * The Submission confirmed at finish (#143): the final Agent reply on the Active
 * Path, with the files the Agent generated on that path. A historical Attempt
 * keeps whatever Submission it stored; nothing is backfilled or recomputed.
 */
function SubmissionPlate({
  evidence,
  artifactUrls,
}: {
  evidence: SessionEvidence;
  artifactUrls: Record<number, string>;
}) {
  const submission = evidence.conversation?.submission ?? null;
  const attachmentIds = submission?.artifactIds ?? [];
  return (
    <section aria-label="Submission evidence">
      <div className="plate">
        <div className="plate-head">
          <SectionHeading
            title="Confirmed final response"
            subtitle="The last Agent reply on the Active Path, with the files the Agent generated on it."
          />
        </div>
        <div className="plate-body">
          {submission && submission.text.trim().length > 0 ? (
            <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink">{submission.text}</p>
          ) : (
            <p className="text-[12.5px] text-muted">No final reply was stored.</p>
          )}
          <div className="mt-3 border-t border-rule pt-3">
            <span className="text-[13px] text-muted">Generated files</span>
            <div className="mt-2">
              <ArtifactRows
                evidence={evidence}
                artifactIds={attachmentIds}
                artifactUrls={artifactUrls}
                emptyLabel="No files were generated on the Active Path."
              />
            </div>
          </div>
          {evidence.artifacts.some((artifact) => !attachmentIds.includes(artifact.id)) ? (
            <div className="mt-3 border-t border-rule pt-3">
              <span className="text-[13px] text-muted">Other Session Artifacts</span>
              <div className="mt-2">
                <ArtifactRows
                  evidence={evidence}
                  artifactIds={evidence.artifacts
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

/** The scored open-ended or Multiple Choice result, split into readable plates. */
function NonConversationScoring({ result, tokenGoal }: { result: EvaluationResult; tokenGoal: number | null }) {
  return (
    <div className="space-y-6">
      <ScoreSummary result={result} tokenGoal={tokenGoal} />
      {result.mc ? <AnswerKey mc={result.mc} /> : null}
      <FieldEvidenceForDimension
        result={result}
        dimension="output"
        title="Output scoring rubric"
        lead="Each field's measured value against its target, with the judge's recorded evidence."
      />
      <FieldEvidenceForDimension
        result={result}
        dimension="prompt"
        title="Prompt scoring rubric"
        lead="Each prompt field's measured value against its target, with the judge's recorded evidence."
      />
      {result.agentOutput ? <AgentOutputPanel agentOutput={result.agentOutput} /> : null}
      <ResultWarnings warnings={result.warnings} />
    </div>
  );
}

export function EvidencePlate({
  evidence,
  artifactUrls,
  assetUrls = {},
}: {
  evidence: SessionEvidence;
  /** App-signed short-lived download URL per Artifact id, minted by the page. */
  artifactUrls: Record<number, string>;
  /** App-signed short-lived download URL per forwarded Question Asset id. */
  assetUrls?: Record<number, string>;
}) {
  const conversation = evidence.questionType === "conversation";
  const result = evidence.result;
  const sections: EvidenceSectionDefinition[] = [];

  sections.push({
    id: "overview",
    label: "Overview",
    content: result ? (
      conversation ? (
        <ScoredOverview evidence={evidence} />
      ) : (
        <div className="space-y-6">
          <MeasurementCertificate result={result} />
          <DimensionScores dimensions={result.dimensions} />
        </div>
      )
    ) : (
      <div className="space-y-6">
        <UnassessedNote evidence={evidence} />
        {conversation ? <ConversationFactsStrip evidence={evidence} /> : null}
      </div>
    ),
  });

  if (conversation) {
    if (result) {
      sections.push({
        id: "scoring",
        label: "Scoring",
        content: (
          <div className="space-y-6">
            <ScoreSummary result={result} tokenGoal={evidence.tokenGoal} />
            <FieldEvidenceForDimension
              result={result}
              dimension="output"
              title="Deliverable fields"
              lead="Scored from the confirmed final response. Each field measures one requirement of the deliverable."
            />
            <FieldEvidenceForDimension
              result={result}
              dimension="prompt"
              title="Conversation fields"
              lead="Scored from the examinee's Turn inputs on the active path. Each field measures one prompting behaviour."
            />
            <ResultWarnings warnings={result.warnings} title="Judge warnings" />
          </div>
        ),
      });
    }
    sections.push({
      id: "transcript",
      label: "Transcript",
      content: <ActivePathPlate evidence={evidence} artifactUrls={artifactUrls} assetUrls={assetUrls} />,
    });
    sections.push({
      id: "deliverable",
      label: "Deliverable",
      content: <SubmissionPlate evidence={evidence} artifactUrls={artifactUrls} />,
    });
  } else if (result) {
    sections.push({
      id: "scoring",
      label: "Scoring",
      content: <NonConversationScoring result={result} tokenGoal={evidence.tokenGoal} />,
    });
  }

  if (evidence.interruptedAttempts.length > 0) {
    sections.push({
      id: "interrupted",
      label: "Interrupted attempts",
      content: <InterruptedAttemptsPlate attempts={evidence.interruptedAttempts} />,
    });
  }

  if (evidence.refusedAttempts.length > 0) {
    sections.push({
      id: "refused",
      label: "Refused attempts",
      content: <RefusedAttemptsPlate attempts={evidence.refusedAttempts} />,
    });
  }

  if (evidence.guardrailVerdicts.length > 0) {
    sections.push({
      id: "checks",
      label: "Checks",
      content: <GuardrailVerdictsPlate verdicts={evidence.guardrailVerdicts} />,
    });
  }

  sections.push({
    id: "session",
    label: "Session details",
    content: <ProvenancePlate evidence={evidence} />,
  });

  return (
    <div className="space-y-6">
      <EvidenceSections sections={sections} />
      <p className="text-[13px] leading-relaxed text-faint">
        Read-only evidence. Scores are never recalculated here; every figure is the stored record of the Session.
      </p>
    </div>
  );
}
