/**
 * The **Session report read model** (#359).
 *
 * One read assembles everything the admin Session report page renders: the
 * frozen Session report, the Question resolved at the Session's pinned
 * configuration version, its Rubric Field behaviour classifications, the Turn
 * prompt Event anchors, the peer comparison and the signed download views for
 * Session Artifacts (deliverable) and forwarded Material Assets (materials). The page
 * checks access, handles the employee redirect and renders this view; it never
 * queries the repository or reads the Event log itself.
 *
 * Pinning follows one rule, owned by `runtime.questionForSessionVersion`: a
 * stored Session is read at its pinned configuration version, falling back to
 * the current Question record only where no pinned version row exists. Field
 * classifications never borrow a later configuration version in that fallback,
 * because the report must not describe a configuration the Attempt was not
 * scored against. A legacy Session with no pinned version keeps the current
 * record's field classifications as before.
 *
 * The peer comparison is loaded through an injected loader
 * (`SessionReportPeerLoader`); the engine facade binds the production
 * repository-backed seam and tests may inject a fake. `getSessionReport` uses
 * the base read without loading peers or download views, so existing callers
 * keep their original contract.
 */

import {
  createArtifactDownloadUrl,
  safeQuestionAssetDownloadUrl,
} from "../artifact-url";
import { assessmentContextForSession, deliveryFunctionName } from "../assessment-delivery";
import { getAssessmentAttemptById } from "../assessment-attempts";
import { getDb } from "../db/client";
import { inAgentContextImageMaterials } from "../material-images";
import type { PeerComparison } from "../peer-comparison";
import { resolveFieldBehaviour, type FeedbackBehaviour } from "../classification-taxonomy";
import { getEmployeeById } from "../repository";
import { turnEventSeqsFromEvents } from "../report-transcript";
import type { QuestionRecord, RubricField } from "../types";
import { rubricFieldsFromRubricSnapshot, tokenGoalsFromRubricSnapshot } from "./attempts";
import { activePathTurns, buildConversationEvidence } from "./conversation";
import { loadVerifiedSessionEvents } from "./event-store";
import { getSessionProjectionSnapshot } from "./projections";
import { questionForSessionVersion } from "./runtime";
import { buildSessionReport, decodeConversationEvidence, type SessionReport } from "./session-report";
import { SessionEngineError, type ConversationEvidence, type SessionState } from "./types";

/** Loads the peer comparison for one Question, excluding the viewed employee (null excludes nobody). */
export type SessionReportPeerLoader = (
  organizationId: number,
  questionId: number,
  viewedEmployeeId: number | null,
) => Promise<PeerComparison>;

/** Everything the Session report reader needs from the Session lifecycle. */
export interface SessionReportReadDeps {
  /** Reads the Session state (with the Engine's lazy expiry) and enforces Session existence. */
  loadSession: (organizationId: number, sessionId: number) => Promise<SessionState>;
}

/** The Session report read plus the page's peer comparison and download views. */
export interface SessionReportViewDeps extends SessionReportReadDeps {
  /** Injectable peer comparison loader (production binds the repository seam). */
  peerComparisonLoader: SessionReportPeerLoader;
}

/** The report data shared by every Session report read. */
export interface SessionReportReadModel {
  /** The frozen Session report model the sections print. */
  report: SessionReport;
  /** The Question resolved at the Session's pinned configuration version (fallback only when no pinned row exists). */
  question: QuestionRecord;
  /** Plain-word source reference per Rubric Field key from the pinned instrument. */
  /** Each pinned Rubric Field's resolved behaviour classification, keyed by field key. */
  fieldBehaviours: Record<string, FeedbackBehaviour | null>;
  /**
   * The Session's pinned Rubric Fields (#418), from the frozen rubric snapshot
   * (falling back to the pinned Question record when the snapshot predates the
   * field list). The Session report and CSV export read their guidance and
   * unscored field rows from here.
   */
  rubricFields: RubricField[];
  /** Turn id -> prompt Event sequence anchor, from the Session's verified Event read. */
  turnEventSeqs: Record<number, number>;
}

/** The complete admin Session report view for one stored Session: the base read plus its peer comparison and download views. */
export interface SessionReportView extends SessionReportReadModel {
  /** Peer comparison for the viewed Question and employee; null when the Session has no scored result. */
  peerComparison: PeerComparison | null;
  /** Deliverable view: signed download URL per Session Artifact id. */
  artifactUrls: Record<number, string>;
  /** Material view: signed download URL per forwarded Question Asset id. */
  assetUrls: Record<number, string>;
}

interface ResolvedReportQuestion {
  question: QuestionRecord;
  /** True when the Question came from the Session's pinned configuration version row. */
  pinned: boolean;
}

/**
 * The report's one pinning resolution: `questionForSessionVersion` owns the
 * pinned-then-current rule, and comparing the resolved Question's version tells
 * the read whether that rule used the pinned row or its fallback.
 */
async function resolveReportQuestion(
  organizationId: number,
  questionKey: string,
  configurationVersion: number | null,
): Promise<ResolvedReportQuestion | null> {
  const question = await questionForSessionVersion(organizationId, questionKey, configurationVersion);
  if (!question) return null;
  return {
    question,
    pinned: configurationVersion !== null && question.configurationVersion === configurationVersion,
  };
}

function safeDownloadUrl(build: () => string): string | null {
  try {
    return build();
  } catch {
    // No signing secret configured: render the metadata without a link.
  }
  return null;
}

