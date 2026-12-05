ALTER TABLE "usage_records" DROP CONSTRAINT "usage_records_activity_check";--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "egress_policy" text;--> statement-breakpoint
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_activity_check" CHECK ("usage_records"."activity" in ('agent', 'judge', 'screening', 'extraction', 'egress'));