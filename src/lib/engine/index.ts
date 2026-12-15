/**
 * Session Engine facade.
 *
 * The highest domain seam: Session lifecycle (start, turn, finish, expiry),
 * Attempt creation, guardrail verdicts, same-transaction judging dispatch, the
 * asynchronous judge application path, event append and projection rebuild.
 * Route handlers call these functions; they never manipulate Session rows or
 * append events themselves.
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
import type { ExtractionPort } from "../extraction";
import { ExtractionError } from "../extraction/types";
import { getMalwareScanner } from "../scanner";
import type { MalwareScanner } from "../scanner/types";
import { createArtifactDownloadUrl } from "../artifact-url";
import { materialViews } from "../examinee-view";
import { inAgentContextImageMaterials } from "../material-images";
import { safeQuestionAssetDownloadUrl } from "../artifact-url";
import { findCatalogModel, resolveProviderCatalog } from "../provider/catalog";
import type { ProviderMessageContent } from "../provider/types";
import { getObjectStorage } from "../storage";
import { extractionProvenance } from "../question-assets";
import { createDocumentToolkit } from "../tools/create-document";
import {
  assessmentContextForSession,
  deliveryFunctionName,
  questionForDeliveredSession,
  resolveAssessmentStart,
  type AssessmentSessionStart,
} from "../assessment-delivery";
import { expireAssessmentAttemptRowIfDue } from "../assessment-attempts";
import { renderConversationSystemPrompt } from "../conversation-template";
import { conversationTemplateValues } from "../material-items";
import type { DocumentFormat } from "../tools/builders";
import { isWeightedQuestionType, type FileCreationFormat } from "../types";
import type { DocumentToolkit } from "../tools/create-document";
import type { ObjectStorage } from "../storage/types";
import type { MaterialView } from "../types";
import type { JudgeWorkerRun } from "../judge/worker";
import type { JudgeJobData, JudgeJobMetadata } from "../queue/judge";
import {
  buildConversationJudgeRequest,
  prepareConversationJudgePayload,
  CONVERSATION_JUDGE_PROTOCOL_VERSION,
  type ConversationJudgeWorkerRun,
} from "../judge";
import type { ConversationFieldVerdict } from "../judge";
import { defaultJudgeDispatcher } from "../queue/judge-dispatch";
import {
  countAttemptsForEmployee,
  getEmployeeById,
  insertUsageRecords,
  getLatestValidation,
  getQuestionAtConfigurationVersion,
  getQuestionByKey,
  listPeerAttemptFacts,
  listPriorConversationSubmissions,
  listRubricFieldKeys,
} from "../repository";
import { checkReadiness, previewMaterialValid } from "../readiness";
import {
  deriveTaskScope,
  liveTestCase,
  normaliseEgressPolicy,
  normaliseScreeningPolicy,
  normaliseGuardrailPolicy,
} from "../question-configuration";
import { aggregatePeerComparison, type PeerComparison } from "../peer-comparison";
import { clamp } from "../scoring";
import { DEFAULT_CAPABILITIES, DEFAULT_EGRESS_POLICY, DEFAULT_GUARDRAIL_POLICY, HARNESS_LIMIT_DEFAULTS, JUDGE_EXECUTION_TIMING_MS, guardrailsEnabled, type AttemptRunResult, type DeveloperMaterial, type EgressPolicy, type EvaluationResult, type GuardrailPolicy, type QuestionRecord, type TokenUsage } from "../types";
import {
  attemptInsertValues,
  buildRubricSnapshot,
  decodeSelectedOptionIds,
  scoringAttemptInsertValues,
  scoringColumns,
  scoringConversationAttemptInsertValues,
  tokenGoalsFromRubricSnapshot,
  unscoredAttemptInsertValues,
} from "./attempts";
import { scoreConversationAttempt, conversationScoringTurns, conversationTimeSpentMs } from "./conversation-scoring";
import {
  activePathTurns,
  buildConversationEvidence,
  pathToTurn,
  totalSessionTokens,
} from "./conversation";
import { defaultAgentRunner, defaultConversationAgentRunner } from "./defaults";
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
  findInterruptedAttemptEventByClientRequestId,
  findRefusedAttemptEventByClientRequestId,
  listInterruptedAttemptEvents,
  listRefusedAttemptEvents,
  listSessionEvents,
  verifyEventChain,
} from "./event-store";
import {
  finishActiveTurnRun,
  interruptActiveTurnRun,
  registerActiveTurnRun,
} from "./active-runs";
import {
  interruptedAttemptPayload,
  interruptedAttemptsFromEvents,
} from "./interrupted-attempts";
import {
  firstBlockingVerdict,
  guardrailChainFor,
  outputCapVerdict,
  runGuardrailChain,
  sessionTokenOverflowVerdict,
  sessionTokenWarning,
  type GuardrailVerdict,
} from "./guardrails";
import { resolveTokenGoals, sessionTokenUsage } from "../session-limits";
import { tokenEfficiencyTarget, type TokenEfficiencyTarget } from "../scoring";
import { buildSessionReport, decodeConversationEvidence, type SessionReport } from "./session-report";
import {
  decodeRefusedAttemptEvent,
  refusedAttemptPayload,
  refusedAttemptsFromEvents,
} from "./refused-attempts";
import { composeConversationSubmission, submissionColumns } from "./submission";
import { loadMaterialImages } from "./material-images";
import {
  assertTurnInputCapability,
  planTurnInputs,
  resolveRecordedTurnInputs,
  turnUserMessageContent,
  type TurnInputPlan,
} from "./turn-inputs";
import {
  addUsageTotals,
  catalogCostCurrency,
  computeCostSnapshot,
  computeEgressCostSnapshot,
  conversationJudgeUsageModelId,
  judgeUsageModelId,
  sumUsageTotals,
  ZERO_USAGE_TOTALS,
  type UsageTotals,
} from "../cost";
import { createSkillToolkit, resolveSkillPackages } from "../skills";
import type { SkillPackage, SkillToolkit } from "../skills";
import { createEgressPort, egressAvailability, resolveEgressConfig } from "../egress";
import type { EgressConfig } from "../egress/config";
import type { EgressCallRecord } from "../egress/types";
import type { EgressPort } from "../egress/types";
import {
  advisorySubmissionVerdicts,
  agentOutputAdvisory,
  createGuardedEgressPort,
  defaultRelevanceClassifier,
  defaultScreeningClassifier,
  screenToolArguments,
  screenTurnContent,
  screeningVerdictPayload,
} from "../screening";
import type {
  EgressCallEvidence,
  GuardedEgressPort,
  ScreeningRun,
  ScreeningSource,
  ScreeningVerdict,
} from "../screening";
import { canStartAttempt } from "../attempt-policy";
import { aggregateOpenEndedJudgements, scoreOpenEndedAttempt } from "./open-ended-scoring";
import type { Executor } from "./db";
import type { EngineOptions } from "./ports";
import {
  attemptRowToSnapshot,
  getSessionProjectionSnapshot,
  rebuildSessionProjections,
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
  attachUsageToAttempt,
  findTurnByClientRequestId,
  insertArtifact,
  insertAttempt,
  insertSession,
  insertTurn,
  listArtifacts,
  listSessionEventsAfter,
  listTurns,
  listStalePendingSessions,
  lockSessionRow,
  updateArtifactTurn,
  updateAttemptProjection,
  updateSessionProjection,
  updateTurnProjection,
  countSessionEgressCalls,
} from "./repository";
import { getStrategy } from "./strategies";
import type { StrategyTurnResult } from "./strategies/types";
import {
  defaultClock,
  SessionEngineError,
  type AgentRunEvidence,
  type AttemptSnapshot,
  type Clock,
  type ConversationEvidence,
  type SessionAccess,
  type ArtifactSnapshot,
  type SessionArtifactState,
  type SessionAttemptState,
  type SessionEvent,
  type SessionSnapshot,
  type SessionState,
  type SessionStatus,
  type SessionTurnState,
  type StartSessionInput,
  type StrategyOutcome,
  type SubmissionSnapshot,
  type SubmitTurnInput,
  type TurnInputEvidence,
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

interface ResolvedOptions {
  clock: Clock;
  agentRunner: typeof defaultAgentRunner;
  conversationRunner: typeof defaultConversationAgentRunner;
  judgeDispatcher: typeof defaultJudgeDispatcher;
}

function resolveOptions(options: EngineOptions): ResolvedOptions {
  return {
    clock: options.clock ?? defaultClock,
    agentRunner: options.agentRunner ?? defaultAgentRunner,
    conversationRunner: options.conversationAgentRunner ?? defaultConversationAgentRunner,
    judgeDispatcher: options.judgeDispatcher ?? defaultJudgeDispatcher,
  };
}

function uniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";
}

function sessionActor(session: { origin: "examinee" | "preview" }): "admin" | "employee" {
  return session.origin === "preview" ? "admin" : "employee";
}

/**
 * The Event sequences of the guardrail verdicts in one refusal append (#112). The
 * client groups these onto the one refused-attempt notice, so a block and its
 * warnings never stack as separate notices.
 */
function verdictSeqsFromEvents(appended: SessionEvent[]): number[] {
  return appended.filter((event) => event.kind === "guardrail_verdict").map((event) => event.seq);
}

/** The provenance a Preview judge job carries; no Attempt id exists to key it. */
function previewJudgeSource(sessionId: number): string {
  return `preview:${sessionId}`;
}

