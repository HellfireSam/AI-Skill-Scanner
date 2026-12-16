"use client";

import { AttemptShellBar } from "@/components/assessment-attempt/AttemptShellBar";
import { AttemptQuestionHandoff } from "@/components/assessment-attempt/AttemptHandoff";
import type { AttemptRunnerContext } from "@/components/assessment-attempt/attempt-context";
import type { ContextBanner } from "./types";

/**
 * The take surface's shared chrome (#353): the Attempt band, the context facts
 * line and the finished-Question handoff overlay, rendered the same way above
 * and over both the Conversation and single-turn workspaces.
 */

/** The Attempt band under the session header; null outside Attempt mode. */
export function SessionAttemptBand({
  attempt,
  onNavigate,
  nextEnabled = true,
}: {
  attempt: AttemptRunnerContext | null;
  /** The quiz arrows save the current answer and then move; absent on plates. */
  onNavigate?: (href: string) => void;
  /** False while the current Question still needs an answer before moving on. */
  nextEnabled?: boolean;
}) {
  return attempt === null ? null : (
    <AttemptShellBar context={attempt} onNavigate={onNavigate} nextEnabled={nextEnabled} />
  );
}

/** The context facts line above the workspace; null when the mount carries none. */
export function SessionContextFacts({ banner }: { banner: ContextBanner | null }) {
  if (banner === null) return null;
  return (
    <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-hairline bg-band px-4 py-2 text-[12px] text-muted">
      <span className="micro faint">{banner.label}</span>
      {banner.parts.map((part, index) => (
        <span key={`${index}-${part}`}>{part}</span>
      ))}
    </div>
  );
}

/** The finished-Question handoff overlay; rendered only while the Attempt handoff is open. */
export function SessionAttemptHandoff({
  attempt,
  open,
  onStay,
}: {
  attempt: AttemptRunnerContext | null;
  open: boolean;
  onStay: () => void;
}) {
  if (attempt === null || !open) return null;
  return <AttemptQuestionHandoff attempt={attempt} onStay={onStay} />;
}
