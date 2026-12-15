/**
 * Session Engine facade.
 *
 * The highest domain seam: Session lifecycle (start, turn, finish, expiry),
 * Attempt creation, guardrail verdicts, same-transaction judging dispatch, the
 * asynchronous judge application path, event append and projection rebuild.
 * Route handlers call these functions; they never manipulate Session rows or
 * append events themselves.
 *
 * Turn orchestration lives in the internal Turn intake, Agent run and Turn commit
 * modules, and finish orchestration in Session finish; both write only through
 * the internal Session commit kernel (#354). Reading a Turn or finishing a Session
 * still happens through this facade.
 *
 * Lifecycle rules (architecture doc §4):
 * - opening a Session does not consume an Attempt; only finished Attempts count;
 * - exactly one active examinee Session per employee per Question;
 * - expiry with zero Turns abandons the Session without an Attempt, expiry with
 *   Turns becomes an Attempt; explicit finish requires at least one Turn;
 * - Preview Sessions are persisted and never become Attempts;
 * - Multiple Choice is scored synchronously; Open-Ended Prompt creates a
 *   `scoring` Attempt and enqueues judging in the same transaction, and the
 *   queue worker applies the result through the moved scoring math.
 */

import { getDb } from "../db/client";
import crypto from "node:crypto";
import { validateArtifactUpload } from "../artifact-validation";
import { isEgressRelevanceEnabled, isFileCapabilitiesEnabled, isSkillExecutionEnabled } from "../feature-flags";
import { createLocalExtractionPort, isImageMimeType } from "../extraction";
import { ExtractionError } from "../extraction/types";
import { getMalwareScanner } from "../scanner";
import type { MalwareScanner } from "../scanner/types";
import { createArtifactDownloadUrl } from "../artifact-url";
import { materialViews } from "../examinee-view";
import { inAgentContextImageMaterials } from "../material-images";
import { safeQuestionAssetDownloadUrl } from "../artifact-url";
import { getObjectStorage } from "../storage";
import { extractionProvenance } from "../question-assets";
import {
  assessmentContextForSession,
  deliveryFunctionName,
  resolveAssessmentStart,
  type AssessmentSessionStart,
} from "../assessment-delivery";
import {
  reconcileDueAttempts,
  type SessionFinaliser,
} from "../assessment-attempt-clock";
import type { MaterialView } from "../types";
import type { JudgeWorkerRun } from "../judge/worker";
import type { JudgeJobMetadata } from "../queue/judge";
import {
  CONVERSATION_JUDGE_PROTOCOL_VERSION,
  type ConversationJudgeWorkerRun,
} from "../judge";
import type { ConversationFieldVerdict } from "../judge";
import {
  countAttemptsForEmployee,
  getEmployeeById,
  insertUsageRecords,
  getLatestValidation,
  getQuestionByKey,
  listPeerAttemptFacts,
  listRubricFieldKeys,
} from "../repository";
import { checkReadiness, previewMaterialValid } from "../readiness";
import { liveTestCase } from "../question-configuration";
import { aggregatePeerComparison, type PeerComparison } from "../peer-comparison";
import { DEFAULT_EGRESS_POLICY, HARNESS_LIMIT_DEFAULTS, type AttemptRunResult, type DeveloperMaterial, type EvaluationResult, type QuestionRecord, type TokenUsage } from "../types";
import {
  buildRubricSnapshot,
  decodeSelectedOptionIds,
  scoringColumns,
  tokenGoalsFromRubricSnapshot,
} from "./attempts";
import { scoreConversationAttempt, conversationScoringTurns, conversationTimeSpentMs } from "./conversation-scoring";
import {
  activePathTurns,
  buildConversationEvidence,
  totalSessionTokens,
} from "./conversation";
import {
  decodeAgentRuns,
  decodeSkillInvocations,
  decodeToolCalls,
  decodeTokens,
  decodeTurnInputs,
  decodeWarnings,
} from "./turn-evidence";
import {
  appendSessionEvents,
  listInterruptedAttemptEvents,
  listRefusedAttemptEvents,
  listSessionEvents,
  verifyEventChain,
} from "./event-store";
import { interruptActiveTurnRun } from "./active-runs";
import { interruptedAttemptsFromEvents } from "./interrupted-attempts";
import { resolveTokenGoals, sessionTokenUsage } from "../session-limits";
import { tokenEfficiencyTarget, type TokenEfficiencyTarget } from "../scoring";
import { buildSessionReport, decodeConversationEvidence, type SessionReport } from "./session-report";
import { refusedAttemptsFromEvents } from "./refused-attempts";
import { assertTurnInputCapability } from "./turn-inputs";
import {
  computeCostSnapshot,
  conversationJudgeUsageModelId,
  judgeUsageModelId,
  sumUsageTotals,
} from "../cost";
import { egressAvailability } from "../egress";
import { canStartAttempt } from "../attempt-policy";
import { aggregateOpenEndedJudgements, scoreOpenEndedAttempt } from "./open-ended-scoring";
import type { Executor } from "./db";
import type { EngineOptions } from "./ports";
import {
  inactiveSessionError,
  interactionRulesFor,
  materialFor,
  modelDeclaresVision,
  questionForSessionRow,
  questionForSessionVersion,
  resolveOptions,
  sessionActor,
  uniqueViolation,
} from "./runtime";
import {
  attemptRowToSnapshot,
  getSessionProjectionSnapshot,
  sessionRowToSnapshot,
  toIso,
  turnRowToSnapshot,
} from "./projections";
import {
  findActiveExamineeSession,
  findAttemptById,
  findAttemptBySession,
  findSession,
  findSessionWithQuestion,
  artifactRowToSnapshot,
  findArtifactById,
  insertArtifact,
  insertSession,
  listArtifacts,
  listSessionEventsAfter,
  listTurns,
  listStalePendingSessions,
  lockSessionRow,
  updateAttemptProjection,
  updateSessionProjection,
  updateTurnProjection,
} from "./repository";
import { getStrategy } from "./strategies";
import { intakeTurn } from "./turn-intake";
import { runAgentTurn } from "./agent-run";
import { commitTurn } from "./turn-commit";
import { finalizeSession } from "./session-finish";
import {
  SessionEngineError,
  type AttemptSnapshot,
  type ConversationEvidence,
  type SessionAccess,
  type ArtifactSnapshot,
  type SessionArtifactState,
  type SessionAttemptState,
  type SessionEvent,
  type SessionSnapshot,
  type SessionState,
  type SessionTurnState,
  type StartSessionInput,
  type SubmitTurnInput,
  type TurnSnapshot,
  type UploadedArtifactInput,
} from "./types";

export * from "./types";
export { buildSessionReport, decodeConversationEvidence, type SessionReport } from "./session-report";
export { rebuildSessionProjections, getSessionProjectionSnapshot } from "./projections";
export { verifyEventChain } from "./event-store";
export { getStrategy } from "./strategies";
export type {
  EngineOptions,
  AgentRunner,
  ConversationAgentRunner,
  ConversationAgentRunnerArgs,
  JudgeDispatcher,
} from "./ports";

/** The examinee-visible Materials of the Session's pinned configuration version. */
async function pinnedMaterialViews(
  organizationId: number,
  session: { questionKey: string; configurationVersion: number | null },
): Promise<MaterialView[]> {
  const question = await questionForSessionVersion(organizationId, session.questionKey, session.configurationVersion);
  return question ? materialViews(question.materials, question.materialAssets, organizationId) : [];
}

function safeArtifactDownloadUrl(artifactId: number, organizationId: number): string | null {
  try {
    return createArtifactDownloadUrl(artifactId, organizationId).url;
  } catch {
    // No signing secret configured: the Session read still works, without links.
    return null;
  }
}

/** Scans one upload; an infected or unscannable file is refused before recording. */
async function scanUploadOrThrow(
  scanner: MalwareScanner,
  input: { filename: string; mimeType: string; bytes: Uint8Array },
): Promise<string | null> {
  let scan;
  try {
    scan = await scanner.scan(input);
  } catch (error) {
    throw new SessionEngineError("ARTIFACT_SCAN_FAILED", `"${input.filename}" could not be scanned; try again.`, {
      error: (error as Error).message,
    });
  }
  if (scan.status === "infected") {
    throw new SessionEngineError("ARTIFACT_SCAN_BLOCKED", `"${input.filename}" was blocked by the malware scanner.`);
  }
  if (scan.status !== "clean") {
    throw new SessionEngineError("ARTIFACT_SCAN_FAILED", `"${input.filename}" could not be scanned; try again.`, {
      ...(scan.detail ? { error: scan.detail } : {}),
    });
  }
  return scan.detail ?? null;
}

