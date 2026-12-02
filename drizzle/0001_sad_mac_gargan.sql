CREATE TABLE "organizations" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "organizations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "employees" DROP CONSTRAINT "employees_email_unique";--> statement-breakpoint
ALTER TABLE "functions" DROP CONSTRAINT "functions_slug_unique";--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "organization_id" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "organization_id" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "functions" ADD COLUMN "organization_id" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "organization_id" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "validations" ADD COLUMN "organization_id" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "functions" ADD CONSTRAINT "functions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "validations" ADD CONSTRAINT "validations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_attempts_organization" ON "attempts" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "employees_org_email_unique" ON "employees" USING btree ("organization_id","email");--> statement-breakpoint
CREATE INDEX "idx_employees_organization" ON "employees" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "functions_org_slug_unique" ON "functions" USING btree ("organization_id","slug");--> statement-breakpoint
CREATE INDEX "idx_functions_organization" ON "functions" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_questions_organization" ON "questions" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_validations_organization" ON "validations" USING btree ("organization_id");