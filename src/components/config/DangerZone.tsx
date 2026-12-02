"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SectionHeading } from "@/components/ui";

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
    <section className="plate scroll-mt-20" id="lifecycle">
      <div className="plate-head">
        <SectionHeading
          title="Lifecycle"
          subtitle="Archiving is reversible and keeps records. Permanent deletion removes the question and any recorded attempts."
        />
      </div>
      <div className="plate-body">
        {error ? (
          <div className="note note-danger mb-3">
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
        {archived ? <p className="mt-3 font-mono text-[11px] uppercase tracking-[0.07em] text-pending">This question is archived and cannot be taken.</p> : null}
      </div>
    </section>
  );
}
