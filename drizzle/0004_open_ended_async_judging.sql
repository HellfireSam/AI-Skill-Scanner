ALTER TABLE "attempts" ALTER COLUMN "result_json" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ALTER COLUMN "weighted_total" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "error" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "material_hash" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "token_budget" integer;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "execution_budget_ms" integer;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "rubric_snapshot" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "judge_status" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "judge_error" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "runs_json" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "aggregated_json" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "agent_output" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "tokens_json" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "agent_duration_ms" integer;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "model_id" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "judge_duration_ms" integer;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "warnings_json" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_judge_status_check" CHECK ("sessions"."judge_status" is null or "sessions"."judge_status" in ('pending', 'completed', 'failed'));