"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";
import { DownloadIcon, FileIcon, PaperclipIcon } from "@/components/icons";
import { requestJson, type ClientHttpError } from "@/lib/client-http";
import { formatBytes } from "@/lib/format";
import type { SessionArtifactState, SessionState, SessionStatus } from "@/lib/engine/types";
import {
  attachSubmissionArtifact,
  detachSubmissionArtifact,
  finishBlocker,
  replaceSubmissionArtifact,
  submissionDraftFrom,
  submissionDraftsEqual,
  submissionHasContent,
  SUBMISSION_EMPTY_MESSAGE,
  type SubmissionDraftContent,
} from "@/lib/submission-draft";

interface Props {
  sessionId: number;
  status: SessionStatus;
  /** The stored Submission; revisions are recorded server-side as Events. */
  submission: SubmissionDraftContent | null;
  /** Every Artifact stored with the Session, from the Session read model. */
  artifacts: SessionArtifactState[];
  /** The active transcript length drives the "send a Turn first" finish rule. */
  hasTurns: boolean;
  preview?: boolean;
  /** Carries the final Session (Attempt outcome) back to the transcript reducer. */
  onFinished: (session: SessionState) => void;
  /** A failed finish is an inline system message as well as an action error. */
  onFinishError?: (message: string | null) => void;
}

/** A Session Artifact plus the signed URL the listing/upload response mints. */
type ArtifactView = SessionArtifactState;

/** The upload route returns the Artifact metadata plus a signed download URL. */
type UploadedArtifact = Pick<ArtifactView, "id" | "filename" | "mimeType" | "sizeBytes"> & { downloadUrl: string };

type SaveState = "idle" | "saving" | "saved" | "error";

/** One mapping from Submission state to the rail's word + marker, used nowhere else. */
function submissionStateView(args: {
  active: boolean;
  contentPresent: boolean;
  status: SessionStatus;
  preview: boolean;
}): { label: string; className: string } {
  if (args.active) {
    return args.contentPresent
      ? { label: "Declared", className: "text-[13px] text-muted" }
      : { label: "Not declared", className: "status status-pending" };
  }
  if (args.status === "finished") {
    return { label: args.preview ? "Preview — not an Attempt" : "Submitted", className: "status status-ready" };
  }
  if (args.status === "expired") return { label: "Expired", className: "status status-pending" };
  if (args.status === "abandoned") return { label: "Abandoned", className: "status status-idle" };
  return { label: "Closed", className: "status status-idle" };
}

/**
 * The Conversation Submission, in the case-file rail (spec #63, W2.2).
 *
 * Text and attached files are revised until finish; every revision is recorded
 * as a `submission_updated` Event and the last revision at finish is stored.
 * Attachments are uploaded through the Session Artifact route (validated, scanned
 * and content-addressed server-side) and can be removed or replaced. Finish is
 * blocked with a clear reason until there is text or one file and at least one
 * Turn. A terminal Session renders the same card read-only as evidence — never a
 * score, weight or band for an unscored Conversation Attempt.
 */
