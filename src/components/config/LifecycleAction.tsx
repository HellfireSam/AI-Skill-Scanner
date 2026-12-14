"use client";

/**
 * The page-head Archive / delete trigger (ticket T-20261214-001, variant A).
 *
 * The Configuration plate is retired; the lifecycle action now sits directly below
 * Export / Reports / Open examinee view. The destructive flow itself is unchanged:
 * it opens the shipped Lifecycle dialog, keeps both delete confirmations and
 * returns focus to this trigger on close.
 */

import { useRef, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { DangerZone } from "@/components/config/DangerZone";

export function LifecycleAction({
  questionKey,
  archived,
  attempts,
}: {
  questionKey: string;
  archived: boolean;
  attempts: number;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-quiet text-[13px] text-signal"
        onClick={() => setOpen(true)}
      >
        Archive / delete
      </button>
      {open ? (
        <Dialog labelledBy="lifecycle-title" onClose={close}>
          <DangerZone questionKey={questionKey} archived={archived} attempts={attempts} onClose={close} />
        </Dialog>
      ) : null}
    </>
  );
}
