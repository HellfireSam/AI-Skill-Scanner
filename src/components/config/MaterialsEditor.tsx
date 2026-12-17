"use client";

import { useId, useState } from "react";
import type { MaterialItem, QuestionAssetRecord } from "@/lib/types";
import {
  DEFAULT_MATERIAL_DISCLOSURE,
  examineeMaterialTitleError,
  materialTitleError,
  resolveMaterialForwardable,
} from "@/lib/material-items";
import {
  AUTHORED_TEXT_MATERIAL_FILE_TYPE_OPTIONS,
  authoredTextMaterialFileType,
  authoredTextMaterialFilenameError,
  authoredTextMaterialTitleFromFilename,
  replaceAuthoredTextMaterialExtension,
  type AuthoredTextMaterialFileType,
} from "@/lib/material-authoring";
import { isImageMimeType } from "@/lib/extraction/formats";
import { CloseIcon } from "@/components/icons";
import { ReorderGrip } from "@/components/reorder/ReorderGrip";
import { useReorder } from "@/components/reorder/useReorder";
import { Stamp } from "@/components/ui";
import { CONFIG_COPY } from "@/components/config/config-copy";
import { FieldInfo } from "@/components/config/FieldInfo";

interface Props {
  questionKey: string;
  items: MaterialItem[];
  assets: QuestionAssetRecord[];
  /** Short-lived signed URLs per Asset, so an image item can show a thumbnail. */
  assetUrls: Record<number, string>;
  /** False when the deployment disabled file Material Items (FILE_CAPABILITIES_ENABLED). */
  fileCapabilitiesEnabled: boolean;
  /**
   * True for a Question with no Agent Under Test (#265): the items keep only the
   * **Shown to examinee** channel, so the agent toggle is absent and every item
   * stores `inAgentContext: false`.
   */
  examineeOnly?: boolean;
  /**
   * True for both weighted Question Types (#399, #408): Single prompt and
   * Conversation expose the per-item **Attachable to prompt** toggle. Answer-key
   * Questions have no agent and author no Forwardable permission.
   */
  forwardableSupported?: boolean;
  onChange: (items: MaterialItem[]) => void;
  onAssetUploaded: (asset: QuestionAssetRecord, downloadUrl?: string) => void;
  onError: (message: string) => void;
}

/** The New text material draft: a file name, a file type, the title and the body. */
interface TextMaterialDraft {
  filename: string;
  fileType: AuthoredTextMaterialFileType;
  title: string;
  /** True once the author edits the title, so the file name stops renaming it. */
  titleTouched: boolean;
  content: string;
  shownToExaminee: boolean;
  inAgentContext: boolean;
  downloadable: boolean;
  forwardable: boolean;
}

/** The replace form's draft (#291): new content for an existing text-authored Material. */
interface ReplaceDraft {
  itemId: string;
  assetId: number;
  title: string;
  filename: string;
  content: string;
}

/** The file Material Item shape the authoring route returns (no new Material kind). */
type AuthoredFileMaterial = Pick<MaterialItem, "kind" | "title" | "assetId" | "disclosure">;

/** A default title that is not already a Material title (titles are identifiers). */
function uniqueDefaultTitle(existing: MaterialItem[], base: string): string {
  const used = new Set(existing.map((item) => item.title.trim()));
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base} ${suffix}`)) suffix += 1;
  return `${base} ${suffix}`;
}

/** A default file name that is not already held by a Material of this Question. */
function uniqueDefaultFilename(
  existing: MaterialItem[],
  assets: QuestionAssetRecord[],
  stem: string,
  fileType: AuthoredTextMaterialFileType,
): string {
  const used = new Set<string>();
  for (const item of existing) {
    const asset = item.assetId !== undefined ? assets.find((candidate) => candidate.id === item.assetId) : undefined;
    if (asset) used.add(asset.filename.toLowerCase());
  }
  let candidate = `${stem}.${fileType}`;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${stem}-${suffix}.${fileType}`;
    suffix += 1;
  }
  return candidate;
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
  hintId,
  hint,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  /** The hover/focus info tooltip explaining a permission; absent on the channel toggles. */
  hintId?: string;
  hint?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-2 border border-rule bg-panel px-2.5 py-2 text-[12px] text-graphite">
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="checkbox mt-[1px]"
          checked={checked}
          aria-describedby={hintId}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="font-medium">{label}</span>
      </label>
      {hint !== undefined && hintId !== undefined ? (
        <FieldInfo hintId={hintId} label={label} hint={hint} />
      ) : null}
    </div>
  );
}

