ALTER TABLE "rubric_fields" DROP CONSTRAINT "rubric_fields_kind_check";--> statement-breakpoint
ALTER TABLE "rubric_fields" ADD CONSTRAINT "rubric_fields_kind_check" CHECK ("rubric_fields"."kind" in ('count_at_least', 'count_at_most', 'boolean', 'zero_at_target'));
