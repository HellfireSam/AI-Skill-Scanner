ALTER TABLE "rubric_fields" DROP CONSTRAINT "rubric_fields_elicitation_check";--> statement-breakpoint
ALTER TABLE "assessments" DROP COLUMN "report_granularity";--> statement-breakpoint
ALTER TABLE "rubric_fields" DROP COLUMN "elicitation";--> statement-breakpoint
ALTER TABLE "rubric_fields" DROP COLUMN "source_ref";