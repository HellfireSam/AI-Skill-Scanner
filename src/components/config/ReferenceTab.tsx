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
  addEditableTurn,
  moveEditableTurn,
  removeEditableTurn,
  updateEditableTurn,
} from "@/lib/question-draft";

interface Props {
  draft: ConfigurationDraft;
  /** The section the workbench Index has open (T-R1-273 #318). */
  section: ConfigSectionId;
}

/** The Reference surface; the workbench Index mounts exactly one section (#318). */
export function ReferenceSection({ draft, section }: Props) {
  const type = draft.question.type;
  if (type === "multiple_choice") return null;

  return (
    <div className="space-y-6">
      {section === "reference-prompt" && type === "open_ended" ? (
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
            </div>
          </div>
        </section>
      ) : null}

      {section === "reference-conversation" && type === "conversation" ? (
        <ReferenceConversationSection draft={draft} />
      ) : null}
    </div>
  );
}

/** The ordered Turn inputs, reordered by the shared grip-only FLIP engine. */
function ReferenceConversationSection({ draft }: { draft: ConfigurationDraft }) {
  const turns = draft.referenceTurns;
  const updateTurn = (index: number, patch: { input: string }) =>
    draft.updateDraft((current) => updateEditableTurn(current, index, patch));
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
