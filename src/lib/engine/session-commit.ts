/**
 * The Session commit kernel (#354).
 *
 * The one internal writer for the Turn/finish flows under the Session-row lock.
 * Turn commit and Session finish prepare their write plans; this module opens the
 * transaction, locks the Session row, re-checks that it is still active, and
 * applies the plan in the canonical order:
 *
 * - **Turn plan**: insert the Turn, link its input Artifacts, insert generated
 *   Artifacts, insert usage rows, then append the hash-chained Event batch built
 *   from the inserted snapshots.
 * - **Refusal plan**: insert usage rows, append the guardrail/usage events, then
 *   append the one `turn_refused` Event carrying the verdict sequences. This is
 *   the one refusal recorder for pre-flight, screening, Tool-block and post-call
 *   refusals.
 * - **Interruption plan**: insert usage rows, then append the one
 *   `turn_interrupted` Event.
 * - **Finish plan**: append any advisory Events, let Session finish build the
 *   Session-record/judge/projection/terminal writes from the refreshed Event log,
 *   then insert the Session record (`attempts` row), attach its usage, enqueue the
 *   judge job and write the Session projection in the plan's order (the deferred
 *   Open-Ended finish writes the projection before the enqueue; the unscored and
 *   instrumented finishes enqueue first), and append the terminal Event. The
 *   kernel performs those writes; the decision to create a Session record or
 *   enqueue a judge job lives only in Session finish.
 *
 * For these Turn/finish flows the kernel is the only module that calls
 * `appendSessionEvents`, `updateSessionProjection`, `insertAttempt` or the judge
 * dispatcher; the four Turn/finish modules never write rows directly. It is
 * internal to the engine module family and is not re-exported from the facade.
 */

import type { PendingGeneratedArtifact } from "../tools/create-document";
import { insertUsageRecords, type UsageRecordInsert } from "../repository";
import { getDb } from "../db/client";
import type { SessionRow } from "../db/schema";
import type { JudgeJobData } from "../queue/judge";
import { appendSessionEvents, type AppendableEvent } from "./event-store";
import { interruptedAttemptPayload } from "./interrupted-attempts";
import type { JudgeDispatcher } from "./ports";
import {
  attemptRowToSnapshot,
  sessionRowToSnapshot,
  turnRowToSnapshot,
} from "./projections";
import { refusedAttemptPayload } from "./refused-attempts";
import {
  artifactRowToSnapshot,
  attachUsageToAttempt,
  findArtifactById,
  findSession,
  insertArtifact,
  insertAttempt,
  insertTurn,
  listTurns,
  lockSessionRow,
  updateArtifactTurn,
  updateSessionProjection,
  type SessionProjectionPatch,
} from "./repository";
import { inactiveSessionError, sessionActor, verdictSeqsFromEvents } from "./runtime";
import {
  SessionEngineError,
  type ArtifactSnapshot,
  type AttemptSnapshot,
  type SessionEvent,
  type SessionSnapshot,
  type TurnSnapshot,
} from "./types";

/** One prepared Event (appendSessionEvents owns the sequence and hash chain). */
export type EventInput = AppendableEvent;

/** One immutable usage row (the kernel writes the row in its plan order). */
export type UsageRowWrite = UsageRecordInsert;

/** The Turn insert values a Turn commit prepares. */
export type TurnInsertInput = Parameters<typeof insertTurn>[1];

/** The Session-record insert values a Session finish prepares. */
export type AttemptInsertInput = Parameters<typeof insertAttempt>[1];

/** The Session projection patch a plan writes. */
export type SessionProjectionWrite = SessionProjectionPatch;

/** The locked Session a plan preparation reads (never writes through). */
export interface LockedSession {
  tx: Parameters<typeof findSession>[0];
  current: SessionRow;
  session: SessionSnapshot;
  turns: TurnSnapshot[];
}

/** A normal Turn write: Turn, input/generated Artifacts, usage rows and Events. */
export interface TurnWritePlan {
  kind: "turn";
  turn: TurnInsertInput;
  /** Uploaded/forwarded Turn-input Artifacts to link to the new Turn. */
  linkInputArtifacts: ArtifactSnapshot[];
  /** Generated files to record; the plan is already de-duplicated by content hash. */
  generatedArtifacts: PendingGeneratedArtifact[];
  /** Usage rows to insert once the Turn row exists (they carry its id). */
  usage: (turnId: number) => UsageRowWrite[];
  /** Builds the Event batch from the inserted snapshots, in canonical order. */
  buildEvents: (written: {
    turn: TurnSnapshot;
    inputArtifacts: ArtifactSnapshot[];
    generatedArtifacts: ArtifactSnapshot[];
  }) => EventInput[];
  createdAt: string;
}

