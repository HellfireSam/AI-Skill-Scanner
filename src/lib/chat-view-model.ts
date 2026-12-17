/**
 * Pure Conversation chat view-model (spec #63, Wave 2).
 *
 * The transcript reducer owns Session truth. This module owns *message
 * placement*: it projects that state into the ordered list of chat items the
 * chatbot Examinee View renders — user messages with the files they carried,
 * agent replies with their markdown body, collapsible activity steps and the
 * deliverables they produced, and inline system messages that never take a Turn
 * number. It also owns the chat surface's header and composer copy (#140): the
 * Session-token measure behind the header's ring and the composer's placeholder
 * for each state. It never touches the network, the database or the DOM, so
 * message placement, attachment ownership and notice ordering are unit-testable
 * without a browser (`npm run test:chat-view-model`).
 */

import { activeTranscript, displacedTurnCount } from "./conversation-transcript";
import type { ConversationTranscriptState, ConversationTurnView } from "./conversation-transcript";
import { guardrailNoticeTitle, type GuardrailNoticeCopy } from "./guardrail-notices";
import { SESSION_STATUS_COPY } from "./vocabulary";
import type { InterruptedAttemptState } from "./engine/types";
import type { ExamineeMaterialItem } from "./examinee-view";
import type { TurnInputEvidence } from "./engine/types";
import type { SessionTokenUsage } from "./session-limits";

export type ChatSystemTone = "info" | "warn" | "error";

/** An inline system message: no avatar, no Turn number, never counted as a Turn. */
export interface ChatSystemItem {
  kind: "system";
  key: string;
  tone: ChatSystemTone;
  /** A short bold lead-in naming what happened. */
  title?: string;
  /** The notice body; absent on a title-only notice such as Session started. */
  text?: string;
  /** A Turn failure can be dismissed once it has been read. */
  dismissible?: boolean;
}

/** A file the examinee attached, or a Material they forwarded, on the Turn's message. */
export interface ChatAttachment {
  key: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  source: TurnInputEvidence["source"];
  kind: TurnInputEvidence["kind"];
  downloadUrl: string | null;
  imagePreviewUrl: string | null;
  extractedCharacterCount: number | null;
}

/** One step in the collapsible activity timeline of an agent Turn. */
export interface ChatActivityStep {
  key: string;
  label: string;
  state: "done" | "failed" | "running";
}

/**
 * A generated document download card inside the agent message that produced it.
 *
 * The approved prototype calls these "Deliverables" and the ticket keeps that
 * label; in the frozen evidence contract they are generated **Artifacts**, and
 * the Submission's Deliverable is a scoring dimension — the two must not be
 * conflated in prose.
 */
export interface ChatDeliverable {
  key: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  downloadUrl: string | null;
}

export interface ChatUserItem {
  kind: "user";
  key: string;
  /** Event sequence anchor used to order the item against inline notices. */
  seq: number;
  turnId: number | null;
  /**
   * The visible active-path Turn number, or null for a message that never became
   * a Turn — a guardrail-refused prompt is an ordinary examinee message with no
   * Turn number (#177).
   */
  turnNumber: number | null;
  input: string;
  attachments: ChatAttachment[];
  /** Branching is enabled and the Session is still active. */
  canEdit: boolean;
}

export interface ChatAgentItem {
  kind: "agent";
  key: string;
  seq: number;
  turnId: number | null;
  output: string | null;
  tokensTotal: number | null;
  durationMs: number | null;
  modelId: string | null;
  steps: ChatActivityStep[];
  deliverables: ChatDeliverable[];
  /** Branching is enabled and the Session is still active: offer regenerate. */
  canRegenerate: boolean;
  /** The Turn is still being generated: show the working state, not a reply. */
  streaming: boolean;
}

/**
 * A Turn the examinee stopped while the Agent was replying (#108): the message
 * they wrote, flagged as not counted toward the Attempt, with one "Turn stopped"
 * notice. It has no Turn number and no action, and is never part of the Active
 * Path. (A guardrail-refused prompt is different: it renders as an ordinary
 * examinee message followed by an ordinary refusal reply — no flag, no notice.)
 */
