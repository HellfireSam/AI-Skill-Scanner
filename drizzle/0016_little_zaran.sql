ALTER TABLE "artifacts" DROP CONSTRAINT "artifacts_kind_check";--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "extracted_text" text;--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "extraction_json" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "inputs_json" text;--> statement-breakpoint
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_kind_check" CHECK ("artifacts"."kind" in ('submission', 'generated', 'turn_input'));