/**
 * Postgres schema for the runtime persistence (Drizzle).
 *
 * The persistence port kept the legacy names and shapes deliberately so the move
 * from SQLite changed no behaviour: `pipeline_hash` maps to the Judging Pipeline
 * material hash, and the JSON payload columns stay `text` to preserve the legacy
 * representation exactly. A few check constraints go beyond the legacy schema to
 * encode domain invariants the old code enforced only in application logic
 * (`n_runs` 1–5, positive time limit).
 *
 * Tenancy is part of the data model: every root record carries an
 * `organization_id`, and `functions`/`departments`/`employees`/`questions.key`
 * are unique per Organization rather than globally. `Question.key` is a plain
 * per-Organization identifier (ADR-0026); it is no longer a link to a runtime
 * directory. Sessions, Events and scoring extensions arrive with their own
 * migrations in later tickets; do not add them here.
 *
 * Migration files are generated into `drizzle/` and are append-only: never edit a
 * migration that has shipped. `npm run db:generate` creates a new one from this
 * file, and `npm run db:migrate` applies them as a deploy step.
 */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const organizations = pgTable("organizations", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
});

export const functions = pgTable(
  "functions",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [
    uniqueIndex("functions_org_slug_unique").on(table.organizationId, table.slug),
    index("idx_functions_organization").on(table.organizationId),
  ],
);

/**
 * A Department is the unit *within* a Function that an Employee belongs to
 * (Business → Finance / Operations / Sales; IT → IT Service Desk / IT
 * Infrastructure). Assessments still target Functions; the Department is the
 * finer organizational grouping shown on Manage Accounts.
 */
export const departments = pgTable(
  "departments",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    functionId: integer("function_id")
      .notNull()
      .references(() => functions.id),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [
    uniqueIndex("departments_org_function_slug_unique").on(
      table.organizationId,
      table.functionId,
      table.slug,
    ),
    index("idx_departments_organization").on(table.organizationId),
    index("idx_departments_function").on(table.functionId),
  ],
);

export const employees = pgTable(
  "employees",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    name: text("name").notNull(),
    email: text("email").notNull(),
    functionId: integer("function_id")
      .notNull()
      .references(() => functions.id),
    /** The Department within that Function; an Employee always has one. */
    departmentId: integer("department_id")
      .notNull()
      .references(() => departments.id),
    /**
     * The employee's authored job title (#234). It replaces the hidden legacy
     * `seniority` attribute.
     */
    jobTitle: text("job_title").notNull().default("Employee"),
  },
  (table) => [
    uniqueIndex("employees_org_email_unique").on(table.organizationId, table.email),
    index("idx_employees_organization").on(table.organizationId),
    index("idx_employees_department").on(table.departmentId),
  ],
);

/**
 * Identity records for self-hosted Auth.js (ADR-0010).
 *
 * `users` are global login identities; the Organization and role live on the
 * `memberships` row, so one identity could serve more than one tenant later.
 * Passwords are scrypt hashes (`src/lib/auth/passwords.ts`); an employee invited
 * by an admin starts with `password_hash = null` until they exchange the invite.
 * `invites` stores only a hash of the one-time credential.
 */
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
});

export const memberships = pgTable(
  "memberships",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    employeeId: integer("employee_id")
      .unique()
      .references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [
    check("memberships_role_check", sql`${table.role} in ('admin', 'employee')`),
    uniqueIndex("memberships_org_user_unique").on(table.organizationId, table.userId),
    index("idx_memberships_organization").on(table.organizationId),
    index("idx_memberships_user").on(table.userId),
  ],
);

export const invites = pgTable(
  "invites",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdByUserId: integer("created_by_user_id")
      .notNull()
      .references(() => users.id),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [
    index("idx_invites_user").on(table.userId),
    index("idx_invites_organization").on(table.organizationId),
  ],
);