export interface ChatInterruptedItem {
  kind: "interrupted";
  key: string;
  /** The `turn_interrupted` Event sequence: where it happened. */
  seq: number;
  input: string;
  /** How long the attempt ran before it was stopped. */
  elapsedMs: number;
  notice: GuardrailNoticeCopy;
}

export type ChatItem = ChatUserItem | ChatAgentItem | ChatSystemItem | ChatInterruptedItem;

/** Everything the projection needs that is not Session state. */
export interface ChatRenderContext {
  /** A Preview Session is disclosed once in the header, never as an Attempt. */
  preview: boolean;
  /** Examinee-visible Material Items, used to resolve forwarded Material links. */
  materials: readonly ExamineeMaterialItem[];
  /** A Preview of a not-ready Conversation: the operator-visible readiness reason. */
  previewWarning: string | null;
  /** A real connection problem, surfaced only after the client exhausted retries. */
  connectionNotice: string | null;
  /** A finish attempt that failed; rendered inline as well as beside the action. */
  finishError: string | null;
}

/* ------------------------------------------------ header and composer copy
   The chat surface's presentation copy lives with the rest of its view model so
   the wording and the measure are testable without a browser (#140). */

/** The composer's accessible name (#140): one plain word for the message box. */
export const COMPOSER_ACCESSIBLE_NAME = "Message";

/**
 * The composer placeholder (#140, #197): one plain prompt in every state.
 *
 * Streaming, edit mode and the file capability no longer fork the placeholder;
 * the tray's hint line, edit strip and attachment control carry that state's copy.
 * The `state` argument stays part of the signature so the composer keeps passing
 * its state to one helper.
 */
export function composerPlaceholder(_state: { streaming: boolean; editMode: boolean; filesIn: boolean }): string {
  return "Message the agent…";
}

/**
 * The Session header's one provenance line: the Question Type and the model, and
 * nothing else. A Preview is flagged separately in the header; the harness version
 * is no longer exposed anywhere on the examinee surface (#177).
 */
export function chatSubline(modelId: string | null): string {
  return `Conversation · ${modelId ?? "model pending"}`;
}

/**
 * The single-turn Session header's sub-line (T-R1-271): the Question Type, and
 * for the answer-key types the one constraint marker the answer pane repeats —
 * Multiple choice's selection rule, or Ordering's arrangement instruction (#402).
 */
export function singleTurnSubline(
  type: "multiple_choice" | "ordering" | "open_ended",
  multiSelect: boolean,
): string {
  if (type === "multiple_choice") {
    return `Multiple choice · ${multiSelect ? "select all that apply" : "single-select"}`;
  }
  if (type === "ordering") return "Ordering · arrange the items in order";
  return "Single prompt";
}

/** The transcript's empty state: conventional wording, no terminal full stop (#177). */
export const CHAT_EMPTY_STATE = "No messages yet. Send your first message below";

/**
 * The Agent's refusal reply for a guardrail-refused prompt (#177). The refusal is
 * presented as an ordinary Agent reply: no guardrail label, category or warning.
 */
export const REFUSAL_REPLY = "I can't help with that request.";

/** The working row's status word while a reply streams (#177). */
export const WORKING_STATUS_LABEL = "Thinking…";

/** The open activity timeline's heading while the Agent works (#177). */
export const ACTIVITY_WORKING_LABEL = "Working through your request";

/** The activity step that reads the examinee's message (#177). */
export const STEP_READ_LABEL = "Reading your message";

/** The activity step shown while the reply streams (#177). */
export const STEP_WRITE_LABEL = "Writing the response…";

/**
 * The activity step for one Tool call: document creation has its own words, and
 * any other Tool keeps its plain recorded name.
 */
export function toolStepLabel(toolName: string): string {
  return toolName === "create_document" ? "Preparing the document" : `Used ${toolName}`;
}

/** The collapsible activity timeline's summary: what is happening, or Show N steps. */
export function activitySummary(streaming: boolean, count: number): string {
  if (streaming) return ACTIVITY_WORKING_LABEL;
  return `Show ${count} step${count === 1 ? "" : "s"}`;
}