function clampTimeSpent(startedAt: string, now: string, limitSeconds: number, requested?: number): number {
  const limitMs = limitSeconds * 1000;
  const elapsed = new Date(now).getTime() - new Date(startedAt).getTime();
  const candidate = typeof requested === "number" && Number.isFinite(requested) ? requested : elapsed;
  return Math.round(clamp(candidate, 0, limitMs));
}

function inactiveSessionError(session: { status: string } | null): SessionEngineError {
  if (!session) return new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  return new SessionEngineError("SESSION_FINISHED", `The Session is already ${session.status}.`);
}

/**
 * Resolves the Question at the configuration version a Session pinned at start
 * (ADR-0028). Every Turn, finish, upload and evidence read uses this, so an edit
 * made while an employee is mid-conversation cannot change the Materials, Harness
 * Profile or Capabilities the Session runs against. A missing pinned version falls
 * back to the latest configuration (only possible for pre-pinning Sessions).
 */
/** The examinee-visible Materials of the Session's pinned configuration version. */
async function pinnedMaterialViews(
  organizationId: number,
  session: { questionKey: string; configurationVersion: number | null },
): Promise<MaterialView[]> {
  const question = await questionForSessionVersion(organizationId, session.questionKey, session.configurationVersion);
  return question ? materialViews(question.materials, question.materialAssets, organizationId) : [];
}

async function questionForSessionVersion(
  organizationId: number,
  key: string,
  configurationVersion: number | null | undefined,
): Promise<QuestionRecord | null> {
  if (configurationVersion !== null && configurationVersion !== undefined) {
    const pinned = await getQuestionAtConfigurationVersion(organizationId, key, configurationVersion);
    if (pinned) return pinned;
  }
  return getQuestionByKey(organizationId, key);
}

async function questionForSessionRow(
  organizationId: number,
  sessionRow: { questionKey: string; session: { configurationVersion: number | null } },
): Promise<QuestionRecord | null> {
  return questionForSessionVersion(organizationId, sessionRow.questionKey, sessionRow.session.configurationVersion);
}

function safeArtifactDownloadUrl(artifactId: number, organizationId: number): string | null {
  try {
    return createArtifactDownloadUrl(artifactId, organizationId).url;
  } catch {
    // No signing secret configured: the Session read still works, without links.
    return null;
  }
}

function materialFor(question: QuestionRecord): DeveloperMaterial | null {
  // Multiple Choice Selection has no agent and no material.
  if (question.type === "multiple_choice") return null;
  if (!question.material) {
    throw new SessionEngineError(
      "NOT_READY",
      `No configuration is available for this ${question.type === "conversation" ? "Conversation" : "Single prompt"} Question.`,
    );
  }
  return question.material;
}

/**
 * The Files Out Tool set for one Turn (ADR-0032): offered only when the Question
 * enables the Capability and the selected catalog Model declares tools. The
 * Harness Profile's `maxSteps` bounds the adapter's existing Tool loop, and the
 * toolkit stages generated documents for the Turn transaction to record.
 */
/** The authoring format ids map onto the deterministic document builders (#324). */
const FILE_CREATION_TO_DOCUMENT: Record<FileCreationFormat, DocumentFormat> = {
  csv: "csv",
  txt: "txt",
  md: "markdown",
  xlsx: "xlsx",
};

function filesOutTools(
  organizationId: number,
  question: QuestionRecord,
  material: DeveloperMaterial | null,
  sessionId: number,
  storage: ReturnType<typeof getObjectStorage>,
  extraction: ExtractionPort,
): DocumentToolkit | null {
  const fileCreation = question.configuration?.fileCreation;
  const newCapability = fileCreation?.enabled === true && isWeightedQuestionType(question.type);
  // The shipped Files Out Capability still drives Conversation generation; the
  // new "Files in the deliverable" capability (#324) can bound the same Tool to
  // the authored formats on either weighted type.
  const legacyFilesOut = question.type === "conversation" && question.capabilities.filesOut;
  if (!material || (!newCapability && !legacyFilesOut)) return null;
  const model = findCatalogModel(resolveProviderCatalog(), material.harness.model.id);
  if (!model?.capabilities.tools) return null;
  return createDocumentToolkit({
    organizationId,
    questionId: question.id,
    sessionId,
    storage,
    extraction,
    ...(newCapability
      ? {
          allowedFormats: (fileCreation?.formats ?? []).map(
            (format) => FILE_CREATION_TO_DOCUMENT[format],
          ),
          maxBytes: material.harness.limits.maxFileBytes,
          maxDocumentsPerTurn: material.harness.limits.maxFilesPerTurn,
        }
      : {}),
  });
}

/**
 * The Skill Tool set for one Turn (ADR-0035): offered only when the Question is a
 * Conversation, the Session pinned Skill execution enabled, the pinned
 * capabilities whitelist registered packages, and the catalog Model declares
 * tools. A package that disappeared after the Session pinned it fails closed: no
 * Tools are offered rather than an unrelated capability leaking.
 *
 * A package declaring `network: true` also needs the governed egress port
 * (ADR-0037). The port is built per Turn from the pinned enablement and credential
 * presence, with the Session's already-used call count from the Event log. When
 * network access is unavailable the port is still created and refuses with a
 * clear recorded reason, so a networked Tool is never a silent empty success.
 */
interface SkillToolSet {
  toolkit: SkillToolkit;
  /**
   * Present only when a networked package is whitelisted: the guarded port's
   * collected verdicts/usage and the configured per-call price the engine records
   * in the Turn transaction (ADR-0037 decision 8, #54).
   */
  egress: { guard: GuardedEgressPort; priceMicroUsdPerCall: number } | null;
}

async function skillTools(
  organizationId: number,
  sessionId: number,
  question: QuestionRecord,
  material: DeveloperMaterial | null,
  rules: SessionInteractionRules,
  options: EngineOptions,
): Promise<SkillToolSet | null> {
  if (!material || question.type !== "conversation") return null;
  if (!rules.skillExecutionEnabled || rules.capabilities.skills.length === 0) return null;
  const model = findCatalogModel(resolveProviderCatalog(), material.harness.model.id);
  if (!model?.capabilities.tools) return null;
  let packages: SkillPackage[];
  try {
    packages = resolveSkillPackages(rules.capabilities.skills);
  } catch (error) {
    // Fail closed and visibly: a Session pinned to a package the deployment no
    // longer contains must not silently run without the Tools it was certified
    // with. The Turn is refused and the Session stays resumable.
    throw new SessionEngineError(
      "NOT_READY",
      `A whitelisted Skill is no longer registered in this deployment: ${(error as Error).message}`,
    );
  }
  const networkSkillNames = packages.filter((pack) => pack.network === true).map((pack) => pack.name);
  if (networkSkillNames.length === 0) return { toolkit: createSkillToolkit(packages), egress: null };
  let egress: EgressPort;
  let egressConfig: EgressConfig;
  try {
    egressConfig = options.egress?.config ?? resolveEgressConfig();
    const sessionCallsUsed = await countSessionEgressCalls(
      getDb(),
      organizationId,
      sessionId,
      networkSkillNames,
    );
    egress = createEgressPort({
      config: egressConfig,
      enabled: rules.networkEgress.enabled,
      credentialConfigured: rules.networkEgress.credentialConfigured,
      sessionCallsUsed,
      ...(options.egress?.transport ? { transport: options.egress.transport } : {}),
      ...(options.egress?.resolver ? { resolver: options.egress.resolver } : {}),
      ...(options.egress?.fixtures ? { fixtures: options.egress.fixtures } : {}),
      ...(options.egress?.searchProvider ? { searchProvider: options.egress.searchProvider } : {}),
    });
  } catch (error) {
    throw new SessionEngineError(
      "NOT_READY",
      `Governed network egress is not configured for this deployment: ${(error as Error).message}`,
    );
  }
  // The recorded guardrail layer (ADR-0037 decisions 4–5, #54) wraps the port:
  // deterministic untrusted-content screening always, the Question's screening
  // classifier when enabled, and the advisory relevance judgement.
  // An enabled policy with an empty scope still judges against the task's
  // source material: derive it from the pinned Question when the Admin left it
  // blank, so the guardrail can never silently do nothing (ADR-0037 decision 4).
  const egressPolicy =
    rules.egress.enabled && rules.egress.scope.trim() === ""
      ? {
          ...rules.egress,
          scope: deriveTaskScope(question.statement, question.materials, question.materialAssets),
        }
      : rules.egress;
  const guard = createGuardedEgressPort({
    port: egress,
    egressPolicy,
    guardrails: rules.guardrails,
    harnessModelId: material.harness.model.id,
    relevanceClassifier: options.relevanceClassifier ?? defaultRelevanceClassifier(),
    screeningClassifier: options.screeningClassifier ?? defaultScreeningClassifier(),
  });
  return {
    toolkit: createSkillToolkit(packages, { egress: guard.port }),
    egress: { guard, priceMicroUsdPerCall: egressConfig.priceMicroUsdPerCall },
  };
}

