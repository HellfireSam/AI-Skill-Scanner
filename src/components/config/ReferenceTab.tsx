"use client";

/**
 * The Reference conversation tab: Test cases and Reference Answers (Open-Ended)
 * or the Reference conversation turns a Validation replay runs (Conversation).
 *
 * Structural in #181 (the tab split) and refreshed in #183: the fourth tab is
 * named **Reference conversation** with the one-line description `Validation
 * replays this conversation`, its content starts on the same left edge as the
 * other tabs (no extra inner indent), and Turn removal uses the cross icon while
 * the ↑↓ reordering controls stay.
 *
 * Refreshed again in #198: the section head offers one icon-only `+` (accessible
 * name and title **Add turn**), and a Turn carries only its input under a
 * **Turn X input** heading — the optional per-Turn label is retired from the
 * authored Reference Conversation (a legacy stored label is dropped on re-save).
 */

import { ArrowDownIcon, ArrowUpIcon, CloseIcon, PlusIcon } from "@/components/icons";
import { SectionHeading, Stamp } from "@/components/ui";
import {
  REFERENCE_CONVERSATION_DESCRIPTION,
  REFERENCE_CONVERSATION_LABEL,
} from "@/lib/question-config";
import type { ConfigSectionId } from "@/lib/question-config";
import type { ConfigurationDraft } from "@/components/config/useConfigurationDraft";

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
        <section className="plate scroll-mt-20" id="test-cases">
          <div className="plate-head">
            <SectionHeading title="Test cases and Reference Answers" />
            <div className="flex items-center gap-2">
              <Stamp tone="neutral">
                {draft.testCases.length} case{draft.testCases.length === 1 ? "" : "s"}
              </Stamp>
              <button type="button" className="btn btn-secondary btn-sm" onClick={draft.addTestCase}>
                Add Test Case
              </button>
            </div>
          </div>
          {draft.testCases.length === 0 ? (
            <div className="empty">
              <div className="empty-title">No Test Cases yet</div>
              <div className="empty-body">
                Add a Test Case with its input material and Reference Answer. Without one the Question cannot be
                validated and stays Not Ready.
              </div>
            </div>
          ) : (
            <div className="plate-body space-y-3">
              {draft.testCases.map((testCase, index) => (
                <details key={index} className="border border-rule bg-paper" open={index === 0}>
                  <summary className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2">
                    <span className="flex items-center gap-2">
                      <span className="text-[12px] font-medium text-graphite">
                        {testCase.label || `Test Case ${index + 1}`}
                      </span>
                      {testCase.isLiveCase ? <Stamp tone="measure">Live run case</Stamp> : null}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => draft.removeTestCase(index)}
                    >
                      Remove
                    </button>
                  </summary>
                  <div className="grid gap-4 border-t border-rule p-3 sm:grid-cols-2">
                    <div>
                      <label className="label" htmlFor={`tc-label-${index}`}>
                        Label
                      </label>
                      <input
                        id={`tc-label-${index}`}
                        className="input"
                        value={testCase.label}
                        onChange={(event) => draft.updateTestCase(index, { label: event.target.value })}
                      />
                    </div>
                    <div>
                      <label className="label" htmlFor={`tc-id-${index}`}>
                        Test Case id
                      </label>
                      <input
                        id={`tc-id-${index}`}
                        className="input text-[12px]"
                        value={testCase.id}
                        onChange={(event) => draft.updateTestCase(index, { id: event.target.value })}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="label" htmlFor={`tc-input-${index}`}>
                        Input material
                      </label>
                      <textarea
                        id={`tc-input-${index}`}
                        className="textarea min-h-[140px] text-[12.5px]"
                        value={testCase.input}
                        onChange={(event) => draft.updateTestCase(index, { input: event.target.value })}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="label" htmlFor={`tc-answer-${index}`}>
                        Reference Answer (the prompt Validation replays)
                      </label>
                      <textarea
                        id={`tc-answer-${index}`}
                        className="textarea min-h-[140px] text-[12.5px]"
                        value={testCase.referenceAnswer}
                        onChange={(event) => draft.updateTestCase(index, { referenceAnswer: event.target.value })}
                      />
                    </div>
                    <label className="flex items-center gap-2 sm:col-span-2">
                      <input
                        type="radio"
                        name="live-test-case"
                        className="checkbox"
                        checked={testCase.isLiveCase}
                        onChange={() => draft.setLiveTestCase(index)}
                      />
                      <span className="text-[12.5px] text-graphite">
                        Use this as the live-run case the examinee and the agent see
                      </span>
                    </label>
                  </div>
                </details>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {section === "reference-conversation" && type === "conversation" ? (
        <section className="plate scroll-mt-20" id="reference-conversation">
          <div className="plate-head">
            <SectionHeading
              title={REFERENCE_CONVERSATION_LABEL}
              subtitle={REFERENCE_CONVERSATION_DESCRIPTION}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-label="Add turn"
              title="Add turn"
              onClick={draft.addTurn}
            >
              <PlusIcon className="icon-sm" />
            </button>
          </div>
          <div className="plate-body space-y-3">
            {draft.referenceTurns.map((turn, index) => (
              <div key={index} className="grid gap-3 border border-rule bg-paper p-3 sm:grid-cols-[1fr_auto]">
                <div>
                  <label className="label" htmlFor={`turn-input-${index}`}>
                    Turn {index + 1} input
                  </label>
                  <textarea
                    id={`turn-input-${index}`}
                    className="textarea min-h-[90px] text-[12.5px]"
                    value={turn.input}
                    onChange={(event) => draft.updateTurn(index, { input: event.target.value })}
                  />
                </div>
                <div className="flex flex-row gap-1.5 sm:flex-col sm:self-start">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-label={`Move Turn ${index + 1} up`}
                    title={`Move Turn ${index + 1} up`}
                    disabled={index === 0}
                    onClick={() => draft.moveTurn(index, -1)}
                  >
                    <ArrowUpIcon className="icon icon-sm" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-label={`Move Turn ${index + 1} down`}
                    title={`Move Turn ${index + 1} down`}
                    disabled={index === draft.referenceTurns.length - 1}
                    onClick={() => draft.moveTurn(index, 1)}
                  >
                    <ArrowDownIcon className="icon icon-sm" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet px-2 text-faint hover:text-signal"
                    aria-label={`Remove Turn ${index + 1}`}
                    title={`Remove Turn ${index + 1}`}
                    onClick={() => draft.removeTurn(index)}
                  >
                    <CloseIcon className="icon icon-sm" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
