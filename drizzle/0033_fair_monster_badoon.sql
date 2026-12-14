-- Assessment-level Attempt foundation (settled 14 Dec 2026).
--
-- Additive only: no historical Session, per-Question `attempts` row, Question
-- time limit or published snapshot is rewritten. This migration:
--   1. creates `assessment_attempts` (one row per employee Attempt of an
--      Assessment; pinned version and Attempt Policy snapshot; one in-progress
--      Attempt per employee/Assessment; unique attempt number), with its FKs and
--      state/uniqueness checks, and
--   2. adds `assessments.time_limit_seconds` (required, default 30 minutes,
--      range 5 min–3 h) and the display-only `assessments.due_date`, and
--   3. links a Session to its Attempt with `sessions.assessment_attempt_id`
--      (nullable: legacy Sessions and Preview Runs stay unlinked).
--
-- Existing `assessment_versions` snapshots without `timeLimitSeconds`, `dueDate`
-- or `resultRule` resolve the defaults on read (1800 s, no due date,
-- `equal-question@1`); their stored JSON is untouched. Existing draft/published
-- Assessments pick up the 30-minute default from the column default.
CREATE TABLE "assessment_attempts" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"assessment_id" integer NOT NULL,
	"assessment_version_id" integer NOT NULL,
	"employee_id" integer NOT NULL,
	"attempt_number" integer NOT NULL,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"submitted_at" timestamp with time zone,
	"submission_reason" text,
	"max_attempts" integer DEFAULT 1 NOT NULL,
	"unlimited_attempts" boolean DEFAULT false NOT NULL,
	"attempt_aggregation" text DEFAULT 'highest' NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "assessment_attempts_status_check" CHECK ("assessment_attempts"."status" in ('in_progress', 'submitted')),
	CONSTRAINT "assessment_attempts_submission_reason_check" CHECK ("assessment_attempts"."submission_reason" is null or "assessment_attempts"."submission_reason" in ('employee', 'time_limit')),
	CONSTRAINT "assessment_attempts_submitted_check" CHECK (("assessment_attempts"."status" = 'in_progress' and "assessment_attempts"."submitted_at" is null and "assessment_attempts"."submission_reason" is null) or ("assessment_attempts"."status" = 'submitted' and "assessment_attempts"."submitted_at" is not null and "assessment_attempts"."submission_reason" is not null)),
	CONSTRAINT "assessment_attempts_attempt_number_check" CHECK ("assessment_attempts"."attempt_number" >= 1),
	CONSTRAINT "assessment_attempts_max_attempts_check" CHECK ("assessment_attempts"."max_attempts" >= 0),
	CONSTRAINT "assessment_attempts_attempt_aggregation_check" CHECK ("assessment_attempts"."attempt_aggregation" in ('first', 'latest', 'highest', 'average'))
);
--> statement-breakpoint
ALTER TABLE "assessments" ADD COLUMN "time_limit_seconds" integer DEFAULT 1800 NOT NULL;--> statement-breakpoint
ALTER TABLE "assessments" ADD COLUMN "due_date" date;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "assessment_attempt_id" integer;--> statement-breakpoint
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_assessment_version_id_assessment_versions_id_fk" FOREIGN KEY ("assessment_version_id") REFERENCES "public"."assessment_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assessment_attempts_employee_assessment_number_unique" ON "assessment_attempts" USING btree ("organization_id","assessment_id","employee_id","attempt_number");--> statement-breakpoint
CREATE UNIQUE INDEX "assessment_attempts_one_in_progress" ON "assessment_attempts" USING btree ("organization_id","assessment_id","employee_id") WHERE "assessment_attempts"."status" = 'in_progress';--> statement-breakpoint
CREATE INDEX "idx_assessment_attempts_organization" ON "assessment_attempts" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_assessment_attempts_assessment" ON "assessment_attempts" USING btree ("assessment_id");--> statement-breakpoint
CREATE INDEX "idx_assessment_attempts_employee" ON "assessment_attempts" USING btree ("employee_id");--> statement-breakpoint
CREATE INDEX "idx_assessment_attempts_version" ON "assessment_attempts" USING btree ("assessment_version_id");--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_assessment_attempt_id_assessment_attempts_id_fk" FOREIGN KEY ("assessment_attempt_id") REFERENCES "public"."assessment_attempts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_sessions_assessment_attempt" ON "sessions" USING btree ("assessment_attempt_id");--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_time_limit_check" CHECK ("assessments"."time_limit_seconds" between 300 and 10800);