/** Validates one upload (type, declared MIME, magic bytes, size cap). */
function validateUploadOrThrow(input: UploadedArtifactInput, maxBytes: number) {
  const validation = validateArtifactUpload({
    filename: input.filename,
    declaredMimeType: input.declaredMimeType,
    bytes: input.bytes,
    maxBytes,
  });
  if (!validation.ok) throw new SessionEngineError(validation.code, validation.message);
  return validation;
}

/** Content-addresses bytes and stores them before any row is written. */
async function storeArtifactBytes(
  organizationId: number,
  bytes: Uint8Array,
  mimeType: string,
  options: EngineOptions,
): Promise<{ contentHash: string; storageKey: string }> {
  const contentHash = sha256Bytes(bytes);
  const storageKey = artifactStorageKey(organizationId, contentHash);
  const storage = options.objectStorage ?? getObjectStorage();
  try {
    await storage.putObject(storageKey, bytes, mimeType);
  } catch (error) {
    throw new SessionEngineError("STORAGE_FAILED", "The file could not be stored; try again.", {
      error: (error as Error).message,
    });
  }
  return { contentHash, storageKey };
}

/** Writes one Artifact row and its artifact_added Event inside a transaction. */
async function insertRecordedArtifact(
  tx: Executor,
  args: {
    organizationId: number;
    sessionId: number;
    questionId: number;
    employeeId: number | null;
    kind: ArtifactSnapshot["kind"];
    turnId: number | null;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    contentHash: string;
    storageKey: string;
    scanDetail: string | null;
    extractedText?: string | null;
    extractionJson?: string | null;
    now: string;
    actor: "employee" | "admin" | "engine" | "system";
  },
): Promise<ArtifactSnapshot> {
  const row = await insertArtifact(tx, {
    organizationId: args.organizationId,
    sessionId: args.sessionId,
    questionId: args.questionId,
    employeeId: args.employeeId,
    kind: args.kind,
    turnId: args.turnId,
    filename: args.filename,
    mimeType: args.mimeType,
    sizeBytes: args.sizeBytes,
    contentHash: args.contentHash,
    storageKey: args.storageKey,
    scanStatus: "clean",
    scanDetail: args.scanDetail,
    ...(args.extractedText !== undefined ? { extractedText: args.extractedText } : {}),
    ...(args.extractionJson !== undefined ? { extractionJson: args.extractionJson } : {}),
    createdAt: args.now,
  });
  const snapshot = artifactRowToSnapshot(row);
  await appendSessionEvents(tx, {
    organizationId: args.organizationId,
    sessionId: args.sessionId,
    actor: args.actor,
    createdAt: args.now,
    events: [{ kind: "artifact_added", payload: { artifact: snapshot } }],
  });
  return snapshot;
}

function sha256Bytes(bytes: Uint8Array): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

/** Content-addressed object key: identical bytes share one object per tenant. */
function artifactStorageKey(organizationId: number, contentHash: string): string {
  return `org/${organizationId}/artifacts/${contentHash}`;
}

/**
 * The Session token limit snapshotted at start: the hard cap for every Question
 * Type that has a harness (ADR-0043, ADR-0044). It is the enforcement number and
 * what the examinee surface and the Overview cell measure against; Token
 * Efficiency scores against the separately snapshotted Goal token usage.
 */
function tokenBudgetFor(question: QuestionRecord, material: DeveloperMaterial | null): number | null {
  if (!material) return null;
  return material.harness.limits.maxSessionTokens;
}

/**
 * The two authored token numbers a new Session pins (ADR-0044). Both are resolved
 * through the one seam, so a legacy document or a seeded Question with no goal
 * snapshots the Session limit as its goal and scores exactly as before.
 */
function tokenGoalsFor(material: DeveloperMaterial | null): { goalSessionTokens: number; goalRecorded: boolean } | null {
  if (!material) return null;
  const resolved = resolveTokenGoals(material.harness.limits);
  return { goalSessionTokens: resolved.goalSessionTokens, goalRecorded: resolved.goalRecorded };
}

/**
 * The Token Efficiency target of a stored Session, read from the frozen rubric
 * snapshot — never from the live configuration (ADR-0044). A snapshot that
 * predates the two-number model (or a Session with no harness) falls back to the
 * pinned Session token limit, which was the old scoring budget.
 */
function tokenEfficiencyTargetForSession(
  session: SessionSnapshot,
  question: QuestionRecord,
): TokenEfficiencyTarget {
  const sessionTokenLimit = tokenBudgetForSession(session, question);
  const pinned = tokenGoalsFromRubricSnapshot(session.rubricSnapshot);
  const goalRecorded = pinned?.goalRecorded === true;
  return tokenEfficiencyTarget({
    goalSessionTokens: pinned?.goalSessionTokens ?? sessionTokenLimit,
    sessionTokenLimit,
    goalRecorded,
  });
}

/**
 * The Question as it was configured when the Session started: judging must use
 * the stored rubric snapshot, not whatever the admin has edited since.
 */
function questionForScoring(
  live: QuestionRecord,
  session: SessionSnapshot,
  attemptSnapshot: string | null,
): QuestionRecord {
  const snapshotJson = attemptSnapshot ?? session.rubricSnapshot;
  if (!snapshotJson) return live;
  try {
    const snapshot = JSON.parse(snapshotJson) as {
      dimensionWeights?: QuestionRecord["dimensionWeights"];
      fields?: QuestionRecord["fields"];
      questionType?: QuestionRecord["type"];
    };
    return {
      ...live,
      type: snapshot.questionType ?? live.type,
      dimensionWeights: snapshot.dimensionWeights ?? live.dimensionWeights,
      fields: snapshot.fields ?? live.fields,
      timeLimitSeconds: session.timeLimitSeconds,
    };
  } catch {
    return live;
  }
}

function tokenBudgetForSession(session: SessionSnapshot, question: QuestionRecord): number {
  if (session.tokenBudget !== null) return session.tokenBudget;
  const material = materialFor(question);
  if (!material) {
    throw new SessionEngineError("NOT_READY", "The Session has no Token Efficiency budget.");
  }
  return material.harness.limits.maxSessionTokens;
}

