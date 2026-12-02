"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { HarnessProfile } from "@/lib/types";
import { triggerValidation } from "@/lib/validation-trigger";
import { SectionHeading, Stamp } from "@/components/ui";

interface Props {
  questionKey: string;
  harness: HarnessProfile;
  harnessHash: string;
  /** False when the developer material gate is blocked: replay is unavailable. */
  replayable: boolean;
  replayReason: string;
}

function limitLabel(value: number, unit = ""): string {
  return `${value.toLocaleString()}${unit}`;
}

/**
 * Read-only Harness Profile (ADR-0013). Admins never edit it; the only action is
 * to replay the Golden Answer through it via a queued Validation run.
 */
export function HarnessProfilePanel({ questionKey, harness, harnessHash, replayable, replayReason }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const replay = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await triggerValidation(questionKey);
      if (result.kind === "queued") {
        setMessage("Validation queued — the worker is replaying the Golden Answer through this harness.");
        router.refresh();
      } else if (result.kind === "in-flight") {
        setMessage("A validation run is already in flight for this question.");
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

  return (
    <section className="panel scroll-mt-20" id="harness">
      <div className="plate-head">
        <SectionHeading
          title="Harness Profile"
          subtitle="Developer-owned and versioned. Every examinee on this Question version runs it unchanged."
        />
        <Stamp tone="neutral">v{harness.version}</Stamp>
      </div>
      <div className="plate-body space-y-3">
        <div className="kv">
          <div className="kv-row">
            <span className="kv-key">Profile hash</span>
            <span className="kv-val font-mono text-[12px]">{harnessHash.slice(0, 16)}…</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Model</span>
            <span className="kv-val font-mono text-[12px]">{harness.model.id}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Sampling</span>
            <span className="kv-val font-mono text-[12px]">
              temp {harness.model.temperature} · max {harness.model.maxTokens} tokens
              {harness.model.topP !== undefined ? ` · top_p ${harness.model.topP}` : ""}
              {harness.model.reasoningEffort ? ` · ${harness.model.reasoningEffort} effort` : ""}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Turn limit</span>
            <span className="kv-val num">{limitLabel(harness.limits.maxTurns)}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Tokens / turn</span>
            <span className="kv-val num">{limitLabel(harness.limits.maxTokensPerTurn)}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Tokens / session</span>
            <span className="kv-val num">{limitLabel(harness.limits.maxSessionTokens)}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">File cap</span>
            <span className="kv-val num">{limitLabel(harness.limits.maxFileBytes, " B")}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Step cap</span>
            <span className="kv-val num">{limitLabel(harness.limits.maxSteps)}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Skills</span>
            <span className="kv-val font-mono text-[12px]">
              {harness.skills.length > 0 ? harness.skills.join(", ") : "none"}
            </span>
          </div>
        </div>

        <div>
          <div className="label">System prompt template</div>
          <pre className="mono-block max-h-[240px] scroll-thin">
            {harness.systemPrompt ?? "Null for Open-Ended Prompt: the examinee's prompt fills the system role."}
          </pre>
        </div>

        {message ? <p className="text-[12px] text-graphite">{message}</p> : null}
        {error ? <div className="note note-danger">{error}</div> : null}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy || !replayable}
            title={replayable ? undefined : replayReason}
            onClick={() => void replay()}
          >
            {busy ? "Queueing replay…" : "Replay validation"}
          </button>
          <span className="margin-note">Replays the Golden Answer through this harness and the Judging Pipeline.</span>
        </div>
      </div>
    </section>
  );
}
