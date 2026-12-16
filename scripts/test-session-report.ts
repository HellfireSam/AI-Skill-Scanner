/**
 * Session report read model and the Session register (ticket #22).
 *
 * Proves, against real Postgres with the offline seed and an injected Agent Under
 * Test (no provider key, network, Python or sleeping):
 *
 * - a stored scored Conversation Attempt exposes the instrument's per-field
 *   evidence (value, elicited, Turn anchor and verbatim quote) with its judge
 *   identity, while a pre-instrument Attempt stays unscored with its frozen
 *   evidence (no backfill);
 * - a stored Conversation Attempt exposes its frozen evidence: active path,
 *   displaced Turns, per-Turn tokens/latency/model, tool calls, Artifacts,
 *   guardrail verdicts, the Submission and provenance (harness version, config
 *   hash, provider model id);
 * - scored Attempts expose the EvaluationResult with dimension scores, field
 *   evidence and the answer-key detail, so a score can be explained;
 * - Preview Sessions expose the same evidence shape, are flagged as previews and
 *   never have an Attempt or a fabricated score for a Conversation;
 * - the admin Session register lists employee Attempts and Preview Sessions
 *   separately, excludes abandoned work, and is Organization-scoped;
 * - the shared read-authorisation rule lets an employee read only their own
 *   examinee records and an admin read the Organization's (Preview included).
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test`.
 *
 * Run with: npm run test:session-report
 */
import { closeDb, getDb } from "../src/lib/db/client";
import { attempts, sessions } from "../src/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { closeQueueClient } from "../src/lib/queue/client";
import {
  decodeConversationEvidence,
  finishSession,
  getPeerComparison,
  getSession,
  getSessionAccess,
  getSessionEvents,
  getSessionReport,
  getSessionReportView,
  getSessionProjectionSnapshot,
  recordArtifact,
  startSession,
  submitTurn,
} from "../src/lib/engine";
import { reportTranscriptEntries, turnEventSeqsFromEvents } from "../src/lib/report-transcript";
import { CONVERSATION_JUDGE_PROTOCOL_VERSION } from "../src/lib/judge";
import { peerTrackFor, type PeerComparison } from "../src/lib/peer-comparison";
import { relatedCourses } from "../src/lib/rubric-display";
import type { ConversationAgentRunner } from "../src/lib/engine";
import type { JudgeDispatcher } from "../src/lib/engine";
import type { JudgeJobData } from "../src/lib/queue/judge";
import { SessionEngineError } from "../src/lib/engine/types";
import { canReadSession } from "../src/lib/engine/http";
import { createArtifactDownloadUrl } from "../src/lib/artifact-url";
import {
  getQuestionAtConfigurationVersion,
  getQuestionByKey,
  listEmployees,
  listTerminalSessions,
} from "../src/lib/repository";
import {
  rollbackQuestionConfiguration,
  saveQuestionConfiguration,
} from "../src/lib/configuration-service";
import { ATTEMPT_AGGREGATION_LABELS, type QuestionRecord } from "../src/lib/types";
import type { AuthIdentity } from "../src/lib/auth/identity";
import { suite, assert, equal, database, makeClock } from "../tests/harness/index";

