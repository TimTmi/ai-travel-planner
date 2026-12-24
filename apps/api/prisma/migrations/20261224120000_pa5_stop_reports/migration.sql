-- Report a problem (part 8, reports.md): one row per report on a stop of a saved plan.
-- Additive only: a new enum and a new table, referencing plans.id, agent_runs.id and users.id, so it
-- applies with or without 20261224110000_plan_version before it. Rollback: drop the table and the
-- enum; the previous code never reads them.
-- CreateEnum
CREATE TYPE "StopReportReason" AS ENUM ('closed', 'wrong_price', 'too_far', 'bad_fit');

-- CreateTable
CREATE TABLE "stop_reports" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "run_id" UUID,
    "reporter_id" UUID,
    "plan_version" INTEGER NOT NULL,
    "stop_index" INTEGER NOT NULL,
    "place_id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "reason" "StopReportReason" NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stop_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stop_reports_plan_id_created_at_idx" ON "stop_reports"("plan_id", "created_at");

-- CreateIndex
CREATE INDEX "stop_reports_run_id_created_at_idx" ON "stop_reports"("run_id", "created_at");

-- AddForeignKey
ALTER TABLE "stop_reports" ADD CONSTRAINT "stop_reports_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stop_reports" ADD CONSTRAINT "stop_reports_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "agent_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stop_reports" ADD CONSTRAINT "stop_reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

