"use client";

import { useCallback, useId, useMemo, useRef, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { FileIcon } from "@/components/icons";
import type { ClientHttpError } from "@/lib/client-http";
import { composeConversationSubmission, type ComposableTurn } from "@/lib/engine/submission";
import type { SessionArtifactState, SessionState } from "@/lib/engine/types";
import { formatBytes } from "@/lib/format";
import { finishBlocker } from "@/lib/submission-draft";

interface Props {
  /** The Active Path, root to leaf, from the Session read model. */
  activePath: ComposableTurn[];
  /** Every Artifact stored with the Session, from the Session read model. */
  artifacts: SessionArtifactState[];
  /** Finishes the Session through the Session runner's HTTP seam. */
  onFinish: () => Promise<SessionState>;
  /** Carries the finished Session back to the runner, which applies the delivery's finish routing. */
  onFinished: (session: SessionState) => void;
  /** A failed finish is an inline system message as well as a dialog error. */
  onFinishError?: (message: string | null) => void;
  /**
   * Inside an Assessment Attempt the journey's own confirmation is the single
   * submit window (Continue working / Submit assessment), so the
   * "Submit conversation" action finishes the Session directly instead of
   * opening the standalone review dialog first. Preview and direct Sessions
   * keep that review dialog.
   */
  skipConfirmation?: boolean;
}

/**
 * The Conversation's top-bar **Submit conversation** action (#177).
 *
 * The action sits beside Session details and Exit and opens the unchanged shared
 * Dialog: a read-only excerpt of the final Agent reply, the generated files that
 * will be attached, and the statement that the last reply and every Active-Path
 * Turn will be assessed and the conversation becomes read-only. It stays
 * unavailable until a Turn exists, with the reason stated to assistive technology
 * and on hover. Confirming finishes through the same route the rest of the product
 * uses; the runner then applies the delivery's finish routing (an employee
 * Session returns home or hands off with no per-Question result, and an admin
 * Preview Run opens its Session report), so there is no intermediate submitted
 * screen.
 *
 * The preview shown in the dialog is built with the one shared composition the
 * engine uses at finish, so the examinee confirms exactly what will be stored.
 */
export function SubmitConversationCard({
  activePath,
  artifacts,
  onFinish,
  onFinished,
  onFinishError,
  skipConfirmation = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const reasonId = useId();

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
      const session = await onFinish();
      setOpen(false);
      onFinished(session);
    } catch (error) {
      const failure = error as ClientHttpError;
      reportFinishError(failure.message);
    } finally {
      setFinishing(false);
    }
  };

  return (
    <>
      {/* Until a Turn exists the action is unavailable, and the reason is stated
          visibly beside it (not only on hover) so the fresh Session is never left
          with an inert primary button and no explanation (#177). */}
      {blocker !== null ? (
        <span id={reasonId} className="session-submit-reason">
          {blocker}
        </span>
      ) : null}
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-primary"
        onClick={() => {
          if (skipConfirmation) {
            void submit();
          } else {
            begin();
          }
        }}
        disabled={blocker !== null || (skipConfirmation && finishing)}
        aria-haspopup={skipConfirmation ? undefined : "dialog"}
        aria-describedby={blocker !== null ? reasonId : undefined}
      >
        {skipConfirmation && finishing ? "Submitting…" : "Submit conversation"}
      </button>

      {!skipConfirmation && open ? (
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
    </>
  );
}
