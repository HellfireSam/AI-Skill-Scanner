-- Introduce Departments under each Function and give every Employee one.
--
-- A Department is the unit *within* a Function that an Employee belongs to:
-- Business gains Finance, Operations and Sales; IT gains IT Service Desk and IT
-- Infrastructure. Assessments still target Functions, so nothing in delivery
-- changes. The existing rows were created before Departments existed, so this
-- migration:
--   1. creates the `departments` table,
--   2. creates the five demo Departments for every Organization whose Functions
--      are named business / it,
--   3. creates a single catch-all Department named after the Function for any
--      other Function, so the backfill below never has to invent a NULL,
--   4. adds `employees.department_id` nullable, assigns each Employee to a
--      Department of their own Function (spread as evenly as possible, ordered
--      by Department sort order and Employee id), then makes the column NOT NULL.
--
-- The demo seed authors the real per-Department headcounts; this migration only
-- has to keep existing rows valid. Every statement is repeatable-safe once it has
-- run (the INSERTs match nothing and the UPDATE matches no row).
CREATE TABLE "departments" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"function_id" integer NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "departments" ADD CONSTRAINT "departments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "departments" ADD CONSTRAINT "departments_function_id_functions_id_fk" FOREIGN KEY ("function_id") REFERENCES "public"."functions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "departments_org_function_slug_unique" ON "departments" USING btree ("organization_id","function_id","slug");--> statement-breakpoint
CREATE INDEX "idx_departments_organization" ON "departments" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_departments_function" ON "departments" USING btree ("function_id");--> statement-breakpoint
INSERT INTO "departments" ("organization_id", "function_id", "slug", "name", "sort_order")
SELECT f."organization_id", f."id", v."slug", v."name", v."sort_order"
FROM "functions" AS f
JOIN (
  VALUES
    ('business', 'finance', 'Finance', 1),
    ('business', 'operations', 'Operations', 2),
    ('business', 'sales', 'Sales', 3),
    ('it', 'it-service-desk', 'IT Service Desk', 1),
    ('it', 'it-infrastructure', 'IT Infrastructure', 2)
) AS v("function_slug", "slug", "name", "sort_order")
  ON v."function_slug" = f."slug"
ON CONFLICT ("organization_id", "function_id", "slug") DO NOTHING;
--> statement-breakpoint
INSERT INTO "departments" ("organization_id", "function_id", "slug", "name", "sort_order")
SELECT f."organization_id", f."id", f."slug", f."name", 1
FROM "functions" AS f
WHERE NOT EXISTS (
  SELECT 1 FROM "departments" AS d WHERE d."function_id" = f."id"
);
--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "department_id" integer;--> statement-breakpoint
WITH ranked_employees AS (
  SELECT
    e."id" AS employee_id,
    e."function_id",
    row_number() OVER (PARTITION BY e."function_id" ORDER BY e."id") AS employee_rank,
    count(*) OVER (PARTITION BY e."function_id") AS employee_count
  FROM "employees" AS e
),
ranked_departments AS (
  SELECT
    d."id" AS department_id,
    d."function_id",
    row_number() OVER (PARTITION BY d."function_id" ORDER BY d."sort_order", d."id") AS department_rank,
    count(*) OVER (PARTITION BY d."function_id") AS department_count
  FROM "departments" AS d
),
assignment AS (
  SELECT re."employee_id", rd."department_id"
  FROM ranked_employees AS re
  JOIN ranked_departments AS rd
    ON rd."function_id" = re."function_id"
   AND rd."department_rank" =
       1 + floor(((re."employee_rank" - 1) * rd."department_count")::numeric / re."employee_count")
)
UPDATE "employees" AS e
SET "department_id" = a."department_id"
FROM assignment AS a
WHERE e."id" = a."employee_id";
--> statement-breakpoint
ALTER TABLE "employees" ALTER COLUMN "department_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_employees_department" ON "employees" USING btree ("department_id");
