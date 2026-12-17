/**
 * The Session runner's delivery-mode seam (#353).
 *
 * One Session runner owns the take surface for all four mount points: the
 * employee's direct Session, the Assessment Attempt journey, the admin Question
 * preview and the admin Assessment preview. The four mounts differ only in how
 * the Session is delivered, so that difference lives here as three adapters —
 * **direct**, **Attempt** and **Preview** — behind one small interface:
 *
 * - the `POST /api/sessions` start payload;
 * - whether the Attempt clock and Attempt handoff apply;
 * - which live Session the mount resumes;
 * - where a finished or expired Session goes;
 * - the Preview disclosure.
 *
 * The policies that follow from a delivery (whether the per-Session time block
 * shows and gates, auto-submit at zero, whether the Materials viewer starts
 * open, the Conversation Submit confirmation and the single-turn retry label and
 * measured time) are derived from the adapter's mode, Attempt context and
 * Preview scope by the helpers below — the seam itself carries no extra flags.
 *
 * The rest — the Conversation and single-turn workspaces, transcript and
 * Event-stream recovery, Turn editing, uploads, Stop and the materials
 * workspace — is delivery-independent and lives in the runner itself.
 *
 * `SessionDelivery` is the serializable description a server page hands to the
 * client `SessionRunner`; `deliveryAdapter` interprets it into an adapter the
 * runner and the headless controller share.
 */

import type { AttemptRunnerContext } from "@/components/assessment-attempt/attempt-context";

/** How a Session is delivered to the take surface. */
export type DeliveryMode = "direct" | "attempt" | "preview";

/** The two Question surfaces the Session runner owns. */
export type SessionSurface = "conversation" | "single_turn";

/** A live Session the take route found and the runner should resume. */
export interface ResumeSession {
  sessionId: number;
  startedAt: string;
}

/** The `POST /api/sessions` body a delivery sends. */
export interface SessionStartPayload {
  questionKey: string;
  assessmentId?: number;
  attempt?: number;
}

/** Which Preview mount is in play: one Question, or an Assessment's journey. */
export type PreviewScope = "question" | "assessment";

/**
 * The serializable delivery description built by the four take pages.
 *
 * Every fact a mount knows about its delivery is here; the runner reads the
 * interpreted adapter, never a scattered mode flag.
 */
export type SessionDelivery =
  | {
      mode: "direct";
      /** The employee home: the back/exit link and where a finished Conversation returns. */
      homeHref: string;
      resume: ResumeSession | null;
    }
  | {
      mode: "attempt";
      attempt: AttemptRunnerContext;
      resume: ResumeSession | null;
      /** The employee home: the header back link and where a closed Session returns. */
      homeHref: string;
    }
  | {
      mode: "preview";
      scope: PreviewScope;
      /** Why a not-ready Question may still be previewed, word for word; null when Ready. */
      warning: string | null;
      backHref: string;
      backLabel: string;
      exitHref?: string;
    };

/**
 * What a finished or expired Session does on each surface.
 *
 * - `leave`: the Session navigates away (the direct employee take returns to the
 *   employee home, for either surface — never an immediate per-Question result).
 * - `session-report`: a Conversation navigates to its stored Session report.
 * - `attempt-handoff`: an Attempt stays on the Question and hands off to the
 *   Assessment (Next question / Submit assessment).
 * - `result`: a Preview single-turn Session stays and renders the result footer
 *   with its Session-report link.
 * - `stay`: the surface stays put (the Assessment preview journey shell owns
 *   the next step).
 */
export type FinishOutcome =
  | { kind: "leave"; href: string }
  | { kind: "session-report" }
  | { kind: "attempt-handoff"; attempt: AttemptRunnerContext }
  | { kind: "result"; note: string; reportLink: boolean; newAttempt: boolean }
  | { kind: "stay" };

/** The Preview disclosure facts the runner needs; null outside Preview mode. */
export interface PreviewDisclosure {
  scope: PreviewScope;
  /** Why a not-ready Question may still be previewed, word for word; null when Ready. */
  warning: string | null;
}

/** The single-turn result footer a `result` finish outcome renders. */
export interface SingleTurnResultFooter {
  note: string;
  reportLink: boolean;
  newAttempt: boolean;
}

/**
 * The delivery-mode seam.
 *
 * Small on purpose: each member is a decision that genuinely differs between
 * the direct, Attempt and Preview mounts. A new delivery mode is one adapter,
 * not a fourth copied runner.
 */
export interface DeliveryAdapter {
  readonly mode: DeliveryMode;
  /** The body sent to `POST /api/sessions` for a new Session. */
  startPayload(questionKey: string): SessionStartPayload;
  /** The Attempt context driving the shell bar, clock and handoff; null outside Attempt mode. */
  readonly attempt: AttemptRunnerContext | null;
  /** The live Session the mount resumes; null in Preview mode. */
  readonly resume: ResumeSession | null;
  /** How a finished or expired Session is surfaced, per Question surface. */
  finish(surface: SessionSurface): FinishOutcome;
  /** Preview disclosure facts; null outside Preview mode. */
  readonly preview: PreviewDisclosure | null;
  /** The header/session back link. */
  readonly backHref: string;
  /** The header/session back label. */
  readonly backLabel: string;
  /** The Conversation header Exit target; undefined when the Attempt band owns Exit. */
  readonly exitHref: string | undefined;
  /** The employee home a result or closed Session returns to; null in Preview mode. */
  readonly homeHref: string | null;
}