/** One refusal record: usage rows, verdict/usage/egress Events and the `turn_refused` Event. */
export interface RefusalWritePlan {
  kind: "refusal";
  usage: UsageRowWrite[];
  events: EventInput[];
  refused: { input: string; clientRequestId: string | null; verdicts: Array<Record<string, unknown>> };
  createdAt: string;
}

/** One interruption record: usage rows and the `turn_interrupted` Event. */
export interface InterruptionWritePlan {
  kind: "interruption";
  usage: UsageRowWrite[];
  interrupted: { input: string; clientRequestId: string | null; elapsedMs: number };
  createdAt: string;
}

/** The writes Session finish prepares once its Submission/scoring plan is ready. */
export type FinishWrites =
  | { kind: "abandon"; reason: string }
  | {
      kind: "complete";
      /** The Session record to create (examinee Session only) and whether its usage is attached. */
      attempt?: { values: AttemptInsertInput; attachUsage: boolean };
      /** Builds the judge job once the Session-record row exists. */
      judge?: (ctx: {
        attempt: AttemptSnapshot | null;
      }) => JudgeJobData | null | Promise<JudgeJobData | null>;
      /** Builds the Session projection patch once the Session record/judge are known. */
      projection?: (ctx: {
        attempt: AttemptSnapshot | null;
        judgeJob: JudgeJobData | null;
      }) => SessionProjectionWrite | null | Promise<SessionProjectionWrite | null>;
      /**
       * Write the Session projection before enqueuing the judge job. The deferred
       * Open-Ended finish has always done this; the unscored/instrumented finish
       * enqueues first (both inside this one transaction).
       */
      projectionBeforeJudge?: boolean;
      /** Builds the terminal `session_finished`/`session_expired` Events. */
      terminalEvents: (ctx: {
        attempt: AttemptSnapshot | null;
        judgeJob: JudgeJobData | null;
      }) => EventInput[] | Promise<EventInput[]>;
    };

/**
 * A finish plan: optional advisory Events appended first (so Conversation
 * evidence includes them), then the Session-record/judge/projection/terminal writes.
 */
export interface FinishWritePlan {
  kind: "finish";
  leadEvents?: EventInput[];
  then: (ctx: { tx: LockedSession["tx"]; leadEvents: SessionEvent[] }) => FinishWrites | Promise<FinishWrites>;
}

/** Every write plan the kernel can apply under the Session lock. */
export type SessionWritePlan =
  | TurnWritePlan
  | RefusalWritePlan
  | InterruptionWritePlan
  | FinishWritePlan;

/**
 * What the kernel's locked preparation decided:
 * - `skip` records nothing and returns `result` (dedupe/replay or no-op);
 * - `write` applies the plan in the kernel's canonical order, then returns `result`.
 */
export type SessionCommitDecision<T> =
  | { kind: "skip"; result: T }
  | { kind: "write"; plan: SessionWritePlan; result: T };

export interface SessionCommitRequest<T> {
  organizationId: number;
  sessionId: number;
  now: string;
  /** What a missing or inactive Session does before the plan runs. */
  inactive: "throw" | "skip";
  /** The judge dispatcher a finish plan's judge job enqueues through. */
  judgeDispatcher?: JudgeDispatcher;
  /** Decides the plan from the locked Session; throwing rolls back the transaction. */
  prepare: (locked: LockedSession) => SessionCommitDecision<T> | Promise<SessionCommitDecision<T>>;
}

export type SessionCommitResult<T> = { kind: "skipped" } | { kind: "committed"; result: T };

interface KernelContext {
  organizationId: number;
  sessionId: number;
  now: string;
  judgeDispatcher?: JudgeDispatcher;
}

/**
 * Opens one transaction under the Session-row lock, re-checks the active Session,
 * and applies the prepared plan. Missing/inactive Sessions either throw the
 * standard `SESSION_NOT_FOUND`/`SESSION_FINISHED` error or skip the write.
 */
