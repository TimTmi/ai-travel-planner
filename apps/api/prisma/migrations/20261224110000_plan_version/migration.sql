-- Editing together (D17, plan-runs.md §3, §6): a plan's version, and whose write made it, when.
-- Additive only. Rollback: drop the three columns and the foreign key; the previous code never
-- reads them.
ALTER TABLE "plans" ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" UUID,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "plans" ADD CONSTRAINT "plans_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing plans start at version 1, written by their creator when they were created.
UPDATE "plans" SET "updated_by" = "created_by", "updated_at" = "created_at";
