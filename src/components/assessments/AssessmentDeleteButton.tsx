"use client";

/**
 * Delete an Assessment from the list or the builder.
 *
 * A plain delete handles an Assessment with no recorded history. When the server
 * reports recorded Attempts or Sessions (409 `ASSESSMENT_HAS_ATTEMPTS`), the UI
 * asks for a second explicit confirmation and retries with `?force=1`, which
 * removes the Assessment's Attempts/Sessions/Event log in one transaction.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { IconActionButton } from "@/components/ui";
import { BinIcon } from "@/components/icons";

interface Props {
  assessmentId: number;
  assessmentName: string;
  /** Where to go after deletion; omitted refreshes the current page. */
  redirectTo?: string;
  className?: string;
}

interface DeleteResponse {
  ok?: boolean;
  code?: string;
  error?: string;
  deletedAttempts?: number;
  deletedSessions?: number;
}

export function AssessmentDeleteButton({
  assessmentId,
  assessmentName,
  redirectTo,
  className,
}: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function remove(force: boolean): Promise<void> {
    try {
      const response = await fetch(
        `/api/admin/assessments/${assessmentId}${force ? "?force=1" : ""}`,
        { method: "DELETE" },
      );
      const data = (await response.json().catch(() => ({}))) as DeleteResponse;
      if (response.status === 409 && data.code === "ASSESSMENT_HAS_ATTEMPTS") {
        const message =
          data.error ??
          "This Assessment has recorded Attempts and Sessions. Deleting it also removes them permanently.";
        if (
          !window.confirm(
            `${message}\n\nPermanently delete "${assessmentName}" AND all its recorded Attempts and Sessions? This cannot be undone.`,
          )
        ) {
          return;
        }
        return remove(true);
      }
      if (!response.ok || !data.ok) {
        window.alert(data.error ?? "Could not delete the Assessment.");
        return;
      }
      if (redirectTo) {
        router.push(redirectTo);
        router.refresh();
      } else {
        router.refresh();
      }
    } catch {
      window.alert("Could not reach the server.");
    }
  }

  function handleClick(): void {
    if (busy) return;
    if (!window.confirm(`Delete Assessment "${assessmentName}"? This cannot be undone.`)) return;
    setBusy(true);
    void remove(false).finally(() => setBusy(false));
  }

  return (
    <IconActionButton
      className={className}
      label={busy ? `Deleting ${assessmentName}…` : `Delete ${assessmentName}`}
      onClick={handleClick}
      disabled={busy}
      icon={<BinIcon aria-hidden="true" />}
    />
  );
}