/** True when the Question's catalog Model declares native vision support. */
function modelDeclaresVision(material: DeveloperMaterial | null): boolean {
  if (!material) return false;
  try {
    const model = findCatalogModel(resolveProviderCatalog(), material.harness.model.id);
    return model?.capabilities.vision === true;
  } catch {
    return false;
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

/**
 * Per-Session interaction rules snapshotted at start (ADR-0020): the capabilities
 * in force when the Session opened. Like the rubric snapshot, a later config
 * change does not retroactively alter an in-flight Session. There is no Turn cap
 * (ADR-0043): the Session token limit lives on the Session row itself.
 */
interface SessionInteractionRules {
  capabilities: QuestionRecord["capabilities"];
  /** The Skills deployment flag in force when the Session started (ADR-0035). */
  skillExecutionEnabled: boolean;
  /** Governed network egress enablement and credential presence at start (ADR-0037). */
  networkEgress: { enabled: boolean; credentialConfigured: boolean };
  /** The screening policy in force when the Session started (ADR-0033). */
  guardrails: GuardrailPolicy;
  /** The egress relevance policy in force when the Session started (ADR-0037, #54). */
  egress: EgressPolicy;
}

function interactionRulesFor(session: SessionSnapshot): SessionInteractionRules {
  // Fail closed: a Session with an unreadable snapshot gets no optional
  // interaction features. There is no Turn cap to fall back to (ADR-0043); the
  // Session token limit is snapshotted on the Session row, not in this snapshot.
  const fallback: SessionInteractionRules = {
    capabilities: DEFAULT_CAPABILITIES,
    skillExecutionEnabled: false,
    networkEgress: { enabled: false, credentialConfigured: false },
    guardrails: { ...DEFAULT_GUARDRAIL_POLICY },
    egress: { ...DEFAULT_EGRESS_POLICY },
  };
  if (!session.rubricSnapshot) return fallback;
  try {
    const parsed = JSON.parse(session.rubricSnapshot) as {
      capabilities?: QuestionRecord["capabilities"];
      /**
       * Retired (ADR-0043): a legacy Session snapshot may still carry `maxTurns`.
       * It is read and ignored so old Sessions keep loading; no Turn cap is
       * enforced, only the Session token limit.
       */
      maxTurns?: number | null;
      skillExecutionEnabled?: boolean;
      networkEgress?: { enabled?: unknown; credentialConfigured?: unknown } | null;
      guardrails?: unknown;
      /** The retired single screening policy: normalised through the one migration path (ADR-0042). */
      screening?: unknown;
      egressPolicy?: unknown;
    };
    return {
      capabilities: parsed.capabilities ?? fallback.capabilities,
      skillExecutionEnabled: parsed.skillExecutionEnabled === true,
      networkEgress: {
        enabled: parsed.networkEgress?.enabled === true,
        credentialConfigured: parsed.networkEgress?.credentialConfigured === true,
      },
      guardrails:
        parsed.guardrails !== undefined
          ? normaliseGuardrailPolicy(parsed.guardrails, "conversation")
          : parsed.screening !== undefined
            ? normaliseGuardrailPolicy(parsed.screening, "conversation")
            : { ...fallback.guardrails },
      egress:
        parsed.egressPolicy === undefined
          ? fallback.egress
          : normaliseEgressPolicy(parsed.egressPolicy, "conversation"),
    };
  } catch {
    return fallback;
  }
}

function sha256Bytes(bytes: Uint8Array): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

/**
 * The extracted document texts a Turn is about to send, as screening sources
 * (ADR-0033). `plan.textBlocks` is in document order, so the block index tracks
 * the document inputs exactly; images carry no extracted text to screen.
 */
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

/** Records an abandoned Session: no Attempt, terminal Event, ended timestamp. */
async function abandonSession(
  tx: Executor,
  organizationId: number,
  sessionId: number,
  now: string,
  reason: string,
): Promise<void> {
  await updateSessionProjection(tx, organizationId, sessionId, {
    status: "abandoned",
    endedAt: now,
    resultJson: null,
    judgeStatus: null,
    judgeError: null,
  });
  await appendSessionEvents(tx, {
    organizationId,
    sessionId,
    actor: "system",
    createdAt: now,
    events: [
      {
        kind: "session_expired",
        payload: { status: "abandoned", reason, endedAt: now, resultJson: null, attempt: null },
      },
    ],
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

/** The recorded guardrail verdicts attributed to one external call. */
function egressVerdictSummary(verdicts: readonly ScreeningVerdict[]): Array<Record<string, unknown>> {
  return verdicts.map((verdict) => ({
    rule: verdict.rule,
    outcome: verdict.outcome,
    layer: verdict.layer,
    source: { id: verdict.sourceId, label: verdict.sourceLabel },
    confidence: verdict.confidence,
    ...(verdict.unavailable ? { unavailable: true } : {}),
  }));
}

/** Builds the immutable egress usage/evidence rows for one Turn's external calls (#54). */
function egressUsageRows(
  evidence: readonly EgressCallEvidence[],
  priceMicroUsdPerCall: number,
  currency: string,
): Array<{
  activity: "egress";
  modelId: string;
  tokens: TokenUsage;
  durationMs: number;
  cost: ReturnType<typeof computeEgressCostSnapshot>;
  call: EgressCallRecord;
  verdicts: ScreeningVerdict[];
}> {
  return evidence.map((entry) => ({
    activity: "egress" as const,
    modelId: entry.call.provider,
    tokens: { input: 0, output: 0, total: 0 },
    durationMs: entry.call.latencyMs,
    cost: computeEgressCostSnapshot(priceMicroUsdPerCall, currency),
    call: entry.call,
    verdicts: entry.verdicts,
  }));
}

export async function submitTurn(
  organizationId: number,
  sessionId: number,
  rawInput: SubmitTurnInput,
  options: EngineOptions = {},
): Promise<SessionState> {
  const { clock, agentRunner, conversationRunner } = resolveOptions(options);
  const now = clock();
  await expireIfDue(organizationId, sessionId, options);
  const db = getDb();
  const sessionRow = await findSessionWithQuestion(db, organizationId, sessionId);
  if (!sessionRow) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  if (sessionRow.session.status !== "active") throw inactiveSessionError(sessionRow.session);
  let question = await questionForSessionRow(organizationId, sessionRow);
  if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  // A delivered Session's frozen published weights/policy are the source of truth
  // for this finish: scoring and the Attempt snapshot never read a later draft.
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
    if (existing) return loadSessionState(organizationId, sessionId);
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
  let branch: { reason: "edit" | "regenerate"; displacedTurnId: number } | null = null;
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
    await db.transaction(async (tx) => {
      await lockSessionRow(tx, organizationId, sessionId);
      const current = await findSession(tx, organizationId, sessionId);
      if (!current || current.status !== "active") throw inactiveSessionError(current);
      // Concurrent retries with one client request id must not double-record.
      if (
        clientRequestId &&
        (await findRefusedAttemptEventByClientRequestId(tx, organizationId, sessionId, clientRequestId))
      ) {
        return;
      }
      const verdictEvents = preflightVerdicts.map((verdict) => ({
        kind: "guardrail_verdict" as const,
        payload: { rule: verdict.rule, outcome: verdict.outcome, reason: verdict.reason },
      }));
      const appendedVerdicts = await appendSessionEvents(tx, {
        organizationId,
        sessionId,
        actor: sessionActor(session),
        createdAt: now,
        events: verdictEvents,
      });
      // One refused-attempt Event per attempt, after its guardrail verdicts and in
      // the same transaction: the input verbatim and the verdicts that refused it,
      // plus their Event sequence so the client groups one notice (#112).
      await appendSessionEvents(tx, {
        organizationId,
        sessionId,
        actor: sessionActor(session),
        createdAt: now,
        events: [
          {
            kind: "turn_refused" as const,
            payload: refusedAttemptPayload({
              input: input.examineeInput ?? "",
              clientRequestId,
              verdicts: preflightVerdicts
                .filter((verdict) => verdict.outcome === "block")
                .map((verdict) => ({ rule: verdict.rule, outcome: verdict.outcome, reason: verdict.reason })),
              verdictSeqs: verdictSeqsFromEvents(appendedVerdicts),
            }),
          },
        ],
      });
    });
    throw new SessionEngineError("GUARDRAIL_BLOCKED", preflightBlocking.reason, { rule: preflightBlocking.rule });
  }

  // The pinned screening policy (ADR-0033), snapshotted at Session start like the
  // Attempt Policy. It is enforced engine-side on every Turn input and Tool
  // argument, not hidden in the UI; a later policy save cannot change it.
  const guardrails = rules.guardrails;
  const toolScreeningVerdicts: ScreeningVerdict[] = [];

  // Files Out: the built-in Tool set for this Turn. The toolkit stages the bytes
  // and metadata; the Turn transaction below records the Artifact rows and Events.
  const documentToolkit = filesOutTools(
    organizationId,
    question,
    material,
    sessionId,
    options.objectStorage ?? getObjectStorage(),
    options.extraction ?? createLocalExtractionPort(),
  );

  // Skills: whitelisted developer-defined Tools share the adapter's bounded Tool
  // loop with the Files Out builder. One flat Tool list is offered per Turn.
  const skillToolSet = await skillTools(organizationId, sessionId, question, material, rules, options);
  const skillToolkit = skillToolSet?.toolkit ?? null;
  const offeredTools = [
    ...(documentToolkit ? [documentToolkit.tool] : []),
    ...(skillToolkit?.tools ?? []),
  ];
  const executeTool =
    offeredTools.length === 0
      ? undefined
      : async (call: { id: string; name: string; arguments: string }): Promise<string> => {
          // Tool arguments can carry forwarded material text the model is echoing,
          // so they are screened before the handler runs. A block is fed back to
          // the model as a failed Tool result and never executes (ADR-0033).
          const argumentVerdict = screenToolArguments({
            guardrails,
            toolName: call.name,
            arguments: call.arguments,
          });
          if (argumentVerdict !== null) {
            toolScreeningVerdicts.push(argumentVerdict);
            throw new Error("This Tool call was blocked by screening: its arguments matched a prompt-injection rule.");
          }
          if (documentToolkit && call.name === documentToolkit.tool.name) return documentToolkit.execute(call);
          if (skillToolkit) return skillToolkit.execute(call);
          throw new Error(`Unknown Tool "${call.name}".`);
        };

  // Files In / Images In: resolve uploaded Artifacts and forwarded Materials into
  // the request content and frozen evidence (ADR-0031). The Session's pinned
  // configuration decides, so a mid-Session edit cannot enable a capability.
  const attachmentIds = Array.isArray(input.attachmentIds) ? input.attachmentIds : [];
  const forwardedMaterialIds = Array.isArray(input.forwardedMaterialIds) ? input.forwardedMaterialIds : [];
  let turnInputPlan: TurnInputPlan | null = null;
  if (attachmentIds.length > 0 || forwardedMaterialIds.length > 0) {
    if (question.type !== "conversation") {
      throw new SessionEngineError("INVALID_INPUT", "Only Conversation Turns accept file inputs.");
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
  let screeningUsage: Array<{
    activity: "screening";
    modelId: string;
    tokens: TokenUsage;
    durationMs: number;
    cost: ReturnType<typeof computeCostSnapshot>;
  }> = [];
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
    screeningUsage = screeningRun.usage.map((entry) => ({
      activity: "screening" as const,
      modelId: entry.modelId,
      tokens: entry.tokens,
      durationMs: entry.durationMs,
      cost: computeCostSnapshot({
        modelId: entry.modelId,
        tokens: entry.tokens,
        providerReported: entry.providerReported ?? null,
      }),
    }));
    if (screeningRun.blocked !== null) {
      const blocked = screeningRun.blocked;
      await db.transaction(async (tx) => {
        await lockSessionRow(tx, organizationId, sessionId);
        const current = await findSession(tx, organizationId, sessionId);
        if (!current || current.status !== "active") return;
        // Concurrent retries with one client request id must not double-record.
        if (
          clientRequestId &&
          (await findRefusedAttemptEventByClientRequestId(tx, organizationId, sessionId, clientRequestId))
        ) {
          return;
        }
        // The classifier that produced a block spent real tokens: record them
        // (with the block's context) even though no Turn exists, so screening
        // cost is never lost when the guardrail fires.
        await insertUsageRecords(
          tx,
          screeningUsage.map((entry) => ({
            organizationId,
            sessionId,
            questionId: question.id,
            employeeId: session.employeeId ?? null,
            turnId: null,
            attemptId: null,
            activity: entry.activity,
            modelId: entry.modelId,
            tokens: entry.tokens,
            cost: entry.cost,
            durationMs: entry.durationMs,
            createdAt: now,
          })),
        );
        const appendedVerdicts = await appendSessionEvents(tx, {
          organizationId,
          sessionId,
          actor: sessionActor(session),
          createdAt: now,
          events: [
            ...screeningRun!.verdicts.map((verdict) => ({
              kind: "guardrail_verdict" as const,
              payload: screeningVerdictPayload(verdict),
            })),
            ...screeningUsage.map((entry) => ({
              kind: "usage" as const,
              payload: {
                activity: "screening",
                run: null,
                tokens: entry.tokens,
                durationMs: entry.durationMs,
                model: entry.modelId,
                cost: { amount: entry.cost.amount, currency: entry.cost.currency, source: entry.cost.source },
              },
            })),
          ],
        });
        // The refused attempt keeps the typed input and the screening verdict
        // detail (categories, confidence, layer and the unavailable marker), so
        // the Examinee View and the Session report can rebuild it (#112).
        await appendSessionEvents(tx, {
          organizationId,
          sessionId,
          actor: sessionActor(session),
          createdAt: now,
          events: [
            {
              kind: "turn_refused" as const,
              payload: refusedAttemptPayload({
                input: input.examineeInput ?? "",
                clientRequestId,
                verdicts: screeningRun!
                  .verdicts.filter((verdict) => verdict.outcome === "block")
                  .map((verdict) => screeningVerdictPayload(verdict)),
                verdictSeqs: verdictSeqsFromEvents(appendedVerdicts),
              }),
            },
          ],
        });
      });
      throw new SessionEngineError("GUARDRAIL_BLOCKED", blocked.reason, {
        rule: "screening",
        reason: blocked.unavailable === true ? "screening_unavailable" : "screening_detected",
        categories: blocked.categories.map((entry) => entry.category),
        confidence: blocked.confidence,
      });
    }
  }

  // Prior Turns' file inputs (Files In / Images In, ADR-0031) live only in the
  // recorded Turn evidence; the provider is stateless, so rebuild each earlier
  // attachment/forwarded Material into the chat history or the Agent would lose
  // sight of it after the Turn that carried it.
  let historyInputContents: Map<number, ProviderMessageContent> | undefined;
  if (question.type === "conversation") {
    const historyTurnsWithInputs = history.filter((turn) => decodeTurnInputs(turn.inputsJson).length > 0);
    if (historyTurnsWithInputs.length > 0) {
      const sessionArtifacts = (await listArtifacts(db, organizationId, sessionId)).map(artifactRowToSnapshot);
      const storage = options.objectStorage ?? getObjectStorage();
      const inContextImageAssetIds = new Set(
        inAgentContextImageMaterials(question.materials, question.materialAssets).map(({ asset }) => asset.id),
      );
      historyInputContents = new Map();
      for (const turn of historyTurnsWithInputs) {
        const plan = await resolveRecordedTurnInputs({
          question,
          artifacts: sessionArtifacts,
          inputs: decodeTurnInputs(turn.inputsJson),
          storage,
          extraction: options.extraction,
          excludeQuestionAssetIds: inContextImageAssetIds,
        });
        historyInputContents.set(turn.id, turnUserMessageContent(turn.examineeInput ?? "", plan));
      }
    }
  }

  // In-Agent-context image Materials (ticket #44): the provider is stateless, so
  // every Turn rebuilds their native parts from the Session's pinned configuration.
  // An image this Turn forwards is sent once as a Turn input, not again as content.
  const forwardedImageAssetIds = new Set(
    (turnInputPlan?.inputs ?? [])
      .filter((input) => input.kind === "image" && input.questionAssetId !== null)
      .map((input) => input.questionAssetId as number),
  );
  const materialImages =
    question.type === "conversation"
      ? await loadMaterialImages(
          question.materials,
          question.materialAssets,
          options.objectStorage ?? getObjectStorage(),
          forwardedImageAssetIds,
        )
      : [];
  // The catalog gate refuses at save/Ready/start, but a pinned Session whose
  // catalog entry stopped declaring vision must not post image bytes either:
  // re-check at the request boundary, exactly like the Images In Turn inputs.
  if (materialImages.length > 0 && !modelDeclaresVision(material)) {
    throw new SessionEngineError(
      "VISION_UNSUPPORTED",
      "Image Materials in the Agent context require a vision-capable Model; the Harness Profile's Model does not declare vision.",
    );
  }

  // Agent Under Test execution happens OUTSIDE the transaction: provider calls
  // can take seconds and must never hold a row lock or a transaction open.
  // The guarded port's collected evidence is read both on the normal path and in
  // the tool-loop block path below: an external call that happened before a block
  // must still be recorded as evidence and cost (ADR-0037 decision 8, ADR-0008).
  const egressGuard = skillToolSet?.egress?.guard ?? null;
  const egressPriceMicroUsdPerCall = skillToolSet?.egress?.priceMicroUsdPerCall ?? 0;
  const egressCostCurrency = catalogCostCurrency();

  // The examinee's Stop control cancels this run through the in-process registry
  // (#108): the controller's signal reaches the provider adapter, which surfaces a
  // `cancelled` error instead of a reply.
  const activeRun = registerActiveTurnRun(sessionId, clientRequestId);
  const signal = activeRun.controller.signal;

  let turnResult: StrategyTurnResult;
  try {
    turnResult = await strategy.handleUserTurn({
      question,
      material,
      session,
      turns,
      activePath: history,
      input,
      now,
      timeSpentMs,
      agentRunner,
      conversationRunner,
      signal,
      ...(offeredTools.length > 0
        ? {
            tools: offeredTools,
            executeTool: executeTool!,
            maxSteps: material?.harness.limits.maxSteps,
          }
        : {}),
      ...(turnInputPlan ? { turnInputs: turnInputPlan } : {}),
      ...(historyInputContents ? { historyInputContents } : {}),
      materialImages,
    });
  } catch (error) {
    // A Stop wins over whatever the strategy threw: record the interrupted attempt
    // (with any spend already made) and leave the Session active and resumable.
    if (signal.aborted) {
      const interruptedAt = clock();
      const elapsedMs = Math.max(0, new Date(interruptedAt).getTime() - new Date(now).getTime());
      const interruptedEgressUsage = egressUsageRows(
        egressGuard?.callEvidence() ?? [],
        egressPriceMicroUsdPerCall,
        egressCostCurrency,
      );
      // The guarded port's classifier calls are model calls too: their tokens are
      // real spend and must not vanish just because the Turn was stopped.
      const interruptedClassifierUsage = (egressGuard?.usage() ?? []).map((entry) => ({
        activity: "screening" as const,
        modelId: entry.modelId,
        tokens: entry.tokens,
        durationMs: entry.durationMs,
        cost: computeCostSnapshot({
          modelId: entry.modelId,
          tokens: entry.tokens,
          providerReported: entry.providerReported ?? null,
        }),
      }));
      await db.transaction(async (tx) => {
        await lockSessionRow(tx, organizationId, sessionId);
        const current = await findSession(tx, organizationId, sessionId);
        if (!current || current.status !== "active") return;
        // Concurrent retries with one client request id must not double-record.
        if (
          clientRequestId &&
          (await findInterruptedAttemptEventByClientRequestId(tx, organizationId, sessionId, clientRequestId))
        ) {
          return;
        }
        // Screening and egress calls already made are real spend: keep their usage
        // rows so an interrupted attempt's cost never vanishes (#108).
        await insertUsageRecords(
          tx,
          [...screeningUsage, ...interruptedClassifierUsage, ...interruptedEgressUsage].map((entry) => ({
            organizationId,
            sessionId,
            questionId: question.id,
            employeeId: session.employeeId ?? null,
            turnId: null,
            attemptId: null,
            activity: entry.activity,
            modelId: entry.modelId,
            tokens: entry.tokens,
            cost: entry.cost,
            durationMs: entry.durationMs,
            createdAt: interruptedAt,
          })),
        );
        await appendSessionEvents(tx, {
          organizationId,
          sessionId,
          actor: sessionActor(session),
          createdAt: interruptedAt,
          events: [
            {
              kind: "turn_interrupted" as const,
              payload: interruptedAttemptPayload({
                input: input.examineeInput ?? "",
                clientRequestId,
                elapsedMs,
              }),
            },
          ],
        });
      });
      throw new SessionEngineError(
        "TURN_INTERRUPTED",
        "You stopped this reply. It was not counted as a Turn.",
        { clientRequestId },
      );
    }
    // A Tool-loop step limit blocks the Turn and is recorded as a guardrail
    // verdict, exactly like the other engine-side caps (ADR-0032).
    if (error instanceof SessionEngineError && error.code === "GUARDRAIL_BLOCKED") {
      const rule = typeof error.details.rule === "string" ? error.details.rule : "guardrail";
      const blockedEgressUsage = egressUsageRows(
        egressGuard?.callEvidence() ?? [],
        egressPriceMicroUsdPerCall,
        egressCostCurrency,
      );
      const blockedGuardVerdicts = egressGuard?.verdicts() ?? [];
      const blockedClassifierUsage = (egressGuard?.usage() ?? []).map((entry) => ({
        activity: "screening" as const,
        modelId: entry.modelId,
        tokens: entry.tokens,
        durationMs: entry.durationMs,
        cost: computeCostSnapshot({
          modelId: entry.modelId,
          tokens: entry.tokens,
          providerReported: entry.providerReported ?? null,
        }),
      }));
      await db.transaction(async (tx) => {
        await lockSessionRow(tx, organizationId, sessionId);
        const current = await findSession(tx, organizationId, sessionId);
        if (!current || current.status !== "active") return;
        // Concurrent retries with one client request id must not double-record.
        if (
          clientRequestId &&
          (await findRefusedAttemptEventByClientRequestId(tx, organizationId, sessionId, clientRequestId))
        ) {
          return;
        }
        await insertUsageRecords(tx, [
          ...screeningUsage,
          ...blockedClassifierUsage,
          ...blockedEgressUsage,
        ].map((entry) => ({
          organizationId,
          sessionId,
          questionId: question.id,
          employeeId: session.employeeId ?? null,
          turnId: null,
          attemptId: null,
          activity: entry.activity,
          modelId: entry.modelId,
          tokens: entry.tokens,
          cost: entry.cost,
          durationMs: entry.durationMs,
          createdAt: now,
        })));
        const appendedVerdicts = await appendSessionEvents(tx, {
          organizationId,
          sessionId,
          actor: sessionActor(session),
          createdAt: now,
          events: [
            {
              kind: "guardrail_verdict" as const,
              payload: { rule, outcome: "block", reason: error.message },
            },
            ...toolScreeningVerdicts.map((verdict) => ({
              kind: "guardrail_verdict" as const,
              payload: screeningVerdictPayload(verdict),
            })),
            ...blockedGuardVerdicts.map((verdict) => ({
              kind: "guardrail_verdict" as const,
              payload: screeningVerdictPayload(verdict),
            })),
            ...blockedEgressUsage.map((entry) => ({
              kind: "egress_call" as const,
              payload: { turnId: null, ...entry.call, verdicts: egressVerdictSummary(entry.verdicts) },
            })),
          ],
        });
        // A Tool-step-limit (or other strategy) refusal keeps the input and the
        // refusing rule as Session evidence, without becoming a Turn (#112).
        await appendSessionEvents(tx, {
          organizationId,
          sessionId,
          actor: sessionActor(session),
          createdAt: now,
          events: [
            {
              kind: "turn_refused" as const,
              payload: refusedAttemptPayload({
                input: input.examineeInput ?? "",
                clientRequestId,
                verdicts: [{ rule, outcome: "block", reason: error.message }],
                verdictSeqs: verdictSeqsFromEvents(appendedVerdicts),
              }),
            },
          ],
        });
      });
    }
    throw error;
  } finally {
    finishActiveTurnRun(activeRun);
  }
  const runs = turnResult.runs ?? [];
  const toolCalls = turnResult.toolCalls ?? [];
  const turnInputs = turnResult.inputs ?? [];
  const skillInvocations = skillToolkit?.invocations() ?? [];
  const pendingArtifacts = documentToolkit?.pendingArtifacts() ?? [];
  // Governed-egress guardrails (ADR-0037 decisions 4–5, #54): the guarded port
  // collected every actionable verdict and classifier usage during the Tool loop.
  // Nothing blocks a Turn: a refused page is a failed Tool result the model can
  // work around, and the Session stays resumable.
  const egressCallEvidence = egressGuard?.callEvidence() ?? [];
  const egressGuardVerdicts = egressGuard?.verdicts() ?? [];
  const egressGuardUsage = egressGuard?.usage() ?? [];
  if (egressGuardUsage.length > 0) {
    // The relevance and untrusted-content classifiers are model calls, so their
    // tokens are attributed to the screening activity exactly like the Turn
    // screening classifier (ADR-0033/ADR-0034).
    screeningUsage = [
      ...screeningUsage,
      ...egressGuardUsage.map((entry) => ({
        activity: "screening" as const,
        modelId: entry.modelId,
        tokens: entry.tokens,
        durationMs: entry.durationMs,
        cost: computeCostSnapshot({
          modelId: entry.modelId,
          tokens: entry.tokens,
          providerReported: entry.providerReported ?? null,
        }),
      })),
    ];
  }
  // One immutable usage row per external call (ADR-0037 decision 8, #54): the
  // provider label, zero tokens, the call's duration and the configured per-call
  // price in force now. A later price change never rewrites these rows.
  const egressUsage = egressUsageRows(egressCallEvidence, egressPriceMicroUsdPerCall, egressCostCurrency);

  // Cost snapshots (ADR-0034): one immutable usage row per Agent Under Test run
  // (screening rows were computed before the model call), priced at the Model in
  // force now, with any provider-reported cost taking precedence. The Turn's
  // totals are denormalised so the cost report never replays evidence.
  const agentUsage = runs.map((run) => ({
    activity: "agent" as const,
    modelId: run.model,
    tokens: run.tokens,
    durationMs: run.agentDurationMs,
    cost: computeCostSnapshot({
      modelId: material?.harness.model.id ?? run.model,
      tokens: run.tokens,
      providerReported: run.providerCost ?? null,
    }),
  }));
  let turnUsage: UsageTotals = { ...ZERO_USAGE_TOTALS };
  for (const entry of [...agentUsage, ...screeningUsage, ...egressUsage]) {
    turnUsage = addUsageTotals(turnUsage, entry.tokens, entry.cost);
  }
  // Agent output is advisory only (ADR-0033): a deterministic hit records a
  // warning verdict and never blocks or discards the reply.
  const agentOutputVerdict =
    question.type === "conversation" && runs[0] ? agentOutputAdvisory(runs[0].agentOutput) : null;

  // Post-call Conversation caps: an oversized reply is discarded and the block is
  // recorded, so it can never enter the transcript. The Session token limit is
  // checked against the committed Turn rows below (concurrency), and a Turn that
  // would carry the Session past the limit is refused while the spend it made is
  // recorded (ADR-0043). There is no per-Turn token cap.
  const outputCapBlock =
    question.type === "conversation" && material && runs[0]
      ? outputCapVerdict(material.harness.limits.maxOutputChars, runs[0].agentOutput)
      : null;
  const turnTokensSpent = turnUsage.tokensTotal;

  const blocked: { verdict: GuardrailVerdict | null } = { verdict: null };
  const interrupted = { recorded: false };
  try {
    await db.transaction(async (tx) => {
      // The lock and the re-read are the concurrency gate: another submit may have
      // recorded the Turn while the agent was running.
      await lockSessionRow(tx, organizationId, sessionId);
      const current = await findSession(tx, organizationId, sessionId);
      if (!current || current.status !== "active") throw inactiveSessionError(current);
      const currentSession = sessionRowToSnapshot(current);
      const currentTurns = (await listTurns(tx, organizationId, sessionId)).map(turnRowToSnapshot);
      if (clientRequestId) {
        const existing = await findTurnByClientRequestId(tx, organizationId, sessionId, clientRequestId);
        // Another concurrent request already recorded this Turn: return the
        // Session as-is rather than appending a duplicate.
        if (existing) return;
      }
      // A Stop can land after the provider finished but before this transaction
      // committed. The attempt is then interrupted, never stored as a success:
      // record the spend that really happened and keep the Session resumable.
      if (signal.aborted) {
        const interruptedAt = clock();
        const elapsedMs = Math.max(0, new Date(interruptedAt).getTime() - new Date(now).getTime());
        await insertUsageRecords(
          tx,
          [...screeningUsage, ...agentUsage, ...egressUsage].map((entry) => ({
            organizationId,
            sessionId,
            questionId: question.id,
            employeeId: session.employeeId ?? null,
            turnId: null,
            attemptId: null,
            activity: entry.activity,
            modelId: entry.modelId,
            tokens: entry.tokens,
            cost: entry.cost,
            durationMs: entry.durationMs,
            createdAt: interruptedAt,
          })),
        );
        await appendSessionEvents(tx, {
          organizationId,
          sessionId,
          actor: sessionActor(currentSession),
          createdAt: interruptedAt,
          events: [
            {
              kind: "turn_interrupted" as const,
              payload: interruptedAttemptPayload({
                input: input.examineeInput ?? "",
                clientRequestId,
                elapsedMs,
              }),
            },
          ],
        });
        interrupted.recorded = true;
        return;
      }
      const verdicts = runGuardrailChain(guardrailChainFor(question), {
        question,
        session: currentSession,
        turns: currentTurns,
        input,
      });
      if (outputCapBlock?.outcome === "block") verdicts.push(outputCapBlock);
      // The one Session token limit applies to the whole Session, so a model call
      // that would carry it past the limit is refused; its usage is still
      // recorded below so cost never vanishes (ADR-0043).
      if (question.type === "conversation" && currentSession.tokenBudget !== null && currentSession.tokenBudget > 0) {
        const usedBefore = totalSessionTokens(currentTurns).total;
        const usedAfter = usedBefore + turnTokensSpent;
        if (usedAfter > currentSession.tokenBudget) {
          verdicts.push(sessionTokenOverflowVerdict(currentSession.tokenBudget, usedAfter));
        }
      }
      const verdictEvents = verdicts.map((verdict) => ({
        kind: "guardrail_verdict" as const,
        payload: { rule: verdict.rule, outcome: verdict.outcome, reason: verdict.reason },
      }));
      // A branch request names its parent explicitly; an append must hang under the
      // active leaf as it is *now*. If another request recorded a Turn while this
      // one was generating, the model context is stale: reject instead of silently
      // creating a branch, and let the client resend against the new leaf.
      if (!branch) {
        const currentActiveLeaf = activePathTurns(currentTurns).at(-1)?.id ?? null;
        if (currentActiveLeaf !== parentTurnId) {
          throw new SessionEngineError(
            "TURN_CONFLICT",
            "Another Turn was recorded while this one was being generated; send this Turn again.",
          );
        }
      }
      const blocking = firstBlockingVerdict(verdicts);
      if (blocking) {
        // A concurrent retry with the same client request id already recorded this
        // refusal: skip the duplicate append but still tell the caller why (#112).
        if (
          clientRequestId &&
          (await findRefusedAttemptEventByClientRequestId(tx, organizationId, sessionId, clientRequestId))
        ) {
          blocked.verdict = blocking;
          return;
        }
        // The Tool loop may already have made external calls before a post-call
        // cap refused the Turn: their evidence and cost must not vanish
        // (ADR-0037 decision 8, ADR-0008). They are recorded against the Session
        // because no Turn row exists for a blocked Turn.
        const postCallEvidence = egressGuard?.callEvidence() ?? [];
        const postCallUsage = egressUsageRows(postCallEvidence, egressPriceMicroUsdPerCall, egressCostCurrency);
        // The refused Turn's own model spend (and any screening/egress spend) is
        // recorded against the Session: a blocked Turn must not erase real cost
        // (ADR-0043).
        await insertUsageRecords(
          tx,
          [...agentUsage, ...screeningUsage, ...postCallUsage].map((entry) => ({
            organizationId,
            sessionId,
            questionId: question.id,
            employeeId: session.employeeId ?? null,
            turnId: null,
            attemptId: null,
            activity: entry.activity,
            modelId: entry.modelId,
            tokens: entry.tokens,
            cost: entry.cost,
            durationMs: entry.durationMs,
            createdAt: now,
          })),
        );
        const appendedVerdicts = await appendSessionEvents(tx, {
          organizationId,
          sessionId,
          actor: sessionActor(currentSession),
          createdAt: now,
          events: [
            ...verdictEvents,
            ...(egressGuard?.verdicts() ?? []).map((verdict) => ({
              kind: "guardrail_verdict" as const,
              payload: screeningVerdictPayload(verdict),
            })),
            ...postCallUsage.map((entry) => ({
              kind: "egress_call" as const,
              payload: { turnId: null, ...entry.call, verdicts: egressVerdictSummary(entry.verdicts) },
            })),
          ],
        });
        // A post-call cap discards the reply and refuses the Turn: the input and the
        // refusing cap stay as Session evidence, with no Turn row (#112).
        await appendSessionEvents(tx, {
          organizationId,
          sessionId,
          actor: sessionActor(currentSession),
          createdAt: now,
          events: [
            {
              kind: "turn_refused" as const,
              payload: refusedAttemptPayload({
                input: input.examineeInput ?? "",
                clientRequestId,
                verdicts: verdicts
                  .filter((verdict) => verdict.outcome === "block")
                  .map((verdict) => ({ rule: verdict.rule, outcome: verdict.outcome, reason: verdict.reason })),
                verdictSeqs: verdictSeqsFromEvents(appendedVerdicts),
              }),
            },
          ],
        });
        blocked.verdict = blocking;
        return;
      }

      const firstRun = runs[0];
      const turnRow = await insertTurn(tx, {
        organizationId,
        sessionId,
        parentTurnId,
        seq: currentTurns.length,
        examineeInput: turnResult.examineeInput,
        selectedOptions: turnResult.selectedOptionIds ? JSON.stringify(turnResult.selectedOptionIds) : null,
        status: "complete",
        timeSpentMs,
        runsJson: runs.length > 0 ? JSON.stringify(runs) : null,
        aggregatedJson: null,
        agentOutput: firstRun?.agentOutput ?? null,
        tokensJson: firstRun ? JSON.stringify(firstRun.tokens) : null,
        agentDurationMs: firstRun?.agentDurationMs ?? null,
        modelId: firstRun?.model ?? null,
        judgeDurationMs: null,
        warningsJson: null,
        toolsJson: toolCalls.length > 0 ? JSON.stringify(toolCalls) : null,
        skillsJson: skillInvocations.length > 0 ? JSON.stringify(skillInvocations) : null,
        inputsJson: turnInputs.length > 0 ? JSON.stringify(turnInputs) : null,
        steps: turnResult.steps ?? null,
        tokensTotal: turnUsage.tokensTotal,
        costAmount: turnUsage.costAmount,
        costCurrency: turnUsage.costCurrency,
        clientRequestId,
        createdAt: now,
        completedAt: now,
      });
      const turnSnapshot = turnRowToSnapshot(turnRow);
      // Link the uploaded Turn-input Artifacts now that the Turn id exists. The
      // linked snapshots ride in the user_prompt Event so a projection rebuild
      // restores the same Artifact->Turn association (ADR-0031).
      const linkedInputArtifacts: ArtifactSnapshot[] = [];
      for (const planned of turnInputPlan?.artifacts ?? []) {
        const currentArtifact = await findArtifactById(tx, organizationId, planned.id);
        if (!currentArtifact || currentArtifact.turnId !== null) {
          throw new SessionEngineError(
            "TURN_CONFLICT",
            "Another Turn already used one of these files; send this Turn again.",
          );
        }
        await updateArtifactTurn(tx, organizationId, planned.id, turnRow.id);
        linkedInputArtifacts.push({ ...planned, turnId: turnRow.id });
      }
      const branchEvents =
        branch === null
          ? []
          : [
              {
                kind: "branch_created" as const,
                payload: {
                  turn: turnSnapshot,
                  reason: branch.reason,
                  displacedTurnId: branch.displacedTurnId,
                  activePathTurnIds: activePathTurns([...currentTurns, turnSnapshot]).map((turn) => turn.id),
                },
              },
            ];
      // Generated Artifacts: bytes were stored by the Tool executor; the row and
      // its artifact_created Event are written inside this Turn transaction, with
      // the Turn and Tool-call provenance attached.
      const artifactEvents: Array<{ kind: "artifact_created"; payload: Record<string, unknown> }> = [];
      const generatedContentHashes = new Set<string>();
      for (const pending of pendingArtifacts) {
        // The same Tool arguments produce identical bytes: a Turn that generates
        // the same document twice keeps one Artifact (the per-Turn limit permits
        // several files, but content addressing must not abort the Turn).
        if (generatedContentHashes.has(pending.contentHash)) continue;
        generatedContentHashes.add(pending.contentHash);
        const artifactRow = await insertArtifact(tx, {
          organizationId,
          sessionId,
          questionId: question.id,
          employeeId: session.employeeId ?? null,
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
          createdAt: now,
        });
        artifactEvents.push({
          kind: "artifact_created",
          payload: {
            artifact: artifactRowToSnapshot(artifactRow),
            turnId: turnRow.id,
            toolCallId: pending.toolCallId,
            toolName: pending.toolName,
          },
        });
      }
      const skillEvents = skillInvocations.map((invocation) => ({
        kind: "skill_invoked" as const,
        payload: {
          turnId: turnRow.id,
          skill: invocation.skill,
          skillVersion: invocation.skillVersion,
          skillHash: invocation.skillHash,
          tool: invocation.tool,
          callId: invocation.callId,
          arguments: invocation.arguments,
          ok: invocation.ok,
          result: invocation.result,
          error: invocation.error,
        },
      }));
      const egressCallEvents = egressUsage.map((entry) => ({
        kind: "egress_call" as const,
        payload: {
          turnId: turnRow.id,
          ...entry.call,
          verdicts: egressVerdictSummary(entry.verdicts),
        },
      }));
      const toolEvents = toolCalls.flatMap((call) => [
        {
          kind: "tool_call" as const,
          payload: {
            turnId: turnRow.id,
            call: { id: call.id ?? null, name: call.name, arguments: call.arguments ?? "" },
          },
        },
        {
          kind: "tool_result" as const,
          payload: {
            turnId: turnRow.id,
            call: {
              id: call.id ?? null,
              name: call.name,
              ok: call.ok ?? true,
              result: call.result ?? null,
              error: call.error ?? null,
            },
          },
        },
      ]);
      const runEvents = runs.flatMap((run, index) => [
        {
          kind: "model_request" as const,
          payload: {
            run: run.run,
            model: run.model,
            promptSource: question.type === "conversation" ? "harness_system_prompt" : "examinee_prompt",
            harnessVersion: currentSession.harnessVersion,
          },
        },
        {
          kind: "model_response" as const,
          payload: { run: run.run, agentOutput: run.agentOutput, model: run.model },
        },
        {
          kind: "usage" as const,
          payload: {
            run: run.run,
            tokens: run.tokens,
            agentDurationMs: run.agentDurationMs,
            activity: "agent",
            model: run.model,
            cost: {
              amount: agentUsage[index]?.cost.amount ?? 0,
              currency: agentUsage[index]?.cost.currency ?? "USD",
              source: agentUsage[index]?.cost.source ?? "pricing",
            },
          },
        },
      ]);
      // A Turn can push the Session across the 80% warning threshold; record it
      // so the surface can show the budget message before the hard cap blocks.
      const afterTurns = [...currentTurns, turnSnapshot];
      const tokenBudget = currentSession.tokenBudget ?? 0;
      const usedAfter = totalSessionTokens(afterTurns).total;
      const tokenWarning = sessionTokenWarning(usedAfter, tokenBudget);
      const budgetWarning = tokenWarning
        ? [
            {
              kind: "guardrail_verdict" as const,
              payload: { rule: tokenWarning.rule, outcome: tokenWarning.outcome, reason: tokenWarning.reason },
            },
          ]
        : [];
      // Screening verdicts and the screening activity's token usage (ADR-0033).
      // The verdicts ride in the Event log; the usage Event is attributed to the
      // screening activity so the cost report can separate it from the Agent.
      const screeningEvents = [
        ...(screeningRun?.verdicts ?? []),
        ...toolScreeningVerdicts,
        ...egressGuardVerdicts,
        ...(agentOutputVerdict !== null ? [agentOutputVerdict] : []),
      ].map((verdict) => ({
        kind: "guardrail_verdict" as const,
        payload: screeningVerdictPayload(verdict),
      }));
      const screeningUsageEvents = screeningUsage.map((usage) => ({
        kind: "usage" as const,
        payload: {
          activity: "screening",
          run: null,
          tokens: usage.tokens,
          durationMs: usage.durationMs,
          model: usage.modelId,
          cost: {
            amount: usage.cost.amount,
            currency: usage.cost.currency,
            source: usage.cost.source,
          },
        },
      }));
      await insertUsageRecords(
        tx,
        [...agentUsage, ...screeningUsage, ...egressUsage].map((entry) => ({
          organizationId,
          sessionId,
          questionId: question.id,
          employeeId: session.employeeId ?? null,
          turnId: turnRow.id,
          attemptId: null,
          activity: entry.activity,
          modelId: entry.modelId,
          tokens: entry.tokens,
          cost: entry.cost,
          durationMs: entry.durationMs,
          createdAt: now,
        })),
      );
      await appendSessionEvents(tx, {
        organizationId,
        sessionId,
        actor: sessionActor(currentSession),
        createdAt: now,
        events: [
          ...verdictEvents,
          ...screeningEvents,
          ...screeningUsageEvents,
          ...branchEvents,
          {
            kind: "user_prompt",
            payload: {
              turn: turnSnapshot,
              ...(linkedInputArtifacts.length > 0 ? { inputArtifacts: linkedInputArtifacts } : {}),
            },
          },
          ...runEvents,
          ...toolEvents,
          ...skillEvents,
          ...egressCallEvents,
          ...artifactEvents,
          ...budgetWarning,
        ],
      });
    });
  } catch (error) {
    // Two concurrent retries with the same client request id: the loser returns
    // the Session the winner recorded instead of surfacing a unique violation.
    if (clientRequestId && uniqueViolation(error)) return loadSessionState(organizationId, sessionId);
    throw error;
  }

  if (interrupted.recorded) {
    throw new SessionEngineError(
      "TURN_INTERRUPTED",
      "You stopped this reply. It was not counted as a Turn.",
      { clientRequestId },
    );
  }
  if (blocked.verdict) {
    throw new SessionEngineError("GUARDRAIL_BLOCKED", blocked.verdict.reason, { rule: blocked.verdict.rule });
  }
  return loadSessionState(organizationId, sessionId);
}

/**
 * Finishes a Session. `finished` is the explicit finish; `expired` is the time
 * limit (with zero Turns it abandons the Session instead of creating an Attempt).
 */
async function finalizeSession(
  organizationId: number,
  sessionId: number,
  terminal: "finished" | "expired",
  now: string,
  options: EngineOptions,
): Promise<SessionState> {
  const db = getDb();
  const sessionRow = await findSessionWithQuestion(db, organizationId, sessionId);
  if (!sessionRow) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  let question = await questionForSessionRow(organizationId, sessionRow);
  if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  // A delivered Session's frozen published weights/policy are the source of truth
  // for this finish: scoring and the Attempt snapshot never read a later draft.
  question = await questionForDeliveredSession(organizationId, sessionRow.session, question);
  const strategy = getStrategy(question.type);
  const material = materialFor(question);
  const { judgeDispatcher } = resolveOptions(options);
  // Start the queue client before the transaction: the judge INSERT runs inside
  // the transaction, but queue startup must not hold the Session lock. An
  // Open-Ended finish with a Turn always judges; a Conversation finish judges
  // only when its pinned instrument has rubric fields (ADR-0036). A Conversation
  // with no rubric fields keeps the unscored evidence path and never starts the
  // producer queue.
  const conversationWillJudge = question.type === "conversation" && question.fields.length > 0;
  if (question.type === "open_ended" || conversationWillJudge) {
    const pendingTurns = await listTurns(db, organizationId, sessionId);
    if (pendingTurns.length > 0) await judgeDispatcher.warm?.();
  }

  await db.transaction(async (tx) => {
    await lockSessionRow(tx, organizationId, sessionId);
    const current = await findSession(tx, organizationId, sessionId);
    if (!current || current.status !== "active") throw inactiveSessionError(current);
    const session = sessionRowToSnapshot(current);
    const turns = (await listTurns(tx, organizationId, sessionId)).map(turnRowToSnapshot);

    if (turns.length === 0 && terminal === "expired") {
      await abandonSession(tx, organizationId, sessionId, now, "time_limit");
      return;
    }

    if (turns.length === 0) {
      throw new SessionEngineError(
        "INVALID_INPUT",
        question.type === "conversation"
          ? "Send at least one Turn before finishing."
          : "Submit an answer before finishing.",
      );
    }

    const activePath = activePathTurns(turns);
    // The Artifacts generated so far, so a Single prompt deliverable can include
    // the files the agent created (#324).
    const finalizeArtifactRows = await listArtifacts(tx, organizationId, sessionId);
    const finalizeArtifacts: SessionArtifactState[] = finalizeArtifactRows.map((artifact) => ({
      id: artifact.id,
      kind: artifact.kind as SessionArtifactState["kind"],
      turnId: artifact.turnId,
      filename: artifact.filename,
      mimeType: artifact.mimeType,
      sizeBytes: artifact.sizeBytes,
      scanStatus: artifact.scanStatus as SessionArtifactState["scanStatus"],
      extractedCharacterCount: artifact.extractedText === null ? null : artifact.extractedText.length,
      extractedText: artifact.extractedText,
      downloadUrl: null,
      createdAt: toIso(artifact.createdAt) as string,
    }));
    const outcome: StrategyOutcome = await strategy.finalize({
      question,
      material,
      session,
      turns,
      activePath,
      artifacts: finalizeArtifacts,
      now,
    });
    const status: SessionStatus = terminal;

    if (outcome.kind === "unscored") {
      // Conversation: no score, but the frozen evidence contract is
      // stored on the Attempt for the deferred assessment framework. The Submission
      // is composed from the Active Path at finish (#143): the final Agent reply
      // plus every Agent-generated Artifact produced on that path. Nothing is
      // declared by the examinee, so there is no content rule to enforce.
      const artifactRows = await listArtifacts(tx, organizationId, sessionId);
      const artifacts = artifactRows.map(artifactRowToSnapshot);
      const submission = composeConversationSubmission({ activePath, artifacts, updatedAt: now });
      if (!submission) {
        throw new SessionEngineError("INVALID_INPUT", "Send at least one Turn before finishing.");
      }
      // Advisory duplicate/padding detection (ADR-0033): recorded in evidence at
      // finish, never blocking. The comparison is within the Question, across
      // earlier compose-at-finish deliverable texts.
      const priorSubmissions = await listPriorConversationSubmissions(
        organizationId,
        question.id,
        sessionId,
      );
      const advisory = advisorySubmissionVerdicts({
        text: submission.text,
        priorSubmissions,
      });
      if (advisory.verdicts.length > 0) {
        await appendSessionEvents(tx, {
          organizationId,
          sessionId,
          actor: sessionActor(session),
          createdAt: now,
          events: advisory.verdicts.map((verdict) => ({
            kind: "guardrail_verdict" as const,
            payload: {
              ...screeningVerdictPayload(verdict),
              submissionHash: advisory.textHash,
              similarity: advisory.similarity,
            },
          })),
        });
      }
      const events = await listSessionEvents(tx, organizationId, sessionId);
      // The composition is the one stored deliverable: the evidence snapshot, the
      // judge payload and the Session projection all read this same value.
      const evidence = buildConversationEvidence({
        session: { ...session, submission },
        turns,
        activePath,
        artifacts,
        events,
        endedAt: now,
      });
      const evidenceJson = JSON.stringify(evidence);
      const attemptUsage = sumUsageTotals(
        turns.map((turn) => ({
          tokensTotal: turn.tokensTotal,
          costAmount: turn.costAmount,
          costCurrency: turn.costCurrency,
        })),
      );
      // A pinned instrument with rubric fields scores the Attempt (ADR-0036,
      // #58): it is created in `scoring` and the protocol v4 job is enqueued in
      // this same transaction, so a crash cannot leave an Attempt with no
      // consumer or a job with no Attempt. A Question with no rubric fields keeps
      // the pilot's unscored evidence Attempt exactly.
      const instrumented = question.fields.length > 0;
      let attemptSnapshot: AttemptSnapshot | null = null;
      let judgeJob: JudgeJobData | null = null;
      if (session.origin === "examinee" && session.employeeId !== null) {
        const attemptRow = await insertAttempt(
          tx,
          instrumented
            ? scoringConversationAttemptInsertValues({ question, session, evidenceJson, now, usage: attemptUsage })
            : unscoredAttemptInsertValues({ question, session, evidenceJson, now, usage: attemptUsage }),
        );
        attemptSnapshot = attemptRowToSnapshot(attemptRow);
        await attachUsageToAttempt(tx, organizationId, sessionId, attemptRow.id);
      }
      // A pinned instrument with rubric fields is judged for a Preview Session
      // exactly as for an Attempt (ticket #87, ADR-0014 addendum): a preview is a
      // real Session and its score is part of its evidence, but it never creates
      // an Attempt. The job is enqueued in this same transaction so a crash
      // cannot leave a pending judgment with no consumer.
      if (instrumented) {
        const attachmentTexts: Record<number, string> = {};
        for (const row of artifactRows) {
          if (row.extractedText) attachmentTexts[row.id] = row.extractedText;
        }
        const budgetToken = session.tokenBudget ?? question.configuration?.harness.limits.maxSessionTokens ?? 0;
        const budgetExecution = session.executionBudgetMs ?? JUDGE_EXECUTION_TIMING_MS;
        const payload = prepareConversationJudgePayload({
          question,
          turns: turns.map((turn) => ({
            id: turn.id,
            examineeInput: turn.examineeInput,
            agentOutput: turn.agentOutput,
            tokensTotal: turn.tokensTotal,
            agentDurationMs: turn.agentDurationMs,
          })),
          activePathTurnIds: activePath.map((turn) => turn.id),
          submission,
          artifacts: artifactRows.map((artifact) => ({
            id: artifact.id,
            kind: artifact.kind,
            turnId: artifact.turnId,
            filename: artifact.filename,
            mimeType: artifact.mimeType,
          })),
          attachmentTexts,
          startedAt: session.startedAt,
          endedAt: now,
          tokenBudget: budgetToken,
          executionBudgetMs: budgetExecution,
        });
        if (payload) {
          judgeJob = {
            request: buildConversationJudgeRequest({ ...payload, passes: 1 }),
            metadata: {
              organizationId,
              questionKey: question.key,
              sessionId,
              ...(attemptSnapshot ? { attemptId: attemptSnapshot.id } : {}),
              ...(session.origin === "preview" ? { source: previewJudgeSource(sessionId) } : {}),
            },
          };
        }
      }
      if (judgeJob) await judgeDispatcher.enqueue(tx, judgeJob);
      await updateSessionProjection(tx, organizationId, sessionId, {
        status,
        endedAt: now,
        resultJson: null,
        judgeStatus: judgeJob ? "pending" : null,
        judgeError: null,
        ...submissionColumns(submission),
      });
      await appendSessionEvents(tx, {
        organizationId,
        sessionId,
        actor: sessionActor(session),
        createdAt: now,
        events: [
          {
            kind: terminal === "finished" ? "session_finished" : "session_expired",
            payload: {
              status,
              endedAt: now,
              resultJson: null,
              attempt: attemptSnapshot,
              evidence,
              // The composed Submission travels in the finishing Event so a
              // projection rebuild recreates the same Session row without writing a
              // retired `submission_updated` Event (#143).
              submission,
              judgeStatus: judgeJob ? "pending" : null,
              ...(terminal === "expired" ? { reason: "time_limit" } : {}),
            },
          },
        ],
      });
      return;
    }

    if (outcome.kind === "deferred") {
      // Open-Ended Prompt: the Attempt starts in `scoring`, the judge job is
      // enqueued in this same transaction, and no result is fabricated.
      const turn = turns[0];
      let attemptSnapshot: AttemptSnapshot | null = null;
      if (session.origin === "examinee" && session.employeeId !== null) {
        const attemptRow = await insertAttempt(tx, scoringAttemptInsertValues({ question, session, turn, now }));
        attemptSnapshot = attemptRowToSnapshot(attemptRow);
        await attachUsageToAttempt(tx, organizationId, sessionId, attemptRow.id);
      }
      await updateSessionProjection(tx, organizationId, sessionId, {
        status,
        endedAt: now,
        resultJson: null,
        judgeStatus: "pending",
        judgeError: null,
      });
      const job: JudgeJobData = {
        request: outcome.request,
        metadata: {
          organizationId,
          questionKey: question.key,
          sessionId,
          turnId: turn.id,
          attemptId: attemptSnapshot?.id,
          ...(session.origin === "preview" ? { source: previewJudgeSource(sessionId) } : {}),
        },
      };
      await judgeDispatcher.enqueue(tx, job);
      await appendSessionEvents(tx, {
        organizationId,
        sessionId,
        actor: sessionActor(session),
        createdAt: now,
        events: [
          {
            kind: terminal === "finished" ? "session_finished" : "session_expired",
            payload: {
              status,
              endedAt: now,
              resultJson: null,
              attempt: attemptSnapshot,
              judgeStatus: "pending",
              ...(terminal === "expired" ? { reason: "time_limit" } : {}),
            },
          },
        ],
      });
      return;
    }

    const result = outcome.result;
    const resultJson = JSON.stringify(result);
    let attemptSnapshot: AttemptSnapshot | null = null;
    if (session.origin === "examinee" && session.employeeId !== null) {
      const attemptRow = await insertAttempt(tx, attemptInsertValues({ question, session, result, now }));
      attemptSnapshot = attemptRowToSnapshot(attemptRow);
    }
    await updateSessionProjection(tx, organizationId, sessionId, {
      status,
      endedAt: now,
      resultJson,
    });
    await appendSessionEvents(tx, {
      organizationId,
      sessionId,
      actor: sessionActor(session),
      createdAt: now,
      events: [
        {
          kind: terminal === "finished" ? "session_finished" : "session_expired",
          payload: {
            status,
            endedAt: now,
            resultJson,
            attempt: attemptSnapshot,
            ...(terminal === "expired" ? { reason: "time_limit" } : {}),
          },
        },
      ],
    });
  });

  // An Assessment-level Attempt auto-submits when its deadline arrives; a Session
  // finishing normally leaves its in-progress Attempt untouched (Submit assessment
  // is explicit). A row-level update keeps the Engine free of the read models.
  const attemptId = sessionRow.session.assessmentAttemptId ?? null;
  if (attemptId !== null) {
    await expireAssessmentAttemptRowIfDue({ organizationId, attemptId, now });
  }

  return loadSessionState(organizationId, sessionId);
}

/** Lazily expires a Session whose time limit has passed (injected clock). */
export async function expireIfDue(
  organizationId: number,
  sessionId: number,
  options: EngineOptions = {},
): Promise<void> {
  const now = resolveOptions(options).clock();
  const row = await findSessionWithQuestion(getDb(), organizationId, sessionId);
  if (!row || row.session.status !== "active") return;
  const deadline = new Date(row.session.startedAt).getTime() + row.session.timeLimitSeconds * 1000;
  if (new Date(now).getTime() < deadline) return;
  try {
    await finalizeSession(organizationId, sessionId, "expired", now, options);
  } catch (error) {
    // Another request may have finished the Session between the check and the
    // write; the authoritative state is re-read by the caller. A queue outage
    // during lazy expiry leaves the Session active and is retried on the next
    // read rather than turning every read into a 500.
    if (error instanceof SessionEngineError && !["SESSION_FINISHED", "SESSION_NOT_ACTIVE"].includes(error.code)) {
      throw error;
    }
    return;
  }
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
  return finalizeSession(organizationId, sessionId, "finished", now, options);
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
