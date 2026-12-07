"use client";

import Link from "next/link";
import { ChevronDownIcon, ArrowLeftIcon } from "@/components/icons";
import { Menu } from "@/components/Menu";
import { formatUtcTimestamp } from "@/lib/format";
import type { SessionTokenUsage } from "@/lib/session-limits";
import type { SessionStatus } from "@/lib/engine/types";

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safe / 60);
  return `${minutes}:${(safe % 60).toString().padStart(2, "0")}`;
}

/** `Conversation · Standard harness v1 · deepseek-flash`, the one provenance line. */
function subline(harnessVersion: number | null, modelId: string | null): string {
  return `Conversation · Standard harness v${harnessVersion ?? "—"} · ${modelId ?? "model pending"}`;
}

/**
 * The focus-mode session header (spec #63, W2.2).
 *
 * The app chrome is absent on the chat surface; this bar carries the identity a
 * conversation needs — where to go back to, which Question this is, the one
 * Preview disclosure, the two operational constraints (time and the Session token
 * limit) and the operational facts behind one disclosure — and nothing else. Role
 * is never stamped here. There is no Turn counter: a Conversation runs until the
 * Session token limit is spent (ADR-0043).
 */
export function ChatSessionHeader({
  title,
  harnessVersion,
  modelId,
  startedAt,
  tokenUsage,
  preview,
  status,
  remainingSeconds,
  backHref,
  backLabel,
  exitHref,
  railOpen,
  onOpenRail,
}: {
  title: string;
  harnessVersion: number | null;
  modelId: string | null;
  startedAt: string | null;
  tokenUsage: SessionTokenUsage;
  preview: boolean;
  status: SessionStatus;
  remainingSeconds: number;
  backHref: string;
  backLabel: string;
  exitHref: string;
  railOpen: boolean;
  onOpenRail: () => void;
}) {
  const urgent = remainingSeconds <= 60 && status === "active";
  const tokensLow = tokenUsage.status !== "ok";
  const tokenValue =
    tokenUsage.limit === null
      ? tokenUsage.used.toLocaleString()
      : `${tokenUsage.used.toLocaleString()} of ${tokenUsage.limit.toLocaleString()}`;
  return (
    <header className="session-header">
      <div className="session-header-inner">
        <Link className="session-back" href={backHref}>
          <ArrowLeftIcon aria-hidden="true" />
          {backLabel}
        </Link>
        <div className="session-title">
          <h1 className="name">{title}</h1>
          <div className="sub">{subline(harnessVersion, modelId)}</div>
        </div>
        <div className="session-meta">
          {preview ? (
            <span className="session-preview">Preview session — not recorded as an attempt</span>
          ) : null}
          <div className="meta-block">
            <div className="label">Time remaining</div>
            <div className={urgent ? "value num timer-urgent" : "value num"}>{formatClock(remainingSeconds)}</div>
          </div>
          <div className="meta-block" role="status" aria-live={tokensLow ? "polite" : "off"}>
            <div className="label">Session tokens</div>
            <div
              className={
                tokenUsage.status === "exhausted"
                  ? "value num token-exhausted"
                  : tokenUsage.status === "warning"
                    ? "value num token-warning"
                    : "value num"
              }
              title="The Session token limit caps every Turn and every model call, hidden reasoning included."
            >
              {tokenValue}
            </div>
          </div>
          <div className="session-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm session-brief-toggle"
              onClick={onOpenRail}
              aria-expanded={railOpen}
              aria-controls="case-file-rail"
              aria-label="Open the Question brief, Materials and Submission"
            >
              Brief
            </button>
            <Menu
              label="Session details"
              triggerClassName="btn btn-secondary btn-sm session-details-trigger"
              trigger={
                <>
                  <span className="label-desktop">Session details</span>
                  <span className="label-mobile">Details</span>
                  <ChevronDownIcon className="icon icon-sm" aria-hidden="true" />
                </>
              }
            >
              <div className="popover-label">This session</div>
              {/* The same definition-list pattern the Evidence Plate uses for its
                  Session details, so one session reads the same way everywhere. */}
              <dl className="kv popover-kv">
                <div className="kv-row">
                  <dt className="kv-key">Model</dt>
                  <dd className="kv-val">{modelId ?? "model pending"}</dd>
                </div>
                <div className="kv-row">
                  <dt className="kv-key">Session token limit</dt>
                  <dd className="kv-val num">
                    {tokenUsage.limit === null ? "—" : tokenUsage.limit.toLocaleString()}
                  </dd>
                </div>
                <div className="kv-row">
                  <dt className="kv-key">Tokens used</dt>
                  <dd className="kv-val num">{tokenUsage.used.toLocaleString()}</dd>
                </div>
                <div className="kv-row">
                  <dt className="kv-key">Started</dt>
                  <dd className="kv-val">{formatUtcTimestamp(startedAt)}</dd>
                </div>
              </dl>
            </Menu>
            <Link className="btn btn-secondary btn-sm" href={exitHref}>
              Exit
            </Link>
          </div>
        </div>
      </div>
    </header>
  );
}