async function loadSessionState(organizationId: number, sessionId: number): Promise<SessionState> {
  const db = getDb();
  const row = await findSessionWithQuestion(db, organizationId, sessionId);
  if (!row) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  const [turnRows, attemptRow, artifactRows, refusedEvents, interruptedEvents] = await Promise.all([
    listTurns(db, organizationId, sessionId),
    findAttemptBySession(db, organizationId, sessionId),
    listArtifacts(db, organizationId, sessionId),
    listRefusedAttemptEvents(db, organizationId, sessionId),
    listInterruptedAttemptEvents(db, organizationId, sessionId),
  ]);
  const refusedAttempts = refusedAttemptsFromEvents(refusedEvents);
  const interruptedAttempts = interruptedAttemptsFromEvents(interruptedEvents);
  const resultJson = row.session.resultJson ?? attemptRow?.resultJson ?? null;
  const result = resultJson ? (JSON.parse(resultJson) as EvaluationResult) : null;
  const attempt: SessionAttemptState | null = attemptRow
    ? {
        id: attemptRow.id,
        status: attemptRow.status as SessionAttemptState["status"],
        weightedTotal: attemptRow.weightedTotal,
        scoredAt: toIso(attemptRow.scoredAt),
        error: attemptRow.error,
        maxAttempts: attemptRow.maxAttempts,
        unlimitedAttempts: attemptRow.unlimitedAttempts,
        attemptAggregation: attemptRow.attemptAggregation as SessionAttemptState["attemptAggregation"],
        tokensTotal: attemptRow.tokensTotal,
        costAmount: attemptRow.costAmount,
        costCurrency: attemptRow.costCurrency,
      }
    : null;
  const turnSnapshots = turnRows.map(turnRowToSnapshot);
  const activePath = activePathTurns(turnSnapshots);
  const sessionSnapshot = sessionRowToSnapshot(row.session);
  const rules = interactionRulesFor(sessionSnapshot);
  // The one token seam: the same limit the guardrail enforces and Token Efficiency
  // scores against, with the usage the examinee surface renders (ADR-0043).
  const tokenUsage = sessionTokenUsage(totalSessionTokens(turnSnapshots).total, row.session.tokenBudget);
  return {
    id: row.session.id,
    organizationId: row.session.organizationId,
    assessmentId: row.session.assessmentId ?? null,
    assessmentVersionId: row.session.assessmentVersionId ?? null,
    assessmentAttemptId: row.session.assessmentAttemptId ?? null,
    questionKey: row.questionKey,
    questionTitle: row.questionTitle,
    questionType: row.questionType,
    origin: row.session.origin as SessionState["origin"],
    status: row.session.status as SessionState["status"],
    employeeId: row.session.employeeId,
    harnessVersion: row.session.harnessVersion,
    configHash: row.session.configHash,
    materialHash: row.session.materialHash,
    modelId: row.session.modelId,
    configurationVersion: row.session.configurationVersion,
    harnessHash: row.session.harnessHash,
    effectivePrompt: row.session.effectivePrompt,
    liveTestCaseId: row.session.liveTestCaseId,
    judgeStatus: row.session.judgeStatus as SessionState["judgeStatus"],
    judgeError: row.session.judgeError,
    timeLimitSeconds: row.session.timeLimitSeconds,
    startedAt: toIso(row.session.startedAt) as string,
    endedAt: toIso(row.session.endedAt),
    lastEventSeq: row.session.lastEventSeq,
    capabilities: rules.capabilities,
    materials: await pinnedMaterialViews(organizationId, {
      questionKey: row.questionKey,
      configurationVersion: row.session.configurationVersion,
    }),
    refusedAttempts,
    interruptedAttempts,
    turns: turnSnapshots.map(
      (turn): SessionTurnState => ({
        id: turn.id,
        seq: turn.seq,
        parentTurnId: turn.parentTurnId,
        examineeInput: turn.examineeInput,
        selectedOptionIds: decodeSelectedOptionIds(turn.selectedOptions),
        status: turn.status,
        timeSpentMs: turn.timeSpentMs,
        agentOutput: turn.agentOutput,
        tokens: decodeTokens(turn.tokensJson),
        agentDurationMs: turn.agentDurationMs,
        modelId: turn.modelId,
        toolCalls: decodeToolCalls(turn.toolsJson),
        skillInvocations: decodeSkillInvocations(turn.skillsJson),
        inputs: decodeTurnInputs(turn.inputsJson),
        steps: turn.steps,
        tokensTotal: turn.tokensTotal,
        costAmount: turn.costAmount,
        costCurrency: turn.costCurrency,
        judgeDurationMs: turn.judgeDurationMs,
        warnings: decodeWarnings(turn.warningsJson),
        createdAt: turn.createdAt,
        completedAt: turn.completedAt,
      }),
    ),
    activePathTurnIds: activePath.map((turn) => turn.id),
    activeTurnId: activePath.at(-1)?.id ?? null,
    tokenUsage,
    submission: sessionSnapshot.submission,
    artifacts: artifactRows.map((artifact) => ({
      id: artifact.id,
      kind: artifact.kind as SessionArtifactState["kind"],
      turnId: artifact.turnId,
      filename: artifact.filename,
      mimeType: artifact.mimeType,
      sizeBytes: artifact.sizeBytes,
      scanStatus: artifact.scanStatus as SessionArtifactState["scanStatus"],
      extractedCharacterCount: artifact.extractedText === null ? null : artifact.extractedText.length,
      extractedText: artifact.extractedText,
      // The URL is signed per read and never stored in a row. A missing signing
      // secret degrades to no link rather than failing a Session read.
      downloadUrl: artifact.scanStatus === "clean" ? safeArtifactDownloadUrl(artifact.id, artifact.organizationId) : null,
      createdAt: toIso(artifact.createdAt) as string,
    })),
    result,
    attempt,
    scoring: attempt?.status === "scoring" || (attempt === null && row.session.judgeStatus === "pending"),
  };
}

export async function startSession(
  organizationId: number,
  input: StartSessionInput,
  options: EngineOptions = {},
): Promise<SessionState> {
  const { clock } = resolveOptions(options);
  const now = clock();
  let question = await getQuestionByKey(organizationId, input.questionKey);
  if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  const strategy = getStrategy(question.type);

  let employeeId: number | null = null;
  // A Session delivered under a published Assessment (#334): the frozen version
  // supplies the weights and Attempt policy; the Question's mutable columns do not.
  let assessmentDelivery: AssessmentSessionStart | null = null;
  if (input.origin === "examinee") {
    if (typeof input.employeeId !== "number") {
      throw new SessionEngineError("INVALID_INPUT", "An examinee Session requires an Employee.");
    }
    const employee = await getEmployeeById(organizationId, input.employeeId);
    if (!employee) throw new SessionEngineError("FORBIDDEN", "Employee not found in this Organization.");
    if (input.assessmentId !== undefined && input.assessmentId !== null) {
      assessmentDelivery = await resolveAssessmentStart({
        organizationId,
        assessmentId: input.assessmentId,
        employeeId: employee.id,
        question,
        now,
        attemptNumber: input.assessmentAttemptNumber ?? null,
        finalizeSession: engineSessionFinaliser,
        engineOptions: options,
      });
    } else if (employee.functionId !== question.functionId) {
      // Function membership applies to a directly-delivered Question; an
      // Assessment's published Examinee assignment is the delivery context.
      throw new SessionEngineError("FORBIDDEN", "This Question is not available to your Function.");
    }
    employeeId = employee.id;
  } else if (input.employeeId !== undefined && input.employeeId !== null) {
    throw new SessionEngineError("INVALID_INPUT", "A Preview Session is not tied to an Employee.");
  } else if (input.assessmentId !== undefined && input.assessmentId !== null) {
    throw new SessionEngineError("INVALID_INPUT", "An Assessment Session requires an examinee Employee.");
  }

  const validation = await getLatestValidation(organizationId, question.id);
  const readiness = checkReadiness(question, validation);
  if (readiness.status !== "ready") {
    // Admins can preview any **material-valid** Question even while its Validation
    // certificate is stale or absent: the harness and Reference material are what
    // execute, so a preview stays honest while the Ready gate blocks examinees
    // (ADR-0004 extension; settled 14 Dec 2026, #346). A material-invalid Question
    // (half-built harness, missing Reference answer, broken answer key) must not run
    // even as a preview.
    const previewable = input.origin === "preview" && previewMaterialValid(question).ok;
    if (!previewable) {
      throw new SessionEngineError("NOT_READY", readiness.reason);
    }
  }

  // The frozen published settings replace the Question's legacy columns for this
  // Session only: snapshot, start gate, Attempt policy and scoring all see them.
  if (assessmentDelivery) question = assessmentDelivery.question;

  const db = getDb();
  if (employeeId !== null) {
    // Legacy/direct delivery keeps the per-Question Attempt Policy gate. An
    // Assessment-delivered Session's policy is Assessment-level and was enforced
    // when its Attempt was resolved above; the per-Question `attempts` rows are
    // Session records, not Attempts.
    if (!assessmentDelivery) {
      const attemptsUsed = await countAttemptsForEmployee(
        organizationId,
        employeeId,
        question.id,
        null,
      );
      if (!canStartAttempt(question, attemptsUsed)) {
        throw new SessionEngineError(
          "ATTEMPT_LIMIT_REACHED",
          `This Question allows ${question.maxAttempts} finished attempt${question.maxAttempts === 1 ? "" : "s"}; ${attemptsUsed} already ${
            attemptsUsed === 1 ? "counts" : "count"
          }.`,
          { maxAttempts: question.maxAttempts, attemptsUsed },
        );
      }
    }
    const existing = await findActiveExamineeSession(db, organizationId, employeeId, question.id);
    if (existing) {
      // Expiry is lazy; a Session past its time limit is abandoned here so it
      // cannot block a fresh start with a stale SESSION_ACTIVE conflict.
      await expireIfDue(organizationId, existing.id, options);
      const stillActive = await findActiveExamineeSession(db, organizationId, employeeId, question.id);
      if (stillActive) {
        throw new SessionEngineError(
          "SESSION_ACTIVE",
          "You already have an active Session for this Question; resume it instead.",
          { sessionId: stillActive.id },
        );
      }
    }
  }

  const material = readiness.material;
  const start = await strategy.start({ question, material });
  // The egress flag and search-credential presence are pinned exactly like the
  // Skills flag: flipping either changes new saves and starts, not this Session.
  const egressState = egressAvailability();
  const rubricSnapshot = buildRubricSnapshot(
    question,
    {
      materialHash: material?.materialHash ?? null,
      harnessVersion: start.harnessVersion,
      modelId: start.modelId,
    },
    {
      skillExecutionEnabled: isSkillExecutionEnabled(),
      networkEgress: {
        enabled: egressState.enabled,
        credentialConfigured: egressState.credentialConfigured,
      },
      // The per-Question relevance policy is hidden at the pilot and forced off
      // when pinned, so a stored policy cannot run while the section is hidden
      // (#120). The ADR-0037 machinery stays behind EGRESS_RELEVANCE_ENABLED.
      egressPolicy: isEgressRelevanceEnabled()
        ? (question.material?.egress ?? DEFAULT_EGRESS_POLICY)
        : { ...DEFAULT_EGRESS_POLICY },
      // The resolved Goal token usage is pinned with the rest of the instrument
      // (ADR-0044): a mid-Session edit to either token number cannot change the
      // Token Efficiency budget this Session is judged against.
      tokenGoals: tokenGoalsFor(material),
    },
  );
  const actor = input.actor ?? (input.origin === "preview" ? "admin" : "employee");
  let createdId: number;
  try {
    createdId = await db.transaction(async (tx) => {
      const row = await insertSession(tx, {
        organizationId,
        questionId: question.id,
        assessmentId: assessmentDelivery?.assessmentId ?? null,
        assessmentVersionId: assessmentDelivery?.assessmentVersionId ?? null,
        assessmentAttemptId: assessmentDelivery?.assessmentAttemptId ?? null,
        employeeId,
        origin: input.origin,
        status: "active",
        harnessVersion: start.harnessVersion,
        configHash: question.configHash,
        materialHash: material?.materialHash ?? null,
        modelId: start.modelId,
        configurationVersion: question.configurationVersion,
        harnessHash: material?.harnessHash ?? null,
        effectivePrompt: material?.harness.systemPrompt ?? null,
        liveTestCaseId:
          question.type === "conversation"
            ? "reference-conversation"
            : question.configuration
              ? (liveTestCase(question.configuration)?.id ?? null)
              : null,
        tokenBudget: tokenBudgetFor(question, material),
        executionBudgetMs: material?.manifest.executionBudgetMs ?? null,
        rubricSnapshot,
        judgeStatus: null,
        judgeError: null,
        submissionText: null,
        submissionArtifactIds: "[]",
        submissionUpdatedAt: null,
        timeLimitSeconds:
          assessmentDelivery?.remainingTimeLimitSeconds ?? question.timeLimitSeconds,
        startedAt: now,
        endedAt: null,
        resultJson: null,
        lastEventSeq: 0,
        createdAt: now,
      });
      await appendSessionEvents(tx, {
        organizationId,
        sessionId: row.id,
        actor,
        createdAt: now,
        events: [{ kind: "session_started", payload: { session: sessionRowToSnapshot(row) } }],
      });
      return row.id;
    });
  } catch (error) {
    if (uniqueViolation(error) && employeeId !== null) {
      const existing = await findActiveExamineeSession(db, organizationId, employeeId, question.id);
      throw new SessionEngineError(
        "SESSION_ACTIVE",
        "You already have an active Session for this Question; resume it instead.",
        existing ? { sessionId: existing.id } : {},
      );
    }
    throw error;
  }

  return loadSessionState(organizationId, createdId);
}

