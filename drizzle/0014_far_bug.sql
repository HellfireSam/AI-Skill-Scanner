ALTER TABLE "artifacts" ADD COLUMN "turn_id" integer;--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "tool_call_id" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "tools_json" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "steps" integer;--> statement-breakpoint
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_turn_id_turns_id_fk" FOREIGN KEY ("turn_id") REFERENCES "public"."turns"("id") ON DELETE set null ON UPDATE no action;