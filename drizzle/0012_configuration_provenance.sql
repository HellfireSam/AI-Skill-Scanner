ALTER TABLE "attempts" ADD COLUMN "configuration_version" integer;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "harness_hash" text;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "effective_prompt" text;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "live_test_case_id" text;--> statement-breakpoint
ALTER TABLE "validations" ADD COLUMN "actor_user_id" integer;--> statement-breakpoint
ALTER TABLE "validations" ADD COLUMN "actor_name" text;--> statement-breakpoint
ALTER TABLE "validations" ADD CONSTRAINT "validations_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;