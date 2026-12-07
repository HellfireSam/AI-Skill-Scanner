"use client";

import { useState } from "react";
import type { MaterialItem, QuestionAssetRecord } from "@/lib/types";
import {
  DEFAULT_MATERIAL_DISCLOSURE,
  availableMaterialIdentifiers,
  conversationTemplateValues,
} from "@/lib/material-items";
import {
  conversationTemplateContract,
  conversationTemplateError,
  materialVariable,
  renderConversationSystemPrompt,
} from "@/lib/conversation-template";
import { isImageMimeType } from "@/lib/extraction/formats";

interface Props {
  questionKey: string;
  items: MaterialItem[];
  assets: QuestionAssetRecord[];
  /** Short-lived signed URLs per Asset, so an image item can show a thumbnail. */
  assetUrls: Record<number, string>;
  /** False when the deployment disabled file Material Items (FILE_CAPABILITIES_ENABLED). */
  fileCapabilitiesEnabled: boolean;
  systemPrompt: string;
  questionContext: string;
  onChange: (items: MaterialItem[]) => void;
  onAssetUploaded: (asset: QuestionAssetRecord, downloadUrl?: string) => void;
  onError: (message: string) => void;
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

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex items-start gap-2 text-[12px] text-graphite">
      <input type="checkbox" className="mt-[3px]" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="font-medium">{label}</span>
    </label>
  );
}

/**
 * The workbench's Materials editor (ADR-0028): an ordered list of Material Items,
 * each text or an uploaded Question Asset, with an independent Disclosure per
 * item. File uploads happen immediately and the saved configuration references
 * the immutable Asset; abandoned draft Assets are tolerated (no retention work in
 * this batch). The rendered system prompt preview shows exactly what the Agent
 * Under Test will receive.
 */