/**
 * The workbench's Materials plate (#181, ADR-0028, #285).
 *
 * Materials are their own plate with the two head actions (**Add text material**,
 * **Upload file or image**), the supporting-materials line and cross-icon removal.
 * A text material is authored as a real file — file name, file type (TXT/MD/CSV),
 * title and content — and saved as an immutable Question Asset through the same
 * pipeline as an upload, so the editor appends the same `kind: "file"` Material
 * Item and no new Material kind exists. Pre-#285 inline text items keep rendering
 * and saving as they are.
 *
 * Each item keeps its title and ordered controls: **Shown to examinee**,
 * **Shared with agent** and the per-item **Allow download** and **Attachable to
 * prompt** permissions (both default off, #389/#399/#408); the `{{material_N}}`
 * chip and the View/Preview text affordances are gone, and the one prompt
 * preview lives on the Agent tab.
 */
export function MaterialsEditor({
  questionKey,
  items,
  assets,
  assetUrls,
  fileCapabilitiesEnabled,
  examineeOnly = false,
  forwardableSupported = false,
  onChange,
  onAssetUploaded,
  onError,
}: Props) {
  const downloadHintId = `${useId()}-material-download-hint`;
  const forwardHintId = `${useId()}-material-forward-hint`;
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<TextMaterialDraft | null>(null);
  const [savingText, setSavingText] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);
  const [replaceDraft, setReplaceDraft] = useState<ReplaceDraft | null>(null);
  const [savingReplace, setSavingReplace] = useState(false);
  const [replaceError, setReplaceError] = useState<string | null>(null);
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));

  const update = (index: number, patch: Partial<MaterialItem>) => {
    onChange(items.map((item, current) => (current === index ? { ...item, ...patch } : item)));
  };

  const updateDisclosure = (
    index: number,
    channel: "shownToExaminee" | "inAgentContext" | "downloadable" | "forwardable",
    value: boolean,
  ) => {
    update(index, { disclosure: { ...items[index].disclosure, [channel]: value } });
  };

  const reorder = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  };

  // Ticket T-20261214-001: a drag starts only from the grip; the other cards FLIP.
  const { containerRef: reorderRef, liveMessage } = useReorder({
    onMove: reorder,
    itemLabel: (index) => items[index]?.title.trim() || `Material item ${index + 1}`,
  });

  const remove = (index: number) => onChange(items.filter((_item, current) => current !== index));

  const openTextForm = () => {
    const stem = `material-${items.length + 1}`;
    const filename = uniqueDefaultFilename(items, assets, stem, "txt");
    setDraft({
      filename,
      fileType: "txt",
      title: uniqueDefaultTitle(items, authoredTextMaterialTitleFromFilename(filename)),
      titleTouched: false,
      content: "",
      shownToExaminee: true,
      inAgentContext: !examineeOnly,
      downloadable: false,
      forwardable: false,
    });
    setTextError(null);
  };

  const cancelTextForm = () => {
    setDraft(null);
    setTextError(null);
  };

  const updateDraft = (patch: Partial<TextMaterialDraft>) => {
    setDraft((current) => (current === null ? current : { ...current, ...patch }));
  };

  /** The File type select steers the extension, and the untouched title follows. */
  const changeFileType = (fileType: AuthoredTextMaterialFileType) => {
    setDraft((current) => {
      if (current === null) return current;
      const filename = replaceAuthoredTextMaterialExtension(current.filename, fileType);
      return {
        ...current,
        fileType,
        filename,
        title: current.titleTouched
          ? current.title
          : uniqueDefaultTitle(items, authoredTextMaterialTitleFromFilename(filename)),
      };
    });
  };

  /** A typed extension updates the File type select, so the two cannot disagree. */
  const changeFilename = (filename: string) => {
    setDraft((current) => {
      if (current === null) return current;
      const detected = authoredTextMaterialFileType(filename);
      return {
        ...current,
        filename,
        fileType: detected ?? current.fileType,
        title: current.titleTouched
          ? current.title
          : uniqueDefaultTitle(items, authoredTextMaterialTitleFromFilename(filename)),
      };
    });
  };

  const filenameError = draft === null ? null : authoredTextMaterialFilenameError(draft.filename, draft.fileType);
  const draftTitleError =
    draft === null
      ? null
      : examineeOnly
        ? examineeMaterialTitleError([...items, { title: draft.title }], items.length, "The text material")
        : materialTitleError([...items, { title: draft.title }], items.length, "The text material");
  const contentError = draft !== null && draft.content.trim() === "" ? "Enter the content for the text material." : null;

  const saveTextMaterial = async () => {
    if (draft === null || savingText) return;
    if (draftTitleError !== null || filenameError !== null || contentError !== null) {
      setTextError(draftTitleError ?? filenameError ?? contentError);
      return;
    }
    setSavingText(true);
    setTextError(null);
    try {
      const response = await fetch(`/api/admin/questions/${encodeURIComponent(questionKey)}/materials/text`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: draft.title.trim(),
          filename: draft.filename,
          content: draft.content,
          disclosure: {
            shownToExaminee: draft.shownToExaminee,
            inAgentContext: examineeOnly ? false : draft.inAgentContext,
            downloadable: draft.downloadable,
            forwardable: draft.forwardable,
          },
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        asset?: QuestionAssetRecord;
        material?: AuthoredFileMaterial;
        downloadUrl?: string;
      };
      if (!response.ok || !body.ok || !body.asset || !body.material) {
        throw new Error(body.error ?? "The text material could not be saved.");
      }
      // The route may idempotently reuse an existing Asset; do not list it twice.
      if (!assets.some((asset) => asset.id === body.asset?.id)) {
        onAssetUploaded(body.asset, body.downloadUrl);
      }
      onChange([...items, { id: newId("file", items), ...body.material }]);
      setDraft(null);
    } catch (error) {
      setTextError((error as Error).message);
      onError((error as Error).message);
    } finally {
      setSavingText(false);
    }
  };

  /** Opens the explicit replace flow for one text-authored Material (#291). */
  const openReplace = (item: MaterialItem) => {
    const asset = item.assetId !== undefined ? assetsById.get(item.assetId) : undefined;
    if (!asset) return;
    setReplaceDraft({
      itemId: item.id,
      assetId: asset.id,
      title: item.title,
      filename: asset.filename,
      content: asset.extractedText ?? "",
    });
    setReplaceError(null);
  };

  const cancelReplace = () => {
    setReplaceDraft(null);
    setReplaceError(null);
  };

  /**
   * Records a new immutable version of the file under the same name and points the
   * Material Item at it. The title and file name never move, so the session, report
   * and downloads keep naming the same Material; the previous configuration
   * versions keep the previous Asset.
   */
  const saveReplacement = async () => {
    if (replaceDraft === null || savingReplace) return;
    if (replaceDraft.content.trim() === "") {
      setReplaceError("Enter the content for the text material.");
      return;
    }
    setSavingReplace(true);
    setReplaceError(null);
    try {
      const response = await fetch(
        `/api/admin/questions/${encodeURIComponent(questionKey)}/materials/text/replace`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ assetId: replaceDraft.assetId, content: replaceDraft.content }),
        },
      );
      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        asset?: QuestionAssetRecord;
        downloadUrl?: string;
      };
      if (!response.ok || !body.ok || !body.asset) {
        throw new Error(body.error ?? "The new text material content could not be saved.");
      }
      const nextAsset = body.asset;
      if (!assets.some((asset) => asset.id === nextAsset.id)) {
        onAssetUploaded(nextAsset, body.downloadUrl);
      }
      onChange(
        items.map((item) =>
          item.id === replaceDraft.itemId ? { ...item, assetId: nextAsset.id } : item,
        ),
      );
      setReplaceDraft(null);
    } catch (error) {
      setReplaceError((error as Error).message);
      onError((error as Error).message);
    } finally {
      setSavingReplace(false);
    }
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
          disclosure: examineeOnly
            ? { ...DEFAULT_MATERIAL_DISCLOSURE, inAgentContext: false }
            : { ...DEFAULT_MATERIAL_DISCLOSURE },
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
          <p className="section-sub">
            {examineeOnly ? CONFIG_COPY.materials.examineeOnlySubtitle : CONFIG_COPY.materials.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-expanded={draft !== null}
            aria-controls="text-material-form"
            disabled={!fileCapabilitiesEnabled || savingText}
            onClick={() => {
              if (draft === null) openTextForm();
            }}
          >
            {CONFIG_COPY.materials.addTextMaterial}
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
        {draft === null ? null : (
          <form
            id="text-material-form"
            className="border border-rule bg-paper"
            onSubmit={(event) => {
              event.preventDefault();
              void saveTextMaterial();
            }}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule px-3 py-2">
              <h3 className="text-[12.5px] font-medium text-ink">{CONFIG_COPY.materials.textForm.heading}</h3>
              <span className="text-[10.5px] text-faint">{CONFIG_COPY.materials.textForm.draft}</span>
            </div>
            <div className="space-y-3 px-3 py-3">
              <div>
                <label className="label" htmlFor="text-material-filename">
                  {CONFIG_COPY.materials.textForm.filename}
                </label>
                <input
                  id="text-material-filename"
                  className="input"
                  value={draft.filename}
                  aria-invalid={filenameError !== null}
                  aria-describedby={
                    filenameError === null ? "text-material-filename-hint" : "text-material-filename-hint text-material-filename-error"
                  }
                  onChange={(event) => changeFilename(event.target.value)}
                />
                <p id="text-material-filename-hint" className="hint mt-1">
                  {CONFIG_COPY.materials.textForm.filenameHint}
                </p>
                {filenameError === null ? null : (
                  <p id="text-material-filename-error" role="alert" className="mt-1 text-[12px] text-signal">
                    {filenameError}
                  </p>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="text-material-type">
                    {CONFIG_COPY.materials.textForm.fileType}
                  </label>
                  <select
                    id="text-material-type"
                    className="select"
                    value={draft.fileType}
                    onChange={(event) => changeFileType(event.target.value as AuthoredTextMaterialFileType)}
                  >
                    {AUTHORED_TEXT_MATERIAL_FILE_TYPE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="text-material-title">
                    {CONFIG_COPY.materials.textForm.title}
                  </label>
                  <input
                    id="text-material-title"
                    className="input"
                    value={draft.title}
                    aria-invalid={draftTitleError !== null}
                    aria-describedby={
                      draftTitleError === null ? "text-material-title-hint" : "text-material-title-hint text-material-title-error"
                    }
                    onChange={(event) =>
                      setDraft((current) =>
                        current === null ? current : { ...current, title: event.target.value, titleTouched: true },
                      )
                    }
                  />
                  <p id="text-material-title-hint" className="hint mt-1">
                    {examineeOnly
                      ? CONFIG_COPY.materials.textForm.examineeOnlyTitleHint
                      : CONFIG_COPY.materials.textForm.titleHint}
                  </p>
                  {draftTitleError === null ? null : (
                    <p id="text-material-title-error" role="alert" className="mt-1 text-[12px] text-signal">
                      {draftTitleError}
                    </p>
                  )}
                </div>
              </div>
              <div>
                <label className="label" htmlFor="text-material-content">
                  {CONFIG_COPY.materials.textForm.content}
                </label>
                <textarea
                  id="text-material-content"
                  className="textarea min-h-[160px] text-[12px]"
                  value={draft.content}
                  aria-invalid={contentError !== null}
                  aria-describedby={
                    contentError === null ? "text-material-content-hint" : "text-material-content-hint text-material-content-error"
                  }
                  onChange={(event) => updateDraft({ content: event.target.value })}
                />
                <p id="text-material-content-hint" className="hint mt-1">
                  {examineeOnly
                    ? CONFIG_COPY.materials.textForm.examineeOnlyContentHint
                    : CONFIG_COPY.materials.textForm.contentHint}
                </p>
                {contentError === null ? null : (
                  <p id="text-material-content-error" role="alert" className="mt-1 text-[12px] text-signal">
                    {contentError}
                  </p>
                )}
              </div>
              {examineeOnly ? (
                <p className="hint">{CONFIG_COPY.materials.examineeOnlyChannelNote}</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  <ChannelToggle
                    label={CONFIG_COPY.materials.channels[0]}
                    checked={draft.shownToExaminee}
                    onChange={(value) => updateDraft({ shownToExaminee: value })}
                  />
                  <ChannelToggle
                    label={CONFIG_COPY.materials.channels[1]}
                    checked={draft.inAgentContext}
                    onChange={(value) => updateDraft({ inAgentContext: value })}
                  />
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                <ChannelToggle
                  label={CONFIG_COPY.materials.downloadLabel}
                  checked={draft.downloadable}
                  hintId={`${downloadHintId}-draft`}
                  hint={CONFIG_COPY.materials.downloadHint}
                  onChange={(value) => updateDraft({ downloadable: value })}
                />
                {forwardableSupported ? (
                  <ChannelToggle
                    label={CONFIG_COPY.materials.forwardLabel}
                    checked={draft.forwardable}
                    hintId={`${forwardHintId}-draft`}
                    hint={CONFIG_COPY.materials.forwardHint}
                    onChange={(value) => updateDraft({ forwardable: value })}
                  />
                ) : null}
              </div>
              {textError === null ? null : (
                <p role="alert" className="note note-danger micro">
                  {textError}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-secondary btn-sm" onClick={cancelTextForm} disabled={savingText}>
                  {CONFIG_COPY.materials.textForm.cancel}
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={savingText}>
                  {savingText ? CONFIG_COPY.materials.textForm.saving : CONFIG_COPY.materials.textForm.save}
                </button>
                <span className="text-[11px] text-muted">{CONFIG_COPY.materials.textForm.note}</span>
              </div>
            </div>
          </form>
        )}

        {items.length === 0 ? (
          <p className="border border-dashed border-rule px-3 py-4 text-[12px] text-muted">
            {examineeOnly ? CONFIG_COPY.materials.examineeOnlyEmpty : CONFIG_COPY.materials.empty}
          </p>
        ) : null}
        {items.length === 0 ? null : (
        <div ref={reorderRef} className="space-y-3">
        {items.map((item, index) => {
          const asset = item.assetId !== undefined ? assetsById.get(item.assetId) : undefined;
          const kindLabel = item.kind === "text" ? "text" : asset && isImageMimeType(asset.mimeType) ? "image" : "file";
          // Provenance (#321): a legacy inline text item and a text-authored Asset
          // are authored in the app; everything else arrived as an upload.
          const provenance =
            item.kind === "text" || (item.kind === "file" && asset !== undefined && authoredTextMaterialFileType(asset.filename) !== null)
              ? "Authored in the app"
              : "Uploaded file";
          // A text-authored Asset (TXT/MD/CSV) can have its content edited in place
          // through the explicit replace flow (#291); its identity stays put.
          const replaceable =
            item.kind === "file" && asset !== undefined && authoredTextMaterialFileType(asset.filename) !== null;
          const replacing = replaceDraft?.itemId === item.id;
          // The title is the system-prompt identifier (#215): flag an unusable one
          // inline, with the exact words Save and Ready refuse with.
          const titleError = examineeOnly
            ? examineeMaterialTitleError(items, index)
            : materialTitleError(items, index);
          const titleErrorId = `material-title-error-${index}`;
          return (
            <div
              key={item.id}
              className="border border-rule bg-paper"
              data-reorder-item
              data-item-label={item.title.trim() || `Material item ${index + 1}`}
            >
              <div className="flex flex-wrap items-center gap-2 border-b border-rule px-3 py-2">
                <ReorderGrip label={item.title.trim() || `Material item ${index + 1}`} />
                <span className="text-[10.5px] text-faint">
                  {String(index + 1).padStart(2, "0")} <span aria-hidden="true">·</span> {kindLabel}
                  <span aria-hidden="true"> · </span>
                  {provenance}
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
                  {replaceable ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      aria-expanded={replacing}
                      aria-controls={`material-replace-${index}`}
                      onClick={() => (replacing ? cancelReplace() : openReplace(item))}
                    >
                      {replacing ? CONFIG_COPY.materials.replaceForm.cancel : CONFIG_COPY.materials.editContent}
                    </button>
                  ) : null}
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
                  <>
                    <p className="hint">{CONFIG_COPY.materials.legacyTextHint}</p>
                    <textarea
                      className="textarea min-h-[120px] text-[12px]"
                      aria-label={`Material item ${index + 1} text`}
                      value={item.text ?? ""}
                      onChange={(event) => update(index, { text: event.target.value })}
                    />
                  </>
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
                      {assetUrls[asset.id] ? (
                        <a
                          href={assetUrls[asset.id]}
                          className="link text-[11.5px]"
                          download={asset.filename}
                          aria-label={`Download ${asset.filename}`}
                        >
                          Download
                        </a>
                      ) : null}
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
                {replacing ? (
                  <div
                    id={`material-replace-${index}`}
                    className="border border-rule bg-panel px-3 py-3"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-[12.5px] font-medium text-ink">
                        {CONFIG_COPY.materials.replaceForm.heading}
                      </h3>
                      <span className="text-[10.5px] text-faint">
                        {replaceDraft.filename} · {replaceDraft.title}
                      </span>
                    </div>
                    <p className="hint mt-1">{CONFIG_COPY.materials.replaceForm.filenameHint}</p>
                    <label className="label mt-2" htmlFor={`material-replace-content-${index}`}>
                      {CONFIG_COPY.materials.replaceForm.content}
                    </label>
                    <textarea
                      id={`material-replace-content-${index}`}
                      className="textarea min-h-[140px] text-[12px]"
                      value={replaceDraft.content}
                      onChange={(event) =>
                        setReplaceDraft((current) =>
                          current === null ? current : { ...current, content: event.target.value },
                        )
                      }
                      aria-describedby={`material-replace-hint-${index}`}
                    />
                    <p id={`material-replace-hint-${index}`} className="hint mt-1">
                      {CONFIG_COPY.materials.replaceForm.contentHint}
                    </p>
                    {replaceError === null ? null : (
                      <p role="alert" className="mt-1 text-[12px] text-signal">
                        {replaceError}
                      </p>
                    )}
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={savingReplace}
                        onClick={() => void saveReplacement()}
                      >
                        {savingReplace
                          ? CONFIG_COPY.materials.replaceForm.saving
                          : CONFIG_COPY.materials.replaceForm.save}
                      </button>
                      <button type="button" className="btn btn-quiet btn-sm" onClick={cancelReplace}>
                        {CONFIG_COPY.materials.replaceForm.cancel}
                      </button>
                    </div>
                  </div>
                ) : null}
                {examineeOnly ? (
                  <p className="hint">{CONFIG_COPY.materials.examineeOnlyChannelNote}</p>
                ) : (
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
                )}
                <div className="space-y-1">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <ChannelToggle
                      label={CONFIG_COPY.materials.downloadLabel}
                      checked={item.disclosure.downloadable}
                      hintId={`${downloadHintId}-item-${index}`}
                      hint={CONFIG_COPY.materials.downloadHint}
                      onChange={(value) => updateDisclosure(index, "downloadable", value)}
                    />
                    {forwardableSupported ? (
                      <ChannelToggle
                        label={CONFIG_COPY.materials.forwardLabel}
                        checked={resolveMaterialForwardable(item.disclosure)}
                        hintId={`${forwardHintId}-item-${index}`}
                        hint={CONFIG_COPY.materials.forwardHint}
                        onChange={(value) => updateDisclosure(index, "forwardable", value)}
                      />
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        </div>
        )}
        <span className="sr-only" role="status" aria-live="polite">
          {liveMessage}
        </span>
      </div>

      {uploadError ? <p className="mt-2 text-[12px] text-signal">{uploadError}</p> : null}
    </section>
  );
}
