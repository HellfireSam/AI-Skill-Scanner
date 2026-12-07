"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { DownloadIcon, FileIcon } from "@/components/icons";
import { requestJson, type ClientHttpError } from "@/lib/client-http";
import { composeConversationSubmission } from "@/lib/engine/submission";
import type { SessionArtifactState, SessionState, SessionStatus } from "@/lib/engine/types";
import { formatBytes } from "@/lib/format";
import { finishBlocker, SUBMISSION_TURNS_MESSAGE } from "@/lib/submission-draft";
import { SESSION_STATUS_COPY, statusMarkerClass } from "@/lib/vocabulary";

interface ActivePathTurn {
  id: number;
  agentOutput: string | null;
}

interface Props {
  sessionId: number;
  status: SessionStatus;
  /** The Submission composed at finish; null while the Session is active. */
  submission: { text: string; artifactIds: number[] } | null;
  /** The Active Path, root to leaf, from the Session read model. */
  activePath: ActivePathTurn[];
  /** Every Artifact stored with the Session, from the Session read model. */
  artifacts: SessionArtifactState[];
  preview?: boolean;
  /** Carries the final Session (Attempt outcome) back to the transcript reducer. */
  onFinished: (session: SessionState) => void;
  /** A failed finish is an inline system message as well as a dialog error. */
  onFinishError?: (message: string | null) => void;
}

/** The rail's word + marker for a submitted (or abandoned) Conversation. */
function submittedStateView(args: { status: SessionStatus; preview: boolean }): {
  label: string;
  className: string;
} {
  if (args.preview && args.status === "finished") {
    return { label: "Preview — not an Attempt", className: statusMarkerClass("pending") };
  }
  const terminal = SESSION_STATUS_COPY[args.status] ?? SESSION_STATUS_COPY.abandoned;
  return { label: terminal.label, className: statusMarkerClass(terminal.tone) };
}

/**
 * The Conversation confirm-and-submit card in the case-file rail (#143).
 *
 * The examinee declares no Submission. While the Session is active the card is a
 * heading, one line of explanation and the **Submit for evaluation** action,
 * which opens the shared Dialog: a read-only excerpt of the final Agent reply,
 * the generated files that will be attached, and the statement that the last
 * reply and every Active-Path Turn will be assessed and the conversation becomes
 * read-only. Cancelling returns focus to the trigger; confirming finishes through
 * the same route the rest of the product uses.
 *
 * The preview shown in the dialog is built with the one shared composition the
 * engine uses at finish, so the examinee confirms exactly what will be stored.
 * A terminal Session renders the read-only record instead of the action.
 */
