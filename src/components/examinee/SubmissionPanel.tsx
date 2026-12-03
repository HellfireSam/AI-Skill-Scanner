"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";
import { SectionHeading, Stamp } from "@/components/ui";
import { requestJson, type ClientHttpError } from "@/lib/client-http";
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
}

interface ArtifactView extends SessionArtifactState {
  downloadUrl?: string;
}

/** The upload route returns the Artifact metadata plus a signed download URL. */
type UploadedArtifact = Pick<ArtifactView, "id" | "filename" | "mimeType" | "sizeBytes"> & { downloadUrl: string };

type SaveState = "idle" | "saving" | "saved" | "error";

function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * The Conversation Submission plate: the examinee's declared deliverable.
 *
 * Text and attached files are revised until finish; every revision is recorded
 * as a `submission_updated` Event and the last revision at finish is stored.
 * Attachments are uploaded through the Session Artifact route (validated, scanned
 * and content-addressed server-side) and can be removed or replaced. Finish is
 * blocked with a clear reason until there is text or one file and at least one
 * Turn. A terminal Session renders the same plate read-only as evidence — never
 * a score, weight or band for an unscored Conversation Attempt.
 */
export function SubmissionPanel({ sessionId, status, submission, artifacts, hasTurns, preview = false, onFinished }: Props) {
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
        // The plate still renders the metadata it already has; a missing link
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
      setFinishError(null);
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
                filename: uploaded.filename,
                mimeType: uploaded.mimeType,
                sizeBytes: uploaded.sizeBytes,
                scanStatus: "clean",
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
    [persist, sessionId],
  );

  const removeArtifact = (artifactId: number) => {
    const next = detachSubmissionArtifact(draftRef.current, artifactId);
    setDraft(next);
    setFinishError(null);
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
    setFinishError(null);
    try {
      const latest = draftRef.current;
      const saved = await persist(latest);
      if (!saved) {
        setFinishError("The last Submission revision could not be saved. Fix the error and try again.");
        return;
      }
      const data = await requestJson<{ session: SessionState }>(`/api/sessions/${sessionId}/finish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      onFinished(data.session);
    } catch (error) {
      const failure = error as ClientHttpError;
      setFinishError(failure.code === "SUBMISSION_REQUIRED" ? SUBMISSION_EMPTY_MESSAGE : failure.message);
    } finally {
      setFinishing(false);
    }
  };

  const attached = (active ? draft.artifactIds : (submission?.artifactIds ?? []))
    .map((artifactId) => artifactViews.find((artifact) => artifact.id === artifactId))
    .filter((artifact): artifact is ArtifactView => artifact !== undefined);
  const storedText = active ? draft.text : (submission?.text ?? "");
  const terminalStamp =
    status === "finished"
      ? preview
        ? "Preview · not recorded as an Attempt"
        : "Awaiting assessment"
      : status === "expired"
        ? "Expired"
        : "Abandoned";

  return (
    <section className={`${active ? "plate-focus" : "plate"} mt-4`} aria-label="Submission">
      <div className="plate-head">
        <SectionHeading
          figure="Submission"
          title="Submission"
          subtitle={
            active
              ? "The deliverable that will be assessed. Revisions are recorded; the last revision at finish is stored."
              : "The deliverable stored with this Session's evidence. A Conversation Attempt is unscored in the pilot."
          }
        />
        {!active ? (
          <Stamp tone={status === "finished" ? "pending" : "neutral"}>{terminalStamp}</Stamp>
        ) : (
          <Stamp tone="neutral">{contentPresent ? "Declared answer" : "Not yet declared"}</Stamp>
        )}
      </div>

      <div className="plate-body">
        {active ? (
          <>
            <label className="zone-label" htmlFor="submission-text">
              Submission text
            </label>
            <AutoGrowTextarea
              id="submission-text"
              value={draft.text}
              onValueChange={(text) => {
                setDraft((current) => ({ ...current, text }));
                setFinishError(null);
              }}
              placeholder="Write the final deliverable here. You can attach files below."
              aria-label="Submission text"
              className="input mt-2 min-h-[140px] resize-y text-[13px] leading-relaxed"
            />
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
              <span>
                {draft.text.length.toLocaleString()} chars · revisions are Events
              </span>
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
              <div className="note note-danger mt-2" role="alert">
                <span className="note-title">That revision was not recorded</span>
                <p>{saveError}</p>
              </div>
            ) : null}
            {uploadError ? (
              <div className="note note-danger mt-2" role="alert">
                <span className="note-title">That file was not accepted</span>
                <p>{uploadError}</p>
              </div>
            ) : null}

            <div className="mt-3 border-t border-rule pt-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="zone-label">Attachments</span>
                <div className="flex items-center gap-3">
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
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading.length > 0}
                  >
                    Attach file
                  </button>
                </div>
              </div>
              {uploading.length > 0
                ? uploading.map((name) => (
                    <div key={name} className="mt-2 flex items-center justify-between gap-3 border border-rule px-3 py-2">
                      <span className="min-w-0 truncate font-mono text-[11px] text-muted">{name}</span>
                      <Stamp tone="pending">Uploading</Stamp>
                    </div>
                  ))
                : null}
              {attached.length > 0 ? (
                <ul className="mt-2 divide-y divide-rule border border-rule">
                  {attached.map((artifact) => (
                    <li key={artifact.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span className="min-w-0">
                        <span className="block truncate text-[12.5px] text-ink">{artifact.filename}</span>
                        <span className="font-mono text-[11px] text-faint">
                          {artifact.mimeType} · {sizeLabel(artifact.sizeBytes)} · {artifact.scanStatus}
                        </span>
                      </span>
                      <span className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.06em]">
                        {artifact.downloadUrl ? (
                          <a
                            className="text-measure underline decoration-measure/40 underline-offset-[3px] hover:decoration-measure"
                            href={artifact.downloadUrl}
                          >
                            Open
                          </a>
                        ) : null}
                        <button
                          type="button"
                          className="text-measure underline decoration-measure/40 underline-offset-[3px] hover:decoration-measure"
                          onClick={() => beginReplace(artifact.id)}
                        >
                          Replace
                        </button>
                        <button
                          type="button"
                          className="text-muted underline decoration-rule underline-offset-[3px] hover:text-ink"
                          onClick={() => removeArtifact(artifact.id)}
                        >
                          Remove
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-[12px] text-muted">
                  No files attached. A Submission with text or one file can finish.
                </p>
              )}
            </div>
          </>
        ) : (
          <>
            {submissionHasContent({ text: storedText, artifactIds: [] }) ? (
              <div>
                <span className="zone-label">Submission text</span>
                <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-ink">{storedText}</p>
              </div>
            ) : (
              <p className="text-[12.5px] text-muted">No Submission text was stored for this Session.</p>
            )}
            {attached.length > 0 ? (
              <div className="mt-3 border-t border-rule pt-3">
                <span className="zone-label">Attached files</span>
                <ul className="mt-2 divide-y divide-rule border border-rule">
                  {attached.map((artifact) => (
                    <li key={artifact.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span className="min-w-0">
                        <span className="block truncate text-[12.5px] text-ink">{artifact.filename}</span>
                        <span className="font-mono text-[11px] text-faint">
                          {artifact.mimeType} · {sizeLabel(artifact.sizeBytes)}
                        </span>
                      </span>
                      {artifact.downloadUrl ? (
                        <a
                          className="font-mono text-[11px] uppercase tracking-[0.06em] text-measure underline decoration-measure/40 underline-offset-[3px] hover:decoration-measure"
                          href={artifact.downloadUrl}
                        >
                          Download
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        )}
      </div>

      {active ? (
        <div className="plate-foot">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="max-w-[52ch] text-[11px] leading-relaxed text-faint">{blocker ?? "Ready to finish."}</span>
            <button type="button" className="btn btn-primary" onClick={() => void finish()} disabled={blocker !== null || finishing}>
              {finishing ? "Finishing…" : "Finish & submit"}
            </button>
          </div>
          {finishError ? (
            <div className="note note-danger mt-2" role="alert">
              <span className="note-title">The Session was not finished</span>
              <p>{finishError}</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