/**
 * The composer's one-line hint for its current state (#177). The Enter hint is
 * unchanged; an in-flight reply says what replying means for the draft.
 */
export function composerHint(state: { uploading: boolean; streaming: boolean; stopping: boolean }): string {
  if (state.uploading) return "Uploading…";
  if (state.streaming) {
    return state.stopping ? "Stopping the reply…" : "Replying — you can keep typing, or stop the reply";
  }
  return "Enter sends · Shift + Enter for a new line";
}

/** The one-line explanation of what the Session token limit caps (ADR-0043). */
export const SESSION_TOKEN_EXPLANATION =
  "The Session token limit caps every Turn and every model call, hidden reasoning included.";

/** One exact figure row in the ring's tooltip. */
export interface SessionTokenMeasureRow {
  key: string;
  value: string;
}

/**
 * The header's Session-token measure (#140): the ring's geometry, the exact
 * figures its tooltip carries and the ring's accessible name.
 */
export interface SessionTokenMeasure {
  /** Fill of the ring's arc, 0–1; 0 when no limit is recorded. */
  fraction: number;
  tone: "ok" | "warning" | "exhausted";
  /** Whole percentage used; null when no limit is recorded (no percentage). */
  percent: number | null;
  /** The ring's centre text: the percentage used, or the used count with no limit. */
  center: string;
  /** The tooltip's exact figures, in reading order. */
  rows: SessionTokenMeasureRow[];
  /** The one-line explanation the old text block carried in its title. */
  explanation: string;
  /** The state word shown beside the ring when a threshold is crossed; null while ok. */
  stateWord: "Warning" | "Limit reached" | null;
  /** The ring's accessible name, carrying the same numbers as the tooltip. */
  label: string;
}

/**
 * Project one Session's token usage into the header's ring (#140, ADR-0043).
 *
 * The state comes from `sessionTokenUsage`, the same seam the engine enforces
 * with, so the measure and the enforcement cannot disagree. The displayed
 * percentage is floored rather than rounded: a sighted reader must never see 80%
 * before the warning state, and 100% only once the limit is actually spent.
 */
export function sessionTokenMeasure(usage: SessionTokenUsage): SessionTokenMeasure {
  const used = usage.used.toLocaleString();
  if (usage.limit === null) {
    return {
      fraction: 0,
      tone: "ok",
      percent: null,
      center: used,
      rows: [
        { key: "Used", value: used },
        { key: "Session token limit", value: "Not recorded" },
      ],
      explanation: SESSION_TOKEN_EXPLANATION,
      stateWord: null,
      label: `Session tokens: ${used} used. No Session token limit is recorded.`,
    };
  }
  const limit = usage.limit.toLocaleString();
  const remaining = (usage.remaining ?? 0).toLocaleString();
  const exhausted = usage.status === "exhausted";
  const percent = exhausted ? 100 : Math.min(99, Math.floor(usage.ratio * 100));
  const stateWord = usage.status === "exhausted" ? "Limit reached" : usage.status === "warning" ? "Warning" : null;
  const stateNote =
    usage.status === "exhausted"
      ? " The Session token limit is reached; finish and submit what you have."
      : usage.status === "warning"
        ? " Warning: approaching the Session token limit."
        : "";
  return {
    fraction: exhausted ? 1 : Math.min(1, Math.max(0, usage.ratio)),
    tone: usage.status,
    percent,
    center: `${percent}%`,
    rows: [
      { key: "Used", value: used },
      { key: "Session token limit", value: limit },
      { key: "Remaining", value: remaining },
    ],
    explanation: SESSION_TOKEN_EXPLANATION,
    stateWord,
    label: `Session tokens: ${used} of ${limit} used (${percent}%). ${remaining} remaining.${stateNote}`,
  };
}

/** Sort anchors: real Event sequences are integers, so each item gets a unique slot. */
const BEFORE_ALL = -1;
const AFTER_ERROR = Number.MAX_SAFE_INTEGER - 3;
const AFTER_STREAM = Number.MAX_SAFE_INTEGER - 2;
const AFTER_ALL = Number.MAX_SAFE_INTEGER - 1;

