import type { ReactNode } from "react";

/**
 * A group heading renders only when its group has content beneath it (spec #63).
 * The workbench previously left "Scoring / Rubric / Harness / Validation content"
 * label-plus-rule pairs orphaned under the other tabs.
 */
export function GroupHeading({ show, children }: { show: boolean; children: ReactNode }) {
  if (!show) return null;
  return (
    <div className="group-head">
      <span className="group-label">{children}</span>
      <span className="group-rule" />
    </div>
  );
}