export async function runSessionCommit<T>(
  request: SessionCommitRequest<T>,
): Promise<SessionCommitResult<T>> {
  const db = getDb();
  const context: KernelContext = {
    organizationId: request.organizationId,
    sessionId: request.sessionId,
    now: request.now,
    ...(request.judgeDispatcher !== undefined ? { judgeDispatcher: request.judgeDispatcher } : {}),
  };
  return db.transaction(async (tx) => {
    await lockSessionRow(tx, request.organizationId, request.sessionId);
    const current = await findSession(tx, request.organizationId, request.sessionId);
    if (!current || current.status !== "active") {
      if (request.inactive === "throw") throw inactiveSessionError(current);
      return { kind: "skipped" as const };
    }
    const session = sessionRowToSnapshot(current);
    const turns = (await listTurns(tx, request.organizationId, request.sessionId)).map(turnRowToSnapshot);
    const locked: LockedSession = { tx, current, session, turns };
    const decision = await request.prepare(locked);
    if (decision.kind === "skip") return { kind: "committed" as const, result: decision.result };
    await applyPlan(context, locked, decision.plan);
    return { kind: "committed" as const, result: decision.result };
  });
}

async function applyPlan(
  context: KernelContext,
  locked: LockedSession,
  plan: SessionWritePlan,
): Promise<void> {
  switch (plan.kind) {
    case "turn":
      await applyTurnPlan(context, locked, plan);
      return;
    case "refusal":
      await applyRefusalPlan(context, locked, plan);
      return;
    case "interruption":
      await applyInterruptionPlan(context, locked, plan);
      return;
    case "finish":
      await applyFinishPlan(context, locked, plan);
      return;
  }
}

async function applyTurnPlan(
  context: KernelContext,
  locked: LockedSession,
  plan: TurnWritePlan,
): Promise<void> {
  const { tx } = locked;
  const turnRow = await insertTurn(tx, plan.turn);
  const turnSnapshot = turnRowToSnapshot(turnRow);

  // Link the uploaded Turn-input Artifacts now that the Turn id exists; a file
  // already used by another Turn is a TURN_CONFLICT (ADR-0031).
  const inputArtifacts: ArtifactSnapshot[] = [];
  for (const planned of plan.linkInputArtifacts) {
    const currentArtifact = await findArtifactById(tx, context.organizationId, planned.id);
    if (!currentArtifact || currentArtifact.turnId !== null) {
      throw new SessionEngineError(
        "TURN_CONFLICT",
        "Another Turn already used one of these files; send this Turn again.",
      );
    }
    await updateArtifactTurn(tx, context.organizationId, planned.id, turnRow.id);
    inputArtifacts.push({ ...planned, turnId: turnRow.id });
  }

  const generatedArtifacts: ArtifactSnapshot[] = [];
  for (const pending of plan.generatedArtifacts) {
    const artifactRow = await insertArtifact(tx, {
      organizationId: context.organizationId,
      sessionId: context.sessionId,
      questionId: locked.current.questionId,
      employeeId: locked.current.employeeId,
      kind: "generated",
      turnId: turnRow.id,
      toolCallId: pending.toolCallId,
      filename: pending.filename,
      mimeType: pending.mimeType,
      sizeBytes: pending.sizeBytes,
      contentHash: pending.contentHash,
      storageKey: pending.storageKey,
      scanStatus: pending.scanStatus,
      scanDetail: null,
      extractedText: pending.extractedText,
      extractionJson: pending.extractionJson,
      createdAt: plan.createdAt,
    });
    generatedArtifacts.push(artifactRowToSnapshot(artifactRow));
  }

  await insertUsageRecords(tx, plan.usage(turnRow.id));
  await appendSessionEvents(tx, {
    organizationId: context.organizationId,
    sessionId: context.sessionId,
    actor: sessionActor(locked.session),
    createdAt: plan.createdAt,
    events: plan.buildEvents({ turn: turnSnapshot, inputArtifacts, generatedArtifacts }),
  });
}

