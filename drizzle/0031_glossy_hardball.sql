-- #234: job_title is the authored replacement for the hidden seniority attribute.
-- There is no honest seniority -> title mapping, so existing rows take the column default;
-- the demo seed authors real titles and a deployment can edit them on Manage Accounts.
ALTER TABLE "employees" DROP COLUMN "seniority";