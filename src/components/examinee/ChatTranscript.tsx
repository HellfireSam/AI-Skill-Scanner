"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChatMarkdown } from "./ChatMarkdown";
import {
  AgentIcon,
  AlertIcon,
  CheckIcon,
  ChevronDownIcon,
  ClockIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  EditIcon,
  FileIcon,
  InfoIcon,
  RefreshIcon,
  TerminalIcon,
} from "@/components/icons";
import { formatBytes } from "@/lib/format";
import type {
  ChatActivityStep,
  ChatAgentItem,
  ChatAttachment,
  ChatDeliverable,
  ChatInterruptedItem,
  ChatItem,
  ChatRefusedItem,
  ChatSystemItem,
  ChatUserItem,
} from "@/lib/chat-view-model";

function formatDuration(ms: number | null): string | null {
  if (ms === null) return null;
  return ms < 1_000 ? `${ms}ms` : `${(ms / 1_000).toFixed(1)}s`;
}

function metaLine(item: ChatAgentItem): string {
  const parts: string[] = [];
  if (item.tokensTotal !== null) parts.push(`${item.tokensTotal.toLocaleString()} tokens`);
  const duration = formatDuration(item.durationMs);
  if (duration !== null) parts.push(duration);
  return parts.join(" · ");
}

function StepIcon({ step }: { step: ChatActivityStep }) {
  if (step.state === "failed") return <AlertIcon aria-hidden="true" />;
  if (step.state === "running") return <ClockIcon aria-hidden="true" />;
  return <CheckIcon aria-hidden="true" />;
}

function ActivityTimeline({ item }: { item: ChatAgentItem }) {
  if (item.steps.length === 0) return null;
  const count = item.steps.length;
  return (
    <details className="activity" open={item.streaming ? true : undefined}>
      <summary className="activity-head">
        {item.streaming ? (
          <>
            <TerminalIcon aria-hidden="true" />
            Live steps
          </>
        ) : (
          <>
            <CheckIcon aria-hidden="true" />
            {`Worked through ${count} step${count === 1 ? "" : "s"}`}
          </>
        )}
        <ChevronDownIcon className="icon chev" aria-hidden="true" />
      </summary>
      <div className="activity-steps">
        {item.steps.map((step) => (
          <div key={step.key} className="activity-step">
            <StepIcon step={step} />
            <div className="detail">{step.label}</div>
          </div>
        ))}
      </div>
    </details>
  );
}

function DeliverableCard({ deliverable }: { deliverable: ChatDeliverable }) {
  return (
    <div className="deliverable">
      <span className="deliverable-icon">
        <FileIcon aria-hidden="true" />
      </span>
      <div>
        <div className="name">{deliverable.filename}</div>
        <div className="meta">Generated document · {formatBytes(deliverable.sizeBytes)} · created in this Turn</div>
      </div>
      {deliverable.downloadUrl ? (
        <a className="get" href={deliverable.downloadUrl}>
          Download
          <DownloadIcon aria-hidden="true" />
        </a>
      ) : null}
    </div>
  );
}

function AttachmentChip({ attachment }: { attachment: ChatAttachment }) {
  const label = attachment.source === "material" ? "Material" : "Attached";
  return (
    <span className="file-chip">
      {attachment.imagePreviewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL, not a static asset
        <img src={attachment.imagePreviewUrl} alt={attachment.filename} className="file-chip-image" />
      ) : (
        <FileIcon aria-hidden="true" />
      )}
      <span>
        <span className="file-chip-name">{attachment.filename}</span>
        <span className="faint">
          {" "}
          · {label} · {formatBytes(attachment.sizeBytes)}
          {attachment.extractedCharacterCount !== null
            ? ` · ${attachment.extractedCharacterCount.toLocaleString()} chars extracted`
            : ""}
        </span>
      </span>
      {attachment.downloadUrl ? (
        <a href={attachment.downloadUrl} aria-label={`Download ${attachment.filename}`}>
          <DownloadIcon aria-hidden="true" />
        </a>
      ) : null}
    </span>
  );
}