export async function submitTurn(
  organizationId: number,
  sessionId: number,
  rawInput: SubmitTurnInput,
  options: EngineOptions = {},
): Promise<SessionState> {
  const { clock } = resolveOptions(options);
  const now = clock();
  await expireIfDue(organizationId, sessionId, options);
  const intake = await intakeTurn({ organizationId, sessionId, rawInput, now, options });
  if (intake.kind === "replay") return loadSessionState(organizationId, sessionId);
  const outcome = await runAgentTurn({ plan: intake.plan, options, now });
  const committed = await commitTurn({ plan: intake.plan, outcome, now, options });
  if (committed.kind === "interrupted" || committed.kind === "blocked") throw committed.error;
  return loadSessionState(organizationId, sessionId);
}

/**
 * The Session Engine as the Attempt clock's injected Session-finaliser. The
 * Attempt clock owns the Attempt deadline and reconciliation; this finaliser
 * performs Session-only expiry — it never re-enters reconciliation — so the
 * clock can finalise every live Session before it settles the due Attempts.
 * `assessment-attempt-runtime.ts` is the production adapter that exposes it.
 */
export const engineSessionFinaliser: SessionFinaliser = async ({
  organizationId,
  sessionId,
  now,
  engineOptions,
}) => {
  await finalizeExpiredSession(organizationId, sessionId, {
    ...(engineOptions ?? {}),
    clock: () => now,
  });
};

/**
 * Expires one Session whose own time limit has passed (injected clock), returning
 * the Assessment Attempt it was delivered inside so the caller can settle the
 * Attempt clock. Another request may have finished the Session between the check
 * and the write; a queue outage during lazy expiry leaves the Session active for
 * the next read rather than turning every read into a 500.
 */
async function finalizeExpiredSession(
  organizationId: number,
  sessionId: number,
  options: EngineOptions,
): Promise<number | null> {
  const now = resolveOptions(options).clock();
  const row = await findSessionWithQuestion(getDb(), organizationId, sessionId);
  if (!row || row.session.status !== "active") return null;
  const deadline = new Date(row.session.startedAt).getTime() + row.session.timeLimitSeconds * 1000;
  if (new Date(now).getTime() < deadline) return null;
  try {
    return await finalizeSession(organizationId, sessionId, "expired", now, options);
  } catch (error) {
    if (error instanceof SessionEngineError && !["SESSION_FINISHED", "SESSION_NOT_ACTIVE"].includes(error.code)) {
      throw error;
    }
    return null;
  }
}

/** Lets the Attempt clock settle a due Attempt after its Session finished or expired. */
async function settleAttemptAfterSession(
  organizationId: number,
  attemptId: number | null,
  now: string,
  options: EngineOptions,
): Promise<void> {
  if (attemptId === null) return;
  await reconcileDueAttempts({
    organizationId,
    attemptIds: [attemptId],
    now,
    finalizeSession: engineSessionFinaliser,
    engineOptions: options,
  });
}

/** Lazily expires a Session whose time limit has passed (injected clock). */
export async function expireIfDue(
  organizationId: number,
  sessionId: number,
  options: EngineOptions = {},
): Promise<void> {
  const now = resolveOptions(options).clock();
  const attemptId = await finalizeExpiredSession(organizationId, sessionId, options);
  await settleAttemptAfterSession(organizationId, attemptId, now, options);
}

export async function finishSession(
  organizationId: number,
  sessionId: number,
  options: EngineOptions = {},
): Promise<SessionState> {
  const now = resolveOptions(options).clock();
  await expireIfDue(organizationId, sessionId, options);
  const row = await findSession(getDb(), organizationId, sessionId);
  if (!row) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  if (row.status === "finished") {
    throw new SessionEngineError("SESSION_FINISHED", "The Session is already finished.");
  }
  // Clicking Finish at the deadline returns the expired/abandoned outcome the
  // clock already produced instead of failing the request.
  if (row.status !== "active") return loadSessionState(organizationId, sessionId);
  const attemptId = await finalizeSession(organizationId, sessionId, "finished", now, options);
  await settleAttemptAfterSession(organizationId, attemptId, now, options);
  return loadSessionState(organizationId, sessionId);
}

/**
 * Records `judging_started` when the worker begins a job, before the (possibly
 * long) judge call. Idempotent enough for retries: each attempt is an Event.
 */
export async function beginJudging(metadata: JudgeJobMetadata, options: EngineOptions = {}): Promise<void> {
  const target = judgeTarget(metadata);
  if (!target) return;
  const { organizationId, sessionId } = target;
  const now = resolveOptions(options).clock();
  await getDb().transaction(async (tx) => {
    await lockSessionRow(tx, organizationId, sessionId);
    const current = await findSession(tx, organizationId, sessionId);
    if (!current || current.judgeStatus !== "pending") return;
    const attempt = await findAttemptBySession(tx, organizationId, sessionId);
    await appendSessionEvents(tx, {
      organizationId,
      sessionId,
      actor: "system",
      createdAt: now,
      events: [{ kind: "judging_started", payload: { attemptId: attempt?.id ?? null } }],
    });
  });
}

/**
 * Ownership/role check data, read without lazily expiring the Session: an
 * unauthorised reader must not mutate another employee's Session.
 */
export async function getSessionAccess(organizationId: number, sessionId: number): Promise<SessionAccess> {
  const row = await findSessionWithQuestion(getDb(), organizationId, sessionId);
  if (!row) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  return {
    id: row.session.id,
    organizationId: row.session.organizationId,
    origin: row.session.origin as SessionAccess["origin"],
    employeeId: row.session.employeeId,
    status: row.session.status as SessionAccess["status"],
  };
}

