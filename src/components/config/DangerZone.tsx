"use client";

/**
 * The Lifecycle body: archive / restore and permanent delete (#138).
 *
 * It renders inside the shared Dialog primitive, opened from the quiet
 * "Archive / delete" trigger in the save bar, so the destructive actions no
 * longer expand in the flow and push the page down. The Lifecycle explanation,
 * the archived-state note and the action errors all stay in the dialog body; the
 * delete confirmation steps are unchanged.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  questionKey: string;
  archived: boolean;
  attempts: number;
  /** Dismisses the dialog; the parent returns focus to its trigger. */
  onClose: () => void;
}

export function DangerZone({ questionKey, archived, attempts, onClose }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setArchived = async (nextArchived: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/questions/${questionKey}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived: nextArchived }),
      });
      const data = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setError(data.error ?? "Could not update the question.");
      } else {
        router.refresh();
      }
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const warning =
      attempts > 0
        ? `Permanently delete this question AND its ${attempts} recorded attempt(s)?\n\nThis cannot be undone. Archive instead if you want to keep the records.`
        : "Permanently delete this question? This cannot be undone.";
    if (!window.confirm(warning)) return;
    if (attempts > 0 && !window.confirm("Last check: delete the question and all recorded attempts?")) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/questions/${questionKey}${attempts > 0 ? "?force=1" : ""}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setError(data.error ?? "Could not delete the question.");
      } else {
        router.push("/admin/assessments");
        router.refresh();
      }
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
        <div className="min-w-0">
          <h2 className="font-serif text-[24px] leading-tight text-ink" id="lifecycle-title">
            Lifecycle
          </h2>
          <p className="mt-1 max-w-[74ch] text-[12px] leading-relaxed text-muted">
            Archiving is reversible and keeps records. Permanent deletion removes the question and any recorded attempts.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="space-y-3 overflow-y-auto px-5 py-4">
        {error ? (
          <div className="note note-danger">
            <span className="note-title">Could not update the question</span>
            {error}
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void setArchived(!archived)}>
            {archived ? "Restore question" : "Archive question"}
          </button>
          <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void remove()}>
            Delete permanently
          </button>
        </div>
        {archived ? <p className="text-[13px] text-pending">This question is archived and cannot be taken.</p> : null}
      </div>
    </>
  );
}
