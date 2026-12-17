/**
 * Turn intake (#354).
 *
 * The deep module that prepares one Turn before any Agent call: loads the
 * Session and its pinned Question, resolves idempotent replay and branching,
 * validates the input and Turn inputs, runs the pre-call guardrail chain and
 * screening, and records a pre-call refusal through Turn commit when the Turn may
 * not proceed. Nothing is written for a ready Turn; the Agent run does that next.
 */

import { getDb } from "../db/client";
import { questionForDeliveredSession } from "../assessment-delivery";
import { conversationTemplateValues } from "../material-items";
import { renderConversationSystemPrompt } from "../conversation-template";
import { deriveTaskScope } from "../question-configuration";
import {
  defaultScreeningClassifier,
  screenTurnContent,
  screeningVerdictPayload,
} from "../screening";
import type { ScreeningRun, ScreeningSource } from "../screening";
import {
  guardrailsEnabled,
  HARNESS_LIMIT_DEFAULTS,
  isWeightedQuestionType,
  type DeveloperMaterial,
  type QuestionRecord,
} from "../types";
import {
  decodeRefusedAttemptEvent,
} from "./refused-attempts";
import {
  artifactRowToSnapshot,
  findSessionWithQuestion,
  findTurnByClientRequestId,
  listArtifacts,
  listTurns,
} from "./repository";
import {
  findInterruptedAttemptEventByClientRequestId,
  findRefusedAttemptEventByClientRequestId,
} from "./event-store";
import { activePathTurns, pathToTurn } from "./conversation";
import {
  guardrailChainFor,
  firstBlockingVerdict,
  runGuardrailChain,
} from "./guardrails";
import type { QuestionStrategy } from "./strategies/types";
import { getStrategy } from "./strategies";
import {
  clampTimeSpent,
  interactionRulesFor,
  materialFor,
  modelDeclaresVision,
  questionForSessionRow,
  screeningUsageEntry,
  screeningUsageEvents,
  usageRows,
  type SessionInteractionRules,
  type ScreeningUsageEntry,
} from "./runtime";
import { recordTurnRefusal } from "./turn-commit";
import { prepareAgentTools, type PreparedAgentTools } from "./agent-run";
import { sessionRowToSnapshot, turnRowToSnapshot } from "./projections";
import { planTurnInputs, type TurnInputPlan } from "./turn-inputs";
import { getObjectStorage } from "../storage";
import type { EngineOptions } from "./ports";
import {
  SessionEngineError,
  type SessionSnapshot,
  type SubmitTurnInput,
  type TurnSnapshot,
} from "./types";

export interface TurnBranch {
  reason: "edit" | "regenerate";
  displacedTurnId: number;
}

/** The prepared Turn handed from intake to the Agent run and Turn commit. */
export interface TurnPlan {
  organizationId: number;
  sessionId: number;
  now: string;
  question: QuestionRecord;
  material: DeveloperMaterial | null;
  session: SessionSnapshot;
  rules: SessionInteractionRules;
  /** Tool/Skill/egress setup built before input planning and screening. */
  agentTools: PreparedAgentTools;
  strategy: QuestionStrategy;
  /** Every Turn in the Session, including displaced branches (ascending seq). */
  turns: TurnSnapshot[];
  input: SubmitTurnInput;
  clientRequestId: string | null;
  branch: TurnBranch | null;
  parentTurnId: number | null;
  /** The history the new Turn hangs under: root-to-parent chain. */
  history: TurnSnapshot[];
  timeSpentMs: number;
  turnInputPlan: TurnInputPlan | null;
  screeningRun: ScreeningRun | null;
  screeningUsage: ScreeningUsageEntry[];
}

export type TurnIntakeResult =
  | { kind: "replay"; sessionId: number }
  | { kind: "ready"; plan: TurnPlan };

export interface TurnIntakeRequest {
  organizationId: number;
  sessionId: number;
  rawInput: SubmitTurnInput;
  now: string;
  options: EngineOptions;
}

