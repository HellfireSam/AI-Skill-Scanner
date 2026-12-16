-- Deferred Assessment Attempt scoring (#366).
--
-- Relaxing only: a finished Question inside an in-progress employee Assessment
-- Attempt keeps its per-Question Session record (`attempts` row) in `pending`
-- with the answer/transcript/deliverable and evidence stored, no score and no
-- judge job, until Submit assessment (or the deadline auto-submit) scores it.
-- Existing rows keep their stored status; no data is rewritten.
ALTER TABLE "attempts" DROP CONSTRAINT "attempts_status_check";--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_status_check" CHECK ("attempts"."status" in ('pending', 'scored', 'scoring', 'failed', 'unscored'));