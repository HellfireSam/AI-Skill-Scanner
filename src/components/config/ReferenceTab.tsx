"use client";

/**
 * The Reference surface: one **Reference prompt** (Single prompt) or the
 * **Reference conversation** turns a Validation replay runs (Conversation).
 *
 * Ticket T-20261214-001 replaced the captured "Test cases and Reference Answers"
 * design: the Single prompt authors exactly one Reference prompt that Validation
 * inserts and the judge scores the agent response against, with no case list, no
 * Test Case id, no per-case input material and no live-run radio. The stored
 * contract keeps one derived replay case internally (see
 * `docs/specs/reference-prompt-model.md`).
 *
 * The Conversation turns use the app-wide grip-only FLIP reorder (motion B); each
 * row's remove action sits in its top-right corner.
 */

import { useState } from "react";
import { CloseIcon, PlusIcon } from "@/components/icons";
import { ReorderGrip } from "@/components/reorder/ReorderGrip";
import { useReorder } from "@/components/reorder/useReorder";
import { SectionHeading } from "@/components/ui";
import {
  REFERENCE_CONVERSATION_DESCRIPTION,
  REFERENCE_CONVERSATION_LABEL,
  REFERENCE_PROMPT_DESCRIPTION,
  REFERENCE_PROMPT_HINT,
  REFERENCE_PROMPT_LABEL,
} from "@/lib/question-config";
import type { ConfigSectionId } from "@/lib/question-config";
import type { ConfigurationDraft } from "@/components/config/useConfigurationDraft";
import {
  addEditablePromptAttachment,
  addEditableTurn,
  addEditableTurnAttachment,
  addQuestionDraftMaterialAsset,
  moveEditableTurn,
  removeEditablePromptAttachment,
  removeEditableTurn,
  removeEditableTurnAttachment,
  updateEditableTurn,
} from "@/lib/question-draft";
import { isImageMimeType } from "@/lib/extraction/formats";
import { resolveMaterialForwardable } from "@/lib/material-items";
import { referenceAttachmentId } from "@/lib/reference-attachments";
import { isAnswerKeyQuestionType } from "@/lib/types";
import type { MaterialItem, QuestionAssetRecord, ReferenceTurnAttachment } from "@/lib/types";

interface Props {
  draft: ConfigurationDraft;
  /** The section the workbench Index has open (T-R1-273 #318). */
  section: ConfigSectionId;
  /** Approved models that declare vision; an image Reference attachment needs one. */
  visionModels?: string[];
}

/** The Reference surface; the workbench Index mounts exactly one section (#318). */
export function ReferenceSection({ draft, section, visionModels = [] }: Props) {
  const type = draft.question.type;
  if (isAnswerKeyQuestionType(type)) return null;

  return (
    <div className="space-y-6">
      {section === "reference-prompt" && type === "open_ended" ? (
        <ReferencePromptSection draft={draft} visionModels={visionModels} />
      ) : null}

      {section === "reference-conversation" && type === "conversation" ? (
        <ReferenceConversationSection draft={draft} />
      ) : null}
    </div>
  );
}

/**
 * The Single prompt Reference prompt (#410): the one prompt plus its
 * reference-only attachments. Attachments are reference uploads or forwarded
 * eligible Materials; they never appear in the examinee Materials list. A Single
 * prompt has no Files In / Images In capability to author, so eligibility is the
 * Material's shown + Forwardable + clean Asset + deployment gate (the server
 * additionally enforces the vision requirement for images, the per-Turn file
 * limit and the save/Validation gates).
 */
