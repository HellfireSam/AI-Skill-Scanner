"use client";

import { useId, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDownIcon, ArrowLeftIcon } from "@/components/icons";
import { Menu } from "@/components/Menu";
import { formatUtcTimestamp } from "@/lib/format";
import { chatSubline, sessionTokenMeasure } from "@/lib/chat-view-model";
import { statusMarkerClass } from "@/lib/vocabulary";
import type { SessionTokenUsage } from "@/lib/session-limits";
import type { SessionStatus } from "@/lib/engine/types";

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safe / 60);
  return `${minutes}:${(safe % 60).toString().padStart(2, "0")}`;
}

/**
 * The Session-token measure (#140, ADR-0043).
 *
 * A small circular ring replaces the old "used of limit" text: the arc is
 * used/limit and the centre is the percentage used. Hovering or keyboard-focusing
 * the ring opens a tooltip with the exact used, limit and remaining figures and
 * the one-line explanation; the ring's accessible name carries the same numbers.
 * Warning (≥80%) and exhausted keep the shared state colour plus a visible state
 * word with the standard square marker, and the header's polite live region
 * announces a threshold crossing. With no recorded limit the ring degrades to a
 * used-tokens measure with no percentage.
 */
function SessionTokenRing({ usage }: { usage: SessionTokenUsage }) {
  const measure = sessionTokenMeasure(usage);
  const tooltipId = useId();
  const stateTone = measure.tone === "exhausted" ? "danger" : "pending";
  const ringClass =
    measure.tone === "ok" ? "session-token-ring" : `session-token-ring session-token-${measure.tone}`;
  const centerClass =
    measure.percent === null ? "session-token-center session-token-center-used" : "session-token-center";
  return (
    <div className="meta-block session-tokens" role="status" aria-live={measure.tone === "ok" ? "off" : "polite"}>
      <div className="label">Session tokens</div>
      <div className="session-token-measure">
        <div className="session-token-ring-wrap">
          <div
            className={ringClass}
            role="img"
            tabIndex={0}
            aria-label={measure.label}
            aria-describedby={tooltipId}
          >
            <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true" focusable="false">
              <circle className="session-token-track" cx="20" cy="20" r="16" />
              <circle
                className="session-token-arc"
                cx="20"
                cy="20"
                r="16"
                pathLength={100}
                strokeDasharray={`${measure.fraction * 100} 100`}
                transform="rotate(-90 20 20)"
              />
            </svg>
            <span className={centerClass}>{measure.center}</span>
          </div>
          <div className="token-tooltip" id={tooltipId} role="tooltip">
            <dl className="kv token-tooltip-kv">
              {measure.rows.map((row) => (
                <div className="kv-row" key={row.key}>
                  <dt className="kv-key">{row.key}</dt>
                  <dd className="kv-val num">{row.value}</dd>
                </div>
              ))}
            </dl>
            <p className="token-tooltip-note">{measure.explanation}</p>
          </div>
        </div>
        {measure.stateWord ? (
          <span className={`session-token-state ${statusMarkerClass(stateTone)}`}>{measure.stateWord}</span>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The focus-mode session header (spec #63, W2.2).
 *
 * The app chrome is absent on the chat surface; this bar carries the identity a
 * conversation needs — where to go back to, which Question this is, the two
 * operational constraints (time and the Session token limit) and the operational
 * facts behind one disclosure — and nothing else. Role is never stamped here.
 * There is no Turn counter: a Conversation runs until the Session token limit is
 * spent (ADR-0043).
 */
export function ChatSessionHeader({
  title,
  modelId,
  startedAt,
  tokenUsage,
  status,
  remainingSeconds,
  backHref,
  backLabel,
  exitHref,
  railOpen,
  onOpenRail,
  materialsOpen = false,
  onOpenMaterials,
  submitAction,
}: {
  title: string;
  modelId: string | null;
  startedAt: string | null;
  tokenUsage: SessionTokenUsage;
  status: SessionStatus;
  remainingSeconds: number;
  backHref: string;
  backLabel: string;
  exitHref: string;
  railOpen: boolean;
  onOpenRail: () => void;
  /** Narrow screens: the materials viewer sheet is open (#286). */
  materialsOpen?: boolean;
  /** Narrow screens: open the materials viewer as a full-screen sheet (#286). */
  onOpenMaterials?: () => void;
  /** The Submit conversation action + its confirmation dialog, beside Session details. */
  submitAction?: ReactNode;
}) {
  const urgent = remainingSeconds <= 60 && status === "active";
  return (
    <header className="session-header">
      <div className="session-header-inner">
        <Link className="session-back" href={backHref}>
          <ArrowLeftIcon aria-hidden="true" />
          {backLabel}
        </Link>
        <div className="session-title">
          <h1 className="name">{title}</h1>
          <div className="sub">{chatSubline(modelId)}</div>
        </div>
        <div className="session-meta">
          <div className="meta-block">
            <div className="label">Time remaining</div>
            <div className={urgent ? "value num timer-urgent" : "value num"}>{formatClock(remainingSeconds)}</div>
          </div>
          <SessionTokenRing usage={tokenUsage} />
          <div className="session-actions">
            {submitAction}
            <button
              type="button"
              className="btn btn-secondary btn-sm session-brief-toggle"
              onClick={onOpenRail}
              aria-expanded={railOpen}
              aria-controls="case-file-rail"
              aria-label="Open the Problem statement, Materials and conversation"
            >
              Brief
            </button>
            {onOpenMaterials ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm session-materials-toggle"
                onClick={onOpenMaterials}
                aria-expanded={materialsOpen}
                aria-controls="material-viewer"
              >
                Materials
              </button>
            ) : null}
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
              {/* The same definition-list pattern the Session report uses for its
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
            <Link className="btn btn-secondary btn-sm session-exit" href={exitHref}>
              Exit
            </Link>
          </div>
        </div>
      </div>
    </header>
  );
}
