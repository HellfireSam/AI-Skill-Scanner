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
    <section className="panel scroll-mt-20" id="history">
      <div className="plate-head">
        <div>
          <h2 className="section-title">Configuration history</h2>
          <p className="section-sub">Immutable versions with the actor who saved them. Rollback creates a new version.</p>
        </div>
        <Stamp tone="neutral">{versions.length}</Stamp>
      </div>
      {versions.length === 0 ? (
        <div className="empty">
          <div className="empty-title">No configuration versions</div>
          <div className="empty-body">Saving an instrument change appends the first version.</div>
        </div>
      ) : (
        <div className="divide-y divide-rule">
          {versions.map((version) => (
            <div key={version.version} className="flex items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[12px] text-ink">v{version.version}</span>
                  {version.current ? <Stamp tone="ready">current</Stamp> : null}
                </div>
                <div className="mt-1 text-[11.5px] leading-snug text-muted">
                  {version.actorName} · {new Date(version.createdAt).toLocaleString()}
                </div>
                <div className="mt-0.5 font-mono text-[10.5px] text-faint">{version.modelId}</div>
              </div>
              {version.current ? (
                <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-faint">in use</span>
              ) : (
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
        <div className="note note-danger mx-4 mb-4">
          <span className="note-title">Rollback failed</span>
          {error}
        </div>
      ) : null}
    </section>
  );
}