/** Interprets the page's serializable delivery into its adapter. */
export function deliveryAdapter(spec: SessionDelivery): DeliveryAdapter {
  switch (spec.mode) {
    case "direct":
      return directDelivery(spec);
    case "attempt":
      return attemptDelivery(spec);
    case "preview":
      return previewDelivery(spec);
  }
}

/**
 * The employee's direct take: a Session under the Question alone.
 *
 * Neither surface shows an immediate per-Question result or a Session-report
 * link (#366): finishing a direct Session returns to the employee home. The
 * Session is still scored and recorded behind the scenes for the admin Session
 * report; the employee reads consolidated Assessment reports instead.
 */
function directDelivery(spec: Extract<SessionDelivery, { mode: "direct" }>): DeliveryAdapter {
  return {
    mode: "direct",
    startPayload: (questionKey) => ({ questionKey }),
    attempt: null,
    resume: spec.resume,
    finish: () => ({ kind: "leave", href: spec.homeHref }),
    preview: null,
    backHref: spec.homeHref,
    backLabel: "Employee home",
    exitHref: spec.homeHref,
    homeHref: spec.homeHref,
  };
}

/** The Assessment Attempt journey: one clock, server-driven expiry and handoff. */
function attemptDelivery(spec: Extract<SessionDelivery, { mode: "attempt" }>): DeliveryAdapter {
  return {
    mode: "attempt",
    startPayload: (questionKey) => ({
      questionKey,
      assessmentId: spec.attempt.assessmentId,
      attempt: spec.attempt.attemptNumber,
    }),
    attempt: spec.attempt,
    resume: spec.resume,
    finish: () => ({ kind: "attempt-handoff", attempt: spec.attempt }),
    preview: null,
    backHref: spec.homeHref,
    backLabel: "Employee home",
    exitHref: undefined,
    homeHref: spec.homeHref,
  };
}

/**
 * A Preview Run. Both admin mounts share this adapter; the `scope` carries the
 * two mount differences the journey shell and report flow need:
 *
 * - a **Question** preview ends on the Session report (Conversation navigates
 *   there, single-turn keeps the View report link and New attempt);
 * - an **Assessment** preview stays on the journey shell for the next Question
 *   or Finish preview and never enforces the Session time limit the shell shows.
 */
function previewDelivery(spec: Extract<SessionDelivery, { mode: "preview" }>): DeliveryAdapter {
  const assessment = spec.scope === "assessment";
  return {
    mode: "preview",
    startPayload: (questionKey) => ({ questionKey }),
    attempt: null,
    resume: null,
    finish: (surface) => {
      if (!assessment) {
        return surface === "conversation"
          ? { kind: "session-report" }
          : {
              kind: "result",
              note: "Preview Session stored — the Session report is read-only",
              reportLink: true,
              newAttempt: true,
            };
      }
      return surface === "conversation"
        ? { kind: "stay" }
        : {
            kind: "result",
            note: "Preview Run stored — the Session report is read-only",
            reportLink: true,
            newAttempt: false,
          };
    },
    preview: { scope: spec.scope, warning: spec.warning },
    backHref: spec.backHref,
    backLabel: spec.backLabel,
    exitHref: spec.exitHref ?? spec.backHref,
    homeHref: null,
  };
}

/**
 * Whether the per-Session time block shows and applies: direct, Attempt and a
 * Question preview track the Session's own time; an Assessment preview shows
 * the Assessment limit for reference only and never enforces it.
 */
export function sessionTimeActive(delivery: DeliveryAdapter): boolean {
  return delivery.preview?.scope !== "assessment";
}

/** Same forwarded Material Item set, regardless of the order they were toggled (#409). */
export function sameForwardedMaterialIds(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return left.length === right.length && left.every((id) => right.includes(id));
}

/**
 * Whether a Single prompt's saved quiz answer equals the current draft: the
 * saved prompt text exists and matches, and the forwarded Material set is
 * unchanged (#409). An attachment-only change is a changed answer, so it starts
 * a new Session and is persisted by the quiz autosave.
 */
export function singlePromptAnswerUnchanged(args: {
  savedInput: string | null;
  input: string;
  savedForwardedIds: readonly string[];
  forwardedIds: readonly string[];
}): boolean {
  return (
    args.savedInput !== null &&
    args.savedInput === args.input &&
    sameForwardedMaterialIds(args.savedForwardedIds, args.forwardedIds)
  );
}

