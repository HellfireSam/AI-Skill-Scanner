"use client";

import { useEffect, useRef } from "react";
import { ChevronDownIcon, DownloadIcon, FileIcon } from "@/components/icons";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import { formatBytes } from "@/lib/format";

/**
 * The case-file rail (spec #63, W2.2, Variant A).
 *
 * The Question brief, its Materials and the Conversation's submit/record card
 * stay available beside the chat on desktop and become a full-screen sheet on
 * narrow screens. Forwarding a file Material into a Turn is the only action here
 * besides reading and downloading; the Submit conversation card is rendered by
 * the parent (#143).
 */
export function ChatRail({
  statement,
  desiredAnswer,
  materials,
  forwardable,
  forwardedIds,
  onToggleForward,
  submission,
  open = false,
  onClose,
}: {
  statement: string;
  desiredAnswer: string;
  materials: ExamineeMaterialItem[];
  forwardable: boolean;
  forwardedIds: string[];
  onToggleForward: (materialItemId: string) => void;
  submission: React.ReactNode;
  /** Narrow screens: the rail is a full-screen sheet opened from the Brief control. */
  open?: boolean;
  onClose?: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  const paragraphs = statement
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);

  return (
    <aside
      id="case-file-rail"
      className={open ? "rail rail-open" : "rail"}
      aria-label={open ? "Question brief, Materials and conversation" : "Case file"}
      {...(open ? { role: "dialog", "aria-modal": true } : {})}
    >
      {onClose ? (
        <button ref={closeRef} type="button" className="btn btn-secondary btn-sm rail-close" onClick={onClose}>
          Close brief
        </button>
      ) : null}
      <section className="rail-section">
        <h2>Question brief</h2>
        {paragraphs.map((paragraph, index) => (
          <p key={`paragraph-${index}`}>{paragraph}</p>
        ))}
        {desiredAnswer ? (
          <details className="rail-disclosure">
            <summary className="disclosure">
              Desired answer — worked example
              <ChevronDownIcon aria-hidden="true" />
            </summary>
            <div className="disclosure-body whitespace-pre-wrap">{desiredAnswer}</div>
          </details>
        ) : null}
      </section>

      <section className="rail-section">
        <h2>Materials</h2>
        {materials.length === 0 ? (
          <p className="micro muted">No Materials are disclosed to the agent for this Question.</p>
        ) : (
          <div className="materials">
            {materials.map((material) =>
              material.kind === "text" ? (
                material.title === "Materials" ? (
                  // The single fallback material the developer notes provide has no
                  // own name: show its text under the section instead of a second
                  // "Materials" disclosure.
                  <p key={material.id} className="rail-material-text whitespace-pre-wrap">
                    {material.text}
                  </p>
                ) : (
                  <details key={material.id} className="rail-material">
                    <summary className="disclosure">
                      {material.title}
                      <ChevronDownIcon aria-hidden="true" />
                    </summary>
                    <div className="disclosure-body whitespace-pre-wrap">{material.text}</div>
                  </details>
                )
              ) : (
                <div key={material.id} className="material-item">
                  {material.previewUrl && (material.mimeType ?? "").startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL
                    <img src={material.previewUrl} alt={material.filename ?? material.title} className="material-thumb" />
                  ) : (
                    <FileIcon aria-hidden="true" />
                  )}
                  <div className="material-body">
                    <div className="title">{material.title}</div>
                    <div className="meta">
                      {[material.filename, material.sizeBytes !== undefined ? formatBytes(material.sizeBytes) : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                    {forwardable && material.downloadUrl ? (
                      <button
                        type="button"
                        className="rail-action"
                        aria-pressed={forwardedIds.includes(material.id)}
                        onClick={() => onToggleForward(material.id)}
                      >
                        {forwardedIds.includes(material.id) ? "Forwarded to agent" : "Forward into a Turn"}
                      </button>
                    ) : null}
                  </div>
                  {material.downloadUrl ? (
                    <a
                      className="icon-btn material-download"
                      href={material.downloadUrl}
                      title={`Download ${material.filename ?? material.title}`}
                      aria-label={`Download ${material.filename ?? material.title}`}
                    >
                      <DownloadIcon aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              ),
            )}
          </div>
        )}
        <p className="micro muted rail-note">
          Materials are disclosed to the agent by the platform. Forward one into a Turn to reference it directly.
        </p>
      </section>

      {submission}
    </aside>
  );
}
