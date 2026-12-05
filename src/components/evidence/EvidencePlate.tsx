/**
 * The Evidence Plate: one read-only record for a stored Attempt or Preview
 * Session (ticket #22, ADR-0020).
 *
 * The plate is shared by the admin Evidence View and an employee reviewing their
 * own Attempt through the same route. It never offers an action and never prints
 * a score for an unscored Conversation Attempt: it prints what the engine froze —
 * provenance, the active transcript with per-Turn tokens/latency/model, tool
 * calls, Artifacts, guardrail verdicts and the Submission — or, for a scored
 * Question Type, the stored EvaluationResult with dimension and field evidence.
 * Signed download URLs are passed in from the page so this component stays free
 * of server-only signing code.
 */

import { EvaluationResultView } from "@/components/EvaluationResultView";
import { BandStamp, MeasureCell, MeasureStrip, SectionHeading, Stamp, formatScore } from "@/components/ui";
import type { SessionEvidence } from "@/lib/engine/evidence";
import type { GuardrailOutcome, SessionStatus } from "@/lib/engine/types";
import { formatBytes, formatUtcTimestamp } from "@/lib/format";
import { formatDuration } from "@/lib/scoring";
import {
  CONVERSATION_DIMENSION_NOTE,
  CONVERSATION_INSTRUMENT_LABEL,
  QUESTION_TYPE_LABELS,
  type ProficiencyBand,
} from "@/lib/types";

function outcomeTone(outcome: GuardrailOutcome): "neutral" | "pending" | "danger" {
  if (outcome === "block") return "danger";
  if (outcome === "warn" || outcome === "throttle") return "pending";
  return "neutral";
}

function statusStampTone(status: SessionStatus): "ready" | "pending" | "neutral" {
  if (status === "finished") return "ready";
  if (status === "expired") return "pending";
  if (status === "abandoned") return "neutral";
  return "neutral";
}

/** A short, printable fingerprint: the first 16 hex characters. */
function shortHash(hash: string): string {
  return hash.length > 16 ? `${hash.slice(0, 16)}…` : hash || "—";
}