interface SortableItem {
  sort: number;
  order: number;
  item: ChatItem;
}

function sortItems(entries: SortableItem[]): ChatItem[] {
  return entries
    .sort((a, b) => (a.sort === b.sort ? a.order - b.order : a.sort - b.sort))
    .map((entry) => entry.item);
}

function attachmentsForTurn(
  turn: ConversationTurnView,
  state: ConversationTranscriptState,
  materials: readonly ExamineeMaterialItem[],
): ChatAttachment[] {
  const artifactsById = new Map(state.artifacts.map((artifact) => [artifact.id, artifact]));
  const materialsById = new Map(materials.map((material) => [material.id, material]));
  return turn.inputs.map((input, index) => {
    const artifact = input.artifactId !== null ? artifactsById.get(input.artifactId) : undefined;
    const material = input.materialItemId !== null ? materialsById.get(input.materialItemId) : undefined;
    // A forwarded Material has no Artifact of its own: the rail already resolves
    // its signed Asset URL, and the message references that same URL.
    const downloadUrl = artifact?.downloadUrl ?? material?.downloadUrl ?? null;
    const previewUrl = material?.previewUrl ?? null;
    const isImage = input.kind === "image";
    return {
      key: `attachment:${turn.id}:${input.artifactId ?? input.materialItemId ?? index}:${index}`,
      filename: input.filename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      source: input.source,
      kind: input.kind,
      downloadUrl,
      imagePreviewUrl: isImage ? (previewUrl ?? downloadUrl) : null,
      extractedCharacterCount: input.extractedCharacterCount,
    };
  });
}

function activitySteps(turn: ConversationTurnView, streaming: boolean): ChatActivityStep[] {
  const steps: ChatActivityStep[] = [{ key: `read:${turn.id}`, label: STEP_READ_LABEL, state: "done" }];
  for (const [index, call] of turn.toolCalls.entries()) {
    steps.push({
      key: `tool:${turn.id}:${call.id ?? index}`,
      label: toolStepLabel(call.name),
      state: call.ok === false ? "failed" : call.ok === true ? "done" : streaming ? "running" : "done",
    });
  }
  for (const [index, invocation] of turn.skillInvocations.entries()) {
    steps.push({
      key: `skill:${turn.id}:${invocation.callId ?? index}`,
      label: `Ran ${invocation.skill} · ${invocation.tool}`,
      state: invocation.ok ? "done" : "failed",
    });
  }
  if (streaming) {
    steps.push({ key: `writing:${turn.id}`, label: STEP_WRITE_LABEL, state: "running" });
  }
  return steps;
}

function deliverablesForTurn(
  turn: ConversationTurnView,
  state: ConversationTranscriptState,
): ChatDeliverable[] {
  return state.artifacts
    .filter((artifact) => artifact.kind === "generated" && artifact.turnId === turn.id)
    .map((artifact) => ({
      key: `deliverable:${artifact.id}`,
      filename: artifact.filename,
      mimeType: artifact.mimeType,
      sizeBytes: artifact.sizeBytes,
      downloadUrl: artifact.downloadUrl,
    }));
}

function tokensTotal(turn: ConversationTurnView): number | null {
  return turn.tokens && typeof turn.tokens.total === "number" ? turn.tokens.total : null;
}

/**
 * The one terminal notice the chat surface still renders: an abandoned Session
 * never becomes an Attempt and the report route has nothing to show, so there is
 * no report to redirect to. Every other terminal state redirects to the Session
 * report instead of rendering a second screen (#177). The state word comes from
 * the central status-vocabulary map, never a hardcoded one (#174).
 */
function abandonedItem(
  state: ConversationTranscriptState,
  context: ChatRenderContext,
): ChatSystemItem | null {
  if (state.status !== "abandoned" || state.sessionId === null) return null;
  return {
    kind: "system",
    key: "system:abandoned",
    tone: "info",
    title: SESSION_STATUS_COPY.abandoned.label,
    text: context.preview
      ? "This Preview Session was abandoned without a Turn, so no Attempt was recorded."
      : "No Attempt was recorded. The Session's recorded work stays available as evidence.",
  };
}