function UserMessage({
  item,
  onEdit,
}: {
  item: ChatUserItem;
  onEdit: (turnId: number, input: string) => void;
}) {
  return (
    <article className="msg msg-user">
      <div>
        <div className="bubble">{item.input}</div>
        {item.attachments.length > 0 ? (
          <div className="attached-row attached-row-user">
            {item.attachments.map((attachment) => (
              <AttachmentChip key={attachment.key} attachment={attachment} />
            ))}
          </div>
        ) : null}
        <div className="meta">
          You · Turn {item.turnNumber}
        </div>
        {item.canEdit && item.turnId !== null ? (
          <div className="user-actions">
            <button
              type="button"
              className="icon-btn"
              title="Edit this Turn"
              aria-label={`Edit Turn ${item.turnNumber}`}
              onClick={() => onEdit(item.turnId as number, item.input)}
            >
              <EditIcon aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
    </article>
  );
}

/**
 * A Turn that never became a Turn — refused by a guardrail (#113) or stopped by
 * the examinee while replying (#108). The written message stays verbatim, flagged
 * as not counted toward the Attempt, with one notice naming what happened. No Turn
 * number and no edit/regenerate action.
 */
function FlaggedMessage({ item }: { item: ChatRefusedItem | ChatInterruptedItem }) {
  const tone = item.notice.tone === "error" ? " system-error" : item.notice.tone === "warn" ? " system-warn" : "";
  return (
    <article className="msg msg-user msg-flagged">
      <div>
        <div className="bubble">{item.input}</div>
        <div className="meta">
          You ·{" "}
          <span className="status status-pending" title="Not counted toward the Attempt">
            Not counted toward the Attempt
          </span>
          {item.kind === "interrupted" ? (
            <span className="faint"> · stopped after {formatDuration(item.elapsedMs) ?? "0ms"}</span>
          ) : null}
        </div>
        <div className={`system${tone}`} role={item.notice.tone === "error" ? "alert" : "status"}>
          <AlertIcon aria-hidden="true" />
          <div>
            <strong>{item.notice.title}.</strong> {item.notice.text}
          </div>
        </div>
      </div>
    </article>
  );
}

function AgentMessage({
  item,
  onRegenerate,
}: {
  item: ChatAgentItem;
  onRegenerate: (turnId: number) => void;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1_500);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async (): Promise<void> => {
    if (!item.output) return;
    try {
      await navigator.clipboard.writeText(item.output);
      setCopied(true);
    } catch {
      // Clipboard permission is the browser's call; the reply is still readable.
    }
  };

  return (
    <article className={item.streaming ? "msg streaming" : "msg"}>
      <span className="msg-avatar msg-avatar-agent" aria-hidden="true">
        <AgentIcon />
      </span>
      <div className="msg-body">
        <div className="msg-head">
          <span className="who">Agent</span>
          {item.streaming ? (
            <span className="stream-status">
              <span className="dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              Working
            </span>
          ) : item.tokensTotal !== null || item.durationMs !== null ? (
            <span className="meta">{metaLine(item)}</span>
          ) : null}
          {!item.streaming && item.output ? (
            <span className="actions">
              <button type="button" className="icon-btn" title="Copy this reply" aria-label="Copy this reply" onClick={() => void copy()}>
                {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
              </button>
              {item.canRegenerate && item.turnId !== null ? (
                <button
                  type="button"
                  className="icon-btn"
                  title="Regenerate this reply"
                  aria-label="Regenerate this reply"
                  onClick={() => onRegenerate(item.turnId as number)}
                >
                  <RefreshIcon aria-hidden="true" />
                </button>
              ) : null}
            </span>
          ) : null}
        </div>
        {item.streaming ? null : item.output ? (
          <ChatMarkdown>{item.output}</ChatMarkdown>
        ) : (
          <p className="msg-empty">No reply recorded for this Turn.</p>
        )}
        <ActivityTimeline item={item} />
        {item.deliverables.length > 0 ? (
          <div className="deliverables">
            <div className="label">Deliverables</div>
            {item.deliverables.map((deliverable) => (
              <DeliverableCard key={deliverable.key} deliverable={deliverable} />
            ))}
          </div>
        ) : null}
      </div>
    </article>
  );
}

function SystemMessage({ item, onDismiss }: { item: ChatSystemItem; onDismiss: () => void }) {
  return (
    <div
      className={`system${item.tone === "warn" ? " system-warn" : item.tone === "error" ? " system-error" : ""}`}
      role={item.tone === "error" ? "alert" : "status"}
    >
      {item.tone === "info" ? <InfoIcon aria-hidden="true" /> : <AlertIcon aria-hidden="true" />}
      <div>
        {item.title ? <strong>{item.title}.</strong> : null} {item.text}
        {item.links && item.links.length > 0 ? (
          <div className="system-actions">
            {item.links.map((link) => (
              <Link key={link.href} className="btn btn-secondary btn-sm" href={link.href}>
                {link.label}
              </Link>
            ))}
          </div>
        ) : null}
      </div>
      {item.dismissible ? (
        <button type="button" className="icon-btn system-dismiss" onClick={onDismiss} aria-label="Dismiss this message">
          <CloseIcon aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/**
 * The independently scrolling transcript (spec #63, W2.2).
 *
 * Agent replies render through the sanitising markdown pipeline; user Turns and
 * their attachments are paired with the agent's reply; system messages sit
 * inline with no avatar and no Turn number. The list announces new content
 * politely, and only auto-scrolls while the reader is already at the bottom.
 */
export function ChatTranscript({
  items,
  empty,
  onEdit,
  onRegenerate,
  onDismissError,
}: {
  items: ChatItem[];
  empty: boolean;
  onEdit: (turnId: number, input: string) => void;
  onRegenerate: (turnId: number) => void;
  onDismissError: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinnedToBottomRef = useRef(true);
  const lastKey = items.map((item) => (item.kind === "agent" && item.streaming ? `${item.key}:live` : item.key)).join("|");

  useEffect(() => {
    const element = scrollRef.current;
    if (!element || !pinnedToBottomRef.current) return;
    element.scrollTop = element.scrollHeight;
  }, [lastKey, items.length]);

  return (
    <div
      className="transcript"
      ref={scrollRef}
      onScroll={(event) => {
        const element = event.currentTarget;
        pinnedToBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
      }}
      aria-live="polite"
      aria-relevant="additions text"
      aria-label="Conversation transcript"
    >
      <div className="transcript-inner">
        {items.map((item) => {
          if (item.kind === "system") {
            return <SystemMessage key={item.key} item={item} onDismiss={onDismissError} />;
          }
          if (item.kind === "refused" || item.kind === "interrupted") {
            return <FlaggedMessage key={item.key} item={item} />;
          }
          if (item.kind === "user") {
            return <UserMessage key={item.key} item={item} onEdit={onEdit} />;
          }
          return <AgentMessage key={item.key} item={item} onRegenerate={onRegenerate} />;
        })}
        {empty ? (
          <p className="transcript-empty">
            Send the first Turn. The agent is configured by the platform, so your message is a request to the agent —
            not its system prompt.
          </p>
        ) : null}
      </div>
    </div>
  );
}