export function SubmissionPanel({
  sessionId,
  status,
  submission,
  artifacts,
  hasTurns,
  preview = false,
  onFinished,
  onFinishError,
}: Props) {
  const active = status === "active";
  const [draft, setDraft] = useState<SubmissionDraftContent>(() => submissionDraftFrom(submission));
  const [artifactViews, setArtifactViews] = useState<ArtifactView[]>(() =>
    artifacts.map((artifact) => ({ ...artifact })),
  );
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<string[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<number | null>(null);
  const savedRef = useRef<SubmissionDraftContent>(submissionDraftFrom(submission));
  const saveChainRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const reportFinishError = useCallback(
    (message: string | null): void => {
      setFinishError(message);
      onFinishError?.(message);
    },
    [onFinishError],
  );

  // Signed download links are minted by the Artifact listing, never stored in a row.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await requestJson<{ artifacts: ArtifactView[] }>(`/api/sessions/${sessionId}/artifacts`, {
          headers: { accept: "application/json" },
        });
        if (cancelled) return;
        setArtifactViews(data.artifacts);
      } catch {
        // The card still renders the metadata it already has; a missing link
        // only disables the download affordance.
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const persist = useCallback(
    (next: SubmissionDraftContent): Promise<boolean> => {
      saveChainRef.current = saveChainRef.current.then(async () => {
        if (submissionDraftsEqual(next, savedRef.current)) return true;
        setSaveState("saving");
        setSaveError(null);
        try {
          await requestJson<{ session: SessionState }>(`/api/sessions/${sessionId}/submission`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: next.text, artifactIds: next.artifactIds }),
          });
          savedRef.current = next;
          setSaveState("saved");
          return true;
        } catch (error) {
          const failure = error as ClientHttpError;
          setSaveState("error");
          setSaveError(failure.message);
          return false;
        }
      });
      return saveChainRef.current;
    },
    [sessionId],
  );

  // Autosave a text revision shortly after typing stops. Attach/remove/replace
  // saves immediately; this effect skips a draft that is already stored.
  useEffect(() => {
    if (!active) return;
    if (submissionDraftsEqual(draft, savedRef.current)) return;
    const timer = setTimeout(() => {
      void persist(draft);
    }, 800);
    return () => clearTimeout(timer);
  }, [active, draft, persist]);

  const uploadFiles = useCallback(
    async (files: File[], replaceArtifactId: number | null) => {
      if (files.length === 0) return;
      setUploading(files.map((file) => file.name));
      setUploadError(null);
      reportFinishError(null);
      const uploadedIds: number[] = [];
      for (const file of files) {
        const form = new FormData();
        form.append("file", file);
        try {
          const data = await requestJson<{ artifacts: UploadedArtifact[] }>(`/api/sessions/${sessionId}/artifacts`, {
            method: "POST",
            body: form,
          });
          const uploaded = data.artifacts[0];
          if (!uploaded) throw new Error("The upload returned no Artifact.");
          setArtifactViews((current) => {
            const without = current.filter((artifact) => artifact.id !== uploaded.id);
            return [
              ...without,
              {
                id: uploaded.id,
                kind: "submission",
                turnId: null,
                filename: uploaded.filename,
                mimeType: uploaded.mimeType,
                sizeBytes: uploaded.sizeBytes,
                scanStatus: "clean",
                extractedCharacterCount: null,
                createdAt: new Date().toISOString(),
                downloadUrl: uploaded.downloadUrl,
              },
            ];
          });
          uploadedIds.push(uploaded.id);
        } catch (error) {
          setUploadError((error as Error).message);
        }
      }
      setUploading([]);
      if (uploadedIds.length === 0) return;
      // Read the live draft: text typed while a slow upload was in flight must
      // reach the saved revision rather than being replaced by a pre-upload copy.
      let nextDraft = draftRef.current;
      let replacement = replaceArtifactId;
      for (const uploadedId of uploadedIds) {
        nextDraft =
          replacement === null
            ? attachSubmissionArtifact(nextDraft, uploadedId)
            : replaceSubmissionArtifact(nextDraft, replacement, uploadedId);
        replacement = null;
      }
      setDraft(nextDraft);
      void persist(nextDraft);
    },
    [persist, reportFinishError, sessionId],
  );

  const removeArtifact = (artifactId: number) => {
    const next = detachSubmissionArtifact(draftRef.current, artifactId);
    setDraft(next);
    reportFinishError(null);
    void persist(next);
  };

  const beginReplace = (artifactId: number) => {
    replaceTargetRef.current = artifactId;
    replaceInputRef.current?.click();
  };

  const blocker = active ? finishBlocker(draft, hasTurns) : null;
  const contentPresent = submissionHasContent(draft);

  const finish = async () => {
    if (!active || finishing || blocker !== null) return;
    setFinishing(true);
    reportFinishError(null);
    try {
      const latest = draftRef.current;
      const saved = await persist(latest);
      if (!saved) {
        reportFinishError("The last Submission revision could not be saved. Fix the error and try again.");
        return;
      }
      const data = await requestJson<{ session: SessionState }>(`/api/sessions/${sessionId}/finish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      onFinished(data.session);
    } catch (error) {
      const failure = error as ClientHttpError;
      reportFinishError(failure.code === "SUBMISSION_REQUIRED" ? SUBMISSION_EMPTY_MESSAGE : failure.message);
    } finally {
      setFinishing(false);
    }
  };

  const attached = (active ? draft.artifactIds : (submission?.artifactIds ?? []))
    .map((artifactId) => artifactViews.find((artifact) => artifact.id === artifactId))
    .filter((artifact): artifact is ArtifactView => artifact !== undefined);
  const storedText = active ? draft.text : (submission?.text ?? "");
  const stateView = submissionStateView({ active, contentPresent, status, preview });

  return (
    <section className="submission" aria-label="Submission">
      <div className="submission-head">
        <h2>Final submission</h2>
        <span className={stateView.className}>{stateView.label}</span>
      </div>
      <p className="lede">
        {active
          ? "The deliverable that will be assessed. Revisions are recorded; the last revision at finish is stored."
          : "The deliverable stored with this Session's evidence."}
      </p>

      {active ? (
        <>
          <AutoGrowTextarea
            id="submission-text"
            value={draft.text}
            onValueChange={(text) => {
              setDraft((current) => ({ ...current, text }));
              reportFinishError(null);
            }}
            placeholder="Write the final deliverable here. You can attach files below."
            aria-label="Submission text"
            className="textarea submission-textarea"
          />
          <div className="submission-meta">
            <span>{draft.text.length.toLocaleString()} chars</span>
            <span aria-live="polite">
              {saveState === "saving"
                ? "Saving revision…"
                : saveState === "saved"
                  ? "Revision saved"
                  : saveState === "error"
                    ? "Revision not saved"
                    : "No changes yet"}
            </span>
          </div>
          {saveError ? (
            <div className="note note-danger" role="alert">
              <span className="note-title">That revision was not recorded</span>
              <p>{saveError}</p>
            </div>
          ) : null}
          {uploadError ? (
            <div className="note note-danger" role="alert">
              <span className="note-title">That file was not accepted</span>
              <p>{uploadError}</p>
            </div>
          ) : null}

          <div className="submission-files">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="sr-only"
              aria-label="Attach files to the Submission"
              onChange={(event) => {
                void uploadFiles(Array.from(event.target.files ?? []), null);
                event.currentTarget.value = "";
              }}
            />
            <input
              ref={replaceInputRef}
              type="file"
              className="sr-only"
              aria-label="Replace the attached file"
              onChange={(event) => {
                void uploadFiles(Array.from(event.target.files ?? []), replaceTargetRef.current);
                event.currentTarget.value = "";
                replaceTargetRef.current = null;
              }}
            />
            {uploading.map((name) => (
              <div key={name} className="submission-uploading">
                <FileIcon aria-hidden="true" />
                <span className="submission-uploading-name">{name}</span>
                <span className="status status-pending">Uploading</span>
              </div>
            ))}
            {attached.map((artifact) => (
              <div key={artifact.id} className="submission-file">
                <FileIcon aria-hidden="true" />
                <div className="submission-file-body">
                  <span className="submission-file-name">{artifact.filename}</span>
                  <span className="faint">
                    {artifact.mimeType} · {formatBytes(artifact.sizeBytes)}
                  </span>
                </div>
                <div className="submission-file-actions">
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
                  <button type="button" className="rail-action" onClick={() => beginReplace(artifact.id)}>
                    Replace
                  </button>
                  <button type="button" className="rail-action" onClick={() => removeArtifact(artifact.id)}>
                    Remove
                  </button>
                </div>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-secondary btn-sm submission-attach"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading.length > 0}
            >
              <PaperclipIcon aria-hidden="true" />
              Attach file
            </button>
          </div>

          {finishError ? (
            <div className="note note-danger" role="alert">
              <span className="note-title">The Session was not finished</span>
              <p>{finishError}</p>
            </div>
          ) : null}

          <div className="submission-actions">
            <span className="submission-blocker">{blocker ?? "Ready to finish."}</span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void finish()}
              disabled={blocker !== null || finishing}
            >
              {finishing ? "Finishing…" : "Finish & submit"}
            </button>
          </div>
        </>
      ) : (
        <>
          {storedText.length > 0 ? (
            <p className="submission-stored whitespace-pre-wrap">{storedText}</p>
          ) : (
            <p className="micro muted">No Submission text was stored for this Session.</p>
          )}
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
        </>
      )}
    </section>
  );
}
