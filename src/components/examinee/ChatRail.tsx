"use client";

import { useEffect, useRef } from "react";
import { ChevronDownIcon, DownloadIcon, FileIcon } from "@/components/icons";
import { ChatMarkdown } from "./ChatMarkdown";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import { formatBytes } from "@/lib/format";

/**
 * The case-file rail (spec #63, W2.2, Variant A).
 *
 * The Problem statement and its Materials stay available beside the chat on
 * desktop and become a full-screen sheet on narrow screens. Every authored text
 * pane — the Problem statement, Expected output, text Material Items and a
 * Markdown/plain-text file Material's extracted content — renders through the one
 * sanitising markdown pipeline (#177, #211); file Material Items keep their
 * filename/MIME/size row and download action. Forwarding a file Material into a
 * Turn is the only action here besides reading and downloading.
 */
export function ChatRail({
  statement,
  desiredAnswer,
  materials,
  forwardable,
  forwardedIds,
  onToggleForward,
  open = false,
  onClose,
}: {
  statement: string;
  desiredAnswer: string;
  materials: ExamineeMaterialItem[];
  forwardable: boolean;
  forwardedIds: string[];
  onToggleForward: (materialItemId: string) => void;
  /** Narrow screens: the rail is a full-screen sheet opened from the Brief control. */
  open?: boolean;
  onClose?: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  return (
    <aside
      id="case-file-rail"
      className={open ? "rail rail-open" : "rail"}
      aria-label={open ? "Problem statement, Materials and conversation" : "Case file"}
      {...(open ? { role: "dialog", "aria-modal": true } : {})}
    >
      {onClose ? (
        <button ref={closeRef} type="button" className="btn btn-secondary btn-sm rail-close" onClick={onClose}>
          Close case file
        </button>
      ) : null}
      <section className="rail-section">
        <h2>Problem statement</h2>
        <ChatMarkdown>{statement}</ChatMarkdown>
        {desiredAnswer ? (
          <details className="rail-disclosure">
            <summary className="disclosure">
              Expected output
              <ChevronDownIcon aria-hidden="true" />
            </summary>
            <div className="disclosure-body">
              <ChatMarkdown>{desiredAnswer}</ChatMarkdown>
            </div>
          </details>
        ) : null}
      </section>

      <section className="rail-section">
        <h2>Materials</h2>
        {materials.length === 0 ? (
          <p className="micro muted">No Materials are disclosed to the agent for this Question.</p>
        ) : (
          <div className="materials">
            {materials.map((material) => {
              if (material.kind === "text") {
                const text = material.text ?? "";
                return material.title === "Materials" ? (
                  // The single fallback material the developer notes provide has no
                  // own name: show its text under the section instead of a second
                  // "Materials" disclosure.
                  <div key={material.id} className="rail-material-text">
                    <ChatMarkdown>{text}</ChatMarkdown>
                  </div>
                ) : (
                  <details key={material.id} className="rail-material">
                    <summary className="disclosure">
                      {material.title}
                      <ChevronDownIcon aria-hidden="true" />
                    </summary>
                    <div className="disclosure-body">
                      <ChatMarkdown>{text}</ChatMarkdown>
                    </div>
                  </details>
                );
              }
              return (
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
                    {/* A Markdown/plain-text file is readable in place; the filename
                        row and download action above/beside stay unchanged (#211). */}
                    {material.extractedText ? (
                      <details className="rail-disclosure">
                        <summary className="disclosure">
                          View extracted text
                          <ChevronDownIcon aria-hidden="true" />
                        </summary>
                        <div className="disclosure-body">
                          <ChatMarkdown>{material.extractedText}</ChatMarkdown>
                        </div>
                      </details>
                    ) : null}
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
              );
            })}
          </div>
        )}
      </section>
    </aside>
  );
}
