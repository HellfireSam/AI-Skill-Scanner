ALTER TABLE "attempts" DROP CONSTRAINT "attempts_max_attempts_check";--> statement-breakpoint
ALTER TABLE "questions" DROP CONSTRAINT "questions_max_attempts_check";--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "unlimited_attempts" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "unlimited_attempts" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_max_attempts_check" CHECK ("attempts"."max_attempts" >= 0);--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_max_attempts_check" CHECK ("questions"."max_attempts" >= 0);