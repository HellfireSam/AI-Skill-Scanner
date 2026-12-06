"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ConfigurationVersionSummary } from "@/lib/configuration-service";
import { Stamp } from "@/components/ui";

/**
 * Immutable configuration history with rollback (ADR-0026).
 *
 * Rollback appends a new version from the selected snapshot and drops Ready, so
 * the list shows every version's actor and model and marks the current one.
 */
export function ConfigurationHistory({
  questionKey,
  versions,
}: {
  questionKey: string;
  versions: ConfigurationVersionSummary[];
}) {
  const router = useRouter();
  const [busyVersion, setBusyVersion] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rollback = async (version: number) => {
    if (!window.confirm(`Roll back to configuration version ${version}? This creates a new version and requires revalidation.`)) {
      return;
    }
    setBusyVersion(version);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/questions/${encodeURIComponent(questionKey)}/configuration/rollback`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ version }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setError(data.error ?? "Rollback failed.");
        return;
      }
      router.refresh();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusyVersion(null);
    }
  };

  return (
    <section id="history" aria-labelledby="history-title">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 id="history-title" className="text-[14px] font-bold text-ink">
          History
        </h3>
        <span className="text-[13px] text-muted">
          {versions.length} version{versions.length === 1 ? "" : "s"}
        </span>
      </div>
      <p className="mt-1 text-[13px] leading-relaxed text-muted">
        Immutable versions with the actor who saved them. Rollback appends a new version and requires revalidation.
      </p>
      {versions.length === 0 ? (
        <div className="empty">
          <div className="empty-title">No configuration versions</div>
          <div className="empty-body">Saving an instrument change appends the first version.</div>
        </div>
      ) : (
        <div className="divide-y divide-rule">
          {versions.map((version) => (
            <div key={version.version} className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] text-ink">v{version.version}</span>
                  {version.current ? <span className="status status-ready">In use</span> : null}
                </div>
                <div className="mt-1 text-[11.5px] leading-snug text-muted">
                  {version.actorName} · {new Date(version.createdAt).toLocaleString()}
                </div>
                <div className="mt-0.5 text-[13px] text-faint">{version.modelId}</div>
              </div>
              {version.current ? null : (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busyVersion !== null}
                  onClick={() => void rollback(version.version)}
                >
                  {busyVersion === version.version ? "Rolling back…" : "Roll back"}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {error ? (
        <div className="note note-danger mt-3">
          <span className="note-title">Rollback failed</span>
          {error}
        </div>
      ) : null}
    </section>
  );
}
