"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  questionKey: string;
  archived: boolean;
  attempts: number;
}

export function DangerZone({ questionKey, archived, attempts }: Props) {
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
    if (!window.confirm("Delete this question permanently? This cannot be undone.")) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/questions/${questionKey}`, { method: "DELETE" });
      const data = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setError(data.error ?? "Could not delete the question.");
      } else {
        router.push("/admin/questions");
        router.refresh();
      }
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card-pad">
      <h2 className="section-title">Lifecycle</h2>
      <p className="section-sub">
        {attempts > 0
          ? `This question has ${attempts} recorded attempt${attempts === 1 ? "" : "s"}, so it can be archived but not deleted.`
          : "No attempts recorded for this question, so it can be deleted."}
      </p>
      {error ? (
        <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-100/50 p-3 text-[11.5px] text-ink-800">
          {error}
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void setArchived(!archived)}>
          {archived ? "Restore question" : "Archive question"}
        </button>
        <button type="button" className="btn-danger" disabled={busy || attempts > 0} onClick={() => void remove()}>
          Delete question
        </button>
      </div>
      {archived ? (
        <p className="mt-2 text-[11px] text-amber-500">This question is archived and cannot be taken.</p>
      ) : null}
    </div>
  );
}