export function SubmitConversationCard({
  sessionId,
  status,
  submission,
  activePath,
  artifacts,
  preview = false,
  onFinished,
  onFinishError,
}: Props) {
  const active = status === "active";
  const [open, setOpen] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const blocker = finishBlocker(activePath.length > 0);
  // The dialog and the finish path call the same composition (#143).
  const composed = useMemo(
    () =>
      composeConversationSubmission({
        activePath,
        artifacts,
        updatedAt: new Date().toISOString(),
      }),
    [activePath, artifacts],
  );
  const generatedFiles = useMemo(() => {
    const ids = new Set(composed?.artifactIds ?? []);
    return artifacts.filter((artifact) => ids.has(artifact.id));
  }, [artifacts, composed]);

  const reportFinishError = useCallback(
    (message: string | null): void => {
      setFinishError(message);
      onFinishError?.(message);
    },
    [onFinishError],
  );

  /** Cancel closes the dialog and returns focus to the action that opened it. */
  const cancel = useCallback((): void => {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  const begin = (): void => {
    reportFinishError(null);
    setOpen(true);
  };

  const submit = async (): Promise<void> => {
    if (finishing || blocker !== null) return;
    setFinishing(true);
    reportFinishError(null);
    try {
      const data = await requestJson<{ session: SessionState }>(`/api/sessions/${sessionId}/finish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      setOpen(false);
      onFinished(data.session);
    } catch (error) {
      const failure = error as ClientHttpError;
      reportFinishError(failure.message);
    } finally {
      setFinishing(false);
    }
  };

  if (!active) {
    const stateView = submittedStateView({ status, preview });
    const finalReply = submission?.text ?? "";
    const attachmentIds = submission?.artifactIds ?? [];
    const attached = attachmentIds
      .map((artifactId) => artifacts.find((artifact) => artifact.id === artifactId))
      .filter((artifact): artifact is SessionArtifactState => artifact !== undefined);
    return (
      <section className="submission" aria-label="Conversation submitted">
        <div className="submission-head">
          <h2>Conversation submitted</h2>
          <span className={stateView.className}>{stateView.label}</span>
        </div>
        <p className="lede">
          {status === "abandoned"
            ? "This Session was abandoned without a Turn, so no conversation was submitted."
            : "This conversation is read-only. The final reply and the Active-Path Turns are its record."}
        </p>
        {finalReply.length > 0 ? (
          <p className="submission-stored whitespace-pre-wrap">{finalReply}</p>
        ) : null}
        {attached.length > 0 ? (
          <div className="submission-files">
            {attached.map((artifact) => (
              <div key={artifact.id} className="submission-file">
                <FileIcon aria-hidden="true" />
                <div className="submission-file-body">
                  <span className="submission-file-name">{artifact.filename}</span>
                  <span className="faint">
                    {artifact.mimeType} · {formatBytes(artifact.sizeBytes)}
                  </span>
                </div>
                {artifact.downloadUrl ? (
                  <a
                    className="icon-btn"
                    href={artifact.downloadUrl}
                    aria-label={`Download ${artifact.filename}`}
                    title="Download"
                  >
                    <DownloadIcon aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </section>
    );
  }

  return (
    <section className="submission" aria-label="Submit conversation">
      <div className="submission-head">
        <h2>Submit conversation</h2>
      </div>
      <p className="lede">Prompt the agent until the reply is what you wanted, then submit the conversation.</p>
      {blocker !== null ? <p className="submission-blocker">{SUBMISSION_TURNS_MESSAGE}</p> : null}
      {open ? null : (
        <div className="submission-actions">
          <button
            ref={triggerRef}
            type="button"
            className="btn btn-primary btn-sm"
            onClick={begin}
            disabled={blocker !== null}
            aria-haspopup="dialog"
          >
            Submit for evaluation
          </button>
        </div>
      )}

      {open ? (
        <Dialog labelledBy="submit-conversation-title" onClose={cancel}>
          <div className="border-b border-rule px-6 py-4">
            <h2 id="submit-conversation-title" className="font-serif text-[24px] leading-tight text-ink">
              Submit conversation
            </h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">This is what will be assessed.</p>
          </div>

          <div className="overflow-y-auto px-6 py-5">
            <h3 className="text-[13px] font-bold text-ink">Final reply</h3>
            <p className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap border-t border-rule pt-2 text-[13px] leading-relaxed text-ink">
              {composed && composed.text.trim().length > 0 ? composed.text : "No reply was recorded."}
            </p>

            <h3 className="mt-5 text-[13px] font-bold text-ink">Generated files</h3>
            {generatedFiles.length === 0 ? (
              <p className="mt-2 border-t border-rule pt-2 text-[12.5px] leading-relaxed text-muted">
                No files were generated on the active path. The reply text alone will be assessed.
              </p>
            ) : (
              <div className="submission-files mt-0 border-t-0 pt-0">
                {generatedFiles.map((artifact) => (
                  <div key={artifact.id} className="submission-file">
                    <FileIcon aria-hidden="true" />
                    <div className="submission-file-body">
                      <span className="submission-file-name">{artifact.filename}</span>
                      <span className="faint">
                        {artifact.mimeType} · {formatBytes(artifact.sizeBytes)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <p className="mt-5 border-t border-rule pt-3 text-[12.5px] leading-relaxed text-muted">
              The last reply and every Turn on the active path will be assessed. The conversation becomes
              read-only after you submit.
            </p>
            {finishError ? (
              <div className="note note-danger mt-3" role="alert">
                <span className="note-title">The Session was not finished</span>
                <p>{finishError}</p>
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-rule px-6 py-4">
            <button type="button" className="btn btn-secondary btn-sm" onClick={cancel}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void submit()}
              disabled={finishing || blocker !== null}
            >
              {finishing ? "Submitting…" : "Submit for evaluation"}
            </button>
          </div>
        </Dialog>
      ) : null}
    </section>
  );
}
