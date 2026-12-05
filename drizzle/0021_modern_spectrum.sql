ALTER TABLE "rubric_fields" ADD COLUMN "elicitation" text;--> statement-breakpoint
ALTER TABLE "rubric_fields" ADD COLUMN "source_ref" text;--> statement-breakpoint
ALTER TABLE "rubric_fields" ADD CONSTRAINT "rubric_fields_elicitation_check" CHECK ("rubric_fields"."elicitation" is null or "rubric_fields"."elicitation" in ('required', 'conditional'));