/**
 * Stops the Turn currently generating for a Conversation Session (#108).
 *
 * The in-flight model run is cancelled through the in-process registry; the
 * Turn request itself settles with `TURN_INTERRUPTED` after recording one
 * `turn_interrupted` Event. Returns whether a run was there to stop — a Stop can
 * arrive just after the reply landed, which is a no-op rather than an error.
 */
export async function interruptSessionTurn(
  organizationId: number,
  sessionId: number,
  clientRequestId: string | null = null,
): Promise<boolean> {
  const row = await findSessionWithQuestion(getDb(), organizationId, sessionId);
  if (!row) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  if (row.questionType !== "conversation") {
    throw new SessionEngineError("UNSUPPORTED_QUESTION_TYPE", "Only Conversation Turns can be stopped.");
  }
  return interruptActiveTurnRun(sessionId, clientRequestId);
}

export async function getSession(
  organizationId: number,
  sessionId: number,
  options: EngineOptions = {},
): Promise<SessionState> {
  await expireIfDue(organizationId, sessionId, options);
  return loadSessionState(organizationId, sessionId);
}

/**
 * Read-only Session report view model for a stored Attempt or Preview Session.
 *
 * A Conversation Attempt's frozen JSON is authoritative (ADR-0020); a Preview
 * Session has no Attempt row, so the same contract is derived from its Session
 * projection and Event log. Scored types carry the stored EvaluationResult. The
 * Event log supplies the guardrail verdicts in both cases. The record is frozen at
 * finish, so an active Session is rejected rather than shown half-written.
 */
export async function getSessionReport(
  organizationId: number,
  sessionId: number,
  options: EngineOptions = {},
): Promise<SessionReport> {
  const session = await getSession(organizationId, sessionId, options);
  // A report exists only for a stored Attempt or a terminal Preview Session.
  // Abandoned Sessions have no frozen record, so they are refused like an
  // active one instead of rendering an empty report.
  if (session.status !== "finished" && session.status !== "expired") {
    throw new SessionEngineError("INVALID_INPUT", "A Session report is only available for a finished or expired Session.");
  }
  const [events, question, employee, projection] = await Promise.all([
    getSessionEvents(organizationId, sessionId),
    questionForSessionVersion(organizationId, session.questionKey, session.configurationVersion),
    session.employeeId !== null ? getEmployeeById(organizationId, session.employeeId) : Promise.resolve(null),
    getSessionProjectionSnapshot(organizationId, sessionId),
  ]);
  if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  // Decode the frozen JSON once: the Attempt's own copy is authoritative, and a
  // Preview Session (which never creates an Attempt) derives the same contract.
  let conversation: ConversationEvidence | null = null;
  if (session.questionType === "conversation") {
    conversation =
      decodeConversationEvidence(projection.attempt?.evidenceJson ?? null) ??
      buildConversationEvidence({
        session: projection.session,
        turns: projection.turns,
        activePath: activePathTurns(projection.turns),
        artifacts: projection.artifacts,
        events,
        endedAt: session.endedAt ?? session.startedAt,
      });
  }
  const deliveredImages =
    question.type === "conversation"
      ? inAgentContextImageMaterials(question.materials, question.materialAssets)
          .filter(({ asset }) => asset.scanStatus === "clean")
          .map(({ item, asset }) => ({
          materialItemId: item.id,
          questionAssetId: asset.id,
          filename: asset.filename,
          mimeType: asset.mimeType,
          sizeBytes: asset.sizeBytes,
          contentHash: asset.contentHash,
          downloadUrl: safeQuestionAssetDownloadUrl(asset.id, organizationId),
        }))
      : [];
  // The Goal token usage the Session pinned at start (ADR-0044). The report reads
  // the frozen snapshot, never the current configuration; a snapshot written
  // before the two-number model falls back to the pinned Session token limit.
  // Unlike scoring, the read model tolerates a Session with no pinned limit.
  const pinnedTokenGoals = tokenGoalsFromRubricSnapshot(projection.session.rubricSnapshot);
  const tokenGoal = pinnedTokenGoals?.goalSessionTokens ?? session.tokenUsage.limit;
  // The Department row is the Employee's Department. A Preview Session (or a
  // Session whose Employee row is gone) falls back to the delivering Assessment's
  // frozen Examinee Function (#336), then to the Question's legacy Function.
  const deliveryContext = await assessmentContextForSession(organizationId, session);
  return buildSessionReport({
    session,
    events,
    departmentName:
      employee?.departmentName ??
      deliveryFunctionName(deliveryContext, employee?.id ?? null, question.functionName),
    employee: employee ? { id: employee.id, name: employee.name, jobTitle: employee.jobTitle } : null,
    conversation,
    // The pinned version's Materials, exactly as the Session resolved them: a
    // later edit or rollback cannot rewrite what this evidence prints. Every Type
    // can carry examinee-shown items now (#265); a weighted Question may also have
    // agent-context ones, which only the Conversation evidence renders.
    materials: question.materials,
    materialAssets: question.materialAssets,
    deliveredImages,
    tokenGoal,
  });
}

/**
 * The peer comparison for one Question's Session report (#179).
 *
 * Reads every stored scored Attempt at the Question in this Organization, then
 * aggregates them excluding the viewed employee's own Attempts, so "peers" means
 * other employees. Every current Rubric Field key gets a sample (an explicit empty
 * one when no peer stored a value), so the report can render the field's
 * below-threshold state rather than inventing a fallback. The seam is stored data
 * only: it never fabricates a benchmark or an average a thin sample cannot support
 * (the presentation helper owns the threshold). Preview Runs never create Attempts,
 * so they cannot enter a sample.
 */
export async function getPeerComparison(
  organizationId: number,
  questionId: number,
  viewedEmployeeId: number,
): Promise<PeerComparison> {
  const [facts, fieldKeys] = await Promise.all([
    listPeerAttemptFacts(organizationId, questionId),
    listRubricFieldKeys(organizationId, questionId),
  ]);
  return aggregatePeerComparison(facts, viewedEmployeeId, fieldKeys);
}

/**
 * Uploads, scans, extracts, content-addresses and records one Files In / Images In
 * Turn-input Artifact on an active Conversation Session (ADR-0031).
 *
 * The upload path enforces the pinned Question's Capabilities, the deployment
 * flag, the accepted types, the per-file size cap and the deployment's vision
 * support for an image before anything is recorded. Documents are extracted once
 * here (the extraction port, ADR-0029) and the text is stored on the row, so the
 * Turn request can carry it without a second parse. The Artifact is linked to a
 * Turn when the Turn is submitted.
 */
