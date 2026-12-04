import type { ExamineeMaterialItem } from "@/lib/examinee-view";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * The problem screen's Material Items (ADR-0028): text items as reading plates,
 * file items as filename/MIME/size rows with a short-lived download link when the
 * operator flagged them downloadable. Shared by the Conversation and single-Turn
 * runners so the two Examinee View hosts render the same disclosure.
 */
export function MaterialList({
  items,
  compact = false,
  forwardable = false,
  forwardedIds = [],
  onToggleForward,
}: {
  items: ExamineeMaterialItem[];
  compact?: boolean;
  /** Files In: offer a downloadable file Material for forwarding into the Turn. */
  forwardable?: boolean;
  forwardedIds?: string[];
  onToggleForward?: (materialItemId: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className={compact ? "mt-2 space-y-2" : "space-y-3"}>
      {items.map((item) =>
        item.kind === "text" ? (
          <div key={item.id} className="border border-rule bg-paper">
            <div className="label px-2.5 pt-2">{item.title}</div>
            <pre className="mono-block max-h-[320px] scroll-thin whitespace-pre-wrap border-0 bg-transparent px-2.5 pb-2 pt-1 text-[12px] leading-relaxed text-graphite">
              {item.text}
            </pre>
          </div>
        ) : (
          <div key={item.id} className="border border-rule bg-paper px-2.5 py-2">
            <div className="label">{item.title}</div>
            {item.previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={item.previewUrl}
                alt={item.filename ?? item.title}
                className="mt-1.5 max-h-40 w-auto max-w-full border border-rule object-contain"
              />
            ) : null}
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11.5px] text-ink">{item.filename ?? "file"}</span>
              <span className="font-mono text-[10.5px] uppercase tracking-[0.04em] text-faint">
                {[item.mimeType, item.sizeBytes !== undefined ? formatBytes(item.sizeBytes) : null]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
            {item.downloadUrl ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <a className="btn btn-secondary btn-sm" href={item.downloadUrl}>
                  Download original
                </a>
                {forwardable && onToggleForward ? (
                  <button
                    type="button"
                    className={`btn btn-sm ${forwardedIds.includes(item.id) ? "btn-primary" : "btn-secondary"}`}
                    aria-pressed={forwardedIds.includes(item.id)}
                    onClick={() => onToggleForward(item.id)}
                  >
                    {forwardedIds.includes(item.id) ? "Forwarded to Agent ✓" : "Forward to Agent"}
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="mt-1 text-[11px] text-muted">Read-only in the Agent&apos;s context; not downloadable.</div>
            )}
          </div>
        ),
      )}
    </div>
  );
}
