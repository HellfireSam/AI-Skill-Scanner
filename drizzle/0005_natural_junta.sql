ALTER TABLE "validations" ADD COLUMN "harness_version" integer;--> statement-breakpoint
ALTER TABLE "validations" ADD COLUMN "model_id" text;--> statement-breakpoint
ALTER TABLE "validations" ADD COLUMN "status" text DEFAULT 'passed' NOT NULL;--> statement-breakpoint
ALTER TABLE "validations" ADD COLUMN "error" text;--> statement-breakpoint
ALTER TABLE "validations" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "validations_one_in_flight" ON "validations" USING btree ("question_id") WHERE "validations"."status" in ('queued', 'running');--> statement-breakpoint
ALTER TABLE "validations" ADD CONSTRAINT "validations_status_check" CHECK ("validations"."status" in ('queued', 'running', 'passed', 'failed'));