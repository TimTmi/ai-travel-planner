-- A plan keeps its own memberMap (plan-runs.md §2, red-team A07). Rollback: drop the column;
-- agent_runs.member_map is unchanged, so the previous code still reads it.
ALTER TABLE "plans" ADD COLUMN "member_map" JSONB NOT NULL DEFAULT '[]';

-- Every existing plan starts from its run's map; plans with no run start empty and are filled from
-- the group's members on their next read.
UPDATE "plans" AS p
SET "member_map" = r."member_map"
FROM "agent_runs" AS r
WHERE p."run_id" = r."id";
