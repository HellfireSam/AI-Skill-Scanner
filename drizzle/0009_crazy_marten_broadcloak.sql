ALTER TABLE "attempts" ADD COLUMN "max_attempts" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "attempt_aggregation" text DEFAULT 'highest' NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "max_attempts" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "attempt_aggregation" text DEFAULT 'highest' NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_max_attempts_check" CHECK ("attempts"."max_attempts" between 1 and 5);--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_attempt_aggregation_check" CHECK ("attempts"."attempt_aggregation" in ('first', 'latest', 'highest', 'average'));--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_max_attempts_check" CHECK ("questions"."max_attempts" between 1 and 5);--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_attempt_aggregation_check" CHECK ("questions"."attempt_aggregation" in ('first', 'latest', 'highest', 'average'));