export function MaterialsEditor({
  questionKey,
  items,
  assets,
  assetUrls,
  fileCapabilitiesEnabled,
  systemPrompt,
  questionContext,
  onChange,
  onAssetUploaded,
  onError,
}: Props) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // Per-item "View text"/"Preview text" disclosure (#127): the authored text of a
  // Text Material, or the stored extracted text of a file Material.
  const [textPreview, setTextPreview] = useState<Record<string, boolean>>({});
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  const toggleTextPreview = (id: string) =>
    setTextPreview((current) => ({ ...current, [id]: !current[id] }));

  const update = (index: number, patch: Partial<MaterialItem>) => {
    onChange(items.map((item, current) => (current === index ? { ...item, ...patch } : item)));
  };

  const updateDisclosure = (index: number, channel: keyof MaterialItem["disclosure"], value: boolean) => {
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
        title: `Material item ${items.length + 1}`,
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
          title: body.asset.filename,
          assetId: body.asset.id,
          disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE, downloadable: true },
        },
      ]);
    } catch (error) {
      setUploadError((error as Error).message);
      onError((error as Error).message);
    } finally {
      setUploading(false);
    }
  };

  // The preview renders through the same contract and values as the runtime
  // (#40–#42): `{{materials}}`, `{{questionContext}}` and `{{material_N}}`.
  const templateValues = conversationTemplateValues(questionContext, items, assets);
  const renderedMaterials = templateValues.materials;
  const renderedPrompt = renderConversationSystemPrompt(systemPrompt, templateValues);
  const templateContract = conversationTemplateContract(systemPrompt, availableMaterialIdentifiers(items));
  const templateWarning = conversationTemplateError(templateContract);

  return (
    <div className="scroll-mt-20 sm:col-span-2 border-t border-rule pt-4" id="materials">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="label">Materials — ordered, disclosed items</div>
        </div>
        <span className="text-[13px] text-muted">{items.length} item{items.length === 1 ? "" : "s"}</span>
      </div>

      <div className="mt-3 space-y-3">
        {items.length === 0 ? (
          <p className="border border-dashed border-rule px-3 py-4 text-[12px] text-muted">
            No Material Items yet. Add authored background or upload a document or image.
          </p>
        ) : null}
        {items.map((item, index) => {
          const asset = item.assetId !== undefined ? assetsById.get(item.assetId) : undefined;
          return (
            <div key={item.id} className="border border-rule bg-paper">
              <div className="flex flex-wrap items-center gap-2 border-b border-rule px-3 py-2">
                <span className="text-[10.5px] text-faint">
                  {String(index + 1).padStart(2, "0")} ·{" "}
                  {item.kind === "text" ? "text" : asset && isImageMimeType(asset.mimeType) ? "image" : "file"}
                </span>
                <span
                  className="text-[13px] text-muted"
                  title={
                    item.disclosure.inAgentContext
                      ? "Reference this item from the system prompt"
                      : "Not in the Agent's context, so this identifier is unavailable"
                  }
                >
                  {`{{${materialVariable(index + 1)}}}`}
                </span>
                {item.disclosure.inAgentContext ? null : (
                  <span className="text-[13px] text-faint">
                    not in Agent context
                  </span>
                )}
                <input
                  className="input h-8 min-w-0 w-full text-[12.5px] sm:w-auto sm:flex-1"
                  aria-label={`Material item ${index + 1} title`}
                  value={item.title}
                  onChange={(event) => update(index, { title: event.target.value })}
                />
                <div className="ml-auto flex items-center gap-1.5">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-label={`Move Material item ${index + 1} up`}
                    onClick={() => move(index, -1)}
                    disabled={index === 0}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-label={`Move Material item ${index + 1} down`}
                    onClick={() => move(index, 1)}
                    disabled={index === items.length - 1}
                  >
                    ↓
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => remove(index)}>
                    Remove
                  </button>
                </div>
              </div>
              <div className="space-y-3 px-3 py-3">
                {item.kind === "text" ? (
                  <>
                    <textarea
                      className="textarea min-h-[120px] text-[12px]"
                      aria-label={`Material item ${index + 1} text`}
                      value={item.text ?? ""}
                      onChange={(event) => update(index, { text: event.target.value })}
                    />
                    <div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        aria-expanded={Boolean(textPreview[item.id])}
                        onClick={() => toggleTextPreview(item.id)}
                      >
                        {textPreview[item.id] ? "Hide text" : "View text"}
                      </button>
                    </div>
                    {textPreview[item.id] ? (
                      <div>
                        <div className="label">As the examinee reads it</div>
                        <div className="border border-rule bg-paper px-2.5 pb-2 pt-1">
                          {/* The examinee's own reading plate, so what the Admin
                              reviews is what the problem screen shows: interface
                              face, not the code face. */}
                          <div
                            data-material-preview="text"
                            className="max-h-[320px] scroll-thin whitespace-pre-wrap text-[13px] leading-relaxed text-graphite"
                          >
                            {item.text && item.text.trim() !== "" ? item.text : "(no text yet)"}
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="text-[12px] text-graphite">
                    {asset ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11.5px] text-ink">{asset.filename}</span>
                          <span className="text-[10.5px] text-faint">
                            {asset.mimeType} · {formatBytes(asset.sizeBytes)}
                            {isImageMimeType(asset.mimeType)
                              ? " · image"
                              : ` · ${asset.extraction?.characterCount ?? 0} chars extracted`}
                          </span>
                        </div>
                        {isImageMimeType(asset.mimeType) ? (
                          <>
                            {assetUrls[asset.id] ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={assetUrls[asset.id]}
                                alt={asset.filename}
                                className="mt-1.5 max-h-40 w-auto max-w-full border border-rule object-contain"
                              />
                            ) : null}
                            {/* An image carries no text: say so rather than show
                                an empty preview (#127). */}
                            <p className="mt-1 text-[11.5px] text-muted">This image has no text to preview.</p>
                          </>
                        ) : (
                          <>
                            {asset.extraction?.truncated ? (
                              <p className="mt-1 text-[13px] text-signal">
                                Extraction truncated this file at the configured character limit.
                              </p>
                            ) : null}
                            <div className="mt-1">
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                aria-expanded={Boolean(textPreview[item.id])}
                                onClick={() => toggleTextPreview(item.id)}
                              >
                                {textPreview[item.id] ? "Hide preview" : "Preview text"}
                              </button>
                            </div>
                            {textPreview[item.id] ? (
                              <div className="mt-1 border border-rule bg-paper px-2.5 pb-2 pt-1">
                                <div className="label">Extracted text the Agent receives</div>
                                <div
                                  data-material-preview="extracted"
                                  className="max-h-[320px] scroll-thin whitespace-pre-wrap text-[13px] leading-relaxed text-graphite"
                                >
                                  {asset.extractedText && asset.extractedText.trim() !== ""
                                    ? asset.extractedText
                                    : "(no text was extracted from this file)"}
                                </div>
                              </div>
                            ) : null}
                          </>
                        )}
                      </>
                    ) : (
                      <p className="text-[11.5px] text-signal">
                        This item references Asset {item.assetId ?? "(missing)"}, which is not in this Question. Upload
                        the file again.
                      </p>
                    )}
                  </div>
                )}
                <div className="grid gap-2 sm:grid-cols-3">
                  <Toggle
                    label="Shown on problem screen"
                    checked={item.disclosure.shownToExaminee}
                    onChange={(value) => updateDisclosure(index, "shownToExaminee", value)}
                  />
                  <Toggle
                    label="Downloadable"
                    checked={item.disclosure.downloadable}
                    onChange={(value) => updateDisclosure(index, "downloadable", value)}
                  />
                  <Toggle
                    label="Sent to the Agent"
                    checked={item.disclosure.inAgentContext}
                    onChange={(value) => updateDisclosure(index, "inAgentContext", value)}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-secondary btn-sm" onClick={addText}>
          Add text item
        </button>
        <label
          className={`btn btn-secondary btn-sm cursor-pointer ${fileCapabilitiesEnabled ? "" : "cursor-not-allowed opacity-60"}`}
        >
          {uploading ? "Uploading…" : "Upload file or image"}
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
      {uploadError ? <p className="mt-2 text-[12px] text-signal">{uploadError}</p> : null}

      <details className="mt-4 border border-rule bg-paper">
        <summary className="disclosure cursor-pointer px-3 py-2 text-[12px] font-medium text-graphite">
          Preview the rendered system prompt
        </summary>
        <div className="border-t border-rule px-3 py-2.5">
          {templateWarning ? (
            <p className="mb-2 border border-rule bg-paper px-2 py-1.5 text-[11.5px] text-signal">{templateWarning}</p>
          ) : null}
          <div className="label">Agent context ({"{{materials}}"})</div>
          <pre className="mono-block mt-1 max-h-[240px] scroll-thin whitespace-pre-wrap text-[11.5px]">
            {renderedMaterials || "(no item is flagged for the Agent context)"}
          </pre>
          {availableMaterialIdentifiers(items).length > 0 ? (
            <>
              <div className="label mt-3">Material identifiers</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {availableMaterialIdentifiers(items).map((identifier) => (
                  <code key={identifier} className="border border-rule bg-paper px-1.5 py-0.5 text-[13px]">
                    {`{{${identifier}}}`}
                  </code>
                ))}
              </div>
            </>
          ) : null}
          <div className="label mt-3">Rendered system prompt</div>
          <pre className="mono-block mt-1 max-h-[260px] scroll-thin whitespace-pre-wrap text-[11.5px]">
            {systemPrompt.trim() === "" ? "(this Harness Profile has no system prompt yet)" : renderedPrompt}
          </pre>
        </div>
      </details>
    </div>
  );
}
