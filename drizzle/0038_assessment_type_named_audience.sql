DROP TABLE "assessment_functions" CASCADE;--> statement-breakpoint
ALTER TABLE "assessments" ADD COLUMN "assessment_type" text DEFAULT 'Foundational AI Skills' NOT NULL;