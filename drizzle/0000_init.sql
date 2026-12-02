CREATE TABLE "attempts" (
	"id" serial PRIMARY KEY NOT NULL,
	"question_id" integer NOT NULL,
	"employee_id" integer NOT NULL,
	"prompt_text" text,
	"selected_options" text,
	"agent_output" text,
	"result_json" text NOT NULL,
	"rubric_snapshot" text NOT NULL,
	"weighted_total" double precision NOT NULL,
	"output_score" double precision,
	"prompt_score" double precision,
	"token_score" double precision,
	"time_score" double precision,
	"execution_score" double precision,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "employees" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"function_id" integer NOT NULL,
	"seniority" text DEFAULT 'Mid' NOT NULL,
	CONSTRAINT "employees_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "functions" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "functions_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "mc_options" (
	"id" serial PRIMARY KEY NOT NULL,
	"question_id" integer NOT NULL,
	"label" text NOT NULL,
	"text" text NOT NULL,
	"is_correct" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "questions" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"function_id" integer NOT NULL,
	"title" text NOT NULL,
	"type" text NOT NULL,
	"statement" text DEFAULT '' NOT NULL,
	"desired_answer" text DEFAULT '' NOT NULL,
	"time_limit_seconds" integer DEFAULT 600 NOT NULL,
	"n_runs" integer DEFAULT 1 NOT NULL,
	"dimension_weights" text NOT NULL,
	"config_hash" text DEFAULT '' NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "questions_key_unique" UNIQUE("key"),
	CONSTRAINT "questions_type_check" CHECK ("questions"."type" in ('open_ended', 'multiple_choice')),
	CONSTRAINT "questions_n_runs_check" CHECK ("questions"."n_runs" between 1 and 5),
	CONSTRAINT "questions_time_limit_check" CHECK ("questions"."time_limit_seconds" > 0)
);
--> statement-breakpoint
CREATE TABLE "rubric_fields" (
	"id" serial PRIMARY KEY NOT NULL,
	"question_id" integer NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"kind" text NOT NULL,
	"target" double precision DEFAULT 0 NOT NULL,
	"weight" double precision DEFAULT 1 NOT NULL,
	"dimension" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "rubric_fields_kind_check" CHECK ("rubric_fields"."kind" in ('count_at_least', 'count_at_most', 'boolean')),
	CONSTRAINT "rubric_fields_dimension_check" CHECK ("rubric_fields"."dimension" in ('output', 'prompt'))
);
--> statement-breakpoint
CREATE TABLE "validations" (
	"id" serial PRIMARY KEY NOT NULL,
	"question_id" integer NOT NULL,
	"config_hash" text NOT NULL,
	"pipeline_hash" text NOT NULL,
	"passed" boolean NOT NULL,
	"results_json" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_function_id_functions_id_fk" FOREIGN KEY ("function_id") REFERENCES "public"."functions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mc_options" ADD CONSTRAINT "mc_options_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_function_id_functions_id_fk" FOREIGN KEY ("function_id") REFERENCES "public"."functions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rubric_fields" ADD CONSTRAINT "rubric_fields_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "validations" ADD CONSTRAINT "validations_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_attempts_question" ON "attempts" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "idx_attempts_employee" ON "attempts" USING btree ("employee_id");--> statement-breakpoint
CREATE INDEX "idx_mc_options_question" ON "mc_options" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "idx_questions_function" ON "questions" USING btree ("function_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rubric_fields_question_key_unique" ON "rubric_fields" USING btree ("question_id","key");--> statement-breakpoint
CREATE INDEX "idx_rubric_fields_question" ON "rubric_fields" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "idx_validations_question" ON "validations" USING btree ("question_id");