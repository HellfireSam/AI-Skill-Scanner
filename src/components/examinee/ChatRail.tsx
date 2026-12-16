"use client";

import { useEffect, useRef } from "react";
import { ChevronDownIcon, DownloadIcon } from "@/components/icons";
import { ChatMarkdown } from "./ChatMarkdown";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import { formatBytes } from "@/lib/format";
import { materialDisplayName, materialExtension } from "@/lib/material-workspace";
import type { AllowCopySettings } from "@/lib/types";
import { CopyGuard } from "./CopyGuard";

/**
 * The brief rail (spec #63, W2.2; three-column workspace #286).
 *
 * The Problem statement and Expected output stay rendered question copy. Every
 * Material is a file row only — extension badge, filename, `type · size` and a
 * download action — and clicking a row opens it in the centre viewer. There is
 * no inline preview, extracted-text disclosure or forwarding action here: the
 * viewer owns reading, and forwarding an open file into a Turn lives in its
 * toolbar. Narrow screens show the rail as a full-screen sheet from the header's
 * Brief control.
 */
export function ChatRail({
  statement,
  desiredAnswer,
  materials,
  allowCopy,
  activeMaterialId = null,
  onOpenMaterial,
  open = false,
  onClose,
}: {
  statement: string;
  desiredAnswer: string;
  materials: ExamineeMaterialItem[];
  allowCopy: AllowCopySettings;
  /** The material currently shown in the centre viewer, for `aria-current`. */
  activeMaterialId?: string | null;
  onOpenMaterial?: (materialItemId: string) => void;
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
        {allowCopy.problemStatement ? null : (
          <p className="micro muted" role="note">
            Copying the problem statement is turned off for this Assessment.
          </p>
        )}
        <CopyGuard allowed={allowCopy.problemStatement} label="Problem statement text">
          <ChatMarkdown>{statement}</ChatMarkdown>
        </CopyGuard>
        {desiredAnswer ? (
          <details className="rail-disclosure">
            <summary className="disclosure">
              Expected output
              <ChevronDownIcon aria-hidden="true" />
            </summary>
            <div className="disclosure-body">
              {allowCopy.expectedOutput ? null : (
                <p className="micro muted" role="note">
                  Copying the expected output is turned off for this Assessment.
                </p>
              )}
              <CopyGuard allowed={allowCopy.expectedOutput} label="Expected output text">
                <ChatMarkdown>{desiredAnswer}</ChatMarkdown>
              </CopyGuard>
            </div>
          </details>
        ) : null}
      </section>

      <section className="rail-section">
        <h2>Materials</h2>
        {allowCopy.materials ? null : (
          <p className="micro muted" role="note">
            Copying Materials is turned off for this Assessment.
          </p>
        )}
        <CopyGuard allowed={allowCopy.materials} label="Materials">
        {materials.length === 0 ? (
          <p className="micro muted">No Materials are disclosed for this Question.</p>
        ) : (
          <div className="file-rows">
            {materials.map((material) => {
              const name = materialDisplayName(material);
              const active = material.id === activeMaterialId;
              return (
                <div key={material.id} className={active ? "file-row file-row-active" : "file-row"}>
                  <button
                    type="button"
                    className="file-row-open"
                    aria-current={active ? "true" : undefined}
                    onClick={() => onOpenMaterial?.(material.id)}
                    title={`Open ${name}`}
                  >
                    <span className="file-row-ext" aria-hidden="true">
                      {materialExtension(material)}
                    </span>
                    <span className="file-row-main">
                      <span className="file-row-name">{name}</span>
                      <span className="file-row-meta">
                        {[
                          materialExtension(material),
                          material.sizeBytes !== undefined ? formatBytes(material.sizeBytes) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </button>
                  {material.downloadUrl ? (
                    <a
                      className="icon-btn file-row-download"
                      href={material.downloadUrl}
                      title={`Download ${name}`}
                      aria-label={`Download ${name}`}
                    >
                      <DownloadIcon aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
        </CopyGuard>
      </section>
    </aside>
  );
}
