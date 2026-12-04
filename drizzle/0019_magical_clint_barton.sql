CREATE TABLE "usage_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"session_id" integer NOT NULL,
	"question_id" integer NOT NULL,
	"employee_id" integer,
	"turn_id" integer,
	"attempt_id" integer,
	"activity" text NOT NULL,
	"model_id" text,
	"tokens_input" integer DEFAULT 0 NOT NULL,
	"tokens_output" integer DEFAULT 0 NOT NULL,
	"tokens_total" integer DEFAULT 0 NOT NULL,
	"pricing_json" text,
	"provider_cost_amount" double precision,
	"provider_cost_currency" text,
	"cost_amount" double precision DEFAULT 0 NOT NULL,
	"cost_currency" text DEFAULT 'USD' NOT NULL,
	"cost_source" text NOT NULL,
	"duration_ms" integer,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "usage_records_activity_check" CHECK ("usage_records"."activity" in ('agent', 'judge', 'screening', 'extraction')),
	CONSTRAINT "usage_records_cost_source_check" CHECK ("usage_records"."cost_source" in ('provider', 'pricing'))
);
--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "tokens_total" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "cost_amount" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "cost_currency" text DEFAULT 'USD' NOT NULL;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "tokens_total" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "cost_amount" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "cost_currency" text DEFAULT 'USD' NOT NULL;--> statement-breakpoint
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_usage_records_organization" ON "usage_records" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_usage_records_session" ON "usage_records" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "idx_usage_records_question" ON "usage_records" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "idx_usage_records_employee" ON "usage_records" USING btree ("employee_id");--> statement-breakpoint
CREATE INDEX "idx_usage_records_created" ON "usage_records" USING btree ("created_at");