export const questions = pgTable(
  "questions",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    key: text("key").notNull(),
    /**
     * Legacy delivery grouping (ADR-0059, #325): a Question is Function-free and is
     * delivered through an Assessment's Examinees. The column stays nullable and
     * readable for historical seeds/direct delivery; it is never authored.
     */
    functionId: integer("function_id").references(() => functions.id),
    title: text("title").notNull(),
    type: text("type").notNull(),
    statement: text("statement").notNull().default(""),
    desiredAnswer: text("desired_answer").notNull().default(""),
    timeLimitSeconds: integer("time_limit_seconds").notNull().default(600),
    nRuns: integer("n_runs").notNull().default(1),
    dimensionWeights: text("dimension_weights").notNull(),
    /** JSON QuestionCapabilities: optional interaction features enabled per Question. */
    capabilities: text("capabilities").notNull().default("{}"),
    /** Attempt Policy (ADR-0017): admin-editable, excluded from the config hash. */
    maxAttempts: integer("max_attempts").notNull().default(1),
    /** Explicit Unlimited attempts value (ADR-0017, amended by #128). */
    unlimitedAttempts: boolean("unlimited_attempts").notNull().default(false),
    attemptAggregation: text("attempt_aggregation").notNull().default("highest"),
    /**
     * Screening Policy (ADR-0033): JSON {enabled, action, threshold, modelId}.
     * Stored in the configuration document's shape but resolved from this row, like
     * the Attempt Policy, so enabling or tuning screening never invalidates the
     * execution certificate. A Session snapshots the policy at start.
     */
    screeningPolicy: text("screening_policy"),
    /**
     * Egress relevance policy (ADR-0037, ticket #54): JSON {enabled, scope,
     * threshold, modelId}. Stored on the Question row like the Screening Policy,
     * excluded from the configuration/material hashes, snapshotted at Session
     * start.
     */
    egressPolicy: text("egress_policy"),
    configHash: text("config_hash").notNull().default(""),
    archived: boolean("archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [
    check("questions_type_check", sql`${table.type} in ('open_ended', 'multiple_choice', 'conversation')`),
    check("questions_n_runs_check", sql`${table.nRuns} between 1 and 5`),
    check("questions_max_attempts_check", sql`${table.maxAttempts} >= 0`),
    check("questions_attempt_aggregation_check", sql`${table.attemptAggregation} in ('first', 'latest', 'highest', 'average')`),
    check("questions_time_limit_check", sql`${table.timeLimitSeconds} > 0`),
    uniqueIndex("questions_org_key_unique").on(table.organizationId, table.key),
    index("idx_questions_function").on(table.functionId),
    index("idx_questions_organization").on(table.organizationId),
  ],
);

