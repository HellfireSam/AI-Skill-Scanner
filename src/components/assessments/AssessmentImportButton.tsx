"use client";

/**
 * Import config on the Assessments list (#427): reads a `pfe-assessment-config/1`
 * file, posts it to the admin import route, and opens the newly created draft
 * Assessment's builder on Details. A refused import stays on the list and shows
 * the server's readable reason inline.
 */

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ASSESSMENT_CONFIG_FILE_MAX_BYTES } from "@/lib/assessment-config-file";

export function AssessmentImportButton() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function importFile(file: File): Promise<void> {
    setError(null);
    if (file.size > ASSESSMENT_CONFIG_FILE_MAX_BYTES) {
      setError(
        `This file is larger than the ${ASSESSMENT_CONFIG_FILE_MAX_BYTES / (1024 * 1024)} MB assessment configuration-file limit.`,
      );
      return;
    }
    setImporting(true);
    try {
      let text: string;
      try {
        text = await file.text();
      } catch {
        setError("The configuration file could not be read.");
        return;
      }
      const response = await fetch("/api/admin/assessments/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, byteLength: file.size }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        assessmentId?: number;
        error?: string;
      };
      if (!response.ok || !data.ok || typeof data.assessmentId !== "number") {
        setError(data.error ?? "The Assessment configuration could not be imported.");
        return;
      }
      router.push(`/admin/assessments/${data.assessmentId}?section=details`);
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <button
        type="button"
        className="btn btn-secondary"
        disabled={importing}
        onClick={() => inputRef.current?.click()}
      >
        {importing ? "Importing…" : "Import config"}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        className="sr-only"
        aria-label="Configuration file to import"
        disabled={importing}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void importFile(file);
        }}
      />
      {error === null ? null : (
        <p role="alert" className="note note-danger micro max-w-[320px]">
          {error}
        </p>
      )}
    </div>
  );
}
