CREATE TABLE "question_assets" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"question_id" integer NOT NULL,
	"storage_key" text NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"content_hash" text NOT NULL,
	"scan_status" text NOT NULL,
	"extracted_text" text,
	"extraction_json" text,
	"created_by_user_id" integer,
	"created_by_name" text,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "question_assets_scan_status_check" CHECK ("question_assets"."scan_status" in ('clean', 'infected', 'error')),
	CONSTRAINT "question_assets_size_check" CHECK ("question_assets"."size_bytes" > 0)
);
--> statement-breakpoint
ALTER TABLE "question_assets" ADD CONSTRAINT "question_assets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_assets" ADD CONSTRAINT "question_assets_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_assets" ADD CONSTRAINT "question_assets_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "question_assets_question_content_unique" ON "question_assets" USING btree ("question_id","content_hash");--> statement-breakpoint
CREATE INDEX "idx_question_assets_question" ON "question_assets" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "idx_question_assets_organization" ON "question_assets" USING btree ("organization_id");--> statement-breakpoint
-- ADR-0028: a Conversation's single Materials string becomes an ordered Material
-- Item list inside every configuration version. Existing content keeps its exact
-- body as one text item flagged shown-to-examinee and in-agent-context, so a
-- text-only Question renders byte-identically after the move.
UPDATE "question_configurations"
SET "snapshot_json" = jsonb_set(
    "snapshot_json"::jsonb,
    '{configuration,materials}',
    CASE
      WHEN btrim("snapshot_json"::jsonb #>> '{configuration,materials}') = ''
        THEN '[]'::jsonb
      ELSE jsonb_build_array(jsonb_build_object(
        'id', 'legacy-materials',
        'kind', 'text',
        'title', 'Materials',
        'text', "snapshot_json"::jsonb #>> '{configuration,materials}',
        'disclosure', jsonb_build_object(
          'shownToExaminee', true,
          'downloadable', false,
          'inAgentContext', true
        )
      ))
    END
  )::text
WHERE "snapshot_json"::jsonb #>> '{shell,type}' = 'conversation'
  AND "snapshot_json"::jsonb #> '{configuration}' IS NOT NULL
  AND jsonb_typeof("snapshot_json"::jsonb #> '{configuration,materials}') = 'string';
--> statement-breakpoint
-- Backfill the duplicate `questions.materials` value into the latest configuration
-- document for a Conversation whose document does not already carry it, then drop
-- the duplicate column: one source of truth remains.
UPDATE "question_configurations" AS qc
SET "snapshot_json" = jsonb_set(
    qc."snapshot_json"::jsonb,
    '{configuration,materials}',
    jsonb_build_array(jsonb_build_object(
      'id', 'legacy-materials',
      'kind', 'text',
      'title', 'Materials',
      'text', q."materials",
      'disclosure', jsonb_build_object(
        'shownToExaminee', true,
        'downloadable', false,
        'inAgentContext', true
      )
    ))
  )::text
FROM "questions" AS q
WHERE qc."question_id" = q."id"
  AND qc."version" = (
    SELECT MAX(inner_qc."version")
    FROM "question_configurations" AS inner_qc
    WHERE inner_qc."question_id" = q."id"
  )
  AND q."type" = 'conversation'
  AND btrim(q."materials") <> ''
  AND qc."snapshot_json"::jsonb #> '{configuration}' IS NOT NULL
  AND (
    qc."snapshot_json"::jsonb #>> '{configuration,materials}' IS NULL
    OR btrim(qc."snapshot_json"::jsonb #>> '{configuration,materials}') = ''
  );
--> statement-breakpoint
ALTER TABLE "questions" DROP COLUMN "materials";