/** Provenance block shared by every evidence type. Recedes as a panel. */
function ProvenancePlate({ evidence }: { evidence: SessionEvidence }) {
  const attempt = evidence.attempt;
  const scoredTotal = attempt?.weightedTotal ?? evidence.result?.weightedTotal ?? null;
  const band = attempt?.band ?? evidence.result?.band ?? null;
  return (
    <section className="panel" aria-label="Evidence provenance">
      <div className="plate-head">
        <SectionHeading
          figure="Provenance"
          title="What produced this record"
          subtitle="The frozen configuration and model identity behind the evidence below."
        />
        <div className="flex flex-wrap items-center gap-2">
          {evidence.preview ? <Stamp tone="pending">Preview · not an Attempt</Stamp> : null}
          <Stamp tone={statusStampTone(evidence.status)}>{evidence.status}</Stamp>
          {evidence.questionType === "conversation" && !evidence.preview ? (
            <ConversationStatusStamp evidence={evidence} band={band} />
          ) : null}
          {evidence.questionType !== "conversation" && band ? <BandStamp band={band} /> : null}
        </div>
      </div>
      <div className="plate-body">
        <dl className="kv">
          <div className="kv-row">
            <dt className="kv-key">Question</dt>
            <dd className="kv-val">
              {evidence.questionTitle}
              <span className="mt-1 block font-mono text-[11px] text-faint">{evidence.questionKey}</span>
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
            <dd className="kv-val font-mono text-[12px]">#{evidence.sessionId}</dd>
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
            <dd className="kv-val font-mono text-[12px]">
              {evidence.configurationVersion === null ? "— (unversioned)" : `v${evidence.configurationVersion}`}
              {evidence.harnessHash ? (
                <span className="ml-2 text-[11px] text-faint" title={evidence.harnessHash}>
                  harness {shortHash(evidence.harnessHash)}
                </span>
              ) : null}
            </dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Harness Profile</dt>
            <dd className="kv-val font-mono text-[12px]">
              {evidence.harnessVersion === null ? "— (no model harness)" : `v${evidence.harnessVersion}`}
            </dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Live Test Case</dt>
            <dd className="kv-val font-mono text-[12px]">{evidence.liveTestCaseId ?? "—"}</dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Effective prompt</dt>
            <dd className="kv-val">
              {evidence.effectivePrompt ? (
                <details>
                  <summary className="cursor-pointer font-mono text-[11.5px] text-muted">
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
              <span className="font-mono text-[11px]" title={evidence.configHash}>
                {shortHash(evidence.configHash)}
              </span>
            </dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Material hash</dt>
            <dd className="kv-val">
              <span className="font-mono text-[11px]" title={evidence.materialHash ?? undefined}>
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
                        <span className="font-mono text-[11px] text-ink">{item.title}</span>{" "}
                        <span className="text-faint">
                          ({item.kind === "text" ? "text" : `file${asset ? `: ${asset.filename}` : ""}`})
                        </span>{" "}
                        <span className="font-mono text-[10.5px] uppercase tracking-[0.03em] text-faint">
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
                      <span className="font-mono text-[11px] text-ink">{image.filename}</span>
                      <span className="font-mono text-[10.5px] uppercase tracking-[0.03em] text-faint">
                        {image.mimeType} · {formatBytes(image.sizeBytes)}
                      </span>
                      <span className="font-mono text-[10.5px] text-faint" title={image.contentHash}>
                        sha256 {shortHash(image.contentHash)}
                      </span>
                      {image.downloadUrl ? (
                        <a
                          className="font-mono text-[11px] uppercase tracking-[0.06em] text-measure underline decoration-measure/40 underline-offset-[3px] hover:decoration-measure"
                          href={image.downloadUrl}
                        >
                          Download
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-[11px] leading-snug text-muted">
                  Delivered natively as image parts on every model call, from the immutable pinned Assets.
                </p>
              </dd>
            </div>
          ) : null}
          <div className="kv-row">
            <dt className="kv-key">Provider model</dt>
            <dd className="kv-val font-mono text-[12px]">{evidence.modelId ?? "— (no model call)"}</dd>
          </div>
          <div className="kv-row">
            <dt className="kv-key">Attempt</dt>
            <dd className="kv-val">
              {attempt ? (
                <span className="font-mono text-[12px]">
                  #{attempt.id} · {attempt.status}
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
                {attempt.maxAttempts} attempt{attempt.maxAttempts === 1 ? "" : "s"} · {attempt.attemptAggregation}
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
            <span className="font-mono text-[11px] text-faint">
              {artifact.kind === "turn_input" ? "Turn input · " : ""}
              {artifact.mimeType} · {formatBytes(artifact.sizeBytes)} · {artifact.scanStatus}
            </span>
          </span>
          {artifactUrls[artifact.id] ? (
            <a
              className="font-mono text-[11px] uppercase tracking-[0.06em] text-measure underline decoration-measure/40 underline-offset-[3px] hover:decoration-measure"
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
          figure="Table 02"
          title="Guardrail verdicts"
          subtitle="The engine's recorded allow, warn and block decisions, in Event order."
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
                  <td className="num font-mono text-[11px] text-faint">{verdict.seq}</td>
                  <td className="font-mono text-[11px] text-graphite">
                    {verdict.rule}
                    {verdict.layer ? (
                      <span className="mt-0.5 block font-sans text-[10.5px] text-faint">{verdict.layer}</span>
                    ) : null}
                  </td>
                  <td>
                    <Stamp tone={outcomeTone(verdict.outcome)}>{verdict.outcome}</Stamp>
                    {verdict.unavailable ? (
                      <span className="mt-1 block font-mono text-[10px] uppercase tracking-[0.06em] text-pending">
                        screener unavailable
                      </span>
                    ) : null}
                  </td>
                  <td className="max-w-[46ch] text-[12px] leading-relaxed text-muted">
                    {verdict.reason}
                    {verdict.source ? (
                      <span className="mt-0.5 block font-mono text-[10.5px] text-faint">{verdict.source.label}</span>
                    ) : null}
                    {verdict.categories && verdict.categories.length > 0 ? (
                      <span className="mt-0.5 block font-mono text-[10.5px] text-faint">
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

/** The Conversation Attempt's assessment state, never a fabricated score. */
function ConversationStatusStamp({
  evidence,
  band,
}: {
  evidence: SessionEvidence;
  band: ProficiencyBand | null;
}) {
  const status = evidence.attempt?.status ?? null;
  const scored = evidence.result?.weightedTotal !== null && evidence.result !== null;
  if (scored && band) {
    return (
      <>
        <BandStamp band={band} />
        <Stamp tone="neutral">{CONVERSATION_INSTRUMENT_LABEL}</Stamp>
      </>
    );
  }
  if (status === "scoring") return <Stamp tone="pending">Scoring — no result yet</Stamp>;
  if (status === "failed") return <Stamp tone="danger">Judging failed — no result fabricated</Stamp>;
  return <Stamp tone="pending">Not assessed</Stamp>;
}

/** Per-field Conversation evidence with Turn anchors (ADR-0036, #61). */
function ConversationAssessmentPlate({ evidence }: { evidence: SessionEvidence }) {
  const result = evidence.result;
  if (!result) return null;
  const judged = [...result.promptFieldResults, ...result.fieldResults];
  const fieldsFor = (dimension: "prompt" | "output") =>
    dimension === "prompt" ? result.promptFieldResults : result.fieldResults;
  const judge = result.judge ?? null;
  return (
    <section className="plate scroll-mt-20" id="assessment" aria-label="Conversation assessment evidence">
      <div className="plate-head">
        <SectionHeading
          figure="Assessment"
          title="Conversation instrument"
          subtitle={CONVERSATION_DIMENSION_NOTE}
        />
        <div className="flex flex-wrap items-center gap-2">
          <BandStamp band={result.band} />
          <Stamp tone="neutral">{CONVERSATION_INSTRUMENT_LABEL}</Stamp>
          {judge ? (
            <Stamp tone="neutral">
              {judge.modelId} · v{judge.protocolVersion} · {judge.passes} pass{judge.passes === 1 ? "" : "es"}
              {typeof judge.agreement === "number" ? ` · agreement ${judge.agreement}` : ""}
            </Stamp>
          ) : null}
        </div>
      </div>
      <div className="plate-body space-y-5">
        <MeasureStrip>
          {result.dimensions.map((dimension) => (
            <MeasureCell
              key={dimension.dimension}
              label={dimension.label}
              value={dimension.score === null ? "—" : dimension.score}
              hint={`${dimension.weight}% weight · ${dimension.basis}`}
            />
          ))}
        </MeasureStrip>
        {(["prompt", "output"] as const).map((dimension) => (
          <div key={dimension}>
            <div className="group-head">
              <span className="group-label">{dimension === "prompt" ? "Conversation" : "Deliverable"} fields</span>
              <span className="group-rule" />
            </div>
            {fieldsFor(dimension).length === 0 ? (
              <p className="text-[12.5px] text-muted">No fields configured for this dimension.</p>
            ) : (
              <div className="divide-y divide-rule border border-rule bg-paper">
                {fieldsFor(dimension).map((field) => (
                  <div key={field.key} className="px-4 py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-[13px] font-medium text-ink">{field.label}</span>
                      <span className="font-mono text-[11px] text-faint">
                        {field.kind === "boolean"
                          ? field.value === null
                            ? "—"
                            : field.value === true
                              ? "true"
                              : "false"
                          : String(field.value ?? "—")}{" "}
                        · {field.score === null ? "not scored" : `${field.score}`}
                      </span>
                    </div>
                    {field.elicited === false ? (
                      <p className="mt-1 border border-pending bg-pending-tint px-2 py-1 text-[12px] text-graphite">
                        <span className="note-title">Not elicited</span>
                        {field.elicitReason ?? "The task did not occasion this behaviour."}
                      </p>
                    ) : field.quote ? (
                      <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                        {field.turnId !== undefined ? `Turn #${field.turnId} · ` : ""}“{field.quote}”
                      </p>
                    ) : (
                      <p className="mt-1 text-[12.5px] text-muted">{field.evidence}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        {result.warnings.length > 0 ? (
          <div className="note note-warn">
            <span className="note-title">Judge warnings</span>
            <ul className="mt-1 space-y-1">
              {result.warnings.map((warning) => (
                <li key={warning} className="text-[12px]">
                  {warning}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** Conversation evidence: the active path, per-Turn evidence and the Submission. */
function ConversationEvidenceBody({
  evidence,
  artifactUrls,
  assetUrls = {},
}: {
  evidence: SessionEvidence;
  artifactUrls: Record<number, string>;
  assetUrls?: Record<number, string>;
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
  const submission = conversation.submission;
  const attachmentIds = submission?.artifactIds ?? [];
  return (
    <div className="space-y-6">
      <MeasureStrip>
        <MeasureCell label="Active Turns" value={conversation.activePathTurnIds.length} hint="the path that would be assessed" />
        <MeasureCell
          label="Displaced Turns"
          value={conversation.displacedTurnIds.length}
          hint="retained in the Event log, outside the active path"
        />
        <MeasureCell
          label="Session tokens"
          value={conversation.tokens.total.toLocaleString()}
          hint="every Turn, including displaced branches"
        />
        <MeasureCell
          label="Guardrail verdicts"
          value={evidence.guardrailVerdicts.length}
          hint="recorded allow / warn / block decisions"
        />
      </MeasureStrip>

      <section className="plate-focus" aria-label="Conversation transcript evidence">
        <div className="plate-head">
          <SectionHeading
            figure="Table 01"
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
                <span className="font-mono text-[11px] uppercase tracking-[0.09em] text-measure">Examinee</span>
                <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
                  Turn {index + 1} · #{turn.turnId}
                </span>
              </div>
              <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-ink">
                {turn.examineeInput ?? "—"}
              </p>
              {turn.inputs.length > 0 ? (
                <div className="mt-2 border border-rule bg-paper px-3 py-2">
                  <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">File inputs</span>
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
                            <img
                              src={url}
                              alt={input.filename}
                              className="h-12 w-12 border border-rule object-cover"
                            />
                          ) : null}
                          <span className="font-mono text-[11px] text-muted">
                            {input.source === "material" ? "MATERIAL" : "ATTACHED"} · {input.filename} · {input.mimeType} ·{" "}
                            {formatBytes(input.sizeBytes)}
                            {input.extractedCharacterCount !== null
                              ? ` · ${input.extractedCharacterCount.toLocaleString()} chars extracted`
                              : " · native image part"}
                          </span>
                          {url ? (
                            <a
                              className="font-mono text-[11px] uppercase tracking-[0.06em] text-measure underline decoration-measure/40 underline-offset-[3px] hover:decoration-measure"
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
                  <span className="font-mono text-[11px] uppercase tracking-[0.09em] text-graphite">Agent</span>
                  <span className="font-mono text-[11px] tabular-nums text-faint">
                    {turn.tokens ? `${turn.tokens.total.toLocaleString()} tok` : "— tok"}
                    {turn.latencyMs !== null ? ` · ${formatDuration(turn.latencyMs)}` : ""}
                    {turn.modelId ? ` · ${turn.modelId}` : ""}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed text-graphite">
                  {turn.agentOutput ?? "No reply recorded."}
                </p>
                <div className="mt-2 border-t border-rule pt-2">
                  <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">Tool calls</span>
                  {turn.toolCalls.length === 0 ? (
                    <p className="mt-1 text-[12px] text-muted">None recorded for this Turn.</p>
                  ) : (
                    <ul className="mt-1 space-y-1">
                      {turn.toolCalls.map((call, callIndex) => (
                        <li key={`tool:${call.id ?? "call"}:${callIndex}`} className="pl-4 font-mono text-[11px] text-muted">
                          TOOL · {call.name} · {call.ok === false ? "failed" : "ok"}
                          {call.error ? ` · ${call.error}` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="mt-2 border-t border-rule pt-2">
                  <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">Skill invocations</span>
                  {turn.skillInvocations.length === 0 ? (
                    <p className="mt-1 text-[12px] text-muted">None recorded for this Turn.</p>
                  ) : (
                    <ul className="mt-1 space-y-1">
                      {turn.skillInvocations.map((invocation, invocationIndex) => (
                        <li
                          key={`skill:${invocation.callId ?? "skill"}:${invocationIndex}`}
                          className="pl-4 font-mono text-[11px] text-muted"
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
                    <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">Turn Artifacts</span>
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

      <div className="grid items-start gap-6 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-7">
          <GuardrailVerdictsPlate verdicts={evidence.guardrailVerdicts} />
        </div>

        <section className="min-w-0 xl:col-span-5" aria-label="Submission evidence">
          <div className="plate h-full">
            <div className="plate-head">
              <SectionHeading
                figure="Submission"
                title="Declared deliverable"
                subtitle="The Submission stored at finish, with its scanned Artifacts."
              />
            </div>
            <div className="plate-body">
              {submission && submission.text.trim().length > 0 ? (
                <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink">{submission.text}</p>
              ) : (
                <p className="text-[12.5px] text-muted">No Submission text was stored.</p>
              )}
              <div className="mt-3 border-t border-rule pt-3">
                <span className="zone-label">Attachments</span>
                <div className="mt-2">
                  <ArtifactRows
                    evidence={evidence}
                    artifactIds={attachmentIds}
                    artifactUrls={artifactUrls}
                    emptyLabel="No files were attached to the Submission."
                  />
                </div>
              </div>
              {evidence.artifacts.some((artifact) => !attachmentIds.includes(artifact.id)) ? (
                <div className="mt-3 border-t border-rule pt-3">
                  <span className="zone-label">Other Session Artifacts</span>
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
            {!submission ? (
              <div className="plate-foot">
                <p className="text-[11px] leading-relaxed text-faint">
                  A Conversation Attempt cannot exist without a declared Submission; a Session without one is not an
                  Attempt.
                </p>
              </div>
            ) : null}
          </div>
        </section>
      </div>
      {evidence.result ? <ConversationAssessmentPlate evidence={evidence} /> : null}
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
  return (
    <div className="space-y-6">
      <ProvenancePlate evidence={evidence} />
      {evidence.questionType === "conversation" ? (
        <ConversationEvidenceBody evidence={evidence} artifactUrls={artifactUrls} assetUrls={assetUrls} />
      ) : evidence.result ? (
        <>
          <EvaluationResultView
            result={evidence.result}
            subtitle="The stored EvaluationResult that produced this score: dimension scores, the answer key or rubric field judgements, warnings and provenance."
          />
          <GuardrailVerdictsPlate verdicts={evidence.guardrailVerdicts} />
        </>
      ) : (
        <div className="note note-warn">
          <span className="note-title">No scoring result</span>
          This Attempt has no stored EvaluationResult
          {evidence.attempt?.error ? `: ${evidence.attempt.error}` : "."} The Event log retains the Session record.
        </div>
      )}
      <p className="text-[11px] leading-relaxed text-faint">
        Read-only evidence. Scores are never recalculated here; every figure is the stored record of the Attempt.
      </p>
    </div>
  );
}
