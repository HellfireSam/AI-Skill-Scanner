CREATE TABLE "events" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"session_id" integer NOT NULL,
	"seq" integer NOT NULL,
	"kind" text NOT NULL,
	"actor" text NOT NULL,
	"payload_json" text NOT NULL,
	"prev_hash" text NOT NULL,
	"hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "events_actor_check" CHECK ("events"."actor" in ('employee', 'admin', 'engine', 'system'))
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"question_id" integer NOT NULL,
	"employee_id" integer,
	"origin" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"harness_version" integer,
	"config_hash" text DEFAULT '' NOT NULL,
	"model_id" text,
	"time_limit_seconds" integer NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"result_json" text,
	"last_event_seq" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "sessions_origin_check" CHECK ("sessions"."origin" in ('examinee', 'preview')),
	CONSTRAINT "sessions_status_check" CHECK ("sessions"."status" in ('active', 'finished', 'expired', 'abandoned'))
);
--> statement-breakpoint
CREATE TABLE "turns" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"session_id" integer NOT NULL,
	"parent_turn_id" integer,
	"seq" integer NOT NULL,
	"examinee_input" text,
	"selected_options" text,
	"status" text DEFAULT 'complete' NOT NULL,
	"time_spent_ms" integer,
	"created_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "turns_status_check" CHECK ("turns"."status" in ('pending', 'complete', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "session_id" integer;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "status" text DEFAULT 'scored' NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "scored_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "events_session_seq_unique" ON "events" USING btree ("session_id","seq");--> statement-breakpoint
CREATE INDEX "idx_events_session" ON "events" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "idx_events_organization" ON "events" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_one_active_examinee" ON "sessions" USING btree ("organization_id","employee_id","question_id") WHERE "sessions"."origin" = 'examinee' and "sessions"."status" = 'active';--> statement-breakpoint
CREATE INDEX "idx_sessions_organization" ON "sessions" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_sessions_question" ON "sessions" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "idx_sessions_employee" ON "sessions" USING btree ("employee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "turns_session_seq_unique" ON "turns" USING btree ("session_id","seq");--> statement-breakpoint
CREATE INDEX "idx_turns_session" ON "turns" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "idx_turns_organization" ON "turns" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_session_id_unique" UNIQUE("session_id");--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_status_check" CHECK ("attempts"."status" in ('scored', 'scoring', 'failed'));