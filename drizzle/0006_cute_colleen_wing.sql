ALTER TABLE "attempts" DROP CONSTRAINT "attempts_status_check";--> statement-breakpoint
ALTER TABLE "questions" DROP CONSTRAINT "questions_type_check";--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "evidence_json" text;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "capabilities" text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "submission_text" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "submission_artifact_ids" text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "submission_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "client_request_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "turns_session_request_unique" ON "turns" USING btree ("session_id","client_request_id") WHERE "turns"."client_request_id" is not null;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_status_check" CHECK ("attempts"."status" in ('scored', 'scoring', 'failed', 'unscored'));--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_type_check" CHECK ("questions"."type" in ('open_ended', 'multiple_choice', 'conversation'));