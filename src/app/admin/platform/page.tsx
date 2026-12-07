import { notFound } from "next/navigation";
import { buildPlatformRecord } from "@/lib/platform-record";
import { requireAdminIdentity } from "@/lib/auth/server";
import { isOperatorConsoleEnabled, isSettingsPagesEnabled } from "@/lib/operator-console";
import { PageHeader, SectionHeading } from "@/components/ui";

export const dynamic = "force-dynamic";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="kv-row">
      <span className="kv-key">{label}</span>
      <span className="kv-val">{children}</span>
    </div>
  );
}

/**
 * The read-only Platform record (ADR-0027, Phase 1).
 *
 * The deployment's operational settings without shell access. Secrets render only
 * as configured/not configured — the read model never contains a secret value, so
 * neither the page nor the API response can leak one.
 */
export default async function PlatformPage() {
  if (!isOperatorConsoleEnabled() || !isSettingsPagesEnabled()) notFound();
  await requireAdminIdentity();
  const record = buildPlatformRecord();

  return (
    <div>
      <PageHeader
        title="Platform record"
        subtitle="Read-only operational settings for this deployment: the Provider/Model catalog, judging, the queue, the HTTP boundary, storage and scanning. Values are not editable here."
        meta={
          <>
            <span className={`status ${record.console.enabled ? "status-ready" : "status-pending"}`}>
              Operator console {record.console.enabled ? "enabled" : "disabled"}
            </span>
            <span className={`status ${record.provider.mode === "live" ? "status-ready" : "status-pending"}`}>
              Provider {record.provider.mode}
            </span>
            <span>
              Judge protocol v{record.provider.judgeProtocolVersion} / v
              {record.provider.conversationJudgeProtocolVersion}
            </span>
          </>
        }
      />

      <div className="section grid items-start gap-x-16 gap-y-12 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-12">
          <section className="panel" aria-label="Provider and judging">
            <div className="panel-head">
              <SectionHeading
                title="Provider and judging"
                subtitle="The only provider-aware configuration; the judge runs in the worker, never in a request."
              />
            </div>
            <div className="panel-body">
              <div className="kv">
                <Row label="Base URL">{record.provider.baseUrl}</Row>
                <Row label="Mode">{record.provider.mode}</Row>
                <Row label="Default agent model">{record.provider.defaultAgentModel}</Row>
                <Row label="Approved models">{record.provider.approvedAgentModels.join(", ")}</Row>
                <Row label="Judge model (Open-Ended v2)">{record.provider.judgeModel}</Row>
                <Row label="Judge reasoning effort">{record.provider.judgeReasoningEffort}</Row>
                <Row label="Judge protocol">v{record.provider.judgeProtocolVersion} · judge-only</Row>
                <Row label="Conversation judge model (v3)">
                  {record.provider.conversationJudgeModel}
                  {record.provider.conversationJudgeModelConfigured ? " · dedicated (JUDGE_MODEL)" : " · harness fallback"}
                </Row>
                <Row label="Conversation judge protocol">
                  v{record.provider.conversationJudgeProtocolVersion} · judge-only
                </Row>
              </div>
            </div>
          </section>

          <section className="panel" aria-label="Provider/Model catalog">
            <div className="panel-head">
              <SectionHeading
                title="Provider/Model catalog"
                subtitle="The deployment's declarative Model list (ADR-0030). Credentials show only their environment-variable name and whether it is configured."
              />
            </div>
            <div className="panel-body">
              <div className="kv">
                {record.catalog.providers.map((provider) => (
                  <Row key={provider.id} label={`Provider · ${provider.id}`}>
                    {provider.kind} · {provider.baseUrl} · key {provider.apiKeyEnv} (
                    {provider.credentialConfigured ? "configured" : "not configured"})
                    {provider.extraHeaderNames.length > 0
                      ? ` · headers ${provider.extraHeaderNames.join(", ")}`
                      : ""}
                  </Row>
                ))}
                {record.catalog.models.map((model) => (
                  <Row key={model.id} label={`Model · ${model.id}`}>
                    {model.providerId}/{model.providerModelId} ·{" "}
                    {[
                      model.capabilities.vision ? "vision" : null,
                      model.capabilities.tools ? "tools" : null,
                      model.capabilities.reasoning ? "reasoning" : null,
                    ]
                      .filter(Boolean)
                      .join(" + ") || "no declared capability"}{" "}
                    · {model.contextWindow.toLocaleString("en-US")} tokens · $
                    {(model.pricing.inputPerToken * 1_000_000).toFixed(2)}/
                    {(model.pricing.outputPerToken * 1_000_000).toFixed(2)} per 1M in/out {model.pricing.currency}
                  </Row>
                ))}
              </div>
            </div>
          </section>

          <section className="panel" aria-label="Queue and HTTP boundary">
            <div className="panel-head">
              <SectionHeading
                title="Queue and HTTP boundary"
                subtitle="Retries and timeouts for the pg-boss jobs; the per-user limit on state-changing requests."
              />
            </div>
            <div className="panel-body">
              <div className="kv">
                <Row label="Judge retries">{record.queue.retryLimit}</Row>
                <Row label="Retry delay">{record.queue.retryDelaySeconds}s</Row>
                <Row label="Job timeout">{record.queue.timeoutSeconds}s</Row>
                <Row label="Rate limit">
                  {record.http.rateLimitMutationsPerMinute} mutations / {record.http.rateLimitWindowSeconds}s per user
                </Row>
                <Row label="CSRF">
                  {record.http.csrfOriginVerification ? "Origin verification on every state-changing route" : "off"}
                </Row>
              </div>
            </div>
          </section>

          <section className="panel" aria-label="Storage and scanning">
            <div className="panel-head">
              <SectionHeading
                title="Storage and scanning"
                subtitle="Where Artifacts live and how they are scanned before anything is recorded."
              />
            </div>
            <div className="panel-body">
              <div className="kv">
                <Row label="Storage backend">{record.storage.backend}</Row>
                <Row label="Bucket">{record.storage.bucket ?? "—"}</Row>
                <Row label="Endpoint host">{record.storage.endpointHost ?? "—"}</Row>
                <Row label="Path style">
                  {record.storage.pathStyle === null ? "—" : record.storage.pathStyle ? "path-style" : "virtual-hosted"}
                </Row>
                <Row label="Scanner mode">{record.scanner.mode}</Row>
                <Row label="Scanner host">
                  {record.scanner.host ? `${record.scanner.host}:${record.scanner.port ?? ""}` : "—"}
                </Row>
              </div>
            </div>
          </section>

          <section className="panel" aria-label="Governed network egress">
            <div className="panel-head">
              <SectionHeading
                title="Governed network egress"
                subtitle="Whether networked Skills may reach the web, the provider label, the masked credential state and the limits a research Turn runs under (ADR-0037)."
              />
            </div>
            <div className="panel-body">
              <div className="kv">
                <Row label="Network access">
                  {record.egress.valid ? (
                    <>
                      <span className={`status ${record.egress.enabled ? "status-ready" : "status-pending"}`}>
                        {record.egress.enabled ? "Enabled" : "Off"}
                      </span>{" "}
                      · {record.egress.mode} mode
                    </>
                  ) : (
                    "unavailable — the egress limits are malformed"
                  )}
                </Row>
                <Row label="Search provider">{record.egress.provider}</Row>
                <Row label="Search endpoint host">{record.egress.endpointHost ?? "—"}</Row>
                <Row label="Search credential">
                  <span className={`status ${record.egress.credentialConfigured ? "status-ready" : "status-pending"}`}>
                    {record.egress.credentialConfigured ? "Configured" : "Not configured"}
                  </span>
                </Row>
                <Row label="Turn budgets">
                  {record.egress.budgets.searchPerTurn} searches · {record.egress.budgets.fetchPerTurn} fetches
                </Row>
                <Row label="Session budget">{record.egress.budgets.callsPerSession} network calls</Row>
                <Row label="Result caps">
                  {record.egress.limits.searchMaxResults} results · {record.egress.limits.snippetChars}-char snippets
                </Row>
                <Row label="Page caps">
                  {record.egress.limits.fetchMaxBytes.toLocaleString("en-US")} bytes ·{" "}
                  {record.egress.limits.fetchMaxChars.toLocaleString("en-US")} characters
                </Row>
                <Row label="Timeouts">
                  connect {record.egress.limits.connectTimeoutMs}ms · total {record.egress.limits.totalTimeoutMs}ms ·{" "}
                  {record.egress.limits.maxRedirects} redirects
                </Row>
                <Row label="Configuration">{record.egress.valid ? "valid" : "invalid — boot would fail"}</Row>
              </div>
            </div>
          </section>
        </div>

        <aside className="min-w-0 space-y-8">
          <section className="panel" aria-label="Secrets">
            <div className="panel-head">
              <SectionHeading title="Secrets" subtitle="Reported as configured or not; values never leave the server." />
            </div>
            <div className="border-t border-rule">
              {record.secrets.map((secret) => (
                <div
                  key={secret.name}
                  className="flex items-start justify-between gap-4 border-b border-rule py-3"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold text-ink">{secret.name}</div>
                    <div className="micro muted">{secret.purpose}</div>
                  </div>
                  <span
                    className={`status ${secret.configured ? "status-ready" : "status-pending"} shrink-0`}
                  >
                    {secret.configured ? "Configured" : "Not configured"}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="note" aria-label="Deployment flag">
            <span className="note-title">Deployment flag</span>
            <p className="text-[14px] leading-relaxed">
              The operator console is gated by{" "}
              <span className="font-bold text-ink">{record.console.flagName}</span>. It is checked server-side on every
              operator page and route, so a customer-Organization Admin never inherits these powers.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