export async function recordTurnInput(
  organizationId: number,
  sessionId: number,
  input: UploadedArtifactInput,
  options: EngineOptions = {},
): Promise<ArtifactSnapshot> {
  const { clock } = resolveOptions(options);
  const now = clock();
  await expireIfDue(organizationId, sessionId, options);
  if (!isFileCapabilitiesEnabled()) {
    throw new SessionEngineError(
      "CAPABILITY_DISABLED",
      "File inputs are disabled for this deployment (FILE_CAPABILITIES_ENABLED).",
    );
  }
  const db = getDb();
  const sessionRow = await findSessionWithQuestion(db, organizationId, sessionId);
  if (!sessionRow) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  if (sessionRow.session.status !== "active") throw inactiveSessionError(sessionRow.session);
  const question = await questionForSessionRow(organizationId, sessionRow);
  if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  if (question.type !== "conversation") {
    throw new SessionEngineError("INVALID_INPUT", "Only Conversation Sessions accept file inputs.");
  }
  const material = materialFor(question);
  const maxBytes = material?.harness.limits.maxFileBytes ?? HARNESS_LIMIT_DEFAULTS.maxFileBytes;
  const maxFilesPerTurn = material?.harness.limits.maxFilesPerTurn ?? HARNESS_LIMIT_DEFAULTS.maxFilesPerTurn;
  const validation = validateUploadOrThrow(input, maxBytes);
  assertTurnInputCapability(question, validation.mimeType);
  const image = isImageMimeType(validation.mimeType);
  if (image && !modelDeclaresVision(material)) {
    throw new SessionEngineError(
      "VISION_UNSUPPORTED",
      "Images In requires a vision-capable Model; the Harness Profile's Model does not declare vision.",
    );
  }

  // The per-Turn file cap is checked before scanning, extracting or storing, so a
  // refused upload records nothing (and leaves no orphan object bytes). A pending
  // input is already evidence even before it is sent with a Turn, so it counts.
  const bytes = Uint8Array.from(input.bytes);
  const contentHashPreview = sha256Bytes(bytes);
  const pending = (await listArtifacts(db, organizationId, sessionId))
    .filter((artifact) => artifact.kind === "turn_input" && artifact.turnId === null)
    .map(artifactRowToSnapshot);
  const duplicate = pending.find((artifact) => artifact.contentHash === contentHashPreview);
  if (duplicate) return duplicate;
  if (pending.length >= maxFilesPerTurn) {
    throw new SessionEngineError(
      "ARTIFACT_LIMIT_REACHED",
      `A Turn can carry at most ${maxFilesPerTurn} file${maxFilesPerTurn === 1 ? "" : "s"}; this Session already has ${pending.length} uploaded file${pending.length === 1 ? "" : "s"} waiting to be sent. Send them in a Turn first.`,
      { limit: maxFilesPerTurn },
    );
  }

  const scanner = options.malwareScanner ?? getMalwareScanner();
  const scanDetail = await scanUploadOrThrow(scanner, {
    filename: validation.filename,
    mimeType: validation.mimeType,
    bytes,
  });

  let extractedText: string | null = null;
  let extractionJson: string | null = null;
  if (!image) {
    const extraction = options.extraction ?? createLocalExtractionPort();
    let result;
    try {
      result = await extraction.extract({
        bytes,
        mimeType: validation.mimeType,
        filename: validation.filename,
      });
    } catch (error) {
      throw new SessionEngineError(
        "EXTRACTION_FAILED",
        error instanceof ExtractionError ? error.message : "The document could not be read.",
      );
    }
    if (!result.ok) {
      throw new SessionEngineError("EXTRACTION_FAILED", result.error, { reason: result.code });
    }
    extractedText = result.document.text;
    extractionJson = JSON.stringify(extractionProvenance(result));
  }

  const { contentHash, storageKey } = await storeArtifactBytes(organizationId, bytes, validation.mimeType, options);

  let recorded: ArtifactSnapshot | null = null;
  await db.transaction(async (tx) => {
    await lockSessionRow(tx, organizationId, sessionId);
    const current = await findSession(tx, organizationId, sessionId);
    if (!current || current.status !== "active") throw inactiveSessionError(current);
    const existing = await listArtifacts(tx, organizationId, sessionId);
    const stillPending = existing.filter((artifact) => artifact.kind === "turn_input" && artifact.turnId === null);
    const raced = stillPending.find((artifact) => artifact.contentHash === contentHash);
    if (raced) {
      recorded = artifactRowToSnapshot(raced);
      return;
    }
    if (stillPending.length >= maxFilesPerTurn) {
      throw new SessionEngineError(
        "ARTIFACT_LIMIT_REACHED",
        `A Turn can carry at most ${maxFilesPerTurn} file${maxFilesPerTurn === 1 ? "" : "s"}.`,
        { limit: maxFilesPerTurn },
      );
    }
    recorded = await insertRecordedArtifact(tx, {
      organizationId,
      sessionId,
      questionId: question.id,
      employeeId: current.employeeId,
      kind: "turn_input",
      turnId: null,
      filename: validation.filename,
      mimeType: validation.mimeType,
      sizeBytes: bytes.length,
      contentHash,
      storageKey,
      scanDetail,
      extractedText,
      extractionJson,
      now,
      actor: sessionActor(sessionRowToSnapshot(current)),
    });
  });

  if (!recorded) throw new SessionEngineError("STORAGE_FAILED", "The file could not be recorded.");
  return recorded;
}

/**
 * Uploads, scans, content-addresses and records one Artifact on an active
 * Conversation Session. The artifact_added Event and the projection are written
 * in one transaction; the object is stored before the row so a recorded Artifact
 * always has bytes. An infected or unscannable file is rejected before either
 * write, and identical bytes in the same Session are deduplicated.
 */
export async function recordArtifact(
  organizationId: number,
  sessionId: number,
  input: UploadedArtifactInput,
  options: EngineOptions = {},
): Promise<ArtifactSnapshot> {
  const { clock } = resolveOptions(options);
  const now = clock();
  await expireIfDue(organizationId, sessionId, options);
  const db = getDb();
  const sessionRow = await findSessionWithQuestion(db, organizationId, sessionId);
  if (!sessionRow) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  if (sessionRow.session.status !== "active") throw inactiveSessionError(sessionRow.session);
  const question = await questionForSessionRow(organizationId, sessionRow);
  if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  if (question.type !== "conversation") {
    throw new SessionEngineError("INVALID_INPUT", "Only Conversation Sessions accept Submission Artifacts.");
  }
  const material = materialFor(question);
  const maxBytes = material?.harness.limits.maxFileBytes ?? HARNESS_LIMIT_DEFAULTS.maxFileBytes;
  const maxFiles = material?.harness.limits.maxFilesPerSubmission ?? HARNESS_LIMIT_DEFAULTS.maxFilesPerSubmission;
  const validation = validateUploadOrThrow(input, maxBytes);

  const scanner = options.malwareScanner ?? getMalwareScanner();
  const scanDetail = await scanUploadOrThrow(scanner, {
    filename: validation.filename,
    mimeType: validation.mimeType,
    bytes: input.bytes,
  });

  const bytes = Uint8Array.from(input.bytes);
  // A Submission attachment is extracted once here, exactly like a Turn input, so
  // the protocol v4 judge can read a submitted workbook's content (ADR-0036). An
  // image attachment stays unextracted; its bytes are still recorded evidence.
  let extractedText: string | null = null;
  let extractionJson: string | null = null;
  if (!isImageMimeType(validation.mimeType)) {
    const extraction = options.extraction ?? createLocalExtractionPort();
    let result;
    try {
      result = await extraction.extract({
        bytes,
        mimeType: validation.mimeType,
        filename: validation.filename,
      });
    } catch (error) {
      throw new SessionEngineError(
        "EXTRACTION_FAILED",
        error instanceof ExtractionError ? error.message : "The document could not be read.",
      );
    }
    if (!result.ok) {
      throw new SessionEngineError("EXTRACTION_FAILED", result.error, { reason: result.code });
    }
    extractedText = result.document.text;
    extractionJson = JSON.stringify(extractionProvenance(result));
  }

  const { contentHash, storageKey } = await storeArtifactBytes(organizationId, bytes, validation.mimeType, options);

  let recorded: ArtifactSnapshot | null = null;
  await db.transaction(async (tx) => {
    await lockSessionRow(tx, organizationId, sessionId);
    const current = await findSession(tx, organizationId, sessionId);
    if (!current || current.status !== "active") throw inactiveSessionError(current);
    const existing = await listArtifacts(tx, organizationId, sessionId);
    const duplicate = existing.find((artifact) => artifact.contentHash === contentHash);
    if (duplicate) {
      recorded = artifactRowToSnapshot(duplicate);
      return;
    }
    if (existing.length >= maxFiles) {
      throw new SessionEngineError(
        "ARTIFACT_LIMIT_REACHED",
        `A Submission can carry at most ${maxFiles} file${maxFiles === 1 ? "" : "s"}.`,
        { limit: maxFiles },
      );
    }
    recorded = await insertRecordedArtifact(tx, {
      organizationId,
      sessionId,
      questionId: question.id,
      employeeId: current.employeeId,
      kind: "submission",
      turnId: null,
      filename: validation.filename,
      mimeType: validation.mimeType,
      sizeBytes: bytes.length,
      contentHash,
      storageKey,
      scanDetail,
      extractedText,
      extractionJson,
      now,
      actor: sessionActor(sessionRowToSnapshot(current)),
    });
  });

  if (!recorded) throw new SessionEngineError("STORAGE_FAILED", "The Artifact could not be recorded.");
  return recorded;
}

/** Every Artifact recorded on a Session, newest last. */
export async function listSessionArtifacts(
  organizationId: number,
  sessionId: number,
): Promise<ArtifactSnapshot[]> {
  const db = getDb();
  const session = await findSession(db, organizationId, sessionId);
  if (!session) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  return (await listArtifacts(db, organizationId, sessionId)).map(artifactRowToSnapshot);
}

/** One Artifact, scoped to its Organization (used by the signed download route). */
export async function getSessionArtifact(
  organizationId: number,
  artifactId: number,
): Promise<ArtifactSnapshot> {
  const row = await findArtifactById(getDb(), organizationId, artifactId);
  if (!row) throw new SessionEngineError("ARTIFACT_NOT_FOUND", "Artifact not found.");
  return artifactRowToSnapshot(row);
}

/** Events after a sequence number, for the SSE tail and reconnect (`after`). */
export async function getSessionEventsAfter(
  organizationId: number,
  sessionId: number,
  afterSeq: number,
): Promise<SessionEvent[]> {
  const row = await findSession(getDb(), organizationId, sessionId);
  if (!row) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  const safeAfter = Number.isInteger(afterSeq) && afterSeq > 0 ? afterSeq : 0;
  return listSessionEventsAfter(getDb(), organizationId, sessionId, safeAfter);
}