export const mcOptions = pgTable(
  "mc_options",
  {
    id: serial("id").primaryKey(),
    questionId: integer("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    text: text("text").notNull(),
    isCorrect: boolean("is_correct").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [index("idx_mc_options_question").on(table.questionId)],
);

export const rubricFields = pgTable(
  "rubric_fields",
  {
    id: serial("id").primaryKey(),
    questionId: integer("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    label: text("label").notNull(),
    description: text("description").notNull().default(""),
    kind: text("kind").notNull(),
    target: doublePrecision("target").notNull().default(0),
    weight: doublePrecision("weight").notNull().default(1),
    dimension: text("dimension").notNull(),
    /**
     * Conversation instrument authoring (ADR-0036, #59): `required` fields must
     * be elicited by the Reference Conversation for the certificate to pass;
     * `conditional` fields are opt-in. Null for legacy and Open-Ended fields.
     */
    elicitation: text("elicitation"),
    /**
     * The field's provenance in plain words (#166), e.g. `Anthropic's 4D Framework ·
     * Delegation #9`, `This case's brief` or `Self-designed`. Legacy machine tags
     * may still be stored on a historical row and are resolved for display.
     */
    sourceRef: text("source_ref"),
    /**
     * Optional per-Question question-specific guidance for this rubric field
     * (confirmed review ticket T-20261210-002). Empty/null means the assessor
     * sees only the locked description and the conversation.
     */
    questionGuidance: text("question_guidance"),
    /**
     * Authored Behaviour tag on a Deliverable Rubric Field (#385): one of the six
     * feedback behaviours or the explicit Unclassified value. Null on untagged
     * historical fields and on every prompt-dimension field, which fall back to
     * the explicit bank mapping.
     */
    behaviour: text("behaviour"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [
    // The one intentional duplicate of the canonical scoring-rule definition
    // (`src/lib/scoring-rules.ts`, #202): a SQL check constraint cannot be derived
    // from TypeScript, so adding a rule also needs a migration
    // (`npm run db:generate` + `npm run db:migrate`). `test:scoring` fails when
    // this list drifts from the canonical `FIELD_KINDS`.
    check("rubric_fields_kind_check", sql`${table.kind} in ('count_at_least', 'count_at_most', 'boolean', 'zero_at_target')`),
    check("rubric_fields_dimension_check", sql`${table.dimension} in ('output', 'prompt')`),
    check("rubric_fields_elicitation_check", sql`${table.elicitation} is null or ${table.elicitation} in ('required', 'conditional')`),
    check(
      "rubric_fields_behaviour_check",
      sql`${table.behaviour} is null or ${table.behaviour} in ('Prompt structure', 'AI output validation', 'Evidence discipline', 'Audience and purpose', 'Token efficiency', 'Handling ambiguity', 'Unclassified')`,
    ),
    uniqueIndex("rubric_fields_question_key_unique").on(table.questionId, table.key),
    index("idx_rubric_fields_question").on(table.questionId),
  ],
);

export const validations = pgTable(
  "validations",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    questionId: integer("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    /** The Admin who triggered this run; the Initial setup actor for offline certificates. */
    actorUserId: integer("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorName: text("actor_name"),
    configHash: text("config_hash").notNull(),
    pipelineHash: text("pipeline_hash").notNull(),
    /** Harness Profile version and the model string the run requested (ADR-0013). */
    harnessVersion: integer("harness_version"),
    modelId: text("model_id"),
    /**
     * The immutable configuration version and harness hash the run executed
     * (ADR-0026). Ready drops when either moves.
     */
    configurationVersion: integer("configuration_version"),
    harnessHash: text("harness_hash"),
    /**
     * One row per validation run: `queued` when the admin triggers it,
     * `running` while the worker executes it, then `passed` or `failed`.
     * Rows written before queued validation landed default to `passed`.
     */
    status: text("status").notNull().default("passed"),
    passed: boolean("passed").notNull(),
    resultsJson: text("results_json").notNull(),
    /** The run's failure reason: a terminal worker error or the settled replay's own failure. */
    error: text("error"),
    /**
     * Conversation only: the Reference Conversation expectations the replay
     * checked (completion, required tool calls/Artifacts, Submission, guardrails).
     */
    expectationsJson: text("expectations_json"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    check("validations_status_check", sql`${table.status} in ('queued', 'running', 'passed', 'failed')`),
    // At most one in-flight Validation per Question; the queue singleton also
    // prevents duplicates, and this is the relational safety net.
    uniqueIndex("validations_one_in_flight")
      .on(table.questionId)
      .where(sql`${table.status} in ('queued', 'running')`),
    index("idx_validations_question").on(table.questionId),
    index("idx_validations_organization").on(table.organizationId),
  ],
);

/**
 * Immutable per-Question configuration versions (ADR-0026).
 *
 * Every save that changes an instrument input appends one row with the actor, the
 * full snapshot (instrument shell + configuration document) and the hashes the
 * runtime resolves. Display metadata edits do not create a version. Rollback
 * appends a new version from an old snapshot rather than rewriting history, so
 * every stored Attempt and Validation stays explainable against the version it
 * ran.
 */
export const questionConfigurations = pgTable(
  "question_configurations",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    questionId: integer("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    /** The admin who saved this version; null for the seed migration. */
    actorUserId: integer("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorName: text("actor_name").notNull(),
    /** JSON QuestionConfigurationSnapshot: instrument shell + configuration document. */
    snapshotJson: text("snapshot_json").notNull(),
    configHash: text("config_hash").notNull(),
    harnessHash: text("harness_hash").notNull(),
    materialHash: text("material_hash").notNull(),
    modelId: text("model_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [
    check("question_configurations_version_check", sql`${table.version} > 0`),
    uniqueIndex("question_configurations_question_version_unique").on(table.questionId, table.version),
    index("idx_question_configurations_question").on(table.questionId),
    index("idx_question_configurations_organization").on(table.organizationId),
  ],
);

/**
 * Question Assets (ADR-0028): immutable, content-addressed files owned by a
 * Question's configuration rather than by a Session. A configuration version's
 * Material Items reference these by id, so history, rollback and Session evidence
 * stay truthful; the object bytes live in object storage and the extracted text
 * lives here with its provenance. Assets are never edited — a replacement is a
 * new row — and uploads are scanned before anything is recorded.
 */
export const questionAssets = pgTable(
  "question_assets",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    questionId: integer("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull(),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    contentHash: text("content_hash").notNull(),
    scanStatus: text("scan_status").notNull(),
    /** The Agent-usable text, produced once at upload by the extraction port. */
    extractedText: text("extracted_text"),
    /** JSON QuestionAssetExtraction: extractor provenance and limits metadata. */
    extractionJson: text("extraction_json"),
    createdByUserId: integer("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [
    check("question_assets_scan_status_check", sql`${table.scanStatus} in ('clean', 'infected', 'error')`),
    check("question_assets_size_check", sql`${table.sizeBytes} > 0`),
    uniqueIndex("question_assets_question_content_unique").on(table.questionId, table.contentHash),
    index("idx_question_assets_question").on(table.questionId),
    index("idx_question_assets_organization").on(table.organizationId),
  ],
);

/**
 * Session Engine projections and the authoritative Event log (ADR-0008).
 *
 * A Session is one run at a Question; a Turn is one examinee input (the tree is
 * joined by `parent_turn_id`); an `attempts` row is the scored outcome a finished
 * examinee Session produces — under the Assessment-level model (settled 14 Dec
 * 2026) that per-Question row is a Session record, not an Attempt: the Attempt is
 * the `assessment_attempts` row anchored to the Assessment. Events are append-only,
 * per-Session monotonic and hash-chained; the relational rows here are projections
 * written in the same transaction and rebuildable from the log. Preview Sessions
 * are real Sessions with `origin = 'preview'` and never become Attempts (ADR-0014).
 */
export const sessions = pgTable(
  "sessions",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    questionId: integer("question_id")
      .notNull()
      .references(() => questions.id),
    /** The published Assessment this Session ran under (null for direct delivery). */
    assessmentId: integer("assessment_id").references(() => assessments.id),
    /** The frozen published version that supplied the weights and Attempt policy. */
    assessmentVersionId: integer("assessment_version_id").references(() => assessmentVersions.id),
    /**
     * The Assessment-level Attempt this Session runs inside (spec §1). Null for a
     * Preview Run, a direct-delivery Session and legacy per-Question Sessions.
     * The Session's `time_limit_seconds` is the remaining Attempt time at start.
     */
    assessmentAttemptId: integer("assessment_attempt_id").references(() => assessmentAttempts.id),
    /** Null for a Preview Session: the admin is not taking an Attempt. */
    employeeId: integer("employee_id").references(() => employees.id),
    origin: text("origin").notNull(),
    status: text("status").notNull().default("active"),
    harnessVersion: integer("harness_version"),
    configHash: text("config_hash").notNull().default(""),
    materialHash: text("material_hash"),
    modelId: text("model_id"),
    /** Provenance snapshotted at start (ADR-0026): the configuration the Session ran. */
    configurationVersion: integer("configuration_version"),
    harnessHash: text("harness_hash"),
    /** The effective Conversation system prompt and the live Test Case it saw. */
    effectivePrompt: text("effective_prompt"),
    liveTestCaseId: text("live_test_case_id"),
    /** Session token limit snapshotted at start (Token Efficiency, ADR-0043). */
    tokenBudget: integer("token_budget"),
    /**
     * Operational timing fact for the judge payload only; Execution Time is
     * retired as a Scoring Dimension (ADR-0041) and this column is never scored.
     */
    executionBudgetMs: integer("execution_budget_ms"),
    /** Rubric/config snapshot for this Session version; judging scores against it. */
    rubricSnapshot: text("rubric_snapshot"),
    /** Asynchronous judging state for Open-Ended Prompt; null for synchronous types. */
    judgeStatus: text("judge_status"),
    judgeError: text("judge_error"),
    /**
     * Conversation Submission projection: the examinee's declared deliverable.
     * At most one per Session, editable until finish; every revision is an Event.
     * `submissionArtifactIds` is a JSON array of Artifact ids.
     */
    submissionText: text("submission_text"),
    submissionArtifactIds: text("submission_artifact_ids").notNull().default("[]"),
    submissionUpdatedAt: timestamp("submission_updated_at", { withTimezone: true, mode: "string" }),
    timeLimitSeconds: integer("time_limit_seconds").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true, mode: "string" }),
    /** Final outcome snapshot (an EvaluationResult) for preview and finished Sessions. */
    resultJson: text("result_json"),
    lastEventSeq: integer("last_event_seq").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [
    check("sessions_origin_check", sql`${table.origin} in ('examinee', 'preview')`),
    check("sessions_status_check", sql`${table.status} in ('active', 'finished', 'expired', 'abandoned')`),
    check("sessions_judge_status_check", sql`${table.judgeStatus} is null or ${table.judgeStatus} in ('pending', 'completed', 'failed')`),
    // Exactly one active examinee Session per employee per Question.
    uniqueIndex("sessions_one_active_examinee")
      .on(table.organizationId, table.employeeId, table.questionId)
      .where(sql`${table.origin} = 'examinee' and ${table.status} = 'active'`),
    index("idx_sessions_organization").on(table.organizationId),
    index("idx_sessions_question").on(table.questionId),
    index("idx_sessions_employee").on(table.employeeId),
    index("idx_sessions_assessment_attempt").on(table.assessmentAttemptId),
  ],
);

export const turns = pgTable(
  "turns",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    sessionId: integer("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    /** Tree link; the active path is the root-to-active-leaf chain. */
    parentTurnId: integer("parent_turn_id"),
    seq: integer("seq").notNull(),
    examineeInput: text("examinee_input"),
    /** JSON array of selected Multiple Choice option ids. */
    selectedOptions: text("selected_options"),
    status: text("status").notNull().default("complete"),
    timeSpentMs: integer("time_spent_ms"),
    /** JSON array of per-run Agent Under Test evidence (Open-Ended Repeat Count). */
    runsJson: text("runs_json"),
    /** Aggregated AttemptRunResult once judging has landed (evidence projection). */
    aggregatedJson: text("aggregated_json"),
    agentOutput: text("agent_output"),
    tokensJson: text("tokens_json"),
    agentDurationMs: integer("agent_duration_ms"),
    modelId: text("model_id"),
    judgeDurationMs: integer("judge_duration_ms"),
    warningsJson: text("warnings_json"),
    /** JSON array of recorded Tool calls and results (Files Out, ADR-0032). */
    toolsJson: text("tools_json"),
    /** JSON array of recorded Skill invocations (Phase 5, ADR-0035). */
    skillsJson: text("skills_json"),
    /**
     * JSON array of the Turn's file inputs (uploaded Artifacts and forwarded
     * Material Items, ADR-0031): the exact evidence of what the Agent received.
     */
    inputsJson: text("inputs_json"),
    /** Model calls the Tool loop used for this Turn. */
    steps: integer("steps"),
    /**
     * Denormalised usage totals (ADR-0034): the Turn's token total and cost,
     * written from immutable `usage_records` rows so a dashboard aggregates
     * without replaying events. A later price change never rewrites them.
     */
    tokensTotal: integer("tokens_total").notNull().default(0),
    costAmount: doublePrecision("cost_amount").notNull().default(0),
    costCurrency: text("cost_currency").notNull().default("USD"),
    /**
     * Client request id for idempotent Turn submission: a retried request with the
     * same id must not create a second Turn. Null for Turns recorded before this
     * landed and for engine-internal writes.
     */
    clientRequestId: text("client_request_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
  },
  (table) => [
    check("turns_status_check", sql`${table.status} in ('pending', 'complete', 'failed')`),
    uniqueIndex("turns_session_seq_unique").on(table.sessionId, table.seq),
    // Retried Turn submissions are idempotent per client request id.
    uniqueIndex("turns_session_request_unique")
      .on(table.sessionId, table.clientRequestId)
      .where(sql`${table.clientRequestId} is not null`),
    index("idx_turns_session").on(table.sessionId),
    index("idx_turns_organization").on(table.organizationId),
  ],
);

export const events = pgTable(
  "events",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    // Deliberately no foreign key: the Event log is the source of truth and must
    // outlive the Session projection so a rebuild can recreate it from zero.
    sessionId: integer("session_id").notNull(),
    seq: integer("seq").notNull(),
    kind: text("kind").notNull(),
    actor: text("actor").notNull(),
    payloadJson: text("payload_json").notNull(),
    prevHash: text("prev_hash").notNull(),
    hash: text("hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [
    check("events_actor_check", sql`${table.actor} in ('employee', 'admin', 'engine', 'system')`),
    uniqueIndex("events_session_seq_unique").on(table.sessionId, table.seq),
    index("idx_events_session").on(table.sessionId),
    index("idx_events_organization").on(table.organizationId),
  ],
);

export const attempts = pgTable(
  "attempts",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    questionId: integer("question_id")
      .notNull()
      .references(() => questions.id),
    /** The published Assessment context this Attempt was scored under (null when direct). */
    assessmentId: integer("assessment_id").references(() => assessments.id),
    assessmentVersionId: integer("assessment_version_id").references(() => assessmentVersions.id),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id),
    /** The Session that produced this Attempt; null for seeded demo Attempts. */
    sessionId: integer("session_id")
      .unique()
      .references(() => sessions.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("scored"),
    scoredAt: timestamp("scored_at", { withTimezone: true, mode: "string" }),
    promptText: text("prompt_text"),
    selectedOptions: text("selected_options"),
    agentOutput: text("agent_output"),
    /**
     * Null while the Session record is `pending` (an employee Assessment Attempt
     * Question awaiting Submit assessment, #366) or an Open-Ended Attempt is
     * still in `scoring`.
     */
    resultJson: text("result_json"),
    /** Provenance the Attempt ran (ADR-0026): configuration version and harness hash. */
    configurationVersion: integer("configuration_version"),
    harnessHash: text("harness_hash"),
    effectivePrompt: text("effective_prompt"),
    liveTestCaseId: text("live_test_case_id"),
    /**
     * Frozen evidence contract for a Conversation Attempt (unscored in the pilot):
     * active path, per-Turn usage/latency, tool calls, Artifacts, guardrail
     * verdicts, Submission, harness/config/model provenance. Null for scored types.
     */
    evidenceJson: text("evidence_json"),
    error: text("error"),
    rubricSnapshot: text("rubric_snapshot").notNull(),
    /**
     * Attempt Policy in force when this Attempt was created (ADR-0017). Stored as
     * a snapshot so a later admin policy change never rewrites history.
     */
    maxAttempts: integer("max_attempts").notNull().default(1),
    /** Explicit Unlimited attempts value snapshotted with the Attempt (ADR-0017, #128). */
    unlimitedAttempts: boolean("unlimited_attempts").notNull().default(false),
    attemptAggregation: text("attempt_aggregation").notNull().default("highest"),
    /**
     * Denormalised usage totals (ADR-0034): tokens and cost for the Attempt,
     * including judge usage that lands after finish. The immutable per-event
     * evidence lives in `usage_records`.
     */
    tokensTotal: integer("tokens_total").notNull().default(0),
    costAmount: doublePrecision("cost_amount").notNull().default(0),
    costCurrency: text("cost_currency").notNull().default("USD"),
    /** Null while an Open-Ended Attempt is still in `scoring`. */
    weightedTotal: doublePrecision("weighted_total"),
    outputScore: doublePrecision("output_score"),
    promptScore: doublePrecision("prompt_score"),
    tokenScore: doublePrecision("token_score"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [
    // #366 adds `pending`: a finished Question inside an in-progress employee
    // Assessment Attempt, awaiting Submit assessment for its score or judge job.
    check("attempts_status_check", sql`${table.status} in ('pending', 'scored', 'scoring', 'failed', 'unscored')`),
    check("attempts_max_attempts_check", sql`${table.maxAttempts} >= 0`),
    check("attempts_attempt_aggregation_check", sql`${table.attemptAggregation} in ('first', 'latest', 'highest', 'average')`),
    index("idx_attempts_question").on(table.questionId),
    index("idx_attempts_employee").on(table.employeeId),
    index("idx_attempts_organization").on(table.organizationId),
  ],
);

/**
 * Assessments (T-R1-242): the container an admin builds to deliver an ordered set
 * of Questions to Functions and named Examinees.
 *
 * The Assessment owns the two settings that used to be authored on every
 * Question: the assessment-wide scoring weights (Deliverable / Prompting / Token
 * Efficiency) and the Attempt policy. Stored Question columns stay readable for
 * historical configurations and Attempts (see the accepted spec
 * `docs/specs/assessment-owned-scoring-and-attempt-policy.md`).
 *
 * `status` is `draft` until the first publish. Publishing appends one immutable
 * row to `assessment_versions` and never rewrites history in place; a later edit
 * is a draft edit until it is published again.
 */
export const assessments = pgTable(
  "assessments",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("draft"),
    /** Assessment-wide dimension weights: whole percentages that must total 100. */
    outputWeight: integer("output_weight").notNull().default(45),
    promptWeight: integer("prompt_weight").notNull().default(45),
    tokenEfficiencyWeight: integer("token_efficiency_weight").notNull().default(10),
    /** Attempt policy (ADR-0017) at assessment level; snapshotted on every Attempt. */
    maxAttempts: integer("max_attempts").notNull().default(1),
    unlimitedAttempts: boolean("unlimited_attempts").notNull().default(false),
    attemptAggregation: text("attempt_aggregation").notNull().default("highest"),
    /**
     * The required Assessment-level time limit in seconds (settled 14 Dec 2026):
     * one clock for the whole Attempt, default 30 minutes, range 5 min–3 h. Stored
     * Questions keep their historical `time_limit_seconds` readable; they no longer
     * author a limit.
     */
    timeLimitSeconds: integer("time_limit_seconds").notNull().default(1800),
    /**
     * The display-only due date (`YYYY-MM-DD`): shown muted on employee surfaces
     * and never enforced. Null when the Assessment has no due date.
     */
    dueDate: date("due_date", { mode: "string" }),
    /**
     * Retired report-granularity JSON (T-20261214-003). The employee report has
     * one fixed granularity; nothing authors, reads or validates this column, and
     * historical rows keep their stored value inert (no rewrite, no migration).
     */
    reportGranularity: text("report_granularity").notNull().default("{}"),
    publishedAt: timestamp("published_at", { withTimezone: true, mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [
    check("assessments_status_check", sql`${table.status} in ('draft', 'published')`),
    check("assessments_attempt_aggregation_check", sql`${table.attemptAggregation} in ('first', 'latest', 'highest', 'average')`),
    check("assessments_max_attempts_check", sql`${table.maxAttempts} >= 0`),
    check("assessments_time_limit_check", sql`${table.timeLimitSeconds} between 300 and 10800`),
    check(
      "assessments_weights_check",
      sql`${table.outputWeight} between 0 and 100 and ${table.promptWeight} between 0 and 100 and ${table.tokenEfficiencyWeight} between 0 and 100`,
    ),
    index("idx_assessments_organization").on(table.organizationId),
  ],
);

/** Ordered Question membership of an Assessment (T-R1-242). */
export const assessmentQuestions = pgTable(
  "assessment_questions",
  {
    id: serial("id").primaryKey(),
    assessmentId: integer("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    questionId: integer("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [
    uniqueIndex("assessment_questions_assessment_question_unique").on(table.assessmentId, table.questionId),
    index("idx_assessment_questions_assessment").on(table.assessmentId),
    index("idx_assessment_questions_question").on(table.questionId),
  ],
);

/** Functions whose employees are included when the Assessment is published (T-R1-242). */
export const assessmentFunctions = pgTable(
  "assessment_functions",
  {
    id: serial("id").primaryKey(),
    assessmentId: integer("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    functionId: integer("function_id")
      .notNull()
      .references(() => functions.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("assessment_functions_assessment_function_unique").on(table.assessmentId, table.functionId),
    index("idx_assessment_functions_assessment").on(table.assessmentId),
  ],
);

/** Named Examinees added on top of the Function membership (T-R1-242). */
export const assessmentExaminees = pgTable(
  "assessment_examinees",
  {
    id: serial("id").primaryKey(),
    assessmentId: integer("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("assessment_examinees_assessment_employee_unique").on(table.assessmentId, table.employeeId),
    index("idx_assessment_examinees_assessment").on(table.assessmentId),
  ],
);

/**
 * One immutable published version of an Assessment (T-R1-242).
 *
 * Publishing is the freeze point: the snapshot carries the Questions and their
 * order, the scoring weights, the Attempt policy, the time limit, the due date,
 * the result rule and the Examinee snapshot the version was published with.
 * Attempts read the snapshot of the version they ran under; a later draft edit
 * never changes a published row. A historical snapshot may still carry the
 * retired report-granularity value; nothing in the runtime reads it.
 */
export const assessmentVersions = pgTable(
  "assessment_versions",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    assessmentId: integer("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    actorUserId: integer("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorName: text("actor_name").notNull(),
    /** JSON AssessmentVersionSnapshot: the frozen published state. */
    snapshotJson: text("snapshot_json").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [
    check("assessment_versions_version_check", sql`${table.version} > 0`),
    uniqueIndex("assessment_versions_assessment_version_unique").on(table.assessmentId, table.version),
    index("idx_assessment_versions_assessment").on(table.assessmentId),
    index("idx_assessment_versions_organization").on(table.organizationId),
  ],
);

/**
 * Assessment-level Attempts (accepted spec `docs/specs/employee-assessment-attempt-and-result.md`,
 * settled 14 Dec 2026).
 *
 * An Attempt is one employee's recorded pass through an Assessment — from Start
 * to Submit or its single time limit ending it. It anchors the Attempt Policy
 * count (finished Attempts per employee per Assessment across versions), the
 * pinned published version and policy snapshot, the one clock (`deadline_at`) and
 * Submit. Its Questions are Sessions linked through `sessions.assessment_attempt_id`;
 * the per-Question `attempts` rows stay Session records and are not Attempts.
 *
 * One in-progress Attempt per employee per Assessment is enforced relationally;
 * finished Attempts are kept as history and numbered per employee per Assessment.
 * Preview Runs never create a row here.
 */
export const assessmentAttempts = pgTable(
  "assessment_attempts",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    assessmentId: integer("assessment_id")
      .notNull()
      .references(() => assessments.id),
    /** The frozen published version this Attempt is pinned to. */
    assessmentVersionId: integer("assessment_version_id")
      .notNull()
      .references(() => assessmentVersions.id),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id),
    /** One-based per employee per Assessment across published versions. */
    attemptNumber: integer("attempt_number").notNull(),
    status: text("status").notNull().default("in_progress"),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }).notNull(),
    /** The Attempt deadline: `started_at + snapshot.timeLimitSeconds`, never paused. */
    deadlineAt: timestamp("deadline_at", { withTimezone: true, mode: "string" }).notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true, mode: "string" }),
    /** Why the finished Attempt ended: explicit Submit or the time limit. */
    submissionReason: text("submission_reason"),
    /** Attempt Policy pinned at Start (ADR-0017), so a later policy edit never rewrites history. */
    maxAttempts: integer("max_attempts").notNull().default(1),
    unlimitedAttempts: boolean("unlimited_attempts").notNull().default(false),
    attemptAggregation: text("attempt_aggregation").notNull().default("highest"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [
    check("assessment_attempts_status_check", sql`${table.status} in ('in_progress', 'submitted')`),
    check(
      "assessment_attempts_submission_reason_check",
      sql`${table.submissionReason} is null or ${table.submissionReason} in ('employee', 'time_limit')`,
    ),
    check(
      "assessment_attempts_submitted_check",
      sql`(${table.status} = 'in_progress' and ${table.submittedAt} is null and ${table.submissionReason} is null) or (${table.status} = 'submitted' and ${table.submittedAt} is not null and ${table.submissionReason} is not null)`,
    ),
    check("assessment_attempts_attempt_number_check", sql`${table.attemptNumber} >= 1`),
    check("assessment_attempts_max_attempts_check", sql`${table.maxAttempts} >= 0`),
    check(
      "assessment_attempts_attempt_aggregation_check",
      sql`${table.attemptAggregation} in ('first', 'latest', 'highest', 'average')`,
    ),
    // One Attempt number per employee per Assessment (history counts across versions).
    uniqueIndex("assessment_attempts_employee_assessment_number_unique").on(
      table.organizationId,
      table.assessmentId,
      table.employeeId,
      table.attemptNumber,
    ),
    // One in-progress Attempt at a time; finished Attempts stay as history.
    uniqueIndex("assessment_attempts_one_in_progress")
      .on(table.organizationId, table.assessmentId, table.employeeId)
      .where(sql`${table.status} = 'in_progress'`),
    index("idx_assessment_attempts_organization").on(table.organizationId),
    index("idx_assessment_attempts_assessment").on(table.assessmentId),
    index("idx_assessment_attempts_employee").on(table.employeeId),
    index("idx_assessment_attempts_version").on(table.assessmentVersionId),
  ],
);

/**
 * Artifacts: every file stored with a Session (uploaded Submission attachments in
 * the pilot), content-addressed by SHA-256 and recorded with an `artifact_added`
 * Event. The object bytes live in object storage; only metadata is in Postgres.
 * `scan_status` is set by the malware scanner before an Artifact is recorded, and
 * only `clean` Artifacts may be attached to a Submission.
 */
export const artifacts = pgTable(
  "artifacts",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    sessionId: integer("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    questionId: integer("question_id")
      .notNull()
      .references(() => questions.id),
    /** Null for an admin Preview upload. */
    employeeId: integer("employee_id").references(() => employees.id),
    /**
     * `submission`: an examinee-attached deliverable; `generated`: a Files Out
     * document; `turn_input`: a file the examinee sent into a Turn (ADR-0031).
     */
    kind: text("kind").notNull().default("submission"),
    /**
     * The Conversation Turn this Artifact belongs to: the Turn that generated a
     * generated Artifact, or the Turn an input file was sent with (ADR-0031).
     */
    turnId: integer("turn_id").references(() => turns.id, { onDelete: "set null" }),
    /** The Tool call that generated this Artifact, when it came from a Tool. */
    toolCallId: text("tool_call_id"),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    contentHash: text("content_hash").notNull(),
    storageKey: text("storage_key").notNull(),
    scanStatus: text("scan_status").notNull(),
    scanDetail: text("scan_detail"),
    /** Documents only: the extracted text the Agent received (ADR-0029/0031). */
    extractedText: text("extracted_text"),
    /** Documents only: extraction provenance stored with the input (ADR-0029). */
    extractionJson: text("extraction_json"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [
    check("artifacts_kind_check", sql`${table.kind} in ('submission', 'generated', 'turn_input')`),
    check("artifacts_scan_status_check", sql`${table.scanStatus} in ('clean', 'infected', 'error')`),
    check("artifacts_size_check", sql`${table.sizeBytes} > 0`),
    // Submission attachments dedupe by content within a Session; a generated
    // document is unique per content *and* Turn, so the same deliverable can be
    // produced in two Turns without violating provenance (ADR-0032).
    uniqueIndex("artifacts_submission_content_unique")
      .on(table.sessionId, table.contentHash)
      .where(sql`${table.kind} = 'submission'`),
    uniqueIndex("artifacts_generated_content_unique")
      .on(table.sessionId, table.contentHash, table.turnId)
      .where(sql`${table.kind} = 'generated'`),
    index("idx_artifacts_session").on(table.sessionId),
    index("idx_artifacts_organization").on(table.organizationId),
  ],
);

/**
 * Immutable usage evidence (ADR-0034, ticket #38): one row per model usage event,
 * with the price in force at that moment and the computed cost. Deliberately no
 * foreign key to `sessions`/`turns`/`attempts`, like `events`: the projections can
 * be dropped and rebuilt without losing cost evidence.
 */
export const usageRecords = pgTable(
  "usage_records",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id")
      .notNull()
      .references(() => organizations.id),
    sessionId: integer("session_id").notNull(),
    questionId: integer("question_id").notNull(),
    employeeId: integer("employee_id"),
    /** The Turn the usage belongs to; null for a Session-level judge call. */
    turnId: integer("turn_id"),
    /** The Attempt the usage belongs to; null before an Attempt exists. */
    attemptId: integer("attempt_id"),
    /** Agent Under Test, judge, screening or extraction. */
    activity: text("activity").notNull(),
    /** The catalog Model id (or the provider-reported model when unresolvable). */
    modelId: text("model_id"),
    tokensInput: integer("tokens_input").notNull().default(0),
    tokensOutput: integer("tokens_output").notNull().default(0),
    tokensTotal: integer("tokens_total").notNull().default(0),
    /** The catalog price in force at this moment, or null when no price resolved. */
    pricingJson: text("pricing_json"),
    /** Provider-reported cost when the Provider returned one; takes precedence. */
    providerCostAmount: doublePrecision("provider_cost_amount"),
    providerCostCurrency: text("provider_cost_currency"),
    costAmount: doublePrecision("cost_amount").notNull().default(0),
    costCurrency: text("cost_currency").notNull().default("USD"),
    /** `provider` when the Provider reported the cost, else `pricing`. */
    costSource: text("cost_source").notNull(),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [
    check(
      "usage_records_activity_check",
      sql`${table.activity} in ('agent', 'judge', 'screening', 'extraction', 'egress')`,
    ),
    check("usage_records_cost_source_check", sql`${table.costSource} in ('provider', 'pricing')`),
    index("idx_usage_records_organization").on(table.organizationId),
    index("idx_usage_records_session").on(table.sessionId),
    index("idx_usage_records_question").on(table.questionId),
    index("idx_usage_records_employee").on(table.employeeId),
    index("idx_usage_records_created").on(table.createdAt),
  ],
);

export type OrganizationRow = typeof organizations.$inferSelect;
export type FunctionRow = typeof functions.$inferSelect;
export type EmployeeRow = typeof employees.$inferSelect;
export type QuestionRow = typeof questions.$inferSelect;
export type McOptionRow = typeof mcOptions.$inferSelect;
export type RubricFieldRow = typeof rubricFields.$inferSelect;
export type ValidationRow = typeof validations.$inferSelect;
export type QuestionConfigurationRow = typeof questionConfigurations.$inferSelect;
export type QuestionAssetRow = typeof questionAssets.$inferSelect;
export type AttemptRow = typeof attempts.$inferSelect;
export type AssessmentRow = typeof assessments.$inferSelect;
export type AssessmentQuestionRow = typeof assessmentQuestions.$inferSelect;
export type AssessmentFunctionRow = typeof assessmentFunctions.$inferSelect;
export type AssessmentExamineeRow = typeof assessmentExaminees.$inferSelect;
export type AssessmentVersionRow = typeof assessmentVersions.$inferSelect;
export type AssessmentAttemptRow = typeof assessmentAttempts.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type TurnRow = typeof turns.$inferSelect;
export type EventRow = typeof events.$inferSelect;
export type UserRow = typeof users.$inferSelect;
export type MembershipRow = typeof memberships.$inferSelect;
export type InviteRow = typeof invites.$inferSelect;
export type ArtifactRow = typeof artifacts.$inferSelect;
export type UsageRecordRow = typeof usageRecords.$inferSelect;
