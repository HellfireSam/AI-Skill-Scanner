CREATE TABLE "question_configurations" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"question_id" integer NOT NULL,
	"version" integer NOT NULL,
	"actor_user_id" integer,
	"actor_name" text NOT NULL,
	"snapshot_json" text NOT NULL,
	"config_hash" text NOT NULL,
	"harness_hash" text NOT NULL,
	"material_hash" text NOT NULL,
	"model_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "question_configurations_version_check" CHECK ("question_configurations"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "questions" DROP CONSTRAINT "questions_key_unique";--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "configuration_version" integer;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "harness_hash" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "effective_prompt" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "live_test_case_id" text;--> statement-breakpoint
ALTER TABLE "validations" ADD COLUMN "configuration_version" integer;--> statement-breakpoint
ALTER TABLE "validations" ADD COLUMN "harness_hash" text;--> statement-breakpoint
ALTER TABLE "question_configurations" ADD CONSTRAINT "question_configurations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_configurations" ADD CONSTRAINT "question_configurations_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_configurations" ADD CONSTRAINT "question_configurations_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "question_configurations_question_version_unique" ON "question_configurations" USING btree ("question_id","version");--> statement-breakpoint
CREATE INDEX "idx_question_configurations_question" ON "question_configurations" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "idx_question_configurations_organization" ON "question_configurations" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "questions_org_key_unique" ON "questions" USING btree ("organization_id","key");