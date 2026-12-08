-- Collapse the per-Organization Function set to Business and IT (#175).
--
-- A data-only migration (no schema change). For every Organization that still has
-- the retired Sales, Finance or Operations Function, it:
--   1. creates the Business Function (or reuses it when the Organization has one),
--   2. repoints every Question and Employee that referenced a retired Function,
--   3. deletes the retired Function rows, and
--   4. orders Business first (1) and IT second (2).
--
-- Question Keys are deliberately untouched: a key such as `sales-...` or
-- `operations-...` is an immutable identifier, not an organizational grouping.
--
-- Every statement is a no-op once the merge has happened (the INSERT selects no
-- rows, the UPDATEs match nothing, the DELETE removes nothing and the reorder is
-- already in place), so the migration is repeatable-safe.
INSERT INTO "functions" ("organization_id", "slug", "name", "sort_order")
SELECT DISTINCT "organization_id", 'business', 'Business', 1
FROM "functions"
WHERE "slug" IN ('sales', 'finance', 'operations')
ON CONFLICT ("organization_id", "slug") DO NOTHING;
--> statement-breakpoint
UPDATE "functions"
SET "name" = 'Business', "sort_order" = 1
WHERE "slug" = 'business';
--> statement-breakpoint
UPDATE "questions" AS q
SET "function_id" = business."id"
FROM "functions" AS retired, "functions" AS business
WHERE retired."slug" IN ('sales', 'finance', 'operations')
  AND q."function_id" = retired."id"
  AND business."organization_id" = retired."organization_id"
  AND business."slug" = 'business';
--> statement-breakpoint
UPDATE "employees" AS e
SET "function_id" = business."id"
FROM "functions" AS retired, "functions" AS business
WHERE retired."slug" IN ('sales', 'finance', 'operations')
  AND e."function_id" = retired."id"
  AND business."organization_id" = retired."organization_id"
  AND business."slug" = 'business';
--> statement-breakpoint
DELETE FROM "functions"
WHERE "slug" IN ('sales', 'finance', 'operations');
--> statement-breakpoint
UPDATE "functions" AS it
SET "sort_order" = 2
WHERE it."slug" = 'it'
  AND EXISTS (
    SELECT 1
    FROM "functions" AS business
    WHERE business."organization_id" = it."organization_id"
      AND business."slug" = 'business'
  );