function ReferencePromptSection({ draft, visionModels }: { draft: ConfigurationDraft; visionModels: readonly string[] }) {
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const assetsById = new Map(draft.materialAssets.map((asset) => [asset.id, asset]));
  const maxFiles = draft.limits.maxFilesPerTurn;
  const attachments = draft.referencePromptAttachments;
  const atLimit = attachments.length >= maxFiles;
  const modelSupportsVision = visionModels.includes(draft.modelId);
  const materialAttachOptions: { item: MaterialItem; asset: QuestionAssetRecord }[] = draft.materialItems.flatMap((item) => {
    // Attach to prompt follows Forwardable (#399), not Allow download. Single
    // prompt eligibility does not require Files In / Images In (#410), but the
    // deployment file gate still applies and an image needs a vision-capable
    // pinned Model, so ineligible Materials are not offered.
    if (
      !draft.question.fileCapabilitiesEnabled ||
      item.kind !== "file" ||
      item.assetId === undefined ||
      !item.disclosure.shownToExaminee ||
      !resolveMaterialForwardable(item.disclosure)
    ) {
      return [];
    }
    const asset = assetsById.get(item.assetId);
    if (!asset || asset.scanStatus !== "clean") return [];
    if (isImageMimeType(asset.mimeType) && !modelSupportsVision) return [];
    return [{ item, asset }];
  });
  const attachmentLabel = (attachment: ReferenceTurnAttachment): string => {
    if (attachment.source === "upload") {
      return assetsById.get(attachment.assetId ?? -1)?.filename ?? `Asset ${attachment.assetId ?? "(missing)"}`;
    }
    return draft.materialItems.find((item) => item.id === attachment.materialItemId)?.title ?? attachment.materialItemId ?? "Material";
  };
  const addAttachment = (attachment: ReferenceTurnAttachment) => {
    if (atLimit) {
      setUploadError(`A Reference prompt can carry at most ${maxFiles} file${maxFiles === 1 ? "" : "s"}.`);
      return;
    }
    setUploadError(null);
    draft.updateDraft((current) => addEditablePromptAttachment(current, attachment));
  };
  const uploadReferenceFile = async (file: File) => {
    setUploadError(null);
    if (!draft.question.fileCapabilitiesEnabled) {
      setUploadError("File Material Items are disabled for this deployment (FILE_CAPABILITIES_ENABLED).");
      return;
    }
    if (isImageMimeType(file.type) && !modelSupportsVision) {
      setUploadError("An image Reference prompt attachment needs a vision-capable Model.");
      return;
    }
    if (attachments.length >= maxFiles) {
      setUploadError(`A Reference prompt can carry at most ${maxFiles} file${maxFiles === 1 ? "" : "s"}.`);
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch(
        `/api/admin/questions/${encodeURIComponent(draft.question.key)}/materials/assets`,
        { method: "POST", body: form },
      );
      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        asset?: QuestionAssetRecord;
        downloadUrl?: string;
      };
      if (!response.ok || !body.ok || !body.asset) {
        throw new Error(body.error ?? "The file could not be uploaded.");
      }
      const asset = body.asset;
      draft.updateDraft((current) => {
        const withAsset = addQuestionDraftMaterialAsset(current, asset, body.downloadUrl);
        return addEditablePromptAttachment(withAsset, {
          id: referenceAttachmentId("upload", asset.id),
          source: "upload",
          assetId: asset.id,
        });
      });
    } catch (error) {
      setUploadError((error as Error).message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <section className="plate scroll-mt-20" id="reference-prompt">
      <div className="plate-head">
        <SectionHeading title={REFERENCE_PROMPT_LABEL} subtitle={REFERENCE_PROMPT_DESCRIPTION} />
      </div>
      <div className="plate-body">
        <div>
          <label className="label" htmlFor="reference-prompt-input">
            {REFERENCE_PROMPT_LABEL}
          </label>
          <p className="hint mb-2">{REFERENCE_PROMPT_HINT}</p>
          <textarea
            id="reference-prompt-input"
            className="textarea min-h-[240px] text-[12.5px]"
            value={draft.referencePrompt}
            onChange={(event) =>
              draft.updateDraft((current) => ({ ...current, referencePrompt: event.target.value }))
            }
          />
          <div className="mt-3 space-y-2">
            <span className="label">Attachments</span>
            {attachments.length === 0 ? (
              <p className="hint">No attachments on this Reference prompt.</p>
            ) : (
              <ul className="space-y-1">
                {attachments.map((attachment) => (
                  <li
                    key={attachment.id}
                    className="flex items-center justify-between gap-2 border border-hairline bg-panel px-2 py-1.5 text-[12px] text-text"
                  >
                    <span className="min-w-0 truncate">{attachmentLabel(attachment)}</span>
                    <button
                      type="button"
                      className="btn btn-quiet btn-sm"
                      aria-label={`Remove attachment ${attachmentLabel(attachment)} from the Reference prompt`}
                      onClick={() => draft.updateDraft((current) => removeEditablePromptAttachment(current, attachment.id))}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {draft.question.fileCapabilitiesEnabled ? (
                <label className="btn btn-secondary btn-sm cursor-pointer">
                  {uploading ? "Uploading…" : "Attach file"}
                  <input
                    type="file"
                    className="sr-only"
                    disabled={uploading || atLimit}
                    aria-label="Attach file to the Reference prompt"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void uploadReferenceFile(file);
                    }}
                  />
                </label>
              ) : null}
              {materialAttachOptions.map(({ item }) => {
                const attached = attachments.some(
                  (attachment) => attachment.source === "material" && attachment.materialItemId === item.id,
                );
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-label={`Attach ${item.title} to the Reference prompt`}
                    disabled={attached || atLimit}
                    onClick={() =>
                      addAttachment({
                        id: referenceAttachmentId("material", item.id),
                        source: "material",
                        materialItemId: item.id,
                      })
                    }
                  >
                    {attached ? "Attached" : "Attach to prompt"}
                  </button>
                );
              })}
            </div>
            <p className="hint">
              Up to {maxFiles} file{maxFiles === 1 ? "" : "s"} per Reference prompt. Attachments are replayed by
              Validation and are never shown to examinees.
            </p>
            {uploadError === null ? null : (
              <p role="alert" className="note note-danger micro">
                {uploadError}
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** The ordered Turn inputs, reordered by the shared grip-only FLIP engine. */
function ReferenceConversationSection({ draft }: { draft: ConfigurationDraft }) {
  const turns = draft.referenceTurns;
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadingTurn, setUploadingTurn] = useState<number | null>(null);
  const assetsById = new Map(draft.materialAssets.map((asset) => [asset.id, asset]));
  const updateTurn = (index: number, patch: { input?: string; attachments?: ReferenceTurnAttachment[] }) =>
    draft.updateDraft((current) => updateEditableTurn(current, index, patch));
  const capabilities = draft.capabilities;
  const fileControlsVisible = draft.question.fileCapabilitiesEnabled && capabilities.filesIn;
  const materialAttachOptions: { item: MaterialItem; asset: QuestionAssetRecord }[] = draft.materialItems.flatMap((item) => {
    // Attach to prompt follows Forwardable (#399), not Allow download.
    if (
      item.kind !== "file" ||
      item.assetId === undefined ||
      !item.disclosure.shownToExaminee ||
      !resolveMaterialForwardable(item.disclosure)
    ) {
      return [];
    }
    const asset = assetsById.get(item.assetId);
    if (!asset || asset.scanStatus !== "clean") return [];
    if (isImageMimeType(asset.mimeType) ? !capabilities.imagesIn : !capabilities.filesIn) return [];
    return [{ item, asset }];
  });
  const uploadReferenceFile = async (turnIndex: number, file: File) => {
    setUploadError(null);
    if (!draft.question.fileCapabilitiesEnabled || !capabilities.filesIn) {
      setUploadError("This Question does not accept files in the conversation.");
      return;
    }
    if (isImageMimeType(file.type) && !capabilities.imagesIn) {
      setUploadError("This Question accepts documents, not images.");
      return;
    }
    setUploadingTurn(turnIndex);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch(
        `/api/admin/questions/${encodeURIComponent(draft.question.key)}/materials/assets`,
        { method: "POST", body: form },
      );
      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        asset?: QuestionAssetRecord;
        downloadUrl?: string;
      };
      if (!response.ok || !body.ok || !body.asset) {
        throw new Error(body.error ?? "The file could not be uploaded.");
      }
      const asset = body.asset;
      draft.updateDraft((current) => {
        const withAsset = addQuestionDraftMaterialAsset(current, asset, body.downloadUrl);
        return addEditableTurnAttachment(withAsset, turnIndex, {
          id: referenceAttachmentId("upload", asset.id),
          source: "upload",
          assetId: asset.id,
        });
      });
    } catch (error) {
      setUploadError((error as Error).message);
    } finally {
      setUploadingTurn(null);
    }
  };
  const attachMaterial = (turnIndex: number, item: MaterialItem) => {
    draft.updateDraft((current) =>
      addEditableTurnAttachment(current, turnIndex, {
        id: referenceAttachmentId("material", item.id),
        source: "material",
        materialItemId: item.id,
      }),
    );
  };
  const attachmentLabel = (attachment: ReferenceTurnAttachment): string => {
    if (attachment.source === "upload") {
      return assetsById.get(attachment.assetId ?? -1)?.filename ?? `Asset ${attachment.assetId ?? "(missing)"}`;
    }
    return draft.materialItems.find((item) => item.id === attachment.materialItemId)?.title ?? attachment.materialItemId ?? "Material";
  };
  const addTurn = () => draft.updateDraft((current) => addEditableTurn(current));
  const moveTurn = (from: number, to: number) => draft.updateDraft((current) => moveEditableTurn(current, from, to));
  const removeTurn = (index: number) => draft.updateDraft((current) => removeEditableTurn(current, index));
  const { containerRef, liveMessage } = useReorder({
    onMove: moveTurn,
    itemLabel: (index) => `Turn ${index + 1}`,
  });

  return (
    <section className="plate scroll-mt-20" id="reference-conversation">
      <div className="plate-head">
        <SectionHeading title={REFERENCE_CONVERSATION_LABEL} subtitle={REFERENCE_CONVERSATION_DESCRIPTION} />
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          aria-label="Add turn"
          title="Add turn"
          onClick={addTurn}
        >
          <PlusIcon className="icon-sm" />
        </button>
      </div>
      <div className="plate-body">
        {turns.length === 0 ? (
          <p className="empty-body">No reference turns yet. Add a turn so Validation can replay the conversation.</p>
        ) : (
          <div ref={containerRef} className="space-y-3" data-reorder-list>
            {turns.map((turn, index) => (
              <div
                key={turn.id}
                className="relative grid gap-3 border border-rule bg-paper p-3 pr-12"
                data-reorder-item
                data-item-label={`Turn ${index + 1}`}
              >
                <div className="flex items-start gap-3">
                  <ReorderGrip label={`Turn ${index + 1}`} />
                  <div className="min-w-0 flex-1">
                    <label className="label" htmlFor={`turn-input-${index}`}>
                      Turn {index + 1} input
                    </label>
                    <textarea
                      id={`turn-input-${index}`}
                      className="textarea min-h-[90px] text-[12.5px]"
                      value={turn.input}
                      onChange={(event) => updateTurn(index, { input: event.target.value })}
                    />
                    <div className="mt-2 space-y-2">
                      <span className="label">Attachments</span>
                      {turn.attachments.length === 0 ? (
                        <p className="hint">No attachments on this Turn.</p>
                      ) : (
                        <ul className="space-y-1">
                          {turn.attachments.map((attachment) => (
                            <li
                              key={attachment.id}
                              className="flex items-center justify-between gap-2 border border-hairline bg-panel px-2 py-1.5 text-[12px] text-text"
                            >
                              <span className="min-w-0 truncate">{attachmentLabel(attachment)}</span>
                              <button
                                type="button"
                                className="btn btn-quiet btn-sm"
                                aria-label={`Remove attachment ${attachmentLabel(attachment)} from Turn ${index + 1}`}
                                onClick={() =>
                                  draft.updateDraft((current) =>
                                    removeEditableTurnAttachment(current, index, attachment.id),
                                  )
                                }
                              >
                                Remove
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      {capabilities.filesIn ? (
                        <div className="flex flex-wrap items-center gap-2">
                          {draft.question.fileCapabilitiesEnabled ? (
                            <label className="btn btn-secondary btn-sm cursor-pointer">
                              {uploadingTurn === index ? "Uploading…" : "Attach file"}
                              <input
                                type="file"
                                className="sr-only"
                                disabled={uploadingTurn !== null}
                                aria-label={`Attach file to Turn ${index + 1}`}
                                onChange={(event) => {
                                  const file = event.target.files?.[0];
                                  event.target.value = "";
                                  if (file) void uploadReferenceFile(index, file);
                                }}
                              />
                            </label>
                          ) : null}
                          {materialAttachOptions.map(({ item }) => {
                            const attached = turn.attachments.some(
                              (attachment) =>
                                attachment.source === "material" && attachment.materialItemId === item.id,
                            );
                            return (
                              <button
                                key={item.id}
                                type="button"
                                className="btn btn-secondary btn-sm"
                                aria-label={`Attach ${item.title} to prompt on Turn ${index + 1}`}
                                disabled={attached}
                                onClick={() => attachMaterial(index, item)}
                              >
                                {attached ? "Attached" : "Attach to prompt"}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="hint">
                          Attachments are available only when this Question enables Files In on the Capabilities section.
                        </p>
                      )}
                      {uploadError === null ? null : (
                        <p role="alert" className="note note-danger micro">
                          {uploadError}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center text-faint hover:text-signal"
                  aria-label={`Remove Turn ${index + 1}`}
                  title={`Remove Turn ${index + 1}`}
                  onClick={() => removeTurn(index)}
                >
                  <CloseIcon className="icon icon-sm" aria-hidden="true" />
                </button>
              </div>
            ))}
            <span className="sr-only" role="status" aria-live="polite">
              {liveMessage}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