/**
 * Whether a Single prompt draft blocks quiz navigation (#420): a non-empty prompt
 * below its 10-character minimum keeps the existing block, while an empty prompt
 * is a skip. A valid prompt or an unchanged saved answer may advance.
 */
export function quizPromptBlocksNavigation(input: string): boolean {
  const trimmed = input.trim();
  return trimmed.length > 0 && trimmed.length < 10;
}

/**
 * Whether the current single-turn quiz draft is a skip rather than a saved
 * answer (#420): an empty Multiple choice, an untouched Ordering scramble, or an
 * empty/below-minimum Single prompt. A touched Ordering arrangement and a valid
 * Single prompt are saved.
 */
export function singleTurnQuizAnswerIsSkipped(args: {
  isMultipleChoice: boolean;
  isOrdering: boolean;
  savedSessionId: number | null;
  selectionLength: number;
  prompt: string;
  orderingTouched: boolean;
}): boolean {
  if (args.isOrdering) return !args.orderingTouched;
  // An empty Multiple choice draft is a skip even when an earlier selection was
  // saved and then cleared: never create an empty finished Session record.
  if (args.isMultipleChoice) return args.selectionLength === 0;
  return args.prompt.trim().length < 10;
}

/**
 * How many Questions remain unanswered at Submit (#420), counting the current
 * Question's draft answer once when it will be saved and was not already counted
 * in the server's questionsDone. Skipped Questions count as unanswered and 0.
 */
export function quizUnansweredCount(args: {
  questionTotal: number;
  questionsDone: number;
  currentQuestionAnswered: boolean;
  currentQuestionAlreadyCounted: boolean;
}): number {
  const currentAdditional =
    args.currentQuestionAnswered && !args.currentQuestionAlreadyCounted ? 1 : 0;
  return Math.max(0, args.questionTotal - (args.questionsDone + currentAdditional));
}

/** Whether Submit must confirm first: only when unanswered Questions remain. */
export function quizSubmitNeedsConfirmation(unansweredCount: number): boolean {
  return unansweredCount > 0;
}

/**
 * Whether the single-turn countdown auto-submits at zero. Direct delivery and a
 * Question preview auto-submit; an Attempt's expiry is server-driven and an
 * Assessment preview never enforces the limit.
 */
export function autoSubmitsOnTimeout(delivery: DeliveryAdapter): boolean {
  return delivery.mode === "direct" || delivery.preview?.scope === "question";
}

/** Whether the Materials viewer starts with the first shown Material (an Attempt starts closed). */
export function opensMaterialsInitially(delivery: DeliveryAdapter): boolean {
  return delivery.attempt === null;
}

/** Whether the Conversation Submit skips the review dialog (an Attempt owns the one confirmation). */
export function skipsSubmitConfirmation(delivery: DeliveryAdapter): boolean {
  return delivery.attempt !== null;
}

/** The single-turn error action's label. */
export function singleTurnRetryLabel(delivery: DeliveryAdapter): string {
  return delivery.mode === "attempt" || delivery.preview?.scope === "assessment"
    ? "Reload"
    : "Start a new attempt";
}

/**
 * Measures the `timeSpentMs` a submitted single-turn Turn records. Direct,
 * Attempt and Question-preview times are capped at the Question's limit (an
 * auto-submit records the full limit); an Assessment preview records the
 * elapsed time uncapped for its in-memory report.
 */
export function measureTimeSpent(
  delivery: DeliveryAdapter,
  args: { auto: boolean; elapsedMs: number; limitSeconds: number },
): number {
  if (delivery.preview?.scope === "assessment") return Math.max(0, args.elapsedMs);
  if (args.auto) return args.limitSeconds * 1000;
  return Math.min(args.elapsedMs, args.limitSeconds * 1000);
}

/**
 * The admin Question preview's context banner: the one Preview Run disclosure
 * plus any not-ready reason word for word. The Assessment preview carries its
 * own journey-shell disclosure instead.
 */
export function previewQuestionBanner(warning: string | null): { label: string; parts: string[] } {
  return {
    label: "Preview",
    parts: [
      "Examinee view · Preview Run — no Attempt recorded",
      ...(warning === null ? [] : [`Not Ready — ${warning} The preview still runs; employees are gated.`]),
    ],
  };
}

/**
 * The route a terminal Conversation navigates to under a finish outcome, or
 * null when the surface stays (an Attempt handoff, an Assessment preview or an
 * abandoned Session with no report).
 */
export function conversationFinishHref(
  outcome: FinishOutcome,
  sessionId: number | null,
): string | null {
  if (outcome.kind === "leave") return outcome.href;
  if (outcome.kind === "session-report") {
    return sessionId === null ? null : `/sessions/${sessionId}`;
  }
  return null;
}

/** The single-turn result footer for a `result` finish outcome, else null. */
export function singleTurnResultFooter(outcome: FinishOutcome): SingleTurnResultFooter | null {
  if (outcome.kind !== "result") return null;
  return { note: outcome.note, reportLink: outcome.reportLink, newAttempt: outcome.newAttempt };
}
