"use client";

import { useId, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDownIcon, ArrowLeftIcon } from "@/components/icons";
import { Menu } from "@/components/Menu";
import { useCursorTooltip } from "@/components/useCursorTooltip";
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
 * The tooltip follows the pointer (#140 follow-up, `useCursorTooltip`) and, for
 * keyboard focus with no pointer, opens just under the ring.
 * Warning (≥80%) and exhausted keep the shared state colour plus a visible state
 * word with the standard square marker, and the header's polite live region
 * announces a threshold crossing. With no recorded limit the ring degrades to a
 * used-tokens measure with no percentage.
 */
function SessionTokenRing({ usage }: { usage: SessionTokenUsage }) {
  const measure = sessionTokenMeasure(usage);
  const tooltipId = useId();
  const { tooltipRef, triggerProps } = useCursorTooltip();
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
            {...triggerProps}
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
          <div className="token-tooltip" id={tooltipId} role="tooltip" ref={tooltipRef}>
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
 * How much of the Conversation header a Session type needs.
 *
 * `conversation` is the shipped chat surface: the model sub-line, the Session
 * token ring, Session details and Exit. `single-turn` is the same header for a
 * Multiple choice or Single prompt Session (T-R1-271), where there is one answer
 * to give rather than an open-ended conversation: the sub-line is the Question
 * type, the only measure is time, and the only action is the one primary submit
 * with its stated reason. Everything the token ring, the details disclosure and
 * Exit carry is Conversation-specific, so those three are absent.
 */
export type SessionHeaderVariant = "conversation" | "single-turn";

/**
 * The focus-mode session header (spec #63, W2.2).
 *
 * The app chrome is absent on the chat surface; this bar carries the identity a
 * conversation needs — where to go back to, which Question this is, the two
 * operational constraints (time and the Session token limit) and the operational
 * facts behind one disclosure — and nothing else. Role is never stamped here.
 * There is no Turn counter: a Conversation runs until the Session token limit is
 * spent (ADR-0043). The `single-turn` variant keeps only the first of those two
 * constraints (time) and only the one submit action (T-R1-271).
 */
export function ChatSessionHeader({
  title,
  modelId = null,
  startedAt = null,
  tokenUsage,
  status = "active",
  remainingSeconds,
  backHref,
  backLabel,
  exitHref,
  railOpen,
  onOpenRail,
  materialsOpen = false,
  onOpenMaterials,
  submitAction,
  subline,
  variant = "conversation",
  showTime = true,
  showWorkspaceControls = true,
}: {
  title: string;
  /** Conversation only: the Agent's model, named in the sub-line and Session details. */
  modelId?: string | null;
  /** Conversation only: the Session start, shown in Session details. */
  startedAt?: string | null;
  /** Conversation only: the Session-token measure. */
  tokenUsage?: SessionTokenUsage;
  /** Conversation only: a finished Session no longer marks its clock urgent. */
  status?: SessionStatus;
  remainingSeconds: number;
  backHref: string;
  backLabel: string;
  /** Conversation only: the Exit target. */
  exitHref?: string;
  railOpen: boolean;
  onOpenRail: () => void;
  /** Narrow screens: the materials viewer sheet is open (#286). */
  materialsOpen?: boolean;
  /** Narrow screens: open the materials viewer as a full-screen sheet (#286). */
  onOpenMaterials?: () => void;
  /** The Submit action beside the measures: the conversation card, or the single-turn submit and its reason. */
  submitAction?: ReactNode;
  /** Overrides the Conversation model sub-line, e.g. the single-turn Question type. */
  subline?: string;
  /** `single-turn` drops the token ring, Session details and Exit (T-R1-271). */
  variant?: SessionHeaderVariant;
  /**
   * Whether the header offers the Brief and Materials workspace controls (#422).
   * The simple answer-key surface has no rail or Materials viewer, so it hides
   * both controls while keeping the back link, title, time and Submit action.
   */
  showWorkspaceControls?: boolean;
  /**
   * The Attempt journey owns the one Assessment countdown in its shell bar, so
   * an Attempt-aware Session hides this per-Session time block (#343).
   */
  showTime?: boolean;
}) {
  const conversation = variant === "conversation";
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
          <div className="sub">{subline ?? chatSubline(modelId)}</div>
        </div>
        <div className="session-meta">
          {showTime ? (
            <div className="meta-block">
              <div className="label">Time remaining</div>
              <div
                className={urgent ? "value num timer-urgent" : "value num"}
                data-attempt-clock={showTime ? "true" : undefined}
              >
                {formatClock(remainingSeconds)}
              </div>
            </div>
          ) : null}
          {conversation && tokenUsage ? <SessionTokenRing usage={tokenUsage} /> : null}
          <div className="session-actions">
            {submitAction}
            {showWorkspaceControls ? (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm session-brief-toggle"
                  onClick={onOpenRail}
                  aria-expanded={railOpen}
                  aria-controls="case-file-rail"
                  aria-label={
                    conversation
                      ? "Open the Problem statement, Materials and conversation"
                      : "Open the Problem statement and Materials"
                  }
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
              </>
            ) : null}
            {conversation ? (
              <>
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
                        {tokenUsage?.limit === null || tokenUsage === undefined
                          ? "—"
                          : tokenUsage.limit.toLocaleString()}
                      </dd>
                    </div>
                    <div className="kv-row">
                      <dt className="kv-key">Tokens used</dt>
                      <dd className="kv-val num">{(tokenUsage?.used ?? 0).toLocaleString()}</dd>
                    </div>
                    <div className="kv-row">
                      <dt className="kv-key">Started</dt>
                      <dd className="kv-val">{formatUtcTimestamp(startedAt)}</dd>
                    </div>
                  </dl>
                </Menu>
                {exitHref ? (
                  <Link className="btn btn-secondary btn-sm session-exit" href={exitHref}>
                    Exit
                  </Link>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
