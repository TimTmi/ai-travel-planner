-- D19 plan sessions (plan-sessions.md) and manual plans' trip (plan-runs.md §9). Additive only;
-- rollback: drop the three columns, the table and the enum.
-- CreateEnum
CREATE TYPE "PlanSessionMode" AS ENUM ('AGENT', 'MANUAL');

-- AlterTable
ALTER TABLE "plans" ADD COLUMN     "request" JSONB,
ADD COLUMN     "session_id" UUID;

-- AlterTable
ALTER TABLE "agent_runs" ADD COLUMN     "session_id" UUID;

-- CreateTable
CREATE TABLE "plan_sessions" (
    "id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "mode" "PlanSessionMode" NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL,
    "saved_at" TIMESTAMP(3),
    "duration_ms" INTEGER,
    "edits_before_save" INTEGER NOT NULL DEFAULT 0,
    "violations_blocked" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "plan_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "plan_sessions_group_id_idx" ON "plan_sessions"("group_id");

-- CreateIndex
CREATE INDEX "plans_session_id_idx" ON "plans"("session_id");

-- CreateIndex
CREATE INDEX "agent_runs_session_id_idx" ON "agent_runs"("session_id");

-- AddForeignKey
ALTER TABLE "plans" ADD CONSTRAINT "plans_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "plan_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "plan_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_sessions" ADD CONSTRAINT "plan_sessions_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_sessions" ADD CONSTRAINT "plan_sessions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