/**
 * Where to place the branch notice when the transcript was loaded from a Session
 * snapshot (the `branch_created` Event is behind the stream's watermark): after
 * the active Turn that took the new branch, which is the one with a displaced
 * sibling under the same parent.
 */
function inferredBranchAnchor(state: ConversationTranscriptState, turns: ConversationTurnView[]): number {
  const displaced = Object.values(state.turns).filter((turn) => !state.activePathTurnIds.includes(turn.id));
  const branchedTurn = turns.find((turn) => displaced.some((sibling) => sibling.parentTurnId === turn.parentTurnId));
  if (!branchedTurn) return (turns.at(-1)?.promptSeq ?? 0) + 0.75;
  return (branchedTurn.agentSeq ?? branchedTurn.promptSeq + 0.5) + 0.25;
}

/**
 * Project the Conversation transcript state into the chat surface's items.
 *
 * Only the active path is rendered. System messages are anchored to the Event
 * sequence that produced them, so a budget warning that landed after a reply
 * renders after it and a guardrail that blocked a Turn renders before its
 * "no reply" body.
 */
export function projectChat(
  state: ConversationTranscriptState,
  context: ChatRenderContext,
): ChatItem[] {
  const entries: SortableItem[] = [];
  let order = 0;
  const push = (sort: number, item: ChatItem): void => {
    entries.push({ sort, order, item });
    order += 1;
  };

  if (state.sessionId !== null) {
    push(BEFORE_ALL, {
      kind: "system",
      key: "system:session-started",
      tone: "info",
      title: "Session started",
    });
  }
  if (context.previewWarning) {
    push(BEFORE_ALL + 0.5, {
      kind: "system",
      key: "system:preview-warning",
      tone: "warn",
      title: "Preview of a not-ready Conversation",
      text: `${context.previewWarning} Employees cannot take this Question until a Reference Conversation replay settles.`,
    });
  }

  // A refused attempt groups the verdict Events that refused it into its one
  // notice; those verdicts must not also render as stacked system messages.
  const groupedVerdictSeqs = new Set(state.refusedAttempts.flatMap((attempt) => attempt.verdictSeqs));
  for (const notice of state.notices) {
    if (groupedVerdictSeqs.has(notice.seq)) continue;
    push(notice.seq, {
      kind: "system",
      key: `system:notice:${notice.seq}`,
      tone: notice.outcome === "block" ? "error" : "warn",
      title: guardrailNoticeTitle(notice.rule, notice.outcome),
      text: notice.reason,
    });
  }

  // A refused prompt keeps its Event position and reads as an ordinary examinee
  // message: verbatim, with no Turn number, stamp, guardrail label or warning,
  // followed by the Agent's plain refusal reply (#177).
  for (const attempt of state.refusedAttempts) {
    push(attempt.seq, {
      kind: "user",
      key: `refused:${attempt.seq}`,
      seq: attempt.seq,
      turnId: null,
      turnNumber: null,
      input: attempt.input,
      attachments: [],
      canEdit: false,
    });
    push(attempt.seq + 0.5, {
      kind: "agent",
      key: `refused-reply:${attempt.seq}`,
      seq: attempt.seq + 0.5,
      turnId: null,
      output: REFUSAL_REPLY,
      tokensTotal: null,
      durationMs: null,
      modelId: null,
      steps: [],
      deliverables: [],
      canRegenerate: false,
      streaming: false,
    });
  }

  // An interrupted Turn keeps its position too, and says plainly that the examinee
  // stopped it and that it is not counted (#108).
  for (const attempt of state.interruptedAttempts) {
    push(attempt.seq, {
      kind: "interrupted",
      key: `interrupted:${attempt.seq}`,
      seq: attempt.seq,
      input: attempt.input,
      elapsedMs: attempt.elapsedMs,
      notice: {
        title: "Turn stopped",
        text: "You stopped this reply before the Agent finished. It was not recorded as a Turn and is not counted toward the Attempt; the Session is still active.",
        tone: "warn",
      },
    });
  }

  const turns = activeTranscript(state);
  const streamingTurnId = state.streaming ? state.streamingTurnId : null;
  const canRegenerate = state.capabilities.branching && state.status === "active" && !state.streaming;

  for (const [index, turn] of turns.entries()) {
    push(turn.promptSeq, {
      kind: "user",
      key: `user:${turn.id}`,
      seq: turn.promptSeq,
      turnId: turn.id,
      turnNumber: index + 1,
      input: turn.examineeInput ?? "",
      attachments: attachmentsForTurn(turn, state, context.materials),
      canEdit: state.capabilities.branching && state.status === "active" && !state.streaming,
    });
    if (turn.id === streamingTurnId) continue;
    push(turn.agentSeq ?? turn.promptSeq + 0.5, {
      kind: "agent",
      key: `agent:${turn.id}`,
      seq: turn.agentSeq ?? turn.promptSeq + 0.5,
      turnId: turn.id,
      output: turn.agentOutput,
      tokensTotal: tokensTotal(turn),
      durationMs: turn.agentDurationMs,
      modelId: turn.modelId,
      steps: activitySteps(turn, false),
      deliverables: deliverablesForTurn(turn, state),
      canRegenerate,
      streaming: false,
    });
  }

  // A branch moved the active path: explain it once, where it happened, and
  // count the displaced Turns that stay in evidence without being numbered.
  if (state.hasBranched) {
    const displaced = displacedTurnCount(state);
    push(state.branchSeq ?? inferredBranchAnchor(state, turns), {
      kind: "system",
      key: "system:branch",
      tone: "info",
      title: "Active path",
      text:
        displaced > 0
          ? `This Turn created a new branch. Only the active path is shown and assessed; ${displaced} displaced Turn${displaced === 1 ? "" : "s"} remain in the Session evidence.`
          : "This Turn created a new branch. Only the active path is shown and assessed.",
    });
  }

  // An appended Turn is optimistic until its `user_prompt` Event lands; an edit
  // or regenerate already has a user message on screen.
  const optimisticallyPending =
    state.streaming && state.pending !== null && state.pending.mode === "append" && state.streamingTurnId === null;
  if (optimisticallyPending && state.pending) {
    push(AFTER_STREAM, {
      kind: "user",
      key: "user:pending",
      seq: state.lastEventSeq,
      turnId: null,
      turnNumber: turns.length + 1,
      input: state.pending.input,
      attachments: [],
      canEdit: false,
    });
  }

  if (state.streaming) {
    const streamingTurn = streamingTurnId !== null ? state.turns[streamingTurnId] : undefined;
    push(AFTER_STREAM, {
      kind: "agent",
      key: "agent:streaming",
      seq: state.lastEventSeq,
      turnId: streamingTurnId,
      output: null,
      tokensTotal: null,
      durationMs: null,
      modelId: null,
      steps: streamingTurn ? activitySteps(streamingTurn, true) : [
        { key: "read:pending", label: STEP_READ_LABEL, state: "done" },
        { key: "writing:pending", label: STEP_WRITE_LABEL, state: "running" },
      ],
      deliverables: [],
      canRegenerate: false,
      streaming: true,
    });
  }

  if (state.error) {
    // A failed-Turn notice is anchored where the attempt failed, not at the end:
    // it must not slide below a prompt the examinee sends afterwards (#111).
    push(state.error.seq, {
      kind: "system",
      key: "system:error",
      tone: "error",
      title: "That Turn was not recorded",
      text: state.error.message,
      dismissible: true,
    });
  }

  if (context.finishError) {
    push(AFTER_ERROR + 0.1, {
      kind: "system",
      key: "system:finish-error",
      tone: "error",
      title: "The Session was not finished",
      text: context.finishError,
    });
  }

  if (context.connectionNotice) {
    push(AFTER_ERROR + 0.2, {
      kind: "system",
      key: "system:connection",
      tone: "warn",
      title: "Connection",
      text: context.connectionNotice,
    });
  }

  const abandoned = abandonedItem(state, context);
  if (abandoned) push(AFTER_ALL, abandoned);

  return sortItems(entries);
}

/** True when the transcript has nothing to show beyond the Session-started notice. */
export function chatHasTurns(items: readonly ChatItem[]): boolean {
  return items.some((item) => item.kind !== "system");
}
