CREATE TABLE "assessment_examinees" (
	"id" serial PRIMARY KEY NOT NULL,
	"assessment_id" integer NOT NULL,
	"employee_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assessment_functions" (
	"id" serial PRIMARY KEY NOT NULL,
	"assessment_id" integer NOT NULL,
	"function_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assessment_questions" (
	"id" serial PRIMARY KEY NOT NULL,
	"assessment_id" integer NOT NULL,
	"question_id" integer NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assessment_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"assessment_id" integer NOT NULL,
	"version" integer NOT NULL,
	"actor_user_id" integer,
	"actor_name" text NOT NULL,
	"snapshot_json" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "assessment_versions_version_check" CHECK ("assessment_versions"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "assessments" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"output_weight" integer DEFAULT 45 NOT NULL,
	"prompt_weight" integer DEFAULT 45 NOT NULL,
	"token_efficiency_weight" integer DEFAULT 10 NOT NULL,
	"max_attempts" integer DEFAULT 1 NOT NULL,
	"unlimited_attempts" boolean DEFAULT false NOT NULL,
	"attempt_aggregation" text DEFAULT 'highest' NOT NULL,
	"report_granularity" text DEFAULT '{}' NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "assessments_status_check" CHECK ("assessments"."status" in ('draft', 'published')),
	CONSTRAINT "assessments_attempt_aggregation_check" CHECK ("assessments"."attempt_aggregation" in ('first', 'latest', 'highest', 'average')),
	CONSTRAINT "assessments_max_attempts_check" CHECK ("assessments"."max_attempts" >= 0),
	CONSTRAINT "assessments_weights_check" CHECK ("assessments"."output_weight" between 0 and 100 and "assessments"."prompt_weight" between 0 and 100 and "assessments"."token_efficiency_weight" between 0 and 100)
);
--> statement-breakpoint
ALTER TABLE "assessment_examinees" ADD CONSTRAINT "assessment_examinees_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_examinees" ADD CONSTRAINT "assessment_examinees_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_functions" ADD CONSTRAINT "assessment_functions_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_functions" ADD CONSTRAINT "assessment_functions_function_id_functions_id_fk" FOREIGN KEY ("function_id") REFERENCES "public"."functions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_questions" ADD CONSTRAINT "assessment_questions_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_questions" ADD CONSTRAINT "assessment_questions_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_versions" ADD CONSTRAINT "assessment_versions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_versions" ADD CONSTRAINT "assessment_versions_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_versions" ADD CONSTRAINT "assessment_versions_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assessment_examinees_assessment_employee_unique" ON "assessment_examinees" USING btree ("assessment_id","employee_id");--> statement-breakpoint
CREATE INDEX "idx_assessment_examinees_assessment" ON "assessment_examinees" USING btree ("assessment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "assessment_functions_assessment_function_unique" ON "assessment_functions" USING btree ("assessment_id","function_id");--> statement-breakpoint
CREATE INDEX "idx_assessment_functions_assessment" ON "assessment_functions" USING btree ("assessment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "assessment_questions_assessment_question_unique" ON "assessment_questions" USING btree ("assessment_id","question_id");--> statement-breakpoint
CREATE INDEX "idx_assessment_questions_assessment" ON "assessment_questions" USING btree ("assessment_id");--> statement-breakpoint
CREATE INDEX "idx_assessment_questions_question" ON "assessment_questions" USING btree ("question_id");--> statement-breakpoint
CREATE UNIQUE INDEX "assessment_versions_assessment_version_unique" ON "assessment_versions" USING btree ("assessment_id","version");--> statement-breakpoint
CREATE INDEX "idx_assessment_versions_assessment" ON "assessment_versions" USING btree ("assessment_id");--> statement-breakpoint
CREATE INDEX "idx_assessment_versions_organization" ON "assessment_versions" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_assessments_organization" ON "assessments" USING btree ("organization_id");