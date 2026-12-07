"use client";

import { useRef } from "react";
import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";
import { ChevronRightIcon, CloseIcon, FileIcon, PaperclipIcon } from "@/components/icons";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";

export interface PendingTurnInputView {
  id: number;
  filename: string;
  mimeType: string;
}

/**
 * The sticky composer tray (spec #63, W2.2).
 *
 * Enter sends and Shift+Enter adds a line. Files attached for the next Turn and
 * Materials forwarded into it are visible, removable chips inside the composer;
 * they are recorded evidence once the Turn is sent, never before. While a Turn is
 * in flight the composer is disabled with an explicit placeholder rather than a
 * spinner.
 */
export function ChatComposer({
  value,
  onValueChange,
  onSend,
  textareaRef,
  disabled,
  streaming,
  terminal,
  canSend,
  editMode,
  onCancelEdit,
  filesIn,
  imagesIn,
  uploading,
  onAttachFiles,
  pendingInputs,
  onDismissPendingInput,
  forwardedIds,
  materials,
  onToggleForward,
  onStop,
  stopping,
}: {
  value: string;
  onValueChange: (value: string) => void;
  onSend: () => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  disabled: boolean;
  streaming: boolean;
  terminal: boolean;
  canSend: boolean;
  editMode: boolean;
  onCancelEdit: () => void;
  filesIn: boolean;
  imagesIn: boolean;
  uploading: boolean;
  onAttachFiles: (files: File[]) => void;
  pendingInputs: PendingTurnInputView[];
  onDismissPendingInput: (artifactId: number) => void;
  forwardedIds: string[];
  materials: ExamineeMaterialItem[];
  onToggleForward: (materialItemId: string) => void;
  /** Interrupts the running Turn; the control is only shown while streaming. */
  onStop: () => void;
  /** True while the Stop request is in flight. */
  stopping: boolean;
}) {
  const inputFileRef = useRef<HTMLInputElement>(null);

  if (terminal) {
    return (
      <div className="composer-tray">
        <div className="composer composer-closed">
          <span className="small muted">This Session is closed. The transcript and Submission are read-only evidence.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="composer-tray">
      <form
        className="composer"
        data-disabled={disabled ? "true" : "false"}
        onSubmit={(event) => {
          event.preventDefault();
          if (canSend) onSend();
        }}
      >
        {editMode ? (
          <div className="composer-edit">
            <span>
              Editing an earlier Turn. Sending creates a new branch and moves the active path; later Turns stay in the
              evidence.
            </span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onCancelEdit}>
              Cancel edit
            </button>
          </div>
        ) : null}
        <div className="composer-box">
          <AutoGrowTextarea
            ref={textareaRef}
            value={value}
            onValueChange={onValueChange}
            disabled={disabled}
            placeholder={
              streaming
                ? "Keep typing your next Turn — sending pauses until this reply ends…"
                : editMode
                  ? "Revise this Turn and resend…"
                  : filesIn
                    ? "Write your next Turn, or send files on their own…"
                    : "Write your next Turn…"
            }
            aria-label="Your next Turn"
            className="composer-input"
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (canSend) onSend();
              }
            }}
          />
          <div className="composer-tools">
            {filesIn ? (
              <>
                <input
                  ref={inputFileRef}
                  type="file"
                  multiple
                  className="sr-only"
                  accept={
                    imagesIn
                      ? ".pdf,.docx,.xlsx,.csv,.tsv,.txt,.md,.json,.png,.jpg,.jpeg"
                      : ".pdf,.docx,.xlsx,.csv,.tsv,.txt,.md,.json"
                  }
                  aria-label="Attach files to this Turn"
                  onChange={(event) => {
                    onAttachFiles(Array.from(event.target.files ?? []));
                    event.currentTarget.value = "";
                  }}
                />
                <button
                  type="button"
                  className="icon-btn"
                  title="Attach a file"
                  aria-label="Attach a file"
                  disabled={uploading || disabled || streaming}
                  onClick={() => inputFileRef.current?.click()}
                >
                  <PaperclipIcon aria-hidden="true" />
                </button>
              </>
            ) : null}
            <span className="composer-hint">
              {uploading
                ? "Uploading…"
                : streaming
                  ? stopping
                    ? "Stopping the reply…"
                    : "Sending is paused while the agent replies — Stop to interrupt"
                  : "Enter sends · Shift + Enter for a new line"}
            </span>
            <div className="composer-send">
              {streaming ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onStop}
                  disabled={stopping}
                  aria-label="Stop the current Turn"
                  title="Stop the running Turn; it is recorded as interrupted, not counted"
                >
                  {stopping ? "Stopping…" : "Stop"}
                </button>
              ) : null}
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={!canSend}
                title={streaming ? "Sending resumes when this reply ends or is stopped" : undefined}
              >
                {editMode ? "Resend" : "Send"}
                <ChevronRightIcon aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
        {pendingInputs.length > 0 || forwardedIds.length > 0 ? (
          <div className="attached-row composer-attachments">
            {pendingInputs.map((pending) => (
              <span key={`pending-${pending.id}`} className="file-chip">
                <FileIcon aria-hidden="true" />
                <span className="file-chip-name">{pending.filename}</span>
                <button
                  type="button"
                  className="file-chip-remove"
                  aria-label={`Remove ${pending.filename} from this Turn`}
                  onClick={() => onDismissPendingInput(pending.id)}
                >
                  <CloseIcon aria-hidden="true" />
                </button>
              </span>
            ))}
            {forwardedIds.map((materialItemId) => {
              const material = materials.find((candidate) => candidate.id === materialItemId);
              return (
                <span key={`forwarded-${materialItemId}`} className="file-chip file-chip-forwarded">
                  <FileIcon aria-hidden="true" />
                  <span className="file-chip-name">Forwarded · {material?.title ?? materialItemId}</span>
                  <button
                    type="button"
                    className="file-chip-remove"
                    aria-label={`Stop forwarding ${material?.title ?? materialItemId}`}
                    onClick={() => onToggleForward(materialItemId)}
                  >
                    <CloseIcon aria-hidden="true" />
                  </button>
                </span>
              );
            })}
          </div>
        ) : null}
        <div className="composer-footer">
          The Standard harness is fixed for this Question: system prompt, model and limits are set by the platform and
          recorded in this Session&apos;s evidence. Only the active path is assessed.
        </div>
      </form>
    </div>
  );
}