interface JudgeTarget {
  organizationId: number;
  sessionId: number;
}

function isConversationJudgeRun(
  run: JudgeWorkerRun | ConversationJudgeWorkerRun,
): run is ConversationJudgeWorkerRun {
  return run.response.protocolVersion === CONVERSATION_JUDGE_PROTOCOL_VERSION;
}

function judgeTarget(metadata: JudgeJobMetadata): JudgeTarget | null {
  const sessionId = Number(metadata.sessionId);
  const organizationId = Number(metadata.organizationId);
  // Non-engine jobs (validation, one-off replays) carry no Session and are not
  // applied to a Session projection.
  if (!Number.isInteger(sessionId) || sessionId <= 0) return null;
  if (!Number.isInteger(organizationId) || organizationId <= 0) {
    throw new SessionEngineError("INVALID_INPUT", "A judge job is missing its Organization scope.", { sessionId });
  }
  return { organizationId, sessionId };
}

/**
 * Applies a successful judge result to the owning Session/Attempt — or to the
 * Preview Session when there is no Attempt. Idempotent: a duplicate or replayed
 * job for an already-judged Session is a no-op.
 *
 * Protocol v4 (Conversation) applies through the Conversation scoring path; v2
 * (Open-Ended) through the existing Repeat Count aggregation, byte-identically.
 */
export async function applyJudgeOutcome(
  metadata: JudgeJobMetadata,
  run: JudgeWorkerRun | ConversationJudgeWorkerRun,
  options: EngineOptions = {},
): Promise<SessionState | null> {
  if (isConversationJudgeRun(run)) {
    return applyConversationJudgeOutcome(metadata, run, options);
  }
  const target = judgeTarget(metadata);
  if (!target) return null;
  const { organizationId, sessionId } = target;
  const now = resolveOptions(options).clock();
  const db = getDb();

  await db.transaction(async (tx) => {
    await lockSessionRow(tx, organizationId, sessionId);
    const sessionRow = await findSessionWithQuestion(tx, organizationId, sessionId);
    if (!sessionRow) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
    const current = sessionRow.session;
    if (current.judgeStatus === "completed" || current.judgeStatus === "failed") return;
    if (current.judgeStatus !== "pending") {
      throw new SessionEngineError("SESSION_NOT_ACTIVE", "This Session is not awaiting a judge result.");
    }
    const question = await questionForSessionRow(organizationId, sessionRow);
    if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
    const session = sessionRowToSnapshot(current);
    const turnRows = await listTurns(tx, organizationId, sessionId);
    const turn = turnRows[0] ? turnRowToSnapshot(turnRows[0]) : null;
    if (!turn) throw new SessionEngineError("EVENT_LOG_CORRUPT", "A judged Session has no Turn.");
    const agentRuns = decodeAgentRuns(turn);
    if (agentRuns.length === 0) {
      throw new SessionEngineError("EVENT_LOG_CORRUPT", "The Turn recorded no Agent Under Test runs.");
    }

    const judged = run.response.judged ?? [];
    const judgeDurationMs = judged.reduce((total, entry) => total + (entry.judgeDurationMs ?? 0), 0);
    const response: AttemptRunResult = aggregateOpenEndedJudgements({
      agentRuns,
      judged,
      warnings: run.warnings,
      judgeDurationMs,
    });
    const attempt = await findAttemptBySession(tx, organizationId, sessionId);
    const scoringQuestion = questionForScoring(question, session, attempt?.rubricSnapshot ?? null);
    // Token Efficiency is scored against the goal pinned at start (ADR-0044), not
    // the Session token limit that caps the run.
    const tokenTarget = tokenEfficiencyTargetForSession(session, question);
    const result = scoreOpenEndedAttempt({
      question: scoringQuestion,
      prompt: turn.examineeInput ?? "",
      response,
      timeSpentMs: turn.timeSpentMs ?? 0,
      tokenBudget: tokenTarget.goalSessionTokens,
      tokenTarget,
      preview: session.origin === "preview",
      now,
    });
    const resultJson = JSON.stringify(result);

    // Judge usage (ADR-0034): the judge calls are attributed to the Attempt with
    // the price in force now, and the Attempt's denormalised totals are updated.
    const judgeTokens = judged.reduce<TokenUsage>(
      (sum, entry) => ({
        input: sum.input + (entry.judgeTokens?.input ?? 0),
        output: sum.output + (entry.judgeTokens?.output ?? 0),
        total: sum.total + (entry.judgeTokens?.total ?? 0),
      }),
      { input: 0, output: 0, total: 0 },
    );
    const judgeCost = computeCostSnapshot({ modelId: judgeUsageModelId(), tokens: judgeTokens });
    if (judgeTokens.total > 0 || judgeDurationMs > 0) {
      await insertUsageRecords(tx, [
        {
          organizationId,
          sessionId,
          questionId: question.id,
          employeeId: session.employeeId ?? null,
          turnId: turn.id,
          attemptId: attempt?.id ?? null,
          activity: "judge",
          modelId: judgeUsageModelId(),
          tokens: judgeTokens,
          cost: judgeCost,
          durationMs: judgeDurationMs,
          createdAt: now,
        },
      ]);
    }
    const judgedUsage = sumUsageTotals([
      {
        tokensTotal: attempt?.tokensTotal ?? 0,
        costAmount: attempt?.costAmount ?? 0,
        costCurrency: attempt?.costCurrency ?? judgeCost.currency,
      },
      { tokensTotal: judgeTokens.total, costAmount: judgeCost.amount, costCurrency: judgeCost.currency },
    ]);

    let attemptSnapshot: AttemptSnapshot | null = null;
    if (attempt) {
      await updateAttemptProjection(tx, organizationId, attempt.id, {
        status: "scored",
        scoredAt: now,
        agentOutput: response.agentOutput ?? null,
        resultJson,
        error: null,
        tokensTotal: judgedUsage.tokensTotal,
        costAmount: judgedUsage.costAmount,
        costCurrency: judgedUsage.costCurrency,
        ...scoringColumns(result),
      });
      const updated = await findAttemptById(tx, organizationId, attempt.id);
      attemptSnapshot = updated ? attemptRowToSnapshot(updated) : null;
    } else if (session.origin === "examinee") {
      throw new SessionEngineError("EVENT_LOG_CORRUPT", "An examinee judged Session has no Attempt.");
    }

    await updateSessionProjection(tx, organizationId, sessionId, {
      resultJson,
      judgeStatus: "completed",
      judgeError: null,
    });
    const judgedTurn: TurnSnapshot = {
      ...turn,
      aggregatedJson: JSON.stringify(response),
      agentOutput: response.agentOutput ?? null,
      tokensJson: response.tokens ? JSON.stringify(response.tokens) : null,
      agentDurationMs: response.agentDurationMs ?? null,
      modelId: response.model ?? session.modelId,
      judgeDurationMs,
      warningsJson: JSON.stringify(response.warnings ?? []),
    };
    await updateTurnProjection(tx, organizationId, turn.id, {
      aggregatedJson: judgedTurn.aggregatedJson,
      agentOutput: judgedTurn.agentOutput,
      tokensJson: judgedTurn.tokensJson,
      agentDurationMs: judgedTurn.agentDurationMs,
      modelId: judgedTurn.modelId,
      judgeDurationMs: judgedTurn.judgeDurationMs,
      warningsJson: judgedTurn.warningsJson,
    });
    await appendSessionEvents(tx, {
      organizationId,
      sessionId,
      actor: "system",
      createdAt: now,
      events: [
        {
          kind: "judging_completed",
          payload: {
            status: "completed",
            resultJson,
            attempt: attemptSnapshot,
            turn: judgedTurn,
            error: null,
            judgeDurationMs,
          },
        },
      ],
    });
  });

  return loadSessionState(organizationId, sessionId);
}

/**
 * Applies a protocol v4 (Conversation) judge result: per-field verdicts are
 * scored through the existing arithmetic, the Attempt moves `scoring` → `scored`
 * with its frozen field evidence, the judge usage is attributed to the v4 judge
 * Model, and idempotency reuses the Session's `judge_status = 'pending'` gate so
 * a retried or replayed job never double-scores. No result is fabricated.
 */
