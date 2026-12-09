"use client";

import { useState } from "react";
import type { MaterialItem, QuestionAssetRecord } from "@/lib/types";
import { DEFAULT_MATERIAL_DISCLOSURE, materialTitleError } from "@/lib/material-items";
import { isImageMimeType } from "@/lib/extraction/formats";
import { ArrowDownIcon, ArrowUpIcon, CloseIcon } from "@/components/icons";
import { Stamp } from "@/components/ui";
import { CONFIG_COPY } from "@/components/config/config-copy";

interface Props {
  questionKey: string;
  items: MaterialItem[];
  assets: QuestionAssetRecord[];
  /** Short-lived signed URLs per Asset, so an image item can show a thumbnail. */
  assetUrls: Record<number, string>;
  /** False when the deployment disabled file Material Items (FILE_CAPABILITIES_ENABLED). */
  fileCapabilitiesEnabled: boolean;
  onChange: (items: MaterialItem[]) => void;
  onAssetUploaded: (asset: QuestionAssetRecord, downloadUrl?: string) => void;
  onError: (message: string) => void;
}

/** A default title that is not already a Material title (titles are identifiers). */
function uniqueDefaultTitle(existing: MaterialItem[], base: string): string {
  const used = new Set(existing.map((item) => item.title.trim()));
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base} ${suffix}`)) suffix += 1;
  return `${base} ${suffix}`;
}

function newId(prefix: string, existing: MaterialItem[]): string {
  const base = `${prefix}-${Date.now().toString(36)}`;
  let candidate = base;
  let suffix = 1;
  while (existing.some((item) => item.id === candidate)) {
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }
  return candidate;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function ChannelToggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex items-start gap-2 border border-rule bg-panel px-2.5 py-2 text-[12px] text-graphite">
      <input
        type="checkbox"
        className="checkbox mt-[1px]"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="font-medium">{label}</span>
    </label>
  );
}

/**
 * The workbench's Materials plate (#181, ADR-0028).
 *
 * Materials are their own plate with the two head actions (**Add item**,
 * **Upload file or image**), the supporting-materials line and cross-icon removal.
 * Each item keeps its title and ordered controls, but the two channels are only
 * **Shown to examinee** and **Shared with agent**: download is always allowed and
 * is no longer a per-item choice, the `{{material_N}}` chip and the View/Preview
 * text affordances are gone, and the one prompt preview lives on the Agent tab.
 */
export function MaterialsEditor({
  questionKey,
  items,
  assets,
  assetUrls,
  fileCapabilitiesEnabled,
  onChange,
  onAssetUploaded,
  onError,
}: Props) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));

  const update = (index: number, patch: Partial<MaterialItem>) => {
    onChange(items.map((item, current) => (current === index ? { ...item, ...patch } : item)));
  };

  const updateDisclosure = (index: number, channel: "shownToExaminee" | "inAgentContext", value: boolean) => {
    update(index, { disclosure: { ...items[index].disclosure, [channel]: value } });
  };

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  const remove = (index: number) => onChange(items.filter((_item, current) => current !== index));

  const addText = () => {
    onChange([
      ...items,
      {
        id: newId("text", items),
        kind: "text",
        title: uniqueDefaultTitle(items, `Material item ${items.length + 1}`),
        text: "",
        disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE },
      },
    ]);
  };

  const uploadFile = async (file: File) => {
    setUploading(true);
    setUploadError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch(`/api/admin/questions/${encodeURIComponent(questionKey)}/materials/assets`, {
        method: "POST",
        body: form,
      });
      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        asset?: QuestionAssetRecord;
        downloadUrl?: string;
      };
      if (!response.ok || !body.ok || !body.asset) {
        throw new Error(body.error ?? "The file could not be uploaded.");
      }
      onAssetUploaded(body.asset, body.downloadUrl);
      onChange([
        ...items,
        {
          id: newId("file", items),
          kind: "file",
          title: uniqueDefaultTitle(items, body.asset.filename),
          assetId: body.asset.id,
          disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE },
        },
      ]);
    } catch (error) {
      setUploadError((error as Error).message);
      onError((error as Error).message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <section className="plate scroll-mt-20" id="materials">
      <div className="plate-head">
        <div>
          <div className="flex items-baseline gap-2">
            <h2 className="section-title">{CONFIG_COPY.materials.title}</h2>
            <Stamp tone="neutral">
              {items.length} item{items.length === 1 ? "" : "s"}
            </Stamp>
          </div>
          <p className="section-sub">{CONFIG_COPY.materials.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={addText}>
            {CONFIG_COPY.materials.addItem}
          </button>
          <label
            className={`btn btn-secondary btn-sm cursor-pointer ${fileCapabilitiesEnabled ? "" : "cursor-not-allowed opacity-60"}`}
          >
            {uploading ? "Uploading…" : CONFIG_COPY.materials.upload}
            <input
              type="file"
              className="sr-only"
              disabled={!fileCapabilitiesEnabled || uploading}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void uploadFile(file);
              }}
            />
          </label>
          {!fileCapabilitiesEnabled ? (
            <span className="text-[13px] text-muted">
              File Material Items are disabled for this deployment (<code>FILE_CAPABILITIES_ENABLED</code>).
            </span>
          ) : null}
        </div>
      </div>

      <div className="plate-body space-y-3">
        {items.length === 0 ? (
          <p className="border border-dashed border-rule px-3 py-4 text-[12px] text-muted">
            {CONFIG_COPY.materials.empty}
          </p>
        ) : null}
        {items.map((item, index) => {
          const asset = item.assetId !== undefined ? assetsById.get(item.assetId) : undefined;
          const kindLabel = item.kind === "text" ? "text" : asset && isImageMimeType(asset.mimeType) ? "image" : "file";
          // The title is the system-prompt identifier (#215): flag an unusable one
          // inline, with the exact words Save and Ready refuse with.
          const titleError = materialTitleError(items, index);
          const titleErrorId = `material-title-error-${index}`;
          return (
            <div key={item.id} className="border border-rule bg-paper">
              <div className="flex flex-wrap items-center gap-2 border-b border-rule px-3 py-2">
                <span className="text-[10.5px] text-faint">
                  {String(index + 1).padStart(2, "0")} <span aria-hidden="true">·</span> {kindLabel}
                </span>
                <input
                  className="input h-8 min-w-0 w-full text-[12.5px] sm:w-auto sm:flex-1"
                  aria-label={`Material item ${index + 1} title`}
                  aria-invalid={titleError !== null}
                  aria-describedby={titleError === null ? undefined : titleErrorId}
                  value={item.title}
                  onChange={(event) => update(index, { title: event.target.value })}
                />
                <div className="ml-auto flex items-center gap-1.5">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-label={`Move Material item ${index + 1} up`}
                    title={`Move Material item ${index + 1} up`}
                    onClick={() => move(index, -1)}
                    disabled={index === 0}
                  >
                    <ArrowUpIcon className="icon icon-sm" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-label={`Move Material item ${index + 1} down`}
                    title={`Move Material item ${index + 1} down`}
                    onClick={() => move(index, 1)}
                    disabled={index === items.length - 1}
                  >
                    <ArrowDownIcon className="icon icon-sm" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet px-2 text-faint hover:text-signal"
                    aria-label={`Remove Material item ${index + 1}`}
                    title="Remove"
                    onClick={() => remove(index)}
                  >
                    <CloseIcon className="icon icon-sm" aria-hidden="true" />
                  </button>
                </div>
              </div>
              {titleError === null ? null : (
                <p
                  id={titleErrorId}
                  role="alert"
                  className="note note-danger micro mx-0 border-x-0 border-t-0 px-3 py-2"
                >
                  {titleError}
                </p>
              )}
              <div className="space-y-3 px-3 py-3">
                {item.kind === "text" ? (
                  <textarea
                    className="textarea min-h-[120px] text-[12px]"
                    aria-label={`Material item ${index + 1} text`}
                    value={item.text ?? ""}
                    onChange={(event) => update(index, { text: event.target.value })}
                  />
                ) : asset ? (
                  <div className="text-[12px] text-graphite">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11.5px] text-ink">{asset.filename}</span>
                      <span className="text-[10.5px] text-faint">
                        {asset.mimeType} · {formatBytes(asset.sizeBytes)}
                        {isImageMimeType(asset.mimeType)
                          ? " · image"
                          : ` · ${asset.extraction?.characterCount ?? 0} characters extracted`}
                      </span>
                    </div>
                    {isImageMimeType(asset.mimeType) && assetUrls[asset.id] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={assetUrls[asset.id]}
                        alt={asset.filename}
                        className="mt-1.5 max-h-40 w-auto max-w-full border border-rule object-contain"
                      />
                    ) : null}
                    {asset.extraction?.truncated ? (
                      <p className="mt-1 text-[13px] text-signal">
                        Extraction truncated this file at the configured character limit.
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-[11.5px] text-signal">
                    This item references Asset {item.assetId ?? "(missing)"}, which is not in this Question. Upload
                    the file again.
                  </p>
                )}
                <div className="grid gap-2 sm:grid-cols-2">
                  <ChannelToggle
                    label={CONFIG_COPY.materials.channels[0]}
                    checked={item.disclosure.shownToExaminee}
                    onChange={(value) => updateDisclosure(index, "shownToExaminee", value)}
                  />
                  <ChannelToggle
                    label={CONFIG_COPY.materials.channels[1]}
                    checked={item.disclosure.inAgentContext}
                    onChange={(value) => updateDisclosure(index, "inAgentContext", value)}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {uploadError ? <p className="mt-2 text-[12px] text-signal">{uploadError}</p> : null}
    </section>
  );
}