function downloadUrls(
  resources: readonly { id: number }[],
  sign: (resourceId: number) => string | null,
): Record<number, string> {
  const urls: Record<number, string> = {};
  for (const resource of resources) {
    const url = sign(resource.id);
    if (url !== null) urls[resource.id] = url;
  }
  return urls;
}

/**
 * Loads the frozen Session report read for one stored Attempt or Preview
 * Session. The read is terminal-only: an active or abandoned Session has no
 * frozen report.
 */
export async function loadSessionReportReadModel(
  organizationId: number,
  sessionId: number,
  deps: SessionReportReadDeps,
): Promise<SessionReportReadModel> {
  const session = await deps.loadSession(organizationId, sessionId);
  // A report exists only for a stored Attempt or a terminal Preview Session.
  // Abandoned Sessions have no frozen record, so they are refused like an
  // active one instead of rendering an empty report.
  if (session.status !== "finished" && session.status !== "expired") {
    throw new SessionEngineError(
      "INVALID_INPUT",
      "A Session report is only available for a finished or expired Session.",
    );
  }
  const [events, resolved, employee, projection] = await Promise.all([
    loadVerifiedSessionEvents(organizationId, sessionId),
    resolveReportQuestion(organizationId, session.questionKey, session.configurationVersion),
    session.employeeId !== null
      ? getEmployeeById(organizationId, session.employeeId)
      : Promise.resolve(null),
    getSessionProjectionSnapshot(organizationId, sessionId),
  ]);
  if (!resolved) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  const { question } = resolved;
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
  const pinnedTokenGoals = tokenGoalsFromRubricSnapshot(projection.session.rubricSnapshot);
  const tokenGoal = pinnedTokenGoals?.goalSessionTokens ?? session.tokenUsage.limit;
  // The Department row is the Employee's Department. A Preview Session (or a
  // Session whose Employee row is gone) falls back to the delivering Assessment's
  // frozen Examinee Function (#336), then to the Question's legacy Function.
  const deliveryContext = await assessmentContextForSession(organizationId, session);
  const assessmentAttempt =
    session.assessmentAttemptId != null
      ? await getAssessmentAttemptById(organizationId, session.assessmentAttemptId)
      : null;
  // The pinned Rubric Fields, from the Session's frozen snapshot (#418). A stored
  // Session never borrows a later configuration version's fields; the fallback to
  // the resolved Question applies only where the snapshot carries no field list.
  const instrumentFields =
    session.configurationVersion === null || resolved.pinned ? question.fields : [];
  const snapshotFields = rubricFieldsFromRubricSnapshot(projection.session.rubricSnapshot);
  const rubricFields = snapshotFields.length > 0 ? snapshotFields : instrumentFields;
  const fieldGuidance: Record<string, string | null> = {};
  for (const field of rubricFields) {
    fieldGuidance[field.key] = (field.guidance ?? "").trim() === "" ? null : (field.guidance ?? null);
  }
  const report = buildSessionReport({
    session,
    events,
    departmentName:
      employee?.departmentName ??
      deliveryFunctionName(deliveryContext, employee?.id ?? null, question.functionName),
    employee: employee ? { id: employee.id, name: employee.name, jobTitle: employee.jobTitle } : null,
    conversation,
    // The raw projected Turn rows carry the Single prompt per-run (runsJson) and
    // file-input (inputsJson) evidence; the report derives its transcript from them
    // without fabricating a Conversation evidence record (#411).
    turns: projection.turns,
    // The pinned version's Materials, exactly as the Session resolved them: a
    // later edit or rollback cannot rewrite what this evidence prints. Every Type
    // can carry examinee-shown items now (#265); a weighted Question may also have
    // agent-context ones, which only the Conversation evidence renders.
    materials: question.materials,
    materialAssets: question.materialAssets,
    deliveredImages,
    tokenGoal,
    assessmentName: deliveryContext?.assessment.name ?? null,
    assessmentVersion: deliveryContext?.version.version ?? null,
    assessmentAttemptNumber: assessmentAttempt?.attemptNumber ?? null,
    fieldGuidance,
  });

  // A legacy Session with no pinned configuration version keeps its field
  // classifications; a pinned Session whose version row is gone falls back only
  // for identity and materials and never borrows the current version's fields.
  const fieldBehaviours: Record<string, FeedbackBehaviour | null> = {};
  for (const field of instrumentFields) fieldBehaviours[field.key] = resolveFieldBehaviour(field);

  return {
    report,
    question,
    fieldBehaviours,
    rubricFields,
    turnEventSeqs: turnEventSeqsFromEvents(events),
  };
}

/**
 * Loads the complete admin Session report view: the base read plus the peer
 * comparison and the deliverable/material download views.
 */
export async function loadSessionReportView(
  organizationId: number,
  sessionId: number,
  deps: SessionReportViewDeps,
): Promise<SessionReportView> {
  const read = await loadSessionReportReadModel(organizationId, sessionId, deps);
  const { report } = read;
  // "Peers" are the other employees' scored Attempts at this Question. Unscored
  // records carry no Scoring section and load no peers.
  const peerComparison =
    report.result !== null
      ? await deps.peerComparisonLoader(
          organizationId,
          read.question.id,
          report.employee?.id ?? null,
        )
      : null;
  return {
    ...read,
    peerComparison,
    artifactUrls: downloadUrls(report.artifacts, (artifactId) =>
      safeDownloadUrl(() => createArtifactDownloadUrl(artifactId, organizationId).url),
    ),
    assetUrls: downloadUrls(report.materialAssets, (assetId) =>
      safeQuestionAssetDownloadUrl(assetId, organizationId),
    ),
  };
}