/** The one refusal recorder: usage rows, its verdict Events, then `turn_refused`. */
async function applyRefusalPlan(
  context: KernelContext,
  locked: LockedSession,
  plan: RefusalWritePlan,
): Promise<void> {
  const { tx } = locked;
  await insertUsageRecords(tx, plan.usage);
  const appended = await appendSessionEvents(tx, {
    organizationId: context.organizationId,
    sessionId: context.sessionId,
    actor: sessionActor(locked.session),
    createdAt: plan.createdAt,
    events: plan.events,
  });
  await appendSessionEvents(tx, {
    organizationId: context.organizationId,
    sessionId: context.sessionId,
    actor: sessionActor(locked.session),
    createdAt: plan.createdAt,
    events: [
      {
        kind: "turn_refused",
        payload: refusedAttemptPayload({
          input: plan.refused.input,
          clientRequestId: plan.refused.clientRequestId,
          verdicts: plan.refused.verdicts,
          verdictSeqs: verdictSeqsFromEvents(appended),
        }),
      },
    ],
  });
}

/** The one interruption recorder: usage rows, then `turn_interrupted`. */
async function applyInterruptionPlan(
  context: KernelContext,
  locked: LockedSession,
  plan: InterruptionWritePlan,
): Promise<void> {
  const { tx } = locked;
  await insertUsageRecords(tx, plan.usage);
  await appendSessionEvents(tx, {
    organizationId: context.organizationId,
    sessionId: context.sessionId,
    actor: sessionActor(locked.session),
    createdAt: plan.createdAt,
    events: [{ kind: "turn_interrupted", payload: interruptedAttemptPayload(plan.interrupted) }],
  });
}

/**
 * Finish plan: advisory Events first, then the module-prepared writes in the
 * canonical order Session record → usage attachment → judge enqueue/projection
 * (the deferred Open-Ended plan writes the projection before the enqueue) →
 * terminal Event. Abandonment writes the projection and one `session_expired`.
 */
async function applyFinishPlan(
  context: KernelContext,
  locked: LockedSession,
  plan: FinishWritePlan,
): Promise<void> {
  const { tx } = locked;
  let leadEvents: SessionEvent[] = [];
  if (plan.leadEvents !== undefined && plan.leadEvents.length > 0) {
    leadEvents = await appendSessionEvents(tx, {
      organizationId: context.organizationId,
      sessionId: context.sessionId,
      actor: sessionActor(locked.session),
      createdAt: context.now,
      events: plan.leadEvents,
    });
  }
  const writes = await plan.then({ tx, leadEvents });

  if (writes.kind === "abandon") {
    await updateSessionProjection(tx, context.organizationId, context.sessionId, {
      status: "abandoned",
      endedAt: context.now,
      resultJson: null,
      judgeStatus: null,
      judgeError: null,
    });
    await appendSessionEvents(tx, {
      organizationId: context.organizationId,
      sessionId: context.sessionId,
      actor: "system",
      createdAt: context.now,
      events: [
        {
          kind: "session_expired",
          payload: {
            status: "abandoned",
            reason: writes.reason,
            endedAt: context.now,
            resultJson: null,
            attempt: null,
          },
        },
      ],
    });
    return;
  }

  let attempt: AttemptSnapshot | null = null;
  if (writes.attempt !== undefined) {
    const attemptRow = await insertAttempt(tx, writes.attempt.values);
    attempt = attemptRowToSnapshot(attemptRow);
    if (writes.attempt.attachUsage) {
      await attachUsageToAttempt(tx, context.organizationId, context.sessionId, attemptRow.id);
    }
  }

  const judgeJob = writes.judge ? await writes.judge({ attempt }) : null;
  const projection = writes.projection ? await writes.projection({ attempt, judgeJob }) : null;
  const enqueueJudge = async (): Promise<void> => {
    if (judgeJob === null) return;
    if (context.judgeDispatcher === undefined) {
      throw new Error("A judge job was prepared without a judge dispatcher.");
    }
    await context.judgeDispatcher.enqueue(tx, judgeJob);
  };
  const writeProjection = async (): Promise<void> => {
    if (projection === null) return;
    await updateSessionProjection(tx, context.organizationId, context.sessionId, projection);
  };
  if (writes.projectionBeforeJudge === true) {
    await writeProjection();
    await enqueueJudge();
  } else {
    await enqueueJudge();
    await writeProjection();
  }

  const terminalEvents = await writes.terminalEvents({ attempt, judgeJob });
  await appendSessionEvents(tx, {
    organizationId: context.organizationId,
    sessionId: context.sessionId,
    actor: sessionActor(locked.session),
    createdAt: context.now,
    events: terminalEvents,
  });
}