suite("session-report", async () => {


function fakeRunner(
  reply: (turnIndex: number) => string,
  tokens = { input: 40, output: 60, total: 100 },
): ConversationAgentRunner {
  return async ({ turnIndex }) => ({
    agentOutput: reply(turnIndex),
    tokens,
    agentDurationMs: 240,
    model: "deepseek-flash",
  });
}

async function expectEngineError(code: string, run: () => Promise<unknown>, message: string): Promise<void> {
  try {
    await run();
    assert(false, message);
  } catch (error) {
    assert(error instanceof SessionEngineError && error.code === code, message);
  }
}

function identity(role: "admin" | "employee", organizationId: number, employeeId: number | null): AuthIdentity {
  return {
    userId: employeeId ?? 9001,
    organizationId,
    organizationSlug: "pwc-demo",
    organizationName: "PwC Hong Kong",
    role,
    employeeId,
    name: role === "admin" ? "Practice Admin" : "Seeded Employee",
    email: "evidence@hk.pwc.com",
    functionId: null,
    functionSlug: null,
    functionName: null,
    departmentId: null,
    departmentSlug: null,
    departmentName: null,
    jobTitle: role === "employee" ? "Consultant" : null,
  };
}

/** The shell a configuration save expects, copied from the current Question record. */
function configurationShell(question: QuestionRecord) {
  return {
    functionId: question.functionId,
    title: question.title,
    type: question.type,
    statement: question.statement,
    desiredAnswer: question.desiredAnswer,
    timeLimitSeconds: question.timeLimitSeconds,
    nRuns: question.nRuns,
    dimensionWeights: question.dimensionWeights,
    capabilities: question.capabilities,
    maxAttempts: question.maxAttempts,
    unlimitedAttempts: question.unlimitedAttempts === true,
    attemptAggregation: question.attemptAggregation,
    fields: question.fields,
    options: question.options.map((option) => ({
      label: option.label,
      text: option.text,
      isCorrect: option.isCorrect,
    })),
  };
}

async function main(): Promise<void> {
  console.log("Session report read model test");
  const { databaseName, summary } = await database("full");
  console.log(`Test database "${databaseName}"\n`);
  process.env.ARTIFACT_URL_SECRET = "evidence-suite-artifact-secret";
  const organizationId = summary.organization.id;
  const employees = await listEmployees(organizationId);
  const salesEmployees = employees.filter((employee) => employee.functionSlug === "business");
  const conversationQuestion = await getQuestionByKey(organizationId, "sales-northwind-client-brief");
  const mcQuestion = await getQuestionByKey(organizationId, "it-json-incident-extraction");
  const oeQuestion = await getQuestionByKey(organizationId, "sales-northwind-risk-register");
  if (!conversationQuestion || !mcQuestion || !oeQuestion) throw new Error("The seeded Questions are missing.");

  console.log("Conversation Attempt evidence is frozen and complete");
  const conferenceRows = await listTerminalSessions(organizationId, { questionId: conversationQuestion.id });
  const conversationAttemptRows = conferenceRows.filter((row) => row.origin === "examinee");
  equal(
    conversationAttemptRows.length,
    12,
    "the Session register lists the 8 pre-instrument and 4 scored seeded Conversation Attempts",
  );
  equal(conferenceRows.filter((row) => row.origin === "preview").length, 0, "no Preview Session exists for the seeded Conversation yet");
  const conversationAttempt = conversationAttemptRows.find((row) => row.attemptStatus === "unscored");
  if (!conversationAttempt) throw new Error("The seeded pre-instrument Conversation Attempt is missing.");
  assert(conversationAttempt.attemptId !== null, "a Conversation evidence row carries its Attempt id");
  const conversationReport = await getSessionReport(organizationId, conversationAttempt.sessionId);
  assert(conversationReport.preview === false, "an employee Attempt is not flagged as a Preview");
  equal(conversationReport.questionKey, conversationQuestion.key, "the evidence carries the Question key");
  equal(conversationReport.questionType, "conversation", "the evidence carries the Question type");
  const attemptEmployee = employees.find((employee) => employee.id === conversationAttempt.employeeId);
  equal(
    conversationReport.departmentName,
    attemptEmployee?.departmentName,
    "the evidence carries the Examinee's Department",
  );
  assert((conversationReport.employee?.name.length ?? 0) > 0, "the evidence names the employee who took the Attempt");
  equal(conversationReport.attempt?.status, "unscored", "the Conversation Attempt is unscored");
  assert(conversationReport.result === null, "an unscored Conversation has no fabricated EvaluationResult");
  assert(conversationReport.conversation !== null, "the frozen Conversation evidence is present");
  const conversation = conversationReport.conversation;
  assert((conversation?.activePathTurnIds.length ?? 0) > 0, "the evidence records the active path");
  equal(conversation?.turns.length, conversation?.activePathTurnIds.length, "the evidence transcript is the active path");
  assert(
    conversation?.turns.every((turn) => turn.tokens !== null && turn.latencyMs !== null) === true,
    "every evidenced Turn records tokens and latency",
  );
  assert(
    conversation?.turns.every((turn) => turn.modelId === "deepseek-flash") === true,
    "every evidenced Turn records the provider model id",
  );
  assert((conversation?.submission?.text.length ?? 0) > 0, "the evidence records the composed final reply");
  equal(conversation?.submission?.artifactIds, [], "the seeded Conversation reply has no generated files");
  assert((conversation?.guardrailVerdicts.length ?? 0) > 0, "the evidence records the guardrail verdicts");
  assert(
    conversation?.guardrailVerdicts.every((verdict) => typeof verdict.rule === "string" && verdict.reason.length > 0) === true,
    "every guardrail verdict carries its rule and human-readable reason",
  );
  assert((conversation?.tokens.total ?? 0) > 0, "the evidence records the session token total");
  equal(conversationReport.harnessVersion, 1, "the evidence records the Harness Profile version");
  equal(conversationReport.tokenLimit, conversationQuestion.material?.harness.limits.maxSessionTokens, "the evidence records the Session token limit the Session was pinned with");
  equal(
    conversationReport.tokenGoal,
    conversationReport.tokenLimit,
    "a Question with no recorded goal pins the Session token limit as its Token Efficiency goal",
  );
  equal(conversationReport.configHash.length, 64, "the evidence records the config hash");
  equal(conversationReport.modelId, "deepseek-flash", "the evidence records the Session's provider model id");
  assert(
    typeof conversationReport.startedAt === "string" && typeof conversationReport.endedAt === "string",
    "the evidence records Session start and finish timestamps",
  );

  console.log("Scored Conversation Attempt evidence explains the instrument");
  const scoredConversationRow = conversationAttemptRows.find((row) => row.attemptStatus === "scored");
  if (!scoredConversationRow) throw new Error("A seeded scored Conversation Attempt is missing.");
  const scoredConversationReport = await getSessionReport(organizationId, scoredConversationRow.sessionId);
  equal(scoredConversationReport.attempt?.status, "scored", "a seeded instrumented Conversation Attempt is scored");
  assert(
    typeof scoredConversationReport.attempt?.weightedTotal === "number",
    "the scored Conversation Attempt carries its Weighted Total",
  );
  assert(
    scoredConversationReport.result?.type === "conversation",
    "the scored Conversation Attempt stores its EvaluationResult",
  );
  const scoredPromptFields = scoredConversationReport.result?.promptFieldResults ?? [];
  const scoredOutputFields = scoredConversationReport.result?.fieldResults ?? [];
  equal(scoredPromptFields.length, 5, "the stored prompt evidence covers the fixed five Conversation rubrics");
  equal(scoredOutputFields.length, 1, "the stored output evidence covers the legacy Question's authored Deliverable row");
  assert(
    scoredPromptFields.some((field) => field.turnId !== undefined && (field.quote ?? "").length > 0),
    "a positive prompt field keeps its Active-Path Turn anchor and verbatim quote",
  );
  assert(
    scoredPromptFields.every((field) => field.elicited !== undefined),
    "every prompt field records whether the task elicited it",
  );
  const anchoredPromptFields = scoredPromptFields.filter((field) => field.turnId !== undefined);
  assert(anchoredPromptFields.length > 0, "the scored evidence anchors at least one prompt field to a Turn");
  assert(
    anchoredPromptFields.every((field) => {
      const turn = scoredConversationReport.conversation?.turns.find(
        (entry) => entry.turnId === field.turnId,
      );
      const quote = field.quote ?? "";
      return quote.length > 0 && (turn?.examineeInput ?? "").includes(quote);
    }),
    "every anchored prompt quote is verbatim examinee text on its Turn",
  );
  equal(
    scoredConversationReport.result?.judge?.protocolVersion,
    CONVERSATION_JUDGE_PROTOCOL_VERSION,
    "the stored result records the protocol v5 judge identity",
  );
  assert(
    typeof scoredConversationReport.result?.judge?.modelId === "string" &&
      (scoredConversationReport.result?.judge?.modelId.length ?? 0) > 0,
    "the stored result records which judge Model scored the Attempt",
  );
  // #176/#287: the report reads the stored Commentary verbatim and invents none.
  // Compare the read model with the frozen result row rather than assuming every
  // regenerated fixture field carries commentary.
  const storedAttemptRows = scoredConversationRow.attemptId === null
    ? []
    : await getDb()
        .select({ resultJson: attempts.resultJson })
        .from(attempts)
        .where(eq(attempts.id, scoredConversationRow.attemptId))
        .limit(1);
  const storedPromptFields = (
    JSON.parse(storedAttemptRows[0]?.resultJson ?? "null") as {
      promptFieldResults?: Array<{
        key: string;
        overview?: string;
        criteria?: string;
        tip?: string;
        noAction?: boolean;
      }>;
    } | null
  )?.promptFieldResults ?? [];
  assert(
    storedPromptFields.length === scoredPromptFields.length &&
      scoredPromptFields.every((field) => {
        const stored = storedPromptFields.find((candidate) => candidate.key === field.key);
        return (
          stored !== undefined &&
          (stored.overview ?? undefined) === (field.overview ?? undefined) &&
          (stored.criteria ?? undefined) === (field.criteria ?? undefined) &&
          (stored.tip ?? undefined) === (field.tip ?? undefined) &&
          (stored.noAction ?? undefined) === (field.noAction ?? undefined)
        );
      }),
    "the read model keeps the stored commentary verbatim and invents none",
  );
  assert(
    (scoredConversationReport.result?.dimensions.length ?? 0) === 3,
    "the scored Conversation reuses the three-dimension model",
  );
  assert(
    (scoredConversationReport.result?.dimensions ?? []).every(
      (dimension) => !["time_spent", "execution_time"].includes(dimension.dimension as string),
    ),
    "the stored Conversation result carries no retired time dimension",
  );

  const seededTokenDimension = scoredConversationReport.result?.dimensions.find(
    (dimension) => dimension.dimension === "token_efficiency",
  );
  assert(
    seededTokenDimension?.basis.includes("Session tokens") === true &&
      seededTokenDimension.basis.includes("goal tokens") === false,
    "a seed whose goal resolves to its cap keeps the historic basis wording (parity-preserving)",
  );

  // #178: the restructured report's Score table and Session details read these
  // stored facts directly, so the read model must expose them without recalculation.
  console.log("The restructured report's facts are present in the read model (#178)");
  const reportDimensions = scoredConversationReport.result?.dimensions ?? [];
  equal(reportDimensions.length, 3, "the Score table has its three stored dimensions");
  assert(
    Math.abs(reportDimensions.reduce((sum, dimension) => sum + dimension.weight, 0) - 100) < 0.001,
    "the Score table's stored weights total the whole scale",
  );
  assert(
    reportDimensions.every((dimension) => typeof dimension.score === "number"),
    "every Score-table row carries a stored dimension score",
  );
  assert(
    (scoredConversationReport.result?.tokens?.total ?? 0) > 0 && scoredConversationReport.tokenGoal !== null,
    "the Token Efficiency sub-line can print measured tokens against the pinned goal",
  );
  assert(
    scoredOutputFields.some((field) => field.score !== null),
    "the Deliverable sub-line has scored fields to count",
  );
  assert(
    scoredPromptFields.some((field) => field.score !== null),
    "the Conversation sub-line has scored fields to count",
  );
  assert(
    ATTEMPT_AGGREGATION_LABELS[scoredConversationReport.attempt?.attemptAggregation ?? "highest"] !==
      scoredConversationReport.attempt?.attemptAggregation,
    "the Attempt policy row reads in words, not the raw enum",
  );

  // #180: the redesigned field evidence reads the pinned instrument for its
  // Related course placeholder and the #179 peer seam for every track, while a
  // stored result without the v4 commentary keeps only the evidence it stored.
  console.log("The field evidence reads the pinned instrument and the peer seam (#180)");
  assert(
    scoredConversationReport.configurationVersion !== null,
    "a scored Conversation Session pins the configuration version its report reads",
  );
  const pinnedInstrument = await getQuestionAtConfigurationVersion(
    organizationId,
    scoredConversationReport.questionKey,
    scoredConversationReport.configurationVersion ?? 1,
  );
  assert(pinnedInstrument !== null, "the Session's pinned configuration version resolves for the report");
  const pinnedFields = pinnedInstrument?.fields ?? [];
  const storedConversationKeys = [...scoredOutputFields, ...scoredPromptFields].map((field) => field.key);
  assert(
    storedConversationKeys.every((key) => pinnedFields.some((field) => field.key === key)),
    "every stored field key resolves to the pinned instrument, so its source reference is known",
  );
  assert(
    pinnedFields.some((field) => typeof field.sourceRef === "string" && field.sourceRef.trim() !== ""),
    "the pinned instrument carries plain-word source references for the Related course placeholder",
  );
  assert(
    storedConversationKeys
      .map((key) => pinnedFields.find((field) => field.key === key)?.sourceRef ?? null)
      .filter((sourceRef) => sourceRef !== null)
      .every((sourceRef) => relatedCourses(sourceRef).length > 0),
    "every pinned source reference maps to at least one placeholder course",
  );
  // A stored result recorded before the v4 commentary still has its flat evidence,
  // which is exactly what the degraded row falls back to; nothing is invented.
  assert(
    storedConversationKeys.length > 0 &&
      scoredPromptFields.every((field) => (field.evidence ?? "").length > 0) &&
      scoredOutputFields.every((field) => (field.evidence ?? "").length > 0),
    "every degraded field keeps the stored evidence the collapsed/expanded row falls back to",
  );

  const scoredConversationEmployeeId = scoredConversationRow.employeeId ?? -1;
  const conversationPeer = await getPeerComparison(
    organizationId,
    conversationQuestion.id,
    scoredConversationEmployeeId,
  );
  const expectedPeerRows = conversationAttemptRows.filter(
    (row) => row.attemptStatus === "scored" && row.employeeId !== scoredConversationEmployeeId,
  );
  assert(
    conversationPeer.overall.count > 0 && conversationPeer.overall.count <= expectedPeerRows.length,
    "the peer seam counts scored Attempts by other employees in the overall sample",
  );
  assert(conversationPeer.overall.average !== null, "the peer seam returns a real overall average");
  assert(
    Object.keys(conversationPeer.fields).length > 0,
    "the peer seam carries explicit Rubric Field samples the report can key",
  );
  const firstScoredField = [...scoredOutputFields, ...scoredPromptFields].find(
    (field) => typeof field.score === "number",
  );
  assert(firstScoredField !== undefined, "the degraded Attempt stored a scored field to compare");
  assert(
    firstScoredField !== undefined && conversationPeer.fields[firstScoredField.key] !== undefined,
    "the stored scored field has an explicit peer sample",
  );
  const scoredFieldTrack = peerTrackFor(
    firstScoredField?.score ?? null,
    conversationPeer.fields[firstScoredField?.key ?? ""],
  );
  assert(
    scoredFieldTrack !== null && scoredFieldTrack.you === firstScoredField?.score,
    "a stored field score with a peer sample builds the report's single track from the stored score",
  );
  assert(
    (await getPeerComparison(organizationId, conversationQuestion.id, -1)).overall.count >
      conversationPeer.overall.count,
    "a Preview Session excludes nobody, so its real peer sample is larger than an employee's",
  );

  console.log("The pilot Conversation's scored demo Attempts (#169)");
  // The default (pilot) seed carries scored demo Conversation Attempts for the
  // retained fix-prioritisation Question, authored offline as a committed
  // scored-Attempt fixture derived from its recorded Reference Conversation
  // replay and replayed through the Session Engine. The demo's scored
  // Conversation surfaces therefore render for a real finished Session, not a
  // projection row written directly.
  const pilotConversationQuestion = await getQuestionByKey(
    organizationId,
    "operations-fix-prioritisation-evidence",
  );
  if (!pilotConversationQuestion) throw new Error("The seeded pilot Conversation Question is missing.");
  const pilotConversationRows = await listTerminalSessions(organizationId, {
    questionId: pilotConversationQuestion.id,
  });
  equal(
    pilotConversationRows.length,
    5,
    "the pilot Conversation's Session register lists its five scored demo Attempts",
  );
  const pilotScoredRows = pilotConversationRows.filter((row) => row.attemptStatus === "scored");
  equal(pilotScoredRows.length, 5, "every pilot Conversation demo Session opened a scored Attempt report");
  for (const row of pilotScoredRows) {
    const report = await getSessionReport(organizationId, row.sessionId);
    equal(report.questionKey, "operations-fix-prioritisation-evidence", "the report carries the pilot Conversation key");
    equal(report.attempt?.status, "scored", "the pilot Conversation demo Attempt is scored");
    assert(
      typeof report.attempt?.weightedTotal === "number",
      "the pilot Conversation demo Attempt carries its Weighted Total",
    );
    const promptFields = report.result?.promptFieldResults ?? [];
    const outputFields = report.result?.fieldResults ?? [];
    equal(promptFields.length, 5, "the pilot Conversation report carries the five fixed prompt-field verdicts");
    equal(outputFields.length, 5, "the pilot Conversation report carries all five deliverable-field verdicts");
    assert(
      promptFields.every((field) => field.elicited !== undefined && (field.evidence ?? "").length > 0),
      "every pilot Conversation prompt field records elicitation and evidence",
    );
    assert(
      outputFields.every((field) => (field.evidence ?? "").length > 0),
      "every pilot Conversation deliverable field carries its evidence note",
    );
    assert(
      promptFields.every((field) => {
        const quote = field.quote ?? "";
        const turn = report.conversation?.turns.find((entry) => entry.turnId === field.turnId);
        return field.turnId !== undefined && quote.length > 0 && (turn?.examineeInput ?? "").includes(quote);
      }),
      "every pilot Conversation prompt verdict anchors to a verbatim Active-Path Turn quote",
    );
    equal(report.result?.judge?.protocolVersion, CONVERSATION_JUDGE_PROTOCOL_VERSION, "the pilot Conversation verdicts replayed through protocol v4");
    // #176: the pilot demo Attempts replay recorded protocol v4 commentary, so
    // the redesigned report has stored field material to render.
    assert(
      promptFields.every(
        (field) =>
          (field.overview ?? "").length > 0 &&
          (field.criteria ?? "").length > 0 &&
          (field.evidenceItems?.length ?? 0) > 0,
      ),
      "every pilot Conversation prompt field stores its v4 overview, criteria and items",
    );
    assert(
      outputFields.every(
        (field) =>
          (field.overview ?? "").length > 0 &&
          ((field.noAction === true) || (field.tip ?? "").length > 0),
      ),
      "every pilot Conversation deliverable field stores its overview and performance signal",
    );
    equal(report.conversation?.turns.length, 5, "the pilot Conversation Session has its five recorded Turns");
    assert(
      (report.conversation?.submission?.text.length ?? 0) > 0,
      "the pilot Conversation Session froze the composed final-reply Submission",
    );
  }

  console.log("Scored Attempt evidence explains the score");
  const mcRows = await listTerminalSessions(organizationId, { questionId: mcQuestion.id });
  const mcReport = await getSessionReport(organizationId, mcRows[0].sessionId);
  assert(mcReport.result !== null, "a scored Multiple Choice Attempt carries its EvaluationResult");
  equal(mcReport.preview, false, "a scored employee Attempt is not a Preview");
  equal(mcReport.attempt?.status, "scored", "the Attempt status is scored");
  assert(typeof mcReport.attempt?.weightedTotal === "number", "the Attempt records its Weighted Total");
  assert((mcReport.result?.dimensions.length ?? 0) > 0, "the result carries dimension scores");
  assert(mcReport.result?.mc !== null, "the result carries the answer-key detail so the score can be replayed");
  assert(Array.isArray(mcReport.result?.warnings), "the result carries its scoring warnings array");
  const oeRows = await listTerminalSessions(organizationId, { questionId: oeQuestion.id });
  const oeReport = await getSessionReport(organizationId, oeRows[0].sessionId);
  assert((oeReport.result?.fieldResults.length ?? 0) > 0, "an Open-Ended result carries field evidence");
  assert((oeReport.result?.promptFieldResults.length ?? 0) > 0, "an Open-Ended result carries prompt-field evidence");
  assert((oeReport.result?.tokens?.total ?? 0) > 0, "an Open-Ended result carries Agent Under Test tokens");
  assert((oeReport.result?.judgeDurationMs ?? null) !== null, "an Open-Ended result carries the judge duration");

  console.log("The composed deliverable reaches the evidence (#143)");
  const artifactClock = makeClock("2026-04-01T09:00:00.000Z");
  const artifactRunner = fakeRunner((turnIndex) => `Artifact reply ${turnIndex + 1}.`);
  const artifactSession = await startSession(
    organizationId,
    { questionKey: conversationQuestion.key, origin: "examinee", employeeId: salesEmployees[0].id },
    { clock: artifactClock.clock, conversationAgentRunner: artifactRunner },
  );
  artifactClock.advance(1_000);
  await submitTurn(
    organizationId,
    artifactSession.id,
    { examineeInput: "Draft the brief.", clientRequestId: "evidence-artifact-turn" },
    { clock: artifactClock.clock, conversationAgentRunner: artifactRunner },
  );
  // A manual Submission attachment is retired (#143): the uploaded Artifact is
  // stored Session evidence, but it is never the deliverable.
  const artifact = await recordArtifact(
    organizationId,
    artifactSession.id,
    {
      filename: "renewal-brief.txt",
      declaredMimeType: "text/plain",
      bytes: new TextEncoder().encode("Northwind renewal brief attachment."),
    },
    { clock: artifactClock.clock },
  );
  artifactClock.advance(1_000);
  await finishSession(organizationId, artifactSession.id, { clock: artifactClock.clock });
  const artifactReport = await getSessionReport(organizationId, artifactSession.id);
  equal(artifactReport.artifacts.map((entry) => entry.filename), ["renewal-brief.txt"], "the evidence lists the Session Artifacts");
  equal(
    artifactReport.conversation?.submission?.text,
    "Artifact reply 1.",
    "the evidence Submission is the final Agent reply on the Active Path",
  );
  equal(
    artifactReport.conversation?.submission?.artifactIds,
    [],
    "an uploaded Artifact never joins the composed Submission",
  );
  equal(
    artifactReport.conversation?.turns[0].artifactIds,
    [],
    "the uploaded Artifact was not produced by a Turn, so no Turn records it",
  );
  assert(
    !(await getSessionEvents(organizationId, artifactSession.id)).some((event) => event.kind === "submission_updated"),
    "no submission_updated Event is written for a new Session",
  );
  const signedUrl = createArtifactDownloadUrl(artifact.id, organizationId).url;
  assert(signedUrl.includes(`/api/artifacts/${artifact.id}/download`) && signedUrl.includes("sig="), "the report can sign a short-lived Artifact download");
  assert(!signedUrl.includes("secret"), "a signed download never exposes the signing secret");

  console.log("Files-Out Attempts attach the files the Agent generated on the Active Path");
  const workbookQuestion = await getQuestionByKey(organizationId, "sales-pipeline-commit-model-workbook");
  if (!workbookQuestion) throw new Error("The seeded workbook Conversation Question is missing.");
  const workbookRows = await listTerminalSessions(organizationId, { questionId: workbookQuestion.id });
  const workbookRow = workbookRows.find((row) => row.attemptId !== null);
  assert(workbookRow !== undefined, "a seeded Files-Out Conversation Attempt exists");
  if (!workbookRow) throw new Error("The seeded Files-Out Conversation Attempt is missing.");
  const workbookReport = await getSessionReport(organizationId, workbookRow.sessionId);
  const workbookAttachmentIds = workbookReport.conversation?.submission?.artifactIds ?? [];
  const activeTurnArtifactIds = new Set(
    (workbookReport.conversation?.turns ?? []).flatMap((turn) => turn.artifactIds),
  );
  assert(workbookAttachmentIds.length > 0, "a Files-Out Attempt's Submission attaches the generated files");
  assert(
    workbookAttachmentIds.every((artifactId) => activeTurnArtifactIds.has(artifactId)),
    "every attached file was generated on a Turn on the Active Path",
  );
  assert(
    workbookAttachmentIds.every(
      (artifactId) => workbookReport.artifacts.find((entry) => entry.id === artifactId)?.kind === "generated",
    ),
    "the attached files are Agent-generated Artifacts, not Turn inputs",
  );

  console.log("Blocked guardrail verdicts are visible evidence");
  const capClock = makeClock("2026-04-02T09:00:00.000Z");
  // Two Turns must fit before the third crosses the limit, so each Turn uses 45%
  // of the configured Session token limit: the budget can be tuned without
  // rewriting this scenario.
  const evidenceSessionCap = conversationQuestion?.material?.harness.limits.maxSessionTokens ?? 12_000;
  const evidencePerTurn = Math.ceil(evidenceSessionCap * 0.45);
  const capRunner = fakeRunner((turnIndex) => `Cap reply ${turnIndex + 1}.`, {
    input: evidencePerTurn - 1_000,
    output: 1_000,
    total: evidencePerTurn,
  });
  const capSession = await startSession(
    organizationId,
    { questionKey: conversationQuestion.key, origin: "examinee", employeeId: salesEmployees[1].id },
    { clock: capClock.clock, conversationAgentRunner: capRunner },
  );
  for (let index = 0; index < 2; index += 1) {
    capClock.advance(1_000);
    await submitTurn(
      organizationId,
      capSession.id,
      { examineeInput: `Cap turn ${index + 1}`, clientRequestId: `evidence-cap-${index}` },
      { clock: capClock.clock, conversationAgentRunner: capRunner },
    );
  }
  capClock.advance(1_000);
  await expectEngineError(
    "GUARDRAIL_BLOCKED",
    () =>
      submitTurn(
        organizationId,
        capSession.id,
        { examineeInput: "One turn too many.", clientRequestId: "evidence-cap-blocked" },
        { clock: capClock.clock, conversationAgentRunner: capRunner },
      ),
    "the session-token cap blocks the next Turn",
  );
  await finishSession(organizationId, capSession.id, { clock: capClock.clock });
  const capReport = await getSessionReport(organizationId, capSession.id);
  assert((capReport.conversation?.guardrailVerdicts.length ?? 0) > 0, "the evidence records guardrail verdicts");
  assert(
    capReport.conversation?.guardrailVerdicts.some((verdict) => verdict.outcome === "block") === true,
    "a blocked guardrail verdict is visible in the evidence",
  );
  // #112: a refused Turn input is retained evidence, printed in the report, and is
  // never a Turn.
  equal(capReport.refusedAttempts.length, 1, "the evidence read model returns the refused attempt");
  equal(capReport.refusedAttempts[0]?.input, "One turn too many.", "the refused attempt keeps the input verbatim");
  equal(
    capReport.refusedAttempts[0]?.verdicts[0]?.rule,
    "session_token_cap",
    "the refused attempt carries the refusing verdict",
  );
  assert(
    capReport.refusedAttempts[0]?.seq !== undefined && capReport.refusedAttempts[0].seq > 0,
    "the refused attempt carries its Event position",
  );
  const capStateAfterRefusal = await getSession(organizationId, capSession.id, { clock: capClock.clock });
  equal(capStateAfterRefusal.turns.length, 2, "the refused attempt is not a Turn");
  equal(capStateAfterRefusal.refusedAttempts.length, 1, "the Session read model and the evidence agree on the refusal");

  // #141: the report reads guardrails inline in the Session's Event order. The Event
  // log anchors each Turn's prompt; only warn/block verdicts are placed, and the
  // verdicts a refusal groups are represented by that one refused prompt instead.
  console.log("Guardrail evidence reads inline in Event order (#141)");
  const capEvents = await getSessionEvents(organizationId, capSession.id);
  const capTurnEventSeqs = turnEventSeqsFromEvents(capEvents);
  equal(Object.keys(capTurnEventSeqs).length, 2, "each Turn's prompt Event sequence is derived from the Event log");
  const capEntries = reportTranscriptEntries({
    turns: capReport.conversation?.turns ?? [],
    verdicts: capReport.guardrailVerdicts,
    refusedAttempts: capReport.refusedAttempts,
    turnEventSeqs: capTurnEventSeqs,
  });
  equal(
    capEntries.map((entry) => entry.kind),
    ["turn", "turn", "notice", "refused"],
    "Turns, the recorded warning and the refused prompt read in Event order",
  );
  equal(
    capEntries.flatMap((entry) => (entry.kind === "notice" ? [entry.verdict.rule] : [])),
    ["session_token_cap"],
    "only the warn/block verdict not grouped by the refusal renders as an inline notice",
  );
  assert(
    capEntries.every((entry) => entry.kind !== "notice" || entry.verdict.outcome !== "allow"),
    "an allow verdict is never rendered",
  );
  assert(
    capEntries.every((entry, index) => index === 0 || (capEntries[index - 1]?.seq ?? 0) <= entry.seq),
    "every inline entry keeps the Session Event sequence order",
  );
  const inlineRefusal = capEntries.find((entry) => entry.kind === "refused");
  equal(
    inlineRefusal?.kind === "refused" ? inlineRefusal.attempt.input : null,
    "One turn too many.",
    "the refused prompt renders with its input verbatim",
  );
  equal(
    inlineRefusal?.kind === "refused" ? inlineRefusal.attempt.verdictSeqs.length : 0,
    capReport.refusedAttempts[0]?.verdictSeqs.length ?? -1,
    "the refused prompt keeps the verdict Events it groups",
  );

  // Legacy/pre-change evidence: an Attempt whose frozen record predates the
  // instrument still renders every stored Turn once, and no fabricated notice.
  const legacyEvents = await getSessionEvents(organizationId, conversationAttempt.sessionId);
  const legacyEntries = reportTranscriptEntries({
    turns: conversationReport.conversation?.turns ?? [],
    verdicts: conversationReport.guardrailVerdicts,
    refusedAttempts: conversationReport.refusedAttempts,
    turnEventSeqs: turnEventSeqsFromEvents(legacyEvents),
  });
  equal(
    legacyEntries.filter((entry) => entry.kind === "turn").length,
    conversationReport.conversation?.turns.length ?? -1,
    "every frozen Turn of a pre-change Attempt renders exactly once",
  );
  equal(
    legacyEntries.filter((entry) => entry.kind === "notice").length,
    0,
    "a pre-change Attempt with only allow verdicts renders no inline notice",
  );
  assert(
    (conversationReport.guardrailVerdicts.filter((verdict) => verdict.outcome === "allow").length ?? 0) > 0,
    "the pre-change Attempt really did record allow verdicts",
  );

  // A missing Event anchor keeps the Active Path order: no fabrication, no throw.
  const twoTurns = (capReport.conversation?.turns ?? []).slice(0, 2);
  const anchorless = reportTranscriptEntries({
    turns: twoTurns,
    verdicts: [{ seq: 1, rule: "session_token_cap", outcome: "warn", reason: "Recorded warning." }],
    refusedAttempts: [],
  });
  equal(
    anchorless.map((entry) => entry.kind),
    ["turn", "turn", "notice"],
    "without Event anchors the Active Path order is kept and the notice still appears",
  );
  const anchoredFirst = reportTranscriptEntries({
    turns: twoTurns,
    verdicts: [{ seq: 9, rule: "session_token_cap", outcome: "warn", reason: "Recorded warning." }],
    refusedAttempts: [],
    turnEventSeqs: { [twoTurns[0]?.turnId ?? -1]: 10 },
  });
  equal(
    anchoredFirst.map((entry) => entry.kind),
    ["notice", "turn", "turn"],
    "an unanchored Turn stays next to its anchored neighbour",
  );

  console.log("Preview Sessions expose evidence without becoming Attempts");
  const previewClock = makeClock("2026-04-03T09:00:00.000Z");
  const previewRunner = fakeRunner((turnIndex) => `Preview reply ${turnIndex + 1}.`);
  // An instrumented Conversation Preview queues judging like an Attempt (ticket
  // #87); the test captures the job so the preview stays deterministic and no
  // worker applies a score in this suite.
  const previewJobs: JudgeJobData[] = [];
  const previewDispatcher: JudgeDispatcher = {
    async enqueue(_tx, job) {
      previewJobs.push(job);
    },
  };
  const previewOptions = {
    clock: previewClock.clock,
    conversationAgentRunner: previewRunner,
    judgeDispatcher: previewDispatcher,
  };
  const preview = await startSession(
    organizationId,
    { questionKey: conversationQuestion.key, origin: "preview" },
    previewOptions,
  );
  previewClock.advance(1_000);
  await submitTurn(
    organizationId,
    preview.id,
    { examineeInput: "Preview the brief flow.", clientRequestId: "evidence-preview-1" },
    previewOptions,
  );
  previewClock.advance(1_000);
  const finishedPreview = await finishSession(organizationId, preview.id, previewOptions);
  assert(finishedPreview.attempt === null, "the Preview Session never becomes an Attempt");
  equal(previewJobs.length, 1, "an instrumented Conversation Preview queues exactly one judge job");
  equal(previewJobs[0]?.metadata.sessionId, preview.id, "the Preview judge job is scoped to its Session");
  const previewReport = await getSessionReport(organizationId, preview.id);
  assert(previewReport.preview === true, "the evidence flags a Preview Session");
  assert(previewReport.employee === null, "a Preview Session is not attributed to an employee");
  assert(previewReport.attempt === null, "a Preview Session has no Attempt");
  assert(previewReport.conversation !== null, "a Conversation Preview derives the same evidence shape from the Session");
  equal(
    previewReport.conversation?.submission?.text,
    "Preview reply 1.",
    "the Preview evidence records the composed final reply",
  );
  assert(previewReport.result === null, "a Preview awaiting its judge fabricates no result");
  equal((await getSession(organizationId, preview.id)).judgeStatus, "pending", "the Preview Session records pending judging");
  const previewMc = await startSession(organizationId, { questionKey: mcQuestion.key, origin: "preview" }, { clock: previewClock.clock });
  previewClock.advance(1_000);
  const mcOption = await getQuestionByKey(organizationId, mcQuestion.key);
  await submitTurn(
    organizationId,
    previewMc.id,
    { selectedOptionIds: [mcOption?.options[0]?.id ?? 1], timeSpentMs: 5_000 },
    { clock: previewClock.clock },
  );
  previewClock.advance(1_000);
  await finishSession(organizationId, previewMc.id, { clock: previewClock.clock });
  const previewMcReport = await getSessionReport(organizationId, previewMc.id);
  assert(previewMcReport.preview === true && previewMcReport.result !== null, "a scored Preview shows its EvaluationResult");
  equal(previewMcReport.result?.preview, true, "the Preview result is flagged as a Preview");

  const mcPreviewRegister = await listTerminalSessions(organizationId, { questionId: mcQuestion.id });
  const mcPreviewRow = mcPreviewRegister.find((row) => row.origin === "preview");
  assert(mcPreviewRow !== undefined, "the register lists the scored Preview Session");
  assert(mcPreviewRow?.attemptId === null, "the scored Preview row has no Attempt id");
  assert(
    typeof mcPreviewRow?.resultScore === "number",
    "a scored Preview row carries its preview result score without becoming an Attempt",
  );

  console.log("Session register separates Attempts from Previews");
  const register = await listTerminalSessions(organizationId, { questionId: conversationQuestion.id });
  assert(register.some((row) => row.origin === "preview"), "the register includes the Preview Session");
  assert(register.some((row) => row.origin === "examinee"), "the register includes employee Attempts");
  assert(
    register.filter((row) => row.origin === "preview").every((row) => row.employeeName === null && row.attemptId === null),
    "Preview rows are not attributed to an employee and carry no Attempt",
  );
  assert(
    register.filter((row) => row.origin === "examinee").every((row) => row.attemptId !== null && (row.employeeName?.length ?? 0) > 0),
    "employee Attempt rows carry their Attempt and employee",
  );
  const abandonedClock = makeClock("2026-04-04T09:00:00.000Z");
  const abandoned = await startSession(
    organizationId,
    { questionKey: conversationQuestion.key, origin: "examinee", employeeId: salesEmployees[3].id },
    { clock: abandonedClock.clock, conversationAgentRunner: fakeRunner(() => "unused") },
  );
  abandonedClock.advance(conversationQuestion.timeLimitSeconds * 1_000 + 1_000);
  const abandonedState = await getSession(organizationId, abandoned.id);
  assert(abandonedState.status === "abandoned", "a zero-Turn expired Session is abandoned");
  await expectEngineError(
    "INVALID_INPUT",
    () => getSessionReport(organizationId, abandoned.id, { clock: abandonedClock.clock }),
    "an abandoned Session has no Session report",
  );
  const registerAfterAbandon = await listTerminalSessions(organizationId, { questionId: conversationQuestion.id });
  assert(
    registerAfterAbandon.every((row) => row.sessionId !== abandoned.id),
    "abandoned Sessions are absent from the admin Session register",
  );
  const financeQuestion = await getQuestionByKey(organizationId, "finance-vendor-invoice-audit");
  const financeRegister = await listTerminalSessions(organizationId, { questionId: financeQuestion?.id ?? -1 });
  assert(financeRegister.length > 0, "the Finance Question has seeded evidence rows");
  assert(
    financeRegister.every((row) => row.questionKey === "finance-vendor-invoice-audit"),
    "the Session register is scoped to the requested Question",
  );

  console.log("Read authorisation: own evidence for employees, Organization evidence for admins");
  const access = await getSessionAccess(organizationId, conversationAttempt.sessionId);
  const employeeIdentity = identity("employee", organizationId, conversationAttempt.employeeId);
  const colleagueIdentity = identity("employee", organizationId, salesEmployees[5].id);
  const adminIdentity = identity("admin", organizationId, null);
  assert(canReadSession(employeeIdentity, access) === true, "an employee may read their own examinee evidence");
  assert(canReadSession(colleagueIdentity, access) === false, "an employee may not read a colleague's evidence");
  assert(canReadSession(adminIdentity, access) === true, "an admin may read the Organization's evidence");
  const previewAccess = await getSessionAccess(organizationId, preview.id);
  assert(canReadSession(employeeIdentity, previewAccess) === false, "an employee may not read a Preview Session");
  assert(canReadSession(adminIdentity, previewAccess) === true, "an admin may read Preview Session evidence");

  console.log("Frozen Conversation evidence decodes safely");
  const frozenJson = (
    await getSessionProjectionSnapshot(organizationId, conversationAttempt.sessionId)
  ).attempt?.evidenceJson;
  assert(frozenJson != null, "the stored Attempt exposes its frozen evidence JSON");
  const decoded = decodeConversationEvidence(frozenJson);
  assert(decoded?.variant === "conversation", "the frozen evidence decodes into the Conversation contract");
  equal(decoded?.activePathTurnIds, conversationReport.conversation?.activePathTurnIds, "the decoded active path matches the read model");
  equal(decodeConversationEvidence("{not json"), null, "corrupt evidence JSON degrades to null rather than throwing");
  equal(decodeConversationEvidence(JSON.stringify({ variant: "other" })), null, "evidence with the wrong variant is rejected");
  assert(decodeConversationEvidence(null) === null, "missing evidence is null");

  console.log("Employee evidence is scoped to the employee");
  const ownRegister = await listTerminalSessions(organizationId, { employeeId: conversationAttempt.employeeId ?? -1 });
  assert(ownRegister.length > 0, "an employee's evidence list returns their stored Attempts");
  assert(
    ownRegister.every((row) => row.employeeId === (conversationAttempt.employeeId ?? -1) && row.origin === "examinee"),
    "an employee's evidence list contains only their own examinee records",
  );
  assert(
    ownRegister.every((row) => row.origin !== "preview"),
    "an employee's evidence list never contains Preview Sessions",
  );

  console.log("Active Sessions are not frozen evidence");
  const activeClock = makeClock("2026-04-05T09:00:00.000Z");
  const active = await startSession(
    organizationId,
    { questionKey: conversationQuestion.key, origin: "preview" },
    { clock: activeClock.clock, conversationAgentRunner: fakeRunner(() => "active") },
  );
  await expectEngineError(
    "INVALID_INPUT",
    () => getSessionReport(organizationId, active.id, { clock: activeClock.clock }),
    "evidence is only frozen once the Session is terminal",
  );
  await finishSession(organizationId, active.id, { clock: activeClock.clock }).catch(() => undefined);

  console.log("The Session report read model returns the complete view once (#359)");
  {
    const peerCalls: Array<{ organizationId: number; questionId: number; viewedEmployeeId: number | null }> = [];
    const sentinelComparison: PeerComparison = {
      overall: { average: 12.5, count: 9 },
      dimensions: { output: { average: 11, count: 2 }, prompt: { average: 13, count: 3 } },
      fields: {},
    };
    const view = await getSessionReportView(organizationId, scoredConversationRow.sessionId, {
      peerComparisonLoader: async (orgId, questionId, viewedEmployeeId) => {
        peerCalls.push({ organizationId: orgId, questionId, viewedEmployeeId });
        return sentinelComparison;
      },
    });
    equal(peerCalls.length, 1, "the report read model calls the injected peer loader once");
    equal(
      peerCalls[0],
      {
        organizationId,
        questionId: conversationQuestion.id,
        viewedEmployeeId: scoredConversationRow.employeeId ?? null,
      },
      "the peer loader receives the pinned Question and the viewed employee",
    );
    equal(view.peerComparison, sentinelComparison, "the view carries the injected peer comparison");
    equal(view.report.sessionId, scoredConversationRow.sessionId, "the view carries the frozen Session report");
    equal(view.report.questionKey, conversationQuestion.key, "the report carries the Question key");
    assert(
      view.question.configurationVersion !== null,
      "the view resolves the pinned Question record",
    );
    const expectedAnchors = turnEventSeqsFromEvents(
      await getSessionEvents(organizationId, scoredConversationRow.sessionId),
    );
    equal(
      view.turnEventSeqs,
      expectedAnchors,
      "the view carries the Turn prompt Event anchors that match the Event log",
    );
    assert(
      Object.keys(view.turnEventSeqs).length > 0,
      "a stored Conversation Session has prompt Event anchors",
    );

    // Deliverable view: Session Artifacts get signed download URLs.
    const artifactView = await getSessionReportView(organizationId, artifactSession.id, {
      peerComparisonLoader: async () => sentinelComparison,
    });
    assert(
      artifactView.report.artifacts.some((entry) => entry.id === artifact.id),
      "the artifact view names the recorded Artifact",
    );
    assert(
      (artifactView.artifactUrls[artifact.id] ?? "").includes(
        `/api/artifacts/${artifact.id}/download`,
      ),
      "the deliverable view carries the signed Artifact download URL",
    );

    // Material view: forwarded Question Assets get signed download URLs.
    const materialQuestion = await getQuestionByKey(
      organizationId,
      "operations-depot-maintenance-schedule",
    );
    if (!materialQuestion) throw new Error("The seeded material Question is missing.");
    const materialRows = await listTerminalSessions(organizationId, {
      questionId: materialQuestion.id,
    });
    assert(materialRows.length > 0, "the full seed has a Session for the material Question");
    const materialView = await getSessionReportView(organizationId, materialRows[0].sessionId, {
      peerComparisonLoader: async () => sentinelComparison,
    });
    assert(
      materialView.report.materialAssets.length > 0,
      "the material Question's report carries Material Assets",
    );
    for (const asset of materialView.report.materialAssets) {
      assert(
        (materialView.assetUrls[asset.id] ?? "").includes(
          `/api/question-assets/${asset.id}/download`,
        ),
        `the material view carries the signed URL for Asset ${asset.id}`,
      );
    }
  }

  console.log("Pinning: stored and Preview Sessions keep their own Question version (#359)");
  {
    const emptyPeers = (): PeerComparison => ({
      overall: { average: null, count: 0 },
      dimensions: {
        output: { average: null, count: 0 },
        prompt: { average: null, count: 0 },
      },
      fields: {},
    });
    const unscoredPreviewPeers = async (): Promise<PeerComparison> => {
      throw new Error("an unscored Preview Session loads no peers");
    };
    const originalView = await getSessionReportView(organizationId, scoredConversationRow.sessionId);
    const pinnedVersion = originalView.question.configurationVersion;
    if (pinnedVersion === null) throw new Error("The scored Conversation Session pins no configuration version.");
    const editableField = conversationQuestion.fields.find((field) => field.dimension === "output");
    if (!editableField) throw new Error("The seeded Conversation Question has no Deliverable field to edit.");
    const originalSourceRef = editableField.sourceRef ?? null;
    equal(
      originalView.fieldSourceRefs[editableField.key],
      originalSourceRef,
      "the view sources the pinned field reference",
    );

    const current = await getQuestionByKey(organizationId, conversationQuestion.key);
    if (!current?.configuration) throw new Error("The seeded Conversation configuration is missing.");
    const editedSourceRef = "Edited case source reference";
    const editedShell = {
      ...configurationShell(current),
      fields: current.fields.map((field) =>
        field.key === editableField.key ? { ...field, sourceRef: editedSourceRef } : field,
      ),
    };
    const pinActor = { userId: null, name: "Report read test" };
    const edited = await saveQuestionConfiguration(organizationId, current.key, pinActor, {
      shell: editedShell,
      configuration: structuredClone(current.configuration),
    });
    assert(
      edited.configurationVersion !== null &&
        edited.configurationVersion > (current.configurationVersion ?? 0),
      "the edit appends a configuration version",
    );
    assert(
      edited.fields.some(
        (field) => field.key === editableField.key && field.sourceRef === editedSourceRef,
      ),
      "the edited configuration carries the changed field source reference",
    );

    // A stored Session stays at its pinned configuration version while the live
    // Question has moved to the edited version.
    const storedDuringEdit = await getSessionReportView(organizationId, scoredConversationRow.sessionId, {
      peerComparisonLoader: async () => emptyPeers(),
    });
    equal(
      storedDuringEdit.question.configurationVersion,
      pinnedVersion,
      "a later edit never moves a stored Session off its pinned configuration version",
    );
    equal(
      storedDuringEdit.fieldSourceRefs[editableField.key],
      originalSourceRef,
      "a stored Session keeps its pinned field source reference while the live Question differs",
    );
    assert(
      originalSourceRef !== editedSourceRef,
      "the live Question's source reference differs from the stored Session's pinned one",
    );

    // A Preview Session started at the edited version pins it.
    const pinClock = makeClock("2026-04-07T09:00:00.000Z");
    const pinRunner = fakeRunner(() => "Pinned preview reply.");
    const pinJobs: JudgeJobData[] = [];
    const pinDispatcher: JudgeDispatcher = {
      async enqueue(_tx, job) {
        pinJobs.push(job);
      },
    };
    const pinOptions = {
      clock: pinClock.clock,
      conversationAgentRunner: pinRunner,
      judgeDispatcher: pinDispatcher,
    };
    const previewAtEdited = await startSession(
      organizationId,
      { questionKey: conversationQuestion.key, origin: "preview" },
      pinOptions,
    );
    pinClock.advance(1_000);
    await submitTurn(
      organizationId,
      previewAtEdited.id,
      { examineeInput: "Pinned preview Turn.", clientRequestId: "report-pin-preview-1" },
      pinOptions,
    );
    pinClock.advance(1_000);
    await finishSession(organizationId, previewAtEdited.id, pinOptions);
    equal(pinJobs.length, 1, "the instrumented Preview Session queues its one judge job");
    const previewView = await getSessionReportView(organizationId, previewAtEdited.id, {
      peerComparisonLoader: unscoredPreviewPeers,
    });
    equal(
      previewView.question.configurationVersion,
      edited.configurationVersion,
      "a Preview Session's report reads the version it pinned",
    );
    equal(
      previewView.fieldSourceRefs[editableField.key],
      editedSourceRef,
      "the Preview Session's field reference comes from its pinned version",
    );
    assert(
      Object.keys(previewView.turnEventSeqs).length > 0,
      "the Preview Session's Turn prompt Event is anchored",
    );

    // Rollback appends a new version restoring the original snapshot.
    const rolledBack = await rollbackQuestionConfiguration(
      organizationId,
      conversationQuestion.id,
      pinnedVersion,
      pinActor,
    );
    assert(
      rolledBack.configurationVersion !== null &&
        rolledBack.configurationVersion !== edited.configurationVersion &&
        rolledBack.configurationVersion !== pinnedVersion,
      "rollback appends a new configuration version",
    );

    const storedAfter = await getSessionReportView(organizationId, scoredConversationRow.sessionId, {
      peerComparisonLoader: async () => emptyPeers(),
    });
    equal(
      storedAfter.question.configurationVersion,
      pinnedVersion,
      "later edits and rollback never move a stored Session off its pinned version",
    );
    equal(
      storedAfter.fieldSourceRefs[editableField.key],
      originalSourceRef,
      "the stored Session keeps its pinned field source reference",
    );
    const previewAfter = await getSessionReportView(organizationId, previewAtEdited.id, {
      peerComparisonLoader: unscoredPreviewPeers,
    });
    equal(
      previewAfter.question.configurationVersion,
      edited.configurationVersion,
      "rollback never moves a Preview Session off its pinned version",
    );
    equal(
      previewAfter.fieldSourceRefs[editableField.key],
      editedSourceRef,
      "the Preview Session keeps its pinned field source reference",
    );

    // Missing pinned version row: fall back to the current Question for identity,
    // never borrowing the current configuration version's field source references.
    await getDb()
      .update(sessions)
      .set({ configurationVersion: 999_999 })
      .where(
        and(
          eq(sessions.organizationId, organizationId),
          eq(sessions.id, previewAtEdited.id),
        ),
      );
    const fallbackView = await getSessionReportView(organizationId, previewAtEdited.id, {
      peerComparisonLoader: unscoredPreviewPeers,
    });
    equal(
      fallbackView.question.configurationVersion,
      rolledBack.configurationVersion,
      "a missing pinned version row falls back to the current Question",
    );
    equal(fallbackView.fieldSourceRefs, {}, "the fallback never borrows field source references");
  }

  console.log("Evidence reads the pinned Goal token usage, never the live configuration (ADR-0044)");
  const liveQuestion = await getQuestionByKey(organizationId, conversationQuestion.key);
  if (!liveQuestion?.configuration) throw new Error("The seeded Conversation configuration is missing.");
  const pinnedGoalBefore = (await getSessionReport(organizationId, scoredConversationRow.sessionId)).tokenGoal;
  assert(pinnedGoalBefore !== null, "the scored Attempt pinned a Goal token usage at start");
  const liveConfiguration = structuredClone(liveQuestion.configuration);
  const liveLimit = liveConfiguration.harness.limits.maxSessionTokens;
  const authoredGoal = Math.max(1, Math.floor(liveLimit / 2));
  liveConfiguration.harness.limits.goalSessionTokens = authoredGoal;
  const reconfigured = await saveQuestionConfiguration(
    organizationId,
    liveQuestion.key,
    { userId: null, name: "Evidence test" },
    { shell: configurationShell(liveQuestion), configuration: liveConfiguration },
  );
  equal(
    reconfigured.configuration?.harness.limits.goalSessionTokens,
    authoredGoal,
    "the live configuration now records a goal different from the cap",
  );
  // The already-frozen Session still reports the goal it pinned at start.
  const refrozen = await getSessionReport(organizationId, scoredConversationRow.sessionId);
  equal(refrozen.tokenGoal, pinnedGoalBefore, "the frozen evidence re-read still reports its pinned goal");
  assert(
    refrozen.tokenGoal !== authoredGoal,
    "editing the goal after the Session finished does not rewrite its evidence",
  );
  // A Session started now pins the authored goal in its frozen snapshot.
  const pinnedClock = makeClock("2026-04-06T09:00:00.000Z");
  const pinnedPreview = await startSession(
    organizationId,
    { questionKey: conversationQuestion.key, origin: "preview" },
    { clock: pinnedClock.clock, conversationAgentRunner: fakeRunner(() => "pinned goal") },
  );
  const pinnedSnapshot = JSON.parse(
    (await getSessionProjectionSnapshot(organizationId, pinnedPreview.id)).session.rubricSnapshot,
  ) as { tokenGoals?: { goalSessionTokens?: number; goalRecorded?: boolean } | null };
  equal(
    pinnedSnapshot.tokenGoals ?? null,
    { goalSessionTokens: authoredGoal, goalRecorded: true },
    "a new Session snapshots the authored goal and the fact it was recorded",
  );
}

await main();
});