/** The extracted document texts a Turn is about to send, as screening sources (ADR-0033). */
function screeningDocumentsFor(plan: TurnInputPlan | null): ScreeningSource[] {
  if (!plan) return [];
  const documents: ScreeningSource[] = [];
  let blockIndex = 0;
  for (const input of plan.inputs) {
    if (input.kind !== "document") continue;
    const text = plan.textBlocks[blockIndex] ?? "";
    blockIndex += 1;
    documents.push({
      id: `${input.source}:${input.contentHash.slice(0, 12)}`,
      label: `${input.source === "upload" ? "Attachment" : "Forwarded material"} "${input.filename}"`,
      text,
    });
  }
  return documents;
}

/**
 * Loads and validates one Turn, returning a ready plan, a replay (the Session
 * already recorded this request id), or throwing the standard engine error —
 * including the recorded pre-call/screening refusal.
 */
export async function intakeTurn(request: TurnIntakeRequest): Promise<TurnIntakeResult> {
  const { organizationId, sessionId, rawInput, now, options } = request;
  const db = getDb();
  const sessionRow = await findSessionWithQuestion(db, organizationId, sessionId);
  if (!sessionRow) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  if (sessionRow.session.status !== "active") {
    throw new SessionEngineError("SESSION_FINISHED", `The Session is already ${sessionRow.session.status}.`);
  }
  let question = await questionForSessionRow(organizationId, sessionRow);
  if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  // A delivered Session's frozen published weights/policy are the source of truth
  // for this Turn: scoring and the Session-record snapshot never read a later draft.
  question = await questionForDeliveredSession(organizationId, sessionRow.session, question);
  const strategy = getStrategy(question.type);
  const material = materialFor(question);
  const session = sessionRowToSnapshot(sessionRow.session);
  const rules = interactionRulesFor(session);

  const turns = (await listTurns(db, organizationId, sessionId)).map(turnRowToSnapshot);
  const clientRequestId = rawInput.clientRequestId ?? null;

  // Idempotent Turn submission: a retry with the same client request id returns
  // the Session as it stands (the unique index is the concurrency safety net).
  if (clientRequestId) {
    const existing = await findTurnByClientRequestId(db, organizationId, sessionId, clientRequestId);
    if (existing) return { kind: "replay", sessionId };
    // A refused attempt is not a Turn, so it has no Turn row to make the retry
    // idempotent. The `turn_refused` Event carries the client request id instead:
    // a retry records no duplicate and gets the same refusal back (#112).
    const refused = await findRefusedAttemptEventByClientRequestId(
      db,
      organizationId,
      sessionId,
      clientRequestId,
    );
    if (refused) {
      const prior = decodeRefusedAttemptEvent(refused);
      const blocking = prior?.verdicts.find((verdict) => verdict.outcome === "block") ?? null;
      throw new SessionEngineError(
        "GUARDRAIL_BLOCKED",
        blocking?.reason ?? "This Turn was refused before it was recorded.",
        { rule: blocking?.rule ?? "guardrail", replayed: true },
      );
    }
    // An interrupted attempt also has no Turn row: the `turn_interrupted` Event
    // carries the client request id, so a retry records no duplicate (#108).
    const interrupted = await findInterruptedAttemptEventByClientRequestId(
      db,
      organizationId,
      sessionId,
      clientRequestId,
    );
    if (interrupted) {
      throw new SessionEngineError(
        "TURN_INTERRUPTED",
        "You stopped this reply. It was not counted as a Turn.",
        { replayed: true },
      );
    }
  }

  let input: SubmitTurnInput = { ...rawInput, clientRequestId };
  let branch: TurnBranch | null = null;
  let parentTurnId = activePathTurns(turns).at(-1)?.id ?? null;
  if (input.regenerateTurnId !== undefined || input.editTurnId !== undefined) {
    if (question.type !== "conversation") {
      throw new SessionEngineError("INVALID_INPUT", "Only Conversation Sessions can branch.");
    }
    if (!rules.capabilities.branching) {
      throw new SessionEngineError(
        "BRANCHING_DISABLED",
        "This Question does not allow editing or regenerating Turns.",
      );
    }
    if (input.regenerateTurnId !== undefined && input.editTurnId !== undefined) {
      throw new SessionEngineError("INVALID_INPUT", "Send either editTurnId or regenerateTurnId, not both.");
    }
    const regenerate = input.regenerateTurnId !== undefined;
    const targetId = regenerate ? (input.regenerateTurnId as number) : (input.editTurnId as number);
    const target = turns.find((turn) => turn.id === targetId) ?? null;
    if (!target) {
      throw new SessionEngineError("INVALID_INPUT", "That Turn is not part of this Session.");
    }
    // Branching from a displaced Turn would append into an inactive subtree and
    // never appear in the active transcript; the pilot has no branch navigation,
    // so only the active path can be edited or regenerated.
    if (!activePathTurns(turns).some((turn) => turn.id === target.id)) {
      throw new SessionEngineError(
        "INVALID_INPUT",
        "That Turn is not on the active transcript; only the active path can be edited or regenerated.",
        { turnId: target.id },
      );
    }
    branch = { reason: regenerate ? "regenerate" : "edit", displacedTurnId: target.id };
    parentTurnId = target.parentTurnId;
    if (regenerate) input = { ...input, examineeInput: target.examineeInput };
  }
  // The Agent Under Test replays the history that the new Turn actually hangs
  // under: the active chain for an append, the target's chain for an edit.
  const history = pathToTurn(turns, parentTurnId);

  const timeSpentMs = clampTimeSpent(session.startedAt, now, session.timeLimitSeconds, input.timeSpentMs);
  const preflightVerdicts = runGuardrailChain(guardrailChainFor(question), {
    question,
    session,
    turns,
    input,
  });
  const preflightBlocking = firstBlockingVerdict(preflightVerdicts);
  if (preflightBlocking) {
    await recordTurnRefusal({
      organizationId,
      sessionId,
      now,
      inactive: "throw",
      clientRequestId,
      usage: [],
      events: preflightVerdicts.map((verdict) => ({
        kind: "guardrail_verdict" as const,
        payload: { rule: verdict.rule, outcome: verdict.outcome, reason: verdict.reason },
      })),
      refused: {
        input: input.examineeInput ?? "",
        clientRequestId,
        verdicts: preflightVerdicts
          .filter((verdict) => verdict.outcome === "block")
          .map((verdict) => ({ rule: verdict.rule, outcome: verdict.outcome, reason: verdict.reason })),
      },
    });
    throw new SessionEngineError("GUARDRAIL_BLOCKED", preflightBlocking.reason, { rule: preflightBlocking.rule });
  }

  // Files Out / Skill Tools and the governed egress port are built before input
  // planning and screening, preserving the established error precedence
  // (ADR-0032/ADR-0035/ADR-0037). The Agent run executes them; nothing is written.
  const agentTools = await prepareAgentTools({ organizationId, sessionId, question, material, rules, options });

  // The pinned screening policy (ADR-0033), snapshotted at Session start like the
  // Attempt Policy. It is enforced engine-side on every Turn input and Tool
  // argument, not hidden in the UI; a later policy save cannot change it.
  const guardrails = rules.guardrails;

  // Files In / Images In: resolve uploaded Artifacts and forwarded Materials into
  // the request content and frozen evidence (ADR-0031). The Session's pinned
  // configuration decides, so a mid-Session edit cannot enable a capability.
  const attachmentIds = Array.isArray(input.attachmentIds) ? input.attachmentIds : [];
  const forwardedMaterialIds = Array.isArray(input.forwardedMaterialIds) ? input.forwardedMaterialIds : [];
  let turnInputPlan: TurnInputPlan | null = null;
  if (attachmentIds.length > 0 || forwardedMaterialIds.length > 0) {
    // Conversation accepts uploaded Artifacts and forwarded Materials. A Single
    // prompt accepts only forwarded authored Materials (#409): it has no Files In
    // / Images In capability to author an upload, while forwarding is governed by
    // Forwardable plus the shown/clean/deployment gates (and vision for images).
    // Answer-key Question types accept no file inputs at all.
    if (question.type !== "conversation" && question.type !== "open_ended") {
      throw new SessionEngineError("INVALID_INPUT", "Only Conversation Turns accept file inputs.");
    }
    if (question.type === "open_ended" && attachmentIds.length > 0) {
      throw new SessionEngineError("INVALID_INPUT", "Only Conversation Turns accept uploaded file inputs.");
    }
    const sessionArtifacts = (await listArtifacts(db, organizationId, sessionId)).map(artifactRowToSnapshot);
    turnInputPlan = await planTurnInputs({
      question,
      artifacts: sessionArtifacts,
      attachmentIds,
      forwardedMaterialIds,
      maxFilesPerTurn: material?.harness.limits.maxFilesPerTurn ?? HARNESS_LIMIT_DEFAULTS.maxFilesPerTurn,
      storage: options.objectStorage ?? getObjectStorage(),
    });
    if (turnInputPlan.imageParts.length > 0 && !modelDeclaresVision(material)) {
      throw new SessionEngineError(
        "VISION_UNSUPPORTED",
        "Images In requires a vision-capable Model; the Harness Profile's Model does not declare vision.",
      );
    }
  }

  // Screening (ADR-0033): examinee-originated content is inspected inline before
  // the model call — the typed Turn text and every extracted document text. A
  // block records the verdict, refuses the Turn and leaves the Session resumable:
  // nothing was recorded and no Attempt was consumed.
  let screeningRun: ScreeningRun | null = null;
  let screeningUsage: ScreeningUsageEntry[] = [];
  if (isWeightedQuestionType(question.type) && guardrailsEnabled(guardrails)) {
    // Off-task detection (ADR-0039) is opt-in and judged against the pinned
    // Question: `question` is resolved at the Session's configuration version, so
    // the statement and Materials the examinee was shown are the ones the
    // classifier receives. The Admin may author the statement on the guardrail
    // policy (#125); a blank authored value falls back to the derived Task Scope.
    // Only the typed Turn is judged, never its documents.
    const rawAuthoredTaskScope = guardrails.taskRelevance.taskScope?.trim() ?? "";
    // The authored relevance statement may use the same identifiers the system
    // prompt does (#324/#270): resolve them against the pinned Question before the
    // classifier reads the scope.
    const authoredTaskScope =
      rawAuthoredTaskScope === ""
        ? ""
        : renderConversationSystemPrompt(
            rawAuthoredTaskScope,
            conversationTemplateValues(question.statement, question.materials, question.materialAssets),
          ).trim();
    const taskScope = guardrails.taskRelevance.enabled
      ? authoredTaskScope !== ""
        ? authoredTaskScope
        : deriveTaskScope(question.statement, question.materials, question.materialAssets)
      : undefined;
    screeningRun = await screenTurnContent({
      guardrails,
      harnessModelId: material?.harness.model.id ?? "",
      classifier: options.screeningClassifier ?? defaultScreeningClassifier(),
      input: {
        text: input.examineeInput ?? "",
        documents: screeningDocumentsFor(turnInputPlan),
      },
      ...(taskScope !== undefined ? { task: taskScope } : {}),
    });
    screeningUsage = screeningRun.usage.map((entry) =>
      screeningUsageEntry({
        modelId: entry.modelId,
        tokens: entry.tokens,
        durationMs: entry.durationMs,
        providerReported: entry.providerReported ?? null,
      }),
    );
    if (screeningRun.blocked !== null) {
      const blocked = screeningRun.blocked;
      await recordTurnRefusal({
        organizationId,
        sessionId,
        now,
        inactive: "skip",
        clientRequestId,
        usage: usageRows(
          {
            organizationId,
            sessionId,
            questionId: question.id,
            employeeId: session.employeeId ?? null,
            turnId: null,
            createdAt: now,
          },
          screeningUsage,
        ),
        events: [
          ...screeningRun.verdicts.map((verdict) => ({
            kind: "guardrail_verdict" as const,
            payload: screeningVerdictPayload(verdict),
          })),
          ...screeningUsageEvents(screeningUsage),
        ],
        refused: {
          input: input.examineeInput ?? "",
          clientRequestId,
          verdicts: screeningRun.verdicts
            .filter((verdict) => verdict.outcome === "block")
            .map((verdict) => screeningVerdictPayload(verdict)),
        },
      });
      throw new SessionEngineError("GUARDRAIL_BLOCKED", blocked.reason, {
        rule: "screening",
        reason: blocked.unavailable === true ? "screening_unavailable" : "screening_detected",
        categories: blocked.categories.map((entry) => entry.category),
        confidence: blocked.confidence,
      });
    }
  }

  return {
    kind: "ready",
    plan: {
      organizationId,
      sessionId,
      now,
      question,
      material,
      session,
      rules,
      agentTools,
      strategy,
      turns,
      input,
      clientRequestId,
      branch,
      parentTurnId,
      history,
      timeSpentMs,
      turnInputPlan,
      screeningRun,
      screeningUsage,
    },
  };
}