async function applyConversationJudgeOutcome(
  metadata: JudgeJobMetadata,
  run: ConversationJudgeWorkerRun,
  options: EngineOptions = {},
): Promise<SessionState | null> {
  const target = judgeTarget(metadata);
  if (!target) return null;
  const { organizationId, sessionId } = target;
  const now = resolveOptions(options).clock();
  const db = getDb();

  await db.transaction(async (tx) => {
    await lockSessionRow(tx, organizationId, sessionId);
    const sessionRow = await findSessionWithQuestion(tx, organizationId, sessionId);
    if (!sessionRow) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
    const current = sessionRow.session;
    if (current.judgeStatus === "completed" || current.judgeStatus === "failed") return;
    if (current.judgeStatus !== "pending") {
      throw new SessionEngineError("SESSION_NOT_ACTIVE", "This Session is not awaiting a judge result.");
    }
    const question = await questionForSessionRow(organizationId, sessionRow);
    if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
    const session = sessionRowToSnapshot(current);
    const turnRows = await listTurns(tx, organizationId, sessionId);
    const turns = turnRows.map(turnRowToSnapshot);
    if (turns.length === 0) {
      throw new SessionEngineError("EVENT_LOG_CORRUPT", "A judged Conversation has no Turns.");
    }
    // A Preview Session is judged without an Attempt (ticket #87): its pinned
    // rubric snapshot lives on the Session, and the result is stored on the
    // Session projection. An examinee finish must still own an Attempt.
    const attempt = await findAttemptBySession(tx, organizationId, sessionId);
    if (!attempt && session.origin === "examinee") {
      throw new SessionEngineError("EVENT_LOG_CORRUPT", "A judged examinee Conversation has no Attempt.");
    }
    const scoringQuestion = questionForScoring(question, session, attempt?.rubricSnapshot ?? null);
    if (scoringQuestion.fields.length === 0) {
      throw new SessionEngineError("EVENT_LOG_CORRUPT", "An instrumented Conversation Attempt has no rubric fields.");
    }
    const verdicts = (run.response.fields ?? {}) as Record<string, ConversationFieldVerdict>;
    // The goal pinned at start is the Token Efficiency budget (ADR-0044); the
    // Session token limit stays the cap the Turn guardrails already enforce.
    const tokenTarget = tokenEfficiencyTargetForSession(session, scoringQuestion);
    const result = scoreConversationAttempt({
      question: scoringQuestion,
      session,
      turns: conversationScoringTurns(turns),
      verdicts,
      judgeWarnings: run.warnings,
      judgeDurationMs: run.response.judgeDurationMs,
      timeSpentMs: conversationTimeSpentMs(session.startedAt, now),
      tokenBudget: tokenTarget.goalSessionTokens,
      tokenTarget,
      now,
      judge: {
        modelId: conversationJudgeUsageModelId(),
        protocolVersion: CONVERSATION_JUDGE_PROTOCOL_VERSION,
        passes: run.response.passes ?? 1,
        model: run.response.judgeModel ?? null,
      },
    });
    const resultJson = JSON.stringify(result);
    const judgeModelId = conversationJudgeUsageModelId();
    const judgeTokens = run.response.judgeTokens ?? { input: 0, output: 0, total: 0 };
    const judgeDurationMs = run.response.judgeDurationMs ?? 0;
    const judgeCost = computeCostSnapshot({ modelId: judgeModelId, tokens: judgeTokens });
    if (judgeTokens.total > 0 || judgeDurationMs > 0) {
      await insertUsageRecords(tx, [
        {
          organizationId,
          sessionId,
          questionId: question.id,
          employeeId: session.employeeId ?? null,
          turnId: null,
          attemptId: attempt?.id ?? null,
          activity: "judge",
          modelId: judgeModelId,
          tokens: judgeTokens,
          cost: judgeCost,
          durationMs: judgeDurationMs,
          createdAt: now,
        },
      ]);
    }
    const judgedUsage = sumUsageTotals([
      {
        tokensTotal: attempt?.tokensTotal ?? 0,
        costAmount: attempt?.costAmount ?? 0,
        costCurrency: attempt?.costCurrency ?? judgeCost.currency,
      },
      { tokensTotal: judgeTokens.total, costAmount: judgeCost.amount, costCurrency: judgeCost.currency },
    ]);
    let attemptSnapshot: AttemptSnapshot | null = null;
    if (attempt) {
      await updateAttemptProjection(tx, organizationId, attempt.id, {
        status: "scored",
        scoredAt: now,
        resultJson,
        error: null,
        tokensTotal: judgedUsage.tokensTotal,
        costAmount: judgedUsage.costAmount,
        costCurrency: judgedUsage.costCurrency,
        ...scoringColumns(result),
      });
      const updatedAttempt = await findAttemptById(tx, organizationId, attempt.id);
      attemptSnapshot = updatedAttempt ? attemptRowToSnapshot(updatedAttempt) : null;
    }
    await updateSessionProjection(tx, organizationId, sessionId, {
      resultJson,
      judgeStatus: "completed",
      judgeError: null,
    });
    await appendSessionEvents(tx, {
      organizationId,
      sessionId,
      actor: "system",
      createdAt: now,
      events: [
        {
          kind: "judging_completed",
          payload: {
            status: "completed",
            resultJson,
            attempt: attemptSnapshot,
            error: null,
            judgeDurationMs,
            judge: {
              protocolVersion: CONVERSATION_JUDGE_PROTOCOL_VERSION,
              modelId: judgeModelId,
              passes: run.response.passes ?? 1,
              warnings: run.warnings,
            },
          },
        },
      ],
    });
  });

  return loadSessionState(organizationId, sessionId);
}

/**
 * Records the terminal judge failure after the queue exhausts its retries, so an
 * Attempt cannot stay silently stuck in `scoring`.
 */
export async function applyJudgeFailure(
  metadata: JudgeJobMetadata,
  error: Error,
  options: EngineOptions = {},
): Promise<SessionState | null> {
  const target = judgeTarget(metadata);
  if (!target) return null;
  const { organizationId, sessionId } = target;
  const now = resolveOptions(options).clock();
  const db = getDb();
  // Persisted evidence should not replay arbitrarily long provider text to the UI.
  const message = (error.message || "Judging failed.").slice(0, 500);

  await db.transaction(async (tx) => {
    await lockSessionRow(tx, organizationId, sessionId);
    const current = await findSession(tx, organizationId, sessionId);
    if (!current) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
    if (current.judgeStatus !== "pending") return;
    const attempt = await findAttemptBySession(tx, organizationId, sessionId);
    let attemptSnapshot: AttemptSnapshot | null = null;
    if (attempt) {
      await updateAttemptProjection(tx, organizationId, attempt.id, { status: "failed", error: message });
      const updated = await findAttemptById(tx, organizationId, attempt.id);
      attemptSnapshot = updated ? attemptRowToSnapshot(updated) : null;
    }
    await updateSessionProjection(tx, organizationId, sessionId, {
      judgeStatus: "failed",
      judgeError: message,
    });
    await appendSessionEvents(tx, {
      organizationId,
      sessionId,
      actor: "system",
      createdAt: now,
      events: [
        {
          kind: "judging_completed",
          payload: { status: "failed", error: message, resultJson: null, attempt: attemptSnapshot },
        },
      ],
    });
  });

  return loadSessionState(organizationId, sessionId);
}

/**
 * Fails Sessions stuck in `scoring` past a deadline. This covers jobs killed by
 * the queue hard timeout or a worker restart: the in-process catch cannot fire,
 * so the worker calls this periodically instead of leaving an Attempt stranded.
 */
export async function sweepStaleJudging(
  staleAfterMs: number,
  options: EngineOptions = {},
): Promise<number> {
  const now = resolveOptions(options).clock();
  const cutoff = new Date(new Date(now).getTime() - Math.max(staleAfterMs, 1)).toISOString();
  const stale = await listStalePendingSessions(getDb(), cutoff);
  let failedCount = 0;
  for (const row of stale) {
    try {
      await applyJudgeFailure(
        { organizationId: row.organizationId, sessionId: row.id, questionKey: row.questionKey ?? "unknown" },
        new Error("Judging did not produce a result before the deadline; the job was retried or lost."),
        options,
      );
      failedCount += 1;
    } catch {
      // A concurrent completion/failure wins; leave it alone and continue.
    }
  }
  return failedCount;
}

export async function getSessionEvents(
  organizationId: number,
  sessionId: number,
): Promise<SessionEvent[]> {
  const row = await findSession(getDb(), organizationId, sessionId);
  if (!row) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  const events = await listSessionEvents(getDb(), organizationId, sessionId);
  const verification = verifyEventChain(events);
  if (!verification.ok) {
    throw new SessionEngineError("EVENT_LOG_CORRUPT", `The Event log failed verification: ${verification.reason}.`);
  }
  return events;
}
